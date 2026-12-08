"""Fetch foreign-stock data from Alpha Vantage with the team's own key, into a folder outside the repo.

    ALPHAVANTAGE_API_KEY=...   in .env (never in chat, never in the repository)
    FOREIGN_DATA_DIR=~/Downloads/TINY_FOREIGN   where the files go (also in .env)

    python -m server.scripts.fetch_foreign                 # NVDA and AAPL, plus SPY for the market
    python -m server.scripts.fetch_foreign NVDA            # one stock
    python -m server.scripts.fetch_foreign --prices-only   # prices only (Tiingo), keep the results already fetched

Prices come from Tiingo when TIINGO_API_KEY is set (full daily history on the free key),
otherwise from Alpha Vantage (100 daily closes, then weekly). Results always come from Alpha Vantage.

The free key allows about 25 calls a day; this uses 4 per stock plus 2 for SPY. Headlines come from
Thai outlets instead (the provider's news endpoint is paid); add --news to try it anyway.
Writes prices.csv, results.csv and news.csv (see app/services/foreign.py), then the news can be
loaded with `python -m server.scripts.import_news <folder>/news.csv`.
Nothing here is committed: the provider's terms do not allow passing its data on.
"""

import csv
import json
import os
import sys
import time
from datetime import date, datetime, timedelta
from urllib.parse import urlencode
from urllib.request import Request, urlopen

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.services import foreign  # noqa: E402

BASE = "https://www.alphavantage.co/query"
KEY_ENV = "ALPHAVANTAGE_API_KEY"
TIINGO_ENV = "TIINGO_API_KEY"
TIINGO_BASE = "https://api.tiingo.com/tiingo/daily/{symbol}/prices"
SINCE = date(2024, 12, 1)
PAUSE_SECONDS = 13          # the free key allows a few calls a minute
THAI_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."]


class ProviderRefused(RuntimeError):
    """The provider answered with a note instead of data (limit reached, premium only, bad key)."""


def thai_day(day: date) -> str:
    return f"{day.day} {THAI_MONTHS[day.month - 1]} {(day.year + 543) % 100:02d}"


def _call(params: dict, key: str) -> dict:
    url = BASE + "?" + urlencode({**params, "apikey": key})
    with urlopen(Request(url, headers={"User-Agent": "tiny-prototype/1.0"}), timeout=60) as response:
        data = json.loads(response.read().decode("utf-8"))
    for note in ("Information", "Note", "Error Message"):
        if note in data and len(data) == 1:
            raise ProviderRefused(f"{params.get('function')}: {data[note][:200]}")
    return data


def price_rows(symbol: str, data: dict) -> list:
    """Closes since SINCE, oldest first, in the columns the price service reads (daily or weekly answer)."""
    series = data.get("Time Series (Daily)") or data.get("Weekly Time Series") or {}
    rows = []
    for day, values in sorted(series.items()):
        if date.fromisoformat(day) < SINCE:
            continue
        close = float(values["4. close"])
        rows.append({"symbol": symbol, "date": day, "adjClose": close, "close": close,
                     "totalVolume": values.get("5. volume", "0"), "marketCap": 0})
    return rows


def tiingo_rows(symbol: str, data: list) -> list:
    """Daily closes from Tiingo, in the columns the price service reads.

    adjClose here is adjusted for splits only, the same as the Thai price file (which does not
    adjust for cash dividends), so foreign and Thai moves are measured the same way. Tiingo's own
    adjClose also takes dividends out, which would make a foreign stock look a little better.
    """
    items = []
    for item in data if isinstance(data, list) else []:
        day = (item.get("date") or "")[:10]
        try:
            date.fromisoformat(day)
        except ValueError:
            continue
        items.append((day, item))
    items.sort()
    rows, later_splits = [], 1.0
    for day, item in reversed(items):
        close = item.get("close")
        if close is not None and day >= SINCE.isoformat():
            rows.append({"symbol": symbol, "date": day, "adjClose": round(close / later_splits, 6), "close": close,
                         "totalVolume": item.get("volume") or 0, "marketCap": 0})
        later_splits *= float(item.get("splitFactor") or 1.0)
    return list(reversed(rows))


