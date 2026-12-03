import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLook } from "@/app/look";
import type { Queue, QueueGroup, Recipe } from "@/bindings";
import { act } from "@/data/act";
import { queryClient } from "@/data/client";
import { captureFlip, listRef, playFlip } from "@/features/item/listref";
import { Icon } from "@/icons/Icon";
import { hueVars } from "@/lib/color";
import { ago } from "@/lib/time";
import { Draggable, gsap } from "@/motion/gsap";
import { dur, moving } from "@/motion/level";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cx";
import { Empty, Skeleton } from "@/ui/Empty";
import { TargetLock } from "@/ui/TargetLock";
import { planKeys, useActiveRecipe, usePlanUi, useQueue } from "./data";
import { PlanRow, useLockBox } from "./PlanList";

export function reorder(recipe: Recipe, groupKey: string, id: number, to: number) {
  const key = planKeys.queue(recipe);
  const q = queryClient.getQueryData<Queue>(key);
  const group = q?.groups.find((g) => g.key === groupKey);
  if (!q || !group) return;
  const from = group.items.findIndex((i) => i.id === id);
  const target = Math.max(0, Math.min(group.items.length - 1, to));
  if (from < 0 || from === target) return;
  const items = [...group.items];
  const [moved] = items.splice(from, 1);
  items.splice(target, 0, moved!);
  captureFlip();
  queryClient.setQueryData<Queue>(key, {
    ...q,
    groups: q.groups.map((g) => (g.key === groupKey ? { ...g, items } : g)),
  });
  void act({ type: "planRank", ids: items.map((i) => i.id) }, { quiet: true });
}

export function locate(recipe: Recipe, id: number): { group: QueueGroup; index: number } | null {
  const q = queryClient.getQueryData<Queue>(planKeys.queue(recipe));
  for (const group of q?.groups ?? []) {
    const index = group.items.findIndex((i) => i.id === id);
    if (index >= 0) return { group, index };
  }
  return null;
}

export function GroupHeader({
  group,
  collapsed,
  onToggle,
  compact,
}: {
  group: QueueGroup;
  collapsed: boolean;
  onToggle: () => void;
  compact?: boolean;
}) {
  const showOwner = useLook((l) => l.owner);
  const repo = group.repoId != null;
  const [owner, name] = repo ? group.title.split("/") : [null, group.title];
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!collapsed}
      style={group.hue != null ? hueVars(group.hue) : undefined}
      className={cn(
        "chrome group/gh sticky top-0 z-[2] flex w-full items-center gap-2.5 bg-raised text-left transition-colors hover:bg-[color-mix(in_oklab,var(--raised),var(--text-1)_4%)]",
        compact ? "h-9 px-2.5" : "h-11 px-3",
        collapsed ? "rounded-md" : "rounded-t-md shadow-[inset_0_-1px_0_var(--line-1)]",
      )}
    >
      <Icon
        name="chevronRight"
        size={13}
        className={cn(
          "shrink-0 text-text-3 transition-transform duration-200 group-hover/gh:text-text-1",
          !collapsed && "rotate-90",
        )}
      />
      {repo && <span aria-hidden className="bg-repo-hue size-2.5 shrink-0 rounded-[3px]" />}
      {repo ? (
        <span className={cn("mono min-w-0 truncate", compact ? "text-[12px]" : "text-[13px]")}>
          {showOwner && <span className="text-text-3">{owner}/</span>}
          <span className="repo-hue font-[650]">{name}</span>
        </span>
      ) : (
        <span className="min-w-0 truncate text-sm font-[650] text-text-1">{group.title}</span>
      )}
      <span className="flex-1" />
      <span className="num flex shrink-0 items-center gap-3 text-xs text-text-3">
        <span
          className="grid h-5 min-w-6 place-items-center rounded-full bg-ground/60 px-1.5 font-[650] text-text-2 shadow-[inset_0_0_0_1px_var(--line-1)]"
          title={`${group.count} open`}
        >
          {group.count}
        </span>
        {!compact && group.oldestAt != null && (
          <span title="Oldest open issue">oldest {ago(group.oldestAt)}</span>
        )}
        {group.planned > 0 && (
          <span className="flex items-center gap-1 text-signal-text" title={`${group.planned} planned`}>
            <Icon name="calendar" size={12} />
            {group.planned}
          </span>
        )}
      </span>
    </button>
  );
}

export const GROUP_CARD = "rounded-md bg-ground/40 shadow-[inset_0_0_0_1px_var(--line-2)]";

const ITEMS_PER_GROUP = 8;
const GROUP_PAGE = 25;

