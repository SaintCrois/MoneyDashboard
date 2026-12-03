"""Tests for the matcher evaluation maths. No database and no real news needed."""

import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.services.matching_eval_service import (  # noqa: E402
    build_pairs,
    parse_label,
    sample_pairs,
    score,
    tier_sizes,
    unique_articles,
)

COMPANY = {"ticker": "AOT", "name": "Airports of Thailand", "industry_name": "Transportation",
           "sector": "Services", "description": "airport operator"}


def _article(i, title, summary=""):
    return {"id": i, "title": title, "summary": summary, "source": "test", "url": f"http://x/{i}",
            "published_at": "2026-11-01T00:00:00"}


def test_repeated_headlines_are_counted_once():
    articles = [_article(1, "AOT profit rises"), _article(2, "AOT profit rises!"), _article(3, "Rain in Chiang Mai")]
    assert [a["id"] for a in unique_articles(articles)] == [1, 3]


def test_pairs_get_the_strictest_tier_that_accepts_them():
    articles = [
        _article(1, "AOT reports record passengers"),      # names the ticker -> strict
        _article(2, "Completely unrelated cooking story"),  # nothing -> none
    ]
    pairs = {p.article_id: p for p in build_pairs([COMPANY], articles)}
    assert pairs[1].tier == "strict"
    assert pairs[2].tier == "none"
    assert tier_sizes(list(pairs.values()))["strict"] == 1


def test_sampling_is_repeatable_and_balanced():
    articles = [_article(i, f"AOT story number {i}") for i in range(1, 8)] + \
               [_article(i, f"cooking story number {i}") for i in range(20, 27)]
    pairs = build_pairs([COMPANY], articles)
    first = sample_pairs(pairs, per_tier=3, seed=7)
    again = sample_pairs(pairs, per_tier=3, seed=7)
    assert [p.pair_id for p in first] == [p.pair_id for p in again]
    assert sum(1 for p in first if p.tier == "strict") == 3
    assert sum(1 for p in first if p.tier == "none") == 3


def test_labels_accept_thai_and_english_and_leave_unsure_out():
    assert parse_label("y") is True and parse_label("ใช่") is True
    assert parse_label("N") is False and parse_label("ไม่เกี่ยว") is False
    assert parse_label("?") is None and parse_label("") is None


def test_score_weights_the_sample_back_to_the_pool():
    # Pool: 10 strict pairs, 100 loose, 1000 none (no medium pairs).
    sizes = {"strict": 10, "medium": 0, "loose": 100, "none": 1000}
    tiers = {"s1": "strict", "s2": "strict", "l1": "loose", "l2": "loose", "n1": "none", "n2": "none"}
    labels = {"s1": True, "s2": True,      # strict: 2 of 2 related -> 10 related in the pool
              "l1": True, "l2": False,     # loose: 1 of 2 -> 50 related
              "n1": False, "n2": False}    # none: 0 of 2 -> 0 related
    # medium has no pairs in the pool, so give it one checked pair to keep it known.
    tiers["m1"], labels["m1"] = "medium", True
    result = score(labels, tiers, sizes)
    assert result["by_level"]["strict"]["precision"] == pytest.approx(1.0)
    assert result["by_level"]["strict"]["recall"] == pytest.approx(10 / 60)
    assert result["by_level"]["loose"]["precision"] == pytest.approx(60 / 110)
    assert result["by_level"]["loose"]["recall"] == pytest.approx(1.0)


def test_score_says_unknown_when_a_tier_was_not_checked():
    sizes = {"strict": 5, "medium": 5, "loose": 5, "none": 5}
    result = score({"s1": True}, {"s1": "strict"}, sizes)
    assert result["by_level"]["strict"]["precision"] == pytest.approx(1.0)
    assert result["by_level"]["strict"]["recall"] is None
    assert result["by_level"]["loose"]["precision"] is None
