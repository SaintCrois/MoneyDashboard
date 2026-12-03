"""Tiny endpoints: reasons a user can record for a stock, and the later check.

Nothing is stored on the server. The web app keeps each user's recorded reasons
in their own browser and sends them here only to be checked.
"""

from datetime import date, datetime, time, timedelta
from urllib.parse import urlparse
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import func, text
from sqlalchemy.orm import Session

from app.api.insights import _article_dict, _companies
from app.models.news_article import NewsArticle
from app.database import get_db
from app.services.price_split_service import data_mode, price_inventory, sector_inventory, worst_window
from app.services.tiny_service import PriceDataUnavailable, check_thesis, reason_options

router = APIRouter()


class ThesisCheckRequest(BaseModel):
    ticker: str = Field(..., min_length=1, max_length=20)
    bought_on: date
    as_of: Optional[date] = None
    # Ids from /tiny/reasons, or "typed:<text>" for a reason the user wrote themselves.
    reason_ids: list[str] = Field(default_factory=list, max_length=6)
    drop_threshold_pct: float = Field(15, gt=0, le=90)


def _company(db: Session, ticker: str) -> dict:
    company = next((c for c in _companies(db) if c["ticker"].upper() == ticker.upper()), None)
    if not company:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Company {ticker} not found")
    return company


def _window_articles(db: Session, start: date, end: date) -> list:
    """Every article published between two days. The check must not depend on how recent the news is."""
    rows = (
        db.query(NewsArticle)
        .filter(NewsArticle.published_at >= datetime.combine(start, time.min))
        .filter(NewsArticle.published_at < datetime.combine(end + timedelta(days=1), time.min))
        .order_by(NewsArticle.published_at.desc(), NewsArticle.id.desc())
        .all()
    )
    return [_article_dict(a) for a in rows]


def _news_inventory(db: Session) -> dict:
    """Where the news came from: one row per outlet, with its feed host when the feed check was recorded."""
    rows = (
        db.query(NewsArticle.source, func.count(NewsArticle.id), func.min(NewsArticle.published_at),
                 func.max(NewsArticle.published_at))
        .group_by(NewsArticle.source)
        .order_by(func.count(NewsArticle.id).desc())
        .all()
    )
    feeds = {}
    try:
        for name, url, checked, duplicates in db.execute(text(
                "SELECT source_name, feed_url, last_checked_at, duplicate_count FROM news_source_status")):
            feeds[name] = {"feed_host": urlparse(url or "").netloc or None,
                           "last_checked": checked.date().isoformat() if checked else None,
                           "duplicates_skipped": duplicates}
    except Exception:  # the status table is optional; without it we still report the outlets
        db.rollback()
    # The site each outlet's article links point to, for outlets with no recorded feed.
    hosts: dict = {}
    for source, url in db.query(NewsArticle.source, NewsArticle.url):
        host = urlparse(url or "").netloc.removeprefix("www.")
        if host:
            hosts.setdefault(source, {}).setdefault(host, 0)
            hosts[source][host] += 1
    site = {source: max(counts, key=counts.get) for source, counts in hosts.items()}
    outlets = [{"source": source, "articles": count, "site": site.get(source),
                "first_day": first.date().isoformat() if first else None,
                "last_day": last.date().isoformat() if last else None,
                **feeds.get(source, {"feed_host": None, "last_checked": None, "duplicates_skipped": None})}
               for source, count, first, last in rows]
    days = [d for o in outlets for d in (o["first_day"], o["last_day"]) if d]
    return {"articles": sum(o["articles"] for o in outlets), "outlets": len(outlets),
            "first_day": min(days) if days else None, "last_day": max(days) if days else None,
            "by_outlet": outlets,
            "how": "ดึงจาก RSS ของแต่ละสำนัก ข่าวที่ลิงก์ซ้ำกันถูกข้าม แล้วเก็บหัวข้อ สรุป วันที่ สำนัก และลิงก์ต้นทาง"}


# Stocks offered in the demo, in the order shown. Chosen with the organisers' advice to
# show a few real stocks over a period when the price really fell.
DEMO_TICKERS = ["AOT", "CPALL", "PTTEP", "IVL", "GULF"]
DEMO_WINDOW_DAYS = 90


@router.get("/tiny/demo")
def demo(db: Session = Depends(get_db)):
    """Which data is in use, and for each demo stock its steepest fall in that data."""
    try:
        mode = data_mode()
    except PriceDataUnavailable as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    names = {c["ticker"].upper(): c["name"] for c in _companies(db)}
    stocks = []
    for ticker in DEMO_TICKERS:
        window = worst_window(ticker, DEMO_WINDOW_DAYS)
        if ticker not in names or window is None:
            continue
        start, end, change = window
        stocks.append({"ticker": ticker, "name": names[ticker],
                       "window": {"start": start.isoformat(), "end": end.isoformat(), "change_pct": change * 100}})
    return {
        "data_mode": mode,
        "stocks": stocks,
        "how_picked": f"ช่วงที่หุ้นแต่ละตัวลงแรงที่สุดภายใน {DEMO_WINDOW_DAYS} วันทำการ ในข้อมูลราคาที่ใช้อยู่",
        "simulated": ["LINE", "บัญชี Trinity", "ผู้แนะนำการลงทุน"],
    }


@router.get("/tiny/pipeline")
def pipeline(db: Session = Depends(get_db)):
    """The data the system reads and what each step does with it, for people who want to see how it works."""
    try:
        prices = price_inventory()
    except PriceDataUnavailable as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    return {
        "sources": {
            "prices": prices,
            "news": _news_inventory(db),
            "sectors": sector_inventory(),
            "companies": len(_companies(db)),
        },
        "ai": {"connected": False, "note": "ยังไม่ได้ต่อ AI ตอนนี้ทุกผลมาจากการคำนวณของโค้ด"},
        "storage": "สิ่งที่ผู้ใช้จดอยู่ในเบราว์เซอร์ของผู้ใช้ เซิร์ฟเวอร์รับมาเช็กแล้วไม่เก็บไว้",
    }


@router.get("/tiny/reasons/{ticker}")
def list_reasons(ticker: str, db: Session = Depends(get_db)):
    """Reasons the user can pick when recording why they bought this stock."""
    company = _company(db, ticker)
    return {"ticker": company["ticker"], "company": company["name"], "reasons": reason_options(company)}


@router.post("/tiny/check")
def check(request: ThesisCheckRequest, db: Session = Depends(get_db)):
    """Check recorded reasons against price and news since the purchase date."""
    company = _company(db, request.ticker)
    as_of = request.as_of or date.today()
    if as_of <= request.bought_on:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                            detail="as_of must be after bought_on")
    try:
        articles = _window_articles(db, request.bought_on, as_of)
        return check_thesis(company, request.bought_on, as_of, request.reason_ids,
                            request.drop_threshold_pct, articles,
                            total_articles=db.query(func.count(NewsArticle.id)).scalar())
    except PriceDataUnavailable as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
