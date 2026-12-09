"""Announced results: what is read from the table, how a change is worked out, and what the check returns."""

import os
import sys
from datetime import date

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.services import fundamentals as f  # noqa: E402


def _row(**values):
    base = {"ticker": "XYZ", "period": "ไตรมาส 1/69", "announced": date(2026, 5, 1), "net_profit_mb": None,
            "prior_net_profit_mb": None, "yoy_pct": None, "revenue_mb": None, "source": "Test Post", "url": "https://x.example/1"}
    return {**base, **values}


def test_the_reported_change_wins_and_the_rest_is_worked_out_from_two_profits():
    assert f.change_pct(_row(net_profit_mb=80, prior_net_profit_mb=100)) == -20.0
    assert f.change_pct(_row(net_profit_mb=80, prior_net_profit_mb=100, yoy_pct=-7)) == -7      # as the company reported it
    assert f.change_pct(_row(net_profit_mb=-50, prior_net_profit_mb=100)) is None                # no percentage across a loss
    assert f.change_pct(_row(net_profit_mb=50, prior_net_profit_mb=-10)) is None
    assert f.change_pct(_row(net_profit_mb=50)) is None


def test_each_result_is_said_in_plain_figures_with_no_advice_and_no_forecast():
    from app.services.tiny_ai import forecasts_price, gives_advice
    cases = [
        (_row(net_profit_mb=11835, prior_net_profit_mb=16558, yoy_pct=-29), "down", "กำไรสุทธิ 11,835 ล้านบาท ลดลง 29% จากงวดเดียวกันปีก่อน"),
        (_row(net_profit_mb=-2820, prior_net_profit_mb=-1310), "loss", "ขาดทุนสุทธิ 2,820 ล้านบาท งวดเดียวกันปีก่อนขาดทุน 1,310 ล้านบาท"),
        (_row(net_profit_mb=5961, prior_net_profit_mb=-521), "up", "กำไรสุทธิ 5,961 ล้านบาท จากที่ขาดทุน 521 ล้านบาท ในงวดเดียวกันปีก่อน"),
        (_row(net_profit_mb=105, prior_net_profit_mb=100), "same", "กำไรสุทธิ 105 ล้านบาท เพิ่มขึ้น 5% จากงวดเดียวกันปีก่อน"),
        (_row(net_profit_mb=7274), "told", "กำไรสุทธิ 7,274 ล้านบาท"),
        (_row(yoy_pct=-38), "down", "กำไรสุทธิ ลดลง 38% จากงวดเดียวกันปีก่อน"),
    ]
    for row, state, text in cases:
        said = f.describe(row)
        assert (said["state"], said["text"]) == (state, text)
        assert not gives_advice(said["text"]) and not forecasts_price(said["text"])
    assert not gives_advice(f.NOTE)


def test_only_results_announced_in_the_period_are_listed_newest_first():
    told = f.summary("PTTEP", date(2026, 1, 1), date(2026, 8, 1))
    assert told["available"] is True
    assert [item["period"] for item in told["items"]] == ["6 เดือน ปี 69", "ไตรมาส 1/69"]
    first_quarter = told["items"][1]
    assert first_quarter["state"] == "down" and first_quarter["url"].startswith("https://")
    assert told["flagged"] == 1
    assert f.summary("PTTEP", date(2024, 12, 2), date(2025, 1, 31))["items"] == []        # nothing announced yet
    nothing = f.summary("NOSUCH", date(2025, 1, 1), date(2026, 1, 1))
    assert nothing == {"available": False, "items": [], "flagged": 0, "note": f.NO_DATA}


def test_every_row_of_the_table_has_a_source_and_a_figure():
    rows = f.load_results()
    assert len(rows) >= 20
    for row in rows:
        assert row["url"].startswith("https://") and row["source"] and row["period"]
        assert row["net_profit_mb"] is not None or row["yoy_pct"] is not None


def test_the_check_carries_the_announced_results(client):
    answer = client.post("/api/tiny/check", json={"ticker": "PTTEP", "bought_on": "2026-01-05", "as_of": "2026-05-11",
                                                  "reason_ids": ["dividend"], "drop_threshold_pct": 15})
    assert answer.status_code == 200
    told = answer.json()["fundamentals"]
    assert told["available"] is True and [item["period"] for item in told["items"]] == ["ไตรมาส 1/69"]
    assert told["items"][0]["state_label"] == "กำไรลดลงเกิน 20%"


def test_a_change_under_the_threshold_still_says_which_way_it_went():
    from app.services.fundamentals import state_label
    assert state_label({"state": "same", "change_pct": -12.64}) == "กำไรลดลง ไม่ถึงเกณฑ์เตือน 20%"
    assert state_label({"state": "same", "change_pct": 5.0}) == "กำไรเพิ่มขึ้นเล็กน้อย"
    assert state_label({"state": "same", "change_pct": 0}) == "กำไรใกล้เคียงปีก่อน"
    assert state_label({"state": "down", "change_pct": -30.0}) == "กำไรลดลงเกิน 20%"
