import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useListPrefs } from "@/app/listPrefs";
import { go, useRouteBase } from "@/app/nav";
import type { SavedView } from "@/bindings";
import { useCounts, useRepos, useViews } from "@/data/hooks";
import { commands } from "@/data/ipc";
import { Icon, type IconName } from "@/icons/Icon";
import { useIconHover } from "@/icons/useIconMotion";
import { hueVars } from "@/lib/color";
import { Draggable, gsap } from "@/motion/gsap";
import { dur, moving } from "@/motion/level";
import { Combo } from "@/ui/Combo";
import { confirm } from "@/ui/Confirm";
import { FlipNumber } from "@/ui/Controls";
import { cn } from "@/ui/cx";
import { IconButton } from "@/ui/IconButton";
import { Popover } from "@/ui/Popover";
import { arrangedLenses, scopeFor } from "./lenses";
import {
  flatOrder,
  groupRepos,
  moveOwner,
  moveRepo,
  type OwnerGroup,
  REPO_SORTS,
  repoKey,
} from "./repoOrder";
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
  onKeyDown,
}: {
  icon?: IconName;
  label: string;
  count?: number;
  active?: boolean;
  onClick: () => void;
  hue?: number;
  signal?: boolean;
  trail?: React.ReactNode;
  onKeyDown?: React.KeyboardEventHandler<HTMLButtonElement>;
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
      onKeyDown={onKeyDown}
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

  const { repoSort, repoOrder } = useListPrefs(
    useShallow((s) => ({ repoSort: s.repoSort, repoOrder: s.repoOrder })),
  );
  const owners = useMemo(() => groupRepos(repos ?? [], repoSort, repoOrder), [repos, repoSort, repoOrder]);
  const repoRoot = useRef<HTMLDivElement>(null);
  const shown = useRef(owners);
  shown.current = owners;
  const place = (kind: "owner" | "repo", key: string, to: number) => {
    const { repoOrder: prev, setRepoOrder } = useListPrefs.getState();
    setRepoOrder((kind === "owner" ? moveOwner : moveRepo)(shown.current, key, to, prev));
  };
  const nudge = (e: React.KeyboardEvent, kind: "owner" | "repo", key: string, index: number) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    e.stopPropagation();
    place(kind, key, index + (e.key === "ArrowUp" ? -1 : 1));
    requestAnimationFrame(() =>
      repoRoot.current?.querySelector<HTMLElement>(`[data-${kind}="${CSS.escape(key)}"] button`)?.focus(),
    );
  };
  const layout = `${openGroups.repos !== false}|${owners
    .map((g) => `${g.key}:${collapsedOwners[g.owner] ? "" : g.list.map(repoKey).join(",")}`)
    .join("|")}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: rows re-render in their new order, so re-arm them
  useEffect(() => {
    const root = repoRoot.current;
    if (!root) return;
    const line = document.createElement("div");
    line.className = "pointer-events-none absolute inset-x-2 z-[5] h-0.5 rounded-full bg-signal opacity-0";
    root.appendChild(line);
    const drags: Draggable[] = [];
    const arm = (el: HTMLElement, trigger: HTMLElement, box: HTMLElement, kind: "owner" | "repo") => {
      const selector = `:scope > [data-${kind}]`;
      let slot = -1;
      const [d] = Draggable.create(el, {
        type: "y",
        trigger,
        bounds: box,
        zIndexBoost: true,
        minimumMovement: 6,
        autoScroll: 1,
        onDragStart() {
          gsap.to(el, { scale: 1.02, duration: 0.12 });
        },
        onDrag() {
          const others = [...box.querySelectorAll<HTMLElement>(selector)].filter((r) => r !== el);
          const mid = el.getBoundingClientRect().top + Math.min(el.offsetHeight, 32) / 2;
          slot = others.findIndex(
            (r) => mid < r.getBoundingClientRect().top + Math.min(r.offsetHeight, 32) / 2,
          );
          if (slot < 0) slot = others.length;
          const ref = others[slot] ?? others[others.length - 1];
          if (!ref) return;
          const rr = ref.getBoundingClientRect();
          const cr = root.getBoundingClientRect();
          gsap.set(line, { y: (slot < others.length ? rr.top : rr.bottom) - cr.top - 1, opacity: 1 });
        },
        onDragEnd() {
          gsap.set(line, { opacity: 0 });
          gsap.to(el, { scale: 1, y: 0, duration: moving() ? dur(0.2) : 0, clearProps: "transform,zIndex" });
          const key = el.dataset[kind];
          if (slot >= 0 && key) place(kind, key, slot);
          slot = -1;
        },
      });
      if (d) drags.push(d);
    };
    for (const block of root.querySelectorAll<HTMLElement>(":scope > [data-owner]")) {
      const head = block.querySelector<HTMLElement>("[data-owner-head]");
      if (head) arm(block, head, root, "owner");
      const list = block.querySelector<HTMLElement>(":scope > [data-repo-list]");
      if (!list) continue;
      for (const row of list.querySelectorAll<HTMLElement>(":scope > [data-repo]"))
        arm(row, row, list, "repo");
    }
    return () => {
      for (const d of drags) d.kill();
      line.remove();
    };
  }, [layout]);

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
        action={<RepoSortMenu owners={owners} />}
      >
        <div ref={repoRoot} className="relative flex flex-col">
          {owners.map(({ key: oKey, owner, list, unread }, oIndex) => (
            <div key={oKey} data-owner={oKey}>
              <button
                type="button"
                data-owner-head
                title="Drag to arrange, or Alt+Up and Alt+Down"
                onClick={() => setCollapsed((c) => ({ ...c, [owner]: !c[owner] }))}
                onKeyDown={(e) => nudge(e, "owner", oKey, oIndex)}
                className="chrome flex h-7 w-full items-center gap-1.5 rounded-sm bg-ground pr-2 pl-2.5 text-xs font-[600] text-text-2 hover:bg-hover"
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
              {!collapsedOwners[owner] && (
                <div data-repo-list className="relative flex flex-col">
                  {list.map((r, rIndex) => (
                    <div key={r.id} data-repo={repoKey(r)} className="rounded-sm bg-ground">
                      <NavRow
                        label={r.name}
                        onKeyDown={(e) => nudge(e, "repo", repoKey(r), rIndex)}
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
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </Group>
      <SaveViewDialog view={saving} onClose={() => setSaving(null)} />
    </aside>
  );
});

function RepoSortMenu({ owners }: { owners: OwnerGroup[] }) {
  const sort = useListPrefs((s) => s.repoSort);
  return (
    <Popover
      placement="bottom-end"
      width={220}
      trigger={<IconButton icon="sort" label="Sort repositories" size="xs" />}
    >
      {(close) => (
        <Combo
          search={false}
          items={REPO_SORTS.map((s) => ({
            id: s.id,
            label: s.label,
            hint: s.id === "custom" ? "Drag to arrange" : undefined,
            checked: sort === s.id,
          }))}
          onSelect={(it) => {
            const prefs = useListPrefs.getState();
            if (it.id === "custom")
              prefs.setRepoOrder(prefs.repoOrder.length ? prefs.repoOrder : flatOrder(owners));
            else prefs.setRepoSort(it.id as (typeof REPO_SORTS)[number]["id"]);
            close();
          }}
        />
      )}
    </Popover>
  );
}

export function hueFromName(name: string): number {
  let h = 0x811c9dc5;
  for (const ch of name.toLowerCase()) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h % 360;
}
