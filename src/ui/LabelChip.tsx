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

export function LabelRow({ labels, max = 3 }: { labels: Label[]; max?: number }) {
  if (!labels.length) return null;
  const shown = labels.slice(0, max);
  return (
    <span className="flex min-w-0 items-center gap-1 overflow-hidden">
      {shown.map((l) => (
        <LabelChip key={l.name} label={l} />
      ))}
      {labels.length > max && (
        <span className="shrink-0 text-xs text-text-3 num">+{labels.length - max}</span>
      )}
    </span>
  );
}
