import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { type ReactNode, useMemo, useState } from "react";
import type { Lens } from "@/bindings/Lens";
import { api } from "@/lib/api";
import {
  buildFilter,
  type QueryKey,
  toggleToken,
  tokenActive,
  tokenize,
  withoutToken,
} from "@/lib/filter-lang";
import { useFacets, useRepos } from "@/lib/queries";
import { useUi } from "@/stores/ui";
import { LabelChip, RepoDot } from "@/ui/Bits";
import { TextField } from "@/ui/Controls";
import { Icon, type IconName } from "@/ui/icons";
import { Popover } from "@/ui/Popover";
import s from "./QuickFilters.module.css";

interface Chip {
  id: string;
  label: string;
  icon: IconName;
  key: QueryKey;
  value: string;
  negated?: boolean;
  hideIn?: Lens[];
}

const CHIPS: Chip[] = [
  { id: "unread", label: "Unread", icon: "eye", key: "is", value: "unread", hideIn: ["inbox"] },
  {
    id: "not-mine",
    label: "Not assigned to me",
    icon: "user",
    key: "assignee",
    value: "@me",
    negated: true,
    hideIn: ["assigned"],
  },
  {
    id: "unassigned",
    label: "Unassigned",
    icon: "users",
    key: "no",
    value: "assignee",
    hideIn: ["assigned"],
  },
  {
    id: "mine",
    label: "Assigned to me",
    icon: "target",
    key: "assignee",
    value: "@me",
    hideIn: ["assigned"],
  },
  { id: "no-label", label: "No labels", icon: "tag", key: "no", value: "label" },
  { id: "no-replies", label: "No replies", icon: "comment", key: "no", value: "comment" },
  {
    id: "needs-reply",
    label: "Needs my reply",
    icon: "reply",
    key: "is",
    value: "needs-reply",
    hideIn: ["needsReply"],
  },
  { id: "this-week", label: "This week", icon: "calendar", key: "updated", value: "<7d" },
  { id: "popular", label: "Popular", icon: "flame", key: "reactions", value: ">2" },
  {
    id: "not-by-me",
    label: "Not opened by me",
    icon: "edit",
    key: "author",
    value: "@me",
    negated: true,
    hideIn: ["created"],
  },
];

interface PickerItem {
  value: string;
  node: ReactNode;
  count?: number;
}

