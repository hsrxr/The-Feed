"""Local HTTP and SQLite integration tests for the private reader, with no external I/O."""
import json
import tempfile
import threading
import unittest
from http.client import HTTPConnection
from http.cookies import SimpleCookie
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlencode

import ingest
from public_feed import public_xml
from webapp import server

PASSWORD = "test-reader-password-only"
HOST = "reader.example.org"
FEED = "https://blog.example.org/rss"
RSS = b"""<rss><channel><item><title>Notes</title>
<link>https://blog.example.org/post</link></item></channel></rss>"""


class ReaderTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "feed.sqlite3"
        env = patch.dict("os.environ", {"FEED_PASSWORD": PASSWORD, "FEED_GITHUB_USER": ""})
        env.start()
        self.addCleanup(env.stop)
        self.cookie = ""

    def start(self):
        self.http = server("127.0.0.1", 0, self.path)
        # Control when a queued subscription is fetched, to avoid external requests.
        dispatch = patch.object(self.http.refresh, "request")
        self.requested = dispatch.start()
        self.addCleanup(dispatch.stop)
        worker = threading.Thread(target=self.http.serve_forever, args=(0.01,), daemon=True)
        worker.start()
        self.addCleanup(self.http.server_close)
        self.addCleanup(worker.join)
        self.addCleanup(self.http.shutdown)

    def send(self, path, status=200, body=None, **headers):
        base = {"Host": HOST, "Origin": "https://" + HOST, "X-Forwarded-Proto": "https"}
        if self.cookie:
            base["Cookie"] = self.cookie
        if isinstance(body, dict):
            base.update({"Content-Type": "application/json", "X-Feed": "1"})
            body = json.dumps(body)
        conn = HTTPConnection("127.0.0.1", self.http.server_port, timeout=3)
        try:
            conn.request("GET" if body is None else "POST", path, body, base | headers)
            response = conn.getresponse()
            data = response.read()
            self.assertEqual(response.status, status, path)
            if response.headers.get_content_type() == "application/json":
                data = json.loads(data)
            return response.headers, data
        finally:
            conn.close()

    def login(self, password=PASSWORD, status=303, **headers):
        form = {"Content-Type": "application/x-www-form-urlencoded"}
        response, _ = self.send("/login", status, urlencode({"password": password}), **(form | headers))
        if status == 303:
            self.assertEqual(response["Location"], "/")
            cookie = SimpleCookie(response["Set-Cookie"])["__Host-feed"]
            self.assertTrue(cookie["secure"] and cookie["httponly"])
            self.assertEqual(cookie["path"], "/")
            self.assertEqual(cookie["samesite"], "Lax")
            self.assertFalse(cookie["domain"])
            self.cookie = f"{cookie.key}={cookie.value}"
        else:
            self.assertNotIn("Set-Cookie", response)

    def action(self, action, status=200, **fields):
        return self.send("/api/action", status, {"action": action, **fields})[1]

    def test_authentication_and_logout(self):
        self.start()
        self.assertEqual(self.send("/healthz")[1], {"ok": True})
        self.assertEqual(self.send("/", 303)[0]["Location"], "/login")
        self.assertIn(b'type="password"', self.send("/login")[1])
        self.assertNotIn("tasks", self.send("/api/feed", 401)[1])
        self.action("task", 401, title="unauthorized")
        self.login("incorrect", 401)
        self.login(status=403, **{"X-Forwarded-Proto": "http"})
        self.login(status=403, Origin="https://elsewhere.example")
        self.login()
        headers, feed = self.send("/api/feed")
        self.assertEqual(headers["Cache-Control"], "no-store")
        self.assertEqual(headers["X-Feed-Private"], "1")
        self.assertTrue(feed["authenticated"])
        self.assertEqual(feed["tasks"], [])
        logout, _ = self.send("/logout", body={})
        self.assertIn("Max-Age=0", logout["Set-Cookie"])
        # Replay the old cookie to check server-side revocation too.
        self.send("/api/feed", 401)
        self.action("task", 401, title="expired")

    def test_wrong_origin_and_missing_headers_do_not_mutate(self):
        self.start()
        self.login()
        for headers in ({"Origin": "https://elsewhere.example"},
                        {"X-Forwarded-Proto": "http"}, {"X-Feed": ""},
                        {"Content-Type": "text/plain"}):
            with self.subTest(headers=headers):
                self.send("/api/action", 403, {"action": "task", "title": "bad"}, **headers)
        self.send("/api/feed", 403, Origin="https://elsewhere.example")
        self.action("task", 413, title="a" * 8200)
        self.assertEqual(self.send("/api/feed")[1]["tasks"], [])

    def test_only_local_hosts_allowed_without_password(self):
        for password in ("", "short"):
            with patch.dict("os.environ", {"FEED_PASSWORD": password}), self.assertRaises(ValueError):
                with server("0.0.0.0", 0, self.path):
                    pass
        with patch.dict("os.environ", {"FEED_PASSWORD": ""}):
            self.start()
            self.send("/api/feed", 403, Origin="http://" + HOST)
            _, feed = self.send("/api/feed", Host="localhost", Origin="http://localhost")
            self.assertFalse(feed["authenticated"])

    def test_daily_tasks_create_edit_complete_delete(self):
        self.start()
        self.login()
        self.action("task", 400, title=" ")
        self.action("task", 400, title="X", day="2026-02-29")
        self.action("task", 400, title="X", done="false")
        task = dict(title="检查评审", project="The Feed", day="2026-12-24")
        created, = self.action("task", **task)["tasks"]
        self.assertEqual(created, dict(task, id=created["id"], done=False))
        changed = dict(created, title="回复评审", day="2026-12-25", done=True)
        self.action("task", **changed)
        self.assertEqual(self.send("/api/feed")[1]["tasks"], [changed])
        self.action("delete_task", id=created["id"])
        self.action("task", 400, **changed)
        self.assertEqual(self.send("/api/feed")[1]["tasks"], [])

    def test_one_article_in_two_subscriptions(self):
        self.start()
        self.login()
        with patch("ingest.pull", return_value=ingest.parse(RSS, "Blog", "tech")):
            ingest.sync(self.path, ["openai", "claude"])
        row, = self.send("/api/feed")[1]["cards"]
        self.assertEqual(set(row["source_ids"]), {"openai", "claude"})
        row, = self.action("toggle", id="openai", enabled=False)["cards"]
        self.assertEqual(row["source_id"], "claude")
        self.assertNotIn("source_ids", row)

    def test_archive_outlives_the_recent_window(self):
        self.start()
        self.send("/api/archive?id=demo", 401)
        self.login()
        feed = self.action("subscribe", kind="xml", url=FEED, name="Test", category="blog")
        key = next(s["id"] for s in feed["subscriptions"] if s["custom"])
        path = "/api/archive?id=" + key
        items = "".join(f"<item><title>Entry {i}</title><pubDate>{2022+i//12}-{i%12+1:02}-01</pubDate>"
                        f"<link>https://blog.example.org/{i}</link></item>" for i in range(43))
        rss = ("<rss><channel>" + items + "</channel></rss>").encode()
        with patch("ingest.public_xml", side_effect=[rss, rss, RSS]):
            for _ in range(3):
                self.assertIsNone(ingest.sync(self.path, [key])[key]["error"])
        feed = self.send("/api/feed")[1]
        self.assertEqual(next(x for x in feed["subscriptions"] if x["id"] == key)["archive_count"], 44)
        self.assertLessEqual(len(feed["cards"]), 24)
        self.assertEqual(len(self.send(path)[1]["cards"]), 30)
        self.assertEqual(len(self.send(path + "&page=2")[1]["cards"]), 14)
        self.assertEqual(self.send(path + "&year=2022&order=old")[1]["cards"][0]["highlight"], "Entry 0")
        self.assertEqual(self.send(path + "&q=eNtrY+4")[1]["total"], 4)
        self.assertEqual(self.send(path + "&q=%25")[1]["total"], 0)
        self.action("toggle", id=key, enabled=False)
        self.send(path, 404)
        self.action("toggle", id=key, enabled=True)
        self.assertEqual(self.send(path)[1]["count"], 44)
        self.action("unsubscribe", id=key)
        self.send(path, 404)

    def test_subscribe_pause_resume_and_remove(self):
        self.start()
        self.login()
        spec = dict(kind="xml", url=FEED, name="测试博客", category="blog", note="作者")
        feed = self.action("subscribe", **spec)
        source, = [s for s in feed["subscriptions"] if s["custom"]]
        key = source["id"]
        self.requested.assert_called_with(key)
        self.action("subscribe", 400, **spec)
        self.action("subscribe", 400, **dict(spec, url=ingest.SOURCES["openai"][2]))
        with patch("ingest.public_xml", return_value=RSS) as fetch:
            self.assertIsNone(ingest.sync(self.path, [key])[key]["error"])
            fetch.assert_called_once_with(FEED, ingest.CAP)
        self.assertEqual(self.send("/api/feed")[1]["cards"][0]["source_id"], key)
        paused = self.action("toggle", id=key, enabled=False)
        self.assertFalse(paused["cards"] or paused["sources"])
        self.assertEqual(ingest.sync(self.path, [key]), {})
        self.action("subscribe", 400, **spec)
        resumed = self.action("toggle", id=key, enabled=True)
        self.requested.assert_called_with(key)
        self.assertEqual(resumed["cards"][0]["highlight"], "Notes")
        self.assertEqual(next(s for s in resumed["subscriptions"] if s["id"] == key)["note"], "作者")
        removed = self.action("unsubscribe", id=key)
        self.assertFalse(removed["cards"] or removed["sources"])
        self.assertNotIn(key, [s["id"] for s in removed["subscriptions"]])
        self.action("unsubscribe", 400, id="openai")

    def test_github_settings_and_canonical_repo_subscription(self):
        self.start()
        self.login()
        self.action("github", 400, login="two names")
        self.assertEqual(self.action("github", login="Sample-User")["github_user"], "sample-user")
        self.requested.assert_called_with("@pr")
        self.assertEqual(self.action("github", login="")["github_user"], "")
        spec = dict(kind="repo", url="https://github.com/example/repo.git", name="版本")
        feed = self.action("subscribe", **spec)
        repo, = [s for s in feed["subscriptions"] if s["custom"]]
        self.assertEqual(repo["url"], "https://github.com/example/repo/releases.atom")
        self.action("subscribe", 400, **dict(spec, url="example/repo"))
        self.action("subscribe", 400, **dict(spec, url="Example/Repo"))

    def test_x_saved_without_network_and_deduplicated(self):
        self.start()
        self.login()
        spec = dict(kind="x", url="@Example_User", name="Example", category="people")
        feed = self.action("subscribe", **spec)
        entry, = [s for s in feed["subscriptions"] if s["kind"] == "x"]
        self.assertEqual(entry["url"], "https://x.com/example_user")
        self.action("subscribe", 400, **dict(spec, url="https://twitter.com/example_user/"))
        self.action("subscribe", 400, **dict(spec, url="https://x.com/other/status/123"))
        with patch("x_posts.enabled", return_value=False), patch("x_posts.collect") as collect:
            self.assertEqual(ingest.sync(self.path, [entry["id"]]), {})
            collect.assert_not_called()
        with patch("x_posts.enabled", return_value=True), patch("x_posts.collect", return_value=[]):
            self.assertIsNone(ingest.sync(self.path, [entry["id"]])[entry["id"]]["error"])

    def test_reject_nonpublic_feed_addresses_before_scheduling(self):
        self.start()
        self.login()
        for url in ("http://example.org/rss", "https://127.0.0.1/rss",
                    "https://blog.local/rss", "https://user:pass@example.org/rss",
                    "https://example.org:8000/rss"):
            with self.subTest(url=url):
                self.action("subscribe", 400, kind="xml", name="feed", url=url)
        self.requested.assert_not_called()


