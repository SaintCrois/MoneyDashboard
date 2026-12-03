"""Measure how well the keyword matcher links news to companies.

Workflow
--------
1. ``build_pairs`` gives every (company, article) pair a tier: the strictest
   match level that accepts it (strict, medium, loose) or ``none``.
2. ``sample_pairs`` draws the same number of pairs from each tier, so people
   check a balanced set instead of thousands of obvious non-matches.
3. People mark each sampled pair as related or not, without seeing the tier.
4. ``score`` turns those marks into precision and recall for each match level.
   Because the sample is balanced on purpose, results are weighted back by how
   many pairs each tier really has.

Nothing here calls a language model, and nothing is estimated when a tier has
no checked pairs: that tier is reported as unknown.
"""

import random
import re
from dataclasses import dataclass

from app.services.keyword_insight import passes_level, rank_news

TIERS = ("strict", "medium", "loose", "none")
LEVELS = ("strict", "medium", "loose")
# A match level accepts its own tier and every stricter one.
ACCEPTED = {"strict": ("strict",), "medium": ("strict", "medium"), "loose": ("strict", "medium", "loose")}

YES = {"y", "yes", "1", "true", "ใช่", "เกี่ยว"}
NO = {"n", "no", "0", "false", "ไม่", "ไม่เกี่ยว"}


@dataclass(frozen=True)
class Pair:
    pair_id: str
    ticker: str
    company: str
    article_id: int
    title: str
    source: str
    url: str
    published_at: str
    tier: str
    reason: str


def _identity(article: dict) -> str:
    return re.sub(r"\W+", "", (article.get("title") or "").casefold()) or str(article.get("id"))


def unique_articles(articles: list) -> list:
    """Drop repeated headlines so one story is not counted several times."""
    seen, out = set(), []
    for article in articles:
        key = _identity(article)
        if key in seen:
            continue
        seen.add(key)
        out.append(article)
    return out


def _tier(item: dict) -> str:
    direct = item["score"] >= 10
    if passes_level(direct, item["matches"], "strict"):
        return "strict"
    if passes_level(direct, item["matches"], "medium"):
        return "medium"
    return "loose"


def build_pairs(companies: list, articles: list) -> list:
    """Every company-article pair with the strictest level that accepts it."""
    articles = unique_articles(articles)
    pairs = []
    for company in companies:
        ticker = company.get("ticker") or ""
        matched = {
            item["article"]["id"]: item
            for item in rank_news(company, articles, limit=len(articles) + 1, level="loose")
        }
        for article in articles:
            item = matched.get(article["id"])
            pairs.append(
                Pair(
                    pair_id=f"{ticker}-{article['id']}",
                    ticker=ticker,
                    company=company.get("name") or "",
                    article_id=article["id"],
                    title=article.get("title") or "",
                    source=article.get("source") or "",
                    url=article.get("url") or "",
                    published_at=(article.get("published_at") or "")[:10],
                    tier=_tier(item) if item else "none",
                    reason=item["reason"] if item else "",
                )
            )
    return pairs


def tier_sizes(pairs: list) -> dict:
    sizes = {tier: 0 for tier in TIERS}
    for pair in pairs:
        sizes[pair.tier] += 1
    return sizes


def sample_pairs(pairs: list, per_tier: int, seed: int) -> list:
    """The same number of pairs from each tier, in shuffled order."""
    rng = random.Random(seed)
    chosen = []
    for tier in TIERS:
        group = sorted((p for p in pairs if p.tier == tier), key=lambda p: p.pair_id)
        rng.shuffle(group)
        chosen.extend(group[:per_tier])
    rng.shuffle(chosen)
    return chosen


def parse_label(value) -> object:
    """True for related, False for not related, None for blank or unsure."""
    text = str(value or "").strip().casefold()
    if text in YES:
        return True
    if text in NO:
        return False
    return None


def score(labels: dict, tiers: dict, sizes: dict) -> dict:
    """Precision and recall for each match level.

    labels: pair_id -> True / False / None
    tiers:  pair_id -> tier the matcher gave that pair
    sizes:  tier -> number of pairs of that tier in the whole pool
    """
    checked = {tier: 0 for tier in TIERS}
    related = {tier: 0 for tier in TIERS}
    unsure = 0
    for pair_id, tier in tiers.items():
        label = labels.get(pair_id)
        if label is None:
            unsure += 1
            continue
        checked[tier] += 1
        related[tier] += 1 if label else 0

    rate = {tier: (related[tier] / checked[tier] if checked[tier] else None) for tier in TIERS}
    # Estimated number of truly related pairs in the whole pool, per tier.
    estimated = {tier: (rate[tier] * sizes.get(tier, 0) if rate[tier] is not None else None) for tier in TIERS}
    total_related = None if any(v is None for v in estimated.values()) else sum(estimated.values())

    by_level = {}
    for level in LEVELS:
        accepted = ACCEPTED[level]
        if any(estimated[t] is None for t in accepted):
            by_level[level] = {"precision": None, "recall": None, "accepted_pairs": sum(sizes.get(t, 0) for t in accepted)}
            continue
        hits = sum(estimated[t] for t in accepted)
        accepted_pairs = sum(sizes.get(t, 0) for t in accepted)
        by_level[level] = {
            "precision": hits / accepted_pairs if accepted_pairs else None,
            "recall": hits / total_related if total_related else None,
            "accepted_pairs": accepted_pairs,
        }
    return {
        "checked_per_tier": checked,
        "related_per_tier": related,
        "related_rate_per_tier": rate,
        "pool_pairs_per_tier": dict(sizes),
        "skipped_blank_or_unsure": unsure,
        "by_level": by_level,
    }
