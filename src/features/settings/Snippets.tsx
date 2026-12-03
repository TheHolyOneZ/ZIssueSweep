import { useEffect, useState } from "react";
import type { Snippet } from "@/bindings";
import { useSnippets } from "@/data/hooks";
import { commands, errorMessage } from "@/data/ipc";
import { toast } from "@/data/toasts";
import { Icon } from "@/icons/Icon";
import { Button } from "@/ui/Button";
import { confirm } from "@/ui/Confirm";
import { Field, TextArea, TextInput } from "@/ui/Controls";
import { Dialog } from "@/ui/Dialog";
import { Empty } from "@/ui/Empty";
import { IconButton } from "@/ui/IconButton";
import { Section } from "./Settings";

const VARS = ["{{author}}", "{{repo}}", "{{number}}", "{{title}}", "{{me}}", "{{date}}"];

function Editor({ snippet, onClose }: { snippet: Snippet; onClose: () => void }) {
  const [draft, setDraft] = useState(snippet);
  useEffect(() => setDraft(snippet), [snippet]);
  const save = async () => {
    try {
      await commands.snippetSave({ ...draft, shortcut: draft.shortcut?.trim() || null });
      toast.ok("Saved reply stored");
      onClose();
    } catch (e) {
      toast.error("Couldn't save it", errorMessage(e));
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={snippet.id ? "Edit saved reply" : "New saved reply"}
      width={600}
      footer={
        <>
          <Button tone="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button tone="signal" disabled={!draft.name.trim() || !draft.body.trim()} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex gap-3">
          <div className="flex-1">
            <Field label="Name">
              <TextInput
                autoFocus
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="Need a repro"
              />
            </Field>
          </div>
          <div className="w-40">
            <Field label="Shortcut" hint="Type ; then this">
              <TextInput
                value={draft.shortcut ?? ""}
                onChange={(e) => setDraft({ ...draft, shortcut: e.target.value.replace(/\s/g, "") })}
                placeholder="repro"
                className="mono"
              />
            </Field>
          </div>
        </div>
        <Field label="Reply">
          <TextArea
            rows={8}
            value={draft.body}
            onChange={(e) => setDraft({ ...draft, body: e.target.value })}
          />
        </Field>
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-text-3">
          Fills in:
          {VARS.map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setDraft({ ...draft, body: `${draft.body}${v}` })}
              className="mono rounded-xs px-1.5 py-0.5 text-text-2 shadow-[inset_0_0_0_1px_var(--line-2)] hover:text-text-1"
            >
              {v}
            </button>
          ))}
        </div>
      </div>
    </Dialog>
  );
}

export function SnippetsPanel() {
  const { data: snippets } = useSnippets();
  const [editing, setEditing] = useState<Snippet | null>(null);
  return (
    <Section
      title="Saved replies"
      description="Text you type often. In any reply box, type ; and a few letters of the name or shortcut."
      action={
        <Button
          size="sm"
          tone="signal"
          icon="plus"
          onClick={() =>
            setEditing({
              id: "",
              name: "",
              body: "",
              shortcut: null,
              position: snippets?.length ?? 0,
              updatedAt: Date.now(),
            })
          }
        >
          New saved reply
        </Button>
      }
    >
      {!snippets?.length ? (
        <Empty
          icon="snippet"
          title="No saved replies"
          body="Save the answers you give over and over, like asking for a reproduction."
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {snippets.map((s) => (
            <li
              key={s.id}
              className="flex items-start gap-4 rounded-md bg-ground/50 px-4 py-3.5 shadow-[inset_0_0_0_1px_var(--line-1)]"
            >
              <Icon name="snippet" size={17} className="mt-0.5 text-text-3" />
              <button type="button" onClick={() => setEditing(s)} className="min-w-0 flex-1 text-left">
                <div className="flex items-center gap-2">
                  <span className="font-[650] text-text-1">{s.name}</span>
                  {s.shortcut && <span className="mono text-xs text-signal-text">;{s.shortcut}</span>}
                </div>
                <p className="mt-1 line-clamp-2 text-[13px] text-text-3">{s.body}</p>
              </button>
              <IconButton
                icon="trash"
                label="Delete"
                size="sm"
                onClick={async () => {
                  if (await confirm({ title: `Delete “${s.name}”?`, confirm: "Delete", danger: true }))
                    await commands.snippetDelete(s.id);
                }}
              />
            </li>
          ))}
        </ul>
      )}
      {editing && <Editor snippet={editing} onClose={() => setEditing(null)} />}
    </Section>
  );
}
