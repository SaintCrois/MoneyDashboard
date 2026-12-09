"""Tiny endpoints: reasons a user can record for a stock, and the later check.

Nothing is stored on the server. The web app keeps each user's recorded reasons
in their own browser and sends them here only to be checked.
"""

import logging
import os
from datetime import date, datetime, time, timedelta, timezone
from urllib.parse import urlparse
from typing import Annotated, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import func, text
from sqlalchemy.orm import Session

from app.models.news_article import NewsArticle
from app.database import get_db
from app.services.catalog import article_dict as _article_dict, list_companies
from app.services import foreign
from app.services.price_split_service import (data_mode, first_day_at_or_below, price_inventory, return_series,
                                              sector_inventory, worst_window)
from app.services.keyword_insight import rank_news
from app.services.news_import import RowProblem, import_rows, parse_csv
from app.services.news_service import ingest_articles
from app.services.news_sources import get_configured_sources
from app.services import fundamentals, tiny_access
from app.services.tiny_ai import MAX_ARTICLES, OWN_KEY_MODEL, gemini_from_env, gemini_with_key
from app.services.tiny_post import MAX_POST
from app.services import tiny_link
from app.services.tiny_sources import FeedProblem as LinkProblem
from app.services.tiny_reader import match_for_user, post_for_user, read_for_check, stored_totals, usage_today
from app.services.tiny_service import PriceDataUnavailable, apply_ai, check_thesis, reason_options, reword_for_watching
from app.services.tiny_sources import (FeedProblem, add_custom, check_address, custom_sources, editable, preview,
                                       remove_custom, site_of)
from app.team_mode import BANGKOK, require_team_mode, thai_today

logger = logging.getLogger(__name__)
router = APIRouter()

# A typed reason is "typed:" plus at most 200 characters; every other id is short.
ReasonId = Annotated[str, StringConstraints(min_length=1, max_length=220)]
OutletName = Annotated[str, StringConstraints(min_length=1, max_length=255)]


class Alerts(BaseModel):
    """What the user asked Tiny to come back on, besides the fall in price they always set."""
    rise_pct: Optional[float] = Field(default=None, gt=0, le=500)
    evidence: bool = False            # a figure behind a recorded reason changed
    news: bool = False                # news about a recorded reason appeared
    every_months: Optional[int] = Field(default=None, ge=1, le=24)
    typed: Optional[str] = Field(default=None, max_length=200)   # the user's own words; kept, not watched


# A provider key the visitor brings for their own AI readings. Only the shape is checked
# here; the key is used for the one request it arrives with and is never stored or logged.
OwnKey = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^[A-Za-z0-9._\-]{20,200}$")]
# "holding" is a stock the user bought; "watching" is one they are looking at and have not bought.
Stage = Literal["holding", "watching"]


class ThesisCheckRequest(BaseModel):
    ticker: str = Field(..., min_length=1, max_length=20)
    bought_on: date
    as_of: Optional[date] = None
    # Ids from /tiny/reasons, or "typed:<text>" for a reason the user wrote themselves.
    reason_ids: list[ReasonId] = Field(default_factory=list, max_length=6)
    drop_threshold_pct: float = Field(15, gt=0, le=90)
    # Outlets whose news this check may use. None means every outlet. The choice is the visitor's own.
    outlets: Optional[list[OutletName]] = Field(default=None, max_length=80)
    # Present only when the person asks for the AI reading of this check: the team's access
    # code, typed for this one request. Absent means the check runs on code alone.
    ai_code: Optional[str] = Field(default=None, max_length=200)
    # Or the visitor's own provider key, so the reading spends their allowance and not the team's.
    ai_key: Optional[OwnKey] = None
    alerts: Optional[Alerts] = None
    # For "watching", bought_on is the day the user started watching.
    stage: Stage = "holding"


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


class AccessCode(BaseModel):
    code: str = Field(..., min_length=1, max_length=200)


class PullRequest(BaseModel):
    names: list[OutletName] = Field(default_factory=list, max_length=80)


def _companies(db: Session) -> list:
    """Thai companies from the database, and the foreign ones whose prices are on this machine."""
    from app.services.price_split_service import _foreign_prices
    have = _foreign_prices()
    return list_companies(db) + [dict(c) for t, c in foreign.COMPANIES.items() if t in have]


