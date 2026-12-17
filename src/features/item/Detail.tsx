import { useLayoutEffect, useRef, useState } from "react";
import { primaryKey } from "@/actions/registry";
import { run } from "@/actions/run";
import { repoLabel, useLook } from "@/app/look";
import { go } from "@/app/nav";
import type { ItemDetail, ItemSummary } from "@/bindings";
import { act } from "@/data/act";
import { useActAs } from "@/data/actAs";
import { useAccounts, useDetail, useHydrate, useIssueTypes } from "@/data/hooks";
import { findSummary } from "@/data/patch";
import { useNoteEdit } from "@/features/plan/data";
import { NoteCard } from "@/features/plan/NoteCard";
import { Icon } from "@/icons/Icon";
import { hueVars, issueTypeColor } from "@/lib/color";
import { planLabel } from "@/lib/day";
import { agoLong, fullDate, until } from "@/lib/time";
import { gsap } from "@/motion/gsap";
import { dur, flourish } from "@/motion/level";
import { Avatar, AvatarStack } from "@/ui/Avatar";
import { Button } from "@/ui/Button";
import { Combo } from "@/ui/Combo";
import { cn } from "@/ui/cx";
import { Empty, Skeleton } from "@/ui/Empty";
import { IconButton } from "@/ui/IconButton";
import { LabelChip } from "@/ui/LabelChip";
import { Popover } from "@/ui/Popover";
import { StatePill } from "@/ui/State";
import { Tooltip } from "@/ui/Tooltip";
import { Composer } from "./Composer";
import { skimming } from "./listref";
import * as ops from "./ops";
import { ChecksList, checksSummary, FilesTab, MergeButton, ReviewButton } from "./PrViews";
import { SubIssues } from "./SubIssues";
import { Timeline } from "./Timeline";

function ScrambleRef({ text }: { text: string }) {
  const el = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!el.current || !flourish() || skimming()) return;
    const tween = gsap.to(el.current, {
      duration: dur(0.5),
      scrambleText: { text, chars: "0123456789abcdef/#", speed: 0.6, revealDelay: 0.08 },
    });
    return () => {
      tween.kill();
      if (el.current) el.current.textContent = text;
    };
  }, [text]);
  return <span ref={el}>{text}</span>;
}

function Title({ item, editable }: { item: ItemSummary; editable: boolean }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(item.title);
  const save = async () => {
    const t = value.trim();
    setEditing(false);
    if (t && t !== item.title)
      await act({ type: "editItem", itemId: item.id, title: t, body: null }, { label: "Title saved" });
  };
  if (editing)
    return (
      <textarea
        autoFocus
        value={value}
        rows={Math.max(1, Math.ceil(value.length / 48))}
        onChange={(e) => setValue(e.target.value.replace(/\n/g, ""))}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void save();
          }
          if (e.key === "Escape") {
            setValue(item.title);
            setEditing(false);
          }
        }}
        className="selectable w-full resize-none rounded-sm bg-sunken px-2 py-1 -mx-2 text-[25px] leading-[1.15] font-[650] text-text-1 [font-stretch:72%] shadow-[inset_0_0_0_1px_var(--signal-line)] focus-visible:outline-none"
      />
    );
  return (
    <h2
      className={cn(
        "selectable text-[25px] leading-[1.15] font-[650] text-balance text-text-1 [font-stretch:72%]",
        editable && "cursor-text",
      )}
      onDoubleClick={() => {
        if (!editable) return;
        setValue(item.title);
        setEditing(true);
      }}
      title={editable ? "Double-click to rename" : undefined}
    >
      {item.title}
    </h2>
  );
}

function Fact({
  icon,
  label,
  action,
  children,
  empty,
  fixed,
}: {
  icon: "label" | "assign" | "milestone" | "shapes" | "calendar" | "note";
  label: string;
  action: string;
  children?: React.ReactNode;
  empty: string;
  fixed?: boolean;
}) {
  if (fixed)
    return children ? (
      <Tooltip label={`${label}, set by the maintainers`}>
        <span className="chrome flex min-h-7 min-w-0 items-center gap-2 px-1.5 py-0.5">
          <Icon name={icon} size={14} className="shrink-0 text-text-3" />
          {children}
        </span>
      </Tooltip>
    ) : null;
  return (
    <button
      type="button"
      data-action={action}
      onClick={() => run(action)}
      aria-label={label}
      className="group/fact chrome flex min-h-7 min-w-0 items-center gap-2 rounded-sm px-1.5 py-0.5 text-left hover:bg-hover"
    >
      <Icon name={icon} size={14} className="shrink-0 text-text-3 group-hover/fact:text-text-1" />
      {children ?? <span className="text-xs text-text-4 group-hover/fact:text-text-3">{empty}</span>}
    </button>
  );
}

