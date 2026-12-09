"""The one place a language model is used: reading text. Code computes every number.

Two jobs:

1. ``read_news``: say how each news item relates to each reason the user recorded, and for
   each reason give a short summary of the news and the model's own view of where the
   business stands against that reason. The view is about the business, never the share price.
2. ``match_reason``: say which checkable option a reason the user typed corresponds to.

Nothing a model writes reaches the screen before these checks:

- ids and labels must come from the lists that were sent to it;
- a sentence may not contain a number that is not in the news item it explains;
- a sentence may not tell the user to buy, sell or hold;
- a sentence may not forecast the share price;
- a sentence may not contain letters from a script other than Thai or Latin.

News text comes from outside and may itself contain instructions aimed at a
model. The checks above limit what such text can put on the screen; they do not
make the model's reading correct, which is why every sentence sits next to the
link to the original article.

The model is any callable ``(system, user, schema) -> (data, usage)``, so the
checks are tested without a network and the provider can be swapped.
"""

import json
import logging
import os
import re
import threading
import time
from collections import deque
from typing import Callable, Optional
from urllib.error import HTTPError
from urllib.request import Request, urlopen

RELATIONS = {
    "supports": "ข่าวนี้ไปทางเดียวกับเหตุผล",
    "contradicts": "ข่าวนี้ขัดกับเหตุผล",
    "unrelated": "ข่าวนี้ไม่เกี่ยวกับเหตุผล",
    "unclear": "อ่านแล้วยังบอกไม่ได้",
}
MAX_ARTICLES = 12
MAX_WHY = 300
MAX_VIEW = 500
# How the news as a whole bears on one reason, in the model's reading.
LEANS = {
    "supports": "ข่าวโดยรวมไปทางเดียวกับเหตุผล",
    "contradicts": "ข่าวโดยรวมขัดกับเหตุผล",
    "mixed": "ข่าวมีทั้งที่ไปทางเดียวกันและที่ขัด",
    "unclear": "ข่าวยังไม่พอให้บอกได้",
}
ADVICE_WORDS = ("ควรซื้อ", "ควรขาย", "ควรถือ", "แนะนำให้ซื้อ", "แนะนำให้ขาย", "แนะนำให้ถือ", "น่าซื้อ", "น่าขาย")
# The same advice in other wordings: "ควรจะขาย", "ไม่ควรถือต่อ", "แนะนำเข้าซื้อ", "ซื้อเพิ่ม", "ตัดขาดทุน", "cut loss".
_ADVICE = re.compile(
    r"(?:ควร|แนะนำ)(?:จะ|ให้|ที่จะ)?\s*(?:เข้า|ทยอย|รีบ)?\s*(?:ซื้อ|ขาย|ถือ)"
    r"|ซื้อเพิ่ม|ขายทิ้ง|ถือต่อ|ตัดขาดทุน|cut\s*loss|\b(?:buy|sell|hold)\b",
    re.IGNORECASE,
)
# Letters from a script other than Thai or Latin. A model sometimes slips one into a Thai
# word (seen in the first real run: an Arabic letter inside a Thai place name).
_OTHER_SCRIPT = re.compile(r"[^\u0000-\u024F\u0E00-\u0E7F\u2000-\u206F\u20A0-\u20CF]")
# A forecast of the share price: "ราคาหุ้นน่าจะฟื้น", "หุ้นมีแนวโน้มลงต่อ", "เป้าราคา", "target price".
# Only the share price counts. News about an energy company talks about the price of oil all
# the time ("ราคาน้ำมันมีแนวโน้มสูงขึ้น"), and that is the business, not a forecast for the stock.
_FORECAST = re.compile(
    r"(?:ราคาหุ้น|ราคาของหุ้น|(?<!ถือ)หุ้น)[^\s]{0,14}(?:จะ|น่าจะ|มีแนวโน้ม|คาดว่า|อาจ)[^\s]{0,8}(?:ขึ้น|ลง|ปรับตัว|ฟื้น|ร่วง|พุ่ง|ดิ่ง)"
    r"|ราคาเป้าหมาย|เป้าราคา|target\s*price",
    re.IGNORECASE,
)
logger = logging.getLogger(__name__)


