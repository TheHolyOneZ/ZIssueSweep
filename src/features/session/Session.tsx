import { useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { create } from "zustand";
import { define, primaryKey } from "@/actions/registry";
import { run } from "@/actions/run";
import { repoLabel } from "@/app/look";
import { go, useNav } from "@/app/nav";
import { play } from "@/app/sound";
import { useUi } from "@/app/stores";
import type { ItemSummary } from "@/bindings";
import { act, undo } from "@/data/act";
import { useDetail, useHydrate } from "@/data/hooks";
import { commands } from "@/data/ipc";
import { Composer } from "@/features/item/Composer";
import { Markdown } from "@/features/item/Markdown";
import { sessionHook } from "@/features/item/ops";
import { Icon, type IconName } from "@/icons/Icon";
import { playIcon } from "@/icons/useIconMotion";
import { hueVars } from "@/lib/color";
import { agoLong, snoozePresets } from "@/lib/time";
import { Draggable, gsap } from "@/motion/gsap";
import { pressPulse } from "@/motion/hooks";
import { dur, flourish, moving } from "@/motion/level";
import { Avatar } from "@/ui/Avatar";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cx";
import { Empty, Skeleton } from "@/ui/Empty";
import { LabelRow } from "@/ui/LabelChip";
import { RadarScope } from "@/ui/RadarScope";
import { sparkAt } from "@/ui/Spark";
import { StatePill } from "@/ui/State";
import { Ticks } from "@/ui/Ticks";

type Outcome = "swept" | "snoozed" | "closed" | "replied" | "skipped";

interface SessionState {
  queue: ItemSummary[];
  index: number;
  tally: Record<Outcome, number>;
  started: number;
  history: { index: number; outcome: Outcome; token: string | null }[];
  replying: boolean;
  exitDir: "right" | "left" | "down" | "up" | null;
  start: (queue: ItemSummary[]) => void;
  record: (outcome: Outcome, token: string | null, advance: boolean, dir: SessionState["exitDir"]) => void;
  step: (delta: number) => void;
}

const empty = { swept: 0, snoozed: 0, closed: 0, replied: 0, skipped: 0 };

export const useSession = create<SessionState>((set, get) => ({
  queue: [],
  index: 0,
  tally: { ...empty },
  started: Date.now(),
  history: [],
  replying: false,
  exitDir: null,
  start: (queue) =>
    set({
      queue,
      index: 0,
      tally: { ...empty },
      started: Date.now(),
      history: [],
      replying: false,
      exitDir: null,
    }),
  record: (outcome, token, advance, dir) => {
    const s = get();
    set({
      tally: { ...s.tally, [outcome]: s.tally[outcome] + 1 },
      history: [...s.history, { index: s.index, outcome, token }],
      index: advance ? s.index + 1 : s.index,
      replying: false,
      exitDir: advance ? dir : null,
    });
  },
  step: (delta) => {
    const s = get();
    set({
      index: Math.max(0, Math.min(s.queue.length, s.index + delta)),
      replying: false,
      exitDir: delta > 0 ? "up" : null,
    });
  },
}));

function current(): ItemSummary | undefined {
  const s = useSession.getState();
  return s.queue[s.index];
}

async function outcome(
  kind: "swept" | "snoozed" | "closed",
  dir: "right" | "left" | "down",
  runAction: () => Promise<{ token: string | null } | null>,
) {
  const item = current();
  if (!item) return;
  const card = document.querySelector("[data-session-card]");
  if (kind === "swept" && card) sparkAt(document.querySelector('[data-action="session.sweep"]'));
  await flingOut(dir);
  const r = await runAction();
  useSession.getState().record(kind, r?.token ?? null, !!r, dir);
}

sessionHook.current = (kind, runAction) => outcome(kind, kind === "closed" ? "down" : "left", runAction);

function flingOut(dir: "right" | "left" | "down"): Promise<void> {
  const card = document.querySelector<HTMLElement>("[data-session-card]");
  if (!card || !moving()) return Promise.resolve();
  const x = dir === "right" ? window.innerWidth * 0.6 : dir === "left" ? -window.innerWidth * 0.6 : 0;
  const y = dir === "down" ? 220 : 0;
  return new Promise((resolve) => {
    gsap.to(card, {
      x,
      y,
      rotation: dir === "right" ? 8 : dir === "left" ? -8 : 0,
      autoAlpha: 0,
      duration: dur(0.32),
      ease: "power2.in",
      onComplete: () => resolve(),
    });
  });
}

define(
  {
    id: "session.sweep",
    title: "Sweep and go to the next",
    group: "Session",
    icon: "sweep",
    keys: ["e"],
    scope: "session",
    when: () => !!current(),
    run: () =>
      outcome("swept", "right", () => act({ type: "markRead", ids: [current()!.id] }, { quiet: true })),
  },
  {
    id: "session.snooze",
    title: "Snooze until tomorrow",
    group: "Session",
    icon: "snooze",
    keys: ["s"],
    scope: "session",
    when: () => !!current(),
    run: () =>
      outcome("snoozed", "left", () =>
        act({ type: "snooze", ids: [current()!.id], until: snoozePresets()[1]!.until }, { quiet: true }),
      ),
  },
  {
    id: "session.snoozeMenu",
    title: "Snooze…",
    group: "Session",
    icon: "snooze",
    keys: ["shift+s"],
    scope: "session",
    when: () => !!current(),
    run: () => useUi.getState().open("snooze"),
  },
  {
    id: "session.close",
    title: "Close…",
    needs: "close",
    denied: "Only its author and maintainers can close it",
    group: "Session",
    icon: "issueClosed",
    keys: ["x"],
    scope: "session",
    when: () => current()?.state === "open",
    run: () => useUi.getState().open("close"),
  },
  {
    id: "session.reply",
    title: "Reply",
    group: "Session",
    icon: "reply",
    keys: ["r"],
    scope: "session",
    when: () => !!current(),
    run: () => {
      useSession.setState({ replying: true });
      requestAnimationFrame(() => useUi.getState().focusComposer());
    },
  },
  {
    id: "session.label",
    title: "Labels…",
    needs: "triage",
    denied: "Only maintainers can set labels",
    group: "Session",
    icon: "label",
    keys: ["l"],
    scope: "session",
    when: () => !!current(),
    run: () => useUi.getState().open("labels"),
  },
  {
    id: "session.skip",
    title: "Skip for now",
    group: "Session",
    icon: "chevronRight",
    keys: ["j", "arrowright"],
    scope: "session",
    when: () => !!current(),
    run: () => useSession.getState().record("skipped", null, true, "up"),
  },
  {
    id: "session.back",
    title: "Previous card",
    group: "Session",
    icon: "chevronLeft",
    keys: ["k", "arrowleft"],
    scope: "session",
    when: () => useSession.getState().index > 0,
    run: () => useSession.getState().step(-1),
  },
  {
    id: "session.undo",
    title: "Undo the last card",
    group: "Session",
    icon: "undo",
    keys: ["u"],
    scope: "session",
    when: () => useSession.getState().history.length > 0,
    run: async () => {
      const s = useSession.getState();
      const last = s.history.at(-1);
      if (!last) return;
      if (last.token) await undo(last.token);
      useSession.setState({
        history: s.history.slice(0, -1),
        index: last.index,
        tally: { ...s.tally, [last.outcome]: Math.max(0, s.tally[last.outcome] - 1) },
        exitDir: null,
      });
    },
  },
  {
    id: "session.open",
    title: "Open in the inbox",
    group: "Session",
    icon: "external",
    keys: ["o"],
    scope: "session",
    when: () => !!current(),
    run: () => go({ section: "inbox", lens: "inbox", q: "", view: null, item: current()!.id }),
  },
  {
    id: "session.exit",
    title: "End the session",
    group: "Session",
    icon: "close",
    keys: ["escape"],
    scope: "session",
    run: () => go({ section: "inbox" }),
  },
);

function Keycap({
  action,
  label,
  icon,
  tone,
  off,
}: {
  action: string;
  label: string;
  icon: IconName;
  tone?: "signal" | "danger";
  off?: boolean;
}) {
  const key = primaryKey(action) ?? "";
  return (
    <button
      type="button"
      data-action={action}
      aria-disabled={off || undefined}
      onClick={() => run(action)}
      onPointerEnter={(e) => playIcon(e.currentTarget.querySelector("svg"), icon)}
      className={cn(
        "chrome group/key flex h-[68px] w-[84px] flex-col items-center justify-center gap-1.5 rounded-md bg-raised shadow-[inset_0_0_0_1px_var(--line-2),inset_0_-3px_0_var(--sunken)] transition-[background-color,box-shadow,transform] duration-150 hover:-translate-y-px hover:shadow-[inset_0_0_0_1px_var(--line-3),inset_0_-3px_0_var(--sunken)] active:translate-y-px",
        off && "opacity-45",
        tone === "signal" &&
          "bg-signal text-signal-ink shadow-[inset_0_-3px_0_rgb(0_0_0/0.2)] hover:shadow-[inset_0_-3px_0_rgb(0_0_0/0.2),0_0_0_4px_var(--signal-soft)]",
      )}
    >
      <Icon name={icon} size={20} />
      <span
        className={cn(
          "flex items-center gap-1 text-xs font-[600] [font-stretch:88%]",
          tone === "signal" ? "text-signal-ink" : "text-text-2",
        )}
      >
        <span className={cn("mono text-[10px] font-[700]", tone === "signal" ? "opacity-70" : "text-text-3")}>
          {key.toUpperCase()}
        </span>
        {label}
      </span>
    </button>
  );
}

function Card({ item, depth, maxHeight }: { item: ItemSummary; depth: number; maxHeight?: string }) {
  const { data: detail } = useDetail(depth === 0 ? item.id : null);
  useHydrate(detail);
  const lastComment = detail?.comments.at(-1);
  const show =
    lastComment && item.unread !== "new"
      ? {
          who: lastComment.author,
          at: lastComment.createdAt,
          html: lastComment.bodyHtml,
          label: "Latest comment",
        }
      : detail
        ? { who: item.author, at: item.createdAt, html: detail.bodyHtml, label: "Description" }
        : null;
  return (
    <article
      data-session-card={depth === 0 ? "" : undefined}
      aria-hidden={depth > 0 || undefined}
      style={{
        ...hueVars(item.repoHue),
        transform: depth ? `translateY(${depth * 12}px) scale(${1 - depth * 0.05})` : undefined,
        transformOrigin: "50% 100%",
        zIndex: 10 - depth,
        opacity: depth ? 1 - depth * 0.3 : 1,
        maxHeight: depth ? undefined : maxHeight,
      }}
      className={cn(
        "flex flex-col overflow-hidden rounded-lg bg-panel shadow-lift ring-1 ring-line-2",
        depth > 0 ? "pointer-events-none absolute inset-0" : "relative min-h-[320px]",
      )}
    >
      <span aria-hidden className="absolute inset-x-0 top-0 h-[3px] bg-repo-hue" />
      <header className="shrink-0 px-7 pt-6 pb-4">
        <div className="flex items-center gap-3">
          <span className="mono repo-hue truncate text-[12.5px]">
            {repoLabel(item.repoFullName)} #{item.number}
          </span>
          <span className="flex-1" />
          <span className="text-xs text-text-3">updated {agoLong(item.updatedAt)}</span>
        </div>
        <h2 className="mt-2.5 text-[31px] leading-[1.08] font-[680] text-balance text-text-1 [font-stretch:70%]">
          {item.title}
        </h2>
        <div className="mt-3.5 flex flex-wrap items-center gap-2.5 text-[13px] text-text-2">
          <StatePill item={item} />
          <span className="flex items-center gap-1.5">
            <Avatar actor={item.author} size={18} />
            {item.author?.login ?? "ghost"}
          </span>
          {item.newComments > 0 && (
            <span className="font-[650] text-signal-text">
              {item.newComments === 1 ? "1 new comment" : `${item.newComments} new comments`}
            </span>
          )}
          {item.needsReply && (
            <span className="flex items-center gap-1 font-[650] text-signal-text">
              <Icon name="reply" size={13} />
              Your turn
            </span>
          )}
          <LabelRow labels={item.labels} max={4} />
        </div>
      </header>
      {depth === 0 && (
        <div className="min-h-0 flex-1 overflow-y-auto border-t border-line-1 px-7 py-5 [&_.prose]:text-[16px]">
          {show ? (
            <>
              <div className="chrome mb-3 flex items-center gap-2 text-xs text-text-3">
                <Avatar actor={show.who} size={20} />
                <b className="font-[600] text-text-2">{show.who?.login ?? "ghost"}</b>
                {show.label === "Latest comment" ? "commented" : "wrote"} {agoLong(show.at)}
              </div>
              <Markdown html={show.html || "<p><em>No description.</em></p>"} />
            </>
          ) : (
            <div className="flex flex-col gap-2">
              <Skeleton className="h-3 w-40" />
              <Skeleton className="h-16 w-full" />
            </div>
          )}
        </div>
      )}
    </article>
  );
}

function Finish() {
  const s = useSession();
  useEffect(() => play("done"), []);
  const minutes = Math.max(1, Math.round((Date.now() - s.started) / 60000));
  const total = s.tally.swept + s.tally.snoozed + s.tally.closed;
  const rows: [string, number][] = [
    ["Swept", s.tally.swept],
    ["Replied", s.tally.replied],
    ["Snoozed", s.tally.snoozed],
    ["Closed", s.tally.closed],
    ["Skipped", s.tally.skipped],
  ];
  return (
    <div className="relative flex flex-1 items-center justify-center overflow-hidden">
      <div className="absolute inset-0 grid place-items-center opacity-80">
        <div className="aspect-square h-[min(92%,760px)]">
          <RadarScope targets={0} speed={0.35} />
        </div>
      </div>
      <div className="relative z-[1] flex max-w-[520px] flex-col items-center text-center">
        <h1 className="display text-4xl text-text-1">
          {s.queue.length ? "Session done" : "Nothing to sweep"}
        </h1>
        <p className="mt-3 text-md text-text-2">
          {s.queue.length
            ? `You went through ${s.queue.length} ${s.queue.length === 1 ? "item" : "items"} in ${minutes} ${minutes === 1 ? "minute" : "minutes"}${total ? `, and cleared ${total}` : ""}.`
            : "Your inbox has no unread items. New activity shows up after the next sweep."}
        </p>
        {s.queue.length > 0 && (
          <dl className="mt-7 flex gap-2">
            {rows.map(([k, v]) => (
              <div
                key={k}
                className="w-[92px] rounded-md bg-panel/80 px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--line-2)]"
              >
                <dd className="counter text-2xl text-text-1">{v}</dd>
                <dt className="text-xs text-text-3">{k}</dt>
              </div>
            ))}
          </dl>
        )}
        <div className="mt-8 flex gap-2">
          <Button
            tone="signal"
            size="lg"
            icon="inbox"
            onClick={() => go({ section: "inbox", lens: "inbox", q: "", view: null, item: null })}
          >
            Back to the inbox
          </Button>
          <Button size="lg" icon="refresh" onClick={() => void commands.sweepNow(false)}>
            Sweep GitHub now
          </Button>
        </div>
      </div>
    </div>
  );
}

function Deck() {
  const s = useSession();
  const item = s.queue[s.index];
  const deck = useRef<HTMLDivElement>(null);
  const routeItem = useNav((n) => n.route.item);

  useEffect(() => {
    if (item && routeItem !== item.id) go({ item: item.id }, { replace: true });
  }, [item, routeItem]);

  useLayoutEffect(() => {
    const card = deck.current?.querySelector<HTMLElement>("[data-session-card]");
    if (!card) return;
    if (moving()) {
      const from = s.exitDir === null ? { y: 10, autoAlpha: 0 } : { y: 14, scale: 0.96, autoAlpha: 0.7 };
      gsap.fromTo(card, from, {
        y: 0,
        x: 0,
        rotation: 0,
        scale: 1,
        autoAlpha: 1,
        duration: dur(0.36),
        ease: "sweep",
        clearProps: "transform,opacity,visibility",
      });
    }
    if (!flourish() && !moving()) return;
    const drag = Draggable.create(card, {
      type: "x",
      inertia: true,
      edgeResistance: 0.6,
      allowContextMenu: true,
      dragClickables: false,
      onDrag() {
        gsap.set(card, { rotation: this.x / 40 });
        card.dataset.lean = this.x > 60 ? "right" : this.x < -60 ? "left" : "";
      },
      onDragEnd() {
        const w = card.offsetWidth;
        card.dataset.lean = "";
        if (this.x > w * 0.3) void run("session.sweep");
        else if (this.x < -w * 0.3) void run("session.snooze");
        else gsap.to(card, { x: 0, rotation: 0, duration: 0.5, ease: "elastic.out(1, 0.6)" });
      },
    })[0];
    return () => {
      drag?.kill();
    };
  }, [item?.id]);

  if (!item) return <Finish />;
  const progress = s.index / Math.max(1, s.queue.length);
  return (
    <div data-session className="flex min-h-0 flex-1 flex-col items-center px-8 pt-5 pb-6">
      <div className="chrome flex w-full max-w-[920px] items-center gap-4">
        <span className="counter text-lg text-text-1">
          {s.index + 1}
          <span className="text-text-3"> of {s.queue.length}</span>
        </span>
        <Ticks
          value={progress}
          count={Math.min(72, Math.max(12, s.queue.length))}
          className="flex-1"
          height={10}
          stretch
        />
        <span className="flex gap-3 text-xs text-text-3">
          <span>
            <b className="counter text-sm text-signal-text">{s.tally.swept}</b> swept
          </span>
          <span>
            <b className="counter text-sm text-text-1">{s.tally.replied}</b> replied
          </span>
          <span>
            <b className="counter text-sm text-text-1">{s.tally.snoozed}</b> snoozed
          </span>
        </span>
        <Button size="sm" tone="quiet" icon="close" keys="escape" onClick={() => run("session.exit")}>
          End
        </Button>
      </div>
      <div className="flex w-full flex-1 flex-col items-center justify-center pb-[5vh]">
        <div ref={deck} className="relative w-full max-w-[820px]">
          {[2, 1].map((d) => {
            const next = s.queue[s.index + d];
            return next ? <Card key={next.id} item={next} depth={d} /> : null;
          })}
          <Card key={item.id} item={item} depth={0} maxHeight={s.replying ? "40vh" : "min(660px, 62vh)"} />
          <span
            aria-hidden
            className="pointer-events-none absolute top-1/2 -left-24 -translate-y-1/2 text-sm font-[650] text-done opacity-0 transition-opacity [[data-lean=left]~&]:opacity-100"
          >
            Snooze
          </span>
        </div>
        {s.replying && (
          <div className="mt-4 w-full max-w-[820px]">
            <Composer
              item={item}
              onSent={() => {
                useSession.getState().record("replied", null, false, null);
                const btn = document.querySelector('[data-action="session.sweep"]');
                if (btn) pressPulse(btn);
              }}
            />
          </div>
        )}
        <div role="toolbar" aria-label="Session actions" className="mt-6 flex flex-wrap justify-center gap-2">
          <Keycap action="session.sweep" label="Sweep" icon="sweep" tone="signal" />
          <Keycap action="session.reply" label="Reply" icon="reply" />
          <Keycap action="session.snooze" label="Snooze" icon="snooze" />
          <Keycap action="session.label" label="Label" icon="label" off={!item.can.triage} />
          <Keycap action="session.close" label="Close" icon="issueClosed" off={!item.can.close} />
          <Keycap action="session.skip" label="Skip" icon="chevronRight" />
          <Keycap action="session.undo" label="Undo" icon="undo" />
        </div>
        <p className="mt-3 text-xs text-text-4">Drag the card right to sweep or left to snooze.</p>
      </div>
    </div>
  );
}

export function SessionScreen() {
  const start = useSession((s) => s.start);
  const { data, isPending, error } = useQuery({
    queryKey: ["zis", "session-queue"],
    queryFn: () => commands.itemsQuery({ scope: "all", lens: "inbox", q: "sort:oldest" }, 0, 300),
    staleTime: 0,
    gcTime: 0,
  });
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (data) {
      start(data.items);
      setReady(true);
    }
  }, [data, start]);
  if (error)
    return (
      <Empty
        icon="warning"
        title="Couldn't start the session"
        body={String((error as { message?: string }).message ?? error)}
        className="flex-1"
      />
    );
  if (isPending || !ready) return <div className="flex-1" />;
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-tl-lg bg-ground">
      <Deck />
    </div>
  );
}
