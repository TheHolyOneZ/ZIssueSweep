import { openUrl } from "@tauri-apps/plugin-opener";
import { go, useNav } from "@/app/nav";
import { useSelection } from "@/app/stores";
import type { CloseReason, ItemSummary } from "@/bindings";
import { act } from "@/data/act";
import { queryClient } from "@/data/client";
import { commands, errorMessage, inTauri } from "@/data/ipc";
import { qk } from "@/data/keys";
import { findSummary } from "@/data/patch";
import { toast } from "@/data/toasts";
import { today } from "@/lib/day";
import { sparkAction } from "@/ui/Spark";
import { animateOut, captureFlip, type ExitKind, listRef, resetRows } from "./listref";

const LEAVES: Record<string, ExitKind[]> = {
  inbox: ["sweep", "snooze", "close"],
  review: ["snooze", "close"],
  assigned: ["snooze", "close"],
  mentioned: ["snooze", "close"],
  needsReply: ["snooze", "close"],
  created: [],
  stale: ["close"],
  snoozed: ["snooze"],
  today: ["snooze", "close"],
  open: ["close"],
  closed: [],
  all: [],
};

function leaves(kind: ExitKind) {
  return listRef.lens != null && (LEAVES[listRef.lens] ?? []).includes(kind);
}

function nextAfter(ids: number[]): number | null {
  const order = listRef.ids;
  const gone = new Set(ids);
  const idxs = ids.map((id) => order.indexOf(id)).filter((i) => i >= 0);
  if (!idxs.length) return null;
  const last = Math.max(...idxs);
  for (let i = last + 1; i < order.length; i++) if (!gone.has(order[i]!)) return order[i]!;
  for (let i = Math.min(...idxs) - 1; i >= 0; i--) if (!gone.has(order[i]!)) return order[i]!;
  return null;
}

async function leave(
  ids: number[],
  kind: ExitKind,
  run: (removeFrom?: readonly unknown[]) => Promise<unknown>,
) {
  const removing = leaves(kind) && listRef.key;
  const route = useNav.getState().route;
  const sel = useSelection.getState();
  const next = removing ? nextAfter(ids) : null;
  if (removing) {
    await animateOut(ids, kind);
    captureFlip();
  }
  if (removing && sel.focused != null && ids.includes(sel.focused)) sel.setFocused(next);
  if (removing && route.item != null && ids.includes(route.item) && route.section !== "session") {
    go({ item: next }, { replace: true });
  }
  if (sel.selected.size) sel.clear();
  const result = await run(removing ? (listRef.key ?? undefined) : undefined);
  if (!result && removing) resetRows(ids);
  return result;
}

export function sweep(ids: number[]) {
  if (!ids.length) return;
  sparkAction("item.sweep");
  return leave(ids, "sweep", (removeFrom) => act({ type: "markRead", ids }, { removeFrom }));
}

export function markUnread(ids: number[]) {
  if (!ids.length) return;
  return act({ type: "markUnread", ids });
}

type SessionHook = (
  kind: "snoozed" | "closed",
  run: () => Promise<{ token: string | null } | null>,
) => Promise<unknown>;
export const sessionHook: { current: SessionHook | null } = { current: null };

function inSession() {
  return useNav.getState().route.section === "session" && sessionHook.current != null;
}

export function snooze(ids: number[], until: number) {
  if (!ids.length) return;
  if (inSession())
    return sessionHook.current!("snoozed", () => act({ type: "snooze", ids, until }, { quiet: true }));
  return leave(ids, "snooze", (removeFrom) => act({ type: "snooze", ids, until }, { removeFrom }));
}

export function unsnooze(ids: number[]) {
  return leave(ids, "snooze", (removeFrom) => act({ type: "unsnooze", ids }, { removeFrom }));
}

export function close(ids: number[], reason: CloseReason, asAccount?: number | null) {
  if (!ids.length) return;
  if (inSession())
    return sessionHook.current!("closed", () =>
      act({ type: "close", ids, reason }, { quiet: true, asAccount }),
    );
  sparkAction("item.close");
  return leave(ids, "close", (removeFrom) => act({ type: "close", ids, reason }, { removeFrom, asAccount }));
}

export function plan(ids: number[], day: string | null, hide = false) {
  if (!ids.length) return;
  const later = day == null || day > today();
  const action = { type: "planDay" as const, ids, day, hide: hide && day != null && later };
  if (action.hide || (listRef.lens === "today" && later))
    return leave(ids, "snooze", (removeFrom) => act(action, { removeFrom }));
  return act(action);
}

export function remind(ids: number[], at: number | null) {
  if (!ids.length) return;
  return act({ type: "planRemind", ids, at });
}

export function reopen(ids: number[], asAccount?: number | null) {
  return act({ type: "reopen", ids }, { asAccount });
}

export function setLabels(ids: number[], add: string[], remove: string[]) {
  if (!add.length && !remove.length) return;
  return act({ type: "labels", ids, add, remove });
}

export function setAssignees(ids: number[], add: string[], remove: string[]) {
  if (!add.length && !remove.length) return;
  return act({ type: "assignees", ids, add, remove });
}

export async function openExternal(url: string) {
  try {
    if (inTauri) await openUrl(url);
    else window.open(url, "_blank", "noopener");
  } catch (e) {
    toast.error("Couldn't open the browser", String(e));
  }
}

export async function copyText(text: string, what = "Link copied") {
  try {
    await navigator.clipboard.writeText(text);
    toast.info(what);
  } catch {
    toast.error("Couldn't copy to the clipboard");
  }
}

export async function finishOnGitHub(url: string, text: string) {
  if (text.trim()) await copyText(text, "Your text is copied");
  await openExternal(url);
}

export function summaries(ids: number[]): ItemSummary[] {
  return ids.map(findSummary).filter(Boolean) as ItemSummary[];
}

export async function follow(item: ItemSummary, on: boolean) {
  const ref = `${item.repoFullName} #${item.number}`;
  try {
    const next = await commands.itemFollow(item.id, on);
    void queryClient.invalidateQueries({ queryKey: qk.items() });
    void queryClient.invalidateQueries({ queryKey: qk.countsAll() });
    void queryClient.invalidateQueries({ queryKey: qk.detail(item.id) });
    if (on) toast.ok("Following", `${ref} stays in your lists and gets swept.`);
    else if (next) toast.info("Stopped following", ref);
    else {
      toast.info("Stopped following", `${ref} left your lists.`);
      if (useNav.getState().route.item === item.id) go({ item: null }, { replace: true });
    }
  } catch (e) {
    toast.error(on ? "Couldn't follow it" : "Couldn't stop following it", errorMessage(e));
  }
}
