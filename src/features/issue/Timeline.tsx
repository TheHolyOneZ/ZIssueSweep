import { motion } from "motion/react";
import { useMemo, useState } from "react";
import type { Comment } from "@/bindings/Comment";
import type { IssueDetail } from "@/bindings/IssueDetail";
import type { ReactionContent } from "@/bindings/ReactionContent";
import type { ReactionGroup } from "@/bindings/ReactionGroup";
import type { TimelineEvent } from "@/bindings/TimelineEvent";
import { openExternal } from "@/lib/api";
import { stripReplyMarker } from "@/lib/reply";
import { agoLong, fullDate } from "@/lib/time";
import { toast, useUi } from "@/stores/ui";
import { Avatar, LabelChip } from "@/ui/Bits";
import { Button, IconButton } from "@/ui/Button";
import { controlStyles } from "@/ui/Controls";
import { Icon, type IconName } from "@/ui/icons";
import { Menu } from "@/ui/Popover";
import { Markdown, openIssueLink } from "./Markdown";
import { ReactionPicker, Reactions } from "./Reactions";
import s from "./Timeline.module.css";

type Entry =
  | { kind: "comment"; at: string; comment: Comment }
  | { kind: "event"; at: string; event: TimelineEvent };

function eventIcon(e: TimelineEvent): IconName {
  switch (e.kind) {
    case "labeled":
    case "unlabeled":
      return "tag";
    case "assigned":
    case "unassigned":
      return "user";
    case "closed":
      return "issueDone";
    case "reopened":
      return "issueOpen";
    case "renamed":
      return "edit";
    case "crossReferenced":
      return "link";
    default:
      return "milestone";
  }
}

function EventRow({ event, viewer }: { event: TimelineEvent; viewer: string }) {
  const who = event.actor?.login ?? "someone";
  const you = who.toLowerCase() === viewer.toLowerCase();
  const actor = <b>{you ? "You" : who}</b>;
  let body: React.ReactNode = null;
  let tint: string | undefined;
  switch (event.kind) {
    case "labeled":
      body = (
        <>
          {actor} added <LabelChip label={event.label} />
        </>
      );
      break;
    case "unlabeled":
      body = (
        <>
          {actor} removed <LabelChip label={event.label} />
        </>
      );
      break;
    case "assigned":
      body =
        event.assignee?.login === event.actor?.login ? (
          <>{actor} self-assigned this</>
        ) : (
          <>
            {actor} assigned <b>{event.assignee?.login}</b>
          </>
        );
      break;
    case "unassigned":
      body = (
        <>
          {actor} unassigned <b>{event.assignee?.login}</b>
        </>
      );
      break;
    case "closed":
      tint = event.stateReason === "NOT_PLANNED" ? "var(--muted-state)" : "var(--done)";
      body = (
        <>
          {actor} closed this{" "}
          {event.stateReason === "NOT_PLANNED"
            ? "as not planned"
            : event.stateReason === "DUPLICATE"
              ? "as a duplicate"
              : "as completed"}
        </>
      );
      break;
    case "reopened":
      tint = "var(--open)";
      body = <>{actor} reopened this</>;
      break;
    case "renamed":
      body = (
        <>
          {actor} renamed from <s style={{ opacity: 0.7 }}>{event.previousTitle}</s> to{" "}
          <b>{event.currentTitle}</b>
        </>
      );
      break;
    case "crossReferenced":
      body = (
        <>
          {actor} mentioned this in{" "}
          <a
            href={event.sourceUrl}
            onClick={(e) => {
              e.preventDefault();
              openIssueLink(event.sourceUrl);
            }}
          >
            {event.isPullRequest ? "PR" : "issue"} {event.sourceRepo ? `${event.sourceRepo}` : ""}#
            {event.sourceNumber} {event.sourceTitle}
          </a>
        </>
      );
      break;
    case "milestoned":
      body = (
        <>
          {actor} added this to <b>{event.milestone}</b>
        </>
      );
      break;
  }
  return (
    <motion.div className={s.event} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }}>
      <span className={s.eventIcon}>
        <span style={tint ? { color: tint } : undefined}>
          <Icon name={eventIcon(event)} size={13} stroke={1.8} />
        </span>
      </span>
      <span className={s.eventText}>
        {body}
        <span className={s.time} title={fullDate(event.createdAt)}>
          {agoLong(event.createdAt)}
        </span>
      </span>
    </motion.div>
  );
}

function selectionWithin(el: HTMLElement | null): string {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !el) return "";
  const node = sel.anchorNode;
  return node && el.contains(node) ? sel.toString() : "";
}

