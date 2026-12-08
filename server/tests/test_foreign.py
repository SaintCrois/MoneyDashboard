"""Foreign stocks: a separate folder of data, compared with a US index fund, never mixed into the Thai market."""

import csv
import os
import sys
from datetime import date, timedelta

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.services import fundamentals, price_split_service as prices  # noqa: E402

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))
import fetch_foreign  # noqa: E402

# Made-up figures for the tests only. They are not market data.
DAYS = [date(2025, 1, 6) + timedelta(days=i) for i in range(0, 140) if (date(2025, 1, 6) + timedelta(days=i)).weekday() < 5]


@pytest.fixture
def foreign_folder(tmp_path, monkeypatch):
    with open(tmp_path / "prices.csv", "w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["symbol", "date", "adjClose", "close", "totalVolume", "marketCap"])
        for i, day in enumerate(DAYS):
            stock = 100 - i * 0.4 if i < 60 else 76 + (i - 60) * 0.1       # falls 24%, then recovers a little
            market = 500 - i * 0.5 if i < 60 else 470 + (i - 60) * 0.2      # falls 6%
            writer.writerow(["NVDA", day.isoformat(), stock, stock, 1000, 0])
            writer.writerow(["SPY", day.isoformat(), market, market, 1000, 0])
    with open(tmp_path / "results.csv", "w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["ticker", "period", "announced", "net_profit_mb", "prior_net_profit_mb", "yoy_pct", "revenue_mb", "source", "url", "unit"])
        writer.writerow(["NVDA", "ไตรมาสที่จบ 26 ม.ค. 68", "2025-02-26", "1000", "2000", "", "3000", "Test filings", "https://x.example/f", "ล้านดอลลาร์"])
    monkeypatch.setenv("FOREIGN_DATA_DIR", str(tmp_path))
    return tmp_path


def test_a_foreign_stock_is_compared_with_the_us_fund_and_the_thai_market_is_untouched(foreign_folder):
    thai_market = prices.market_proxy_return(date(2025, 1, 6), date(2025, 4, 1))
    split = prices.split_move("NVDA", DAYS[0], DAYS[59])
    assert split.market_label and "SPY" in split.market_label and split.stocks_in_market_proxy == 1
    assert round(split.stock_return, 3) == round((100 - 59 * 0.4) / 100 - 1, 3)
    assert round(split.market_return, 3) == round((500 - 59 * 0.5) / 500 - 1, 3)
    assert split.peers_return is None
    assert prices.market_proxy_return(date(2025, 1, 6), date(2025, 4, 1)) == thai_market   # foreign rows never enter it
    series = prices.return_series("NVDA", DAYS[0], DAYS[59])
    assert series["peers"] is None and series["market"][-1] == pytest.approx(split.market_return * 100)
    start, end, change = prices.worst_window("NVDA", 90)
    assert start == DAYS[0] and change < -0.2


def test_with_no_folder_there_are_no_foreign_stocks(monkeypatch):
    monkeypatch.delenv("FOREIGN_DATA_DIR", raising=False)
    with pytest.raises(prices.PriceDataUnavailable):
        prices.split_move("NVDA", DAYS[0], DAYS[59])


def test_foreign_results_carry_their_own_currency(foreign_folder):
    told = fundamentals.summary("NVDA", date(2025, 1, 1), date(2025, 6, 1))
    assert told["items"][0]["text"] == "กำไรสุทธิ 1,000 ล้านดอลลาร์ ลดลง 50% จากงวดเดียวกันปีก่อน"
    assert told["items"][0]["unit"] == "ล้านดอลลาร์" and told["flagged"] == 1
    assert fundamentals.summary("PTTEP", date(2026, 1, 1), date(2026, 8, 1))["items"][1]["unit"] == "ล้านบาท"


def test_the_check_and_the_demo_list_offer_the_foreign_stock(client, foreign_folder):
    options = client.get("/api/tiny/reasons/NVDA").json()["reasons"]
    assert [o["id"] for o in options] == ["business:chips"]                       # no per-share figures for it
    answer = client.post("/api/tiny/check", json={"ticker": "NVDA", "bought_on": DAYS[0].isoformat(), "as_of": DAYS[59].isoformat(),
                                                  "reason_ids": ["business:chips"], "drop_threshold_pct": 15}).json()
    bars = {bar["key"]: bar for bar in answer["evidence"]["market"]["bars"]}
    assert "SPY" in bars["market"]["label"] and "peers" not in bars
    assert answer["fundamentals"]["items"][0]["unit"] == "ล้านดอลลาร์"
    demo = client.get("/api/tiny/demo").json()
    assert any(stock["ticker"] == "NVDA" and stock["market"] == "US" for stock in demo["stocks"])


def test_the_fetch_script_reads_the_providers_answers():
    data = {"Time Series (Daily)": {"2024-11-29": {"4. close": "1", "5. volume": "9"},
                                    "2025-01-02": {"4. close": "100", "5. volume": "9"},
                                    "2025-01-03": {"4. close": "10", "5. volume": "9"}}}
    rows = fetch_foreign.price_rows("NVDA", data)
    assert [r["date"] for r in rows] == ["2025-01-02", "2025-01-03"]               # nothing before the price data starts
    assert fetch_foreign.split_warnings(rows) == ["NVDA 2025-01-02 to 2025-01-03: close x0.10"]
    weekly = fetch_foreign.price_rows("NVDA", {"Weekly Time Series": {"2024-12-27": {"4. close": "90", "5. volume": "9"},
                                                                      "2025-01-03": {"4. close": "95", "5. volume": "9"}}})
    merged = fetch_foreign.merge_rows(weekly, rows)
    assert [r["date"] for r in merged] == ["2024-12-27", "2025-01-02", "2025-01-03"]  # weekly only before the first daily close
    income = {"quarterlyReports": [{"fiscalDateEnding": "2025-10-26", "netIncome": "3000000000", "totalRevenue": "9000000000"},
                                   {"fiscalDateEnding": "2024-10-27", "netIncome": "2000000000", "totalRevenue": "8000000000"}]}
    earnings = {"quarterlyEarnings": [{"fiscalDateEnding": "2025-10-26", "reportedDate": "2025-11-19"},
                                      {"fiscalDateEnding": "2024-10-27", "reportedDate": "2024-11-20"}]}
    results = fetch_foreign.result_rows("NVDA", income, earnings)
    assert len(results) == 1 and results[0]["prior_net_profit_mb"] == 2000.0 and results[0]["unit"] == "ล้านดอลลาร์"
    assert results[0]["period"] == "ไตรมาสที่จบ 26 ต.ค. 68"
    feed = {"feed": [
        {"title": "Nvidia beats estimates", "url": "https://x.example/1", "source": "Wire", "time_published": "20250226T210000",
         "ticker_sentiment": [{"ticker": "NVDA", "relevance_score": "0.9"}]},
        {"title": "A market wrap", "url": "https://x.example/2", "source": "Wire", "time_published": "20250226T210000",
         "ticker_sentiment": [{"ticker": "NVDA", "relevance_score": "0.05"}]},
    ]}
    assert [r["url"] for r in fetch_foreign.news_rows("NVDA", feed)] == ["https://x.example/1"]
    assert fetch_foreign.news_rows("NVDA", feed)[0]["summary"] == ""               # the outlet's own text is not kept
    tiingo = [{"date": "2024-11-29T00:00:00.000Z", "close": 1, "adjClose": 1, "volume": 5, "splitFactor": 1},
              {"date": "2025-01-02T00:00:00.000Z", "close": 200, "adjClose": 99, "volume": 5, "splitFactor": 1},
              {"date": "2025-01-03T00:00:00.000Z", "close": 100, "adjClose": 99.5, "volume": 5, "splitFactor": 2}]
    rows = fetch_foreign.tiingo_rows("NVDA", tiingo)
    assert [r["date"] for r in rows] == ["2025-01-02", "2025-01-03"]                  # nothing before the price data starts
    assert [r["adjClose"] for r in rows] == [100.0, 100.0]                             # split taken out, dividends left in
    assert [r["close"] for r in rows] == [200, 100]


def test_the_page_says_how_the_foreign_closes_were_collected(foreign_folder):
    from app.services import foreign
    assert "รายสัปดาห์" in foreign.price_note()                                    # no note left: the cautious wording
    (foreign_folder / "source.txt").write_text("tiingo", encoding="utf-8")
    assert "Tiingo" in foreign.price_note() and "รายสัปดาห์" not in foreign.price_note()
