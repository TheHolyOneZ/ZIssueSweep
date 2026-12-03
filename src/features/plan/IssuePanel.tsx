import { useState } from "react";
import type { Queue } from "@/bindings";
import { Icon } from "@/icons/Icon";
import { Segmented, TextInput } from "@/ui/Controls";
import { cn } from "@/ui/cx";
import { IconButton } from "@/ui/IconButton";
import { CalendarCard } from "./CalendarCard";
import { GROUP_CARD, GroupHeader } from "./QueueView";
import { RecipeMenu } from "./Recipes";

export type PanelMode = "unplanned" | "open" | "closed";

const PER_GROUP = 8;
const GROUP_PAGE = 20;

export function IssuePanel({
  queue,
  loading,
  mode,
  setMode,
  filter,
  setFilter,
  focused,
  onCollapse,
}: {
  queue: Queue | undefined;
  loading: boolean;
  mode: PanelMode;
  setMode: (m: PanelMode) => void;
  filter: string;
  setFilter: (q: string) => void;
  focused: number | null;
  onCollapse: () => void;
}) {
  const [shut, setShut] = useState<Set<string>>(new Set());
  const [more, setMore] = useState<Set<string>>(new Set());
  const [groupLimit, setGroupLimit] = useState(GROUP_PAGE);
  const groups = (queue?.groups ?? [])
    .map((g) => ({ ...g, items: mode === "unplanned" ? g.items.filter((i) => !i.plan?.day) : g.items }))
    .filter((g) => g.items.length);
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  const flat = groups.length === 1 && groups[0]!.key === "all";

  return (
    <section
      data-drop="tray"
      aria-label="Issues"
      className="flex w-[300px] shrink-0 flex-col rounded-lg bg-ground/50 shadow-[inset_0_0_0_1px_var(--line-1)] transition-[background-color,box-shadow] data-[over=1]:bg-signal-soft data-[over=1]:shadow-[inset_0_0_0_1px_var(--signal-line)]"
    >
      <header className="chrome flex shrink-0 flex-col gap-2 px-3 pt-2.5 pb-2.5">
        <div className="flex items-center gap-2">
          <Icon name="list" size={14} className="text-text-3" />
          <h3 className="flex-1 text-sm font-[650] text-text-1">Issues</h3>
          <span className="num text-xs text-text-3">{total}</span>
          <IconButton icon="chevronLeft" label="Hide the issues panel" size="xs" onClick={onCollapse} />
        </div>
        <Segmented<PanelMode>
          label="Which issues"
          size="sm"
          value={mode}
          onChange={setMode}
          options={[
            { value: "unplanned", label: "Unplanned" },
            { value: "open", label: "Open" },
            { value: "closed", label: "Closed" },
          ]}
        />
        <TextInput
          icon="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter, like label:bug"
          aria-label="Filter issues"
          className="h-8 text-xs"
        />
        <RecipeMenu />
      </header>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-2">
        {groups.slice(0, groupLimit).map((g) => {
          const closed = shut.has(g.key);
          const items = more.has(g.key) || flat ? g.items : g.items.slice(0, PER_GROUP);
          return (
            <div key={g.key} className={cn("flex flex-col", !flat && cn(GROUP_CARD, "mb-1.5"))}>
              {!flat && (
                <GroupHeader
                  compact
                  group={{ ...g, count: g.items.length }}
                  collapsed={closed}
                  onToggle={() =>
                    setShut((s) => {
                      const n = new Set(s);
                      if (n.has(g.key)) n.delete(g.key);
                      else n.add(g.key);
                      return n;
                    })
                  }
                />
              )}
              <div className={cn("flex flex-col gap-1.5", !flat && !closed && "p-1.5")}>
                {!closed &&
                  items.map((i) => (
                    <CalendarCard
                      key={i.id}
                      item={i}
                      focused={focused === i.id}
                      showDay={mode !== "unplanned"}
                      hideRepo={g.repoId != null}
                    />
                  ))}
                {!closed && items.length < g.items.length && (
                  <button
                    type="button"
                    onClick={() => setMore((s) => new Set(s).add(g.key))}
                    className="chrome rounded-xs px-2 py-1 text-left text-xs text-text-3 hover:bg-hover hover:text-text-1"
                  >
                    Show {g.items.length - items.length} more
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {groups.length > groupLimit && (
          <button
            type="button"
            onClick={() => setGroupLimit((n) => n + GROUP_PAGE)}
            className="chrome rounded-xs px-2 py-2 text-left text-xs text-text-3 hover:bg-hover hover:text-text-1"
          >
            Show {Math.min(GROUP_PAGE, groups.length - groupLimit)} more groups
          </button>
        )}
        {!total && !loading && (
          <p className="px-2 py-6 text-center text-xs text-text-4">
            {filter
              ? "Nothing matches this filter"
              : mode === "unplanned"
                ? "Every open issue in this order has a day"
                : mode === "closed"
                  ? "No closed issues in this order"
                  : "No open issues in this order"}
          </p>
        )}
      </div>
    </section>
  );
}
