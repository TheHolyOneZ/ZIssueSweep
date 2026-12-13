import { useMemo, useState } from "react";
import type { Check, FileDiff, ItemDetail, MergeMethod, ReviewEvent } from "@/bindings";
import { act } from "@/data/act";
import { usePrFiles } from "@/data/hooks";
import { Icon } from "@/icons/Icon";
import { agoLong } from "@/lib/time";
import { Button } from "@/ui/Button";
import { Segmented } from "@/ui/Controls";
import { cn } from "@/ui/cx";
import { Empty, Skeleton } from "@/ui/Empty";
import { Popover } from "@/ui/Popover";
import { sparkAt } from "@/ui/Spark";
import { Ticks } from "@/ui/Ticks";
import { pendingTokens } from "./attach";
import { useHighlighted } from "./highlight";
import { finishOnGitHub, openExternal } from "./ops";
import { AttachArea } from "./useAttach";

const METHOD_LABEL: Record<MergeMethod, string> = {
  squash: "Squash and merge",
  merge: "Create a merge commit",
  rebase: "Rebase and merge",
};

function checkLook(c: Check) {
  if (c.status !== "completed")
    return {
      icon: "dot" as const,
      tone: "text-pending",
      label: c.status === "queued" ? "Queued" : "Running",
    };
  if (c.state === "failure") return { icon: "x" as const, tone: "text-danger", label: "Failed" };
  if (c.state === "success") return { icon: "check" as const, tone: "text-open", label: "Passed" };
  return { icon: "dot" as const, tone: "text-idle", label: "Skipped" };
}

export function checksSummary(checks: Check[]) {
  const done = checks.filter((c) => c.status === "completed").length;
  const failed = checks.filter((c) => c.status === "completed" && c.state === "failure").length;
  const passed = checks.filter((c) => c.status === "completed" && c.state === "success").length;
  return { done, failed, passed, total: checks.length };
}

