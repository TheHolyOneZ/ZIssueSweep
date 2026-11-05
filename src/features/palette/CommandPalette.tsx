import { motion } from "motion/react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { IssueSummary } from "@/bindings/IssueSummary";
import { api, openExternal } from "@/lib/api";
import { buildFilter, withState } from "@/lib/filter-lang";
import { useRepos, useSettings, useSettingsUpdate, useSweepNow, useViews } from "@/lib/queries";
import { ago } from "@/lib/time";
import { type Section, useUi } from "@/stores/ui";
import { Kbd, RepoDot, StateIcon } from "@/ui/Bits";
import { Dialog } from "@/ui/Dialog";
import { Icon, type IconName } from "@/ui/icons";
import { LENS_META } from "../shell/Sidebar";
import s from "./Palette.module.css";

interface Item {
  id: string;
  group: string;
  label: string;
  hint?: ReactNode;
  icon: ReactNode;
  kbd?: string;
  keywords?: string;
  run: () => void;
}

function score(text: string, q: string): number {
  if (!q) return 1;
  const t = text.toLowerCase();
  const idx = t.indexOf(q);
  if (idx === 0) return 100;
  if (idx > 0) return 60 - Math.min(idx, 40);
  let ti = 0;
  let hits = 0;
  for (const ch of q) {
    const found = t.indexOf(ch, ti);
    if (found < 0) return 0;
    hits += found === ti ? 2 : 1;
    ti = found + 1;
  }
  return hits;
}

const ic = (name: IconName) => <Icon name={name} size={15} />;

