"""
生成示例种子卡片数据，让前端在没有 LLM API key 时也能预览效果。
执行：python pipeline/src/seed_data.py
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
OUTPUT_PATH = PROJECT_ROOT / "client" / "public" / "data" / "feed_items.json"

now = datetime.now(timezone.utc)


def t(hours_ago: int) -> str:
    return (now - timedelta(hours=hours_ago)).isoformat()


SEED_CARDS = [
    {
        "id": "seed-sama-001",
        "type": "quote",
        "content": "你不需要等到准备好才开始。开始本身就会让你准备好。在我观察过的所有成功创业者身上，最罕见的特质不是聪明，而是在还看不清前路时依然愿意迈出第一步的能力。",
        "highlight": "开始本身就会让你准备好",
        "author": "Sam Altman",
        "source_name": "Sam Altman's Blog",
        "source_url": "https://blog.samaltman.com/",
        "category": "blog",
        "tags": ["创业", "心态", "行动力"],
        "published_at": t(2),
        "created_at": now.isoformat(),
    },
    {
        "id": "seed-altman-002",
        "type": "insight",
        "content": "复利的真正秘密不是数字本身，而是耐心。大多数人高估了一年能做成什么，却严重低估了十年能做成什么。",
        "highlight": "高估一年，低估十年",
        "author": "Sam Altman",
        "source_name": "Sam Altman's Blog",
        "source_url": "https://blog.samaltman.com/",
        "category": "blog",
        "tags": ["复利", "长期主义"],
        "published_at": t(8),
        "created_at": now.isoformat(),
    },
    {
        "id": "seed-anthropic-001",
        "type": "news",
        "content": "Anthropic 发布 Claude 4 Opus，在编程基准 SWE-Bench 上达到 72.5%，首次在工具调用与长上下文推理任务上超越同期 GPT 模型。模型同时支持 200K 上下文窗口与原生工具使用。",
        "highlight": "SWE-Bench 72.5%",
        "author": "Anthropic",
        "source_name": "Anthropic News",
        "source_url": "https://www.anthropic.com/news",
        "category": "tech",
        "tags": ["Claude", "AI模型", "Anthropic"],
        "published_at": t(12),
        "created_at": now.isoformat(),
    },
    {
        "id": "seed-arxiv-001",
        "type": "summary",
        "content": "新论文 \"Scaling Test-Time Compute\" 提出：让小模型在推理时多花 10 倍计算量，可以在数学推理任务上超越参数量大 14 倍的模型。这暗示推理时计算可能是比训练规模更经济的扩展路径。",
        "highlight": "推理时计算 > 训练规模",
        "author": "arXiv",
        "source_name": "arXiv cs.AI",
        "source_url": "https://arxiv.org/",
        "category": "research",
        "tags": ["LLM", "推理", "Scaling"],
        "published_at": t(18),
        "created_at": now.isoformat(),
    },
    {
        "id": "seed-nvidia-001",
        "type": "news",
        "content": "NVIDIA 公布 Q3 财报：数据中心收入同比增长 154% 至 308 亿美元，超出市场预期。CFO 表示 Blackwell 系列已全面进入量产，下季度供应仍将紧张。",
        "highlight": "数据中心 +154%",
        "author": "NVIDIA",
        "source_name": "NVIDIA Investor Relations",
        "source_url": "https://investor.nvidia.com/",
        "category": "market",
        "tags": ["NVIDIA", "财报", "Blackwell"],
        "published_at": t(24),
        "created_at": now.isoformat(),
    },
    {
        "id": "seed-elon-001",
        "type": "quote",
        "content": "When something is important enough, you do it even if the odds are not in your favor. 当一件事足够重要时，即使胜率不在你这边，你也应该去做。",
        "highlight": "even if the odds are not in your favor",
        "author": "Elon Musk",
        "source_name": "X / Twitter",
        "source_url": "https://x.com/elonmusk",
        "category": "blog",
        "tags": ["心态", "决策"],
        "published_at": t(30),
        "created_at": now.isoformat(),
    },
    {
        "id": "seed-naval-001",
        "type": "insight",
        "content": "财富不是来自时间的售卖，而是来自杠杆的累积。代码与媒体是新时代的两种永久杠杆——它们在你睡觉时也为你工作，且边际成本几乎为零。",
        "highlight": "代码与媒体是永久杠杆",
        "author": "Naval Ravikant",
        "source_name": "Naval Almanack",
        "source_url": "https://www.navalmanack.com/",
        "category": "blog",
        "tags": ["财富", "杠杆", "心智"],
        "published_at": t(36),
        "created_at": now.isoformat(),
    },
    {
        "id": "seed-paul-graham-001",
        "type": "quote",
        "content": "Make something people want. 这五个字是 YC 给所有创业者的核心建议。许多创业失败不是因为不够努力，而是花了一年时间打磨一个根本没人需要的东西。",
        "highlight": "Make something people want",
        "author": "Paul Graham",
        "source_name": "Y Combinator",
        "source_url": "http://www.paulgraham.com/",
        "category": "blog",
        "tags": ["创业", "PMF", "YC"],
        "published_at": t(42),
        "created_at": now.isoformat(),
    },
    {
        "id": "seed-citrini-001",
        "type": "summary",
        "content": "霍尔木兹海峡运输了全球约 20% 的石油贸易。任何持续超过 7 天的封锁都将使布伦特原油价格上涨 30-50%。即便不发生实质封锁，市场对该风险的定价已使能源股呈现明显的尾部对冲溢价。",
        "highlight": "20% 全球石油贸易",
        "author": "Citrini Research",
        "source_name": "Citrini Research",
        "source_url": "https://www.citriniresearch.com/",
        "category": "finance",
        "tags": ["地缘政治", "能源", "油价"],
        "published_at": t(48),
        "created_at": now.isoformat(),
    },
    {
        "id": "seed-gmo-001",
        "type": "summary",
        "content": "GMO 7 年期资产预期回报模型显示：当前美股大盘股的预期实际回报为 -2.1%（年化），而新兴市场价值股则为 +6.8%。历史上每次出现这种 8 个百分点以上的预期差，未来 10 年都会反转。",
        "highlight": "8% 预期差，历史必反转",
        "author": "GMO",
        "source_name": "GMO Research",
        "source_url": "https://www.gmo.com/",
        "category": "finance",
        "tags": ["资产配置", "估值", "新兴市场"],
        "published_at": t(60),
        "created_at": now.isoformat(),
    },
    {
        "id": "seed-stanford-001",
        "type": "insight",
        "content": "Andrew Ng 在最新课程中指出：未来三年，懂得编排 AI 智能体的人将拥有相当于 10 倍工程师的产能。'AI Fluency' 会像 Excel 一样成为白领的基础技能，而不是稀缺技能。",
        "highlight": "AI Fluency 会像 Excel 一样普及",
        "author": "Andrew Ng",
        "source_name": "Stanford Online",
        "source_url": "https://www.youtube.com/@stanfordonline",
        "category": "tech",
        "tags": ["AI Agent", "技能", "教育"],
        "published_at": t(66),
        "created_at": now.isoformat(),
    },
    {
        "id": "seed-tesla-001",
        "type": "news",
        "content": "Tesla 在 2026 Q1 交付 Cybercab 工程车队首批样本，FSD V14 实现端到端神经网络架构，参数量较 V13 提升 10 倍。Robotaxi 首发城市预计为德克萨斯州奥斯汀。",
        "highlight": "FSD V14 端到端",
        "author": "Tesla",
        "source_name": "Tesla IR",
        "source_url": "https://ir.tesla.com/",
        "category": "market",
        "tags": ["Tesla", "FSD", "Robotaxi"],
        "published_at": t(72),
        "created_at": now.isoformat(),
    },
    {
        "id": "seed-derek-001",
        "type": "insight",
        "content": "你 30 岁后会发现：人生大部分痛苦的根源不是缺少选项，而是不愿意承认某些选项已经关闭。承认门已经关上，是打开下一扇门的前提。",
        "highlight": "承认门已经关上",
        "author": "Derek Sivers",
        "source_name": "sive.rs",
        "source_url": "https://sive.rs/",
        "category": "blog",
        "tags": ["人生", "决策", "成长"],
        "published_at": t(80),
        "created_at": now.isoformat(),
    },
    {
        "id": "seed-arxiv-002",
        "type": "summary",
        "content": "DeepMind 最新论文证明：在数学奥林匹克题目上，将形式化验证（Lean）与自然语言推理结合的混合系统，准确率从 53% 提升到 84%。这暗示未来 LLM 将与符号系统深度耦合，而非纯神经网络。",
        "highlight": "53% → 84%",
        "author": "DeepMind",
        "source_name": "arXiv cs.AI",
        "source_url": "https://arxiv.org/",
        "category": "research",
        "tags": ["LLM", "数学推理", "Lean"],
        "published_at": t(90),
        "created_at": now.isoformat(),
    },
    {
        "id": "seed-charlie-001",
        "type": "quote",
        "content": "I've never succeeded very much in anything in which I was not very interested. If you can't somehow find yourself very interested in something, I don't think you'll succeed very much, even if you're fairly smart.",
        "highlight": "Find yourself very interested",
        "author": "Charlie Munger",
        "source_name": "Poor Charlie's Almanack",
        "source_url": "https://www.amazon.com/Poor-Charlies-Almanack-Charles-Munger/dp/1578645018",
        "category": "blog",
        "tags": ["心智", "兴趣", "投资"],
        "published_at": t(100),
        "created_at": now.isoformat(),
    },
]


def main() -> None:
    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "version": 1,
        "generated_at": now.isoformat(),
        "stats": {
            "sources_count": 0,
            "articles_in_window": 0,
            "new_cards": len(SEED_CARDS),
            "total_cards": len(SEED_CARDS),
            "is_seed": True,
        },
        "cards": SEED_CARDS,
    }
    OUTPUT_PATH.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(f"已写入 {len(SEED_CARDS)} 张种子卡片到 {OUTPUT_PATH}")


if __name__ == "__main__":
    main()
