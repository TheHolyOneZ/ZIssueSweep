import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";

export interface NavItem {
  id: string;
  disabled?: boolean;
}

export function useListNav<T extends NavItem>(
  items: T[],
  onSelect: (item: T, e?: { shift?: boolean; mod?: boolean }) => void,
  opts: { loop?: boolean; resetKey?: unknown } = {},
) {
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setActive(0);
  }, [opts.resetKey]);
  useEffect(() => {
    if (active >= items.length) setActive(Math.max(0, items.length - 1));
  }, [items.length, active]);
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [active]);
  const move = useCallback(
    (delta: number) => {
      if (!items.length) return;
      let next = active;
      for (let n = 0; n < items.length; n++) {
        next = next + delta;
        if (next < 0) next = opts.loop === false ? 0 : items.length - 1;
        if (next >= items.length) next = opts.loop === false ? items.length - 1 : 0;
        if (!items[next]?.disabled) break;
      }
      setActive(next);
    },
    [active, items, opts.loop],
  );
  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) {
        e.preventDefault();
        move(1);
      } else if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p")) {
        e.preventDefault();
        move(-1);
      } else if (e.key === "PageDown") {
        e.preventDefault();
        setActive((a) => Math.min(items.length - 1, a + 8));
      } else if (e.key === "PageUp") {
        e.preventDefault();
        setActive((a) => Math.max(0, a - 8));
      } else if (e.key === "Home" && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        setActive(0);
      } else if (e.key === "End" && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        setActive(items.length - 1);
      } else if (e.key === "Enter") {
        const item = items[active];
        if (item && !item.disabled) {
          e.preventDefault();
          onSelect(item, { shift: e.shiftKey, mod: e.ctrlKey || e.metaKey });
        }
      }
    },
    [active, items, move, onSelect],
  );
  const itemProps = (index: number) => ({
    "data-index": index,
    "data-active": index === active || undefined,
    onPointerMove: () => {
      if (index !== active) setActive(index);
    },
    onClick: () => {
      const item = items[index];
      if (item && !item.disabled) onSelect(item);
    },
  });
  return { active, setActive, onKeyDown, itemProps, listRef };
}
