import { useMemo, useState } from "react";
import type { ItemSummary } from "@/bindings";
import { useSettings } from "@/data/hooks";
import * as ops from "@/features/item/ops";
import { Icon } from "@/icons/Icon";
import {
  addDays,
  dayAt,
  dayOf,
  daysBetween,
  fullDay,
  monthDay,
  parseDay,
  planLabel,
  startOfWeek,
  today,
  weekday,
  weekdayShort,
} from "@/lib/day";
import { Combo, type ComboItem } from "@/ui/Combo";
import { Switch } from "@/ui/Controls";
import { cn } from "@/ui/cx";
import { TimeField } from "@/ui/Fields";
import { IconButton } from "@/ui/IconButton";
import { usePlanned } from "./data";

interface Ctx {
  targets: number[];
  items: ItemSummary[];
}

function nextWorkday(from: string, workdays: number[]): string {
  for (let i = 0; i < 14; i++) {
    const d = addDays(from, i);
    if (workdays.includes(weekday(d))) return d;
  }
  return from;
}

function presets(workdays: number[]) {
  const t = today();
  const saturday = addDays(startOfWeek(t), 5);
  const monday = addDays(startOfWeek(t), 7);
  const list = [
    { id: "today", label: "Today", day: t, icon: "calendar" as const },
    { id: "tomorrow", label: "Tomorrow", day: addDays(t, 1), icon: "calendar" as const },
    {
      id: "workday",
      label: "Next workday",
      day: nextWorkday(addDays(t, 1), workdays),
      icon: "calendar" as const,
    },
    {
      id: "weekend",
      label: "This weekend",
      day: saturday > t ? saturday : addDays(saturday, 7),
      icon: "calendar" as const,
    },
    { id: "nextWeek", label: "Next week", day: monday, icon: "calendar" as const },
    { id: "twoWeeks", label: "In 2 weeks", day: addDays(monday, 7), icon: "calendar" as const },
  ];
  const seen = new Set<string>();
  return list.filter((p) => !seen.has(p.day) && seen.add(p.day));
}

