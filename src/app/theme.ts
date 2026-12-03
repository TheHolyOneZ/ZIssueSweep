import { useEffect } from "react";
import type { FullSettings } from "@/data/hooks";
import { useMotion } from "@/motion/level";
import { toneOf, useLook } from "./look";
import { setSoundPrefs } from "./sound";
import { resolveTheme } from "./themeSwitch";

async function applyScale(percent: number) {
  const scale = Math.min(150, Math.max(80, percent)) / 100;
  if ("__TAURI_INTERNALS__" in window) {
    try {
      const { getCurrentWebview } = await import("@tauri-apps/api/webview");
      await getCurrentWebview().setZoom(scale);
      return;
    } catch {}
  }
  document.documentElement.style.zoom = scale === 1 ? "" : String(scale);
}

export function useApplySettings(s: FullSettings | undefined) {
  useEffect(() => {
    if (!s) return;
    const root = document.documentElement;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const palette = resolveTheme(s.theme);
      root.dataset.theme = palette;
      root.dataset.tone = toneOf(palette);
    };
    apply();
    root.dataset.signal = s.signal;
    root.dataset.density = s.density;
    root.dataset.focus = s.focusStyle;
    root.dataset.corners = s.corners;
    useLook.setState({ focus: s.focusStyle, owner: s.repoOwner });
    setSoundPrefs({ level: s.sounds, pack: s.soundPack, volume: s.soundVolume });
    useMotion.getState().setSetting(s.motion);
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [
    s?.theme,
    s?.signal,
    s?.density,
    s?.motion,
    s?.focusStyle,
    s?.repoOwner,
    s?.sounds,
    s?.soundPack,
    s?.soundVolume,
    s?.corners,
    s,
  ]);
  useEffect(() => {
    if (s) void applyScale(s.uiScale);
  }, [s?.uiScale, s]);
  const level = useMotion((m) => m.level);
  useEffect(() => {
    document.documentElement.dataset.motion = level;
  }, [level]);
}
