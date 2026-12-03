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
from app.services.keyword_insight import rank_news
from app.services.news_import import RowProblem, import_rows, parse_csv
from app.services.news_service import ingest_articles
from app.services.news_sources import get_configured_sources
from app.services.tiny_ai import MAX_ARTICLES, gemini_from_env, match_reason, read_news
from app.services.tiny_service import PriceDataUnavailable, apply_ai, check_thesis, reason_options
from app.services.tiny_sources import (FeedProblem, add_custom, custom_sources, editable, preview, remove_custom,
                                       site_of)

router = APIRouter()


class ThesisCheckRequest(BaseModel):
    ticker: str = Field(..., min_length=1, max_length=20)
    bought_on: date
    as_of: Optional[date] = None
    # Ids from /tiny/reasons, or "typed:<text>" for a reason the user wrote themselves.
    reason_ids: list[str] = Field(default_factory=list, max_length=6)
    drop_threshold_pct: float = Field(15, gt=0, le=90)
    # Outlets whose news this check may use. None means every outlet. The choice is the visitor's own.
    outlets: Optional[list[str]] = Field(default=None, max_length=80)


class FeedAddress(BaseModel):
    url: str = Field(..., min_length=8, max_length=500)


class NewFeed(FeedAddress):
    name: str = Field(..., min_length=2, max_length=60)


class NewsRow(BaseModel):
    # Only upper bounds here: the import explains every other problem in plain Thai.
    published: str = Field(..., max_length=25)
    source: str = Field(..., max_length=120)
    title: str = Field(..., max_length=500)
    url: str = Field(..., max_length=2000)
    summary: str = Field("", max_length=2000)


class NewsCsv(BaseModel):
    csv: str = Field(..., min_length=10, max_length=600_000)


class PullRequest(BaseModel):
    names: list[str] = Field(default_factory=list, max_length=80)


def _company(db: Session, ticker: str) -> dict:
    company = next((c for c in _companies(db) if c["ticker"].upper() == ticker.upper()), None)
    if not company:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Company {ticker} not found")
    return company


def _window_articles(db: Session, start: date, end: date, outlets: Optional[list] = None) -> list:
    """Every article published between two days, from the chosen outlets when a choice was made."""
    query = db.query(NewsArticle)
    if outlets is not None:
        query = query.filter(NewsArticle.source.in_(outlets))
    rows = (
        query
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
    companies = _companies(db)
    names = {c["ticker"].upper(): c["name"] for c in companies}
    stocks = []
    for ticker in DEMO_TICKERS:
        window = worst_window(ticker, DEMO_WINDOW_DAYS)
        if ticker not in names or window is None:
            continue
        start, end, change = window
        articles = _window_articles(db, start, end)
        company = next(c for c in companies if c["ticker"].upper() == ticker)
        stocks.append({"ticker": ticker, "name": names[ticker],
                       "window": {"start": start.isoformat(), "end": end.isoformat(), "change_pct": change * 100},
                       # News stored for this window: any, naming the company, and about its business.
                       "news": {"in_window": len(articles),
                                "named": len(rank_news(company, articles, limit=len(articles) + 1, level="strict")),
                                "related": len(rank_news(company, articles, limit=len(articles) + 1, level="medium"))}})
    return {
        "data_mode": mode,
        "stocks": stocks,
        "how_picked": f"ช่วงที่หุ้นแต่ละตัวลงแรงที่สุดภายใน {DEMO_WINDOW_DAYS} วันทำการ ในข้อมูลราคาที่ใช้อยู่",
        "simulated": ["LINE", "บัญชี Trinity", "ผู้แนะนำการลงทุน"],
        # True only on the team's own machines: adding news and feeds is allowed there.
        "editable": editable(),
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
        "ai": ({"connected": True, "model": getattr(gemini_from_env(), "name", None),
                "note": "AI อ่านเฉพาะข้อความข่าวกับเหตุผล ทุกคำตอบถูกตรวจก่อนแสดง ตัวเลขทั้งหมดมาจากโค้ด"}
               if gemini_from_env() else
               {"connected": False, "model": None, "note": "ยังไม่ได้ต่อ AI ตอนนี้ทุกผลมาจากการคำนวณของโค้ด"}),
        "storage": "สิ่งที่ผู้ใช้จดอยู่ในเบราว์เซอร์ของผู้ใช้ เซิร์ฟเวอร์รับมาเช็กแล้วไม่เก็บไว้",
    }


def _all_feeds(db: Session) -> list:
    """Feeds set in the code plus feeds added from the web page."""
    return list(get_configured_sources()) + custom_sources(db)


def _must_be_editable() -> None:
    if not editable():
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="เพิ่มแหล่งข่าวและสั่งดึงข่าวทำได้เฉพาะตอนรันในเครื่องของทีม")


