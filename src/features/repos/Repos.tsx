import { useQueryClient } from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useMemo, useRef, useState } from "react";
import { go } from "@/app/nav";
import type { Repo, RepoPatch, SyncScope } from "@/bindings";
import { useAccounts, useRepos } from "@/data/hooks";
import { commands, errorMessage } from "@/data/ipc";
import { qk } from "@/data/keys";
import { toast } from "@/data/toasts";
import { hueFromName } from "@/features/inbox/Sidebar";
import { Icon } from "@/icons/Icon";
import { hueVars, safeHue } from "@/lib/color";
import { ago } from "@/lib/time";
import { Avatar } from "@/ui/Avatar";
import { Button } from "@/ui/Button";
import { Combo } from "@/ui/Combo";
import { confirm } from "@/ui/Confirm";
import { Field, Segmented, TextInput } from "@/ui/Controls";
import { cn } from "@/ui/cx";
import { Dialog } from "@/ui/Dialog";
import { Empty } from "@/ui/Empty";
import { SectionTitle } from "@/ui/Flair";
import { IconButton } from "@/ui/IconButton";
import { Popover } from "@/ui/Popover";

type Filter = "all" | "pinned" | "mine" | "muted" | "excluded" | "errors";

function Toggle({
  on,
  icon,
  label,
  onClick,
}: {
  on: boolean;
  icon: "pin" | "mute" | "eyeOff";
  label: string;
  onClick: () => void;
}) {
  return (
    <IconButton
      icon={icon}
      label={label}
      size="xs"
      tone={on ? "default" : "ghost"}
      aria-pressed={on}
      className={on ? "text-signal-text" : ""}
      onClick={onClick}
    />
  );
}

function HuePicker({ repo, onPick }: { repo: Repo; onPick: (hue: number) => void }) {
  const current = repo.hue ?? hueFromName(repo.fullName);
  const swatches = Array.from({ length: 16 }, (_, i) => Math.round((i / 16) * 360));
  return (
    <Popover
      placement="bottom-end"
      trigger={
        <button
          type="button"
          aria-label={`Color for ${repo.fullName}`}
          className="grid size-6 place-items-center rounded-xs hover:bg-hover"
        >
          <span className="size-3 rounded-[3px] bg-repo-hue" style={hueVars(current)} />
        </button>
      }
    >
      {(close) => (
        <div className="flex w-[212px] flex-col gap-2 p-2.5">
          <div className="grid grid-cols-8 gap-1.5">
            {swatches.map((h) => (
              <button
                key={h}
                type="button"
                aria-label={`Hue ${safeHue(h)}`}
                onClick={() => {
                  onPick(h);
                  close();
                }}
                className={cn(
                  "size-5 rounded-[4px] bg-repo-hue transition-transform hover:scale-110",
                  safeHue(h) === safeHue(current) && "ring-2 ring-text-1 ring-offset-1 ring-offset-raised",
                )}
                style={hueVars(h)}
              />
            ))}
          </div>
          {repo.hue != null && (
            <Button
              size="xs"
              tone="quiet"
              onClick={() => {
                onPick(-1);
                close();
              }}
            >
              Use the automatic color
            </Button>
          )}
        </div>
      )}
    </Popover>
  );
}

const SCOPE_TEXT: Record<"all" | "mine", string> = { all: "Everything", mine: "Your threads" };

function ScopeButton({ repo, onPick }: { repo: Repo; onPick: (scope: SyncScope) => void }) {
  const shown = repo.onlyMine ? "mine" : "all";
  return (
    <Popover
      placement="bottom-start"
      width={330}
      trigger={
        <button
          type="button"
          data-scope={shown}
          aria-label={`What to sweep from ${repo.fullName}: ${SCOPE_TEXT[shown]}`}
          className="group/scope flex h-7 min-w-0 items-center gap-1.5 rounded-xs px-1.5 text-left text-xs text-text-2 hover:bg-hover hover:text-text-1 data-[open]:bg-hover"
        >
          <Icon name={repo.onlyMine ? "person" : "list"} size={12} className="shrink-0 text-text-3" />
          <span className="truncate">{SCOPE_TEXT[shown]}</span>
          {repo.scope !== "auto" && (
            <span className="size-1 shrink-0 rounded-full bg-text-3" title="Set by you" />
          )}
        </button>
      }
    >
      {(close) => (
        <Combo
          search={false}
          items={[
            {
              id: "auto",
              label: "Automatic",
              hint: repo.scope === "auto" ? SCOPE_TEXT[shown] : undefined,
              checked: repo.scope === "auto",
            },
            {
              id: "all",
              label: "Everything",
              hint: "every issue and pull request",
              checked: repo.scope === "all",
            },
            {
              id: "mine",
              label: "Your threads",
              hint: "what you opened, joined or follow",
              checked: repo.scope === "mine",
            },
          ]}
          onSelect={(it) => {
            onPick(it.id as SyncScope);
            close();
          }}
          footer="Automatic sweeps everything where you can triage, and only your threads elsewhere."
        />
      )}
    </Popover>
  );
}

