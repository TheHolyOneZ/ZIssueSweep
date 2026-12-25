import { useLayoutEffect, useMemo, useRef } from "react";
import { repoLabel } from "@/app/look";
import { go } from "@/app/nav";
import type { DayCount, Overview, ScopeRepo } from "@/bindings";
import { useOverview } from "@/data/hooks";
import { ago, agoLong } from "@/lib/time";
import { gsap } from "@/motion/gsap";
import { dur, flourish } from "@/motion/level";
import { cn } from "@/ui/cx";
import { Empty, Skeleton } from "@/ui/Empty";

function open(repo: ScopeRepo) {
  go({ section: "inbox", lens: "all", scope: "all", q: `repo:${repo.fullName}`, view: null, item: null });
}

const BRIGHT_FROM = 3;

function Tile({ repo }: { repo: ScopeRepo }) {
  const lit = repo.unread > 0;
  const bright = repo.unread >= BRIGHT_FROM;
  const name = repo.fullName.slice(repo.owner.length + 1);
  return (
    <button
      type="button"
      data-tile={lit ? "lit" : "dark"}
      onClick={() => open(repo)}
      aria-label={`${repo.fullName}: ${repo.open} open, ${repo.unread} unread`}
      title={`${repo.fullName}, ${repo.open} open${repo.lastActivityAt ? `, last moved ${agoLong(repo.lastActivityAt)}` : ""}`}
      className={cn(
        "chrome group/tile relative flex h-[58px] flex-col justify-between overflow-hidden rounded-xs px-2.5 py-2 text-left",
        bright
          ? "text-signal-ink"
          : lit
            ? "bg-ground/70 text-signal-text shadow-[inset_0_0_0_1px_var(--edge)]"
            : "bg-ground/70 text-text-3 shadow-[inset_0_0_0_1px_var(--edge)] hover:bg-raised hover:text-text-1",
      )}
    >
      <span
        aria-hidden
        data-bulb
        className={cn(
          "absolute inset-0",
          bright ? "bg-signal" : lit ? "bg-signal opacity-20" : "bg-signal opacity-0",
        )}
      />
      <span className="relative truncate text-[13px] leading-4 font-[620] [font-stretch:86%]">{name}</span>
      <span className="num relative flex items-baseline justify-between gap-2 text-xs leading-4 [font-stretch:92%]">
        <span className={lit ? "font-[620]" : undefined}>{lit ? `${repo.unread} unread` : ""}</span>
        <span className={lit ? "opacity-75" : undefined}>{repo.open || ""}</span>
      </span>
    </button>
  );
}

