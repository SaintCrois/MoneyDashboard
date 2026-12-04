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


def test_advice_in_other_wordings_is_caught_but_business_news_is_not():
    from app.services.tiny_ai import gives_advice
    for sentence in ["ควรจะขาย", "ไม่ควรถือต่อ", "แนะนำเข้าซื้อ", "ซื้อเพิ่มได้", "You should buy now"]:
        assert gives_advice(sentence), sentence
    for sentence in ["ยอดขายลดลงจากปีก่อน", "บริษัทเข้าซื้อกิจการในต่างประเทศ", "ผู้ถือหุ้นอนุมัติงบ", "น่าจะขายสินค้าได้มากขึ้น"]:
        assert not gives_advice(sentence), sentence


def test_model_calls_are_capped_per_minute(monkeypatch):
    from app.services import tiny_ai
    monkeypatch.setenv(tiny_ai.CALLS_PER_MINUTE_ENV, "2")
    tiny_ai._recent_calls.clear()
    assert tiny_ai._take_call_slot(now=100.0) and tiny_ai._take_call_slot(now=101.0)
    assert not tiny_ai._take_call_slot(now=102.0)
    assert tiny_ai._take_call_slot(now=161.0)      # the first call is now more than a minute old
    tiny_ai._recent_calls.clear()


def test_schema_types_are_spelled_the_way_gemini_documents():
    from app.services.tiny_ai import READ_SCHEMA, _gemini_schema
    sent = _gemini_schema(READ_SCHEMA)
    assert sent["type"] == "OBJECT" and sent["properties"]["items"]["type"] == "ARRAY"
    assert sent["properties"]["items"]["items"]["properties"]["relation"]["enum"] == list(READ_SCHEMA["properties"]["items"]["items"]["properties"]["relation"]["enum"])
    assert READ_SCHEMA["type"] == "object"          # the shared schema is left as it was


def test_a_sentence_with_letters_from_another_script_is_dropped():
    items = [{"article_id": 1, "reason_id": "business:tourism", "relation": "unclear", "why": "ข่าวพูดถึงช่องแคบฮอร์มุز ซึ่งยังไม่พอตัดสิน"},
             {"article_id": 2, "reason_id": "dividend", "relation": "supports", "why": "ข่าวบอกว่าคงเงินปันผล 0.79 บาทต่อหุ้น (THB) ราคา £2"}]
    reading = read_news(REASONS, ARTICLES + [], _model(items))
    kept = [item["article_id"] for item in reading["items"]]
    assert 1 not in kept and "มีตัวอักษรที่ไม่ใช่ไทยหรืออังกฤษปนอยู่" in reading["dropped"]


def _model_with_overview(items, overview):
    def call(system, user, schema):
        return {"items": items, "overview": overview}, {"input_tokens": 100, "output_tokens": 50}
    call.name = "stand-in"
    return call


GOOD_ITEM = {"article_id": 1, "reason_id": "business:tourism", "relation": "contradicts", "why": "ข่าวบอกว่าผู้โดยสารลดลง 12%"}


def test_the_view_of_a_reason_is_kept_with_its_summary_and_lean():
    overview = [{"reason_id": "business:tourism", "lean": "contradicts", "summary": "ข่าวรายงานว่าผู้โดยสารของ 6 สนามบินลดลง 12%",
                 "view": "ธุรกิจการเดินทางช่วงนี้ยังไม่ฟื้นตามที่จดไว้ แต่มีข่าวเพียงชิ้นเดียว ยังไม่พอให้มั่นใจ"}]
    reading = read_news(REASONS, ARTICLES, _model_with_overview([GOOD_ITEM], overview))
    assert reading["overview"] == [{**overview[0], "lean_label": "ข่าวโดยรวมขัดกับเหตุผล", "based_on": 1}]


def test_a_view_is_dropped_when_it_forecasts_the_price_gives_advice_or_invents_a_number():
    def view(text):
        return [{"reason_id": "business:tourism", "lean": "contradicts", "summary": "ข่าวรายงานว่าผู้โดยสารลดลง", "view": text}]
    for text, why in [("ราคาหุ้นน่าจะลงต่อในไตรมาสหน้า", "มีการคาดการณ์ราคาหุ้น"),
                      ("ธุรกิจอ่อนลง จึงควรขายออกไปก่อน", "มีคำแนะนำให้ซื้อ ขาย หรือถือ"),
                      ("ผู้โดยสารจะลดลงอีก 30% ในปีหน้า", "มีตัวเลขที่ไม่ได้อยู่ในข่าว")]:
        reading = read_news(REASONS, ARTICLES, _model_with_overview([GOOD_ITEM], view(text)))
        assert reading["overview"] == [] and why in reading["dropped"], text


