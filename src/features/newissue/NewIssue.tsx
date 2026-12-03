import { useEffect, useMemo, useState } from "react";
import { go, useNav } from "@/app/nav";
import { useUi } from "@/app/stores";
import { queryClient } from "@/data/client";
import { useLabels, useRepos } from "@/data/hooks";
import { commands, errorMessage } from "@/data/ipc";
import { qk } from "@/data/keys";
import { findSummary } from "@/data/patch";
import { toast } from "@/data/toasts";
import { hueFromName } from "@/features/inbox/Sidebar";
import { Icon } from "@/icons/Icon";
import { hueVars, labelVars } from "@/lib/color";
import { Button } from "@/ui/Button";
import { Combo } from "@/ui/Combo";
import { Field, TextArea, TextInput } from "@/ui/Controls";
import { Dialog } from "@/ui/Dialog";
import { Popover } from "@/ui/Popover";

function Body() {
  const close = useUi((s) => s.close);
  const { data: repos } = useRepos();
  const writable = useMemo(
    () => (repos ?? []).filter((r) => r.hasIssues && !r.isArchived && !r.excluded && r.permission !== "read"),
    [repos],
  );
  const route = useNav.getState().route;
  const guess = useMemo(() => {
    const fromItem = route.item != null ? findSummary(route.item)?.repoId : undefined;
    const fromQ = /repo:([\w.-]+\/[\w.-]+)/.exec(route.q)?.[1];
    return (
      fromItem ??
      writable.find((r) => r.fullName === fromQ)?.id ??
      writable.find((r) => r.pinned)?.id ??
      writable[0]?.id ??
      null
    );
  }, [writable, route.item, route.q]);
  const [repoId, setRepoId] = useState<number | null>(guess);
  useEffect(() => {
    if (repoId == null && guess != null) setRepoId(guess);
  }, [guess, repoId]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [labels, setLabels] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const { data: repoLabels } = useLabels(repoId);
  const repo = writable.find((r) => r.id === repoId);
  const submit = async () => {
    if (!repoId || !title.trim()) return;
    setBusy(true);
    try {
      const created = await commands.createIssue({
        repoId,
        title: title.trim(),
        body,
        labels,
        assignees: [],
        milestoneId: null,
      });
      void queryClient.invalidateQueries({ queryKey: qk.items() });
      toast.ok("Issue opened", `${created.repoFullName} #${created.number}`);
      close();
      go({ section: "inbox", lens: "created", q: "", view: null, item: created.id });
    } catch (e) {
      toast.error("Couldn't open the issue", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="flex flex-col gap-4"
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
      <Field label="Repository">
        <Popover
          width={420}
          trigger={
            <button
              type="button"
              className="flex h-9 items-center gap-2 rounded-sm bg-sunken px-3 text-left text-sm shadow-[inset_0_0_0_1px_var(--line-2)] hover:shadow-[inset_0_0_0_1px_var(--line-3)]"
            >
              {repo ? (
                <>
                  <span
                    className="size-2.5 rounded-[3px] bg-repo-hue"
                    style={hueVars(repo.hue ?? hueFromName(repo.fullName))}
                  />
                  <span className="mono flex-1 truncate text-text-1">{repo.fullName}</span>
                </>
              ) : (
                <span className="flex-1 text-text-3">Pick a repository</span>
              )}
              <Icon name="chevronDown" size={14} className="text-text-3" />
            </button>
          }
        >
          {(closePop) => (
            <Combo
              placeholder="Find a repository"
              items={writable.map((r) => ({
                id: String(r.id),
                label: r.fullName,
                checked: r.id === repoId,
                hint: r.host !== "github.com" ? r.host : undefined,
              }))}
              onSelect={(it) => {
                setRepoId(Number(it.id));
                setLabels([]);
                closePop();
              }}
              className="max-h-[360px]"
            />
          )}
        </Popover>
      </Field>
      <Field label="Title">
        <TextInput
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="What's wrong or what should change?"
        />
      </Field>
      <Field label="Description" hint="Markdown works here, like on GitHub.">
        <TextArea
          rows={7}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Steps to reproduce, expected and actual behaviour"
        />
      </Field>
      {!!repoLabels?.length && (
        <Field label="Labels">
          <div className="flex flex-wrap gap-1.5">
            {repoLabels.slice(0, 18).map((l) => {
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
      <div className="flex justify-end gap-2 pt-1">
        <Button tone="quiet" onClick={close}>
          Cancel
        </Button>
        <Button
          tone="signal"
          type="submit"
          icon="plus"
          keys="mod+enter"
          loading={busy}
          disabled={!repoId || !title.trim()}
        >
          Open issue
        </Button>
      </div>
    </form>
  );
}

export function NewIssue() {
  const open = useUi((s) => s.overlay === "newIssue");
  const close = useUi((s) => s.close);
  return (
    <Dialog open={open} onClose={close} title="New issue" width={600}>
      <Body />
    </Dialog>
  );
}
