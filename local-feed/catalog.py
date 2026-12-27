"""Built-in public source directory. Never request a URL found in an item."""

import json
import re
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from html import unescape
from html.parser import HTMLParser
from urllib.parse import urlencode, urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

# key -> display name, section, public address, parser. Use stable keys for subscriptions.
CATALOG = {
    "gaocegege": ("高策 · 博客", "blog", "https://gaocegege.com/Blog/rss.xml", "gao"),
    "mloops": ("高策 · MLOops", "people", "https://www.xiaoyuzhoufm.com/podcast/63c7b470157167df95b7cd41", "index"),
    "conviction": ("Conviction · 创业公司", "market", "https://www.conviction.com/", "index"),
    "1point3acres": ("一亩三分地 · 海外求职", "people", "https://www.1point3acres.com/bbs/forum-28-1.html", "index"),
    "projects": ("GitHub · 新项目", "open", "https://api.github.com/search/repositories", "projects"),
    "v2ex-create": ("V2EX · 分享创造", "market", "https://www.v2ex.com/feed/create.json", "json-feed"),
    "v2ex-qna": ("V2EX · 问与答", "general", "https://www.v2ex.com/feed/qna.json", "json-feed"),
    "ask-hn": ("Ask HN", "general", "https://hn.algolia.com/api/v1/search_by_date?tags=ask_hn&numericFilters=points%3E%3D5&hitsPerPage=12", "hn"),
    "yc-internships": ("YC · 实习岗位", "people", "https://www.ycombinator.com/internships", "internships"),
    "hust-mse": ("华科 · 机械学院科研动态", "nearby", "https://mse.hust.edu.cn/kxyj/kydt.htm", "index"),
    "hust-oei": ("华科 · 光电信息大讲堂", "nearby", "https://oei.hust.edu.cn/gjjl/xsjl.htm", "index"),
    "superlinear-articles": ("超线性学院 · 公开文章", "blog", "https://knowledge.superlinear.academy/articles", "index"),
    "ai-music": ("AI Music Events · 创作者社区", "general", "https://aimusic.events/communities", "index"),
    "show-hn": ("Show HN", "market", "https://hnrss.org/show?points=5&count=10", "xml"),
    "linux-mm": ("Linux · 内存管理", "open", "https://lore.kernel.org/linux-mm/new.atom", "xml"),
    "hf-papers": ("Hugging Face · 每日论文", "research", "https://huggingface.co/api/daily_papers", "papers"),
    "robocolosseum": ("RoboColosseum · 数据集", "research", "https://huggingface.co/api/datasets?author=RoboColosseum", "datasets"),
    "hust-sse": ("华科 · 软件学院学术活动", "nearby", "https://sse.hust.edu.cn/index/xshd.htm", "index"),
    "hust-aia": ("华科 · 喻园 AIA 学术论坛", "nearby", "https://aia.hust.edu.cn/kxyj/yy_AIAxueslt.htm", "index"),
    "hust-phil": ("华科 · 哲学讲座", "nearby", "https://phil.hust.edu.cn/kxyj/xsjz.htm", "index"),
    "yage": ("鸭哥 · Computing Life", "blog", "https://yage.ai/feeds/rss.xml", "xml"),
    "lizheng": ("课代表立正 · 公开课件", "blog", "https://www.lizheng.ai/decks", "index"),
    "superlinear": ("超线性学院 · 成员项目", "market", "https://knowledge.superlinear.academy/projects", "index"),
    "felix": ("Felix Rieseberg", "blog", "https://felixrieseberg.com/rss/", "xml"),
    "simon": ("Simon Willison", "blog", "https://simonwillison.net/atom/everything/", "xml"),
    "no-priors": ("Sarah Guo · No Priors", "people", "https://feeds.megaphone.fm/nopriors", "podcast"),
    "junhan": ("孙俊涵 · 论文", "people", "https://davidsunok.github.io/", "index"),
    "tairan": ("何泰然 · 项目", "people", "https://tairanhe.com/", "index"),
    "sam-altman": ("Sam Altman", "blog", "https://blog.samaltman.com/posts.atom", "xml"),
    "metr": ("METR · 研究笔记", "research", "https://metr.org/notes/", "index"),
    "terminal-bench": ("Terminal-Bench · 评测更新", "research", "https://www.tbench.ai/news", "index"),
    "mats": ("MATS · 研究项目", "research", "https://www.matsprogram.org/research", "index"),
    "manifund": ("Manifund · 公开申请", "people", "https://manifund.org/", "index"),
    "claude-dev": ("Claude · 开发者博客", "tech", "https://claude.dev/rss.xml", "xml"),
    "openai-eng": ("OpenAI · Engineering", "tech", "https://openai.com/news/engineering/rss.xml", "xml"),
    "anthropic-eng": ("Anthropic · 工程", "tech", "https://www.anthropic.com/engineering", "index"),
    "anthropic-research": ("Anthropic · Research", "research", "https://www.anthropic.com/research", "index"),
    "deepmind": ("Google DeepMind", "research", "https://deepmind.google/blog/rss.xml", "xml"),
    "google-research": ("Google Research", "research", "https://research.google/blog/rss/", "xml"),
    "nvidia": ("NVIDIA · Technical Blog", "tech", "https://developer.nvidia.com/blog/feed/", "xml"),
    "hf-blog": ("Hugging Face · Blog", "tech", "https://huggingface.co/blog/feed.xml", "xml"),
    "modal": ("Modal · Blog", "tech", "https://modal.com/blog/atom.xml", "xml"),
    "together": ("Together AI · Blog", "tech", "https://www.together.ai/blog/rss.xml", "xml"),
    "anthropic-institute": ("Anthropic · Institute", "research", "https://www.anthropic.com/institute", "index"),
    "cloudflare": ("Cloudflare · 事故复盘", "tech", "https://blog.cloudflare.com/tag/post-mortem/rss", "xml"),
    "flashinfer": ("FlashInfer · 技术文章", "tech", "https://flashinfer.ai/feed.xml", "xml"),
    "vllm-blog": ("vLLM · 技术文章", "tech", "https://vllm.ai/blog", "index"),
    "baseten": ("Baseten · 技术文章", "tech", "https://www.baseten.co/blog/", "index"),
    "sunday": ("Sunday · 机器人", "tech", "https://www.sunday.ai/blog", "index"),
    "pi": ("Physical Intelligence", "research", "https://www.pi.website/blog", "index"),
    "roboparty": ("RoboParty Lab · 研究", "research", "https://lab.roboparty.com/zh", "index"),
    "roboparty-jobs": ("RoboParty Lab · 招募", "people", "https://lab.roboparty.com/zh/join-us", "index"),
    "openbci": ("OpenBCI · 创客社区", "general", "https://openbci.com/community/feed/", "xml"),
    "owid": ("Our World in Data", "general", "https://ourworldindata.org/atom.xml", "xml"),
    "aqr": ("AQR · 因子数据", "finance", "https://www.aqr.com/Insights/Datasets", "index"),
}
for _subject in ("RO", "CV", "LG", "DC", "AI"):
    CATALOG["arxiv-" + _subject.lower()] = (
        f"arXiv · cs.{_subject}", "research", f"https://rss.arxiv.org/rss/cs.{_subject}", "arxiv"
    )

