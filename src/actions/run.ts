import { useNav } from "@/app/nav";
import { useSelection } from "@/app/stores";
import { findSummary } from "@/data/patch";
import { flushOpen } from "@/features/item/listref";
import type { IconName } from "@/icons/Icon";
import { playIcon } from "@/icons/useIconMotion";
import { pressPulse } from "@/motion/hooks";
import { type Ctx, getAction } from "./registry";

export function currentCtx(): Ctx {
  const route = useNav.getState().route;
  const sel = useSelection.getState();
  let targets: number[];
  if (route.section === "session") targets = route.item != null ? [route.item] : [];
  else if (sel.selected.size) targets = [...sel.selected];
  else if (sel.focused != null) targets = [sel.focused];
  else if (route.item != null) targets = [route.item];
  else targets = [];
  const items = targets.map(findSummary).filter(Boolean) as NonNullable<ReturnType<typeof findSummary>>[];
  return { route, targets, item: items[0], items };
}

export function canRun(id: string, ctx = currentCtx()): boolean {
  const a = getAction(id);
  if (!a) return false;
  if (a.scope === "items" && !ctx.targets.length) return false;
  return a.when ? a.when(ctx) : true;
}

export function teach(id: string) {
  const els = document.querySelectorAll<HTMLElement>(`[data-action="${id}"]`);
  for (const el of els) {
    if (!el.getClientRects().length) continue;
    pressPulse(el);
    const svg = el.querySelector<SVGSVGElement>("svg[data-icon]");
    if (svg) playIcon(svg, svg.dataset.icon as IconName);
  }
}

export function run(id: string, opts: { teach?: boolean } = {}) {
  const a = getAction(id);
  if (!a) return false;
  if (id !== "list.next" && id !== "list.prev") flushOpen();
  const ctx = currentCtx();
  if (!canRun(id, ctx)) return false;
  if (opts.teach) teach(id);
  void a.run(ctx);
  return true;
}
