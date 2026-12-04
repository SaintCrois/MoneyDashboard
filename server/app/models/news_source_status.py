"""NewsSourceStatus model: the result of the latest pull from each news feed.

The news service writes these rows with its own SQL. The model exists so that
``Base.metadata.create_all`` creates the table on every database; before, it
came only from a migration script that had to be run by hand.
"""

from datetime import datetime
from typing import Optional

from sqlalchemy import DateTime, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class NewsSourceStatus(Base):
    __tablename__ = "news_source_status"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    source_name: Mapped[str] = mapped_column(String(255), nullable=False, unique=True)
    feed_url: Mapped[Optional[str]] = mapped_column(String(2000), nullable=True)
    http_status: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    content_type: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    parsed_count: Mapped[Optional[int]] = mapped_column(Integer, server_default="0", nullable=True)
    inserted_count: Mapped[Optional[int]] = mapped_column(Integer, server_default="0", nullable=True)
    duplicate_count: Mapped[Optional[int]] = mapped_column(Integer, server_default="0", nullable=True)
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    final_status: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    last_successful_ingestion_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    last_checked_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
