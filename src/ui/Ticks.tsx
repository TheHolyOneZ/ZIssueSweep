import { cn } from "./cx";

export function Ticks({
  value,
  count = 32,
  className,
  tone = "signal",
  height = 8,
  stretch,
}: {
  value: number;
  count?: number;
  className?: string;
  tone?: "signal" | "open" | "danger" | "text";
  height?: number;
  stretch?: boolean;
}) {
  const filled = Math.round(Math.max(0, Math.min(1, value)) * count);
  const on = { signal: "bg-signal", open: "bg-open", danger: "bg-danger", text: "bg-text-2" }[tone];
  return (
    <div
      className={cn("flex items-end", stretch ? "justify-between" : "gap-[3px]", className)}
      style={{ height }}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
    >
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          style={{ transitionDelay: `${(i % count) * 8}ms` }}
          className={cn(
            "h-full w-[2px] shrink-0 rounded-[1px] transition-colors duration-300",
            i < filled ? on : "bg-line-2",
            i % 4 === 0 ? "h-full" : "h-[70%]",
          )}
        />
      ))}
    </div>
  );
}
