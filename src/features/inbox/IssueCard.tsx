import { animate, motion, useMotionValue, useTransform } from "motion/react";
import { type CSSProperties, memo, useEffect, useState } from "react";
import type { IssueSummary } from "@/bindings/IssueSummary";
import { repoColor } from "@/lib/color";
import { ago, fullDate, until } from "@/lib/time";
import { AvatarStack, LabelChip, RepoDot, StateIcon } from "@/ui/Bits";
import { Checkbox } from "@/ui/Controls";
import { Icon } from "@/ui/icons";
import s from "./IssueCard.module.css";

export interface CardHandlers {
  onOpen: (issue: IssueSummary) => void;
  onToggleCheck: (issue: IssueSummary) => void;
  onSweep: (issue: IssueSummary) => void;
  onSnooze: (issue: IssueSummary) => void;
  onContext: (issue: IssueSummary, point: { x: number; y: number }) => void;
}

const THRESHOLD = 110;

export const IssueCard = memo(function IssueCard({
  issue,
  focused,
  selected,
  checked,
  bulk,
  leaving,
  handlers,
  index,
  fresh,
  timeField = "updated",
}: {
  issue: IssueSummary;
  focused: boolean;
  selected: boolean;
  checked: boolean;
  bulk: boolean;
  leaving: boolean;
  handlers: CardHandlers;
  index: number;
  fresh: boolean;
  timeField?: "updated" | "created" | "closed";
}) {
  const x = useMotionValue(0);
  const sweepOpacity = useTransform(x, [0, 40, THRESHOLD], [0, 0.6, 1]);
  const snoozeOpacity = useTransform(x, [-THRESHOLD, -40, 0], [1, 0.6, 0]);
  const underBg = useTransform(x, (v) => (v >= 0 ? "var(--accent)" : "var(--warn)"));
  const iconScale = useTransform(
    x,
    [-THRESHOLD, -THRESHOLD * 0.6, 0, THRESHOLD * 0.6, THRESHOLD],
    [1.15, 0.9, 0.6, 0.9, 1.15],
  );
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    if (leaving) animate(x, 520, { type: "spring", stiffness: 260, damping: 32 });
  }, [leaving, x]);
  const unread = issue.unread === "new" || issue.unread === "comments";
  const closed = issue.state === "CLOSED";
  const reason =
    issue.stateReason === "NOT_PLANNED"
      ? "not planned"
      : issue.stateReason === "DUPLICATE"
        ? "duplicate"
        : closed
          ? "completed"
          : null;
  const showClosed =
    closed && issue.closedAt && (timeField === "closed" || timeField === "updated");
  const timeValue = showClosed
    ? (issue.closedAt as string)
    : timeField === "created"
      ? issue.createdAt
      : issue.updatedAt;
  const timePrefix = showClosed ? "closed " : timeField === "created" ? "opened " : "";
  const timeLabel = showClosed ? "Closed" : timeField === "created" ? "Opened" : "Updated";
  const hue = repoColor(issue.repoFullName);
  const labels = issue.labels.slice(0, 3);
  return (
    <motion.div
      className={s.wrap}
      data-bulk={bulk}
      initial={fresh ? { opacity: 0, y: -14, filter: "blur(6px)" } : false}
      animate={
        leaving
          ? { opacity: 0, height: 0, transition: { delay: 0.12, duration: 0.24 } }
          : { opacity: 1, y: 0, filter: "blur(0px)" }
      }
      transition={{
        type: "spring",
        stiffness: 340,
        damping: 30,
        delay: fresh ? Math.min(index, 12) * 0.035 : 0,
      }}
    >
      {dragging && (
        <motion.div className={s.under} style={{ background: underBg }}>
          <motion.span className={s.underSweep} style={{ opacity: sweepOpacity }}>
            <motion.span style={{ scale: iconScale, display: "grid" }}>
              <Icon name="sweep" size={18} stroke={2} />
            </motion.span>
            Sweep
          </motion.span>
          <motion.span className={s.underSnooze} style={{ opacity: snoozeOpacity }}>
            Snooze
            <motion.span style={{ scale: iconScale, display: "grid" }}>
              <Icon name="clock" size={18} stroke={2} />
            </motion.span>
          </motion.span>
        </motion.div>
      )}
      <motion.div
        role="option"
        aria-selected={selected}
        tabIndex={-1}
        className={s.card}
        data-unread={unread}
        data-closed={closed}
        data-focused={focused}
        data-selected={selected}
        data-checked={checked}
        data-dragging={dragging}
        style={{ x, "--hue": hue } as unknown as CSSProperties}
        drag="x"
        dragDirectionLock
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.55}
        dragSnapToOrigin
        onDragStart={() => setDragging(true)}
        onDragEnd={(_, info) => {
          setDragging(false);
          if (info.offset.x > THRESHOLD) handlers.onSweep(issue);
          else if (info.offset.x < -THRESHOLD) handlers.onSnooze(issue);
        }}
        onClick={(e) => {
          if (e.shiftKey || e.metaKey || e.ctrlKey) handlers.onToggleCheck(issue);
          else handlers.onOpen(issue);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          handlers.onContext(issue, { x: e.clientX, y: e.clientY });
        }}
      >
        <span className={s.stripe} />
        <div className={s.gutter}>
          <StateIcon state={issue.state} reason={issue.stateReason} size={17} />
          <span className={s.checkSlot}>
            <Checkbox
              on={checked}
              onChange={() => handlers.onToggleCheck(issue)}
              label={`Select ${issue.title}`}
            />
          </span>
        </div>
        <div className={s.main}>
          <div className={s.top}>
            <RepoDot fullName={issue.repoFullName} size={7} />
            <span className={s.repo}>
              {issue.repoOwner}/<b>{issue.repoName}</b>
            </span>
            <span className={s.number}>#{issue.number}</span>
            <span className={s.time} title={`${timeLabel} ${fullDate(timeValue)}`}>
              {timePrefix}
              {ago(timeValue)}
            </span>
          </div>
          <div className={s.titleRow}>
            <span className={s.title}>{issue.title}</span>
            {unread ? (
              <span className={s.unreadDot} />
            ) : issue.unread === "updated" ? (
              <span className={s.updatedDot} title="Updated since you last looked" />
            ) : null}
          </div>
          {issue.snippet && <div className={s.snippet}>{issue.snippet}</div>}
          <div className={s.meta}>
            <div className={s.labels}>
              {labels.map((l) => (
                <LabelChip key={l.id || l.name} label={l} />
              ))}
              {issue.labels.length > labels.length && (
                <span className={s.moreLabels}>+{issue.labels.length - labels.length}</span>
              )}
            </div>
            <div className={s.stats}>
              {issue.snoozedUntil && (
                <span className={s.snoozed} title={`Snoozed until ${fullDate(issue.snoozedUntil)}`}>
                  <Icon name="clock" size={13} />
                  {until(issue.snoozedUntil)}
                </span>
              )}
              {closed && reason && (
                <span className={s.reason} data-reason={issue.stateReason ?? "COMPLETED"}>
                  {reason}
                </span>
              )}
              {issue.needsReply && issue.state === "OPEN" && (
                <span className={s.needsReply} title="Waiting for your reply">
                  <Icon name="reply" size={13} />
                </span>
              )}
              {issue.commentCount > 0 && (
                <span className={s.stat}>
                  <Icon name="comment" size={13} />
                  {issue.commentCount}
                  {issue.newComments > 0 && <span className={s.delta}>+{issue.newComments}</span>}
                </span>
              )}
              <AvatarStack people={issue.assignees} size={19} />
            </div>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
});

export function GroupHeader({
  label,
  count,
  color,
}: {
  label: string;
  count: number;
  color?: string | null;
}) {
  return (
    <div className={s.group}>
      {color ? (
        <span style={{ width: 8, height: 8, borderRadius: 3, background: `#${color}` }} />
      ) : (
        <RepoDot fullName={label} size={7} />
      )}
      <span>{label}</span>
      <span className={s.groupCount}>{count}</span>
    </div>
  );
}
