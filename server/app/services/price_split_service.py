"""Split a stock's move into the market's part and the company's own part.

Used by the Tiny concept: when a holding falls, show how much of the fall came
with the whole market and how much belongs to the company itself.

Data source
-----------
The organiser-provided SET100 end-of-day file (SETSMART fields). That file is
for use inside the team only. It must stay outside this repository and outside
any deployment that outsiders can reach. Its location is read from the
``SET100_EOD_CSV`` environment variable.

Every read goes through ``load_prices``. When a licensed API replaces the file,
only that function needs to change.

Rules
-----
- Never fabricate prices. Missing data raises ``PriceDataUnavailable``.
- Days with no trading (totalVolume of 0) are dropped before any calculation.
- Returns use ``adjClose`` (adjusted for splits, not for cash dividends).
- The market figure is a proxy built from the stocks in the file, weighted by
  market value at the start date. It is not the SET index.
"""

import csv
import json
import os
from dataclasses import asdict, dataclass
from datetime import date, timedelta
from functools import lru_cache
from typing import Optional

ENV_VAR = "SET100_EOD_CSV"
# Made-up prices shipped with the repository, used when the real file is not
# configured (for example on the public demo). Never real market data.
DEMO_FILE = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
                         "data", "demo", "prices_demo_mock.csv")
# How far from the requested date we accept the nearest trading day.
MAX_GAP_DAYS = 10
# Public list of which stocks sit in which SET sector (see the file for its source and date).
SECTOR_FILE = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
                           "data", "reference", "set_sectors.json")
# Fewer same-sector stocks than this in the price file and we do not report a sector part.
MIN_PEERS = 3


class PriceDataUnavailable(Exception):
    """The price file is missing, or it has no usable rows for the request."""


@dataclass(frozen=True)
class PriceRow:
    day: date
    adj_close: float
    market_cap: float
    pe: Optional[float] = None
    pbv: Optional[float] = None
    dividend_yield: Optional[float] = None
    # Unadjusted close and book value per share, when the file has them. The ratios
    # above are quoted against the unadjusted close, so per-share figures use it too.
    close: Optional[float] = None
    bvps: Optional[float] = None


@dataclass(frozen=True)
class MoveSplit:
    symbol: str
    start: date
    end: date
    stock_return: float
    market_return: float
    own_return: float
    stocks_in_market_proxy: int
    market_method: str = (
        "Proxy from the stocks in the SET100 file, weighted by market value "
        "at the start date. Not the SET index."
    )
    # Filled only when enough same-sector stocks are in the price file. Then
    # market_return + group_return + company_return == stock_return.
    # Set for a foreign stock, whose market is a fund that follows its home index.
    market_label: Optional[str] = None
    sector_code: Optional[str] = None
    sector_name: Optional[str] = None
    peers: tuple = ()
    peers_return: Optional[float] = None
    group_return: Optional[float] = None
    company_return: Optional[float] = None

    def as_dict(self) -> dict:
        data = asdict(self)
        data["start"] = self.start.isoformat()
        data["end"] = self.end.isoformat()
        return data


def _resolve_path(path: Optional[str]) -> str:
    chosen = path or os.getenv(ENV_VAR)
    if not chosen and os.path.isfile(DEMO_FILE):
        chosen = DEMO_FILE
    if not chosen:
        raise PriceDataUnavailable(
            f"Set {ENV_VAR} to the organiser's SET100 CSV file (kept outside the repository)."
        )
    chosen = os.path.expanduser(chosen)
    if not os.path.isfile(chosen):
        raise PriceDataUnavailable(f"Price file not found: {chosen}")
    return chosen


def _to_float(value: Optional[str]) -> Optional[float]:
    if value is None or value == "":
        return None
    try:
        return float(value)
    except ValueError:
        return None


@lru_cache(maxsize=4)
def _read_file(path: str, modified: float) -> dict:
    """Read the whole file once per version. ``modified`` busts the cache when the file changes."""
    by_symbol: dict = {}
    with open(path, newline="", encoding="utf-8-sig") as handle:
        for row in csv.DictReader(handle):
            volume = _to_float(row.get("totalVolume"))
            adj_close = _to_float(row.get("adjClose"))
            if not volume or volume <= 0 or adj_close is None or adj_close <= 0:
                continue
            try:
                day = date.fromisoformat((row.get("date") or "")[:10])
            except ValueError:
                continue
            symbol = (row.get("symbol") or "").strip().upper()
            if not symbol:
                continue
            by_symbol.setdefault(symbol, []).append(
                PriceRow(
                    day=day,
                    adj_close=adj_close,
                    market_cap=_to_float(row.get("marketCap")) or 0.0,
                    pe=_to_float(row.get("pe")),
                    pbv=_to_float(row.get("pbv")),
                    dividend_yield=_to_float(row.get("dividendYield")),
                    close=_to_float(row.get("close")),
                    bvps=_to_float(row.get("bvps")),
                )
            )
    for rows in by_symbol.values():
        rows.sort(key=lambda r: r.day)
    return by_symbol