function MoreMenu({ item }: { item: ItemSummary }) {
  const items = [
    { id: "item.unread", label: "Mark unread", icon: "unread" as const, keys: primaryKey("item.unread") },
    { id: "item.copy", label: "Copy link", icon: "link" as const, keys: primaryKey("item.copy") },
    { id: "item.copyRef", label: "Copy reference", icon: "copy" as const, keys: primaryKey("item.copyRef") },
    {
      id: "item.refresh",
      label: "Refresh from GitHub",
      icon: "refresh" as const,
      keys: primaryKey("item.refresh"),
    },
    item.following
      ? { id: "item.unfollow", label: "Stop following", icon: "bell" as const, keys: undefined }
      : { id: "item.follow", label: "Follow", icon: "bell" as const, keys: undefined },
    ...(item.snoozedUntil
      ? [{ id: "item.unsnooze", label: "Wake up now", icon: "bell" as const, keys: undefined }]
      : []),
    ...(item.state === "closed" && item.can.reopen
      ? [{ id: "item.reopen", label: "Reopen", icon: "undo" as const, keys: primaryKey("item.reopen") }]
      : []),
  ];
  return (
    <Popover placement="bottom-end" width={240} trigger={<IconButton icon="more" label="More" size="sm" />}>
      {(close) => (
        <Combo
          search={false}
          items={items.map((i) => ({ id: i.id, label: i.label, icon: i.icon, keys: i.keys }))}
          onSelect={(it) => {
            close();
            run(it.id);
          }}
        />
      )}
    </Popover>
  );
}

