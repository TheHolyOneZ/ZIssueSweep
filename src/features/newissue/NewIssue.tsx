import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { go, useNav } from "@/app/nav";
import { useDrafts, useUi } from "@/app/stores";
import type { IssueTemplate, Permission, Repo, RepoHit, SimilarIssue } from "@/bindings";
import { queryClient } from "@/data/client";
import { useAccounts, useLabels, useMarkdown, useRepos } from "@/data/hooks";
import { commands, errorMessage } from "@/data/ipc";
import { qk } from "@/data/keys";
import { findSummary } from "@/data/patch";
import { toast } from "@/data/toasts";
import { hueFromName } from "@/features/inbox/Sidebar";
import { type AttachTarget, pendingTokens } from "@/features/item/attach";
import { Markdown } from "@/features/item/Markdown";
import { openExternal } from "@/features/item/ops";
import { AttachArea, useAttach } from "@/features/item/useAttach";
import { Icon } from "@/icons/Icon";
import { hueVars, labelVars } from "@/lib/color";
import { ago } from "@/lib/time";
import { Button } from "@/ui/Button";
import { Combo, type ComboItem, score } from "@/ui/Combo";
import { Checkbox, Field, Segmented, TextArea, TextInput } from "@/ui/Controls";
import { cn } from "@/ui/cx";
import { Dialog } from "@/ui/Dialog";
import { Popover } from "@/ui/Popover";
import { stateLook } from "@/ui/State";
import {
  compactCount,
  type FieldValue,
  type FormValues,
  formBody,
  githubNewIssueUrl,
  initialValues,
  isForm,
  missing,
} from "./form";

interface Target {
  host: string;
  fullName: string;
  repoId: number | null;
  description: string | null;
  permission: Permission | null;
  stars: number | null;
  hue: number | null;
}

interface Draft {
  target: Target;
  template: string | null;
  title: string;
  body: string;
  values: FormValues;
}

const DRAFT_KEY = "new-issue";
const BLANK = "__blank__";
const TRIAGE: Permission[] = ["triage", "write", "maintain", "admin"];
const WRITE: Permission[] = ["write", "maintain", "admin"];

const fromRepo = (r: Repo): Target => ({
  host: r.host,
  fullName: r.fullName,
  repoId: r.id,
  description: r.description,
  permission: r.permission,
  stars: null,
  hue: r.hue,
});

const fromHit = (h: RepoHit): Target => ({
  host: h.host,
  fullName: h.fullName,
  repoId: h.repoId,
  description: h.description,
  permission: h.permission,
  stars: h.stars,
  hue: null,
});

function readDraft(raw: string | undefined): Draft | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Draft;
    return d?.target?.fullName ? d : null;
  } catch {
    return null;
  }
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function RepoSwatch({ target }: { target: Pick<Target, "fullName" | "hue"> }) {
  return (
    <span
      className="size-2.5 shrink-0 rounded-[3px] bg-repo-hue"
      style={hueVars(target.hue ?? hueFromName(target.fullName))}
    />
  );
}

function Stars({ n }: { n: number }) {
  return (
    <span className="num flex shrink-0 items-center gap-1 text-xs text-text-3" title={`${n} stars`}>
      <Icon name="star" size={12} />
      {compactCount(n)}
    </span>
  );
}