def _all_prices(path: Optional[str] = None) -> dict:
    resolved = _resolve_path(path)
    return _read_file(resolved, os.path.getmtime(resolved))


def _foreign_prices() -> dict:
    """Prices of the foreign stocks, from a file outside the repository (see app.services.foreign)."""
    from app.services import foreign
    found = foreign.prices_file()
    return _read_file(found, os.path.getmtime(found)) if found else {}


def _rows(symbol: str, path: Optional[str] = None) -> list:
    """Trading rows of one stock: Thai prices first, then the foreign file."""
    symbol = symbol.strip().upper()
    return _all_prices(path).get(symbol) or _foreign_prices().get(symbol) or []


def _is_foreign(symbol: str, path: Optional[str] = None) -> bool:
    symbol = symbol.strip().upper()
    return symbol not in _all_prices(path) and symbol in _foreign_prices()


def data_mode(path: Optional[str] = None) -> str:
    """'mock' when the bundled made-up file is in use, otherwise 'real'."""
    return "mock" if os.path.abspath(_resolve_path(path)) == os.path.abspath(DEMO_FILE) else "real"


def endpoints(symbol: str, start: date, end: date, path: Optional[str] = None):
    """First trading row on or after start and last on or before end, or None."""
    rows = _rows(symbol, path)
    return _endpoints(rows, start, end) if rows else None


def load_prices(symbol: str, start: date, end: date, path: Optional[str] = None) -> list:
    """Trading-day rows for one symbol between two dates, oldest first."""
    return [r for r in _rows(symbol, path) if start <= r.day <= end]


def _first_on_or_after(rows: list, day: date) -> Optional[PriceRow]:
    limit = day + timedelta(days=MAX_GAP_DAYS)
    for r in rows:
        if day <= r.day <= limit:
            return r
    return None


def _last_on_or_before(rows: list, day: date) -> Optional[PriceRow]:
    limit = day - timedelta(days=MAX_GAP_DAYS)
    for r in reversed(rows):
        if limit <= r.day <= day:
            return r
    return None


def _endpoints(rows: list, start: date, end: date):
    first, last = _first_on_or_after(rows, start), _last_on_or_before(rows, end)
    if first is None or last is None or last.day <= first.day:
        return None
    return first, last


def market_proxy_return(start: date, end: date, path: Optional[str] = None) -> tuple:
    """Return of the market proxy and how many stocks it used."""
    weighted, total_weight, used = 0.0, 0.0, 0
    for rows in _all_prices(path).values():
        ends = _endpoints(rows, start, end)
        if ends is None:
            continue
        first, last = ends
        if first.market_cap <= 0:
            continue
        weighted += (last.adj_close / first.adj_close - 1) * first.market_cap
        total_weight += first.market_cap
        used += 1
    if used == 0 or total_weight <= 0:
        raise PriceDataUnavailable(f"No stocks with prices between {start} and {end}.")
    return weighted / total_weight, used


@lru_cache(maxsize=64)
def _worst_window(resolved: str, modified: float, symbol: str, max_days: int):
    rows = _read_file(resolved, modified).get(symbol, [])
    worst = None
    for i, first in enumerate(rows):
        for last in rows[i + 1:i + 1 + max_days]:
            change = last.adj_close / first.adj_close - 1
            if worst is None or change < worst[2]:
                worst = (first.day, last.day, change)
    return worst


def worst_window(symbol: str, max_days: int = 90, path: Optional[str] = None) -> Optional[tuple]:
    """The steepest fall of a stock within ``max_days`` trading days: (start, end, return), or None.

    The demo offers this window as a ready-made example. It is found from whichever
    price file is in use, so it is right for the made-up prices as well as the real ones.
    """
    symbol = symbol.strip().upper()
    if _is_foreign(symbol, path):
        from app.services import foreign
        found = foreign.prices_file()
        return _worst_window(found, os.path.getmtime(found), symbol, max_days)
    resolved = _resolve_path(path)
    return _worst_window(resolved, os.path.getmtime(resolved), symbol, max_days)


