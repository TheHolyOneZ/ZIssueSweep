import { type ReactNode, type RefObject, useLayoutEffect, useState } from "react";
import { go, useNav } from "@/app/nav";
import { useSelection } from "@/app/stores";
import type { ItemSummary } from "@/bindings";
import { prefetchDetails, useSettings } from "@/data/hooks";
import { ROW_H, Row } from "@/features/inbox/Row";
import * as ops from "@/features/item/ops";
import { Icon } from "@/icons/Icon";
import { snoozePresets } from "@/lib/time";
import { cn } from "@/ui/cx";
import type { Box } from "@/ui/TargetLock";
import { useStable } from "@/ui/useStable";

const toggleSelected = (id: number) => useSelection.getState().toggle(id);

export function useRowHandlers(ids: number[]) {
  const onPick = useStable((id: number, e: React.MouseEvent) => {
    const sel = useSelection.getState();
    if (e.shiftKey) sel.selectRange(ids, id);
    else if (e.ctrlKey || e.metaKey) sel.toggle(id);
    else {
      if (sel.selected.size) sel.clear();
      sel.setFocused(id);
      go({ item: id }, { replace: useNav.getState().route.item != null });
    }
  });
  const onSwipe = useStable((id: number, dir: "right" | "left") => {
    if (dir === "right") void ops.sweep([id]);
    else void ops.snooze([id], snoozePresets()[1]!.until);
  });
  return { onPick, onSwipe, onToggle: toggleSelected };
}

export function useLockBox(container: RefObject<HTMLElement | null>, ids: number[], extra: unknown = null) {
  const focused = useSelection((s) => s.focused);
  const open = useNav((s) => s.route.item);
  const target = focused ?? open;
  const [box, setBox] = useState<Box | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `extra` is the list data; rows move when it changes
  useLayoutEffect(() => {
    const c = container.current;
    if (!c || target == null || !ids.includes(target)) {
      setBox(null);
      return;
    }
    const el = c.querySelector<HTMLElement>(`[data-plan-row="${target}"]`);
    if (!el) {
      setBox(null);
      return;
    }
    const cr = c.getBoundingClientRect();
    const r = (el.querySelector<HTMLElement>("[data-row-id]") ?? el).getBoundingClientRect();
    setBox({
      x: r.left - cr.left + c.scrollLeft,
      y: r.top - cr.top + c.scrollTop,
      w: r.width,
      h: r.height,
    });
    el.scrollIntoView({ block: "nearest" });
    const i = ids.indexOf(target);
    prefetchDetails([ids[i + 1], ids[i - 1], ids[i + 2]]);
  }, [target, ids, extra, container]);
  return box;
}

export function PlanRow({
  item,
  ids,
  after,
  hideRepo,
  grip,
}: {
  item: ItemSummary;
  ids: number[];
  after?: ReactNode;
  hideRepo?: boolean;
  grip?: boolean;
}) {
  const { data: settings } = useSettings();
  const density = settings?.density ?? "cozy";
  const focused = useSelection((s) => s.focused === item.id);
  const selected = useSelection((s) => s.selected.has(item.id));
  const selecting = useSelection((s) => s.selected.size > 0);
  const open = useNav((s) => s.route.item === item.id);
  const { onPick, onSwipe, onToggle } = useRowHandlers(ids);
  return (
    <div
      data-plan-row={item.id}
      style={{ height: ROW_H[density], padding: grip ? "2px 0 2px 20px" : "2px 0" }}
      className="group/prow relative"
    >
      {grip && (
        <span
          data-grip
          title="Drag to change your order"
          aria-hidden
          className={cn(
            "absolute inset-y-1 left-0 grid w-5 cursor-grab justify-items-center rounded-sm text-text-3 opacity-0 transition-opacity group-hover/prow:opacity-100 hover:bg-hover hover:text-text-1 active:cursor-grabbing active:bg-press",
            density === "compact" ? "items-center" : "items-start pt-[7px]",
          )}
        >
          <Icon name="grip" size={16} />
        </span>
      )}
      <Row
        item={item}
        density={density}
        focused={focused}
        open={open}
        selected={selected}
        selecting={selecting}
        fresh={false}
        onPick={onPick}
        onToggle={onToggle}
        onSwipe={onSwipe}
        hideRepo={hideRepo}
      />
      {after}
    </div>
  );
}
