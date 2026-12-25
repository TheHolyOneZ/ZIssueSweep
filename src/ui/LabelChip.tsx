import type { Label } from "@/bindings";
import { labelVars } from "@/lib/color";
import { cn } from "./cx";

export function LabelChip({
  label,
  className,
  onClick,
}: {
  label: Label;
  className?: string;
  onClick?: () => void;
}) {
  const El = onClick ? "button" : "span";
  return (
    <El
      type={onClick ? "button" : undefined}
      onClick={onClick}
      title={label.description ?? label.name}
      style={labelVars(label.color)}
      className={cn("label-chip max-w-[180px]", onClick && "hover:text-text-1", className)}
    >
      <span className="truncate">{label.name}</span>
    </El>
  );
}

export function LabelRow({ labels, max = 3, fit }: { labels: Label[]; max?: number; fit?: boolean }) {
  if (!labels.length) return null;
  if (fit)
    return (
      <span className="flex h-5 min-w-0 flex-1 flex-wrap items-center gap-x-1.5 overflow-hidden">
        {labels.slice(0, 4).map((l) => (
          <LabelChip key={l.name} label={l} className="max-w-full" />
        ))}
      </span>
    );
  const shown = labels.slice(0, max);
  return (
    <span className="flex min-w-0 items-center gap-1.5 overflow-hidden">
      {shown.map((l) => (
        <LabelChip key={l.name} label={l} />
      ))}
      {labels.length > max && (
        <span className="shrink-0 text-xs text-text-3 num">+{labels.length - max}</span>
      )}
    </span>
  );
}