def price_inventory(path: Optional[str] = None) -> dict:
    """What the price file in use holds: how many stocks and which days. No prices."""
    prices = _all_prices(path)
    days = [row.day for rows in prices.values() for row in (rows[0], rows[-1])] if prices else []
    return {
        "mode": data_mode(path),
        "stocks": len(prices),
        "first_day": min(days).isoformat() if days else None,
        "last_day": max(days).isoformat() if days else None,
    }


def sector_inventory() -> dict:
    """Which sector lists are recorded, where they came from and when they were read."""
    if not os.path.isfile(SECTOR_FILE):
        return {"sectors": [], "source": None, "read_on": None}
    with open(SECTOR_FILE, encoding="utf-8") as handle:
        doc = json.load(handle)
    return {"sectors": [{"code": code, "name": sector.get("name_th", code), "stocks": len(sector.get("symbols", []))}
                        for code, sector in doc.get("sectors", {}).items()],
            "source": doc.get("source"), "read_on": doc.get("read_on")}


@lru_cache(maxsize=1)
def _sectors() -> dict:
    if not os.path.isfile(SECTOR_FILE):
        return {}
    with open(SECTOR_FILE, encoding="utf-8") as handle:
        return json.load(handle).get("sectors", {})


def sector_of(symbol: str) -> Optional[tuple]:
    """(sector code, Thai name, member symbols) for a stock, or None when we have no list for it."""
    symbol = symbol.strip().upper()
    for code, sector in _sectors().items():
        if symbol in sector.get("symbols", []):
            return code, sector.get("name_th", code), list(sector["symbols"])
    return None


def peers_return(symbol: str, start: date, end: date, path: Optional[str] = None) -> Optional[tuple]:
    """Return of the other stocks in the same sector that are in the price file.

    The stock itself is left out, otherwise a large stock would mostly be compared with itself.
    Returns (return, peer symbols used, sector code, sector name), or None when there are too few peers.
    """
    found = sector_of(symbol)
    if found is None:
        return None
    code, name, members = found
    prices = _all_prices(path)
    weighted, total_weight, used = 0.0, 0.0, []
    for member in members:
        if member == symbol.strip().upper() or member not in prices:
            continue
        ends = _endpoints(prices[member], start, end)
        if ends is None or ends[0].market_cap <= 0:
            continue
        first, last = ends
        weighted += (last.adj_close / first.adj_close - 1) * first.market_cap
        total_weight += first.market_cap
        used.append(member)
    if len(used) < MIN_PEERS or total_weight <= 0:
        return None
    return weighted / total_weight, tuple(used), code, name


def split_move(symbol: str, start: date, end: date, path: Optional[str] = None) -> MoveSplit:
    """How much of the stock's move came with the market, and how much is its own."""
    symbol = symbol.strip().upper()
    rows = _rows(symbol, path)
    if not rows:
        raise PriceDataUnavailable(f"No prices for {symbol} in the file.")
    ends = _endpoints(rows, start, end)
    if ends is None:
        raise PriceDataUnavailable(f"{symbol} has no trading days near {start} and {end}.")
    first, last = ends
    stock_return = last.adj_close / first.adj_close - 1
    if _is_foreign(symbol, path):
        # A foreign stock is compared with a fund that follows its home index, never with Thai stocks.
        from app.services import foreign
        market_rows = _foreign_prices().get(foreign.MARKET, [])
        market_ends = _endpoints(market_rows, first.day, last.day) if market_rows else None
        if market_ends is None:
            raise PriceDataUnavailable(f"No {foreign.MARKET} prices between {first.day} and {last.day}.")
        market_return = market_ends[1].adj_close / market_ends[0].adj_close - 1
        return MoveSplit(symbol=symbol, start=first.day, end=last.day, stock_return=stock_return,
                         market_return=market_return, own_return=stock_return - market_return,
                         stocks_in_market_proxy=1, market_method=foreign.MARKET_LABEL, market_label=foreign.MARKET_LABEL)
    market_return, used = market_proxy_return(first.day, last.day, path)
    base = dict(symbol=symbol, start=first.day, end=last.day, stock_return=stock_return,
                market_return=market_return, own_return=stock_return - market_return,
                stocks_in_market_proxy=used)
    group = peers_return(symbol, first.day, last.day, path)
    if group is None:
        return MoveSplit(**base)
    peer_return, peers, code, name = group
    return MoveSplit(**base, sector_code=code, sector_name=name, peers=peers, peers_return=peer_return,
                     group_return=peer_return - market_return, company_return=stock_return - peer_return)