export function CommentCard({
  id,
  author,
  association,
  createdAt,
  editedAt,
  html,
  body,
  reactions,
  mine,
  canEdit,
  canDelete,
  pending,
  isBody,
  replyTo,
  replyCount,
  flash,
  url,
  minimized,
  onReact,
  onReply,
  onEdit,
  onDelete,
  onJump,
}: {
  id: string;
  author: string | null;
  association: string | null;
  createdAt: string;
  editedAt: string | null;
  html: string;
  body: string;
  reactions: ReactionGroup[];
  mine: boolean;
  canEdit: boolean;
  canDelete: boolean;
  pending?: boolean;
  isBody?: boolean;
  replyTo?: Comment | null;
  replyCount?: number;
  flash?: boolean;
  url: string;
  minimized?: string | null;
  onReact: (content: ReactionContent, on: boolean) => void;
  onReply: (quote: string) => void;
  onEdit?: (body: string) => Promise<unknown>;
  onDelete?: () => void;
  onJump: (id: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(body);
  const [saving, setSaving] = useState(false);
  const [cardEl, setCardEl] = useState<HTMLDivElement | null>(null);
  const [showMin, setShowMin] = useState(false);
  const assoc =
    association && !["NONE", "FIRST_TIMER"].includes(association)
      ? association.replace("_", " ").toLowerCase()
      : null;
  return (
    <div className={s.item} id={`c-${id}`}>
      <div className={s.avatarCol}>
        <Avatar login={author ?? "?"} size={32} ring={mine} />
      </div>
      <motion.div
        className={s.card}
        ref={setCardEl}
        data-mine={mine}
        data-flash={flash}
        data-pending={pending}
        data-body={isBody}
        layout="position"
        initial={pending ? { opacity: 0, y: 12 } : false}
        animate={{ opacity: pending ? 0.6 : 1, y: 0 }}
      >
        <div className={s.cardHead}>
          <b>{author ?? "you"}</b>
          {mine && <span className={`${s.assoc} ${s.assocYou}`}>you</span>}
          {assoc && !mine && <span className={s.assoc}>{assoc}</span>}
          <span className={s.time} title={fullDate(createdAt)}>
            {isBody ? "opened " : ""}
            {pending ? "posting…" : agoLong(createdAt)}
          </span>
          {editedAt && <span className={s.edited}>· edited</span>}
          {!pending && (
            <div className={s.tools}>
              <ReactionPicker
                groups={reactions}
                onToggle={onReact}
                trigger={<IconButton small icon="smile" label="React" />}
              />
              <IconButton
                small
                icon="reply"
                label="Quote reply"
                onClick={() => onReply(selectionWithin(cardEl) || stripReplyMarker(body))}
              />
              <Menu
                placement="bottom-end"
                width={200}
                items={[
                  {
                    key: "copy",
                    label: "Copy link",
                    icon: "link",
                    onSelect: () =>
                      navigator.clipboard
                        .writeText(url)
                        .then(() => toast({ tone: "success", title: "Link copied" })),
                  },
                  {
                    key: "md",
                    label: "Copy Markdown",
                    icon: "copy",
                    onSelect: () => navigator.clipboard.writeText(stripReplyMarker(body)),
                  },
                  {
                    key: "gh",
                    label: "Open on GitHub",
                    icon: "external",
                    onSelect: () => openExternal(url),
                  },
                  ...(canEdit && onEdit
                    ? [
                        {
                          key: "edit",
                          label: "Edit",
                          icon: "edit" as const,
                          onSelect: () => {
                            setDraft(body);
                            setEditing(true);
                          },
                        },
                      ]
                    : []),
                  ...(canDelete && onDelete
                    ? [
                        { key: "d", divider: true, label: "" },
                        {
                          key: "del",
                          label: "Delete",
                          icon: "trash" as const,
                          danger: true,
                          onSelect: onDelete,
                        },
                      ]
                    : []),
                ]}
                trigger={<IconButton small icon="more" label="More" />}
              />
            </div>
          )}
        </div>
        {replyTo && (
          <button type="button" className={s.replyTo} onClick={() => onJump(replyTo.id)}>
            <Icon name="corner" size={12} />
            in reply to @{replyTo.author?.login ?? "comment"}
          </button>
        )}
        {editing ? (
          <div className={s.editBox}>
            <textarea
              className={controlStyles.textarea}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              autoFocus
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                  e.preventDefault();
                  (
                    e.currentTarget
                      .closest(`.${s.editBox}`)
                      ?.querySelector("[data-save]") as HTMLButtonElement | null
                  )?.click();
                }
                if (e.key === "Escape") setEditing(false);
              }}
            />
            <div className={s.editFoot}>
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant="primary"
                busy={saving}
                data-save
                onClick={async () => {
                  if (!onEdit) return;
                  setSaving(true);
                  try {
                    await onEdit(draft);
                    setEditing(false);
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                Save
              </Button>
            </div>
          </div>
        ) : minimized && !showMin ? (
          <div className={s.minimized}>
            Hidden as {minimized.toLowerCase().replace("_", " ")}.{" "}
            <Button size="sm" variant="ghost" onClick={() => setShowMin(true)}>
              Show
            </Button>
          </div>
        ) : (
          <div className={s.cardBody}>
            {pending ? (
              <p style={{ margin: 0, whiteSpace: "pre-wrap", color: "var(--text-2)" }}>
                {stripReplyMarker(body)}
              </p>
            ) : (
              <Markdown html={html} />
            )}
          </div>
        )}
        {!pending && (reactions.some((r) => r.count > 0) || !!replyCount) && (
          <div className={s.cardFoot}>
            <div className={s.footRow}>
              <Reactions groups={reactions} onToggle={onReact} compact />
              {!!replyCount && (
                <button
                  type="button"
                  className={s.replies}
                  onClick={() => onJump(`replies-of-${id}`)}
                >
                  <Icon name="reply" size={12} />
                  {replyCount} {replyCount === 1 ? "reply" : "replies"}
                </button>
              )}
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
}

export function Timeline({
  detail,
  viewer,
  onReact,
  onEditComment,
  onDeleteComment,
  onEditBody,
}: {
  detail: IssueDetail;
  viewer: string;
  onReact: (subjectId: string, content: ReactionContent, on: boolean) => void;
  onEditComment: (commentId: string, body: string) => Promise<unknown>;
  onDeleteComment: (commentId: string) => void;
  onEditBody: (body: string) => Promise<unknown>;
}) {
  const setReply = useUi((st) => st.setReply);
  const [flash, setFlash] = useState<string | null>(null);
  const byId = useMemo(() => new Map(detail.comments.map((c) => [c.id, c])), [detail.comments]);
  const replies = useMemo(() => {
    const map = new Map<string, Comment[]>();
    for (const c of detail.comments) {
      if (c.replyTo && byId.has(c.replyTo)) map.set(c.replyTo, [...(map.get(c.replyTo) ?? []), c]);
    }
    return map;
  }, [detail.comments, byId]);
  const entries = useMemo<Entry[]>(() => {
    const list: Entry[] = [
      ...detail.comments.map((comment) => ({
        kind: "comment" as const,
        at: comment.createdAt,
        comment,
      })),
      ...detail.timeline.map((event) => ({ kind: "event" as const, at: event.createdAt, event })),
    ];
    return list.sort((a, b) => a.at.localeCompare(b.at));
  }, [detail.comments, detail.timeline]);

  const jump = (target: string) => {
    let id = target;
    if (target.startsWith("replies-of-")) {
      const first = replies.get(target.slice("replies-of-".length))?.[0];
      if (!first) return;
      id = first.id;
    }
    document.getElementById(`c-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlash(id);
    setTimeout(() => setFlash(null), 1400);
  };

  const summary = detail.summary;
  return (
    <div className={s.timeline}>
      <CommentCard
        id={summary.id}
        author={summary.author?.login ?? null}
        association={null}
        createdAt={summary.createdAt}
        editedAt={null}
        html={detail.bodyHtml}
        body={detail.body}
        reactions={detail.reactions}
        mine={detail.viewerDidAuthor}
        canEdit={detail.viewerCanUpdate}
        canDelete={false}
        isBody
        url={summary.url}
        flash={flash === summary.id}
        onReact={(content, on) => onReact(summary.id, content, on)}
        onReply={(quote) =>
          setReply({
            issueId: summary.id,
            commentId: null,
            author: summary.author?.login ?? null,
            quote,
          })
        }
        onEdit={onEditBody}
        onJump={jump}
      />
      {entries.map((entry) =>
        entry.kind === "event" ? (
          <EventRow key={entry.event.id} event={entry.event} viewer={viewer} />
        ) : (
          <CommentCard
            key={entry.comment.id}
            id={entry.comment.id}
            author={entry.comment.author?.login ?? null}
            association={entry.comment.authorAssociation}
            createdAt={entry.comment.createdAt}
            editedAt={entry.comment.lastEditedAt}
            html={entry.comment.bodyHtml}
            body={entry.comment.body}
            reactions={entry.comment.reactions}
            mine={entry.comment.viewerDidAuthor}
            canEdit={entry.comment.viewerCanUpdate}
            canDelete={entry.comment.viewerCanDelete}
            pending={entry.comment.id.startsWith("pending-")}
            replyTo={entry.comment.replyTo ? (byId.get(entry.comment.replyTo) ?? null) : null}
            replyCount={replies.get(entry.comment.id)?.length}
            flash={flash === entry.comment.id}
            url={entry.comment.url}
            minimized={
              entry.comment.isMinimized ? (entry.comment.minimizedReason ?? "hidden") : null
            }
            onReact={(content, on) => onReact(entry.comment.id, content, on)}
            onReply={(quote) =>
              setReply({
                issueId: summary.id,
                commentId: entry.comment.id,
                author: entry.comment.author?.login ?? null,
                quote,
              })
            }
            onEdit={(body) => onEditComment(entry.comment.id, body)}
            onDelete={() => onDeleteComment(entry.comment.id)}
            onJump={jump}
          />
        ),
      )}
    </div>
  );
}
