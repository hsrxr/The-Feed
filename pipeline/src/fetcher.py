"""
RSS / Atom 信息源抓取器
负责并发拉取所有 sources.yaml 中配置的源，并做时间窗口过滤。
"""
from __future__ import annotations

import logging
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any

import feedparser
from bs4 import BeautifulSoup
from dateutil import parser as date_parser

logger = logging.getLogger(__name__)


@dataclass
class RawArticle:
    """从源抓取到的单篇原始文章。"""
    source_id: str
    source_name: str
    category: str
    extract_mode: str  # insights | summary | news
    title: str
    url: str
    published_at: datetime
    content: str  # 已经剥离了 HTML 标签的纯文本
    raw_html: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "source_id": self.source_id,
            "source_name": self.source_name,
            "category": self.category,
            "title": self.title,
            "url": self.url,
            "published_at": self.published_at.isoformat(),
            "content_preview": self.content[:200],
        }


def _strip_html(html: str) -> str:
    """剥离 HTML，保留纯文本。"""
    if not html:
        return ""
    soup = BeautifulSoup(html, "html.parser")
    # 去掉脚本和样式
    for tag in soup(["script", "style"]):
        tag.decompose()
    text = soup.get_text(separator="\n", strip=True)
    return text


def _parse_date(entry: dict[str, Any]) -> datetime:
    """从 feed entry 中尽可能解析出发布时间。"""
    for key in ("published", "updated", "created"):
        value = entry.get(key)
        if value:
            try:
                dt = date_parser.parse(value)
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                return dt
            except (ValueError, TypeError):
                continue
    # 解析失败默认当前时间
    return datetime.now(timezone.utc)


def fetch_one(source: dict[str, Any], window_hours: int) -> list[RawArticle]:
    """抓取单个 RSS 源。支持源级别 fetch_window_hours 覆盖全局设置。"""
    sid = source["id"]
    url = source["url"]
    # 每个源可以独立设置时间窗口，未设置时使用全局默认值
    window_hours = source.get("fetch_window_hours", window_hours)
    fetch_mode = source.get("fetch_mode", "window")  # window | full
    logger.info(f"[fetch] {sid} <- {url} (mode={fetch_mode}, window={window_hours}h if applicable)")

    try:
        # feedparser 自带 SSL 与 redirect 处理，足够稳健
        feed = feedparser.parse(url, request_headers={
            "User-Agent": "PersonalFeed/1.0 (+https://github.com/personal-feed)"
        })
    except Exception as exc:
        logger.warning(f"[fetch] {sid} 失败：{exc}")
        return []

    if feed.bozo and not feed.entries:
        logger.warning(f"[fetch] {sid} feed 解析异常：{feed.get('bozo_exception')}")
        return []

    # full 模式不按时间窗口过滤（抓取 RSS 源中所有条目）
    cutoff = datetime.now(timezone.utc) - timedelta(hours=window_hours) if fetch_mode != "full" else datetime.min.replace(tzinfo=timezone.utc)
    max_items = source.get("max_items", 20)
    articles: list[RawArticle] = []

    for entry in feed.entries[:max_items]:
        published_at = _parse_date(entry)
        if published_at < cutoff:
            continue

        # 优先使用 content，其次是 summary
        content_html = ""
        if entry.get("content"):
            content_html = entry["content"][0].get("value", "")
        elif entry.get("summary"):
            content_html = entry["summary"]

        content_text = _strip_html(content_html)
        if not content_text:
            continue

        articles.append(RawArticle(
            source_id=sid,
            source_name=source["name"],
            category=source.get("category", "general"),
            extract_mode=source.get("extract_mode", "summary"),
            title=entry.get("title", "(无标题)"),
            url=entry.get("link", ""),
            published_at=published_at,
            content=content_text,
            raw_html=content_html,
        ))

    logger.info(f"[fetch] {sid} 命中 {len(articles)} 篇 (窗口内)")
    return articles


def fetch_all(sources: list[dict[str, Any]], window_hours: int = 48,
              max_workers: int = 8) -> list[RawArticle]:
    """并发抓取全部源。"""
    results: list[RawArticle] = []
    with ThreadPoolExecutor(max_workers=max_workers) as pool:
        future_map = {pool.submit(fetch_one, src, window_hours): src for src in sources}
        for future in as_completed(future_map):
            src = future_map[future]
            try:
                items = future.result()
                results.extend(items)
            except Exception as exc:
                logger.error(f"[fetch] {src.get('id')} 抛出异常：{exc}")

            # 简单礼貌性间隔，避免触发同源限流
            time.sleep(0.1)

    # 按发布时间倒序
    results.sort(key=lambda a: a.published_at, reverse=True)
    return results
