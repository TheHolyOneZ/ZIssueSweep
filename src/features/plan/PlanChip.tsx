import type { PlanInfo } from "@/bindings";
import { Icon } from "@/icons/Icon";
import { fullDay, planLabel } from "@/lib/day";
import { cn } from "@/ui/cx";

const TONE = {
  late: "text-danger",
  today: "text-signal-text font-[650]",
  soon: "text-text-2",
  later: "text-text-3",
} as const;

export function PlanChip({ plan, long, className }: { plan: PlanInfo; long?: boolean; className?: string }) {
  const when = plan.day ? planLabel(plan.day) : null;
  const reminder = plan.remindAt != null && plan.remindAt > Date.now();
  if (!when && !plan.hasNote && !reminder) return null;
  return (
    <span className={cn("flex shrink-0 items-center gap-1.5 text-xs", className)}>
      {when && plan.day && (
        <span
          className={cn("num flex items-center gap-1 [font-stretch:90%]", TONE[when.tone])}
          title={`Planned for ${fullDay(plan.day)}${plan.hide ? ", hidden until then" : ""}`}
        >
          <Icon name="calendar" size={13} />
          {long ? when.text : when.short}
        </span>
      )}
      {reminder && (
        <Icon
          name="bell"
          size={13}
          className="text-text-3"
          aria-label={`Reminder at ${new Date(plan.remindAt!).toLocaleString()}`}
        />
      )}
      {plan.hasNote && <Icon name="note" size={13} className="text-text-3" aria-label="Has your note" />}
    </span>
  );
}
