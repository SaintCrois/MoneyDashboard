"""Tiny: record why a stock was bought, then check that reason later.

Tiny is the part the user sees. WhyMove is the engine behind it: it supplies the
news matched to a company and the split of a price move into market and
company parts. This module joins the two for one holding.

What the check returns follows the three levels a round-one judge asked for:
  1. relevance: news that names the company
  2. potential business impact: how that kind of news can affect the business,
     always with the assumption it rests on
  3. observed market evidence: what the price really did, next to what the
     market and the same-sector stocks did over the same days. This is a
     comparison. It shows whether the stock moved with the others or apart
     from them; it cannot say why.

Rules
-----
- No buy, sell or hold wording anywhere.
- Every number comes from code. Nothing here calls a language model.
- When data is missing the status is "no_data"; nothing is filled in.
"""

import calendar
from datetime import date
from typing import Optional

from app.services.keyword_insight import SCENARIOS, company_groups, contains, rank_news
from app.services.price_split_service import (
    PriceDataUnavailable,
    data_mode,
    endpoints,
    first_day_at_or_above,
    first_day_at_or_below,
    load_prices,
    split_move,
)

# A metric must move this much (relative) in the unfavourable direction before
# the reason is flagged for another look.
CHANGE_THRESHOLD = 0.20

METRIC_REASONS = {
    # Each reason is checked on the per-share figure behind the ratio, not on the ratio.
    # A ratio moves when the price moves: after a fall the dividend yield goes up and
    # P/E goes down by themselves, which says nothing about the dividend or the profit.
    "dividend": {
        "text": "ปันผลน่าสนใจ",
        "per_share": "dividend",
        "label": "ปันผลต่อหุ้นย้อนหลัง",
        "ratio": "dividend_yield",
        "ratio_label": "อัตราปันผล",
        "ratio_unit": "%",
        "how_checked": "เทียบปันผลต่อหุ้นย้อนหลัง วันที่ซื้อกับล่าสุด",
        "derived": "คิดจากอัตราปันผลคูณราคาปิด",
    },
    "cheap_pe": {
        "text": "ราคายังไม่แพงเมื่อเทียบกับกำไร",
        "per_share": "earnings",
        "label": "กำไรต่อหุ้นย้อนหลัง",
        "ratio": "pe",
        "ratio_label": "P/E",
        "ratio_unit": "เท่า",
        "how_checked": "เทียบกำไรต่อหุ้นย้อนหลัง วันที่ซื้อกับล่าสุด",
        "derived": "คิดจากราคาปิดหารด้วย P/E",
    },
    "cheap_pbv": {
        "text": "ราคายังไม่แพงเมื่อเทียบกับมูลค่าทางบัญชี",
        "per_share": "book",
        "label": "มูลค่าทางบัญชีต่อหุ้น",
        "ratio": "pbv",
        "ratio_label": "P/BV",
        "ratio_unit": "เท่า",
        "how_checked": "เทียบมูลค่าทางบัญชีต่อหุ้น วันที่ซื้อกับล่าสุด",
        "derived": "ใช้ค่าในไฟล์ราคา ถ้าไม่มีคิดจากราคาปิดหารด้วย P/BV",
    },
}

BUSINESS_REASON_TEXT = {
    "energy": "ธุรกิจพลังงานยังไปได้ดี",
    "tourism": "การท่องเที่ยวและการเดินทางกำลังฟื้น",
    "petrochemicals": "ส่วนต่างราคาปิโตรเคมีกำลังดีขึ้น",
    "banking": "ธนาคารได้ประโยชน์จากสินเชื่อและดอกเบี้ย",
    "telecom": "คนใช้มือถือและอินเทอร์เน็ตมากขึ้น",
    "healthcare": "คนไข้โรงพยาบาลเอกชนเพิ่มขึ้น",
    "retail": "กำลังซื้อและยอดขายค้าปลีกดีขึ้น",
    "chips": "ความต้องการชิปสำหรับ AI และศูนย์ข้อมูลยังโต",
    "devices": "ยอดขาย iPhone และบริการยังโต",
}

HYPE_ID = "hype"
HYPE_TEXT = "เห็นคนพูดถึงเยอะ ยังไม่ได้เช็กเอง"
TYPED_PREFIX = "typed:"
TYPED_MAX_LENGTH = 200

