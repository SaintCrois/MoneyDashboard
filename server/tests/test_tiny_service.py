"""Tests for Tiny's reason options and the thesis check. No database, no real prices."""

import os
import sys
from datetime import date

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.services.tiny_service import (  # noqa: E402
    DISCLAIMER,
    STATUS_LABELS,
    apply_ai,
    check_thesis,
    reason_options,
    typed_reason_id,
)

AOT = {"ticker": "AOT", "name": "Airports of Thailand", "industry_name": "Tourism",
       "sector": "Transportation & Logistics", "description": ""}

HEADER = "date,symbol,totalVolume,adjClose,marketCap,pe,pbv,dividendYield\n"


@pytest.fixture
def price_file(tmp_path):
    rows = [
        # AOT falls 20%; dividend yield drops from 4.0 to 2.0, P/E falls
        "2026-06-01,AOT,1000,100,300,20,2.0,4.0",
        "2026-06-30,AOT,1000,80,240,16,1.6,2.0",
        # BBB rises 10%
        "2026-06-01,BBB,500,50,100,10,1.0,3.0",
        "2026-06-30,BBB,500,55,110,11,1.1,3.0",
        # CCC flat, and has no dividend figure
        "2026-06-01,CCC,200,10,100,8,0.9,",
        "2026-06-30,CCC,200,10,100,8,0.9,",
    ]
    path = tmp_path / "prices.csv"
    path.write_text(HEADER + "\n".join(rows) + "\n", encoding="utf-8")
    return str(path)


def _article(i, title, day, summary=""):
    return {"id": i, "title": title, "summary": summary, "source": "test", "url": f"http://x/{i}",
            "published_at": f"{day}T08:00:00"}


ARTICLES = [
    _article(1, "AOT passenger numbers fall at main airport", "2026-06-10"),
    _article(2, "Tourism arrivals and flight bookings recover", "2026-06-15"),
    _article(3, "AOT wins award", "2026-05-01"),            # before the purchase, must be ignored
    _article(4, "Completely unrelated cooking story", "2026-06-12"),
]


def test_reason_options_fit_the_company():
    ids = [r["id"] for r in reason_options(AOT)]
    assert "business:tourism" in ids
    assert "business:banking" not in ids
    assert {"dividend", "cheap_pe", "cheap_pbv"} <= set(ids)
    assert all(r["how_checked"] for r in reason_options(AOT))


def test_check_reports_the_rule_and_the_three_evidence_levels(price_file):
    result = check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), ["dividend", "business:tourism", "hype"],
                          15, ARTICLES, path=price_file)
    assert result["rule"]["hit"] is True
    assert result["rule"]["change_pct"] == pytest.approx(-20)

    market = result["evidence"]["market"]
    assert [bar["key"] for bar in market["bars"]] == ["stock", "market"]
    assert market["gaps"][0]["points"] == pytest.approx(market["stock_pct"] - market["market_pct"])

    named = [n["id"] for n in result["evidence"]["relevance"]["news"]]
    assert named == [1]                                      # article 3 predates the purchase

    assert any(i["group"] == "tourism" for i in result["evidence"]["potential_impact"])
    assert all(i["assumption"] for i in result["evidence"]["potential_impact"])
    assert result["disclaimer"] == DISCLAIMER


def test_metric_reason_is_flagged_only_when_it_moves_the_unfavourable_way(price_file):
    result = check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), ["dividend", "cheap_pe"], 15, [], path=price_file)
    by_id = {r["id"]: r for r in result["reasons"]}
    assert by_id["dividend"]["status"] == "changed"          # dividend per share fell from 4.00 to 1.60
    assert by_id["dividend"]["at_buy"] == 4.0 and by_id["dividend"]["latest"] == 1.6
    assert by_id["dividend"]["ratio_at_buy"] == 4.0 and by_id["dividend"]["ratio_latest"] == 2.0
    assert by_id["cheap_pe"]["status"] == "same"             # earnings per share stayed at 5.00