def forecasts_price(sentence: str) -> bool:
    """True when a sentence predicts where the share price will go."""
    return bool(_FORECAST.search(sentence))


def problem_in(sentence: str, source: str) -> Optional[str]:
    """Why a sentence from the model may not be shown, or None when it passes every check."""
    if invented_numbers(sentence, source):
        return "มีตัวเลขที่ไม่ได้อยู่ในข่าว"
    if gives_advice(sentence):
        return "มีคำแนะนำให้ซื้อ ขาย หรือถือ"
    if forecasts_price(sentence):
        return "มีการคาดการณ์ราคาหุ้น"
    if _OTHER_SCRIPT.search(sentence):
        return "มีตัวอักษรที่ไม่ใช่ไทยหรืออังกฤษปนอยู่"
    return None
_THAI_DIGITS = str.maketrans("๐๑๒๓๔๕๖๗๘๙", "0123456789")
_NUMBER = re.compile(r"\d+(?:[.,]\d+)*")

Model = Callable[[str, str, dict], tuple]


class ModelProblem(Exception):
    """The model could not be reached or did not answer in the agreed shape.

    ``why`` is "key" when the provider refused the key, "quota" when the key's allowance
    is used up, and "other" for everything else. Only the wording shown to the person changes.
    """

    def __init__(self, message: str, why: str = "other"):
        super().__init__(message)
        self.why = why


FAILED_NOTES = {
    "key": "คีย์ AI นี้ใช้ไม่ได้ ลองตรวจคีย์ในหน้าตั้งค่า ผลในการ์ดนี้จึงมาจากโค้ดอย่างเดียว",
    "quota": "โควตาของคีย์ AI นี้หมดหรือถูกจำกัดชั่วคราว ผลในการ์ดนี้จึงมาจากโค้ดอย่างเดียว",
    "other": "AI ตอบไม่สำเร็จ ผลในการ์ดนี้จึงมาจากโค้ดอย่างเดียว",
}


def gives_advice(sentence: str) -> bool:
    """True when a sentence tells the reader to buy, sell or hold."""
    return any(word in sentence for word in ADVICE_WORDS) or bool(_ADVICE.search(sentence))


def numbers_in(text: str) -> set:
    """Every number in a text, written the same way so they can be compared (1,200.50 -> 1200.50)."""
    found = _NUMBER.findall((text or "").translate(_THAI_DIGITS))
    return {number.replace(",", "").rstrip(".") for number in found}


def invented_numbers(sentence: str, source: str) -> list:
    """Numbers the sentence uses that are not in the text it is about."""
    return sorted(numbers_in(sentence) - numbers_in(source))


