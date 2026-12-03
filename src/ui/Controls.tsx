import {
  createContext,
  forwardRef,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
} from "react";
import { play } from "@/app/sound";
import { Icon, type IconName } from "@/icons/Icon";
import { gsap } from "@/motion/gsap";
import { dur, moving } from "@/motion/level";
import { cn } from "./cx";

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => {
        play("toggle");
        onChange(!checked);
      }}
      className={cn(
        "relative h-5 w-9 shrink-0 rounded-full transition-colors duration-200 disabled:opacity-45",
        checked ? "bg-signal" : "bg-sunken shadow-[inset_0_0_0_1px_var(--line-3)]",
      )}
    >
      <span
        className={cn(
          "absolute top-0.5 left-0.5 size-4 rounded-full shadow-[0_1px_2px_rgb(0_0_0/0.4)] transition-transform duration-200 ease-[var(--ease-sweep)]",
          checked ? "translate-x-4 bg-signal-ink" : "bg-text-2",
        )}
      />
    </button>
  );
}

export function Checkbox({
  checked,
  onChange,
  label,
  className,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        play("toggle");
        onChange(!checked);
      }}
      className={cn(
        "grid size-4 shrink-0 place-items-center rounded-xs transition-[background-color,box-shadow] duration-150",
        checked
          ? "bg-signal text-signal-ink"
          : "shadow-[inset_0_0_0_1.5px_var(--line-3)] hover:shadow-[inset_0_0_0_1.5px_var(--text-3)]",
        className,
      )}
    >
      {checked && <Icon name="check" size={12} weight={2.4} />}
    </button>
  );
}

export interface SegOption<T extends string> {
  value: T;
  label: ReactNode;
  count?: number;
  icon?: IconName;
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = "md",
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: SegOption<T>[];
  size?: "sm" | "md";
  label: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const first = useRef(true);
  const valueRef = useRef(value);
  valueRef.current = value;
  const shape = options.map((o) => `${o.value}\u0000${o.label}\u0000${o.count ?? ""}`).join("\u0001");
  useLayoutEffect(() => {
    const el = root.current?.querySelector<HTMLElement>(`[data-value="${CSS.escape(value)}"]`);
    if (!el || !thumb.current) return;
    const to = { x: el.offsetLeft, width: el.offsetWidth };
    if (first.current || !moving()) {
      gsap.set(thumb.current, to);
      first.current = false;
    } else gsap.to(thumb.current, { ...to, duration: dur(0.3), ease: "lock" });
  }, [value, shape]);
  useEffect(() => {
    const box = root.current;
    if (!box) return;
    const ro = new ResizeObserver(() => {
      const el = box.querySelector<HTMLElement>(`[data-value="${CSS.escape(valueRef.current)}"]`);
      if (el && thumb.current) gsap.set(thumb.current, { x: el.offsetLeft, width: el.offsetWidth });
    });
    ro.observe(box);
    return () => ro.disconnect();
  }, []);
  return (
    <div
      ref={root}
      role="radiogroup"
      aria-label={label}
      className={cn(
        "chrome relative inline-flex shrink-0 items-center rounded-sm bg-sunken p-0.5 shadow-[inset_0_0_0_1px_var(--line-1)]",
        size === "sm" ? "h-7" : "h-8",
      )}
    >
      <span
        ref={thumb}
        aria-hidden
        className="absolute top-0.5 bottom-0.5 left-0 rounded-[5px] bg-raised shadow-[inset_0_0_0_1px_var(--line-2),0_1px_2px_rgb(0_0_0/0.25)]"
      />
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          data-value={o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "relative z-[1] inline-flex h-full items-center gap-1.5 rounded-[5px] font-[550] transition-colors duration-150 [font-stretch:92%]",
            size === "sm" ? "px-2 text-xs" : "px-2.5 text-sm",
            o.value === value ? "text-text-1" : "text-text-3 hover:text-text-2",
          )}
        >
          {o.icon && <Icon name={o.icon} size={14} />}
          {o.label}
          {o.count != null && (
            <span className={cn("num text-xs", o.value === value ? "text-signal-text" : "text-text-4")}>
              {o.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

const FieldContext = createContext<{ id: string; note?: string } | null>(null);

export const TextInput = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement> & { icon?: IconName; invalid?: boolean }
>(function TextInput({ className, icon, invalid, ...rest }, ref) {
  const field = useContext(FieldContext);
  return (
    <label
      className={cn(
        "flex h-8 items-center gap-2 rounded-sm bg-sunken px-2.5 shadow-[inset_0_0_0_1px_var(--line-2)] transition-shadow focus-within:shadow-[inset_0_0_0_1px_var(--signal-line),0_0_0_3px_var(--signal-soft)]",
        invalid && "shadow-[inset_0_0_0_1px_var(--danger)]",
        className,
      )}
    >
      {icon && <Icon name={icon} size={15} className="shrink-0 text-text-3" />}
      <input
        ref={ref}
        id={field?.id}
        aria-describedby={field?.note}
        aria-invalid={invalid || undefined}
        className="h-full min-w-0 flex-1 bg-transparent text-sm text-text-1 placeholder:text-text-4 focus-visible:outline-none"
        {...rest}
      />
    </label>
  );
});

export const TextArea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function TextArea({ className, ...rest }, ref) {
    const field = useContext(FieldContext);
    return (
      <textarea
        ref={ref}
        id={field?.id}
        aria-describedby={field?.note}
        className={cn(
          "w-full resize-none rounded-sm bg-sunken px-3 py-2 text-sm text-text-1 shadow-[inset_0_0_0_1px_var(--line-2)] placeholder:text-text-4 focus-visible:shadow-[inset_0_0_0_1px_var(--signal-line),0_0_0_3px_var(--signal-soft)] focus-visible:outline-none",
          className,
        )}
        {...rest}
      />
    );
  },
);

export function Field({
  label,
  hint,
  children,
  error,
}: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
  error?: string | null;
}) {
  const id = useId();
  const note = error || hint ? `${id}-note` : undefined;
  return (
    <FieldContext.Provider value={{ id, note }}>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="self-start text-sm font-[550] text-text-1">
          {label}
        </label>
        {children}
        {error ? (
          <span id={note} className="text-xs text-danger">
            {error}
          </span>
        ) : hint ? (
          <span id={note} className="text-xs text-text-3">
            {hint}
          </span>
        ) : null}
      </div>
    </FieldContext.Provider>
  );
}

export function FlipNumber({ value, className }: { value: number; className?: string }) {
  const el = useRef<HTMLSpanElement>(null);
  const prev = useRef(value);
  useLayoutEffect(() => {
    if (!el.current || prev.current === value || !moving()) {
      prev.current = value;
      return;
    }
    const up = value > prev.current;
    prev.current = value;
    gsap.fromTo(
      el.current,
      { yPercent: up ? 60 : -60, opacity: 0 },
      { yPercent: 0, opacity: 1, duration: dur(0.28), ease: "sweep" },
    );
  }, [value]);
  return (
    <span className={cn("inline-block overflow-hidden align-bottom", className)}>
      <span ref={el} className="num inline-block">
        {value}
      </span>
    </span>
  );
}
