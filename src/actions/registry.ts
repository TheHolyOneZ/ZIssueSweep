import type { Route } from "@/app/nav";
import type { ItemAccess, ItemSummary } from "@/bindings";
import type { IconName } from "@/icons/Icon";

export type ActionScope = "global" | "list" | "items" | "session" | "board";

export interface Ctx {
  route: Route;
  targets: number[];
  item: ItemSummary | undefined;
  items: ItemSummary[];
}

export interface ActionDef {
  id: string;
  title: string;
  group: "Navigate" | "Items" | "Plan" | "List" | "Pull requests" | "Session" | "App" | "Sweep";
  icon?: IconName;
  keys?: string[];
  scope: ActionScope;
  when?: (c: Ctx) => boolean;
  needs?: keyof ItemAccess;
  denied?: string;
  deniedDetail?: string;
  run: (c: Ctx) => unknown;
  hidden?: boolean;
  allowInInput?: boolean;
  keywords?: string;
}

export const REOPEN_DENIED = "You can't reopen this one";
export const REOPEN_DETAIL =
  "GitHub lets maintainers reopen issues. Authors can only reopen what they closed themselves.";

const registry = new Map<string, ActionDef>();
let overrides: Record<string, string> = {};

export function define(...defs: ActionDef[]) {
  for (const d of defs) registry.set(d.id, d);
}

export function allActions(): ActionDef[] {
  return [...registry.values()];
}

export function getAction(id: string) {
  return registry.get(id);
}

export function setOverrides(map: Record<string, string>) {
  overrides = map;
}

export function keysFor(id: string): string[] {
  const o = overrides[id];
  if (o !== undefined) return o ? o.split("|") : [];
  return registry.get(id)?.keys ?? [];
}

export function primaryKey(id: string): string | undefined {
  return keysFor(id)[0];
}
