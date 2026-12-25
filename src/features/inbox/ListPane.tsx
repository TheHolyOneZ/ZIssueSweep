import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { primaryKey } from "@/actions/registry";
import { run } from "@/actions/run";
import { go, useRoute } from "@/app/nav";
import { useSelection, useUi } from "@/app/stores";
import type { ChipSpec, QueryCtx } from "@/bindings";
import { prefetchDetails, useCounts, useItemList, useSettings } from "@/data/hooks";
import { qk } from "@/data/keys";
import { listRef, playFlip } from "@/features/item/listref";
import * as ops from "@/features/item/ops";
import { lex } from "@/lib/query";
import { snoozePresets } from "@/lib/time";
import { staggerIn } from "@/motion/hooks";
import { Button } from "@/ui/Button";
import { Combo } from "@/ui/Combo";
import { Segmented } from "@/ui/Controls";
import { Empty, Skeleton } from "@/ui/Empty";
import { Count, SectionTitle } from "@/ui/Flair";
import { IconButton } from "@/ui/IconButton";
import { Popover } from "@/ui/Popover";
import { TargetLock } from "@/ui/TargetLock";
import { useStable } from "@/ui/useStable";
import { BulkBar } from "./BulkBar";
import { FilterBar } from "./FilterBar";
import { activeLens, scopeFor } from "./lenses";
import { QuickChips } from "./QuickChips";
import { ROW_H, Row } from "./Row";
import { SweepHint } from "./SweepHint";

const toggleSelected = (id: number) => useSelection.getState().toggle(id);

const STATE_RE = /^(open|closed|merged|all|any|both)$/i;

function stateOf(q: string, fallback: "open" | "closed" | "all"): "open" | "closed" | "all" {
  for (const t of lex(q))
    if (t.key === "is" && !t.negated && STATE_RE.test(t.value))
      return t.value === "closed" || t.value === "merged" ? "closed" : t.value === "open" ? "open" : "all";
  return fallback;
}

function setState(q: string, s: "open" | "closed" | "all", fallback: string): string {
  const parts = lex(q).filter((t) => !(t.key === "is" && !t.negated && STATE_RE.test(t.value)));
  const kept = parts.map((t) => q.slice(t.start, t.end)).join(" ");
  return s === fallback ? kept : `${kept} is:${s}`.trim();
}

const SORTS = [
  { id: "updated", label: "Recently updated" },
  { id: "created", label: "Newest" },
  { id: "oldest", label: "Oldest" },
  { id: "activity", label: "Latest activity" },
  { id: "comments", label: "Most comments" },
  { id: "reactions", label: "Most reactions" },
  { id: "stale", label: "Least recently updated" },
  { id: "repo", label: "Repository" },
];

function sortOf(q: string) {
  return (
    lex(q)
      .find((t) => t.key === "sort")
      ?.value.toLowerCase() ?? "updated"
  );
}

function setSort(q: string, id: string) {
  const kept = lex(q)
    .filter((t) => t.key !== "sort")
    .map((t) => q.slice(t.start, t.end))
    .join(" ");
  return id === "updated" ? kept : `${kept} sort:${id}`.trim();
}

