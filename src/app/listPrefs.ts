import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { RepoSort } from "@/features/inbox/repoOrder";

export type ListSection = "inbox" | "pulls";

interface ListPrefs {
  order: Partial<Record<ListSection, string[]>>;
  hidden: Partial<Record<ListSection, string[]>>;
  repoSort: RepoSort;
  repoOrder: string[];
  setRepoSort: (sort: RepoSort) => void;
  setRepoOrder: (keys: string[]) => void;
  setOrder: (section: ListSection, ids: string[]) => void;
  setHidden: (section: ListSection, id: string, hidden: boolean) => void;
  reset: (section: ListSection) => void;
}

export const useListPrefs = create<ListPrefs>()(
  persist(
    (set) => ({
      order: {},
      hidden: {},
      repoSort: "unread",
      repoOrder: [],
      setRepoSort: (repoSort) => set({ repoSort }),
      setRepoOrder: (repoOrder) => set({ repoSort: "custom", repoOrder }),
      setOrder: (section, ids) => set((s) => ({ order: { ...s.order, [section]: ids } })),
      setHidden: (section, id, hidden) =>
        set((s) => {
          const cur = s.hidden[section] ?? [];
          const next = hidden ? [...new Set([...cur, id])] : cur.filter((x) => x !== id);
          return { hidden: { ...s.hidden, [section]: next } };
        }),
      reset: (section) =>
        set((s) => ({
          order: { ...s.order, [section]: undefined },
          hidden: { ...s.hidden, [section]: undefined },
        })),
    }),
    { name: "zis-lists" },
  ),
);

export function arrange<T extends { id: string }>(
  defs: readonly T[],
  order: readonly string[] | undefined,
): T[] {
  if (!order?.length) return [...defs];
  const byId = new Map(defs.map((d) => [d.id, d]));
  const out = order.map((id) => byId.get(id)).filter((d): d is T => d != null);
  defs.forEach((d, i) => {
    if (out.includes(d)) return;
    const before = defs[i - 1];
    const at = before ? out.indexOf(before) + 1 : 0;
    out.splice(at, 0, d);
  });
  return out;
}