def test_missing_figures_are_reported_as_no_data(price_file):
    company = {"ticker": "CCC", "name": "C Co", "industry_name": "", "sector": "", "description": ""}
    result = check_thesis(company, date(2026, 6, 1), date(2026, 6, 30), ["dividend"], 15, [], path=price_file)
    assert result["reasons"][0]["status"] == "no_data"
    assert result["rule"]["hit"] is False


def test_business_reason_lists_news_without_judging_it(price_file):
    result = check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), ["business:tourism"], 15, ARTICLES, path=price_file)
    reason = result["reasons"][0]
    assert reason["status"] == "review"
    assert {n["id"] for n in reason["news"]} == {1, 2}


def test_hype_reason_is_marked_uncheckable(price_file):
    result = check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), ["hype"], 15, [], path=price_file)
    assert result["reasons"][0]["status"] == "uncheckable"


def test_no_advice_words_in_the_output(price_file):
    result = check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), ["dividend", "business:tourism", "hype"],
                          15, ARTICLES, path=price_file)
    text = str({k: v for k, v in result.items() if k != "disclaimer"})
    for word in ("ควรซื้อ", "ควรขาย", "ควรถือ", "แนะนำให้ซื้อ", "แนะนำให้ขาย"):
        assert word not in text


def test_status_labels_describe_evidence_and_never_sound_like_holding_advice(price_file):
    result = check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), ["dividend", "cheap_pe", "hype"], 15, [], path=price_file)
    labels = {r["id"]: r["status_label"] for r in result["reasons"]}
    assert labels["cheap_pe"] == "ยังไม่พบข้อมูลที่ขัดกับเหตุผลนี้"
    assert labels["hype"] == "ไทนี่ตรวจข้อนี้ให้ไม่ได้"
    assert all(r["data_date"] == "2026-06-30" for r in result["reasons"])
    for label in STATUS_LABELS.values():
        assert "เหมือนเดิม" not in label and "ถือ" not in label


def test_a_reason_the_user_typed_is_kept_as_typed_and_not_judged(price_file):
    reason_id = typed_reason_id("  เพื่อนที่ทำงานสนามบินบอกว่าคนเยอะขึ้น  ")
    result = check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), [reason_id], 15, [], path=price_file)
    reason = result["reasons"][0]
    assert reason["text"] == "เพื่อนที่ทำงานสนามบินบอกว่าคนเยอะขึ้น"
    assert reason["kind"] == "typed" and reason["status"] == "uncheckable"


def test_market_figures_are_worded_as_a_comparison(price_file):
    result = check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), [], 15, [], path=price_file)
    market = result["evidence"]["market"]
    assert market["explain"].startswith("ในช่วงเดียวกัน AOT ลง 20.0%") and "เทียบกับตลาด" in market["explain"]
    assert market["how_calculated"]


def test_every_reason_option_offered_can_be_checked():
    options = reason_options(AOT)
    assert options and all(o["checkable"] is True for o in options)
    assert "hype" not in [o["id"] for o in options]


def test_trace_lists_every_step_with_its_source_and_who_did_it(price_file):
    result = check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), ["dividend", "business:tourism"], 15,
                          ARTICLES, path=price_file)
    trace = result["trace"]
    assert [step["step"] for step in trace] == list(range(1, len(trace) + 1))
    assert all(step["source"] and step["by"] in ("code", "ai") for step in trace)
    assert trace[0]["output"] == "มีราคา 2 วัน"
    assert trace[3]["input"] == "ข่าวทั้งหมด 4 ข่าว" and trace[3]["output"] == "อยู่ในช่วงนี้ 3 ข่าว จาก 1 สำนัก (test)"
    assert [row["reason"] for row in trace[5]["output"]] == [r["text"] for r in result["reasons"]]


def test_trace_does_not_claim_ai_work_that_has_not_been_built(price_file):
    result = check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), ["dividend"], 15, ARTICLES, path=price_file)
    ai_steps = [step for step in result["trace"] if step["by"] == "ai"]
    assert len(ai_steps) == 1 and "ยังไม่ทำงาน" in ai_steps[0]["output"]


