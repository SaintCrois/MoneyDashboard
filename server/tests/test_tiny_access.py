"""Who may make a model call: the access code, the session token, and the daily allowance."""

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.services import tiny_access as access  # noqa: E402
from app.services import tiny_reader as reader  # noqa: E402

CODE = "test-only-code-123"          # a made-up value used only inside these tests
REASONS = [{"id": "business:tourism", "text": "การท่องเที่ยวและการเดินทางกำลังฟื้น"}]
NEWS = [{"id": 1, "title": "AOT passenger numbers fall", "summary": "", "source": "Test Post",
         "url": "https://x.example/1", "published": "2025-03-14"}]


def _model(calls):
    def call(system, user, schema):
        calls.append(user)
        return ({"items": [{"article_id": 1, "reason_id": "business:tourism", "relation": "contradicts",
                            "why": "ข่าวบอกว่าผู้โดยสารลดลง"}]}, {"input_tokens": 300, "output_tokens": 40})
    call.name = "stand-in"
    return call


def test_the_model_is_never_used_unless_asked(monkeypatch):
    monkeypatch.setenv(access.CODE_ENV, CODE)
    assert access.asked_and_allowed(None, "visitor-a") is False          # did not ask: no AI, and no error
    assert access.asked_and_allowed(CODE, "visitor-a") is True


def test_asking_with_a_wrong_code_is_refused_out_loud(monkeypatch):
    import pytest
    monkeypatch.setenv(access.CODE_ENV, CODE)
    access._wrong.clear()
    with pytest.raises(access.WrongCode):
        access.asked_and_allowed("not-the-code", "visitor-x")
    access._wrong.clear()


def test_without_a_code_asking_is_enough_only_on_a_team_machine(monkeypatch):
    import pytest
    monkeypatch.delenv(access.CODE_ENV, raising=False)
    monkeypatch.setenv("TEAM_MODE", "1")
    assert access.asked_and_allowed("", "visitor-a") is True
    assert access.asked_and_allowed(None, "visitor-a") is False
    monkeypatch.delenv("TEAM_MODE")
    monkeypatch.delenv("TINY_SOURCES_EDITABLE", raising=False)
    access._wrong.clear()
    with pytest.raises(access.WrongCode):                                 # a public host with no code never spends quota
        access.asked_and_allowed("anything", "visitor-a")
    access._wrong.clear()


def test_a_short_code_is_refused_as_not_set(monkeypatch):
    monkeypatch.setenv(access.CODE_ENV, "short")
    assert not access.code_is_usable() and not access.check_code("short", "visitor-a")


def test_wrong_codes_are_counted_per_visitor(monkeypatch):
    monkeypatch.setenv(access.CODE_ENV, CODE)
    access._wrong.clear()
    for n in range(access.MAX_WRONG):
        assert not access.too_many_wrong("visitor-b", now=10.0 + n)
        assert not access.check_code("guess", "visitor-b", now=10.0 + n)
    assert access.too_many_wrong("visitor-b", now=20.0)
    assert not access.too_many_wrong("visitor-c", now=20.0)
    assert not access.too_many_wrong("visitor-b", now=20.0 + access.WRONG_WINDOW_SECONDS)
    assert access.check_code(CODE, "visitor-c")
    access._wrong.clear()


def test_no_session_means_no_call_and_says_so(db):
    calls = []
    reading = reader.read_for_check(db, _model(calls), REASONS, NEWS, may_call=False)
    assert reading["locked"] is True and reading["items"] == [] and calls == []


def test_a_reading_is_paid_for_once_and_shown_only_when_asked_for(db):
    calls = []
    first = reader.read_for_check(db, _model(calls), REASONS, NEWS, may_call=True)
    assert len(first["items"]) == 1 and len(calls) == 1
    again = reader.read_for_check(db, _model(calls), REASONS, NEWS, may_call=True)      # asked again: reused, no new call
    assert again["stored"] is True and again["items"] == first["items"] and len(calls) == 1
    outsider = reader.read_for_check(db, _model(calls), REASONS, NEWS, may_call=False)  # did not ask: nothing from the model
    assert outsider["locked"] is True and outsider["items"] == [] and "overview" not in outsider and len(calls) == 1
    used = reader.usage_today(db)
    assert used["calls"] >= 1 and used["input_tokens"] >= 300 and used["output_tokens"] >= 40


