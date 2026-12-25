import { go } from "@/app/nav";
import type { ChipSpec } from "@/bindings";
import { hasToken, toggleToken } from "@/lib/query";
import { cn } from "@/ui/cx";

const LABELS: Record<string, string> = {
  unread: "Unread",
  "needs-reply": "Your turn",
  mentioned: "Mentions",
  mine: "Involves me",
  failing: "Failing",
  approved: "Approved",
  draft: "Drafts",
};

export function QuickChips({
  chips,
  q,
  count,
}: {
  chips: ChipSpec[];
  q: string;
  count: (key: string) => number | undefined;
}) {
  return (
    <div role="group" aria-label="Quick filters" className="-mx-1 flex flex-wrap items-center gap-0.5">
      {chips.map((c) => {
        const [key = "", ...rest] = c.q.split(":");
        const on = hasToken(q, key, rest.join(":"));
        const n = count(c.key);
        return (
          <button
            key={c.key}
            type="button"
            aria-pressed={on}
            onClick={() => go({ q: toggleToken(q, c.q) }, { replace: true })}
            className={cn(
              "chrome flex h-7 shrink-0 items-center gap-1.5 rounded-sm px-2 text-xs font-[550] transition-colors duration-150",
              on ? "bg-text-1 text-ground" : "text-text-2 hover:bg-hover hover:text-text-1",
            )}
          >
            {LABELS[c.key] ?? c.key}
            {n != null && <span className={cn("num", on ? "opacity-70" : "text-text-3")}>{n}</span>}
          </button>
        );
      })}
    </div>
  );
}
