import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { type ReactNode, useMemo, useState } from "react";
import type { Lens } from "@/bindings/Lens";
import type { Repo } from "@/bindings/Repo";
import { api, openExternal } from "@/lib/api";
import { hasToken } from "@/lib/filter-lang";
import { qk, useCounts, useRepoFlags, useRepos, useViews } from "@/lib/queries";
import { toast, useUi } from "@/stores/ui";
import { RepoDot, RollingNumber } from "@/ui/Bits";
import { IconButton } from "@/ui/Button";
import { TextField } from "@/ui/Controls";
import { Icon, type IconName } from "@/ui/icons";
import { ContextMenu, type MenuItem } from "@/ui/Popover";
import s from "./Sidebar.module.css";

export const LENS_META: Record<Lens, { label: string; icon: IconName; hint: string }> = {
  inbox: { label: "Inbox", icon: "inbox", hint: "New issues and comments you have not swept" },
  assigned: { label: "Assigned to me", icon: "target", hint: "Open issues assigned to you" },
  mentioned: { label: "Mentioned", icon: "at", hint: "Open issues where you were @mentioned" },
  needsReply: {
    label: "Needs reply",
    icon: "reply",
    hint: "Open issues where the last word is not yours",
  },
  created: { label: "Created by me", icon: "edit", hint: "Issues you opened" },
  stale: { label: "Stale", icon: "clock", hint: "Open issues with no activity for a while" },
  snoozed: { label: "Snoozed", icon: "bellOff", hint: "Hidden until their snooze ends" },
  open: {
    label: "All issues",
    icon: "issueOpen",
    hint: "Every issue across your repos",
  },
  closed: { label: "Closed", icon: "issueDone", hint: "Every closed issue across your repos" },
  all: {
    label: "Everything",
    icon: "layers",
    hint: "Every issue in every state, including muted repos",
  },
};

const PRIMARY: Lens[] = ["inbox", "assigned", "mentioned", "needsReply", "created"];
const SECONDARY: Lens[] = ["open", "stale", "snoozed"];

function Row({
  active,
  icon,
  label,
  count,
  unread,
  onClick,
  onContextMenu,
  className,
  dot,
  title,
}: {
  active: boolean;
  icon?: IconName;
  label: ReactNode;
  count?: number;
  unread?: boolean;
  onClick: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  className?: string;
  dot?: ReactNode;
  title?: string;
}) {
  return (
    <button
      type="button"
      className={`${s.row} ${className ?? ""}`}
      data-active={active}
      onClick={onClick}
      onContextMenu={onContextMenu}
      title={title}
    >
      <span className={s.rowBg} />
      {active && (
        <motion.span
          layoutId="side-active"
          className={s.active}
          transition={{ type: "spring", stiffness: 520, damping: 40 }}
        />
      )}
      {dot ??
        (icon && (
          <span className={s.rowIcon}>
            <Icon name={icon} size={16} />
          </span>
        ))}
      <span className={s.label}>{label}</span>
      {count !== undefined && count > 0 && (
        <span className={`${s.num} ${unread ? s.unreadNum : ""}`}>
          <RollingNumber value={count} />
        </span>
      )}
    </button>
  );
}

