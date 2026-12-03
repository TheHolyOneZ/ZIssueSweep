import { useEffect, useMemo, useRef } from "react";
import { rootColor } from "@/app/look";
import { useSettings } from "@/data/hooks";
import { useMotionLevel } from "@/motion/level";
import ClickSpark, { type ClickSparkHandle } from "@/vendor/reactbits/ClickSpark/ClickSpark";

let handle: ClickSparkHandle | null = null;

export function sparkAt(target: Element | { x: number; y: number } | null | undefined) {
  if (!target || !handle) return;
  if ("getBoundingClientRect" in target) {
    const r = target.getBoundingClientRect();
    handle.spark(r.left + r.width / 2, r.top + r.height / 2);
  } else handle.spark(target.x, target.y);
}

export function sparkAction(action: string) {
  const el = document.querySelector(`[data-action="${action}"]`);
  if (el && el.getBoundingClientRect().width > 0) sparkAt(el);
}

export function SparkHost() {
  const ref = useRef<ClickSparkHandle>(null);
  const level = useMotionLevel();
  const { data: settings } = useSettings();
  // biome-ignore lint/correctness/useExhaustiveDependencies: the theme and signal change the resolved colors
  const colors = useMemo(
    () => [
      rootColor("--signal", "#FFB020"),
      rootColor("--signal-text", "#FFD27A"),
      rootColor("--text-1", "#E7EAF0"),
    ],
    [settings?.signal, settings?.theme],
  );
  useEffect(() => {
    handle = ref.current;
    return () => {
      handle = null;
    };
  }, []);
  return (
    <div className="pointer-events-none fixed inset-0 z-[95]" aria-hidden>
      <ClickSpark
        ref={ref}
        sparkColor={colors}
        sparkCount={10}
        sparkRadius={22}
        sparkSize={8}
        sparkWidth={1.6}
        duration={420}
        shape="line"
        easing="ease-out"
        disabled={level !== "full"}
      />
    </div>
  );
}