def test_different_news_is_a_different_question(db):
    calls = []
    reader.read_for_check(db, _model(calls), REASONS, NEWS, may_call=True)
    other = [{**NEWS[0], "id": 2, "title": "AOT passenger numbers rise"}]
    assert reader.read_for_check(db, _model(calls), REASONS, other, may_call=False).get("locked") is True


def test_the_daily_allowance_stops_new_calls(db, monkeypatch):
    monkeypatch.setenv(reader.DAILY_ENV, "0")
    calls = []
    reading = reader.read_for_check(db, _model(calls), REASONS, NEWS, may_call=True)
    assert reading["error"] == reader.USED_UP_NOTE and calls == []


CHECK = {"ticker": "AOT", "bought_on": "2026-01-05", "as_of": "2026-05-11", "reason_ids": ["dividend"], "drop_threshold_pct": 15}


def test_a_check_with_a_wrong_code_is_refused_and_one_without_a_code_just_runs(client, monkeypatch):
    monkeypatch.setenv(access.CODE_ENV, CODE)
    access._wrong.clear()
    assert client.post("/api/tiny/check", json=CHECK).status_code == 200
    assert client.post("/api/tiny/check", json={**CHECK, "ai_code": "not-the-code"}).status_code == 401
    assert client.post("/api/tiny/check", json={**CHECK, "ai_code": CODE}).status_code == 200
    access._wrong.clear()


def test_no_cookie_is_ever_set_and_there_is_no_login(client, monkeypatch):
    monkeypatch.setenv(access.CODE_ENV, CODE)
    answer = client.post("/api/tiny/check", json={**CHECK, "ai_code": CODE})
    assert "set-cookie" not in {name.lower() for name in answer.headers}
    assert client.post("/api/tiny/login", json={"code": CODE}).status_code in (404, 405)
    told = client.get("/api/tiny/session").json()
    assert told["code_required"] is True and told["can_ask"] is True and "signed_in" not in told


# ---- a visitor's own provider key ------------------------------------------------------------

OWN_KEY = "visitor-own-key-made-up-for-tests-0001"      # the right shape, not a real key
NEWS_CHECK = {"ticker": "AOT", "bought_on": "2026-01-05", "as_of": "2026-05-11", "reason_ids": ["business:tourism"],
              "drop_threshold_pct": 15}


def _own_key_setup(monkeypatch, calls, seen_keys):
    from app.api import tiny as api

    def with_key(key):
        seen_keys.append(key)
        model = _model(calls)
        model.own_key = True
        return model

    monkeypatch.setattr(api, "gemini_with_key", with_key)
    monkeypatch.setattr(api, "gemini_from_env", lambda: None)            # the server has no key of its own
    monkeypatch.setattr(api, "rank_news", lambda company, articles, limit, level: [{"article": {
        "id": 1, "title": "AOT passenger numbers fall", "summary": "", "source": "Test Post", "url": "https://x.example/1",
        "published_at": "2026-03-14T09:00:00+07:00"}}])


def test_a_visitor_with_their_own_key_needs_no_team_code_and_spends_none_of_the_teams_allowance(client, db, monkeypatch):
    monkeypatch.setenv(access.CODE_ENV, CODE)
    monkeypatch.setenv(reader.DAILY_ENV, "0")                 # the team's allowance is used up
    calls, seen = [], []
    _own_key_setup(monkeypatch, calls, seen)
    before = reader.usage_today(db)["calls"]
    plain = client.post("/api/tiny/check", json=NEWS_CHECK).json()
    assert plain["ai"]["state"] == "off" and calls == []     # nothing is read unless the person asks
    answer = client.post("/api/tiny/check", json={**NEWS_CHECK, "ai_key": OWN_KEY})
    assert answer.status_code == 200 and seen == [OWN_KEY] and len(calls) == 1
    assert answer.json()["ai"]["state"] in ("called", "stored")
    assert OWN_KEY not in answer.text                          # the key is never sent back
    assert reader.usage_today(db)["calls"] == before          # and the team's counter did not move


def test_a_key_of_the_wrong_shape_is_refused_before_anything_runs(client, monkeypatch):
    calls, seen = [], []
    _own_key_setup(monkeypatch, calls, seen)
    for bad in ("short", "has spaces in the middle of it 123456", "x" * 201, "semi;colon;semi;colon;semi;colon"):
        assert client.post("/api/tiny/check", json={**NEWS_CHECK, "ai_key": bad}).status_code == 422, bad
    assert seen == [] and calls == []


