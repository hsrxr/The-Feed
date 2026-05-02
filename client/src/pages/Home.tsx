import { motion } from "framer-motion";
import { ChevronDown, Loader2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import FeedCardView from "@/components/FeedCardView";
import FeedHeader from "@/components/FeedHeader";
import SettingsDrawer from "@/components/SettingsDrawer";
import { usePreferences } from "@/hooks/usePreferences";
import { buildQueue, refillQueue } from "@/lib/feed-engine";
import type { FeedCard, FeedPayload } from "@/lib/types";

const FEED_URL = "/data/feed_items.json";

export default function Home() {
  const [payload, setPayload] = useState<FeedPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [queue, setQueue] = useState<FeedCard[]>([]);
  const [showHint, setShowHint] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const { prefs, toggleStar, dismissCard, recordEngagement } = usePreferences();

  // 已展示集合，用于无限补给时去重
  const shownIdsRef = useRef<Set<string>>(new Set());

  // 拉取数据
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(FEED_URL, { cache: "no-cache" })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<FeedPayload>;
      })
      .then((data) => {
        if (cancelled) return;
        setPayload(data);
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setError(err.message);
      })
      .finally(() => {
        if (cancelled) return;
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const ctx = useMemo(
    () => ({
      tagWeights: prefs.tagWeights,
      categoryWeights: prefs.categoryWeights,
      dismissed: prefs.dismissed,
    }),
    [prefs.tagWeights, prefs.categoryWeights, prefs.dismissed],
  );

  // 初始化队列（payload 加载完后）
  useEffect(() => {
    if (!payload) return;
    const initial = buildQueue(payload.cards, ctx);
    setQueue(initial);
    shownIdsRef.current = new Set(initial.map((c) => c.id));
  }, [payload]);
  /* eslint-disable react-hooks/exhaustive-deps */

  // 监听滚动到接近底部时，自动追加新卡片
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !payload) return undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const more = refillQueue(payload.cards, shownIdsRef.current, ctx);
            if (more.length === 0) return;
            const nextChunk = more.slice(0, 8);
            for (const c of nextChunk) shownIdsRef.current.add(c.id);
            setQueue((prev) => [...prev, ...nextChunk]);
          }
        }
      },
      { rootMargin: "200px" },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [payload, ctx]);

  // 隐藏滚动提示（用户首次滑动后）
  useEffect(() => {
    if (!showHint) return;
    const onScroll = () => setShowHint(false);
    window.addEventListener("scroll", onScroll, { once: true, passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [showHint]);

  const starredCards = useMemo(() => {
    if (!payload) return [];
    return payload.cards.filter((c) => prefs.starred[c.id]);
  }, [payload, prefs.starred]);

  const handleDwellEnd = useCallback(
    (card: FeedCard) => (dwellMs: number) => {
      recordEngagement(card.tags, card.category, dwellMs);
      // 极快滑过视为不感兴趣
      if (dwellMs < 1500) dismissCard(card.id);
    },
    [recordEngagement, dismissCard],
  );

  // ----- 渲染 -----

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="flex flex-col items-center gap-4 text-[var(--ink-soft)]">
          <Loader2 className="h-6 w-6 animate-spin" />
          <span className="editorial-meta">正在装订今日刊号…</span>
        </div>
      </div>
    );
  }

  if (error || !payload) {
    return (
      <div className="min-h-screen flex items-center justify-center px-6">
        <div className="max-w-md text-center">
          <h2 className="font-[family-name:var(--font-display)] text-3xl mb-3 text-[var(--ink)]">
            印刷机出了点问题
          </h2>
          <p className="text-[var(--ink-soft)] mb-4">
            无法加载 <code className="font-mono text-sm">{FEED_URL}</code>
            {error && <>：{error}</>}
          </p>
          <p className="editorial-meta text-[var(--ink-soft)]">
            请运行 <code>python pipeline/src/seed_data.py</code> 生成示例数据。
          </p>
        </div>
      </div>
    );
  }

  if (queue.length === 0) {
    return (
      <div className="min-h-screen flex items-center justify-center text-[var(--ink-soft)] editorial-meta">
        暂无内容
      </div>
    );
  }

  return (
    <div className="relative min-h-screen">
      <FeedHeader
        totalCards={payload.cards.length}
        starredCount={starredCards.length}
        generatedAt={payload.generated_at}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="feed-scroller">
        {queue.map((card, index) => (
          <FeedCardView
            key={`${card.id}-${index}`}
            card={card}
            index={index}
            isStarred={!!prefs.starred[card.id]}
            onToggleStar={() => toggleStar(card.id, card.tags, card.category)}
            onDwellEnd={handleDwellEnd(card)}
          />
        ))}
        <div ref={sentinelRef} className="h-px" />
      </main>

      {/* 首屏滑动提示 */}
      {showHint && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, y: [0, 8, 0] }}
          transition={{
            opacity: { duration: 0.6 },
            y: { repeat: Infinity, duration: 1.8, ease: "easeInOut" },
          }}
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1 editorial-meta text-[var(--ink-soft)] pointer-events-none"
        >
          <span>向下翻页</span>
          <ChevronDown className="h-4 w-4" />
        </motion.div>
      )}

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        starredCards={starredCards}
        generatedAt={payload.generated_at}
        isSeed={payload.stats.is_seed}
      />
    </div>
  );
}
