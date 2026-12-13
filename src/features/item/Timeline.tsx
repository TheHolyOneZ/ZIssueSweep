import { useState } from "react";
import { useUi } from "@/app/stores";
import type { Comment, ItemDetail, Review, TimelineEvent } from "@/bindings";
import { act } from "@/data/act";
import { Icon, type IconName } from "@/icons/Icon";
import { stripReplyMarker } from "@/lib/reply";
import { agoLong, fullDate } from "@/lib/time";
import { Avatar } from "@/ui/Avatar";
import { Button } from "@/ui/Button";
import { confirm } from "@/ui/Confirm";
import { cn } from "@/ui/cx";
import { IconButton } from "@/ui/IconButton";
import { LabelChip } from "@/ui/LabelChip";
import { pendingTokens } from "./attach";
import { Markdown } from "./Markdown";
import { copyText, finishOnGitHub } from "./ops";
import { Reactions } from "./Reactions";
import { AttachArea } from "./useAttach";

type Entry =
  | { type: "comment"; at: number; c: Comment; index: number }
  | { type: "event"; at: number; e: TimelineEvent }
  | { type: "review"; at: number; r: Review };

function eventLine(e: TimelineEvent): { icon: IconName; text: React.ReactNode; tone?: string } {
  switch (e.kind) {
    case "labeled":
      return {
        icon: "label",
        text: (
          <>
            added <LabelChip label={e.label} />
          </>
        ),
      };
    case "unlabeled":
      return {
        icon: "label",
        text: (
          <>
            removed <LabelChip label={e.label} />
          </>
        ),
      };
    case "assigned":
      return {
        icon: "assign",
        text: (
          <>
            assigned <b className="font-[600] text-text-1">{e.assignee}</b>
          </>
        ),
      };
    case "unassigned":
      return {
        icon: "assign",
        text: (
          <>
            unassigned <b className="font-[600] text-text-1">{e.assignee}</b>
          </>
        ),
      };
    case "closed":
      return {
        icon: e.reason === "notPlanned" ? "notPlanned" : "issueClosed",
        tone: e.reason === "notPlanned" ? "text-idle" : "text-done",
        text:
          e.reason === "notPlanned"
            ? "closed this as not planned"
            : e.reason === "duplicate"
              ? "closed this as a duplicate"
              : "closed this as completed",
      };
    case "reopened":
      return { icon: "issueOpen", tone: "text-open", text: "reopened this" };
    case "renamed":
      return {
        icon: "edit",
        text: (
          <>
            renamed this from <s className="text-text-3">{e.from}</s> to{" "}
            <span className="text-text-1">{e.to}</span>
          </>
        ),
      };
    case "crossReferenced":
      return {
        icon: "link",
        text: (
          <>
            mentioned this in{" "}
            <span className="mono text-text-1">
              {e.source.repoFullName}#{e.source.number}
            </span>{" "}
            {e.source.title}
          </>
        ),
      };
    case "milestoned":
      return {
        icon: "milestone",
        text: (
          <>
            added this to <b className="font-[600] text-text-1">{e.title}</b>
          </>
        ),
      };
    case "demilestoned":
      return {
        icon: "milestone",
        text: (
          <>
            removed this from <b className="font-[600] text-text-1">{e.title}</b>
          </>
        ),
      };
    case "reviewRequested":
      return {
        icon: "eye",
        text: (
          <>
            asked <b className="font-[600] text-text-1">{e.reviewer}</b> for a review
          </>
        ),
      };
    case "merged":
      return {
        icon: "prMerged",
        tone: "text-done",
        text: (
          <>
            merged this
            {e.commit ? (
              <>
                {" "}
                in <span className="mono text-text-1">{e.commit.slice(0, 7)}</span>
              </>
            ) : null}
          </>
        ),
      };
    case "readyForReview":
      return { icon: "prOpen", tone: "text-open", text: "marked this ready for review" };
    case "convertedToDraft":
      return { icon: "prDraft", text: "turned this back into a draft" };
    case "forcePushed":
      return { icon: "branch", text: "force-pushed the branch" };
  }
}

