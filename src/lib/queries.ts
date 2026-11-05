import {
  type InfiniteData,
  QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";
import type { CloseReason } from "@/bindings/CloseReason";
import type { Comment } from "@/bindings/Comment";
import type { IssueDetail } from "@/bindings/IssueDetail";
import type { IssueFilter } from "@/bindings/IssueFilter";
import type { IssuePage } from "@/bindings/IssuePage";
import type { IssueSummary } from "@/bindings/IssueSummary";
import type { Label } from "@/bindings/Label";
import type { LabelInput } from "@/bindings/LabelInput";
import type { ReactionContent } from "@/bindings/ReactionContent";
import type { ReactionGroup } from "@/bindings/ReactionGroup";
import type { Settings } from "@/bindings/Settings";
import { toast, useSweep, useUi } from "@/stores/ui";
import { api, errorMessage, events, type RepoFlags } from "./api";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, refetchOnWindowFocus: false, retry: 1 },
  },
});

export const qk = {
  auth: ["auth"] as const,
  info: ["info"] as const,
  settings: ["settings"] as const,
  repos: ["repos"] as const,
  counts: ["counts"] as const,
  facets: ["facets"] as const,
  issues: (f: IssueFilter) => ["issues", f] as const,
  detail: (id: string) => ["detail", id] as const,
  status: ["status"] as const,
  activity: ["activity"] as const,
  overview: ["overview"] as const,
  views: ["views"] as const,
  labels: (repoId: string) => ["labels", repoId] as const,
  assignable: (repoId: string, q: string) => ["assignable", repoId, q] as const,
  mentionable: (repoId: string, q: string) => ["mentionable", repoId, q] as const,
};

export const PAGE = 80;
export const LEAVE_MS = 340;

export const useAppInfo = () =>
  useQuery({
    queryKey: qk.info,
    queryFn: () => api.appInfo(),
    staleTime: Number.POSITIVE_INFINITY,
  });
export const useAuth = () =>
  useQuery({ queryKey: qk.auth, queryFn: () => api.authStatus(), staleTime: 60_000 });
export const useSettings = () =>
  useQuery({
    queryKey: qk.settings,
    queryFn: () => api.getSettings(),
    staleTime: Number.POSITIVE_INFINITY,
  });
export const useRepos = () => useQuery({ queryKey: qk.repos, queryFn: () => api.listRepos() });
export const useCounts = () => useQuery({ queryKey: qk.counts, queryFn: () => api.lensCounts() });
export const useFacets = () =>
  useQuery({ queryKey: qk.facets, queryFn: () => api.facets(), staleTime: 60_000 });
export const useStatus = () =>
  useQuery({ queryKey: qk.status, queryFn: () => api.sweepStatus(), refetchInterval: 30_000 });
export const useActivity = () =>
  useQuery({ queryKey: qk.activity, queryFn: () => api.recentActivity(300) });
export const useOverview = () => useQuery({ queryKey: qk.overview, queryFn: () => api.overview() });
export const useViews = () => useQuery({ queryKey: qk.views, queryFn: () => api.savedViews() });
export const useRepoLabels = (repoId: string | null) =>
  useQuery({
    queryKey: qk.labels(repoId ?? ""),
    queryFn: () => api.repoLabels(repoId ?? ""),
    enabled: !!repoId,
    staleTime: 120_000,
  });
export const useAssignable = (repoId: string | null, q: string) =>
  useQuery({
    queryKey: qk.assignable(repoId ?? "", q),
    queryFn: () => api.assignableUsers(repoId ?? "", q || null),
    enabled: !!repoId,
    staleTime: 120_000,
  });
export const useMentionable = (repoId: string | null, q: string, enabled: boolean) =>
  useQuery({
    queryKey: qk.mentionable(repoId ?? "", q),
    queryFn: () => api.mentionableUsers(repoId ?? "", q || null),
    enabled: !!repoId && enabled,
    staleTime: 120_000,
  });

export function useIssues(filter: IssueFilter) {
  return useInfiniteQuery({
    queryKey: qk.issues(filter),
    queryFn: ({ pageParam }) => api.listIssues(filter, PAGE, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((s, p) => s + p.items.length, 0);
      return loaded < last.total ? loaded : undefined;
    },
    placeholderData: (prev) => prev,
  });
}

export function useDetail(id: string | null) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: qk.detail(id ?? ""),
    queryFn: async () => {
      const fresh = await api.issueDetail(id ?? "");
      patchSummaries(client, [fresh.summary]);
      return fresh;
    },
    enabled: !!id,
    staleTime: 20_000,
  });
  useEffect(() => {
    if (!id || client.getQueryData(qk.detail(id))) return;
    api.cachedDetail(id).then((cached) => {
      if (cached && !client.getQueryData(qk.detail(id)))
        client.setQueryData(qk.detail(id), cached, { updatedAt: 0 });
    });
  }, [id, client]);
  return query;
}

