import type { Repo } from "@/bindings";

export type RepoSort = "unread" | "active" | "name" | "custom";

export const REPO_SORTS: { id: RepoSort; label: string }[] = [
  { id: "unread", label: "Unread first" },
  { id: "active", label: "Recent activity" },
  { id: "name", label: "A to Z" },
  { id: "custom", label: "Your order" },
];

export interface OwnerGroup {
  key: string;
  owner: string;
  list: Repo[];
  unread: number;
  activeAt: number;
}

export const ownerKey = (owner: string) => `o:${owner.toLowerCase()}`;

export const repoKey = (r: Pick<Repo, "host" | "fullName">) => `r:${r.host}/${r.fullName}`.toLowerCase();

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base" });

const pinnedFirst = (a: Repo, b: Repo) => Number(b.pinned) - Number(a.pinned);

const newest = (a: Repo, b: Repo) => (b.activeAt ?? 0) - (a.activeAt ?? 0);

function ranked<T>(
  items: T[],
  keyOf: (t: T) => string,
  order: readonly string[],
  fallback: (a: T, b: T) => number,
): T[] {
  const pos = new Map(order.map((k, i) => [k, i]));
  return [...items].sort((a, b) => {
    const pa = pos.get(keyOf(a));
    const pb = pos.get(keyOf(b));
    if (pa != null && pb != null) return pa - pb;
    if (pa != null) return -1;
    if (pb != null) return 1;
    return fallback(a, b);
  });
}

export function groupRepos(
  repos: readonly Repo[],
  sort: RepoSort,
  order: readonly string[] = [],
): OwnerGroup[] {
  const m = new Map<string, Repo[]>();
  for (const r of repos) {
    if (r.excluded || !r.present) continue;
    const list = m.get(r.owner) ?? [];
    list.push(r);
    m.set(r.owner, list);
  }
  const groups: OwnerGroup[] = [...m.entries()].map(([owner, list]) => ({
    key: ownerKey(owner),
    owner,
    list,
    unread: list.reduce((n, r) => n + r.unread, 0),
    activeAt: list.reduce((t, r) => Math.max(t, r.activeAt ?? 0), 0),
  }));
  const sortRepos = (cmp: (a: Repo, b: Repo) => number) => {
    for (const g of groups) g.list.sort((a, b) => cmp(a, b) || byName(a.name, b.name));
  };
  switch (sort) {
    case "custom":
      for (const g of groups) g.list = ranked(g.list, repoKey, order, (a, b) => byName(a.name, b.name));
      return ranked(
        groups,
        (g) => g.key,
        order,
        (a, b) => byName(a.owner, b.owner),
      );
    case "active":
      sortRepos((a, b) => pinnedFirst(a, b) || newest(a, b));
      return groups.sort((a, b) => b.activeAt - a.activeAt || byName(a.owner, b.owner));
    case "name":
      sortRepos(pinnedFirst);
      return groups.sort((a, b) => byName(a.owner, b.owner));
    default:
      sortRepos((a, b) => pinnedFirst(a, b) || b.unread - a.unread);
      return groups.sort((a, b) => b.unread - a.unread || byName(a.owner, b.owner));
  }
}

export function flatOrder(groups: readonly OwnerGroup[], prev: readonly string[] = []): string[] {
  const keys = groups.flatMap((g) => [g.key, ...g.list.map(repoKey)]);
  const seen = new Set(keys);
  return [...keys, ...prev.filter((k) => !seen.has(k))];
}

function shift<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [moved] = next.splice(from, 1);
  if (moved === undefined) return next;
  next.splice(Math.max(0, Math.min(next.length, to)), 0, moved);
  return next;
}

export function moveOwner(
  groups: readonly OwnerGroup[],
  key: string,
  to: number,
  prev: readonly string[] = [],
): string[] {
  const from = groups.findIndex((g) => g.key === key);
  if (from < 0) return flatOrder(groups, prev);
  return flatOrder(shift(groups, from, to), prev);
}

export function moveRepo(
  groups: readonly OwnerGroup[],
  key: string,
  to: number,
  prev: readonly string[] = [],
): string[] {
  const next = groups.map((g) => {
    const from = g.list.findIndex((r) => repoKey(r) === key);
    return from < 0 ? g : { ...g, list: shift(g.list, from, to) };
  });
  return flatOrder(next, prev);
}