function RepoPicker({
  target,
  onPick,
  host,
}: {
  target: Target | null;
  onPick: (t: Target) => void;
  host: string;
}) {
  const { data: repos } = useRepos();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const debounced = useDebounced(q.trim(), 320);
  const remote = useQuery({
    queryKey: ["zis", "repoSearch", host, debounced],
    queryFn: () => commands.repoSearch(host, debounced),
    enabled: open && debounced.length >= 2,
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });
  const local = useMemo(
    () => (repos ?? []).filter((r) => r.hasIssues && !r.isArchived && !r.excluded && r.present),
    [repos],
  );
  const items = useMemo<ComboItem[]>(() => {
    const term = q.trim();
    const mine = (
      term
        ? local
            .map((r) => ({ r, s: Math.max(score(r.fullName, term), score(r.name, term)) }))
            .filter((x) => x.s > 0)
            .sort((a, b) => b.s - a.s)
            .map((x) => x.r)
        : [...local].sort((a, b) => Number(b.pinned) - Number(a.pinned))
    ).slice(0, term ? 8 : 40);
    const seen = new Set(mine.map((r) => r.fullName.toLowerCase()));
    const out: ComboItem[] = mine.map((r) => ({
      id: `local:${r.id}`,
      label: r.fullName,
      group: "Your repositories",
      hint: r.onlyMine ? "your threads" : undefined,
      lead: <RepoSwatch target={r} />,
      checked: target?.repoId === r.id,
    }));
    if (term.length >= 2 && remote.data && debounced === term)
      for (const h of remote.data) {
        if (seen.has(h.fullName.toLowerCase())) continue;
        out.push({
          id: `hit:${h.fullName}`,
          label: h.fullName,
          group: "On GitHub",
          hint: h.description ?? undefined,
          lead: <Icon name="globe" size={14} className="shrink-0 text-text-3" />,
          trail: <Stars n={h.stars} />,
          disabled: !h.hasIssues || h.isArchived,
          checked: target?.fullName === h.fullName,
        });
      }
    return out;
  }, [q, local, remote.data, debounced, target]);
  const searching = q.trim().length >= 2 && (remote.isFetching || debounced !== q.trim());
  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) setQ("");
      }}
      width={560}
      trigger={
        <button
          type="button"
          data-repo-picker
          autoFocus={!target}
          className={cn(
            "group/rp flex w-full items-center gap-3 rounded-md px-3 text-left transition-shadow",
            "bg-sunken shadow-[inset_0_0_0_1px_var(--line-2)] hover:shadow-[inset_0_0_0_1px_var(--line-3)]",
            "data-[open]:shadow-[inset_0_0_0_1px_var(--signal-line),0_0_0_3px_var(--signal-soft)]",
            target ? "min-h-14 py-2.5" : "h-12",
          )}
        >
          {target ? (
            <>
              <RepoSwatch target={target} />
              <span className="min-w-0 flex-1">
                <span className="mono block truncate text-[15px] text-text-1">{target.fullName}</span>
                {target.description && (
                  <span className="mt-0.5 block truncate text-xs text-text-3">{target.description}</span>
                )}
              </span>
              {target.stars != null && target.stars > 0 && <Stars n={target.stars} />}
              <span className="flex shrink-0 items-center gap-1 text-xs font-[550] text-text-3 group-hover/rp:text-text-1">
                Change
                <Icon name="chevronDown" size={13} />
              </span>
            </>
          ) : (
            <>
              <Icon name="search" size={16} className="text-text-3" />
              <span className="flex-1 text-sm text-text-3">Find a repository or paste a GitHub link</span>
              <Icon name="chevronDown" size={14} className="text-text-3" />
            </>
          )}
        </button>
      }
    >
      {(closePop) => (
        <Combo
          placeholder="Search your repositories and GitHub"
          items={items}
          filter={false}
          query={q}
          onQuery={setQ}
          empty={
            searching
              ? "Searching GitHub"
              : q.trim().length < 2
                ? "Type a name, owner/name or a GitHub link"
                : "No repository matches"
          }
          footer={
            remote.isError ? (
              <span className="text-danger">{errorMessage(remote.error)}</span>
            ) : searching ? (
              "Searching GitHub"
            ) : q.trim().length < 2 ? (
              "Type two letters or more to search all of GitHub, or paste a repository link."
            ) : undefined
          }
          onSelect={(it) => {
            if (it.id.startsWith("local:")) {
              const r = local.find((x) => `local:${x.id}` === it.id);
              if (r) onPick(fromRepo(r));
            } else {
              const h = remote.data?.find((x) => `hit:${x.fullName}` === it.id);
              if (h) onPick(fromHit(h));
            }
            closePop();
          }}
          className="max-h-[420px]"
        />
      )}
    </Popover>
  );
}

