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
  useListNavigation,
  useRole,
  useTypeahead,
} from "@floating-ui/react";
import { AnimatePresence, motion } from "motion/react";
import {
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { Kbd } from "./Bits";
import { Icon, type IconName } from "./icons";
import s from "./Popover.module.css";

const panelMotion = {
  initial: { opacity: 0, scale: 0.95, y: -6, filter: "blur(6px)" },
  animate: { opacity: 1, scale: 1, y: 0, filter: "blur(0px)" },
  exit: { opacity: 0, scale: 0.97, y: -4, filter: "blur(3px)", transition: { duration: 0.12 } },
  transition: { type: "spring" as const, stiffness: 520, damping: 34 },
};

function origin(placement: Placement) {
  const [side, align] = placement.split("-");
  const y = side === "top" ? "bottom" : side === "bottom" ? "top" : "center";
  const x =
    side === "left"
      ? "right"
      : side === "right"
        ? "left"
        : align === "end"
          ? "right"
          : align === "start"
            ? "left"
            : "center";
  return `${y} ${x}`;
}

export function Popover({
  trigger,
  children,
  placement = "bottom-start",
  open: controlled,
  onOpenChange,
  width,
  initialFocus,
}: {
  trigger: ReactElement;
  children: ReactNode | ((close: () => void) => ReactNode);
  placement?: Placement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  width?: number;
  initialFocus?: number;
}) {
  const [inner, setInner] = useState(false);
  const open = controlled ?? inner;
  const setOpen = (v: boolean) => {
    setInner(v);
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
    middleware: [
      offset(8),
      flip({ padding: 12 }),
      shift({ padding: 12 }),
      size({
        padding: 12,
        apply: ({ availableHeight, elements }) =>
          elements.floating.style.setProperty("--avail-h", `${availableHeight}px`),
      }),
    ],
    whileElementsMounted: autoUpdate,
  });
  const click = useClick(context);
  const dismiss = useDismiss(context);
  const role = useRole(context, { role: "dialog" });
  const { getReferenceProps, getFloatingProps } = useInteractions([click, dismiss, role]);
  if (!isValidElement(trigger)) return null;
  return (
    <>
      {cloneElement(trigger as ReactElement<Record<string, unknown>>, {
        ref: refs.setReference,
        ...getReferenceProps((trigger.props ?? {}) as Record<string, unknown>),
      })}
      <FloatingPortal>
        <AnimatePresence>
          {open && (
            <FloatingFocusManager
              context={context}
              modal={false}
              initialFocus={initialFocus ?? 0}
              returnFocus
            >
              <div
                ref={refs.setFloating}
                style={{ ...floatingStyles, zIndex: 900 }}
                {...getFloatingProps()}
              >
                <motion.div
                  className={s.panel}
                  style={{ width, transformOrigin: origin(actual) }}
                  {...panelMotion}
                >
                  {typeof children === "function" ? children(() => setOpen(false)) : children}
                </motion.div>
              </div>
            </FloatingFocusManager>
          )}
        </AnimatePresence>
      </FloatingPortal>
    </>
  );
}

export interface MenuItem {
  key: string;
  label: string;
  icon?: IconName;
  hint?: string;
  kbd?: string;
  danger?: boolean;
  checked?: boolean;
  disabled?: boolean;
  section?: string;
  divider?: boolean;
  onSelect?: () => void;
}

function MenuList({
  items,
  activeIndex,
  listRef,
  getItemProps,
  close,
  layoutKey,
}: {
  items: MenuItem[];
  activeIndex: number | null;
  listRef: React.MutableRefObject<(HTMLElement | null)[]>;
  getItemProps: (p?: Record<string, unknown>) => Record<string, unknown>;
  close: () => void;
  layoutKey: string;
}) {
  let index = -1;
  return (
    <div className={s.menu} role="menu">
      {items.map((item) => {
        if (item.divider) return <div key={item.key} className={s.divider} />;
        if (item.section && !item.onSelect)
          return (
            <div key={item.key} className={s.section}>
              {item.section}
            </div>
          );
        index++;
        const i = index;
        const active = activeIndex === i;
        return (
          <button
            key={item.key}
            type="button"
            role="menuitem"
            tabIndex={active ? 0 : -1}
            ref={(node) => {
              listRef.current[i] = node;
            }}
            className={s.item}
            data-active={active}
            data-danger={item.danger}
            aria-disabled={item.disabled}
            {...getItemProps({
              onClick: () => {
                if (item.disabled) return;
                item.onSelect?.();
                close();
              },
            })}
          >
            {active && (
              <motion.span
                layoutId={`menu-hl-${layoutKey}`}
                className={s.itemHighlight}
                transition={{ type: "spring", stiffness: 700, damping: 45 }}
              />
            )}
            {item.icon && (
              <span className={s.itemIcon}>
                <Icon name={item.icon} size={16} />
              </span>
            )}
            <span className={s.itemLabel}>{item.label}</span>
            {item.hint && <span className={s.itemHint}>{item.hint}</span>}
            {item.kbd && <Kbd size="sm">{item.kbd}</Kbd>}
            {item.checked && <Icon name="check" size={15} className={s.check} stroke={2} />}
          </button>
        );
      })}
    </div>
  );
}

