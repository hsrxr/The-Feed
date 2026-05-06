"""
LLM 卡片化处理器
不做泛泛"摘要"，而是从一篇文章中提取 1~3 张可独立站立的"信息卡片"。
"""
from __future__ import annotations

import json
import logging
import os
import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from openai import OpenAI
from tenacity import retry, stop_after_attempt, wait_exponential

from fetcher import RawArticle

logger = logging.getLogger(__name__)


# ----- LLM 客户端封装 -----

def _make_client() -> OpenAI:
    """支持 OpenAI / OpenRouter / DeepSeek 等任意兼容 OpenAI 协议的服务。"""
    api_key = os.getenv("LLM_API_KEY") or os.getenv("OPENAI_API_KEY")
    base_url = os.getenv("LLM_BASE_URL") or os.getenv("OPENAI_BASE_URL")
    if not api_key:
        raise RuntimeError("环境变量 LLM_API_KEY (或 OPENAI_API_KEY) 未设置")
    kwargs: dict[str, Any] = {"api_key": api_key}
    if base_url:
        kwargs["base_url"] = base_url
    return OpenAI(**kwargs)


MODEL_NAME = os.getenv("LLM_MODEL", "gpt-4o-mini")


# ----- Prompt 模板 -----

SYSTEM_PROMPT = """你是一位顶级的信息提炼专家，专门为一个高质量个人信息流应用工作。

你的工作不是"翻译"或"摘要"原文，而是像一位资深杂志编辑那样，从原文中**挖掘出最值得被反复阅读的精华片段**，让用户在通勤的几分钟里也能有所获得。

输出原则：
1. 每张卡片必须是**可独立站立**的——读者不需要看原文也能理解核心意思。
2. 引语类卡片必须**保留原文的原话或最贴近的中文转译**，不要过度改写。
3. 文字要有"杂志感"：克制、隽永、有信息密度，**避免营销式废话**。
4. 长度严格在 50-600 字之间（但不要为了凑字数而注水，有料则长、无料则短）。
5. 每篇文章最多输出 2 张卡片，宁缺毋滥。如果原文整体都是泛泛而谈，可以只输出 1 张甚至 0 张。
6. 输出语言：**中文为主**，但作者原话的金句可以保留英文原文（用引号包裹）。

输出格式：必须是合法 JSON 数组，每个元素包含：
{
  "type": "quote" | "insight" | "news",
  "content": "卡片正文",
  "highlight": "可选，content 中最值得高亮的一小段(<= 30字)，没有就留空字符串",
  "tags": ["标签1", "标签2"]
}

如果原文不值得提取（比如纯发布公告、纯链接列表、纯广告），返回空数组 []。"""


USER_PROMPT_TEMPLATE = """以下是一篇来自【{source_name}】的文章，类别：{category}，提取模式：{mode}。

提取模式说明：
- insights：作者的独特观点和金句（适合 Sam Altman、博客文章、Newsletter）
- summary：研究/报告的核心结论（适合 arxiv 论文、机构研报）
- news：客观事件的关键事实（适合公司动态、市场快讯）

文章标题：{title}
原文：
\"\"\"
{content}
\"\"\"

请提取 1-3 张高质量信息卡片，输出 JSON 数组。"""


@dataclass
class FeedCard:
    """前端使用的标准卡片结构。"""
    id: str
    type: str
    content: str
    highlight: str
    author: str
    source_name: str
    source_url: str
    category: str
    tags: list[str]
    published_at: str
    created_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "type": self.type,
            "content": self.content,
            "highlight": self.highlight,
            "author": self.author,
            "source_name": self.source_name,
            "source_url": self.source_url,
            "category": self.category,
            "tags": self.tags,
            "published_at": self.published_at,
            "created_at": self.created_at,
        }


def _safe_card_id(article: RawArticle, idx: int) -> str:
    base = f"{article.source_id}-{article.url or article.title}-{idx}"
    return re.sub(r"[^a-zA-Z0-9-]", "_", base)[:80]


def _parse_llm_output(raw: str) -> list[dict[str, Any]]:
    """容错地解析 LLM 输出的 JSON。"""
    if not raw:
        return []
    # 去掉常见的 ```json ... ``` 包裹
    cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw.strip(), flags=re.MULTILINE)
    try:
        data = json.loads(cleaned)
    except json.JSONDecodeError:
        # 尝试抓第一个 [ 到最后一个 ] 的范围
        start, end = cleaned.find("["), cleaned.rfind("]")
        if start == -1 or end == -1:
            return []
        try:
            data = json.loads(cleaned[start:end + 1])
        except json.JSONDecodeError as exc:
            logger.warning(f"[llm] JSON 解析失败：{exc}")
            return []
    return data if isinstance(data, list) else []


@retry(stop=stop_after_attempt(3), wait=wait_exponential(min=2, max=10))
def _call_llm(client: OpenAI, article: RawArticle) -> list[dict[str, Any]]:
    user_prompt = USER_PROMPT_TEMPLATE.format(
        source_name=article.source_name,
        category=article.category,
        mode=article.extract_mode,
        title=article.title,
        # 截断超长正文，避免 token 爆炸
        content=article.content[:8000],
    )
    response = client.chat.completions.create(
        model=MODEL_NAME,
        messages=[
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": user_prompt},
        ],
        temperature=0.7,
        response_format={"type": "json_object"} if "gpt" in MODEL_NAME else None,
    )
    raw_output = response.choices[0].message.content or ""
    # gpt 强制 json_object 时返回的是 {"items": [...]}，再剥一层
    if raw_output.strip().startswith("{"):
        try:
            obj = json.loads(raw_output)
            for value in obj.values():
                if isinstance(value, list):
                    return value
            return []
        except json.JSONDecodeError:
            pass
    return _parse_llm_output(raw_output)


def process_articles(articles: list[RawArticle], max_cards: int = 50,
                     min_len: int = 30, max_len: int = 400) -> list[FeedCard]:
    """对一组原始文章批量调用 LLM，生成结构化卡片。"""
    if not articles:
        return []

    client = _make_client()
    cards: list[FeedCard] = []

    for article in articles:
        if len(cards) >= max_cards:
            break
        try:
            raw_cards = _call_llm(client, article)
        except Exception as exc:
            logger.error(f"[llm] {article.source_id} 处理失败：{exc}")
            continue

        for idx, raw in enumerate(raw_cards):
            content = (raw.get("content") or "").strip()
            if not (min_len <= len(content) <= max_len):
                continue

            cards.append(FeedCard(
                id=_safe_card_id(article, idx),
                type=raw.get("type", "insight"),
                content=content,
                highlight=(raw.get("highlight") or "").strip(),
                author=article.source_name,
                source_name=article.source_name,
                source_url=article.url,
                category=article.category,
                tags=raw.get("tags", []) or [],
                published_at=article.published_at.isoformat(),
            ))

        logger.info(f"[llm] {article.source_id} 产出 {len(raw_cards)} 张卡片")

    return cards
