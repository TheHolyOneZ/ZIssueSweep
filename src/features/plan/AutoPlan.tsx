import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { go } from "@/app/nav";
import { useUi } from "@/app/stores";
import type { ItemSummary, Recipe } from "@/bindings";
import { act } from "@/data/act";
import { useSettings } from "@/data/hooks";
import { commands } from "@/data/ipc";
import { fullDay, planLabel } from "@/lib/day";
import { Button } from "@/ui/Button";
import { Field, Segmented } from "@/ui/Controls";
import { Dialog } from "@/ui/Dialog";
import { Empty, Skeleton } from "@/ui/Empty";
import { StateIcon } from "@/ui/State";
import { useActiveRecipe, useQueue } from "./data";
import { RecipeMenu } from "./Recipes";

const HORIZONS = [
  { value: "7", label: "This week" },
  { value: "14", label: "2 weeks" },
  { value: "28", label: "4 weeks" },
] as const;

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function workdayText(days: number[]): string {
  const sorted = [...days].sort((a, b) => a - b);
  if (sorted.join() === "1,2,3,4,5") return "Monday to Friday";
  if (sorted.length === 7) return "every day";
  return sorted.map((d) => DAY_NAMES[d - 1]).join(", ");
}

type Horizon = (typeof HORIZONS)[number]["value"];

function usePreview(open: boolean, horizon: Horizon) {
  const recipe = useActiveRecipe();
  const { data: queue } = useQueue(open ? recipe : undefined);
  const preview = useQuery({
    queryKey: ["zis", "planAuto", recipe, horizon],
    queryFn: () => commands.planAuto(recipe as Recipe, Number(horizon)),
    enabled: open && !!recipe,
    staleTime: 0,
    gcTime: 0,
  });
  return { queue, preview };
}

function Body({
  close,
  horizon,
  setHorizon,
  queue,
  preview,
}: {
  close: () => void;
  horizon: Horizon;
  setHorizon: (h: Horizon) => void;
} & ReturnType<typeof usePreview>) {
  const { data: settings } = useSettings();

  const byId = useMemo(() => {
    const m = new Map<number, ItemSummary>();
    for (const g of queue?.groups ?? []) for (const i of g.items) m.set(i.id, i);
    return m;
  }, [queue]);
  const days = useMemo(() => {
    const m = new Map<string, ItemSummary[]>();
    for (const e of preview.data ?? []) {
      const item = byId.get(e.itemId);
      if (!item) continue;
      m.set(e.day, [...(m.get(e.day) ?? []), item]);
    }
    return [...m.entries()];
  }, [preview.data, byId]);
  const count = preview.data?.length ?? 0;
  const unplanned = (queue?.groups ?? []).reduce((n, g) => n + g.items.filter((i) => !i.plan?.day).length, 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-end justify-between gap-3">
        <Field label="Order">
          <RecipeMenu size="md" />
        </Field>
        <Segmented label="How far ahead" value={horizon} onChange={setHorizon} options={[...HORIZONS]} />
      </div>
      <p className="text-sm text-text-3">
        Fills free slots with unplanned issues in this order: up to{" "}
        <span className="num font-[600] text-text-2">{settings?.planDailyLimit ?? 4}</span> a day,{" "}
        {workdayText(settings?.planWorkdays ?? [1, 2, 3, 4, 5])}. Days you already planned keep their issues.{" "}
        <button
          type="button"
          className="text-signal-text underline-offset-2 hover:underline"
          onClick={() => {
            close();
            go({ section: "settings", tab: "planning" });
          }}
        >
          Change the limit
        </button>
      </p>
      <div className="max-h-[46vh] min-h-40 overflow-y-auto rounded-md bg-sunken/60 p-2 shadow-[inset_0_0_0_1px_var(--line-1)]">
        {preview.isPending ? (
          <div className="flex flex-col gap-2 p-1">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : !count ? (
          <Empty
            icon="calendar"
            title={unplanned ? "No free slots in that range" : "Every issue already has a day"}
            body={
              unplanned
                ? "Each planning day is full. Look further ahead or raise the daily limit."
                : "Nothing in this order is left to plan."
            }
            className="py-8"
          />
        ) : (
          days.map(([day, items]) => {
            const when = planLabel(day);
            return (
              <section key={day} className="mb-2 last:mb-0">
                <h4 className="flex items-baseline gap-2 px-1.5 pt-1 pb-1 text-xs">
                  <span
                    className={
                      when.tone === "today" ? "font-[650] text-signal-text" : "font-[600] text-text-2"
                    }
                  >
                    {when.text}
                  </span>
                  <span className="text-text-4">{fullDay(day)}</span>
                </h4>
                {items.map((i) => (
                  <div key={i.id} className="flex items-center gap-2 rounded-xs px-1.5 py-1 text-sm">
                    <StateIcon item={i} size={14} />
                    <span className="min-w-0 flex-1 truncate text-text-1">{i.title}</span>
                    <span className="mono shrink-0 text-[11px] text-text-3">
                      {i.repoFullName.split("/")[1]} #{i.number}
                    </span>
                  </div>
                ))}
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}

export function AutoPlan() {
  const open = useUi((s) => s.overlay === "autoPlan");
  const close = useUi((s) => s.close);
  const [horizon, setHorizon] = useState<Horizon>("14");
  const { queue, preview } = usePreview(open, horizon);
  const [busy, setBusy] = useState(false);
  const count = preview.data?.length ?? 0;
  const apply = async () => {
    if (!preview.data?.length) return;
    setBusy(true);
    const ok = await act({ type: "planDays", entries: preview.data });
    setBusy(false);
    if (ok) {
      close();
      go({ section: "plan", tab: "calendar", item: null });
    }
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title="Auto-plan"
      description="Spread your queue over the coming days. You can undo it or drag things around afterwards."
      width={620}
      footer={
        <>
          <Button tone="quiet" onClick={close}>
            Cancel
          </Button>
          <Button tone="signal" icon="calendar" disabled={!count} loading={busy} onClick={apply}>
            {count ? `Plan ${count} ${count === 1 ? "issue" : "issues"}` : "Plan issues"}
          </Button>
        </>
      }
    >
      {open && (
        <Body close={close} horizon={horizon} setHorizon={setHorizon} queue={queue} preview={preview} />
      )}
    </Dialog>
  );
}
