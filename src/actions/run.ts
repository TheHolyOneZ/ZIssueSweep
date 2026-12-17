import { useNav } from "@/app/nav";
import { useSelection } from "@/app/stores";
import { findSummary } from "@/data/patch";
import { toast } from "@/data/toasts";
import { flushOpen } from "@/features/item/listref";
import type { IconName } from "@/icons/Icon";
import { playIcon } from "@/icons/useIconMotion";
import { pressPulse } from "@/motion/hooks";
import { type ActionDef, type Ctx, getAction } from "./registry";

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

function narrow(a: ActionDef, ctx: Ctx): Ctx {
  const needs = a.needs;
  if (!needs) return ctx;
  const no = new Set(ctx.items.filter((i) => !i.can[needs]).map((i) => i.id));
  if (!no.size) return ctx;
  const items = ctx.items.filter((i) => !no.has(i.id));
  return { ...ctx, items, item: items[0], targets: ctx.targets.filter((t) => !no.has(t)) };
}

export function ctxFor(id: string, ctx = currentCtx()): Ctx {
  const a = getAction(id);
  return a ? narrow(a, ctx) : ctx;
}

export function refusal(id: string, ctx = currentCtx()): { title: string; detail: string } | null {
  const a = getAction(id);
  if (!a?.needs || !ctx.items.length || narrow(a, ctx).targets.length) return null;
  const repos = [...new Set(ctx.items.map((i) => i.repoFullName))];
  return {
    title: a.denied ?? "You can't change that here",
    detail:
      a.deniedDetail ??
      `You don't have the access for it in ${repos.length === 1 ? repos[0] : "these repositories"}.`,
  };
}

export function canRun(id: string, outer = currentCtx()): boolean {
  const a = getAction(id);
  if (!a) return false;
  const ctx = narrow(a, outer);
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
  if (!canRun(id, ctx)) {
    const no = refusal(id, ctx);
    if (no) toast.info(no.title, no.detail);
    return false;
  }
  if (opts.teach) teach(id);
  void a.run(narrow(a, ctx));
  return true;
}
