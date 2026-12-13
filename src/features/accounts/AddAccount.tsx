import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Account, DeviceFlowStart } from "@/bindings";
import { useAppInfo } from "@/data/hooks";
import { commands, errorMessage } from "@/data/ipc";
import { qk } from "@/data/keys";
import { toast } from "@/data/toasts";
import { copyText, openExternal } from "@/features/item/ops";
import { Icon } from "@/icons/Icon";
import { Button } from "@/ui/Button";
import { Field, Segmented, TextInput } from "@/ui/Controls";
import { cn } from "@/ui/cx";

type Method = "browser" | "gh" | "token";

const HOMEPAGE = "https://zsync.eu/zissuesweep/";
const CALLBACK = "http://127.0.0.1/";

function Steps({ children }: { children: ReactNode }) {
  return <ol className="flex flex-col gap-4">{children}</ol>;
}

function Step({ n, title, children }: { n: number; title: ReactNode; children?: ReactNode }) {
  return (
    <li className="grid grid-cols-[24px_minmax(0,1fr)] gap-3">
      <span className="num grid size-6 place-items-center rounded-full bg-sunken text-xs font-[650] text-text-2 shadow-[inset_0_0_0_1px_var(--line-2)]">
        {n}
      </span>
      <div className="min-w-0 pt-[3px]">
        <div className="text-sm font-[600] text-text-1">{title}</div>
        {children && (
          <div className="mt-2 flex flex-col items-start gap-2 text-sm text-text-2">{children}</div>
        )}
      </div>
    </li>
  );
}

function Value({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="w-full">
      <div className="flex items-center gap-3 rounded-sm bg-sunken py-1.5 pr-1 pl-3 shadow-[inset_0_0_0_1px_var(--line-1)]">
        <div className="min-w-0 flex-1">
          <div className="text-[11px] leading-4 text-text-3">{label}</div>
          <div className="mono truncate text-xs leading-5 text-text-1">{value}</div>
        </div>
        <button
          type="button"
          aria-label={`Copy ${label.toLowerCase()}`}
          title="Copy"
          onClick={() => copyText(value, `${label} copied`)}
          className="grid size-8 shrink-0 place-items-center rounded-xs text-text-3 transition-colors hover:bg-hover hover:text-text-1"
        >
          <Icon name="copy" size={14} />
        </button>
      </div>
      {note && <p className="mt-1 pl-3 text-xs text-text-3">{note}</p>}
    </div>
  );
}

function Command({ value }: { value: string }) {
  return (
    <div className="flex w-full items-center gap-2.5 rounded-sm bg-sunken py-1 pr-1 pl-3 shadow-[inset_0_0_0_1px_var(--line-1)]">
      <span aria-hidden className="mono text-xs text-text-4">
        $
      </span>
      <span className="mono min-w-0 flex-1 truncate text-xs text-text-1">{value}</span>
      <button
        type="button"
        aria-label="Copy the command"
        title="Copy"
        onClick={() => copyText(value, "Command copied")}
        className="grid size-7 shrink-0 place-items-center rounded-xs text-text-3 transition-colors hover:bg-hover hover:text-text-1"
      >
        <Icon name="copy" size={13} />
      </button>
    </div>
  );
}