function AddRepo({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data: accounts } = useAccounts();
  const hosts = [...new Set((accounts ?? []).map((a) => a.host))];
  const [host, setHost] = useState(hosts[0] ?? "github.com");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await commands.repoAdd(host, name.trim());
      toast.ok("Repository added", r.fullName);
      setName("");
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add a repository"
      description="For repositories you don't own or belong to, like a project you follow."
      width={460}
      footer={
        <>
          <Button tone="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button tone="signal" loading={busy} disabled={!name.includes("/")} onClick={submit}>
            Add repository
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {hosts.length > 1 && (
          <Field label="Host">
            <Segmented
              label="Host"
              value={host}
              onChange={setHost}
              options={hosts.map((h) => ({ value: h, label: h }))}
            />
          </Field>
        )}
        <Field label="Repository" error={error} hint="owner/name, or paste the URL">
          <TextInput
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value.replace(/^https?:\/\/[^/]+\//, ""))}
            placeholder="octocat/hello-world"
            className="mono"
            invalid={!!error}
          />
        </Field>
      </form>
    </Dialog>
  );
}

export function ReposScreen() {
  const { data: repos, isPending } = useRepos();
  const { data: accounts } = useAccounts();
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [adding, setAdding] = useState(false);
  const list = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return (repos ?? [])
      .filter(
        (r) =>
          (!ql || r.fullName.toLowerCase().includes(ql)) &&
          (filter === "all" ||
            (filter === "pinned" && r.pinned) ||
            (filter === "mine" && r.onlyMine) ||
            (filter === "muted" && r.muted) ||
            (filter === "excluded" && r.excluded) ||
            (filter === "errors" && !!r.error)),
      )
      .sort(
        (a, b) =>
          Number(b.pinned) - Number(a.pinned) ||
          Number(a.excluded) - Number(b.excluded) ||
          b.openIssues + b.openPrs - (a.openIssues + a.openPrs) ||
          a.fullName.localeCompare(b.fullName),
      );
  }, [repos, q, filter]);
  const scroller = useRef<HTMLDivElement>(null);
  const virt = useVirtualizer({
    count: list.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => 52,
    overscan: 10,
  });
  const patch = async (r: Repo, p: Partial<RepoPatch>) => {
    const full: RepoPatch = { pinned: null, muted: null, excluded: null, hue: null, scope: null, ...p };
    qc.setQueryData<Repo[]>(qk.repos(), (old) =>
      old?.map((x) =>
        x.id === r.id
          ? {
              ...x,
              pinned: full.pinned ?? x.pinned,
              muted: full.muted ?? x.muted,
              excluded: full.excluded ?? x.excluded,
              hue: full.hue == null ? x.hue : full.hue < 0 ? null : full.hue,
              scope: full.scope ?? x.scope,
              onlyMine: full.scope === "all" ? false : full.scope === "mine" ? true : x.onlyMine,
            }
          : x,
      ),
    );
    try {
      await commands.repoUpdate(r.id, full);
      if (full.scope) {
        void qc.invalidateQueries({ queryKey: qk.repos() });
        void qc.invalidateQueries({ queryKey: qk.items() });
        void qc.invalidateQueries({ queryKey: qk.countsAll() });
      }
    } catch (e) {
      toast.error("Couldn't update the repository", errorMessage(e));
      void qc.invalidateQueries({ queryKey: qk.repos() });
    }
  };
  const counts = {
    all: repos?.length ?? 0,
    pinned: repos?.filter((r) => r.pinned).length ?? 0,
    mine: repos?.filter((r) => r.onlyMine).length ?? 0,
    muted: repos?.filter((r) => r.muted).length ?? 0,
    excluded: repos?.filter((r) => r.excluded).length ?? 0,
    errors: repos?.filter((r) => r.error).length ?? 0,
  };
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-tl-lg bg-panel shadow-[inset_0_1px_0_var(--line-1),inset_1px_0_0_var(--line-1)]">
      <header className="chrome flex shrink-0 flex-col gap-4 px-10 pt-8 pb-4">
        <div className="flex items-center gap-3">
          <SectionTitle text="Repositories" className="flex-1" />
          <Button
            size="sm"
            icon="refresh"
            onClick={() => commands.reposRediscover().then(() => toast.info("Looking for new repositories"))}
          >
            Find new repositories
          </Button>
          <Button size="sm" tone="signal" icon="plus" onClick={() => setAdding(true)}>
            Add repository
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <TextInput
            icon="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Find a repository"
            className="w-72"
          />
          <Segmented
            label="Show"
            size="sm"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "All", count: counts.all },
              { value: "pinned", label: "Pinned", count: counts.pinned },
              { value: "mine", label: "Your threads", count: counts.mine },
              { value: "muted", label: "Muted", count: counts.muted },
              { value: "excluded", label: "Excluded", count: counts.excluded },
              { value: "errors", label: "Problems", count: counts.errors },
            ]}
          />
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_140px_120px_64px_64px_64px_84px_112px] items-center gap-3 border-b border-line-1 px-3 pb-2 text-xs font-[600] text-text-3">
          <span>Repository</span>
          <span>Synced by</span>
          <span>Sweeps</span>
          <span className="text-right">Issues</span>
          <span className="text-right">PRs</span>
          <span className="text-right">Unread</span>
          <span className="text-right">Swept</span>
          <span />
        </div>
      </header>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-10 pb-10">
        {!isPending && list.length === 0 ? (
          <Empty
            icon="repos"
            title={q ? "No repository matches" : "No repositories here"}
            body={
              q ? "Check the spelling, or add it by name." : "Repositories show up after the first sweep."
            }
            className="pt-16"
          />
        ) : (
          <div className="relative" style={{ height: virt.getTotalSize() }}>
            {virt.getVirtualItems().map((v) => {
              const r = list[v.index]!;
              const acct = accounts?.find((a) => a.id === r.access[0]?.accountId);
              return (
                <div
                  key={r.id}
                  className={cn(
                    "group/r absolute inset-x-0 grid grid-cols-[minmax(0,1fr)_140px_120px_64px_64px_64px_84px_112px] items-center gap-3 rounded-sm px-3 hover:bg-hover",
                    r.excluded && "opacity-50",
                  )}
                  style={{ top: v.start, height: v.size }}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <HuePicker repo={r} onPick={(hue) => patch(r, { hue })} />
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() =>
                          go({
                            section: "inbox",
                            lens: "all",
                            q: `repo:${r.fullName}`,
                            view: null,
                            item: null,
                          })
                        }
                        className="mono block max-w-full truncate text-left text-[12.5px] text-text-1 hover:underline"
                      >
                        <span className="text-text-3">{r.owner}/</span>
                        {r.name}
                      </button>
                      <span className="flex items-center gap-1.5 truncate text-xs text-text-3">
                        {r.isPrivate && <Icon name="lock" size={11} />}
                        {r.isArchived && <span>Archived</span>}
                        {r.manual && <span>Added by hand</span>}
                        {r.affiliation === "participant" && <span>You take part here</span>}
                        {r.error ? (
                          <span className="truncate text-danger">{r.error}</span>
                        ) : (
                          <span className="truncate">{r.description}</span>
                        )}
                      </span>
                    </div>
                  </div>
                  <span className="flex min-w-0 items-center gap-1.5 text-xs text-text-2">
                    {acct && <Avatar actor={{ login: acct.login, avatarUrl: acct.avatarUrl }} size={16} />}
                    <span className="truncate">{acct?.login ?? "nobody"}</span>
                  </span>
                  <ScopeButton repo={r} onPick={(scope) => patch(r, { scope })} />
                  <span className="counter text-right text-sm text-text-1">{r.openIssues}</span>
                  <span className="counter text-right text-sm text-text-1">{r.openPrs}</span>
                  <span
                    className={cn(
                      "counter text-right text-sm",
                      r.unread ? "text-signal-text" : "text-text-4",
                    )}
                  >
                    {r.unread}
                  </span>
                  <span className="num text-right text-xs text-text-3">
                    {r.lastSyncedAt ? ago(r.lastSyncedAt) : "never"}
                  </span>
                  <span className="flex justify-end gap-0.5">
                    <Toggle
                      on={r.pinned}
                      icon="pin"
                      label={r.pinned ? "Unpin" : "Pin to the top"}
                      onClick={() => patch(r, { pinned: !r.pinned })}
                    />
                    <Toggle
                      on={r.muted}
                      icon="mute"
                      label={r.muted ? "Unmute" : "Mute (keep, but keep it out of Unread)"}
                      onClick={() => patch(r, { muted: !r.muted })}
                    />
                    <Toggle
                      on={r.excluded}
                      icon="eyeOff"
                      label={r.excluded ? "Sweep again" : "Stop sweeping"}
                      onClick={() => patch(r, { excluded: !r.excluded })}
                    />
                    {r.manual && (
                      <IconButton
                        icon="trash"
                        label="Remove"
                        size="xs"
                        tone="ghost"
                        onClick={async () => {
                          if (
                            await confirm({
                              title: `Remove ${r.fullName}?`,
                              body: "Its cached issues and pull requests are deleted from this computer. Nothing changes on GitHub.",
                              confirm: "Remove",
                              danger: true,
                            })
                          )
                            await commands
                              .repoRemove(r.id)
                              .catch((e) => toast.error("Couldn't remove it", errorMessage(e)));
                        }}
                      />
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <AddRepo open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}
