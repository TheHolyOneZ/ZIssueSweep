import {
  autoUpdate,
  FloatingPortal,
  flip,
  offset,
  type Placement,
  shift,
  useDismiss,
  useFloating,
  useFocus,
  useHover,
  useInteractions,
  useRole,
} from "@floating-ui/react";
import { AnimatePresence, motion } from "motion/react";
import { cloneElement, isValidElement, type ReactElement, type ReactNode, useState } from "react";
import { Kbd } from "./Bits";
import s from "./Popover.module.css";

export function Tooltip({
  label,
  kbd,
  side = "bottom",
  children,
  delay = 380,
}: {
  label: ReactNode;
  kbd?: string;
  side?: Placement;
  children: ReactElement;
  delay?: number;
}) {
  const [open, setOpen] = useState(false);
  const { refs, floatingStyles, context, placement } = useFloating({
    open,
    onOpenChange: setOpen,
    placement: side,
    middleware: [offset(7), flip(), shift({ padding: 8 })],
    whileElementsMounted: autoUpdate,
  });
  const hover = useHover(context, { delay: { open: delay, close: 0 }, move: false });
  const focus = useFocus(context);
  const dismiss = useDismiss(context);
  const role = useRole(context, { role: "tooltip" });
  const { getReferenceProps, getFloatingProps } = useInteractions([hover, focus, dismiss, role]);
  if (!isValidElement(children)) return children;
  const dir = placement.split("-")[0];
  const from =
    dir === "top" ? { y: 4 } : dir === "bottom" ? { y: -4 } : dir === "left" ? { x: 4 } : { x: -4 };
  return (
    <>
      {cloneElement(children as ReactElement<Record<string, unknown>>, {
        ref: refs.setReference,
        ...getReferenceProps((children.props ?? {}) as Record<string, unknown>),
      })}
      <FloatingPortal>
        <AnimatePresence>
          {open && (
            <div
              ref={refs.setFloating}
              style={{ ...floatingStyles, zIndex: 1000 }}
              {...getFloatingProps()}
            >
              <motion.div
                className={s.tooltip}
                initial={{ opacity: 0, scale: 0.94, ...from }}
                animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.08 } }}
                transition={{ type: "spring", stiffness: 600, damping: 34 }}
              >
                {label}
                {kbd && <Kbd size="sm">{kbd}</Kbd>}
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </FloatingPortal>
    </>
  );
}