def test_a_view_with_no_checked_news_behind_it_is_not_shown():
    overview = [{"reason_id": "dividend", "lean": "supports", "summary": "ข่าวพูดถึงเงินปันผล", "view": "ปันผลยังเป็นไปตามที่จดไว้"}]
    reading = read_news(REASONS, ARTICLES, _model_with_overview([GOOD_ITEM], overview))     # no item ties news to "dividend"
    assert reading["overview"] == []


def test_talk_about_the_business_is_not_mistaken_for_a_price_forecast():
    from app.services.tiny_ai import forecasts_price
    for text in ["ความต้องการน้ำมันน่าจะเพิ่มขึ้นตามข่าว", "ราคาน้ำมันดิบลดลงในเดือนนี้", "ผู้ถือหุ้นจะประชุมเดือนหน้า",
                 "ราคาน้ำมันมีแนวโน้มสูงขึ้นจากความตึงเครียด", "ราคาพลังงานน่าจะปรับตัวขึ้นตามอุปทานที่ตึง", "ผู้ถือหุ้นอาจได้ปันผลลดลง"]:
        assert not forecasts_price(text), text
    for text in ["ราคาหุ้นน่าจะฟื้นตัว", "หุ้นตัวนี้มีแนวโน้มลงต่อ", "เป้าราคาอยู่ที่ 60 บาท", "target price 60"]:
        assert forecasts_price(text), text


def test_when_no_news_speaks_to_the_reason_the_model_still_says_what_the_news_are_about():
    items = [{"article_id": 1, "reason_id": "business:tourism", "relation": "unrelated", "why": "เป็นเรื่องสัญญาเช่าพื้นที่"},
             {"article_id": 2, "reason_id": "business:tourism", "relation": "unrelated", "why": "เป็นเรื่องสัญญาเช่าพื้นที่"}]
    overview = [{"reason_id": "business:tourism", "lean": "unclear", "summary": "ข่าวที่อ่านไม่ได้พูดถึงการท่องเที่ยว",
                 "view": "ยังบอกไม่ได้ว่าเหตุผลข้อนี้เปลี่ยนหรือไม่"}]

    def model(system, user, schema):
        return {"items": items, "overview": overview,
                "brief": {"summary": "ข่าวพูดถึงเรื่องของสนามบิน", "not_recorded": "มีเรื่องสัญญาเช่าพื้นที่ ซึ่งไม่อยู่ในเหตุผลที่จด"}}, {}

    reading = read_news(REASONS, ARTICLES, model)
    assert reading["items"] == [] and reading["counts"] == {"related": 0, "unrelated": 2}
    assert reading["overview"][0]["lean"] == "unclear" and reading["overview"][0]["based_on"] == 0
    assert reading["brief"] == {"summary": "ข่าวพูดถึงเรื่องของสนามบิน", "not_recorded": "มีเรื่องสัญญาเช่าพื้นที่ ซึ่งไม่อยู่ในเหตุผลที่จด"}


def test_a_view_that_leans_without_any_checked_item_is_dropped_and_counted():
    overview = [{"reason_id": "dividend", "lean": "supports", "summary": "ข่าวพูดถึงเงินปันผล", "view": "ปันผลยังเป็นไปตามที่จดไว้"}]
    reading = read_news(REASONS, ARTICLES, _model_with_overview([GOOD_ITEM], overview))
    assert reading["overview"] == [] and reading["dropped"] == {"ความเห็นไม่มีข่าวที่ผ่านการตรวจรองรับ": 1}


def test_the_brief_goes_through_the_same_checks_as_every_other_sentence():
    def model(system, user, schema):
        return {"items": [GOOD_ITEM], "overview": [],
                "brief": {"summary": "นักวิเคราะห์ให้ราคาเป้าหมายใหม่", "not_recorded": "บริษัทมีหนี้ 999 ล้านบาท"}}, {}

    reading = read_news(REASONS, ARTICLES, model)
    assert reading["brief"] == {}
    assert reading["dropped"] == {"มีการคาดการณ์ราคาหุ้น": 1, "มีตัวเลขที่ไม่ได้อยู่ในข่าว": 1}