# Labels describe the state of the evidence. They must never read as "keep
# holding" or "sell": the organisers pointed out that "still the same" next to a
# falling stock sounds like advice to hold.
STATUS_LABELS = {
    "same": "ยังไม่พบข้อมูลที่ขัดกับเหตุผลนี้",
    "changed": "พบข้อมูลที่ต่างจากวันที่ซื้อ",
    "review": "มีข่าวที่เกี่ยวข้องให้อ่าน ไทนี่ยังไม่ได้ตัดสิน",
    "no_data": "ยังไม่พบข้อมูลของเหตุผลนี้",
    "uncheckable": "ไทนี่ตรวจข้อนี้ให้ไม่ได้",
}

DISCLAIMER = "ข้อมูลนี้ช่วยให้ทบทวนเหตุผลของตัวเอง ไม่ใช่คำแนะนำให้ซื้อ ขาย หรือถือ"


def reason_options(company: dict) -> list:
    """Reasons a user can pick for this company, each with how it will be checked.

    A foreign stock has no per-share figures in its price data, so only its business reasons
    are offered; its announced results are shown on every check instead.
    """
    options = []
    for group in sorted(company_groups(company) - {"economy"}):
        if group in BUSINESS_REASON_TEXT:
            options.append({
                "id": f"business:{group}",
                "text": BUSINESS_REASON_TEXT[group],
                "kind": "news",
                "checkable": True,
                "how_checked": f"ดูข่าวเรื่อง{SCENARIOS[group]['label']}ที่ออกมาหลังวันที่ซื้อ",
            })
    for key, spec in ({} if company.get("market") == "US" else METRIC_REASONS).items():
        options.append({"id": key, "text": spec["text"], "kind": "metric", "checkable": True,
                        "how_checked": spec["how_checked"]})
    # Every option offered can be checked against data (organiser advice, 3 Dec 2026).
    # A reason the system cannot check, such as "everyone is talking about it", is typed
    # by the user and kept as typed. HYPE_ID is still accepted for theses saved earlier.
    return options


def typed_reason_id(text: str) -> str:
    """Id for a reason the user typed. It is kept and shown back as typed, never judged."""
    return TYPED_PREFIX + " ".join((text or "").split())[:TYPED_MAX_LENGTH]


def _published_day(article: dict) -> Optional[date]:
    try:
        return date.fromisoformat((article.get("published_at") or "")[:10])
    except ValueError:
        return None


def _since(articles: list, start: date, end: date) -> list:
    out = []
    for article in articles:
        day = _published_day(article)
        if day is not None and start <= day <= end:
            out.append(article)
    return out


def _brief(article: dict) -> dict:
    return {
        "id": article.get("id"),
        "title": article.get("title"),
        "source": article.get("source"),
        "url": article.get("url"),
        "published": (article.get("published_at") or "")[:10],
    }


def _per_share(kind: str, row) -> Optional[float]:
    """Trailing dividend, earnings or book value per share implied by one price row."""
    price = row.close if getattr(row, "close", None) else row.adj_close
    if kind == "dividend":
        return None if row.dividend_yield is None else row.dividend_yield / 100 * price
    if kind == "earnings":
        return price / row.pe if row.pe else None
    if getattr(row, "bvps", None):
        return row.bvps
    return price / row.pbv if row.pbv else None


def _check_metric(reason_id: str, first, last) -> dict:
    spec = METRIC_REASONS[reason_id]
    before, after = _per_share(spec["per_share"], first), _per_share(spec["per_share"], last)
    result = {"id": reason_id, "text": spec["text"], "kind": "metric", "label": spec["label"], "unit": "บาท",
              "at_buy": None if before is None else round(before, 2),
              "latest": None if after is None else round(after, 2),
              "at_buy_date": first.day.isoformat(), "latest_date": last.day.isoformat(),
              "ratio_label": spec["ratio_label"], "ratio_unit": spec["ratio_unit"],
              "ratio_at_buy": getattr(first, spec["ratio"]), "ratio_latest": getattr(last, spec["ratio"]),
              "derived": spec["derived"]}
    if before and after is None and spec["per_share"] == "earnings":
        # A P/E that was there and is now missing usually means trailing profit turned negative.
        return {**result, "status": "changed",
                "note": "วันที่ซื้อมีค่า P/E แต่ล่าสุดไม่มี ซึ่งเกิดได้เมื่อกำไรย้อนหลังติดลบ ควรเปิดงบล่าสุดดู"}
    if before is None or after is None or before == 0:
        return {**result, "status": "no_data", "note": f"ไม่มีข้อมูล{spec['label']}ครบทั้งสองวัน"}
    change = after / before - 1
    return {**result, "change": change, "status": "changed" if change <= -CHANGE_THRESHOLD else "same",
            "note": (f"ถือว่าเปลี่ยนเมื่อ{spec['label']}ลดลงเกิน {int(CHANGE_THRESHOLD * 100)}% "
                     f"ไทนี่ไม่ได้ดูจาก {spec['ratio_label']} เพราะ {spec['ratio_label']} ขยับตามราคาหุ้นด้วย")}

