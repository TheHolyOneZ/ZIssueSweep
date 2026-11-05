import { useVirtualizer } from "@tanstack/react-virtual";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { IssueFilter } from "@/bindings/IssueFilter";
import type { IssueSummary } from "@/bindings/IssueSummary";
import { openExternal } from "@/lib/api";
import { buildFilter, withToken } from "@/lib/filter-lang";
import {
  useIssues,
  useReadActions,
  useRepoFlags,
  useRepos,
  useSweepNow,
  useViews,
} from "@/lib/queries";
import { snoozePresets } from "@/lib/time";
import { type GroupBy, toast, useSweep, useUi } from "@/stores/ui";
import { RollingNumber, Skeleton } from "@/ui/Bits";
import { Button, IconButton } from "@/ui/Button";
import { ContextMenu, Menu, type MenuItem } from "@/ui/Popover";
import { LENS_META } from "../shell/Sidebar";
import { EmptyState, SweptClean } from "./Empty";
import { FilterBar } from "./FilterBar";
import { type CardHandlers, GroupHeader, IssueCard } from "./IssueCard";
import s from "./Stream.module.css";

type Row =
  | { kind: "group"; key: string; label: string; count: number; color?: string | null }
  | { kind: "issue"; key: string; issue: IssueSummary; index: number };

const SORTS = [
  { value: "updated", label: "Recently updated" },
  { value: "created", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "comments", label: "Most comments" },
  { value: "reactions", label: "Most reactions" },
  { value: "repo", label: "Repository" },
] as const;

function groupRows(items: IssueSummary[], groupBy: GroupBy): Row[] {
  if (groupBy === "none")
    return items.map((issue, index) => ({ kind: "issue", key: issue.id, issue, index }));
  const keyOf = (i: IssueSummary): { key: string; color?: string | null } => {
    if (groupBy === "repo") return { key: i.repoFullName };
    if (groupBy === "owner") return { key: i.repoOwner };
    const first = i.labels[0];
    return first ? { key: first.name, color: first.color } : { key: "No label", color: "555555" };
  };
  const order: string[] = [];
  const map = new Map<string, { color?: string | null; items: IssueSummary[] }>();
  for (const i of items) {
    const k = keyOf(i);
    if (!map.has(k.key)) {
      order.push(k.key);
      map.set(k.key, { color: k.color, items: [] });
    }
    map.get(k.key)?.items.push(i);
  }
  const rows: Row[] = [];
  let index = 0;
  for (const key of order) {
    const g = map.get(key);
    if (!g) continue;
    rows.push({
      kind: "group",
      key: `g:${key}`,
      label: key,
      count: g.items.length,
      color: groupBy === "label" ? g.color : undefined,
    });
    for (const issue of g.items) rows.push({ kind: "issue", key: issue.id, issue, index: index++ });
  }
  return rows;
}

