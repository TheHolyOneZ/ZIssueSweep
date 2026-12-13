import { getCurrentWindow } from "@tauri-apps/api/window";
import { primaryKey } from "@/actions/registry";
import { useAccounts, useAppInfo } from "@/data/hooks";
import { inTauri } from "@/data/ipc";
import { Icon } from "@/icons/Icon";
import { liveBudget } from "@/lib/budget";
import { Avatar } from "@/ui/Avatar";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cx";
import { IconButton } from "@/ui/IconButton";
import { Kbd } from "@/ui/Kbd";
import { Popover } from "@/ui/Popover";
import { Ticks } from "@/ui/Ticks";
import { Logo } from "./Logo";
import { go, useNav, useRouteBase } from "./nav";
import { SyncDial, SyncLine } from "./SyncDial";
import { useUi } from "./stores";

const TITLES: Record<string, string> = {
  inbox: "Inbox",
  pulls: "Pull requests",
  plan: "Plan",
  board: "Board",
  overview: "Overview",
  activity: "Activity",
  repos: "Repositories",
  settings: "Settings",
  session: "Sweep session",
  onboarding: "Welcome",
};

const LENS_TITLES: Record<string, string> = {
  inbox: "Unread",
  review: "Review requests",
  assigned: "Assigned",
  mentioned: "Mentioned",
  needsReply: "Needs reply",
  created: "Created by me",
  stale: "Stale",
  snoozed: "Snoozed",
  today: "Planned today",
  open: "Open",
  closed: "Closed",
  all: "Everything",
};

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

export function Titlebar({ minimal }: { minimal?: boolean }) {
  const route = useRouteBase();
  const depth = useNav((s) => s.depth);
  const maxDepth = useNav((s) => s.maxDepth);
  const { data: info } = useAppInfo();
  const mac = info?.platform === "macos";
  const crumb = route.section === "inbox" || route.section === "pulls" ? LENS_TITLES[route.lens] : null;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: double-clicking the window title bar maximizes, like every desktop app
    <header
      data-tauri-drag-region
      className={cn(
        "chrome relative z-[30] flex h-[var(--titlebar-h)] shrink-0 items-center gap-1 bg-ground pr-1",
        mac ? "pl-[84px]" : "pl-3",
      )}
      onDoubleClick={(e) => {
        if (e.target === e.currentTarget) win((w) => w.toggleMaximize());
      }}
    >
      {!mac && (
        <span className="mr-2 flex items-center" data-tauri-drag-region>
          <Logo size={20} />
        </span>
      )}
      {!minimal && (
        <IconButton
          icon="back"
          label="Back"
          tipKeys={primaryKey("nav.back")}
          size="sm"
          disabled={depth <= 0}
          onClick={() => useNav.getState().back()}
        />
      )}
      {!minimal && (
        <IconButton
          icon="forward"
          label="Forward"
          tipKeys={primaryKey("nav.forward")}
          size="sm"
          disabled={depth >= maxDepth}
          onClick={() => useNav.getState().forward()}
        />
      )}
      <div
        data-tauri-drag-region
        className="ml-2 flex min-w-0 items-center gap-1.5 text-sm [font-stretch:92%]"
      >
        <span data-tauri-drag-region className="font-[600] text-text-1">
          {TITLES[route.section]}
        </span>
        {crumb && (
          <>
            <Icon name="chevronRight" size={12} className="text-text-4" />
            <span data-tauri-drag-region className="truncate text-text-3">
              {crumb}
            </span>
          </>
        )}
      </div>
      <div data-tauri-drag-region className="flex flex-1 justify-center px-4">
        {!minimal && (
          <button
            type="button"
            onClick={() => useUi.getState().open("palette")}
            data-tour="palette"
            className="group/pal flex h-7 w-full max-w-[420px] items-center gap-2 rounded-sm bg-sunken px-2.5 text-sm text-text-3 shadow-[inset_0_0_0_1px_var(--line-1)] transition-shadow hover:shadow-[inset_0_0_0_1px_var(--line-3)]"
          >
            <Icon name="search" size={14} />
            <span className="flex-1 truncate text-left">Search or run a command</span>
            <Kbd keys="mod+k" />
          </button>
        )}
      </div>
      {!minimal && <SyncDial />}
      {!minimal && <Accounts />}
      {!mac && (
        <div className="ml-1 flex items-center">
          <button
            type="button"
            aria-label="Minimize"
            onClick={() => win((w) => w.minimize())}
            className="grid h-8 w-10 place-items-center rounded-sm text-text-3 hover:bg-hover hover:text-text-1"
          >
            <Icon name="winMin" size={14} />
          </button>
          <button
            type="button"
            aria-label="Maximize"
            onClick={() => win((w) => w.toggleMaximize())}
            className="grid h-8 w-10 place-items-center rounded-sm text-text-3 hover:bg-hover hover:text-text-1"
          >
            <Icon name="winMax" size={12} />
          </button>
          <button
            type="button"
            aria-label="Close window"
            onClick={() => win((w) => w.close())}
            className="grid h-8 w-10 place-items-center rounded-sm text-text-3 hover:bg-danger hover:text-white"
          >
            <Icon name="winClose" size={14} />
          </button>
        </div>
      )}
      <SyncLine />
    </header>
  );
}
