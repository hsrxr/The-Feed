import json
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import urlopen

from ingest import open_db, parse, read_cards, store, sync
from webapp import server

RSS = b"""<rss><channel><item><title>One</title><link>https://example.com/one?utm_source=rss</link><description><![CDATA[<p>Text <b>here</b></p>]]></description><pubDate>Mon, 21 Dec 2026 00:00:00 GMT</pubDate></item></channel></rss>"""
ATOM = b"""<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Two</title><link rel="alternate" href="https://example.com/two"/><updated>2026-12-20T00:00:00Z</updated><summary>Atom article</summary></entry></feed>"""


class FeedTest(unittest.TestCase):
    def test_rss_and_atom(self):
        (row,) = parse(RSS, "RSS", "tech")
        self.assertEqual(
            (row["source_url"], row["content"]),
            ("https://example.com/one", "Text here"),
        )
        self.assertEqual(parse(ATOM, "Atom", "tech")[0]["highlight"], "Two")

    def test_storage_dedup_and_restart(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "feed.sqlite3"
            with open_db(path) as db:
                store(db, parse(RSS, "RSS", "tech"))
                store(db, parse(RSS, "RSS", "tech"))
                store(db, parse(ATOM, "Atom", "tech"))
            with open_db(path) as db:
                self.assertEqual(
                    [x["highlight"] for x in read_cards(db)], ["One", "Two"]
                )

    def test_failed_source_keeps_previous_cards_and_records_error(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "feed.sqlite3"
            cards = parse(RSS, "RSS", "tech")
            with patch("ingest.pull", return_value=cards):
                self.assertIsNone(sync(path, ["openai"])["openai"]["error"])
            with patch("ingest.pull", side_effect=TimeoutError("test timeout")):
                result = sync(path, ["openai"])
            self.assertIn("TimeoutError", result["openai"]["error"])
            with open_db(path) as db:
                self.assertEqual(read_cards(db), cards)
                state = db.execute(
                    "SELECT article_count,error FROM sync_state WHERE key='openai'"
                ).fetchone()
                self.assertEqual(state["article_count"], 0)
                self.assertEqual(state["error"], result["openai"]["error"])

    def test_http_routes_and_private_paths(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "feed.sqlite3"
            with open_db(path) as db:
                store(db, parse(RSS, "RSS", "tech"))
            http = server("127.0.0.1", 0, path)
            t = threading.Thread(target=http.serve_forever, daemon=True)
            t.start()
            base = f"http://127.0.0.1:{http.server_port}"
            try:
                with urlopen(base + "/api/feed") as r:
                    self.assertEqual(json.load(r)["cards"][0]["highlight"], "One")
                for route in (
                    "/",
                    "/manifest.webmanifest",
                    "/live-bootstrap.js",
                    "/live-client.js",
                    "/sw.js",
                    "/icon-192.png",
                    "/icon-512.png",
                    "/healthz",
                ):
                    with urlopen(base + route) as r:
                        self.assertEqual(r.status, 200)
                with self.assertRaises(HTTPError) as ctx:
                    urlopen(base + "/../.env")
                self.assertEqual(ctx.exception.code, 404)
            finally:
                http.shutdown()
                http.server_close()
                t.join()


if __name__ == "__main__":
    unittest.main()