class PublicFeedTest(unittest.TestCase):
    @patch("public_feed.socket.create_connection")
    @patch("public_feed.socket.getaddrinfo")
    def test_mixed_dns_answers_are_rejected(self, dns, connect):
        dns.return_value = [(("1.1.1.1", 443),), (("10.0.0.1", 443),)]
        with self.assertRaises(ValueError):
            public_xml(FEED, 1024)
        connect.assert_not_called()

    @patch("public_feed.http.client.HTTPSConnection")
    @patch("public_feed.ssl.create_default_context")
    @patch("public_feed.socket.create_connection")
    @patch("public_feed.socket.getaddrinfo")
    def test_redirect_revalidates_dns_before_connecting(self, dns, connect, tls, https):
        dns.side_effect = [[(("1.1.1.1", 443),)], [(("10.0.0.1", 443),)]]
        response = https.return_value.getresponse.return_value.__enter__.return_value
        response.status = 302
        response.getheader.return_value = "https://redirect.example.org/rss"
        with self.assertRaises(ValueError):
            public_xml("https://blog.example.org?format=rss", 1024)
        self.assertEqual(https.return_value.request.call_args.args[1], "/?format=rss")
        self.assertEqual([call.args[0] for call in dns.call_args_list],
                         ["blog.example.org", "redirect.example.org"])
        connect.assert_called_once_with(("1.1.1.1", 443), timeout=12)
        self.assertEqual(tls.return_value.wrap_socket.call_args.kwargs["server_hostname"],
                         "blog.example.org")
        https.return_value.close.assert_called_once()


if __name__ == "__main__":
    unittest.main()
