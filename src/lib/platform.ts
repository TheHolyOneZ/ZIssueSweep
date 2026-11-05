export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export type Platform = "linux" | "windows" | "macos" | "web";

export function detectPlatform(): Platform {
  if (typeof navigator === "undefined") return "web";
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("mac")) return isTauri ? "macos" : "web";
  if (ua.includes("win")) return isTauri ? "windows" : "web";
  if (ua.includes("linux")) return isTauri ? "linux" : "web";
  return "web";
}

export const modKey = () =>
  typeof navigator !== "undefined" && navigator.userAgent.toLowerCase().includes("mac")
    ? "⌘"
    : "Ctrl";