export function ListPane() {
  const route = useRoute();
  const scope = scopeFor(route.section, route.scope);
  const ctx: QueryCtx = { scope, lens: route.lens, q: route.q };
  const lensDef = activeLens(route.section, route.lens, route.view);
  const chips: ChipSpec[] = useMemo(
    () =>
      route.section === "pulls"
        ? [
            { key: "unread", q: "is:unread" },
            { key: "failing", q: "checks:failing" },
            { key: "approved", q: "review:approved" },
            { key: "draft", q: "is:draft" },
          ]
        : [
            { key: "unread", q: "is:unread" },
            { key: "needs-reply", q: "is:needs-reply" },
            { key: "mentioned", q: "is:mentioned" },
            { key: "mine", q: "involves:@me" },
          ],
    [route.section],
  );
  const { data: counts } = useCounts(ctx, chips);
  const list = useItemList(ctx);
  const { data: settings } = useSettings();
  const density = settings?.density ?? "cozy";
  const rowH = ROW_H[density];
  const scroller = useRef<HTMLDivElement>(null);
  const focused = useSelection((s) => s.focused);
  const selected = useSelection((s) => s.selected);
  const selecting = selected.size > 0;
  const known = useRef<Set<number> | null>(null);
  const [width, setWidth] = useState(0);

  const ids = useMemo(() => list.items.map((i) => i.id), [list.items]);
  listRef.key = qk.list(ctx);
  listRef.ids = ids;
  listRef.lens = route.view?.startsWith("view:") ? "all" : route.lens;

  useEffect(() => {
    if (!list.isFetched) return;
    if (!known.current) known.current = new Set(ids);
  }, [list.isFetched, ids]);
  const ctxKey = `${route.section}|${route.lens}|${route.q}|${scope}`;
  useEffect(() => {
    known.current = null;
    useSelection.getState().clear();
  }, [ctxKey]);

  const virt = useVirtualizer({
    count: list.items.length + (list.hasNextPage ? 1 : 0),
    getScrollElement: () => scroller.current,
    estimateSize: () => rowH,
    overscan: 10,
    getItemKey: (i) => list.items[i]?.id ?? `more-${i}`,
  });

  useEffect(() => {
    virt.measure();
  }, [rowH, virt]);

  const vitems = virt.getVirtualItems();
  useEffect(() => {
    const last = vitems.at(-1);
    if (last && last.index >= list.items.length - 20 && list.hasNextPage && !list.isFetchingNextPage)
      void list.fetchNextPage();
  }, [vitems, list]);

  useLayoutEffect(() => {
    playFlip();
  }, [list.items]);

  const firstPaint = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!list.items.length || firstPaint.current === ctxKey) return;
    firstPaint.current = ctxKey;
    scroller.current?.scrollTo({ top: 0 });
    requestAnimationFrame(() =>
      staggerIn(document.querySelectorAll("[data-list] [data-row-id]"), { max: 8, y: 6, each: 0.02 }),
    );
  }, [ctxKey, list.items.length]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const target = focused ?? route.item;
  const targetIndex = target == null ? -1 : ids.indexOf(target);
  useEffect(() => {
    if (targetIndex < 0) return;
    prefetchDetails([ids[targetIndex + 1], ids[targetIndex - 1], ids[targetIndex + 2]]);
  }, [targetIndex, ids]);
  useEffect(() => {
    if (targetIndex >= 0) virt.scrollToIndex(targetIndex, { align: "auto" });
  }, [targetIndex, virt]);

  const lockBox =
    targetIndex >= 0 && width ? { x: 0, y: targetIndex * rowH + 2, w: width - 16, h: rowH - 4 } : null;

  const onPick = useStable((id: number, e: React.MouseEvent) => {
    const sel = useSelection.getState();
    if (e.shiftKey) sel.selectRange(ids, id);
    else if (e.ctrlKey || e.metaKey) sel.toggle(id);
    else {
      if (sel.selected.size) sel.clear();
      sel.setFocused(id);
      go({ item: id }, { replace: route.item != null });
    }
  });

  const onSwipe = useStable((id: number, dir: "right" | "left") => {
    if (dir === "right") void ops.sweep([id]);
    else void ops.snooze([id], snoozePresets()[1]!.until);
  });

  const defaultState =
    route.lens === "inbox" || route.lens === "snoozed" || route.lens === "all"
      ? "all"
      : route.lens === "closed"
        ? "closed"
        : "open";
  const state = stateOf(route.q, defaultState);
  const title = route.view?.startsWith("view:") ? "Saved view" : (lensDef?.title ?? "Inbox");
  const total = counts?.total ?? list.total;
  const chipCount = (k: string) => counts?.chips.find((c) => c.key === k)?.count;
  const empty = lensDef?.empty ?? { title: "Nothing here", body: "Try a different filter." };

  return (
    <section aria-label={title} className="relative flex h-full min-w-0 flex-col">
      <header className="chrome flex shrink-0 flex-col gap-2.5 px-4 pt-3.5 pb-3">
        <div className="flex min-h-9 items-center gap-3">
          <SectionTitle text={title} className="min-w-0" />
          <Count value={total} lit={route.lens === "inbox" || route.lens === "review"} />
          <span className="flex-1" />
          {route.lens === "inbox" && total > 0 && (
            <IconButton
              icon="sweep"
              label="Sweep all: mark everything here as read"
              tipKeys={primaryKey("list.sweepAll")}
              action="list.sweepAll"
              tone="default"
              onClick={() => run("list.sweepAll")}
            />
          )}
        </div>
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1" data-tour="filter">
            <FilterBar
              value={route.q}
              scope={scope}
              placeholder={
                route.section === "pulls" ? "Filter pull requests" : "Filter, like label:bug repo:lumen"
              }
              onChange={(q) => go({ q, item: route.item }, { replace: true })}
            />
          </div>
          <Popover
            placement="bottom-end"
            width={230}
            trigger={<IconButton icon="sort" label="Sort" tone="default" size="md" />}
          >
            {(close) => (
              <Combo
                search={false}
                items={SORTS.map((s) => ({
                  id: s.id,
                  label: s.label,
                  checked:
                    sortOf(route.q) === s.id || (s.id === "stale" && sortOf(route.q) === "least-updated"),
                }))}
                onSelect={(it) => {
                  go({ q: setSort(route.q, it.id) }, { replace: true });
                  close();
                }}
              />
            )}
          </Popover>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2" data-tour="quick">
          <Segmented
            label="State"
            size="sm"
            value={state}
            onChange={(s) => go({ q: setState(route.q, s, defaultState) }, { replace: true })}
            options={[
              { value: "open", label: "Open", count: counts?.states.open },
              {
                value: "closed",
                label: route.section === "pulls" ? "Done" : "Closed",
                count: counts?.states.closed,
              },
              { value: "all", label: "All" },
            ]}
          />
          {route.section === "inbox" && (
            <Segmented
              label="Type"
              size="sm"
              value={route.scope}
              onChange={(s) => go({ scope: s }, { replace: true })}
              options={[
                { value: "all", label: "All" },
                { value: "issues", label: "Issues", icon: "issueOpen" },
                { value: "pulls", label: "PRs", icon: "prOpen" },
              ]}
            />
          )}
          <QuickChips chips={chips} q={route.q} count={chipCount} />
        </div>
      </header>
      {route.lens === "inbox" && route.section === "inbox" && list.items.length > 0 && <SweepHint />}
      <div
        ref={scroller}
        data-list
        role="listbox"
        aria-label={`${title} items`}
        aria-multiselectable
        tabIndex={-1}
        className="relative min-h-0 flex-1 overflow-y-auto px-2 pb-20 outline-none"
      >
        {list.isPending && !list.items.length ? (
          <div className="flex flex-col gap-2 px-2 pt-1">
            {Array.from({ length: 7 }, (_, i) => (
              <div key={i} className="flex gap-3 rounded-md px-2 py-3" style={{ opacity: 1 - i * 0.12 }}>
                <Skeleton className="size-4 rounded-full" />
                <div className="flex flex-1 flex-col gap-2">
                  <Skeleton className="h-3 w-40" />
                  <Skeleton className="h-4 w-4/5" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </div>
            ))}
          </div>
        ) : list.items.length === 0 ? (
          <ListEmpty
            title={route.q ? "No matches" : empty.title}
            body={route.q ? "Nothing in this list matches the filter." : empty.body}
            filtered={!!route.q}
          />
        ) : (
          <div className="relative" style={{ height: virt.getTotalSize() }}>
            <TargetLock box={lockBox} pad={1} dim={selecting} />
            {vitems.map((v) => {
              const item = list.items[v.index];
              if (!item)
                return (
                  <div
                    key={v.key}
                    className="absolute inset-x-0 flex items-center justify-center text-xs text-text-3"
                    style={{ top: v.start, height: v.size }}
                  >
                    Loading more
                  </div>
                );
              return (
                <div
                  key={v.key}
                  className="absolute inset-x-0"
                  style={{ top: v.start, height: v.size, padding: "2px 0" }}
                >
                  <Row
                    item={item}
                    density={density}
                    focused={focused === item.id}
                    open={route.item === item.id}
                    selected={selected.has(item.id)}
                    selecting={selecting}
                    fresh={!!known.current && !known.current.has(item.id) && item.unread !== "none"}
                    onPick={onPick}
                    onToggle={toggleSelected}
                    onSwipe={onSwipe}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
      <BulkBar />
      {list.isFetching && !list.isPending && (
        <span aria-hidden className="absolute top-0 right-4 left-4 h-px overflow-hidden">
          <span className="block h-full w-1/3 animate-[zis-scan_1s_linear_infinite] bg-text-3" />
        </span>
      )}
    </section>
  );
}

function ListEmpty({ title, body, filtered }: { title: string; body: string; filtered: boolean }) {
  return (
    <Empty
      icon={filtered ? "filter" : "sweep"}
      title={title}
      body={body}
      className="pt-20"
      action={
        filtered ? (
          <Button size="sm" icon="x" onClick={() => go({ q: "" }, { replace: true })}>
            Clear the filter
          </Button>
        ) : (
          <Button
            size="sm"
            icon="plus"
            keys={primaryKey("app.newIssue")}
            onClick={() => useUi.getState().open("newIssue")}
          >
            New issue
          </Button>
        )
      }
    />
  );
}

export function useRunSweepKey() {
  return () => run("item.sweep");
}
