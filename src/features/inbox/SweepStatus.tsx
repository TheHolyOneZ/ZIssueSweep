import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { useSweepNow } from "@/lib/queries";
import { useSweep } from "@/stores/ui";
import { Button, IconButton } from "@/ui/Button";
import { Icon } from "@/ui/icons";
import s from "./SweepStatus.module.css";

function elapsed(startedAt: number | null, now: number): string {
  if (!startedAt) return "";
  const secs = Math.max(0, Math.floor((now - startedAt) / 1000));
  return secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m ${secs % 60}s`;
}

function useTick(active: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

function Progress({ fraction, className }: { fraction: number | null; className?: string }) {
  return (
    <div className={className}>
      {fraction === null ? (
        <motion.div
          className={s.indeterminate}
          animate={{ left: ["-30%", "100%"] }}
          transition={{ duration: 1.3, ease: "easeInOut", repeat: Number.POSITIVE_INFINITY }}
        />
      ) : (
        <motion.div
          className={s.fill}
          initial={false}
          animate={{ width: `${Math.max(2, fraction * 100)}%` }}
          transition={{ type: "spring", stiffness: 90, damping: 22 }}
        />
      )}
    </div>
  );
}

function summary(newIssues: number, newComments: number): string {
  const parts: string[] = [];
  if (newIssues) parts.push(`${newIssues} new issue${newIssues === 1 ? "" : "s"}`);
  if (newComments) parts.push(`${newComments} new repl${newComments === 1 ? "y" : "ies"}`);
  return parts.length ? parts.join(" · ") : "Nothing new";
}

export function SweepStatus() {
  const sweep = useSweep();
  const sweepNow = useSweepNow();
  const now = useTick(sweep.running);
  const [dismissedAt, setDismissedAt] = useState(0);
  const outcome = sweep.outcome;
  const showOutcome =
    !sweep.running &&
    !!outcome &&
    outcome.at > dismissedAt &&
    (!outcome.ok || outcome.errors > 0 || now - outcome.at < 3500);

  useEffect(() => {
    if (!outcome?.ok || outcome.errors > 0) return;
    const t = setTimeout(() => setDismissedAt(outcome.at), 3500);
    return () => clearTimeout(t);
  }, [outcome]);

  const fraction =
    (sweep.phase === "sweep" || sweep.phase === "history") && sweep.total > 0
      ? sweep.done / sweep.total
      : null;
  const visible = sweep.running || showOutcome;

  return (
    <AnimatePresence initial={false}>
      {visible && (
        <motion.div
          className={s.wrap}
          key="sweep-status"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ type: "spring", stiffness: 380, damping: 36 }}
        >
          {sweep.running ? (
            <div className={s.bar}>
              <span className={s.glyph}>
                <Icon name="refresh" size={13} stroke={2} className={s.spin} />
              </span>
              <span className={s.title}>
                {sweep.phase === "discover" || !sweep.total ? (
                  "Finding your repositories…"
                ) : sweep.phase === "history" ? (
                  <>
                    Loading closed history · <b>{sweep.done}</b> of <b>{sweep.total}</b> repos
                  </>
                ) : (
                  <>
                    Sweeping <b>{sweep.done}</b> of <b>{sweep.total}</b> repos
                  </>
                )}
              </span>
              <span className={s.detail}>{sweep.current ?? (sweep.full ? "deep sweep" : "")}</span>
              <span className={s.side}>
                {fraction !== null && <span>{Math.round(fraction * 100)}%</span>}
                <span>{elapsed(sweep.startedAt, now)}</span>
              </span>
              <Progress fraction={fraction} className={s.track} />
            </div>
          ) : outcome?.ok ? (
            <div className={s.bar} data-tone="ok">
              <span className={s.glyph}>
                <Icon name="check" size={13} stroke={2.2} />
              </span>
              <span className={s.title}>Sweep finished</span>
              <span className={s.detail}>
                {summary(outcome.newIssues, outcome.newComments)} · {outcome.repos} repos
                {outcome.historyLoaded
                  ? ` · ${outcome.historyLoaded.toLocaleString()} closed issues loaded`
                  : ""}
                {outcome.errors ? ` · ${outcome.errors} failed: ${outcome.message ?? ""}` : ""}
              </span>
              <span className={s.side}>
                <IconButton
                  small
                  icon="x"
                  label="Dismiss"
                  onClick={() => setDismissedAt(outcome.at)}
                />
              </span>
            </div>
          ) : (
            <div className={s.bar} data-tone="error">
              <span className={s.glyph}>
                <Icon name="warning" size={13} stroke={2} />
              </span>
              <span className={s.title}>Sweep failed</span>
              <span className={s.detail} title={outcome?.message ?? ""}>
                {outcome?.message}
              </span>
              <span className={s.side}>
                <Button
                  size="sm"
                  variant="ghost"
                  icon="refresh"
                  onClick={() => sweepNow.mutate(false)}
                >
                  Retry
                </Button>
                <IconButton
                  small
                  icon="x"
                  label="Dismiss"
                  onClick={() => setDismissedAt(outcome?.at ?? Date.now())}
                />
              </span>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function SweepingState() {
  const sweep = useSweep();
  const fraction =
    (sweep.phase === "sweep" || sweep.phase === "history") && sweep.total > 0
      ? sweep.done / sweep.total
      : null;
  const r = 30;
  const c = 2 * Math.PI * r;
  return (
    <div className={s.state}>
      <motion.div
        className={s.stateInner}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <div className={s.ring}>
          <svg width="72" height="72" viewBox="0 0 72 72" aria-hidden="true">
            <circle cx="36" cy="36" r={r} fill="none" stroke="var(--line-2)" strokeWidth="3" />
            {fraction === null ? (
              <motion.circle
                cx="36"
                cy="36"
                r={r}
                fill="none"
                stroke="var(--accent)"
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray={`${c * 0.22} ${c}`}
                animate={{ rotate: 360 }}
                transition={{ duration: 1.1, ease: "linear", repeat: Number.POSITIVE_INFINITY }}
                style={{ originX: "36px", originY: "36px" }}
              />
            ) : (
              <motion.circle
                cx="36"
                cy="36"
                r={r}
                fill="none"
                stroke="var(--accent)"
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray={c}
                initial={false}
                animate={{ strokeDashoffset: c * (1 - fraction) }}
                transition={{ type: "spring", stiffness: 90, damping: 22 }}
                transform="rotate(-90 36 36)"
              />
            )}
            <text
              x="36"
              y="40"
              textAnchor="middle"
              fontFamily="var(--font-mono)"
              fontSize="13"
              fontWeight="600"
              fill="var(--text-0)"
            >
              {fraction === null ? "…" : `${Math.round(fraction * 100)}%`}
            </text>
          </svg>
        </div>
        <h3 className={s.stateTitle}>
          {fraction === null ? "Finding your repositories" : "Sweeping your repositories"}
        </h3>
        <p className={s.stateBody}>
          Issues show up here as soon as they are found. You can keep working while the sweep runs.
        </p>
        <Progress fraction={fraction} className={s.stateTrack} />
        <div className={s.stateMeta}>
          <span>{sweep.current ?? "contacting GitHub"}</span>
          <span>{sweep.total ? `${sweep.done}/${sweep.total}` : ""}</span>
        </div>
      </motion.div>
    </div>
  );
}