def _check_business(reason_id: str, company: dict, articles: list) -> dict:
    group = reason_id.split(":", 1)[1]
    text = BUSINESS_REASON_TEXT.get(group, group)
    terms = SCENARIOS.get(group, {}).get("terms", ())
    hits = []
    for item in rank_news(company, articles, limit=len(articles) + 1, level="medium"):
        article = item["article"]
        body = ((article.get("title") or "") + " " + (article.get("summary") or "")).casefold()
        if any(contains(body, term) for term in terms):
            hits.append(_brief(article))
    days = [hit["published"] for hit in hits if hit["published"]]
    return {"id": reason_id, "text": text, "kind": "news", "news": hits[:5], "news_count": len(hits),
            "first_news_on": min(days) if days else None,
            "status": "review" if hits else "no_data",
            "note": "ระบบหาข่าวที่เกี่ยวข้องมาให้อ่าน ยังไม่ได้ตัดสินว่าเหตุผลนี้จริงหรือไม่จริง"
            if hits else "ยังไม่พบข่าวเรื่องนี้ตั้งแต่วันที่ซื้อ"}


def _moved(pct: float) -> str:
    return f"{'ลง' if pct < 0 else 'ขึ้น'} {abs(pct):.1f}%"


def _versus(stock: float, other: float) -> str:
    """How the stock's move compares with another's, in percentage points ("จุด")."""
    gap = stock - other
    if abs(gap) < 0.05:
        return "ขยับเท่ากัน"
    if stock < 0 and other < 0:
        return f"ลง{'มาก' if gap < 0 else 'น้อย'}กว่า {abs(gap):.1f} จุด"
    if stock > 0 and other > 0:
        return f"ขึ้น{'มาก' if gap > 0 else 'น้อย'}กว่า {abs(gap):.1f} จุด"
    return f"{'ต่ำ' if gap < 0 else 'สูง'}กว่า {abs(gap):.1f} จุด"          # one rose while the other fell


COMPARE_CAUTION = ("นี่คือการเทียบ ไม่ใช่คำอธิบายสาเหตุ บอกได้ว่าหุ้นขยับไปพร้อมกับตลาดและกลุ่ม หรือขยับต่างออกไป "
                   "แต่บอกไม่ได้ว่าเพราะอะไร ส่วนต่างอาจมาจากเรื่องของบริษัทเอง "
                   "หรือเพราะหุ้นตัวนี้ปกติขยับแรงกว่าตลาดอยู่แล้ว")


