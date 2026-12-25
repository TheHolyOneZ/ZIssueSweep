import type { ReactNode } from "react";
import { go, useNav } from "@/app/nav";
import { listRef } from "@/features/item/listref";

export interface TourStep {
  id: string;
  target?: string[];
  title: string;
  body: ReactNode;
  keys?: { action: string; label: string }[];
  prepare?: () => void;
}

const toUnread = () => {
  const r = useNav.getState().route;
  if (r.section !== "inbox" || r.lens !== "inbox" || r.q || r.view)
    go({ section: "inbox", lens: "inbox", scope: "all", q: "", view: null });
};

const openFirst = () => {
  toUnread();
  const first = listRef.ids[0];
  if (first != null && useNav.getState().route.item == null) go({ item: first }, { replace: true });
};

export const STEPS: TourStep[] = [
  {
    id: "welcome",
    title: "A quick look around",
    body: (
      <>
        This takes about a minute. Move with the arrow keys or Enter, and press Esc to leave at any point. You
        can replay it from the command palette or Settings.
      </>
    ),
    prepare: toUnread,
  },
  {
    id: "rail",
    target: ['[data-tour="rail"]'],
    title: "Sections",
    body: (
      <>
        Inbox and Pull requests are where you work. Board groups items into columns, Overview is a wall of
        every repository, Activity is the change log, and Repositories is where you pin, mute and recolor
        them.
      </>
    ),
    keys: [
      { action: "nav.inbox", label: "Inbox" },
      { action: "nav.pulls", label: "Pull requests" },
    ],
    prepare: toUnread,
  },
  {
    id: "lamps",
    target: ["[data-lamps]"],
    title: "One lamp per repository",
    body: (
      <>
        A lamp is lit while its repository has something unread, and goes out when you've swept it. Point at
        one for its name, or click it to see only that repository.
      </>
    ),
    prepare: toUnread,
  },
  {
    id: "lists",
    target: ['[data-tour="lists"]'],
    title: "Lists",
    body: (
      <>
        Each list answers one question: what's unread, where it's your turn, where you were mentioned. Save
        any filter as a view, and jump to a single repository from the bottom of this column.
      </>
    ),
    prepare: toUnread,
  },
  {
    id: "list",
    target: ["[data-list]"],
    title: "What changed",
    body: (
      <>
        Everything that moved since you last looked, newest first. A lit lamp means unread. The outline shows
        what your keys will act on. Swipe a row right to sweep it, or left to snooze it.
      </>
    ),
    keys: [
      { action: "list.next", label: "Next" },
      { action: "list.prev", label: "Previous" },
    ],
    prepare: toUnread,
  },
  {
    id: "filter",
    target: ['[data-tour="filter"]'],
    title: "Filters",
    body: (
      <>
        Narrow any list by typing, like <code className="kbd">label:bug</code>{" "}
        <code className="kbd">repo:lumen</code> or <code className="kbd">updated:&lt;7d</code>. Suggestions
        know your labels, people and repositories.
      </>
    ),
    keys: [{ action: "app.filter", label: "Filter" }],
    prepare: toUnread,
  },
  {
    id: "quick",
    target: ['[data-tour="quick"]'],
    title: "Quick filters",
    body: (
      <>
        Switch between open and closed, issues and pull requests, or keep only what's your turn. The counts
        update as you work.
      </>
    ),
    prepare: toUnread,
  },
  {
    id: "sweep",
    target: ['[data-action="list.sweepAll"]', "[data-list]"],
    title: "Sweep means read",
    body: (
      <>
        Sweeping marks an item as read and takes it off Unread, even when there is nothing to answer. Sweep
        one item, or everything in the list at once. Undo puts it back.
      </>
    ),
    keys: [
      { action: "item.sweep", label: "Sweep" },
      { action: "list.sweepAll", label: "Sweep all" },
      { action: "app.undo", label: "Undo" },
    ],
    prepare: toUnread,
  },
  {
    id: "actions",
    target: ['article [aria-label="Item actions"]'],
    title: "Act without leaving",
    body: (
      <>
        Reply, label, assign, snooze and close from here. Each change waits a few seconds before it reaches
        GitHub, so Undo really undoes it.
      </>
    ),
    keys: [
      { action: "item.reply", label: "Reply" },
      { action: "item.label", label: "Labels" },
      { action: "item.snooze", label: "Snooze" },
      { action: "item.close", label: "Close" },
    ],
    prepare: openFirst,
  },
  {
    id: "session",
    target: ['[data-action="nav.session"]'],
    title: "Sweep session",
    body: (
      <>
        One card at a time with big keys, for clearing a backlog quickly. The number is how many are waiting.
      </>
    ),
    keys: [{ action: "nav.session", label: "Start" }],
  },
  {
    id: "plan",
    target: ['[data-action="nav.plan"]'],
    title: "Plan",
    body: (
      <>
        Decide when you'll do what. Today shows your day, Queue orders everything open with a repository's
        issues kept together, and Calendar spreads them over the week. Plans and notes stay on this computer.
      </>
    ),
    keys: [
      { action: "item.plan", label: "Plan for a day" },
      { action: "item.note", label: "Private note" },
      { action: "nav.plan", label: "Open" },
    ],
  },
  {
    id: "sync",
    target: ['[data-action="app.sweepNow"]'],
    title: "The next check",
    body: (
      <>
        The ring fills as the next check for changes comes closer, and shows how far along a running one is.
        Click it to see how much of GitHub's hourly budget each account has left.
      </>
    ),
    keys: [{ action: "app.sweepNow", label: "Check now" }],
  },
  {
    id: "palette",
    target: ['[data-tour="palette"]'],
    title: "Command palette",
    body: <>Search titles and comments, run any command, or jump to a repository, from anywhere.</>,
    keys: [{ action: "app.palette", label: "Open" }],
  },
  {
    id: "settings",
    target: ['[data-action="nav.settings"]'],
    title: "Rules and saved replies",
    body: (
      <>
        Settings holds rules that sweep, label or snooze items for you, saved replies you insert with ;, your
        accounts, and every shortcut, which you can rebind.
      </>
    ),
  },
  {
    id: "done",
    title: "That's everything",
    body: <>Press ? whenever you want the full list of shortcuts.</>,
    keys: [{ action: "app.shortcuts", label: "Shortcuts" }],
  },
];
