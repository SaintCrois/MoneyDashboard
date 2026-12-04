"""What the model has already read, and how much of the allowance each day used.

Neither table holds anything about a person: a reading is keyed by the text that
was sent to the model, and usage is one row of totals per Thai calendar day.
"""

from datetime import date, datetime

from sqlalchemy import Date, DateTime, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class TinyAiReading(Base):
    """A checked answer from the model, kept so the same question is never paid for twice."""

    __tablename__ = "tiny_ai_readings"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    model: Mapped[str] = mapped_column(String(120), nullable=False)
    payload: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class TinyAiUsage(Base):
    """Model calls and tokens for one Thai calendar day."""

    __tablename__ = "tiny_ai_usage"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    calls: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    input_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    output_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