def _compare(split) -> dict:
    """The stock's move next to the market's and its same-sector peers', over the same days.

    Earlier versions showed the difference as "the company's own part" of the move, in a
    list that added up to the total. The sum is exact only because each line is defined as
    a difference from the one before it; it proves nothing about causes, and it reads as
    if it did. So the three moves are now shown side by side, with the gaps in points.
    """
    stock, market = split.stock_return * 100, split.market_return * 100
    bars = [{"key": "stock", "label": split.symbol, "pct": stock}]
    gaps, group = [], None
    if split.peers_return is not None:
        peers = split.peers_return * 100
        bars.append({"key": "peers", "label": f"หุ้นกลุ่ม{split.sector_name}ตัวอื่น {len(split.peers)} ตัว", "pct": peers})
        gaps.append({"key": "peers", "label": f"เทียบกับหุ้นกลุ่ม{split.sector_name}", "points": stock - peers,
                     "text": _versus(stock, peers)})
        group = {"code": split.sector_code, "name": split.sector_name, "peers": list(split.peers), "peers_pct": peers,
                 "method": "หุ้นตัวอื่นในกลุ่มเดียวกันที่อยู่ในไฟล์ราคา ถ่วงด้วยมูลค่าตลาด ไม่นับหุ้นตัวที่กำลังเช็ก ไม่ใช่ดัชนีหมวดของ SET"}
    market_label = getattr(split, "market_label", None) or f"ตลาด (หุ้น {split.stocks_in_market_proxy} ตัวในไฟล์ราคา)"
    bars.append({"key": "market", "label": market_label, "pct": market})
    gaps.append({"key": "market", "label": "เทียบกับตลาด", "points": stock - market, "text": _versus(stock, market)})
    others = " ".join(f"{bar['label']} {_moved(bar['pct'])}" for bar in bars[1:])
    explain = (f"ในช่วงเดียวกัน {split.symbol} {_moved(stock)} {others} "
               + " และ".join(f"{gap['label']} {split.symbol} {gap['text']}" for gap in gaps))
    how = (("ทุกตัวคิดจากราคาปิด เทียบวันแรกกับวันสุดท้ายของช่วง ตลาดคือกองทุน SPY ซึ่งตามดัชนี S&P 500 ของสหรัฐ "
             "ราคาของหุ้นต่างประเทศ 100 วันทำการล่าสุดเป็นรายวัน ก่อนหน้านั้นเป็นราคาปิดรายสัปดาห์ เพราะคีย์ฟรีให้ราคารายวันแค่ 100 วัน "
            if getattr(split, "market_label", None) else
            "ทุกตัวคิดจากราคาปิดที่ปรับแล้ว เทียบวันแรกกับวันสุดท้ายของช่วง ตลาดคือค่าเฉลี่ยของหุ้นทุกตัวในไฟล์ราคา ถ่วงด้วยมูลค่าตลาด ")
           + ("กลุ่มคือค่าเฉลี่ยแบบเดียวกันของหุ้นตัวอื่นในหมวดเดียวกัน ไม่นับหุ้นตัวที่เช็ก " if group else "")
           + "คำว่าจุดหมายถึงผลต่างของเปอร์เซ็นต์ เช่น ลง 30% เทียบกับลง 12% ต่างกัน 18 จุด")
    return {"bars": bars, "gaps": gaps, "explain": explain, "caution": COMPARE_CAUTION, "how_calculated": how, "group": group}


def _add_months(day: date, months: int) -> date:
    year, month = day.year + (day.month - 1 + months) // 12, (day.month - 1 + months) % 12 + 1
    return date(year, month, min(day.day, calendar.monthrange(year, month)[1]))


def _triggers(ticker: str, split, reasons: list, drop_threshold_pct: float, alerts: Optional[dict],
              path: Optional[str]) -> list:
    """The signals the user asked Tiny to come back on, and whether each has happened by now.

    A fall in price is only one reason to look again. The thesis can break while the price
    holds (a cut dividend), news can arrive before any move, and a rise is also a moment to
    ask whether the reason still stands. Each signal is checked by code; a signal the user
    typed is kept and shown, because nothing here can watch for it.
    """
    alerts = alerts or {}
    out = []

    crossed = first_day_at_or_below(ticker, split.start, split.end, drop_threshold_pct, path)
    out.append({"key": "drop", "label": f"ราคาลงเกิน {drop_threshold_pct:g}% นับจากวันที่ซื้อ",
                "state": "fired" if crossed else "waiting", "when": crossed.isoformat() if crossed else None,
                "detail": "" if crossed else "ยังไม่เคยลงถึงระดับนี้"})

    if alerts.get("rise_pct"):
        rose = first_day_at_or_above(ticker, split.start, split.end, alerts["rise_pct"], path)
        out.append({"key": "rise", "label": f"ราคาขึ้นเกิน {alerts['rise_pct']:g}% นับจากวันที่ซื้อ",
                    "state": "fired" if rose else "waiting", "when": rose.isoformat() if rose else None,
                    "detail": "" if rose else "ยังไม่เคยขึ้นถึงระดับนี้"})

    if alerts.get("evidence"):
        metrics = [r for r in reasons if r["kind"] == "metric"]
        changed = [r["text"] for r in metrics if r["status"] == "changed"]
        out.append({"key": "evidence", "label": "ตัวเลขของเหตุผลที่จดเปลี่ยนไปจากวันที่ซื้อ",
                    "state": "fired" if changed else "waiting" if metrics else "uncheckable", "when": None,
                    "detail": ("เปลี่ยนแล้ว: " + " กับ ".join(changed)) if changed
                              else "ยังไม่เปลี่ยนเกินเกณฑ์" if metrics else "รายการนี้ไม่ได้จดเหตุผลที่เป็นตัวเลข จึงไม่มีอะไรให้เทียบ"})

    if alerts.get("news"):
        about = [r for r in reasons if r["kind"] == "news"]
        found = sum(r.get("news_count", 0) for r in about)
        first = min((r["first_news_on"] for r in about if r.get("first_news_on")), default=None)
        out.append({"key": "news", "label": "มีข่าวที่เกี่ยวกับเหตุผลที่จด",
                    "state": "fired" if found else "waiting" if about else "uncheckable", "when": first,
                    "detail": f"พบ {found} ข่าว จับคู่ด้วยคำสำคัญ อาจมีข่าวที่ไม่ตรง" if found
                              else "ยังไม่พบข่าวเรื่องนี้" if about else "รายการนี้ไม่ได้จดเหตุผลเรื่องธุรกิจ จึงไม่มีเรื่องให้ตามข่าว"})

    months = alerts.get("every_months")
    if months:
        due, rounds = _add_months(split.start, months), 0
        while _add_months(split.start, months * (rounds + 1)) <= split.end:
            rounds += 1
        out.append({"key": "time", "label": f"ครบทุก {months} เดือน นับจากวันที่ซื้อ",
                    "state": "fired" if rounds else "waiting", "when": due.isoformat() if rounds else None,
                    "detail": f"ครบแล้ว {rounds} รอบ" if rounds else f"รอบแรกครบวันที่ {due.isoformat()}"})

    typed = " ".join((alerts.get("typed") or "").split())[:TYPED_MAX_LENGTH]
    if typed:
        out.append({"key": "typed", "label": typed, "state": "uncheckable", "when": None,
                    "detail": "คุณพิมพ์ข้อนี้เอง ไทนี่เก็บไว้ให้เห็นทุกครั้งที่เช็ก แต่ยังเฝ้าดูเรื่องนี้ให้ไม่ได้"})
    return out


