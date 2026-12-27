"""Read public feeds and update the local SQLite archive."""

import contextlib
import json
import os
import re
import sqlite3
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener, urlopen

from catalog import CATALOG, DEFAULTS, fetch_extra
from public_feed import public_xml
from xml.etree import ElementTree as ET

SOURCES = {
    "openai": ("OpenAI News", "tech", "https://openai.com/news/rss.xml", "xml"),
    "claude": ("Claude Blog", "tech", "https://claude.com/blog/rss.xml", "xml"),
    "omni": (
        "vLLM-Omni Issues",
        "open",
        "https://api.github.com/repos/vllm-project/vllm-omni/issues?state=open&sort=created&direction=desc&per_page=30",
        "github",
    ),
    "omni-releases": (
        "vLLM-Omni Releases",
        "open",
        "https://github.com/vllm-project/vllm-omni/releases.atom",
        "xml",
    ),
}
DEFAULT_KEYS = set(SOURCES) | DEFAULTS
SOURCES.update(CATALOG)
CAP = 4_000_000


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None



def utcnow():
    return datetime.now(timezone.utc).isoformat()


class Text(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.skip += 1
        elif tag in ("p", "br", "li", "div"):
            self.parts.append(" ")

    def handle_endtag(self, tag):
        if tag in ("script", "style") and self.skip:
            self.skip -= 1
        elif tag in ("p", "li", "div"):
            self.parts.append(" ")

    def handle_data(self, s):
        if not self.skip:
            self.parts.append(s)


def plain(raw):
    p = Text()
    p.feed(str(raw or "")[:24000])
    p.close()
    return " ".join("".join(p.parts).split())[:900]


def safeurl(raw):
    try:
        u = urlsplit(raw.strip())
        if (
            u.scheme not in ("https", "http")
            or not u.hostname
            or u.username
            or u.password
        ):
            return ""
        q = sorted(
            (k, v)
            for k, v in parse_qsl(u.query)
            if not k.lower().startswith("utm_") and k not in ("fbclid", "gclid")
        )
        return urlunsplit((u.scheme, u.netloc.lower(), u.path or "/", urlencode(q), ""))
    except (ValueError, AttributeError):
        return ""


def date(raw):
    if re.fullmatch(r"\d{4}-\d\d-\d\d", raw or ""):
        raw += "T00:00:00+00:00"
    for parser in (datetime.fromisoformat, parsedate_to_datetime):
        try:
            value = parser(raw)
            if value.tzinfo is not None:
                return value.astimezone(timezone.utc).isoformat()
        except (TypeError, ValueError, OverflowError):
            pass
    return ""


def card(title, link, summary, stamp, source, category):
    link = safeurl(link)
    title = plain(title)
    if not title or not link:
        return None
    return dict(
        highlight=title,
        source_url=link,
        content=plain(summary) or "No excerpt provided; see the original source.",
        published_at=date(stamp),
        source_name=source,
        category=category,
    )


def parse(body, source, category):
    if b"\x00" in body or re.search(rb"<!\s*(DOCTYPE|ENTITY)", body, re.I):
        raise ValueError("Unsupported XML declaration")
    root = ET.fromstring(body)

    def tag(e):
        return e.tag.rsplit("}", 1)[-1]

    items = []
    for entry in root.iter():
        if tag(entry) not in ("item", "entry"):
            continue

        def val(*names):
            for name in names:
                for el in entry:
                    if tag(el) == name:
                        return "".join(el.itertext())
            return ""

        link = next(
            (
                el.attrib["href"]
                for el in entry
                if tag(el) == "link"
                and el.attrib.get("rel", "alternate") == "alternate"
                and "href" in el.attrib
            ),
            None,
        ) or val("link")
        item = card(
            val("title"),
            link,
            val("description", "summary", "content", "encoded"),
            val("pubDate", "published", "updated", "date"),
            source,
            category,
        )
        if item:
            items.append(item)
    return items


def pull(key, spec=None):
    source, category, url, kind = spec or SOURCES[key]
    if spec and kind == "xml":
        return parse(public_xml(url, CAP), source, category)
    if kind in ("person", "repo"):
        kind = "xml"
    if kind == "issues":
        kind = "github"
    if kind not in ("xml", "github", "org"):
        return fetch_extra(url, kind, source, category)
    req = Request(
        url,
        headers={
            "User-Agent": "The-Feed-local-reader/1.0",
            "Accept": "application/json"
            if kind in ("github", "org")
            else "application/rss+xml,application/atom+xml,application/xml",
        },
    )
    api = kind in ("github", "org") and url.startswith("https://api.github.com/")
    if api and os.environ.get("FEED_GITHUB_TOKEN"):
        req.add_header("Authorization", "Bearer " + os.environ["FEED_GITHUB_TOKEN"])
    opener = build_opener(NoRedirect).open if api else urlopen
    with opener(req, timeout=15) as res:
        body = res.read(CAP + 1)
        if len(body) > CAP:
            raise ValueError("Feed exceeds size limit")
    if kind == "xml":
        return parse(body, source, category)
    items = json.loads(body)
    if kind == "org":
        return [result for i in items if not i.get("private") and (result := card(
            i.get("full_name"), i.get("html_url", ""), i.get("description"),
            i.get("pushed_at"), source, category))]
    out = []
    for i in items:
        if "pull_request" in i:
            continue
        x = card(
            i.get("title"),
            i.get("html_url", ""),
            i.get("body"),
            i.get("created_at"),
            source,
            category,
        )
        if x:
            out.append(x)
    return out


@contextlib.contextmanager
def open_db(path):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with contextlib.closing(sqlite3.connect(path, timeout=10)) as db:
        db.row_factory = sqlite3.Row
        with db:
            db.executescript(
                "CREATE TABLE IF NOT EXISTS cards (source_url TEXT PRIMARY KEY, highlight TEXT NOT NULL, content TEXT NOT NULL, published_at TEXT NOT NULL, source_name TEXT NOT NULL, category TEXT NOT NULL); CREATE TABLE IF NOT EXISTS sync_state (key TEXT PRIMARY KEY, fetched_at TEXT NOT NULL, article_count INTEGER NOT NULL, error TEXT);"
            )
            db.executescript("""
                CREATE TABLE IF NOT EXISTS prefs (key TEXT PRIMARY KEY,value TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY,title TEXT NOT NULL,
                    project TEXT NOT NULL,day TEXT NOT NULL,done INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS follows (id TEXT PRIMARY KEY,name TEXT,
                    category TEXT,url TEXT,kind TEXT,enabled INTEGER NOT NULL,note TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS membership (source_id TEXT NOT NULL,
                    source_url TEXT NOT NULL,first_seen TEXT NOT NULL,PRIMARY KEY(source_id,source_url));
                CREATE INDEX IF NOT EXISTS member_url ON membership(source_url);
            """)
            if not db.execute("SELECT 1 FROM prefs WHERE key='migrated'").fetchone():
                for key, (name, *_) in SOURCES.items():
                    db.execute("""INSERT OR IGNORE INTO membership SELECT ?,source_url,published_at
                                  FROM cards WHERE source_name=?""", (key, name))
                db.execute("INSERT OR IGNORE INTO prefs VALUES ('migrated','1')")
                db.commit()
            yield db


def store(db, cards):
    db.executemany(
        "INSERT INTO cards VALUES (:source_url,:highlight,:content,:published_at,:source_name,:category) ON CONFLICT(source_url) DO UPDATE SET highlight=excluded.highlight, content=excluded.content, published_at=excluded.published_at, source_name=excluded.source_name, category=excluded.category",
        cards,
    )


def read_cards(db):
    return [
        dict(row)
        for row in db.execute(
            "SELECT * FROM cards ORDER BY published_at DESC, source_url LIMIT 500"
        )
    ]


def sync(path, keys):
    with open_db(path) as db:
        custom = {r["id"]: tuple(r)[1:] for r in db.execute(
            "SELECT id,name,category,url,kind FROM follows WHERE enabled=1 AND url IS NOT NULL")}
    keys = [k for k in dict.fromkeys(keys) if k in SOURCES or k in custom]
    if not keys:
        return {}

    def fetch(key):
        try:
            if key in custom and custom[key][3] == "x":
                import x_posts
                name, category, url, _ = custom[key]
                if not x_posts.enabled():
                    return key, None, None
                return key, x_posts.collect(path, url.rsplit("/", 1)[1], name, category), None
            cards = pull(key, custom[key]) if key in custom else pull(key)
            if not cards:
                raise ValueError("No valid entries received")
            # A reader can page through historical blog entries independently
            # of the bounded set returned by the daily feed.
            if (custom.get(key) or SOURCES[key])[1] == "blog":
                return key, cards, None
            return key, cards[:50 if key == "conviction" else 12], None
        except Exception as ex:
            message = f"{type(ex).__name__}: {str(ex)[:180]}"
            if key in custom:
                message = ("X 同步失败，请检查授权和接口额度" if custom[key][3] == "x"
                           else f"{type(ex).__name__} · 请检查公开订阅地址")
            return key, [], message

    out = {}
    with ThreadPoolExecutor(max_workers=min(len(keys), 6)) as pool:
        for future in as_completed([pool.submit(fetch, k) for k in keys]):
            key, cards, error = future.result()
            if cards is None:
                continue
            with open_db(path) as db:
                db.execute("BEGIN IMMEDIATE")
                if key in custom and not db.execute("SELECT 1 FROM follows WHERE id=?", (key,)).fetchone():
                    continue
                now = utcnow()
                if not error:
                    store(db, cards)
                    db.executemany("INSERT OR IGNORE INTO membership VALUES (?,?,?)",
                                   ((key, c["source_url"], now) for c in cards))
                db.execute("INSERT OR REPLACE INTO sync_state VALUES (?,?,?,?)",
                           (key, now, len(cards), error))
            out[key] = {"received": len(cards), "error": error}
    return out
