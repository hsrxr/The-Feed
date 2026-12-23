"""Command-line entry point for The Feed."""

import argparse
import json
import os
from pathlib import Path

from ingest import SOURCES, sync

HERE = Path(__file__).resolve().parent


def main():
    p = argparse.ArgumentParser()
    p.add_argument("command", choices=["ingest"])
    p.add_argument(
        "--db", default=os.environ.get("FEED_DB", str(HERE / "data" / "feed.sqlite3"))
    )
    p.add_argument("--source", action="append", choices=SOURCES)
    args = p.parse_args()
    result = sync(args.db, args.source or list(SOURCES))
    print(json.dumps(result), flush=True)
    return int(all(row["error"] for row in result.values()))


if __name__ == "__main__":
    raise SystemExit(main())