def _reasons_line(reasons: list) -> str:
    """How many recorded reasons stand in each state, in one line."""
    groups = [("changed", "พบข้อมูลที่ต่างจากวันที่ซื้อ"), ("same", "ยังไม่พบข้อมูลที่ขัด"),
              ("review", "มีข่าวให้อ่านเอง"), ("no_data", "ยังไม่พบข้อมูล"), ("uncheckable", "ไทนี่ตรวจให้ไม่ได้")]
    counted = [f"{label} {n} ข้อ" for status, label in groups
               if (n := sum(1 for r in reasons if r["status"] == status))]
    return f"เหตุผลที่จด {len(reasons)} ข้อ: " + " ".join(counted) if reasons else "ยังไม่ได้จดเหตุผล"


def _summary(split, reasons: list) -> dict:
    """Two plain sentences for the top of the card: how the stock moved next to the others,
    and how the recorded reasons stand against the data. They describe; they never say why
    the price moved or what to do."""
    compared = _compare(split)
    stock = split.stock_return * 100
    others = " ".join(f"{bar['label']} {_moved(bar['pct'])}" for bar in compared["bars"][1:])
    nearest = compared["gaps"][0]                    # the same-sector peers when known, otherwise the market
    move = f"ราคา{_moved(stock)} ในช่วงเดียวกัน {others} {nearest['label']} {split.symbol} {nearest['text']}"
    return {"move": move, "reasons": _reasons_line(reasons),
            "note": "นี่คือตัวเลขจากข้อมูล ยังไม่ใช่ข้อสรุปว่าราคาลงเพราะอะไร และไทนี่ไม่บอกว่าควรทำอะไรต่อ"}

