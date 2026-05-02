import type { FeedCard } from "./types";

/** 经典 Fisher-Yates 洗牌（不破坏原数组）。 */
export function shuffle<T>(arr: readonly T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

interface ScoreContext {
  tagWeights: Record<string, number>;
  categoryWeights: Record<string, number>;
  dismissed: Record<string, number>;
}

/**
 * 给单张卡片打分。
 * - 基础分：1
 * - 兴趣加成：每命中一个标签 + tagWeights[tag]
 * - 类别加成：+ categoryWeights[category] * 0.5
 * - 时效衰减：发布越久权重越低（但保留长尾）
 * - 跳过惩罚：最近 dismiss 的卡片权重大幅下降
 * - 随机扰动：避免每次顺序都一样
 */
export function scoreCard(card: FeedCard, ctx: ScoreContext): number {
  let score = 1;

  for (const tag of card.tags) {
    score += ctx.tagWeights[tag] ?? 0;
  }
  score += (ctx.categoryWeights[card.category] ?? 0) * 0.5;

  // 时效：以小时计的对数衰减
  const ageHours = Math.max(
    0,
    (Date.now() - new Date(card.published_at).getTime()) / 3600_000,
  );
  score *= 1 / (1 + Math.log1p(ageHours / 24));

  // 跳过惩罚（24h 内）
  const dismissedAt = ctx.dismissed[card.id];
  if (dismissedAt && Date.now() - dismissedAt < 24 * 3600 * 1000) {
    score *= 0.15;
  }

  // 随机扰动 ±30%
  score *= 0.7 + Math.random() * 0.6;

  return score;
}

/**
 * 生成首屏队列：先打分，再做加权抽样。
 * 保证：高分卡片更可能出现在前面，但仍然保留惊喜。
 */
export function buildQueue(cards: FeedCard[], ctx: ScoreContext): FeedCard[] {
  if (cards.length === 0) return [];
  const scored = cards.map((card) => ({ card, score: scoreCard(card, ctx) }));
  // 按分数倒序，但加入 chunk 内的随机洗牌，避免 top-K 永远不变
  scored.sort((a, b) => b.score - a.score);

  const chunks: FeedCard[] = [];
  const chunkSize = 4;
  for (let i = 0; i < scored.length; i += chunkSize) {
    const slice = scored.slice(i, i + chunkSize).map((s) => s.card);
    chunks.push(...shuffle(slice));
  }
  return chunks;
}

/**
 * 当队列即将耗尽时，从全集中"再抽一把"。
 * 通过组合 buildQueue + 当前已展示集差集，模拟无限流。
 */
export function refillQueue(
  pool: FeedCard[],
  shownIds: Set<string>,
  ctx: ScoreContext,
): FeedCard[] {
  const fresh = pool.filter((c) => !shownIds.has(c.id));
  if (fresh.length === 0) {
    // 全部看过，把整池打乱再来一遍（让"刷"的体验永不停止）
    return shuffle(pool);
  }
  return buildQueue(fresh, ctx);
}

/** 类别中文显示名 */
export const CATEGORY_LABEL: Record<string, string> = {
  blog: "随笔",
  tech: "科技",
  research: "研究",
  finance: "金融",
  market: "市场",
  general: "杂闻",
};

/** 类型对应的小标记 */
export const TYPE_LABEL: Record<string, string> = {
  quote: "金句",
  insight: "洞察",
  news: "快讯",
  summary: "摘要",
};