def test_trace_carries_no_raw_rows_from_the_price_file(price_file):
    result = check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), ["dividend"], 15, ARTICLES, path=price_file)
    text = str(result["trace"])
    for raw in ("adjClose", "adj_close", "marketCap", "market_cap", "totalVolume"):
        assert raw not in text


def test_the_move_is_shown_as_a_comparison_and_never_as_a_cause(price_file):
    result = check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), [], 15, [], path=price_file)
    market = result["evidence"]["market"]
    assert [bar["key"] for bar in market["bars"]] == ["stock", "market"]   # no same-sector peers in this file
    assert market["bars"][0]["pct"] == pytest.approx(market["stock_pct"])
    assert market["group"] is None
    assert "ไม่ใช่คำอธิบายสาเหตุ" in market["caution"]
    said = market["explain"] + result["summary"]["move"] + str(result["trace"][1])
    for causal in ("เพราะ", "ส่วนของบริษัทเอง", "ตัวบริษัทเอง", "มาจาก"):
        assert causal not in said, causal


def test_gaps_are_worded_by_direction():
    from app.services.tiny_service import _versus
    assert _versus(-30.0, -12.5) == "ลงมากกว่า 17.5 จุด"
    assert _versus(-5.0, -12.0) == "ลงน้อยกว่า 7.0 จุด"
    assert _versus(8.0, 3.0) == "ขึ้นมากกว่า 5.0 จุด"
    assert _versus(4.0, -6.0) == "สูงกว่า 10.0 จุด"
    assert _versus(-6.0, 4.0) == "ต่ำกว่า 10.0 จุด"
    assert _versus(2.0, 2.01) == "ขยับเท่ากัน"


RATIO_HEADER = "date,symbol,totalVolume,close,adjClose,marketCap,pe,pbv,bvps,dividendYield\n"


def _ratio_file(tmp_path, rows):
    path = tmp_path / "ratios.csv"
    path.write_text(RATIO_HEADER + "\n".join(rows) + "\n", encoding="utf-8")
    return str(path)


def test_a_yield_that_rose_only_because_the_price_fell_is_not_counted_as_a_change(tmp_path):
    # Price halves, dividend per share stays at 2.00, so the yield doubles from 2% to 4%.
    path = _ratio_file(tmp_path, ["2026-06-01,AOT,1,100,100,300,20,2.0,50,2.0", "2026-06-30,AOT,1,50,50,150,10,1.0,50,4.0",
                                  "2026-06-01,BBB,1,10,10,100,10,1,10,3", "2026-06-30,BBB,1,10,10,100,10,1,10,3"])
    result = check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), ["dividend", "cheap_pe", "cheap_pbv"], 15, [], path=path)
    by_id = {r["id"]: r for r in result["reasons"]}
    assert by_id["dividend"]["status"] == "same" and by_id["dividend"]["at_buy"] == by_id["dividend"]["latest"] == 2.0
    assert by_id["cheap_pe"]["status"] == "same" and by_id["cheap_pe"]["latest"] == 5.0
    assert by_id["cheap_pbv"]["latest"] == 50.0               # taken from the file's book value per share


def test_falling_profit_is_caught_even_when_the_price_ratio_looks_cheaper(tmp_path):
    # Price falls 20% while earnings per share halve: P/E rises from 10 to 16.
    path = _ratio_file(tmp_path, ["2026-06-01,AOT,1,100,100,300,10,2.0,50,2.0", "2026-06-30,AOT,1,80,80,240,16,1.6,50,2.5",
                                  "2026-06-01,BBB,1,10,10,100,10,1,10,3", "2026-06-30,BBB,1,10,10,100,10,1,10,3"])
    result = check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), ["cheap_pe"], 15, [], path=path)
    assert result["reasons"][0]["status"] == "changed"
    assert result["reasons"][0]["at_buy"] == 10.0 and result["reasons"][0]["latest"] == 5.0


