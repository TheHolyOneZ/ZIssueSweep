import { useState } from "react";
import { go } from "@/app/nav";
import type { ItemDetail } from "@/bindings";
import { act } from "@/data/act";
import { useItemList } from "@/data/hooks";
import { Icon } from "@/icons/Icon";
import { Button } from "@/ui/Button";
import { Combo } from "@/ui/Combo";
import { cn } from "@/ui/cx";
import { IconButton } from "@/ui/IconButton";
import { Popover } from "@/ui/Popover";
import { StateIcon } from "@/ui/State";
import { Ticks } from "@/ui/Ticks";
import { openExternal } from "./ops";

function AddSubIssue({ detail }: { detail: ItemDetail }) {
  const [q, setQ] = useState("");
  const repo = detail.summary.repoFullName;
  const taken = new Set(detail.subIssues.map((s) => s.number));
  const { items, isFetching } = useItemList({
    scope: "issues",
    lens: "all",
    q: `repo:${repo} is:open ${q}`.trim(),
  });
  const options = items.filter((i) => i.id !== detail.summary.id && !taken.has(i.number)).slice(0, 30);
  return (
    <Popover
      placement="bottom-start"
      width={380}
      trigger={
        <Button size="xs" tone="quiet" icon="plus">
          Add sub-issue
        </Button>
      }
    >
      {(close) => (
        <Combo
          placeholder={`Find an open issue in ${repo.split("/")[1]}`}
          query={q}
          onQuery={setQ}
          filter={false}
          empty={isFetching ? "Searching" : "No open issues match"}
          items={options.map((i) => ({
            id: String(i.id),
            label: i.title,
            hint: `#${i.number}`,
            lead: <StateIcon item={i} size={14} />,
          }))}
          onSelect={async (it) => {
            close();
            await act(
              { type: "subIssue", parentId: detail.summary.id, childId: Number(it.id), add: true },
              { label: "Sub-issue added" },
            );
          }}
          className="max-h-[360px]"
        />
      )}
    </Popover>
  );
}

export function SubIssues({ detail }: { detail: ItemDetail }) {
  const s = detail.summary;
  if (s.kind !== "issue") return null;
  const subs = detail.subIssues;
  const done = subs.filter((x) => x.state !== "open").length;
  if (!subs.length && !s.subIssues && !s.parent) return null;
  return (
    <section
      aria-label="Sub-issues"
      className="mb-5 rounded-md bg-ground/50 px-4 py-3 shadow-[inset_0_0_0_1px_var(--line-1)]"
    >
      {s.parent && (
        <button
          type="button"
          onClick={() => (s.parent?.id != null ? go({ item: s.parent.id }) : openExternal(s.parent!.url))}
          className="mb-2 flex w-full items-center gap-2 text-left text-[13px] text-text-2 hover:text-text-1"
        >
          <Icon name="tasks" size={14} className="text-text-3" />
          Part of <span className="mono text-text-3">#{s.parent.number}</span>
          <span className="truncate text-text-1">{s.parent.title}</span>
        </button>
      )}
      {(subs.length > 0 || s.subIssues) && (
        <>
          <header className="flex items-center gap-3">
            <h3 className="text-sm font-[650] text-text-1">Sub-issues</h3>
            <span className="num text-xs text-text-3">
              {done} of {subs.length || s.subIssues?.total || 0} done
            </span>
            <Ticks
              value={done / Math.max(1, subs.length)}
              count={Math.max(8, subs.length * 4)}
              tone="open"
              height={7}
              className="max-w-40 flex-1"
              stretch
            />
            <span className="flex-1" />
            {s.can.triage && <AddSubIssue detail={detail} />}
          </header>
          <ul className="mt-2 flex flex-col">
            {subs.map((x) => (
              <li
                key={`${x.repoFullName}#${x.number}`}
                className="group/sub flex h-8 items-center gap-2.5 rounded-sm px-1.5 hover:bg-hover"
              >
                <StateIcon item={{ kind: x.kind, state: x.state, stateReason: null }} size={14} />
                <button
                  type="button"
                  onClick={() => (x.id != null ? go({ item: x.id }) : openExternal(x.url))}
                  className={cn(
                    "min-w-0 flex-1 truncate text-left text-[13px]",
                    x.state === "open" ? "text-text-1" : "text-text-3 line-through decoration-text-4",
                  )}
                >
                  {x.title}
                </button>
                <span className="mono shrink-0 text-[11px] text-text-3">#{x.number}</span>
                {x.id != null && s.can.triage && (
                  <IconButton
                    icon="x"
                    label="Remove sub-issue"
                    size="xs"
                    className="opacity-0 group-hover/sub:opacity-100 focus-visible:opacity-100"
                    onClick={() =>
                      act(
                        { type: "subIssue", parentId: s.id, childId: x.id!, add: false },
                        { label: "Sub-issue removed" },
                      )
                    }
                  />
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
