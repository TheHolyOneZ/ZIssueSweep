import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { create } from "zustand";
import { primaryKey } from "@/actions/registry";
import { useHints } from "@/app/stores";
import { gsap } from "@/motion/gsap";
import { dur, moving } from "@/motion/level";
import { Button } from "@/ui/Button";
import { Kbd } from "@/ui/Kbd";
import { type Box, TargetLock } from "@/ui/TargetLock";
import { Ticks } from "@/ui/Ticks";
import { STEPS } from "./steps";

interface TourState {
  index: number | null;
  dir: 1 | -1;
  start: () => void;
  stop: () => void;
  to: (index: number) => void;
}

export const useTour = create<TourState>((set, get) => ({
  index: null,
  dir: 1,
  start: () => set({ index: 0, dir: 1 }),
  stop: () => {
    useHints.getState().done("tour");
    set({ index: null });
  },
  to: (index) => {
    const cur = get().index ?? 0;
    set({ index: Math.max(0, Math.min(STEPS.length - 1, index)), dir: index < cur ? -1 : 1 });
  },
}));

export const startTour = () => useTour.getState().start();

const CARD_W = 372;
const PAD = 8;

function visibleRect(selectors: string[] | undefined): DOMRect | null {
  for (const sel of selectors ?? []) {
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      const r = el.getBoundingClientRect();
      if (
        r.width > 4 &&
        r.height > 4 &&
        r.bottom > 0 &&
        r.right > 0 &&
        r.top < innerHeight &&
        r.left < innerWidth
      )
        return r;
    }
  }
  return null;
}

function placeCard(r: DOMRect | null, h: number) {
  const vw = innerWidth;
  const vh = innerHeight;
  const gap = 20;
  const m = 16;
  let x: number;
  let y: number;
  if (!r) {
    x = (vw - CARD_W) / 2;
    y = (vh - h) / 2;
  } else if (vw - r.right - gap >= CARD_W + m) {
    x = r.right + gap;
    y = r.top + r.height / 2 - h / 2;
  } else if (r.left - gap >= CARD_W + m) {
    x = r.left - gap - CARD_W;
    y = r.top + r.height / 2 - h / 2;
  } else if (vh - r.bottom - gap >= h + m) {
    x = r.left + r.width / 2 - CARD_W / 2;
    y = r.bottom + gap;
  } else if (r.top - gap >= h + m) {
    x = r.left + r.width / 2 - CARD_W / 2;
    y = r.top - gap - h;
  } else {
    x = r.right - CARD_W - 24;
    y = r.bottom - h - 24;
  }
  return {
    x: Math.round(Math.max(m, Math.min(vw - CARD_W - m, x))),
    y: Math.round(Math.max(m, Math.min(vh - h - m, y))),
  };
}