export function CommandPalette() {
  const open = useUi((st) => st.paletteOpen);
  const setOpen = useUi((st) => st.setPaletteOpen);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [issues, setIssues] = useState<IssueSummary[]>([]);
  const list = useRef<HTMLDivElement>(null);
  const { data: repos } = useRepos();
  const { data: views } = useViews();
  const { data: settings } = useSettings();
  const updateSettings = useSettingsUpdate();
  const sweepNow = useSweepNow();

  useEffect(() => {
    if (open) {
      setQ("");
      setActive(0);
      setIssues([]);
    }
  }, [open]);

  useEffect(() => {
    if (!open || q.trim().length < 2) {
      setIssues([]);
      return;
    }
    const t = setTimeout(() => {
      api
        .listIssues(buildFilter({ lens: "all" }, q.trim()), 8, 0)
        .then((p) => setIssues(p.items))
        .catch(() => setIssues([]));
    }, 140);
    return () => clearTimeout(t);
  }, [q, open]);

  const close = () => setOpen(false);
  const go = (section: Section) => () => useUi.getState().setSection(section);

  const items = useMemo<Item[]>(() => {
    const base: Item[] = [
      {
        id: "sweep",
        group: "Actions",
        label: "Sweep now",
        icon: ic("sweep"),
        kbd: "Ctrl+R",
        keywords: "sync refresh fetch",
        run: () => sweepNow.mutate(false),
      },
      {
        id: "deep",
        group: "Actions",
        label: "Deep sweep",
        hint: "Rediscover repositories, refetch open issues and finish closed history",
        icon: ic("layers"),
        keywords: "full resync",
        run: () => sweepNow.mutate(true),
      },
      {
        id: "states-all",
        group: "Actions",
        label: "Show open and closed issues",
        hint: "Switch the current list to all states",
        icon: ic("layers"),
        keywords: "is:all closed history everything both",
        run: () => {
          const st = useUi.getState();
          useUi.setState({ section: "inbox", query: withState(st.query, st.lens, "all") });
        },
      },
      {
        id: "states-closed",
        group: "Actions",
        label: "Show closed issues",
        icon: ic("issueDone"),
        keywords: "is:closed done finished",
        run: () => {
          const st = useUi.getState();
          useUi.setState({ section: "inbox", query: withState(st.query, st.lens, "closed") });
        },
      },
      {
        id: "rebuild-history",
        group: "Actions",
        label: "Rebuild closed history",
        hint: "Reload every closed issue from GitHub",
        icon: ic("refresh"),
        keywords: "closed history backfill reload",
        run: () => api.rebuildHistory().then(() => sweepNow.mutate(true)),
      },
      {
        id: "new",
        group: "Actions",
        label: "New issue",
        icon: ic("plus"),
        kbd: "N",
        keywords: "create open",
        run: () => useUi.getState().setNewIssueOpen(true),
      },
      {
        id: "filter",
        group: "Actions",
        label: "Filter issues",
        icon: ic("filter"),
        kbd: "/",
        run: () => useUi.getState().focusFilter(),
      },
      {
        id: "theme",
        group: "Actions",
        label: settings?.theme === "paper" ? "Switch to Ink (dark)" : "Switch to Paper (light)",
        icon: ic(settings?.theme === "paper" ? "moon" : "sun"),
        keywords: "theme dark light appearance",
        run: () =>
          settings &&
          updateSettings.mutate({
            ...settings,
            theme: settings.theme === "paper" ? "ink" : "paper",
          }),
      },
      {
        id: "density",
        group: "Actions",
        label: settings?.density === "compact" ? "Use cozy density" : "Use compact density",
        icon: ic("list"),
        keywords: "density compact cozy",
        run: () =>
          settings &&
          updateSettings.mutate({
            ...settings,
            density: settings.density === "compact" ? "cozy" : "compact",
          }),
      },
      {
        id: "keys",
        group: "Actions",
        label: "Keyboard shortcuts",
        icon: ic("keyboard"),
        kbd: "?",
        run: () => useUi.getState().setShortcutsOpen(true),
      },
      {
        id: "g-overview",
        group: "Go to",
        label: "Overview",
        icon: ic("radar"),
        kbd: "G+O",
        run: go("overview"),
      },
      {
        id: "g-activity",
        group: "Go to",
        label: "Activity",
        icon: ic("pulse"),
        kbd: "G+A",
        run: go("activity"),
      },
      {
        id: "g-repos",
        group: "Go to",
        label: "Repositories",
        icon: ic("stack"),
        kbd: "G+R",
        run: go("repos"),
      },
      {
        id: "g-settings",
        group: "Go to",
        label: "Settings",
        icon: ic("gear"),
        kbd: "G+S",
        run: go("settings"),
      },
      ...(Object.keys(LENS_META) as (keyof typeof LENS_META)[]).map((lens) => ({
        id: `lens-${lens}`,
        group: "Lenses",
        label: LENS_META[lens].label,
        hint: LENS_META[lens].hint,
        icon: ic(LENS_META[lens].icon),
        run: () => useUi.getState().setLens(lens),
      })),
      ...(views ?? []).map((v) => ({
        id: `view-${v.id}`,
        group: "Views",
        label: v.name,
        hint: <span className={s.mono}>{v.query}</span>,
        icon: ic((v.icon as IconName) || "spark"),
        run: () => useUi.getState().applyView(v.id, v.query),
      })),
    ];
    const repoItems: Item[] = (repos ?? [])
      .filter((r) => !r.excluded)
      .map((r) => ({
        id: `repo-${r.id}`,
        group: "Repositories",
        label: r.fullName,
        hint: r.unread ? `${r.unread} unread · ${r.cachedOpen} open` : `${r.cachedOpen} open`,
        icon: <RepoDot fullName={r.fullName} size={9} />,
        run: () =>
          useUi.setState({
            lens: "open",
            query: `repo:${r.fullName}`,
            viewId: null,
            section: "inbox",
            focusIndex: 0,
          }),
      }));
    const needle = q.trim().toLowerCase();
    const scored = [...base, ...repoItems]
      .map((it) => ({
        it,
        sc: Math.max(score(it.label, needle), it.keywords ? score(it.keywords, needle) * 0.8 : 0),
      }))
      .filter((x) => x.sc > 0)
      .sort((a, b) => b.sc - a.sc);
    const limited = needle
      ? scored.slice(0, 14).map((x) => x.it)
      : base.filter((b) => b.group !== "Lenses").slice(0, 11);
    const issueItems: Item[] = issues.map((i) => ({
      id: `issue-${i.id}`,
      group: "Issues",
      label: i.title,
      hint: (
        <span className={s.mono}>
          {i.repoFullName}#{i.number} · {ago(i.updatedAt)}
        </span>
      ),
      icon: <StateIcon state={i.state} reason={i.stateReason} size={15} />,
      run: () => useUi.setState({ selectedId: i.id, section: "inbox" }),
    }));
    const order = ["Issues", "Actions", "Go to", "Lenses", "Views", "Repositories"];
    return [...issueItems, ...limited].sort(
      (a, b) => order.indexOf(a.group) - order.indexOf(b.group),
    );
  }, [q, repos, views, settings, issues, sweepNow, updateSettings]);

  useEffect(() => setActive(0), [items.length, q]);
  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const run = (item: Item | undefined) => {
    if (!item) return;
    close();
    setTimeout(item.run, 10);
  };

  let lastGroup = "";
  return (
    <Dialog open={open} onClose={close} bare width={640} top="11vh">
      <div className={s.palette}>
        <div className={s.inputRow}>
          <Icon name="search" size={19} />
          <input
            autoFocus
            value={q}
            placeholder="Search issues, jump to repos, run actions…"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => Math.min(items.length - 1, a + 1));
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(0, a - 1));
              }
              if (e.key === "Enter") {
                e.preventDefault();
                const item = items[active];
                if (e.ctrlKey || e.metaKey) {
                  const issue = issues.find((i) => `issue-${i.id}` === item?.id);
                  if (issue) {
                    close();
                    openExternal(issue.url);
                    return;
                  }
                }
                run(item);
              }
            }}
          />
          <motion.span
            className={s.scan}
            animate={{ x: ["-100%", "250%"] }}
            transition={{ duration: 2.6, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
          />
        </div>
        <div className={s.results} ref={list}>
          {items.length === 0 && <div className={s.none}>No matches for “{q}”.</div>}
          {items.map((item, i) => {
            const header = item.group !== lastGroup ? item.group : null;
            lastGroup = item.group;
            return (
              <div key={item.id}>
                {header && <div className={s.group}>{header}</div>}
                <button
                  type="button"
                  className={s.item}
                  data-active={i === active}
                  data-index={i}
                  onMouseMove={() => setActive(i)}
                  onClick={() => run(item)}
                >
                  {i === active && (
                    <motion.span
                      layoutId="palette-hl"
                      className={s.hl}
                      transition={{ type: "spring", stiffness: 700, damping: 48 }}
                    />
                  )}
                  <span className={s.icon}>{item.icon}</span>
                  <span className={s.text}>
                    <span className={s.label}>{item.label}</span>
                    {item.hint && <span className={s.hint}>{item.hint}</span>}
                  </span>
                  {item.kbd && <Kbd>{item.kbd}</Kbd>}
                </button>
              </div>
            );
          })}
        </div>
        <div className={s.foot}>
          <span>
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd> navigate
          </span>
          <span>
            <Kbd>↵</Kbd> open
          </span>
          <span>
            <Kbd>Ctrl+↵</Kbd> open on GitHub
          </span>
          <span style={{ marginLeft: "auto" }}>
            <Kbd>Esc</Kbd> close
          </span>
        </div>
      </div>
    </Dialog>
  );
}