let menuSeq = 0;

export function Menu({
  trigger,
  items,
  placement = "bottom-start",
  width,
  onOpenChange,
}: {
  trigger: ReactElement;
  items: MenuItem[];
  placement?: Placement;
  width?: number;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpenState] = useState(false);
  const setOpen = (v: boolean) => {
    setOpenState(v);
    onOpenChange?.(v);
  };
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const listRef = useRef<(HTMLElement | null)[]>([]);
  const labelsRef = useRef<(string | null)[]>([]);
  const [layoutKey] = useState(() => `m${++menuSeq}`);
  const selectable = items.filter((i) => !i.divider && !(i.section && !i.onSelect));
  labelsRef.current = selectable.map((i) => i.label);
  const {
    refs,
    floatingStyles,
    context,
    placement: actual,
  } = useFloating({
    open,
    onOpenChange: setOpen,
    placement,
    middleware: [offset(6), flip({ padding: 12 }), shift({ padding: 12 })],
    whileElementsMounted: autoUpdate,
  });
  const interactions = useInteractions([
    useClick(context),
    useDismiss(context),
    useRole(context, { role: "menu" }),
    useListNavigation(context, { listRef, activeIndex, onNavigate: setActiveIndex, loop: true }),
    useTypeahead(context, {
      listRef: labelsRef,
      activeIndex,
      onMatch: (i) => open && setActiveIndex(i),
    }),
  ]);
  if (!isValidElement(trigger)) return null;
  return (
    <>
      {cloneElement(trigger as ReactElement<Record<string, unknown>>, {
        ref: refs.setReference,
        ...interactions.getReferenceProps((trigger.props ?? {}) as Record<string, unknown>),
      })}
      <FloatingPortal>
        <AnimatePresence>
          {open && (
            <FloatingFocusManager context={context} modal={false} initialFocus={-1}>
              <div
                ref={refs.setFloating}
                style={{ ...floatingStyles, zIndex: 950 }}
                {...interactions.getFloatingProps()}
              >
                <motion.div
                  className={s.panel}
                  style={{ width, transformOrigin: origin(actual) }}
                  {...panelMotion}
                >
                  <MenuList
                    items={items}
                    activeIndex={activeIndex}
                    listRef={listRef}
                    getItemProps={interactions.getItemProps}
                    close={() => setOpen(false)}
                    layoutKey={layoutKey}
                  />
                </motion.div>
              </div>
            </FloatingFocusManager>
          )}
        </AnimatePresence>
      </FloatingPortal>
    </>
  );
}

export function ContextMenu({
  items,
  point,
  onClose,
}: {
  items: MenuItem[];
  point: { x: number; y: number } | null;
  onClose: () => void;
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const listRef = useRef<(HTMLElement | null)[]>([]);
  const [layoutKey] = useState(() => `c${++menuSeq}`);
  const open = !!point;
  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange: (v) => {
      if (!v) onClose();
    },
    placement: "right-start",
    middleware: [
      offset({ mainAxis: 4, alignmentAxis: 2 }),
      flip({ padding: 12 }),
      shift({ padding: 12 }),
    ],
    whileElementsMounted: autoUpdate,
  });
  useEffect(() => {
    if (point) {
      refs.setPositionReference({
        getBoundingClientRect: () => ({
          x: point.x,
          y: point.y,
          width: 0,
          height: 0,
          top: point.y,
          left: point.x,
          right: point.x,
          bottom: point.y,
        }),
      });
      setActiveIndex(null);
    }
  }, [point, refs]);
  const interactions = useInteractions([
    useDismiss(context),
    useRole(context, { role: "menu" }),
    useListNavigation(context, { listRef, activeIndex, onNavigate: setActiveIndex, loop: true }),
  ]);
  return (
    <FloatingPortal>
      <AnimatePresence>
        {open && (
          <FloatingFocusManager context={context} modal={false} initialFocus={refs.floating}>
            <div
              ref={refs.setFloating}
              style={{ ...floatingStyles, zIndex: 950 }}
              {...interactions.getFloatingProps()}
            >
              <motion.div
                className={s.panel}
                style={{ width: 290, transformOrigin: "top left" }}
                {...panelMotion}
              >
                <MenuList
                  items={items}
                  activeIndex={activeIndex}
                  listRef={listRef}
                  getItemProps={interactions.getItemProps}
                  close={onClose}
                  layoutKey={layoutKey}
                />
              </motion.div>
            </div>
          </FloatingFocusManager>
        )}
      </AnimatePresence>
    </FloatingPortal>
  );
}

export { s as popoverStyles };
