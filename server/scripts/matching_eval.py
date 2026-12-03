"""Check the news-to-stock matcher against answers given by people.

Step 1, make the sheet to fill in:

    python -m server.scripts.matching_eval export

  writes three files into server/data/eval/
    matching_to_label.csv   the sheet people fill in (the matcher's answer is hidden)
    matching_key.csv        which tier the matcher gave each pair (do not show to labellers)
    matching_meta.json      how many pairs of each tier exist in the whole pool

Step 2, open matching_to_label.csv, and in the column ``related`` type
  y  the news is about this company or clearly affects its business
  n  it is not
  ?  not sure (left out of the score)

Step 3, get the numbers:

    python -m server.scripts.matching_eval score

Read-only: this never writes to the database.
"""

import argparse
import csv
import json
import os
import sys

from dotenv import load_dotenv

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

load_dotenv()

from app.services.matching_eval_service import (  # noqa: E402
    build_pairs,
    parse_label,
    sample_pairs,
    score,
    tier_sizes,
)

OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "eval")
TO_LABEL = os.path.join(OUT_DIR, "matching_to_label.csv")
KEY = os.path.join(OUT_DIR, "matching_key.csv")
META = os.path.join(OUT_DIR, "matching_meta.json")
SEED = 20261203


def _load_from_database():
    from app.api.insights import _companies, _pool
    from app.database import SessionLocal

    db = SessionLocal()
    try:
        return _companies(db), _pool(db)
    finally:
        db.close()


def export(per_tier: int) -> None:
    if os.path.exists(TO_LABEL):
        sys.exit(f"{TO_LABEL} already exists. Move it away first so finished answers are not overwritten.")
    companies, articles = _load_from_database()
    pairs = build_pairs(companies, articles)
    chosen = sample_pairs(pairs, per_tier, SEED)
    os.makedirs(OUT_DIR, exist_ok=True)
    # utf-8-sig so Excel and Google Sheets read Thai correctly.
    with open(TO_LABEL, "w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.writer(handle)
        writer.writerow(["pair_id", "ticker", "company", "published", "source", "title", "url", "related", "note"])
        for p in chosen:
            writer.writerow([p.pair_id, p.ticker, p.company, p.published_at, p.source, p.title, p.url, "", ""])
    with open(KEY, "w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.writer(handle)
        writer.writerow(["pair_id", "tier", "matcher_reason"])
        for p in chosen:
            writer.writerow([p.pair_id, p.tier, p.reason])
    sizes = tier_sizes(pairs)
    with open(META, "w", encoding="utf-8") as handle:
        json.dump({"seed": SEED, "per_tier": per_tier, "companies": len(companies),
                   "articles_after_removing_repeats": len(pairs) // max(len(companies), 1),
                   "pool_pairs_per_tier": sizes}, handle, ensure_ascii=False, indent=2)
    print(f"pairs in pool: {len(pairs)}  per tier: {sizes}")
    print(f"wrote {len(chosen)} pairs to {TO_LABEL}")


def run_score() -> None:
    for path in (TO_LABEL, KEY, META):
        if not os.path.exists(path):
            sys.exit(f"Missing {path}. Run the export step first.")
    with open(TO_LABEL, newline="", encoding="utf-8-sig") as handle:
        labels = {row["pair_id"]: parse_label(row.get("related")) for row in csv.DictReader(handle)}
    with open(KEY, newline="", encoding="utf-8-sig") as handle:
        tiers = {row["pair_id"]: row["tier"] for row in csv.DictReader(handle)}
    with open(META, encoding="utf-8") as handle:
        sizes = json.load(handle)["pool_pairs_per_tier"]
    result = score(labels, tiers, sizes)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    print("\nlevel    precision  recall   pairs accepted")
    for level, row in result["by_level"].items():
        fmt = lambda v: "unknown" if v is None else f"{v * 100:5.1f}%"  # noqa: E731
        print(f"{level:<8} {fmt(row['precision']):>9}  {fmt(row['recall']):>7}  {row['accepted_pairs']}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    exp = sub.add_parser("export", help="write the sheet for people to fill in")
    exp.add_argument("--per-tier", type=int, default=20)
    sub.add_parser("score", help="read the filled sheet and print precision and recall")
    args = parser.parse_args()
    export(args.per_tier) if args.command == "export" else run_score()
