import type { ItemKind, ItemState, ItemSummary, StateReason } from "@/bindings";
import { Icon, type IconName } from "@/icons/Icon";
import { cn } from "./cx";

export function stateLook(
  kind: ItemKind,
  state: ItemState,
  reason: StateReason | null,
  draft = false,
): { icon: IconName; color: string; label: string } {
  if (kind === "pr") {
    if (state === "merged") return { icon: "prMerged", color: "text-done", label: "Merged" };
    if (state === "closed") return { icon: "prClosed", color: "text-danger", label: "Closed" };
    if (draft) return { icon: "prDraft", color: "text-idle", label: "Draft" };
    return { icon: "prOpen", color: "text-open", label: "Open" };
  }
  if (state === "open") return { icon: "issueOpen", color: "text-open", label: "Open" };
  if (reason === "notPlanned" || reason === "duplicate")
    return {
      icon: "notPlanned",
      color: "text-idle",
      label: reason === "duplicate" ? "Duplicate" : "Not planned",
    };
  return { icon: "issueClosed", color: "text-done", label: "Completed" };
}

export function StateIcon({
  item,
  size = 16,
  className,
}: {
  item: Pick<ItemSummary, "kind" | "state" | "stateReason"> & { pr?: ItemSummary["pr"] };
  size?: number;
  className?: string;
}) {
  const look = stateLook(item.kind, item.state, item.stateReason, item.pr?.draft);
  return (
    <Icon
      name={look.icon}
      size={size}
      className={cn("shrink-0", look.color, className)}
      aria-label={look.label}
    />
  );
}

export function StatePill({ item }: { item: Pick<ItemSummary, "kind" | "state" | "stateReason" | "pr"> }) {
  const look = stateLook(item.kind, item.state, item.stateReason, item.pr?.draft);
  return (
    <span
      data-state-pill
      className={cn(
        "chrome inline-flex h-6 items-center gap-1.5 rounded-full pr-2.5 pl-1.5 text-xs font-[600] [font-stretch:90%]",
        look.color,
        "bg-[color-mix(in_oklab,currentColor_13%,transparent)] shadow-[inset_0_0_0_1px_color-mix(in_oklab,currentColor_30%,transparent)]",
      )}
    >
      <Icon name={look.icon} size={14} />
      {look.label}
    </span>
  );
}