for _key, _repo in {
    "vllm": "vllm-project/vllm",
    "sglang": "sgl-project/sglang",
    "dynamo": "ai-dynamo/dynamo",
    "flashinfer-issues": "flashinfer-ai/flashinfer",
    "openpi": "Physical-Intelligence/openpi",
    "lerobot": "huggingface/lerobot",
    "unitree": "unitreerobotics/unitree_rl_lab",
    "sadl": "zju3dv/SADL",
    "stable-worldmodel": "galilai-group/stable-worldmodel",
    "vjepa2": "facebookresearch/vjepa2",
    "openroad": "The-OpenROAD-Project/OpenROAD",
    "3fs": "deepseek-ai/3FS",
    "context-infra": "grapeot/context-infrastructure",
    "organicmaps": "organicmaps/organicmaps",
}.items():
    CATALOG[_key] = (
        _repo + " · Issues", "open",
        f"https://api.github.com/repos/{_repo}/issues?state=open&sort=created&direction=desc&per_page=30",
        "github",
    )

for _key, _repo, _branch in (
    ("gpu-mode", "gpu-mode/reference-kernels", "main"),
    ("modded-nanogpt", "KellerJordan/modded-nanogpt", "master"),
):
    CATALOG[_key] = (_repo + " · Commits", "open", f"https://github.com/{_repo}/commits/{_branch}.atom", "xml")

