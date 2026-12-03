import { type ReactNode, useState } from "react";
import { create } from "zustand";
import { Button } from "./Button";
import { Dialog } from "./Dialog";

interface ConfirmReq {
  title: string;
  body?: ReactNode;
  confirm: string;
  danger?: boolean;
  resolve: (ok: boolean) => void;
}

const useConfirm = create<{ req: ConfirmReq | null }>(() => ({ req: null }));

export function confirm(opts: Omit<ConfirmReq, "resolve">): Promise<boolean> {
  return new Promise((resolve) => useConfirm.setState({ req: { ...opts, resolve } }));
}

export function ConfirmHost() {
  const req = useConfirm((s) => s.req);
  const [busy, setBusy] = useState(false);
  const done = (ok: boolean) => {
    req?.resolve(ok);
    setBusy(false);
    useConfirm.setState({ req: null });
  };
  return (
    <Dialog
      open={!!req}
      onClose={() => done(false)}
      title={req?.title}
      width={440}
      footer={
        <>
          <Button tone="quiet" onClick={() => done(false)}>
            Cancel
          </Button>
          <Button
            tone={req?.danger ? "danger" : "signal"}
            loading={busy}
            onClick={() => {
              setBusy(true);
              done(true);
            }}
          >
            {req?.confirm}
          </Button>
        </>
      }
    >
      {req?.body && <div className="text-sm text-text-2">{req.body}</div>}
    </Dialog>
  );
}
