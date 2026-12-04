"""Team mode: the one switch that allows requests which change stored data.

The public deployment has no sign-in, so by default every endpoint that writes
to the database, uploads a file or makes the server fetch an address somebody
typed is refused. The team sets ``TEAM_MODE=1`` on its own machines to use
those endpoints. ``TINY_SOURCES_EDITABLE`` is the earlier name of the same
switch and is still accepted.

This is a deployment switch, not a login. Never set it on a host outsiders can reach.
"""

import os
from datetime import date, datetime, timedelta, timezone

from fastapi import HTTPException, status

TEAM_ENV = "TEAM_MODE"
OLD_TEAM_ENV = "TINY_SOURCES_EDITABLE"
_ON = ("1", "true", "yes")

# Dates in this app are Thai calendar days, whatever clock the host runs on.
BANGKOK = timezone(timedelta(hours=7))


def team_mode() -> bool:
    return any(os.getenv(name, "").strip().lower() in _ON for name in (TEAM_ENV, OLD_TEAM_ENV))


def require_team_mode() -> None:
    """FastAPI dependency for endpoints that change stored data."""
    if not team_mode():
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="ทำได้เฉพาะตอนรันในเครื่องของทีม (ตั้ง TEAM_MODE=1)")


def thai_today() -> date:
    return datetime.now(BANGKOK).date()


__all__ = ["BANGKOK", "TEAM_ENV", "require_team_mode", "team_mode", "thai_today"]
