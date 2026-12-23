"""Read-only personal inbox for public GitHub pull requests."""

import json
import os
import re
import time
from http.client import HTTPException
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from ingest import open_db, utcnow


def _login(login):
    if login is None:
        login = os.getenv("FEED_GITHUB_USER", "")
    return login.strip().lower()


def _schema(db):
    db.execute(
        """CREATE TABLE IF NOT EXISTS personal_prs (
           login TEXT NOT NULL, url TEXT NOT NULL, updated TEXT NOT NULL,
           fetched INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(login,url))"""
    )


def read_prs(db, login=None):
    """Read cached snapshots without doing network I/O."""
    _schema(db)
    rows = db.execute(
        "SELECT data FROM personal_prs WHERE login=? ORDER BY updated DESC,url LIMIT 40",
        (_login(login),),
    )
    return [json.loads(row[0]) for row in rows]


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class _Budget(Exception):
    pass


_REMOTE_ERRORS = (OSError, HTTPException, ValueError, TypeError, KeyError, AttributeError, _Budget)


class _GitHub:
    """Never forward credentials to a redirected URL or a URL from a payload."""

    def __init__(self, path):
        self.token = os.getenv("FEED_GITHUB_TOKEN", "").strip()
        self.opener = build_opener(_NoRedirect())
        self.path = path
        self.exhausted = False
        self.calls = 0
        self.deadline = time.monotonic() + 90

    def _reserve(self):
        if self.exhausted or time.monotonic() >= self.deadline or self.calls >= 96:
            raise _Budget
        self.calls += 1
        if self.token:
            return
        # Other subscriptions also use GitHub. Allocate only part of the 60/h
        # anonymous allowance here, even if a user repeatedly presses refresh.
        with open_db(self.path) as db:
            db.execute("CREATE TABLE IF NOT EXISTS pr_requests (ts INTEGER NOT NULL)")
            now = int(time.time())
            db.execute("DELETE FROM pr_requests WHERE ts <= ?", (now - 3600,))
            if db.execute("SELECT COUNT(*) FROM pr_requests").fetchone()[0] >= 36:
                raise _Budget
            db.execute("INSERT INTO pr_requests VALUES (?)", (now,))

    def get(self, route, **params):
        self._reserve()
        url = "https://api.github.com" + route
        if params:
            url += "?" + urlencode(params)
        req = Request(url, headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": "The-Feed-PR-Inbox/1.0",
        })
        if self.token:
            req.add_unredirected_header("Authorization", "Bearer " + self.token)
        with self.opener.open(req, timeout=10) as response:
            remaining = response.headers.get("X-RateLimit-Remaining", "1000")
            if int(remaining) < 4:
                self.exhausted = True
            raw = response.read(4_000_001)
            if len(raw) > 4_000_000:
                raise ValueError("Oversized GitHub response")
            return json.loads(raw), response.headers.get("Link", "")

    def latest(self, route):
        """Comment/review lists are oldest first. Use the last page for busy PRs."""
        rows, links = self.get(route, per_page=100)
        if not isinstance(rows, list):
            raise ValueError("Missing comment list")
        last = re.search(r'[?&]page=(\d+)[^>]*>;\s*rel="last"', links)
        if last and int(last[1]) > 1:
            # Rebuild the request on the trusted origin, using only the page number.
            page = int(last[1])
            rows, _ = self.get(route, per_page=100, page=page)
            if len(rows) < 30:
                prev, _ = self.get(route, per_page=100, page=page - 1)
                rows = prev + rows
        return rows[-30:]


def _link(value, fallback):
    try:
        part = urlsplit(value or "")
        if part.scheme == "https" and part.hostname and not part.username and not part.password:
            return value
    except ValueError:
        pass
    return fallback


def _event(item, kind, url):
    user = item.get("user") or {}
    name = user.get("login") or "ghost"
    stamp = item.get("submitted_at") or item.get("created_at")
    state = item.get("state", "")
    return {
        "kind": kind, "author": name, "state": state,
        "bot": user.get("type") == "Bot" or name.lower().endswith(("[bot]", "-bot")),
        "body": (item.get("body") or state or "")[:3200],
        "created_at": stamp, "url": _link(item.get("html_url"), url),
    }


def _discussion(api, base, number, sha, url):
    events = []
    decisions = {}
    commented = False
    for kind, route in [
        ("comment", f"{base}/issues/{number}/comments"),
        ("inline", f"{base}/pulls/{number}/comments"),
        ("review", f"{base}/pulls/{number}/reviews"),
    ]:
        for row in api.latest(route):
            event = _event(row, kind, url)
            if not event["created_at"] or row.get("state") == "PENDING":
                continue
            events.append(event)
            if kind != "review" or row.get("commit_id") != sha or event["bot"]:
                continue
            state = event["state"].lower()
            if state in ("changes_requested", "approved"):
                decisions[event["author"]] = state
            elif state == "commented":
                commented = True
    events.sort(key=lambda e: e["created_at"], reverse=True)
    # A summary of observed reviews at this head, never a merge permission.
    if "changes_requested" in decisions.values():
        review = "changes_requested"
    elif "approved" in decisions.values():
        review = "approved"
    else:
        review = "commented" if commented else ""
    return events[:30], review


