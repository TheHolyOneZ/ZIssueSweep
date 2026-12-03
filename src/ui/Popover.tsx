import {
  autoUpdate,
  FloatingFocusManager,
  FloatingPortal,
  flip,
  offset,
  type Placement,
  shift,
  size,
  useClick,
  useDismiss,
  useFloating,
  useInteractions,
  useMergeRefs,
  useRole,
} from "@floating-ui/react";
import {
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { DUR, gsap } from "@/motion/gsap";
import { dur, moving } from "@/motion/level";
import { cn } from "./cx";

interface Props {
  trigger: ReactElement;
  children: ReactNode | ((close: () => void) => ReactNode);
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  placement?: Placement;
  className?: string;
  width?: number;
  modal?: boolean;
  initialFocus?: number;
}

export function Popover({
  trigger,
  children,
  open: controlled,
  onOpenChange,
  placement = "bottom-start",
  className,
  width,
  modal = false,
  initialFocus = 0,
}: Props) {
  const [uncontrolled, setUncontrolled] = useState(false);
  const open = controlled ?? uncontrolled;
  const setOpen = (v: boolean) => {
    if (controlled === undefined) setUncontrolled(v);
    onOpenChange?.(v);
  };
  const {
    refs,
    floatingStyles,
    context,
    placement: actual,
  } = useFloating({
    open,
    onOpenChange: setOpen,
    placement,
    transform: false,
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(6),
      flip({ padding: 10 }),
      shift({ padding: 10 }),
      size({
        padding: 10,
        apply({ availableHeight, elements }) {
          elements.floating.style.maxHeight = `${Math.max(180, Math.min(480, availableHeight))}px`;
        },
      }),
    ],
  });
  const click = useClick(context);
  const dismiss = useDismiss(context);
  const role = useRole(context, { role: "dialog" });
  const { getReferenceProps, getFloatingProps } = useInteractions([click, dismiss, role]);
  const panel = useRef<HTMLDivElement | null>(null);
  const triggerRef = isValidElement(trigger)
    ? ((trigger.props as { ref?: React.Ref<Element> }).ref ?? null)
    : null;
  const anchorRef = useMergeRefs([refs.setReference, triggerRef]);

  useLayoutEffect(() => {
    if (!open || !panel.current || !moving()) return;
    const fromTop = actual.startsWith("bottom");
    const tween = gsap.fromTo(
      panel.current,
      { autoAlpha: 0, y: fromTop ? -4 : 4, scale: 0.97, transformOrigin: fromTop ? "50% 0%" : "50% 100%" },
      {
        autoAlpha: 1,
        y: 0,
        scale: 1,
        duration: dur(DUR.micro),
        ease: "sweep",
        clearProps: "transform,opacity,visibility",
      },
    );
    return () => {
      tween.kill();
    };
  }, [open, actual]);

  if (!isValidElement(trigger)) return null;
  const t = trigger as ReactElement<Record<string, unknown>>;
  const close = () => setOpen(false);
  return (
    <>
      {cloneElement(t, {
        ...getReferenceProps(t.props),
        ref: anchorRef,
        "data-open": open || undefined,
      })}
      {open && (
        <FloatingPortal>
          <FloatingFocusManager context={context} modal={modal} initialFocus={initialFocus} returnFocus>
            <div
              ref={(el) => {
                refs.setFloating(el);
                panel.current = el;
              }}
              style={{ ...floatingStyles, width }}
              className={cn(
                "z-[80] flex flex-col overflow-hidden rounded-md bg-raised shadow-lift outline-none ring-1 ring-line-2",
                className,
              )}
              {...getFloatingProps()}
            >
              {typeof children === "function" ? children(close) : children}
            </div>
          </FloatingFocusManager>
        </FloatingPortal>
      )}
    </>
  );
}