type IssuesData = InfiniteData<IssuePage, number>;

function patchSummaries(client: QueryClient, summaries: IssueSummary[]) {
  const map = new Map(summaries.map((s) => [s.id, s]));
  client.setQueriesData<IssuesData>({ queryKey: ["issues"] }, (data) =>
    data
      ? {
          ...data,
          pages: data.pages.map((p) => ({ ...p, items: p.items.map((i) => map.get(i.id) ?? i) })),
        }
      : data,
  );
}

function updateSummaries(
  client: QueryClient,
  ids: string[],
  patch: (s: IssueSummary) => IssueSummary,
  dropFrom?: (f: IssueFilter) => boolean,
) {
  const set = new Set(ids);
  for (const [key, data] of client.getQueriesData<IssuesData>({ queryKey: ["issues"] })) {
    if (!data) continue;
    const filter = key[1] as IssueFilter | undefined;
    const drop = filter && dropFrom ? dropFrom(filter) : false;
    client.setQueryData<IssuesData>(key, {
      ...data,
      pages: data.pages.map((p) => {
        const items = drop
          ? p.items.filter((i) => !set.has(i.id))
          : p.items.map((i) => (set.has(i.id) ? patch(i) : i));
        return { ...p, items, total: p.total - (p.items.length - items.length) };
      }),
    });
  }
  for (const id of ids) {
    client.setQueryData<IssueDetail>(qk.detail(id), (d) =>
      d ? { ...d, summary: patch(d.summary) } : d,
    );
  }
}

export function refreshLists(client: QueryClient = queryClient) {
  client.invalidateQueries({ queryKey: ["issues"] });
  client.invalidateQueries({ queryKey: ["chipcounts"] });
  client.invalidateQueries({ queryKey: qk.counts });
  client.invalidateQueries({ queryKey: qk.repos });
  client.invalidateQueries({ queryKey: qk.overview });
}

function refreshMeta(client: QueryClient) {
  client.invalidateQueries({ queryKey: qk.counts });
  client.invalidateQueries({ queryKey: ["chipcounts"] });
  client.invalidateQueries({ queryKey: qk.repos });
  client.invalidateQueries({ queryKey: qk.overview });
}

const fail = (title: string) => (error: unknown) =>
  toast({ tone: "danger", title, body: errorMessage(error) });

export function useReadActions() {
  const client = useQueryClient();
  const markSweeping = useUi((s) => s.markSweeping);
  const clearSweeping = useUi((s) => s.clearSweeping);
  const markRead = useMutation({
    mutationFn: (ids: string[]) => api.markRead(ids),
    onMutate: (ids) => {
      markSweeping(ids, "read");
      updateSummaries(client, ids, (s) => ({ ...s, unread: "none", newComments: 0 }));
      setTimeout(() => {
        updateSummaries(
          client,
          ids,
          (s) => s,
          (f) => f.lens === "inbox" || f.unreadOnly,
        );
        clearSweeping(ids, "read");
      }, LEAVE_MS);
    },
    onError: fail("Could not mark as read"),
    onSettled: () => refreshMeta(client),
  });
  const markSeen = useMutation({
    mutationFn: (ids: string[]) => api.markRead(ids),
    onMutate: (ids) =>
      updateSummaries(client, ids, (s) => ({ ...s, unread: "none", newComments: 0 })),
    onSettled: () => refreshMeta(client),
  });
  const markUnread = useMutation({
    mutationFn: (ids: string[]) => api.markUnread(ids),
    onMutate: (ids) => updateSummaries(client, ids, (s) => ({ ...s, unread: "new" })),
    onError: fail("Could not mark as unread"),
    onSettled: () => refreshMeta(client),
  });
  const markFilter = useMutation({
    mutationFn: (filter: IssueFilter) => api.markFilterRead(filter),
    onSuccess: (count) => {
      toast({
        tone: "accent",
        title: count === 1 ? "Swept 1 issue" : `Swept ${count} issues`,
        body: "Everything in this view is marked as read.",
      });
      refreshLists(client);
    },
    onError: fail("Could not sweep this view"),
  });
  const snooze = useMutation({
    mutationFn: ({ ids, until }: { ids: string[]; until: string }) => api.snooze(ids, until),
    onMutate: ({ ids, until }) => {
      markSweeping(ids, "snooze");
      updateSummaries(client, ids, (s) => ({ ...s, snoozedUntil: until }));
      setTimeout(() => {
        updateSummaries(
          client,
          ids,
          (s) => s,
          (f) => f.lens !== "snoozed" && f.lens !== "all",
        );
        clearSweeping(ids, "snooze");
      }, LEAVE_MS);
    },
    onSuccess: (_d, { ids }) =>
      toast({
        tone: "neutral",
        title: ids.length === 1 ? "Snoozed" : `Snoozed ${ids.length} issues`,
        action: { label: "Undo", run: () => api.unsnooze(ids).then(() => refreshLists(client)) },
      }),
    onError: fail("Could not snooze"),
    onSettled: () => refreshMeta(client),
  });
  const unsnooze = useMutation({
    mutationFn: (ids: string[]) => api.unsnooze(ids),
    onSettled: () => refreshLists(client),
  });
  return { markRead, markSeen, markUnread, markFilter, snooze, unsnooze };
}