DEFAULTS = set("""
gaocegege mloops conviction 1point3acres projects v2ex-create v2ex-qna ask-hn show-hn
hf-papers arxiv-ro hust-sse hust-aia hust-phil yage no-priors metr claude-dev
anthropic-eng cloudflare vllm-blog baseten sunday roboparty openbci owid
sglang openpi dynamo gpu-mode yc-internships hust-mse
""".split())

# Positive path matches keep footers, login links, etc. out of each index.
_PATHS = {
    "gaocegege": r"/Blog/(?!featured/|categories/|tags/|page/|about/|archives/)[^/]+/.+",
    "mloops": r"/episode/[a-z0-9]+",
    "sunday": r"/blog/[^/]+/?",
    "pi": r"/blog/[^/]+/?",
    "vllm-blog": r"/blog/20\d\d-\d\d-\d\d-.+",
    "lizheng": r"/decks/[^/]+/?",
    "hust-sse": r"/info/1077/\d+\.htm",
    "hust-oei": r"/info/1069/\d+\.htm",
    "hust-mse": r"/info/1107/\d+\.htm",
    "superlinear-articles": r"/articles/[^/]+/?",
    "hust-aia": r"/info/\d+/\d+\.htm",
    "hust-phil": r"/info/\d+/\d+\.htm",
    "roboparty": r"/zh/projects/[^/]+/?",
    "roboparty-jobs": r"/zh/join-us/(?!apply)[^/]+/?",
    "metr": r"/notes/20\d\d-.+",
    "terminal-bench": r"/news/[^/]+/?",
    "mats": r"/research/[^/]+/?",
    "manifund": r"/projects/[^/]+/?",
    "anthropic-research": r"/(?:research|institute)/[a-z0-9-]+/?",
    "anthropic-eng": r"/(?:research|engineering)/[^/]+/?",
    "anthropic-institute": r"/(?:research|news|institute)/[^/]+/?",
    "aqr": r"/Insights/Datasets/[^/]+/?",
    "baseten": r"/blog/(?!tag/|category/|page/|author/)[^/]+/?",
    "superlinear": r"/c/share-your-projects/[^/]+/?",
    "junhan": r"/abs/\d{4}\.\d{4,5}(?:v\d+)?",
}

class _SameSiteRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        old, new = urlsplit(req.full_url), urlsplit(newurl)
        if (new.scheme != "https" or not new.hostname or new.port not in (443, None)
                or new.username is not None or new.password is not None
                or old.hostname.removeprefix("www.") != new.hostname.removeprefix("www.")):
            raise ValueError("Unexpected source redirect")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _read(url):
    from ingest import CAP

    request = Request(url, headers={"User-Agent": "The-Feed-local-reader/1.0"})
    with build_opener(_SameSiteRedirect()).open(request, timeout=14) as response:
        if url == CATALOG["manifund"][2]:
            # Project links precede several MB of serialized app state.
            return response.read(min(1_500_000, CAP))
        body = response.read(CAP + 1)
        if len(body) > CAP:
            raise ValueError("Feed exceeds size limit")
        return body


def _past_internship(title, now):
    # A winter can span the new year. Use conservative cutoffs and keep mixed cohorts.
    seasons = r"(spring|summer|fall|autumn|winter)"
    pairs = re.findall(r"\b" + seasons + r"\s+(20\d\d)\b", title.lower())
    pairs += [(s, y) for y, s in re.findall(r"\b(20\d\d)\s+" + seasons + r"\b", title.lower())]
    last_month = {"spring": 6, "summer": 9, "fall": 12, "autumn": 12, "winter": 15}
    return bool(pairs) and all(int(year) * 12 + last_month[season] < now.year * 12 + now.month
                               for season, year in pairs)


