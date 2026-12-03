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
    <div role="group" aria-label="Quick filters" className="flex flex-wrap items-center gap-1.5">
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
              "chrome flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-[550] transition-[background-color,color,box-shadow] duration-150 [font-stretch:92%]",
              on
                ? "bg-signal-soft text-signal-text shadow-[inset_0_0_0_1px_var(--signal-line)]"
                : "text-text-2 shadow-[inset_0_0_0_1px_var(--line-2)] hover:text-text-1 hover:shadow-[inset_0_0_0_1px_var(--line-3)]",
            )}
          >
            {LABELS[c.key] ?? c.key}
            {n != null && <span className={cn("num", on ? "text-signal-text" : "text-text-4")}>{n}</span>}
          </button>
        );
      })}
    </div>
  );
}
