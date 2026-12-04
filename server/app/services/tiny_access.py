"""Who may spend the team's model allowance.

The page is public. Reading and checking stay open to everyone, because code does
that work for free. A call to the language model costs the team's quota, so:

- the model is never called by itself. A check runs on code alone until the person
  asks for the AI reading of that one check;
- asking needs the team's access code, typed for that request. Nothing is remembered
  between requests: there is no session and no cookie (the owner's rule, 4 Dec 2026);
- ``TINY_AI_ACCESS_CODE`` holds the code. It lives only in the server's environment.
  With no code set, asking is enough on a team machine (team mode) and impossible
  anywhere else, so a public host can never spend quota by accident.
"""

import hmac
import os
import threading
import time
from collections import deque
from typing import Optional

from app.team_mode import team_mode

CODE_ENV = "TINY_AI_ACCESS_CODE"
MIN_CODE_LENGTH = 12
# Wrong codes one visitor may send before having to wait.
MAX_WRONG = 5
WRONG_WINDOW_SECONDS = 5 * 60
_MAX_TRACKED = 2000

_wrong: dict = {}
_wrong_lock = threading.Lock()


class WrongCode(Exception):
    """The code that came with a request for the AI reading is not the team's code."""


class TooManyWrong(Exception):
    """This visitor sent too many wrong codes and has to wait."""


def _code() -> str:
    return os.getenv(CODE_ENV, "").strip()


def code_is_usable() -> bool:
    """A code is set and long enough that guessing it is not practical."""
    return len(_code()) >= MIN_CODE_LENGTH


def code_required() -> bool:
    """True when a request for the AI reading must carry the team's code."""
    return code_is_usable() or not team_mode()


def too_many_wrong(visitor: str, now: Optional[float] = None) -> bool:
    now = time.monotonic() if now is None else now
    with _wrong_lock:
        tries = _wrong.get(visitor)
        while tries and now - tries[0] >= WRONG_WINDOW_SECONDS:
            tries.popleft()
        return bool(tries) and len(tries) >= MAX_WRONG


def check_code(given: str, visitor: str, now: Optional[float] = None) -> bool:
    """Compare a typed code with the team's code, counting wrong tries per visitor."""
    ok = code_is_usable() and hmac.compare_digest((given or "").strip().encode("utf-8"), _code().encode("utf-8"))
    if ok:
        return True
    now = time.monotonic() if now is None else now
    with _wrong_lock:
        if len(_wrong) >= _MAX_TRACKED and visitor not in _wrong:
            _wrong.clear()                         # bounded memory beats a perfect count
        _wrong.setdefault(visitor, deque()).append(now)
    return False


def asked_and_allowed(code: Optional[str], visitor: str) -> bool:
    """Whether this request may use the model.

    ``code`` is None when the person did not ask for the AI reading: the answer is
    then False and nothing is checked. Raises WrongCode or TooManyWrong when they
    asked with a code that does not open it.
    """
    if code is None:
        return False
    if not code_required():
        return True
    if too_many_wrong(visitor):
        raise TooManyWrong()
    if not check_code(code, visitor):
        raise WrongCode()
    return True


__all__ = ["CODE_ENV", "TooManyWrong", "WrongCode", "asked_and_allowed", "check_code", "code_is_usable",
           "code_required", "too_many_wrong"]
