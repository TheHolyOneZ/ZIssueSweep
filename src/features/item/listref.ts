import { Flip, gsap } from "@/motion/gsap";
import { dur, moving } from "@/motion/level";

export const listRef: { key: readonly unknown[] | null; ids: number[]; lens: string | null } = {
  key: null,
  ids: [],
  lens: null,
};

const burst = { last: 0, rapid: false };

export function markNav() {
  const now = performance.now();
  burst.rapid = now - burst.last < 380;
  burst.last = now;
}

export function skimming() {
  return burst.rapid && performance.now() - burst.last < 380;
}

let openTimer: number | null = null;
let pendingOpen: (() => void) | null = null;
let lastMove = 0;

export function openSoon(open: () => void) {
  const now = performance.now();
  const gap = now - lastMove;
  lastMove = now;
  if (openTimer != null) window.clearTimeout(openTimer);
  openTimer = null;
  pendingOpen = null;
  if (gap >= 250) {
    open();
    return;
  }
  pendingOpen = open;
  openTimer = window.setTimeout(flushOpen, gap < 90 ? 90 : 140);
}

export function flushOpen() {
  if (openTimer != null) window.clearTimeout(openTimer);
  openTimer = null;
  const open = pendingOpen;
  pendingOpen = null;
  open?.();
}

let pending: Flip.FlipState | null = null;

export function captureFlip() {
  if (!moving()) return;
  const rows = document.querySelectorAll<HTMLElement>("[data-list] [data-row-id]");
  if (rows.length) pending = Flip.getState(rows);
}

export function playFlip() {
  if (!pending) return;
  const state = pending;
  pending = null;
  const rows = document.querySelectorAll<HTMLElement>("[data-list] [data-row-id]");
  Flip.from(state, {
    targets: rows,
    duration: dur(0.32),
    ease: "sweep",
    absolute: false,
    simple: true,
    prune: true,
  });
}

export function rowEl(id: number): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-row-id="${id}"]`);
}

export type ExitKind = "sweep" | "snooze" | "close" | "fade";

export function animateOut(ids: number[], kind: ExitKind): Promise<void> {
  const els = ids.map(rowEl).filter(Boolean) as HTMLElement[];
  if (!els.length || !moving()) return Promise.resolve();
  return new Promise((resolve) => {
    const tl = gsap.timeline({ onComplete: () => resolve() });
    if (kind === "sweep") {
      for (const el of els) {
        const scan = el.querySelector<HTMLElement>("[data-scan]");
        tl.fromTo(
          el,
          { clipPath: "inset(0 0 0 0%)" },
          { clipPath: "inset(0 0 0 100%)", duration: dur(0.26), ease: "power2.in" },
          0,
        );
        if (scan)
          tl.fromTo(
            scan,
            { left: "0%", autoAlpha: 1 },
            { left: "100%", duration: dur(0.26), ease: "power2.in" },
            0,
          );
      }
    } else if (kind === "snooze") {
      tl.to(els, { x: -36, autoAlpha: 0, duration: dur(0.22), ease: "power2.in" });
    } else if (kind === "close") {
      tl.to(els, {
        scale: 0.98,
        autoAlpha: 0,
        duration: dur(0.2),
        ease: "power2.in",
        transformOrigin: "50% 50%",
      });
    } else {
      tl.to(els, { autoAlpha: 0, duration: dur(0.16) });
    }
    setTimeout(resolve, 420);
  });
}

export function resetRows(ids: number[]) {
  for (const el of ids.map(rowEl))
    if (el) gsap.set(el, { clearProps: "clipPath,transform,opacity,visibility" });
}