function findTarget(selectors: string[] | undefined, done: (r: DOMRect | null) => void) {
  if (!selectors?.length) {
    requestAnimationFrame(() => done(null));
    return () => {};
  }
  let frame = 0;
  let raf = 0;
  const tick = () => {
    const r = visibleRect(selectors);
    if (r || frame++ > 18) done(r);
    else raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(() => requestAnimationFrame(tick));
  return () => cancelAnimationFrame(raf);
}

export function Tour() {
  const index = useTour((s) => s.index);
  if (index == null) return null;
  return <TourOverlay index={index} />;
}

function TourOverlay({ index }: { index: number }) {
  const step = STEPS[index]!;
  const last = index === STEPS.length - 1;
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [ready, setReady] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const hole = useRef<SVGRectElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const placed = useRef(false);
  const titleId = useId();
  const bodyId = useId();
  const { to, stop } = useTour.getState();

  useEffect(() => {
    step.prepare?.();
    setReady(false);
    const cancel = findTarget(step.target, (r) => {
      if (!r && step.target?.length) {
        const { index: at, dir, to: move } = useTour.getState();
        if (at != null) move(at + dir);
        return;
      }
      setRect(r);
      setReady(true);
    });
    return cancel;
  }, [step]);

  useEffect(() => {
    if (!step.target?.length) return;
    const onResize = () => setRect(visibleRect(step.target));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [step]);

  useLayoutEffect(() => {
    if (!ready || !card.current || !hole.current) return;
    const h = card.current.offsetHeight;
    const pos = placeCard(rect, h);
    const spot = rect
      ? { x: rect.left - PAD, y: rect.top - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 }
      : { x: innerWidth / 2, y: innerHeight / 2, width: 0, height: 0 };
    const animate = placed.current && moving();
    if (animate) {
      gsap.to(card.current, { x: pos.x, y: pos.y, duration: dur(0.42), ease: "lock", overwrite: "auto" });
      gsap.to(hole.current, {
        attr: spot,
        duration: dur(0.42),
        ease: rect ? "lock" : "sweep",
        overwrite: "auto",
      });
    } else {
      gsap.set(card.current, { x: pos.x, y: pos.y });
      gsap.set(hole.current, { attr: spot });
      if (moving())
        gsap.fromTo(
          card.current,
          { autoAlpha: 0, scale: 0.96 },
          { autoAlpha: 1, scale: 1, duration: dur(0.3), ease: "sweep" },
        );
    }
    if (moving() && placed.current) {
      const parts = card.current.querySelectorAll("[data-tour-copy]");
      gsap.fromTo(
        parts,
        { autoAlpha: 0, y: 4 },
        { autoAlpha: 1, y: 0, duration: dur(0.26), stagger: 0.04, ease: "sweep" },
      );
    }
    placed.current = true;
    next.current?.focus({ preventScroll: true });
  }, [ready, rect]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        stop();
      } else if (e.key === "ArrowRight" || (e.key === "Enter" && !(e.target instanceof HTMLButtonElement))) {
        e.preventDefault();
        if (last) stop();
        else to(index + 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        to(index - 1);
      } else if (e.key === "Tab") {
        const focusable = card.current ? [...card.current.querySelectorAll<HTMLElement>("button")] : [];
        if (!focusable.length) return;
        e.preventDefault();
        const at = focusable.indexOf(document.activeElement as HTMLElement);
        focusable[(at + (e.shiftKey ? -1 : 1) + focusable.length) % focusable.length]!.focus();
      }
    };
    const swallow = (e: KeyboardEvent) => e.stopPropagation();
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", swallow, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", swallow, true);
    };
  }, [index, last, to, stop]);

  const box: Box | null = rect && ready ? { x: rect.left, y: rect.top, w: rect.width, h: rect.height } : null;
  const keys = (step.keys ?? [])
    .map((k) => ({ ...k, combo: primaryKey(k.action) }))
    .filter((k): k is typeof k & { combo: string } => !!k.combo);

  return (
    <div className="fixed inset-0 z-[120]" data-tour-overlay>
      <svg className="absolute inset-0 h-full w-full" aria-hidden="true">
        <defs>
          <mask id="tour-hole">
            <rect width="100%" height="100%" fill="white" />
            <rect ref={hole} rx="10" fill="black" />
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="var(--sunken)" fillOpacity="0.72" mask="url(#tour-hole)" />
      </svg>
      <TargetLock box={box} pad={PAD + 2} />
      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        style={{ width: CARD_W, visibility: ready ? undefined : "hidden" }}
        className="absolute top-0 left-0 flex flex-col gap-3 rounded-lg bg-raised p-5 shadow-lift ring-1 ring-line-2"
      >
        <div className="flex items-center gap-3" data-tour-copy>
          <Ticks
            value={(index + 1) / STEPS.length}
            count={STEPS.length}
            height={6}
            className="flex-1"
            stretch
          />
          <span className="num shrink-0 text-xs text-text-3">
            {index + 1} of {STEPS.length}
          </span>
        </div>
        <h2 id={titleId} className="text-xl font-[700] text-text-1 [font-stretch:76%]" data-tour-copy>
          {step.title}
        </h2>
        <p id={bodyId} className="text-sm leading-relaxed text-text-2" data-tour-copy>
          {step.body}
        </p>
        {keys.length > 0 && (
          <ul className="flex flex-wrap gap-x-4 gap-y-1.5" data-tour-copy>
            {keys.map((k) => (
              <li key={k.action} className="flex items-center gap-1.5 text-xs text-text-3">
                <Kbd keys={k.combo} />
                {k.label}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-1 flex items-center gap-2">
          {!last && (
            <Button size="sm" tone="quiet" onClick={stop}>
              Skip tour
            </Button>
          )}
          <span className="flex-1" />
          {index > 0 && (
            <Button size="sm" icon="chevronLeft" onClick={() => to(index - 1)}>
              Back
            </Button>
          )}
          <Button
            ref={next}
            size="sm"
            tone="signal"
            iconRight={last ? undefined : "chevronRight"}
            onClick={() => (last ? stop() : to(index + 1))}
          >
            {last ? "Start sweeping" : index === 0 ? "Show me" : "Next"}
          </Button>
        </div>
      </div>
    </div>
  );
}