function DeviceFlow({
  host,
  clientId,
  bundled,
  onDone,
  onChange,
  autoStart,
}: {
  host: string;
  clientId: string;
  bundled: boolean;
  onDone: (a: Account) => void;
  onChange: () => void;
  autoStart?: boolean;
}) {
  const [flow, setFlow] = useState<DeviceFlowStart | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const start = async () => {
    setError(null);
    setStarting(true);
    try {
      const f = await commands.deviceFlowStart(host);
      if (!live.current) return;
      setFlow(f);
      setStarting(false);
      void openExternal(f.verificationUri);
      let interval = f.intervalSecs * 1000;
      while (live.current && Date.now() < f.expiresAt) {
        await new Promise((r) => setTimeout(r, interval));
        if (!live.current) return;
        const p = await commands.deviceFlowPoll(f.flowId);
        if (p.status === "done") {
          onDone(p.account);
          return;
        }
        if (p.status === "slowDown") interval = p.intervalSecs * 1000;
        if (p.status === "denied") throw new Error("The sign-in was cancelled on GitHub.");
        if (p.status === "expired") throw new Error("The code expired. Start again.");
      }
    } catch (e) {
      if (!live.current) return;
      setError(errorMessage(e));
      setFlow(null);
      setStarting(false);
    }
  };
  const auto = useRef(autoStart);
  useEffect(() => {
    if (!auto.current) return;
    auto.current = false;
    void start();
  });
  const yours = !bundled && (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-3">
      <span>
        Signing in through your OAuth App <span className="mono text-text-2">{clientId}</span>
      </span>
      <button
        type="button"
        onClick={onChange}
        className="underline-offset-2 hover:text-text-1 hover:underline"
      >
        Change
      </button>
    </div>
  );
  if (!flow)
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-text-2">
          GitHub opens a page in your browser where you confirm a short code. ZIssueSweep asks for access to
          repositories, your organizations and notifications.
        </p>
        {error && (
          <div className="flex flex-col items-start gap-2 rounded-sm bg-danger/8 px-3 py-2.5 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--danger)_30%,transparent)]">
            <p className="text-sm text-danger">{error}</p>
            {!bundled && (
              <Button
                size="sm"
                tone="quiet"
                icon="external"
                onClick={() => openExternal(`https://${host}/settings/developers`)}
              >
                Open your OAuth Apps on GitHub
              </Button>
            )}
          </div>
        )}
        <Button
          tone="signal"
          size="lg"
          icon="globe"
          loading={starting}
          onClick={start}
          className="self-start"
        >
          {error ? "Try again" : "Continue in the browser"}
        </Button>
        {yours}
      </div>
    );
  return (
    <div className="flex flex-col items-start gap-4">
      <p className="text-sm text-text-2">Enter this code on the GitHub page that just opened:</p>
      <button
        type="button"
        onClick={() => copyText(flow.userCode, "Code copied")}
        title="Copy the code"
        className="group/code flex items-center gap-4 rounded-md bg-sunken px-5 py-3 shadow-[inset_0_0_0_1px_var(--signal-line)]"
      >
        <span className="mono text-[28px] font-[600] tracking-[0.2em] text-signal-text">{flow.userCode}</span>
        <Icon name="copy" size={16} className="text-text-3 group-hover/code:text-text-1" />
      </button>
      <div className="flex items-center gap-3 text-sm text-text-3">
        <span className="size-2 animate-pulse rounded-full bg-signal" />
        Waiting for GitHub to confirm
        <Button size="sm" tone="quiet" icon="external" onClick={() => openExternal(flow.verificationUri)}>
          Open the page again
        </Button>
      </div>
      {yours}
    </div>
  );
}

function OauthSetup({
  host,
  initial,
  onSaved,
  onCancel,
}: {
  host: string;
  initial: string;
  onSaved: () => void;
  onCancel?: () => void;
}) {
  const qc = useQueryClient();
  const [id, setId] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const saved = await commands.oauthClientSet(host, id.trim());
      qc.setQueryData(qk.oauthClient(host), saved);
      onSaved();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-text-2">
        Browser sign-in goes through a small OAuth App on your own GitHub account. You make it once, in about
        a minute. ZIssueSweep only needs its Client ID: there's no secret to copy and no server in between.
      </p>
      <Steps>
        <Step n={1} title="Open GitHub's form for a new OAuth App">
          <Button
            size="sm"
            icon="external"
            onClick={() => openExternal(`https://${host}/settings/applications/new`)}
          >
            Open the form on {host}
          </Button>
        </Step>
        <Step n={2} title="Fill it in like this">
          <Value label="Application name" value="ZIssueSweep" />
          <Value label="Homepage URL" value={HOMEPAGE} />
          <Value
            label="Authorization callback URL"
            value={CALLBACK}
            note="GitHub asks for one, but this kind of sign-in never uses it."
          />
          <div className="flex items-center gap-2">
            <span className="grid size-4 shrink-0 place-items-center rounded-[4px] bg-signal text-signal-ink">
              <Icon name="check" size={11} />
            </span>
            <span>
              Tick <b className="font-[600] text-text-1">Enable Device Flow</b>, then press{" "}
              <b className="font-[600] text-text-1">Register application</b>.
            </span>
          </div>
        </Step>
        <Step n={3} title="Copy the Client ID and paste it here">
          <form
            className="flex w-full flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <Field
              label="Client ID"
              error={error}
              hint="The short code at the top of the app's page. You don't need a client secret."
            >
              <TextInput
                icon="key"
                value={id}
                onChange={(e) => setId(e.target.value)}
                placeholder="Ov23li…"
                autoComplete="off"
                spellCheck={false}
                invalid={!!error}
              />
            </Field>
            <div className="flex items-center gap-3">
              <Button
                tone="signal"
                size="lg"
                type="submit"
                icon="globe"
                loading={busy}
                disabled={id.trim().length < 16}
              >
                Save and sign in
              </Button>
              {onCancel && (
                <Button tone="quiet" onClick={onCancel}>
                  Cancel
                </Button>
              )}
            </div>
          </form>
        </Step>
      </Steps>
    </div>
  );
}