def _company(db: Session, ticker: str) -> dict:
    company = next((c for c in _companies(db) if c["ticker"].upper() == ticker.upper()), None)
    if not company:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Company {ticker} not found")
    return company


def _thai_time(moment: datetime) -> datetime:
    """The same moment on the Thai clock. A stored time without a zone is taken as UTC."""
    return (moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)).astimezone(BANGKOK)


def _window_articles(db: Session, start: date, end: date, outlets: Optional[list] = None) -> list:
    """Every article published between two Thai calendar days, from the chosen outlets when a choice was made.

    Prices are per Thai trading day, so the news days are Thai days too: an article
    published at 02:00 in Bangkok belongs to that day, not to the day before (its UTC date).
    """
    query = db.query(NewsArticle)
    if outlets is not None:
        query = query.filter(NewsArticle.source.in_(outlets))
    rows = (
        query
        .filter(NewsArticle.published_at >= datetime.combine(start, time.min, tzinfo=BANGKOK))
        .filter(NewsArticle.published_at < datetime.combine(end + timedelta(days=1), time.min, tzinfo=BANGKOK))
        .order_by(NewsArticle.published_at.desc(), NewsArticle.id.desc())
        .all()
    )
    return [{**_article_dict(a), "published_at": _thai_time(a.published_at).isoformat()} for a in rows]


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
        prices = price_inventory()
    except PriceDataUnavailable as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    companies = _companies(db)
    names = {c["ticker"].upper(): c["name"] for c in companies}
    stocks = []
    for ticker in DEMO_TICKERS + list(foreign.COMPANIES):
        window = worst_window(ticker, DEMO_WINDOW_DAYS)
        if ticker not in names or window is None:
            continue
        start, end, change = window
        articles = _window_articles(db, start, end)
        company = next(c for c in companies if c["ticker"].upper() == ticker)
        stocks.append({"ticker": ticker, "name": names[ticker], "market": company.get("market", "TH"),
                       "window": {"start": start.isoformat(), "end": end.isoformat(), "change_pct": change * 100},
                       # News stored for this window: any, naming the company, and about its business.
                       "news": {"in_window": len(articles),
                                "named": len(rank_news(company, articles, limit=len(articles) + 1, level="strict")),
                                "related": len(rank_news(company, articles, limit=len(articles) + 1, level="medium"))}})
    return {
        "data_mode": mode,
        # First and last day with prices, so the page offers only dates that can be checked.
        "price_days": {"first": prices["first_day"], "last": prices["last_day"]},
        "stocks": stocks,
        "how_picked": f"ช่วงที่หุ้นแต่ละตัวลงแรงที่สุดภายใน {DEMO_WINDOW_DAYS} วันทำการ ในข้อมูลราคาที่ใช้อยู่",
        "simulated": ["LINE", "บัญชี Trinity", "ผู้แนะนำการลงทุน", "การอ่านรูปหน้าพอร์ต"],
        # True only on the team's own machines: adding news and feeds is allowed there.
        "editable": editable(),
    }


@router.get("/tiny/stocks")
def stocks(db: Session = Depends(get_db)):
    """Every stock this server can check (a known company with prices), for the chat's "another stock" field.

    Each comes with a starting window: the last six months of prices, which the person changes to the
    day they actually bought. Unlike the demo stocks, nothing about it was picked for a demo.
    """
    from app.services.price_split_service import _all_prices, _foreign_prices
    try:
        priced = {**_all_prices(), **_foreign_prices()}
    except PriceDataUnavailable as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    out = []
    for company in _companies(db):
        ticker = company["ticker"].upper()
        rows = priced.get(ticker)
        if not rows:
            continue
        first, last = rows[0].day, rows[-1].day
        start = max(first, last - timedelta(days=182))
        out.append({"ticker": ticker, "name": company["name"], "market": company.get("market", "TH"),
                    "window": {"start": start.isoformat(), "end": last.isoformat(), "change_pct": None}})
    return {"stocks": sorted(out, key=lambda item: item["ticker"])}


