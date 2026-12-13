import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { undo } from "@/data/act";
import { type Toast, useToasts } from "@/data/toasts";
import { Icon } from "@/icons/Icon";
import { gsap } from "@/motion/gsap";
import { dur, moving } from "@/motion/level";
import { Button } from "./Button";
import { cn } from "./cx";

function ToastRow({ t }: { t: Toast }) {
  const dismiss = useToasts((s) => s.dismiss);
  const el = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState(t.until - Date.now());
  const total = useRef(Math.max(1, t.until - Date.now()));
  const paused = useRef(false);
  useLayoutEffect(() => {
    if (!el.current || !moving()) return;
    gsap.fromTo(
      el.current,
      { y: 16, autoAlpha: 0, scale: 0.98 },
      { y: 0, autoAlpha: 1, scale: 1, duration: dur(0.32), ease: "sweep" },
    );
  }, []);
  useEffect(() => {
    let last = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      if (!paused.current) setLeft((l) => l - (now - last));
      last = now;
    }, 100);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (left > 0) return;
    if (!el.current || !moving()) {
      dismiss(t.id);
      return;
    }
    gsap.to(el.current, {
      y: 8,
      autoAlpha: 0,
      duration: dur(0.18),
      ease: "power2.in",
      onComplete: () => dismiss(t.id),
    });
  }, [left, dismiss, t.id]);
  const icon =
    t.tone === "danger" ? "warning" : t.tone === "success" ? "check" : t.undoToken ? "sweep" : "info";
  return (
    <div
      ref={el}
      role={t.tone === "danger" ? "alert" : "status"}
      onPointerEnter={() => {
        paused.current = true;
      }}
      onPointerLeave={() => {
        paused.current = false;
      }}
      className="chrome pointer-events-auto relative flex w-[380px] max-w-[calc(100vw-32px)] items-center gap-3 overflow-hidden rounded-md bg-raised py-2.5 pr-2 pl-3 shadow-lift ring-1 ring-line-2"
    >
      <Icon
        name={icon}
        size={16}
        className={cn(
          "shrink-0",
          t.tone === "danger" ? "text-danger" : t.tone === "success" ? "text-open" : "text-signal-text",
        )}
      />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-[600] text-text-1">{t.title}</div>
        {t.detail && <div className="line-clamp-3 text-xs text-text-3">{t.detail}</div>}
      </div>
      {t.undoToken && (
        <Button
          size="sm"
          tone="default"
          icon="undo"
          keys="u"
          action="undo"
          onClick={() => void undo(t.undoToken!)}
        >
          Undo
        </Button>
      )}
      {t.action && (
        <Button
          size="sm"
          tone="default"
          onClick={() => {
            t.action!.run();
            dismiss(t.id);
          }}
        >
          {t.action.label}
        </Button>
      )}
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => dismiss(t.id)}
        className="grid size-6 place-items-center rounded-xs text-text-3 hover:bg-hover hover:text-text-1"
      >
        <Icon name="x" size={14} />
      </button>
      <span
        aria-hidden
        className="absolute bottom-0 left-0 h-px bg-signal/70"
        style={{
          width: `${Math.max(0, Math.min(100, (left / total.current) * 100))}%`,
          transition: "width 100ms linear",
        }}
      />
    </div>
  );
}

export function Toasts() {
  const toasts = useToasts((s) => s.toasts);
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-5 left-1/2 z-[85] flex -translate-x-1/2 flex-col items-center gap-2"
    >
      {toasts.map((t) => (
        <ToastRow key={t.id} t={t} />
      ))}
    </div>
  );
}