function RepoTree({
  repos,
  query,
  onPick,
}: {
  repos: Repo[];
  query: string;
  onPick: (r: Repo) => void;
}) {
  const [filter, setFilter] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [menu, setMenu] = useState<{ point: { x: number; y: number }; repo: Repo } | null>(null);
  const flags = useRepoFlags();
  const visible = repos.filter(
    (r) =>
      !r.excluded &&
      r.hasIssues &&
      (!filter || r.fullName.toLowerCase().includes(filter.toLowerCase())),
  );
  const pinned = visible.filter((r) => r.pinned);
  const groups = useMemo(() => {
    const map = new Map<string, Repo[]>();
    for (const r of visible.filter((x) => !x.pinned)) {
      const list = map.get(r.owner) ?? [];
      list.push(r);
      map.set(r.owner, list);
    }
    return [...map.entries()].sort(
      (a, b) =>
        b[1].reduce((n, r) => n + r.unread, 0) - a[1].reduce((n, r) => n + r.unread, 0) ||
        a[0].localeCompare(b[0]),
    );
  }, [visible]);
  const items: MenuItem[] = menu
    ? [
        {
          key: "open",
          label: "Show open issues",
          icon: "issueOpen",
          onSelect: () => onPick(menu.repo),
        },
        {
          key: "pin",
          label: menu.repo.pinned ? "Unpin" : "Pin to top",
          icon: "pin",
          onSelect: () => flags.mutate({ id: menu.repo.id, flags: { pinned: !menu.repo.pinned } }),
        },
        {
          key: "mute",
          label: menu.repo.muted ? "Unmute" : "Mute in inbox",
          icon: menu.repo.muted ? "bell" : "bellOff",
          onSelect: () => flags.mutate({ id: menu.repo.id, flags: { muted: !menu.repo.muted } }),
        },
        { key: "d", divider: true, label: "" },
        {
          key: "gh",
          label: "Open on GitHub",
          icon: "external",
          onSelect: () => openExternal(`${menu.repo.url}/issues`),
        },
        {
          key: "ex",
          label: "Stop sweeping",
          icon: "eyeOff",
          danger: true,
          onSelect: () => flags.mutate({ id: menu.repo.id, flags: { excluded: true } }),
        },
      ]
    : [];
  const repoRow = (r: Repo) => (
    <Row
      key={r.id}
      className={s.repo}
      active={hasToken(query, "repo", r.fullName)}
      dot={<RepoDot fullName={r.fullName} size={7} />}
      label={r.name}
      count={r.unread || undefined}
      unread
      title={`${r.fullName}${r.muted ? " · muted" : ""}`}
      onClick={() => onPick(r)}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ point: { x: e.clientX, y: e.clientY }, repo: r });
      }}
    />
  );
  return (
    <>
      <div className={s.search}>
        <TextField
          icon="search"
          placeholder="Filter repositories"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>
      {pinned.length > 0 && (
        <>
          <div className={s.owner} style={{ cursor: "default" }}>
            <Icon name="pin" size={12} />
            <span>Pinned</span>
          </div>
          {pinned.map(repoRow)}
        </>
      )}
      {groups.map(([owner, list]) => {
        const isCollapsed =
          collapsed[owner] ?? (groups.length > 3 && list.every((r) => r.unread === 0) && !filter);
        const unread = list.reduce((n, r) => n + r.unread, 0);
        return (
          <div key={owner}>
            <button
              type="button"
              className={s.owner}
              onClick={() => setCollapsed((c) => ({ ...c, [owner]: !isCollapsed }))}
            >
              <motion.span
                animate={{ rotate: isCollapsed ? 0 : 90 }}
                style={{ display: "grid", flex: "none" }}
              >
                <Icon name="chevronRight" size={12} />
              </motion.span>
              <span>{owner}</span>
              <span className={s.num} style={{ flex: "none" }}>
                {unread > 0 ? <b style={{ color: "var(--accent-text)" }}>{unread}</b> : list.length}
              </span>
            </button>
            <AnimatePresence initial={false}>
              {!isCollapsed && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ type: "spring", stiffness: 400, damping: 40 }}
                  style={{ overflow: "hidden" }}
                >
                  {list.map(repoRow)}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
      <ContextMenu items={items} point={menu?.point ?? null} onClose={() => setMenu(null)} />
    </>
  );
}

export function Sidebar() {
  const lens = useUi((st) => st.lens);
  const query = useUi((st) => st.query);
  const viewId = useUi((st) => st.viewId);
  const setLens = useUi((st) => st.setLens);
  const applyView = useUi((st) => st.applyView);
  const { data: counts } = useCounts();
  const { data: repos } = useRepos();
  const { data: views } = useViews();
  const client = useQueryClient();
  const [viewMenu, setViewMenu] = useState<{ point: { x: number; y: number }; id: number } | null>(
    null,
  );
  const count = (l: Lens) => counts?.find((c) => c.lens === l)?.count ?? 0;
  const tracked = repos?.filter((r) => !r.excluded).length ?? 0;
  const pickRepo = (r: Repo) =>
    useUi.setState({
      lens: "open",
      query: `repo:${r.fullName}`,
      viewId: null,
      section: "inbox",
      focusIndex: 0,
      checked: [],
    });
  const [naming, setNaming] = useState<string | null>(null);
  const saveCurrent = (name: string) => {
    if (!name.trim()) return setNaming(null);
    api.saveView(null, name.trim(), query, "spark").then((v) => {
      client.invalidateQueries({ queryKey: qk.views });
      applyView(v.id, v.query);
      setNaming(null);
      toast({ tone: "success", title: "View saved", body: v.name });
    });
  };
  return (
    <aside className={s.side}>
      <div className={s.scroll}>
        <LayoutGroup id="sidebar">
          {PRIMARY.map((l) => (
            <Row
              key={l}
              active={lens === l && !viewId}
              icon={LENS_META[l].icon}
              label={LENS_META[l].label}
              count={count(l)}
              unread={l === "inbox"}
              title={LENS_META[l].hint}
              onClick={() => setLens(l)}
            />
          ))}
          <div className={s.heading}>
            <span>Views</span>
            {query.trim() && !viewId && naming === null && (
              <IconButton
                small
                icon="plus"
                label="Save current filter as view"
                className={s.addView}
                onClick={() => setNaming("")}
              />
            )}
          </div>
          {naming !== null && (
            <div className={s.viewForm}>
              <TextField
                autoFocus
                icon="spark"
                placeholder="Name this view"
                value={naming}
                onChange={(e) => setNaming(e.target.value)}
                onBlur={() => !naming.trim() && setNaming(null)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") saveCurrent(naming);
                  if (e.key === "Escape") setNaming(null);
                }}
              />
            </div>
          )}
          {(views ?? []).map((v) => (
            <Row
              key={v.id}
              active={viewId === v.id}
              icon={(v.icon as IconName) || "spark"}
              label={v.name}
              title={v.query}
              onClick={() => applyView(v.id, v.query)}
              onContextMenu={(e) => {
                e.preventDefault();
                setViewMenu({ point: { x: e.clientX, y: e.clientY }, id: v.id });
              }}
            />
          ))}
          {SECONDARY.map((l) => (
            <Row
              key={l}
              active={lens === l && !viewId && !query.startsWith("repo:")}
              icon={LENS_META[l].icon}
              label={LENS_META[l].label}
              count={l === "closed" ? undefined : count(l)}
              title={LENS_META[l].hint}
              onClick={() => setLens(l)}
            />
          ))}
          <div className={s.heading}>
            <span>Repositories</span>
          </div>
          <RepoTree repos={repos ?? []} query={query} onPick={pickRepo} />
        </LayoutGroup>
      </div>
      <div className={s.footer}>
        <Icon name="stack" size={14} />
        <span>
          Sweeping <b>{tracked}</b> repos
        </span>
      </div>
      <ContextMenu
        point={viewMenu?.point ?? null}
        onClose={() => setViewMenu(null)}
        items={[
          {
            key: "del",
            label: "Delete view",
            icon: "trash",
            danger: true,
            onSelect: () => {
              if (!viewMenu) return;
              api
                .deleteView(viewMenu.id)
                .then(() => client.invalidateQueries({ queryKey: qk.views }));
              if (viewId === viewMenu.id) setLens("inbox");
            },
          },
        ]}
      />
    </aside>
  );
}
