import { type InfiniteData, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useMemo } from "react";
import type { IssuePage } from "@/bindings/IssuePage";
import type { IssueSummary } from "@/bindings/IssueSummary";
import { openExternal } from "@/lib/api";
import { useHotkeys } from "@/lib/hotkeys";
import { qk, useBulkActions, useReadActions, useSweepNow } from "@/lib/queries";
import { type Section, useUi } from "@/stores/ui";
import s from "../../App.module.css";
import { ActivityPage } from "../activity/Activity";
import { Stream, useCurrentFilter } from "../inbox/Stream";
import { IssuePanel, PanelPlaceholder } from "../issue/IssuePanel";
import { NewIssueDialog } from "../newissue/NewIssue";
import { OverviewPage } from "../overview/Overview";
import { CommandPalette } from "../palette/CommandPalette";
import { ShortcutSheet } from "../palette/ShortcutSheet";
import { ReposPage } from "../repos/Repos";
import { SettingsPage } from "../settings/Settings";
import { Background } from "./Background";
import { Rail } from "./Rail";
import { Sidebar } from "./Sidebar";
import { Titlebar } from "./Titlebar";

const LABELS: Record<Section, string> = {
  inbox: "Inbox",
  overview: "Overview",
  activity: "Activity",
  repos: "Repositories",
  settings: "Settings",
};

function useVisibleIssues(): IssueSummary[] {
  const client = useQueryClient();
  const filter = useCurrentFilter();
  const data = client.getQueryData<InfiniteData<IssuePage, number>>(qk.issues(filter));
  return data?.pages.flatMap((p) => p.items) ?? [];
}

function useShellHotkeys() {
  const client = useQueryClient();
  const filter = useCurrentFilter();
  const { markRead, markUnread, markFilter } = useReadActions();
  const bulk = useBulkActions();
  const sweepNow = useSweepNow();
  const visible = useVisibleIssues();
  const ui = useUi.getState;
  const focused = (): IssueSummary | undefined => {
    const st = ui();
    if (st.selectedId)
      return (
        visible.find((i) => i.id === st.selectedId) ??
        client.getQueryData<{ summary: IssueSummary }>(qk.detail(st.selectedId))?.summary
      );
    return visible[st.focusIndex];
  };
  const move = (delta: number) => {
    const st = ui();
    if (st.section !== "inbox" || !visible.length) return;
    const next = Math.max(0, Math.min(visible.length - 1, st.focusIndex + delta));
    const issue = visible[next];
    useUi.setState({
      focusIndex: next,
      selectedId: st.selectedId && issue ? issue.id : st.selectedId,
    });
  };
  const targets = () => {
    const st = ui();
    if (st.checked.length) return st.checked;
    const f = focused();
    return f ? [f.id] : [];
  };
  useHotkeys({
    "mod+k": () => ui().setPaletteOpen(true),
    "mod+r": () => sweepNow.mutate(false),
    "?": () => ui().setShortcutsOpen(true),
    "/": () => ui().focusFilter(),
    "[": () => ui().toggleSidebar(),
    n: () => ui().setNewIssueOpen(true),
    j: () => move(1),
    ArrowDown: () => move(1),
    k: () => move(-1),
    ArrowUp: () => move(-1),
    Enter: () => {
      const f = visible[ui().focusIndex];
      if (f && ui().section === "inbox") useUi.setState({ selectedId: f.id });
    },
    Escape: () => {
      const st = ui();
      if (st.checked.length) st.setChecked([]);
      else if (st.selectedId) st.select(null);
    },
    e: () => {
      const ids = targets();
      if (!ids.length) return;
      markRead.mutate(ids);
      ui().setChecked([]);
      if (ui().selectedId && ids.includes(ui().selectedId as string) && filter.lens === "inbox") {
        const idx = visible.findIndex((i) => i.id === ui().selectedId);
        const nextIssue = visible[idx + 1] ?? visible[idx - 1];
        useUi.setState({ selectedId: nextIssue?.id ?? null });
      }
    },
    "shift+e": () => markFilter.mutate(filter),
    "shift+a": () => {
      const ids = targets();
      if (ids.length) bulk.assignSelf.mutate(ids, { onSuccess: () => ui().setChecked([]) });
    },
    u: () => {
      const ids = targets();
      if (ids.length) markUnread.mutate(ids);
    },
    x: () => {
      const f = visible[ui().focusIndex];
      if (f) ui().toggleChecked(f.id);
    },
    o: () => {
      const f = focused();
      if (f) openExternal(f.url);
    },
    l: () => ui().selectedId && ui().openEditor("labels"),
    a: () => ui().selectedId && ui().openEditor("assignees"),
    s: () => ui().selectedId && ui().openEditor("snooze"),
    "shift+c": () => ui().selectedId && ui().openEditor("close"),
    c: () => ui().selectedId && ui().focusComposer(),
    r: () => {
      const id = ui().selectedId;
      if (!id) return;
      const detail = client.getQueryData<{
        comments: { id: string; author: { login: string } | null; body: string }[];
        summary: IssueSummary;
        body: string;
      }>(qk.detail(id));
      const last = detail?.comments[detail.comments.length - 1];
      if (last)
        ui().setReply({
          issueId: id,
          commentId: last.id,
          author: last.author?.login ?? null,
          quote: last.body,
        });
      else if (detail)
        ui().setReply({
          issueId: id,
          commentId: null,
          author: detail.summary.author?.login ?? null,
          quote: detail.body,
        });
    },
    "g i": () => ui().setSection("inbox"),
    "g o": () => ui().setSection("overview"),
    "g a": () => ui().setSection("activity"),
    "g r": () => ui().setSection("repos"),
    "g s": () => ui().setSection("settings"),
  });
}

export function Shell() {
  const section = useUi((st) => st.section);
  const selectedId = useUi((st) => st.selectedId);
  const collapsed = useUi((st) => st.sidebarCollapsed);
  useShellHotkeys();
  const page = useMemo(() => {
    switch (section) {
      case "overview":
        return <OverviewPage />;
      case "activity":
        return <ActivityPage />;
      case "repos":
        return <ReposPage />;
      case "settings":
        return <SettingsPage />;
      default:
        return null;
    }
  }, [section]);
  return (
    <div className={s.app}>
      <Background />
      <Titlebar sectionLabel={LABELS[section]} />
      <div className={s.body}>
        <Rail />
        <main className={s.main}>
          {section === "inbox" ? (
            <>
              <AnimatePresence initial={false}>
                {!collapsed && (
                  <motion.div
                    key="side"
                    initial={{ width: 0, opacity: 0 }}
                    animate={{ width: "var(--sidebar-w)", opacity: 1 }}
                    exit={{ width: 0, opacity: 0 }}
                    transition={{ type: "spring", stiffness: 380, damping: 40 }}
                    style={{ display: "flex", overflow: "hidden", flex: "none" }}
                  >
                    <Sidebar />
                  </motion.div>
                )}
              </AnimatePresence>
              <Stream split />
              {selectedId ? <IssuePanel id={selectedId} /> : <PanelPlaceholder />}
            </>
          ) : (
            <motion.div
              key={section}
              className={s.page}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ type: "spring", stiffness: 300, damping: 30 }}
            >
              {page}
            </motion.div>
          )}
        </main>
      </div>
      <CommandPalette />
      <ShortcutSheet />
      <NewIssueDialog />
    </div>
  );
}
