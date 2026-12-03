import { type RefObject, useEffect, useRef } from "react";
import { gsap } from "@/motion/gsap";
import { moving } from "@/motion/level";
import { ICON_MOTION } from "./motion";
import type { IconName } from "./paths";

export function buildIconTimeline(svg: SVGSVGElement, name: IconName): gsap.core.Timeline | null {
  const build = ICON_MOTION[name];
  if (!build) return null;
  const tl = gsap.timeline({ paused: true });
  build((sel) => Array.from(svg.querySelectorAll(sel)), tl);
  return tl;
}

export function playIcon(svg: SVGSVGElement | null | undefined, name: IconName) {
  if (!svg || !moving()) return;
  const tl = buildIconTimeline(svg, name);
  if (!tl) return;
  tl.eventCallback("onComplete", () => {
    tl.revert();
  });
  tl.play(0);
}

export function useIconHover(
  host: RefObject<HTMLElement | null>,
  svg: RefObject<SVGSVGElement | null>,
  name: IconName | undefined,
) {
  const tlRef = useRef<gsap.core.Timeline | null>(null);
  useEffect(() => {
    const el = host.current;
    const icon = svg.current;
    if (!el || !icon || !name) return;
    let tl: gsap.core.Timeline | null = null;
    const enter = () => {
      if (!moving()) return;
      tl?.kill();
      tl = buildIconTimeline(icon, name);
      tlRef.current = tl;
      tl?.play(0);
    };
    const leave = () => {
      if (!tl) return;
      const t = tl;
      if (t.progress() < 1) {
        t.eventCallback("onComplete", () => t.revert());
      } else {
        t.timeScale(1.6).reverse();
        t.eventCallback("onReverseComplete", () => t.revert());
      }
    };
    el.addEventListener("pointerenter", enter);
    el.addEventListener("focus", enter);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("blur", leave);
    return () => {
      el.removeEventListener("pointerenter", enter);
      el.removeEventListener("focus", enter);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("blur", leave);
      tl?.revert();
    };
  }, [host, svg, name]);
  return tlRef;
}
