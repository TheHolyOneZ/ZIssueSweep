import { useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "@/icons/Icon";
import { Combo } from "./Combo";
import { cn } from "./cx";
import { Popover } from "./Popover";

export function Select<T extends string>({
  value,
  options,
  onChange,
  label,
  size = "md",
  className,
}: {
  value: T;
  options: { value: T; label: string; icon?: IconName; hint?: string }[];
  onChange: (v: T) => void;
  label: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      placement="bottom-start"
      width={Math.max(
        200,
        options.reduce((n, o) => Math.max(n, o.label.length * 8 + 64), 0),
      )}
      trigger={
        <button
          type="button"
          aria-label={`${label}: ${current?.label ?? value}`}
          aria-haspopup="listbox"
          className={cn(
            "group/sel flex items-center gap-2 rounded-sm bg-sunken pr-2 pl-2.5 text-left text-text-1 shadow-[inset_0_0_0_1px_var(--line-2)] transition-shadow hover:shadow-[inset_0_0_0_1px_var(--line-3)] data-[open]:shadow-[inset_0_0_0_1px_var(--signal-line),0_0_0_3px_var(--signal-soft)]",
            size === "sm" ? "h-7 text-xs" : "h-8 text-sm",
            className,
          )}
        >
          {current?.icon && <Icon name={current.icon} size={14} className="shrink-0 text-text-3" />}
          <span className="min-w-0 flex-1 truncate">{current?.label ?? value}</span>
          <Icon
            name="chevronDown"
            size={13}
            className="shrink-0 text-text-3 transition-transform duration-200 group-data-[open]/sel:rotate-180"
          />
        </button>
      }
    >
      {(close) => (
        <Combo
          search={false}
          items={options.map((o) => ({
            id: o.value,
            label: o.label,
            icon: o.icon,
            hint: o.hint,
            checked: o.value === value,
          }))}
          onSelect={(it) => {
            onChange(it.id as T);
            close();
          }}
        />
      )}
    </Popover>
  );
}

export function NumberField({
  value,
  onChange,
  min = 0,
  max = 9999,
  step = 1,
  label,
  className,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  label: string;
  className?: string;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const commit = (n: number) => {
    const v = clamp(Number.isFinite(n) ? n : value);
    setText(String(v));
    if (v !== value) onChange(v);
  };
  const btn =
    "grid h-full w-7 shrink-0 place-items-center text-text-3 transition-colors hover:bg-hover hover:text-text-1 disabled:opacity-30 disabled:hover:bg-transparent";
  return (
    <div
      className={cn(
        "flex h-8 items-stretch overflow-hidden rounded-sm bg-sunken shadow-[inset_0_0_0_1px_var(--line-2)] focus-within:shadow-[inset_0_0_0_1px_var(--signal-line),0_0_0_3px_var(--signal-soft)]",
        className,
      )}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={`Less ${label.toLowerCase()}`}
        disabled={value <= min}
        onClick={() => commit(value - step)}
        className={btn}
      >
        <Icon name="minus" size={12} />
      </button>
      <input
        inputMode="numeric"
        aria-label={label}
        value={text}
        onChange={(e) => setText(e.target.value.replace(/[^\d-]/g, ""))}
        onBlur={() => commit(Number(text))}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            commit(value + (e.key === "ArrowUp" ? step : -step) * (e.shiftKey ? 10 : 1));
          }
          if (e.key === "Enter") commit(Number(text));
        }}
        className="num w-10 min-w-0 flex-1 bg-transparent text-center text-sm text-text-1 outline-none"
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label={`More ${label.toLowerCase()}`}
        disabled={value >= max}
        onClick={() => commit(value + step)}
        className={btn}
      >
        <Icon name="plus" size={12} />
      </button>
    </div>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");

function Column({
  values,
  picked,
  onPick,
  label,
}: {
  values: number[];
  picked: number;
  onPick: (v: number) => void;
  label: string;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: "center" });
  }, []);
  return (
    <div
      ref={list}
      role="listbox"
      aria-label={label}
      tabIndex={0}
      onKeyDown={(e) => {
        const i = values.indexOf(picked);
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const next = values[Math.min(values.length - 1, Math.max(0, i + (e.key === "ArrowDown" ? 1 : -1)))];
          if (next != null) {
            onPick(next);
            requestAnimationFrame(() =>
              list.current
                ?.querySelector<HTMLElement>('[aria-selected="true"]')
                ?.scrollIntoView({ block: "nearest" }),
            );
          }
        }
      }}
      className="flex h-48 w-14 flex-col gap-0.5 overflow-y-auto rounded-sm p-1 outline-none focus-visible:shadow-[inset_0_0_0_1px_var(--signal-line)]"
    >
      {values.map((v) => (
        <button
          key={v}
          type="button"
          role="option"
          tabIndex={-1}
          aria-selected={v === picked}
          onClick={() => onPick(v)}
          className={cn(
            "num h-7 shrink-0 rounded-xs text-sm transition-colors",
            v === picked
              ? "bg-signal font-[650] text-signal-ink"
              : "text-text-2 hover:bg-hover hover:text-text-1",
          )}
        >
          {pad(v)}
        </button>
      ))}
    </div>
  );
}

