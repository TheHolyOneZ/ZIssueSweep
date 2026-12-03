import { useEffect, useMemo, useRef } from "react";
import { primaryKey } from "@/actions/registry";
import { run } from "@/actions/run";
import { go } from "@/app/nav";
import type { ItemSummary } from "@/bindings";
import { useSettings } from "@/data/hooks";
import { listRef } from "@/features/item/listref";
import { daysBetween, fullDay, today } from "@/lib/day";
import { Button } from "@/ui/Button";
import { Empty, Skeleton } from "@/ui/Empty";
import { TargetLock } from "@/ui/TargetLock";
import { usePlanned } from "./data";
import { PlanRow, useLockBox } from "./PlanList";
import { Slots } from "./Slots";

function Section({
  title,
  hint,
  items,
  ids,
}: {
  title: string;
  hint?: string;
  items: ItemSummary[];
  ids: number[];
}) {
  if (!items.length) return null;
  return (
    <section className="mb-3">
      <h3 className="chrome flex items-baseline gap-2 px-3 pt-2 pb-1 text-xs font-[650] text-text-2">
        {title}
        <span className="num font-[500] text-text-4">{items.length}</span>
        {hint && <span className="font-[450] text-text-3">{hint}</span>}
      </h3>
      {items.map((item) => (
        <PlanRow key={item.id} item={item} ids={ids} />
      ))}
    </section>
  );
}

export function TodayView() {
  const t = today();
  const { data: items, isPending } = usePlanned("1970-01-01", t);
  const { data: settings } = useSettings();
  const limit = settings?.planDailyLimit ?? 4;
  const scroller = useRef<HTMLDivElement>(null);

  const {
    late,
    today: now,
    done,
  } = useMemo(() => {
    const now = Date.now();
    const all = (items ?? []).filter((i) => i.snoozedUntil == null || i.snoozedUntil <= now);
    return {
      late: all.filter((i) => i.state === "open" && (i.plan?.day ?? t) < t),
      today: all.filter((i) => i.state === "open" && i.plan?.day === t),
      done: all.filter((i) => i.state !== "open" && i.plan?.day === t),
    };
  }, [items, t]);
  const ids = useMemo(() => [...late, ...now, ...done].map((i) => i.id), [late, now, done]);
  useEffect(() => {
    listRef.key = null;
    listRef.ids = ids;
  }, [ids]);
  const box = useLockBox(scroller, ids, items);

  const oldestLate = late.reduce((m, i) => Math.max(m, daysBetween(i.plan?.day ?? t, t)), 0);
  const plannedToday = now.length + done.length;

  return (
    <>
      <div className="chrome flex shrink-0 items-center gap-3 px-4 pt-4 pb-3">
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-[650] text-text-1">{fullDay(t)}</div>
          <div className="num mt-0.5 text-xs text-text-3">
            {plannedToday} of {limit} planned
            {done.length > 0 && `, ${done.length} done`}
          </div>
        </div>
        <Slots open={now.length} done={done.length} limit={limit} className="w-36" />
      </div>
      <div ref={scroller} data-list className="relative min-h-0 flex-1 overflow-y-auto px-2 pb-20">
        {isPending && !items ? (
          <div className="flex flex-col gap-2 px-2 pt-1">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-16" />
            ))}
          </div>
        ) : ids.length === 0 ? (
          <Empty
            icon="calendar"
            title="Nothing planned for today"
            body={
              <>
                Press <kbd className="kbd">{primaryKey("item.plan")?.toUpperCase() ?? "P"}</kbd> on any issue
                to plan it, or let auto-plan fill the coming days from your queue.
              </>
            }
            action={
              <div className="flex gap-2">
                <Button size="sm" icon="list" onClick={() => go({ tab: "queue" }, { replace: true })}>
                  Open the queue
                </Button>
                <Button size="sm" tone="signal" icon="calendar" onClick={() => run("plan.auto")}>
                  Auto-plan
                </Button>
              </div>
            }
            className="pt-16"
          />
        ) : (
          <>
            <TargetLock box={box} />
            <Section
              title="Carried over"
              hint={oldestLate > 1 ? `up to ${oldestLate} days late` : undefined}
              items={late}
              ids={ids}
            />
            <Section title="Today" items={now} ids={ids} />
            <Section title="Done today" items={done} ids={ids} />
          </>
        )}
      </div>
    </>
  );
}
