"""News feeds a team member adds from the web page, and safe checks on a feed address.

Adding a feed makes this server fetch an address somebody typed. That is only
allowed when ``TINY_SOURCES_EDITABLE`` is set, which the team does on its own
machines. The public demo stays read-only: visitors can still choose which
outlets a check uses, because that choice lives in their own browser.
"""

import ipaddress
import os
import socket
from typing import List, Optional
from urllib.parse import urlparse
from urllib.request import HTTPRedirectHandler, Request, build_opener

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.services.news_service import REQUEST_HEADERS, _parse_rss_feed
from app.services.news_sources import NewsSource

EDIT_ENV = "TINY_SOURCES_EDITABLE"
MAX_CUSTOM = 10
MAX_BYTES = 2_000_000
TIMEOUT_SECONDS = 10
NAME_MAX = 60
URL_MAX = 500


class FeedProblem(ValueError):
    """The address cannot be used as a feed. The message is shown to the person who typed it."""


def editable() -> bool:
    return os.getenv(EDIT_ENV, "").strip().lower() in ("1", "true", "yes")


def check_address(url: str) -> str:
    """Accept only an https address on the public internet. Returns the trimmed address."""
    url = (url or "").strip()
    parts = urlparse(url)
    if parts.scheme != "https":
        raise FeedProblem("ที่อยู่ต้องขึ้นต้นด้วย https://")
    if not parts.hostname or len(url) > URL_MAX or parts.username or parts.password:
        raise FeedProblem("ที่อยู่นี้ใช้ไม่ได้")
    try:
        found = socket.getaddrinfo(parts.hostname, parts.port or 443, proto=socket.IPPROTO_TCP)
    except OSError as exc:
        raise FeedProblem("หาเว็บนี้ไม่เจอ") from exc
    for info in found:
        if not ipaddress.ip_address(info[4][0]).is_global:
            raise FeedProblem("ที่อยู่นี้ไม่ใช่เว็บสาธารณะ")
    return url


class _CheckedRedirects(HTTPRedirectHandler):
    """Every redirect hop must pass the same checks as the first address."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        check_address(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def read_feed(url: str, name: str = "ลองดึง") -> list:
    """Fetch and parse a feed. Raises FeedProblem when it is not a usable RSS or Atom feed."""
    url = check_address(url)
    try:
        with build_opener(_CheckedRedirects).open(Request(url, headers=REQUEST_HEADERS), timeout=TIMEOUT_SECONDS) as response:
            body = response.read(MAX_BYTES + 1)
    except FeedProblem:
        raise
    except Exception as exc:
        raise FeedProblem("เปิดที่อยู่นี้ไม่ได้") from exc
    if len(body) > MAX_BYTES:
        raise FeedProblem("ไฟล์ใหญ่เกินไป")
    items = _parse_rss_feed(body.decode("utf-8", errors="replace"), name)
    if not items:
        raise FeedProblem("อ่านแล้วไม่พบข่าว ที่อยู่นี้อาจไม่ใช่ RSS หรือ Atom")
    return items


def preview(url: str) -> dict:
    """What a feed holds right now, without saving anything."""
    items = read_feed(url)
    days = sorted(item["published_at"].date().isoformat() for item in items if item.get("published_at"))
    return {
        "items": len(items),
        "oldest": days[0] if days else None,
        "newest": days[-1] if days else None,
        "samples": [item.get("title") for item in items[:3] if item.get("title")],
    }


def _ensure_table(db: Session) -> None:
    db.execute(text(
        "CREATE TABLE IF NOT EXISTS tiny_news_sources ("
        "name TEXT PRIMARY KEY, url TEXT NOT NULL, added_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)"
    ))
    db.commit()


def custom_sources(db: Session) -> List[NewsSource]:
    try:
        _ensure_table(db)
        rows = db.execute(text("SELECT name, url FROM tiny_news_sources ORDER BY added_at")).all()
    except Exception:
        db.rollback()
        return []
    return [NewsSource(name=name, url=url, notes="เพิ่มจากหน้าเว็บ") for name, url in rows]


def add_custom(db: Session, name: str, url: str, taken_names: set) -> dict:
    name = " ".join((name or "").split())
    if not 2 <= len(name) <= NAME_MAX:
        raise FeedProblem(f"ชื่อแหล่งต้องยาว 2 ถึง {NAME_MAX} ตัวอักษร")
    existing = custom_sources(db)
    if name in taken_names or any(source.name == name for source in existing):
        raise FeedProblem("มีแหล่งชื่อนี้อยู่แล้ว")
    if len(existing) >= MAX_CUSTOM:
        raise FeedProblem(f"เพิ่มได้ไม่เกิน {MAX_CUSTOM} แหล่ง")
    found = preview(url)                      # also runs the address checks
    db.execute(text("INSERT INTO tiny_news_sources (name, url) VALUES (:name, :url)"), {"name": name, "url": url.strip()})
    db.commit()
    return found


def remove_custom(db: Session, name: str) -> bool:
    _ensure_table(db)
    removed = db.execute(text("DELETE FROM tiny_news_sources WHERE name = :name"), {"name": name}).rowcount
    db.commit()
    return bool(removed)


def site_of(url: Optional[str]) -> Optional[str]:
    return urlparse(url or "").netloc.removeprefix("www.") or None


__all__ = ["FeedProblem", "editable", "check_address", "read_feed", "preview", "custom_sources", "add_custom",
           "remove_custom", "site_of", "MAX_CUSTOM"]
