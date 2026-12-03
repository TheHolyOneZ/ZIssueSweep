import { type Cue, play } from "@/app/sound";
import { useHints } from "@/app/stores";
import type { Action, ActionReceipt, CloseReason, ItemSummary, Label, PlanInfo } from "@/bindings";
import { addDays, monthDay, planLabel, today } from "@/lib/day";
import { actAsFor } from "./actAs";
import { queryClient } from "./client";
import { commands, errorMessage } from "./ipc";
import { qk } from "./keys";
import {
  findSummary,
  invalidateCounts,
  invalidateLists,
  patchSummaries,
  restoreLists,
  snapshotLists,
} from "./patch";
import { useToasts } from "./toasts";

export interface ActOptions {
  asAccount?: number | null;
  label?: string;
  quiet?: boolean;
  removeFrom?: readonly unknown[];
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function planToast(day: string, n: number, hide: boolean): string {
  const when = planLabel(day);
  const what = n === 1 ? "Planned" : `Planned ${plural(n, "item")}`;
  const at =
    when.tone === "today" || day === addDays(today(), 1)
      ? `for ${when.text.toLowerCase()}`
      : when.tone === "late"
        ? `for ${monthDay(day)}`
        : `for ${when.text}`;
  return `${what} ${at}${hide ? ", hidden until then" : ""}`;
}

export function withPlan(s: ItemSummary, patch: Partial<PlanInfo>): ItemSummary {
  const cur: PlanInfo = s.plan ?? { day: null, hide: false, rank: null, remindAt: null, hasNote: false };
  const next = { ...cur, ...patch };
  const empty = next.day == null && next.rank == null && next.remindAt == null && !next.hasNote;
  return { ...s, plan: empty ? null : next };
}

export function describeAction(action: Action): string {
  switch (action.type) {
    case "markRead":
      return action.ids.length === 1 ? "Swept" : `Swept ${plural(action.ids.length, "item")}`;
    case "markUnread":
      return "Marked unread";
    case "markQueryRead":
      return "Swept the whole list";
    case "snooze":
      return action.ids.length === 1 ? "Snoozed" : `Snoozed ${plural(action.ids.length, "item")}`;
    case "unsnooze":
      return "Woke up";
    case "comment":
      return "Comment posted";
    case "editComment":
      return "Comment updated";
    case "deleteComment":
      return "Comment deleted";
    case "react":
      return action.on ? "Reacted" : "Reaction removed";
    case "labels":
      return "Labels updated";
    case "assignees":
      return "Assignees updated";
    case "close":
      return action.ids.length === 1
        ? closeVerb(action.reason)
        : `Closed ${plural(action.ids.length, "item")}`;
    case "reopen":
      return "Reopened";
    case "editItem":
      return "Saved";
    case "setMilestone":
      return "Milestone set";
    case "setIssueType":
      return action.issueType ? `Set to ${action.issueType.name}` : "Type cleared";
    case "planDay":
      return action.day ? planToast(action.day, action.ids.length, action.hide) : "Plan cleared";
    case "planDays":
      return `Planned ${plural(action.entries.length, "issue")}`;
    case "planRemind":
      return action.at
        ? `Reminder set for ${new Date(action.at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}`
        : "Reminder removed";
    case "planRank":
      return "Order saved";
    case "subIssue":
      return action.add ? "Sub-issue added" : "Sub-issue removed";
    case "review":
      return action.event === "approve"
        ? "Approved"
        : action.event === "requestChanges"
          ? "Changes requested"
          : "Review sent";
    case "merge":
      return "Merged";
    case "readyForReview":
      return "Marked ready for review";
    case "requestReviews":
      return "Review requested";
  }
}

function closeVerb(reason: CloseReason) {
  return reason === "notPlanned"
    ? "Closed as not planned"
    : reason === "duplicate"
      ? "Closed as duplicate"
      : "Closed as completed";
}

function optimistic(action: Action) {
  const now = Date.now();
  switch (action.type) {
    case "markRead":
      patchSummaries(new Set(action.ids), (s) => ({ ...s, unread: "none", newComments: 0 }));
      break;
    case "markUnread":
      patchSummaries(new Set(action.ids), (s) => ({ ...s, unread: "updated" }));
      break;
    case "snooze":
      patchSummaries(new Set(action.ids), (s) => ({ ...s, snoozedUntil: action.until }));
      break;
    case "unsnooze":
      patchSummaries(new Set(action.ids), (s) => ({ ...s, snoozedUntil: null }));
      break;
    case "labels": {
      const add = new Set(action.add.map((n) => n.toLowerCase()));
      const remove = new Set(action.remove.map((n) => n.toLowerCase()));
      patchSummaries(new Set(action.ids), (s) => {
        const keep = s.labels.filter((l) => !remove.has(l.name.toLowerCase()));
        const known = new Map<string, Label>();
        for (const l of labelCache(s.repoId)) known.set(l.name.toLowerCase(), l);
        for (const name of action.add) {
          if (!keep.some((l) => l.name.toLowerCase() === name.toLowerCase())) {
            keep.push(known.get(name.toLowerCase()) ?? { name, color: "a6afbf", description: null });
          }
        }
        void add;
        return { ...s, labels: keep };
      });
      break;
    }
    case "assignees": {
      const remove = new Set(action.remove.map((n) => n.toLowerCase()));
      patchSummaries(new Set(action.ids), (s) => {
        const keep = s.assignees.filter((a) => !remove.has(a.login.toLowerCase()));
        for (const login of action.add) {
          if (!keep.some((a) => a.login.toLowerCase() === login.toLowerCase())) {
            keep.push({ login, avatarUrl: `https://avatars.githubusercontent.com/${login}?s=64` });
          }
        }
        return { ...s, assignees: keep };
      });
      break;
    }
    case "close":
      patchSummaries(new Set(action.ids), (s) => ({
        ...s,
        state: "closed",
        stateReason: action.reason,
        closedAt: now,
      }));
      break;
    case "reopen":
      patchSummaries(new Set(action.ids), (s) => ({
        ...s,
        state: "open",
        stateReason: "reopened",
        closedAt: null,
      }));
      break;
    case "editItem":
      if (action.title) {
        const title = action.title;
        patchSummaries(new Set([action.itemId]), (s) => ({ ...s, title }));
      }
      break;
    case "merge":
      patchSummaries(new Set([action.itemId]), (s) => ({ ...s, state: "merged", closedAt: now }));
      break;
    case "planDay":
      patchSummaries(new Set(action.ids), (s) =>
        withPlan(s, { day: action.day, hide: action.hide && !!action.day }),
      );
      break;
    case "planDays": {
      const days = new Map(action.entries.map((e) => [e.itemId, e.day]));
      patchSummaries(new Set(days.keys()), (s) => withPlan(s, { day: days.get(s.id) ?? null, hide: false }));
      break;
    }
    case "planRemind":
      patchSummaries(new Set(action.ids), (s) => withPlan(s, { remindAt: action.at }));
      break;
    case "planRank": {
      const rank = new Map(action.ids.map((id, n) => [id, n + 1]));
      patchSummaries(new Set(action.ids), (s) => withPlan(s, { rank: rank.get(s.id) ?? null }));
      break;
    }
    case "setIssueType": {
      const issueType = action.issueType;
      patchSummaries(new Set(action.ids), (s) => (s.kind === "issue" ? { ...s, issueType } : s));
      break;
    }
    default:
      break;
  }
}

function labelCache(repoId: number): Label[] {
  return queryClient.getQueryData<Label[]>(qk.labels(repoId)) ?? [];
}

export function affectedIds(action: Action): number[] {
  switch (action.type) {
    case "markQueryRead":
      return [];
    case "comment":
    case "editComment":
    case "deleteComment":
    case "react":
    case "editItem":
    case "review":
    case "merge":
    case "readyForReview":
    case "requestReviews":
      return [action.itemId];
    case "subIssue":
      return [action.parentId, action.childId];
    case "planDays":
      return action.entries.map((e) => e.itemId);
    default:
      return action.ids;
  }
}

function cueFor(action: Action): Cue | null {
  switch (action.type) {
    case "markRead":
    case "markQueryRead":
      return "sweep";
    case "snooze":
      return "snooze";
    case "close":
      return "close";
    case "reopen":
    case "markUnread":
    case "unsnooze":
      return "reopen";
    case "merge":
      return "done";
    case "comment":
    case "review":
      return "send";
    case "planDay":
    case "planDays":
    case "planRemind":
      return "plan";
    case "labels":
    case "assignees":
    case "react":
    case "setMilestone":
    case "setIssueType":
      return "toggle";
    default:
      return null;
  }
}

export async function act(action: Action, opts: ActOptions = {}): Promise<ActionReceipt | null> {
  if (action.type === "markRead" || action.type === "markQueryRead") useHints.getState().done("sweep");
  const snapshot = snapshotLists();
  const ids = affectedIds(action);
  const detailSnapshots = ids.map((id) => [id, queryClient.getQueryData(qk.detail(id))] as const);
  optimistic(action);
  const cue = cueFor(action);
  if (cue) play(cue);
  if (opts.removeFrom && ids.length) {
    patchSummaries(new Set(ids), () => null, { listKey: opts.removeFrom, lists: true });
  }
  try {
    const receipt = await commands.act(action, opts.asAccount ?? actAsFor(ids));
    if (!opts.quiet) {
      const title = opts.label ?? describeAction(action);
      useToasts.getState().push({
        id: receipt.token ?? undefined,
        title,
        detail: ids.length === 1 ? refOf(ids[0]) : undefined,
        tone: action.type === "merge" || action.type === "close" ? "success" : "neutral",
        undoToken: receipt.token ?? undefined,
        ms: receipt.undoUntil ? Math.max(2500, receipt.undoUntil - Date.now()) : undefined,
      });
    }
    invalidateCounts();
    invalidateLists(600);
    for (const id of ids)
      void queryClient.invalidateQueries({ queryKey: qk.detail(id), refetchType: "active" });
    return receipt;
  } catch (e) {
    restoreLists(snapshot);
    play("error");
    for (const [id, data] of detailSnapshots) queryClient.setQueryData(qk.detail(id), data);
    useToasts
      .getState()
      .push({ title: `${describeAction(action)} failed`, detail: errorMessage(e), tone: "danger" });
    return null;
  }
}

function refOf(id: number | undefined): string | undefined {
  if (id == null) return undefined;
  const s: ItemSummary | undefined = findSummary(id);
  return s ? `${s.repoFullName} #${s.number}` : undefined;
}

export async function undo(token: string) {
  try {
    const outcome = await commands.undo(token);
    play(outcome === "undone" || outcome === "compensating" ? "undo" : "error");
    useToasts.getState().dismiss(token);
    const title =
      outcome === "undone"
        ? "Undone"
        : outcome === "compensating"
          ? "Reverting on GitHub"
          : outcome === "tooLate"
            ? "Too late to undo that"
            : "Couldn't tell whether that was undone";
    useToasts
      .getState()
      .push({ title, tone: outcome === "undone" || outcome === "compensating" ? "neutral" : "danger" });
    invalidateLists(0);
    invalidateCounts(0);
    void queryClient.invalidateQueries({ queryKey: qk.details() });
  } catch (e) {
    useToasts.getState().push({ title: "Undo failed", detail: errorMessage(e), tone: "danger" });
  }
}