def _trace(split, mode: str, days_with_price: int, pool: int, window: int, named: int, related: int,
           drop_threshold_pct: float, reasons: list, outlets: Optional[list] = None,
           chosen_outlets: Optional[int] = None) -> list:
    """What the system did for this check, step by step, for the team and the judges to inspect.

    It names each source and each count but never carries raw rows from the price file.
    `by` says who did the step: "code" for a calculation, "ai" for a model. No step is "ai" yet.
    """
    source = "ไฟล์ราคา SET100 ที่ผู้จัดให้ทีมใช้" if mode == "real" else "ราคาจำลองสำหรับเดโม"
    how = {"metric": "เทียบตัวเลขต่อหุ้นของวันที่ซื้อกับวันล่าสุด", "news": "หาข่าวเรื่องนี้ในช่วงที่ถือ",
           "none": "ไม่มีข้อมูลให้ตรวจ", "typed": "เก็บตามที่พิมพ์ ไม่ตรวจ", "unknown": "ไม่รู้จักเหตุผลข้อนี้"}
    return [
        {"step": 1, "name": "อ่านราคา", "by": "code", "source": source,
         "input": f"วันซื้อขายตั้งแต่ {split.start.isoformat()} ถึง {split.end.isoformat()}",
         "output": f"มีราคา {days_with_price} วัน"},
        {"step": 2, "name": "คิดว่าหุ้นขยับเท่าไร แล้วเทียบกับตลาดและหุ้นกลุ่มเดียวกัน", "by": "code",
         "source": source + (" และรายชื่อหุ้นในหมวดจากเว็บ SET" if split.group_return is not None else ""),
         "input": (f"ราคาปิดที่ปรับแล้วของหุ้น ของหุ้น {split.stocks_in_market_proxy} ตัวที่ใช้แทนตลาด"
                   + (f" และของหุ้นกลุ่มเดียวกัน {len(split.peers)} ตัว ({' '.join(split.peers)})"
                      if split.group_return is not None else "")),
         "output": " ".join(f"{bar['label']} {bar['pct']:+.1f}%" for bar in _compare(split)["bars"])},
        {"step": 3, "name": "เทียบกับระดับที่ผู้ใช้ตั้งไว้", "by": "code", "source": "สิ่งที่ผู้ใช้จดไว้",
         "input": f"ผู้ใช้ตั้งไว้ว่าลงเกิน {drop_threshold_pct:g}%",
         "output": "ถึงระดับที่ตั้งไว้" if split.stock_return * 100 <= -abs(drop_threshold_pct) else "ยังไม่ถึงระดับที่ตั้งไว้"},
        {"step": 4, "name": "เลือกข่าวที่ออกในช่วงที่ถือ", "by": "code", "source": "ฐานข้อมูลข่าวของ WhyMove",
         "input": f"ข่าวทั้งหมด {pool} ข่าว" + (f" ผู้ใช้เลือกใช้ {chosen_outlets} แหล่ง" if chosen_outlets is not None else ""),
         "output": (f"อยู่ในช่วงนี้ {window} ข่าว จาก {len(outlets or [])} สำนัก"
                    + (f" ({', '.join((outlets or [])[:6])}{' และอื่น ๆ' if len(outlets or []) > 6 else ''})" if outlets else ""))},
        {"step": 5, "name": "จับคู่ข่าวกับบริษัท", "by": "code", "source": "คำสำคัญของบริษัทและของกลุ่มธุรกิจ",
         "input": f"ข่าวในช่วงนี้ {window} ข่าว",
         "output": f"เอ่ยชื่อบริษัทตรง ๆ {named} ข่าว เกี่ยวกับธุรกิจของบริษัท {related} ข่าว"},
        {"step": 6, "name": "เทียบกับเหตุผลที่จด", "by": "code", "source": "ผลจากขั้นที่ 1 ถึง 5",
         "input": f"เหตุผล {len(reasons)} ข้อ",
         "output": [{"reason": r["text"], "how": how.get(r["kind"], r["kind"]), "result": r["status_label"]}
                    for r in reasons]},
        {"step": 7, "name": "ให้ AI อ่านข่าวเทียบกับเหตุผล", "by": "ai", "source": "ยังไม่ได้ต่อ",
         "input": "ยังไม่มี", "output": "ขั้นนี้ยังไม่ทำงาน ผลทั้งหมดข้างบนมาจากการคำนวณของโค้ด"},
    ]