READ_SYSTEM = (
    "คุณช่วยนักลงทุนมือใหม่อ่านข่าวเทียบกับเหตุผลที่เขาจดไว้ตอนซื้อหุ้น มีงานสามอย่าง "
    "งานแรก items: บอกว่าข่าวแต่ละชิ้นเกี่ยวกับเหตุผลแต่ละข้อยังไง เขียน why สั้น ๆ ไม่เกินสองประโยค "
    "งานที่สอง overview: ต้องเขียนให้ครบทุกเหตุผลที่ส่งมา ข้อละหนึ่งรายการ เขียน summary สรุปว่าข่าวที่เกี่ยวกับข้อนั้นพูดถึงอะไร ไม่เกินสามประโยค "
    "แล้วเขียน view เป็นความเห็นของคุณว่า เมื่อดูข่าวรวมกัน เรื่องของธุรกิจกำลังไปทางไหนเมื่อเทียบกับเหตุผลข้อนั้น "
    "และยังขาดข้อมูลอะไรจึงจะมั่นใจได้ ไม่เกินสามประโยค แล้วเลือก lean เป็น supports, contradicts, mixed หรือ unclear "
    "ถ้าไม่มีข่าวชิ้นไหนพูดถึงเรื่องของเหตุผลข้อนั้น ให้เลือก unclear แล้วบอกใน summary ว่าข่าวที่อ่านไม่ได้พูดถึงเรื่องนี้ และข่าวพูดเรื่องอะไรแทน "
    "งานที่สาม brief: เขียน summary สรุปว่าข่าวทั้งหมดที่ให้มาพูดถึงเรื่องอะไรของบริษัทเป็นหลัก ไม่เกินสามประโยค "
    "แล้วเขียน not_recorded ว่ามีเรื่องสำคัญของธุรกิจเรื่องไหนในข่าว ที่ไม่อยู่ในเหตุผลที่เขาจดไว้ และเรื่องนั้นกระทบธุรกิจด้านไหน ไม่เกินสองประโยค ถ้าไม่มีให้เว้นว่าง "
    "กติกา: ใช้เฉพาะข้อความของข่าวที่ให้มา ห้ามเติมข้อเท็จจริงหรือตัวเลขที่ไม่มีในข่าว ไม่ต้องนับจำนวนข่าว "
    "ความเห็นต้องเป็นเรื่องของธุรกิจและเหตุผลที่จด ไม่ใช่เรื่องราคาหุ้น ห้ามคาดการณ์ราคาหุ้น ห้ามบอกว่าควรซื้อ ขาย หรือถือ "
    "ห้ามพูดถึงราคาเป้าหมายหรือคำแนะนำซื้อขายของนักวิเคราะห์ แม้ในข่าวจะมี "
    "ถ้าข่าวไม่พอให้ตัดสิน ให้ตอบ unclear และบอกตรง ๆ ว่าไม่พอ เขียนทุกอย่างเป็นภาษาไทย "
    "ชื่อเฉพาะของต่างประเทศ เช่น ชื่อสถานที่ บริษัท หรือบุคคล ให้คงตัวสะกดภาษาอังกฤษตามที่อยู่ในข่าว ไม่ต้องทับศัพท์เป็นไทย"
)
READ_SCHEMA = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "article_id": {"type": "integer"},
                    "reason_id": {"type": "string"},
                    "relation": {"type": "string", "enum": list(RELATIONS)},
                    "why": {"type": "string"},
                },
                "required": ["article_id", "reason_id", "relation", "why"],
            },
        },
        "overview": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "reason_id": {"type": "string"},
                    "lean": {"type": "string", "enum": list(LEANS)},
                    "summary": {"type": "string"},
                    "view": {"type": "string"},
                },
                "required": ["reason_id", "lean", "summary", "view"],
            },
        },
        "brief": {
            "type": "object",
            "properties": {"summary": {"type": "string"}, "not_recorded": {"type": "string"}},
            "required": ["summary", "not_recorded"],
        },
    },
    "required": ["items", "overview", "brief"],
}

NO_BACKING = "ความเห็นไม่มีข่าวที่ผ่านการตรวจรองรับ"


def _source_text(article: dict) -> str:
    """What a sentence about this article may draw on: its title, summary and date (also as a Thai year)."""
    day = (article.get("published") or "")[:10]
    thai_year = str(int(day[:4]) + 543) if day[:4].isdigit() else ""
    return f"{article.get('title') or ''} {article.get('summary') or ''} {day} {thai_year}"


