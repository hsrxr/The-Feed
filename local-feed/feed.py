"""Command-line entry point for The Feed."""

import argparse
import json
import os
import threading
from pathlib import Path

from ingest import SOURCES
from personal import update
from webapp import server

HERE = Path(__file__).resolve().parent


def main():
    p = argparse.ArgumentParser()
    p.add_argument("command", choices=["ingest", "serve"])
    p.add_argument(
        "--db", default=os.environ.get("FEED_DB", str(HERE / "data" / "feed.sqlite3"))
    )
    p.add_argument("--host", default=os.environ.get("FEED_HOST", "127.0.0.1"))
    p.add_argument("--port", type=int, default=int(os.environ.get("FEED_PORT", "8765")))
    p.add_argument(
        "--interval",
        type=int,
        default=int(os.environ.get("FEED_INTERVAL", "0")),
        help="Periodic refresh in seconds; 0 disables",
    )
    p.add_argument("--source", action="append", choices=SOURCES)
    args = p.parse_args()
    if 0 < args.interval < 300 or args.interval < 0:
        p.error("--interval must be 0 or at least 300 seconds")

    if args.command == "ingest":
        result = update(args.db, args.source, include_pr=not args.source)
        print(json.dumps(result), flush=True)
        return int(bool(result) and all(row["error"] for row in result.values()))
    with server(args.host, args.port, args.db, keys=args.source) as http:
        if args.interval:

            def worker():
                stop = threading.Event()
                while True:
                    http.refresh.request()
                    stop.wait(args.interval)

            threading.Thread(target=worker, daemon=True).start()
        print(f"The Feed http://{args.host}:{http.server_port}", flush=True)
        try:
            http.serve_forever()
        except KeyboardInterrupt:
            pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