def test_a_key_with_a_dot_builds_a_model_of_its_own():
    # The real builder, not a stand-in: a key it refuses would be dropped without a word.
    from app.services.tiny_ai import gemini_with_key
    model = gemini_with_key("AQ.made-up-key-for-tests-only-0003")
    assert model is not None and model.own_key is True
    assert gemini_with_key("has spaces in the middle of it 123456") is None


def test_a_key_with_a_dot_is_accepted(client, monkeypatch):
    # Newer Google AI Studio keys carry a dot, like "AQ." followed by the rest.
    calls, seen = [], []
    _own_key_setup(monkeypatch, calls, seen)
    dotted = "AQ.made-up-key-for-tests-only-0002"
    answer = client.post("/api/tiny/check", json={**NEWS_CHECK, "ai_key": dotted})
    assert answer.status_code == 200 and seen == [dotted]


def test_the_provider_refusing_a_key_is_told_apart_from_a_used_up_allowance(monkeypatch):
    import io
    from urllib.error import HTTPError
    from app.services import tiny_ai

    def refuse(code):
        def urlopen(request, timeout):
            raise HTTPError(request.full_url, code, "refused", {}, io.BytesIO(b"the provider's own words"))
        return urlopen

    model = tiny_ai.gemini_with_key(OWN_KEY)
    assert model is not None and model.own_key is True and tiny_ai.gemini_with_key("nope") is None
    for code, why in ((400, "key"), (403, "key"), (429, "quota"), (500, "other")):
        monkeypatch.setattr(tiny_ai, "urlopen", refuse(code))
        reading = tiny_ai.read_news(REASONS, NEWS, model)
        assert reading["state"] == "failed" and reading["error"] == tiny_ai.FAILED_NOTES[why], code
        assert OWN_KEY not in str(reading)


def test_session_says_a_visitor_may_bring_a_key_and_stats_can_be_counted(client):
    told = client.get("/api/tiny/session").json()
    assert told["own_key"]["allowed"] is True and told["own_key"]["model"]
    stats = client.get("/api/tiny/stats").json()
    assert {"calls", "daily_limit"} <= set(stats["today"]) and {"readings", "sentences_cut", "cut_by_reason"} <= set(stats["stored"])


def test_a_watched_stock_is_worded_from_the_day_the_user_started_watching(client):
    held = client.post("/api/tiny/check", json={**CHECK, "alerts": {"evidence": True}}).json()
    watched = client.post("/api/tiny/check", json={**CHECK, "alerts": {"evidence": True}, "stage": "watching"}).json()
    assert any("วันที่ซื้อ" in t["label"] for t in held["triggers"])
    labels = " ".join(t["label"] for t in watched["triggers"])
    assert "วันที่เริ่มดู" in labels and "วันที่ซื้อ" not in labels
    assert watched["rule"] == held["rule"] and [r["status"] for r in watched["reasons"]] == [r["status"] for r in held["reasons"]]


def test_rewording_leaves_news_and_model_text_alone():
    from app.services.tiny_service import reword_for_watching
    result = {"note": "นับจากวันที่ซื้อ", "news": [{"title": "ข่าวเรื่องวันที่ซื้อหุ้นคืน", "url": "https://x.example/2"}],
              "ai": {"brief": {"summary": "ข่าวพูดถึงวันที่ซื้อ"}}, "rows": ["ในช่วงที่ถือ"]}
    out = reword_for_watching(result)
    assert out["note"] == "นับจากวันที่เริ่มดู" and out["rows"] == ["ในช่วงที่ดูอยู่"]
    assert out["news"] == result["news"] and out["ai"] == result["ai"]


# ---- a social post, sorted ---------------------------------------------------------------------

POST = ("AOT ปันผลปีนี้ 0.79 บาทต่อหุ้น\n"
        "ผมว่าตัวนี้ของดี ห้ามพลาด\n"
        "ปีหน้านักท่องเที่ยวจะกลับมาเต็มสนามบิน\n"
        "#หุ้นเด็ด")