@router.get("/tiny/pipeline")
def pipeline(db: Session = Depends(get_db)):
    """The data the system reads and what each step does with it, for people who want to see how it works."""
    try:
        prices = price_inventory()
    except PriceDataUnavailable as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    model = gemini_from_env()
    return {
        "sources": {
            "prices": prices,
            "news": _news_inventory(db),
            "sectors": sector_inventory(),
            "companies": len(_companies(db)),
        },
        "ai": ({"connected": True, "model": getattr(model, "name", None),
                "note": "AI อ่านเฉพาะข้อความข่าวกับเหตุผล ทุกคำตอบถูกตรวจก่อนแสดง ตัวเลขทั้งหมดมาจากโค้ด",
                # Counts only: how much of the team's allowance today's checks used.
                "code_required": tiny_access.code_required(), "usage_today": usage_today(db)}
               if model else
               {"connected": False, "model": None, "note": "ยังไม่ได้ต่อ AI ตอนนี้ทุกผลมาจากการคำนวณของโค้ด"}),
        "storage": "สิ่งที่ผู้ใช้จดอยู่ในเบราว์เซอร์ของผู้ใช้ เซิร์ฟเวอร์รับมาเช็กแล้วไม่เก็บไว้",
    }


def _all_feeds(db: Session) -> list:
    """Feeds set in the code plus feeds added from the web page."""
    return list(get_configured_sources()) + custom_sources(db)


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


@router.post("/tiny/sources/preview", dependencies=[Depends(require_team_mode)])
def preview_source(body: FeedAddress):
    """Read a feed once and say what it holds. Nothing is saved."""
    try:
        return preview(body.url)
    except FeedProblem as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc


@router.post("/tiny/sources", status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_team_mode)])
def add_source(body: NewFeed, db: Session = Depends(get_db)):
    try:
        found = add_custom(db, body.name, body.url, {feed.name for feed in get_configured_sources()})
    except FeedProblem as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    return {"name": " ".join(body.name.split()), **found}


@router.delete("/tiny/sources/{name}", dependencies=[Depends(require_team_mode)])
def delete_source(name: str, db: Session = Depends(get_db)):
    """Remove a feed that was added from the web page. Its stored articles stay."""
    if not remove_custom(db, name):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="ไม่พบแหล่งนี้ในรายการที่เพิ่มเอง")
    return {"removed": name}


@router.post("/tiny/sources/pull", dependencies=[Depends(require_team_mode)])
def pull_sources(body: PullRequest, db: Session = Depends(get_db)):
    """Pull the newest items from the chosen feeds now."""
    wanted = set(body.names)
    added_here = {source.name for source in custom_sources(db)}
    chosen, refused = [], []
    for feed in _all_feeds(db):
        if feed.name not in wanted:
            continue
        if feed.name in added_here:
            # An address typed on the page is checked again on every pull: what a
            # host name points to can change after the day it was added.
            try:
                check_address(feed.url)
            except FeedProblem as exc:
                refused.append({"name": feed.name, "ingested": 0, "skipped": 0, "parsed": 0,
                                "status": "Failed", "error": str(exc)})
                continue
        chosen.append(feed)
    if not chosen and not refused:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="ยังไม่ได้เลือกแหล่งที่มีที่อยู่ให้ดึง")
    stats = ingest_articles(db, sources=chosen) if chosen else {}
    return {"ingested": stats.get("ingested", 0), "skipped_duplicate": stats.get("skipped_duplicate", 0),
            "sources": [{"name": r.get("name"), "ingested": r.get("ingested", 0), "skipped": r.get("skipped", 0),
                         "parsed": r.get("parsed", 0), "status": r.get("final_status"), "error": r.get("error")}
                        for r in stats.get("sources", [])] + refused}


@router.post("/tiny/news", status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_team_mode)])
def add_news(body: NewsRow, db: Session = Depends(get_db)):
    """Store one article a team member collected by hand."""
    result = import_rows(db, [body.model_dump()])
    if result["errors"]:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=result["errors"][0]["problem"])
    return result


@router.post("/tiny/news/import", dependencies=[Depends(require_team_mode)])
def import_news(body: NewsCsv, db: Session = Depends(get_db)):
    """Store many hand-collected articles from CSV text with the columns published, source, title, url, summary."""
    try:
        return import_rows(db, parse_csv(body.csv))
    except RowProblem as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc


def _visitor(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    return forwarded or (request.client.host if request.client else "unknown")


def _may_use_model(code: Optional[str], request: Request) -> bool:
    """True when this request asked for the AI reading and may have it. Refuses a wrong code out loud."""
    try:
        return tiny_access.asked_and_allowed(code, _visitor(request))
    except tiny_access.TooManyWrong as exc:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="ใส่รหัสผิดหลายครั้ง รอห้านาทีแล้วลองใหม่") from exc
    except tiny_access.WrongCode as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="รหัสไม่ถูกต้อง") from exc


def _model_for(ai_key: Optional[str], ai_code: Optional[str], request: Request) -> tuple:
    """The model this request may use, whether it may call it, and whether the key is the visitor's own.

    A visitor's own key needs no team code: nothing of the team's is spent. Without one the
    server's key is used, and only for a request that asked with the right code.
    """
    own = gemini_with_key(ai_key) if ai_key else None
    if own is not None:
        return own, True, True
    return gemini_from_env(), _may_use_model(ai_code, request), False


@router.get("/tiny/session")
def session():
    """Whether the model is set up, and what asking for an AI reading takes on this server."""
    return {"ai_connected": gemini_from_env() is not None,
            "code_required": tiny_access.code_required(),
            # False when a code is required but none is set: nobody can ask for AI here.
            "can_ask": tiny_access.code_is_usable() or not tiny_access.code_required(),
            # A visitor may always bring their own key, whatever the server has.
            "own_key": {"allowed": True, "provider": "Google Gemini", "model": os.getenv("GEMINI_MODEL", "").strip() or OWN_KEY_MODEL}}


@router.get("/tiny/stats")
def stats(db: Session = Depends(get_db)):
    """Figures anyone can count again: model calls today and what the checks cut from stored readings."""
    return {"today": usage_today(db), "stored": stored_totals(db),
            "note": "นับจากตารางในฐานข้อมูลของเครื่องนี้ การอ่านด้วยคีย์ของผู้ใช้เองไม่นับรวมในจำนวนครั้งของวันนี้"}


@router.get("/tiny/reasons/{ticker}")
def list_reasons(ticker: str, db: Session = Depends(get_db)):
    """Reasons the user can pick when recording why they bought this stock."""
    company = _company(db, ticker)
    return {"ticker": company["ticker"], "company": company["name"], "reasons": reason_options(company)}


@router.post("/tiny/check")
def check(body: ThesisCheckRequest, request: Request, db: Session = Depends(get_db)):
    """Check recorded reasons against price and news since the purchase date."""
    model, may_call, own_key = _model_for(body.ai_key, body.ai_code, request)
    company = _company(db, body.ticker)
    watching = body.stage == "watching"
    done = (lambda result: reword_for_watching(result)) if watching else (lambda result: result)
    as_of = body.as_of or thai_today()
    if as_of <= body.bought_on:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                            detail="as_of must be after bought_on")
    try:
        articles = _window_articles(db, body.bought_on, as_of, body.outlets)
        result = check_thesis(company, body.bought_on, as_of, body.reason_ids,
                              body.drop_threshold_pct, articles,
                              total_articles=db.query(func.count(NewsArticle.id)).scalar(),
                              chosen_outlets=None if body.outlets is None else len(body.outlets),
                              alerts=body.alerts.model_dump() if body.alerts else None)
    except PriceDataUnavailable as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    # What the company announced about its own results in the period. Code and a table of
    # announced figures; it is never sent to the model.
    result["fundamentals"] = fundamentals.summary(company["ticker"], body.bought_on, as_of)

    # The model reads only the news that the keyword matcher tied to this company, and only
    # their text. Prices and every computed figure stay with the code above. Whether a call
    # is made at all (stored reading, session, daily allowance) is decided in tiny_reader.
    if model is None:
        return done(apply_ai(result, {"connected": False, "state": "off"}))
    matched = [item["article"] for item in rank_news(company, articles, limit=MAX_ARTICLES, level="medium")]
    news = [{"id": a["id"], "title": a["title"], "summary": a.get("summary"), "source": a["source"], "url": a["url"],
             "published": a.get("published_at")} for a in matched]
    # An id this system does not know is not a reason the user recorded; the model never sees it.
    # A reason the user typed is kept and shown as typed, without a verdict (organiser advice,
    # 3 Dec 2026), so it is not sent to the model either.
    reasons = [{"id": r["id"], "text": r["text"]} for r in result["reasons"] if r["kind"] not in ("unknown", "typed")]
    reading = read_for_check(db, model, reasons, news, may_call, needs_code=tiny_access.code_required(), own_key=own_key)
    if reading.get("state") in ("called", "stored"):
        # So every sentence can be traced: the news items that were given to the model for this reading.
        reading = {**reading, "sources": [{"id": a["id"], "title": a["title"], "source": a["source"], "url": a["url"],
                                           "published": (a.get("published") or "")[:10]} for a in news[:MAX_ARTICLES]]}
    return done(apply_ai(result, reading))


