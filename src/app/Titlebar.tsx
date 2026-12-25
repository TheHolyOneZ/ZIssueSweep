import { getCurrentWindow } from "@tauri-apps/api/window";
import { primaryKey } from "@/actions/registry";
import { useAccounts, useAppInfo, useCounts } from "@/data/hooks";
import { inTauri } from "@/data/ipc";
import { Icon, type IconName } from "@/icons/Icon";
import { liveBudget } from "@/lib/budget";
import { Avatar } from "@/ui/Avatar";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cx";
import { IconButton } from "@/ui/IconButton";
import { Kbd } from "@/ui/Kbd";
import { Popover } from "@/ui/Popover";
import { Ticks } from "@/ui/Ticks";
import { Tooltip } from "@/ui/Tooltip";
import { Logo } from "./Logo";
import { DEFAULTS, go, type Section, useNav } from "./nav";
import { SyncDial } from "./SyncDial";
import { useUi } from "./stores";

const TABS: { section: Section; icon: IconName; label: string; action: string }[] = [
  { section: "inbox", icon: "inbox", label: "Inbox", action: "nav.inbox" },
  { section: "pulls", icon: "pulls", label: "Pull requests", action: "nav.pulls" },
  { section: "plan", icon: "calendar", label: "Plan", action: "nav.plan" },
  { section: "board", icon: "board", label: "Board", action: "nav.board" },
  { section: "overview", icon: "overview", label: "Overview", action: "nav.overview" },
  { section: "activity", icon: "activity", label: "Activity", action: "nav.activity" },
  { section: "repos", icon: "repos", label: "Repositories", action: "nav.repos" },
];

function win(fn: (w: ReturnType<typeof getCurrentWindow>) => Promise<unknown>) {
  if (!inTauri) return;
  void fn(getCurrentWindow()).catch(() => {});
}

function Accounts() {
  const { data: accounts } = useAccounts();
  if (!accounts?.length) return null;
  const broken = accounts.some((a) => a.lastError);
  return (
    <Popover
      placement="bottom-end"
      width={300}
      trigger={
        <button
          type="button"
          aria-label="Accounts"
          className="chrome flex h-8 items-center rounded-sm px-1.5 hover:bg-hover data-[open]:bg-hover"
        >
          <span className="flex items-center">
            {accounts.slice(0, 3).map((a, i) => (
              <Avatar
                key={a.id}
                actor={{ login: a.login, avatarUrl: a.avatarUrl }}
                size={22}
                ring
                className={cn(
                  i > 0 && "-ml-2",
                  !a.enabled && "opacity-40 grayscale",
                  a.lastError && "ring-danger",
                )}
              />
            ))}
          </span>
          {broken && <span className="ml-1 size-1.5 rounded-full bg-danger" />}
        </button>
      }
    >
      {(close) => (
        <div className="flex flex-col p-1.5">
          {accounts.map((a) => (
            <div key={a.id} className="flex items-center gap-2.5 rounded-sm px-2 py-2">
              <Avatar actor={{ login: a.login, avatarUrl: a.avatarUrl }} size={28} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-[600] text-text-1">{a.login}</div>
                <div className={cn("text-xs text-text-3", !a.lastError && "truncate")}>
                  {a.lastError ? <span className="text-danger">{a.lastError}</span> : a.host}
                </div>
                {a.rate && (
                  <Ticks
                    value={liveBudget(a.rate).remaining / Math.max(1, a.rate.limit)}
                    count={30}
                    height={5}
                    tone="open"
                    className="mt-1.5"
                  />
                )}
                {a.signedOut && (
                  <Button
                    size="xs"
                    tone="signal"
                    icon="key"
                    className="mt-2"
                    onClick={() => {
                      close();
                      useUi.getState().open("signIn", a.id);
                    }}
                  >
                    Sign in again
                  </Button>
                )}
              </div>
            </div>
          ))}
          <div className="mt-1 border-t border-line-1 pt-1.5">
            <Button
              tone="quiet"
              size="sm"
              icon="plus"
              className="w-full justify-start"
              onClick={() => {
                go({ section: "settings", tab: "accounts" });
                close();
              }}
            >
              Add or manage accounts
            </Button>
          </div>
        </div>
      )}
    </Popover>
  );
}

function Tabs() {
  const section = useNav((s) => s.route.section);
  const { data: counts } = useCounts({ scope: "all", lens: "inbox", q: "" }, []);
  const of = (lens: string) => counts?.lenses.find((l) => l.lens === lens)?.count ?? 0;
  const badge: Partial<Record<Section, { n: number; lit: boolean }>> = {
    inbox: { n: of("inbox"), lit: true },
    pulls: { n: of("review"), lit: true },
    plan: { n: of("today"), lit: false },
  };
  return (
    <nav aria-label="Sections" data-tour="rail" className="chrome flex shrink-0 items-center gap-0.5">
      {TABS.map((t) => {
        const active = section === t.section;
        const b = badge[t.section];
        return (
          <Tooltip key={t.section} label={t.label} keys={primaryKey(t.action)} placement="bottom">
            <button
              type="button"
              aria-label={t.label}
              aria-current={active ? "page" : undefined}
              data-action={t.action}
              onClick={() => go({ section: t.section })}
              className={cn(
                "flex h-8 items-center gap-1.5 rounded-sm px-2.5 text-sm font-[550] transition-colors duration-150",
                active ? "bg-raised text-text-1" : "text-text-2 hover:bg-hover hover:text-text-1",
              )}
            >
              <Icon name={t.icon} size={16} className="shrink-0 min-[1180px]:hidden" />
              <span className="hidden min-[1180px]:inline">{t.label}</span>
              {!!b?.n && (
                <span className={cn("counter text-xs", b.lit ? "text-signal-text" : "text-text-3")}>
                  {b.n > 999 ? "999+" : b.n}
                </span>
              )}
            </button>
          </Tooltip>
        );
      })}
    </nav>
  );
}

