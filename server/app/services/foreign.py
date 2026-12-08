"""Foreign stocks in the demo: where their data lives and which companies they are.

The data comes from Alpha Vantage with the team's own free key (server/scripts/fetch_foreign.py)
and is kept in a folder outside this repository, named by FOREIGN_DATA_DIR. It is not
committed: the provider's terms do not allow passing its data on. With no folder set, the
app has no foreign stocks and nothing else changes.

The folder holds three files in the formats the rest of the app already reads:
- prices.csv   daily closes (symbol, date, adjClose, close, totalVolume, marketCap)
- results.csv  announced quarterly results (the columns of data/fundamentals/results.csv, plus unit)
- news.csv     headlines with dates and links (the columns of data/news/*.csv)
"""

import os
from typing import Optional

DIR_ENV = "FOREIGN_DATA_DIR"
# The market a foreign stock is compared with: an exchange-traded fund that follows the S&P 500.
MARKET = "SPY"
MARKET_LABEL = "ตลาดสหรัฐ (กองทุน SPY ที่ตามดัชนี S&P 500)"

# The foreign companies the demo knows. Descriptions are plain facts used to pick news groups.
COMPANIES = {
    "NVDA": {"ticker": "NVDA", "name": "NVIDIA Corporation", "industry_name": "Semiconductors", "sector": "Technology",
             "description": "Designs graphics and AI chips used in data centers and gaming", "market": "US"},
    "AAPL": {"ticker": "AAPL", "name": "Apple Inc.", "industry_name": "Consumer Electronics", "sector": "Technology",
             "description": "Makes the iPhone, Mac and wearables and sells services", "market": "US"},
}


def data_dir() -> Optional[str]:
    chosen = os.getenv(DIR_ENV, "").strip()
    if not chosen:
        return None
    chosen = os.path.expanduser(chosen)
    return chosen if os.path.isdir(chosen) else None


def _file(name: str) -> Optional[str]:
    folder = data_dir()
    path = os.path.join(folder, name) if folder else None
    return path if path and os.path.isfile(path) else None


def prices_file() -> Optional[str]:
    return _file("prices.csv")


def results_file() -> Optional[str]:
    return _file("results.csv")


def news_file() -> Optional[str]:
    return _file("news.csv")


# What the page says about how the foreign closes were collected, by the source the fetch script recorded.
PRICE_NOTES = {
    "tiingo": "ราคาของหุ้นต่างประเทศเป็นราคาปิดรายวันจาก Tiingo ปรับการแตกพาร์แบบเดียวกับหุ้นไทย ",
    "alphavantage": ("ราคาของหุ้นต่างประเทศ 100 วันทำการล่าสุดเป็นรายวัน ก่อนหน้านั้นเป็นราคาปิดรายสัปดาห์ "
                     "เพราะคีย์ฟรีของ Alpha Vantage ให้ราคารายวันแค่ 100 วัน "),
}


def price_note() -> str:
    """One sentence on how the foreign closes were collected, from the note the fetch script left."""
    found = _file("source.txt")
    try:
        with open(found, encoding="utf-8") as handle:
            source = handle.read().strip()
    except (OSError, TypeError):
        source = "alphavantage"
    return PRICE_NOTES.get(source, PRICE_NOTES["alphavantage"])


def is_foreign(ticker: str) -> bool:
    return (ticker or "").strip().upper() in COMPANIES
