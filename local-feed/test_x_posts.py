import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch
from urllib.parse import parse_qs, urlsplit

import x_posts

USER = {"id": "42", "username": "Someone", "protected": False}
POST = {"id": "99", "author_id": "42", "text": "A new release", "created_at": "2026-12-24T05:00:00Z"}


def reply(data, status=200):
    response = MagicMock()
    response.__enter__.return_value = response
    response.status = status
    response.read.return_value = json.dumps(data).encode()
    return response


class XPostsTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "test.sqlite3"
        self.enterContext(patch.dict("os.environ", {"FEED_X_ENABLED": "1", "FEED_X_BEARER_TOKEN": "fixture"}))
        self.clock = self.enterContext(patch("x_posts.time.time", return_value=10000))
        self.connect = self.enterContext(patch("x_posts.http.client.HTTPSConnection"))
        self.conn = self.connect.return_value

    def collect(self, name="Someone"):
        return x_posts.collect(self.path, name, "Test", "people")

    def test_requires_opt_in_token_and_plain_handle(self):
        for config in ({"FEED_X_ENABLED": "0"}, {"FEED_X_BEARER_TOKEN": " "}):
            with patch.dict("os.environ", config), self.assertRaises(ValueError):
                self.assertFalse(x_posts.enabled())
                self.collect()
        with self.assertRaises(ValueError):
            self.collect("@someone")
        self.connect.assert_not_called()

    def test_public_originals_throttle_and_cursor(self):
        posts = [POST, dict(POST, id="100", referenced_posts=[{"type": "quoted"}]),
                 dict(POST, id="101", author_id="111")]
        self.conn.getresponse.side_effect = [
            reply({"data": USER}),
            reply({"includes": {"users": [USER]}, "data": posts}),
            reply({"meta": {"result_count": 0}}),
        ]
        entry, = self.collect()
        self.assertEqual(entry["source_url"], "https://x.com/someone/status/99")
        self.assertEqual(entry["content"], POST["text"])
        self.clock.return_value += 1799
        self.assertIsNone(self.collect("someone"))
        self.clock.return_value += 1
        self.assertEqual(self.collect(), [])
        calls = self.conn.request.call_args_list
        self.assertEqual([urlsplit(c.args[1]).path for c in calls],
                         ["/2/users/by/username/someone", "/2/users/42/tweets", "/2/users/42/tweets"])
        self.assertEqual(parse_qs(urlsplit(calls[-1].args[1]).query)["since_id"], ["100"])
        for call in calls:
            self.assertNotIn("fixture", call.args[1])
            self.assertEqual(call.kwargs["headers"]["Authorization"], "Bearer fixture")
        self.connect.assert_called_with("api.x.com", timeout=12)

    def test_private_and_newly_private_accounts(self):
        private = dict(USER, protected=True)
        self.conn.getresponse.side_effect = [
            reply({"data": private}), reply({"data": USER}),
            reply({"data": [POST], "includes": {"users": [private]}}),
        ]
        for _ in range(2):
            with self.assertRaises(ValueError):
                self.collect()
            self.clock.return_value += 1800
        self.assertEqual(self.conn.request.call_count, 3)

    def test_redirect_is_not_followed_or_retried(self):
        self.conn.getresponse.return_value = reply({"detail": "fixture"}, 302)
        with self.assertRaisesRegex(ValueError, "^X API HTTP 302$"):
            self.collect()
        self.assertIsNone(self.collect())
        self.conn.request.assert_called_once()
        self.conn.close.assert_called_once()


if __name__ == "__main__":
    unittest.main()
