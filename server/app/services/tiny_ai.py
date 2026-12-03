"""The one place a language model is used: reading text. Code computes every number.

Two jobs:

1. ``read_news``: say how each news item relates to each reason the user recorded.
2. ``match_reason``: say which checkable option a reason the user typed corresponds to.

Nothing a model writes reaches the screen before these checks:

- ids and labels must come from the lists that were sent to it;
- a sentence may not contain a number that is not in the news item it explains;
- a sentence may not tell the user to buy, sell or hold.

The model is any callable ``(system, user, schema) -> (data, usage)``, so the
checks are tested without a network and the provider can be swapped.
"""

import json
import os
import re
from typing import Callable, Optional
from urllib.request import Request, urlopen

RELATIONS = {
    "supports": "ข่าวนี้ไปทางเดียวกับเหตุผล",
    "contradicts": "ข่าวนี้ขัดกับเหตุผล",
    "unrelated": "ข่าวนี้ไม่เกี่ยวกับเหตุผล",
    "unclear": "อ่านแล้วยังบอกไม่ได้",
}
MAX_ARTICLES = 12
MAX_WHY = 300
ADVICE_WORDS = ("ควรซื้อ", "ควรขาย", "ควรถือ", "แนะนำให้ซื้อ", "แนะนำให้ขาย", "แนะนำให้ถือ", "น่าซื้อ", "น่าขาย")
_THAI_DIGITS = str.maketrans("๐๑๒๓๔๕๖๗๘๙", "0123456789")
_NUMBER = re.compile(r"\d+(?:[.,]\d+)*")

Model = Callable[[str, str, dict], tuple]


class ModelProblem(Exception):
    """The model could not be reached or did not answer in the agreed shape."""


def numbers_in(text: str) -> set:
    """Every number in a text, written the same way so they can be compared (1,200.50 -> 1200.50)."""
    found = _NUMBER.findall((text or "").translate(_THAI_DIGITS))
    return {number.replace(",", "").rstrip(".") for number in found}


def invented_numbers(sentence: str, source: str) -> list:
    """Numbers the sentence uses that are not in the text it is about."""
    return sorted(numbers_in(sentence) - numbers_in(source))


READ_SYSTEM = (
    "คุณช่วยนักลงทุนมือใหม่อ่านข่าว หน้าที่มีอย่างเดียวคือบอกว่าข่าวแต่ละชิ้นเกี่ยวกับเหตุผลที่เขาจดไว้ตอนซื้อหุ้นยังไง "
    "ใช้เฉพาะข้อความของข่าวที่ให้มา ห้ามเติมข้อเท็จจริงหรือตัวเลขที่ไม่มีในข่าว ห้ามคาดการณ์ราคา "
    "ห้ามบอกว่าควรซื้อ ขาย หรือถือ ถ้าข่าวไม่พอให้ตัดสิน ให้ตอบ unclear "
    "เขียนเหตุผลสั้น ๆ เป็นภาษาไทยไม่เกินสองประโยค"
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
        }
    },
    "required": ["items"],
}


