import { memo, useMemo, useRef, useState } from "react";
import { useRepos, useSyncState } from "@/data/hooks";
import { cn } from "@/ui/cx";
import { go } from "./nav";

interface Tip {
  name: string;
  text: string;
  x: number;
  align: "left" | "center" | "right";
}

export function unreadText(n: number): string {
  return n === 0 ? "nothing unread" : `${n} unread`;
}

export const LampStrip = memo(function LampStrip() {
  const { data: repos } = useRepos();
  const { data: sync } = useSyncState();
  const [tip, setTip] = useState<Tip | null>(null);
  const root = useRef<HTMLElement>(null);
  const owners = useMemo(() => {
    const map = new Map<string, { id: number; name: string; unread: number }[]>();
    for (const r of repos ?? []) {
      if (!r.present || r.excluded) continue;
      const list = map.get(r.owner) ?? [];
      list.push({ id: r.id, name: r.fullName, unread: r.muted ? 0 : r.unread });
      map.set(r.owner, list);
    }
    return [...map.entries()].map(([owner, list]) => ({
      owner,
      list: list.sort((a, b) => a.name.localeCompare(b.name)),
    }));
  }, [repos]);
  const count = owners.reduce((n, o) => n + o.list.length, 0);
  const lit = owners.reduce((n, o) => n + o.list.filter((r) => r.unread > 0).length, 0);
  const swept = sync?.running && sync.total ? Math.round((sync.done / sync.total) * count) : -1;
  const show = (el: HTMLElement, name: string, unread: number) => {
    const box = root.current?.getBoundingClientRect();
    if (!box) return;
    const r = el.getBoundingClientRect();
    const x = r.left - box.left + r.width / 2;
    setTip({
      name,
      text: unreadText(unread),
      x,
      align: x < 140 ? "left" : x > box.width - 140 ? "right" : "center",
    });
  };
  const gap = count > 160 ? 1 : 2;
  let index = 0;
  return (
    <section
      ref={root}
      data-lamps
      aria-label={`Unread in ${lit} of ${count} repositories`}
      onPointerLeave={() => setTip(null)}
      className="chrome relative z-[25] flex h-[14px] shrink-0 items-start bg-ground px-3"
      style={{ gap: count > 160 ? 4 : 10 }}
    >
      {owners.map((o) => (
        <div key={o.owner} className="flex min-w-0" style={{ flex: `${o.list.length} 1 0`, gap }}>
          {o.list.map((r) => {
            const at = index++;
            return (
              <button
                key={r.id}
                type="button"
                tabIndex={-1}
                aria-label={`${r.name}, ${unreadText(r.unread)}`}
                onPointerEnter={(e) => show(e.currentTarget, r.name, r.unread)}
                onClick={() =>
                  go({
                    section: "inbox",
                    lens: "all",
                    scope: "all",
                    q: `repo:${r.name}`,
                    view: null,
                    item: null,
                  })
                }
                className="group/lamp h-[13px] min-w-0 flex-1"
              >
                <span
                  data-lit={r.unread > 0 ? "" : undefined}
                  className={cn(
                    "lamp w-full! group-hover/lamp:h-[6px]",
                    r.unread === 0 && at < swept && "bg-text-4!",
                    r.unread === 0 && "group-hover/lamp:bg-text-3!",
                  )}
                />
              </button>
            );
          })}
        </div>
      ))}
      {tip && (
        <span
          role="tooltip"
          style={{ left: tip.x }}
          className={cn(
            "pointer-events-none absolute top-[14px] flex w-max items-baseline gap-2 rounded-sm bg-raised px-2.5 py-1.5 text-xs shadow-float",
            tip.align === "center" && "-translate-x-1/2",
            tip.align === "right" && "-translate-x-full",
          )}
        >
          <span className="font-[600] text-text-1">{tip.name}</span>
          <span className="text-text-2">{tip.text}</span>
        </span>
      )}
    </section>
  );
});