function BrowserMethod({ host, onDone }: { host: string; onDone: (a: Account) => void }) {
  const { data: client, isPending } = useQuery({
    queryKey: qk.oauthClient(host),
    queryFn: () => commands.oauthClient(host),
  });
  const [editing, setEditing] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  if (isPending) return <div className="h-24" />;
  const id = client?.clientId;
  if (!id || editing)
    return (
      <OauthSetup
        host={host}
        initial={editing && !client?.bundled ? (id ?? "") : ""}
        onCancel={id ? () => setEditing(false) : undefined}
        onSaved={() => {
          setEditing(false);
          setJustSaved(true);
        }}
      />
    );
  return (
    <DeviceFlow
      key={id}
      host={host}
      clientId={id}
      bundled={!!client?.bundled}
      autoStart={justSaved}
      onDone={onDone}
      onChange={() => {
        setJustSaved(false);
        setEditing(true);
      }}
    />
  );
}

function GhMethod({
  host,
  available,
  busy,
  error,
  onUse,
}: {
  host: string;
  available: boolean;
  busy: boolean;
  error: string | null;
  onUse: () => void;
}) {
  const login = host === "github.com" ? "gh auth login" : `gh auth login --hostname ${host}`;
  let n = 0;
  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-text-2">
        Borrows the sign-in of the GitHub CLI, <span className="mono text-text-1">gh</span>. If you already
        use it, this is one click.
      </p>
      <Steps>
        {!available && (
          <Step n={++n} title="Install the GitHub CLI">
            <Button size="sm" icon="external" onClick={() => openExternal("https://cli.github.com")}>
              Open cli.github.com
            </Button>
            <span className="text-xs text-text-3">
              Restart ZIssueSweep after installing, so it finds the new program.
            </span>
          </Step>
        )}
        <Step
          n={++n}
          title={available ? "Sign in from a terminal, if you haven't yet" : "Sign in from a terminal"}
        >
          <Command value={login} />
          <span className="text-xs text-text-3">
            Pick {host === "github.com" ? "GitHub.com" : "your Enterprise host"}, HTTPS, and log in with a web
            browser.
          </span>
        </Step>
        <Step n={++n} title="Come back and use it">
          {error && <p className="text-sm text-danger">{error}</p>}
          <Button tone="signal" size="lg" icon="terminal" loading={busy} onClick={onUse}>
            Use my gh sign-in
          </Button>
        </Step>
      </Steps>
    </div>
  );
}

