import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import type { AssignableUser } from "@/bindings/AssignableUser";
import type { Label } from "@/bindings/Label";
import { api, errorMessage } from "@/lib/api";
import { refreshLists, useRepos } from "@/lib/queries";
import { toast, useUi } from "@/stores/ui";
import { Avatar, LabelChip, RepoDot } from "@/ui/Bits";
import { Button } from "@/ui/Button";
import { controlStyles, TextField } from "@/ui/Controls";
import { Dialog } from "@/ui/Dialog";
import { Icon } from "@/ui/icons";
import { Popover } from "@/ui/Popover";
import { AssigneeEditor } from "../issue/AssigneeEditor";
import { LabelEditor } from "../issue/LabelEditor";
import s from "./NewIssue.module.css";

export function NewIssueDialog() {
  const open = useUi((st) => st.newIssueOpen);
  const setOpen = useUi((st) => st.setNewIssueOpen);
  const query = useUi((st) => st.query);
  const { data: repos } = useRepos();
  const client = useQueryClient();
  const [repoId, setRepoId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [labels, setLabels] = useState<Label[]>([]);
  const [assignees, setAssignees] = useState<AssignableUser[]>([]);
  const [repoOpen, setRepoOpen] = useState(false);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [repoQ, setRepoQ] = useState("");
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const scoped = /repo:(\S+)/.exec(query)?.[1];
    const match = repos?.find((r) => r.fullName.toLowerCase() === scoped?.toLowerCase());
    setRepoId(match?.id ?? repos?.find((r) => r.pinned)?.id ?? null);
    setTitle("");
    setBody("");
    setLabels([]);
    setAssignees([]);
  }, [open]);

  const repo = repos?.find((r) => r.id === repoId);
  const options = useMemo(
    () =>
      (repos ?? [])
        .filter(
          (r) =>
            !r.excluded && r.hasIssues && r.fullName.toLowerCase().includes(repoQ.toLowerCase()),
        )
        .slice(0, 60),
    [repos, repoQ],
  );

  const submit = async () => {
    if (!repoId || !title.trim()) return;
    setBusy(true);
    try {
      const issue = await api.createIssue({
        repoId,
        title: title.trim(),
        body,
        labelIds: labels.map((l) => l.id),
        assigneeIds: assignees.map((a) => a.id),
      });
      toast({ tone: "success", title: `Opened #${issue.number}`, body: issue.title });
      refreshLists(client);
      setOpen(false);
      useUi.setState({ section: "inbox", selectedId: issue.id });
    } catch (e) {
      toast({ tone: "danger", title: "Issue was not created", body: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => setOpen(false)}
      title="New issue"
      width={640}
      footer={
        <>
          <span style={{ marginRight: "auto", fontSize: "var(--fs-xs)", color: "var(--text-3)" }}>
            Markdown supported
          </span>
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            variant="primary"
            icon="plus"
            busy={busy}
            disabled={!repoId || !title.trim()}
            onClick={submit}
            kbd="Ctrl+↵"
          >
            Create issue
          </Button>
        </>
      }
    >
      <div
        className={s.form}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
            e.preventDefault();
            submit();
          }
        }}
      >
        <Popover
          open={repoOpen}
          onOpenChange={setRepoOpen}
          width={440}
          trigger={
            <button type="button" className={s.repoPick}>
              {repo ? <RepoDot fullName={repo.fullName} /> : <Icon name="stack" size={15} />}
              <span className={`${s.repoLabel} ${repo ? "" : s.placeholder}`}>
                {repo?.fullName ?? "Choose a repository"}
              </span>
              <Icon name="chevronDown" size={14} />
            </button>
          }
        >
          {(close) => (
            <div>
              <div style={{ padding: 8 }}>
                <TextField
                  autoFocus
                  icon="search"
                  placeholder="Search repositories"
                  value={repoQ}
                  onChange={(e) => {
                    setRepoQ(e.target.value);
                    setActive(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown")
                      setActive((a) => Math.min(options.length - 1, a + 1));
                    if (e.key === "ArrowUp") setActive((a) => Math.max(0, a - 1));
                    if (e.key === "Enter") {
                      const r = options[active];
                      if (r) {
                        setRepoId(r.id);
                        setLabels([]);
                        close();
                      }
                    }
                  }}
                />
              </div>
              <div className={s.repoList}>
                {options.map((r, i) => (
                  <button
                    key={r.id}
                    type="button"
                    className={s.repoOpt}
                    data-active={i === active}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => {
                      setRepoId(r.id);
                      setLabels([]);
                      close();
                    }}
                  >
                    <RepoDot fullName={r.fullName} />
                    {r.fullName}
                  </button>
                ))}
              </div>
            </div>
          )}
        </Popover>
        <input
          className={s.title}
          placeholder="Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          autoFocus
        />
        <div className={s.bodyBox}>
          <textarea
            className={controlStyles.textarea}
            placeholder="Describe the problem or idea…"
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </div>
        {repo && (
          <div className={s.meta}>
            {labels.map((l) => (
              <LabelChip
                key={l.id}
                label={l}
                large
                onRemove={() => setLabels((ls) => ls.filter((x) => x.id !== l.id))}
              />
            ))}
            <LabelEditor
              repoId={repo.id}
              current={labels}
              open={labelsOpen}
              onOpenChange={setLabelsOpen}
              onApply={(add, remove) =>
                setLabels((ls) => [
                  ...ls.filter((l) => !remove.some((r) => r.name === l.name)),
                  ...add,
                ])
              }
              trigger={
                <button type="button" className={s.chipBtn}>
                  <Icon name="tag" size={13} />
                  Labels
                </button>
              }
            />
            {assignees.map((a) => (
              <span key={a.id} className={s.chipBtn}>
                <Avatar login={a.login} url={a.avatarUrl} size={18} />
                {a.login}
              </span>
            ))}
            <AssigneeEditor
              repoId={repo.id}
              current={assignees.map((a) => ({ login: a.login, avatarUrl: a.avatarUrl }))}
              open={assignOpen}
              onOpenChange={setAssignOpen}
              onApply={(add, remove) =>
                setAssignees((as) => [...as.filter((a) => !remove.includes(a.login)), ...add])
              }
              trigger={
                <button type="button" className={s.chipBtn}>
                  <Icon name="users" size={13} />
                  Assignees
                </button>
              }
            />
          </div>
        )}
      </div>
    </Dialog>
  );
}
