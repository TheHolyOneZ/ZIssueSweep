import { create } from "zustand";
import type { MotionLevel } from "@/bindings";

const reduceQuery =
  typeof window !== "undefined" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;

interface MotionState {
  setting: MotionLevel;
  systemReduce: boolean;
  level: MotionLevel;
  setSetting: (level: MotionLevel) => void;
}

function effective(setting: MotionLevel, reduce: boolean): MotionLevel {
  if (setting === "off") return "off";
  if (reduce) return setting === "full" ? "calm" : setting;
  return setting;
}

export const useMotion = create<MotionState>((set, get) => ({
  setting: "full",
  systemReduce: reduceQuery?.matches ?? false,
  level: effective("full", reduceQuery?.matches ?? false),
  setSetting: (setting) => set({ setting, level: effective(setting, get().systemReduce) }),
}));

reduceQuery?.addEventListener("change", (e) => {
  const { setting } = useMotion.getState();
  useMotion.setState({ systemReduce: e.matches, level: effective(setting, e.matches) });
});

export function motionLevel(): MotionLevel {
  return useMotion.getState().level;
}

export function dur(seconds: number): number {
  const level = motionLevel();
  if (level === "off") return 0;
  if (level === "calm") return seconds * 0.6;
  return seconds;
}

export function flourish(): boolean {
  return motionLevel() === "full";
}

export function moving(): boolean {
  return motionLevel() !== "off";
}

export function useMotionLevel(): MotionLevel {
  return useMotion((s) => s.level);
}
