"""Write made-up prices for the public demo.

The organiser's SET100 file may only be used inside the team, so anything an
outsider can open must run on invented numbers. This script writes a small file
with the same column names. Every stock starts at 100 so nobody mistakes the
values for real prices.

    python -m server.scripts.make_demo_prices
"""

import csv
import os
import random
from datetime import date, timedelta

TICKERS = ["ADVANC", "AOT", "BDMS", "CPALL", "GULF", "IVL", "KBANK", "PTT", "PTTEP", "SCB"]
START, END = date(2024, 12, 2), date(2026, 11, 30)
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "demo", "prices_demo_mock.csv")


def main() -> None:
    rng = random.Random(20261203)
    days = []
    day = START
    while day <= END:
        if day.weekday() < 5:
            days.append(day)
        day += timedelta(days=1)
    market_moves = [rng.gauss(0.0000, 0.008) for _ in days]
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["date", "symbol", "totalVolume", "adjClose", "marketCap", "pe", "pbv", "dividendYield"])
        for index, ticker in enumerate(TICKERS):
            price, shares = 100.0, 1_000_000 * (index + 1)
            earnings, book, dividend = 100.0 / rng.uniform(9, 22), 100.0 / rng.uniform(0.9, 3.0), rng.uniform(1.5, 5.0)
            drift = rng.uniform(-0.0006, 0.0006)
            for market_move, d in zip(market_moves, days):
                price = max(price * (1 + market_move * rng.uniform(0.6, 1.3) + drift + rng.gauss(0, 0.011)), 1.0)
                writer.writerow([d.isoformat(), ticker, 1000, round(price, 2), round(price * shares, 2),
                                 round(price / earnings, 2), round(price / book, 2), round(dividend / price * 100, 2)])
    print("wrote", OUT)


if __name__ == "__main__":
    main()
