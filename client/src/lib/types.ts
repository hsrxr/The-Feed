// Personal Feed 类型定义
// 与 pipeline/src/llm_processor.py 中的 FeedCard 保持同步

export type CardType = "quote" | "insight" | "news" | "summary";

export type CardCategory =
  | "blog"
  | "tech"
  | "research"
  | "finance"
  | "market"
  | "general";

export interface FeedCard {
  id: string;
  type: CardType;
  content: string;
  highlight?: string;
  author: string;
  source_name: string;
  source_url: string;
  category: CardCategory;
  tags: string[];
  published_at: string; // ISO 8601
  created_at: string;
}

export interface FeedPayload {
  version: number;
  generated_at: string;
  stats: {
    sources_count: number;
    articles_in_window: number;
    new_cards: number;
    total_cards: number;
    is_seed?: boolean;
  };
  cards: FeedCard[];
}
