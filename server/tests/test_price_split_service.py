"""Tests for the market / own-move split.

Uses a tiny made-up price file written to a temp folder, so the tests never
need the organiser's real data and never touch the database.
"""

import os
import sys
from datetime import date

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.services.price_split_service import (  # noqa: E402
    ENV_VAR,
    PriceDataUnavailable,
    load_prices,
    market_proxy_return,
    split_move,
)

HEADER = "date,symbol,totalVolume,adjClose,marketCap\n"


@pytest.fixture
def price_file(tmp_path):
    rows = [
        # AAA: 100 -> 80 (-20%), market value 300 at the start
        "2026-06-01,AAA,1000,100,300",
        "2026-06-02,AAA,1000,95,285",
        "2026-06-30,AAA,1000,80,240",
        # BBB: 50 -> 55 (+10%), market value 100 at the start
        "2026-06-01,BBB,500,50,100",
        "2026-06-30,BBB,500,55,110",
        # CCC: suspended on the first day (volume 0, price 0), then 10 -> 10
        "2026-06-01,CCC,0,0,0",
        "2026-06-02,CCC,200,10,100",
        "2026-06-30,CCC,200,10,100",
    ]
    path = tmp_path / "prices.csv"
    path.write_text(HEADER + "\n".join(rows) + "\n", encoding="utf-8")
    return str(path)


def test_load_prices_drops_days_without_trading(price_file):
    rows = load_prices("ccc", date(2026, 6, 1), date(2026, 6, 30), path=price_file)
    assert [r.day for r in rows] == [date(2026, 6, 2), date(2026, 6, 30)]


def test_market_proxy_is_weighted_by_starting_market_value(price_file):
    value, used = market_proxy_return(date(2026, 6, 1), date(2026, 6, 30), path=price_file)
    # (-20% * 300 + 10% * 100 + 0% * 100) / 500 = -10%
    assert used == 3
    assert value == pytest.approx(-0.10)


def test_split_adds_up_to_the_stock_move(price_file):
    result = split_move("AAA", date(2026, 6, 1), date(2026, 6, 30), path=price_file)
    assert result.stock_return == pytest.approx(-0.20)
    assert result.market_return == pytest.approx(-0.10)
    assert result.own_return == pytest.approx(-0.10)
    assert result.market_return + result.own_return == pytest.approx(result.stock_return)
    assert result.as_dict()["start"] == "2026-06-01"


def test_unknown_symbol_raises_instead_of_inventing_a_number(price_file):
    with pytest.raises(PriceDataUnavailable):
        split_move("ZZZ", date(2026, 6, 1), date(2026, 6, 30), path=price_file)


def test_missing_file_setting_raises(monkeypatch):
    import app.services.price_split_service as module

    monkeypatch.delenv(ENV_VAR, raising=False)
    monkeypatch.setattr(module, "DEMO_FILE", "/nonexistent/prices.csv")
    with pytest.raises(PriceDataUnavailable):
        split_move("AAA", date(2026, 6, 1), date(2026, 6, 30))


# ---- same-sector peers -------------------------------------------------------

SECTOR_HEADER = "date,symbol,totalVolume,adjClose,marketCap,pe,pbv,dividendYield\n"


@pytest.fixture
def sector_setup(tmp_path, monkeypatch):
    import app.services.price_split_service as module

    rows = [
        # AAA falls 40%. Its peers P1..P3 fall 20%, 10%, 0% with weights 100, 100, 200.
        "2026-06-01,AAA,1,100,1000,,,", "2026-06-30,AAA,1,60,600,,,",
        "2026-06-01,P1,1,100,100,,,", "2026-06-30,P1,1,80,80,,,",
        "2026-06-01,P2,1,100,100,,,", "2026-06-30,P2,1,90,90,,,",
        "2026-06-01,P3,1,100,200,,,", "2026-06-30,P3,1,100,200,,,",
        # LONE is in a sector with only one other listed stock in the file.
        "2026-06-01,LONE,1,100,100,,,", "2026-06-30,LONE,1,90,90,,,",
        "2026-06-01,L2,1,100,100,,,", "2026-06-30,L2,1,95,95,,,",
    ]
    path = tmp_path / "prices.csv"
    path.write_text(SECTOR_HEADER + "\n".join(rows) + "\n", encoding="utf-8")
    monkeypatch.setattr(module, "_sectors", lambda: {
        "BIG": {"name_th": "ทดสอบ", "symbols": ["AAA", "P1", "P2", "P3", "NOTINFILE"]},
        "SMALL": {"name_th": "เล็ก", "symbols": ["LONE", "L2"]},
    })
    return str(path)


def test_peers_return_leaves_the_stock_itself_out(sector_setup):
    from app.services.price_split_service import peers_return

    value, peers, code, name = peers_return("AAA", date(2026, 6, 1), date(2026, 6, 30), sector_setup)
    assert peers == ("P1", "P2", "P3") and code == "BIG"
    assert value == pytest.approx((-0.20 * 100 - 0.10 * 100 + 0.0 * 200) / 400)


def test_three_parts_add_up_to_the_stock_move(sector_setup):
    split = split_move("AAA", date(2026, 6, 1), date(2026, 6, 30), sector_setup)
    assert split.group_return is not None
    assert split.market_return + split.group_return + split.company_return == pytest.approx(split.stock_return)
    assert split.company_return == pytest.approx(split.stock_return - split.peers_return)


def test_too_few_peers_means_no_sector_part(sector_setup):
    split = split_move("LONE", date(2026, 6, 1), date(2026, 6, 30), sector_setup)
    assert split.group_return is None and split.peers == ()
    assert split.market_return + split.own_return == pytest.approx(split.stock_return)


def test_stock_without_a_sector_list_still_splits_in_two(sector_setup):
    split = split_move("P1", date(2026, 6, 1), date(2026, 6, 30), sector_setup)   # sector BIG, peers AAA P2 P3
    assert split.sector_code == "BIG"
    split = split_move("L2", date(2026, 6, 1), date(2026, 6, 30), sector_setup)   # only one peer
    assert split.sector_code is None


def test_worst_window_finds_the_steepest_fall_inside_the_day_limit(tmp_path):
    from app.services.price_split_service import worst_window

    prices = [100, 110, 90, 95, 60, 80]                       # steepest fall: 110 -> 60
    rows = [f"2026-06-0{i + 1},ZED,1,{price},100,,," for i, price in enumerate(prices)]
    path = tmp_path / "w.csv"
    path.write_text(SECTOR_HEADER + "\n".join(rows) + "\n", encoding="utf-8")
    start, end, change = worst_window("ZED", 90, str(path))
    assert (start, end) == (date(2026, 6, 2), date(2026, 6, 5))
    assert change == pytest.approx(60 / 110 - 1)
    start, end, change = worst_window("ZED", 1, str(path))    # only next-day moves allowed
    assert (start, end) == (date(2026, 6, 4), date(2026, 6, 5))
    assert worst_window("NOPE", 90, str(path)) is None


def test_price_inventory_reports_counts_and_days_but_no_prices(price_file):
    from app.services.price_split_service import price_inventory

    inventory = price_inventory(price_file)
    assert inventory["mode"] == "real" and inventory["stocks"] >= 2
    assert inventory["first_day"] <= inventory["last_day"]
    assert set(inventory) == {"mode", "stocks", "first_day", "last_day"}
