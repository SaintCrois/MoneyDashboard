"""Tests for hand-entered news: cleaning rows, reading a CSV, and the Thai company names in the matcher."""

import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.services.keyword_insight import rank_news  # noqa: E402
from app.services.news_import import MAX_ROWS, RowProblem, _clean, parse_csv  # noqa: E402

GOOD = {"published": "2025-03-14", "source": "ข่าวหุ้น ก", "title": "ทอท. เผยผู้โดยสารลดลงในไตรมาสแรก",
        "url": "https://news.example.com/aot-1", "summary": ""}


def test_a_complete_row_is_accepted_and_tidied():
    row = _clean({**GOOD, "title": "  ทอท.   เผยผู้โดยสารลดลงในไตรมาสแรก "})
    assert row["title"] == "ทอท. เผยผู้โดยสารลดลงในไตรมาสแรก"
    assert row["day"].isoformat() == "2025-03-14"


@pytest.mark.parametrize("change", [{"published": "14/03/2025"}, {"published": "2999-01-01"}, {"published": ""},
                                    {"url": "ftp://x.example.com/a"}, {"url": "not a link"}, {"title": "abc"},
                                    {"source": ""}, {"summary": "x" * 2001}])
def test_rows_with_a_bad_field_are_refused_with_a_reason(change):
    with pytest.raises(RowProblem) as problem:
        _clean({**GOOD, **change})
    assert str(problem.value)


def test_csv_needs_the_named_columns_and_has_a_row_limit():
    rows = parse_csv("﻿published,source,title,url,summary\n2025-03-14,ก,หัวข้อข่าวตัวอย่าง,https://a.example.com/1,\n")
    assert rows == [{"published": "2025-03-14", "source": "ก", "title": "หัวข้อข่าวตัวอย่าง", "url": "https://a.example.com/1", "summary": ""}]
    with pytest.raises(RowProblem):
        parse_csv("date,outlet,headline,link\n2025-03-14,ก,หัวข้อ,https://a.example.com/1\n")
    too_many = "published,source,title,url\n" + "2025-03-14,ก,หัวข้อข่าวตัวอย่าง,https://a.example.com/1\n" * (MAX_ROWS + 1)
    with pytest.raises(RowProblem):
        parse_csv(too_many)


AOT = {"ticker": "AOT", "name": "Airports of Thailand", "industry_name": "Tourism", "sector": "", "description": ""}
PTT = {"ticker": "PTT", "name": "PTT Public Company", "industry_name": "Energy", "sector": "", "description": ""}


def _article(i, title):
    return {"id": i, "title": title, "summary": "", "source": "x", "url": f"u{i}", "published_at": "2025-03-01T05:00:00"}


def test_a_thai_headline_using_the_company_s_thai_name_counts_as_naming_it():
    articles = [_article(1, "ทอท. เผยผู้โดยสารลดลงหลังปรับค่าธรรมเนียม"), _article(2, "ท่าอากาศยานไทยเลื่อนแผนลงทุน"),
                _article(3, "ตลาดหุ้นไทยปิดลบตามตลาดต่างประเทศ")]
    assert sorted(r["article"]["id"] for r in rank_news(AOT, articles, limit=9, level="strict")) == [1, 2]


def test_a_subsidiary_s_thai_name_does_not_count_as_naming_the_parent():
    articles = [_article(1, "ปตท.สผ. ประกาศกำไรไตรมาสแรก")]
    assert rank_news(PTT, articles, limit=9, level="strict") == []


@pytest.fixture
def db():
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    from app.models.news_article import NewsArticle

    engine = create_engine("sqlite://")
    NewsArticle.__table__.create(engine)
    session = sessionmaker(bind=engine)()
    yield session
    session.close()


def test_import_stores_new_rows_skips_stored_links_and_reports_bad_rows(db):
    from app.models.news_article import NewsArticle
    from app.services.news_import import import_rows

    rows = [GOOD, {**GOOD, "url": "https://news.example.com/aot-2", "title": "AOT shares slide after contract review"},
            GOOD,                                        # same link twice in one file
            {**GOOD, "url": "https://news.example.com/aot-3", "published": "14/03/2025"}]
    first = import_rows(db, rows)
    assert (first["added"], first["skipped_duplicate"]) == (2, 1)
    assert first["errors"] == [{"row": 4, "problem": "วันที่ต้องเขียนแบบ 2025-03-14"}]
    again = import_rows(db, rows[:2])                    # running the same file again adds nothing
    assert (again["added"], again["skipped_duplicate"]) == (0, 2)
    stored = db.query(NewsArticle).order_by(NewsArticle.id).all()
    assert [a.language for a in stored] == ["th", "en"]
    assert stored[0].published_at.date().isoformat() == "2025-03-14"