class Holding(BaseModel):
    """One purchase the user recorded, as kept in their own browser."""
    id: str = Field(..., min_length=1, max_length=80)
    ticker: str = Field(..., min_length=1, max_length=20)
    bought_on: date
    threshold: float = Field(15, gt=0, le=90)
    reason_ids: list[ReasonId] = Field(default_factory=list, max_length=6)
    alerts: Optional[Alerts] = None
    stage: Stage = "holding"


class OverviewRequest(BaseModel):
    holdings: list[Holding] = Field(default_factory=list, max_length=30)
    outlets: Optional[list[OutletName]] = Field(default=None, max_length=80)


@router.post("/tiny/overview")
def overview(body: OverviewRequest, db: Session = Depends(get_db)):
    """Every recorded purchase side by side, as of the last day with prices.

    Code only: no model is called here. For each holding it returns the move since the
    purchase next to the market and the same-sector stocks, the day the user's own level
    was reached, the state of each recorded reason, and the news tied to the company.
    """
    try:
        prices = price_inventory()
    except PriceDataUnavailable as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    as_of = date.fromisoformat(prices["last_day"])
    companies = {c["ticker"].upper(): c for c in _companies(db)}
    rows, feed = [], {}
    for holding in body.holdings:
        ticker = holding.ticker.upper()
        base = {"id": holding.id, "ticker": ticker, "bought_on": holding.bought_on.isoformat(), "threshold": holding.threshold,
                "stage": holding.stage}
        company = companies.get(ticker)
        if company is None or as_of <= holding.bought_on:
            rows.append({**base, "error": "ไม่รู้จักหุ้นตัวนี้" if company is None else "วันที่ซื้ออยู่หลังวันสุดท้ายที่มีราคา"})
            continue
        try:
            articles = _window_articles(db, holding.bought_on, as_of, body.outlets)
            checked = check_thesis(company, holding.bought_on, as_of, holding.reason_ids, holding.threshold, articles,
                                   alerts=holding.alerts.model_dump() if holding.alerts else None)
            start, end = date.fromisoformat(checked["period"]["start"]), date.fromisoformat(checked["period"]["end"])
            series = return_series(ticker, start, end)
            crossed = first_day_at_or_below(ticker, start, end, holding.threshold)
        except PriceDataUnavailable:
            rows.append({**base, "error": "ไม่มีราคาของช่วงนี้"})
            continue
        related = rank_news(company, articles, limit=len(articles) + 1, level="medium")
        latest = [{"id": a["id"], "title": a["title"], "source": a["source"], "url": a["url"],
                   "published": (a.get("published_at") or "")[:10]} for a in (item["article"] for item in related[:4])]
        for item in latest[:3]:
            feed.setdefault(item["id"], {**item, "tickers": []})["tickers"].append(ticker)
        # The same news by Thai day, for the alerts page to show what a daily or weekly summary would
        # have said. "named" marks news that names the company itself (the matcher's direct hit).
        by_day: dict = {}
        for item in related:
            article = item["article"]
            day = (article.get("published_at") or "")[:10]
            if not day:
                continue
            entry = by_day.setdefault(day, {"day": day, "count": 0, "named": 0, "items": []})
            entry["count"] += 1
            direct = item["score"] >= 10
            entry["named"] += 1 if direct else 0
            if len(entry["items"]) < 3:
                entry["items"].append({"id": article["id"], "title": article["title"], "source": article["source"],
                                       "url": article["url"], "named": direct})
        news_days = sorted(by_day.values(), key=lambda entry: entry["day"], reverse=True)
        market = checked["evidence"]["market"]
        if holding.stage == "watching":
            checked = reword_for_watching(checked)
        rows.append({**base, "name": company["name"], "period": checked["period"], "days_held": (end - start).days,
                     "change_pct": checked["rule"]["change_pct"], "hit": checked["rule"]["hit"],
                     "crossed_on": crossed.isoformat() if crossed else None,
                     "triggers": checked["triggers"],
                     "bars": market["bars"], "gaps": market["gaps"],
                     "reasons": [{"id": r["id"], "text": r["text"], "kind": r["kind"], "status": r["status"],
                                  "status_label": r["status_label"]} for r in checked["reasons"]],
                     "news": {"in_period": len(articles), "named": checked["evidence"]["relevance"]["count"],
                              "related": len(related), "latest": latest},
                     "news_days": news_days,
                     "series": series})
    good = [row for row in rows if "error" not in row]
    return {
        "as_of": as_of.isoformat(),
        "data_mode": prices["mode"],
        "totals": {"holdings": len(good), "hit": sum(1 for row in good if row["hit"]),
                   "changed_reasons": sum(1 for row in good for r in row["reasons"] if r["status"] == "changed"),
                   "related_news": sum(row["news"]["related"] for row in good)},
        "holdings": rows,
        "feed": sorted(feed.values(), key=lambda item: item["published"], reverse=True)[:12],
        "note": "หน้านี้คิดด้วยโค้ดทั้งหมด ไม่ได้เรียก AI",
    }


