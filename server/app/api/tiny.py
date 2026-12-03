"""Tiny endpoints: reasons a user can record for a stock, and the later check.

Nothing is stored on the server. The web app keeps each user's recorded reasons
in their own browser and sends them here only to be checked.
"""

from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.insights import _companies, _pool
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
    pool = _pool(db)
    days = sorted(day for day in ((article.get("published_at") or "")[:10] for article in pool) if day)
    return {
        "sources": {
            "prices": prices,
            "news": {"articles": len(pool), "first_day": days[0] if days else None, "last_day": days[-1] if days else None,
                     "outlets": len({article.get("source") for article in pool if article.get("source")})},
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
        return check_thesis(company, request.bought_on, as_of, request.reason_ids,
                            request.drop_threshold_pct, _pool(db))
    except PriceDataUnavailable as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
