import { memo, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useListPrefs } from "@/app/listPrefs";
import { go, useRouteBase } from "@/app/nav";
import type { Repo, SavedView } from "@/bindings";
import { useCounts, useRepos, useViews } from "@/data/hooks";
import { commands } from "@/data/ipc";
import { Icon, type IconName } from "@/icons/Icon";
import { useIconHover } from "@/icons/useIconMotion";
import { hueVars } from "@/lib/color";
import { confirm } from "@/ui/Confirm";
import { FlipNumber } from "@/ui/Controls";
import { cn } from "@/ui/cx";
import { IconButton } from "@/ui/IconButton";
import { arrangedLenses, scopeFor } from "./lenses";
import { SaveViewDialog } from "./SaveView";

function NavRow({
  icon,
  label,
  count,
  active,
  onClick,
  hue,
  signal,
  trail,
}: {
  icon?: IconName;
  label: string;
  count?: number;
  active?: boolean;
  onClick: () => void;
  hue?: number;
  signal?: boolean;
  trail?: React.ReactNode;
}) {
  const btn = useRef<HTMLButtonElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  useIconHover(btn, svg, icon);
  return (
    <button
      ref={btn}
      type="button"
      aria-current={active ? "true" : undefined}
      onClick={onClick}
      className={cn(
        "group/nav chrome relative flex h-8 w-full items-center gap-2.5 rounded-sm pr-2 pl-2.5 text-left text-sm transition-colors duration-150",
        active
          ? "bg-raised text-text-1 shadow-[inset_0_0_0_1px_var(--line-1)]"
          : "text-text-2 hover:bg-hover hover:text-text-1",
      )}
    >
      {icon && (
        <Icon
          ref={svg}
          name={icon}
          size={16}
          className={cn("shrink-0", active ? "text-signal-text" : "text-text-3 group-hover/nav:text-text-2")}
        />
      )}
      {hue != null && <span className="size-2 shrink-0 rounded-[2px] bg-repo-hue" style={hueVars(hue)} />}
      <span className="min-w-0 flex-1 truncate font-[500] transition-[font-stretch] duration-200 [font-stretch:96%] group-hover/nav:[font-stretch:104%]">
        {label}
      </span>
      {trail}
      {count != null && count > 0 && (
        <span className={cn("counter text-sm", signal || active ? "text-signal-text" : "text-text-3")}>
          <FlipNumber value={count} />
        </span>
      )}
    </button>
  );
}

function Group({
  title,
  children,
  action,
  open,
  onToggle,
}: {
  title: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <section className="mt-4">
      <div className="group/g flex h-7 items-center gap-1 pr-1 pl-2.5">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="chrome flex flex-1 items-center gap-1 text-xs font-[600] text-text-3 hover:text-text-2"
        >
          {title}
          <Icon
            name="chevronDown"
            size={12}
            className={cn("transition-transform duration-200", !open && "-rotate-90")}
          />
        </button>
        <span className="opacity-0 transition-opacity group-hover/g:opacity-100 focus-within:opacity-100">
          {action}
        </span>
      </div>
      {open && <div className="flex flex-col gap-px">{children}</div>}
    </section>
  );
}

