import { motion } from "motion/react";
import { useMemo, useState } from "react";
import type { ActivityEntry } from "@/bindings/ActivityEntry";
import { useActivity, useSweepNow } from "@/lib/queries";
import { ago, dayLabel, fullDate } from "@/lib/time";
import { useUi } from "@/stores/ui";
import { RepoDot, Skeleton } from "@/ui/Bits";
import { Button } from "@/ui/Button";
import { Segmented } from "@/ui/Controls";
import { Icon, type IconName } from "@/ui/icons";
import { EmptyState } from "../inbox/Empty";
import p from "../Page.module.css";
import s from "./Activity.module.css";

const META: Record<string, { icon: IconName; verb: string }> = {
  newIssue: { icon: "issueOpen", verb: "opened" },
  newComment: { icon: "comment", verb: "commented on" },
  closed: { icon: "issueDone", verb: "closed" },
  reopened: { icon: "refresh", verb: "reopened" },
};

export function ActivityPage() {
  const { data, isLoading } = useActivity();
  const [filter, setFilter] = useState<"all" | "issues" | "comments" | "closed" | "mentions">(
    "all",
  );
  const sweepNow = useSweepNow();
  const groups = useMemo(() => {
    const list = (data ?? []).filter((e) => {
      if (filter === "issues") return e.event.kind === "newIssue";
      if (filter === "comments") return e.event.kind === "newComment";
      if (filter === "closed") return e.event.kind === "closed" || e.event.kind === "reopened";
      if (filter === "mentions") return e.event.mentionsViewer;
      return true;
    });
    const map = new Map<string, ActivityEntry[]>();
    for (const e of list) {
      const label = dayLabel(e.event.at);
      map.set(label, [...(map.get(label) ?? []), e]);
    }
    return [...map.entries()];
  }, [data, filter]);
  return (
    <div className={p.page} style={{ maxWidth: 900 }}>
      <div className={p.head}>
        <div>
          <div className={p.kicker}>Activity</div>
          <h1 className={p.title}>What the sweeps caught.</h1>
          <p className={p.lede}>
            Every new issue and reply ZIssueSweep has picked up across your repositories, newest
            first.
          </p>
        </div>
        <div className={p.headActions}>
          <Segmented
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "All" },
              { value: "issues", label: "Issues" },
              { value: "comments", label: "Replies" },
              { value: "closed", label: "Closed" },
              { value: "mentions", label: "Mentions", icon: "at" },
            ]}
          />
        </div>
      </div>
      {isLoading ? (
        <div className={s.feed}>
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} height={52} style={{ borderRadius: 12 }} />
          ))}
        </div>
      ) : groups.length === 0 ? (
        <div style={{ position: "relative", height: 420 }}>
          <EmptyState
            icon="pulse"
            title="No activity yet"
            body="When a sweep finds new issues or replies, they show up here."
          >
            <Button variant="secondary" icon="sweep" onClick={() => sweepNow.mutate(false)}>
              Sweep now
            </Button>
          </EmptyState>
        </div>
      ) : (
        <div className={s.feed}>
          {groups.map(([day, entries]) => (
            <section key={day} className={s.day}>
              <h3>{day}</h3>
              <div className={s.list}>
                {entries.map((e, i) => {
                  const meta = META[e.event.kind] ?? META.newComment;
                  return (
                    <motion.button
                      key={e.id}
                      type="button"
                      className={s.entry}
                      initial={{ opacity: 0, x: -10 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: Math.min(i, 15) * 0.025 }}
                      onClick={() =>
                        useUi.setState({ section: "inbox", selectedId: e.event.issueId })
                      }
                    >
                      <span className={s.glyph} data-kind={e.event.kind}>
                        <Icon name={meta?.icon ?? "comment"} size={16} />
                      </span>
                      <span className={s.main}>
                        <div className={s.what}>
                          <b>{e.event.actor ?? "Someone"}</b> {meta?.verb}{" "}
                          <span className={s.repo}>
                            <RepoDot fullName={e.event.repoFullName} size={6} />
                            {e.event.repoFullName}#{e.event.number}
                          </span>
                          {e.event.mentionsViewer && (
                            <span className={s.mention}>
                              <Icon name="at" size={10} stroke={2.2} />
                              you
                            </span>
                          )}
                        </div>
                        <div className={s.title}>{e.event.title}</div>
                      </span>
                      <span className={s.time} title={fullDate(e.event.at)}>
                        {ago(e.event.at)}
                      </span>
                    </motion.button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
