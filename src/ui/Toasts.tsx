import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { type Toast, useToasts } from "@/stores/ui";
import { Button } from "./Button";
import { Icon } from "./icons";
import s from "./Toasts.module.css";

function ToastCard({ toast }: { toast: Toast }) {
  const dismiss = useToasts((st) => st.dismiss);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return;
    const t = setTimeout(() => dismiss(toast.id), toast.duration);
    return () => clearTimeout(t);
  }, [paused, toast, dismiss]);
  const glyph =
    toast.tone === "danger"
      ? "warning"
      : toast.tone === "success"
        ? "check"
        : toast.tone === "accent"
          ? "sweep"
          : "info";
  return (
    <motion.div
      layout
      className={s.toast}
      data-tone={toast.tone}
      initial={{ opacity: 0, x: -40, scale: 0.94 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      exit={{ opacity: 0, x: -60, scale: 0.96, transition: { duration: 0.18 } }}
      transition={{ type: "spring", stiffness: 420, damping: 32 }}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      drag="x"
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={{ left: 0.6, right: 0 }}
      onDragEnd={(_, info) => {
        if (info.offset.x < -90) dismiss(toast.id);
      }}
    >
      <span className={s.glyph}>
        <Icon name={glyph} size={15} stroke={1.9} />
      </span>
      <div className={s.text}>
        <div className={s.title}>{toast.title}</div>
        {toast.body && <div className={s.body}>{toast.body}</div>}
      </div>
      {toast.action && (
        <Button
          size="sm"
          variant="ghost"
          className={s.action}
          onClick={() => {
            toast.action?.run();
            dismiss(toast.id);
          }}
        >
          {toast.action.label}
        </Button>
      )}
      <motion.span
        className={s.timer}
        initial={{ scaleX: 1 }}
        animate={{ scaleX: paused ? undefined : 0 }}
        transition={{ duration: toast.duration / 1000, ease: "linear" }}
      />
    </motion.div>
  );
}

export function Toasts() {
  const toasts = useToasts((s) => s.toasts);
  return (
    <div className={s.stack}>
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <ToastCard key={t.id} toast={t} />
        ))}
      </AnimatePresence>
    </div>
  );
}
