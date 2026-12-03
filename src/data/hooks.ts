import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import type {
  ActivityFilter,
  Board,
  ChipSpec,
  ItemDetail,
  ItemPage,
  QueryCtx,
  Scope,
  Settings,
} from "@/bindings";
import { queryClient } from "./client";
import { commands } from "./ipc";
import { qk } from "./keys";

export const PAGE = 120;

export type FullSettings = Required<Settings>;

export function useItemList(ctx: QueryCtx) {
  const query = useInfiniteQuery({
    queryKey: qk.list(ctx),
    queryFn: ({ pageParam }) => commands.itemsQuery(ctx, pageParam, PAGE),
    initialPageParam: 0,
    getNextPageParam: (last: ItemPage, pages) => {
      const loaded = pages.reduce((n, p) => n + p.items.length, 0);
      return loaded < last.total && last.items.length > 0 ? loaded : undefined;
    },
    placeholderData: keepPreviousData,
    staleTime: 5_000,
  });
  const items = useMemo(() => query.data?.pages.flatMap((p) => p.items) ?? [], [query.data]);
  const total = query.data?.pages.at(-1)?.total ?? 0;
  return { ...query, items, total };
}

export function useCounts(ctx: QueryCtx, chips: ChipSpec[]) {
  return useQuery({
    queryKey: qk.counts(ctx, chips),
    queryFn: () => commands.counts(ctx, chips),
    placeholderData: keepPreviousData,
    staleTime: 5_000,
  });
}

export function useFacets(scope: Scope) {
  return useQuery({ queryKey: qk.facets(scope), queryFn: () => commands.facets(scope), staleTime: 60_000 });
}

export function useDetail(id: number | null) {
  return useQuery({
    queryKey: qk.detail(id ?? -1),
    queryFn: () => commands.itemDetail(id as number),
    enabled: id != null,
    staleTime: 15_000,
  });
}

const hydrating = new Set<string>();

export function useHydrate(detail: ItemDetail | undefined): boolean {
  const id = detail?.summary.id;
  const stale = detail != null && (detail.syncedAt == null || detail.syncedAt < detail.summary.updatedAt);
  const key = stale && id != null ? `${id}:${detail.summary.updatedAt}` : null;
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    if (!key || id == null || hydrating.has(key)) return;
    hydrating.add(key);
    setBusy(key);
    commands
      .itemRefresh(id)
      .then((d) => queryClient.setQueryData(qk.detail(id), d))
      .catch(() => {
        hydrating.delete(key);
      })
      .finally(() => setBusy((b) => (b === key ? null : b)));
  }, [key, id]);
  return busy != null && busy === key;
}

type Idle = (cb: () => void, opts?: { timeout: number }) => number;

export function prefetchDetails(ids: (number | undefined)[]) {
  const idle: Idle =
    (window as unknown as { requestIdleCallback?: Idle }).requestIdleCallback ??
    ((cb) => window.setTimeout(cb, 30));
  idle(
    () => {
      for (const id of ids) {
        if (id == null || queryClient.getQueryData(qk.detail(id))) continue;
        void queryClient.prefetchQuery({
          queryKey: qk.detail(id),
          queryFn: () => commands.itemDetail(id),
          staleTime: 15_000,
        });
      }
    },
    { timeout: 400 },
  );
}

export function usePrFiles(id: number | null, enabled: boolean) {
  return useQuery({
    queryKey: qk.prFiles(id ?? -1),
    queryFn: () => commands.prFiles(id as number, false),
    enabled: enabled && id != null,
    staleTime: 5 * 60_000,
  });
}

export function useAccounts() {
  return useQuery({ queryKey: qk.accounts(), queryFn: () => commands.accountsList(), staleTime: 60_000 });
}

export function useRepos() {
  return useQuery({ queryKey: qk.repos(), queryFn: () => commands.reposList(), staleTime: 30_000 });
}

export function useLabels(repoId: number | null) {
  return useQuery({
    queryKey: qk.labels(repoId ?? -1),
    queryFn: () => commands.labelsList(repoId as number, false),
    enabled: repoId != null,
    staleTime: 5 * 60_000,
  });
}

export function useMilestones(repoId: number | null) {
  return useQuery({
    queryKey: qk.milestones(repoId ?? -1),
    queryFn: () => commands.milestonesList(repoId as number, false),
    enabled: repoId != null,
    staleTime: 5 * 60_000,
  });
}

export function useIssueTypes(repoId: number | null) {
  return useQuery({
    queryKey: qk.issueTypes(repoId ?? -1),
    queryFn: () => commands.issueTypesList(repoId as number),
    enabled: repoId != null,
    staleTime: 30 * 60_000,
    retry: false,
  });
}

export function useUsers(repoId: number | null, q: string, mentionable: boolean) {
  return useQuery({
    queryKey: qk.users(repoId ?? -1, q, mentionable),
    queryFn: () => commands.usersSearch(repoId as number, q || null, mentionable),
    enabled: repoId != null,
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });
}

export function useSettings() {
  return useQuery({
    queryKey: qk.settings(),
    queryFn: async () => (await commands.settingsGet()) as FullSettings,
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useSyncState() {
  return useQuery({
    queryKey: qk.sync(),
    queryFn: () => commands.syncStatus(),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useOverview() {
  return useQuery({ queryKey: qk.overview(), queryFn: () => commands.overview(), staleTime: 20_000 });
}

export function useActivity(filter: ActivityFilter) {
  return useQuery({
    queryKey: qk.activity(JSON.stringify(filter)),
    queryFn: () => commands.activity(filter),
    placeholderData: keepPreviousData,
  });
}

export function useViews() {
  return useQuery({
    queryKey: qk.views(),
    queryFn: () => commands.viewsList(),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useBoards() {
  return useQuery({
    queryKey: qk.boards(),
    queryFn: () => commands.boardsList(),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useBoardData(board: Board | null) {
  return useQuery({
    queryKey: board ? qk.board(board) : ["zis", "board", "none"],
    queryFn: () => commands.boardData(board as Board),
    enabled: !!board,
    placeholderData: keepPreviousData,
  });
}

export function useSnippets() {
  return useQuery({
    queryKey: qk.snippets(),
    queryFn: () => commands.snippetsList(),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useRules() {
  return useQuery({ queryKey: qk.rules(), queryFn: () => commands.rulesList(), staleTime: 30_000 });
}

export function useAppInfo() {
  return useQuery({
    queryKey: qk.appInfo(),
    queryFn: () => commands.appInfo(),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useCacheStats() {
  return useQuery({ queryKey: qk.cache(), queryFn: () => commands.cacheStats() });
}

export function useMarkdown(text: string, repoId: number | null, enabled: boolean) {
  return useQuery({
    queryKey: qk.markdown(text, repoId),
    queryFn: () => commands.markdownRender(text, repoId),
    enabled: enabled && text.trim().length > 0,
    staleTime: Number.POSITIVE_INFINITY,
    placeholderData: keepPreviousData,
  });
}
