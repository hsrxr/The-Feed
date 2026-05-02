import { AnimatePresence, motion } from "framer-motion";
import { ExternalLink, X } from "lucide-react";

import { CATEGORY_LABEL } from "@/lib/feed-engine";
import type { FeedCard } from "@/lib/types";

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  starredCards: FeedCard[];
  generatedAt?: string;
  isSeed?: boolean;
}

export default function SettingsDrawer({
  open,
  onClose,
  starredCards,
  generatedAt,
  isSeed,
}: SettingsDrawerProps) {
  return (
    <AnimatePresence>
      {open && (
        <>
          {/* 遮罩 */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 bg-[var(--ink)]/40 backdrop-blur-sm"
            onClick={onClose}
          />

          {/* 抽屉 */}
          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 220, damping: 28 }}
            className="fixed top-0 right-0 bottom-0 z-50 w-full sm:w-[28rem] max-w-full bg-[var(--cream)] shadow-2xl overflow-y-auto"
          >
            <header className="sticky top-0 bg-[var(--cream)] z-10 px-6 py-4 flex items-center justify-between border-b border-[var(--border)]">
              <div className="font-[family-name:var(--font-display)] text-xl font-bold">
                目录 <span className="italic text-[var(--wine)]">/ Index</span>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-full p-1.5 hover:bg-[var(--cream-deep)] transition-colors"
                aria-label="关闭"
              >
                <X className="h-5 w-5" />
              </button>
            </header>

            <div className="px-6 py-6 space-y-8">
              {/* 简介区 */}
              <section>
                <h3 className="editorial-meta text-[var(--ink-soft)] mb-3">关于本刊</h3>
                <p className="editorial-body text-[var(--ink)] text-sm leading-relaxed">
                  这是你的私人信息编辑部。后端管道每 6 小时从你订阅的博客、X、arXiv 与机构研报中
                  自动抓取并由 AI 提炼出可独立站立的卡片，呈现在这个翻页式杂志阅读器里。
                  没有算法投喂、没有广告、没有热搜，只有你亲自挑选的高质量信息源。
                </p>
                {isSeed && (
                  <p className="mt-3 text-xs text-[var(--wine)] editorial-meta">
                    当前为示例种子数据 · 接入 LLM API 后将自动替换为真实抓取内容
                  </p>
                )}
                {generatedAt && !isSeed && (
                  <p className="mt-3 text-xs editorial-meta text-[var(--ink-soft)]">
                    最后更新：{new Date(generatedAt).toLocaleString("zh-CN")}
                  </p>
                )}
              </section>

              {/* 收藏列表 */}
              <section>
                <h3 className="editorial-meta text-[var(--ink-soft)] mb-3">
                  我的收藏 · {starredCards.length}
                </h3>
                {starredCards.length === 0 ? (
                  <p className="editorial-body text-sm text-[var(--ink-soft)]">
                    还没有收藏。在卡片上点击书签图标即可保存。
                  </p>
                ) : (
                  <ul className="space-y-4">
                    {starredCards.map((card) => (
                      <li
                        key={card.id}
                        className="border-l-2 border-[var(--wine)] pl-4 py-1"
                      >
                        <p className="editorial-body text-sm text-[var(--ink)] line-clamp-3">
                          {card.content}
                        </p>
                        <div className="mt-2 flex items-center justify-between editorial-meta text-[var(--ink-soft)]">
                          <span>
                            {card.author} · {CATEGORY_LABEL[card.category] ?? card.category}
                          </span>
                          {card.source_url && (
                            <a
                              href={card.source_url}
                              target="_blank"
                              rel="noreferrer noopener"
                              className="inline-flex items-center gap-1 hover:text-[var(--wine)]"
                            >
                              原文
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* 说明 */}
              <section className="text-xs editorial-meta text-[var(--ink-soft)] leading-relaxed pt-4 border-t border-[var(--border)]">
                Personal Feed · v0.1 · GitHub Actions × Next-style React<br />
                数据由 pipeline/ 目录下的 Python 脚本生成
              </section>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