function EventRow({ e }: { e: TimelineEvent }) {
  const line = eventLine(e);
  return (
    <div className="relative flex min-h-8 items-center gap-2.5 pl-[11px] text-[13px] text-text-2">
      <span
        className={cn(
          "relative z-[1] grid size-[22px] shrink-0 place-items-center rounded-full bg-panel shadow-[0_0_0_4px_var(--panel)]",
          line.tone ?? "text-text-3",
        )}
      >
        <Icon name={line.icon} size={14} />
      </span>
      <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
        <b className="font-[600] text-text-1">{e.actor ?? "Someone"}</b>
        {line.text}
        <span className="text-text-3" title={fullDate(e.at)}>
          {agoLong(e.at)}
        </span>
      </span>
    </div>
  );
}

function CommentBlock({
  detail,
  c,
  isBody,
  newMarker,
}: {
  detail: ItemDetail;
  c: Comment;
  isBody?: boolean;
  newMarker?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(c.body);
  const [busy, setBusy] = useState(false);
  const itemId = detail.summary.id;
  const uploading = pendingTokens(draft).length > 0;
  const save = async () => {
    if (uploading) return;
    setBusy(true);
    const r = isBody
      ? await act({ type: "editItem", itemId, title: null, body: draft })
      : await act({ type: "editComment", itemId, commentId: c.id, body: draft });
    setBusy(false);
    if (r) setEditing(false);
  };
  return (
    <article
      id={isBody ? "item-body" : `comment-${c.id}`}
      className={cn(
        "group/c relative flex gap-3 [content-visibility:auto] [contain-intrinsic-size:auto_160px]",
        c.pending && "opacity-60",
      )}
    >
      <Avatar actor={c.author} size={32} className="relative z-[1] mt-0.5 shadow-[0_0_0_4px_var(--panel)]" />
      <div
        className={cn(
          "min-w-0 flex-1 rounded-md bg-ground/50 px-4 pt-2.5 pb-3.5 shadow-[inset_0_0_0_1px_var(--line-1)]",
          c.viewerDidAuthor && "shadow-[inset_0_0_0_1px_var(--line-2)]",
          newMarker && "shadow-[inset_0_0_0_1px_var(--signal-line)]",
        )}
      >
        <header className="chrome flex h-7 items-center gap-2 text-[13px]">
          <b className="truncate font-[650] text-text-1">{c.author?.login ?? "ghost"}</b>
          {c.authorAssociation && c.authorAssociation !== "NONE" && (
            <span className="rounded-xs px-1.5 text-[11px] font-[600] text-text-3 capitalize shadow-[inset_0_0_0_1px_var(--line-2)]">
              {c.authorAssociation.toLowerCase()}
            </span>
          )}
          <span className="truncate text-text-3" title={fullDate(c.createdAt)}>
            {isBody ? "opened this" : "commented"} {agoLong(c.createdAt)}
          </span>
          {c.edited && <span className="text-text-4">edited</span>}
          {c.pending && <span className="text-signal-text">sending</span>}
          <span className="ml-auto flex items-center gap-0.5 opacity-0 transition-opacity duration-150 group-hover/c:opacity-100 focus-within:opacity-100">
            <IconButton
              icon="quote"
              label="Quote reply"
              size="xs"
              onClick={() =>
                useUi.getState().focusComposer({
                  commentId: isBody ? null : c.id,
                  author: c.author?.login ?? null,
                  quote: stripReplyMarker(c.body),
                })
              }
            />
            <IconButton icon="link" label="Copy link" size="xs" onClick={() => copyText(c.url)} />
            {c.viewerCanUpdate && (
              <IconButton
                icon="edit"
                label="Edit"
                size="xs"
                onClick={() => {
                  setDraft(c.body);
                  setEditing(true);
                }}
              />
            )}
            {c.viewerCanDelete && !isBody && (
              <IconButton
                icon="trash"
                label="Delete"
                size="xs"
                onClick={async () => {
                  if (
                    await confirm({
                      title: "Delete this comment?",
                      body: "It's removed from GitHub for everyone. This can't be undone.",
                      confirm: "Delete comment",
                      danger: true,
                    })
                  )
                    await act({ type: "deleteComment", itemId, commentId: c.id });
                }}
              />
            )}
          </span>
        </header>
        {editing ? (
          <div className="mt-2 flex flex-col gap-2">
            <AttachArea
              autoFocus
              value={draft}
              rows={Math.min(16, Math.max(4, draft.split("\n").length + 1))}
              onChange={setDraft}
              target={{
                host: detail.summary.host,
                fullName: detail.summary.repoFullName,
                write: detail.summary.can.write,
              }}
              onBrowser={() => void finishOnGitHub(c.url, draft)}
              copies={!!draft.trim()}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void save();
                }
                if (e.key === "Escape") setEditing(false);
              }}
            />
            <div className="flex justify-end gap-2">
              <Button size="sm" tone="quiet" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                tone="signal"
                keys="mod+enter"
                loading={busy}
                disabled={uploading}
                onClick={save}
              >
                Save
              </Button>
            </div>
          </div>
        ) : c.bodyHtml.trim() ? (
          <Markdown html={c.bodyHtml} className="mt-1" />
        ) : (
          <p className="mt-1 text-sm text-text-3 italic">No description.</p>
        )}
        {!editing && (
          <Reactions
            itemId={itemId}
            nodeId={detail.nodeId}
            subjectId={isBody ? detail.nodeId : c.id}
            groups={c.reactions}
          />
        )}
      </div>
    </article>
  );
}