function bulkSummary(verb: string, r: { done: number; skipped: number; failed: string[] }): string {
  const parts = [`${verb} ${r.done}`];
  if (r.skipped) parts.push(`${r.skipped} already done or not applicable`);
  if (r.failed.length) parts.push(`${r.failed.length} failed`);
  return parts.join(" · ");
}

export function useBulkActions() {
  const client = useQueryClient();
  const settle =
    (title: string, verb: string) => (r: { done: number; skipped: number; failed: string[] }) => {
      toast({
        tone: r.failed.length ? "danger" : "success",
        title,
        body: r.failed.length ? `${bulkSummary(verb, r)}. ${r.failed[0]}` : bulkSummary(verb, r),
      });
      refreshLists(client);
      client.invalidateQueries({ queryKey: ["detail"] });
      client.invalidateQueries({ queryKey: qk.facets });
    };
  const assignSelf = useMutation({
    mutationFn: (ids: string[]) => api.bulkAssignSelf(ids),
    onSuccess: settle("Assigned to you", "assigned"),
    onError: fail("Could not assign"),
  });
  const addLabel = useMutation({
    mutationFn: ({ ids, name }: { ids: string[]; name: string }) => api.bulkAddLabel(ids, name),
    onSuccess: (r, v) => settle(`Labeled “${v.name}”`, "labeled")(r),
    onError: fail("Could not add the label"),
  });
  const close = useMutation({
    mutationFn: ({ ids, reason }: { ids: string[]; reason: CloseReason }) =>
      api.bulkClose(ids, reason),
    onSuccess: settle("Closed", "closed"),
    onError: fail("Could not close"),
  });
  return { assignSelf, addLabel, close };
}

function toggleGroup(
  groups: ReactionGroup[],
  content: ReactionContent,
  on: boolean,
): ReactionGroup[] {
  return groups.map((g) =>
    g.content === content && g.viewerHasReacted !== on
      ? { ...g, viewerHasReacted: on, count: Math.max(0, g.count + (on ? 1 : -1)) }
      : g,
  );
}

function useDetailMutation<V>(
  key: readonly unknown[],
  fn: (vars: V) => Promise<IssueDetail>,
  optimistic: ((d: IssueDetail, vars: V) => IssueDetail) | null,
  failTitle: string,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onMutate: async (vars: V) => {
      await client.cancelQueries({ queryKey: key });
      const previous = client.getQueryData<IssueDetail>(key);
      if (previous && optimistic) client.setQueryData(key, optimistic(previous, vars));
      return { previous };
    },
    onError: (error, _vars, ctx) => {
      if (ctx?.previous) client.setQueryData(key, ctx.previous);
      fail(failTitle)(error);
    },
    onSuccess: (fresh) => {
      client.setQueryData(key, fresh);
      patchSummaries(client, [fresh.summary]);
      refreshMeta(client);
    },
  });
}

