"""Explicitly enabled X API v2 reader. At most one timeline page per 30 minutes."""
import http.client
import json
import os
import re
import time
from urllib.parse import urlencode


def enabled():
    return os.getenv("FEED_X_ENABLED") == "1" and bool(os.getenv("FEED_X_BEARER_TOKEN", "").strip())


def _get(path, params):
    # HTTPSConnection never follows redirects. No user-controlled hosts or token in URLs.
    token = os.environ["FEED_X_BEARER_TOKEN"].strip()
    if not token.isascii() or not token.isprintable() or " " in token:
        raise ValueError("X API 凭据格式有误")
    conn = http.client.HTTPSConnection("api.x.com", timeout=12)
    try:
        conn.request("GET", "/2/users/" + path + "?" + urlencode(params), headers={
            "Authorization": "Bearer " + token,
            "Accept": "application/json",
        })
        with conn.getresponse() as response:
            if response.status != 200:
                raise ValueError(f"X API HTTP {response.status}")
            raw = response.read(1_000_001)
        if len(raw) > 1_000_000:
            raise ValueError("X API 响应过大")
        data = json.loads(raw)
        if not isinstance(data, dict) or data.get("errors"):
            raise ValueError("X API 未返回完整数据")
        return data
    except (OSError, http.client.HTTPException, json.JSONDecodeError, UnicodeError):
        raise ValueError("X API 连接或解析失败") from None
    finally:
        conn.close()


def _public(user, handle):
    return (user.get("protected") is False and not user.get("withheld")
            and user.get("username", "").lower() == handle)


def collect(db_path, handle, source_name, category):
    from ingest import card, open_db

    if not enabled():
        raise ValueError("尚未开启 X API")
    if not re.fullmatch(r"[A-Za-z0-9_]{1,15}", handle):
        raise ValueError("无效的 X 用户名")
    handle = handle.lower()
    # Reserve before I/O, including failures. Manual and periodic pulls share this gate.
    with open_db(db_path) as db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("""CREATE TABLE IF NOT EXISTS x_poll (
                    handle TEXT PRIMARY KEY, polled REAL NOT NULL, uid TEXT, since_id TEXT)""")
        row = db.execute("SELECT * FROM x_poll WHERE handle=?", (handle,)).fetchone()
        now = time.time()
        if row and now - row["polled"] < 1800:
            return None
        db.execute("""INSERT INTO x_poll(handle,polled) VALUES (?,?)
                    ON CONFLICT(handle) DO UPDATE SET polled=excluded.polled""", (handle, now))
        uid = row and row["uid"]
        since = row and row["since_id"]
    fields = {"user.fields": "protected,username,withheld"}
    if not uid:
        user = _get("by/username/" + handle, fields).get("data") or {}
        uid = user.get("id", "")
        if not _public(user, handle) or not re.fullmatch(r"[0-9]{1,19}", uid):
            raise ValueError("仅支持公开的 X 账号")
        with open_db(db_path) as db:
            db.execute("UPDATE x_poll SET uid=? WHERE handle=?", (uid, handle))
    params = {**fields, "max_results": 12, "exclude": "replies,retweets",
              "post.fields": "created_at,withheld", "expansions": "author_id,referenced_posts"}
    if since:
        params["since_id"] = since
    page = _get(uid + "/tweets", params)
    if not page.get("data") and page.get("meta", {}).get("result_count") == 0:
        return []
    users = page.get("includes", {}).get("users", [])
    if not any(u.get("id") == uid and _public(u, handle) for u in users):
        raise ValueError("无法确认 X 账号仍公开")
    newest, cards = int(since or 0), []
    for post in page["data"][:12]:
        pid = post.get("id", "")
        if post.get("author_id") != uid or not re.fullmatch(r"[0-9]{1,19}", pid):
            continue
        newest = max(newest, int(pid))
        if (int(pid) <= int(since or 0) or post.get("withheld")
                or post.get("referenced_posts") or post.get("referenced_tweets")):
            continue
        text = post.get("text", "").strip()
        entry = card(text[:90], f"https://x.com/{handle}/status/{pid}", text,
                     post.get("created_at"), source_name, category)
        if entry:
            cards.append(entry)
    if newest:
        with open_db(db_path) as db:
            db.execute("UPDATE x_poll SET since_id=? WHERE handle=?", (str(newest), handle))
    return cards
