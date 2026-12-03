import { arrange, type ListSection, useListPrefs } from "@/app/listPrefs";
import type { Lens, Scope } from "@/bindings";
import type { IconName } from "@/icons/Icon";

export interface LensDef {
  id: string;
  lens: Lens;
  q?: string;
  label: string;
  icon: IconName;
  title: string;
  empty: { title: string; body: string };
  queue?: boolean;
}

export const INBOX_LENSES: LensDef[] = [
  {
    id: "open",
    lens: "open",
    label: "Open issues",
    title: "Open issues",
    icon: "issueOpen",
    queue: true,
    empty: {
      title: "No open issues",
      body: "Nothing open matches this order. Clear the filter or edit the order to widen it.",
    },
  },
  {
    id: "inbox",
    lens: "inbox",
    label: "Unread",
    title: "Unread",
    icon: "inbox",
    empty: {
      title: "Nothing unread",
      body: "Every issue and pull request is swept. New activity lands here on the next sweep.",
    },
  },
  {
    id: "today",
    lens: "today",
    label: "Planned today",
    title: "Planned today",
    icon: "calendar",
    empty: {
      title: "Nothing planned for today",
      body: "Press P on any issue to plan it for a day. Planned issues show up here on their day.",
    },
  },
  {
    id: "needsReply",
    lens: "needsReply",
    label: "Needs reply",
    title: "Needs reply",
    icon: "reply",
    empty: { title: "No one is waiting on you", body: "Threads where someone else spoke last show up here." },
  },
  {
    id: "mentioned",
    lens: "mentioned",
    label: "Mentioned",
    title: "Mentioned",
    icon: "at",
    empty: { title: "No mentions", body: "Issues and pull requests that mention you show up here." },
  },
  {
    id: "assigned",
    lens: "assigned",
    label: "Assigned",
    title: "Assigned to me",
    icon: "person",
    empty: { title: "Nothing assigned", body: "Open items assigned to you show up here." },
  },
  {
    id: "review",
    lens: "review",
    label: "Review requests",
    title: "Review requests",
    icon: "eye",
    empty: { title: "No reviews waiting", body: "Pull requests that ask for your review show up here." },
  },
  {
    id: "created",
    lens: "created",
    label: "Created by me",
    title: "Created by me",
    icon: "edit",
    empty: { title: "Nothing you opened", body: "Issues and pull requests you opened show up here." },
  },
  {
    id: "snoozed",
    lens: "snoozed",
    label: "Snoozed",
    title: "Snoozed",
    icon: "snooze",
    empty: {
      title: "Nothing snoozed",
      body: "Snoozed items wait here and come back to Unread when their time is up.",
    },
  },
  {
    id: "stale",
    lens: "stale",
    label: "Stale",
    title: "Stale",
    icon: "stale",
    empty: { title: "Nothing stale", body: "Open items with no activity for a while show up here." },
  },
  {
    id: "all",
    lens: "all",
    label: "Everything",
    title: "Everything",
    icon: "list",
    empty: {
      title: "No items yet",
      body: "Once the first sweep finishes, every issue and pull request lands here.",
    },
  },
];

export const PULL_LENSES: LensDef[] = [
  {
    id: "review",
    lens: "review",
    label: "Review requested",
    title: "Review requested",
    icon: "eye",
    empty: { title: "No reviews waiting", body: "Pull requests that ask for your review show up here." },
  },
  {
    id: "inbox",
    lens: "inbox",
    label: "Unread",
    title: "Unread pull requests",
    icon: "inbox",
    empty: { title: "Nothing unread", body: "New pull request activity lands here on the next sweep." },
  },
  {
    id: "created",
    lens: "created",
    label: "Mine",
    title: "My pull requests",
    icon: "edit",
    empty: { title: "No pull requests of yours", body: "Pull requests you opened show up here." },
  },
  {
    id: "assigned",
    lens: "assigned",
    label: "Assigned",
    title: "Assigned to me",
    icon: "person",
    empty: { title: "Nothing assigned", body: "Pull requests assigned to you show up here." },
  },
  {
    id: "failing",
    lens: "open",
    q: "checks:failing",
    label: "Failing checks",
    title: "Failing checks",
    icon: "checks",
    empty: { title: "Every check is green", body: "Open pull requests with failing checks show up here." },
  },
  {
    id: "ready",
    lens: "open",
    q: "review:approved checks:passing",
    label: "Ready to merge",
    title: "Ready to merge",
    icon: "merge",
    empty: { title: "Nothing ready yet", body: "Approved pull requests with passing checks show up here." },
  },
  {
    id: "drafts",
    lens: "open",
    q: "is:draft",
    label: "Drafts",
    title: "Drafts",
    icon: "prDraft",
    empty: { title: "No drafts", body: "Draft pull requests show up here." },
  },
  {
    id: "all",
    lens: "all",
    label: "Everything",
    title: "Every pull request",
    icon: "list",
    empty: { title: "No pull requests yet", body: "Once the first sweep finishes, pull requests land here." },
  },
];

export function lensesFor(section: string): LensDef[] {
  return section === "pulls" ? PULL_LENSES : INBOX_LENSES;
}

const listSection = (section: string): ListSection => (section === "pulls" ? "pulls" : "inbox");

export function arrangedLenses(
  section: string,
  prefs: Pick<ReturnType<typeof useListPrefs.getState>, "order" | "hidden">,
): { def: LensDef; hidden: boolean }[] {
  const s = listSection(section);
  const hidden = new Set(prefs.hidden[s] ?? []);
  return arrange(lensesFor(section), prefs.order[s]).map((def) => ({ def, hidden: hidden.has(def.id) }));
}

export function visibleLenses(section: string): LensDef[] {
  return arrangedLenses(section, useListPrefs.getState())
    .filter((l) => !l.hidden)
    .map((l) => l.def);
}

export function homeLens(section: string): LensDef | undefined {
  return visibleLenses(section)[0] ?? lensesFor(section)[0];
}

export function activeLens(section: string, lens: Lens, view: string | null): LensDef | undefined {
  const list = lensesFor(section);
  if (view) return list.find((l) => l.id === view);
  return list.find((l) => l.lens === lens && !l.q);
}

export function scopeFor(section: string, scope: Scope): Scope {
  return section === "pulls" ? "pulls" : scope;
}