class TypedReason(BaseModel):
    ticker: str = Field(..., min_length=1, max_length=20)
    text: str = Field(..., min_length=1, max_length=200)
    ai_code: Optional[str] = Field(default=None, max_length=200)
    ai_key: Optional[OwnKey] = None


@router.post("/tiny/match")
def match_typed_reason(body: TypedReason, request: Request, db: Session = Depends(get_db)):
    """Which checkable options a reason the user typed corresponds to. The user decides whether to use them."""
    model, may_call, own_key = _model_for(body.ai_key, body.ai_code, request)
    options = reason_options(_company(db, body.ticker))
    return match_for_user(db, model, body.text, options, may_call, own_key=own_key)


class SocialPost(BaseModel):
    ticker: str = Field(..., min_length=1, max_length=20)
    text: str = Field(..., min_length=1, max_length=MAX_POST)
    ai_code: Optional[str] = Field(default=None, max_length=200)
    ai_key: Optional[OwnKey] = None


@router.post("/tiny/post")
def sort_social_post(body: SocialPost, request: Request, db: Session = Depends(get_db)):
    """A post the user pasted, sorted into what can be checked, opinion and forecast. Nothing is stored.

    Tiny does not say whether the post is true. Without a code or a key the sorting is by rule only.
    """
    model, may_call, own_key = _model_for(body.ai_key, body.ai_code, request)
    company = _company(db, body.ticker)
    options = reason_options(company)
    answer = post_for_user(db, model, body.text, options, may_call, own_key=own_key)
    return {"ticker": company["ticker"], **answer,
            "note": "ไทนี่ไม่ได้ตัดสินว่าโพสต์นี้จริงหรือไม่จริง แค่แยกให้เห็นว่าส่วนไหนตรวจกับข้อมูลได้ ทุกข้อความยกมาจากโพสต์ตรงตัว"}


class PastedLink(BaseModel):
    url: str = Field(..., min_length=10, max_length=500)


@router.post("/tiny/link", dependencies=[Depends(require_team_mode)])
def read_pasted_link(body: PastedLink):
    """The headline, outlet, date and description a pasted page declares. Nothing is stored.

    Team mode only: it makes this server fetch an address somebody typed.
    """
    try:
        return tiny_link.read_link(body.url)
    except LinkProblem as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
