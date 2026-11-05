import { motion } from "motion/react";
import { type ButtonHTMLAttributes, forwardRef, type MouseEvent, type ReactNode } from "react";
import { Kbd, Spinner } from "./Bits";
import s from "./Button.module.css";
import { Icon, type IconName } from "./icons";
import { Tooltip } from "./Tooltip";

type Variant = "primary" | "secondary" | "ghost" | "danger";

export interface ButtonProps
  extends Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    "onAnimationStart" | "onDrag" | "onDragStart" | "onDragEnd"
  > {
  variant?: Variant;
  size?: "sm" | "md" | "lg";
  icon?: IconName;
  trailing?: IconName;
  kbd?: string;
  busy?: boolean;
  active?: boolean;
  children?: ReactNode;
}

function track(e: MouseEvent<HTMLButtonElement>) {
  const rect = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty("--mx", `${e.clientX - rect.left}px`);
  e.currentTarget.style.setProperty("--my", `${e.clientY - rect.top}px`);
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "secondary",
    size = "md",
    icon,
    trailing,
    kbd,
    busy,
    active,
    children,
    className,
    onMouseMove,
    disabled,
    ...rest
  },
  ref,
) {
  const iconSize = size === "sm" ? 14 : size === "lg" ? 18 : 16;
  return (
    <motion.button
      ref={ref}
      whileTap={disabled || busy ? undefined : { scale: 0.965 }}
      transition={{ type: "spring", stiffness: 700, damping: 30 }}
      className={[
        s.btn,
        s[variant],
        size !== "md" ? s[size] : "",
        busy ? s.busy : "",
        className ?? "",
      ].join(" ")}
      data-active={active ? "true" : undefined}
      disabled={disabled || busy}
      onMouseMove={(e) => {
        if (variant === "primary") track(e);
        onMouseMove?.(e);
      }}
      {...rest}
    >
      {icon && <Icon name={icon} size={iconSize} />}
      {children}
      {trailing && <Icon name={trailing} size={iconSize - 2} style={{ opacity: 0.7 }} />}
      {kbd && (
        <Kbd className={s.kbd} size={size === "lg" ? undefined : "sm"}>
          {kbd}
        </Kbd>
      )}
      {busy && (
        <span
          className={s.spinner}
          style={{ color: variant === "primary" ? "var(--accent-ink)" : "var(--text-1)" }}
        >
          <Spinner size={iconSize} />
        </span>
      )}
    </motion.button>
  );
});

export interface IconButtonProps
  extends Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    "onAnimationStart" | "onDrag" | "onDragStart" | "onDragEnd"
  > {
  icon: IconName;
  label: string;
  kbd?: string;
  small?: boolean;
  active?: boolean;
  iconSize?: number;
  tooltipSide?: "top" | "bottom" | "left" | "right";
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, label, kbd, small, active, iconSize, className, tooltipSide = "bottom", ...rest },
  ref,
) {
  return (
    <Tooltip label={label} kbd={kbd} side={tooltipSide}>
      <motion.button
        ref={ref}
        aria-label={label}
        whileTap={{ scale: 0.88 }}
        transition={{ type: "spring", stiffness: 700, damping: 28 }}
        className={[s.btn, s.icon, small ? s.iconSm : "", className ?? ""].join(" ")}
        data-active={active ? "true" : undefined}
        {...rest}
      >
        <Icon name={icon} size={iconSize ?? (small ? 15 : 17)} />
      </motion.button>
    </Tooltip>
  );
});