function TemplateTabs({
  templates,
  blankAllowed,
  current,
  onPick,
}: {
  templates: IssueTemplate[];
  blankAllowed: boolean;
  current: string | null;
  onPick: (file: string) => void;
}) {
  const options = [
    ...templates.map((t) => ({ id: t.file, label: t.name })),
    ...(blankAllowed ? [{ id: BLANK, label: "Blank issue" }] : []),
  ];
  return (
    <div role="radiogroup" aria-label="Template" className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = o.id === current;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onPick(o.id)}
            className={cn(
              "chrome flex h-8 items-center gap-1.5 rounded-sm px-3 text-sm font-[550] transition-[background-color,color,box-shadow] duration-150 [font-stretch:94%]",
              on
                ? "bg-raised text-text-1 shadow-[inset_0_0_0_1px_var(--signal-line)]"
                : "text-text-3 shadow-[inset_0_0_0_1px_var(--line-2)] hover:text-text-1 hover:shadow-[inset_0_0_0_1px_var(--line-3)]",
            )}
          >
            <Icon name={o.id === BLANK ? "edit" : "file"} size={13} />
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function SimilarList({
  hits,
  loading,
  following,
  onFollow,
}: {
  hits: SimilarIssue[];
  loading: boolean;
  following: Set<number>;
  onFollow: (s: SimilarIssue) => void;
}) {
  if (!hits.length) return null;
  return (
    <section
      aria-label="Similar issues"
      data-similar
      className={cn(
        "relative mt-2 rounded-md bg-sunken/70 py-2 pr-2 pl-4 shadow-[inset_0_0_0_1px_var(--line-1)] transition-opacity",
        loading && "opacity-60",
      )}
    >
      <span aria-hidden className="absolute top-3 bottom-3 left-0 w-[2px] rounded-full bg-line-3" />
      <h3 className="chrome flex items-center gap-2 pb-1 text-xs font-[600] text-text-2">
        Already reported?
        <span className="font-[450] text-text-3">These look close. Following one keeps you posted.</span>
      </h3>
      <ul className="flex flex-col">
        {hits.map((s) => {
          const look = stateLook("issue", s.state, s.stateReason);
          const on = following.has(s.number) || s.itemId != null;
          return (
            <li
              key={s.number}
              className="group/sim flex min-h-9 items-center gap-2.5 rounded-sm px-1.5 hover:bg-hover"
            >
              <Icon
                name={look.icon}
                size={15}
                className={cn("shrink-0", look.color)}
                aria-label={look.label}
              />
              <span className="mono shrink-0 text-xs text-text-3">#{s.number}</span>
              <button
                type="button"
                onClick={() => void openExternal(s.url)}
                className="min-w-0 flex-1 truncate text-left text-sm text-text-1 hover:underline"
                title={`Open #${s.number} on GitHub`}
              >
                {s.title}
              </button>
              {s.commentCount > 0 && (
                <span className="num flex shrink-0 items-center gap-1 text-xs text-text-3">
                  <Icon name="comment" size={12} />
                  {s.commentCount}
                </span>
              )}
              <span className="num w-9 shrink-0 text-right text-xs text-text-4">{ago(s.updatedAt)}</span>
              {on ? (
                <span className="flex h-7 w-[86px] shrink-0 items-center justify-center gap-1 text-xs font-[550] text-text-3">
                  <Icon name="check" size={12} />
                  {s.itemId != null && !following.has(s.number) ? "In your list" : "Following"}
                </span>
              ) : (
                <Button
                  size="sm"
                  tone="quiet"
                  icon="bell"
                  className="w-[86px] shrink-0"
                  onClick={() => onFollow(s)}
                >
                  Follow
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function FormFields({
  template,
  values,
  setValue,
  errors,
  attachTo,
  onBrowser,
}: {
  template: IssueTemplate;
  values: FormValues;
  setValue: (id: string, v: FieldValue) => void;
  errors: Set<string>;
  attachTo: AttachTarget | null;
  onBrowser: () => void;
}) {
  return (
    <div className="flex flex-col gap-5">
      {template.fields.map((f) => {
        const err = errors.has(f.id)
          ? f.kind === "checkboxes"
            ? "Tick the required boxes"
            : "Required"
          : null;
        const label = (
          <span className="flex items-center gap-1.5">
            {f.label}
            {f.required && <span className="text-xs font-[450] text-text-3">required</span>}
          </span>
        );
        const hint = f.description ? (
          <span className="selectable whitespace-pre-line">{f.description}</span>
        ) : undefined;
        if (f.kind === "markdown") return f.value ? <TemplateNote key={f.id} text={f.value} /> : null;
        if (f.kind === "input")
          return (
            <Field key={f.id} label={label} hint={hint} error={err}>
              <TextInput
                data-form-field={f.id}
                value={(values[f.id] as string) ?? ""}
                placeholder={f.placeholder ?? undefined}
                invalid={!!err}
                onChange={(e) => setValue(f.id, e.target.value)}
              />
            </Field>
          );
        if (f.kind === "textarea" && !f.render)
          return (
            <Field key={f.id} label={label} hint={hint} error={err}>
              <AttachArea
                data-form-field={f.id}
                rows={4}
                value={(values[f.id] as string) ?? ""}
                placeholder={f.placeholder ?? undefined}
                onChange={(v) => setValue(f.id, v)}
                target={attachTo}
                onBrowser={onBrowser}
                className={cn(err && "shadow-[inset_0_0_0_1px_var(--danger)]")}
              />
            </Field>
          );
        if (f.kind === "textarea")
          return (
            <Field key={f.id} label={label} hint={hint} error={err}>
              <TextArea
                data-form-field={f.id}
                rows={5}
                value={(values[f.id] as string) ?? ""}
                placeholder={f.placeholder ?? "Paste it here. It's wrapped as code for you."}
                onChange={(e) => setValue(f.id, e.target.value)}
                className={cn("mono text-[12px]", err && "shadow-[inset_0_0_0_1px_var(--danger)]")}
              />
            </Field>
          );
        if (f.kind === "dropdown") {
          const picked = (values[f.id] as string[]) ?? [];
          return (
            <Field key={f.id} label={label} hint={hint} error={err}>
              <div role="group" aria-label={f.label} className="flex flex-wrap gap-1.5">
                {f.options.map((o) => {
                  const on = picked.includes(o.label);
                  return (
                    <button
                      key={o.label}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        setValue(
                          f.id,
                          f.multiple
                            ? on
                              ? picked.filter((p) => p !== o.label)
                              : [...picked, o.label]
                            : on
                              ? []
                              : [o.label],
                        )
                      }
                      className={cn(
                        "chrome flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-[550] transition-[background-color,color,box-shadow] duration-150",
                        on
                          ? "bg-signal-soft text-signal-text shadow-[inset_0_0_0_1px_var(--signal-line)]"
                          : "text-text-2 shadow-[inset_0_0_0_1px_var(--line-2)] hover:text-text-1 hover:shadow-[inset_0_0_0_1px_var(--line-3)]",
                      )}
                    >
                      {on && <Icon name="check" size={11} weight={2.4} />}
                      {o.label}
                    </button>
                  );
                })}
              </div>
            </Field>
          );
        }
        const ticks = (values[f.id] as boolean[]) ?? [];
        return (
          <Field key={f.id} label={label} hint={hint} error={err}>
            <div className="flex flex-col gap-2">
              {f.options.map((o, i) => (
                // biome-ignore lint/a11y/noStaticElementInteractions: the whole line toggles its checkbox, the checkbox itself stays the keyboard target
                // biome-ignore lint/a11y/useKeyWithClickEvents: the checkbox inside handles the keyboard
                <div
                  key={o.label}
                  className="flex cursor-default items-start gap-2.5 text-sm text-text-1"
                  onClick={() =>
                    setValue(
                      f.id,
                      ticks.map((t, k) => (k === i ? !t : t)),
                    )
                  }
                >
                  <Checkbox
                    label={o.label}
                    checked={!!ticks[i]}
                    onChange={(v) =>
                      setValue(
                        f.id,
                        ticks.map((t, k) => (k === i ? v : t)),
                      )
                    }
                    className="mt-0.5"
                  />
                  <span>
                    {o.label}
                    {o.required && <span className="ml-1.5 text-xs text-text-3">required</span>}
                  </span>
                </div>
              ))}
            </div>
          </Field>
        );
      })}
    </div>
  );
}

function TemplateNote({ text }: { text: string }) {
  const { data } = useMarkdown(text, null, true);
  return (
    <div className="rounded-md bg-raised/60 px-4 py-3 text-sm text-text-2 shadow-[inset_0_0_0_1px_var(--line-1)]">
      {data ? <Markdown html={data} className="prose-sm" /> : <p className="whitespace-pre-line">{text}</p>}
    </div>
  );
}

function Description({
  body,
  setBody,
  repoId,
  attachTo,
  onBrowser,
}: {
  body: string;
  setBody: (v: string) => void;
  repoId: number | null;
  attachTo: AttachTarget | null;
  onBrowser: () => void;
}) {
  const [mode, setMode] = useState<"write" | "preview">("write");
  const attach = useAttach({ value: body, onChange: setBody, target: attachTo, onBrowser });
  const { data: html, isFetching } = useMarkdown(body, repoId, mode === "preview");
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <span className="text-sm font-[550] text-text-1">Description</span>
        <Segmented
          size="sm"
          label="Description mode"
          value={mode}
          onChange={setMode}
          options={[
            { value: "write", label: "Write" },
            { value: "preview", label: "Preview" },
          ]}
        />
      </div>
      {mode === "write" ? (
        <AttachArea
          aria-label="Description"
          rows={9}
          value={body}
          onChange={setBody}
          target={attachTo}
          onBrowser={onBrowser}
          attach={attach}
          placeholder="What happened, what you expected, and the steps to get there"
        />
      ) : (
        <div className="min-h-[188px] rounded-sm bg-sunken px-4 py-3 shadow-[inset_0_0_0_1px_var(--line-2)]">
          {body.trim() ? (
            html ? (
              <Markdown html={html} className={cn("text-sm", isFetching && "opacity-70")} />
            ) : (
              <p className="text-sm text-text-3">Rendering</p>
            )
          ) : (
            <p className="text-sm text-text-3">Nothing to preview yet.</p>
          )}
        </div>
      )}
      {!attach.refused && (
        <span className="text-xs text-text-3">
          {attachTo && !attachTo.write
            ? "Markdown works like on GitHub. GitHub only takes screenshots from apps where you have write access, so use Finish on GitHub for those."
            : "Markdown works like on GitHub. Paste or drop screenshots to add them."}
        </span>
      )}
    </div>
  );
}

function Body() {
  const close = useUi((s) => s.close);
  const { data: repos } = useRepos();
  const { data: accounts } = useAccounts();
  const host = useMemo(() => {
    const hosts = (accounts ?? []).filter((a) => a.enabled).map((a) => a.host);
    return hosts.includes("github.com") ? "github.com" : (hosts[0] ?? "github.com");
  }, [accounts]);
  const saved = useDrafts((s) => s.drafts[DRAFT_KEY]);
  const setDraft = useDrafts((s) => s.set);
  const clearDraft = useDrafts((s) => s.clear);
  const initial = useRef<Draft | null>(readDraft(saved));
  const route = useNav.getState().route;
  const guess = useMemo<Target | null>(() => {
    const list = (repos ?? []).filter((r) => r.hasIssues && !r.isArchived && !r.excluded);
    const fromItem = route.item != null ? findSummary(route.item)?.repoId : undefined;
    const fromQ = /repo:([\w.-]+\/[\w.-]+)/.exec(route.q)?.[1];
    const r =
      list.find((x) => x.id === fromItem) ??
      list.find((x) => x.fullName === fromQ) ??
      (initial.current ? undefined : list.find((x) => x.pinned && TRIAGE.includes(x.permission ?? "read")));
    return r ? fromRepo(r) : null;
  }, [repos, route.item, route.q]);
  const [restored, setRestored] = useState(!!initial.current);
  const [target, setTarget] = useState<Target | null>(initial.current?.target ?? null);
  useEffect(() => {
    if (!target && guess && !initial.current) setTarget(guess);
  }, [guess, target]);
  const [template, setTemplate] = useState<string | null>(initial.current?.template ?? null);
  const [title, setTitle] = useState(initial.current?.title ?? "");
  const [body, setBody] = useState(initial.current?.body ?? "");
  const [values, setValues] = useState<FormValues>(initial.current?.values ?? {});
  const [labels, setLabels] = useState<string[]>([]);
  const [errors, setErrors] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [following, setFollowing] = useState<Set<number>>(new Set());
  const titleRef = useRef<HTMLInputElement>(null);

  const templates = useQuery({
    queryKey: ["zis", "templates", target?.host, target?.fullName],
    queryFn: () => commands.issueTemplates(target?.host ?? null, target?.fullName ?? ""),
    enabled: !!target,
    staleTime: 10 * 60_000,
    retry: 1,
  });
  const list = templates.data?.templates ?? [];
  const blankAllowed = templates.data?.blankAllowed ?? true;
  const chosen = list.find((t) => t.file === template) ?? null;

  const canTriage = !!target && TRIAGE.includes(target.permission ?? "read");

  useEffect(() => {
    const data = templates.data;
    if (!data || template != null) return;
    const first = data.templates[0];
    setTemplate(first ? first.file : BLANK);
    if (!first) return;
    setValues(isForm(first) ? initialValues(first) : {});
    setTitle((cur) => (cur.trim() ? cur : (first.title ?? "")));
    setBody((cur) => (cur.trim() ? cur : (first.body ?? "")));
    if (canTriage && first.labels.length) setLabels(first.labels);
  }, [templates.data, template, canTriage]);

  const { data: repoLabels } = useLabels(canTriage ? (target?.repoId ?? null) : null);

  const similarText = useDebounced(title.replace(/^\s*\[[^\]]*\]:?\s*/, "").trim(), 450);
  const similar = useQuery({
    queryKey: ["zis", "similar", target?.host, target?.fullName, similarText],
    queryFn: () => commands.issuesSimilar(target?.host ?? null, target?.fullName ?? "", similarText),
    enabled: !!target && similarText.length >= 6,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
    retry: false,
  });

  useEffect(() => {
    if (!target) return;
    const t = setTimeout(() => {
      const draft: Draft = { target, template, title, body, values };
      const typed =
        (title.trim() && title !== chosen?.title) ||
        (body.trim() && body !== chosen?.body) ||
        Object.values(values).some((v) => (typeof v === "string" ? v.trim() : v.some((x) => x === true)));
      if (!typed) clearDraft(DRAFT_KEY);
      else setDraft(DRAFT_KEY, JSON.stringify(draft));
    }, 300);
    return () => clearTimeout(t);
  }, [target, template, title, body, values, chosen, setDraft, clearDraft]);

  function pickTarget(next: Target) {
    if (next.fullName === target?.fullName && next.host === target?.host) return;
    setTarget(next);
    setTemplate(null);
    setValues({});
    setLabels([]);
    setErrors(new Set());
    setFollowing(new Set());
    if (chosen?.title && title === chosen.title) setTitle("");
    if (chosen?.body && body === chosen.body) setBody("");
    requestAnimationFrame(() => titleRef.current?.focus());
  }

  function pickTemplate(file: string) {
    const prev = chosen;
    const next = list.find((t) => t.file === file) ?? templates.data?.templates.find((t) => t.file === file);
    setTemplate(file);
    setErrors(new Set());
    setValues(next && isForm(next) ? initialValues(next) : {});
    setTitle((cur) => {
      const stale = !cur.trim() || (prev?.title != null && cur === prev.title);
      return stale ? (next?.title ?? "") : cur;
    });
    setBody((cur) => {
      const stale = !cur.trim() || (prev?.body != null && cur === prev.body);
      return stale ? (next?.body ?? "") : cur;
    });
    if (canTriage && next?.labels.length) setLabels(next.labels);
  }

  const form = isForm(chosen) ? chosen : null;
  const finalBody = form ? formBody(form, values) : body;
  const ready =
    !!target &&
    !!title.trim() &&
    title.trim() !== chosen?.title?.trim() &&
    pendingTokens(finalBody).length === 0;
  const attachTo: AttachTarget | null = target && {
    host: target.host,
    fullName: target.fullName,
    write: WRITE.includes(target.permission ?? "read"),
  };

  const submit = async () => {
    if (!target || !ready || busy) return;
    if (form) {
      const miss = missing(form, values);
      setErrors(new Set(miss));
      if (miss.length) {
        document.querySelector<HTMLElement>(`[data-form-field="${miss[0]}"]`)?.focus();
        toast.error("A few answers are missing", "The template marks them as required.");
        return;
      }
    }
    setBusy(true);
    try {
      const created = await commands.createIssue({
        repoId: target.repoId,
        host: target.host,
        repoFullName: target.fullName,
        title: title.trim(),
        body: finalBody,
        labels: canTriage ? labels : [],
        assignees: [],
        milestoneId: null,
        template: chosen?.name ?? null,
      });
      clearDraft(DRAFT_KEY);
      void queryClient.invalidateQueries({ queryKey: qk.items() });
      void queryClient.invalidateQueries({ queryKey: qk.repos() });
      toast.ok("Issue opened", `${created.repoFullName} #${created.number}`);
      close();
      go({ section: "inbox", lens: "created", q: "", view: null, item: created.id });
    } catch (e) {
      toast.error("Couldn't open the issue", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const follow = async (s: SimilarIssue) => {
    try {
      const item = await commands.itemFollowLink(s.url);
      setFollowing((f) => new Set(f).add(s.number));
      void queryClient.invalidateQueries({ queryKey: qk.items() });
      void queryClient.invalidateQueries({ queryKey: qk.repos() });
      toast.ok("Following", `${item.repoFullName} #${item.number} is in your lists now.`);
    } catch (e) {
      toast.error("Couldn't follow that issue", errorMessage(e));
    }
  };

  const finishOnGitHub = () => {
    if (!target) return;
    void openExternal(
      githubNewIssueUrl({
        host: target.host,
        fullName: target.fullName,
        title,
        template: chosen,
        body,
        values,
      }),
    );
  };

  const discard = () => {
    clearDraft(DRAFT_KEY);
    initial.current = null;
    setRestored(false);
    setTarget(guess);
    setTemplate(null);
    setTitle("");
    setBody("");
    setValues({});
    setLabels([]);
    setErrors(new Set());
    setFollowing(new Set());
  };

  const setValue = (id: string, v: FieldValue) => {
    setValues((cur) => ({ ...cur, [id]: v }));
    if (errors.has(id)) setErrors((e) => new Set([...e].filter((x) => x !== id)));
  };

  return (
    <form
      className="flex flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          void submit();
        }
      }}
    >
      <div className="flex flex-col gap-5 px-5 pt-1 pb-5">
        <div className="flex flex-col gap-2">
          <RepoPicker target={target} onPick={pickTarget} host={host} />
          {target && !canTriage && (
            <p className="flex items-start gap-2 text-xs text-text-3">
              <Icon name="info" size={13} className="mt-px shrink-0" />
              {chosen?.labels.length
                ? `You're opening this as an outside reporter. GitHub adds this template's labels (${chosen.labels.join(", ")}) and the maintainers handle the rest.`
                : "You're opening this as an outside reporter. The maintainers add labels and assignees."}
            </p>
          )}
        </div>

        {target && templates.isLoading && (
          <p className="text-xs text-text-3" aria-live="polite">
            Looking for this repository's issue templates
          </p>
        )}
        {target && templates.isError && (
          <p className="flex items-center gap-2 text-xs text-text-3">
            Couldn't load the issue templates. You can still write a blank issue.
            <button
              type="button"
              className="font-[550] text-text-1 hover:underline"
              onClick={() => void templates.refetch()}
            >
              Try again
            </button>
          </p>
        )}
        {target && (list.length > 0 || (templates.data?.contactLinks.length ?? 0) > 0) && (
          <div className="flex flex-col gap-2">
            {list.length > 0 && (
              <TemplateTabs
                templates={list}
                blankAllowed={blankAllowed}
                current={template}
                onPick={pickTemplate}
              />
            )}
            {chosen?.about && <p className="text-xs text-text-3">{chosen.about}</p>}
            {!!templates.data?.contactLinks.length && (
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {templates.data.contactLinks.map((l) => (
                  <button
                    key={l.url}
                    type="button"
                    onClick={() => void openExternal(l.url)}
                    title={l.about ?? l.url}
                    className="flex items-center gap-1 text-xs font-[550] text-text-2 hover:text-text-1 hover:underline"
                  >
                    <Icon name="external" size={12} />
                    {l.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div>
          <Field label="Title">
            <TextInput
              ref={titleRef}
              autoFocus={!!target}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="What's wrong or what should change?"
            />
          </Field>
          <SimilarList
            hits={similarText.length >= 6 ? (similar.data ?? []) : []}
            loading={similar.isFetching}
            following={following}
            onFollow={(s) => void follow(s)}
          />
        </div>

        {form ? (
          <FormFields
            template={form}
            values={values}
            setValue={setValue}
            errors={errors}
            attachTo={attachTo}
            onBrowser={finishOnGitHub}
          />
        ) : (
          <Description
            body={body}
            setBody={setBody}
            repoId={target?.repoId ?? null}
            attachTo={attachTo}
            onBrowser={finishOnGitHub}
          />
        )}

        {canTriage && !!repoLabels?.length && (
          <Field label="Labels">
            <div className="flex flex-wrap gap-1.5">
              {repoLabels.slice(0, 24).map((l) => {
                const on = labels.includes(l.name);
                return (
                  <button
                    key={l.name}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setLabels((ls) => (on ? ls.filter((x) => x !== l.name) : [...ls, l.name]))}
                    className={`label-chip ${on ? "text-text-1 ring-2 ring-signal" : "opacity-70 hover:opacity-100"}`}
                    style={labelVars(l.color)}
                  >
                    {l.name}
                  </button>
                );
              })}
            </div>
          </Field>
        )}
      </div>

      <footer className="chrome sticky bottom-0 flex items-center gap-2 border-t border-line-1 bg-panel px-5 py-3">
        <Button tone="quiet" icon="external" onClick={finishOnGitHub} disabled={!target}>
          Finish on GitHub
        </Button>
        {restored && (
          <Button tone="quiet" icon="trash" onClick={discard}>
            Discard draft
          </Button>
        )}
        <span className="flex-1" />
        <Button tone="quiet" onClick={close}>
          Cancel
        </Button>
        <Button tone="signal" type="submit" icon="plus" keys="mod+enter" loading={busy} disabled={!ready}>
          Open issue
        </Button>
      </footer>
    </form>
  );
}

export function NewIssue() {
  const open = useUi((s) => s.overlay === "newIssue");
  const close = useUi((s) => s.close);
  return (
    <Dialog
      open={open}
      onClose={close}
      title="New issue"
      description="Open it on any repository you can reach, including ones you've never touched."
      width={760}
      align="top"
      bodyClassName="px-0 pb-0"
    >
      <Body />
    </Dialog>
  );
}