def read_news(reasons: list, articles: list, model: Model) -> dict:
    """How each news item relates to each recorded reason, after the checks.

    ``reasons`` are dicts with ``id`` and ``text``. ``articles`` are dicts with
    ``id``, ``title``, ``summary``, ``source`` and ``published``. Returns what was
    kept, how many answers were dropped and why, and the model's token use.
    ``overview`` holds, per reason, a summary of the news and the model's view.
    """
    articles = articles[:MAX_ARTICLES]
    if not reasons or not articles:
        return {"connected": True, "state": "nothing_to_read", "model": getattr(model, "name", "model"), "items": [],
                "dropped": {}, "read": {"articles": len(articles), "reasons": len(reasons)}, "usage": {}}
    user = json.dumps({
        "reasons": [{"reason_id": r["id"], "text": r["text"]} for r in reasons],
        "news": [{"article_id": a["id"], "title": a.get("title") or "", "summary": a.get("summary") or "",
                  "source": a.get("source") or "", "date": (a.get("published") or "")[:10]} for a in articles],
    }, ensure_ascii=False)
    try:
        data, usage = model(READ_SYSTEM, user, READ_SCHEMA)
    except Exception as exc:  # the check must still return its code-computed parts
        logger.warning("Tiny AI step failed; the check is returned from code alone", exc_info=True)
        why = getattr(exc, "why", "other")
        return {"connected": True, "model": getattr(model, "name", "model"), "items": [], "dropped": {},
                "read": {"articles": len(articles), "reasons": len(reasons)}, "usage": {}, "state": "failed",
                "error": FAILED_NOTES.get(why, FAILED_NOTES["other"])}

    by_id = {a["id"]: a for a in articles}
    reason_ids = {r["id"] for r in reasons}
    kept, dropped, seen, unrelated = [], {}, set(), set()

    def drop(reason: str) -> None:
        dropped[reason] = dropped.get(reason, 0) + 1

    for item in (data or {}).get("items", []) if isinstance(data, dict) else []:
        article = by_id.get(item.get("article_id")) if isinstance(item, dict) else None
        if article is None or item.get("reason_id") not in reason_ids or item.get("relation") not in RELATIONS:
            drop("อ้างถึงข่าวหรือเหตุผลที่ไม่ได้ส่งให้")
            continue
        why = " ".join(str(item.get("why") or "").split())[:MAX_WHY]
        if item["relation"] == "unrelated":      # nothing is shown for these, so only the count is kept
            unrelated.add(article["id"])
            continue
        problem = problem_in(why, _source_text(article))
        if problem:
            drop(problem)
            continue
        pair = (article["id"], item["reason_id"])
        if pair in seen:
            continue
        seen.add(pair)
        kept.append({"article_id": article["id"], "reason_id": item["reason_id"], "relation": item["relation"],
                     "relation_label": RELATIONS[item["relation"]], "why": why,
                     "title": article.get("title"), "source": article.get("source"), "url": article.get("url"),
                     "published": (article.get("published") or "")[:10]})
    # The view of each reason is checked against every news text that was sent. A view that
    # leans one way is kept only when a checked item ties a news article to that reason; with
    # no such item the only view allowed is "the news do not speak to this reason".
    everything = " ".join(_source_text(a) for a in articles)
    overview, done = [], set()
    for entry in (data or {}).get("overview", []) if isinstance(data, dict) else []:
        if not isinstance(entry, dict) or entry.get("reason_id") not in reason_ids or entry.get("lean") not in LEANS:
            drop("อ้างถึงข่าวหรือเหตุผลที่ไม่ได้ส่งให้")
            continue
        if entry["reason_id"] in done:
            continue
        summary = " ".join(str(entry.get("summary") or "").split())[:MAX_VIEW]
        view = " ".join(str(entry.get("view") or "").split())[:MAX_VIEW]
        based_on = sum(1 for item in kept if item["reason_id"] == entry["reason_id"])
        if not summary or not view:
            continue
        if based_on == 0 and entry["lean"] != "unclear":
            drop(NO_BACKING)
            continue
        problem = problem_in(f"{summary} {view}", everything)
        if problem:
            drop(problem)
            continue
        done.add(entry["reason_id"])
        overview.append({"reason_id": entry["reason_id"], "lean": entry["lean"], "lean_label": LEANS[entry["lean"]],
                         "summary": summary, "view": view, "based_on": based_on})
    # What the news as a whole are about, and what they raise that the person did not record.
    raw = data.get("brief") if isinstance(data, dict) and isinstance(data.get("brief"), dict) else {}
    brief = {}
    for key in ("summary", "not_recorded"):
        text = " ".join(str(raw.get(key) or "").split())[:MAX_VIEW]
        if not text:
            continue
        problem = problem_in(text, everything)
        if problem:
            drop(problem)
        else:
            brief[key] = text
    related = {item["article_id"] for item in kept}
    return {"connected": True, "state": "called", "model": getattr(model, "name", "model"), "items": kept,
            "overview": overview, "brief": brief, "dropped": dropped,
            "counts": {"related": len(related), "unrelated": len(unrelated - related)},
            "read": {"articles": len(articles), "reasons": len(reasons)}, "usage": usage or {}}