function ReviewBlock({ r }: { r: Review }) {
  const look =
    r.state === "approved"
      ? { icon: "approve" as const, text: "approved these changes", tone: "text-open" }
      : r.state === "changesRequested"
        ? { icon: "changes" as const, text: "requested changes", tone: "text-danger" }
        : { icon: "eye" as const, text: "reviewed", tone: "text-text-3" };
  return (
    <div className="flex flex-col gap-2">
      <div className="relative flex min-h-8 items-center gap-2.5 pl-[11px] text-[13px] text-text-2">
        <span
          className={cn(
            "relative z-[1] grid size-[22px] place-items-center rounded-full bg-panel shadow-[0_0_0_4px_var(--panel)]",
            look.tone,
          )}
        >
          <Icon name={look.icon} size={14} />
        </span>
        <b className="font-[600] text-text-1">{r.author?.login ?? "ghost"}</b>
        {look.text}
        <span className="text-text-3" title={fullDate(r.submittedAt)}>
          {agoLong(r.submittedAt)}
        </span>
      </div>
      {r.bodyHtml.trim() && (
        <div className="ml-11 rounded-md bg-ground/50 px-4 py-3 shadow-[inset_0_0_0_1px_var(--line-1)]">
          <Markdown html={r.bodyHtml} />
        </div>
      )}
    </div>
  );
}

export function Timeline({ detail }: { detail: ItemDetail }) {
  const s = detail.summary;
  const body: Comment = {
    id: detail.nodeId,
    url: s.url,
    author: s.author,
    authorAssociation: null,
    body: detail.body,
    bodyHtml: detail.bodyHtml,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    edited: false,
    minimized: null,
    viewerCanUpdate: detail.viewerCanUpdate,
    viewerCanDelete: false,
    viewerDidAuthor: detail.viewerDidAuthor,
    reactions: detail.reactions,
    replyTo: null,
    pending: false,
  };
  const entries: Entry[] = [
    ...detail.comments.map((c, index) => ({ type: "comment" as const, at: c.createdAt, c, index })),
    ...detail.timeline.map((e) => ({ type: "event" as const, at: e.at, e })),
    ...detail.reviews.map((r) => ({ type: "review" as const, at: r.submittedAt, r })),
  ].sort((a, b) => a.at - b.at);
  const firstNew = s.newComments > 0 ? detail.comments.length - s.newComments : -1;
  return (
    <div className="relative flex flex-col gap-4">
      <span aria-hidden className="absolute top-4 bottom-4 left-[22px] w-px bg-line-1" />
      <CommentBlock detail={detail} c={body} isBody />
      {entries.map((en, idx) => {
        if (en.type === "event") return <EventRow key={`e-${en.e.kind}-${en.at}-${idx}`} e={en.e} />;
        if (en.type === "review") return <ReviewBlock key={en.r.id} r={en.r} />;
        const isFirstNew = en.index === firstNew;
        return (
          <div key={en.c.id} className="flex flex-col gap-4">
            {isFirstNew && (
              <div
                role="separator"
                className="relative flex items-center gap-3 pl-12"
                aria-label={`${s.newComments} new comments`}
              >
                <span className="h-px flex-1 bg-signal-line" />
                <span className="chrome text-xs font-[650] text-signal-text">
                  {s.newComments === 1 ? "1 new comment" : `${s.newComments} new comments`}
                </span>
                <span className="h-px w-6 bg-signal-line" />
              </div>
            )}
            <CommentBlock detail={detail} c={en.c} newMarker={firstNew >= 0 && en.index >= firstNew} />
          </div>
        );
      })}
    </div>
  );
}