export function QueueView({
  recipe: given,
  empty,
}: {
  recipe?: Recipe;
  empty?: { title: string; body: string };
} = {}) {
  const active = useActiveRecipe();
  const recipe = given ?? active;
  const { data: queue, isPending } = useQueue(recipe);
  const collapsed = usePlanUi((s) => s.collapsed);
  const expanded = usePlanUi((s) => s.expanded);
  const toggle = usePlanUi((s) => s.toggle);
  const expand = usePlanUi((s) => s.expand);
  const [groupLimit, setGroupLimit] = useState(GROUP_PAGE);
  const scroller = useRef<HTMLDivElement>(null);
  const manual = recipe?.itemOrder[0] === "manual";

  const shown = useMemo(
    () =>
      (queue?.groups ?? []).slice(0, groupLimit).map((g) => ({
        group: g,
        shut: collapsed.includes(g.key),
        items: expanded.includes(g.key) || g.key === "all" ? g.items : g.items.slice(0, ITEMS_PER_GROUP),
      })),
    [queue, collapsed, expanded, groupLimit],
  );
  const ids = useMemo(() => shown.filter((g) => !g.shut).flatMap((g) => g.items.map((i) => i.id)), [shown]);
  useEffect(() => {
    listRef.key = null;
    listRef.ids = ids;
  }, [ids]);
  const box = useLockBox(scroller, ids, queue);
  // biome-ignore lint/correctness/useExhaustiveDependencies: plays the reorder animation after the new order renders
  useLayoutEffect(() => {
    playFlip();
  }, [queue]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: rows are new elements after the queue changes, so re-arm
  useEffect(() => {
    const root = scroller.current;
    if (!root || !recipe || !manual) return;
    const made = new Map<HTMLElement, Draggable>();
    const line = document.createElement("div");
    line.className = "pointer-events-none absolute inset-x-3 z-[5] h-0.5 rounded-full bg-signal opacity-0";
    root.appendChild(line);
    const arm = (e: PointerEvent) => {
      const handle = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-grip]");
      const row = handle?.closest<HTMLElement>("[data-plan-row]");
      const groupEl = row?.closest<HTMLElement>("[data-group]");
      if (!handle || !row || !groupEl || made.has(row)) return;
      let slot = -1;
      const siblings = () => [...groupEl.querySelectorAll<HTMLElement>(":scope > [data-plan-row]")];
      const [d] = Draggable.create(row, {
        type: "y",
        trigger: handle,
        bounds: groupEl,
        zIndexBoost: true,
        onPress() {
          gsap.to(row, { scale: 1.01, duration: 0.12 });
        },
        onDrag() {
          const rows = siblings().filter((r) => r !== row);
          const mid = row.getBoundingClientRect().top + row.offsetHeight / 2;
          slot = rows.findIndex((r) => mid < r.getBoundingClientRect().top + r.offsetHeight / 2);
          if (slot < 0) slot = rows.length;
          const ref = rows[slot] ?? rows[rows.length - 1];
          if (!ref) return;
          const rr = ref.getBoundingClientRect();
          const cr = root.getBoundingClientRect();
          const y = (slot < rows.length ? rr.top : rr.bottom) - cr.top + root.scrollTop - 1;
          gsap.set(line, { y, opacity: 1 });
        },
        onRelease() {
          gsap.set(line, { opacity: 0 });
          gsap.to(row, { scale: 1, y: 0, duration: moving() ? dur(0.2) : 0, clearProps: "transform,zIndex" });
          if (slot >= 0) reorder(recipe, groupEl.dataset.group ?? "", Number(row.dataset.planRow), slot);
          slot = -1;
        },
      });
      if (d) made.set(row, d);
    };
    root.addEventListener("pointerover", arm);
    return () => {
      root.removeEventListener("pointerover", arm);
      for (const d of made.values()) d.kill();
      line.remove();
    };
  }, [recipe, manual, queue]);

  if (isPending && !queue)
    return (
      <div className="flex flex-col gap-2 px-4 pt-1">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-16" />
        ))}
      </div>
    );
  if (!queue?.total)
    return (
      <Empty
        icon="list"
        title={empty?.title ?? "The queue is empty"}
        body={empty?.body ?? "No open issue matches this order's filter. Edit the order to widen it."}
        className="pt-16"
      />
    );

  return (
    <div ref={scroller} data-list className="relative min-h-0 flex-1 overflow-y-auto px-3 pt-3 pb-20">
      <TargetLock box={box} pad={0} />
      {shown.map(({ group: g, shut, items }) => {
        const framed = queue.groups.length > 1 || g.key !== "all";
        return (
          <section key={g.key} aria-label={g.title} className={cn(framed ? cn(GROUP_CARD, "mb-3") : "mb-1")}>
            {framed ? <GroupHeader group={g} collapsed={shut} onToggle={() => toggle(g.key)} /> : null}
            {!shut && (
              <div data-group={g.key} className={cn("relative", framed && "px-1 pt-1")}>
                {items.map((item) => (
                  <PlanRow key={item.id} item={item} ids={ids} hideRepo={g.repoId != null} grip={manual} />
                ))}
              </div>
            )}
            {!shut && items.length < g.items.length && (
              <button
                type="button"
                onClick={() => expand(g.key)}
                className="chrome mx-1 mb-1 flex h-8 w-[calc(100%-8px)] items-center gap-1.5 rounded-sm px-3 text-xs font-[550] text-text-3 shadow-[inset_0_1px_0_var(--line-1)] hover:bg-hover hover:text-text-1"
              >
                <Icon name="chevronDown" size={12} />
                Show {g.items.length - items.length} more in{" "}
                {g.repoId != null ? (g.title.split("/")[1] ?? g.title) : g.title}
              </button>
            )}
            {framed && !shut && items.length >= g.items.length && <div className="h-1" />}
          </section>
        );
      })}
      {queue.groups.length > groupLimit && (
        <Button
          size="sm"
          tone="default"
          className="mx-3 my-3"
          onClick={() => setGroupLimit((n) => n + GROUP_PAGE)}
        >
          Show {Math.min(GROUP_PAGE, queue.groups.length - groupLimit)} more{" "}
          {queue.groups.length - groupLimit === 1 ? "group" : "groups"}
        </Button>
      )}
    </div>
  );
}
