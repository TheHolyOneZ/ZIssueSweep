import { useState } from "react";
import { go } from "@/app/nav";
import { useUi } from "@/app/stores";
import { queryClient } from "@/data/client";
import { commands, errorMessage } from "@/data/ipc";
import { qk } from "@/data/keys";
import { toast } from "@/data/toasts";
import { Button } from "@/ui/Button";
import { Field, TextInput } from "@/ui/Controls";
import { Dialog } from "@/ui/Dialog";

function Body() {
  const close = useUi((s) => s.close);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    if (!link.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const item = await commands.itemFollowLink(link.trim());
      void queryClient.invalidateQueries({ queryKey: qk.items() });
      void queryClient.invalidateQueries({ queryKey: qk.repos() });
      toast.ok("Following", `${item.repoFullName} #${item.number}`);
      close();
      go({ section: "inbox", lens: "all", q: "", view: null, item: item.id });
    } catch (e) {
      setError(errorMessage(e));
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
    >
      <Field
        label="Link"
        error={error}
        hint="An issue or pull request link, or owner/name#number. Any repository works."
      >
        <TextInput
          autoFocus
          icon="link"
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="https://github.com/owner/name/issues/12"
          className="mono"
          invalid={!!error}
        />
      </Field>
      <div className="flex justify-end gap-2">
        <Button tone="quiet" onClick={close}>
          Cancel
        </Button>
        <Button tone="signal" type="submit" icon="bell" loading={busy} disabled={!link.trim()}>
          Follow
        </Button>
      </div>
    </form>
  );
}

export function FollowLink() {
  const open = useUi((s) => s.overlay === "followLink");
  const close = useUi((s) => s.close);
  return (
    <Dialog
      open={open}
      onClose={close}
      title="Follow an issue"
      description="Keep any issue or pull request in your lists, even from a repository you never joined. It's swept with your own threads."
      width={520}
    >
      <Body />
    </Dialog>
  );
}
