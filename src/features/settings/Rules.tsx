import { useEffect, useState } from "react";
import type { CloseReason, Rule, RuleAction, RuleDryRun } from "@/bindings";
import { useRules } from "@/data/hooks";
import { commands, errorMessage } from "@/data/ipc";
import { toast } from "@/data/toasts";
import { Icon } from "@/icons/Icon";
import { tokenize } from "@/lib/query";
import { agoLong } from "@/lib/time";
import { Button } from "@/ui/Button";
import { confirm } from "@/ui/Confirm";
import { Field, Segmented, Switch, TextInput } from "@/ui/Controls";
import { cn } from "@/ui/cx";
import { Dialog } from "@/ui/Dialog";
import { Empty } from "@/ui/Empty";
import { NumberField, Select } from "@/ui/Fields";
import { IconButton } from "@/ui/IconButton";
import { StateIcon } from "@/ui/State";
import { Section } from "./Settings";

function describeAction(a: RuleAction): string {
  switch (a.action) {
    case "markRead":
      return "sweep it";
    case "snooze":
      return `snooze for ${a.hours} h`;
    case "muteRepo":
      return "mute the repository";
    case "notify":
      return "notify me";
    case "addLabel":
      return `label ${a.name}`;
    case "assign":
      return `assign ${a.login}`;
    case "close":
      return a.reason === "notPlanned" ? "close as not planned" : "close it";
    case "plan":
      return a.inDays === 0
        ? "plan it for today"
        : `plan it ${a.inDays === 1 ? "for tomorrow" : `in ${a.inDays} days`}${a.hide ? ", hidden until then" : ""}`;
  }
}

const ACTION_KINDS: { value: RuleAction["action"]; label: string; remote?: boolean }[] = [
  { value: "markRead", label: "Sweep it" },
  { value: "snooze", label: "Snooze" },
  { value: "notify", label: "Notify me" },
  { value: "muteRepo", label: "Mute the repository" },
  { value: "plan", label: "Plan it" },
  { value: "addLabel", label: "Add a label", remote: true },
  { value: "assign", label: "Assign someone", remote: true },
  { value: "close", label: "Close it", remote: true },
];

function blankAction(kind: RuleAction["action"]): RuleAction {
  switch (kind) {
    case "snooze":
      return { action: "snooze", hours: 24 };
    case "addLabel":
      return { action: "addLabel", name: "" };
    case "assign":
      return { action: "assign", login: "" };
    case "close":
      return { action: "close", reason: "notPlanned" };
    case "plan":
      return { action: "plan", inDays: 0, hide: false };
    default:
      return { action: kind } as RuleAction;
  }
}

