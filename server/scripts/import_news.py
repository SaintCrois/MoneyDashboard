"""Load hand-collected news from a CSV into the database. Safe to run again: stored links are skipped.

    python -m server.scripts.import_news                     # server/data/news/replay_news.csv
    python -m server.scripts.import_news path/to/file.csv
"""

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.database import SessionLocal  # noqa: E402
from app.services.news_import import import_rows, parse_csv  # noqa: E402

DEFAULT_FILE = os.path.join(os.path.dirname(__file__), "..", "data", "news", "replay_news.csv")


def main() -> int:
    path = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_FILE
    with open(path, encoding="utf-8") as handle:
        rows = parse_csv(handle.read())
    db = SessionLocal()
    try:
        result = import_rows(db, rows)
    finally:
        db.close()
    print(f"added {result['added']}, already stored {result['skipped_duplicate']}, problems {len(result['errors'])}")
    for problem in result["errors"]:
        print(f"  row {problem['row']}: {problem['problem']}")
    return 1 if result["errors"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
