import { useVirtualizer } from "@tanstack/react-virtual";
import { useMemo, useRef, useState } from "react";
import { repoLabel, useLook } from "@/app/look";
import { go } from "@/app/nav";
import type { ActivityEntry, ChangeKind } from "@/bindings";
import { useActivity } from "@/data/hooks";
import { Icon, type IconName } from "@/icons/Icon";
import { ago, dayLabel, fullDate } from "@/lib/time";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cx";
import { Empty, Skeleton } from "@/ui/Empty";
import { SectionTitle } from "@/ui/Flair";

const FILTERS: { id: string; label: string; kinds: ChangeKind[]; mentions?: boolean }[] = [
  { id: "all", label: "Everything", kinds: [] },
  { id: "new", label: "New items", kinds: ["newItem"] },
  { id: "comments", label: "Comments", kinds: ["newComment"] },
  { id: "done", label: "Closed and merged", kinds: ["closed", "merged", "reopened"] },
  { id: "reviews", label: "Reviews", kinds: ["reviewRequested", "reviewSubmitted", "checksFailed"] },
  { id: "mentions", label: "Mentions", kinds: [], mentions: true },
  { id: "rules", label: "Rules", kinds: ["ruleFired"] },
];

const LOOK: Record<ChangeKind, { icon: IconName; verb: string; tone: string }> = {
  newItem: { icon: "plus", verb: "opened", tone: "text-open" },
  newComment: { icon: "comment", verb: "commented on", tone: "text-text-2" },
  closed: { icon: "issueClosed", verb: "closed", tone: "text-done" },
  reopened: { icon: "issueOpen", verb: "reopened", tone: "text-open" },
  merged: { icon: "prMerged", verb: "merged", tone: "text-done" },
  labeled: { icon: "label", verb: "labeled", tone: "text-text-2" },
  assigned: { icon: "assign", verb: "assigned", tone: "text-text-2" },
  reviewRequested: { icon: "eye", verb: "asked for a review on", tone: "text-signal-text" },
  reviewSubmitted: { icon: "approve", verb: "reviewed", tone: "text-open" },
  checksFailed: { icon: "x", verb: "Checks failed on", tone: "text-danger" },
  ruleFired: { icon: "rules", verb: "ran on", tone: "text-signal-text" },
};

type Row = { type: "day"; label: string } | { type: "entry"; e: ActivityEntry };

export function ActivityScreen() {
  const showOwner = useLook((l) => l.owner);
  const [filter, setFilter] = useState("all");
  const [limit, setLimit] = useState(300);
  const f = FILTERS.find((x) => x.id === filter)!;
  const { data, isPending, isFetching } = useActivity({
    kinds: f.kinds,
    mentionsOnly: !!f.mentions,
    beforeId: null,
    limit,
  });
  const rows = useMemo(() => {
    const out: Row[] = [];
    let last = "";
    for (const e of data ?? []) {
      const label = dayLabel(e.at);
      if (label !== last) {
        out.push({ type: "day", label });
        last = label;
      }
      out.push({ type: "entry", e });
    }
    return out;
  }, [data]);
  const scroller = useRef<HTMLDivElement>(null);
  const virt = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => (rows[i]?.type === "day" ? 44 : 52),
    overscan: 12,
  });
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-tl-lg bg-panel shadow-[inset_0_1px_0_var(--line-1),inset_1px_0_0_var(--line-1)]">
      <header className="chrome flex shrink-0 flex-col gap-4 px-10 pt-8 pb-4">
        <SectionTitle text="Activity" />
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Show">
          {FILTERS.map((x) => (
            <button
              key={x.id}
              type="button"
              role="radio"
              aria-checked={filter === x.id}
              onClick={() => setFilter(x.id)}
              className={cn(
                "h-7 rounded-full px-3 text-xs font-[550] transition-[background-color,color,box-shadow] duration-150 [font-stretch:92%]",
                filter === x.id
                  ? "bg-signal-soft text-signal-text shadow-[inset_0_0_0_1px_var(--signal-line)]"
                  : "text-text-2 shadow-[inset_0_0_0_1px_var(--line-2)] hover:text-text-1",
              )}
            >
              {x.label}
            </button>
          ))}
        </div>
      </header>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-8 pb-10">
        {isPending ? (
          <div className="flex flex-col gap-3 px-2 pt-2">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <Empty
            icon="activity"
            title="No activity yet"
            body="Changes the sweeper sees, like new comments, closes and review requests, are logged here for 90 days."
            className="pt-20"
          />
        ) : (
          <div className="relative max-w-[920px]" style={{ height: virt.getTotalSize() }}>
            {virt.getVirtualItems().map((v) => {
              const row = rows[v.index]!;
              if (row.type === "day")
                return (
                  <div
                    key={v.key}
                    className="chrome absolute inset-x-0 flex items-end px-2 pb-2 text-xs font-[650] text-text-3"
                    style={{ top: v.start, height: v.size }}
                  >
                    {row.label}
                  </div>
                );
              const e = row.e;
              const look = LOOK[e.kind];
              return (
                <button
                  key={v.key}
                  type="button"
                  onClick={() =>
                    e.item.id != null &&
                    go({ section: "inbox", lens: "all", q: "", view: null, item: e.item.id })
                  }
                  className="group/a absolute inset-x-0 flex items-center gap-3 rounded-sm px-2 text-left hover:bg-hover"
                  style={{ top: v.start, height: v.size }}
                >
                  <span
                    className={cn(
                      "grid size-7 shrink-0 place-items-center rounded-full bg-raised shadow-[inset_0_0_0_1px_var(--line-1)]",
                      look.tone,
                    )}
                  >
                    <Icon name={look.icon} size={14} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-text-2">
                      {e.kind === "ruleFired" ? (
                        <>
                          Rule <b className="font-[600] text-text-1">{e.detail}</b> ran on
                        </>
                      ) : e.kind === "checksFailed" ? (
                        "Checks failed on"
                      ) : (
                        <>
                          <b className="font-[600] text-text-1">{e.actor ?? "Someone"}</b> {look.verb}
                          {e.kind === "labeled" && e.detail ? ` with ${e.detail}` : ""}
                        </>
                      )}{" "}
                      <span className="text-text-1">{e.item.title}</span>
                    </span>
                    <span className="mono block truncate text-[11px] text-text-3">
                      {repoLabel(e.item.repoFullName, showOwner)} #{e.item.number}
                      {e.mentionsMe && <span className="ml-2 font-sans text-signal-text">mentions you</span>}
                    </span>
                  </span>
                  <span className="num shrink-0 text-xs text-text-3" title={fullDate(e.at)}>
                    {ago(e.at)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {data && data.length >= limit && (
          <div className="mt-4 flex justify-center">
            <Button size="sm" loading={isFetching} onClick={() => setLimit((l) => l + 300)}>
              Show older activity
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
