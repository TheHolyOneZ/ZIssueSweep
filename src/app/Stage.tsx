import { type ReactNode, useLayoutEffect, useRef } from "react";
import { gsap } from "@/motion/gsap";
import { dur, flourish, moving } from "@/motion/level";

export function Stage({ sectionKey, children }: { sectionKey: string; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const scan = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!root.current || !moving()) return;
    const tl = gsap.timeline();
    if (flourish() && scan.current) {
      tl.fromTo(
        root.current,
        { clipPath: "inset(0 0 100% 0)" },
        { clipPath: "inset(0 0 0% 0)", duration: dur(0.3), ease: "scan", clearProps: "clipPath" },
        0,
      );
      tl.fromTo(
        scan.current,
        { top: "0%", autoAlpha: 1 },
        { top: "100%", duration: dur(0.3), ease: "scan" },
        0,
      ).set(scan.current, { autoAlpha: 0 });
    } else {
      tl.fromTo(
        root.current,
        { autoAlpha: 0 },
        { autoAlpha: 1, duration: dur(0.16), clearProps: "opacity,visibility" },
      );
    }
    return () => {
      tl.kill();
    };
  }, [sectionKey]);
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1">
      <div ref={root} className="flex min-h-0 min-w-0 flex-1">
        {children}
      </div>
      <div
        ref={scan}
        aria-hidden
        style={{ visibility: "hidden" }}
        className="pointer-events-none absolute inset-x-0 z-[20] h-px bg-signal shadow-[0_0_12px_2px_var(--signal-soft)]"
      />
    </div>
  );
}
