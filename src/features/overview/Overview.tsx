import { motion } from "motion/react";
import { type CSSProperties, useMemo } from "react";
import type { Lens } from "@/bindings/Lens";
import { repoColor } from "@/lib/color";
import { useOverview } from "@/lib/queries";
import { useUi } from "@/stores/ui";
import { RepoDot, RollingNumber, Skeleton } from "@/ui/Bits";
import { Icon, type IconName } from "@/ui/icons";
import { Tooltip } from "@/ui/Tooltip";
import p from "../Page.module.css";
import s from "./Overview.module.css";

function Tile({
  label,
  value,
  icon,
  hint,
  hero,
  lens,
  query,
  index,
}: {
  label: string;
  value: number;
  icon: IconName;
  hint: string;
  hero?: boolean;
  lens: Lens;
  query?: string;
  index: number;
}) {
  return (
    <motion.button
      type="button"
      className={s.tile}
      data-hero={hero}
      onClick={() =>
        query === undefined
          ? useUi.getState().setLens(lens)
          : useUi.setState({
              section: "inbox",
              lens,
              query,
              viewId: null,
              focusIndex: 0,
              checked: [],
            })
      }
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 300, damping: 28, delay: index * 0.05 }}
    >
      <span className={s.tileLabel}>
        <Icon name={icon} size={15} />
        {label}
      </span>
      <span className={s.tileValue}>
        <RollingNumber value={value} />
      </span>
      <span className={s.tileHint}>{hint}</span>
      <span className={s.spark}>
        <Icon name={icon} size={88} stroke={1.2} />
      </span>
    </motion.button>
  );
}

function Heatmap({
  days,
}: {
  days: { day: string; opened: number; closed: number; activity: number }[];
}) {
  const cells = useMemo(() => {
    const map = new Map(days.map((d) => [d.day, d]));
    const today = new Date();
    const start = new Date(today);
    start.setDate(start.getDate() - 7 * 26 + 1 - start.getDay());
    const out: { day: string; value: number; opened: number; closed: number }[] = [];
    for (let d = new Date(start); d <= today; d.setDate(d.getDate() + 1)) {
      const key = d.toISOString().slice(0, 10);
      const entry = map.get(key);
      out.push({
        day: key,
        value: (entry?.activity ?? 0) + (entry?.opened ?? 0) * 2 + (entry?.closed ?? 0),
        opened: entry?.opened ?? 0,
        closed: entry?.closed ?? 0,
      });
    }
    return out;
  }, [days]);
  const max = Math.max(1, ...cells.map((c) => c.value));
  const weeks = Math.ceil(cells.length / 7);
  const level = (v: number) => (v === 0 ? 0 : Math.min(4, Math.ceil((v / max) * 4)));
  const months: { label: string; col: number }[] = [];
  cells.forEach((c, i) => {
    const d = new Date(c.day);
    if (d.getDate() <= 7 && d.getDay() === 0)
      months.push({
        label: d.toLocaleDateString(undefined, { month: "short" }),
        col: Math.floor(i / 7),
      });
  });
  return (
    <div>
      <div className={s.months} style={{ position: "relative", height: 14 }}>
        {months.map((m) => (
          <span
            key={`${m.label}-${m.col}`}
            style={{ position: "absolute", left: `${(m.col / weeks) * 100}%` }}
          >
            {m.label}
          </span>
        ))}
      </div>
      <div className={s.heat} style={{ "--weeks": weeks } as CSSProperties}>
        {cells.map((c, i) => {
          const l = level(c.value);
          return (
            <Tooltip
              key={c.day}
              label={`${new Date(c.day).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} · ${c.value} activity · ${c.opened} opened · ${c.closed} closed`}
              side="top"
              delay={80}
            >
              <motion.span
                className={s.cell}
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{
                  delay: Math.floor(i / 7) * 0.012,
                  type: "spring",
                  stiffness: 500,
                  damping: 30,
                }}
                style={
                  l
                    ? {
                        background: `color-mix(in oklab, var(--accent) ${l * 22}%, var(--bg-3))`,
                        boxShadow: l === 4 ? "0 0 10px -2px var(--accent-glow)" : undefined,
                      }
                    : undefined
                }
              />
            </Tooltip>
          );
        })}
      </div>
      <div className={s.legend}>
        Less
        {[0, 1, 2, 3, 4].map((l) => (
          <span
            key={l}
            className={s.cell}
            style={
              l
                ? { background: `color-mix(in oklab, var(--accent) ${l * 22}%, var(--bg-3))` }
                : undefined
            }
          />
        ))}
        More
      </div>
    </div>
  );
}

