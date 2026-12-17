import { DEFAULTS, go, useNav } from "@/app/nav";
import { play } from "@/app/sound";
import { useLayout, useSelection, useUi } from "@/app/stores";
import { originOf, switchTheme } from "@/app/themeSwitch";
import { undo } from "@/data/act";
import { commands } from "@/data/ipc";
import { useToasts } from "@/data/toasts";
import { listRef, markNav, openSoon } from "@/features/item/listref";
import * as ops from "@/features/item/ops";
import { useNoteEdit } from "@/features/plan/data";
import { today } from "@/lib/day";
import { confirm } from "@/ui/Confirm";
import { define, REOPEN_DENIED, REOPEN_DETAIL } from "./registry";

const isList = (s: string) => s === "inbox" || s === "pulls";

function moveFocus(delta: number) {
  const ids = listRef.ids;
  if (!ids.length) return;
  const sel = useSelection.getState();
  const route = useNav.getState().route;
  const cur = sel.focused ?? route.item;
  const idx = cur == null ? -1 : ids.indexOf(cur);
  const next =
    ids[Math.max(0, Math.min(ids.length - 1, idx < 0 ? (delta > 0 ? 0 : ids.length - 1) : idx + delta))];
  if (next == null) return;
  sel.setFocused(next);
  markNav();
  openSoon(() => go({ item: next }, { replace: true }));
}