def _tiingo(symbol: str, key: str) -> list:
    url = TIINGO_BASE.format(symbol=symbol.lower()) + "?" + urlencode({"startDate": SINCE.isoformat()})
    request = Request(url, headers={"User-Agent": "tiny-prototype/1.0", "Authorization": f"Token {key}",
                                    "Content-Type": "application/json"})
    with urlopen(request, timeout=60) as response:
        data = json.loads(response.read().decode("utf-8"))
    if isinstance(data, dict):
        raise ProviderRefused(f"Tiingo {symbol}: {str(data.get('detail', data))[:200]}")
    return data


def merge_rows(weekly: list, daily: list) -> list:
    """Weekly closes up to the first daily one, then daily closes.

    The free key gives the last 100 trading days daily and the full history only weekly, so the
    older part of the period is one close a week. The page says so on every foreign check.
    """
    first_daily = daily[0]["date"] if daily else "9999-12-31"
    return [row for row in weekly if row["date"] < first_daily] + daily


def split_warnings(rows: list) -> list:
    """Days when the close jumped as a stock split would make it. TIME_SERIES_DAILY is not adjusted."""
    found = []
    for before, after in zip(rows, rows[1:]):
        ratio = after["close"] / before["close"]
        if ratio < 0.6 or ratio > 1.7:
            found.append(f"{after['symbol']} {before['date']} to {after['date']}: close x{ratio:.2f}")
    return found


def result_rows(symbol: str, income: dict, earnings: dict) -> list:
    """Quarterly net income and revenue, each with the day it was reported and the same quarter a year before."""
    reported = {q.get("fiscalDateEnding"): q.get("reportedDate") for q in earnings.get("quarterlyEarnings", [])}
    quarters = {}
    for q in income.get("quarterlyReports", []):
        try:
            quarters[date.fromisoformat(q["fiscalDateEnding"])] = q
        except (KeyError, ValueError):
            continue

    def number(value):
        try:
            return float(value) / 1_000_000
        except (TypeError, ValueError):
            return None

    rows = []
    for end, q in sorted(quarters.items()):
        announced = reported.get(q["fiscalDateEnding"])
        if not announced or date.fromisoformat(announced) < SINCE:
            continue
        year_before = next((other for day, other in quarters.items() if abs((end - timedelta(days=365) - day).days) <= 20), None)
        now = number(q.get("netIncome"))
        if now is None:
            continue
        before = number(year_before.get("netIncome")) if year_before else None
        rows.append({"ticker": symbol, "period": f"ไตรมาสที่จบ {thai_day(end)}", "announced": announced,
                     "net_profit_mb": round(now, 1), "prior_net_profit_mb": "" if before is None else round(before, 1),
                     "yoy_pct": "", "revenue_mb": "" if number(q.get("totalRevenue")) is None else round(number(q.get("totalRevenue")), 1),
                     "source": "งบที่ยื่นต่อ SEC (ผ่าน Alpha Vantage)",
                     "url": f"https://www.sec.gov/edgar/browse/?CIK={symbol}", "unit": "ล้านดอลลาร์"})
    return rows


def news_rows(symbol: str, data: dict, min_relevance: float = 0.3) -> list:
    """Headlines that are about this company (by the provider's relevance score), with date, outlet and link."""
    rows = []
    for item in data.get("feed", []):
        scores = [float(t.get("relevance_score", 0)) for t in item.get("ticker_sentiment", []) if t.get("ticker") == symbol]
        if not scores or max(scores) < min_relevance:
            continue
        try:
            published = datetime.strptime(item["time_published"][:8], "%Y%m%d").date()
        except (KeyError, ValueError):
            continue
        title, url, source = (item.get("title") or "").strip(), (item.get("url") or "").strip(), (item.get("source") or "").strip()
        if published < SINCE or len(title) < 5 or not url.startswith("http") or len(source) < 2:
            continue
        # The provider's summary is the outlet's own text, so it is not kept.
        rows.append({"published": published.isoformat(), "source": source[:120], "title": title[:500], "url": url, "summary": ""})
    return rows