function SessionButton() {
  const active = useNav((s) => s.route.section === "session");
  const { data: counts } = useCounts({ scope: "all", lens: "inbox", q: "" }, []);
  const n = counts?.session ?? 0;
  return (
    <Button
      size="sm"
      tone={n && !active ? "lamp" : "default"}
      icon="session"
      data-action="nav.session"
      aria-label="Start a sweep session"
      title={n ? `Sweep session: ${n} unread, one card at a time` : "Sweep session"}
      onClick={() => go({ ...DEFAULTS.session })}
    >
      <span className="hidden min-[1020px]:inline">Sweep</span>
      {n > 0 && <span className="num min-[1020px]:ml-1.5">{n > 999 ? "999+" : n}</span>}
    </Button>
  );
}

const WIN_BUTTON = "grid h-8 w-9 place-items-center rounded-sm text-text-3 hover:bg-hover hover:text-text-1";

export function Titlebar({ minimal }: { minimal?: boolean }) {
  const depth = useNav((s) => s.depth);
  const maxDepth = useNav((s) => s.maxDepth);
  const settings = useNav((s) => s.route.section === "settings");
  const { data: info } = useAppInfo();
  const mac = info?.platform === "macos";
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: double-clicking the window title bar maximizes, like every desktop app
    <header
      data-tauri-drag-region
      className={cn(
        "chrome relative z-[30] flex h-[var(--titlebar-h)] shrink-0 items-center gap-1 bg-ground pr-1.5",
        mac ? "pl-[84px]" : "pl-3",
      )}
      onDoubleClick={(e) => {
        if (e.target === e.currentTarget) win((w) => w.toggleMaximize());
      }}
    >
      {!mac && (
        <span className="mr-1.5 flex items-center" data-tauri-drag-region>
          <Logo size={20} />
        </span>
      )}
      {!minimal && (
        <>
          <IconButton
            icon="back"
            label="Back"
            tipKeys={primaryKey("nav.back")}
            size="xs"
            tone="ghost"
            disabled={depth <= 0}
            onClick={() => useNav.getState().back()}
          />
          <IconButton
            icon="forward"
            label="Forward"
            tipKeys={primaryKey("nav.forward")}
            size="xs"
            tone="ghost"
            className="mr-1.5"
            disabled={depth >= maxDepth}
            onClick={() => useNav.getState().forward()}
          />
          <Tabs />
        </>
      )}
      <div data-tauri-drag-region className="h-full min-w-4 flex-1" />
      {!minimal && (
        <>
          <button
            type="button"
            aria-label="Search or run a command"
            onClick={() => useUi.getState().open("palette")}
            data-tour="palette"
            className="flex h-8 items-center gap-2 rounded-sm px-2 text-sm text-text-3 transition-colors hover:bg-hover hover:text-text-1 min-[1380px]:mr-1 min-[1380px]:w-[210px] min-[1380px]:bg-panel min-[1380px]:px-2.5"
          >
            <Icon name="search" size={15} />
            <span className="hidden flex-1 truncate text-left min-[1380px]:inline">Search or run</span>
            <Kbd keys="mod+k" className="hidden! min-[1380px]:inline-flex!" />
          </button>
          <SessionButton />
          <SyncDial />
          <Accounts />
          <IconButton
            icon="settings"
            label="Settings"
            tipKeys={primaryKey("nav.settings")}
            action="nav.settings"
            size="md"
            aria-current={settings ? "page" : undefined}
            className={settings ? "bg-raised text-text-1" : undefined}
            onClick={() => go({ section: "settings" })}
          />
        </>
      )}
      {!mac && (
        <div className="ml-1 flex items-center">
          <button
            type="button"
            aria-label="Minimize"
            onClick={() => win((w) => w.minimize())}
            className={WIN_BUTTON}
          >
            <Icon name="winMin" size={14} />
          </button>
          <button
            type="button"
            aria-label="Maximize"
            onClick={() => win((w) => w.toggleMaximize())}
            className={WIN_BUTTON}
          >
            <Icon name="winMax" size={12} />
          </button>
          <button
            type="button"
            aria-label="Close window"
            onClick={() => win((w) => w.close())}
            className={cn(WIN_BUTTON, "hover:bg-danger hover:text-white")}
          >
            <Icon name="winClose" size={14} />
          </button>
        </div>
      )}
    </header>
  );
}
