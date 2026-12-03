"""Tests for the checks on what a language model writes. The model here is a stand-in: no network."""

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.services.tiny_ai import gemini_from_env, invented_numbers, match_reason, numbers_in, read_news  # noqa: E402

REASONS = [{"id": "business:tourism", "text": "การท่องเที่ยวและการเดินทางกำลังฟื้น"}, {"id": "dividend", "text": "ปันผลน่าสนใจ"}]
ARTICLES = [
    {"id": 1, "title": "AOT passenger numbers fall 12% in March", "summary": "Traffic at 6 airports dropped.",
     "source": "Test Post", "url": "https://x.example/1", "published": "2025-03-14"},
    {"id": 2, "title": "ทอท. คงเงินปันผล 0.79 บาทต่อหุ้น", "summary": "", "source": "ข่าว ก", "url": "https://x.example/2",
     "published": "2025-03-20"},
]


def _model(items, usage=None):
    def call(system, user, schema):
        call.seen = (system, user)
        return {"items": items}, usage or {"input_tokens": 100, "output_tokens": 20}
    call.name = "stand-in"
    return call


def test_numbers_are_compared_whatever_way_they_are_written():
    assert numbers_in("ลดลง 1,200.50 บาท ใน ๓ เดือน") == {"1200.50", "3"}
    assert invented_numbers("ผู้โดยสารลดลง 12%", "passenger numbers fall 12% in March") == []
    assert invented_numbers("ผู้โดยสารลดลง 15%", "passenger numbers fall 12% in March") == ["15"]


def test_answers_that_pass_the_checks_are_kept_with_their_source():
    result = read_news(REASONS, ARTICLES, _model([
        {"article_id": 1, "reason_id": "business:tourism", "relation": "contradicts", "why": "ข่าวบอกว่าผู้โดยสารลดลง 12% ในเดือนมีนาคม"},
        {"article_id": 2, "reason_id": "dividend", "relation": "supports", "why": "ข่าวบอกว่าคงเงินปันผล 0.79 บาทต่อหุ้น"},
    ]))
    assert [(i["article_id"], i["relation"]) for i in result["items"]] == [(1, "contradicts"), (2, "supports")]
    assert result["items"][0]["url"] == "https://x.example/1" and result["items"][0]["relation_label"]
    assert result["dropped"] == {} and result["read"] == {"articles": 2, "reasons": 2}
    assert result["usage"] == {"input_tokens": 100, "output_tokens": 20}


def test_a_sentence_with_a_number_that_is_not_in_the_news_is_dropped():
    result = read_news(REASONS, ARTICLES, _model([
        {"article_id": 1, "reason_id": "business:tourism", "relation": "contradicts", "why": "ผู้โดยสารลดลง 30% และกำไรจะลด 500 ล้านบาท"},
    ]))
    assert result["items"] == [] and result["dropped"] == {"มีตัวเลขที่ไม่ได้อยู่ในข่าว": 1}


def test_advice_and_made_up_references_are_dropped():
    result = read_news(REASONS, ARTICLES, _model([
        {"article_id": 1, "reason_id": "business:tourism", "relation": "contradicts", "why": "ข่าวไม่ดี ควรขายก่อน"},
        {"article_id": 99, "reason_id": "business:tourism", "relation": "supports", "why": "ข่าวดี"},
        {"article_id": 2, "reason_id": "made-up", "relation": "supports", "why": "ข่าวดี"},
        {"article_id": 2, "reason_id": "dividend", "relation": "great", "why": "ข่าวดี"},
    ]))
    assert result["items"] == []
    assert result["dropped"] == {"มีคำแนะนำให้ซื้อ ขาย หรือถือ": 1, "อ้างถึงข่าวหรือเหตุผลที่ไม่ได้ส่งให้": 3}


def test_unrelated_and_repeated_answers_are_left_out_without_counting_as_dropped():
    result = read_news(REASONS, ARTICLES, _model([
        {"article_id": 1, "reason_id": "dividend", "relation": "unrelated", "why": "ไม่เกี่ยวกับปันผล"},
        {"article_id": 2, "reason_id": "dividend", "relation": "supports", "why": "คงเงินปันผล"},
        {"article_id": 2, "reason_id": "dividend", "relation": "supports", "why": "คงเงินปันผล"},
    ]))
    assert len(result["items"]) == 1 and result["dropped"] == {}


def test_the_model_only_sees_news_text_and_reasons():
    model = _model([])
    read_news(REASONS, ARTICLES, model)
    system, user = model.seen
    assert "ห้ามบอกว่าควรซื้อ ขาย หรือถือ" in system
    assert "passenger numbers" in user and "ปันผลน่าสนใจ" in user
    for private in ("adjClose", "marketCap", "close", "url"):
        assert private not in user


def test_a_failing_model_does_not_break_the_check():
    def broken(system, user, schema):
        raise RuntimeError("network down")
    result = read_news(REASONS, ARTICLES, broken)
    assert result["items"] == [] and "error" in result
    assert match_reason("เพื่อนบอกว่าสนามบินคนเยอะ", [{"id": "business:tourism", "text": "x", "checkable": True}], broken) == []


def test_typed_reason_is_matched_only_to_options_that_were_offered():
    options = [{"id": "business:tourism", "text": "การท่องเที่ยวกำลังฟื้น", "checkable": True},
               {"id": "dividend", "text": "ปันผลน่าสนใจ", "checkable": True},
               {"id": "cheap_pe", "text": "ราคายังไม่แพง", "checkable": True}]

    def model(system, user, schema):
        return {"option_ids": ["business:tourism", "invented", "dividend", "cheap_pe"]}, {}
    assert match_reason("เพื่อนที่ทำงานสนามบินบอกว่าคนเยอะขึ้น", options, model) == ["business:tourism", "dividend"]
    assert match_reason("   ", options, model) == []


def test_no_key_means_no_model(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_MODEL", raising=False)
    assert gemini_from_env() is None
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    assert gemini_from_env() is None                      # the model id must be set too
    monkeypatch.setenv("GEMINI_MODEL", "some-model")
    assert gemini_from_env().name == "some-model"