export function TimeField({
  minutes,
  onChange,
  label,
  disabled,
  size = "md",
}: {
  minutes: number;
  onChange: (minutes: number) => void;
  label: string;
  disabled?: boolean;
  size?: "sm" | "md";
}) {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  const mins = Array.from({ length: 12 }, (_, i) => i * 5);
  if (!mins.includes(m)) {
    mins.push(m);
    mins.sort((a, b) => a - b);
  }
  return (
    <Popover
      placement="bottom-end"
      trigger={
        <button
          type="button"
          disabled={disabled}
          aria-label={`${label}: ${pad(h)}:${pad(m)}`}
          className={cn(
            "num flex items-center gap-1.5 rounded-sm bg-sunken px-2 text-text-1 shadow-[inset_0_0_0_1px_var(--line-2)] transition-shadow hover:shadow-[inset_0_0_0_1px_var(--line-3)] disabled:opacity-40 disabled:hover:shadow-[inset_0_0_0_1px_var(--line-2)] data-[open]:shadow-[inset_0_0_0_1px_var(--signal-line),0_0_0_3px_var(--signal-soft)]",
            size === "sm" ? "h-6 text-xs" : "h-8 text-sm",
          )}
        >
          <Icon name="clock" size={size === "sm" ? 12 : 14} className="text-text-3" />
          {pad(h)}:{pad(m)}
        </button>
      }
    >
      <div className="flex items-start gap-1 p-1.5">
        <Column
          label="Hour"
          values={Array.from({ length: 24 }, (_, i) => i)}
          picked={h}
          onPick={(v) => onChange(v * 60 + m)}
        />
        <span className="num self-center pb-1 text-text-3">:</span>
        <Column label="Minute" values={mins} picked={m} onPick={(v) => onChange(h * 60 + v)} />
      </div>
    </Popover>
  );
}

export function Slider({
  value,
  onChange,
  onCommit,
  min = 0,
  max = 100,
  step = 1,
  label,
  format = (v) => String(v),
  className,
}: {
  value: number;
  onChange: (v: number) => void;
  onCommit?: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  label: string;
  format?: (v: number) => string;
  className?: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const latest = useRef(value);
  latest.current = value;
  const snap = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step));
  const fromX = (x: number) => {
    const r = track.current?.getBoundingClientRect();
    if (!r || r.width === 0) return value;
    return snap(min + ((x - r.left) / r.width) * (max - min));
  };
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <div
        ref={track}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={format(value)}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          onChange(fromX(e.clientX));
        }}
        onPointerMove={(e) => {
          if (dragging.current) onChange(fromX(e.clientX));
        }}
        onPointerUp={(e) => {
          if (!dragging.current) return;
          dragging.current = false;
          onCommit?.(fromX(e.clientX));
        }}
        onKeyDown={(e) => {
          const delta =
            e.key === "ArrowRight" || e.key === "ArrowUp"
              ? step
              : e.key === "ArrowLeft" || e.key === "ArrowDown"
                ? -step
                : e.key === "PageUp"
                  ? step * 10
                  : e.key === "PageDown"
                    ? -step * 10
                    : null;
          const next =
            e.key === "Home" ? min : e.key === "End" ? max : delta != null ? snap(value + delta) : null;
          if (next == null) return;
          e.preventDefault();
          onChange(next);
          onCommit?.(next);
        }}
        className="group/slider relative h-6 w-40 cursor-pointer touch-none outline-none"
      >
        <span className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-sunken shadow-[inset_0_0_0_1px_var(--line-2)]" />
        <span
          className="absolute top-1/2 left-0 h-1.5 -translate-y-1/2 rounded-full bg-signal"
          style={{ width: `${pct}%` }}
        />
        <span
          className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-text-1 shadow-[0_1px_3px_rgb(0_0_0/0.4)] transition-transform group-hover/slider:scale-110 group-focus-visible/slider:shadow-[0_0_0_3px_var(--signal-soft),0_0_0_1.5px_var(--signal)]"
          style={{ left: `${pct}%` }}
        />
      </div>
      <span className="num w-10 text-right text-xs text-text-3">{format(value)}</span>
    </div>
  );
}