export function ChecksList({ detail }: { detail: ItemDetail }) {
  const checks = detail.pr?.checks ?? [];
  if (!checks.length)
    return <Empty icon="checks" title="No checks" body="This pull request has no status checks." />;
  const sum = checksSummary(checks);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3 rounded-md bg-ground/50 px-4 py-3 shadow-[inset_0_0_0_1px_var(--line-1)]">
        <div className="flex-1">
          <div className="text-sm font-[650] text-text-1">
            {sum.failed
              ? `${sum.failed} failing`
              : sum.done < sum.total
                ? "Checks running"
                : "All checks passed"}
          </div>
          <div className="text-xs text-text-3">
            {sum.passed} passed, {sum.failed} failed, {sum.total - sum.done} running
          </div>
        </div>
        <Ticks
          value={sum.done / Math.max(1, sum.total)}
          count={sum.total * 4}
          tone={sum.failed ? "danger" : sum.done < sum.total ? "text" : "open"}
          className="w-40"
        />
      </div>
      <ul className="flex flex-col">
        {checks.map((c) => {
          const look = checkLook(c);
          return (
            <li
              key={c.name}
              className="group/check flex min-h-10 items-center gap-3 rounded-sm px-2 hover:bg-hover"
            >
              <span className={cn("grid size-5 place-items-center", look.tone)}>
                {look.label === "Running" ? (
                  <span className="size-2.5 animate-pulse rounded-full bg-pending" />
                ) : (
                  <Icon name={look.icon} size={15} />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-text-1">{c.name}</span>
                {c.summary && <span className="block truncate text-xs text-text-3">{c.summary}</span>}
              </span>
              <span className="text-xs text-text-3">
                {c.completedAt ? agoLong(c.completedAt) : look.label}
              </span>
              {c.url && (
                <button
                  type="button"
                  aria-label="Open check details"
                  onClick={() => openExternal(c.url!)}
                  className="grid size-7 place-items-center rounded-xs text-text-3 opacity-0 group-hover/check:opacity-100 hover:bg-press hover:text-text-1"
                >
                  <Icon name="external" size={14} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function MergeButton({ detail }: { detail: ItemDetail }) {
  const pr = detail.pr;
  const [method, setMethod] = useState<MergeMethod>(pr?.mergeMethods[0] ?? "squash");
  const [busy, setBusy] = useState(false);
  if (!pr || detail.summary.state !== "open") return null;
  const sum = checksSummary(pr.checks);
  const blockers: string[] = [];
  if (!pr.viewerCanMerge) blockers.push("You don't have permission to merge this repository.");
  if (detail.summary.pr?.draft) blockers.push("This is a draft. Mark it ready for review first.");
  if (pr.mergeable === "conflicting") blockers.push("The branch has conflicts with the base branch.");
  const warnings: string[] = [];
  if (sum.failed) warnings.push(`${sum.failed} check${sum.failed === 1 ? " is" : "s are"} failing.`);
  if (sum.done < sum.total) warnings.push("Some checks are still running.");
  if (detail.summary.pr?.reviewDecision === "changesRequested")
    warnings.push("A reviewer requested changes.");
  return (
    <Popover
      placement="bottom-end"
      width={340}
      trigger={
        <Button
          size="sm"
          tone={blockers.length ? "default" : "signal"}
          icon="merge"
          iconRight="chevronDown"
          action="pr.merge"
        >
          Merge
        </Button>
      }
    >
      {(close) => (
        <div className="flex flex-col gap-3 p-3.5">
          <div className="text-sm font-[650] text-text-1">Merge into {pr.baseRef}</div>
          {pr.mergeMethods.length > 1 && (
            <Segmented
              label="Merge method"
              size="sm"
              value={method}
              onChange={setMethod}
              options={pr.mergeMethods.map((m) => ({
                value: m,
                label: m === "merge" ? "Merge" : m === "squash" ? "Squash" : "Rebase",
              }))}
            />
          )}
          {blockers.map((b) => (
            <p key={b} className="flex gap-2 text-xs text-danger">
              <Icon name="lock" size={14} className="shrink-0" />
              {b}
            </p>
          ))}
          {warnings.map((w) => (
            <p key={w} className="flex gap-2 text-xs text-text-2">
              <Icon name="warning" size={14} className="shrink-0 text-signal-text" />
              {w}
            </p>
          ))}
          <Button
            tone="signal"
            icon="merge"
            disabled={blockers.length > 0}
            loading={busy}
            onClick={async (e) => {
              const el = e.currentTarget;
              setBusy(true);
              const r = await act(
                { type: "merge", itemId: detail.summary.id, method, expectedHead: pr.headSha },
                { asAccount: detail.actAs[0] ?? null },
              );
              setBusy(false);
              if (r) {
                sparkAt(el);
                close();
              }
            }}
          >
            {METHOD_LABEL[method]}
          </Button>
          <p className="text-xs text-text-3">
            Merges <span className="mono text-text-2">{pr.headSha.slice(0, 7)}</span>. If someone pushes in
            the meantime, GitHub refuses the merge.
          </p>
        </div>
      )}
    </Popover>
  );
}

export function ReviewButton({ detail }: { detail: ItemDetail }) {
  const [event, setEvent] = useState<ReviewEvent>("approve");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  if (detail.summary.kind !== "pr" || detail.summary.state !== "open") return null;
  const requested = detail.summary.pr?.reviewRequestedMe;
  return (
    <Popover
      placement="bottom-end"
      width={380}
      trigger={
        <Button
          size="sm"
          tone={requested ? "signal" : "default"}
          icon="approve"
          iconRight="chevronDown"
          action="pr.review"
        >
          Review
        </Button>
      }
    >
      {(close) => (
        <div className="flex flex-col gap-3 p-3.5">
          <div className="text-sm font-[650] text-text-1">Submit a review</div>
          <AttachArea
            rows={4}
            value={body}
            onChange={setBody}
            target={{
              host: detail.summary.host,
              fullName: detail.summary.repoFullName,
              write: detail.summary.can.write,
            }}
            onBrowser={() => void finishOnGitHub(`${detail.summary.url}/files`, body)}
            copies={!!body.trim()}
            placeholder={event === "approve" ? "Optional note" : "What should change?"}
          />
          <div role="radiogroup" aria-label="Review outcome" className="flex flex-col gap-1">
            {(
              [
                ["comment", "Comment", "Feedback without a verdict", "comment"],
                ["approve", "Approve", "Ready to merge", "approve"],
                ["requestChanges", "Request changes", "Needs work before merging", "changes"],
              ] as const
            ).map(([v, label, hint, icon]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={event === v}
                onClick={() => setEvent(v)}
                className={cn(
                  "flex items-center gap-3 rounded-sm px-2.5 py-2 text-left",
                  event === v ? "bg-hover shadow-[inset_0_0_0_1px_var(--line-2)]" : "hover:bg-hover",
                )}
              >
                <Icon
                  name={icon}
                  size={16}
                  className={
                    v === "approve" ? "text-open" : v === "requestChanges" ? "text-danger" : "text-text-3"
                  }
                />
                <span className="flex-1">
                  <span className="block text-sm font-[600] text-text-1">{label}</span>
                  <span className="block text-xs text-text-3">{hint}</span>
                </span>
                <span
                  className={cn(
                    "size-3.5 rounded-full shadow-[inset_0_0_0_1.5px_var(--line-3)]",
                    event === v && "shadow-[inset_0_0_0_4px_var(--signal)]",
                  )}
                />
              </button>
            ))}
          </div>
          <Button
            tone="signal"
            loading={busy}
            disabled={(event !== "approve" && !body.trim()) || pendingTokens(body).length > 0}
            onClick={async (e) => {
              const el = e.currentTarget;
              setBusy(true);
              const r = await act(
                { type: "review", itemId: detail.summary.id, event, body },
                { asAccount: detail.actAs[0] ?? null },
              );
              setBusy(false);
              if (r) {
                if (event === "approve") sparkAt(el);
                setBody("");
                close();
              }
            }}
          >
            Submit review
          </Button>
        </div>
      )}
    </Popover>
  );
}

interface Line {
  kind: "add" | "del" | "ctx" | "hunk";
  text: string;
  a?: number;
  b?: number;
}

function parsePatch(patch: string): Line[] {
  const out: Line[] = [];
  let a = 0;
  let b = 0;
  for (const raw of patch.split("\n")) {
    const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(raw);
    if (m) {
      a = Number(m[1]);
      b = Number(m[2]);
      out.push({ kind: "hunk", text: raw });
      continue;
    }
    if (raw.startsWith("+")) out.push({ kind: "add", text: raw.slice(1), b: b++ });
    else if (raw.startsWith("-")) out.push({ kind: "del", text: raw.slice(1), a: a++ });
    else if (raw.startsWith("\\")) continue;
    else out.push({ kind: "ctx", text: raw.slice(1), a: a++, b: b++ });
  }
  return out;
}

function FileBlock({ f }: { f: FileDiff }) {
  const [open, setOpen] = useState(f.additions + f.deletions < 400);
  const lines = useMemo(() => (f.patch ? parsePatch(f.patch) : []), [f.patch]);
  const html = useHighlighted(
    open ? f.path : null,
    lines.map((l) => (l.kind === "hunk" ? "" : l.text)),
  );
  return (
    <section className="overflow-hidden rounded-md shadow-[inset_0_0_0_1px_var(--line-1)]">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="chrome sticky top-0 z-[2] flex h-10 w-full items-center gap-2.5 bg-raised px-3 text-left hover:bg-[color-mix(in_oklab,var(--raised),var(--text-1)_4%)]"
      >
        <Icon
          name="chevronDown"
          size={14}
          className={cn("text-text-3 transition-transform duration-200", !open && "-rotate-90")}
        />
        <Icon name="file" size={15} className="text-text-3" />
        <span className="mono min-w-0 flex-1 truncate text-text-1">
          {f.previousPath && f.previousPath !== f.path ? (
            <>
              <span className="text-text-3">{f.previousPath} → </span>
              {f.path}
            </>
          ) : (
            f.path
          )}
        </span>
        {f.status !== "modified" && (
          <span className="rounded-xs px-1.5 text-[11px] font-[600] text-text-3 capitalize shadow-[inset_0_0_0_1px_var(--line-2)]">
            {f.status}
          </span>
        )}
        <span className="num text-xs text-open">+{f.additions}</span>
        <span className="num text-xs text-danger">−{f.deletions}</span>
      </button>
      {open &&
        (f.patch ? (
          <div className="diff selectable overflow-x-auto bg-sunken py-1">
            {lines.map((l, i) =>
              l.kind === "hunk" ? (
                <div key={i} className="diff-hunk">
                  {l.text}
                </div>
              ) : (
                <div
                  key={i}
                  className={cn(
                    "diff-line",
                    l.kind === "add" ? "diff-add" : l.kind === "del" ? "diff-del" : "diff-ctx",
                  )}
                >
                  <span>{l.a ?? ""}</span>
                  <span>{l.b ?? ""}</span>
                  {html?.[i] ? (
                    <span dangerouslySetInnerHTML={{ __html: html[i]! }} />
                  ) : (
                    <span>{l.text}</span>
                  )}
                </div>
              ),
            )}
          </div>
        ) : (
          <p className="bg-sunken px-4 py-3 text-xs text-text-3">
            GitHub doesn't show a diff for this file. It may be binary or too large.
          </p>
        ))}
    </section>
  );
}

export function FilesTab({ detail }: { detail: ItemDetail }) {
  const { data, isPending, error } = usePrFiles(detail.summary.id, true);
  if (isPending)
    return (
      <div className="flex flex-col gap-2">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    );
  if (error)
    return (
      <Empty
        icon="warning"
        title="Couldn't load the files"
        body={String((error as { message?: string }).message ?? error)}
      />
    );
  if (!data?.length) return <Empty icon="file" title="No changed files" />;
  const adds = data.reduce((n, f) => n + f.additions, 0);
  const dels = data.reduce((n, f) => n + f.deletions, 0);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3 text-sm text-text-2">
        <span>
          {data.length} {data.length === 1 ? "file" : "files"} changed
        </span>
        <span className="num text-open">+{adds}</span>
        <span className="num text-danger">−{dels}</span>
        <span className="flex h-2 flex-1 max-w-40 gap-px overflow-hidden rounded-full">
          <span className="bg-open" style={{ flex: adds || 0.001 }} />
          <span className="bg-danger" style={{ flex: dels || 0.001 }} />
        </span>
      </div>
      {data.map((f) => (
        <FileBlock key={f.path} f={f} />
      ))}
    </div>
  );
}
