import { type ReactNode, useLayoutEffect, useRef } from "react";
import { gsap } from "@/motion/gsap";
import { dur, moving } from "@/motion/level";

export function Stage({ sectionKey, children }: { sectionKey: string; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!root.current || !moving()) return;
    const tl = gsap.fromTo(
      root.current,
      { autoAlpha: 0 },
      { autoAlpha: 1, duration: dur(0.14), clearProps: "opacity,visibility" },
    );
    return () => {
      tl.kill();
    };
  }, [sectionKey]);
  return (
    <div ref={root} className="flex min-h-0 min-w-0 flex-1">
      {children}
    </div>
  );
}