def check_thesis(company: dict, bought_on: date, as_of: date, reason_ids: list, drop_threshold_pct: float,
                 articles: list, path: Optional[str] = None, total_articles: Optional[int] = None,
                 chosen_outlets: Optional[int] = None, alerts: Optional[dict] = None) -> dict:
    """Everything Tiny shows on the day it calls the user back to a holding."""
    ticker = (company.get("ticker") or "").upper()
    split = split_move(ticker, bought_on, as_of, path)
    first, last = endpoints(ticker, bought_on, as_of, path)
    window = _since(articles, split.start, split.end)

    reasons = []
    for reason_id in reason_ids:
        if reason_id in METRIC_REASONS:
            reasons.append(_check_metric(reason_id, first, last))
        elif reason_id.startswith("business:"):
            reasons.append(_check_business(reason_id, company, window))
        elif reason_id == HYPE_ID:
            reasons.append({"id": HYPE_ID, "text": HYPE_TEXT, "kind": "none", "status": "uncheckable",
                            "note": "ไทนี่เก็บข้อนี้ไว้ตามที่เลือก แต่ไม่มีข้อมูลให้ตรวจ"})
        elif reason_id.startswith(TYPED_PREFIX):
            typed = reason_id[len(TYPED_PREFIX):].strip()[:TYPED_MAX_LENGTH]
            reasons.append({"id": reason_id, "text": typed, "kind": "typed", "status": "uncheckable",
                            "note": "เหตุผลที่คุณพิมพ์เอง ไทนี่เก็บและแสดงตามที่พิมพ์ โดยไม่ตัดสิน"})
        else:
            reasons.append({"id": reason_id, "text": reason_id, "kind": "unknown", "status": "no_data",
                            "note": "ไม่รู้จักเหตุผลข้อนี้"})

    for reason in reasons:
        reason["status_label"] = STATUS_LABELS.get(reason["status"], reason["status"])
        reason["data_date"] = split.end.isoformat()

    named = rank_news(company, window, limit=len(window) + 1, level="strict")
    related = rank_news(company, window, limit=len(window) + 1, level="medium")
    groups = sorted({g for item in related for g in item["groups"]})
    impact = [{
        "group": group,
        "label": SCENARIOS[group]["label"],
        "explanation": SCENARIOS[group]["effect"],
        "to_check": SCENARIOS[group]["check"],
        "assumption": "เป็นคำอธิบายทั่วไปของธุรกิจกลุ่มนี้ ยังไม่ได้ยืนยันกับข้อมูลของบริษัทนี้โดยตรง",
        "based_on_news": sum(1 for item in related if group in item["groups"]),
    } for group in groups]

    return {
        "ticker": ticker,
        "company": company.get("name"),
        "period": {"start": split.start.isoformat(), "end": split.end.isoformat()},
        "data_mode": data_mode(path),
        "rule": {
            "type": "price_drop",
            "threshold_pct": drop_threshold_pct,
            "change_pct": split.stock_return * 100,
            "hit": split.stock_return * 100 <= -abs(drop_threshold_pct),
        },
        "reasons": reasons,
        # Every signal the user asked to be called back on, and whether it has happened by this day.
        "triggers": _triggers(ticker, split, reasons, drop_threshold_pct, alerts, path),
        "summary": _summary(split, reasons),
        "evidence": {
            "relevance": {"news": [_brief(item["article"]) for item in named[:5]], "count": len(named),
                          "meaning": "ข่าวที่เอ่ยชื่อบริษัทหรือชื่อย่อหุ้นตรง ๆ ตั้งแต่วันที่ซื้อ"},
            "potential_impact": impact,
            "market": {
                "stock_pct": split.stock_return * 100,
                "market_pct": split.market_return * 100,
                "stocks_in_market_proxy": split.stocks_in_market_proxy,
                "method": split.market_method,
                # Three moves over the same days, side by side. A comparison, not a split into causes.
                **_compare(split),
            },
        },
        "trace": _trace(split, data_mode(path), len(load_prices(ticker, split.start, split.end, path)),
                        total_articles if total_articles is not None else len(articles), len(window),
                        len(named), len(related), drop_threshold_pct, reasons,
                        sorted({a.get("source") for a in window if a.get("source")}), chosen_outlets),
        "limits": [
            "ตัวเลขตลาดคิดจากหุ้นในไฟล์ราคา ไม่ใช่ดัชนี SET",
            ("ตัวเลขของกลุ่มคิดจากหุ้นกลุ่มเดียวกันที่อยู่ในไฟล์ราคา ไม่ใช่ดัชนีหมวดของ SET และรายชื่อกลุ่มเป็นของวันที่ 3 ธ.ค. 2569"
             if split.group_return is not None else "ยังไม่มีรายชื่อหุ้นกลุ่มเดียวกันให้เทียบสำหรับหุ้นตัวนี้"),
            "การเทียบกับตลาดและกลุ่มบอกไม่ได้ว่าราคาขยับเพราะอะไร และยังไม่ได้ปรับตามว่าหุ้นตัวนี้ปกติขยับแรงหรือเบากว่าตลาด",
            KEYWORD_LIMIT,
        ],
        "disclaimer": DISCLAIMER,
    }


KEYWORD_LIMIT = "การจับคู่ข่าวใช้คำสำคัญ ยังไม่ได้ใช้ AI"


