import { useRef } from "react";
import { cn } from "./cx";

export function Splitter({
  onResize,
  onDone,
  className,
  label = "Resize",
}: {
  onResize: (dx: number) => void;
  onDone?: () => void;
  className?: string;
  label?: string;
}) {
  const start = useRef(0);
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-valuenow={50}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") onResize(-24);
        if (e.key === "ArrowRight") onResize(24);
      }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = e.clientX;
        document.body.style.cursor = "col-resize";
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const dx = e.clientX - start.current;
        start.current = e.clientX;
        if (dx) onResize(dx);
      }}
      onPointerUp={(e) => {
        e.currentTarget.releasePointerCapture(e.pointerId);
        document.body.style.cursor = "";
        onDone?.();
      }}
      className={cn(
        "group/split relative z-[5] w-px shrink-0 cursor-col-resize bg-line-1 outline-none",
        className,
      )}
    >
      <span className="absolute inset-y-0 -left-1.5 -right-1.5" />
      <span className="absolute inset-y-0 left-0 w-px bg-transparent transition-colors duration-150 group-hover/split:bg-signal-line group-focus-visible/split:bg-signal group-active/split:bg-signal" />
    </div>
  );
}
