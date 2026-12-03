import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { run } from "@/actions/run";
import { go, useNav } from "@/app/nav";
import { useSelection } from "@/app/stores";
import type { ItemSummary } from "@/bindings";
import { act } from "@/data/act";
import { queryClient } from "@/data/client";
import { useSettings } from "@/data/hooks";
import { listRef } from "@/features/item/listref";
import { Icon } from "@/icons/Icon";
import { addDays, fullDay, monthDay, parseDay, startOfWeek, today, weekday, weekdayShort } from "@/lib/day";
import { Draggable, Flip, gsap } from "@/motion/gsap";
import { dur, moving } from "@/motion/level";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cx";
import { IconButton } from "@/ui/IconButton";
import { CalendarCard } from "./CalendarCard";
import { narrowed, planKeys, useActiveRecipe, usePlanned, useQueue } from "./data";
import { IssuePanel, type PanelMode } from "./IssuePanel";
import { Slots } from "./Slots";

export function CalendarView() {
  const t = today();
  const [start, setStart] = useState(() => startOfWeek(t));
  const end = addDays(start, 6);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(start, i)), [start]);
  const { data: planned } = usePlanned(start, end);
  const recipe = useActiveRecipe();
  const [panelOpen, setPanelOpen] = useState(true);
  const [mode, setMode] = useState<PanelMode>("unplanned");
  const [filterText, setFilter] = useState("");
  const filter = useDeferredValue(filterText);
  const panelRecipe = useMemo(
    () =>
      mode === "closed"
        ? narrowed(recipe, "is:closed", filter)
        : mode === "unplanned"
          ? narrowed(recipe, "no:plan", filter)
          : narrowed(recipe, filter),
    [recipe, mode, filter],
  );
  const { data: queue, isFetching: panelLoading } = useQueue(panelOpen ? panelRecipe : undefined);
  const { data: settings } = useSettings();
  const limit = settings?.planDailyLimit ?? 4;
  const workdays = settings?.planWorkdays ?? [1, 2, 3, 4, 5];
  const focused = useSelection((s) => s.focused);
  const open = useNav((s) => s.route.item);
  const root = useRef<HTMLDivElement>(null);

  const byDay = useMemo(() => {
    const m = new Map<string, ItemSummary[]>(days.map((d) => [d, []]));
    for (const i of planned ?? []) if (i.plan?.day) m.get(i.plan.day)?.push(i);
    return m;
  }, [planned, days]);
  const tray = useMemo(() => {
    const all = (queue?.groups ?? []).flatMap((g) => g.items);
    return mode === "unplanned" ? all.filter((i) => !i.plan?.day) : all;
  }, [queue, mode]);
  const ids = useMemo(
    () => [
      ...days.flatMap((d) => byDay.get(d)?.map((i) => i.id) ?? []),
      ...(panelOpen ? tray.map((i) => i.id) : []),
    ],
    [days, byDay, tray, panelOpen],
  );
  useEffect(() => {
    listRef.key = null;
    listRef.ids = ids;
  }, [ids]);

  const flip = useRef<Flip.FlipState | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: plays the drop animation once the moved card has re-rendered
  useLayoutEffect(() => {
    const state = flip.current;
    if (!state || !root.current) return;
    flip.current = null;
    Flip.from(state, {
      targets: root.current.querySelectorAll("[data-card]"),
      duration: dur(0.34),
      ease: "sweep",
      absolute: true,
    });
  }, [planned, queue]);

  const live = useRef({ planned, tray, start, end });
  live.current = { planned, tray, start, end };

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const drops = () => [...el.querySelectorAll<HTMLElement>("[data-drop]")];
    const made = new WeakMap<HTMLElement, Draggable>();
    const all: Draggable[] = [];
    const reset = (card: HTMLElement) =>
      gsap.to(card, {
        x: 0,
        y: 0,
        scale: 1,
        rotation: 0,
        duration: moving() ? dur(0.32) : 0,
        ease: "back.out(1.6)",
        clearProps: "transform,zIndex",
      });
    const arm = (e: PointerEvent) => {
      const card = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-card]");
      if (!card || made.has(card)) return;
      const [d] = Draggable.create(card, {
        type: "x,y",
        zIndexBoost: true,
        minimumMovement: 6,
        onPress() {
          gsap.to(card, { scale: 1.03, rotation: -1.2, duration: 0.14 });
        },
        onDrag() {
          for (const z of drops()) z.dataset.over = this.hitTest(z, "35%") ? "1" : "";
        },
        onClick() {
          reset(card);
          if ((this.pointerEvent?.target as Element | null)?.closest("button")) return;
          const id = Number(card.dataset.card);
          useSelection.getState().setFocused(id);
          go({ item: id }, { replace: useNav.getState().route.item != null });
        },
        onRelease() {
          if (!this.isDragging) reset(card);
        },
        onDragEnd() {
          const zone = drops().find((z) => this.hitTest(z, "35%"));
          for (const z of drops()) z.dataset.over = "";
          if (!zone) return reset(card);
          const { planned, tray, start, end } = live.current;
          const day = zone.dataset.drop === "tray" ? null : (zone.dataset.drop ?? null);
          const id = Number(card.dataset.card);
          const item = [...(planned ?? []), ...tray].find((i) => i.id === id);
          if (!item || (item.plan?.day ?? null) === day) return reset(card);
          if (moving()) flip.current = Flip.getState(el.querySelectorAll("[data-card]"));
          gsap.set(card, { clearProps: "transform,zIndex" });
          const moved = {
            ...item,
            plan: { ...(item.plan ?? { rank: null, remindAt: null, hasNote: false }), day, hide: false },
          };
          queryClient.setQueryData<ItemSummary[]>(planKeys.between(start, end), (arr) => {
            const rest = (arr ?? []).filter((i) => i.id !== id);
            return day && day >= start && day <= end ? [...rest, moved] : rest;
          });
          void act({ type: "planDay", ids: [id], day, hide: false });
        },
      });
      if (d) {
        made.set(card, d);
        all.push(d);
      }
    };
    el.addEventListener("pointerover", arm);
    return () => {
      el.removeEventListener("pointerover", arm);
      for (const d of all) d.kill();
    };
  }, []);

  const weekLabel = `${monthDay(start)} to ${monthDay(end)}`;
  const thisWeek = start === startOfWeek(t);

  return (
    <div ref={root} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="chrome flex shrink-0 items-center gap-2 px-4 pt-3 pb-3">
        <IconButton
          icon="chevronLeft"
          label="Previous week"
          tone="default"
          size="sm"
          onClick={() => setStart(addDays(start, -7))}
        />
        <IconButton
          icon="chevronRight"
          label="Next week"
          tone="default"
          size="sm"
          onClick={() => setStart(addDays(start, 7))}
        />
        <Button size="sm" tone="quiet" disabled={thisWeek} onClick={() => setStart(startOfWeek(t))}>
          This week
        </Button>
        <span className="num ml-1 text-sm font-[600] text-text-1">{weekLabel}</span>
        <span className="flex-1" />
        <span className="text-xs text-text-3">Drag issues onto a day, or back to the issues panel</span>
        <Button size="sm" tone="signal" icon="calendar" onClick={() => run("plan.auto")}>
          Auto-plan
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 gap-2 overflow-x-auto px-4 pb-4">
        {panelOpen ? (
          <IssuePanel
            queue={queue}
            loading={panelLoading}
            mode={mode}
            setMode={setMode}
            filter={filterText}
            setFilter={setFilter}
            focused={focused ?? open}
            onCollapse={() => setPanelOpen(false)}
          />
        ) : (
          <button
            type="button"
            data-drop="tray"
            onClick={() => setPanelOpen(true)}
            aria-label="Show the issues panel"
            className="chrome flex w-10 shrink-0 flex-col items-center gap-2 rounded-lg bg-ground/50 pt-3 text-text-3 shadow-[inset_0_0_0_1px_var(--line-1)] hover:text-text-1 data-[over=1]:bg-signal-soft"
          >
            <Icon name="chevronRight" size={14} />
            <span className="text-xs font-[600] [writing-mode:vertical-rl]">Issues</span>
          </button>
        )}
        {days.map((d) => {
          const items = byDay.get(d) ?? [];
          const load = items.filter((i) => i.state === "open").length;
          const isToday = d === t;
          const past = d < t;
          const off = !workdays.includes(weekday(d));
          return (
            <section
              key={d}
              data-drop={d}
              aria-label={fullDay(d)}
              className={cn(
                "flex flex-col rounded-lg shadow-[inset_0_0_0_1px_var(--line-1)] transition-[background-color,box-shadow]",
                off && items.length === 0
                  ? "min-w-[104px] flex-[0.55] bg-sunken/40"
                  : off
                    ? "min-w-[150px] flex-1 bg-sunken/40"
                    : "min-w-[150px] flex-1 bg-ground/50",
                isToday && "shadow-[inset_0_0_0_1px_var(--signal-line)]",
                "data-[over=1]:bg-signal-soft data-[over=1]:shadow-[inset_0_0_0_1px_var(--signal-line)]",
              )}
            >
              <header className="chrome flex shrink-0 flex-col gap-1.5 px-3 pt-2.5 pb-2">
                <div className="flex items-baseline gap-2">
                  <span
                    className={cn(
                      "text-xs font-[600]",
                      isToday ? "text-signal-text" : past || off ? "text-text-4" : "text-text-3",
                    )}
                  >
                    {isToday ? "Today" : weekdayShort(d)}
                  </span>
                  <span
                    className={cn(
                      "counter text-xl leading-none",
                      isToday ? "text-text-1" : past ? "text-text-4" : "text-text-2",
                    )}
                  >
                    {parseDay(d).getDate()}
                  </span>
                  <span className="flex-1" />
                  {!off && (
                    <span
                      className={cn("num text-[11px]", items.length > limit ? "text-danger" : "text-text-4")}
                    >
                      {items.length}/{limit}
                    </span>
                  )}
                </div>
                {!off && <Slots open={load} done={items.length - load} limit={limit} size="sm" />}
              </header>
              <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-2 pb-2">
                {items.map((i) => (
                  <CalendarCard key={i.id} item={i} focused={(focused ?? open) === i.id} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
