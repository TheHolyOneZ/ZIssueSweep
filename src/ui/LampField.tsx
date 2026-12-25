import { useEffect, useMemo, useState } from "react";
import { useMotionLevel } from "@/motion/level";
import { cn } from "./cx";

function shuffled(n: number): number[] {
  let seed = 41;
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    seed = (seed * 16807) % 2147483647;
    const j = seed % (i + 1);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

export function LampField({
  lit,
  columns = 12,
  rows = 14,
  alive,
  className,
}: {
  lit: number;
  columns?: number;
  rows?: number;
  alive?: boolean;
  className?: string;
}) {
  const level = useMotionLevel();
  const n = columns * rows;
  const order = useMemo(() => shuffled(n), [n]);
  const [offset, setOffset] = useState(0);
  const moves = alive && level === "full";
  useEffect(() => {
    if (!moves) return;
    const id = window.setInterval(() => {
      if (!document.hidden) setOffset((o) => o + 1);
    }, 900);
    return () => window.clearInterval(id);
  }, [moves]);
  const on = new Set<number>();
  const count = Math.round(Math.max(0, Math.min(1, lit)) * n);
  for (let i = 0; i < count; i++) on.add(order[(i + offset) % n]!);
  return (
    <div
      aria-hidden
      className={cn("grid content-center gap-x-2.5 gap-y-5", className)}
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {Array.from({ length: n }, (_, i) => (
        <span key={i} data-lit={on.has(i) ? "" : undefined} className="lamp h-[7px]! w-full!" />
      ))}
    </div>
  );
}