def apply_ai(result: dict, ai: dict) -> dict:
    """Attach what the model read to a finished check and say so in the step log.

    The code-computed parts of the result are never changed here.
    """
    result["ai"] = ai
    if not ai.get("connected"):
        return result
    step = next(s for s in result["trace"] if s["by"] == "ai")
    read = ai.get("read", {})
    step["source"] = f"โมเดล {ai.get('model')}"
    if ai.get("state") == "nothing_to_read":
        # No news was tied to the company in this period, so there was nothing to send.
        step["input"] = f"ข่าวที่จับคู่กับบริษัทได้ {read.get('articles', 0)} ชิ้น"
        step["output"] = "ไม่มีข่าวให้อ่าน จึงไม่ได้เรียก AI ในการเช็กครั้งนี้"
        return result
    step["input"] = (f"ข่าว {read.get('articles', 0)} ชิ้น กับเหตุผล {read.get('reasons', 0)} ข้อ "
                     "ส่งให้ AI เฉพาะข้อความข่าวกับเหตุผล ไม่ส่งราคา")
    if ai.get("locked"):
        # No session, so nothing was sent to the model and nothing was spent.
        step["input"] = f"ข่าว {read.get('articles', 0)} ชิ้น กับเหตุผล {read.get('reasons', 0)} ข้อ รออยู่ ยังไม่ได้ส่งให้ AI"
        step["output"] = ai.get("note") or "รอการเข้าสู่ระบบ"
        return result
    if ai.get("error"):
        step["output"] = ai["error"]
    else:
        dropped = ai.get("dropped", {})
        cut = f" ตัดออก {sum(dropped.values())} ข้อ ({', '.join(dropped)})" if dropped else ""
        counts = ai.get("counts") or {}
        apart = f" AI เห็นว่าข่าว {counts['unrelated']} ชิ้นไม่เกี่ยวกับเหตุผลที่จด" if counts.get("unrelated") else ""
        step["output"] = (f"ได้ข้อความที่ผ่านการตรวจ {len(ai.get('items', []))} ข้อ "
                          f"ความเห็นรายเหตุผล {len(ai.get('overview', []))} ข้อ "
                          f"และ{'ได้' if ai.get('brief') else 'ไม่ได้'}สรุปข่าวรวม{apart}{cut}")
        if ai.get("stored"):
            step["output"] += f" เป็นผลที่ AI อ่านไว้แล้วเมื่อ {ai.get('read_on')} ครั้งนี้ไม่ได้เรียกโมเดลใหม่"
        elif ai.get("state") == "called":
            used = ai.get("usage") or {}
            step["output"] = (f"เรียก AI หนึ่งครั้ง ส่งเข้า {used.get('input_tokens') or 0} โทเคน ได้คำตอบ "
                              f"{used.get('output_tokens') or 0} โทเคน " + step["output"])
    # A reason the keyword search found nothing for, but the model tied a news item to,
    # now has something to read. Reasons checked on figures keep the status the code gave them.
    read_for = {item.get("reason_id") for item in ai.get("items", [])}
    for reason in result["reasons"]:
        if reason["id"] in read_for and reason["status"] in ("no_data", "uncheckable") and reason["kind"] != "metric":
            reason["status"] = "review"
            reason["status_label"] = STATUS_LABELS["review"]
            reason["note"] = "AI พบข่าวที่เกี่ยวกับเหตุผลนี้ อ่านข่าวต้นทางประกอบก่อนเชื่อ"
    result["summary"]["reasons"] = _reasons_line(result["reasons"])
    result["limits"] = ["การจับคู่ข่าวกับบริษัทใช้คำสำคัญ ส่วน AI อ่านเฉพาะข่าวที่จับคู่ได้ และอาจอ่านผิดได้"
                        if limit == KEYWORD_LIMIT else limit for limit in result["limits"]]
    return result


# A stock the user is watching has no purchase day: the same check runs from the day they
# started watching, and every sentence this module wrote says so.
WATCHING_WORDS = (("วันที่ซื้อ", "วันที่เริ่มดู"), ("ในช่วงที่ถือ", "ในช่วงที่ดูอยู่"))


def reword_for_watching(value, _key: str = ""):
    """The same result with "the purchase day" written as "the day you started watching".

    Only sentences written by this code are touched. News items (anything with a ``url``)
    and everything the model wrote (``ai``) are returned as they are.
    """
    if isinstance(value, dict):
        if "url" in value:
            return value
        return {key: (item if key == "ai" else reword_for_watching(item, key)) for key, item in value.items()}
    if isinstance(value, list):
        return [reword_for_watching(item, _key) for item in value]
    if isinstance(value, str):
        for old, new in WATCHING_WORDS:
            value = value.replace(old, new)
    return value


__all__ = ["apply_ai", "reason_options", "check_thesis", "typed_reason_id", "reword_for_watching", "PriceDataUnavailable",
           "CHANGE_THRESHOLD", "STATUS_LABELS"]
