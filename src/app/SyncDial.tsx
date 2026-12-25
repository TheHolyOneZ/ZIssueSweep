import { useEffect, useState } from "react";
import { useAccounts, useSettings, useSyncState } from "@/data/hooks";
import { commands } from "@/data/ipc";
import { liveBudget, refillNote } from "@/lib/budget";
import { agoLong, until } from "@/lib/time";
import { Avatar } from "@/ui/Avatar";
import { Button } from "@/ui/Button";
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
  const running = !!sync?.running;

  const interval = (settings?.sweepIntervalMin ?? 5) * 60_000;
  const nextAt = sync?.nextAt ?? null;
  const idleFrac = nextAt ? Math.max(0, Math.min(1, 1 - (nextAt - now) / interval)) : 0;
  const frac = running ? (sync?.total ? sync.done / sync.total : 0) : idleFrac;
  const errors = sync?.last?.errors.length ?? 0;
  const accountErrors = sync?.last?.errors.filter((e) => !e.repo) ?? [];
  const repoErrors = sync?.last?.errors.filter((e) => e.repo) ?? [];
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
          className="group/dial chrome flex h-8 items-center gap-2 rounded-sm px-2 text-xs text-text-2 hover:bg-hover hover:text-text-1 data-[open]:bg-hover"
        >
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
            <circle cx="9" cy="9" r="6.5" fill="none" stroke="var(--line-3)" strokeWidth="2" />
            <circle
              cx="9"
              cy="9"
              r="6.5"
              fill="none"
              stroke={running ? "var(--text-1)" : "var(--text-3)"}
              strokeWidth="2"
              pathLength={1}
              strokeDasharray={`${Math.max(0.02, frac)} 1`}
              transform="rotate(-90 9 9)"
              style={{ transition: "stroke-dasharray 300ms" }}
            />
            {errors > 0 && !running && (
              <circle
                cx="14.5"
                cy="3.5"
                r="3"
                fill="var(--danger)"
                stroke="var(--ground)"
                strokeWidth="1.5"
              />
            )}
          </svg>
          <span className="num hidden min-w-7 text-left min-[1020px]:inline">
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
          <Ticks value={frac} count={40} tone="text" />
          {sync?.last && !running && (
            <dl className="grid grid-cols-3 gap-2 text-xs">
              {[
                ["Repos checked", sync.last.reposChecked],
                ["Fetched", sync.last.reposFetched],
                ["New comments", sync.last.newComments],
              ].map(([k, v]) => (
                <div key={k as string} className="py-0.5">
                  <dd className="counter text-lg text-text-1">{v}</dd>
                  <dt className="text-text-3">{k}</dt>
                </div>
              ))}
            </dl>
          )}
          {errors > 0 && (
            <div className="rounded-sm bg-[color-mix(in_oklab,var(--danger)_10%,transparent)] px-2.5 py-2 text-xs text-text-2">
              <div className="font-[600] text-danger">
                {accountErrors.length
                  ? "The last sweep stopped early"
                  : errors === 1
                    ? "1 repo couldn't be swept"
                    : `${errors} repos couldn't be swept`}
              </div>
              {accountErrors.slice(0, 2).map((e, i) => (
                <div key={i} className="mt-1 break-words">
                  <b className="font-[600] text-text-1">
                    {accounts?.find((a) => a.id === e.accountId)?.login ?? "Account"}
                  </b>{" "}
                  {e.message}
                </div>
              ))}
              {repoErrors.slice(0, 3).map((e, i) => (
                <div key={i} className="mt-1 truncate">
                  <b className="font-[600] text-text-1">{e.repo}</b> {e.message}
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
