import { useEffect, useState } from "react";
import { go } from "@/app/nav";
import type { SavedView } from "@/bindings";
import { commands, errorMessage } from "@/data/ipc";
import { toast } from "@/data/toasts";
import { Button } from "@/ui/Button";
import { Field, TextInput } from "@/ui/Controls";
import { Dialog } from "@/ui/Dialog";

export function SaveViewDialog({ view, onClose }: { view: SavedView | null; onClose: () => void }) {
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setName(view?.name ?? "");
    setQuery(view?.query ?? "");
  }, [view]);
  const save = async () => {
    if (!view || !name.trim()) return;
    setBusy(true);
    try {
      const saved = await commands.viewSave({ ...view, name: name.trim(), query: query.trim() });
      toast.ok(view.id ? "View updated" : "View saved");
      go({ lens: "all", q: saved.query, view: `view:${saved.id}`, item: null });
      onClose();
    } catch (e) {
      toast.error("Couldn't save the view", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={!!view}
      onClose={onClose}
      title={view?.id ? "Edit view" : "Save view"}
      description="A view is a filter you can come back to from the sidebar."
      width={460}
      footer={
        <>
          <Button tone="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button tone="signal" loading={busy} disabled={!name.trim()} onClick={save}>
            {view?.id ? "Save changes" : "Save view"}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Name">
          <TextInput
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Bugs on my repos"
          />
        </Field>
        <Field label="Filter" hint="Same syntax as the filter bar, like label:bug is:open">
          <TextInput value={query} onChange={(e) => setQuery(e.target.value)} className="mono" />
        </Field>
      </form>
    </Dialog>
  );
}