def test_a_missing_latest_pe_is_reported_as_a_change_to_look_into(tmp_path):
    path = _ratio_file(tmp_path, ["2026-06-01,AOT,1,100,100,300,10,2.0,50,2.0", "2026-06-30,AOT,1,80,80,240,,1.6,50,2.5",
                                  "2026-06-01,BBB,1,10,10,100,10,1,10,3", "2026-06-30,BBB,1,10,10,100,10,1,10,3"])
    result = check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), ["cheap_pe"], 15, [], path=path)
    assert result["reasons"][0]["status"] == "changed" and "ติดลบ" in result["reasons"][0]["note"]


def test_trace_reports_the_whole_news_store_when_given_only_the_window(price_file):
    result = check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), [], 15, ARTICLES[:2], path=price_file, total_articles=900)
    assert result["trace"][3]["input"] == "ข่าวทั้งหมด 900 ข่าว"
    assert result["trace"][3]["output"].startswith("อยู่ในช่วงนี้ 2 ข่าว จาก 1 สำนัก")


def test_summary_names_the_largest_part_and_counts_reasons_without_advice(price_file):
    result = check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), ["dividend", "cheap_pe", "typed:x"], 15, [], path=price_file)
    summary = result["summary"]
    assert summary["move"].startswith("ราคาลง 20.0% ในช่วงเดียวกัน ตลาด")
    assert "เพราะ" not in summary["move"] and "ยังไม่ใช่ข้อสรุป" in summary["note"]
    assert summary["reasons"] == "เหตุผลที่จด 3 ข้อ: พบข้อมูลที่ต่างจากวันที่ซื้อ 1 ข้อ ยังไม่พบข้อมูลที่ขัด 1 ข้อ ไทนี่ตรวจให้ไม่ได้ 1 ข้อ"
    for word in ("ควรซื้อ", "ควรขาย", "ควรถือ", "ถือต่อ", "ขายทิ้ง"):
        assert word not in str(summary)


def test_trace_says_when_the_visitor_limited_the_outlets(price_file):
    result = check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), [], 15, ARTICLES, path=price_file,
                          total_articles=50, chosen_outlets=3)
    assert result["trace"][3]["input"] == "ข่าวทั้งหมด 50 ข่าว ผู้ใช้เลือกใช้ 3 แหล่ง"


def test_ai_result_is_attached_and_logged_without_touching_computed_parts(price_file):
    result = check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), ["business:tourism"], 15, ARTICLES, path=price_file)
    before = (result["rule"], result["evidence"]["market"]["stock_pct"], [r["status"] for r in result["reasons"]])
    ai = {"connected": True, "model": "stand-in", "items": [{"article_id": 1}], "dropped": {"มีตัวเลขที่ไม่ได้อยู่ในข่าว": 2},
          "read": {"articles": 2, "reasons": 1}, "usage": {}}
    apply_ai(result, ai)
    step = result["trace"][6]
    assert step["source"] == "โมเดล stand-in" and "ไม่ส่งราคา" in step["input"]
    assert step["output"] == "ได้ข้อความที่ผ่านการตรวจ 1 ข้อ ความเห็นรายเหตุผล 0 ข้อ และไม่ได้สรุปข่าวรวม ตัดออก 2 ข้อ (มีตัวเลขที่ไม่ได้อยู่ในข่าว)"
    assert not any("ยังไม่ได้ใช้ AI" in limit for limit in result["limits"])
    assert before == (result["rule"], result["evidence"]["market"]["stock_pct"], [r["status"] for r in result["reasons"]])


def test_without_a_model_the_log_still_says_the_ai_step_did_not_run(price_file):
    result = apply_ai(check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), [], 15, [], path=price_file), {"connected": False})
    assert "ยังไม่ทำงาน" in result["trace"][6]["output"] and result["ai"] == {"connected": False}


