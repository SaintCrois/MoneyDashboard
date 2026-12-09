"""What a company announced about its own results while the user held or watched the stock.

A reason for buying can stop being true without the price moving first: sales weaken, profit
thins, a profit turns into a loss. This reads the results a company announced in the period
and says, in plain figures, how net profit compares with the same period a year earlier.

Everything here is code and a table of announced figures (server/data/fundamentals/results.csv),
each row with the article it was read from. No model is used, nothing is forecast, and the
wording never says what to do about it.
"""

import csv
import os
from datetime import date
from functools import lru_cache
from typing import Optional

RESULTS_FILE = os.path.join(os.path.dirname(__file__), "..", "..", "data", "fundamentals", "results.csv")
# Net profit this far below the same period a year earlier is marked as a change in the fundamentals.
CHANGE_PCT = 20.0

NOTE = ("ตัวเลขมาจากผลประกอบการที่บริษัทประกาศ ตามที่สำนักข่าวรายงาน เทียบกับงวดเดียวกันของปีก่อน "
        "เป็นข้อมูลให้คุณทบทวนเหตุผลของตัวเอง ไม่ได้บอกว่าควรทำอะไร")
NO_DATA = "ยังไม่มีผลประกอบการของหุ้นตัวนี้ในระบบ"


def _number(text: str) -> Optional[float]:
    text = (text or "").replace(",", "").strip()
    try:
        return float(text) if text else None
    except ValueError:
        return None


def load_results() -> tuple:
    """Thai results from the repository, and foreign ones from the folder outside it when present."""
    from app.services import foreign
    found = foreign.results_file()
    return _load((RESULTS_FILE,) + ((found,) if found else ()))


@lru_cache(maxsize=4)
def _load(paths: tuple) -> tuple:
    rows = []
    for path in paths:
        rows.extend(_read(path))
    return tuple(sorted(rows, key=lambda row: (row["announced"], row["period"])))


def _read(path: str) -> list:
    rows = []
    try:
        with open(path, encoding="utf-8") as handle:
            for raw in csv.DictReader(handle):
                try:
                    announced = date.fromisoformat((raw.get("announced") or "").strip())
                except ValueError:
                    continue
                rows.append({
                    "ticker": (raw.get("ticker") or "").strip().upper(),
                    "period": (raw.get("period") or "").strip(),
                    "announced": announced,
                    "net_profit_mb": _number(raw.get("net_profit_mb")),
                    "prior_net_profit_mb": _number(raw.get("prior_net_profit_mb")),
                    "yoy_pct": _number(raw.get("yoy_pct")),
                    "revenue_mb": _number(raw.get("revenue_mb")),
                    "source": (raw.get("source") or "").strip(),
                    "url": (raw.get("url") or "").strip(),
                    "unit": (raw.get("unit") or "").strip() or "ล้านบาท",
                })
    except OSError:
        return []
    return rows


def change_pct(row: dict) -> Optional[float]:
    """Net profit against the same period a year earlier, in percent.

    The figure the company reported wins. Without one it is worked out from the two amounts,
    and only when both are profits: a percentage across a loss means nothing.
    """
    if row["yoy_pct"] is not None:
        return row["yoy_pct"]
    now, before = row["net_profit_mb"], row["prior_net_profit_mb"]
    if now is None or before is None or now <= 0 or before <= 0:
        return None
    return round((now - before) / before * 100, 1)


def _baht(amount: float, unit: str = "ล้านบาท") -> str:
    return f"{abs(amount):,.0f} {unit}"


def describe(row: dict) -> dict:
    """One announced result as a state and a sentence. States: down, loss, up, same, told."""
    now, before, pct = row["net_profit_mb"], row["prior_net_profit_mb"], change_pct(row)
    unit = row.get("unit") or "ล้านบาท"
    money = lambda amount: _baht(amount, unit)  # noqa: E731
    if now is not None and now < 0:
        state = "loss"
        text = f"ขาดทุนสุทธิ {money(now)}"
        if before is not None:
            text += f" งวดเดียวกันปีก่อน{'ขาดทุน' if before < 0 else 'กำไร'} {money(before)}"
    elif now is not None and before is not None and before < 0:
        state = "up"
        text = f"กำไรสุทธิ {money(now)} จากที่ขาดทุน {money(before)} ในงวดเดียวกันปีก่อน"
    else:
        moved = "" if pct is None else f" {'ลดลง' if pct < 0 else 'เพิ่มขึ้น'} {abs(pct):g}% จากงวดเดียวกันปีก่อน"
        text = (f"กำไรสุทธิ {money(now)}" if now is not None else "กำไรสุทธิ") + moved
        state = "told" if pct is None else "down" if pct <= -CHANGE_PCT else "up" if pct >= CHANGE_PCT else "same"
    return {
        "period": row["period"], "announced": row["announced"].isoformat(), "state": state, "text": text,
        "net_profit_mb": now, "change_pct": pct, "revenue_mb": row["revenue_mb"], "unit": unit,
        "source": row["source"], "url": row["url"],
    }


STATE_LABELS = {
    "down": f"กำไรลดลงเกิน {CHANGE_PCT:g}%",
    "loss": "ขาดทุน",
    "up": "กำไรเพิ่มขึ้น",
    "same": "กำไรใกล้เคียงปีก่อน",
    "told": "ประกาศแล้ว",
}


def state_label(item: dict) -> str:
    """The short label shown next to a result. A change under the threshold still says which way it went,
    so the label never reads "about the same" next to a sentence that says the profit fell 12%."""
    pct = item.get("change_pct")
    if item["state"] == "same" and pct is not None:
        if pct < 0:
            return f"กำไรลดลง ไม่ถึงเกณฑ์เตือน {CHANGE_PCT:g}%"
        if pct > 0:
            return "กำไรเพิ่มขึ้นเล็กน้อย"
    return STATE_LABELS[item["state"]]


def summary(ticker: str, start: date, end: date) -> dict:
    """Results the company announced between two days, newest first, and how many mark a change."""
    mine = [row for row in load_results() if row["ticker"] == ticker.upper()]
    if not mine:
        return {"available": False, "items": [], "flagged": 0, "note": NO_DATA}
    items = [describe(row) for row in mine if start <= row["announced"] <= end]
    for item in items:
        item["state_label"] = state_label(item)
    items.reverse()
    return {"available": True, "items": items, "flagged": sum(item["state"] in ("down", "loss") for item in items),
            "threshold_pct": CHANGE_PCT, "note": NOTE}