define(
  {
    id: "nav.inbox",
    title: "Go to Inbox",
    group: "Navigate",
    icon: "inbox",
    keys: ["g i"],
    scope: "global",
    run: () => go({ section: "inbox" }),
  },
  {
    id: "nav.pulls",
    title: "Go to Pull requests",
    group: "Navigate",
    icon: "pulls",
    keys: ["g p"],
    scope: "global",
    run: () => go({ section: "pulls" }),
  },
  {
    id: "nav.board",
    title: "Go to Board",
    group: "Navigate",
    icon: "board",
    keys: ["g b"],
    scope: "global",
    run: () => go({ section: "board" }),
  },
  {
    id: "nav.overview",
    title: "Go to Overview",
    group: "Navigate",
    icon: "overview",
    keys: ["g o"],
    scope: "global",
    run: () => go({ section: "overview" }),
  },
  {
    id: "nav.activity",
    title: "Go to Activity",
    group: "Navigate",
    icon: "activity",
    keys: ["g a"],
    scope: "global",
    run: () => go({ section: "activity" }),
  },
  {
    id: "nav.plan",
    title: "Go to Plan",
    group: "Navigate",
    icon: "calendar",
    keys: ["g l"],
    scope: "global",
    keywords: "today queue calendar schedule priority",
    run: () => go({ section: "plan" }),
  },
  {
    id: "nav.repos",
    title: "Go to Repositories",
    group: "Navigate",
    icon: "repos",
    keys: ["g r"],
    scope: "global",
    run: () => go({ section: "repos" }),
  },
  {
    id: "nav.settings",
    title: "Open Settings",
    group: "Navigate",
    icon: "settings",
    keys: ["mod+,"],
    scope: "global",
    allowInInput: true,
    run: () => go({ section: "settings" }),
  },
  {
    id: "nav.session",
    title: "Start a sweep session",
    group: "Sweep",
    icon: "session",
    keys: ["g s"],
    scope: "global",
    run: () => go({ ...DEFAULTS.session, section: "session" }),
  },
  {
    id: "nav.back",
    title: "Back",
    group: "Navigate",
    icon: "back",
    keys: ["alt+arrowleft"],
    scope: "global",
    allowInInput: true,
    run: () => useNav.getState().back(),
  },
  {
    id: "nav.forward",
    title: "Forward",
    group: "Navigate",
    icon: "forward",
    keys: ["alt+arrowright"],
    scope: "global",
    allowInInput: true,
    run: () => useNav.getState().forward(),
  },
  {
    id: "app.palette",
    title: "Search or run a command",
    group: "App",
    icon: "search",
    keys: ["mod+k"],
    scope: "global",
    allowInInput: true,
    hidden: true,
    run: () => useUi.getState().open(useUi.getState().overlay === "palette" ? null : "palette"),
  },
  {
    id: "app.shortcuts",
    title: "Keyboard shortcuts",
    group: "App",
    icon: "keyboard",
    keys: ["?"],
    scope: "global",
    run: () => useUi.getState().open("shortcuts"),
  },
  {
    id: "app.tour",
    title: "Take the tour",
    group: "App",
    icon: "views",
    scope: "global",
    keywords: "help guide introduction walkthrough onboarding",
    run: async () => {
      const { startTour } = await import("@/features/tour/Tour");
      startTour();
    },
  },
  {
    id: "app.filter",
    title: "Filter the list",
    group: "List",
    icon: "filter",
    keys: ["/"],
    scope: "list",
    run: () => document.querySelector<HTMLInputElement>("[data-filter-input]")?.focus(),
  },
  {
    id: "app.sweepNow",
    title: "Sweep now",
    group: "Sweep",
    icon: "refresh",
    keys: ["shift+r"],
    scope: "global",
    keywords: "sync refresh fetch",
    run: () => commands.sweepNow(false),
  },
  {
    id: "app.deepSweep",
    title: "Deep sweep (check every repo)",
    group: "Sweep",
    icon: "overview",
    scope: "global",
    keywords: "full sync",
    run: () => commands.sweepNow(true),
  },
  {
    id: "app.newIssue",
    title: "New issue",
    group: "Items",
    icon: "plus",
    keys: ["n"],
    scope: "global",
    run: () => useUi.getState().open("newIssue"),
  },
  {
    id: "app.followLink",
    title: "Follow an issue by link",
    group: "Items",
    icon: "bell",
    scope: "global",
    keywords: "track subscribe watch url paste link other repository",
    run: () => useUi.getState().open("followLink"),
  },
  {
    id: "app.sidebar",
    title: "Toggle sidebar",
    group: "App",
    icon: "sidebar",
    keys: ["mod+b"],
    scope: "global",
    run: () => useLayout.getState().setSidebar(!useLayout.getState().sidebar),
  },
  {
    id: "app.theme",
    title: "Switch between night and day",
    group: "App",
    icon: "moon",
    keys: ["mod+shift+l"],
    scope: "global",
    keywords: "theme dark light",
    run: () => {
      const now = document.documentElement.dataset.tone === "light" ? "day" : "night";
      const origin = originOf(
        document.activeElement && document.activeElement !== document.body
          ? document.activeElement
          : document.querySelector("[data-theme-anchor]"),
      );
      switchTheme(now === "day" ? "night" : "day", origin);
    },
  },
  {
    id: "app.undo",
    title: "Undo",
    group: "App",
    icon: "undo",
    keys: ["u", "mod+z"],
    scope: "global",
    when: () => useToasts.getState().toasts.some((t) => t.undoToken),
    run: () => {
      const t = [...useToasts.getState().toasts].reverse().find((x) => x.undoToken);
      if (t?.undoToken) void undo(t.undoToken);
    },
  },
  {
    id: "list.next",
    title: "Next item",
    group: "List",
    icon: "chevronDown",
    keys: ["j", "arrowdown"],
    scope: "list",
    hidden: true,
    run: () => {
      moveFocus(1);
      play("tick");
    },
  },
  {
    id: "list.prev",
    title: "Previous item",
    group: "List",
    icon: "chevronDown",
    keys: ["k", "arrowup"],
    scope: "list",
    hidden: true,
    run: () => {
      moveFocus(-1);
      play("tick");
    },
  },
  {
    id: "list.first",
    title: "First item",
    group: "List",
    keys: ["home"],
    scope: "list",
    hidden: true,
    run: () => moveFocus(-1e9),
  },
  {
    id: "list.last",
    title: "Last item",
    group: "List",
    keys: ["end"],
    scope: "list",
    hidden: true,
    run: () => moveFocus(1e9),
  },
  {
    id: "list.open",
    title: "Open item",
    group: "List",
    keys: ["enter", "o"],
    scope: "list",
    hidden: true,
    when: (c) => c.targets.length > 0,
    run: (c) => {
      const id = useSelection.getState().focused ?? c.targets[0];
      if (id != null) go({ item: id });
      requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-detail-scroll]")?.focus());
    },
  },
  {
    id: "list.select",
    title: "Select item",
    group: "List",
    icon: "check",
    keys: ["x"],
    scope: "list",
    when: () => useSelection.getState().focused != null || useNav.getState().route.item != null,
    run: () => {
      const s = useSelection.getState();
      const id = s.focused ?? useNav.getState().route.item;
      if (id != null) s.toggle(id);
    },
  },
  {
    id: "list.selectAll",
    title: "Select all loaded items",
    group: "List",
    icon: "tasks",
    keys: ["mod+a"],
    scope: "list",
    run: () => useSelection.getState().setSelected(listRef.ids),
  },
  {
    id: "list.escape",
    title: "Clear selection or close the item",
    group: "List",
    keys: ["escape"],
    scope: "list",
    hidden: true,
    when: () => useSelection.getState().selected.size > 0 || useNav.getState().route.item != null,
    run: () => {
      const s = useSelection.getState();
      if (s.selected.size) s.clear();
      else go({ item: null });
    },
  },
  {
    id: "list.sweepAll",
    title: "Sweep everything in this list",
    group: "Sweep",
    icon: "sweep",
    keys: ["shift+e"],
    scope: "list",
    keywords: "mark all read",
    when: (c) => isList(c.route.section) && listRef.ids.length > 0,
    run: async (c) => {
      const ok = await confirm({
        title: "Sweep the whole list?",
        body: "Every item that matches this list and filter is marked as read. You can undo it for a few seconds.",
        confirm: "Sweep all",
      });
      if (!ok) return;
      const { act } = await import("@/data/act");
      await act({ type: "markQueryRead", ctx: { scope: c.route.scope, lens: c.route.lens, q: c.route.q } });
    },
  },
  {
    id: "item.sweep",
    title: "Sweep (mark read)",
    group: "Items",
    icon: "sweep",
    keys: ["e"],
    scope: "items",
    keywords: "mark read done archive",
    run: (c) => ops.sweep(c.targets),
  },
  {
    id: "item.unread",
    title: "Mark unread",
    group: "Items",
    icon: "unread",
    keys: ["shift+u"],
    scope: "items",
    run: (c) => ops.markUnread(c.targets),
  },
  {
    id: "item.snooze",
    title: "Snooze…",
    group: "Items",
    icon: "snooze",
    keys: ["s"],
    scope: "items",
    run: () => useUi.getState().open("snooze"),
  },
  {
    id: "item.plan",
    title: "Plan for a day…",
    group: "Plan",
    icon: "calendar",
    keys: ["p"],
    scope: "items",
    keywords: "schedule calendar due later",
    run: () => useUi.getState().open("plan"),
  },
  {
    id: "item.planToday",
    title: "Plan for today",
    group: "Plan",
    icon: "calendar",
    keys: ["shift+p"],
    scope: "items",
    when: (c) => c.items.some((i) => i.plan?.day !== today()),
    run: (c) => ops.plan(c.targets, today()),
  },
  {
    id: "item.unplan",
    title: "Remove from plan",
    group: "Plan",
    icon: "calendar",
    scope: "items",
    when: (c) => c.items.some((i) => i.plan?.day != null),
    run: (c) => ops.plan(c.targets, null),
  },
  {
    id: "item.note",
    title: "Write a private note",
    group: "Plan",
    icon: "note",
    keys: ["shift+n"],
    scope: "items",
    keywords: "notes memo remember",
    run: (c) => {
      const id = c.targets[0];
      if (id == null) return;
      if (useNav.getState().route.item !== id) go({ item: id });
      useNoteEdit.getState().edit(id);
    },
  },
  {
    id: "plan.auto",
    title: "Auto-plan the coming days",
    group: "Plan",
    icon: "calendar",
    scope: "global",
    keywords: "schedule distribute fill week",
    run: () => useUi.getState().open("autoPlan"),
  },
  {
    id: "plan.today",
    title: "Plan: Today",
    group: "Plan",
    icon: "calendar",
    scope: "global",
    run: () => go({ section: "plan", tab: "today", item: null }),
  },
  {
    id: "plan.queue",
    title: "Plan: Queue",
    group: "Plan",
    icon: "list",
    scope: "global",
    keywords: "order priority repos group",
    run: () => go({ section: "plan", tab: "queue", item: null }),
  },
  {
    id: "plan.calendar",
    title: "Plan: Calendar",
    group: "Plan",
    icon: "calendar",
    scope: "global",
    keywords: "week schedule",
    run: () => go({ section: "plan", tab: "calendar", item: null }),
  },
  {
    id: "item.unsnooze",
    title: "Wake up now",
    group: "Items",
    icon: "bell",
    scope: "items",
    when: (c) => c.items.some((i) => i.snoozedUntil != null),
    run: (c) => ops.unsnooze(c.targets),
  },
  {
    id: "item.reply",
    title: "Reply",
    group: "Items",
    icon: "reply",
    keys: ["r"],
    scope: "items",
    when: (c) => c.targets.length === 1,
    run: (c) => {
      if (c.route.item !== c.targets[0]) go({ item: c.targets[0] ?? null });
      requestAnimationFrame(() => useUi.getState().focusComposer());
    },
  },
  {
    id: "item.label",
    title: "Labels…",
    needs: "triage",
    denied: "Only maintainers can set labels",
    group: "Items",
    icon: "label",
    keys: ["l"],
    scope: "items",
    run: () => useUi.getState().open("labels"),
  },
  {
    id: "item.assign",
    title: "Assignees…",
    needs: "triage",
    denied: "Only maintainers can assign people",
    group: "Items",
    icon: "assign",
    keys: ["a"],
    scope: "items",
    run: () => useUi.getState().open("assignees"),
  },
  {
    id: "item.assignMe",
    title: "Assign to me",
    needs: "triage",
    denied: "Only maintainers can assign people",
    group: "Items",
    icon: "person",
    keys: ["i"],
    scope: "items",
    run: async (c) => {
      const { queryClient } = await import("@/data/client");
      const { qk } = await import("@/data/keys");
      const accounts = queryClient.getQueryData<{ host: string; login: string }[]>(qk.accounts()) ?? [];
      const byHost = new Map<string, number[]>();
      for (const it of c.items) {
        const me = accounts.find((a) => a.host === it.host)?.login;
        if (!me) continue;
        const list = byHost.get(me) ?? [];
        list.push(it.id);
        byHost.set(me, list);
      }
      const allMine = c.items.every((it) =>
        it.assignees.some((a) => a.login === accounts.find((x) => x.host === it.host)?.login),
      );
      for (const [me, ids] of byHost) await ops.setAssignees(ids, allMine ? [] : [me], allMine ? [me] : []);
    },
  },
  {
    id: "item.milestone",
    title: "Milestone…",
    needs: "triage",
    denied: "Only maintainers can set milestones",
    group: "Items",
    icon: "milestone",
    keys: ["m"],
    scope: "items",
    run: () => useUi.getState().open("milestone"),
  },
  {
    id: "item.type",
    title: "Issue type…",
    needs: "triage",
    denied: "Only maintainers can set the issue type",
    group: "Items",
    icon: "shapes",
    keys: ["t"],
    scope: "items",
    keywords: "bug feature task kind",
    when: (c) => c.items.length > 0 && c.items.every((i) => i.kind === "issue"),
    run: () => useUi.getState().open("issueType"),
  },
  {
    id: "item.close",
    title: "Close…",
    needs: "close",
    denied: "Only its author and maintainers can close it",
    group: "Items",
    icon: "issueClosed",
    keys: ["c"],
    scope: "items",
    when: (c) => c.items.some((i) => i.state === "open"),
    run: () => useUi.getState().open("close"),
  },
  {
    id: "item.reopen",
    title: "Reopen",
    needs: "reopen",
    denied: REOPEN_DENIED,
    deniedDetail: REOPEN_DETAIL,
    group: "Items",
    icon: "undo",
    keys: ["shift+c"],
    scope: "items",
    when: (c) => c.items.some((i) => i.state === "closed"),
    run: (c) => ops.reopen(c.items.filter((i) => i.state === "closed").map((i) => i.id)),
  },
  {
    id: "item.open",
    title: "Open on GitHub",
    group: "Items",
    icon: "external",
    keys: ["shift+o"],
    scope: "items",
    when: (c) => c.items.length === 1,
    run: (c) => c.item && ops.openExternal(c.item.url),
  },
  {
    id: "item.copy",
    title: "Copy link",
    group: "Items",
    icon: "link",
    keys: ["y"],
    scope: "items",
    when: (c) => c.items.length >= 1,
    run: (c) => ops.copyText(c.items.map((i) => i.url).join("\n")),
  },
  {
    id: "item.follow",
    title: "Follow",
    group: "Items",
    icon: "bell",
    scope: "items",
    keywords: "subscribe watch track keep",
    when: (c) => c.items.length === 1 && !c.item?.following,
    run: (c) => c.item && ops.follow(c.item, true),
  },
  {
    id: "item.unfollow",
    title: "Stop following",
    group: "Items",
    icon: "bell",
    scope: "items",
    keywords: "unsubscribe unwatch untrack",
    when: (c) => c.items.length === 1 && !!c.item?.following,
    run: (c) => c.item && ops.follow(c.item, false),
  },
  {
    id: "item.copyRef",
    title: "Copy reference",
    group: "Items",
    icon: "copy",
    keys: ["shift+y"],
    scope: "items",
    when: (c) => c.items.length >= 1,
    run: (c) =>
      ops.copyText(c.items.map((i) => `${i.repoFullName}#${i.number}`).join(" "), "Reference copied"),
  },
  {
    id: "item.refresh",
    title: "Refresh from GitHub",
    group: "Items",
    icon: "refresh",
    keys: ["mod+shift+r"],
    scope: "items",
    when: (c) => c.targets.length === 1,
    run: async (c) => {
      const { queryClient } = await import("@/data/client");
      const { qk } = await import("@/data/keys");
      const id = c.targets[0]!;
      const d = await commands.itemRefresh(id).catch(() => null);
      if (d) queryClient.setQueryData(qk.detail(id), d);
    },
  },
  {
    id: "item.mergeOpen",
    title: "Merge pull request…",
    group: "Pull requests",
    icon: "merge",
    keys: ["shift+m"],
    scope: "items",
    when: (c) => c.items.length === 1 && c.item?.kind === "pr" && c.item.state === "open",
    run: (c) => {
      if (c.route.item !== c.targets[0]) go({ item: c.targets[0] ?? null });
      requestAnimationFrame(() =>
        document.querySelector<HTMLButtonElement>('[data-action="pr.merge"]')?.click(),
      );
    },
  },
  {
    id: "item.review",
    title: "Review pull request…",
    group: "Pull requests",
    icon: "approve",
    keys: ["v"],
    scope: "items",
    when: (c) => c.items.length === 1 && c.item?.kind === "pr" && c.item.state === "open",
    run: (c) => {
      if (c.route.item !== c.targets[0]) go({ item: c.targets[0] ?? null });
      requestAnimationFrame(() =>
        document.querySelector<HTMLButtonElement>('[data-action="pr.review"]')?.click(),
      );
    },
  },
);