function SweepBeam() {
  const running = useSweep((st) => st.running);
  return (
    <AnimatePresence>
      {running && (
        <motion.div
          key="beam"
          className={s.beam}
          initial={{ y: -120, opacity: 0 }}
          animate={{ y: ["-10%", "720%"], opacity: [0, 1, 1, 0] }}
          exit={{ opacity: 0 }}
          transition={{
            duration: 2.2,
            ease: [0.65, 0, 0.35, 1],
            repeat: Number.POSITIVE_INFINITY,
            repeatDelay: 0.25,
          }}
        >
          <div className={s.beamTrail} />
          <div className={s.beamLine} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function useCurrentFilter(): IssueFilter {
  const lens = useUi((st) => st.lens);
  const query = useUi((st) => st.query);
  return useMemo(() => buildFilter({ lens }, query), [lens, query]);
}

export function Stream({ split }: { split: boolean }) {
  const lens = useUi((st) => st.lens);
  const query = useUi((st) => st.query);
  const viewId = useUi((st) => st.viewId);
  const selectedId = useUi((st) => st.selectedId);
  const checked = useUi((st) => st.checked);
  const focusIndex = useUi((st) => st.focusIndex);
  const groupBy = useUi((st) => st.groupBy);
  const sweepingIds = useUi((st) => st.sweepingIds);
  const { data: views } = useViews();
  const filter = useCurrentFilter();
  const issues = useIssues(filter);
  const { markRead, markUnread, markFilter, snooze } = useReadActions();
  const flags = useRepoFlags();
  const { data: repos } = useRepos();
  const sweepNow = useSweepNow();
  const [menu, setMenu] = useState<{ issue: IssueSummary; point: { x: number; y: number } } | null>(
    null,
  );
  const listRef = useRef<HTMLDivElement>(null);
  const seen = useRef(new Set<string>());
  const [freshIds, setFreshIds] = useState<Set<string>>(new Set());

  const items = useMemo(() => issues.data?.pages.flatMap((p) => p.items) ?? [], [issues.data]);
  const total = issues.data?.pages[0]?.total ?? 0;
  const rows = useMemo(() => groupRows(items, groupBy), [items, groupBy]);
  const issueRows = useMemo(
    () => rows.filter((r): r is Extract<Row, { kind: "issue" }> => r.kind === "issue"),
    [rows],
  );

  const scope = `${lens}|${query}`;
  const scopeRef = useRef(scope);
  useEffect(() => {
    if (issues.isPlaceholderData) return;
    const ids = items.map((i) => i.id);
    if (scopeRef.current !== scope || seen.current.size === 0) {
      scopeRef.current = scope;
      seen.current = new Set(ids);
      return;
    }
    const fresh = ids.filter((id) => !seen.current.has(id));
    for (const id of fresh) seen.current.add(id);
    if (fresh.length) {
      setFreshIds(new Set(fresh));
      const t = setTimeout(() => setFreshIds(new Set()), 1400);
      return () => clearTimeout(t);
    }
  }, [items, scope, issues.isPlaceholderData]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => listRef.current,
    estimateSize: (i) => (rows[i]?.kind === "group" ? 34 : 112),
    overscan: 8,
    getItemKey: (i) => rows[i]?.key ?? i,
  });

  const virtualItems = virtualizer.getVirtualItems();
  const lastVirtual = virtualItems[virtualItems.length - 1];
  useEffect(() => {
    if (
      lastVirtual &&
      lastVirtual.index >= rows.length - 12 &&
      issues.hasNextPage &&
      !issues.isFetchingNextPage
    )
      issues.fetchNextPage();
  }, [lastVirtual, rows.length, issues]);

  useEffect(() => {
    const row = issueRows[focusIndex];
    if (!row) return;
    const idx = rows.findIndex((r) => r.key === row.key);
    if (idx >= 0) virtualizer.scrollToIndex(idx, { align: "auto" });
  }, [focusIndex, issueRows, rows, virtualizer]);

  useEffect(() => {
    if (focusIndex >= issueRows.length && issueRows.length > 0)
      useUi.getState().setFocusIndex(issueRows.length - 1);
  }, [focusIndex, issueRows.length]);

  const handlers: CardHandlers = useMemo(
    () => ({
      onOpen: (issue) => {
        const idx = issueRows.findIndex((r) => r.issue.id === issue.id);
        useUi.setState({ selectedId: issue.id, focusIndex: idx >= 0 ? idx : 0 });
      },
      onToggleCheck: (issue) => useUi.getState().toggleChecked(issue.id),
      onSweep: (issue) => markRead.mutate([issue.id]),
      onSnooze: (issue) => {
        const preset = snoozePresets()[1];
        if (preset) snooze.mutate({ ids: [issue.id], until: preset.until });
      },
      onContext: (issue, point) => setMenu({ issue, point }),
    }),
    [issueRows, markRead, snooze],
  );

  const contextItems: MenuItem[] = useMemo(() => {
    if (!menu) return [];
    const i = menu.issue;
    const repo = repos?.find((r) => r.id === i.repoId);
    const unread = i.unread === "new" || i.unread === "comments";
    return [
      {
        key: "open",
        label: "Open",
        icon: "arrowRight",
        kbd: "Enter",
        onSelect: () => handlers.onOpen(i),
      },
      {
        key: "gh",
        label: "Open on GitHub",
        icon: "external",
        kbd: "O",
        onSelect: () => openExternal(i.url),
      },
      { key: "d1", divider: true, label: "" },
      unread
        ? {
            key: "read",
            label: "Sweep (mark read)",
            icon: "sweep",
            kbd: "E",
            onSelect: () => markRead.mutate([i.id]),
          }
        : {
            key: "unread",
            label: "Mark unread",
            icon: "eye",
            kbd: "U",
            onSelect: () => markUnread.mutate([i.id]),
          },
      ...snoozePresets()
        .slice(0, 3)
        .map((p) => ({
          key: `sn-${p.label}`,
          label: `Snooze · ${p.label}`,
          icon: "clock" as const,
          hint: p.hint,
          onSelect: () => snooze.mutate({ ids: [i.id], until: p.until }),
        })),
      { key: "d2", divider: true, label: "" },
      {
        key: "copy",
        label: "Copy link",
        icon: "link",
        onSelect: () =>
          navigator.clipboard
            .writeText(i.url)
            .then(() => toast({ tone: "success", title: "Link copied" })),
      },
      {
        key: "ref",
        label: "Copy reference",
        icon: "hash",
        hint: `${i.repoFullName}#${i.number}`,
        onSelect: () => navigator.clipboard.writeText(`${i.repoFullName}#${i.number}`),
      },
      {
        key: "only",
        label: "Only this repository",
        icon: "filter",
        onSelect: () =>
          useUi.getState().setQuery(withToken(useUi.getState().query, "repo", i.repoFullName)),
      },
      ...(repo
        ? [
            {
              key: "pin",
              label: repo.pinned ? "Unpin repository" : "Pin repository",
              icon: "pin" as const,
              onSelect: () => flags.mutate({ id: repo.id, flags: { pinned: !repo.pinned } }),
            },
            {
              key: "mute",
              label: repo.muted ? "Unmute repository" : "Mute repository",
              icon: (repo.muted ? "bell" : "bellOff") as "bell",
              onSelect: () => flags.mutate({ id: repo.id, flags: { muted: !repo.muted } }),
            },
          ]
        : []),
    ];
  }, [menu, repos, handlers, markRead, markUnread, snooze, flags]);

  const view = views?.find((v) => v.id === viewId);
  const repoScope = !view && /^repo:(\S+)$/.exec(query.trim())?.[1];
  const title = view?.name ?? (repoScope ? repoScope.split("/")[1] : LENS_META[lens].label);
  const subtitle = view ? view.query : repoScope ? repoScope : LENS_META[lens].hint;
  const sortLabel = SORTS.find((x) => x.value === filter.sort)?.label ?? "Sort";
  const leavingKeys = new Set(sweepingIds);
  const isLeaving = (id: string) =>
    (leavingKeys.has(`read:${id}`) && (lens === "inbox" || filter.unreadOnly)) ||
    (leavingKeys.has(`snooze:${id}`) && lens !== "snoozed" && lens !== "all");
  const bulk = checked.length > 0;
  const loading = issues.isLoading && !issues.data;

  return (
    <section className={s.stream} data-split={split} aria-label="Issues">
      <div className={s.head}>
        <div className={s.titleRow}>
          <motion.h1
            key={title}
            className={s.title}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 400, damping: 30 }}
          >
            {title}
          </motion.h1>
          <span className={s.count}>
            <RollingNumber value={total} />
          </span>
          <div className={s.actions}>
            <Menu
              placement="bottom-end"
              width={210}
              items={SORTS.map((o) => ({
                key: o.value,
                label: o.label,
                checked: filter.sort === o.value,
                onSelect: () => useUi.getState().setQuery(withToken(query, "sort", o.value)),
              }))}
              trigger={
                <Button variant="ghost" size="sm" icon="sort">
                  {sortLabel}
                </Button>
              }
            />
            <Menu
              placement="bottom-end"
              width={190}
              items={(["none", "repo", "owner", "label"] as GroupBy[]).map((g) => ({
                key: g,
                label: g === "none" ? "No grouping" : `Group by ${g}`,
                checked: groupBy === g,
                onSelect: () => useUi.getState().setGroupBy(g),
              }))}
              trigger={<IconButton icon="group" label="Group" active={groupBy !== "none"} />}
            />
            {(lens === "inbox" || filter.unreadOnly) && total > 0 && (
              <Button
                variant="secondary"
                size="sm"
                icon="checks"
                title="Mark everything in this view as read (Shift+E)"
                onClick={() => markFilter.mutate(filter)}
                busy={markFilter.isPending}
              >
                Sweep all
              </Button>
            )}
          </div>
        </div>
        <div className={s.sub}>{subtitle}</div>
        <FilterBar />
      </div>
      <div className={s.listWrap}>
        <SweepBeam />
        {loading ? (
          <div className={s.loading}>
            {Array.from({ length: 7 }, (_, i) => (
              <div key={i} className={s.skelCard} style={{ opacity: 1 - i * 0.12 }}>
                <Skeleton width={180} height={10} />
                <Skeleton width={`${70 - (i % 3) * 12}%`} height={14} />
                <Skeleton width="40%" height={10} />
              </div>
            ))}
          </div>
        ) : rows.length === 0 ? (
          lens === "inbox" && !query.trim() ? (
            <SweptClean>
              <Button
                variant="secondary"
                icon="sweep"
                onClick={() => sweepNow.mutate(false)}
                busy={sweepNow.isPending}
              >
                Sweep now
              </Button>
            </SweptClean>
          ) : (
            <EmptyState
              icon="search"
              title="No issues match"
              body={
                query
                  ? "Try removing a filter token, or switch to another lens."
                  : "This lens is empty right now."
              }
            >
              {query && (
                <Button variant="secondary" icon="x" onClick={() => useUi.getState().setQuery("")}>
                  Clear filter
                </Button>
              )}
            </EmptyState>
          )
        ) : (
          <div ref={listRef} className={s.list} role="listbox" aria-label="Issue list" key={scope}>
            <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
              {virtualItems.map((v) => {
                const row = rows[v.index];
                if (!row) return null;
                return (
                  <div
                    key={v.key}
                    data-index={v.index}
                    ref={virtualizer.measureElement}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      right: 0,
                      transform: `translateY(${v.start}px)`,
                    }}
                  >
                    {row.kind === "group" ? (
                      <GroupHeader label={row.label} count={row.count} color={row.color} />
                    ) : (
                      <IssueCard
                        issue={row.issue}
                        index={row.index}
                        focused={row.index === focusIndex && row.issue.id !== selectedId}
                        selected={row.issue.id === selectedId}
                        checked={checked.includes(row.issue.id)}
                        bulk={bulk}
                        leaving={isLeaving(row.issue.id)}
                        handlers={handlers}
                        fresh={freshIds.has(row.issue.id)}
                      />
                    )}
                  </div>
                );
              })}
            </div>
            {issues.isFetchingNextPage && <div className={s.more}>Loading more…</div>}
          </div>
        )}
        <BulkBar ids={checked} />
      </div>
      <ContextMenu items={contextItems} point={menu?.point ?? null} onClose={() => setMenu(null)} />
    </section>
  );
}