def test_a_reason_the_model_tied_news_to_is_marked_as_having_something_to_read(price_file):
    result = check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), ["business:tourism", "dividend", "typed:เพื่อนบอก"], 15, [], path=price_file)
    assert [r["status"] for r in result["reasons"]] == ["no_data", "changed", "uncheckable"]
    ai = {"connected": True, "model": "m", "dropped": {}, "read": {"articles": 3, "reasons": 3}, "usage": {},
          "items": [{"reason_id": "business:tourism"}, {"reason_id": "dividend"}, {"reason_id": "typed:เพื่อนบอก"}]}
    apply_ai(result, ai)
    assert [r["status"] for r in result["reasons"]] == ["review", "changed", "review"]   # the figure-based one is untouched
    assert result["summary"]["reasons"] == "เหตุผลที่จด 3 ข้อ: พบข้อมูลที่ต่างจากวันที่ซื้อ 1 ข้อ มีข่าวให้อ่านเอง 2 ข้อ"


def test_the_ai_step_says_whether_the_model_was_called(price_file):
    def fresh():
        return check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), ["business:tourism"], 15, ARTICLES, path=price_file)
    base = {"connected": True, "model": "stand-in", "items": [], "dropped": {}, "read": {"articles": 0, "reasons": 1}, "usage": {}}
    nothing = apply_ai(fresh(), {**base, "state": "nothing_to_read"})["trace"][6]
    assert nothing["output"] == "ไม่มีข่าวให้อ่าน จึงไม่ได้เรียก AI ในการเช็กครั้งนี้"
    called = apply_ai(fresh(), {**base, "state": "called", "read": {"articles": 3, "reasons": 1},
                                "usage": {"input_tokens": 900, "output_tokens": 120}})["trace"][6]
    assert called["output"].startswith("เรียก AI หนึ่งครั้ง ส่งเข้า 900 โทเคน ได้คำตอบ 120 โทเคน")
    stored = apply_ai(fresh(), {**base, "state": "stored", "stored": True, "read_on": "2026-12-04"})["trace"][6]
    assert "ครั้งนี้ไม่ได้เรียกโมเดลใหม่" in stored["output"] and "เรียก AI หนึ่งครั้ง" not in stored["output"]


def test_the_fall_in_price_is_always_a_signal_and_others_are_added_when_asked(price_file):
    plain = check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), ["dividend"], 15, ARTICLES, path=price_file)
    assert [t["key"] for t in plain["triggers"]] == ["drop"]
    assert plain["triggers"][0]["state"] == "fired" and plain["triggers"][0]["when"]      # the test stock falls 20%

    asked = {"rise_pct": 20, "evidence": True, "news": True, "every_months": 1, "typed": "ผู้บริหารลาออก"}
    full = check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), ["dividend", "business:tourism"], 15, ARTICLES,
                        path=price_file, alerts=asked)
    by_key = {t["key"]: t for t in full["triggers"]}
    assert list(by_key) == ["drop", "rise", "evidence", "news", "time", "typed"]
    assert by_key["rise"]["state"] == "waiting"
    assert by_key["news"]["state"] == "fired" and by_key["news"]["when"]
    assert by_key["typed"]["state"] == "uncheckable" and by_key["typed"]["label"] == "ผู้บริหารลาออก"
    assert all(t["state"] in ("fired", "waiting", "uncheckable") for t in full["triggers"])


def test_a_signal_with_nothing_to_watch_says_so(price_file):
    result = check_thesis(AOT, date(2026, 6, 1), date(2026, 6, 30), ["typed:เพื่อนบอกมา"], 15, ARTICLES, path=price_file,
                          alerts={"evidence": True, "news": True})
    by_key = {t["key"]: t for t in result["triggers"]}
    assert by_key["evidence"]["state"] == "uncheckable" and by_key["news"]["state"] == "uncheckable"


def test_months_are_added_on_the_calendar():
    from app.services.tiny_service import _add_months
    assert _add_months(date(2025, 1, 31), 1) == date(2025, 2, 28)
    assert _add_months(date(2025, 11, 15), 3) == date(2026, 2, 15)
