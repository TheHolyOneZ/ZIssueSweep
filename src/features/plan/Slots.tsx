import { cn } from "@/ui/cx";

export function Slots({
  open,
  done = 0,
  limit,
  className,
  size = "md",
}: {
  open: number;
  done?: number;
  limit: number;
  className?: string;
  size?: "sm" | "md";
}) {
  const used = open + done;
  const total = Math.max(limit, used);
  const label = `${used} of ${limit} planned${done ? `, ${done} done` : ""}${used > limit ? `, ${used - limit} over` : ""}`;
  return (
    <div
      role="img"
      aria-label={label}
      title={label}
      className={cn("flex items-center", size === "sm" ? "gap-[2px]" : "gap-[3px]", className)}
    >
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          style={{ transitionDelay: `${i * 18}ms` }}
          className={cn(
            "min-w-[3px] flex-1 rounded-[2px] transition-colors duration-300",
            size === "sm" ? "h-[4px]" : "h-[6px]",
            i >= limit ? "bg-danger" : i < done ? "bg-open" : i < used ? "bg-signal" : "bg-line-2",
          )}
        />
      ))}
    </div>
  );
}
