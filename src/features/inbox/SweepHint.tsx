import { useHints } from "@/app/stores";
import { Icon } from "@/icons/Icon";
import { Button } from "@/ui/Button";
import { Kbd } from "@/ui/Kbd";

export function SweepHint() {
  const seen = useHints((s) => s.seen.sweep);
  if (seen) return null;
  return (
    <div
      role="note"
      className="mx-2 mb-2 flex items-start gap-3 rounded-md bg-signal-soft px-3 py-2.5 text-[13px] leading-snug text-text-1 shadow-[inset_0_0_0_1px_var(--signal-line)]"
    >
      <Icon name="sweep" size={16} className="mt-0.5 shrink-0 text-signal-text" />
      <p className="min-w-0 flex-1">
        <span className="font-[600]">Sweep marks an item as read</span> and takes it off this list, even when
        there is nothing to answer. Press <Kbd keys="e" /> for one, or <Kbd keys="shift+e" /> for everything
        here.
      </p>
      <Button size="xs" tone="quiet" onClick={() => useHints.getState().done("sweep")}>
        Got it
      </Button>
    </div>
  );
}