function TokenMethod({
  host,
  busy,
  error,
  onSubmit,
}: {
  host: string;
  busy: boolean;
  error: string | null;
  onSubmit: (token: string) => void;
}) {
  const [token, setToken] = useState("");
  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-text-2">
        A personal access token works everywhere, including GitHub Enterprise. It stays in your system
        keychain.
      </p>
      <Steps>
        <Step n={1} title="Make a classic token on GitHub">
          <Button
            size="sm"
            icon="external"
            onClick={() =>
              openExternal(
                `https://${host}/settings/tokens/new?scopes=repo,read:org,notifications&description=ZIssueSweep`,
              )
            }
          >
            Open the token page
          </Button>
          <span>
            The <span className="mono text-text-1">repo</span>,{" "}
            <span className="mono text-text-1">read:org</span> and{" "}
            <span className="mono text-text-1">notifications</span> scopes are already ticked. Pick an expiry
            and press <b className="font-[600] text-text-1">Generate token</b>.
          </span>
        </Step>
        <Step n={2} title="Paste it here">
          <form
            className="flex w-full flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              onSubmit(token.trim());
            }}
          >
            <Field label="Personal access token" error={error}>
              <TextInput
                type="password"
                icon="key"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="ghp_…"
                autoComplete="off"
                invalid={!!error}
              />
            </Field>
            <Button
              tone="signal"
              size="lg"
              type="submit"
              icon="key"
              loading={busy}
              disabled={token.trim().length < 20}
              className="self-start"
            >
              Sign in
            </Button>
          </form>
        </Step>
      </Steps>
    </div>
  );
}

const METHOD: Record<Account["kind"], Method> = { oauth: "browser", gh: "gh", pat: "token" };

export function AddAccount({
  onDone,
  compact,
  renew,
}: {
  onDone?: (a: Account) => void;
  compact?: boolean;
  renew?: Account;
}) {
  const { data: info } = useAppInfo();
  const qc = useQueryClient();
  const [host, setHost] = useState(renew?.host ?? "github.com");
  const [ghe, setGhe] = useState(host !== "github.com");
  const h = ghe ? host.trim() || "github.com" : "github.com";
  const { data: client } = useQuery({
    queryKey: qk.oauthClient(h),
    queryFn: () => commands.oauthClient(h),
  });
  const [method, setMethod] = useState<Method | null>(renew ? METHOD[renew.kind] : null);
  useEffect(() => {
    if (method || !info || !client) return;
    setMethod(client.clientId ? "browser" : info.ghAvailable ? "gh" : "token");
  }, [method, info, client]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const finish = (a: Account) => {
    void qc.invalidateQueries({ queryKey: qk.accounts() });
    toast.ok(`Signed in as ${a.login}`, a.host);
    onDone?.(a);
  };
  const run = async (fn: () => Promise<Account>) => {
    setBusy(true);
    setError(null);
    try {
      finish(await fn());
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const pick = (m: Method) => {
    setError(null);
    setMethod(m);
  };
  const current = method ?? "token";
  return (
    <div className={cn("flex flex-col", compact ? "gap-4" : "gap-5")}>
      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          label="Sign-in method"
          value={current}
          onChange={pick}
          options={[
            { value: "browser", label: "Browser", icon: "globe" },
            { value: "gh", label: "GitHub CLI", icon: "terminal" },
            { value: "token", label: "Token", icon: "key" },
          ]}
        />
        {renew ? (
          <span className="text-xs text-text-3">{h}</span>
        ) : (
          <button
            type="button"
            onClick={() => setGhe((g) => !g)}
            className="text-xs text-text-3 underline-offset-2 hover:text-text-1 hover:underline"
          >
            {ghe ? "Use github.com" : "GitHub Enterprise?"}
          </button>
        )}
      </div>
      {ghe && !renew && (
        <Field label="Enterprise host" hint="Like github.example.com or example.ghe.com">
          <TextInput
            value={host === "github.com" ? "" : host}
            onChange={(e) => setHost(e.target.value.replace(/^https?:\/\//, "").replace(/\/.*$/, ""))}
            placeholder="github.example.com"
          />
        </Field>
      )}
      {current === "browser" && <BrowserMethod key={h} host={h} onDone={finish} />}
      {current === "gh" && (
        <GhMethod
          host={h}
          available={!!info?.ghAvailable}
          busy={busy}
          error={error}
          onUse={() => run(() => commands.accountImportGh(h))}
        />
      )}
      {current === "token" && (
        <TokenMethod
          host={h}
          busy={busy}
          error={error}
          onSubmit={(token) => run(() => commands.accountAddToken(h, token))}
        />
      )}
    </div>
  );
}
