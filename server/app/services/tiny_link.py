"""A link the user pasted: read the page's own headline, outlet, date and short description.

Used when an idea came from a post or an article the user saw. Tiny reads what the page says
about itself (its meta tags), never the whole article, and stores nothing on the server.
The headline and description become the text that is taken apart into checkable facts,
opinions and forecasts, and the link is kept with the user's record in their own browser.

Fetching an address somebody typed is allowed only in team mode, under the same address
checks as the news feeds (see tiny_sources): https only, a public host, every redirect checked.
"""

import html
import re
from datetime import datetime
from typing import Optional
from urllib.request import Request, build_opener

from app.services.tiny_sources import FeedProblem, _CheckedRedirects, check_address

MAX_BYTES = 1_500_000
TIMEOUT_SECONDS = 10
LOGIN_WALL = re.compile(r"เข้าสู่ระบบ|ลงชื่อเข้าใช้|log ?in|sign ?in|sign up", re.I)
HEADERS = {"User-Agent": "Tiny-prototype/1.0 (reads page title and date only)",
           "Accept": "text/html,application/xhtml+xml"}


def _meta(page: str, *names: str) -> Optional[str]:
    for name in names:
        for pattern in (rf'<meta[^>]+(?:property|name|itemprop)=["\']{re.escape(name)}["\'][^>]*content=["\']([^"\']+)',
                        rf'<meta[^>]+content=["\']([^"\']+)["\'][^>]*(?:property|name|itemprop)=["\']{re.escape(name)}["\']'):
            found = re.search(pattern, page, re.I)
            if found:
                return " ".join(html.unescape(found.group(1)).split())
    return None


def _day(text: Optional[str]) -> Optional[str]:
    if not text:
        return None
    found = re.search(r"(20\d\d)-(\d\d)-(\d\d)", text)
    if not found:
        return None
    try:
        return datetime(int(found.group(1)), int(found.group(2)), int(found.group(3))).date().isoformat()
    except ValueError:
        return None


def parse_page(page: str, url: str) -> dict:
    """The headline, outlet, date and description a page declares about itself."""
    title = _meta(page, "og:title", "twitter:title")
    if not title:
        found = re.search(r"<title[^>]*>(.*?)</title>", page, re.S | re.I)
        title = " ".join(html.unescape(found.group(1)).split()) if found else None
    when = _meta(page, "article:published_time", "og:article:published_time", "datePublished", "pubdate", "publish-date", "date")
    if not when:
        found = re.search(r'"datePublished"\s*:\s*"([^"]+)"', page)
        when = found.group(1) if found else None
    description = _meta(page, "og:description", "twitter:description", "description")
    site = _meta(page, "og:site_name") or re.sub(r"^www\.", "", re.sub(r"^https?://([^/]+).*$", r"\1", url))
    if not title:
        raise FeedProblem("อ่านหัวข้อจากลิงก์นี้ไม่ได้ ลองคัดลอกข้อความมาวางแทน")
    # A sign-in page answers with its own title ("Facebook - เข้าสู่ระบบ"), which is not the post.
    if LOGIN_WALL.search(title):
        raise FeedProblem("ลิงก์นี้ต้องล็อกอินก่อนอ่าน ให้คัดลอกข้อความของโพสต์มาวางแทน")
    return {"url": url, "title": title[:300], "site": site[:120], "published": _day(when),
            "description": (description or "")[:1200]}


def read_link(url: str) -> dict:
    """Fetch the page at a public https address and read what it says about itself."""
    url = check_address(url)
    try:
        with build_opener(_CheckedRedirects).open(Request(url, headers=HEADERS), timeout=TIMEOUT_SECONDS) as response:
            kind = response.headers.get("Content-Type", "")
            body = response.read(MAX_BYTES + 1)
    except FeedProblem:
        raise
    except Exception as exc:
        raise FeedProblem("เปิดลิงก์นี้ไม่ได้ ถ้าเป็นโพสต์ที่ต้องล็อกอินก่อน ให้คัดลอกข้อความมาวางแทน") from exc
    if "html" not in kind.lower():
        raise FeedProblem("ลิงก์นี้ไม่ใช่หน้าเว็บ")
    return parse_page(body[:MAX_BYTES].decode("utf-8", errors="replace"), url)
