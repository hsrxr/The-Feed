import { useCallback, useEffect, useRef, useState } from "react";

const STORAGE_KEY = "personal-feed-prefs-v1";

interface Preferences {
  /** 已收藏的卡片 id */
  starred: Record<string, true>;
  /** 已跳过的卡片 id（左滑或快速滑过），降低再次出现的概率 */
  dismissed: Record<string, number>;
  /** 标签权重（停留时间长 / 收藏越多 -> 权重越大） */
  tagWeights: Record<string, number>;
  /** 类别权重 */
  categoryWeights: Record<string, number>;
}

const DEFAULT_PREFS: Preferences = {
  starred: {},
  dismissed: {},
  tagWeights: {},
  categoryWeights: {},
};

function loadPrefs(): Preferences {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<Preferences>;
    return { ...DEFAULT_PREFS, ...parsed };
  } catch {
    return DEFAULT_PREFS;
  }
}

function savePrefs(prefs: Preferences) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* 忽略容量异常 */
  }
}

export function usePreferences() {
  const [prefs, setPrefs] = useState<Preferences>(DEFAULT_PREFS);
  const initialized = useRef(false);

  // 仅初次挂载时从 LocalStorage 读
  useEffect(() => {
    setPrefs(loadPrefs());
    initialized.current = true;
  }, []);

  useEffect(() => {
    if (!initialized.current) return;
    savePrefs(prefs);
  }, [prefs]);

  const toggleStar = useCallback((id: string, tags: string[], category: string) => {
    setPrefs((p) => {
      const isStarred = !!p.starred[id];
      const next: Preferences = {
        ...p,
        starred: { ...p.starred },
        tagWeights: { ...p.tagWeights },
        categoryWeights: { ...p.categoryWeights },
      };
      if (isStarred) {
        delete next.starred[id];
      } else {
        next.starred[id] = true;
        // 收藏时给标签和分类加权
        for (const tag of tags) {
          next.tagWeights[tag] = (next.tagWeights[tag] ?? 0) + 2;
        }
        next.categoryWeights[category] = (next.categoryWeights[category] ?? 0) + 1;
      }
      return next;
    });
  }, []);

  const dismissCard = useCallback((id: string) => {
    setPrefs((p) => ({
      ...p,
      dismissed: { ...p.dismissed, [id]: Date.now() },
    }));
  }, []);

  const recordEngagement = useCallback(
    (tags: string[], category: string, dwellMs: number) => {
      // 停留 > 3 秒视为感兴趣
      if (dwellMs < 3000) return;
      const weight = Math.min(dwellMs / 5000, 3); // 最多 +3
      setPrefs((p) => {
        const next: Preferences = {
          ...p,
          tagWeights: { ...p.tagWeights },
          categoryWeights: { ...p.categoryWeights },
        };
        for (const tag of tags) {
          next.tagWeights[tag] = (next.tagWeights[tag] ?? 0) + weight;
        }
        next.categoryWeights[category] =
          (next.categoryWeights[category] ?? 0) + weight * 0.5;
        return next;
      });
    },
    [],
  );

  return {
    prefs,
    toggleStar,
    dismissCard,
    recordEngagement,
  };
}

export type UsePreferencesReturn = ReturnType<typeof usePreferences>;