function Header({ item, detail }: { item: ItemSummary; detail: ItemDetail | undefined }) {
  const showOwner = useLook((l) => l.owner);
  const pr = item.pr;
  const checks = detail?.pr ? checksSummary(detail.pr.checks) : null;
  return (
    <header className="relative shrink-0 px-6 pt-5 pb-4" style={hueVars(item.repoHue)}>
      <span aria-hidden className="absolute inset-x-0 top-0 h-[2px] bg-repo-hue opacity-80" />
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-[linear-gradient(to_bottom,oklch(var(--hue-l)_var(--hue-c)_var(--hue)/0.07),transparent)]"
      />
      <div className="relative flex items-center gap-2">
        <button
          type="button"
          onClick={() => go({ q: `repo:${item.repoFullName}`, item: item.id }, { replace: true })}
          className="mono min-w-0 truncate text-[12px] hover:underline"
          title={`Show ${item.repoFullName}`}
        >
          <span className="repo-hue">
            <ScrambleRef text={`${repoLabel(item.repoFullName, showOwner)} #${item.number}`} />
          </span>
        </button>
        <span className="flex-1" />
        <IconButton
          icon="link"
          label="Copy link"
          tipKeys={primaryKey("item.copy")}
          size="sm"
          action="item.copy"
          onClick={() => run("item.copy")}
        />
        <IconButton
          icon="external"
          label="Open on GitHub"
          tipKeys={primaryKey("item.open")}
          size="sm"
          action="item.open"
          onClick={() => ops.openExternal(item.url)}
        />
        <MoreMenu item={item} />
        <IconButton
          icon="close"
          label="Close panel"
          tipKeys="escape"
          size="sm"
          onClick={() => go({ item: null })}
        />
      </div>
      <div className="relative mt-2">
        <Title key={item.id} item={item} editable={!!detail?.viewerCanUpdate} />
      </div>
      <div className="relative mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-text-2">
        <StatePill item={item} />
        <span>
          <b className="font-[600] text-text-1">{item.author?.login ?? "ghost"}</b> opened{" "}
          <span title={fullDate(item.createdAt)}>{agoLong(item.createdAt)}</span>
        </span>
        {item.snoozedUntil != null && (
          <span className="flex items-center gap-1 text-done">
            <Icon name="snooze" size={13} />
            back in {until(item.snoozedUntil)}
          </span>
        )}
        {pr && (
          <span className="mono flex min-w-0 items-center gap-1 text-[11.5px] text-text-3">
            <span className="truncate text-text-2">{pr.headRef}</span>
            <Icon name="forward" size={11} />
            <span className="text-text-2">{pr.baseRef}</span>
          </span>
        )}
        {pr && (
          <span className="num text-xs">
            <span className="text-open">+{pr.additions}</span>{" "}
            <span className="text-danger">−{pr.deletions}</span>
          </span>
        )}
        {checks && checks.total > 0 && (
          <span
            className={cn(
              "flex items-center gap-1 text-xs",
              checks.failed ? "text-danger" : checks.done < checks.total ? "text-pending" : "text-open",
            )}
          >
            <Icon name="checks" size={13} />
            {checks.failed ? `${checks.failed} failing` : checks.done < checks.total ? "running" : "passing"}
          </span>
        )}
      </div>
      <div className="relative mt-3 flex flex-wrap items-start gap-x-1 gap-y-1">
        <Fact icon="label" label="Labels" action="item.label" empty="Add labels" fixed={!item.can.triage}>
          {item.labels.length ? (
            <span className="flex flex-wrap gap-1">
              {item.labels.map((l) => (
                <LabelChip key={l.name} label={l} />
              ))}
            </span>
          ) : undefined}
        </Fact>
        <Fact icon="assign" label="Assignees" action="item.assign" empty="Assign" fixed={!item.can.triage}>
          {item.assignees.length ? (
            <span className="flex items-center gap-1.5 text-xs text-text-2">
              <AvatarStack actors={item.assignees} size={18} max={4} />
              {item.assignees.length === 1 && item.assignees[0]!.login}
            </span>
          ) : undefined}
        </Fact>
        <Fact
          icon="milestone"
          label="Milestone"
          action="item.milestone"
          empty="Milestone"
          fixed={!item.can.triage}
        >
          {item.milestone ? <span className="text-xs text-text-1">{item.milestone.title}</span> : undefined}
        </Fact>
        {item.kind === "issue" && <TypeFact item={item} />}
        <Fact icon="calendar" label="Plan" action="item.plan" empty="Plan">
          {item.plan?.day ? (
            <PlanFactText day={item.plan.day} hide={item.plan.hide} remindAt={item.plan.remindAt} />
          ) : undefined}
        </Fact>
        {!item.plan?.hasNote && <NoteFact id={item.id} />}
        {item.subIssues && (
          <span className="chrome flex h-7 items-center gap-1.5 px-1.5 text-xs text-text-2">
            <Icon name="tasks" size={14} className="text-text-3" />
            {item.subIssues.completed} of {item.subIssues.total} sub-issues
          </span>
        )}
        {detail && detail.actAs.length > 1 && <ActAs detail={detail} />}
      </div>
    </header>
  );
}

function PlanFactText({ day, hide, remindAt }: { day: string; hide: boolean; remindAt: number | null }) {
  const when = planLabel(day);
  return (
    <span
      className={cn(
        "flex items-center gap-1.5 text-xs",
        when.tone === "late"
          ? "text-danger"
          : when.tone === "today"
            ? "font-[600] text-signal-text"
            : "text-text-1",
      )}
    >
      {when.text}
      {hide && <span className="text-text-3">, hidden until then</span>}
      {remindAt != null && remindAt > Date.now() && (
        <Icon name="bell" size={12} className="text-text-3" aria-label="Reminder set" />
      )}
    </span>
  );
}

function NoteFact({ id }: { id: number }) {
  const editing = useNoteEdit((s) => s.id === id);
  if (editing) return null;
  return <Fact icon="note" label="Write a private note" action="item.note" empty="Note" />;
}

function TypeFact({ item }: { item: ItemSummary }) {
  const { data: types } = useIssueTypes(item.can.triage ? item.repoId : null);
  if (!item.issueType && !types?.length) return null;
  return (
    <Fact icon="shapes" label="Issue type" action="item.type" empty="Type" fixed={!item.can.triage}>
      {item.issueType ? (
        <span className="flex items-center gap-1.5 text-xs text-text-1">
          <span
            className="size-2 rounded-full"
            style={{ background: issueTypeColor(item.issueType.color) }}
          />
          {item.issueType.name}
        </span>
      ) : undefined}
    </Fact>
  );
}

