import { motion } from "framer-motion";
import { BookOpen, Settings2 } from "lucide-react";

interface FeedHeaderProps {
  totalCards: number;
  starredCount: number;
  generatedAt?: string;
  onOpenSettings: () => void;
}

export default function FeedHeader({
  totalCards,
  starredCount,
  generatedAt,
  onOpenSettings,
}: FeedHeaderProps) {
  return (
    <motion.header
      initial={{ opacity: 0, y: -20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6 }}
      className="fixed top-0 left-0 right-0 z-40 px-6 md:px-10 py-4 md:py-5 flex items-center justify-between"
    >
      {/* Logo + 刊头 */}
      <div className="flex items-baseline gap-3 select-none">
        <div className="font-[family-name:var(--font-display)] text-2xl md:text-3xl font-black text-[var(--ink)] tracking-tight">
          The
          <span className="italic text-[var(--wine)]"> Feed</span>
        </div>
        <span className="hidden md:inline editorial-meta text-[var(--ink-soft)]">
          Vol. 1 · 个人编辑部
        </span>
      </div>

      {/* 元数据 + 设置 */}
      <div className="flex items-center gap-3 md:gap-5">
        <div className="hidden sm:flex items-baseline gap-3 editorial-meta text-[var(--ink-soft)]">
          <span className="inline-flex items-center gap-1.5">
            <BookOpen className="h-3.5 w-3.5" />
            {totalCards} 篇
          </span>
          {starredCount > 0 && (
            <>
              <span className="text-[var(--ink-soft)]/40">·</span>
              <span className="text-[var(--wine)]">已收藏 {starredCount}</span>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          className="rounded-full p-2 border border-[var(--ink-soft)]/30 hover:border-[var(--wine)] hover:text-[var(--wine)] transition-colors"
          aria-label="设置"
        >
          <Settings2 className="h-4 w-4" />
        </button>
      </div>
    </motion.header>
  );
}