function Month({
  picked,
  onPick,
  limit,
  workdays,
}: {
  picked: string | null;
  onPick: (day: string) => void;
  limit: number;
  workdays: number[];
}) {
  const t = today();
  const [month, setMonth] = useState(() => {
    const d = parseDay(picked ?? t);
    return dayOf(new Date(d.getFullYear(), d.getMonth(), 1));
  });
  const first = parseDay(month);
  const gridStart = startOfWeek(month);
  const days = useMemo(() => Array.from({ length: 42 }, (_, i) => addDays(gridStart, i)), [gridStart]);
  const { data: planned } = usePlanned(days[0]!, days[41]!);
  const load = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of planned ?? [])
      if (i.plan?.day && i.state === "open") m.set(i.plan.day, (m.get(i.plan.day) ?? 0) + 1);
    return m;
  }, [planned]);
  const title = first.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const shift = (n: number) => setMonth(dayOf(new Date(first.getFullYear(), first.getMonth() + n, 1)));
  const last = dayOf(new Date(first.getFullYear(), first.getMonth() + 1, 0));
  const rows = Math.ceil((daysBetween(gridStart, last) + 1) / 7);

  return (
    <div className="border-t border-line-1 px-2.5 pt-2 pb-2.5">
      <div className="flex items-center gap-1">
        <span className="flex-1 pl-1 text-xs font-[600] text-text-2">{title}</span>
        <IconButton icon="chevronLeft" label="Previous month" size="xs" onClick={() => shift(-1)} />
        <IconButton icon="chevronRight" label="Next month" size="xs" onClick={() => shift(1)} />
      </div>
      <div role="grid" aria-label={title} className="mt-1 grid grid-cols-7 gap-0.5">
        {days.slice(0, 7).map((d) => (
          <span key={d} className="pb-0.5 text-center text-[10.5px] text-text-4">
            {weekdayShort(d).slice(0, 2)}
          </span>
        ))}
        {days.slice(0, rows * 7).map((d) => {
          const inMonth = d.slice(0, 7) === month.slice(0, 7);
          const past = d < t;
          const n = load.get(d) ?? 0;
          const off = !workdays.includes(weekday(d));
          const full = n >= limit;
          return (
            <button
              key={d}
              type="button"
              disabled={past}
              onClick={() => onPick(d)}
              aria-label={`${fullDay(d)}${n ? `, ${n} planned` : ""}`}
              aria-pressed={picked === d}
              className={cn(
                "num relative flex h-8 flex-col items-center justify-center rounded-xs text-xs transition-colors",
                "hover:bg-hover disabled:pointer-events-none disabled:opacity-30",
                !inMonth && "text-text-4",
                inMonth && (off ? "text-text-3" : "text-text-1"),
                d === t && "font-[700] text-signal-text",
                picked === d && "bg-signal font-[650] text-signal-ink hover:bg-signal",
              )}
            >
              {parseDay(d).getDate()}
              {n > 0 && (
                <span className="absolute bottom-1 flex gap-px" aria-hidden>
                  {Array.from({ length: Math.min(n, 4) }, (_, i) => (
                    <span
                      key={i}
                      className={cn(
                        "h-[3px] w-[3px] rounded-full",
                        picked === d ? "bg-signal-ink" : full ? "bg-danger" : "bg-text-3",
                      )}
                    />
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function PlanPicker({ ctx, done }: { ctx: Ctx; done: () => void }) {
  const { data: settings } = useSettings();
  const workdays = settings?.planWorkdays ?? [1, 2, 3, 4, 5];
  const limit = settings?.planDailyLimit ?? 4;
  const current = ctx.items.length === 1 ? (ctx.items[0]?.plan ?? null) : null;
  const [hide, setHide] = useState(current?.hide ?? false);
  const [remind, setRemind] = useState(current?.remindAt != null && current.remindAt > Date.now());
  const [at, setAt] = useState(() => {
    if (current?.remindAt) {
      const d = new Date(current.remindAt);
      return d.getHours() * 60 + d.getMinutes();
    }
    return settings?.planMorningAt ?? 540;
  });
  const list = presets(workdays);
  const anyPlanned = ctx.items.some((i) => i.plan?.day);

  const apply = (day: string | null) => {
    done();
    void ops.plan(ctx.targets, day, hide);
    if (day && remind) void ops.remind(ctx.targets, dayAt(day, at));
    else if (!day || (!remind && ctx.items.some((i) => i.plan?.remindAt))) void ops.remind(ctx.targets, null);
  };

  const items: ComboItem[] = [
    ...list.map((p) => ({
      id: p.day,
      label: p.label,
      hint: p.id === "today" ? weekdayShort(p.day) : `${weekdayShort(p.day)}, ${monthDay(p.day)}`,
      icon: p.icon,
      checked: current?.day === p.day,
    })),
    ...(anyPlanned
      ? [{ id: "clear", label: "Remove from plan", icon: "close" as const, tone: "danger" as const }]
      : []),
  ];

  return (
    <div className="flex flex-col">
      {current?.day && (
        <div className="chrome flex items-center gap-2 px-3 pb-2 text-xs text-text-3">
          <Icon name="calendar" size={13} />
          Planned for{" "}
          {planLabel(current.day).text.toLowerCase() === "today" ? "today" : planLabel(current.day).text}
          {current.hide && ", hidden until then"}
        </div>
      )}
      <Combo search={false} items={items} onSelect={(it) => apply(it.id === "clear" ? null : it.id)} />
      <Month picked={current?.day ?? null} onPick={apply} limit={limit} workdays={workdays} />
      <div className="flex flex-col gap-2 border-t border-line-1 px-3 py-2.5">
        <div className="flex items-center gap-2.5 text-xs text-text-2">
          <Switch checked={hide} onChange={setHide} label="Hide until that day" />
          <span className="flex-1">Hide until that day</span>
        </div>
        <div className="flex items-center gap-2.5 text-xs text-text-2">
          <Switch checked={remind} onChange={setRemind} label="Remind me" />
          <span className="flex-1">Remind me at</span>
          <TimeField size="sm" label="Reminder time" minutes={at} disabled={!remind} onChange={setAt} />
        </div>
      </div>
    </div>
  );
}
