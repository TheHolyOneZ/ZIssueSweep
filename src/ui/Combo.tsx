import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { Icon, type IconName } from "@/icons/Icon";
import { cn } from "./cx";
import { Kbd } from "./Kbd";
import { useListNav } from "./useListNav";

export interface ComboItem {
  id: string;
  label: string;
  hint?: string;
  keys?: string;
  icon?: IconName;
  lead?: ReactNode;
  trail?: ReactNode;
  keywords?: string;
  group?: string;
  checked?: boolean;
  disabled?: boolean;
  tone?: "danger" | "signal";
}

interface Props {
  items: ComboItem[];
  onSelect: (item: ComboItem, mods?: { shift?: boolean; mod?: boolean }) => void;
  placeholder?: string;
  search?: boolean;
  filter?: boolean;
  query?: string;
  onQuery?: (q: string) => void;
  empty?: ReactNode;
  footer?: ReactNode;
  autoFocus?: boolean;
  className?: string;
  listClassName?: string;
  multi?: boolean;
  onKeyDownExtra?: (e: React.KeyboardEvent) => boolean | undefined;
}

export function score(text: string, q: string): number {
  if (!q) return 1;
  const t = text.toLowerCase();
  const s = q.toLowerCase();
  if (t === s) return 100;
  if (t.startsWith(s)) return 60;
  const idx = t.indexOf(s);
  if (idx >= 0)
    return (
      40 - Math.min(idx, 30) / 2 + (t[idx - 1] === " " || t[idx - 1] === "/" || t[idx - 1] === "-" ? 10 : 0)
    );
  let ti = 0;
  let hits = 0;
  for (const ch of s) {
    const found = t.indexOf(ch, ti);
    if (found < 0) return 0;
    hits += found === ti ? 2 : 1;
    ti = found + 1;
  }
  return Math.min(20, hits);
}

export function Combo({
  items,
  onSelect,
  placeholder = "Search",
  search = true,
  filter = true,
  query: controlled,
  onQuery,
  empty,
  footer,
  autoFocus = true,
  className,
  listClassName,
  multi,
  onKeyDownExtra,
}: Props) {
  const [local, setLocal] = useState("");
  const q = controlled ?? local;
  const setQ = (v: string) => {
    if (controlled === undefined) setLocal(v);
    onQuery?.(v);
  };
  const shown = useMemo(() => {
    if (!filter || !q.trim()) return items;
    return items
      .map((it) => ({
        it,
        s: Math.max(score(it.label, q), score(it.keywords ?? "", q) * 0.8, score(it.hint ?? "", q) * 0.5),
      }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .map((x) => x.it);
  }, [items, q, filter]);
  const listId = `combo${useId().replace(/:/g, "")}`;
  const nav = useListNav(shown, (item, mods) => onSelect(item, mods), { resetKey: q });
  const input = useRef<HTMLInputElement>(null);
  const keys = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!autoFocus) return;
    if (search) {
      const f = requestAnimationFrame(() => input.current?.focus());
      return () => cancelAnimationFrame(f);
    }
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => keys.current?.focus({ preventScroll: true }));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [autoFocus, search]);

  let lastGroup: string | undefined;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: forwards arrow keys from the search input to the list
    <div
      onKeyDown={(e) => {
        if (onKeyDownExtra?.(e)) return;
        nav.onKeyDown(e);
      }}
      tabIndex={search ? undefined : -1}
      ref={keys}
      className={cn("flex min-h-0 flex-col outline-none", className)}
    >
      {search && (
        <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line-1 px-3">
          <Icon name="search" size={15} className="text-text-3" />
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={placeholder}
            className="h-full min-w-0 flex-1 bg-transparent text-sm text-text-1 placeholder:text-text-4 focus-visible:outline-none"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-label={placeholder}
            aria-autocomplete="list"
            aria-activedescendant={shown[nav.active] ? `${listId}-${shown[nav.active]!.id}` : undefined}
          />
        </div>
      )}
      <div
        ref={nav.listRef}
        id={listId}
        role="listbox"
        aria-multiselectable={multi || undefined}
        className={cn("min-h-0 flex-1 overflow-y-auto p-1", listClassName)}
      >
        {shown.length === 0 && (
          <div className="px-3 py-6 text-center text-sm text-text-3">{empty ?? "Nothing matches"}</div>
        )}
        {shown.map((item, index) => {
          const header = item.group && item.group !== lastGroup ? item.group : null;
          lastGroup = item.group;
          return (
            <div key={item.id}>
              {header && (
                <div className="chrome px-2.5 pt-2.5 pb-1 text-xs font-[550] text-text-3">{header}</div>
              )}
              <div
                id={`${listId}-${item.id}`}
                role="option"
                tabIndex={-1}
                aria-selected={item.checked ?? index === nav.active}
                aria-disabled={item.disabled || undefined}
                {...nav.itemProps(index)}
                className={cn(
                  "chrome group/opt flex min-h-8 cursor-default items-center gap-2.5 rounded-sm px-2.5 py-1 text-sm text-text-2",
                  "data-[active]:bg-hover data-[active]:text-text-1",
                  item.disabled && "opacity-45",
                  item.tone === "danger" && "text-danger data-[active]:text-danger",
                )}
              >
                {multi && (
                  <span
                    className={cn(
                      "grid size-4 shrink-0 place-items-center rounded-xs ring-1 ring-line-3 transition-colors",
                      item.checked && "bg-signal text-signal-ink ring-signal",
                    )}
                  >
                    {item.checked && <Icon name="check" size={12} weight={2.2} />}
                  </span>
                )}
                {item.lead}
                {item.icon && (
                  <Icon
                    name={item.icon}
                    size={16}
                    className={cn(
                      "shrink-0 text-text-3 group-data-[active]/opt:text-text-1",
                      item.tone === "signal" && "text-signal-text",
                    )}
                  />
                )}
                <span className="min-w-0 flex-1 truncate" title={item.label}>
                  {item.label}
                </span>
                {item.hint && (
                  <span className="max-w-[45%] shrink truncate text-xs text-text-3">{item.hint}</span>
                )}
                {item.trail}
                {item.keys && <Kbd keys={item.keys} />}
                {!multi && item.checked && (
                  <Icon name="check" size={14} className="shrink-0 text-signal-text" />
                )}
              </div>
            </div>
          );
        })}
      </div>
      {footer && (
        <div className="shrink-0 border-t border-line-1 px-3 py-2 text-xs text-text-3">{footer}</div>
      )}
    </div>
  );
}
