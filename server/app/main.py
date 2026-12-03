from fastapi import FastAPI

from app.database import Base, engine
import app.models  # noqa: F401  (registers all models with Base.metadata)
from app.api import health, companies, industries, news, events, financials, market, assessments, insights, tiny

app = FastAPI(
    title="AI Investment Impact Radar",
    description="Global events and investment impact analysis API",
    version="0.3.0",
)


@app.on_event("startup")
def on_startup() -> None:
    """Create all SQLAlchemy tables on startup (idempotent, non-destructive)."""
    Base.metadata.create_all(bind=engine)


app.include_router(health.router)
app.include_router(companies.router, prefix="/api")
app.include_router(industries.router, prefix="/api")
app.include_router(news.router, prefix="/api")
app.include_router(events.router, prefix="/api")
app.include_router(financials.router, prefix="/api")
app.include_router(market.router, prefix="/api")
app.include_router(assessments.router, prefix="/api")
app.include_router(insights.router, prefix="/api")
app.include_router(tiny.router, prefix="/api")
