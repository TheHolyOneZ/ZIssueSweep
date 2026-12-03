import type { InfiniteData } from "@tanstack/react-query";
import type { ItemDetail, ItemPage, ItemSummary, Queue } from "@/bindings";
import { queryClient } from "./client";
import { qk } from "./keys";

type Patch = (s: ItemSummary) => ItemSummary | null;

export function patchSummaries(
  ids: Set<number>,
  fn: Patch,
  opts: { lists?: boolean; listKey?: readonly unknown[] } = {},
) {
  const listKey = opts.listKey ?? qk.items();
  if (opts.lists !== false) {
    const patchItems = (items: ItemSummary[]) => {
      let changed = false;
      const out: ItemSummary[] = [];
      for (const item of items) {
        if (!ids.has(item.id)) {
          out.push(item);
          continue;
        }
        changed = true;
        const next = fn(item);
        if (next) out.push(next);
      }
      return changed ? out : items;
    };
    queryClient.setQueriesData<unknown>({ queryKey: listKey }, (data: unknown) => {
      if (!data || typeof data !== "object") return data;
      if (Array.isArray(data)) return patchItems(data as ItemSummary[]);
      if ("groups" in data) {
        const q = data as Queue;
        return {
          ...q,
          groups: q.groups.map((g) => {
            const items = patchItems(g.items);
            return items === g.items ? g : { ...g, items, count: items.length };
          }),
        };
      }
      if (!("pages" in data)) return data;
      const inf = data as InfiniteData<ItemPage, number>;
      let removed = 0;
      const pages = inf.pages.map((page) => {
        const items = patchItems(page.items);
        removed += page.items.length - items.length;
        return items === page.items ? page : { ...page, items };
      });
      return {
        ...inf,
        pages: pages.map((p, i) =>
          i === pages.length - 1 ? { ...p, total: Math.max(0, p.total - removed) } : p,
        ),
      };
    });
  }
  for (const id of ids) {
    queryClient.setQueryData<ItemDetail>(qk.detail(id), (d) => {
      if (!d) return d;
      const next = fn(d.summary);
      return next ? { ...d, summary: next } : d;
    });
  }
}

export function removeFromList(listKey: readonly unknown[], ids: Set<number>) {
  patchSummaries(ids, () => null, { listKey });
}

export function snapshotLists() {
  return queryClient.getQueriesData({ queryKey: qk.items() });
}

export function restoreLists(snapshot: ReturnType<typeof snapshotLists>) {
  for (const [key, data] of snapshot) queryClient.setQueryData(key, data);
}

let listTimer: ReturnType<typeof setTimeout> | null = null;

export function invalidateLists(delay = 120) {
  if (listTimer) clearTimeout(listTimer);
  listTimer = setTimeout(() => {
    listTimer = null;
    void queryClient.invalidateQueries({ queryKey: qk.items() });
    void queryClient.invalidateQueries({ queryKey: qk.boardsData() });
  }, delay);
}

let countsTimer: ReturnType<typeof setTimeout> | null = null;

export function invalidateCounts(delay = 80) {
  if (countsTimer) clearTimeout(countsTimer);
  countsTimer = setTimeout(() => {
    countsTimer = null;
    void queryClient.invalidateQueries({ queryKey: qk.countsAll() });
    void queryClient.invalidateQueries({ queryKey: qk.overview() });
    void queryClient.invalidateQueries({ queryKey: qk.repos() });
  }, delay);
}

export function findSummary(id: number): ItemSummary | undefined {
  const detail = queryClient.getQueryData<ItemDetail>(qk.detail(id));
  if (detail) return detail.summary;
  for (const [, data] of queryClient.getQueriesData<unknown>({ queryKey: qk.items() })) {
    if (!data || typeof data !== "object") continue;
    const hit = Array.isArray(data)
      ? (data as ItemSummary[]).find((i) => i.id === id)
      : "groups" in data
        ? (data as Queue).groups.flatMap((g) => g.items).find((i) => i.id === id)
        : "pages" in data
          ? (data as InfiniteData<ItemPage, number>).pages.flatMap((p) => p.items).find((i) => i.id === id)
          : undefined;
    if (hit) return hit;
  }
  return undefined;
}
