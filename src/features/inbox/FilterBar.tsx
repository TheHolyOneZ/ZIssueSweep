import { AnimatePresence, motion } from "motion/react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { activeFragment, QUERY_KEYS, type QueryKey, quoteValue, tokenize } from "@/lib/filter-lang";
import { useFacets, useRepos } from "@/lib/queries";
import { useUi } from "@/stores/ui";
import { LabelChip, RepoDot } from "@/ui/Bits";
import { IconButton } from "@/ui/Button";
import { Icon } from "@/ui/icons";
import s from "./FilterBar.module.css";

interface Suggestion {
  key: string;
  label: ReactNode;
  insert: string;
  hint?: string;
  icon?: ReactNode;
}

function Mirror({ value, scroll }: { value: string; scroll: number }) {
  const tokens = tokenize(value);
  const parts: ReactNode[] = [];
  let cursor = 0;
  tokens.forEach((t, i) => {
    if (t.start > cursor) parts.push(<span key={`g${i}`}>{value.slice(cursor, t.start)}</span>);
    if (t.key) {
      const keyLen = t.raw.indexOf(":") + 1;
      parts.push(
        <span key={`t${i}`} className={`${s.tok} ${t.negated ? s.tokNeg : ""}`}>
          <span className={s.tokKey}>{t.raw.slice(0, keyLen)}</span>
          {t.raw.slice(keyLen)}
        </span>,
      );
    } else {
      parts.push(
        <span key={`t${i}`} className={s.text}>
          {t.raw}
        </span>,
      );
    }
    cursor = t.end;
  });
  if (cursor < value.length) parts.push(<span key="tail">{value.slice(cursor)}</span>);
  return (
    <div className={s.mirror} style={{ transform: `translateX(${-scroll}px)` }} aria-hidden="true">
      {parts}
    </div>
  );
}

