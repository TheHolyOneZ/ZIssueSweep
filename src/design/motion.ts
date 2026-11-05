import type { Transition } from "motion/react";

export const spring = {
  snappy: { type: "spring", stiffness: 520, damping: 38, mass: 0.8 } satisfies Transition,
  soft: { type: "spring", stiffness: 260, damping: 30 } satisfies Transition,
  bouncy: { type: "spring", stiffness: 420, damping: 18, mass: 0.7 } satisfies Transition,
  glide: { type: "spring", stiffness: 180, damping: 26 } satisfies Transition,
};

export const ease = {
  out: [0.22, 1, 0.36, 1] as const,
  inOut: [0.65, 0, 0.35, 1] as const,
};

export const popIn = {
  initial: { opacity: 0, scale: 0.96, y: -4, filter: "blur(4px)" },
  animate: { opacity: 1, scale: 1, y: 0, filter: "blur(0px)" },
  exit: { opacity: 0, scale: 0.97, y: -2, filter: "blur(2px)" },
  transition: { duration: 0.18, ease: ease.out },
};

export const fadeUp = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: 4 },
  transition: { duration: 0.24, ease: ease.out },
};
