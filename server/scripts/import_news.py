"""Load collected news from CSV files into the database. Safe to run again: stored links are skipped.

    python -m server.scripts.import_news                     # every .csv in server/data/news
    python -m server.scripts.import_news path/to/file.csv

A file holds at most 500 rows, so a large collection is kept as several files.
"""

import glob
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.database import SessionLocal  # noqa: E402
from app.services.news_import import import_rows, parse_csv  # noqa: E402

NEWS_DIR = os.path.join(os.path.dirname(__file__), "..", "data", "news")


def main() -> int:
    paths = sys.argv[1:] or sorted(glob.glob(os.path.join(NEWS_DIR, "*.csv")))
    failed = False
    db = SessionLocal()
    try:
        for path in paths:
            with open(path, encoding="utf-8") as handle:
                rows = parse_csv(handle.read())
            result = import_rows(db, rows)
            print(f"{os.path.basename(path)}: added {result['added']}, already stored {result['skipped_duplicate']}, problems {len(result['errors'])}")
            for problem in result["errors"]:
                print(f"  row {problem['row']}: {problem['problem']}")
            failed = failed or bool(result["errors"])
    finally:
        db.close()
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