export function useIssueActions(issueId: string | null) {
  const key = qk.detail(issueId ?? "");

  const id = issueId ?? "";
  const pendingComment = (body: string): Comment => ({
    id: `pending-${Date.now()}`,
    url: "",
    author: null,
    authorAssociation: null,
    body,
    bodyHtml: "",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    lastEditedAt: null,
    isMinimized: false,
    minimizedReason: null,
    viewerDidAuthor: true,
    viewerCanUpdate: false,
    viewerCanDelete: false,
    reactions: [],
    replyTo: /<!-- zis:reply-to:([^ ]+) -->/.exec(body)?.[1] ?? null,
  });

  return {
    comment: useDetailMutation(
      key,
      (body: string) => api.addComment(id, body),
      (d, body) => ({ ...d, comments: [...d.comments, pendingComment(body)] }),
      "Comment was not posted",
    ),
    editComment: useDetailMutation(
      key,
      ({ commentId, body }: { commentId: string; body: string }) =>
        api.updateComment(id, commentId, body),
      (d, v) => ({
        ...d,
        comments: d.comments.map((c) => (c.id === v.commentId ? { ...c, body: v.body } : c)),
      }),
      "Edit was not saved",
    ),
    deleteComment: useDetailMutation(
      key,
      (commentId: string) => api.deleteComment(id, commentId),
      (d, commentId) => ({ ...d, comments: d.comments.filter((c) => c.id !== commentId) }),
      "Comment was not deleted",
    ),
    react: useDetailMutation(
      key,
      ({ subjectId, content, on }: { subjectId: string; content: ReactionContent; on: boolean }) =>
        api.setReaction(id, subjectId, content, on),
      (d, v) =>
        v.subjectId === d.summary.id
          ? { ...d, reactions: toggleGroup(d.reactions, v.content, v.on) }
          : {
              ...d,
              comments: d.comments.map((c) =>
                c.id === v.subjectId
                  ? { ...c, reactions: toggleGroup(c.reactions, v.content, v.on) }
                  : c,
              ),
            },
      "Reaction failed",
    ),
    labels: useDetailMutation(
      key,
      ({ add, remove }: { add: Label[]; remove: Label[] }) =>
        api.setLabels(
          id,
          add.map((l) => l.id),
          remove.map((l) => l.id),
        ),
      (d, v) => {
        const removeIds = new Set(v.remove.map((l) => l.id));
        const removeNames = new Set(v.remove.map((l) => l.name.toLowerCase()));
        const kept = d.summary.labels.filter(
          (l) => !removeIds.has(l.id) && !removeNames.has(l.name.toLowerCase()),
        );
        return {
          ...d,
          summary: {
            ...d.summary,
            labels: [...kept, ...v.add.filter((a) => !kept.some((k) => k.name === a.name))],
          },
        };
      },
      "Labels were not updated",
    ),
    assignees: useDetailMutation(
      key,
      ({
        add,
        remove,
      }: {
        add: { id: string; login: string; avatarUrl: string }[];
        remove: string[];
      }) =>
        api.setAssignees(
          id,
          add.map((a) => a.id),
          remove,
        ),
      (d, v) => ({
        ...d,
        summary: {
          ...d.summary,
          assignees: [
            ...d.summary.assignees.filter((a) => !v.remove.includes(a.login)),
            ...v.add.map((a) => ({ login: a.login, avatarUrl: a.avatarUrl })),
          ],
        },
      }),
      "Assignees were not updated",
    ),
    close: useDetailMutation(
      key,
      (reason: CloseReason) => api.closeIssue(id, reason),
      (d, reason) => ({ ...d, summary: { ...d.summary, state: "CLOSED", stateReason: reason } }),
      "Issue was not closed",
    ),
    reopen: useDetailMutation(
      key,
      () => api.reopenIssue(id),
      (d) => ({ ...d, summary: { ...d.summary, state: "OPEN", stateReason: "REOPENED" } }),
      "Issue was not reopened",
    ),
    edit: useDetailMutation(
      key,
      ({ title, body }: { title: string | null; body: string | null }) =>
        api.updateIssue(id, title, body),
      (d, v) => ({
        ...d,
        summary: { ...d.summary, title: v.title ?? d.summary.title },
        body: v.body ?? d.body,
      }),
      "Issue was not updated",
    ),
  };
}

export function useLabelAdmin(repoId: string | null) {
  const client = useQueryClient();
  const key = qk.labels(repoId ?? "");
  const create = useMutation({
    mutationFn: (input: LabelInput) => api.createLabel(repoId ?? "", input),
    onSuccess: (label) => {
      client.setQueryData<Label[]>(key, (list) =>
        [...(list ?? []), label].sort((a, b) => a.name.localeCompare(b.name)),
      );
      client.invalidateQueries({ queryKey: qk.facets });
    },
    onError: fail("Label was not created"),
  });
  const update = useMutation({
    mutationFn: ({ current, input }: { current: string; input: LabelInput }) =>
      api.updateLabel(repoId ?? "", current, input),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
    onError: fail("Label was not updated"),
  });
  const remove = useMutation({
    mutationFn: (name: string) => api.deleteLabel(repoId ?? "", name),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
    onError: fail("Label was not deleted"),
  });
  return { create, update, remove };
}

