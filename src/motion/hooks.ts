import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { DUR, EASE, gsap } from "./gsap";
import { dur, flourish, moving } from "./level";

export function usePress<T extends HTMLElement>(ref: RefObject<T | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const down = () => {
      if (!moving()) return;
      gsap.to(el, { scale: 0.965, duration: dur(DUR.tap), ease: "power2.out", overwrite: "auto" });
    };
    const up = () => {
      gsap.to(el, { scale: 1, duration: dur(DUR.ui), ease: EASE.settle, overwrite: "auto" });
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointerleave", up);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointerleave", up);
    };
  }, [ref]);
}

export function pressPulse(el: Element | null) {
  if (!el || !moving()) return;
  gsap.fromTo(
    el,
    { scale: 0.94 },
    { scale: 1, duration: dur(DUR.view), ease: EASE.settle, overwrite: "auto", clearProps: "transform" },
  );
}

export function useEnter<T extends HTMLElement>(
  ref: RefObject<T | null>,
  deps: unknown[] = [],
  opts: { y?: number; x?: number; delay?: number } = {},
) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !moving()) return;
    const tween = gsap.fromTo(
      el,
      { autoAlpha: 0, y: opts.y ?? 6, x: opts.x ?? 0 },
      {
        autoAlpha: 1,
        y: 0,
        x: 0,
        duration: dur(DUR.ui),
        delay: opts.delay ?? 0,
        ease: EASE.enter,
        clearProps: "transform,opacity,visibility",
      },
    );
    return () => {
      tween.kill();
    };
  }, deps);
}

export function staggerIn(
  targets: Element[] | NodeListOf<Element>,
  opts: { y?: number; each?: number; max?: number } = {},
) {
  const list = Array.from(targets).slice(0, opts.max ?? 8);
  if (!list.length || !moving()) return;
  gsap.fromTo(
    list,
    { autoAlpha: 0, y: opts.y ?? 8 },
    {
      autoAlpha: 1,
      y: 0,
      duration: dur(DUR.ui),
      ease: EASE.enter,
      stagger: flourish() ? (opts.each ?? 0.02) : 0,
      clearProps: "transform,opacity,visibility",
    },
  );
}

export function useWidthSettle<T extends HTMLElement>(ref: RefObject<T | null>, key: unknown) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !flourish()) return;
    const tween = gsap.fromTo(
      el,
      { fontStretch: "62%" },
      { fontStretch: "68%", duration: dur(DUR.view), ease: EASE.enter, clearProps: "fontStretch" },
    );
    return () => {
      tween.kill();
    };
  }, [key]);
}

export function useStableCallback<A extends unknown[], R>(fn: (...args: A) => R) {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback((...args: A) => ref.current(...args), []);
}
