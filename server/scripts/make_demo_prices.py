"""Write made-up prices for the public demo.

The organiser's SET100 file may only be used inside the team, so anything an
outsider can open must run on invented numbers. This script writes a file with
the same column names. Every stock starts at 100 so nobody mistakes the values
for real prices.

The numbers are invented, but the file is shaped to show the three pictures the
comparison chart can draw:

- a stock that fell about as much as the whole market (CPALL),
- stocks that fell together with their sector while the market did not (GULF, PTTEP),
- a stock that fell far more than both its sector and the market (AOT), and one
  that fell with its sector and then some (IVL).

Which stocks sit in which sector comes from the public list in
``server/data/reference/set_sectors.json``; nothing else here is real.

    .venv/bin/python server/scripts/make_demo_prices.py
"""

import csv
import os
import random
from datetime import date, timedelta

# sector -> stocks. Each demo stock has at least three others in its sector to be compared with.
SECTORS = {
    "TRANS": ["AOT", "BEM", "BTS", "BA", "AAV"],
    "COMM": ["CPALL", "CPAXT", "CRC", "HMPRO", "BJC"],
    "ENERG": ["PTT", "PTTEP", "GULF", "OR", "TOP", "BGRIM", "RATCH"],
    "PETRO": ["IVL", "PTTGC", "GGC", "TPA"],
    "OTHER": ["ADVANC", "BDMS", "KBANK", "SCB"],
}
START, END = date(2024, 12, 2), date(2026, 11, 30)
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "demo", "prices_demo_mock.csv")

# Invented episodes: (who, first day, last day, total move over those days).
MARKET_FALL = (date(2025, 3, 3), date(2025, 4, 30), -0.12)
SECTOR_FALLS = {"ENERG": (date(2025, 9, 1), date(2025, 11, 14), -0.30),
                "PETRO": (date(2026, 6, 1), date(2026, 7, 31), -0.14)}
OWN_FALLS = {"AOT": (date(2026, 2, 2), date(2026, 4, 10), -0.30),
             "IVL": (date(2026, 6, 1), date(2026, 7, 31), -0.13)}
# How strongly a stock follows the market. CPALL follows it a little more than one to one.
BETA = {"CPALL": 1.15}


def _daily(episode, days) -> dict:
    """The same small move on every trading day of an episode, compounding to its total."""
    first, last, total = episode
    inside = [d for d in days if first <= d <= last]
    step = (1 + total) ** (1 / len(inside)) - 1
    return {d: step for d in inside}


def main() -> None:
    rng = random.Random(20261204)
    days = []
    day = START
    while day <= END:
        if day.weekday() < 5:
            days.append(day)
        day += timedelta(days=1)
    market_fall = _daily(MARKET_FALL, days)
    market = {d: rng.gauss(0, 0.005) + market_fall.get(d, 0.0) for d in days}
    sector_moves = {}
    for sector in SECTORS:
        fall = _daily(SECTOR_FALLS[sector], days) if sector in SECTOR_FALLS else {}
        sector_moves[sector] = {d: rng.gauss(0, 0.003) + fall.get(d, 0.0) for d in days}

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["date", "symbol", "totalVolume", "close", "adjClose", "marketCap", "pe", "pbv", "bvps", "dividendYield"])
        index = 0
        for sector, tickers in SECTORS.items():
            for ticker in tickers:
                index += 1
                price, shares = 100.0, 1_000_000 * (1 + index % 7)
                earnings, book, dividend = 100.0 / rng.uniform(9, 22), 100.0 / rng.uniform(0.9, 3.0), rng.uniform(1.5, 5.0)
                own_fall = _daily(OWN_FALLS[ticker], days) if ticker in OWN_FALLS else {}
                beta = BETA.get(ticker, rng.uniform(0.85, 1.1))
                for d in days:
                    move = market[d] * beta + sector_moves[sector][d] + own_fall.get(d, 0.0) + rng.gauss(0, 0.004)
                    price = max(price * (1 + move), 1.0)
                    writer.writerow([d.isoformat(), ticker, 1000, round(price, 2), round(price, 2), round(price * shares, 2),
                                     round(price / earnings, 2), round(price / book, 2), round(book, 2),
                                     round(dividend / price * 100, 2)])
    print("wrote", OUT)


if __name__ == "__main__":
    main()