export function FilterBar({ right }: { right?: ReactNode }) {
  const query = useUi((st) => st.query);
  const setQuery = useUi((st) => st.setQuery);
  const filterNonce = useUi((st) => st.filterNonce);
  const [draft, setDraft] = useState(query);
  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(0);
  const [scroll, setScroll] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const { data: facets } = useFacets();
  const { data: repos } = useRepos();

  useEffect(() => setDraft(query), [query]);
  useEffect(() => {
    if (filterNonce > 0) {
      input.current?.focus();
      input.current?.select();
    }
  }, [filterNonce]);
  useEffect(() => {
    const t = setTimeout(() => {
      if (draft !== query) setQuery(draft);
    }, 160);
    return () => clearTimeout(t);
  }, [draft, query, setQuery]);

  const fragment = focused ? activeFragment(draft, caret) : null;
  const suggestions = useMemo<Suggestion[]>(() => {
    if (!fragment) return [];
    const p = fragment.partial.toLowerCase();
    const neg = fragment.negated ? "-" : "";
    if (!fragment.key) {
      if (!p && draft.trim()) return [];
      return QUERY_KEYS.filter((k) => k.key.startsWith(p.replace(/^-/, ""))).map((k) => ({
        key: k.key,
        label: <span className={s.optionKey}>{k.key}:</span>,
        insert: `${p.startsWith("-") ? "-" : ""}${k.key}:`,
        hint: k.hint,
      }));
    }
    const values = (key: QueryKey): Suggestion[] => {
      const known = QUERY_KEYS.find((k) => k.key === key)?.values;
      if (known) return known.map((v) => ({ key: v, label: v, insert: `${neg}${key}:${v} ` }));
      if (key === "label")
        return (facets?.labels ?? []).map((f) => ({
          key: f.value,
          label: (
            <LabelChip label={{ name: f.value, color: f.color ?? "888888", description: null }} />
          ),
          insert: `${neg}label:${quoteValue(f.value)} `,
          hint: `${f.count}`,
        }));
      if (key === "repo")
        return (repos ?? [])
          .filter((r) => !r.excluded)
          .map((r) => ({
            key: r.fullName,
            label: r.fullName,
            insert: `repo:${r.fullName} `,
            hint: r.unread ? `${r.unread} unread` : `${r.cachedOpen} open`,
            icon: <RepoDot fullName={r.fullName} />,
          }));
      if (key === "owner")
        return (facets?.owners ?? []).map((f) => ({
          key: f.value,
          label: f.value,
          insert: `owner:${f.value} `,
          hint: `${f.count} repos`,
        }));
      if (key === "assignee")
        return [
          { key: "@me", label: "@me", insert: "assignee:@me ", hint: "you" },
          ...(facets?.assignees ?? []).map((f) => ({
            key: f.value,
            label: f.value,
            insert: `assignee:${f.value} `,
            hint: `${f.count}`,
          })),
        ];
      if (key === "author")
        return [
          { key: "@me", label: "@me", insert: "author:@me ", hint: "you" },
          ...(facets?.authors ?? []).map((f) => ({
            key: f.value,
            label: f.value,
            insert: `author:${f.value} `,
            hint: `${f.count}`,
          })),
        ];
      return [];
    };
    return values(fragment.key)
      .filter((v) => v.key.toLowerCase().includes(p))
      .sort(
        (a, b) =>
          Number(b.key.toLowerCase().startsWith(p)) - Number(a.key.toLowerCase().startsWith(p)),
      )
      .slice(0, 9);
  }, [fragment, facets, repos, draft]);

  useEffect(() => setActive(0), [suggestions.length, fragment?.key, fragment?.partial]);

  const apply = (sugg: Suggestion) => {
    if (!fragment) return;
    const before = draft.slice(0, fragment.start);
    const after = draft.slice(caret).replace(/^\S*/, "");
    const next = `${before}${sugg.insert}${after.trimStart()}`;
    setDraft(next);
    const pos = before.length + sugg.insert.length;
    requestAnimationFrame(() => {
      input.current?.setSelectionRange(pos, pos);
      setCaret(pos);
    });
  };

  const syncCaret = () => {
    const el = input.current;
    if (!el) return;
    setCaret(el.selectionStart ?? el.value.length);
    setScroll(el.scrollLeft);
  };

  return (
    <div className={s.bar}>
      <div className={s.box}>
        <Icon name="filter" size={15} />
        <div className={s.field}>
          <Mirror value={draft} scroll={scroll} />
          <input
            ref={input}
            className={s.input}
            value={draft}
            spellCheck={false}
            placeholder="Filter: repo:  label:bug  is:unread  assignee:@me  or just type…"
            onChange={(e) => {
              setDraft(e.target.value);
              syncCaret();
            }}
            onKeyUp={syncCaret}
            onClick={syncCaret}
            onScroll={syncCaret}
            onSelect={syncCaret}
            onFocus={() => {
              setFocused(true);
              syncCaret();
            }}
            onBlur={() => setTimeout(() => setFocused(false), 120)}
            onKeyDown={(e) => {
              if (suggestions.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
                e.preventDefault();
                setActive(
                  (a) =>
                    (a + (e.key === "ArrowDown" ? 1 : suggestions.length - 1)) % suggestions.length,
                );
                return;
              }
              if (suggestions.length && (e.key === "Tab" || (e.key === "Enter" && fragment?.key))) {
                e.preventDefault();
                const pick = suggestions[active];
                if (pick) apply(pick);
                return;
              }
              if (e.key === "Enter") {
                setQuery(draft);
                input.current?.blur();
              }
              if (e.key === "Escape") {
                if (draft) setDraft("");
                else input.current?.blur();
              }
            }}
          />
        </div>
        {draft && (
          <IconButton
            small
            icon="x"
            label="Clear filter"
            className={s.clear}
            onClick={() => setDraft("")}
          />
        )}
        <AnimatePresence>
          {focused && suggestions.length > 0 && (
            <motion.div
              className={s.suggest}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14 }}
            >
              {suggestions.map((sugg, i) => (
                <button
                  type="button"
                  key={sugg.key}
                  className={s.option}
                  data-active={i === active}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    apply(sugg);
                  }}
                >
                  {i === active && (
                    <motion.span
                      layoutId="filter-hl"
                      className={s.optionHl}
                      transition={{ type: "spring", stiffness: 700, damping: 45 }}
                    />
                  )}
                  {sugg.icon}
                  {sugg.label}
                  {sugg.hint && <span className={s.optionHint}>{sugg.hint}</span>}
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      {right}
    </div>
  );
}
