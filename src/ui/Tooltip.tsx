import {
  autoUpdate,
  FloatingPortal,
  flip,
  offset,
  type Placement,
  shift,
  useFloating,
} from "@floating-ui/react";
import {
  cloneElement,
  type FocusEvent,
  isValidElement,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Kbd } from "./Kbd";

interface Props {
  label: ReactNode;
  keys?: string;
  placement?: Placement;
  children: ReactElement;
  disabled?: boolean;
}

type Handler<E> = ((e: E) => void) | undefined;

export function Tooltip({ label, keys, placement = "bottom", children, disabled }: Props) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const id = useId();
  useEffect(() => () => window.clearTimeout(timer.current), []);
  if (!isValidElement(children)) return children;
  const child = children as ReactElement<Record<string, unknown>>;
  const props = child.props;
  const show = (el: HTMLElement, delay: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setAnchor(el), delay);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    setAnchor(null);
  };
  const open = !!anchor && !disabled;
  return (
    <>
      {cloneElement(child, {
        onPointerEnter: (e: PointerEvent<HTMLElement>) => {
          (props.onPointerEnter as Handler<typeof e>)?.(e);
          if (e.pointerType !== "touch") show(e.currentTarget, 420);
        },
        onPointerLeave: (e: PointerEvent<HTMLElement>) => {
          (props.onPointerLeave as Handler<typeof e>)?.(e);
          hide();
        },
        onPointerDown: (e: PointerEvent<HTMLElement>) => {
          (props.onPointerDown as Handler<typeof e>)?.(e);
          hide();
        },
        onFocus: (e: FocusEvent<HTMLElement>) => {
          (props.onFocus as Handler<typeof e>)?.(e);
          if (e.currentTarget.matches(":focus-visible")) show(e.currentTarget, 0);
        },
        onBlur: (e: FocusEvent<HTMLElement>) => {
          (props.onBlur as Handler<typeof e>)?.(e);
          hide();
        },
        onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
          (props.onKeyDown as Handler<typeof e>)?.(e);
          if (e.key === "Escape" && anchor) hide();
        },
        "aria-describedby": open ? id : props["aria-describedby"],
      })}
      {open && <Bubble anchor={anchor} id={id} placement={placement} label={label} keys={keys} />}
    </>
  );
}

function Bubble({
  anchor,
  id,
  placement,
  label,
  keys,
}: {
  anchor: HTMLElement;
  id: string;
  placement: Placement;
  label: ReactNode;
  keys?: string;
}) {
  const { refs, floatingStyles } = useFloating({
    placement,
    elements: { reference: anchor },
    whileElementsMounted: autoUpdate,
    middleware: [offset(7), flip(), shift({ padding: 8 })],
  });
  return (
    <FloatingPortal>
      <div
        ref={refs.setFloating}
        id={id}
        role="tooltip"
        style={floatingStyles}
        className="chrome pointer-events-none z-[90] flex items-center gap-2 rounded-sm bg-raised px-2 py-1 text-xs font-[550] text-text-1 shadow-float [font-stretch:94%]"
      >
        {label}
        {keys && <Kbd keys={keys} />}
      </div>
    </FloatingPortal>
  );
}
