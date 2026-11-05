import {
  FloatingFocusManager,
  FloatingOverlay,
  FloatingPortal,
  useDismiss,
  useFloating,
  useInteractions,
  useRole,
} from "@floating-ui/react";
import { AnimatePresence, motion } from "motion/react";
import type { ReactNode } from "react";
import { IconButton } from "./Button";
import s from "./Dialog.module.css";

export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  width,
  bare,
  top,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  bare?: boolean;
  top?: string;
}) {
  const { refs, context } = useFloating({ open, onOpenChange: (v) => !v && onClose() });
  const { getFloatingProps } = useInteractions([
    useDismiss(context, { outsidePressEvent: "mousedown" }),
    useRole(context, { role: "dialog" }),
  ]);
  return (
    <FloatingPortal>
      <AnimatePresence>
        {open && (
          <FloatingOverlay
            lockScroll
            className={s.overlay}
            style={top ? { paddingTop: top } : undefined}
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              style={{ position: "absolute", inset: 0 }}
            />
            <FloatingFocusManager context={context}>
              <motion.div
                ref={refs.setFloating}
                className={s.dialog}
                style={width ? { width: `min(${width}px, calc(100vw - 48px))` } : undefined}
                initial={{ opacity: 0, y: -14, scale: 0.97, filter: "blur(8px)" }}
                animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
                exit={{
                  opacity: 0,
                  y: -8,
                  scale: 0.98,
                  filter: "blur(4px)",
                  transition: { duration: 0.14 },
                }}
                transition={{ type: "spring", stiffness: 420, damping: 34 }}
                {...getFloatingProps()}
              >
                {bare ? (
                  children
                ) : (
                  <>
                    <div className={s.head}>
                      <h2 className={s.title}>{title}</h2>
                      <IconButton
                        icon="x"
                        label="Close"
                        kbd="Esc"
                        small
                        tabIndex={-1}
                        onClick={onClose}
                      />
                    </div>
                    <div className={s.body}>{children}</div>
                    {footer && <div className={s.foot}>{footer}</div>}
                  </>
                )}
              </motion.div>
            </FloatingFocusManager>
          </FloatingOverlay>
        )}
      </AnimatePresence>
    </FloatingPortal>
  );
}

export { s as dialogStyles };
