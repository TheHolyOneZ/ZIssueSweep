import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { CustomEase } from "gsap/CustomEase";
import { Draggable } from "gsap/Draggable";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { Flip } from "gsap/Flip";
import { InertiaPlugin } from "gsap/InertiaPlugin";
import { MorphSVGPlugin } from "gsap/MorphSVGPlugin";
import { ScrambleTextPlugin } from "gsap/ScrambleTextPlugin";

gsap.registerPlugin(
  useGSAP,
  Flip,
  Draggable,
  InertiaPlugin,
  DrawSVGPlugin,
  MorphSVGPlugin,
  ScrambleTextPlugin,
  CustomEase,
);

CustomEase.create("sweep", "M0,0 C0.12,0.9 0.24,1 1,1");
CustomEase.create("lock", "M0,0 C0.2,0.9 0.3,1.08 0.62,1.03 0.78,1.005 0.9,1 1,1");
CustomEase.create("scan", "M0,0 C0.4,0 0.2,1 1,1");

gsap.defaults({ ease: "sweep", duration: 0.26 });
gsap.config({ nullTargetWarn: false });

export const DUR = {
  tap: 0.12,
  micro: 0.18,
  ui: 0.26,
  view: 0.42,
  hero: 0.8,
} as const;

export const EASE = {
  enter: "sweep",
  settle: "back.out(1.4)",
  lock: "lock",
  exit: "power2.in",
  scan: "scan",
} as const;

export {
  CustomEase,
  Draggable,
  DrawSVGPlugin,
  Flip,
  gsap,
  InertiaPlugin,
  MorphSVGPlugin,
  ScrambleTextPlugin,
  useGSAP,
};
