import { FlipNumber } from "./Controls";
import { cn } from "./cx";

export function SectionTitle({ text, className }: { text: string; className?: string }) {
  return <h1 className={cn("display truncate text-xl text-text-1", className)}>{text}</h1>;
}

export function Count({ value, lit, className }: { value: number; lit?: boolean; className?: string }) {
  return (
    <span className={cn("counter text-lg", lit ? "text-signal-text" : "text-text-3", className)}>
      <FlipNumber value={Math.max(0, value)} />
    </span>
  );
}
