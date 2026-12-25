import { autoUpdate, FloatingPortal, offset, shift, size, useFloating } from "@floating-ui/react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Facets, Scope } from "@/bindings";
import { useFacets } from "@/data/hooks";
import { Icon } from "@/icons/Icon";
import { cursorToken, KEY_HELP, KEYS, type QueryKey, quoteValue, tokenize, VALUE_HINTS } from "@/lib/query";
import { score } from "@/ui/Combo";
import { cn } from "@/ui/cx";
import { Kbd } from "@/ui/Kbd";

interface Suggestion {
  id: string;
  insert: string;
  label: string;
  hint?: string;
  color?: string | null;
  keepOpen?: boolean;
}

function facetFor(key: string, f: Facets | undefined) {
  if (!f) return [];
  switch (key) {
    case "label":
      return f.labels;
    case "author":
    case "involves":
      return f.authors;
    case "assignee":
      return f.assignees;
    case "repo":
      return f.repos;
    case "owner":
      return f.owners;
    case "milestone":
      return f.milestones;
    default:
      return [];
  }
}

function suggest(
  q: string,
  caret: number,
  facets: Facets | undefined,
): { list: Suggestion[]; start: number; end: number } {
  const c = cursorToken(q, caret);
  if (c.key) {
    const prefix = `${c.negated ? "-" : ""}${c.key}:`;
    const fromFacets = facetFor(c.key, facets).map((f) => ({
      value: f.value,
      hint: String(f.count),
      color: f.color,
    }));
    const fromHints = (VALUE_HINTS[c.key as QueryKey] ?? []).map((v) => ({
      value: v,
      hint: undefined,
      color: null,
    }));
    const people = ["author", "assignee", "involves"].includes(c.key)
      ? [{ value: "@me", hint: "you", color: null }]
      : [];
    const all = [...people, ...fromHints, ...fromFacets];
    const list = all
      .map((v) => ({ v, s: score(v.value, c.partial) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 9)
      .map(({ v }) => ({
        id: `${c.key}:${v.value}`,
        insert: `${prefix}${quoteValue(v.value)} `,
        label: v.value,
        hint: v.hint,
        color: v.color,
      }));
    return { list, start: c.start, end: c.end };
  }
  if (!c.partial) return { list: [], start: c.start, end: c.end };
  const neg = c.negated ? "-" : "";
  const list = KEYS.filter((k) => k.startsWith(c.partial.toLowerCase()) && k !== c.partial.toLowerCase())
    .slice(0, 8)
    .map((k) => ({ id: k, insert: `${neg}${k}:`, label: `${k}:`, hint: KEY_HELP[k], keepOpen: true }));
  return { list, start: c.start, end: c.end };
}

export function FilterBar({
  value,
  onChange,
  scope,
  placeholder,
}: {
  value: string;
  onChange: (q: string) => void;
  scope: Scope;
  placeholder: string;
}) {
  const [text, setText] = useState(value);
  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { data: facets } = useFacets(scope);

  useEffect(() => {
    if (document.activeElement !== input.current) setText(value);
  }, [value]);

  const commit = (q: string, now = false) => {
    if (timer.current) clearTimeout(timer.current);
    if (now) onChange(q);
    else timer.current = setTimeout(() => onChange(q), 220);
  };

  const tokens = useMemo(() => tokenize(text), [text]);
  const sugg = useMemo(() => suggest(text, caret, facets), [text, caret, facets]);
  const open = focused && !dismissed && sugg.list.length > 0;
  useEffect(() => setActive(0), [sugg.list.length, sugg.start]);

  const { refs, floatingStyles } = useFloating({
    open,
    placement: "bottom-start",
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(6),
      shift({ padding: 8 }),
      size({
        apply({ rects, elements }) {
          elements.floating.style.minWidth = `${Math.min(360, rects.reference.width)}px`;
        },
      }),
    ],
  });

  const accept = (s: Suggestion) => {
    const next = `${text.slice(0, sugg.start)}${s.insert}${text.slice(sugg.end).replace(/^\s+/, "")}`;
    const pos = sugg.start + s.insert.length;
    setText(next);
    commit(next, !s.keepOpen);
    requestAnimationFrame(() => {
      input.current?.setSelectionRange(pos, pos);
      setCaret(pos);
    });
  };

  const syncScroll = () => {
    if (mirror.current && input.current)
      mirror.current.style.transform = `translateX(${-input.current.scrollLeft}px)`;
  };

  const invalid = tokens.filter((t) => !t.valid);

  const pieces: React.ReactNode[] = [];
  let at = 0;
  tokens.forEach((t, i) => {
    if (t.start > at) pieces.push(<span key={`s${i}`}>{text.slice(at, t.start)}</span>);
    const raw = text.slice(t.start, t.end);
    if (t.kind === "qualifier") {
      const colon = raw.indexOf(":");
      pieces.push(
        <span
          key={i}
          className={cn(
            "rounded-[3px]",
            t.valid
              ? "bg-press"
              : "bg-[color-mix(in_oklab,var(--danger)_16%,transparent)] underline decoration-danger decoration-wavy underline-offset-4",
          )}
        >
          <span className={t.valid ? "font-[600] text-text-1" : "text-danger"}>
            {raw.slice(0, colon + 1)}
          </span>
          <span className="text-text-1">{raw.slice(colon + 1)}</span>
        </span>,
      );
    } else if (t.kind === "number") {
      pieces.push(
        <span key={i} className="text-done">
          {raw}
        </span>,
      );
    } else {
      pieces.push(
        <span
          key={i}
          className={t.valid ? "text-text-1" : "text-danger underline decoration-wavy underline-offset-4"}
        >
          {raw}
        </span>,
      );
    }
    at = t.end;
  });
  if (at < text.length) pieces.push(<span key="tail">{text.slice(at)}</span>);

  return (
    <div
      ref={refs.setReference}
      className={cn(
        "group/filter relative flex h-9 items-center gap-2 rounded-md bg-sunken pr-2 pl-3 shadow-[inset_0_0_0_1px_var(--line-1)] transition-shadow duration-150",
        focused && "shadow-[inset_0_0_0_1px_var(--focus-line),0_0_0_3px_var(--focus-soft)]",
      )}
    >
      <Icon
        name="filter"
        size={15}
        className={cn("shrink-0 transition-colors", focused || text ? "text-text-1" : "text-text-3")}
      />
      <div className="relative h-full min-w-0 flex-1 overflow-hidden">
        <div
          ref={mirror}
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-0 flex items-center text-sm whitespace-pre"
        >
          {pieces}
        </div>
        <input
          ref={input}
          role="combobox"
          data-filter-input
          value={text}
          placeholder={placeholder}
          spellCheck={false}
          autoComplete="off"
          aria-label="Filter"
          aria-invalid={invalid.length > 0 || undefined}
          aria-expanded={open}
          aria-autocomplete="list"
          onChange={(e) => {
            setText(e.target.value);
            setCaret(e.target.selectionStart ?? e.target.value.length);
            setDismissed(false);
            commit(e.target.value);
            syncScroll();
          }}
          onSelect={(e) => {
            setCaret(e.currentTarget.selectionStart ?? 0);
            syncScroll();
          }}
          onScroll={syncScroll}
          onFocus={() => {
            setFocused(true);
            setDismissed(false);
          }}
          onBlur={() => {
            setFocused(false);
            commit(text, true);
          }}
          onKeyDown={(e) => {
            if (open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              e.preventDefault();
              setActive((a) => (a + (e.key === "ArrowDown" ? 1 : -1) + sugg.list.length) % sugg.list.length);
              return;
            }
            if (open && (e.key === "Tab" || e.key === "Enter")) {
              const s = sugg.list[active];
              if (s) {
                e.preventDefault();
                accept(s);
                return;
              }
            }
            if (e.key === "Enter") {
              e.preventDefault();
              commit(text, true);
              input.current?.blur();
            }
            if (e.key === "Escape") {
              e.preventDefault();
              if (open) setDismissed(true);
              else if (text) {
                setText("");
                commit("", true);
              } else input.current?.blur();
            }
          }}
          className="absolute inset-0 h-full w-full bg-transparent text-sm text-transparent caret-text-1 placeholder:text-text-4 focus-visible:outline-none selection:bg-signal-soft selection:text-transparent"
        />
      </div>
      {text ? (
        <button
          type="button"
          aria-label="Clear filter"
          onClick={() => {
            setText("");
            commit("", true);
            input.current?.focus();
          }}
          className="grid size-6 shrink-0 place-items-center rounded-xs text-text-3 hover:bg-hover hover:text-text-1"
        >
          <Icon name="x" size={13} />
        </button>
      ) : (
        <Kbd keys="/" className="opacity-70" />
      )}
      {open && (
        <FloatingPortal>
          <div
            ref={refs.setFloating}
            style={floatingStyles}
            role="listbox"
            data-layer
            className="chrome z-[80] flex max-w-[440px] flex-col overflow-hidden rounded-md bg-raised p-1 shadow-lift ring-1 ring-line-2"
            onMouseDown={(e) => e.preventDefault()}
          >
            {sugg.list.map((s, i) => (
              // biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/useFocusableInteractive: focus stays in the input, options are picked with the arrow keys
              <div
                key={s.id}
                role="option"
                aria-selected={i === active}
                onPointerMove={() => setActive(i)}
                onClick={() => accept(s)}
                className={cn(
                  "flex h-8 items-center gap-2 rounded-sm px-2.5 text-sm",
                  i === active ? "bg-hover text-text-1" : "text-text-2",
                )}
              >
                {s.color && (
                  <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: `#${s.color}` }} />
                )}
                <span className="mono truncate">{s.label}</span>
                <span className="ml-auto truncate pl-4 text-xs text-text-3">{s.hint}</span>
              </div>
            ))}
            <div className="mt-1 flex items-center gap-3 border-t border-line-1 px-2.5 pt-1.5 pb-0.5 text-xs text-text-3">
              <span className="flex items-center gap-1">
                <Kbd keys="tab" /> accept
              </span>
              <span className="flex items-center gap-1">
                <Kbd keys="escape" /> close
              </span>
            </div>
          </div>
        </FloatingPortal>
      )}
      {invalid.length > 0 && !open && focused && (
        <div className="absolute top-full left-0 mt-1.5 rounded-sm bg-raised px-2.5 py-1.5 text-xs text-danger shadow-float ring-1 ring-line-2">
          {invalid[0]!.key
            ? `${invalid[0]!.key}:${invalid[0]!.value} isn't a value this filter knows`
            : `${invalid[0]!.value.split(":")[0]}: isn't a filter. Try label:, repo: or is:`}
        </div>
      )}
    </div>
  );
}
