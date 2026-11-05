import { AnimatePresence, motion } from "motion/react";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import type { CloseReason } from "@/bindings/CloseReason";
import type { IssueSummary } from "@/bindings/IssueSummary";
import { openExternal } from "@/lib/api";
import { repoColor } from "@/lib/color";
import { useAuth, useDetail, useIssueActions, useReadActions } from "@/lib/queries";
import { agoLong, fullDate, snoozePresets } from "@/lib/time";
import { toast, useUi } from "@/stores/ui";
import { Avatar, Kbd, LabelChip, RepoDot, Skeleton, StatePill } from "@/ui/Bits";
import { Button, IconButton } from "@/ui/Button";
import { Icon } from "@/ui/icons";
import { Menu } from "@/ui/Popover";
import { AssigneeEditor } from "./AssigneeEditor";
import { Composer } from "./Composer";
import s from "./IssuePanel.module.css";
import { LabelEditor } from "./LabelEditor";
import { Timeline } from "./Timeline";

export function PanelPlaceholder() {
  return (
    <div className={s.panel}>
      <div className={s.empty}>
        <motion.div
          className={s.emptyInner}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <div className={s.emptyArt}>
            {[0, 1, 2].map((i) => (
              <motion.span
                key={i}
                className={s.emptyCard}
                style={{ top: i * 38, opacity: 1 - i * 0.28, scale: 1 - i * 0.04 }}
                animate={{ x: [0, i === 1 ? 10 : 0, 0] }}
                transition={{ duration: 2.4, repeat: Number.POSITIVE_INFINITY, delay: i * 0.3 }}
              />
            ))}
          </div>
          <div className={s.emptyTitle}>Pick an issue</div>
          <div>
            Everything you need to triage is right here: replies, reactions, labels, assignees.
          </div>
          <div className={s.keys}>
            <span>
              <Kbd>J</Kbd>
              <Kbd>K</Kbd> move
            </span>
            <span>
              <Kbd>Enter</Kbd> open
            </span>
            <span>
              <Kbd>E</Kbd> sweep
            </span>
            <span>
              <Kbd>?</Kbd> all keys
            </span>
          </div>
        </motion.div>
      </div>
    </div>
  );
}

