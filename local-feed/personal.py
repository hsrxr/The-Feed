"""Single-owner state, subscriptions and refresh dispatch for the private reader."""
import json
import os
import re
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone

from ingest import DEFAULT_KEYS, SOURCES, open_db, sync
from pr_sync import read_prs, sync_prs
import x_posts
from public_feed import validate_url

LOGIN = r"[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?"
SECTIONS = "tech open research blog finance market general nearby people".split()


def login(db):
    row = db.execute("SELECT value FROM prefs WHERE key='login'").fetchone()
    return (row[0] if row else os.getenv("FEED_GITHUB_USER", "")).strip().lower()


def sources(db):
    prefs = {r["id"]: r for r in db.execute("SELECT * FROM follows")}
    result = {}
    for key, (name, category, url, kind) in SOURCES.items():
        row = prefs.get(key)
        result[key] = dict(id=key, name=name, category=category, url=url, kind=kind,
                           custom=False, enabled=bool(row["enabled"]) if row else key in DEFAULT_KEYS,
                           note=row["note"] if row else "")
    for key, row in prefs.items():
        if key.startswith("user-"):
            result[key] = dict(row, enabled=bool(row["enabled"]), custom=True)
    return result


def visible_cards(db, subs):
    enabled = {k for k, s in subs.items() if s["enabled"]}
    if not enabled:
        return []
    args = ",".join("?" * len(enabled))
    rows = db.execute(f"""
        WITH eligible AS (
            SELECT c.*, m.source_id, m.first_seen,
                group_concat(m.source_id) OVER(PARTITION BY c.source_url) AS memberships,
                row_number() OVER(PARTITION BY c.source_url ORDER BY m.source_id) AS duplicate
            FROM cards c LEFT JOIN membership m USING(source_url)
            WHERE m.source_id IN ({args}) OR m.source_id IS NULL
        ), ranked AS (
            SELECT *, row_number() OVER(PARTITION BY source_id ORDER BY
                coalesce(nullif(published_at,''),first_seen) DESC, source_url) AS position
            FROM eligible WHERE duplicate=1
        )
        SELECT source_url,highlight,content,published_at,source_name,category,source_id,memberships
        FROM ranked WHERE category<>'blog' OR position<=24
        ORDER BY position,published_at DESC,source_url LIMIT 500""", tuple(enabled))
    result = []
    for row in rows:
        item = dict(row)
        memberships = item.pop("memberships") or ""
        if "," in memberships:
            item["source_ids"] = memberships.split(",")
        src = subs.get(item["source_id"])
        if src:
            item.update(source_name=src["name"], category=src["category"])
        result.append(item)
    return result