function PickerChip({
  label,
  icon,
  queryKey,
  items,
  canExclude,
  query,
  onChange,
}: {
  label: string;
  icon: IconName;
  queryKey: QueryKey;
  items: PickerItem[];
  canExclude: boolean;
  query: string;
  onChange: (q: string) => void;
}) {
  const [search, setSearch] = useState("");
  const included = tokenize(query).filter((t) => t.key === queryKey && !t.negated).length;
  const excluded = tokenize(query).filter((t) => t.key === queryKey && t.negated).length;
  const active = included + excluded;
  const shown = items
    .filter((i) => !search || i.value.toLowerCase().includes(search.toLowerCase()))
    .slice(0, 80);
  return (
    <Popover
      placement="bottom-start"
      trigger={
        <button type="button" className={s.chip} data-on={active > 0}>
          <Icon name={icon} size={13} />
          {label}
          {active > 0 && <span className={s.count}>{active}</span>}
          <Icon name="chevronDown" size={12} />
        </button>
      }
    >
      <div className={s.picker}>
        <div className={s.pickerHead}>
          <TextField
            autoFocus
            icon="search"
            placeholder={`Filter ${label.toLowerCase()}s`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className={s.list}>
          {shown.length === 0 && <div className={s.empty}>Nothing matches.</div>}
          {shown.map((item) => {
            const on = tokenActive(query, queryKey, item.value);
            const off = tokenActive(query, queryKey, item.value, true);
            return (
              <div key={item.value} className={s.option}>
                <span className={s.state} data-neg={off}>
                  {on && <Icon name="check" size={14} stroke={2.2} />}
                  {off && <Icon name="minus" size={14} stroke={2.2} />}
                </span>
                <button
                  type="button"
                  className={s.optionMain}
                  onClick={() => onChange(toggleToken(query, queryKey, item.value))}
                >
                  {item.node}
                </button>
                {item.count !== undefined && <span className={s.optionCount}>{item.count}</span>}
                {canExclude && (
                  <button
                    type="button"
                    className={s.exclude}
                    data-on={off}
                    title={off ? "Stop excluding" : "Exclude"}
                    onClick={() => onChange(toggleToken(query, queryKey, item.value, true))}
                  >
                    <Icon name="eyeOff" size={13} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </Popover>
  );
}

export function QuickFilters() {
  const open = useUi((st) => st.filtersOpen);
  const lens = useUi((st) => st.lens);
  const query = useUi((st) => st.query);
  const setQuery = useUi((st) => st.setQuery);
  const { data: facets } = useFacets();
  const { data: repos } = useRepos();
  const chips = useMemo(() => CHIPS.filter((c) => !c.hideIn?.includes(lens)), [lens]);
  const { data: counts } = useQuery({
    queryKey: ["chipcounts", lens, query],
    queryFn: async () => {
      const entries = await Promise.all(
        chips.map(async (c) => {
          const q = tokenActive(query, c.key, c.value, c.negated)
            ? query
            : toggleToken(query, c.key, c.value, c.negated);
          const page = await api.listIssues(buildFilter({ lens }, q), 1, 0);
          return [c.id, page.total] as const;
        }),
      );
      return Object.fromEntries(entries) as Record<string, number>;
    },
    staleTime: 15_000,
    placeholderData: (prev) => prev,
    enabled: open,
  });
  const anyToken = tokenize(query).some((t) => t.key);
  const labelItems: PickerItem[] = (facets?.labels ?? []).map((f) => ({
    value: f.value,
    count: f.count,
    node: <LabelChip label={{ name: f.value, color: f.color ?? "888888", description: null }} />,
  }));
  const repoItems: PickerItem[] = (repos ?? [])
    .filter((r) => !r.excluded && r.hasIssues)
    .map((r) => ({
      value: r.fullName,
      count: r.cachedOpen,
      node: (
        <>
          <RepoDot fullName={r.fullName} />
          <span className={s.mono}>{r.fullName}</span>
        </>
      ),
    }));
  const people = (list: { value: string; count: number }[] | undefined) => [
    { value: "@me", node: <span>@me</span> },
    ...(list ?? []).map((f) => ({
      value: f.value,
      count: f.count,
      node: <span className={s.mono}>{f.value}</span>,
    })),
  ];
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          className={s.wrap}
          key="quick"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ type: "spring", stiffness: 420, damping: 38 }}
        >
          <div className={s.row}>
            {chips.map((c) => {
              const on = tokenActive(query, c.key, c.value, c.negated);
              const count = counts?.[c.id];
              return (
                <button
                  key={c.id}
                  type="button"
                  className={s.chip}
                  data-on={on}
                  data-empty={count === 0}
                  onClick={() => setQuery(toggleToken(query, c.key, c.value, c.negated))}
                  title={on ? "Click to remove this filter" : "Click to filter"}
                >
                  <Icon name={on ? "check" : c.icon} size={13} stroke={on ? 2.2 : 1.7} />
                  {c.label}
                  {count !== undefined && <span className={s.count}>{count.toLocaleString()}</span>}
                </button>
              );
            })}
            <PickerChip
              label="Label"
              icon="tag"
              queryKey="label"
              items={labelItems}
              canExclude
              query={query}
              onChange={setQuery}
            />
            <PickerChip
              label="Repo"
              icon="stack"
              queryKey="repo"
              items={repoItems}
              canExclude={false}
              query={query}
              onChange={setQuery}
            />
            <PickerChip
              label="Author"
              icon="edit"
              queryKey="author"
              items={people(facets?.authors)}
              canExclude
              query={query}
              onChange={setQuery}
            />
            <PickerChip
              label="Assignee"
              icon="users"
              queryKey="assignee"
              items={people(facets?.assignees)}
              canExclude
              query={query}
              onChange={setQuery}
            />
            {(facets?.milestones.length ?? 0) > 0 && (
              <PickerChip
                label="Milestone"
                icon="milestone"
                queryKey="milestone"
                items={(facets?.milestones ?? []).map((f) => ({
                  value: f.value,
                  count: f.count,
                  node: <span>{f.value}</span>,
                }))}
                canExclude={false}
                query={query}
                onChange={setQuery}
              />
            )}
            {anyToken && (
              <button
                type="button"
                className={s.clear}
                onClick={() =>
                  setQuery(
                    tokenize(query)
                      .filter((t) => t.key)
                      .reduceRight((q, t) => withoutToken(q, t), query),
                  )
                }
              >
                Clear filters
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function activeFilterCount(query: string): number {
  return tokenize(query).filter((t) => t.key && t.key !== "sort").length;
}