def _from_json(kind, data, source, category):
    from ingest import card

    if kind in ("json-feed", "projects"):
        data = data["items"]
    if kind == "hn":
        data = data["hits"]
    if not isinstance(data, list):
        raise ValueError("Expected an array of feed entries")
    for obj in data:
        if not isinstance(obj, dict):
            continue
        if kind == "hn":
            post = str(obj.get("objectID", ""))
            if post.isdigit():
                yield card(obj.get("title"), "https://news.ycombinator.com/item?id=" + post,
                           obj.get("story_text"), obj.get("created_at"), source, category)
        elif kind == "internships":
            path = obj.get("url", "")
            if obj.get("type") != "Internship" or not re.fullmatch(r"/companies/[\w-]+/jobs/[\w-]+", path):
                continue
            stale = _past_internship(obj.get("title") or "", datetime.now(timezone.utc))
            if stale and not re.search(r"\bnow\b", obj.get("title"), re.I):
                continue
            title = " · ".join(filter(None, [obj.get("companyName"), obj.get("title")]))
            details = ["所列季节已过，当前招募状态未核实" if stale else "",
                       obj.get("roleSpecificType"), obj.get("location") or "地点未知",
                       obj.get("visa") or "工作许可要求未知", obj.get("salaryRange"),
                       "截止时间未知，开放状态以公司页面为准。"]
            yield card(title, "https://www.ycombinator.com" + path, " · ".join(filter(None, details)),
                       "", source, category)
        elif kind == "json-feed":
            url = obj.get("url", "")
            if not isinstance(url, str) or not re.fullmatch(r"https://(?:www\.)?v2ex\.com/t/\d+", url):
                continue
            yield card(obj.get("title"), url, obj.get("content_text") or obj.get("content_html"),
                       obj.get("date_published") or obj.get("date_modified"), source, category)
        elif kind == "papers":
            paper = obj.get("paper") or {}
            if not isinstance(paper, dict) or not re.fullmatch(r"\d{4}\.\d{4,5}(?:v\d+)?", str(paper.get("id"))):
                continue
            yield card(paper.get("title") or obj.get("title"), "https://huggingface.co/papers/" + paper["id"],
                       paper.get("summary") or obj.get("summary"), obj.get("publishedAt") or paper.get("publishedAt"),
                       source, category)
        elif kind == "datasets":
            name = obj.get("id") or ""
            if re.fullmatch(r"RoboColosseum/[\w.-]+", name):
                yield card(name, "https://huggingface.co/datasets/" + name, obj.get("description") or name,
                           obj.get("lastModified") or obj.get("createdAt"), source, category)
        elif kind == "projects":
            name = obj.get("full_name") or ""
            if re.fullmatch(r"[\w-]+/[\w.-]+", name) and not obj.get("archived") and not obj.get("fork"):
                yield card(name, "https://github.com/" + name, obj.get("description") or obj.get("language"),
                           obj.get("created_at"), source, category)


class _Index(HTMLParser):
    """Read visible anchors, headings and adjacent dates, with no secondary page requests."""

    def __init__(self):
        super().__init__()
        self.links = []
        self.anchor = None
        self.heading = ""
        self.heading_parts = None
        self.before = ""
        self.skip = 0
        self.in_li = False
        self.seen_in_li = False

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "svg"):
            self.skip += 1
        if self.skip:
            return
        if tag in ("h1", "h2", "h3", "h4"):
            self.heading_parts = []
        if tag == "li":
            self.in_li = True
            self.seen_in_li = False
            self.before = ""
        if tag == "a":
            self.anchor = dict(attrs)
            if self.in_li and self.seen_in_li:
                self.anchor["_later"] = True
            self.text = []

    def handle_data(self, s):
        if self.skip:
            return
        if self.heading_parts is not None:
            self.heading_parts.append(s)
        if self.anchor is not None:
            self.text.append(s)
        elif s.strip():
            self.before = (self.before + " " + s.strip())[-160:]
            if self.in_li and self.seen_in_li and self.links:
                self.links[-1][0]["_following"] = self.before

    def handle_endtag(self, tag):
        if tag in ("script", "style", "svg"):
            self.skip = max(0, self.skip - 1)
        if self.skip:
            return
        if tag == "li":
            self.in_li = False
        if tag in ("h1", "h2", "h3", "h4") and self.heading_parts is not None:
            self.heading = " ".join(" ".join(self.heading_parts).split())
            self.heading_parts = None
        if tag == "a" and self.anchor is not None:
            title = " ".join(" ".join(self.text).split()) or self.anchor.get("title") or ""
            self.links.append((self.anchor, title, self.heading, " ".join(self.before.split())))
            if title:
                self.before = ""
                self.seen_in_li = True
            self.anchor = None


