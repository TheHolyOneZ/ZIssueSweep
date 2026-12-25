import { memo, useRef } from "react";
import { useLook } from "@/app/look";
import type { ItemSummary } from "@/bindings";
import { PlanChip } from "@/features/plan/PlanChip";
import { Icon } from "@/icons/Icon";
import { hueVars } from "@/lib/color";
import { ago, fullDate } from "@/lib/time";
import { gsap } from "@/motion/gsap";
import { dur, moving } from "@/motion/level";
import { AvatarStack } from "@/ui/Avatar";
import { Checkbox } from "@/ui/Controls";
import { cn } from "@/ui/cx";
import { LabelRow } from "@/ui/LabelChip";
import { StateIcon } from "@/ui/State";

export const ROW_H = { cozy: 84, compact: 40 } as const;

interface Props {
  item: ItemSummary;
  density: "cozy" | "compact";
  focused: boolean;
  open: boolean;
  selected: boolean;
  selecting: boolean;
  fresh: boolean;
  onPick: (id: number, e: React.MouseEvent) => void;
  onToggle: (id: number) => void;
  onSwipe: (id: number, dir: "right" | "left") => void;
  hideRepo?: boolean;
}

function Checks({ item }: { item: ItemSummary }) {
  const pr = item.pr;
  if (!pr) return null;
  return (
    <span className="flex items-center gap-1.5">
      {pr.draft && <span className="text-xs font-[550] text-text-3">Draft</span>}
      {pr.reviewDecision === "approved" && (
        <Icon name="approve" size={14} className="text-open" aria-label="Approved" />
      )}
      {pr.reviewDecision === "changesRequested" && (
        <Icon name="changes" size={14} className="text-danger" aria-label="Changes requested" />
      )}
      {pr.checks === "success" && (
        <Icon name="check" size={14} className="text-open" aria-label="Checks passing" />
      )}
      {pr.checks === "failure" && (
        <Icon name="x" size={14} className="text-danger" aria-label="Checks failing" />
      )}
      {pr.checks === "pending" && (
        <span
          role="img"
          aria-label="Checks running"
          className="size-2 animate-pulse rounded-full bg-pending"
        />
      )}
    </span>
  );
}

function Signals({ item }: { item: ItemSummary }) {
  return (
    <span className="flex shrink-0 items-center gap-2.5 text-xs text-text-3">
      {item.needsReply && (
        <span
          className="flex items-center gap-1 font-[600] text-signal-text"
          title="Someone is waiting on a reply"
        >
          <Icon name="reply" size={13} />
          <span className="hidden @[400px]:inline">Your turn</span>
        </span>
      )}
      {item.mentioned && (
        <Icon name="at" size={13} className="text-signal-text" aria-label="You were mentioned" />
      )}
      {item.plan && <PlanChip plan={item.plan} />}
      {item.snoozedUntil != null && !item.plan?.hide && <Icon name="snooze" size={13} aria-label="Snoozed" />}
      <Checks item={item} />
      {item.commentCount > 0 && (
        <span className="num flex items-center gap-1">
          <Icon name="comment" size={13} />
          {item.commentCount}
          {item.newComments > 0 && <span className="font-[650] text-signal-text">+{item.newComments}</span>}
        </span>
      )}
    </span>
  );
}