function ActAs({ detail }: { detail: ItemDetail }) {
  const { data: accounts } = useAccounts();
  const chosen = useActAs((s) => s.byItem[detail.summary.id]) ?? detail.actAs[0];
  const options = (accounts ?? []).filter((a) => detail.actAs.includes(a.id));
  const current = options.find((a) => a.id === chosen);
  if (options.length < 2) return null;
  return (
    <Popover
      placement="bottom-start"
      width={260}
      trigger={
        <button
          type="button"
          className="chrome flex h-7 items-center gap-1.5 rounded-sm px-1.5 text-xs text-text-2 hover:bg-hover"
          aria-label="Choose the account that makes changes"
        >
          <span className="text-text-3">Acting as</span>
          {current && <Avatar actor={{ login: current.login, avatarUrl: current.avatarUrl }} size={16} />}
          <span className="text-text-1">{current?.login}</span>
          <Icon name="chevronDown" size={12} className="text-text-3" />
        </button>
      }
    >
      {(close) => (
        <Combo
          search={false}
          items={options.map((a) => ({
            id: String(a.id),
            label: a.login,
            hint: a.host,
            checked: a.id === chosen,
            lead: <Avatar actor={{ login: a.login, avatarUrl: a.avatarUrl }} size={18} />,
          }))}
          onSelect={(it) => {
            useActAs.getState().set(detail.summary.id, Number(it.id));
            close();
          }}
        />
      )}
    </Popover>
  );
}

function ActionBar({ item, detail }: { item: ItemSummary; detail: ItemDetail | undefined }) {
  const unread = item.unread !== "none";
  return (
    <div
      role="toolbar"
      aria-label="Item actions"
      className="chrome flex shrink-0 items-center gap-1.5 overflow-x-auto border-y border-line-1 px-6 py-2 [scrollbar-width:none]"
    >
      <Tooltip label="Marks it read and clears it from Unread">
        <Button
          size="sm"
          tone={unread ? "signal" : "default"}
          icon="sweep"
          action="item.sweep"
          keys={primaryKey("item.sweep")}
          onClick={() => run("item.sweep")}
        >
          Sweep
        </Button>
      </Tooltip>
      <Button
        size="sm"
        icon="reply"
        action="item.reply"
        keys={primaryKey("item.reply")}
        onClick={() => run("item.reply")}
      >
        Reply
      </Button>
      {item.state === "open" && item.can.close ? (
        <Button
          size="sm"
          icon="issueClosed"
          action="item.close"
          keys={primaryKey("item.close")}
          onClick={() => run("item.close")}
        >
          Close
        </Button>
      ) : item.state === "closed" && item.can.reopen ? (
        <Button
          size="sm"
          icon="undo"
          action="item.reopen"
          keys={primaryKey("item.reopen")}
          onClick={() => run("item.reopen")}
        >
          Reopen
        </Button>
      ) : null}
      <IconButton
        icon="snooze"
        label="Snooze"
        tipKeys={primaryKey("item.snooze")}
        size="sm"
        tone="default"
        action="item.snooze"
        onClick={() => run("item.snooze")}
      />
      {item.can.triage && (
        <>
          <IconButton
            icon="label"
            label="Labels"
            tipKeys={primaryKey("item.label")}
            size="sm"
            tone="default"
            action="item.label"
            onClick={() => run("item.label")}
          />
          <IconButton
            icon="assign"
            label="Assignees"
            tipKeys={primaryKey("item.assign")}
            size="sm"
            tone="default"
            action="item.assign"
            onClick={() => run("item.assign")}
          />
        </>
      )}
      {detail?.pr && (
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {item.pr?.draft && item.state === "open" && (item.can.write || detail.viewerDidAuthor) && (
            <Button size="sm" icon="prOpen" onClick={() => act({ type: "readyForReview", itemId: item.id })}>
              Ready for review
            </Button>
          )}
          <ReviewButton detail={detail} />
          <MergeButton detail={detail} />
        </span>
      )}
    </div>
  );
}

type Tab = "conversation" | "files" | "checks";