MATCH_SYSTEM = (
    "ผู้ใช้พิมพ์เหตุผลที่ซื้อหุ้นด้วยคำของตัวเอง ให้เลือกจากรายการที่ให้มาว่าเหตุผลนี้ตรงกับข้อไหน ได้ไม่เกินสองข้อ "
    "ถ้าไม่ตรงกับข้อไหนเลย ให้ตอบรายการว่าง ห้ามแต่งข้อใหม่ และห้ามตัดสินว่าเหตุผลดีหรือไม่ดี"
)
MATCH_SCHEMA = {
    "type": "object",
    "properties": {"option_ids": {"type": "array", "items": {"type": "string"}}},
    "required": ["option_ids"],
}


def match_reason(text: str, options: list, model: Model, problems: Optional[list] = None) -> list:
    """Up to two option ids that a typed reason corresponds to. Empty when none fits or the model fails.

    When the model fails and ``problems`` is given, why it failed is appended to it.
    """
    allowed = [o["id"] for o in options if o.get("checkable")]
    if not (text or "").strip() or not allowed:
        return []
    user = json.dumps({"typed": text.strip()[:200],
                       "options": [{"option_id": o["id"], "text": o["text"]} for o in options if o["id"] in allowed]},
                      ensure_ascii=False)
    try:
        data, _ = model(MATCH_SYSTEM, user, MATCH_SCHEMA)
    except Exception as exc:
        logger.warning("Tiny AI could not match a typed reason", exc_info=True)
        if problems is not None:
            problems.append(getattr(exc, "why", "other"))
        return []
    picked = data.get("option_ids", []) if isinstance(data, dict) else []
    return list(dict.fromkeys(i for i in picked if i in allowed))[:2]


# ---- provider: Gemini over its REST generateContent call -------------------------------------

# GEMINI_BASE_URL exists for a proxy or a local stand-in during tests; leave it unset to call Google.
GEMINI_BASE = "https://generativelanguage.googleapis.com"
GEMINI_PATH = "/v1beta/models/{model}:generateContent"
GEMINI_TIMEOUT = 25
# The page is public and has no sign-in, so the number of model calls this process may
# make in a minute is capped. Past the cap a check still returns everything code computed.
CALLS_PER_MINUTE_ENV = "GEMINI_MAX_CALLS_PER_MINUTE"
DEFAULT_CALLS_PER_MINUTE = 20
_recent_calls: deque = deque()
_calls_lock = threading.Lock()


def _take_call_slot(now: Optional[float] = None) -> bool:
    """Count one model call. False when this minute's allowance is already used."""
    try:
        allowed = int(os.getenv(CALLS_PER_MINUTE_ENV, "") or DEFAULT_CALLS_PER_MINUTE)
    except ValueError:
        allowed = DEFAULT_CALLS_PER_MINUTE
    now = time.monotonic() if now is None else now
    with _calls_lock:
        while _recent_calls and now - _recent_calls[0] >= 60:
            _recent_calls.popleft()
        if len(_recent_calls) >= allowed:
            return False
        _recent_calls.append(now)
        return True