export const Row = memo(function Row({
  item,
  density,
  focused,
  open,
  selected,
  selecting,
  fresh,
  onPick,
  onToggle,
  onSwipe,
  hideRepo,
}: Props) {
  const showOwner = useLook((l) => l.owner);
  const inner = useRef<HTMLDivElement>(null);
  const under = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; dx: number; active: boolean; id: number } | null>(null);
  const unread = item.unread !== "none";
  const [owner, repo] = item.repoFullName.split("/");
  const ref = hideRepo ? "" : showOwner ? `${owner}/${repo} ` : `${repo} `;
  const compact = density === "compact";

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.pointerType === "mouse" && (e.target as HTMLElement).closest("button"))) return;
    drag.current = { x: e.clientX, y: e.clientY, dx: 0, active: false, id: e.pointerId };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !inner.current) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.active) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
      d.active = true;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    d.dx = dx;
    const w = inner.current.offsetWidth;
    const resist = Math.sign(dx) * Math.min(Math.abs(dx), w * 0.6);
    gsap.set(inner.current, { x: resist });
    if (under.current) {
      const p = Math.min(1, Math.abs(dx) / (w * 0.28));
      under.current.dataset.dir = dx > 0 ? "right" : "left";
      under.current.style.setProperty("--p", String(p));
      under.current.dataset.armed = p >= 1 ? "1" : "0";
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.active || !inner.current) return;
    e.preventDefault();
    const w = inner.current.offsetWidth;
    const fire = Math.abs(d.dx) >= w * 0.28;
    if (fire) {
      const dir = d.dx > 0 ? "right" : "left";
      gsap.to(inner.current, {
        x: dir === "right" ? w : -w,
        duration: dur(0.18),
        ease: "power2.in",
        onComplete: () => {
          onSwipe(item.id, dir);
          if (inner.current) gsap.set(inner.current, { x: 0, delay: 0.5 });
        },
      });
    } else {
      gsap.to(inner.current, { x: 0, duration: moving() ? 0.5 : 0, ease: "elastic.out(1, 0.6)" });
    }
    if (under.current) under.current.style.setProperty("--p", "0");
  };

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: rows are driven by the list's J/K/Enter hotkeys, not by per-row key handlers
    <div
      role="option"
      tabIndex={-1}
      aria-selected={open}
      aria-label={`${item.repoFullName} #${item.number}: ${item.title}`}
      data-row-id={item.id}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClick={(e) => {
        if (Math.abs(drag.current?.dx ?? 0) > 6) return;
        onPick(item.id, e);
      }}
      className="group/row @container relative h-full overflow-hidden rounded-md"
      style={hueVars(item.repoHue)}
    >
      <div
        ref={under}
        aria-hidden
        className="absolute inset-0 flex items-center justify-between rounded-md px-5 opacity-[calc(var(--p,0)*1.4)] data-[dir=left]:bg-[color-mix(in_oklab,var(--done)_18%,transparent)] data-[dir=right]:bg-signal-soft"
      >
        <span className="flex items-center gap-2 text-sm font-[650] text-signal-text [scale:calc(0.85+var(--p,0)*0.15)]">
          <Icon name="sweep" size={18} />
          Sweep
        </span>
        <span className="flex items-center gap-2 text-sm font-[650] text-done [scale:calc(0.85+var(--p,0)*0.15)]">
          Snooze
          <Icon name="snooze" size={18} />
        </span>
      </div>
      <div
        ref={inner}
        className={cn(
          "relative flex h-full gap-2.5 rounded-md pr-3 pl-2.5 transition-colors duration-150",
          compact ? "items-center" : "items-start pt-2.5",
          selected
            ? "bg-[color-mix(in_oklab,var(--text-1)_14%,var(--panel))]"
            : open
              ? "bg-raised"
              : focused
                ? "bg-hover"
                : "group-hover/row:bg-hover",
        )}
      >
        <span
          data-scan
          aria-hidden
          className="pointer-events-none absolute inset-y-0 w-px bg-signal opacity-0 shadow-[0_0_10px_2px_var(--signal-soft)]"
        />
        <span className="relative grid h-5 w-4 shrink-0 place-items-center">
          {selecting || selected ? (
            <Checkbox checked={selected} onChange={() => onToggle(item.id)} label="Select" />
          ) : (
            <>
              {unread && (
                <span
                  role="img"
                  data-lit=""
                  className={cn(
                    "lamp group-hover/row:opacity-0",
                    fresh && "[animation:zis-strike_900ms_ease-out_1]",
                  )}
                  aria-label="Unread"
                />
              )}
              <span className="absolute inset-0 grid place-items-center opacity-0 group-hover/row:opacity-100">
                <Checkbox checked={false} onChange={() => onToggle(item.id)} label="Select" />
              </span>
            </>
          )}
        </span>
        {compact ? (
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <StateIcon item={item} size={15} quiet />
            <span
              className={cn(
                "-ml-1 min-w-0 flex-1 truncate text-sm",
                unread ? "font-[620] text-text-1" : "text-text-2",
              )}
            >
              {item.title}
            </span>
            <span className="hidden @[520px]:flex">
              <LabelRow labels={item.labels} max={1} />
            </span>
            <Signals item={item} />
            <span className="ref shrink-0 truncate text-text-3">
              {!hideRepo && `${repo} `}#{item.number}
            </span>
            <span
              className="num w-8 shrink-0 text-right text-xs text-text-3"
              title={fullDate(item.updatedAt)}
            >
              {ago(item.updatedAt)}
            </span>
          </div>
        ) : (
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex h-5 items-baseline gap-3">
              <span
                className={cn(
                  "min-w-0 flex-1 truncate text-[14.5px] leading-5",
                  unread ? "font-[640] text-text-1" : "font-[480] text-text-2",
                  open && "text-text-1",
                )}
              >
                {item.title}
              </span>
              <span className="num shrink-0 text-xs text-text-3" title={fullDate(item.updatedAt)}>
                {ago(item.updatedAt)}
              </span>
            </div>
            <div className="h-5 truncate text-[13px] leading-5 text-text-3">{item.snippet}</div>
            <div className="mt-0.5 flex h-5 min-w-0 items-center gap-2">
              <StateIcon item={item} size={14} quiet />
              <span className="ref -ml-0.5 min-w-0 truncate text-text-2">
                {ref}
                <span className="text-text-3">#{item.number}</span>
              </span>
              <span className="flex min-w-0 flex-1">
                <LabelRow labels={item.labels} fit />
              </span>
              <Signals item={item} />
              {item.assignees.length > 0 && <AvatarStack actors={item.assignees} size={18} max={2} />}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
