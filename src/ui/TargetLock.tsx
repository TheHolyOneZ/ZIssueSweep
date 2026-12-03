import { useLayoutEffect, useRef } from "react";
import { useLook } from "@/app/look";
import type { FocusStyle } from "@/bindings";
import { gsap } from "@/motion/gsap";
import { dur, moving } from "@/motion/level";
import { cn } from "./cx";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const ARM = 9;

export function TargetLock({
  box,
  pad = 3,
  className,
  dim,
  variant,
}: {
  box: Box | null;
  pad?: number;
  className?: string;
  dim?: boolean;
  variant?: FocusStyle;
}) {
  const setting = useLook((s) => s.focus);
  const look = variant ?? setting;
  if (look === "tint") return null;
  return look === "brackets" ? (
    <Brackets box={box} pad={pad} className={className} dim={dim} />
  ) : (
    <Outline box={box} pad={pad} className={className} dim={dim} />
  );
}

interface Props {
  box: Box | null;
  pad: number;
  className?: string;
  dim?: boolean;
}

function Outline({ box, pad, className, dim }: Props) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!box) {
      gsap.to(el, { autoAlpha: 0, duration: dur(0.12) });
      shown.current = false;
      return;
    }
    const to = { x: box.x - pad, y: box.y - pad, width: box.w + pad * 2, height: box.h + pad * 2 };
    if (shown.current && moving())
      gsap.to(el, { ...to, autoAlpha: 1, duration: dur(0.22), ease: "sweep", overwrite: "auto" });
    else if (moving())
      gsap.fromTo(el, { ...to, autoAlpha: 0 }, { autoAlpha: 1, duration: dur(0.16), overwrite: "auto" });
    else gsap.set(el, { ...to, autoAlpha: 1, overwrite: true });
    shown.current = true;
  }, [box?.x, box?.y, box?.w, box?.h, pad, box]);
  return (
    <div aria-hidden className={cn("pointer-events-none absolute inset-0 z-[3] overflow-visible", className)}>
      <span
        ref={ref}
        style={{ visibility: "hidden" }}
        className={cn(
          "absolute top-0 left-0 rounded-[8px] shadow-[inset_0_0_0_1.5px_var(--signal-line),0_0_0_3px_var(--signal-soft)] transition-opacity duration-200",
          dim && "opacity-35",
        )}
      />
    </div>
  );
}

function Brackets({ box, pad, className, dim }: Props) {
  const refs = useRef<(HTMLSpanElement | null)[]>([]);
  const shown = useRef(false);
  useLayoutEffect(() => {
    const els = refs.current.filter(Boolean) as HTMLSpanElement[];
    if (els.length !== 4) return;
    if (!box) {
      gsap.to(els, { autoAlpha: 0, duration: dur(0.12) });
      shown.current = false;
      return;
    }
    const x0 = box.x - pad;
    const y0 = box.y - pad;
    const x1 = box.x + box.w + pad - ARM;
    const y1 = box.y + box.h + pad - ARM;
    const targets = [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ];
    const animate = shown.current && moving();
    els.forEach((el, i) => {
      const t = targets[i]!;
      if (animate)
        gsap.to(el, { x: t.x, y: t.y, autoAlpha: 1, duration: dur(0.26), ease: "lock", overwrite: "auto" });
      else {
        gsap.set(el, { x: t.x, y: t.y, overwrite: true });
        if (moving()) {
          const cx = box.x + box.w / 2 - ARM / 2;
          const cy = box.y + box.h / 2 - ARM / 2;
          gsap.fromTo(
            el,
            { x: (t.x + cx) / 2, y: (t.y + cy) / 2, autoAlpha: 0 },
            { x: t.x, y: t.y, autoAlpha: 1, duration: dur(0.3), ease: "lock" },
          );
        } else gsap.set(el, { autoAlpha: 1 });
      }
    });
    shown.current = true;
  }, [box?.x, box?.y, box?.w, box?.h, pad, box]);
  const corner = [
    "border-t border-l rounded-tl-[3px]",
    "border-t border-r rounded-tr-[3px]",
    "border-b border-r rounded-br-[3px]",
    "border-b border-l rounded-bl-[3px]",
  ];
  return (
    <div aria-hidden className={cn("pointer-events-none absolute inset-0 z-[3] overflow-visible", className)}>
      {corner.map((c, i) => (
        <span
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          style={{ width: ARM, height: ARM, visibility: "hidden" }}
          className={cn(
            "absolute top-0 left-0 border-[1.5px] border-signal transition-opacity duration-200",
            c,
            dim && "opacity-35",
          )}
        />
      ))}
    </div>
  );
}
