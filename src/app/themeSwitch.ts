import type { Theme } from "@/bindings";
import { saveSettings } from "@/data/settings";
import { gsap } from "@/motion/gsap";
import { dur, moving } from "@/motion/level";
import { toneOf } from "./look";

type ViewTransitionDoc = Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } };

const GROUND = {
  night: "#0B1018",
  blackout: "#000000",
  dusk: "#1A1F29",
  forest: "#08110D",
  contrast: "#000000",
  day: "#EDF0F4",
  sepia: "#EBE3D3",
} as const;

export type Palette = Exclude<Theme, "system">;
const chromium = typeof navigator !== "undefined" && /\b(Chrome|Chromium|Edg)\//.test(navigator.userAgent);

export function resolveTheme(theme: Theme): Palette {
  if (theme !== "system") return theme;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "night" : "day";
}

export function switchTheme(next: Theme, origin?: { x: number; y: number }): void {
  const root = document.documentElement;
  const resolved = resolveTheme(next);
  const apply = () => {
    root.dataset.theme = resolved;
    root.dataset.tone = toneOf(resolved);
    void saveSettings({ theme: next });
  };
  if (!moving() || root.dataset.theme === resolved) {
    apply();
    return;
  }
  const x = origin?.x ?? window.innerWidth - 120;
  const y = origin?.y ?? 20;
  const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const doc = document as ViewTransitionDoc;
  if (chromium && doc.startViewTransition) {
    const transition = doc.startViewTransition(apply);
    void transition.ready.then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
        {
          duration: dur(0.6) * 1000,
          easing: "cubic-bezier(0.12, 0.9, 0.24, 1)",
          pseudoElement: "::view-transition-new(root)",
        },
      );
    });
    return;
  }
  const disc = document.createElement("div");
  disc.setAttribute("aria-hidden", "true");
  Object.assign(disc.style, {
    position: "fixed",
    left: `${x - r}px`,
    top: `${y - r}px`,
    width: `${r * 2}px`,
    height: `${r * 2}px`,
    borderRadius: "50%",
    background: GROUND[resolved],
    zIndex: "10000",
    pointerEvents: "none",
    willChange: "transform, opacity",
  });
  document.body.appendChild(disc);
  gsap
    .timeline({ onComplete: () => disc.remove() })
    .fromTo(disc, { scale: 0 }, { scale: 1, duration: dur(0.38), ease: "sweep", force3D: true })
    .add(apply)
    .to(disc, { autoAlpha: 0, duration: dur(0.34), ease: "power1.out" }, "+=0.06");
}

export function originOf(el: Element | null | undefined) {
  if (!el) return undefined;
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
