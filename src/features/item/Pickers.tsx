import {
  autoUpdate,
  FloatingFocusManager,
  FloatingPortal,
  flip,
  offset,
  shift,
  useDismiss,
  useFloating,
  useInteractions,
} from "@floating-ui/react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { ctxFor, currentCtx } from "@/actions/run";
import { type Overlay, useUi } from "@/app/stores";
import type { Label } from "@/bindings";
import { act } from "@/data/act";
import { useAccounts, useIssueTypes, useMilestones, useUsers } from "@/data/hooks";
import { commands, errorMessage } from "@/data/ipc";
import { qk } from "@/data/keys";
import { toast } from "@/data/toasts";
import { PlanPicker } from "@/features/plan/PlanPicker";
import { issueTypeColor, randomLabelColor } from "@/lib/color";
import { shortDate, snoozePresets } from "@/lib/time";
import { gsap } from "@/motion/gsap";
import { dur, moving } from "@/motion/level";
import { Avatar } from "@/ui/Avatar";
import { Button } from "@/ui/Button";
import { Combo, type ComboItem } from "@/ui/Combo";
import * as ops from "./ops";

const ACTION: Partial<Record<NonNullable<Overlay>, string>> = {
  snooze: "item.snooze",
  labels: "item.label",
  assignees: "item.assign",
  close: "item.close",
  milestone: "item.milestone",
  issueType: "item.type",
  plan: "item.plan",
};

function visible(el: Element) {
  if (!el.getClientRects().length) return false;
  const check = (el as Element & { checkVisibility?: (o: object) => boolean }).checkVisibility;
  return check ? check.call(el, { checkOpacity: true, checkVisibilityCSS: true }) : true;
}

function findAnchor(action: string): Element | null {
  const all = [...document.querySelectorAll(`[data-action="${action}"]`)].filter(visible);
  const bulk = all.find((el) => el.closest('[aria-label="Bulk actions"]'));
  const session = all.find((el) => el.closest("[data-session]"));
  return bulk ?? session ?? all[0] ?? null;
}

type Ctx = ReturnType<typeof currentCtx>;

