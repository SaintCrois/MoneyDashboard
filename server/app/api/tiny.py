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