export const InboxSidebar = memo(function InboxSidebar() {
  const route = useRouteBase();
  const section = route.section;
  const scope = scopeFor(section, route.scope);
  const { data: counts } = useCounts({ scope, lens: "inbox", q: "" }, []);
  const { data: views } = useViews();
  const { data: repos } = useRepos();
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({ views: true, repos: true });
  const [collapsedOwners, setCollapsed] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState<SavedView | null>(null);
  const prefs = useListPrefs(useShallow((s) => ({ order: s.order, hidden: s.hidden })));
  const lenses = useMemo(
    () =>
      arrangedLenses(section, prefs)
        .filter((l) => !l.hidden)
        .map((l) => l.def),
    [section, prefs],
  );
  const countOf = (lens: string) => counts?.lenses.find((l) => l.lens === lens)?.count;

  const owners = useMemo(() => {
    const m = new Map<string, Repo[]>();
    for (const r of repos ?? []) {
      if (r.excluded || !r.present) continue;
      const list = m.get(r.owner) ?? [];
      list.push(r);
      m.set(r.owner, list);
    }
    return [...m.entries()]
      .map(([owner, list]) => ({
        owner,
        list: list.sort(
          (a, b) =>
            Number(b.pinned) - Number(a.pinned) || b.unread - a.unread || a.name.localeCompare(b.name),
        ),
        unread: list.reduce((n, r) => n + r.unread, 0),
      }))
      .sort((a, b) => b.unread - a.unread || a.owner.localeCompare(b.owner));
  }, [repos]);

  const repoQ = (full: string) => `repo:${full}`;
  const sectionViews = (views ?? []).filter((v) => (section === "pulls" ? v.scope !== "issues" : true));

  return (
    <aside
      aria-label={section === "pulls" ? "Pull request lists" : "Inbox lists"}
      data-tour="lists"
      className="chrome flex w-[var(--sidebar-w)] shrink-0 flex-col overflow-y-auto bg-ground px-2 pt-1 pb-4"
    >
      <div className="flex flex-col gap-px">
        {lenses.map((l) => {
          const active = l.q
            ? route.view === l.id
            : !route.view && route.lens === l.lens && !route.q.startsWith("repo:");
          return (
            <NavRow
              key={l.id}
              icon={l.icon}
              label={l.label}
              count={
                l.q || l.queue
                  ? undefined
                  : l.lens === "all" || l.lens === "created" || l.lens === "stale"
                    ? undefined
                    : countOf(l.lens)
              }
              signal={l.lens === "inbox" || l.lens === "review"}
              active={active}
              onClick={() => go({ lens: l.lens, q: l.q ?? "", view: l.q ? l.id : null, item: null })}
            />
          );
        })}
      </div>

      <Group
        title="Saved views"
        open={openGroups.views !== false}
        onToggle={() => setOpenGroups((g) => ({ ...g, views: !g.views }))}
        action={
          <IconButton
            icon="plus"
            label="Save the current filter as a view"
            size="xs"
            onClick={() =>
              setSaving({
                id: "",
                name: "",
                query: route.q,
                icon: "views",
                scope,
                position: views?.length ?? 0,
              })
            }
          />
        }
      >
        {sectionViews.length === 0 && (
          <p className="px-2.5 py-1 text-xs text-text-3">Filter the list, then save it here.</p>
        )}
        {sectionViews.map((v) => (
          <NavRow
            key={v.id}
            icon={(v.icon as IconName) || "views"}
            label={v.name}
            active={route.view === `view:${v.id}`}
            onClick={() =>
              go({
                lens: "all",
                q: v.query,
                view: `view:${v.id}`,
                scope: section === "pulls" ? "pulls" : v.scope,
                item: null,
              })
            }
            trail={
              <span className="hidden gap-0.5 group-hover/nav:flex">
                <span
                  role="button"
                  tabIndex={-1}
                  aria-label={`Edit ${v.name}`}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.stopPropagation();
                      setSaving(v);
                    }
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSaving(v);
                  }}
                  className="grid size-5 place-items-center rounded-xs text-text-3 hover:bg-press hover:text-text-1"
                >
                  <Icon name="edit" size={12} />
                </span>
                <span
                  role="button"
                  tabIndex={-1}
                  aria-label={`Delete ${v.name}`}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.stopPropagation();
                  }}
                  onClick={async (e) => {
                    e.stopPropagation();
                    if (
                      await confirm({
                        title: `Delete “${v.name}”?`,
                        body: "The view is removed. No issues are changed.",
                        confirm: "Delete view",
                        danger: true,
                      })
                    )
                      await commands.viewDelete(v.id);
                  }}
                  className="grid size-5 place-items-center rounded-xs text-text-3 hover:bg-press hover:text-danger"
                >
                  <Icon name="trash" size={12} />
                </span>
              </span>
            }
          />
        ))}
      </Group>

      <Group
        title="Repositories"
        open={openGroups.repos !== false}
        onToggle={() => setOpenGroups((g) => ({ ...g, repos: !g.repos }))}
      >
        {owners.map(({ owner, list, unread }) => (
          <div key={owner}>
            <button
              type="button"
              onClick={() => setCollapsed((c) => ({ ...c, [owner]: !c[owner] }))}
              className="chrome flex h-7 w-full items-center gap-1.5 rounded-sm pr-2 pl-2.5 text-xs font-[600] text-text-2 hover:bg-hover"
            >
              <Icon
                name="chevronDown"
                size={12}
                className={cn(
                  "text-text-4 transition-transform duration-200",
                  collapsedOwners[owner] && "-rotate-90",
                )}
              />
              <span className="flex-1 truncate text-left">{owner}</span>
              {unread > 0 && <span className="counter text-xs text-text-3">{unread}</span>}
            </button>
            {!collapsedOwners[owner] &&
              list.map((r) => (
                <NavRow
                  key={r.id}
                  label={r.name}
                  hue={r.hue ?? hueFromName(r.fullName)}
                  count={r.unread}
                  active={route.q === repoQ(r.fullName)}
                  onClick={() =>
                    go({
                      q: route.q === repoQ(r.fullName) ? "" : repoQ(r.fullName),
                      view: null,
                      lens: route.lens === "inbox" ? "inbox" : "all",
                      item: null,
                    })
                  }
                  trail={
                    r.muted ? (
                      <Icon name="mute" size={12} className="text-text-4" />
                    ) : r.pinned ? (
                      <Icon name="pin" size={12} className="text-text-4" />
                    ) : undefined
                  }
                />
              ))}
          </div>
        ))}
      </Group>
      <SaveViewDialog view={saving} onClose={() => setSaving(null)} />
    </aside>
  );
});

export function hueFromName(name: string): number {
  let h = 0x811c9dc5;
  for (const ch of name.toLowerCase()) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h % 360;
}
