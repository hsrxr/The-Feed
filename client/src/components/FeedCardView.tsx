import { motion } from "framer-motion";
import { Bookmark, ExternalLink } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef } from "react";

import { cn } from "@/lib/utils";
import { CATEGORY_LABEL, TYPE_LABEL } from "@/lib/feed-engine";
import type { FeedCard } from "@/lib/types";

interface FeedCardViewProps {
  card: FeedCard;
  index: number;
  isStarred: boolean;
  onToggleStar: () => void;
  onDwellEnd?: (dwellMs: number) => void;
}

function formatRelative(iso: string): string {
  const then = new Date(iso).getTime();
  const diff = Date.now() - then;
  const hours = diff / 3_600_000;
  if (hours < 1) return "刚刚";
  if (hours < 24) return `${Math.round(hours)} 小时前`;
  const days = hours / 24;
  if (days < 30) return `${Math.round(days)} 天前`;
  const months = days / 30;
  if (months < 12) return `${Math.round(months)} 个月前`;
  return `${Math.round(months / 12)} 年前`;
}

/** 把 highlight 字符串内嵌到 content 中，包上 <mark> 样式 */
function renderContent(content: string, highlight?: string) {
  if (!highlight || !content.includes(highlight)) {
    return content;
  }
  const parts = content.split(highlight);
  const result: ReactNode[] = [];
  parts.forEach((part, idx) => {
    result.push(part);
    if (idx < parts.length - 1) {
      result.push(
        <mark key={idx} className="highlight-mark bg-transparent text-[var(--wine)] font-medium">
          {highlight}
        </mark>,
      );
    }
  });
  return result;
}

export default function FeedCardView({
  card,
  index,
  isStarred,
  onToggleStar,
  onDwellEnd,
}: FeedCardViewProps) {
  const enterAt = useRef<number>(Date.now());
  const observed = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // 用 IntersectionObserver 追踪卡片是否完全在视口内（用于停留时长）
  useEffect(() => {
    const node = containerRef.current;
    if (!node) return undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio > 0.7) {
            enterAt.current = Date.now();
            observed.current = true;
          } else if (observed.current && onDwellEnd) {
            onDwellEnd(Date.now() - enterAt.current);
            observed.current = false;
          }
        }
      },
      { threshold: [0, 0.7, 1] },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [onDwellEnd]);

  const typeLabel = TYPE_LABEL[card.type] ?? "札记";
  const categoryLabel = CATEGORY_LABEL[card.category] ?? card.category;
  const relative = useMemo(() => formatRelative(card.published_at), [card.published_at]);

  // 根据正文长度自动调整字号，让短引语更"重"
  const len = card.content.length;
  const bodySize =
    len < 60
      ? "text-3xl md:text-5xl"
      : len < 140
      ? "text-2xl md:text-4xl"
      : len < 220
      ? "text-xl md:text-3xl"
      : "text-lg md:text-2xl";

  return (
    <article
      ref={containerRef}
      className="feed-page relative flex flex-col items-stretch px-6 md:px-12 lg:px-24 py-10 md:py-16"
    >
      {/* 纸张颗粒纹理 */}
      <div className="paper-grain absolute inset-0" aria-hidden="true" />

      {/* 顶部元数据条：类目 / 类型 */}
      <motion.header
        initial={{ opacity: 0, y: -8 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: false, amount: 0.5 }}
        transition={{ duration: 0.5, delay: 0.1 }}
        className="relative z-10 flex items-center justify-between"
      >
        <div className="editorial-meta text-[var(--ink-soft)] flex items-center gap-3">
          <span>{categoryLabel}</span>
          <span className="inline-block h-px w-6 bg-[var(--ink-soft)]/40" />
          <span className="text-[var(--wine)]">{typeLabel}</span>
        </div>
        <div className="editorial-meta text-[var(--ink-soft)]">No. {String(index + 1).padStart(3, "0")}</div>
      </motion.header>

      {/* 中部主体：装饰大引号 + 引语 */}
      <motion.div
        key={card.id}
        initial={{ opacity: 0, y: 32 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: false, amount: 0.4 }}
        transition={{ type: "spring", stiffness: 110, damping: 22, mass: 0.8 }}
        className="relative z-10 flex-1 flex flex-col justify-center max-w-3xl mx-auto w-full"
      >
        {/* 大装饰引号 */}
        <div
          className={cn(
            "decorative-quote text-[8rem] md:text-[14rem] -mb-6 md:-mb-12 -ml-2",
            card.type !== "quote" && "opacity-40",
          )}
          aria-hidden="true"
        >
          {card.type === "quote" ? "“" : "❦"}
        </div>

        {/* 主文字 */}
        <p
          className={cn(
            "editorial-body text-[var(--ink)] relative",
            bodySize,
          )}
        >
          {renderContent(card.content, card.highlight)}
        </p>

        {/* 标签 */}
        {card.tags.length > 0 && (
          <div className="mt-8 flex flex-wrap gap-x-4 gap-y-1 editorial-meta text-[var(--ink-soft)]">
            {card.tags.slice(0, 5).map((tag) => (
              <span key={tag}>· {tag}</span>
            ))}
          </div>
        )}
      </motion.div>

      {/* 底部：作者签名 + 操作 */}
      <motion.footer
        initial={{ opacity: 0, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: false, amount: 0.4 }}
        transition={{ duration: 0.5, delay: 0.3 }}
        className="relative z-10 mt-6 md:mt-12 flex items-end justify-between gap-4 max-w-3xl mx-auto w-full"
      >
        <div className="flex items-baseline gap-3">
          <div className="editorial-byline text-2xl md:text-3xl text-[var(--ink)]">
            — {card.author}
          </div>
          <span className="editorial-meta text-[var(--ink-soft)]">{relative}</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleStar}
            className={cn(
              "rounded-full p-2 transition-colors border",
              isStarred
                ? "bg-[var(--wine)] text-[var(--cream)] border-[var(--wine)]"
                : "bg-transparent text-[var(--ink-soft)] border-[var(--ink-soft)]/30 hover:border-[var(--wine)] hover:text-[var(--wine)]",
            )}
            aria-label={isStarred ? "取消收藏" : "收藏"}
          >
            <Bookmark className="h-4 w-4" fill={isStarred ? "currentColor" : "none"} />
          </button>
          {card.source_url && (
            <a
              href={card.source_url}
              target="_blank"
              rel="noreferrer noopener"
              className="editorial-meta inline-flex items-center gap-1.5 px-3 py-2 rounded-full border border-[var(--ink-soft)]/30 text-[var(--ink)] hover:border-[var(--wine)] hover:text-[var(--wine)] transition-colors"
            >
              深入阅读
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </motion.footer>
    </article>
  );
}
