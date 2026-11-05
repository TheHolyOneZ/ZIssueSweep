import { LayoutGroup, motion } from "motion/react";
import { forwardRef, type InputHTMLAttributes, type ReactNode, useId } from "react";
import s from "./Controls.module.css";
import { Icon, type IconName } from "./icons";

export function Switch({
  on,
  onChange,
  label,
  disabled,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={s.switch}
      data-on={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
    >
      <motion.span
        layout
        className={s.knob}
        transition={{ type: "spring", stiffness: 700, damping: 32 }}
      />
    </button>
  );
}

export function Checkbox({
  on,
  onChange,
  label,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={label}
      className={s.check}
      data-on={on}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!on);
      }}
    >
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        <motion.path
          d="M2.5 6.4 4.9 8.7 9.6 3.4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={false}
          animate={{ pathLength: on ? 1 : 0, opacity: on ? 1 : 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        />
      </svg>
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size,
}: {
  value: T;
  options: { value: T; label: ReactNode; icon?: IconName }[];
  onChange: (v: T) => void;
  size?: "sm";
}) {
  const id = useId();
  return (
    <LayoutGroup id={id}>
      <div
        className={s.segmented}
        role="radiogroup"
        style={size === "sm" ? { padding: 2 } : undefined}
      >
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            className={s.seg}
            data-on={o.value === value}
            onClick={() => onChange(o.value)}
            style={size === "sm" ? { height: 22, padding: "0 8px" } : undefined}
          >
            {o.value === value && (
              <motion.span
                layoutId="seg-pill"
                className={s.segPill}
                transition={{ type: "spring", stiffness: 600, damping: 40 }}
              />
            )}
            {o.icon && <Icon name={o.icon} size={14} />}
            {o.label}
          </button>
        ))}
      </div>
    </LayoutGroup>
  );
}

export const TextField = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement> & { icon?: IconName; trailing?: ReactNode }
>(function TextField({ icon, trailing, className, style, ...rest }, ref) {
  return (
    <label className={`${s.field} ${className ?? ""}`} style={style}>
      {icon && <Icon name={icon} size={15} />}
      <input ref={ref} spellCheck={false} autoComplete="off" {...rest} />
      {trailing}
    </label>
  );
});

export function Swatch({
  color,
  on,
  onClick,
}: {
  color: string;
  on?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={s.swatch}
      data-on={on}
      style={{ background: `#${color}` }}
      onClick={onClick}
      aria-label={`#${color}`}
    />
  );
}

export { s as controlStyles };