function BulkBar({ ids }: { ids: string[] }) {
  const { markRead, markUnread, snooze } = useReadActions();
  const clear = useCallback(() => useUi.getState().setChecked([]), []);
  return (
    <AnimatePresence>
      {ids.length > 0 && (
        <motion.div
          className={s.bulk}
          initial={{ y: 30, x: "-50%", opacity: 0, scale: 0.95 }}
          animate={{ y: 0, x: "-50%", opacity: 1, scale: 1 }}
          exit={{ y: 20, x: "-50%", opacity: 0 }}
          transition={{ type: "spring", stiffness: 420, damping: 30 }}
        >
          <span className={s.bulkCount}>
            <b>{ids.length}</b> selected
          </span>
          <Button
            size="sm"
            variant="primary"
            icon="sweep"
            onClick={() => {
              markRead.mutate(ids);
              clear();
            }}
          >
            Sweep
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon="eye"
            onClick={() => {
              markUnread.mutate(ids);
              clear();
            }}
          >
            Unread
          </Button>
          <Menu
            placement="top"
            width={240}
            items={snoozePresets().map((p) => ({
              key: p.label,
              label: p.label,
              hint: p.hint,
              icon: "clock",
              onSelect: () => {
                snooze.mutate({ ids, until: p.until });
                clear();
              },
            }))}
            trigger={
              <Button size="sm" variant="ghost" icon="clock">
                Snooze
              </Button>
            }
          />
          <IconButton
            small
            icon="x"
            label="Clear selection"
            kbd="Esc"
            onClick={clear}
            tooltipSide="top"
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
