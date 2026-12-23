"""Read public feeds and update the local SQLite archive."""

import contextlib
import json
import os
import re
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from urllib.request import Request, urlopen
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
CAP = 4_000_000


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
    if re.search(rb"<!\s*(DOCTYPE|ENTITY)", body, re.I):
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


def pull(key):
    source, category, url, kind = SOURCES[key]
    req = Request(
        url,
        headers={
            "User-Agent": "The-Feed-local-reader/1.0",
            "Accept": "application/json"
            if kind == "github"
            else "application/rss+xml,application/atom+xml,application/xml",
        },
    )
    if kind == "github" and os.environ.get("FEED_GITHUB_TOKEN"):
        req.add_header("Authorization", "Bearer " + os.environ["FEED_GITHUB_TOKEN"])
    with urlopen(req, timeout=15) as res:
        body = res.read(CAP + 1)
        if len(body) > CAP:
            raise ValueError("Feed exceeds size limit")
    if kind == "xml":
        return parse(body, source, category)
    items = json.loads(body)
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
    def fetch(key):
        try:
            cards = pull(key)
            if not cards:
                raise ValueError("No valid entries received")
            return key, cards, None
        except Exception as ex:
            return key, [], f"{type(ex).__name__}: {str(ex)[:240]}"

    out = {}
    with ThreadPoolExecutor(max_workers=len(keys)) as pool:
        for key, cards, error in pool.map(fetch, keys):
            with open_db(path) as db:
                if not error:
                    store(db, cards)
                db.execute(
                    "INSERT OR REPLACE INTO sync_state VALUES (?,?,?,?)",
                    (key, utcnow(), len(cards), error),
                )
            out[key] = {"received": len(cards), "error": error}
    return out
