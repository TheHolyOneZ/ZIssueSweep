import { type ButtonHTMLAttributes, forwardRef, type ReactNode, useImperativeHandle, useRef } from "react";
import { Icon, type IconName } from "@/icons/Icon";
import { useIconHover } from "@/icons/useIconMotion";
import { usePress } from "@/motion/hooks";
import { cn, tv, type VariantProps } from "./cx";
import { Kbd } from "./Kbd";

export const button = tv({
  base: "chrome group/btn relative inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap font-[550] outline-offset-2 transition-[background-color,color,box-shadow,opacity] duration-150 disabled:pointer-events-none disabled:opacity-45 [font-stretch:94%]",
  variants: {
    tone: {
      signal: "bg-text-1 text-ground hover:bg-[color-mix(in_oklab,var(--text-1)_86%,transparent)]",
      lamp: "bg-signal text-signal-ink hover:shadow-[0_0_14px_var(--glow)] hover:brightness-[1.05]",
      default: "bg-press text-text-1 hover:bg-[color-mix(in_oklab,var(--text-1)_16%,transparent)]",
      quiet: "text-text-2 hover:bg-hover hover:text-text-1 active:bg-press",
      danger:
        "bg-[color-mix(in_oklab,var(--danger)_14%,transparent)] text-danger hover:bg-[color-mix(in_oklab,var(--danger)_24%,transparent)]",
      ghost: "text-text-3 hover:text-text-1",
    },
    size: {
      xs: "h-6 gap-1 rounded-xs px-1.5 text-xs",
      sm: "h-7 gap-1.5 rounded-sm px-2.5 text-sm",
      md: "h-8 gap-2 rounded-sm px-3 text-sm",
      lg: "h-10 gap-2 rounded-md px-4 text-base",
    },
    square: { true: "px-0" },
  },
  compoundVariants: [
    { square: true, size: "xs", class: "w-6" },
    { square: true, size: "sm", class: "w-7" },
    { square: true, size: "md", class: "w-8" },
    { square: true, size: "lg", class: "w-10" },
  ],
  defaultVariants: { tone: "default", size: "md" },
});

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof button> {
  icon?: IconName;
  iconRight?: IconName;
  iconSize?: number;
  keys?: string;
  action?: string;
  loading?: boolean;
  children?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    tone,
    size,
    square,
    icon,
    iconRight,
    iconSize,
    keys,
    action,
    loading,
    className,
    children,
    type = "button",
    disabled,
    ...rest
  },
  ref,
) {
  const inner = useRef<HTMLButtonElement>(null);
  const iconRef = useRef<SVGSVGElement>(null);
  useImperativeHandle(ref, () => inner.current as HTMLButtonElement);
  usePress(inner);
  useIconHover(inner, iconRef, icon);
  const is = iconSize ?? (size === "lg" ? 18 : size === "xs" ? 14 : 16);
  return (
    <button
      ref={inner}
      type={type}
      data-action={action}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(button({ tone, size, square }), className)}
      {...rest}
    >
      {icon && (
        <Icon
          ref={iconRef}
          name={icon}
          size={is}
          className={cn("shrink-0", loading && "animate-spin opacity-60")}
        />
      )}
      {children != null && <span className="truncate">{children}</span>}
      {iconRight && <Icon name={iconRight} size={14} className="-mr-0.5 shrink-0 opacity-70" />}
      {keys && (
        <Kbd
          keys={keys}
          className={cn(
            "ml-0.5",
            tone === "signal" &&
              "[&_kbd]:bg-[color-mix(in_oklab,var(--ground)_15%,transparent)] [&_kbd]:text-ground",
            tone === "lamp" && "[&_kbd]:bg-[rgb(0_0_0/0.13)] [&_kbd]:text-signal-ink",
          )}
        />
      )}
    </button>
  );
});
