import { useUi } from "@/app/stores";
import { useAccounts } from "@/data/hooks";
import { toast } from "@/data/toasts";
import { Dialog } from "@/ui/Dialog";
import { AddAccount } from "./AddAccount";

export function SignInAgain() {
  const id = useUi((s) => (s.overlay === "signIn" ? (s.overlayArg as number) : null));
  const close = useUi((s) => s.close);
  const { data: accounts } = useAccounts();
  const account = accounts?.find((a) => a.id === id);
  return (
    <Dialog
      open={!!account}
      onClose={close}
      title={account ? `Sign in again as ${account.login}` : "Sign in again"}
      description="Your lists, drafts, plans and notes stay. The next sweep picks up where the last one stopped."
      width={560}
    >
      {account && (
        <AddAccount
          compact
          renew={account}
          onDone={(a) => {
            if (a.id !== account.id)
              toast.info(
                `That was ${a.login}, not ${account.login}`,
                `${a.login} is added. ${account.login} still needs to sign in.`,
              );
            close();
          }}
        />
      )}
    </Dialog>
  );
}