def _stamp(text):
    """Day precision in the source calendar. Missing dates stay missing."""
    iso = re.search(r"\b(20\d\d)[-/](\d\d)[-/](\d\d)\b", text)
    if iso:
        try:
            return datetime(*map(int, iso.groups()), tzinfo=timezone.utc).isoformat()
        except ValueError:
            return ""
    english = re.search(r"\b([A-Za-z]{3})[a-z]* (\d{1,2}),? (20\d\d)\b", text)
    if english:
        try:
            parsed = datetime.strptime(" ".join(english.groups()), "%b %d %Y")
            return parsed.replace(tzinfo=timezone.utc).isoformat()
        except ValueError:
            pass
    return ""


def _matches(key, parsed, host, heading):
    target = parsed.hostname.removeprefix("www.")
    if key == "conviction":
        if target == "conviction.com":
            return parsed.path.startswith("/launches/")
        return (heading.lower() == "portfolio" and parsed.path in ("", "/")
                and target not in {"linkedin.com", "x.com", "twitter.com", "github.com"})
    if key == "tairan":
        return target.endswith(".github.io") or target == "arxiv.org" and parsed.path.startswith("/abs/")
    if key == "anthropic-institute" and target == "institute.anthropic.com":
        return len(parsed.path) > 1
    expected = {"superlinear": "superlinear.academy", "junhan": "arxiv.org"}.get(key, host)
    return expected == target and re.fullmatch(_PATHS[key], parsed.path)


def _index(key, url, body, source, category):
    from ingest import card, safeurl

    index = _Index()
    encoding = "gb18030" if re.search(rb"charset=['\"]?gb", body[:8192], re.I) else "utf-8"
    text = body.decode(encoding, errors="replace")
    index.feed(text)
    index.close()
    host = urlsplit(url).hostname.removeprefix("www.")
    for attrs, title, heading, before in index.links:
        href = attrs.get("href")
        if not href or not title or title.isdigit() or href.startswith("#"):
            continue
        try:
            link = safeurl(urljoin(url, href))
            parsed = urlsplit(link)
        except ValueError:
            continue
        if not parsed.hostname or parsed.scheme != "https":
            continue
        if key == "ai-music":
            if title.startswith("Visit community") and heading and parsed.hostname != host:
                yield card(heading, link, before.removeprefix(heading).strip(), "", source, category)
            continue
        if key == "1point3acres":
            if parsed.hostname.removeprefix("www.") != host or "隐藏置顶" in before:
                continue
            thread = re.fullmatch(r"/bbs/thread-(\d+)-1-1\.html", parsed.path)
            if not thread or len(title) < 5 or re.search(r"^\d{4}-\d|昨天|小时前|分钟前", title):
                continue
            link = f"https://www.1point3acres.com/bbs/thread-{thread.group(1)}-1-1.html"
            yield card(title, link, "公开版面标题 · 求职（非面经），正文和回复以原帖权限为准。",
                       "", source, category)
            continue
        if not _matches(key, parsed, host, heading):
            continue
        if key.startswith("hust-") and attrs.get("title"):
            title = attrs["title"]
        if key == "gaocegege":
            year = re.search(r"20\d\d", heading)
            if year:
                before = year.group() + "-" + before[-5:]
        if key == "hust-aia" and not re.search("论坛|讲座|报告|学术|沙龙", title):
            continue
        if key == "hust-mse" and re.search("会议|大会召开|战略合作|获奖|斩获|签约|颁奖", title):
            continue
        if key == "hust-phil" and not re.search("茶座|讲座|论坛|主讲", title):
            continue
        if title in {"了解更多", "Read article", "Read more", "看网页版 →"}:
            if not heading or heading in {"Blog", "Research", "Posts"}:
                continue
            title = heading
        if key in ("junhan", "tairan") and (len(title) < 12 or title.startswith("Paper ↗")):
            continue
        if key == "conviction":
            if attrs.get("_later"):
                continue  # Portfolio entries also link to founders' personal sites.
            summary = ("Conviction 公开发布" if parsed.path.startswith("/launches/")
                       else "Conviction 投资组合 · 公司官网，收录顺序不代表投资时间。")
            stamp = ""
        else:
            summary = title if len(title) > 100 else "来自" + source + "的公开目录，仅收录标题。"
            stamp = _stamp(parsed.path) if key in ("vllm-blog", "metr") else ""
            if key in ("gaocegege", "anthropic-eng", "anthropic-research", "anthropic-institute", "aqr", "superlinear-articles"):
                stamp = stamp or _stamp(before)
            if key in ("sunday", "pi", "vllm-blog", "terminal-bench", "baseten"):
                stamp = stamp or _stamp(title)
            if key in ("hust-aia", "hust-sse", "hust-oei"):
                date = re.search(r"(\d{1,2}) (20\d\d-\d\d)$", before)
                stamp = _stamp(f"{date[2]}-{int(date[1]):02}") if date else _stamp(before)
            if key in ("hust-phil", "hust-mse"):
                stamp = _stamp(attrs.get("_following", ""))
        if len(title) > 100:
            title = title[:99] + "…"
        yield card(title, link, summary, stamp, source, category)


