import json
import tempfile
import unittest
from io import BytesIO
from http.client import IncompleteRead
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit

import pr_sync
from ingest import open_db

URL = "https://github.com/sample-org/sample.repo/pull/123"
SHA = "a" * 40
DATE = "2026-12-23T15:00:00Z"


def comment(author, text, timestamp, **extra):
    return {
        "user": {"login": author}, "created_at": timestamp,
        "body": text, "html_url": URL + "#issuecomment-48", **extra,
    }


class GitHubFixture:
    """Serve fixtures by REST path and verify that only public data is queried."""

    def __init__(self):
        self.head = SHA
        self.updated = DATE
        self.state = "open"
        self.checks = [{"name": "Test", "conclusion": "success", "head_sha": SHA}]
        self.visited = []
        self.links = {}
        self.fail = None
        self.responses = {
            "/issues/123/comments": [comment("mentor", "LGTM", DATE)],
            "/pulls/123/comments": [
                comment("reader", "What about this line?", "2026-12-22T06:00:00Z")
            ],
            "/pulls/123/reviews": [
                {
                    "user": {"login": "infra-bot"}, "body": "No new issues",
                    "submitted_at": "2026-12-23T15:01:00Z", "state": "COMMENTED",
                    "commit_id": SHA,
                },
                {
                    "user": {"login": "mentor"}, "body": None,
                    "submitted_at": "2026-12-23T11:00:00Z", "state": "APPROVED",
                    "commit_id": SHA,
                },
                {"state": "PENDING", "user": {"login": "reader"}},
            ],
        }

    def open(self, req, timeout):
        parsed = urlsplit(req.full_url)
        assert parsed.netloc == "api.github.com"
        assert parsed.scheme == "https"
        args = parse_qs(parsed.query)
        path = parsed.path.removeprefix("/repos/sample-org/sample.repo")
        self.visited.append((path, req.get_header("Authorization")))
        if path == self.fail:
            raise HTTPError(req.full_url, 429, "test-token", {}, None)
        if path == "/search/issues":
            query = args["q"][0]
            assert "is:public" in query and "author:alice" in query
            item = {
                "html_url": URL, "number": 123, "user": {"login": "Alice"},
                "state": self.state, "updated_at": self.updated, "pull_request": {},
            }
            data = {"items": [item] if "is:" + self.state in query else []}
        elif path == "/pulls/123":
            data = {
                "base": {"repo": {"private": False}}, "html_url": URL,
                "user": {"login": "Alice"}, "title": "A fix",
                "head": {"sha": self.head}, "state": self.state,
                "updated_at": self.updated, "merged": self.state == "closed",
            }
        elif path == "/commits/" + self.head + "/check-runs":
            data = {"check_runs": self.checks}
        elif path == "/commits/" + self.head + "/status":
            data = {"sha": self.head, "statuses": [
                {"context": "external", "state": "pending", "target_url": "javascript:bad"}
            ]}
        elif path == "/actions/runs":
            assert args["head_sha"] == [self.head]
            data = {"workflow_runs": [
                {"name": "Wheel", "head_sha": self.head, "conclusion": "action_required"}
            ]}
        elif args.get("page") == ["2"]:
            data = [comment("new", "Last page", "2026-12-23T18:00:00Z")]
        else:
            data = self.responses[path]
        stream = BytesIO(json.dumps(data).encode())
        stream.headers = {"Link": self.links.get(path, "")}
        return stream


class PRSyncTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "tmp.sqlite3"
        self.remote = GitHubFixture()
        fake = patch("pr_sync.build_opener", return_value=self.remote)
        fake.start()
        self.addCleanup(fake.stop)
        env = patch.dict("os.environ", {"FEED_GITHUB_USER": "Alice", "FEED_GITHUB_TOKEN": ""})
        env.start()
        self.addCleanup(env.stop)

    def snapshot(self):
        with open_db(self.path) as db:
            (pr,) = pr_sync.read_prs(db, "ALICE")
            self.assertEqual(pr_sync.read_prs(db, "another"), [])
        return pr

    def test_comments_reviews_inline_and_status(self):
        result = pr_sync.sync_prs(self.path)
        self.assertFalse(result["error"])
        self.assertEqual(result["article_count"], 1)
        pr = self.snapshot()
        self.assertEqual(pr["review"], "approved")
        self.assertEqual(pr["head_sha"], SHA)
        events = pr["events"]
        self.assertEqual([e["kind"] for e in events], ["review", "comment", "review", "inline"])
        self.assertTrue(events[0]["bot"])
        self.assertFalse(events[1]["bot"])
        self.assertIn("#issuecomment-", events[1]["url"])
        self.assertEqual([c["status"] for c in pr["checks"]], ["success", "pending"])
        self.assertEqual(pr["checks"][1]["url"], URL)
        self.assertTrue(all(header is None for _, header in self.remote.visited))

    def test_ci_only_change_then_push_then_merge(self):
        with patch.dict("os.environ", {"FEED_GITHUB_TOKEN": "test-token"}):
            pr_sync.sync_prs(self.path)
            self.remote.visited.clear()
            self.remote.checks[0]["conclusion"] = "failure"
            pr_sync.sync_prs(self.path)
            self.assertEqual(self.snapshot()["checks"][0]["status"], "failure")
            self.assertNotIn("/issues/123/comments", [p for p, _ in self.remote.visited])
            self.assertTrue(all(h == "Bearer test-token" for _, h in self.remote.visited))
            self.remote.head = "b" * 40
            pr_sync.sync_prs(self.path)
            current = self.snapshot()
            self.assertEqual(current["checks"][0]["status"], "action_required")
            self.assertEqual(current["review"], "")
            self.remote.state = "closed"
            self.remote.updated = "2026-12-25T01:00:00Z"
            pr_sync.sync_prs(self.path)
            self.assertEqual(self.snapshot()["state"], "merged")

    def test_errors_retain_snapshot_without_leaking_secrets(self):
        pr_sync.sync_prs(self.path)
        old = self.snapshot()
        with patch.dict("os.environ", {"FEED_GITHUB_TOKEN": "test-token"}):
            for endpoint in ["/search/issues", "/pulls/123", "/issues/123/comments"]:
                self.remote.fail = endpoint
                self.remote.updated = "2026-12-25T01:00:00Z"
                result = pr_sync.sync_prs(self.path)
                self.assertEqual(result["error"], "GitHub HTTP 429")
                self.assertNotIn("test-token", json.dumps(result))
                self.assertEqual(old, self.snapshot())

    def test_untrusted_link_header_and_recent_comments(self):
        self.remote.links["/issues/123/comments"] = '<https://other.invalid/?page=2>; rel="last"'
        pr_sync.sync_prs(self.path)
        self.assertEqual(self.snapshot()["events"][0]["body"], "Last page")

    def test_partial_response_does_not_interrupt_other_sources(self):
        pr_sync.sync_prs(self.path)
        old = self.snapshot()
        with patch.object(self.remote, "open", side_effect=IncompleteRead(b"partial")):
            result = pr_sync.sync_prs(self.path)
        self.assertIn("IncompleteRead", result["error"])
        self.assertEqual(old, self.snapshot())

    def test_disabled_invalid_and_throttled(self):
        self.assertEqual(pr_sync.sync_prs(self.path, "")["article_count"], 0)
        self.assertTrue(pr_sync.sync_prs(self.path, "a OR is:private")["error"])
        self.assertFalse(self.remote.visited)
        for _ in range(14):
            status = pr_sync.sync_prs(self.path)
        self.assertTrue(status["error"])
        self.assertEqual(len(self.remote.visited), 36)
        self.assertEqual(status["article_count"], 1)


if __name__ == "__main__":
    unittest.main()