export function useSettingsUpdate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (next: Settings) => api.setSettings(next),
    onMutate: async (next) => {
      const previous = client.getQueryData<Settings>(qk.settings);
      client.setQueryData(qk.settings, next);
      return { previous };
    },
    onError: (error, _next, ctx) => {
      if (ctx?.previous) client.setQueryData(qk.settings, ctx.previous);
      fail("Setting was not saved")(error);
    },
  });
}

export function useRepoFlags() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, flags }: { id: string; flags: RepoFlags }) => api.setRepoFlags(id, flags),
    onMutate: async ({ id, flags }) => {
      client.setQueryData(
        qk.repos,
        (repos: Awaited<ReturnType<typeof api.listRepos>> | undefined) =>
          repos?.map((r) => (r.id === id ? { ...r, ...flags } : r)),
      );
    },
    onError: fail("Repository was not updated"),
    onSettled: () => refreshLists(client),
  });
}

export function useSweepNow() {
  const mutation = useMutation({
    mutationFn: (full: boolean) => api.sweepNow(full),
    onError: (error) => toast({ tone: "danger", title: "Sweep failed", body: errorMessage(error) }),
  });
  const mutate = (full: boolean) => {
    const sweep = useSweep.getState();
    if (sweep.running) {
      toast({
        tone: "neutral",
        title: "Already sweeping",
        body: sweep.total
          ? `${sweep.done} of ${sweep.total} repositories done. New issues appear as they arrive.`
          : "Finding your repositories…",
      });
      return;
    }
    useSweep.getState().set({
      running: true,
      full,
      done: 0,
      total: 0,
      phase: "discover",
      current: null,
      startedAt: Date.now(),
    });
    mutation.mutate(full);
  };
  return { ...mutation, mutate };
}

export function useSweepEvents() {
  const client = useQueryClient();
  useEffect(() => {
    const set = useSweep.getState().set;
    let lastRefresh = 0;
    api
      .sweepStatus()
      .then((st) => {
        if (st.running && !useSweep.getState().running)
          set({ running: true, phase: "sweep", startedAt: Date.now() });
      })
      .catch(() => {});
    const offs = [
      events.onStarted((full) =>
        set({
          running: true,
          full,
          done: 0,
          total: 0,
          phase: "discover",
          current: null,
          startedAt: Date.now(),
        }),
      ),
      events.onProgress((p) => {
        set({
          running: p.phase !== "finish",
          phase: p.phase,
          done: p.done,
          total: p.total,
          current: p.current,
          startedAt: useSweep.getState().startedAt ?? Date.now(),
        });
        const now = Date.now();
        if (
          (p.phase === "sweep" || p.phase === "history") &&
          p.done > 0 &&
          now - lastRefresh > 2500
        ) {
          lastRefresh = now;
          refreshLists(client);
        }
      }),
      events.onDone((report) => {
        set({
          running: false,
          phase: "idle",
          startedAt: null,
          wave: useSweep.getState().wave + 1,
          outcome: {
            at: Date.now(),
            ok: true,
            newIssues: report.newIssues,
            newComments: report.newComments,
            repos: report.reposSwept,
            errors: report.errors.length,
            historyLoaded: report.historyLoaded,
            message: report.errors[0] ?? null,
          },
        });
        client.setQueryData(
          qk.status,
          (s: Awaited<ReturnType<typeof api.sweepStatus>> | undefined) =>
            s
              ? {
                  ...s,
                  running: false,
                  last: report,
                  rateLimit: report.rateLimit ?? s.rateLimit,
                  lastError: null,
                }
              : s,
        );
        refreshLists(client);
        client.invalidateQueries({ queryKey: qk.activity });
        client.invalidateQueries({ queryKey: qk.facets });
        client.invalidateQueries({ queryKey: qk.status });
      }),
      events.onError((e) => {
        set({
          running: false,
          phase: "idle",
          startedAt: null,
          outcome: {
            at: Date.now(),
            ok: false,
            newIssues: 0,
            newComments: 0,
            repos: 0,
            errors: 1,
            historyLoaded: 0,
            message: e.message,
          },
        });
        client.invalidateQueries({ queryKey: qk.status });
        toast({
          tone: "danger",
          title: e.kind === "rateLimited" ? "GitHub rate limit reached" : "Sweep failed",
          body: e.message,
        });
        if (e.kind === "unauthorized") client.invalidateQueries({ queryKey: qk.auth });
      }),
      events.onScheduled((nextAt) =>
        client.setQueryData(
          qk.status,
          (s: Awaited<ReturnType<typeof api.sweepStatus>> | undefined) =>
            s ? { ...s, nextAt } : s,
        ),
      ),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, [client]);
}
