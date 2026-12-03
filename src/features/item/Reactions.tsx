import { useRef } from "react";
import type { ItemDetail, ReactionContent, ReactionGroup } from "@/bindings";
import { act } from "@/data/act";
import { queryClient } from "@/data/client";
import { qk } from "@/data/keys";
import { Icon } from "@/icons/Icon";
import { useIconHover } from "@/icons/useIconMotion";
import { REACTIONS, reactionEmoji } from "@/lib/emoji";
import { gsap } from "@/motion/gsap";
import { flourish } from "@/motion/level";
import { FlipNumber } from "@/ui/Controls";
import { cn } from "@/ui/cx";
import { Popover } from "@/ui/Popover";

function burst(from: HTMLElement) {
  if (!flourish()) return;
  const r = from.getBoundingClientRect();
  for (let i = 0; i < 8; i++) {
    const dot = document.createElement("span");
    dot.style.cssText = `position:fixed;left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px;width:4px;height:4px;border-radius:2px;background:var(--signal);pointer-events:none;z-index:96`;
    document.body.appendChild(dot);
    const a = (i / 8) * Math.PI * 2;
    gsap.to(dot, {
      x: Math.cos(a) * 18,
      y: Math.sin(a) * 18,
      opacity: 0,
      scale: 0.4,
      duration: 0.42,
      ease: "power2.out",
      onComplete: () => dot.remove(),
    });
  }
}

function patchReactions(
  itemId: number,
  subjectId: string,
  nodeId: string,
  content: ReactionContent,
  on: boolean,
) {
  const apply = (groups: ReactionGroup[]) => {
    const next = groups.map((g) => ({ ...g }));
    const g = next.find((x) => x.content === content);
    if (on) {
      if (g && !g.viewerHasReacted) {
        g.count++;
        g.viewerHasReacted = true;
      } else if (!g) next.push({ content, count: 1, viewerHasReacted: true });
    } else if (g?.viewerHasReacted) {
      g.count--;
      g.viewerHasReacted = false;
    }
    return next.filter((x) => x.count > 0);
  };
  queryClient.setQueryData<ItemDetail>(qk.detail(itemId), (d) => {
    if (!d) return d;
    if (subjectId === nodeId) return { ...d, reactions: apply(d.reactions) };
    return {
      ...d,
      comments: d.comments.map((c) => (c.id === subjectId ? { ...c, reactions: apply(c.reactions) } : c)),
    };
  });
}

export function toggleReaction(
  itemId: number,
  nodeId: string,
  subjectId: string,
  content: ReactionContent,
  on: boolean,
) {
  patchReactions(itemId, subjectId, nodeId, content, on);
  void act({ type: "react", itemId, subjectId, content, on }, { quiet: true }).then((r) => {
    if (!r) patchReactions(itemId, subjectId, nodeId, content, !on);
  });
}

function AddReaction({ onPick }: { onPick: (c: ReactionContent, el: HTMLElement) => void }) {
  const btn = useRef<HTMLButtonElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  useIconHover(btn, svg, "react");
  return (
    <Popover
      placement="top-start"
      trigger={
        <button
          ref={btn}
          type="button"
          aria-label="Add a reaction"
          className="grid h-6 w-7 place-items-center rounded-full text-text-3 shadow-[inset_0_0_0_1px_var(--line-2)] hover:text-text-1 hover:shadow-[inset_0_0_0_1px_var(--line-3)]"
        >
          <Icon ref={svg} name="react" size={14} />
        </button>
      }
    >
      {(close) => (
        <div className="flex gap-0.5 p-1">
          {REACTIONS.map((r) => (
            <button
              key={r.content}
              type="button"
              aria-label={r.label}
              title={r.label}
              onClick={(e) => {
                onPick(r.content, e.currentTarget);
                close();
              }}
              className="grid size-8 place-items-center rounded-sm text-[17px] transition-transform duration-150 hover:scale-125 hover:bg-hover"
            >
              {r.emoji}
            </button>
          ))}
        </div>
      )}
    </Popover>
  );
}

export function Reactions({
  itemId,
  nodeId,
  subjectId,
  groups,
}: {
  itemId: number;
  nodeId: string;
  subjectId: string;
  groups: ReactionGroup[];
}) {
  const pick = (content: ReactionContent, el: HTMLElement, on: boolean) => {
    if (on) burst(el);
    toggleReaction(itemId, nodeId, subjectId, content, on);
  };
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
      {groups.map((g) => (
        <button
          key={g.content}
          type="button"
          aria-pressed={g.viewerHasReacted}
          onClick={(e) => pick(g.content, e.currentTarget, !g.viewerHasReacted)}
          className={cn(
            "chrome flex h-6 items-center gap-1.5 rounded-full px-2 text-xs transition-[background-color,box-shadow] duration-150",
            g.viewerHasReacted
              ? "bg-signal-soft text-signal-text shadow-[inset_0_0_0_1px_var(--signal-line)]"
              : "text-text-2 shadow-[inset_0_0_0_1px_var(--line-2)] hover:shadow-[inset_0_0_0_1px_var(--line-3)]",
          )}
        >
          <span className="text-[13px] leading-none">{reactionEmoji(g.content)}</span>
          <FlipNumber value={g.count} className="font-[600]" />
        </button>
      ))}
      <AddReaction onPick={(c, el) => pick(c, el, !groups.find((g) => g.content === c)?.viewerHasReacted)} />
    </div>
  );
}