def _write(path: str, rows: list, columns: list) -> None:
    with open(path, "w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=columns)
        writer.writeheader()
        writer.writerows(rows)


def main() -> int:
    key = os.getenv(KEY_ENV, "").strip()
    tiingo = os.getenv(TIINGO_ENV, "").strip()
    folder = os.path.expanduser(os.getenv(foreign.DIR_ENV, "").strip() or "~/Downloads/TINY_FOREIGN")
    prices_only = "--prices-only" in sys.argv
    if not tiingo and not key:
        print(f"Set {TIINGO_ENV} or {KEY_ENV} in .env first.")
        return 1
    if not key and not prices_only:
        print(f"Announced results need {KEY_ENV}; add --prices-only to fetch prices from Tiingo alone.")
        return 1
    os.makedirs(folder, exist_ok=True)
    symbols = [s.upper() for s in sys.argv[1:] if not s.startswith("--")] or list(foreign.COMPANIES)
    prices, results, news = [], [], []
    for symbol in symbols + [foreign.MARKET]:
        if tiingo:
            # Tiingo's free key gives full daily history, adjusted for splits and dividends.
            rows = tiingo_rows(symbol, _tiingo(symbol, tiingo))
            print(f"{symbol}: {len(rows)} daily closes from Tiingo")
        else:
            # Alpha Vantage's outputsize=full is a paid feature, so: the last 100 days daily, and the rest weekly.
            daily = price_rows(symbol, _call({"function": "TIME_SERIES_DAILY", "symbol": symbol, "outputsize": "compact"}, key))
            time.sleep(PAUSE_SECONDS)
            weekly = price_rows(symbol, _call({"function": "TIME_SERIES_WEEKLY", "symbol": symbol}, key))
            rows = merge_rows(weekly, daily)
            print(f"{symbol}: {len(rows)} closes ({len(rows) - len(daily)} weekly, then {len(daily)} daily from {daily[0]['date'] if daily else '-'})")
            for warning in split_warnings(rows):
                print("  check for a split:", warning)
            time.sleep(PAUSE_SECONDS)
        prices.extend(rows)
        if symbol == foreign.MARKET or prices_only:
            continue
        income = _call({"function": "INCOME_STATEMENT", "symbol": symbol}, key)
        time.sleep(PAUSE_SECONDS)
        earnings = _call({"function": "EARNINGS", "symbol": symbol}, key)
        time.sleep(PAUSE_SECONDS)
        found = result_rows(symbol, income, earnings)
        results.extend(found)
        print(f"{symbol}: {len(found)} announced quarters")
        if "--news" in sys.argv:
            # The news endpoint is paid on the free key; it is tried only when asked for.
            try:
                feed = _call({"function": "NEWS_SENTIMENT", "tickers": symbol, "time_from": SINCE.strftime("%Y%m%dT0000"),
                              "sort": "RELEVANCE", "limit": "1000"}, key)
                items = news_rows(symbol, feed)
                news.extend(items)
                print(f"{symbol}: {len(items)} headlines")
            except ProviderRefused as exc:
                print(f"{symbol}: no headlines ({exc})")
            time.sleep(PAUSE_SECONDS)
    _write(os.path.join(folder, "prices.csv"), prices, ["symbol", "date", "adjClose", "close", "totalVolume", "marketCap"])
    with open(os.path.join(folder, "source.txt"), "w", encoding="utf-8") as handle:
        handle.write("tiingo" if tiingo else "alphavantage")
    if not prices_only:
        _write(os.path.join(folder, "results.csv"), results,
               ["ticker", "period", "announced", "net_profit_mb", "prior_net_profit_mb", "yoy_pct", "revenue_mb", "source", "url", "unit"])
    unique = list({row["url"]: row for row in news}.values())
    if unique:
        _write(os.path.join(folder, "news.csv"), unique[:500], ["published", "source", "title", "url", "summary"])
    print(f"wrote {folder}: {len(prices)} price rows, {len(results)} results, {min(len(unique), 500)} headlines")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
