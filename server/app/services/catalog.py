"""Plain-dict views of stored companies and news, shared by the insight and Tiny endpoints."""

from sqlalchemy.orm import Session, joinedload

from app.models.company import Company
from app.models.news_article import NewsArticle


def article_dict(a: NewsArticle) -> dict:
    return {
        "id": a.id,
        "title": a.title,
        "source": a.source,
        "url": a.url,
        "published_at": a.published_at.isoformat() if a.published_at else None,
        "summary": a.summary,
        "thailand_relevance": a.thailand_relevance,
    }


def company_dict(c: Company) -> dict:
    return {
        "id": c.id,
        "ticker": c.ticker,
        "name": c.name,
        "industry_name": c.industry.name if c.industry else None,
        "sector": c.sector,
        "description": c.description,
    }


def list_companies(db: Session) -> list[dict]:
    rows = db.query(Company).options(joinedload(Company.industry)).order_by(Company.ticker).all()
    return [company_dict(c) for c in rows]


__all__ = ["article_dict", "company_dict", "list_companies"]
