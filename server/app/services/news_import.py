"""Add news by hand: one article, or many from a CSV.

RSS feeds only return an outlet's newest items, so news from an earlier period
(for example the months a demo stock fell) has to be collected by a person.
Each row is a headline, its date, its outlet and the link to the original. The
summary is optional and should be in the collector's own words.
"""

import csv
import io
import re
from datetime import date, datetime, timezone
from typing import Iterable

from sqlalchemy.orm import Session

from app.models.news_article import NewsArticle
from app.services.thailand_relevance_service import classify_thailand_relevance
from app.team_mode import thai_today

COLUMNS = ["published", "source", "title", "url", "summary"]
REQUIRED = COLUMNS[:4]
MAX_ROWS = 500
EARLIEST = date(2015, 1, 1)
_THAI = re.compile(r"[฀-๿]")


class RowProblem(ValueError):
    """One row cannot be stored. The message is shown to the person who entered it."""


def _clean(row: dict) -> dict:
    values = {key: " ".join(str(row.get(key) or "").split()) for key in COLUMNS}
    for key in REQUIRED:
        if not values[key]:
            raise RowProblem(f"ไม่มีค่าในช่อง {key}")
    try:
        day = date.fromisoformat(values["published"][:10])
    except ValueError as exc:
        raise RowProblem("วันที่ต้องเขียนแบบ 2025-03-14") from exc
    if not EARLIEST <= day <= thai_today():
        raise RowProblem("วันที่อยู่นอกช่วงที่รับได้")
    if not re.match(r"https?://[^\s/]+\.[^\s/]+", values["url"]) or len(values["url"]) > 2000:
        raise RowProblem("ลิงก์ต้องเป็นที่อยู่เว็บที่ขึ้นต้นด้วย http:// หรือ https://")
    if not 5 <= len(values["title"]) <= 500:
        raise RowProblem("หัวข้อข่าวต้องยาว 5 ถึง 500 ตัวอักษร")
    if not 2 <= len(values["source"]) <= 120:
        raise RowProblem("ชื่อสำนักข่าวต้องยาว 2 ถึง 120 ตัวอักษร")
    if len(values["summary"]) > 2000:
        raise RowProblem("สรุปยาวเกิน 2000 ตัวอักษร")
    return {**values, "day": day}


def parse_csv(text: str) -> list:
    """Rows of a CSV whose first line names the columns. Raises RowProblem when the header is wrong."""
    reader = csv.DictReader(io.StringIO((text or "").lstrip("﻿")))
    header = [name.strip() for name in (reader.fieldnames or [])]
    missing = [name for name in REQUIRED if name not in header]
    if missing:
        raise RowProblem("บรรทัดแรกของไฟล์ต้องมีหัวคอลัมน์: " + ", ".join(COLUMNS) + " (ขาด " + ", ".join(missing) + ")")
    rows = [{(key or "").strip(): value for key, value in row.items()} for row in reader]
    if len(rows) > MAX_ROWS:
        raise RowProblem(f"นำเข้าได้ครั้งละไม่เกิน {MAX_ROWS} แถว")
    return rows


def import_rows(db: Session, rows: Iterable[dict]) -> dict:
    """Store the rows that are valid and new. A link already stored is skipped, never overwritten."""
    cleaned, errors = [], []
    for number, row in enumerate(rows, start=1):
        try:
            cleaned.append((number, _clean(row)))
        except RowProblem as exc:
            errors.append({"row": number, "problem": str(exc)})
    urls = [values["url"] for _, values in cleaned]
    stored = {url for (url,) in db.query(NewsArticle.url).filter(NewsArticle.url.in_(urls)).all()} if urls else set()
    added = skipped = 0
    now = datetime.now(timezone.utc)
    for _, values in cleaned:
        if values["url"] in stored:
            skipped += 1
            continue
        stored.add(values["url"])
        relevance = classify_thailand_relevance(values["title"], values["summary"], None)
        db.add(NewsArticle(
            title=values["title"], source=values["source"], url=values["url"],
            # 05:00 UTC is midday in Thailand, so the article stays on the day that was typed.
            published_at=datetime(values["day"].year, values["day"].month, values["day"].day, 5, tzinfo=timezone.utc),
            fetched_at=now, summary=values["summary"] or None,
            thailand_relevance=relevance.classification, relevance_reason=relevance.reason,
            language="th" if _THAI.search(values["title"]) else "en",
        ))
        added += 1
    db.commit()
    return {"added": added, "skipped_duplicate": skipped, "errors": errors}


__all__ = ["COLUMNS", "RowProblem", "parse_csv", "import_rows", "MAX_ROWS"]
