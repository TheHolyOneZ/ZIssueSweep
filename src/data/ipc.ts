import type { ApiError } from "@/bindings";

export { commands, events } from "@/bindings";

export function isApiError(e: unknown): e is ApiError {
  return typeof e === "object" && e !== null && "kind" in e && "message" in e;
}

export function errorMessage(e: unknown): string {
  if (isApiError(e)) return e.message;
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  return "Something went wrong";
}

export const inTauri =
  typeof window !== "undefined" &&
  "__TAURI_INTERNALS__" in window &&
  !(window as { __ZIS_MOCK__?: boolean }).__ZIS_MOCK__;