def _entries(key, url, kind, source, category):
    from ingest import card, parse

    if kind == "gao":
        try:
            entries = parse(_read(url), source, category)
            if entries:
                return entries
        except (OSError, ValueError, SyntaxError):
            # Archive is the author's own alternate source if RSS is temporarily unavailable.
            pass
        url = "https://gaocegege.com/Blog/"
        kind = "index"
    if kind == "projects":
        since = (datetime.now(timezone.utc) - timedelta(days=14)).date()
        url += "?" + urlencode({"q": f"created:>{since} stars:>=20 archived:false fork:false",
                                "sort": "stars", "order": "desc", "per_page": 12})
    data = _read(url)
    if kind == "internships":
        page = re.search(r'\bdata-page="([^"]+)"', data.decode("utf-8"))
        if not page:
            raise ValueError("YC internships listing unavailable")
        jobs = json.loads(unescape(page[1]))["props"]["jobPostings"]
        return _from_json(kind, jobs, source, category)
    if kind == "index":
        return _index(key, url, data, source, category)
    if kind == "podcast":
        # No Priors supplies an audio enclosure instead of a page URL.
        text = data.decode("utf-8-sig")
        if re.search(r"<!\s*(DOCTYPE|ENTITY)", text, re.I):
            raise ValueError("Unsupported XML declaration")
        entries = []
        for item in ET.fromstring(text).findall(".//item"):
            enclosure = item.find("enclosure")
            link = item.findtext("link") or (enclosure.get("url") if enclosure is not None else "")
            entries.append(card(item.findtext("title"), link, item.findtext("description"),
                                (item.findtext("pubDate") or "").replace("-0000", "+0000"),
                                source, category))
        return entries
    if kind == "arxiv":
        entries = parse(data, source, category)
        # Keep some unrelated papers while giving relevant titles first pick.
        topic = re.compile(r"\b(world models?|VLA|JEPA|inference|robot\w*|KV cache|agent\w*|vision.language)\b", re.I)
        return sorted(entries, key=lambda item: not topic.search(item["highlight"]))
    return _from_json(kind, json.loads(data), source, category)


def fetch_extra(url, kind, source, category):
    """Return a bounded sample. Only configured addresses can ever be requested."""
    key = next((k for k, (_, _, address, parser) in CATALOG.items()
                if (address, parser) == (url, kind)), None)
    if not key or kind in {"xml", "github"}:
        raise ValueError("Unknown built-in source")
    entries = {}
    for item in _entries(key, url, kind, source, category):
        if item:
            old = entries.get(item["source_url"])
            if not old or (not old["published_at"] and item["published_at"]):
                entries[item["source_url"]] = item
    items = list(entries.values())
    if key in ("superlinear-articles", "anthropic-research", "anthropic-eng"):
        items.sort(key=lambda item: item["published_at"], reverse=True)
    if key == "1point3acres":
        relevant = re.compile(r"复盘|经验|经历|总结|分享|实习|startup|anthropic|openai|\bai\b", re.I)
        items.sort(key=lambda item: not relevant.search(item["highlight"]))
    return items if key == "conviction" or category == "blog" else items[:12]