function Editor({ rule, onClose }: { rule: Rule | null; onClose: () => void }) {
  const [draft, setDraft] = useState<Rule | null>(rule);
  const [dry, setDry] = useState<RuleDryRun | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setDraft(rule), [rule]);
  useEffect(() => {
    if (!draft) return;
    setDry(null);
    const t = setTimeout(() => {
      void commands
        .ruleDryRun(draft)
        .then(setDry)
        .catch((e) => setDry({ count: 0, sample: [], error: errorMessage(e) }));
    }, 350);
    return () => clearTimeout(t);
  }, [draft?.query, draft?.scope, draft]);
  if (!draft) return null;
  const invalid = tokenize(draft.query).find((t) => !t.valid);
  const remote = draft.actions.some((a) => ACTION_KINDS.find((k) => k.value === a.action)?.remote);
  const setAction = (i: number, a: RuleAction) =>
    setDraft({ ...draft, actions: draft.actions.map((x, j) => (j === i ? a : x)) });
  const save = async () => {
    setBusy(true);
    try {
      await commands.ruleSave(draft);
      toast.ok(draft.id ? "Rule saved" : "Rule created");
      onClose();
    } catch (e) {
      toast.error("Couldn't save the rule", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={draft.id ? "Edit rule" : "New rule"}
      description="Rules run after every sweep on the items that changed. Each rule runs at most once per item version."
      width={640}
      footer={
        <>
          <Button tone="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button
            tone="signal"
            loading={busy}
            disabled={!draft.name.trim() || !draft.actions.length || !!invalid}
            onClick={save}
          >
            Save rule
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <Field label="Name">
          <TextInput
            autoFocus
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            placeholder="Sweep dependency bumps"
          />
        </Field>
        <div className="flex gap-6">
          <Field label="Applies to">
            <Segmented
              label="Applies to"
              value={draft.scope}
              onChange={(scope) => setDraft({ ...draft, scope })}
              options={[
                { value: "issues", label: "Issues" },
                { value: "pulls", label: "Pull requests" },
                { value: "all", label: "Both" },
              ]}
            />
          </Field>
          <Field label="When">
            <Segmented
              label="When"
              value={draft.trigger}
              onChange={(trigger) => setDraft({ ...draft, trigger })}
              options={[
                { value: "newItem", label: "It's new" },
                { value: "anyUpdate", label: "It changes" },
              ]}
            />
          </Field>
        </div>
        <Field
          label="Matching"
          error={invalid ? `${invalid.value} isn't a filter this app understands` : dry?.error}
          hint="Same syntax as the filter bar, like author:renovate[bot] or label:question no:assignee"
        >
          <TextInput
            value={draft.query}
            onChange={(e) => setDraft({ ...draft, query: e.target.value })}
            className="mono"
            invalid={!!invalid}
          />
        </Field>
        <div className="rounded-md bg-ground/50 px-4 py-3 shadow-[inset_0_0_0_1px_var(--line-1)]">
          <div className="flex items-center gap-2 text-sm">
            <Icon name="eye" size={15} className="text-text-3" />
            {dry ? (
              <span className="text-text-2">
                Right now it would match <b className="counter text-md text-signal-text">{dry.count}</b> open{" "}
                {dry.count === 1 ? "item" : "items"}.
              </span>
            ) : (
              <span className="text-text-3">Checking what it would match</span>
            )}
          </div>
          {!!dry?.sample.length && (
            <ul className="mt-2 flex flex-col gap-1">
              {dry.sample.slice(0, 5).map((i) => (
                <li key={i.id} className="flex items-center gap-2 text-xs text-text-2">
                  <StateIcon item={i} size={13} />
                  <span className="truncate">{i.title}</span>
                  <span className="mono ml-auto shrink-0 text-text-3">
                    {i.repoFullName.split("/")[1]} #{i.number}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <Field label="Then">
          <div className="flex flex-col gap-2">
            {draft.actions.map((a, i) => (
              <div key={i} className="flex items-center gap-2">
                <Select
                  label="Action"
                  value={a.action}
                  onChange={(v) => setAction(i, blankAction(v))}
                  options={ACTION_KINDS.map((k) => ({ value: k.value, label: k.label }))}
                  className="min-w-44"
                />
                {a.action === "snooze" && (
                  <NumberField
                    label="Hours"
                    min={1}
                    max={24 * 90}
                    value={a.hours}
                    onChange={(hours) => setAction(i, { action: "snooze", hours })}
                    className="w-28"
                  />
                )}
                {a.action === "snooze" && <span className="text-sm text-text-3">hours</span>}
                {a.action === "plan" && (
                  <>
                    <span className="text-sm text-text-3">in</span>
                    <NumberField
                      label="Days from today"
                      min={0}
                      max={365}
                      value={a.inDays}
                      onChange={(inDays) => setAction(i, { action: "plan", inDays, hide: a.hide })}
                      className="w-28"
                    />
                    <span className="text-sm text-text-3">days</span>
                    <Switch
                      checked={a.hide}
                      disabled={a.inDays === 0}
                      onChange={(hide) => setAction(i, { action: "plan", inDays: a.inDays, hide })}
                      label="Hide until then"
                    />
                    <span className="text-sm text-text-3">hide until then</span>
                  </>
                )}
                {a.action === "addLabel" && (
                  <TextInput
                    value={a.name}
                    onChange={(e) => setAction(i, { action: "addLabel", name: e.target.value })}
                    placeholder="needs triage"
                    className="flex-1"
                    aria-label="Label"
                  />
                )}
                {a.action === "assign" && (
                  <TextInput
                    value={a.login}
                    onChange={(e) => setAction(i, { action: "assign", login: e.target.value })}
                    placeholder="login"
                    className="flex-1"
                    aria-label="Login"
                  />
                )}
                {a.action === "close" && (
                  <Segmented
                    label="Close reason"
                    size="sm"
                    value={a.reason}
                    onChange={(reason: CloseReason) => setAction(i, { action: "close", reason })}
                    options={[
                      { value: "completed", label: "Completed" },
                      { value: "notPlanned", label: "Not planned" },
                    ]}
                  />
                )}
                <IconButton
                  icon="x"
                  label="Remove action"
                  size="sm"
                  onClick={() => setDraft({ ...draft, actions: draft.actions.filter((_, j) => j !== i) })}
                />
              </div>
            ))}
            <Button
              size="sm"
              tone="quiet"
              icon="plus"
              className="self-start"
              onClick={() => setDraft({ ...draft, actions: [...draft.actions, blankAction("markRead")] })}
            >
              Add an action
            </Button>
          </div>
        </Field>
        {remote && (
          <p className="flex gap-2 rounded-sm bg-signal-soft px-3 py-2 text-xs text-text-2">
            <Icon name="warning" size={14} className="shrink-0 text-signal-text" />
            Labels, assignees and closing change things on GitHub for everyone. If a rule makes more than 25
            changes in one sweep it pauses itself.
          </p>
        )}
      </div>
    </Dialog>
  );
}

export function RulesPanel() {
  const { data: rules } = useRules();
  const [editing, setEditing] = useState<Rule | null>(null);
  const blank = (): Rule => ({
    id: "",
    name: "",
    enabled: true,
    scope: "issues",
    query: "",
    trigger: "newItem",
    actions: [{ action: "markRead" }],
    fireCount: 0,
    lastFiredAt: null,
    position: rules?.length ?? 0,
  });
  return (
    <Section
      title="Rules"
      description="Let ZIssueSweep handle the routine: sweep bot pull requests, label new bugs, snooze noisy repositories."
      action={
        <Button size="sm" tone="signal" icon="plus" onClick={() => setEditing(blank())}>
          New rule
        </Button>
      }
    >
      {!rules?.length ? (
        <Empty
          icon="rules"
          title="No rules yet"
          body="A rule pairs a filter with actions, like author:dependabot[bot] then sweep it."
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {rules.map((r) => (
            <li
              key={r.id}
              className={cn(
                "group/rule flex items-center gap-4 rounded-md bg-ground/50 px-4 py-3.5 shadow-[inset_0_0_0_1px_var(--line-1)]",
                !r.enabled && "opacity-60",
              )}
            >
              <Icon name="rules" size={18} className={r.enabled ? "text-signal-text" : "text-text-3"} />
              <button type="button" onClick={() => setEditing(r)} className="min-w-0 flex-1 text-left">
                <div className="truncate font-[650] text-text-1">{r.name}</div>
                <div className="mt-0.5 truncate text-xs text-text-3">
                  {r.trigger === "newItem" ? "New" : "Changed"}{" "}
                  {r.scope === "pulls" ? "pull requests" : r.scope === "issues" ? "issues" : "items"} matching{" "}
                  <span className="mono text-text-2">{r.query || "anything"}</span>, then{" "}
                  {r.actions.map(describeAction).join(", ")}
                </div>
              </button>
              <span className="hidden text-right text-xs text-text-3 md:block">
                <span className="counter block text-md text-text-1">{r.fireCount}</span>
                {r.lastFiredAt ? `last ${agoLong(r.lastFiredAt)}` : "never ran"}
              </span>
              <Switch
                label={r.enabled ? `Pause ${r.name}` : `Resume ${r.name}`}
                checked={r.enabled}
                onChange={(enabled) =>
                  commands
                    .ruleSave({ ...r, enabled })
                    .catch((e) => toast.error("Couldn't change the rule", errorMessage(e)))
                }
              />
              <IconButton
                icon="trash"
                label="Delete rule"
                size="sm"
                onClick={async () => {
                  if (
                    await confirm({
                      title: `Delete “${r.name}”?`,
                      body: "Changes it already made stay.",
                      confirm: "Delete rule",
                      danger: true,
                    })
                  )
                    await commands.ruleDelete(r.id);
                }}
              />
            </li>
          ))}
        </ul>
      )}
      {editing && <Editor rule={editing} onClose={() => setEditing(null)} />}
    </Section>
  );
}
