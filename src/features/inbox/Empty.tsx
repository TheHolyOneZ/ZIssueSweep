import { motion } from "motion/react";
import type { ReactNode } from "react";
import { Icon, type IconName } from "@/ui/icons";
import s from "./Empty.module.css";

export function SweptClean({ children }: { children?: ReactNode }) {
  return (
    <div className={s.empty}>
      <motion.div
        className={s.inner}
        initial={{ opacity: 0, scale: 0.94 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ type: "spring", stiffness: 220, damping: 22 }}
      >
        <div className={s.radar}>
          {[1, 0.72, 0.44].map((f) => (
            <span
              key={f}
              className={s.ring}
              style={{ width: `${f * 100}%`, height: `${f * 100}%` }}
            />
          ))}
          <motion.span
            className={s.sweepCone}
            animate={{ rotate: 360 }}
            transition={{ duration: 4, ease: "linear", repeat: Number.POSITIVE_INFINITY }}
          />
          {[0, 1.3, 2.6].map((d) => (
            <motion.span
              key={d}
              className={s.pulse}
              initial={{ scale: 0.3, opacity: 0.8 }}
              animate={{ scale: 1.15, opacity: 0 }}
              transition={{
                duration: 3.9,
                delay: d,
                repeat: Number.POSITIVE_INFINITY,
                ease: "easeOut",
              }}
            />
          ))}
          {[
            [22, 30],
            [140, 52],
            [110, 150],
          ].map(([x, y], i) => (
            <motion.span
              key={i}
              className={s.blip}
              style={{ left: x, top: y }}
              animate={{ opacity: [0, 1, 0] }}
              transition={{ duration: 4, delay: i * 1.3 + 0.6, repeat: Number.POSITIVE_INFINITY }}
            />
          ))}
          <motion.span
            className={s.core}
            initial={{ rotate: -20, scale: 0.6 }}
            animate={{ rotate: 0, scale: 1 }}
            transition={{ type: "spring", stiffness: 300, damping: 14, delay: 0.1 }}
          >
            <Icon name="check" size={28} stroke={2.6} />
          </motion.span>
        </div>
        <h3 className={s.title}>Swept clean.</h3>
        <p className={s.body}>
          Nothing new across your repositories. The next sweep runs automatically, so new issues and
          replies will land here.
        </p>
        {children}
      </motion.div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  children,
}: {
  icon: IconName;
  title: string;
  body: string;
  children?: ReactNode;
}) {
  return (
    <div className={s.empty}>
      <motion.div
        className={s.inner}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
      >
        <span className={s.plainIcon}>
          <Icon name={icon} size={28} />
        </span>
        <h3 className={s.title} style={{ fontSize: 21 }}>
          {title}
        </h3>
        <p className={s.body}>{body}</p>
        <div className={s.actions}>{children}</div>
      </motion.div>
    </div>
  );
}
