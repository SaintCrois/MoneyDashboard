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
