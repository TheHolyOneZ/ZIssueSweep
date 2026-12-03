import { create } from "zustand";
import type { FocusStyle } from "@/bindings";

export const useLook = create<{ focus: FocusStyle; owner: boolean }>(() => ({
  focus: "outline",
  owner: true,
}));

export function repoLabel(fullName: string, owner = useLook.getState().owner): string {
  if (owner) return fullName;
  const slash = fullName.indexOf("/");
  return slash < 0 ? fullName : fullName.slice(slash + 1);
}

export function rootColor(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

export const LIGHT_THEMES: readonly string[] = ["day", "sepia"];

export function toneOf(palette: string): "light" | "dark" {
  return LIGHT_THEMES.includes(palette) ? "light" : "dark";
}
