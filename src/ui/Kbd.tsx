import { formatKeys } from "./keys";

export function Kbd({ keys, className }: { keys: string; className?: string }) {
  const parts = formatKeys(keys);
  return (
    <span className={`inline-flex items-center gap-1 ${className ?? ""}`}>
      {parts.map((p, i) => (
        <kbd key={i} className="kbd">
          {p}
        </kbd>
      ))}
    </span>
  );
}