@router.get("/tiny/sources")
def list_sources(db: Session = Depends(get_db)):
    """Every news source: the feeds the system pulls, and any outlet that already has articles stored."""
    stored = {row["source"]: row for row in _news_inventory(db)["by_outlet"]}
    custom = {source.name for source in custom_sources(db)}
    sources, seen = [], set()
    for feed in _all_feeds(db):
        have = stored.get(feed.name, {})
        seen.add(feed.name)
        sources.append({"name": feed.name, "site": site_of(feed.url) or have.get("site"), "has_feed": bool(feed.url),
                        "pulling": bool(getattr(feed, "enabled", True) and feed.url), "custom": feed.name in custom,
                        "articles": have.get("articles", 0), "first_day": have.get("first_day"),
                        "last_day": have.get("last_day")})
    for name, have in stored.items():          # outlets with stored news but no feed in the list
        if name not in seen:
            sources.append({"name": name, "site": have.get("site"), "has_feed": False, "pulling": False, "custom": False,
                            "articles": have["articles"], "first_day": have["first_day"], "last_day": have["last_day"]})
    sources.sort(key=lambda source: (-source["articles"], source["name"]))
    return {"editable": editable(), "sources": sources}


@router.post("/tiny/sources/preview")
def preview_source(body: FeedAddress):
    """Read a feed once and say what it holds. Nothing is saved."""
    _must_be_editable()
    try:
        return preview(body.url)
    except FeedProblem as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc


@router.post("/tiny/sources", status_code=status.HTTP_201_CREATED)
def add_source(body: NewFeed, db: Session = Depends(get_db)):
    _must_be_editable()
    try:
        found = add_custom(db, body.name, body.url, {feed.name for feed in get_configured_sources()})
    except FeedProblem as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    return {"name": " ".join(body.name.split()), **found}


@router.delete("/tiny/sources/{name}")
def delete_source(name: str, db: Session = Depends(get_db)):
    """Remove a feed that was added from the web page. Its stored articles stay."""
    _must_be_editable()
    if not remove_custom(db, name):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="ไม่พบแหล่งนี้ในรายการที่เพิ่มเอง")
    return {"removed": name}


@router.post("/tiny/sources/pull")
def pull_sources(body: PullRequest, db: Session = Depends(get_db)):
    """Pull the newest items from the chosen feeds now."""
    _must_be_editable()
    chosen = [feed for feed in _all_feeds(db) if feed.name in set(body.names)]
    if not chosen:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="ยังไม่ได้เลือกแหล่งที่มีที่อยู่ให้ดึง")
    stats = ingest_articles(db, sources=chosen)
    return {"ingested": stats.get("ingested", 0), "skipped_duplicate": stats.get("skipped_duplicate", 0),
            "sources": [{"name": r.get("name"), "ingested": r.get("ingested", 0), "skipped": r.get("skipped", 0),
                         "parsed": r.get("parsed", 0), "status": r.get("final_status"), "error": r.get("error")}
                        for r in stats.get("sources", [])]}


@router.post("/tiny/news", status_code=status.HTTP_201_CREATED)
def add_news(body: NewsRow, db: Session = Depends(get_db)):
    """Store one article a team member collected by hand."""
    _must_be_editable()
    result = import_rows(db, [body.model_dump()])
    if result["errors"]:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=result["errors"][0]["problem"])
    return result


@router.post("/tiny/news/import")
def import_news(body: NewsCsv, db: Session = Depends(get_db)):
    """Store many hand-collected articles from CSV text with the columns published, source, title, url, summary."""
    _must_be_editable()
    try:
        return import_rows(db, parse_csv(body.csv))
    except RowProblem as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc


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
        articles = _window_articles(db, request.bought_on, as_of, request.outlets)
        result = check_thesis(company, request.bought_on, as_of, request.reason_ids,
                              request.drop_threshold_pct, articles,
                              total_articles=db.query(func.count(NewsArticle.id)).scalar(),
                              chosen_outlets=None if request.outlets is None else len(request.outlets))
    except PriceDataUnavailable as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

    # The model reads only the news that the keyword matcher tied to this company, and only
    # their text. Prices and every computed figure stay with the code above.
    model = gemini_from_env()
    if model is None:
        return apply_ai(result, {"connected": False})
    matched = [item["article"] for item in rank_news(company, articles, limit=MAX_ARTICLES, level="medium")]
    news = [{"id": a["id"], "title": a["title"], "summary": a.get("summary"), "source": a["source"], "url": a["url"],
             "published": a.get("published_at")} for a in matched]
    reasons = [{"id": r["id"], "text": r["text"]} for r in result["reasons"]]
    return apply_ai(result, read_news(reasons, news, model))


class TypedReason(BaseModel):
    ticker: str = Field(..., min_length=1, max_length=20)
    text: str = Field(..., min_length=1, max_length=200)


@router.post("/tiny/match")
def match_typed_reason(body: TypedReason, db: Session = Depends(get_db)):
    """Which checkable options a reason the user typed corresponds to. The user decides whether to use them."""
    options = reason_options(_company(db, body.ticker))
    model = gemini_from_env()
    if model is None:
        return {"connected": False, "options": []}
    picked = match_reason(body.text, options, model)
    return {"connected": True, "options": [o for o in options if o["id"] in picked]}
