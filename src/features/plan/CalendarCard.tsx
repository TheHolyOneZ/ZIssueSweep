import { useSelection, useUi } from "@/app/stores";
import type { ItemSummary } from "@/bindings";
import { Icon } from "@/icons/Icon";
import { hueVars } from "@/lib/color";
import { cn } from "@/ui/cx";
import { StateIcon } from "@/ui/State";
import { PlanChip } from "./PlanChip";

export function planFrom(el: HTMLElement, id: number) {
  const sel = useSelection.getState();
  if (sel.selected.size) sel.clear();
  sel.setFocused(id);
  useUi.getState().open("plan", el);
}

export function CalendarCard({
  item,
  focused,
  showDay,
  hideRepo,
}: {
  item: ItemSummary;
  focused: boolean;
  showDay?: boolean;
  hideRepo?: boolean;
}) {
  const name = item.repoFullName.split("/")[1] ?? item.repoFullName;
  const done = item.state !== "open";
  const chip = item.plan && (showDay ? item.plan : { ...item.plan, day: null });
  return (
    <div
      data-card={item.id}
      data-plan-row={item.id}
      style={hueVars(item.repoHue)}
      className={cn(
        "group/card relative cursor-grab rounded-md bg-raised px-2.5 py-2 transition-shadow active:cursor-grabbing",
        "hover:shadow-[inset_0_0_0_1px_var(--line-3)]",
        focused && "shadow-[inset_0_0_0_1.5px_var(--focus-line)]",
        done && "opacity-60",
      )}
    >
      <div className="ref flex min-w-0 items-center gap-1.5 pr-6 leading-4">
        <StateIcon item={item} size={12} quiet />
        <span className="shrink-0 text-text-3">#{item.number}</span>
        {!hideRepo && (
          <span className="min-w-0 truncate text-text-2" title={item.repoFullName}>
            {name}
          </span>
        )}
      </div>
      <div
        className={cn(
          "mt-1 line-clamp-2 text-[12.5px] leading-[1.35]",
          done ? "text-text-3 line-through decoration-text-4" : "text-text-1",
        )}
      >
        {item.title}
      </div>
      {chip && <PlanChip plan={chip} className="mt-1.5" />}
      <button
        type="button"
        aria-label={`Plan ${item.repoFullName}#${item.number} for a day`}
        title="Plan for a day"
        onClick={(e) => {
          e.stopPropagation();
          planFrom(e.currentTarget, item.id);
        }}
        className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-xs text-text-3 opacity-0 transition-opacity hover:bg-hover hover:text-text-1 focus-visible:opacity-100 group-hover/card:opacity-100"
      >
        <Icon name="calendar" size={13} />
      </button>
    </div>
  );
}