def _gemini_schema(schema: dict) -> dict:
    """The same schema with type names in capitals, the spelling Gemini's REST call documents."""
    out = {}
    for key, value in schema.items():
        if key == "type" and isinstance(value, str):
            out[key] = value.upper()
        elif key == "properties":
            out[key] = {name: _gemini_schema(sub) for name, sub in value.items()}
        elif isinstance(value, dict):
            out[key] = _gemini_schema(value)
        else:
            out[key] = value
    return out


# The shape of a provider key a visitor may bring. Checked before the key is used anywhere.
# Newer Google AI Studio keys carry a dot ("AQ." and the rest). Keep in step with OwnKey in app/api/tiny.py.
OWN_KEY_SHAPE = re.compile(r"^[A-Za-z0-9._\-]{20,200}$")
# The model a visitor's own key is used with when the server names none.
OWN_KEY_MODEL = "gemini-3.5-flash-lite"


def gemini_from_env() -> Optional[Model]:
    """A Gemini-backed model when GEMINI_API_KEY and GEMINI_MODEL are set, otherwise None.

    The model id is not guessed here: copy the one your key can use from Google AI Studio.
    """
    key, name = os.getenv("GEMINI_API_KEY", "").strip(), os.getenv("GEMINI_MODEL", "").strip()
    if not key or not name:
        return None
    return _gemini(key, name)


def gemini_with_key(key: Optional[str]) -> Optional[Model]:
    """A Gemini-backed model that spends the visitor's own key, or None when the key has the wrong shape.

    The key is held only for this one request: it is never stored, logged or sent back.
    """
    key = (key or "").strip()
    if not OWN_KEY_SHAPE.match(key):
        return None
    model = _gemini(key, os.getenv("GEMINI_MODEL", "").strip() or OWN_KEY_MODEL)
    model.own_key = True
    return model


def _gemini(key: str, name: str) -> Model:
    def call(system: str, user: str, schema: dict) -> tuple:
        if not _take_call_slot():
            raise ModelProblem("The per-minute allowance of model calls is used up")
        body = json.dumps({
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": user}]}],
            "generationConfig": {"temperature": 0, "responseMimeType": "application/json",
                                 "responseSchema": _gemini_schema(schema)},
        }).encode("utf-8")
        base = os.getenv("GEMINI_BASE_URL", "").strip().rstrip("/") or GEMINI_BASE
        request = Request(base + GEMINI_PATH.format(model=name), data=body, method="POST",
                          headers={"Content-Type": "application/json", "x-goog-api-key": key})
        try:
            with urlopen(request, timeout=GEMINI_TIMEOUT) as response:
                answer = json.loads(response.read().decode("utf-8"))
            text = answer["candidates"][0]["content"]["parts"][0]["text"]
            usage = answer.get("usageMetadata", {})
            return json.loads(text), {"input_tokens": usage.get("promptTokenCount"),
                                      "output_tokens": usage.get("candidatesTokenCount")}
        except HTTPError as exc:
            # The provider's answer body can repeat parts of the request, so it is not kept.
            why = "key" if exc.code in (400, 401, 403) else "quota" if exc.code == 429 else "other"
            raise ModelProblem(f"Gemini answered with status {exc.code}", why) from None
        except Exception as exc:
            raise ModelProblem("Gemini did not return a usable answer") from exc

    call.name = name
    call.own_key = False
    return call


__all__ = ["LEANS", "RELATIONS", "read_news", "match_reason", "numbers_in", "invented_numbers", "gives_advice",
           "forecasts_price", "problem_in",
           "gemini_from_env", "gemini_with_key", "ModelProblem", "MAX_ARTICLES", "FAILED_NOTES"]
