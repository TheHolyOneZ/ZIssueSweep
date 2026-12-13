import { useLayoutEffect, useRef } from "react";
import { primaryKey } from "@/actions/registry";
import { canRun, currentCtx, run } from "@/actions/run";
import { useSelection } from "@/app/stores";
import { gsap } from "@/motion/gsap";
import { dur, moving } from "@/motion/level";
import { Button } from "@/ui/Button";
import { IconButton } from "@/ui/IconButton";

export function BulkBar() {
  const count = useSelection((s) => s.selected.size);
  const el = useRef<HTMLDivElement>(null);
  const shown = useRef(false);
  useLayoutEffect(() => {
    if (!el.current) return;
    const on = count > 0;
    if (on === shown.current) return;
    shown.current = on;
    if (!moving()) {
      gsap.set(el.current, { autoAlpha: on ? 1 : 0, y: 0 });
      return;
    }
    gsap.to(
      el.current,
      on
        ? { autoAlpha: 1, y: 0, duration: dur(0.3), ease: "sweep" }
        : { autoAlpha: 0, y: 14, duration: dur(0.16), ease: "power2.in" },
    );
  }, [count]);
  const ctx = currentCtx();
  const off = (id: string) => count > 0 && !canRun(id, ctx);
  return (
    <div
      ref={el}
      style={{ visibility: "hidden", opacity: 0, transform: "translateY(14px)" }}
      className="chrome absolute inset-x-3 bottom-3 z-[10] flex items-center gap-1 rounded-md bg-raised p-1.5 pl-3 shadow-lift ring-1 ring-line-2"
      role="toolbar"
      aria-label="Bulk actions"
    >
      <span className="mr-auto text-sm font-[600] text-text-1">
        <span className="counter text-signal-text">{count}</span> selected
      </span>
      <Button
        size="sm"
        tone="signal"
        icon="sweep"
        action="item.sweep"
        keys={primaryKey("item.sweep")}
        onClick={() => run("item.sweep")}
      >
        Sweep
      </Button>
      <IconButton
        icon="snooze"
        label="Snooze"
        tipKeys={primaryKey("item.snooze")}
        size="sm"
        tone="default"
        action="item.snooze"
        onClick={() => run("item.snooze")}
      />
      <IconButton
        icon="label"
        label="Labels"
        tipKeys={primaryKey("item.label")}
        size="sm"
        tone="default"
        action="item.label"
        disabled={off("item.label")}
        onClick={() => run("item.label")}
      />
      <IconButton
        icon="assign"
        label="Assignees"
        tipKeys={primaryKey("item.assign")}
        size="sm"
        tone="default"
        action="item.assign"
        disabled={off("item.assign")}
        onClick={() => run("item.assign")}
      />
      <IconButton
        icon="issueClosed"
        label="Close"
        tipKeys={primaryKey("item.close")}
        size="sm"
        tone="default"
        action="item.close"
        disabled={off("item.close")}
        onClick={() => run("item.close")}
      />
      <IconButton
        icon="x"
        label="Clear selection"
        tipKeys="escape"
        size="sm"
        onClick={() => useSelection.getState().clear()}
      />
    </div>
  );
}