def archive_page(path, params):
    """Search a single enabled subscription. Page the index before returning text."""
    key = params.get("id", "")
    with open_db(path) as db:
        db.execute("BEGIN")
        sub = sources(db).get(key)
        if not sub or not sub["enabled"] or sub["category"] != "blog" or "read" in params:
            return None
        db.create_function("casefold", 1, str.casefold)
        join = " FROM membership m JOIN cards c USING(source_url) WHERE m.source_id=?"
        year_expr = "coalesce(nullif(substr(c.published_at,1,4),''),'none')"
        years = dict(db.execute("SELECT " + year_expr + ", count(*)" + join + " GROUP BY 1", (key,)))
        n = sum(years.values())
        args = [key]
        if params.get("year"):
            join += " AND " + year_expr + "=?"
            args.append(params["year"])
        if params.get("q"):
            join += " AND instr(casefold(c.highlight),?)"
            args.append(params["q"].strip()[:120].casefold())
        total = db.execute("SELECT count(*)" + join, args).fetchone()[0]
        pages = max(1, (total + 29) // 30)
        try:
            page = max(1, min(pages, int(params.get("page", "1"))))
        except ValueError:
            page = 1
        direction = "ASC" if params.get("order") == "old" else "DESC"
        order = f" ORDER BY coalesce(nullif(c.published_at,''),m.first_seen) {direction}, c.source_url {direction}"
        rows = db.execute("SELECT c.*" + join + order + " LIMIT 30 OFFSET ?", [*args, (page-1)*30])
        cards = [dict(r, source_id=key, source_name=sub["name"], category="blog") for r in rows]
        return dict(id=key, count=n, years=years, kinds={"文章": n}, total=total,
                    pages=pages, page=page, cards=cards)


def payload(path):
    with open_db(path) as db:
        db.execute("BEGIN")
        user = login(db)
        subs = sources(db)
        archive_counts = dict(db.execute("SELECT source_id,count(*) FROM membership GROUP BY source_id"))
        for key, sub in subs.items():
            if sub["enabled"] and sub["category"] == "blog":
                sub["archive_count"] = archive_counts.get(key, 0)
        states = [dict(r) for r in db.execute("SELECT * FROM sync_state ORDER BY key")
                  if subs.get(r["key"], {}).get("enabled")]
        tasks = [dict(r, done=bool(r["done"])) for r in db.execute(
            "SELECT * FROM tasks ORDER BY done,day,rowid")]
        pr_state = db.execute("SELECT value FROM prefs WHERE key=?", ("pr:" + user,)).fetchone()
        return dict(cards=visible_cards(db, subs), tasks=tasks, sources=states,
                    subscriptions=list(subs.values()), github_user=user, x_ready=x_posts.enabled(),
                    prs=read_prs(db, user) if user else [], pr_status=json.loads(pr_state[0]) if pr_state else {},
                    generated_at=max((r["fetched_at"] for r in states if not r["error"]), default=None))


def address(kind, raw):
    if kind == "x":
        handle = re.sub(r"^https://(?:www\.)?(?:x|twitter)\.com/", "", raw, flags=re.I).rstrip("/").removeprefix("@")
        if not re.fullmatch(r"[a-zA-Z0-9_]{1,15}", handle):
            raise ValueError("请填写 X 用户名或个人主页地址")
        return "https://x.com/" + handle.lower()
    if kind == "xml":
        validate_url(raw)
        return raw
    label = re.sub(r"^https://github\.com/", "", raw.strip().rstrip("/"), flags=re.I)
    if kind in ("repo", "issues"):
        label = label.removesuffix(".git")
        if not re.fullmatch(LOGIN + r"/[a-zA-Z0-9_.-]{1,100}", label) or label.split("/")[1] in (".", ".."):
            raise ValueError("请填写 owner/repo")
        if kind == "repo":
            return f"https://github.com/{label}/releases.atom"
        return f"https://api.github.com/repos/{label}/issues?state=open&sort=created&direction=desc&per_page=30"
    if not re.fullmatch(LOGIN, label):
        raise ValueError("请填写 GitHub 用户或组织名")
    if kind == "person":
        return f"https://github.com/{label}.atom"
    if kind == "org":
        return f"https://api.github.com/orgs/{label}/repos?sort=updated&per_page=12"
    raise ValueError("未知的订阅类型")


def mutate(path, obj):
    if not isinstance(obj, dict):
        raise ValueError("请提交 JSON 对象")

    def field(name, limit, default=""):
        value = obj.get(name, default)
        if not isinstance(value, str) or len(value) > limit or "\x00" in value:
            raise ValueError("字段类型或长度不正确")
        return value.strip()

    def flag(name):
        value = obj.get(name, False)
        if not isinstance(value, bool):
            raise ValueError("状态无效")
        return value

    action, key = field("action", 32), field("id", 80)
    with open_db(path) as db:
        db.execute("BEGIN IMMEDIATE")
        if action == "task":
            day = field("day", 10) or datetime.now(timezone(timedelta(hours=8))).date().isoformat()
            if date.fromisoformat(day).isoformat() != day or not field("title", 240):
                raise ValueError("请填写标题与日期")
            values = (field("title", 240), field("project", 100), day, flag("done"))
            if key:
                if not db.execute("UPDATE tasks SET title=?,project=?,day=?,done=? WHERE id=?",
                                  (*values, key)).rowcount:
                    raise ValueError("计划已被删除")
            else:
                db.execute("INSERT INTO tasks VALUES (?,?,?,?,?)", (uuid.uuid4().hex, *values))
        elif action == "delete_task":
            db.execute("DELETE FROM tasks WHERE id=?", (key,))
        elif action == "github":
            user = field("login", 39).lower()
            if user and not re.fullmatch(LOGIN, user):
                raise ValueError("GitHub 用户名无效")
            db.execute("INSERT OR REPLACE INTO prefs VALUES ('login',?)", (user,))
            return "@pr" if user else None
        elif action == "refresh":
            return "*"
        elif action == "subscribe":
            kind, category = field("kind", 12), field("category", 16, "blog")
            raw, name = field("url", 1024), field("name", 80)
            if not name or category not in SECTIONS:
                raise ValueError("需要显示名称和有效栏目")
            url = address(kind, raw)
            subs = sources(db)
            def unique_id(value):
                if value.startswith(("https://github.com/", "https://api.github.com/")):
                    return value.casefold()
                return value
            if any(unique_id(s["url"]) == unique_id(url) for s in subs.values()):
                raise ValueError("此来源已在目录中，请直接开启")
            if sum(s["custom"] for s in subs.values()) >= 100:
                raise ValueError("自定义来源已满")
            key = "user-" + uuid.uuid4().hex
            db.execute("INSERT INTO follows VALUES (?,?,?,?,?,1,?)",
                       (key, name, category, url, kind, field("note", 160)))
            return key
        elif action == "toggle" and key in sources(db):
            prior = sources(db)[key]
            enabled = flag("enabled")
            db.execute("""INSERT INTO follows (id,enabled,note) VALUES (?,?,?)
                          ON CONFLICT(id) DO UPDATE SET enabled=excluded.enabled,note=excluded.note""",
                       (key, enabled, field("note", 160, prior["note"])))
            if enabled and not prior["enabled"]:
                return key
        elif action == "unsubscribe" and key.startswith("user-"):
            db.execute("DELETE FROM follows WHERE id=?", (key,))
            db.execute("DELETE FROM sync_state WHERE key=?", (key,))
            db.execute("""DELETE FROM cards WHERE source_url IN
                       (SELECT source_url FROM membership WHERE source_id=?)
                       AND source_url NOT IN (SELECT source_url FROM membership WHERE source_id<>?)""",
                       (key, key))
            db.execute("DELETE FROM membership WHERE source_id=?", (key,))
        else:
            raise ValueError("未知操作或来源")


def update(path, keys=None, include_pr=True):
    with open_db(path) as db:
        user = login(db)
        if keys is None:
            keys = [k for k, s in sources(db).items() if s["enabled"]]
    if not include_pr or not user:
        return sync(path, keys)
    # The anonymous GitHub API can be slow. Make articles available during backfill.
    with ThreadPoolExecutor(max_workers=1) as pool:
        job = pool.submit(sync_prs, path, user)
        result = sync(path, keys)
        status = job.result()
        with open_db(path) as db:
            db.execute("INSERT OR REPLACE INTO prefs VALUES (?,?)", ("pr:" + user, json.dumps(status)))
        result["@pr"] = status
    return result


class Refresh:
    """One worker per server. Coalesce requests and retain changes during a pull."""
    def __init__(self, path, keys=None):
        self.path = path
        self.keys = keys
        self.lock = threading.Lock()
        self.pending = set()
        self.running = False

    def request(self, target="*"):
        if target:
            with self.lock:
                self.pending.add(target)
                if not self.running:
                    self.running = True
                    threading.Thread(target=self._work, daemon=True).start()

    def _work(self):
        while True:
            with self.lock:
                if not self.pending:
                    self.running = False
                    return
                pending, self.pending = self.pending, set()
            try:
                if "*" in pending:
                    update(self.path, self.keys)
                else:
                    update(self.path, sorted(pending - {"@pr"}), "@pr" in pending)
            except Exception as exc:
                print("Refresh failed:", type(exc).__name__, flush=True)