function Wall({ repos }: { repos: ScopeRepo[] }) {
  const root = useRef<HTMLDivElement>(null);
  const owners = useMemo(() => {
    const map = new Map<string, ScopeRepo[]>();
    for (const r of repos) map.set(r.owner, [...(map.get(r.owner) ?? []), r]);
    return [...map.entries()]
      .map(([owner, list]) => [owner, list.sort((a, b) => a.fullName.localeCompare(b.fullName))] as const)
      .sort((a, b) => b[1].length - a[1].length);
  }, [repos]);
  useLayoutEffect(() => {
    if (!root.current || !flourish()) return;
    const dark = root.current.querySelectorAll('[data-tile="dark"] [data-bulb]');
    if (!dark.length) return;
    const tl = gsap.timeline();
    tl.set(dark, { opacity: 0.55 }).to(dark, {
      opacity: 0,
      duration: dur(0.7),
      ease: "power2.out",
      stagger: { amount: 0.35 },
    });
    return () => {
      tl.kill();
      gsap.set(dark, { opacity: 0 });
    };
  }, []);
  return (
    <section
      ref={root}
      aria-label="Every repository, lit when something is unread"
      className="flex flex-col gap-5"
    >
      {owners.map(([owner, list]) => {
        const lit = list.filter((r) => r.unread > 0).length;
        return (
          <div key={owner}>
            <h2 className="mb-2 flex items-baseline gap-2 text-sm font-[620] text-text-1">
              {owner}
              <span className="num text-xs font-[450] text-text-3">
                {lit ? `${lit} of ${list.length} lit` : `${list.length} dark`}
              </span>
            </h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(142px,1fr))] gap-[3px]">
              {list.map((r) => (
                <Tile key={r.repoId} repo={r} />
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}

function Strip({ days }: { days: DayCount[] }) {
  const max = Math.max(1, ...days.map((d) => Math.max(d.opened, d.closed)));
  const opened = days.reduce((n, d) => n + d.opened, 0);
  const closed = days.reduce((n, d) => n + d.closed, 0);
  const H = 44;
  return (
    <section aria-label="Opened and closed per day, last 26 weeks">
      <header className="mb-3 flex items-baseline gap-4">
        <h2 className="text-sm font-[620] text-text-1">Last 26 weeks</h2>
        <span className="flex items-center gap-1.5 text-xs text-text-3">
          <span className="h-2.5 w-[3px] rounded-[1px] bg-open" /> {opened} opened
        </span>
        <span className="flex items-center gap-1.5 text-xs text-text-3">
          <span className="h-2.5 w-[3px] rounded-[1px] bg-done" /> {closed} closed
        </span>
      </header>
      <div className="flex items-center justify-between gap-px" style={{ height: H * 2 + 4 }}>
        {days.map((d, i) => (
          <div
            key={d.day}
            className="group/day relative flex h-full flex-1 flex-col items-center justify-center"
            title={`${d.day}: ${d.opened} opened, ${d.closed} closed`}
          >
            <span className="flex w-full flex-1 items-end justify-center">
              <span
                className="w-[2px] rounded-t-[1px] bg-open/85 group-hover/day:bg-open"
                style={{ height: `${(d.opened / max) * 100}%`, minHeight: d.opened ? 2 : 0 }}
              />
            </span>
            <span className={cn("my-[2px] h-px w-full", i % 7 === 0 ? "bg-line-3" : "bg-line-1")} />
            <span className="flex w-full flex-1 items-start justify-center">
              <span
                className="w-[2px] rounded-b-[1px] bg-done/85 group-hover/day:bg-done"
                style={{ height: `${(d.closed / max) * 100}%`, minHeight: d.closed ? 2 : 0 }}
              />
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function Busiest({ repos }: { repos: ScopeRepo[] }) {
  const top = [...repos].sort((a, b) => b.open - a.open).slice(0, 6);
  const max = Math.max(1, ...top.map((r) => r.open));
  return (
    <section aria-label="Repositories with the most open items">
      <h2 className="mb-2 text-sm font-[620] text-text-1">Most open items</h2>
      <ul className="flex flex-col">
        {top.map((r) => (
          <li key={r.repoId}>
            <button
              type="button"
              onClick={() =>
                go({ section: "inbox", lens: "open", q: `repo:${r.fullName}`, view: null, item: null })
              }
              className="group/b flex h-7 w-full items-center gap-3 text-left"
            >
              <span className="w-36 shrink-0 truncate text-sm text-text-2 group-hover/b:text-text-1">
                {r.fullName.split("/")[1]}
              </span>
              <span className="flex h-1.5 min-w-0 flex-1">
                <span
                  className="h-full rounded-[1px] bg-signal"
                  style={{ width: `${(r.unread / max) * 100}%` }}
                />
                <span
                  className="h-full rounded-[1px] bg-text-4"
                  style={{ width: `${((r.open - Math.min(r.open, r.unread)) / max) * 100}%` }}
                />
              </span>
              <span className="counter w-8 text-right text-sm text-text-1">{r.open}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Figure({ value, label, onClick }: { value: number; label: string; onClick?: () => void }) {
  const body = (
    <>
      <span className="counter w-12 shrink-0 text-right text-md text-text-1">{value}</span>
      <span className="text-text-2 group-hover/fig:text-text-1">{label}</span>
    </>
  );
  const cls = "group/fig flex h-8 w-full items-center gap-3 rounded-sm text-left text-sm";
  return onClick ? (
    <button type="button" onClick={onClick} className={cn(cls, "hover:bg-hover")}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

function Body({ o }: { o: Overview }) {
  const nav = (lens: "inbox" | "needsReply" | "review" | "assigned" | "stale") =>
    go({ section: "inbox", lens, q: "", view: null, item: null });
  const lit = o.scope.filter((r) => r.unread > 0).length;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-5 pb-12">
      <h1 className="sr-only">Overview</h1>
      <p className="display max-w-[30ch] text-[27px] leading-[1.22]! text-text-3">
        {o.unread ? (
          <>
            <button type="button" onClick={() => nav("inbox")} className="text-signal-text hover:underline">
              {o.unread} unread
            </button>{" "}
            in {lit} of {o.reposTracked} repositories.
          </>
        ) : (
          <span className="text-text-1">Nothing is unread in {o.reposTracked} repositories.</span>
        )}{" "}
        {o.needsReply ? (
          <button type="button" onClick={() => nav("needsReply")} className="text-text-1 hover:underline">
            {o.needsReply} {o.needsReply === 1 ? "thread waits" : "threads wait"} for your reply.
          </button>
        ) : (
          "No one is waiting for your reply."
        )}
      </p>
      <div className="mt-7">
        <Wall repos={o.scope} />
      </div>
      <div className="mt-10 grid grid-cols-12 gap-x-10 gap-y-10">
        <section aria-label="Waiting longest for your reply" className="col-span-12 lg:col-span-7">
          <h2 className="mb-2 text-sm font-[620] text-text-1">Waiting longest for you</h2>
          {o.waiting.length === 0 ? (
            <p className="text-sm text-text-3">No one is waiting on a reply.</p>
          ) : (
            <ul className="flex flex-col">
              {o.waiting.map((w) => (
                <li key={`${w.item.repoFullName}#${w.item.number}`}>
                  <button
                    type="button"
                    onClick={() =>
                      w.item.id != null &&
                      go({ section: "inbox", lens: "needsReply", q: "", view: null, item: w.item.id })
                    }
                    className="-mx-2 flex h-9 w-[calc(100%+16px)] items-center gap-3 rounded-sm px-2 text-left text-sm hover:bg-hover"
                  >
                    <span className="counter w-10 shrink-0 text-text-2">{ago(w.since)}</span>
                    <span className="min-w-0 flex-1 truncate text-text-1">{w.item.title}</span>
                    <span className="ref shrink-0 text-text-3">
                      {repoLabel(w.item.repoFullName)} #{w.item.number}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-label="Totals" className="col-span-12 lg:col-span-5">
          <h2 className="mb-2 text-sm font-[620] text-text-1">Everything open</h2>
          <div className="grid grid-cols-2 gap-x-6">
            <Figure value={o.openIssues} label="Issues" />
            <Figure value={o.openPrs} label="Pull requests" />
            <Figure value={o.assigned} label="Assigned to you" onClick={() => nav("assigned")} />
            <Figure value={o.reviewRequested} label="Review requests" onClick={() => nav("review")} />
            <Figure value={o.stale} label="Stale" onClick={() => nav("stale")} />
            <Figure value={o.closedRecent} label="Closed in 30 days" />
          </div>
        </section>
        <div className="col-span-12 lg:col-span-7">
          <Strip days={o.days} />
        </div>
        <div className="col-span-12 lg:col-span-5">
          <Busiest repos={o.scope} />
        </div>
      </div>
    </div>
  );
}

export function OverviewScreen() {
  const { data, isPending, error } = useOverview();
  return (
    <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden bg-panel">
      {data ? (
        <Body o={data} />
      ) : error ? (
        <Empty
          icon="warning"
          title="Couldn't load the overview"
          body={String((error as { message?: string }).message ?? error)}
          className="flex-1"
        />
      ) : isPending ? (
        <div className="flex flex-1 flex-col gap-6 p-10">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-24 w-96" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : null}
    </div>
  );
}