def _weighted(prices: dict, members, first_day: date, day: date, skip: str = "") -> Optional[float]:
    """Market-value-weighted return from first_day to day of the given stocks that traded on both days."""
    weighted = total = 0.0
    for symbol in members:
        if symbol == skip:
            continue
        by_day = prices.get(symbol)
        if not by_day:
            continue
        start, now = by_day.get(first_day), by_day.get(day)
        if start is None or now is None or start.market_cap <= 0:
            continue
        weighted += (now.adj_close / start.adj_close - 1) * start.market_cap
        total += start.market_cap
    return weighted / total if total > 0 else None


@lru_cache(maxsize=4)
def _by_day(path: str, modified: float) -> dict:
    """symbol -> {day -> row}, for looking one day up without scanning."""
    return {symbol: {row.day: row for row in rows} for symbol, rows in _read_file(path, modified).items()}


def return_series(symbol: str, start: date, end: date, path: Optional[str] = None, points: int = 48) -> dict:
    """How the stock, its same-sector peers and the market moved since ``start``, at up to ``points`` days.

    Every value is a return since the first day, in percent: the shape of the move, not a price.
    The last point is taken from ``split_move`` so the chart ends on the same figures as the comparison.
    """
    symbol = symbol.strip().upper()
    split = split_move(symbol, start, end, path)
    if split.market_label is not None:
        return _foreign_series(symbol, split, points)
    resolved = _resolve_path(path)
    prices = _by_day(resolved, os.path.getmtime(resolved))
    rows = load_prices(symbol, split.start, split.end, path)
    step = max(1, len(rows) // points)
    picked = rows[::step]
    if picked[-1].day != rows[-1].day:
        picked.append(rows[-1])
    sector = sector_of(symbol)
    members = sector[2] if sector and split.peers_return is not None else []
    first = rows[0]
    days, stock, market, peers = [], [], [], []
    for row in picked:
        days.append(row.day.isoformat())
        stock.append((row.adj_close / first.adj_close - 1) * 100)
        whole = _weighted(prices, prices.keys(), first.day, row.day)
        market.append(None if whole is None else whole * 100)
        if members:
            group = _weighted(prices, members, first.day, row.day, skip=symbol)
            peers.append(None if group is None else group * 100)
    stock[-1], market[-1] = split.stock_return * 100, split.market_return * 100
    if members:
        peers[-1] = split.peers_return * 100
    return {"days": days, "stock": stock, "market": market, "peers": peers if members else None}


def _foreign_series(symbol: str, split: MoveSplit, points: int) -> dict:
    """The series for a foreign stock: the stock and its home market fund, no sector peers."""
    from app.services import foreign
    rows = [r for r in _foreign_prices().get(symbol, []) if split.start <= r.day <= split.end]
    market = {r.day: r for r in _foreign_prices().get(foreign.MARKET, [])}
    step = max(1, len(rows) // points)
    picked = rows[::step]
    if picked[-1].day != rows[-1].day:
        picked.append(rows[-1])
    first, base = rows[0], market.get(rows[0].day)
    days, stock, moved = [], [], []
    for row in picked:
        days.append(row.day.isoformat())
        stock.append((row.adj_close / first.adj_close - 1) * 100)
        now = market.get(row.day)
        moved.append(None if base is None or now is None else (now.adj_close / base.adj_close - 1) * 100)
    stock[-1], moved[-1] = split.stock_return * 100, split.market_return * 100
    return {"days": days, "stock": stock, "market": moved, "peers": None}


def first_day_at_or_below(symbol: str, start: date, end: date, drop_pct: float, path: Optional[str] = None) -> Optional[date]:
    """The first trading day on which the stock was down by ``drop_pct`` percent or more since ``start``."""
    rows = load_prices(symbol.strip().upper(), start, end, path)
    if not rows:
        return None
    floor = rows[0].adj_close * (1 - abs(drop_pct) / 100)
    return next((row.day for row in rows[1:] if row.adj_close <= floor), None)


def first_day_at_or_above(symbol: str, start: date, end: date, rise_pct: float, path: Optional[str] = None) -> Optional[date]:
    """The first trading day on which the stock was up by ``rise_pct`` percent or more since ``start``."""
    rows = load_prices(symbol.strip().upper(), start, end, path)
    if not rows:
        return None
    ceiling = rows[0].adj_close * (1 + abs(rise_pct) / 100)
    return next((row.day for row in rows[1:] if row.adj_close >= ceiling), None)
