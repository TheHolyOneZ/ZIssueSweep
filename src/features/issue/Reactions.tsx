import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import type { ReactionContent } from "@/bindings/ReactionContent";
import type { ReactionGroup } from "@/bindings/ReactionGroup";
import { REACTIONS } from "@/lib/emoji";
import { Icon } from "@/ui/icons";
import { Popover } from "@/ui/Popover";
import { Tooltip } from "@/ui/Tooltip";
import s from "./Reactions.module.css";

function Burst({ id }: { id: number }) {
  return (
    <span className={s.burst} key={id}>
      {Array.from({ length: 9 }, (_, i) => {
        const angle = (i / 9) * Math.PI * 2 + id;
        const dist = 18 + (i % 3) * 6;
        return (
          <motion.span
            key={i}
            className={s.spark}
            initial={{ x: 0, y: 0, scale: 1, opacity: 1 }}
            animate={{
              x: Math.cos(angle) * dist,
              y: Math.sin(angle) * dist,
              scale: 0.2,
              opacity: 0,
            }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            style={{
              background:
                i % 3 === 0 ? "var(--done)" : i % 3 === 1 ? "var(--accent)" : "var(--info)",
            }}
          />
        );
      })}
    </span>
  );
}

function ReactionPill({
  group,
  onToggle,
}: {
  group: ReactionGroup;
  onToggle: (on: boolean) => void;
}) {
  const meta = REACTIONS.find((r) => r.content === group.content);
  const [burst, setBurst] = useState(0);
  return (
    <Tooltip
      label={`${meta?.label ?? ""}${group.viewerHasReacted ? " · click to remove" : ""}`}
      side="top"
    >
      <motion.button
        type="button"
        layout
        className={s.pill}
        data-on={group.viewerHasReacted}
        initial={{ scale: 0.6, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.6, opacity: 0 }}
        whileTap={{ scale: 0.88 }}
        transition={{ type: "spring", stiffness: 600, damping: 26 }}
        onClick={() => {
          if (!group.viewerHasReacted) setBurst((b) => b + 1);
          onToggle(!group.viewerHasReacted);
        }}
      >
        <motion.span
          className={s.emoji}
          key={`${group.count}-${group.viewerHasReacted}`}
          initial={{ scale: group.viewerHasReacted ? 1.5 : 1 }}
          animate={{ scale: 1 }}
          transition={{ type: "spring", stiffness: 500, damping: 12 }}
        >
          {meta?.emoji}
        </motion.span>
        {group.count}
        {burst > 0 && <Burst id={burst} />}
      </motion.button>
    </Tooltip>
  );
}

export function Reactions({
  groups,
  onToggle,
  compact,
}: {
  groups: ReactionGroup[];
  onToggle: (content: ReactionContent, on: boolean) => void;
  compact?: boolean;
}) {
  const shown = groups.filter((g) => g.count > 0);
  return (
    <div className={s.row}>
      <AnimatePresence initial={false}>
        {shown.map((g) => (
          <ReactionPill key={g.content} group={g} onToggle={(on) => onToggle(g.content, on)} />
        ))}
      </AnimatePresence>
      {(!compact || shown.length > 0) && <ReactionPicker groups={groups} onToggle={onToggle} />}
    </div>
  );
}

export function ReactionPicker({
  groups,
  onToggle,
  trigger,
}: {
  groups: ReactionGroup[];
  onToggle: (content: ReactionContent, on: boolean) => void;
  trigger?: React.ReactElement;
}) {
  return (
    <Popover
      placement="top-start"
      trigger={
        trigger ?? (
          <button type="button" className={s.add} aria-label="Add reaction">
            <Icon name="smile" size={15} />
          </button>
        )
      }
    >
      {(close) => (
        <div className={s.picker}>
          {REACTIONS.map((r, i) => {
            const on = groups.find((g) => g.content === r.content)?.viewerHasReacted ?? false;
            return (
              <motion.button
                key={r.content}
                type="button"
                className={s.pick}
                data-on={on}
                title={r.label}
                initial={{ opacity: 0, y: 8, scale: 0.6 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ type: "spring", stiffness: 600, damping: 22, delay: i * 0.025 }}
                whileHover={{ scale: 1.25, y: -3 }}
                whileTap={{ scale: 0.9 }}
                onClick={() => {
                  onToggle(r.content, !on);
                  close();
                }}
              >
                <span className={s.emoji} style={{ fontSize: 20 }}>
                  {r.emoji}
                </span>
              </motion.button>
            );
          })}
        </div>
      )}
    </Popover>
  );
}