def test_a_post_is_sorted_by_rule_without_any_model_call(client, monkeypatch):
    calls, seen = [], []
    _own_key_setup(monkeypatch, calls, seen)
    answer = client.post("/api/tiny/post", json={"ticker": "AOT", "text": POST}).json()
    assert answer["by"] == "rule" and calls == [] and answer["ai"]["state"] == "off"
    kinds = {claim["quote"]: claim["kind"] for claim in answer["claims"]}
    assert kinds == {"AOT ปันผลปีนี้ 0.79 บาทต่อหุ้น": "fact", "ผมว่าตัวนี้ของดี ห้ามพลาด": "opinion",
                     "ปีหน้านักท่องเที่ยวจะกลับมาเต็มสนามบิน": "forecast"}          # the hashtag line is left out
    by_quote = {claim["quote"]: claim["option_id"] for claim in answer["claims"]}
    assert by_quote["AOT ปันผลปีนี้ 0.79 บาทต่อหุ้น"] == "dividend"
    assert by_quote["ปีหน้านักท่องเที่ยวจะกลับมาเต็มสนามบิน"] == "business:tourism"
    assert "cheap_pe" in {option["id"] for option in answer["missing"]}             # the post never mentions profit
    assert "dividend" not in {option["id"] for option in answer["missing"]}
    assert "จริงหรือไม่จริง" in answer["note"]


def test_a_models_sorting_keeps_only_words_that_are_in_the_post(client, db, monkeypatch):
    from app.api import tiny as api
    monkeypatch.setenv(access.CODE_ENV, CODE)

    def model(system, user, schema):
        return ({"claims": [
            {"quote": "ปันผลปีนี้ 0.79 บาทต่อหุ้น", "kind": "fact", "option_id": "dividend"},
            {"quote": "ตัวนี้ของดี ห้ามพลาด", "kind": "opinion", "option_id": ""},
            {"quote": "ควรซื้อ AOT ตอนนี้ ราคาเป้าหมาย 80 บาท", "kind": "fact", "option_id": ""},       # not in the post
            {"quote": "นักท่องเที่ยวจะกลับมาเต็มสนามบิน", "kind": "sure thing", "option_id": ""},          # not a kind
            {"quote": "ปีหน้านักท่องเที่ยวจะกลับมาเต็มสนามบิน", "kind": "forecast", "option_id": "made-up-option"},
        ]}, {"input_tokens": 200, "output_tokens": 60})
    model.name = "stand-in"
    monkeypatch.setattr(api, "gemini_from_env", lambda: model)
    answer = client.post("/api/tiny/post", json={"ticker": "AOT", "text": POST, "ai_code": CODE}).json()
    assert answer["by"] == "ai" and answer["ai"] == {"connected": True, "state": "called", "model": "stand-in", "dropped": 2}
    assert [claim["quote"] for claim in answer["claims"]] == [
        "ปันผลปีนี้ 0.79 บาทต่อหุ้น", "ตัวนี้ของดี ห้ามพลาด", "ปีหน้านักท่องเที่ยวจะกลับมาเต็มสนามบิน"]
    assert answer["claims"][2]["option_id"] == ""                                  # an option that was not offered is not kept
    assert "ควรซื้อ" not in str(answer) and "ราคาเป้าหมาย" not in str(answer)


def test_a_post_falls_back_to_the_rule_when_the_code_is_missing_or_the_model_fails(client, monkeypatch):
    from app.api import tiny as api
    monkeypatch.setenv(access.CODE_ENV, CODE)
    calls = []

    def broken(system, user, schema):
        calls.append(user)
        raise RuntimeError("model is down")
    broken.name = "stand-in"
    monkeypatch.setattr(api, "gemini_from_env", lambda: broken)
    plain = client.post("/api/tiny/post", json={"ticker": "AOT", "text": POST}).json()
    assert plain["by"] == "rule" and plain["ai"]["state"] == "locked" and calls == []   # did not ask: no call
    access._wrong.clear()
    assert client.post("/api/tiny/post", json={"ticker": "AOT", "text": POST, "ai_code": "not-the-code"}).status_code == 401
    access._wrong.clear()
    failed = client.post("/api/tiny/post", json={"ticker": "AOT", "text": POST, "ai_code": CODE}).json()
    assert failed["by"] == "rule" and failed["ai"]["state"] == "failed" and len(calls) == 1
    assert len(failed["claims"]) == 3
    assert client.post("/api/tiny/post", json={"ticker": "AOT", "text": "x" * 2001}).status_code == 422
