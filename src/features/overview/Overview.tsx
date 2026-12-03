import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { repoLabel } from "@/app/look";
import { go } from "@/app/nav";
import type { DayCount, Overview, ScopeRepo } from "@/bindings";
import { useOverview } from "@/data/hooks";
import { Icon } from "@/icons/Icon";
import { safeHue } from "@/lib/color";
import { ago, agoLong } from "@/lib/time";
import { gsap } from "@/motion/gsap";
import { dur, flourish, moving } from "@/motion/level";
import { cn } from "@/ui/cx";
import { Empty, Skeleton } from "@/ui/Empty";
import { FlapCount, SectionTitle } from "@/ui/Flair";

const RINGS = [
  { days: 1, label: "1 day" },
  { days: 7, label: "1 week" },
  { days: 30, label: "1 month" },
  { days: 180, label: "6 months" },
];

function radiusFor(days: number, R: number) {
  const t = Math.log1p(Math.max(0, days)) / Math.log1p(365);
  return 26 + Math.min(1, t) * (R - 26);
}

interface Blip {
  repo: ScopeRepo;
  x: number;
  y: number;
  r: number;
  angle: number;
}

function Scope({ repos }: { repos: ScopeRepo[] }) {
  const svg = useRef<SVGSVGElement>(null);
  const beam = useRef<SVGGElement>(null);
  const [hover, setHover] = useState<Blip | null>(null);
  const size = 560;
  const C = size / 2;
  const R = C - 46;
  // biome-ignore lint/correctness/useExhaustiveDependencies: recompute the clock only when the data changes
  const now = useMemo(() => Date.now(), [repos]);
  const sweepKey = useMemo(() => repos.map((r) => r.repoId).join(","), [repos]);
  const { blips, sectors } = useMemo(() => {
    const owners = new Map<string, ScopeRepo[]>();
    for (const r of repos) owners.set(r.owner, [...(owners.get(r.owner) ?? []), r]);
    const list = [...owners.entries()].sort((a, b) => b[1].length - a[1].length);
    const total = repos.length || 1;
    let at = -Math.PI / 2;
    const blips: Blip[] = [];
    const sectors: { owner: string; start: number; end: number }[] = [];
    for (const [owner, rs] of list) {
      const span = (rs.length / total) * Math.PI * 2;
      sectors.push({ owner, start: at, end: at + span });
      rs.sort((a, b) => (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0)).forEach((repo, i) => {
        const angle = at + ((i + 0.5) / rs.length) * span;
        const days = repo.lastActivityAt ? (now - repo.lastActivityAt) / 86400000 : 365;
        const rad = radiusFor(days, R);
        blips.push({
          repo,
          angle,
          x: C + Math.cos(angle) * rad,
          y: C + Math.sin(angle) * rad,
          r: 2.5 + Math.sqrt(repo.open) * 1.25,
        });
      });
      at += span;
    }
    return { blips, sectors };
  }, [repos, R, C, now]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: replay the scan only when the set of repos changes
  useLayoutEffect(() => {
    if (!svg.current || !beam.current) return;
    const dots = svg.current.querySelectorAll<SVGCircleElement>("[data-blip]");
    if (!moving()) {
      gsap.set(beam.current, { autoAlpha: 0 });
      return;
    }
    const total = flourish() ? 1.8 : 0.9;
    const tl = gsap.timeline();
    tl.fromTo(
      beam.current,
      { rotation: -90, svgOrigin: `${C} ${C}`, autoAlpha: 1 },
      { rotation: 270, svgOrigin: `${C} ${C}`, duration: dur(total), ease: "power1.inOut" },
      0,
    );
    tl.to(beam.current, { autoAlpha: 0, duration: dur(0.4) }, ">-0.2");
    dots.forEach((d) => {
      const angle = Number(d.dataset.angle);
      const frac = ((angle + Math.PI / 2 + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2);
      tl.fromTo(
        d,
        { opacity: 0, scale: 0.2, transformOrigin: "50% 50%" },
        { opacity: 1, scale: 1, duration: dur(0.35), ease: "back.out(3)" },
        dur(total) * frac * 0.98,
      );
    });
    return () => {
      tl.kill();
    };
  }, [sweepKey, C]);

  return (
    <figure
      className="relative mx-auto aspect-square w-full max-w-[600px]"
      aria-label="Every repository by how recently it moved"
    >
      <svg
        ref={svg}
        viewBox={`0 0 ${size} ${size}`}
        className="h-full w-full overflow-visible"
        aria-hidden="true"
      >
        <defs>
          <radialGradient
            id="beamFade"
            cx="0"
            cy="0"
            r="1"
            gradientUnits="userSpaceOnUse"
            gradientTransform={`translate(${C} ${C}) scale(${R})`}
          >
            <stop offset="0" stopColor="var(--signal)" stopOpacity="0.32" />
            <stop offset="1" stopColor="var(--signal)" stopOpacity="0.02" />
          </radialGradient>
        </defs>
        <circle cx={C} cy={C} r={R + 10} fill="var(--sunken)" stroke="var(--line-2)" />
        {Array.from({ length: 120 }, (_, i) => {
          const a = (i / 120) * Math.PI * 2;
          const long = i % 10 === 0;
          return (
            <line
              key={i}
              x1={C + Math.cos(a) * (R + 10)}
              y1={C + Math.sin(a) * (R + 10)}
              x2={C + Math.cos(a) * (R + (long ? 20 : 15))}
              y2={C + Math.sin(a) * (R + (long ? 20 : 15))}
              stroke={long ? "var(--line-3)" : "var(--line-2)"}
              strokeWidth={1}
            />
          );
        })}
        {RINGS.map((ring) => {
          const r = radiusFor(ring.days, R);
          return (
            <g key={ring.days}>
              <circle
                cx={C}
                cy={C}
                r={r}
                fill="none"
                stroke="var(--line-1)"
                strokeDasharray={ring.days === 30 ? "0" : "2 4"}
              />
              <text
                x={C + 4}
                y={C - r - 4}
                className="fill-text-4 text-[10px] font-[550]"
                style={{ fontStretch: "86%" }}
              >
                {ring.label}
              </text>
            </g>
          );
        })}
        {sectors.map((s) => (
          <g key={s.owner}>
            <line
              x1={C}
              y1={C}
              x2={C + Math.cos(s.start) * (R + 10)}
              y2={C + Math.sin(s.start) * (R + 10)}
              stroke="var(--line-1)"
            />
            <text
              x={C + Math.cos((s.start + s.end) / 2) * (R + 34)}
              y={C + Math.sin((s.start + s.end) / 2) * (R + 34)}
              textAnchor="middle"
              dominantBaseline="middle"
              className="fill-text-3 text-[11px] font-[600]"
              style={{ fontStretch: "84%" }}
            >
              {s.owner}
            </text>
          </g>
        ))}
        <g ref={beam} style={{ visibility: "hidden" }}>
          <path
            d={`M${C} ${C} L${C + R + 10} ${C} A${R + 10} ${R + 10} 0 0 0 ${C + Math.cos(-0.55) * (R + 10)} ${C + Math.sin(-0.55) * (R + 10)} Z`}
            fill="url(#beamFade)"
          />
          <line x1={C} y1={C} x2={C + R + 10} y2={C} stroke="var(--signal)" strokeWidth={1.5} />
        </g>
        {blips.map((b) => {
          const hot = b.repo.unread > 0;
          return (
            <g
              key={b.repo.repoId}
              role="button"
              tabIndex={0}
              aria-label={`${b.repo.fullName}: ${b.repo.open} open, ${b.repo.unread} unread`}
              onKeyDown={(e) => {
                if (e.key === "Enter")
                  go({ section: "inbox", lens: "all", q: `repo:${b.repo.fullName}`, view: null, item: null });
              }}
              onFocus={() => setHover(b)}
              onBlur={() => setHover(null)}
              className="cursor-pointer outline-none"
              onPointerEnter={() => setHover(b)}
              onPointerLeave={() => setHover(null)}
              onClick={() =>
                go({ section: "inbox", lens: "all", q: `repo:${b.repo.fullName}`, view: null, item: null })
              }
            >
              {hot && <circle cx={b.x} cy={b.y} r={b.r + 4} fill="var(--signal)" opacity={0.12} />}
              <circle
                data-blip
                data-angle={b.angle}
                cx={b.x}
                cy={b.y}
                r={b.r}
                fill={
                  hot ? "var(--signal)" : `oklch(var(--hue-l) var(--hue-c) ${safeHue(b.repo.hue)} / 0.75)`
                }
                stroke={hover?.repo.repoId === b.repo.repoId ? "var(--text-1)" : "var(--sunken)"}
                strokeWidth={1.5}
              />
              <circle cx={b.x} cy={b.y} r={Math.max(b.r + 6, 12)} fill="transparent" />
            </g>
          );
        })}
        <circle cx={C} cy={C} r={3} fill="var(--signal)" />
      </svg>
      {hover && (
        <figcaption
          className="chrome pointer-events-none absolute z-[2] w-max -translate-x-1/2 -translate-y-[calc(100%+14px)] rounded-sm bg-raised px-2.5 py-1.5 text-xs shadow-float ring-1 ring-line-2"
          style={{ left: `${(hover.x / size) * 100}%`, top: `${(hover.y / size) * 100}%` }}
        >
          <div className="mono text-text-1">{hover.repo.fullName}</div>
          <div className="mt-0.5 text-text-3">
            {hover.repo.open} open, {hover.repo.unread} unread
            {hover.repo.lastActivityAt ? `, moved ${agoLong(hover.repo.lastActivityAt)}` : ""}
          </div>
        </figcaption>
      )}
    </figure>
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
        <h2 className="text-sm font-[650] text-text-1">Last 26 weeks</h2>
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
      <h2 className="mb-3 text-sm font-[650] text-text-1">Most open items</h2>
      <ul className="flex flex-col gap-1.5">
        {top.map((r) => (
          <li key={r.repoId}>
            <button
              type="button"
              onClick={() =>
                go({ section: "inbox", lens: "open", q: `repo:${r.fullName}`, view: null, item: null })
              }
              className="group/b flex w-full items-center gap-3 rounded-xs py-0.5 text-left"
            >
              <span className="mono w-44 shrink-0 truncate text-[11.5px] text-text-2 group-hover/b:text-text-1">
                {r.fullName.split("/")[1]}
              </span>
              <span className="flex flex-1 items-center gap-[3px]">
                {Array.from({ length: Math.ceil((r.open / max) * 40) }, (_, i) => (
                  <span
                    key={i}
                    className={cn(
                      "h-3 w-[2px] rounded-[1px]",
                      r.unread && i < Math.ceil((r.unread / max) * 40) ? "bg-signal" : "bg-text-3/50",
                    )}
                  />
                ))}
              </span>
              <span className="counter w-8 text-right text-sm text-text-1">{r.open}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Metric({
  value,
  label,
  onClick,
  signal,
}: {
  value: number;
  label: string;
  onClick: () => void;
  signal?: boolean;
}) {
  return (
    <button type="button" onClick={onClick} className="group/m flex flex-col items-start gap-2 text-left">
      <FlapCount value={value} digits={2} size={38} />
      <span
        className={cn(
          "flex items-center gap-1.5 text-sm font-[550]",
          signal ? "text-signal-text" : "text-text-2",
        )}
      >
        {label}
        <Icon
          name="chevronRight"
          size={13}
          className="opacity-0 transition-[opacity,transform] duration-150 group-hover/m:translate-x-0.5 group-hover/m:opacity-100"
        />
      </span>
    </button>
  );
}

function Body({ o }: { o: Overview }) {
  const nav = (lens: "inbox" | "needsReply" | "review" | "assigned" | "stale") =>
    go({ section: "inbox", lens, q: "", view: null, item: null });
  return (
    <div className="grid min-h-0 flex-1 grid-cols-12 gap-x-10 gap-y-10 overflow-y-auto px-10 pt-8 pb-12">
      <div className="col-span-12 flex flex-col gap-10 xl:col-span-5">
        <SectionTitle text="Overview" />
        <div className="flex gap-12">
          <Metric value={o.unread} label="Unread" signal onClick={() => nav("inbox")} />
          <Metric value={o.needsReply} label="Waiting on you" onClick={() => nav("needsReply")} />
        </div>
        <dl className="grid grid-cols-2 gap-x-8 gap-y-3 text-sm">
          {(
            [
              ["Review requests", o.reviewRequested, "review"],
              ["Assigned to you", o.assigned, "assigned"],
              ["Open issues", o.openIssues, null],
              ["Open pull requests", o.openPrs, null],
              ["Stale", o.stale, "stale"],
              ["Closed this week", o.closedRecent, null],
            ] as const
          ).map(([k, v, lens]) => (
            <div key={k} className="flex items-baseline justify-between border-b border-line-1 pb-2">
              <dt className="text-text-2">
                {lens ? (
                  <button
                    type="button"
                    onClick={() => nav(lens)}
                    className="hover:text-text-1 hover:underline"
                  >
                    {k}
                  </button>
                ) : (
                  k
                )}
              </dt>
              <dd className="counter text-md text-text-1">{v}</dd>
            </div>
          ))}
        </dl>
        <section aria-label="Waiting longest for your reply">
          <h2 className="mb-2 text-sm font-[650] text-text-1">Waiting longest for you</h2>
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
                    className="group/w flex w-full items-center gap-3 rounded-sm px-2 py-2 -mx-2 text-left hover:bg-hover"
                  >
                    <span className="counter w-9 shrink-0 text-md text-signal-text">{ago(w.since)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-text-1">{w.item.title}</span>
                      <span className="mono block truncate text-[11px] text-text-3">
                        {repoLabel(w.item.repoFullName)} #{w.item.number}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <div className="col-span-12 flex flex-col gap-3 xl:col-span-7">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-[650] text-text-1">Scope</h2>
          <p className="text-xs text-text-3">
            {o.reposTracked} repositories. Closer to the center moved more recently. Amber has unread items.
          </p>
        </div>
        <Scope repos={o.scope} />
      </div>
      <div className="col-span-12 grid grid-cols-12 gap-10">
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
    <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-tl-lg bg-panel shadow-[inset_0_1px_0_var(--line-1),inset_1px_0_0_var(--line-1)]">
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
