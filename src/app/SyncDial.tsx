import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAccounts, useSettings, useSyncState } from "@/data/hooks";
import { commands } from "@/data/ipc";
import { liveBudget, refillNote } from "@/lib/budget";
import { agoLong, until } from "@/lib/time";
import { gsap } from "@/motion/gsap";
import { moving } from "@/motion/level";
import { Avatar } from "@/ui/Avatar";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cx";
import { Popover } from "@/ui/Popover";
import { Ticks } from "@/ui/Ticks";

const PHASE: Record<string, string> = {
  idle: "Idle",
  discover: "Finding repositories",
  probe: "Checking what changed",
  fetch: "Fetching changes",
  reconcile: "Reconciling",
  history: "Loading history",
  prefetch: "Preloading unread",
};

function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

export function SyncDial() {
  const { data: sync } = useSyncState();
  const { data: settings } = useSettings();
  const { data: accounts } = useAccounts();
  const now = useNow();
  const beam = useRef<SVGGElement>(null);
  const spin = useRef<gsap.core.Tween | null>(null);
  const running = !!sync?.running;

  useLayoutEffect(() => {
    if (!beam.current) return;
    if (running && moving()) {
      spin.current = gsap.to(beam.current, {
        rotation: "+=360",
        svgOrigin: "14 14",
        duration: 1.4,
        ease: "none",
        repeat: -1,
      });
    } else {
      spin.current?.kill();
      spin.current = null;
      if (moving()) gsap.to(beam.current, { rotation: 0, svgOrigin: "14 14", duration: 0.5, ease: "sweep" });
      else gsap.set(beam.current, { rotation: 0, svgOrigin: "14 14" });
    }
    return () => {
      spin.current?.kill();
    };
  }, [running]);

  const interval = (settings?.sweepIntervalMin ?? 5) * 60_000;
  const nextAt = sync?.nextAt ?? null;
  const idleFrac = nextAt ? Math.max(0, Math.min(1, 1 - (nextAt - now) / interval)) : 0;
  const frac = running ? (sync?.total ? sync.done / sync.total : 0) : idleFrac;
  const TICKS = 24;
  const lit = Math.round(frac * TICKS);
  const errors = sync?.last?.errors.length ?? 0;
  const label = running
    ? `${PHASE[sync?.phase ?? "fetch"]}${sync?.total ? `, ${sync.done} of ${sync.total}` : ""}`
    : nextAt
      ? `Next sweep in ${until(nextAt, now)}`
      : "Sweep now";

  return (
    <Popover
      placement="bottom-end"
      width={320}
      trigger={
        <button
          type="button"
          aria-label={label}
          title={label}
          data-action="app.sweepNow"
          className="group/dial chrome flex h-8 items-center gap-2 rounded-sm pr-2.5 pl-1 text-xs text-text-2 hover:bg-hover hover:text-text-1 data-[open]:bg-hover"
        >
          <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden>
            {Array.from({ length: TICKS }, (_, i) => {
              const a = (i / TICKS) * Math.PI * 2 - Math.PI / 2;
              const r1 = i % 6 === 0 ? 9.6 : 10.6;
              return (
                <line
                  key={i}
                  x1={14 + Math.cos(a) * r1}
                  y1={14 + Math.sin(a) * r1}
                  x2={14 + Math.cos(a) * 12.6}
                  y2={14 + Math.sin(a) * 12.6}
                  strokeWidth={1.3}
                  stroke={i < lit ? "var(--signal)" : "var(--line-3)"}
                  style={{ transition: "stroke 300ms" }}
                />
              );
            })}
            <circle cx="14" cy="14" r="7.2" fill="none" stroke="var(--line-2)" strokeWidth="1" />
            <g ref={beam}>
              <path
                d="M14 14 L14 6.2 A7.8 7.8 0 0 1 19.5 8.5 Z"
                fill="var(--signal)"
                fillOpacity={running ? 0.32 : 0.14}
              />
              <line x1="14" y1="14" x2="14" y2="6.4" stroke="var(--signal)" strokeWidth="1.5" />
            </g>
            <circle cx="14" cy="14" r="1.4" fill="var(--signal)" />
            {errors > 0 && !running && (
              <circle
                cx="22.5"
                cy="5.5"
                r="2.4"
                fill="var(--danger)"
                stroke="var(--ground)"
                strokeWidth="1.2"
              />
            )}
          </svg>
          <span className="num hidden min-w-[54px] text-left [font-stretch:88%] lg:inline">
            {running ? `${Math.round(frac * 100)}%` : nextAt ? until(nextAt, now) : ""}
          </span>
        </button>
      }
    >
      {(close) => (
        <div className="flex flex-col gap-3 p-3.5">
          <div>
            <div className="text-sm font-[650] text-text-1">
              {running ? PHASE[sync?.phase ?? "fetch"] : "Sweeps"}
            </div>
            <div className="mt-0.5 text-xs text-text-3">
              {running
                ? (sync?.current ?? "Starting")
                : sync?.last
                  ? `Last swept ${agoLong(sync.last.finishedAt, now)}${nextAt ? `, next in ${until(nextAt, now)}` : ""}`
                  : "Not swept yet"}
            </div>
          </div>
          <Ticks value={frac} count={40} tone={running ? "signal" : "text"} />
          {sync?.last && !running && (
            <dl className="grid grid-cols-3 gap-2 text-xs">
              {[
                ["Repos checked", sync.last.reposChecked],
                ["Fetched", sync.last.reposFetched],
                ["New comments", sync.last.newComments],
              ].map(([k, v]) => (
                <div key={k as string} className="rounded-sm bg-sunken px-2 py-1.5">
                  <dd className="counter text-lg text-text-1">{v}</dd>
                  <dt className="text-text-3">{k}</dt>
                </div>
              ))}
            </dl>
          )}
          {errors > 0 && (
            <div className="rounded-sm bg-[color-mix(in_oklab,var(--danger)_10%,transparent)] px-2.5 py-2 text-xs text-text-2">
              <div className="font-[600] text-danger">
                {errors === 1 ? "1 repo couldn't be swept" : `${errors} repos couldn't be swept`}
              </div>
              {sync?.last?.errors.slice(0, 3).map((e, i) => (
                <div key={i} className="mt-1 truncate">
                  <span className="mono text-text-1">{e.repo ?? "account"}</span> {e.message}
                </div>
              ))}
            </div>
          )}
          {!!sync?.budgets.length && (
            <div className="flex flex-col gap-2">
              <div className="text-xs font-[550] text-text-3">API points left this hour</div>
              {sync.budgets.map((b) => {
                const rate = liveBudget(b.rate, now);
                const acct = accounts?.find((a) => a.id === b.accountId);
                return (
                  <div
                    key={b.accountId}
                    className="flex items-center gap-2 text-xs"
                    title={refillNote(b.rate, now)}
                  >
                    <Avatar
                      actor={acct ? { login: acct.login, avatarUrl: acct.avatarUrl } : null}
                      size={16}
                    />
                    <span className="w-24 truncate text-text-2">{acct?.login ?? b.accountId}</span>
                    <Ticks
                      value={rate.limit ? rate.remaining / rate.limit : 0}
                      count={24}
                      tone={rate.remaining / Math.max(1, rate.limit) < 0.15 ? "danger" : "open"}
                      height={7}
                      className="flex-1"
                    />
                    <span className="num w-10 text-right text-text-3">{rate.remaining}</span>
                  </div>
                );
              })}
            </div>
          )}
          <div className="flex gap-2 pt-1">
            <Button
              tone="signal"
              size="sm"
              icon="refresh"
              keys="shift+r"
              className="flex-1"
              disabled={running}
              onClick={() => {
                void commands.sweepNow(false);
                close();
              }}
            >
              Sweep now
            </Button>
            <Button
              size="sm"
              icon="overview"
              disabled={running}
              onClick={() => {
                void commands.sweepNow(true);
                close();
              }}
            >
              Deep sweep
            </Button>
          </div>
        </div>
      )}
    </Popover>
  );
}

export function SyncLine() {
  const { data: sync } = useSyncState();
  const frac = sync?.running && sync.total ? sync.done / sync.total : 0;
  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-x-0 bottom-0 h-px transition-opacity duration-300",
        sync?.running ? "opacity-100" : "opacity-0",
      )}
    >
      <div
        className="h-full bg-signal transition-[width] duration-300 ease-[var(--ease-sweep)]"
        style={{ width: `${Math.max(4, frac * 100)}%` }}
      />
    </div>
  );
}