def _checks(api, base, sha, url):
    commit = f"{base}/commits/{sha}"
    runs, _ = api.get(commit + "/check-runs", filter="latest", per_page=100)
    combined, _ = api.get(commit + "/status", per_page=100)
    if combined.get("sha", sha) != sha:
        raise ValueError("Unexpected status commit")
    rows = [run for run in runs["check_runs"] if run["head_sha"] == sha]
    # Workflows awaiting approval may not yet have individual check runs.
    if not rows:
        try:
            jobs, _ = api.get(base + "/actions/runs", head_sha=sha, per_page=100)
            rows = [run for run in jobs["workflow_runs"] if run["head_sha"] == sha]
        except HTTPError as exc:
            if exc.code not in (403, 404):
                raise
    checks = {}
    for entry in rows + combined["statuses"]:
        name = entry.get("name") or entry.get("context")
        status = entry.get("conclusion") or entry.get("status") or entry.get("state")
        if name and status:
            checks.setdefault(name, {
                "name": name, "status": status,
                "url": _link(entry.get("html_url") or entry.get("target_url"), url),
            })
    return list(checks.values())


def _refresh(api, item, prior):
    url = item["html_url"]
    repo = url.split("/")[3:5]
    base = "/repos/" + "/".join(repo)
    number = item["number"]
    detail, _ = api.get(f"{base}/pulls/{number}")
    if (detail["base"]["repo"]["private"] or detail["html_url"] != url
            or detail["user"]["login"].lower() != item["user"]["login"].lower()):
        raise ValueError("Invalid PR metadata")
    sha = detail["head"]["sha"]
    if not re.fullmatch("[0-9a-f]{40,64}", sha):
        raise ValueError("Invalid head")
    if prior and prior["head_sha"] == sha and prior["updated_at"] == detail["updated_at"]:
        events, review = prior["events"], prior["review"]
    else:
        events, review = _discussion(api, base, number, sha, url)
    return {
        "url": url, "repo": "/".join(repo), "number": number,
        "title": detail["title"], "state": "merged" if detail["merged"] else detail["state"],
        "updated_at": detail["updated_at"], "head_sha": sha,
        "events": events, "review": review, "checks": _checks(api, base, sha, url),
        "fetched_at": utcnow(),
    }


def _search(api, login):
    for state, count in (("open", 30), ("closed", 10)):
        result, _ = api.get(
            "/search/issues", q=f"is:pr is:public author:{login} is:{state}",
            per_page=count, sort="updated", order="desc",
        )
        if result.get("incomplete_results"):
            raise ValueError("Incomplete GitHub search")
        for item in result["items"]:
            if item["user"]["login"].lower() != login or "pull_request" not in item:
                continue
            match = re.fullmatch(
                r"https://github\.com/([\w.-]+)/([\w.-]+)/pull/([0-9]+)",
                item["html_url"], re.ASCII,
            )
            if (match and int(match[3]) == item["number"]
                    and all(s not in (".", "..") for s in match.groups()[:2])):
                yield item


def _message(exc):
    # Never put response bodies or request headers into sync_state.
    if isinstance(exc, _Budget):
        return "GitHub 同步额度有限，剩余详情将在后续更新"
    if isinstance(exc, HTTPError):
        return f"GitHub HTTP {exc.code}"
    return "GitHub PR 同步失败 (" + type(exc).__name__ + ")"


def sync_prs(path, login=None):
    """Refresh active requests and recent outcomes. Failed refreshes keep the last good card."""
    user = _login(login)
    result = {"error": "", "article_count": 0, "fetched_at": utcnow()}
    if not user:
        return result
    if not re.fullmatch("[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?", user):
        result["error"] = "GitHub 用户名格式有误"
        return result
    with open_db(path) as db:
        old = {pr["url"]: pr for pr in read_prs(db, user)}
    result["article_count"] = len(old)
    api = _GitHub(path)
    try:
        found = {item["html_url"]: item for item in _search(api, user)}
    except _REMOTE_ERRORS as exc:
        result["error"] = _message(exc)
        return result

    # Comments and head changes advance updated_at, but CI status may change
    # without a PR edit. Rotate unchanged open requests by last poll time.
    changed, waiting = [], []
    for url, item in found.items():
        pr = old.get(url)
        if not pr or pr["updated_at"] != item["updated_at"]:
            changed.append(item)
        elif item["state"] == "open":
            waiting.append(item)
    waiting.sort(key=lambda item: old[item["html_url"]]["fetched_at"])
    for item in changed + waiting:
        try:
            pr = _refresh(api, item, old.get(item["html_url"]))
        except _REMOTE_ERRORS as exc:
            result["error"] = _message(exc)
            if isinstance(exc, _Budget) or getattr(exc, "code", 0) in (401, 403, 429):
                break
            continue
        with open_db(path) as db:
            db.execute(
                """INSERT INTO personal_prs VALUES (?,?,?,?,?)
                   ON CONFLICT(login,url) DO UPDATE SET updated=excluded.updated,
                   fetched=excluded.fetched,data=excluded.data
                   WHERE excluded.updated >= personal_prs.updated""",
                (user, pr["url"], pr["updated_at"], int(time.time()), json.dumps(pr)),
            )
    with open_db(path) as db:
        result["article_count"] = len(read_prs(db, user))
    result["fetched_at"] = utcnow()
    return result
