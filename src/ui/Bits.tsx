import { animate, motion, useMotionValue, useTransform } from "motion/react";
import {
  type CSSProperties,
  type HTMLAttributes,
  memo,
  type ReactNode,
  useEffect,
  useState,
} from "react";
import type { Actor } from "@/bindings/Actor";
import type { Label } from "@/bindings/Label";
import { hashString, labelStyle, repoColor } from "@/lib/color";
import s from "./Bits.module.css";
import { Icon } from "./icons";

export function Kbd({
  children,
  className,
  size,
}: {
  children: string;
  className?: string;
  size?: "sm";
}) {
  const keys = children.split("+");
  return (
    <span className={`${s.kbd} ${size === "sm" ? s.kbdSm : ""} ${className ?? ""}`}>
      {keys.map((k, i) => (
        <span key={i} className={s.key}>
          {k}
        </span>
      ))}
    </span>
  );
}

export function Spinner({ size = 16 }: { size?: number }) {
  return (
    <svg
      className={s.spinner}
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="10" cy="10" r="7" stroke="currentColor" strokeOpacity="0.18" strokeWidth="2" />
      <path d="M10 3a7 7 0 0 1 7 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

const AVATAR_GRADIENTS = [
  ["#ff7a3d", "#ff3d7f"],
  ["#3de0ff", "#5c6bff"],
  ["#c8ff3d", "#2fbf71"],
  ["#b48cff", "#ff5fa2"],
  ["#ffd23d", "#ff7a3d"],
  ["#3ddc97", "#00a3c4"],
  ["#ff5d6c", "#b44cff"],
  ["#5cc8ff", "#3ddc97"],
];

export const Avatar = memo(function Avatar({
  login,
  url,
  size = 22,
  ring,
}: {
  login: string;
  url?: string | null;
  size?: number;
  ring?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [a, b] = AVATAR_GRADIENTS[hashString(login) % AVATAR_GRADIENTS.length] as [string, string];
  const initials =
    login
      .replace(/\[bot\]$/, "")
      .replace(/[^a-z0-9]/gi, "")
      .slice(0, login.length > 2 ? 2 : 1) || "?";
  const style: CSSProperties = {
    width: size,
    height: size,
    fontSize: size * 0.4,
    background: `linear-gradient(135deg, ${a}, ${b})`,
    boxShadow: ring ? "0 0 0 2px var(--accent)" : undefined,
  };
  return (
    <span className={s.avatar} style={style} title={login}>
      {url && !failed ? (
        <img src={url} alt="" draggable={false} onError={() => setFailed(true)} />
      ) : (
        <span>{initials}</span>
      )}
    </span>
  );
});

export function AvatarStack({
  people,
  size = 20,
  max = 3,
}: {
  people: Actor[];
  size?: number;
  max?: number;
}) {
  if (!people.length) return null;
  const shown = people.slice(0, max);
  return (
    <span className={s.stack}>
      {shown.map((p) => (
        <Avatar key={p.login} login={p.login} url={p.avatarUrl} size={size} />
      ))}
      {people.length > max && <span className={s.more}>+{people.length - max}</span>}
    </span>
  );
}

export function LabelChip({
  label,
  large,
  onRemove,
  title,
}: {
  label: Pick<Label, "name" | "color" | "description">;
  large?: boolean;
  onRemove?: () => void;
  title?: string;
}) {
  return (
    <span
      className={`${s.chip} ${large ? s.chipLg : ""}`}
      style={labelStyle(label.color) as CSSProperties}
      title={title ?? label.description ?? label.name}
    >
      <i className={s.chipDot} />
      <span>{label.name}</span>
      {onRemove && (
        <button
          type="button"
          className={s.chipX}
          aria-label={`Remove ${label.name}`}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          <Icon name="x" size={11} stroke={2} />
        </button>
      )}
    </span>
  );
}

export function stateKind(state: string, reason: string | null): "open" | "done" | "skip" {
  if (state === "OPEN") return "open";
  return reason === "NOT_PLANNED" || reason === "DUPLICATE" ? "skip" : "done";
}

export function StateIcon({
  state,
  reason,
  size = 16,
}: {
  state: string;
  reason: string | null;
  size?: number;
}) {
  const kind = stateKind(state, reason);
  const name = kind === "open" ? "issueOpen" : kind === "done" ? "issueDone" : "issueSkip";
  const color =
    kind === "open" ? "var(--open)" : kind === "done" ? "var(--done)" : "var(--muted-state)";
  return <Icon name={name} size={size} style={{ color }} stroke={1.8} />;
}

export function StatePill({ state, reason }: { state: string; reason: string | null }) {
  const kind = stateKind(state, reason);
  const text =
    kind === "open"
      ? "Open"
      : kind === "done"
        ? "Closed"
        : reason === "DUPLICATE"
          ? "Duplicate"
          : "Not planned";
  return (
    <span className={s.state} data-state={kind}>
      <StateIcon state={state} reason={reason} size={15} />
      {text}
    </span>
  );
}

export function Skeleton({
  width,
  height = 12,
  style,
}: {
  width?: number | string;
  height?: number;
  style?: CSSProperties;
}) {
  return (
    <span
      className={s.skeleton}
      style={{ display: "block", width: width ?? "100%", height, ...style }}
    />
  );
}

export function Count({
  value,
  tone,
  ...rest
}: { value: number; tone?: "accent" | "soft" } & HTMLAttributes<HTMLSpanElement>) {
  return (
    <span className={s.count} data-tone={tone} {...rest}>
      <RollingNumber value={value} />
    </span>
  );
}

export function RepoDot({ fullName, size = 8 }: { fullName: string; size?: number }) {
  return (
    <span
      className={s.repoDot}
      style={{ background: repoColor(fullName), width: size, height: size }}
    />
  );
}

function Digit({ digit }: { digit: number }) {
  const y = useMotionValue(-digit);
  const top = useTransform(y, (v) => `${v}em`);
  useEffect(() => {
    const controls = animate(y, -digit, { type: "spring", stiffness: 240, damping: 26 });
    return () => controls.stop();
  }, [digit, y]);
  return (
    <span className={s.digit}>
      <motion.span className={s.digitInner} style={{ top }}>
        {Array.from({ length: 10 }, (_, i) => (
          <span key={i}>{i}</span>
        ))}
      </motion.span>
    </span>
  );
}

export function RollingNumber({
  value,
  className,
  style,
}: {
  value: number;
  className?: string;
  style?: CSSProperties;
}) {
  const text = Math.max(0, Math.round(value)).toLocaleString("en-US");
  return (
    <span className={`${s.roll} ${className ?? ""}`} style={style} role="img" aria-label={text}>
      {text.split("").map((ch, i) =>
        /\d/.test(ch) ? (
          <Digit key={text.length - i} digit={Number(ch)} />
        ) : (
          <span key={`s${text.length - i}`} className={s.sep}>
            {ch}
          </span>
        ),
      )}
    </span>
  );
}

export function Hint({ children }: { children: ReactNode }) {
  return <span style={{ color: "var(--text-3)", fontSize: "var(--fs-xs)" }}>{children}</span>;
}
