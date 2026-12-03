import { useEffect, useRef, useState } from "react";
import { run } from "@/actions/run";
import { go, useNav } from "@/app/nav";
import { useLayout } from "@/app/stores";
import { useCounts } from "@/data/hooks";
import { BulkBar } from "@/features/inbox/BulkBar";
import { DetailPane } from "@/features/item/Detail";
import { listRef } from "@/features/item/listref";
import { Icon } from "@/icons/Icon";
import { cn } from "@/ui/cx";
import { SectionTitle } from "@/ui/Flair";
import { IconButton } from "@/ui/IconButton";
import { Splitter } from "@/ui/Splitter";
import { CalendarView } from "./CalendarView";
import { useActiveRecipe, useQueue } from "./data";
import { QueueView } from "./QueueView";
import { RecipeMenu } from "./Recipes";
import { TodayView } from "./TodayView";

type View = "today" | "queue" | "calendar";
const VIEWS: View[] = ["today", "queue", "calendar"];

const CTX = { scope: "all" as const, lens: "today" as const, q: "" };

function Header({ view }: { view: View }) {
  const { data: counts } = useCounts(CTX, []);
  const recipe = useActiveRecipe();
  const { data: queue } = useQueue(view === "today" ? undefined : recipe);
  const today = counts?.lenses.find((l) => l.lens === "today")?.count;
  return (
    <header className="chrome flex shrink-0 flex-col gap-2 px-4 pt-4 shadow-[inset_0_-1px_0_var(--line-1)]">
      <div className="flex min-h-9 items-center gap-3">
        <SectionTitle text="Plan" className="min-w-0 flex-1" />
        {view !== "calendar" && (
          <IconButton
            icon="calendar"
            label="Auto-plan the coming days"
            tone="default"
            action="plan.auto"
            onClick={() => run("plan.auto")}
          />
        )}
      </div>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2" data-tour="plan-views">
        <div role="tablist" aria-label="Plan view" className="-mb-px flex gap-1">
          {(
            [
              { value: "today", label: "Today", icon: "sun", count: today },
              { value: "queue", label: "Queue", icon: "list", count: queue?.total },
              { value: "calendar", label: "Calendar", icon: "calendar", count: undefined },
            ] as const
          ).map((t) => (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={view === t.value}
              onClick={() => go({ tab: t.value, item: null }, { replace: true })}
              className={cn(
                "relative flex h-10 items-center gap-2 rounded-t-sm px-3 text-[15px] font-[600] transition-colors",
                view === t.value
                  ? "text-text-1 after:absolute after:inset-x-2 after:bottom-0 after:h-[2px] after:rounded-full after:bg-signal"
                  : "text-text-3 hover:bg-hover hover:text-text-1",
              )}
            >
              <Icon name={t.icon} size={16} className={view === t.value ? "text-signal-text" : undefined} />
              {t.label}
              {t.count != null && <span className="num text-xs font-[550] text-text-3">{t.count}</span>}
            </button>
          ))}
        </div>
        {view === "queue" && (
          <div className="mb-1.5">
            <RecipeMenu />
          </div>
        )}
      </div>
    </header>
  );
}

function ListLayout({ view }: { view: View }) {
  const item = useNav((s) => s.route.item);
  const listWidth = useLayout((s) => s.listWidth);
  const setListWidth = useLayout((s) => s.setListWidth);
  const root = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(1400);
  useEffect(() => {
    const ro = new ResizeObserver(() => setW(root.current?.clientWidth ?? 1400));
    if (root.current) ro.observe(root.current);
    return () => ro.disconnect();
  }, []);
  const sheet = w < 1000;
  return (
    <div ref={root} className="relative flex min-h-0 min-w-0 flex-1">
      <section
        aria-label={view === "today" ? "Planned today" : "Queue"}
        style={{ width: sheet ? "100%" : listWidth }}
        className="relative flex min-h-0 shrink-0 flex-col"
      >
        <Header view={view} />
        {view === "today" ? <TodayView /> : <QueueView />}
        <BulkBar />
      </section>
      {!sheet && (
        <Splitter
          onResize={(dx) => setListWidth(useLayout.getState().listWidth + dx)}
          label="Resize the list"
        />
      )}
      {sheet ? (
        item != null && (
          <div className="absolute inset-0 z-[15] flex flex-col bg-panel">
            <DetailPane id={item} />
          </div>
        )
      ) : (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <DetailPane id={item} />
        </div>
      )}
    </div>
  );
}

function CalendarLayout() {
  const item = useNav((s) => s.route.item);
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <Header view="calendar" />
      <CalendarView />
      {item != null && (
        <aside
          aria-label="Open item"
          className="absolute inset-y-0 right-0 z-[15] flex w-[min(640px,62%)] flex-col bg-panel shadow-[-24px_0_48px_-24px_rgb(0_0_0/0.55),inset_1px_0_0_var(--line-2)]"
        >
          <DetailPane id={item} />
        </aside>
      )}
    </div>
  );
}

export function PlanScreen() {
  const tab = useNav((s) => s.route.tab);
  const view: View = VIEWS.includes(tab as View) ? (tab as View) : "today";
  useEffect(() => {
    listRef.lens = null;
    return () => {
      listRef.ids = [];
    };
  }, []);
  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-tl-lg bg-panel shadow-[inset_0_1px_0_var(--line-1),inset_1px_0_0_var(--line-1)]">
        {view === "calendar" ? <CalendarLayout /> : <ListLayout view={view} />}
      </div>
    </div>
  );
}
