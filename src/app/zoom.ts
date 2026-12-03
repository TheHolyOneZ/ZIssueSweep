import { currentSettings, saveSettings } from "@/data/settings";

export const ZOOM_STEPS = [90, 100, 110, 125, 140] as const;

export function stepZoom(dir: 1 | -1 | 0) {
  const now = currentSettings()?.uiScale ?? 100;
  if (dir === 0) {
    if (now !== 100) void saveSettings({ uiScale: 100 });
    return;
  }
  const steps: number[] = [...ZOOM_STEPS];
  const next =
    dir > 0
      ? (steps.find((v) => v > now) ?? steps[steps.length - 1]!)
      : ([...steps].reverse().find((v) => v < now) ?? steps[0]!);
  if (next !== now) void saveSettings({ uiScale: next });
}

export function installZoomKeys(): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented) return;
    const dir = e.key === "+" || e.key === "=" ? 1 : e.key === "-" ? -1 : e.key === "0" ? 0 : null;
    if (dir == null) return;
    e.preventDefault();
    stepZoom(dir);
  };
  window.addEventListener("keydown", onKey);
  return () => window.removeEventListener("keydown", onKey);
}