function Header({
  summary,
  onClose,
  canUpdate,
  onRename,
}: {
  summary: IssueSummary;
  onClose: () => void;
  canUpdate: boolean;
  onRename: (title: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(summary.title);
  const { markUnread } = useReadActions();
  useEffect(() => setTitle(summary.title), [summary.title]);
  return (
    <div className={s.header} style={{ "--hue": repoColor(summary.repoFullName) } as CSSProperties}>
      <div className={s.crumbs}>
        <button
          type="button"
          className={s.crumb}
          onClick={() =>
            useUi.setState({
              lens: "open",
              query: `repo:${summary.repoFullName}`,
              viewId: null,
              focusIndex: 0,
            })
          }
          title="Show this repository"
        >
          <RepoDot fullName={summary.repoFullName} />
          {summary.repoOwner}/<b>{summary.repoName}</b>
        </button>
        <span className={s.num}>#{summary.number}</span>
        <div className={s.headActions}>
          <IconButton
            icon="eye"
            label="Mark unread"
            kbd="U"
            onClick={() => markUnread.mutate([summary.id])}
          />
          <IconButton
            icon="link"
            label="Copy link"
            onClick={() =>
              navigator.clipboard
                .writeText(summary.url)
                .then(() => toast({ tone: "success", title: "Link copied" }))
            }
          />
          <IconButton
            icon="external"
            label="Open on GitHub"
            kbd="O"
            onClick={() => openExternal(summary.url)}
          />
          <IconButton icon="x" label="Close panel" kbd="Esc" onClick={onClose} />
        </div>
      </div>
      <div className={s.titleWrap}>
        {editing ? (
          <input
            className={s.titleInput}
            value={title}
            autoFocus
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => {
              setEditing(false);
              if (title.trim() && title.trim() !== summary.title) onRename(title.trim());
              else setTitle(summary.title);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") {
                setTitle(summary.title);
                setEditing(false);
              }
            }}
          />
        ) : (
          <motion.h2
            key={summary.id}
            className={s.title}
            layoutId={`title-${summary.id}`}
            onDoubleClick={() => canUpdate && setEditing(true)}
            title={canUpdate ? "Double-click to rename" : undefined}
          >
            {summary.title}
          </motion.h2>
        )}
      </div>
      <div className={s.byline}>
        <StatePill state={summary.state} reason={summary.stateReason} />
        {summary.author && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Avatar login={summary.author.login} url={summary.author.avatarUrl} size={18} />
            <b>{summary.author.login}</b>
          </span>
        )}
        <span title={fullDate(summary.createdAt)}>opened {agoLong(summary.createdAt)}</span>
        <span>·</span>
        <span>
          {summary.commentCount} comment{summary.commentCount === 1 ? "" : "s"}
        </span>
        {summary.milestone && (
          <>
            <span>·</span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <Icon name="milestone" size={13} />
              {summary.milestone}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

export function IssuePanel({ id }: { id: string }) {
  const { data: detail, isLoading, isFetching, error } = useDetail(id);
  const { data: auth } = useAuth();
  const actions = useIssueActions(id);
  const { markSeen, snooze } = useReadActions();
  const editor = useUi((st) => st.editor);
  const editorNonce = useUi((st) => st.editorNonce);
  const openEditor = useUi((st) => st.openEditor);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [assigneesOpen, setAssigneesOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const viewer = auth?.viewer?.login ?? "";
  const readFor = useRef<string | null>(null);

  useEffect(() => {
    if (!detail || readFor.current === id) return;
    readFor.current = id;
    if (detail.summary.unread !== "none") markSeen.mutate([id]);
  }, [detail, id, markSeen]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [id]);

  useEffect(() => {
    if (!editorNonce || !editor) return;
    if (editor === "labels") setLabelsOpen(true);
    if (editor === "assignees") setAssigneesOpen(true);
    if (editor === "close" && detail) {
      if (detail.summary.state === "OPEN") actions.close.mutate("COMPLETED");
      else actions.reopen.mutate(undefined);
    }
    if (editor === "snooze") {
      const p = snoozePresets()[1];
      if (p) snooze.mutate({ ids: [id], until: p.until });
    }
    openEditor(null);
  }, [editorNonce]);

  const close = () => useUi.getState().select(null);

  if (error && !detail) {
    return (
      <div className={s.panel}>
        <div className={s.empty}>
          <div className={s.emptyInner}>
            <Icon name="warning" size={30} />
            <div className={s.emptyTitle}>Could not load this issue</div>
            <div>{(error as { message?: string }).message ?? "Unknown error"}</div>
            <Button variant="secondary" onClick={close}>
              Close
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className={s.panel}>
        <div className={s.loadingBody}>
          <Skeleton width={200} height={24} />
          <Skeleton width="80%" height={28} />
          <Skeleton width="55%" height={16} />
          <div style={{ height: 20 }} />
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} height={110} style={{ borderRadius: 12 }} />
          ))}
        </div>
      </div>
    );
  }

  const summary = detail.summary;
  const closed = summary.state === "CLOSED";
  const closeWith = (reason: CloseReason) => actions.close.mutate(reason);

  return (
    <motion.section
      className={s.panel}
      key={id}
      initial={{ opacity: 0, x: 24 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ type: "spring", stiffness: 380, damping: 34 }}
      aria-label="Issue"
    >
      <div className={s.scroll} ref={scrollRef}>
        <Header
          summary={summary}
          onClose={close}
          canUpdate={detail.viewerCanUpdate}
          onRename={(title) => actions.edit.mutate({ title, body: null })}
        />
        <div className={s.facts}>
          <span className={s.factKey}>
            <Icon name="tag" size={13} />
            Labels
          </span>
          <div className={s.factVal}>
            <AnimatePresence initial={false}>
              {summary.labels.map((l) => (
                <motion.span
                  key={l.name}
                  layout
                  initial={{ opacity: 0, scale: 0.7 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.7 }}
                  transition={{ type: "spring", stiffness: 600, damping: 30 }}
                >
                  <LabelChip
                    label={l}
                    large
                    onRemove={
                      detail.viewerCanUpdate
                        ? () => actions.labels.mutate({ add: [], remove: [l] })
                        : undefined
                    }
                  />
                </motion.span>
              ))}
            </AnimatePresence>
            <LabelEditor
              repoId={summary.repoId}
              current={summary.labels}
              open={labelsOpen}
              onOpenChange={setLabelsOpen}
              onApply={(add, remove) => actions.labels.mutate({ add, remove })}
              trigger={
                <button type="button" className={s.addChip}>
                  <Icon name="plus" size={12} stroke={2} />
                  {summary.labels.length ? "Edit" : "Add label"}
                  <Kbd>L</Kbd>
                </button>
              }
            />
          </div>
          <span className={s.factKey}>
            <Icon name="users" size={13} />
            Assignees
          </span>
          <div className={s.factVal}>
            <AnimatePresence initial={false}>
              {summary.assignees.map((a) => (
                <motion.span
                  key={a.login}
                  className={s.person}
                  layout
                  initial={{ opacity: 0, scale: 0.7 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.7 }}
                >
                  <Avatar login={a.login} url={a.avatarUrl} size={20} />
                  {a.login}
                </motion.span>
              ))}
            </AnimatePresence>
            <AssigneeEditor
              repoId={summary.repoId}
              current={summary.assignees}
              open={assigneesOpen}
              onOpenChange={setAssigneesOpen}
              onApply={(add, remove) => actions.assignees.mutate({ add, remove })}
              trigger={
                <button type="button" className={s.addChip}>
                  <Icon name="plus" size={12} stroke={2} />
                  {summary.assignees.length ? "Edit" : "Assign"}
                  <Kbd>A</Kbd>
                </button>
              }
            />
            {!summary.assignees.some((a) => a.login.toLowerCase() === viewer.toLowerCase()) &&
              viewer && (
                <Button
                  size="sm"
                  variant="ghost"
                  icon="user"
                  onClick={() =>
                    actions.assignees.mutate({
                      add: [
                        {
                          id: `login:${viewer}`,
                          login: viewer,
                          avatarUrl: auth?.viewer?.avatarUrl ?? "",
                        },
                      ],
                      remove: [],
                    })
                  }
                >
                  Assign yourself
                </Button>
              )}
          </div>
        </div>
        <div className={s.actionsRow}>
          {closed ? (
            <Button
              size="sm"
              variant="secondary"
              icon="issueOpen"
              busy={actions.reopen.isPending}
              onClick={() => actions.reopen.mutate(undefined)}
            >
              Reopen
            </Button>
          ) : (
            <Menu
              width={240}
              items={[
                {
                  key: "done",
                  label: "Close as completed",
                  icon: "issueDone",
                  kbd: "Shift+C",
                  onSelect: () => closeWith("COMPLETED"),
                },
                {
                  key: "np",
                  label: "Close as not planned",
                  icon: "issueSkip",
                  onSelect: () => closeWith("NOT_PLANNED"),
                },
                {
                  key: "dup",
                  label: "Close as duplicate",
                  icon: "copy",
                  onSelect: () => closeWith("DUPLICATE"),
                },
              ]}
              trigger={
                <Button
                  size="sm"
                  variant="secondary"
                  icon="issueDone"
                  trailing="chevronDown"
                  busy={actions.close.isPending}
                >
                  Close
                </Button>
              }
            />
          )}
          <Menu
            width={250}
            items={snoozePresets().map((p) => ({
              key: p.label,
              label: p.label,
              hint: p.hint,
              icon: "clock",
              onSelect: () => snooze.mutate({ ids: [id], until: p.until }),
            }))}
            trigger={
              <Button size="sm" variant="ghost" icon="clock" trailing="chevronDown">
                Snooze
              </Button>
            }
          />
          <Button
            size="sm"
            variant="ghost"
            icon="reply"
            onClick={() => useUi.getState().focusComposer()}
          >
            Reply
            <Kbd>C</Kbd>
          </Button>
          <span style={{ marginLeft: "auto" }} />
          {isFetching && !isLoading && (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                fontSize: "var(--fs-xs)",
                color: "var(--text-3)",
              }}
            >
              <Icon name="refresh" size={13} />
              syncing
            </span>
          )}
        </div>
        <div className={s.body}>
          <Timeline
            detail={detail}
            viewer={viewer}
            onReact={(subjectId, content, on) => actions.react.mutate({ subjectId, content, on })}
            onEditComment={(commentId, body) =>
              actions.editComment.mutateAsync({ commentId, body })
            }
            onDeleteComment={(commentId) => actions.deleteComment.mutate(commentId)}
            onEditBody={(body) => actions.edit.mutateAsync({ title: null, body })}
          />
        </div>
        {summary.locked ? (
          <div className={s.locked}>
            <Icon name="lock" size={16} />
            This conversation is locked. Only collaborators can comment.
          </div>
        ) : null}
      </div>
      <Composer
        issueId={id}
        repoId={summary.repoId}
        repoFullName={summary.repoFullName}
        closed={closed}
        busy={actions.comment.isPending}
        onSubmit={(body) => actions.comment.mutateAsync(body)}
        onCloseWith={(body) => {
          const run = () => actions.close.mutate("COMPLETED");
          if (body.trim()) actions.comment.mutateAsync(body).then(run);
          else run();
        }}
      />
    </motion.section>
  );
}