function ItemView({ id }: { id: number }) {
  const { data: detail, isPending, error } = useDetail(id);
  const fetching = useHydrate(detail);
  const cached = findSummary(id);
  const item = detail?.summary ?? cached;
  const [tab, setTab] = useState<Tab>("conversation");
  const scroll = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    scroll.current?.scrollTo({ top: 0 });
    if (!body.current || !flourish() || skimming()) return;
    gsap.fromTo(
      body.current,
      { autoAlpha: 0, y: 8 },
      { autoAlpha: 1, y: 0, duration: dur(0.3), ease: "sweep", clearProps: "transform,opacity,visibility" },
    );
  }, [id]);

  if (!item) {
    if (error)
      return (
        <Empty
          icon="warning"
          title="Couldn't open this item"
          body={String((error as { message?: string }).message ?? error)}
          className="h-full"
        />
      );
    return (
      <div className="flex flex-col gap-3 p-6">
        <Skeleton className="h-3 w-48" />
        <Skeleton className="h-7 w-4/5" />
        <Skeleton className="h-5 w-1/3" />
      </div>
    );
  }
  const isPr = item.kind === "pr";
  const tabs: { id: Tab; label: string; count?: number }[] = isPr
    ? [
        { id: "conversation", label: "Conversation", count: item.commentCount },
        { id: "files", label: "Files", count: item.pr?.changedFiles },
        { id: "checks", label: "Checks", count: detail?.pr?.checks.length },
      ]
    : [];
  return (
    <article aria-label={item.title} className="flex h-full min-w-0 flex-col">
      <div
        ref={scroll}
        data-detail-scroll
        tabIndex={-1}
        className="min-h-0 flex-1 overflow-y-auto outline-none"
      >
        <Header item={item} detail={detail} />
        <div className="sticky top-0 z-[6] bg-panel">
          <ActionBar item={item} detail={detail} />
          {isPr && (
            <div
              role="tablist"
              aria-label="Pull request"
              className="chrome flex gap-1 border-b border-line-1 px-5"
            >
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.id}
                  onClick={() => setTab(t.id)}
                  className={cn(
                    "relative flex h-9 items-center gap-1.5 px-2.5 text-sm font-[550] transition-colors",
                    tab === t.id
                      ? "text-text-1 after:absolute after:inset-x-2 after:bottom-0 after:h-[2px] after:rounded-full after:bg-signal"
                      : "text-text-3 hover:text-text-1",
                  )}
                >
                  {t.label}
                  {t.count != null && <span className="num text-xs text-text-3">{t.count}</span>}
                </button>
              ))}
            </div>
          )}
        </div>
        <div ref={body} className="px-6 pt-5 pb-8">
          {tab === "files" && detail ? (
            <FilesTab detail={detail} />
          ) : tab === "checks" && detail ? (
            <ChecksList detail={detail} />
          ) : detail ? (
            <>
              <NoteCard detail={detail} />
              <SubIssues detail={detail} />
              <Timeline detail={detail} />
              {fetching && (
                <p role="status" className="mt-4 flex items-center gap-2 pl-[11px] text-xs text-text-3">
                  <span className="size-1.5 animate-pulse rounded-full bg-signal" />
                  {detail.comments.length < item.commentCount
                    ? `Loading ${item.commentCount - detail.comments.length} more ${item.commentCount - detail.comments.length === 1 ? "comment" : "comments"} from GitHub`
                    : "Checking GitHub for the latest version"}
                </p>
              )}
            </>
          ) : isPending ? (
            <div className="flex flex-col gap-4">
              {[0, 1].map((i) => (
                <div key={i} className="flex gap-3">
                  <Skeleton className="size-8 rounded-full" />
                  <div className="flex flex-1 flex-col gap-2">
                    <Skeleton className="h-3 w-40" />
                    <Skeleton className="h-16 w-full" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <Empty
              icon="warning"
              title="Couldn't load the conversation"
              body={String((error as { message?: string })?.message ?? "")}
            />
          )}
        </div>
      </div>
      {tab === "conversation" && (
        <div className="shrink-0 border-t border-line-1 bg-panel px-6 pt-3 pb-4">
          <Composer item={item} />
        </div>
      )}
    </article>
  );
}

export function DetailPane({ id }: { id: number | null }) {
  if (id == null)
    return (
      <Empty
        icon="inbox"
        title="Pick something to read"
        body={
          <>
            Use <kbd className="kbd">J</kbd> and <kbd className="kbd">K</kbd> to move through the list,{" "}
            <kbd className="kbd">E</kbd> to sweep.
          </>
        }
        className="h-full"
      />
    );
  return <ItemView key={id} id={id} />;
}
