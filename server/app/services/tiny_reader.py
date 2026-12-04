"""The model step of one check: reuse a stored reading, or decide whether a new call is allowed.

Order of the decisions, cheapest first:

1. No model configured, or nothing to read: no call.
2. The person did not ask for the AI reading of this check, with the team's code: say that
   news is waiting and stop. Nothing the model wrote is shown otherwise, whether it would
   be a new call or a reading stored earlier (the owner's rule, 4 Dec 2026).
3. The same reasons and news were read before: return the stored reading without a new call.
4. Today's allowance of calls is used up: say so, and do not call.
5. Call the model, keep the checked answer, and count the call and its tokens.
"""

import hashlib
import json
import os
from typing import Optional

from sqlalchemy.orm import Session

from app.models.tiny_ai_record import TinyAiReading, TinyAiUsage
from app.services.tiny_ai import MAX_ARTICLES, Model, match_reason, read_news
from app.team_mode import BANGKOK, thai_today

DAILY_ENV = "GEMINI_MAX_CALLS_PER_DAY"
DEFAULT_DAILY_CALLS = 200
# Part of every stored reading's key. Raise it when the prompt or the checks change,
# so readings made under the old rules are not shown again.
RULES_VERSION = "5"

LOCKED_NOTE = "ไทนี่ยังไม่ได้ให้ AI อ่านข่าวของการเช็กครั้งนี้ AI ทำงานเฉพาะเมื่อคุณสั่ง และต้องใส่รหัสของทีมทุกครั้ง"
USED_UP_NOTE = "วันนี้เรียก AI ครบจำนวนที่ทีมตั้งไว้แล้ว ผลในการ์ดนี้จึงมาจากโค้ดอย่างเดียว"


def daily_limit() -> int:
    try:
        return max(0, int(os.getenv(DAILY_ENV, "") or DEFAULT_DAILY_CALLS))
    except ValueError:
        return DEFAULT_DAILY_CALLS


def _today_row(db: Session) -> TinyAiUsage:
    row = db.get(TinyAiUsage, thai_today())
    if row is None:
        row = TinyAiUsage(day=thai_today(), calls=0, input_tokens=0, output_tokens=0)
        db.add(row)
        db.flush()
    return row


def take_daily_slot(db: Session) -> bool:
    """Count one model call against today's allowance. False when the allowance is used up."""
    row = _today_row(db)
    if row.calls >= daily_limit():
        db.commit()
        return False
    row.calls += 1
    db.commit()
    return True


def add_tokens(db: Session, usage: Optional[dict]) -> None:
    usage = usage or {}
    row = _today_row(db)
    row.input_tokens += int(usage.get("input_tokens") or 0)
    row.output_tokens += int(usage.get("output_tokens") or 0)
    db.commit()


def usage_today(db: Session) -> dict:
    row = db.get(TinyAiUsage, thai_today())
    return {"calls": row.calls if row else 0, "input_tokens": row.input_tokens if row else 0,
            "output_tokens": row.output_tokens if row else 0, "daily_limit": daily_limit()}


def _key(model_name: str, reasons: list, news: list) -> str:
    """One key per exact question: the model, the rules, and the text that would be sent."""
    asked = {"model": model_name, "rules": RULES_VERSION,
             "reasons": sorted([r["id"], r["text"]] for r in reasons),
             "news": sorted([a["id"], a.get("title") or "", a.get("summary") or ""] for a in news)}
    return hashlib.sha256(json.dumps(asked, ensure_ascii=False, sort_keys=True).encode("utf-8")).hexdigest()


def read_for_check(db: Session, model: Optional[Model], reasons: list, news: list, may_call: bool,
                   needs_code: bool = True) -> dict:
    """What the model step returns for one check. Never raises: the check must still come back."""
    if model is None:
        return {"connected": False, "state": "off"}
    news = news[:MAX_ARTICLES]
    name = getattr(model, "name", "model")
    if not reasons or not news:
        return read_news(reasons, news, model)          # nothing to read, so nothing is sent
    waiting = {"connected": True, "model": name, "items": [], "dropped": {},
               "read": {"articles": len(news), "reasons": len(reasons)}, "usage": {}}
    if not may_call:
        return {**waiting, "state": "locked", "locked": True, "needs_code": needs_code, "note": LOCKED_NOTE}
    key = _key(name, reasons, news)
    stored = db.get(TinyAiReading, key)
    if stored is not None:
        when = stored.created_at.astimezone(BANGKOK).date().isoformat() if stored.created_at else None
        return {**json.loads(stored.payload), "state": "stored", "stored": True, "read_on": when, "usage": {}}
    if not take_daily_slot(db):
        return {**waiting, "state": "limit", "error": USED_UP_NOTE}
    reading = read_news(reasons, news, model)
    add_tokens(db, reading.get("usage"))
    if not reading.get("error"):
        db.merge(TinyAiReading(key=key, model=name, payload=json.dumps(reading, ensure_ascii=False)))
        db.commit()
    return reading


def match_for_user(db: Session, model: Optional[Model], text: str, options: list, may_call: bool) -> dict:
    """Which offered options a typed reason corresponds to, under the same session and allowance rules."""
    if model is None:
        return {"connected": False, "options": []}
    if not may_call:
        return {"connected": True, "locked": True, "options": []}
    if not take_daily_slot(db):
        return {"connected": True, "used_up": True, "options": []}
    picked = match_reason(text, options, model)
    return {"connected": True, "options": [o for o in options if o["id"] in picked]}


__all__ = ["DAILY_ENV", "LOCKED_NOTE", "add_tokens", "daily_limit", "match_for_user", "read_for_check",
           "take_daily_slot", "usage_today"]