def read_news(reasons: list, articles: list, model: Model) -> dict:
    """How each news item relates to each recorded reason, after the checks.

    ``reasons`` are dicts with ``id`` and ``text``. ``articles`` are dicts with
    ``id``, ``title``, ``summary``, ``source`` and ``published``. Returns what was
    kept, how many answers were dropped and why, and the model's token use.
    """
    articles = articles[:MAX_ARTICLES]
    if not reasons or not articles:
        return {"connected": True, "model": getattr(model, "name", "model"), "items": [], "dropped": {},
                "read": {"articles": len(articles), "reasons": len(reasons)}, "usage": {}}
    user = json.dumps({
        "reasons": [{"reason_id": r["id"], "text": r["text"]} for r in reasons],
        "news": [{"article_id": a["id"], "title": a.get("title") or "", "summary": a.get("summary") or "",
                  "source": a.get("source") or "", "date": (a.get("published") or "")[:10]} for a in articles],
    }, ensure_ascii=False)
    try:
        data, usage = model(READ_SYSTEM, user, READ_SCHEMA)
    except Exception as exc:  # the check must still return its code-computed parts
        return {"connected": True, "model": getattr(model, "name", "model"), "items": [], "dropped": {},
                "read": {"articles": len(articles), "reasons": len(reasons)}, "usage": {},
                "error": "AI ตอบไม่สำเร็จ ผลในการ์ดนี้จึงมาจากโค้ดอย่างเดียว"}

    by_id = {a["id"]: a for a in articles}
    reason_ids = {r["id"] for r in reasons}
    kept, dropped, seen = [], {}, set()

    def drop(reason: str) -> None:
        dropped[reason] = dropped.get(reason, 0) + 1

    for item in (data or {}).get("items", []) if isinstance(data, dict) else []:
        article = by_id.get(item.get("article_id")) if isinstance(item, dict) else None
        if article is None or item.get("reason_id") not in reason_ids or item.get("relation") not in RELATIONS:
            drop("อ้างถึงข่าวหรือเหตุผลที่ไม่ได้ส่งให้")
            continue
        why = " ".join(str(item.get("why") or "").split())[:MAX_WHY]
        source_text = f"{article.get('title') or ''} {article.get('summary') or ''}"
        if invented_numbers(why, source_text):
            drop("มีตัวเลขที่ไม่ได้อยู่ในข่าว")
            continue
        if any(word in why for word in ADVICE_WORDS):
            drop("มีคำแนะนำให้ซื้อ ขาย หรือถือ")
            continue
        pair = (article["id"], item["reason_id"])
        if pair in seen or item["relation"] == "unrelated":
            continue
        seen.add(pair)
        kept.append({"article_id": article["id"], "reason_id": item["reason_id"], "relation": item["relation"],
                     "relation_label": RELATIONS[item["relation"]], "why": why,
                     "title": article.get("title"), "source": article.get("source"), "url": article.get("url"),
                     "published": (article.get("published") or "")[:10]})
    return {"connected": True, "model": getattr(model, "name", "model"), "items": kept, "dropped": dropped,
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


def match_reason(text: str, options: list, model: Model) -> list:
    """Up to two option ids that a typed reason corresponds to. Empty when none fits or the model fails."""
    allowed = [o["id"] for o in options if o.get("checkable")]
    if not (text or "").strip() or not allowed:
        return []
    user = json.dumps({"typed": text.strip()[:200],
                       "options": [{"option_id": o["id"], "text": o["text"]} for o in options if o["id"] in allowed]},
                      ensure_ascii=False)
    try:
        data, _ = model(MATCH_SYSTEM, user, MATCH_SCHEMA)
    except Exception:
        return []
    picked = data.get("option_ids", []) if isinstance(data, dict) else []
    return list(dict.fromkeys(i for i in picked if i in allowed))[:2]


# ---- provider: Gemini over its REST generateContent call -------------------------------------

# GEMINI_BASE_URL exists for a proxy or a local stand-in during tests; leave it unset to call Google.
GEMINI_BASE = "https://generativelanguage.googleapis.com"
GEMINI_PATH = "/v1beta/models/{model}:generateContent"
GEMINI_TIMEOUT = 25


def gemini_from_env() -> Optional[Model]:
    """A Gemini-backed model when GEMINI_API_KEY and GEMINI_MODEL are set, otherwise None.

    The model id is not guessed here: copy the one your key can use from Google AI Studio.
    """
    key, name = os.getenv("GEMINI_API_KEY", "").strip(), os.getenv("GEMINI_MODEL", "").strip()
    if not key or not name:
        return None

    def call(system: str, user: str, schema: dict) -> tuple:
        body = json.dumps({
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": user}]}],
            "generationConfig": {"temperature": 0, "responseMimeType": "application/json", "responseSchema": schema},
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
        except Exception as exc:
            raise ModelProblem("Gemini did not return a usable answer") from exc

    call.name = name
    return call


__all__ = ["RELATIONS", "read_news", "match_reason", "numbers_in", "invented_numbers", "gemini_from_env",
           "ModelProblem", "MAX_ARTICLES"]