function LabelsPicker({ ctx, done }: { ctx: Ctx; done: () => void }) {
  const repoIds = [...new Set(ctx.items.map((i) => i.repoId))];
  const qc = useQueryClient();
  const results = useQueries({
    queries: repoIds.map((id) => ({
      queryKey: qk.labels(id),
      queryFn: () => commands.labelsList(id, false),
      staleTime: 300_000,
    })),
  });
  const [query, setQuery] = useState("");
  const [changes, setChanges] = useState<Map<string, boolean>>(new Map());
  const changesRef = useRef(changes);
  changesRef.current = changes;
  const labels = useMemo(() => {
    const m = new Map<string, Label>();
    for (const r of results)
      for (const l of r.data ?? []) if (!m.has(l.name.toLowerCase())) m.set(l.name.toLowerCase(), l);
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [results]);
  const has = (name: string) => {
    const c = changes.get(name.toLowerCase());
    if (c !== undefined) return c;
    return ctx.items.every((i) => i.labels.some((l) => l.name.toLowerCase() === name.toLowerCase()));
  };
  const some = (name: string) =>
    ctx.items.some((i) => i.labels.some((l) => l.name.toLowerCase() === name.toLowerCase()));
  useLayoutEffect(
    () => () => {
      const add: string[] = [];
      const remove: string[] = [];
      for (const [name, on] of changesRef.current) {
        const original = labels.find((l) => l.name.toLowerCase() === name)?.name ?? name;
        if (on) add.push(original);
        else remove.push(original);
      }
      if (add.length || remove.length) void ops.setLabels(ctx.targets, add, remove);
    },
    [],
  );
  const exact = labels.some((l) => l.name.toLowerCase() === query.trim().toLowerCase());
  const canCreate = ctx.items.every((i) => i.can.write);
  const items: ComboItem[] = [
    ...labels.map((l) => ({
      id: `l:${l.name}`,
      label: l.name,
      hint: !has(l.name) && some(l.name) ? "on some" : undefined,
      checked: has(l.name),
      lead: <span className="size-3 shrink-0 rounded-[3px]" style={{ background: `#${l.color}` }} />,
    })),
    ...(query.trim() && !exact && canCreate
      ? [{ id: "create", label: `Create “${query.trim()}”`, icon: "plus" as const, tone: "signal" as const }]
      : []),
  ];
  return (
    <Combo
      multi
      placeholder={canCreate ? "Filter or create labels" : "Filter labels"}
      query={query}
      onQuery={setQuery}
      items={items}
      empty={results.some((r) => r.isPending) ? "Loading labels" : "No labels in this repository"}
      footer={
        <span className="flex items-center justify-between">
          {repoIds.length > 1
            ? `Labels from ${repoIds.length} repositories`
            : "Changes apply when you close this"}
          <Button size="xs" tone="quiet" onClick={done}>
            Done
          </Button>
        </span>
      }
      onSelect={async (it) => {
        if (it.id === "create") {
          const name = query.trim();
          try {
            for (const id of repoIds) {
              const created = await commands.labelSave(id, null, {
                name,
                color: randomLabelColor(),
                description: null,
              });
              qc.setQueryData<Label[]>(qk.labels(id), (old) => [...(old ?? []), created]);
            }
            setChanges((c) => new Map(c).set(name.toLowerCase(), true));
            setQuery("");
          } catch (e) {
            toast.error("Couldn't create the label", errorMessage(e));
          }
          return;
        }
        const name = it.label;
        setChanges((c) => new Map(c).set(name.toLowerCase(), !has(name)));
      }}
      className="max-h-[420px]"
    />
  );
}

function AssigneesPicker({ ctx, done }: { ctx: Ctx; done: () => void }) {
  const repoId = ctx.items[0]?.repoId ?? null;
  const [query, setQuery] = useState("");
  const { data: users, isPending } = useUsers(repoId, query, false);
  const { data: accounts } = useAccounts();
  const me = accounts?.find((a) => a.host === ctx.items[0]?.host)?.login;
  const [changes, setChanges] = useState<Map<string, boolean>>(new Map());
  const changesRef = useRef(changes);
  changesRef.current = changes;
  useLayoutEffect(
    () => () => {
      const add: string[] = [];
      const remove: string[] = [];
      for (const [login, on] of changesRef.current) (on ? add : remove).push(login);
      if (add.length || remove.length) void ops.setAssignees(ctx.targets, add, remove);
    },
    [],
  );
  const has = (login: string) =>
    changes.get(login) ?? ctx.items.every((i) => i.assignees.some((a) => a.login === login));
  const current = [...new Set(ctx.items.flatMap((i) => i.assignees.map((a) => a.login)))];
  const pool = [
    ...new Map([
      ...current.map(
        (l) =>
          [
            l,
            {
              login: l,
              name: null,
              avatarUrl: ctx.items.flatMap((i) => i.assignees).find((a) => a.login === l)?.avatarUrl ?? "",
            },
          ] as const,
      ),
      ...(users ?? []).map((u) => [u.login, u] as const),
    ]).values(),
  ];
  pool.sort(
    (a, b) =>
      Number(b.login === me) - Number(a.login === me) ||
      Number(current.includes(b.login)) - Number(current.includes(a.login)),
  );
  return (
    <Combo
      multi
      filter={false}
      placeholder="Search people"
      query={query}
      onQuery={setQuery}
      empty={isPending ? "Loading people" : "No one matches"}
      items={pool.slice(0, 30).map((u) => ({
        id: u.login,
        label: u.login,
        hint: u.login === me ? "you" : (u.name ?? undefined),
        checked: has(u.login),
        lead: <Avatar actor={{ login: u.login, avatarUrl: u.avatarUrl }} size={20} />,
      }))}
      footer={
        <span className="flex items-center justify-between">
          Up to 10 people per item
          <Button size="xs" tone="quiet" onClick={done}>
            Done
          </Button>
        </span>
      }
      onSelect={(it) => setChanges((c) => new Map(c).set(it.id, !has(it.id)))}
      className="max-h-[420px]"
    />
  );
}

function IssueTypePicker({ ctx, done }: { ctx: Ctx; done: () => void }) {
  const repoIds = [...new Set(ctx.items.map((i) => i.repoId))];
  const repoId = repoIds.length === 1 ? repoIds[0]! : null;
  const { data: types, isPending, isError } = useIssueTypes(repoId);
  const [query, setQuery] = useState("");
  if (repoId == null)
    return (
      <p className="max-w-[280px] p-4 text-sm text-text-2">
        Issue types belong to one organization. Select issues from a single repository to set one.
      </p>
    );
  const current = ctx.items.length === 1 ? ctx.items[0]?.issueType?.id : undefined;
  return (
    <Combo
      placeholder="Pick an issue type"
      query={query}
      onQuery={setQuery}
      empty={
        isPending
          ? "Loading issue types"
          : isError
            ? "Couldn't load issue types"
            : "This repository has no issue types. Organizations set them up in their settings."
      }
      items={[
        ...(types?.length
          ? [{ id: "none", label: "No type", icon: "x" as const, checked: current === null }]
          : []),
        ...(types ?? []).map((t) => ({
          id: t.id,
          label: t.name,
          hint: t.description ?? undefined,
          lead: <span className="size-2.5 rounded-full" style={{ background: issueTypeColor(t.color) }} />,
          checked: t.id === current,
        })),
      ]}
      onSelect={async (it) => {
        done();
        const issueType = it.id === "none" ? null : ((types ?? []).find((t) => t.id === it.id) ?? null);
        await act(
          { type: "setIssueType", ids: ctx.targets, issueType },
          { label: issueType ? `Set to ${issueType.name}` : "Type cleared" },
        );
      }}
      className="max-h-[420px]"
    />
  );
}

function MilestonePicker({ ctx, done }: { ctx: Ctx; done: () => void }) {
  const repoIds = [...new Set(ctx.items.map((i) => i.repoId))];
  const repoId = repoIds.length === 1 ? repoIds[0]! : null;
  const { data: milestones, isPending } = useMilestones(repoId);
  const qc = useQueryClient();
  const [query, setQuery] = useState("");
  if (repoId == null)
    return (
      <p className="max-w-[280px] p-4 text-sm text-text-2">
        Milestones belong to one repository. Select items from a single repository to set one.
      </p>
    );
  const current = ctx.items[0]?.milestone?.id;
  const open = (milestones ?? []).filter((m) => m.state === "open");
  const exact = open.some((m) => m.title.toLowerCase() === query.trim().toLowerCase());
  const canCreate = ctx.items.every((i) => i.can.write);
  return (
    <Combo
      placeholder={canCreate ? "Pick or create a milestone" : "Pick a milestone"}
      query={query}
      onQuery={setQuery}
      empty={isPending ? "Loading milestones" : "No open milestones"}
      items={[
        { id: "none", label: "No milestone", icon: "x", checked: !current },
        ...open.map((m) => ({
          id: m.id,
          label: m.title,
          hint: m.dueOn ? `due ${shortDate(m.dueOn)}` : `${m.openCount} open`,
          icon: "milestone" as const,
          checked: m.id === current,
        })),
        ...(query.trim() && !exact && canCreate
          ? [
              {
                id: "create",
                label: `Create “${query.trim()}”`,
                icon: "plus" as const,
                tone: "signal" as const,
              },
            ]
          : []),
      ]}
      onSelect={async (it) => {
        let id: string | null = it.id === "none" ? null : it.id;
        if (it.id === "create") {
          try {
            const m = await commands.milestoneCreate(repoId, {
              title: query.trim(),
              dueOn: null,
              description: null,
            });
            void qc.invalidateQueries({ queryKey: qk.milestones(repoId) });
            id = m.id;
          } catch (e) {
            toast.error("Couldn't create the milestone", errorMessage(e));
            return;
          }
        }
        done();
        await act({ type: "setMilestone", ids: ctx.targets, milestoneId: id });
      }}
      className="max-h-[420px]"
    />
  );
}

function SnoozePicker({ ctx, done }: { ctx: Ctx; done: () => void }) {
  const [custom, setCustom] = useState("");
  const presets = snoozePresets();
  return (
    <div className="flex flex-col">
      <Combo
        search={false}
        items={presets.map((p) => ({ id: p.id, label: p.label, hint: p.hint, icon: "snooze" }))}
        onSelect={(it) => {
          const p = presets.find((x) => x.id === it.id);
          done();
          if (p) void ops.snooze(ctx.targets, p.until);
        }}
      />
      <form
        className="flex items-center gap-2 border-t border-line-1 p-2"
        onSubmit={(e) => {
          e.preventDefault();
          const t = new Date(custom).getTime();
          if (!Number.isFinite(t) || t <= Date.now()) {
            toast.error("Pick a time in the future");
            return;
          }
          done();
          void ops.snooze(ctx.targets, t);
        }}
      >
        <input
          type="datetime-local"
          aria-label="Snooze until"
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          className="h-7 min-w-0 flex-1 rounded-xs bg-sunken px-2 text-xs text-text-1 shadow-[inset_0_0_0_1px_var(--line-2)] [color-scheme:inherit]"
        />
        <Button size="xs" type="submit" disabled={!custom}>
          Snooze
        </Button>
      </form>
    </div>
  );
}

function ClosePicker({ ctx, done }: { ctx: Ctx; done: () => void }) {
  const open = ctx.items.filter((i) => i.state === "open");
  const prs = open.every((i) => i.kind === "pr");
  const ids = open.map((i) => i.id);
  const items: ComboItem[] = prs
    ? [{ id: "completed", label: "Close pull request", icon: "prClosed" }]
    : [
        {
          id: "completed",
          label: "Close as completed",
          hint: "Done, fixed or resolved",
          icon: "issueClosed",
        },
        {
          id: "notPlanned",
          label: "Close as not planned",
          hint: "Won't fix, stale or out of scope",
          icon: "notPlanned",
        },
        { id: "duplicate", label: "Close as duplicate", hint: "Already tracked elsewhere", icon: "copy" },
      ];
  return (
    <Combo
      search={false}
      items={items}
      onSelect={(it) => {
        done();
        void ops.close(ids, it.id as "completed" | "notPlanned" | "duplicate");
      }}
    />
  );
}

function Anchored({ kind }: { kind: NonNullable<Overlay> }) {
  const close = useUi((s) => s.close);
  const all = useMemo(currentCtx, []);
  const ctx = useMemo(() => ctxFor(ACTION[kind] ?? "", all), [kind, all]);
  const skipped = all.targets.length - ctx.targets.length;
  const arg = useUi((s) => s.overlayArg);
  const anchor = useMemo(
    () => (arg instanceof Element && arg.isConnected ? arg : findAnchor(ACTION[kind] ?? "")),
    [kind, arg],
  );
  const { refs, floatingStyles, context } = useFloating({
    transform: false,
    open: true,
    onOpenChange: (o) => !o && close(),
    placement: anchor ? "bottom-start" : "bottom",
    whileElementsMounted: autoUpdate,
    middleware: [offset(6), flip({ padding: 12 }), shift({ padding: 12, crossAxis: true })],
  });
  useLayoutEffect(() => {
    if (anchor) refs.setReference(anchor);
    else
      refs.setPositionReference({
        getBoundingClientRect: () => {
          const x = window.innerWidth / 2;
          const y = window.innerHeight * 0.18;
          return {
            x,
            y,
            width: 0,
            height: 0,
            top: y,
            left: x,
            right: x,
            bottom: y,
            toJSON: () => ({}),
          } as DOMRect;
        },
      });
  }, [anchor, refs]);
  const dismiss = useDismiss(context);
  const { getFloatingProps } = useInteractions([dismiss]);
  const panel = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!panel.current || !moving()) return;
    gsap.fromTo(
      panel.current,
      { autoAlpha: 0, y: -4, scale: 0.97 },
      {
        autoAlpha: 1,
        y: 0,
        scale: 1,
        duration: dur(0.18),
        ease: "sweep",
        clearProps: "transform,opacity,visibility",
      },
    );
  }, []);
  if (!ctx.targets.length) {
    queueMicrotask(close);
    return null;
  }
  const title = {
    snooze: "Snooze until",
    labels: "Labels",
    assignees: "Assignees",
    close: "Close",
    milestone: "Milestone",
    issueType: "Issue type",
    plan: "Plan for",
  }[kind as "snooze"];
  return (
    <FloatingPortal>
      <FloatingFocusManager context={context} modal={false} initialFocus={0} returnFocus>
        <div
          ref={(el) => {
            refs.setFloating(el);
            panel.current = el;
          }}
          style={floatingStyles}
          role="dialog"
          aria-label={title}
          className="z-[80] flex w-[300px] flex-col overflow-hidden rounded-md bg-raised shadow-lift ring-1 ring-line-2 outline-none"
          {...getFloatingProps()}
        >
          <div className="chrome flex h-8 shrink-0 items-center justify-between px-3 text-xs font-[600] text-text-3">
            {title}
            {ctx.targets.length > 1 && (
              <span className="num text-signal-text">{ctx.targets.length} items</span>
            )}
          </div>
          {skipped > 0 && (
            <p className="px-3 pb-1.5 text-xs text-text-3">
              Skips {skipped === 1 ? "1 item" : `${skipped} items`} where you don't have the access.
            </p>
          )}
          {kind === "labels" && <LabelsPicker ctx={ctx} done={close} />}
          {kind === "assignees" && <AssigneesPicker ctx={ctx} done={close} />}
          {kind === "milestone" && <MilestonePicker ctx={ctx} done={close} />}
          {kind === "issueType" && <IssueTypePicker ctx={ctx} done={close} />}
          {kind === "snooze" && <SnoozePicker ctx={ctx} done={close} />}
          {kind === "close" && <ClosePicker ctx={ctx} done={close} />}
          {kind === "plan" && <PlanPicker ctx={ctx} done={close} />}
        </div>
      </FloatingFocusManager>
    </FloatingPortal>
  );
}

export function ItemPickers() {
  const overlay = useUi((s) => s.overlay);
  if (!overlay || !ACTION[overlay]) return null;
  return <Anchored key={overlay} kind={overlay} />;
}
