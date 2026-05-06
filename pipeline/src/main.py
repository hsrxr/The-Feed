"""
Personal Feed Pipeline 主入口。
- 读取 sources.yaml
- 抓取所有源
- 调用 LLM 生成卡片
- 与历史数据合并、去重
- 写入 client/public/data/feed_items.json (前端可直接读取)
"""
from __future__ import annotations

import json
import logging
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

import yaml

# 同目录导入
SRC_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SRC_DIR))

# 自动加载项目根目录的 .env 文件
_env_path = SRC_DIR.parent.parent / ".env"
if _env_path.exists():
    for _line in _env_path.read_text(encoding="utf-8").splitlines():
        _line = _line.strip()
        if _line and not _line.startswith("#") and "=" in _line:
            _key, _val = _line.split("=", 1)
            _key, _val = _key.strip(), _val.strip().strip("\"'")
            if _key and not os.getenv(_key):
                os.environ[_key] = _val

from fetcher import fetch_all  # noqa: E402
from llm_processor import process_articles  # noqa: E402

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logger = logging.getLogger(__name__)


PROJECT_ROOT = SRC_DIR.parent.parent  # personal-feed/
PIPELINE_ROOT = SRC_DIR.parent       # personal-feed/pipeline/
CONFIG_PATH = PIPELINE_ROOT / "config" / "sources.yaml"

# 输出到 client/public 下，前端构建时会被打包到静态站点根目录
OUTPUT_PATH = PROJECT_ROOT / "client" / "public" / "data" / "feed_items.json"
ARCHIVE_DIR = PROJECT_ROOT / "client" / "public" / "data" / "archive"

MAX_TOTAL_CARDS = 500  # 长期保留的卡片上限，避免 JSON 文件无限膨胀


def load_config() -> dict:
    with CONFIG_PATH.open("r", encoding="utf-8") as fp:
        return yaml.safe_load(fp)


def load_existing_cards() -> list[dict]:
    if not OUTPUT_PATH.exists():
        return []
    try:
        data = json.loads(OUTPUT_PATH.read_text(encoding="utf-8"))
        return data.get("cards", []) if isinstance(data, dict) else []
    except (json.JSONDecodeError, OSError):
        return []


def merge_and_dedupe(existing: list[dict], new_cards: list[dict]) -> list[dict]:
    """以 id 为主键去重，新卡片优先。"""
    seen: set[str] = set()
    merged: list[dict] = []
    for card in new_cards + existing:
        cid = card.get("id")
        if not cid or cid in seen:
            continue
        seen.add(cid)
        merged.append(card)
    # 按发布时间倒序，最近的在前
    merged.sort(key=lambda c: c.get("published_at", ""), reverse=True)
    return merged[:MAX_TOTAL_CARDS]


def write_output(cards: list[dict], stats: dict) -> None:
    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "version": 1,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "stats": stats,
        "cards": cards,
    }
    OUTPUT_PATH.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    logger.info(f"[output] 写入 {len(cards)} 张卡片 -> {OUTPUT_PATH}")


def _filter_known_articles(articles: list, existing_urls: set[str],
                           sources: list[dict]) -> list:
    """对 fetch_mode=full 的源，跳过 URL 已经存在卡片的文章（避免重复调用 LLM）。"""
    full_source_ids = {s["id"] for s in sources if s.get("fetch_mode") == "full"}
    filtered, skipped = [], 0
    for a in articles:
        if a.source_id in full_source_ids and a.url in existing_urls:
            skipped += 1
            continue
        filtered.append(a)
    if skipped:
        logger.info(f"[dedup] 跳过 {skipped} 篇已处理的文章（fetch_mode=full）")
    return filtered


def main() -> None:
    config = load_config()
    sources = config.get("sources", [])
    settings = config.get("settings", {})

    logger.info(f"加载 {len(sources)} 个信息源")

    # 1. 抓取
    articles = fetch_all(
        sources,
        window_hours=settings.get("fetch_window_hours", 48),
    )
    logger.info(f"窗口内总计 {len(articles)} 篇文章")

    # 2. 用已有卡片去重（fetch_mode=full 的源跳过已处理的文章）
    existing = load_existing_cards()
    existing_urls = {c.get("source_url", "") for c in existing if c.get("source_url")}
    articles = _filter_known_articles(articles, existing_urls, sources)

    # 3. LLM 卡片化
    new_cards = process_articles(
        articles,
        max_cards=settings.get("max_cards_per_run", 50),
        min_len=settings.get("min_card_length", 30),
        max_len=settings.get("max_card_length", 400),
    )
    logger.info(f"新生成 {len(new_cards)} 张卡片")

    # 4. 合并历史
    merged = merge_and_dedupe(existing, [c.to_dict() for c in new_cards])

    stats = {
        "sources_count": len(sources),
        "articles_fetched": len(articles),
        "new_cards": len(new_cards),
        "total_cards": len(merged),
    }

    # 4. 写盘
    write_output(merged, stats)
    logger.info(f"完成：{stats}")


if __name__ == "__main__":
    main()
