import { useState } from "react";
import type { Actor } from "@/bindings";
import { cn } from "./cx";

export function Avatar({
  actor,
  size = 20,
  className,
  ring,
}: {
  actor: Actor | null | undefined;
  size?: number;
  className?: string;
  ring?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const login = actor?.login ?? "ghost";
  const hue = [...login].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  const style = { width: size, height: size, fontSize: Math.max(8, size * 0.42) };
  if (!actor || failed || !actor.avatarUrl) {
    return (
      <span
        aria-hidden
        style={{ ...style, background: `oklch(0.42 0.06 ${hue})`, color: `oklch(0.9 0.05 ${hue})` }}
        className={cn(
          "inline-grid shrink-0 place-items-center rounded-full font-[700] [font-stretch:80%]",
          ring && "ring-2 ring-panel",
          className,
        )}
      >
        {login.slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return (
    <img
      src={actor.avatarUrl}
      alt=""
      draggable={false}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      style={style}
      className={cn(
        "inline-block shrink-0 rounded-full bg-sunken object-cover",
        ring && "ring-2 ring-panel",
        className,
      )}
    />
  );
}

export function AvatarStack({
  actors,
  size = 20,
  max = 3,
}: {
  actors: Actor[];
  size?: number;
  max?: number;
}) {
  const shown = actors.slice(0, max);
  const rest = actors.length - shown.length;
  return (
    <span className="inline-flex items-center" title={actors.map((a) => a.login).join(", ")}>
      {shown.map((a, i) => (
        <Avatar key={a.login} actor={a} size={size} ring className={i > 0 ? "-ml-1.5" : undefined} />
      ))}
      {rest > 0 && <span className="ml-1 text-xs text-text-3 num">+{rest}</span>}
    </span>
  );
}
