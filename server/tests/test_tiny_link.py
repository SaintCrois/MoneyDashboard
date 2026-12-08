"""A pasted link: what is read from the page, which addresses are refused, and who may ask."""

import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.services import tiny_link  # noqa: E402
from app.services.tiny_sources import FeedProblem  # noqa: E402

PAGE = """<html><head><title>fallback title</title>
<meta property="og:title" content="PTTEP กำไรไตรมาส 1 ลดลง &amp; ปันผลคงเดิม">
<meta property="og:site_name" content="Test Post">
<meta property="article:published_time" content="2026-04-30T17:56:00+07:00">
<meta name="description" content="บริษัทแจ้งกำไรสุทธิลดลงจากปีก่อน">
</head><body>ignored body</body></html>"""


def test_the_page_says_what_it_is_in_its_own_tags():
    read = tiny_link.parse_page(PAGE, "https://x.example/news/1")
    assert read == {"url": "https://x.example/news/1", "title": "PTTEP กำไรไตรมาส 1 ลดลง & ปันผลคงเดิม", "site": "Test Post",
                    "published": "2026-04-30", "description": "บริษัทแจ้งกำไรสุทธิลดลงจากปีก่อน"}
    bare = tiny_link.parse_page("<title> only a title </title>", "https://www.x.example/a")
    assert bare["title"] == "only a title" and bare["site"] == "x.example" and bare["published"] is None
    with pytest.raises(FeedProblem):
        tiny_link.parse_page("<html><body>no title</body></html>", "https://x.example/a")
    with pytest.raises(FeedProblem, match="ล็อกอิน"):
        tiny_link.parse_page('<meta property="og:title" content="Facebook - เข้าสู่ระบบหรือสมัครใช้งาน">', "https://www.facebook.com/")


def test_only_public_https_addresses_are_fetched():
    for bad in ("http://x.example/a", "https://localhost/a", "https://127.0.0.1/a", "https://user:pw@x.example/a"):
        with pytest.raises(FeedProblem):
            tiny_link.check_address(bad)


def test_the_link_endpoint_reads_on_a_team_machine_and_refuses_elsewhere(client, monkeypatch):
    from app.api import tiny as api
    monkeypatch.setattr(api.tiny_link, "read_link", lambda url: tiny_link.parse_page(PAGE, url))
    answer = client.post("/api/tiny/link", json={"url": "https://x.example/news/1"})
    assert answer.status_code == 200 and answer.json()["published"] == "2026-04-30"

    def refuse(url):
        raise FeedProblem("เปิดลิงก์นี้ไม่ได้")
    monkeypatch.setattr(api.tiny_link, "read_link", refuse)
    refused = client.post("/api/tiny/link", json={"url": "https://x.example/news/2"})
    assert refused.status_code == 422 and refused.json()["detail"] == "เปิดลิงก์นี้ไม่ได้"
    monkeypatch.delenv("TEAM_MODE")
    monkeypatch.delenv("TINY_SOURCES_EDITABLE", raising=False)
    assert client.post("/api/tiny/link", json={"url": "https://x.example/news/1"}).status_code == 403
