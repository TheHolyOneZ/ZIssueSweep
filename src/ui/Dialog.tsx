import {
  FloatingFocusManager,
  FloatingOverlay,
  FloatingPortal,
  useDismiss,
  useFloating,
  useInteractions,
  useRole,
} from "@floating-ui/react";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { DUR, gsap } from "@/motion/gsap";
import { dur, moving } from "@/motion/level";
import { cn } from "./cx";
import { IconButton } from "./IconButton";

interface Props {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  className?: string;
  bodyClassName?: string;
  bare?: boolean;
  align?: "center" | "top";
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  width = 520,
  className,
  bodyClassName,
  bare,
  align = "center",
}: Props) {
  const { refs, context } = useFloating({ open, onOpenChange: (v) => !v && onClose() });
  const dismiss = useDismiss(context, { outsidePressEvent: "mousedown" });
  const role = useRole(context, { role: "dialog" });
  const { getFloatingProps } = useInteractions([dismiss, role]);
  const panel = useRef<HTMLDivElement | null>(null);
  const veil = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!open || !moving()) return;
    const tl = gsap.timeline();
    if (veil.current)
      tl.fromTo(
        veil.current,
        { opacity: 0 },
        { opacity: 1, duration: dur(DUR.micro), ease: "power1.out" },
        0,
      );
    if (panel.current)
      tl.fromTo(
        panel.current,
        { autoAlpha: 0, y: align === "top" ? -10 : 10, scale: 0.97 },
        {
          autoAlpha: 1,
          y: 0,
          scale: 1,
          duration: dur(DUR.ui),
          ease: "sweep",
          clearProps: "transform,opacity,visibility",
        },
        0,
      );
    return () => {
      tl.kill();
    };
  }, [open, align]);

  if (!open) return null;
  return (
    <FloatingPortal>
      <FloatingOverlay
        ref={veil}
        lockScroll
        className={cn(
          "z-[70] flex justify-center bg-[rgb(4_7_12/0.62)] p-6",
          align === "top" ? "items-start pt-[12vh]" : "items-center",
        )}
      >
        <FloatingFocusManager context={context} initialFocus={0}>
          <div
            ref={(el) => {
              refs.setFloating(el);
              panel.current = el;
            }}
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? "dialog-title" : undefined}
            style={{ width, maxWidth: "100%" }}
            className={cn(
              "flex max-h-[84vh] flex-col overflow-hidden rounded-lg bg-panel shadow-lift ring-1 ring-line-2 outline-none",
              className,
            )}
            {...getFloatingProps()}
          >
            {!bare && (title || description) && (
              <header className="chrome flex shrink-0 items-start gap-3 px-5 pt-5 pb-3">
                <div className="min-w-0 flex-1">
                  {title && (
                    <h2 id="dialog-title" className="text-lg font-[650] text-text-1 [font-stretch:84%]">
                      {title}
                    </h2>
                  )}
                  {description && <p className="mt-1 text-sm text-text-2">{description}</p>}
                </div>
                <IconButton icon="close" label="Close" size="sm" onClick={onClose} className="-mt-1 -mr-2" />
              </header>
            )}
            <div className={cn("min-h-0 flex-1 overflow-y-auto", !bare && (bodyClassName ?? "px-5 pb-5"))}>
              {children}
            </div>
            {footer && (
              <footer className="chrome flex shrink-0 items-center justify-end gap-2 border-t border-line-1 bg-ground/40 px-5 py-3">
                {footer}
              </footer>
            )}
          </div>
        </FloatingFocusManager>
      </FloatingOverlay>
    </FloatingPortal>
  );
}