export function OverviewPage() {
  const { data, isLoading } = useOverview();
  const openRepo = (fullName: string) =>
    useUi.setState({
      lens: "open",
      query: `repo:${fullName}`,
      viewId: null,
      section: "inbox",
      focusIndex: 0,
    });
  const maxOpen = Math.max(1, ...(data?.topRepos.map((r) => r.open) ?? [1]));
  return (
    <div className={p.page}>
      <div className={p.head}>
        <div>
          <div className={p.kicker}>Overview</div>
          <h1 className={p.title}>The whole field, at a glance.</h1>
          <p className={p.lede}>
            {data ? (
              <>
                {data.totalOpen.toLocaleString()} open issues across {data.reposWithIssues} of{" "}
                {data.reposTracked} tracked repositories.
              </>
            ) : (
              "Gathering numbers…"
            )}
          </p>
        </div>
      </div>
      {isLoading || !data ? (
        <div className={s.tiles}>
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} height={128} style={{ borderRadius: 15 }} />
          ))}
        </div>
      ) : (
        <>
          <div className={s.tiles}>
            <Tile
              index={0}
              hero
              label="Unread"
              value={data.totalUnread}
              icon="inbox"
              hint="new issues & replies"
              lens="inbox"
            />
            <Tile
              index={1}
              label="Needs reply"
              value={data.needsReply}
              icon="reply"
              hint="last word isn't yours"
              lens="needsReply"
            />
            <Tile
              index={2}
              label="Assigned"
              value={data.assigned}
              icon="target"
              hint="on your plate"
              lens="assigned"
            />
            <Tile
              index={3}
              label="Open"
              value={data.totalOpen}
              icon="issueOpen"
              hint="across every repo"
              lens="open"
            />
            <Tile
              index={4}
              label="Closed · 30d"
              value={data.closedRecent}
              icon="issueDone"
              hint={`${data.totalClosed.toLocaleString()} closed in total`}
              lens="open"
              query="is:closed closed:<30d sort:closed"
            />
            <Tile
              index={5}
              label="Stale"
              value={data.stale}
              icon="clock"
              hint="quiet for 30+ days"
              lens="stale"
            />
          </div>
          <div className={s.row}>
            <div className={p.card}>
              <div className={p.cardHead}>
                <h3 className={p.cardTitle}>Activity pulse</h3>
                <span className={p.cardSub}>last 26 weeks</span>
              </div>
              <div className={p.cardBody}>
                <Heatmap days={data.days} />
              </div>
            </div>
            <div className={p.card}>
              <div className={p.cardHead}>
                <h3 className={p.cardTitle}>Waiting longest</h3>
                <span className={p.cardSub}>needs your reply</span>
              </div>
              <div className={p.cardBody}>
                <div className={s.waiting}>
                  {data.oldestUnanswered.length === 0 && (
                    <span className={p.muted}>Nobody is waiting on you. Nice.</span>
                  )}
                  {data.oldestUnanswered.map((w) => {
                    const daysWaiting = Math.max(
                      0,
                      Math.floor((Date.now() - new Date(w.at).getTime()) / 86400000),
                    );
                    return (
                      <button
                        key={w.id}
                        type="button"
                        className={s.wait}
                        onClick={() => useUi.setState({ section: "inbox", selectedId: w.id })}
                      >
                        <span className={s.waitDays}>
                          {daysWaiting}
                          <small>days</small>
                        </span>
                        <span className={s.waitMain}>
                          <div className={s.waitTitle}>{w.title}</div>
                          <div className={s.waitRepo}>
                            {w.repoFullName}#{w.number}
                          </div>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
          <div className={p.card}>
            <div className={p.cardHead}>
              <h3 className={p.cardTitle}>Busiest repositories</h3>
              <span className={p.cardSub}>open issues · unread</span>
            </div>
            <div className={p.cardBody}>
              <div
                className={s.bars}
                style={{ display: "grid", gridTemplateColumns: "1fr 1fr", columnGap: 18 }}
              >
                {data.topRepos.map((r, i) => (
                  <button
                    key={r.repoId}
                    type="button"
                    className={s.bar}
                    onClick={() => openRepo(r.fullName)}
                    style={{ "--c": repoColor(r.fullName) } as CSSProperties}
                  >
                    <motion.span
                      className={s.barFill}
                      style={{ background: repoColor(r.fullName) }}
                      initial={{ width: 0 }}
                      animate={{ width: `${(r.open / maxOpen) * 100}%` }}
                      transition={{ type: "spring", stiffness: 120, damping: 20, delay: i * 0.04 }}
                    />
                    <span className={s.barName}>
                      <RepoDot fullName={r.fullName} />
                      <span>{r.fullName}</span>
                      {r.unread > 0 && <span className={s.unreadPip}>{r.unread} new</span>}
                    </span>
                    <span className={s.barNum}>{r.open}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
