import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Logo } from "@/app/Logo";
import { go, useRoute } from "@/app/nav";
import { play, setSoundPrefs } from "@/app/sound";
import { useUi } from "@/app/stores";
import { originOf, switchTheme } from "@/app/themeSwitch";
import { ZOOM_STEPS } from "@/app/zoom";
import type { FocusStyle, HistoryWindow, Signal, SoundPack, Theme } from "@/bindings";
import { type FullSettings, useAccounts, useAppInfo, useCacheStats, useSettings } from "@/data/hooks";
import { commands, errorMessage } from "@/data/ipc";
import { qk } from "@/data/keys";
import { saveSettings } from "@/data/settings";
import { toast } from "@/data/toasts";
import { AddAccount } from "@/features/accounts/AddAccount";
import { openExternal } from "@/features/item/ops";
import { startTour } from "@/features/tour/Tour";
import { Icon, type IconName } from "@/icons/Icon";
import { useIconHover } from "@/icons/useIconMotion";
import { liveBudget, refillNote } from "@/lib/budget";
import { Avatar } from "@/ui/Avatar";
import { Button } from "@/ui/Button";
import { confirm } from "@/ui/Confirm";
import { Segmented, Switch } from "@/ui/Controls";
import { cn } from "@/ui/cx";
import { Dialog } from "@/ui/Dialog";
import { Slider, TimeField } from "@/ui/Fields";
import { SectionTitle } from "@/ui/Flair";
import { Ticks } from "@/ui/Ticks";
import { ListsPanel } from "./Lists";
import { RulesPanel } from "./Rules";
import { ShortcutsPanel } from "./ShortcutsPanel";
import { SnippetsPanel } from "./Snippets";

const TABS: { id: string; label: string; icon: IconName }[] = [
  { id: "accounts", label: "Accounts", icon: "account" },
  { id: "appearance", label: "Appearance", icon: "sun" },
  { id: "lists", label: "Lists", icon: "list" },
  { id: "sweeping", label: "Sweeping", icon: "refresh" },
  { id: "planning", label: "Planning", icon: "calendar" },
  { id: "notifications", label: "Notifications", icon: "bell" },
  { id: "sound", label: "Sound", icon: "volume" },
  { id: "system", label: "Window and startup", icon: "terminal" },
  { id: "rules", label: "Rules", icon: "rules" },
  { id: "replies", label: "Saved replies", icon: "snippet" },
  { id: "shortcuts", label: "Shortcuts", icon: "keyboard" },
  { id: "data", label: "Data", icon: "repos" },
  { id: "about", label: "About", icon: "info" },
];

export function Row({ title, hint, children }: { title: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-6 border-b border-line-1 py-4 last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-[600] text-text-1">{title}</div>
        {hint && <div className="mt-0.5 text-[13px] text-text-3">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function Section({
  title,
  description,
  children,
  action,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="mb-10">
      <header className="mb-2 flex items-end gap-4">
        <div className="flex-1">
          <h2 className="text-lg font-[680] text-text-1 [font-stretch:82%]">{title}</h2>
          {description && <p className="mt-1 max-w-[62ch] text-sm text-text-2">{description}</p>}
        </div>
        {action}
      </header>
      <div>{children}</div>
    </section>
  );
}

function TabButton({
  id,
  label,
  icon,
  active,
}: {
  id: string;
  label: string;
  icon: IconName;
  active: boolean;
}) {
  const btn = useRef<HTMLButtonElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  useIconHover(btn, svg, icon);
  return (
    <button
      ref={btn}
      type="button"
      role="tab"
      aria-selected={active}
      onClick={() => go({ tab: id }, { replace: true })}
      className={cn(
        "chrome flex h-8 items-center gap-2.5 rounded-sm px-2.5 text-left text-sm transition-colors",
        active
          ? "bg-raised text-text-1 shadow-[inset_0_0_0_1px_var(--line-1)]"
          : "text-text-2 hover:bg-hover hover:text-text-1",
      )}
    >
      <Icon ref={svg} name={icon} size={16} className={active ? "text-signal-text" : "text-text-3"} />
      {label}
    </button>
  );
}

function Accounts() {
  const { data: accounts } = useAccounts();
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  return (
    <Section
      title="Accounts"
      description="Each account sweeps the repositories it can see. A repository two accounts can see is swept once, by the account with the most access. GitHub gives every account 5,000 API points an hour, and a quiet sweep uses a handful."
      action={
        <Button size="sm" tone="signal" icon="plus" onClick={() => setAdding(true)}>
          Add account
        </Button>
      }
    >
      <ul className="flex flex-col gap-2">
        {accounts?.map((a) => (
          <li
            key={a.id}
            className={cn(
              "flex flex-wrap items-center gap-x-4 gap-y-3 rounded-md bg-ground/50 px-4 py-3.5 shadow-[inset_0_0_0_1px_var(--line-1)]",
              !a.enabled && "opacity-60",
            )}
          >
            <Avatar actor={{ login: a.login, avatarUrl: a.avatarUrl }} size={38} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate font-[650] text-text-1">{a.login}</span>
                <span className="text-xs text-text-3">{a.host}</span>
              </div>
              <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-text-3">
                <span>
                  {a.kind === "oauth"
                    ? "Browser sign-in"
                    : a.kind === "gh"
                      ? "From GitHub CLI"
                      : "Personal token"}
                </span>
                <span>
                  {a.storage === "keychain" ? "Token in the system keychain" : "Token in a protected file"}
                </span>
                {!a.notificationsOk && <span>Notifications not available for this token</span>}
              </div>
            </div>
            {a.rate && (
              <div className="hidden w-40 flex-col gap-1 lg:flex">
                <Ticks
                  value={liveBudget(a.rate).remaining / Math.max(1, a.rate.limit)}
                  count={30}
                  height={6}
                  tone="open"
                />
                <span className="text-[11px] text-text-3">
                  {liveBudget(a.rate).remaining} of {a.rate.limit} API points left
                </span>
                <span className="text-[11px] text-text-4">{refillNote(a.rate)}</span>
              </div>
            )}
            <Switch
              label={a.enabled ? `Pause ${a.login}` : `Resume ${a.login}`}
              checked={a.enabled}
              onChange={async (enabled) => {
                try {
                  await commands.accountUpdate(a.id, { enabled, position: null });
                  void qc.invalidateQueries({ queryKey: qk.accounts() });
                } catch (e) {
                  toast.error("Couldn't change the account", errorMessage(e));
                }
              }}
            />
            <Button
              size="sm"
              tone="quiet"
              icon="logout"
              onClick={async () => {
                const ok = await confirm({
                  title: `Sign out ${a.login}?`,
                  body: "The token is removed from this computer. Issues it swept stay in the cache until you clear it, unless another account can see them too.",
                  confirm: "Sign out",
                  danger: true,
                });
                if (!ok) return;
                await commands
                  .accountRemove(a.id, false)
                  .catch((e) => toast.error("Couldn't sign out", errorMessage(e)));
                void qc.invalidateQueries({ queryKey: qk.accounts() });
              }}
            >
              Sign out
            </Button>
            {a.lastError && (
              <div className="flex basis-full items-center gap-3 border-t border-line-1 pt-3">
                <Icon name="warning" size={15} className="shrink-0 text-danger" />
                <span className="min-w-0 flex-1 text-sm text-danger">{a.lastError}</span>
                {a.signedOut && (
                  <Button
                    size="sm"
                    tone="signal"
                    icon="key"
                    onClick={() => useUi.getState().open("signIn", a.id)}
                  >
                    Sign in again
                  </Button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      <Dialog
        open={adding}
        onClose={() => setAdding(false)}
        title="Add an account"
        description="Sign in to another GitHub account, or to a GitHub Enterprise server."
        width={560}
      >
        <AddAccount compact onDone={() => setAdding(false)} />
      </Dialog>
    </Section>
  );
}

const PALETTES = {
  night: { bg: "#0B1018", panel: "#131A26", line: "#2a3344", text: "#E7EAF0" },
  blackout: { bg: "#000000", panel: "#07090D", line: "#222833", text: "#E7EAF0" },
  dusk: { bg: "#1A1F29", panel: "#262D3B", line: "#414a5c", text: "#DFE3EA" },
  forest: { bg: "#08110D", panel: "#132019", line: "#2b3d33", text: "#E3ECE6" },
  contrast: { bg: "#000000", panel: "#000000", line: "#8a93a3", text: "#FFFFFF" },
  day: { bg: "#EDF0F4", panel: "#FFFFFF", line: "#d5dbe4", text: "#0E141F" },
  sepia: { bg: "#EBE3D3", panel: "#F7F1E5", line: "#d8ccb6", text: "#2B2116" },
} as const;

const THEMES: { value: Theme; label: string }[] = [
  { value: "night", label: "Night watch" },
  { value: "blackout", label: "Blackout" },
  { value: "dusk", label: "Dusk" },
  { value: "forest", label: "Forest" },
  { value: "contrast", label: "High contrast" },
  { value: "day", label: "Day watch" },
  { value: "sepia", label: "Sepia" },
  { value: "system", label: "Match the system" },
];

function ThemeCard({
  value,
  label,
  current,
  onPick,
}: {
  value: Theme;
  label: string;
  current: string;
  onPick: (origin: { x: number; y: number } | undefined) => void;
}) {
  const half = value === "system";
  const t = PALETTES[value === "system" ? "night" : value];
  const day = PALETTES.day;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={current === value}
      onClick={(e) => onPick(originOf(e.currentTarget.firstElementChild))}
      className="group/t flex flex-col gap-2 text-left"
    >
      <span
        className={cn(
          "relative block h-[72px] w-[124px] overflow-hidden rounded-md ring-1 ring-line-2 transition-shadow group-hover/t:ring-line-3",
          current === value && "ring-2 ring-signal ring-offset-2 ring-offset-panel group-hover/t:ring-signal",
        )}
      >
        <svg viewBox="0 0 124 72" className="absolute inset-0 h-full w-full" aria-hidden="true">
          <rect width="124" height="72" fill={t.bg} />
          {half && <path d="M124 0 L124 72 L50 72 Z" fill={day.bg} />}
          <rect
            x="20"
            y="10"
            width="98"
            height="56"
            rx="5"
            fill={t.panel}
            stroke={value === "contrast" ? t.line : undefined}
          />
          {half && <path d="M118 10 L118 66 L60 66 Z" fill={day.panel} />}
          <rect x="6" y="10" width="8" height="8" rx="2" className="fill-signal" />
          <rect x="27" y="18" width="38" height="4" rx="2" fill={t.text} opacity="0.85" />
          <rect x="27" y="28" width="60" height="3" rx="1.5" fill={t.line} />
          <rect x="27" y="36" width="48" height="3" rx="1.5" fill={t.line} />
          <circle cx="30" cy="48" r="2.2" className="fill-signal" />
          <rect x="36" y="46.5" width="44" height="3" rx="1.5" fill={t.line} />
        </svg>
      </span>
      <span className={cn("text-sm", current === value ? "font-[600] text-text-1" : "text-text-2")}>
        {label}
      </span>
    </button>
  );
}

const SIGNALS: { value: Signal; label: string; swatch: string }[] = [
  { value: "sodium", label: "Sodium", swatch: "#FFB020" },
  { value: "helium", label: "Helium", swatch: "#FF8FB8" },
  { value: "mercury", label: "Mercury", swatch: "#4FD3E8" },
  { value: "xenon", label: "Xenon", swatch: "#E8ECF5" },
];

function FocusPreview({ look }: { look: FocusStyle }) {
  return (
    <svg viewBox="0 0 64 28" width="64" height="28" aria-hidden="true" className="shrink-0">
      <rect x="6" y="6" width="52" height="16" rx="4" className="fill-hover" />
      <rect x="12" y="11" width="22" height="2.5" rx="1.25" className="fill-text-2" />
      <rect x="12" y="16" width="32" height="2" rx="1" className="fill-text-4" />
      {look === "outline" && (
        <rect
          x="4.5"
          y="4.5"
          width="55"
          height="19"
          rx="5.5"
          fill="none"
          strokeWidth="1.5"
          className="stroke-signal-line"
        />
      )}
      {look === "brackets" &&
        ["M3 9V4H8", "M56 4H61V9", "M61 19V24H56", "M8 24H3V19"].map((d) => (
          <path key={d} d={d} fill="none" strokeWidth="1.5" className="stroke-signal" />
        ))}
    </svg>
  );
}

const FOCUS: { value: FocusStyle; label: string }[] = [
  { value: "outline", label: "Outline" },
  { value: "brackets", label: "Brackets" },
  { value: "tint", label: "Tint only" },
];

function Appearance({ s }: { s: FullSettings }) {
  return (
    <Section title="Appearance">
      <div role="radiogroup" aria-label="Theme" className="mb-4 flex flex-wrap gap-x-3 gap-y-4">
        {THEMES.map((t) => (
          <ThemeCard
            key={t.value}
            value={t.value}
            label={t.label}
            current={s.theme}
            onPick={(o) => switchTheme(t.value, o)}
          />
        ))}
      </div>
      <Row title="Signal color" hint="The color for unread items, focus and the main action.">
        <Segmented
          label="Signal color"
          value={s.signal}
          onChange={(signal) => saveSettings({ signal })}
          options={SIGNALS.map((o) => ({
            value: o.value,
            label: (
              <span className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-full ring-1 ring-line-2" style={{ background: o.swatch }} />
                {o.label}
              </span>
            ),
          }))}
        />
      </Row>
      <Row title="Focus marker" hint="How lists mark the item your keys act on.">
        <div role="radiogroup" aria-label="Focus marker" className="flex gap-2">
          {FOCUS.map((f) => (
            <button
              key={f.value}
              type="button"
              role="radio"
              aria-checked={s.focusStyle === f.value}
              onClick={() => saveSettings({ focusStyle: f.value })}
              className={cn(
                "flex flex-col items-center gap-1 rounded-sm px-2 pt-1.5 pb-1 text-xs transition-colors",
                s.focusStyle === f.value
                  ? "bg-raised font-[600] text-text-1 shadow-[inset_0_0_0_1px_var(--line-2)]"
                  : "text-text-3 hover:bg-hover hover:text-text-1",
              )}
            >
              <FocusPreview look={f.value} />
              {f.label}
            </button>
          ))}
        </div>
      </Row>
      <Row
        title="Zoom"
        hint="Scales the whole window. Ctrl and + or − change it from anywhere, Ctrl 0 resets it."
      >
        <Segmented
          label="Zoom"
          value={String(s.uiScale)}
          onChange={(v) => saveSettings({ uiScale: Number(v) })}
          options={ZOOM_STEPS.map((v) => ({ value: String(v), label: `${v}%` }))}
        />
      </Row>
      <Row
        title="Repository owners"
        hint="Show repositories as owner/name. Turn it off when most of yours share one owner."
      >
        <Switch
          label="Show repository owners"
          checked={s.repoOwner}
          onChange={(repoOwner) => saveSettings({ repoOwner })}
        />
      </Row>
      <Row title="Corners" hint="Rounded panels and rows, or tighter, squarer ones.">
        <Segmented
          label="Corners"
          value={s.corners}
          onChange={(corners) => saveSettings({ corners })}
          options={[
            { value: "round", label: "Rounded" },
            { value: "sharp", label: "Sharp" },
          ]}
        />
      </Row>
      <Row title="Density" hint="Cozy rows show a line of the description. Compact fits about twice as many.">
        <Segmented
          label="Density"
          value={s.density}
          onChange={(density) => saveSettings({ density })}
          options={[
            { value: "cozy", label: "Cozy" },
            { value: "compact", label: "Compact" },
          ]}
        />
      </Row>
      <Row title="Startup animation" hint="The radar lock-on when the app opens. Any key or click skips it.">
        <Switch
          label="Startup animation"
          checked={s.bootAnimation}
          onChange={(bootAnimation) => saveSettings({ bootAnimation })}
        />
      </Row>
      <Row
        title="Motion"
        hint="Calm keeps transitions short and drops the flourishes. Off changes state instantly. Your system's reduce-motion setting counts as Calm."
      >
        <Segmented
          label="Motion"
          value={s.motion}
          onChange={(motion) => saveSettings({ motion })}
          options={[
            { value: "full", label: "Full" },
            { value: "calm", label: "Calm" },
            { value: "off", label: "Off" },
          ]}
        />
      </Row>
    </Section>
  );
}

const PACKS: { value: SoundPack; label: string; hint: string }[] = [
  { value: "sonar", label: "Sonar", hint: "Soft pings with a short echo" },
  { value: "relay", label: "Relay", hint: "Dry clicks and latches" },
  { value: "glass", label: "Glass", hint: "Rounded, marimba-like notes" },
];

function Sound({ s }: { s: FullSettings }) {
  const [volume, setVolume] = useState(s.soundVolume);
  useEffect(() => setVolume(s.soundVolume), [s.soundVolume]);
  return (
    <Section
      title="Sound"
      description="Short sounds for what you do, made on the fly so they stay small and quiet. System notifications keep your system's own sound."
    >
      <Row
        title="Play sounds for"
        hint="Everything adds a tick for moving through lists and flipping switches."
      >
        <Segmented
          label="Play sounds for"
          value={s.sounds}
          onChange={(sounds) => {
            void saveSettings({ sounds });
            if (sounds !== "off") play("sweep", { force: true, pack: s.soundPack });
          }}
          options={[
            { value: "off", label: "Nothing" },
            { value: "actions", label: "Actions" },
            { value: "all", label: "Everything" },
          ]}
        />
      </Row>
      <Row title="Sound set">
        <div role="radiogroup" aria-label="Sound set" className="flex gap-2">
          {PACKS.map((p) => (
            <button
              key={p.value}
              type="button"
              role="radio"
              aria-checked={s.soundPack === p.value}
              title={p.hint}
              onClick={() => {
                void saveSettings({ soundPack: p.value });
                play("done", { force: true, pack: p.value });
              }}
              className={cn(
                "flex h-8 items-center gap-1.5 rounded-sm px-3 text-sm transition-colors",
                s.soundPack === p.value
                  ? "bg-raised font-[600] text-text-1 shadow-[inset_0_0_0_1px_var(--line-2)]"
                  : "text-text-3 hover:bg-hover hover:text-text-1",
              )}
            >
              <Icon
                name="volume"
                size={14}
                className={s.soundPack === p.value ? "text-signal-text" : undefined}
              />
              {p.label}
            </button>
          ))}
        </div>
      </Row>
      <Row title="Volume">
        <Slider
          label="Volume"
          value={volume}
          format={(v) => `${v}%`}
          onChange={(v) => {
            setVolume(v);
            setSoundPrefs({ level: s.sounds, pack: s.soundPack, volume: v });
          }}
          onCommit={(v) => {
            void saveSettings({ soundVolume: v });
            play("notify", { force: true });
          }}
        />
      </Row>
      <Row title="Hear them" hint="Each sound in the current set.">
        <div className="flex flex-wrap justify-end gap-1.5">
          {(
            [
              ["sweep", "Sweep"],
              ["snooze", "Snooze"],
              ["close", "Close"],
              ["send", "Send"],
              ["done", "Merge"],
              ["notify", "Notice"],
              ["error", "Error"],
            ] as const
          ).map(([cue, label]) => (
            <Button key={cue} size="sm" onClick={() => play(cue, { force: true })}>
              {label}
            </Button>
          ))}
        </div>
      </Row>
    </Section>
  );
}

function Sweeping({ s }: { s: FullSettings }) {
  return (
    <Section
      title="Sweeping"
      description="How often ZIssueSweep checks GitHub and what it brings home. A quiet sweep of 200 repositories costs a handful of API points."
    >
      <Row title="Sweep every" hint="Repositories that didn't change are skipped after a cheap check.">
        <Segmented
          label="Sweep interval"
          value={String(s.sweepIntervalMin)}
          onChange={(v) => saveSettings({ sweepIntervalMin: Number(v) })}
          options={["2", "5", "10", "15", "30"].map((v) => ({ value: v, label: `${v} min` }))}
        />
      </Row>
      <Row title="Pull requests" hint="Sweep pull requests along with issues.">
        <Switch
          label="Sweep pull requests"
          checked={s.syncPulls}
          onChange={(v) => saveSettings({ syncPulls: v })}
        />
      </Row>
      <Row
        title="Repositories I contributed to"
        hint="Include repositories where you opened issues or pull requests, not only ones you own or belong to."
      >
        <Switch
          label="Include contributed repositories"
          checked={s.includeContributed}
          onChange={(v) => saveSettings({ includeContributed: v })}
        />
      </Row>
      <Row
        title="Repositories you don't maintain"
        hint="Projects where you report or contribute but can't triage. Your threads keeps what you opened, commented on, were mentioned or assigned in, or follow. Each repository can differ in Repositories."
      >
        <Segmented
          label="Repositories you don't maintain"
          value={s.outsideOnlyMine ? "mine" : "all"}
          onChange={(v) => saveSettings({ outsideOnlyMine: v === "mine" })}
          options={[
            { value: "mine", label: "Your threads" },
            { value: "all", label: "Everything" },
          ]}
        />
      </Row>
      <Row
        title="Your threads anywhere"
        hint="Also bring in issues and pull requests you open or comment on in any other repository, found with one GitHub search per sweep."
      >
        <Switch
          label="Your threads anywhere"
          checked={s.trackParticipating}
          onChange={(v) => saveSettings({ trackParticipating: v })}
        />
      </Row>
      <Row title="Forks">
        <Switch
          label="Include forks"
          checked={s.includeForks}
          onChange={(v) => saveSettings({ includeForks: v })}
        />
      </Row>
      <Row title="Archived repositories">
        <Switch
          label="Include archived repositories"
          checked={s.includeArchived}
          onChange={(v) => saveSettings({ includeArchived: v })}
        />
      </Row>
      <Row
        title="Closed history"
        hint="How far back to load closed issues, so search and the Closed lists are complete."
      >
        <Segmented
          label="Closed history"
          value={s.closedHistory}
          onChange={(v: HistoryWindow) => saveSettings({ closedHistory: v })}
          options={[
            { value: "off", label: "None" },
            { value: "days90", label: "90 days" },
            { value: "days365", label: "1 year" },
            { value: "all", label: "All" },
          ]}
        />
      </Row>
      <Row title="Stale after" hint="Open items with no activity for this long show up under Stale.">
        <Segmented
          label="Stale after"
          value={String(s.staleDays)}
          onChange={(v) => saveSettings({ staleDays: Number(v) })}
          options={["30", "60", "90", "180"].map((v) => ({ value: v, label: `${v} days` }))}
        />
      </Row>
      <Row
        title="Edits count as unread"
        hint="Mark an item unread when its title or description changes, not only on new comments."
      >
        <Switch
          label="Edits count as unread"
          checked={s.countEditsAsUnread}
          onChange={(v) => saveSettings({ countEditsAsUnread: v })}
        />
      </Row>
      <Row
        title="Undo window"
        hint="How long the Undo button stays after a change. Changes reach GitHub when it closes."
      >
        <Segmented
          label="Undo window"
          value={String(s.undoSeconds)}
          onChange={(v) => saveSettings({ undoSeconds: Number(v) })}
          options={["4", "6", "10", "15"].map((v) => ({ value: v, label: `${v} s` }))}
        />
      </Row>
      <Row
        title="Reply markers"
        hint="Add a hidden marker to quote replies so the thread shows which comment you answered. Invisible on GitHub."
      >
        <Switch
          label="Reply markers"
          checked={s.replyMarkers}
          onChange={(v) => saveSettings({ replyMarkers: v })}
        />
      </Row>
    </Section>
  );
}

const WEEKDAYS = [
  { day: 1, short: "Mon", long: "Monday" },
  { day: 2, short: "Tue", long: "Tuesday" },
  { day: 3, short: "Wed", long: "Wednesday" },
  { day: 4, short: "Thu", long: "Thursday" },
  { day: 5, short: "Fri", long: "Friday" },
  { day: 6, short: "Sat", long: "Saturday" },
  { day: 7, short: "Sun", long: "Sunday" },
];

function Planning({ s }: { s: FullSettings }) {
  const toggleDay = (d: number) => {
    const next = s.planWorkdays.includes(d)
      ? s.planWorkdays.filter((x) => x !== d)
      : [...s.planWorkdays, d].sort();
    if (!next.length) {
      toast.error("Pick at least one day to plan work on");
      return;
    }
    void saveSettings({ planWorkdays: next });
  };
  return (
    <Section
      title="Planning"
      description="How the Plan tab spreads work over your days. Plans, notes and reminders stay on this computer and never reach GitHub."
    >
      <Row
        title="Issues per day"
        hint="Auto-plan stops filling a day at this many. The calendar marks days that go over."
      >
        <Segmented
          label="Issues per day"
          value={String(s.planDailyLimit)}
          onChange={(v) => saveSettings({ planDailyLimit: Number(v) })}
          options={["2", "3", "4", "6", "8", "12"].map((v) => ({ value: v, label: v }))}
        />
      </Row>
      <Row
        title="Days you plan work on"
        hint="Auto-plan skips the other days. You can still drag issues onto them."
      >
        <div role="group" aria-label="Planning days" className="flex gap-1">
          {WEEKDAYS.map((w) => {
            const on = s.planWorkdays.includes(w.day);
            return (
              <button
                key={w.day}
                type="button"
                aria-pressed={on}
                aria-label={w.long}
                onClick={() => toggleDay(w.day)}
                className={cn(
                  "h-8 w-11 rounded-sm text-xs font-[600] transition-colors",
                  on
                    ? "bg-signal-soft text-signal-text shadow-[inset_0_0_0_1px_var(--signal-line)]"
                    : "bg-sunken text-text-3 shadow-[inset_0_0_0_1px_var(--line-2)] hover:text-text-1",
                )}
              >
                {w.short}
              </button>
            );
          })}
        </div>
      </Row>
      <Row
        title="Morning summary"
        hint="One notification on planning days listing what's planned, including anything carried over."
      >
        <div className="flex items-center gap-3">
          <TimeField
            label="Summary time"
            minutes={s.planMorningAt}
            disabled={!s.planMorningSummary}
            onChange={(planMorningAt) => saveSettings({ planMorningAt })}
          />
          <Switch
            label="Morning summary"
            checked={s.planMorningSummary}
            onChange={(v) => saveSettings({ planMorningSummary: v })}
          />
        </div>
      </Row>
    </Section>
  );
}

const NOTIFY_HELP = {
  macos: "Nothing showed up? Allow ZIssueSweep in System Settings, Notifications.",
  windows: "Nothing showed up? Check Settings, System, Notifications, and that Do not disturb is off.",
  linux:
    "Nothing showed up? Your desktop needs a notification service; GNOME, KDE and most others include one.",
} as const;

function Notifications({ s }: { s: FullSettings }) {
  const { data: info } = useAppInfo();
  return (
    <Section
      title="Notifications"
      description="System notifications appear while the window is in the background. While you're looking at it, they show as a notice in the corner instead. Muted repositories and snoozed items never notify."
    >
      <Row title="New issues and pull requests">
        <Switch
          label="Notify about new items"
          checked={s.notifyNewItems}
          onChange={(v) => saveSettings({ notifyNewItems: v })}
        />
      </Row>
      <Row title="New comments" hint="On items you're involved in.">
        <Switch
          label="Notify about comments"
          checked={s.notifyComments}
          onChange={(v) => saveSettings({ notifyComments: v })}
        />
      </Row>
      <Row title="Review requests and reviews">
        <Switch
          label="Notify about reviews"
          checked={s.notifyReviews}
          onChange={(v) => saveSettings({ notifyReviews: v })}
        />
      </Row>
      <Row
        title="Only when I'm mentioned"
        hint="Ignore everything above unless it mentions you or asks for your review."
      >
        <Switch
          label="Only mentions"
          checked={s.notifyMentionsOnly}
          onChange={(v) => saveSettings({ notifyMentionsOnly: v })}
        />
      </Row>
      <Row title="Try it" hint={info ? NOTIFY_HELP[info.platform] : undefined}>
        <Button
          size="sm"
          icon="bell"
          onClick={() => {
            void commands.notifyTest();
            toast.info("Test notification sent", "It shows up the way your system shows notifications.");
          }}
        >
          Send a test notification
        </Button>
      </Row>
    </Section>
  );
}

function ShortcutCapture({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [capturing, setCapturing] = useState(false);
  useEffect(() => {
    if (!capturing) return;
    const on = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return setCapturing(false);
      if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;
      const parts = [
        e.ctrlKey || e.metaKey ? "CommandOrControl" : null,
        e.altKey ? "Alt" : null,
        e.shiftKey ? "Shift" : null,
        e.key.length === 1 ? e.key.toUpperCase() : e.key,
      ].filter(Boolean);
      if (parts.length < 2) return;
      onChange(parts.join("+"));
      setCapturing(false);
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, [capturing, onChange]);
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => setCapturing(true)}
        className={cn(
          "mono h-8 min-w-48 rounded-sm bg-sunken px-3 text-left text-xs shadow-[inset_0_0_0_1px_var(--line-2)]",
          capturing && "text-signal-text shadow-[inset_0_0_0_1px_var(--signal-line)]",
        )}
      >
        {capturing ? "Press the keys" : value || "Not set"}
      </button>
      {value && (
        <Button size="sm" tone="quiet" onClick={() => onChange("")}>
          Clear
        </Button>
      )}
    </div>
  );
}

function System({ s }: { s: FullSettings }) {
  const { data: info } = useAppInfo();
  return (
    <Section title="Window and startup">
      <Row
        title="Keep running in the tray"
        hint="Closing the window hides it. Sweeps and notifications continue."
      >
        <Switch
          label="Close to tray"
          checked={s.closeToTray}
          onChange={(v) => saveSettings({ closeToTray: v })}
        />
      </Row>
      <Row title="Start when I log in" hint="Starts hidden in the tray.">
        <Switch
          label="Start on login"
          checked={s.autostart}
          onChange={(v) => saveSettings({ autostart: v })}
        />
      </Row>
      <Row
        title="Show or hide from anywhere"
        hint={
          info?.wayland
            ? "A global shortcut that brings the window forward or hides it. On Wayland some desktops don't pass shortcuts to apps; if it doesn't react, add a shortcut in your desktop settings that runs zissuesweep, which brings the open window forward."
            : "A global shortcut that brings the window forward or hides it."
        }
      >
        <ShortcutCapture value={s.globalShortcut} onChange={(v) => saveSettings({ globalShortcut: v })} />
      </Row>
    </Section>
  );
}

function fmtBytes(n: number) {
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function Data() {
  const { data: stats, refetch } = useCacheStats();
  const { data: info } = useAppInfo();
  const qc = useQueryClient();
  const file = useRef<HTMLInputElement>(null);
  return (
    <>
      <Section
        title="Data"
        description="Everything ZIssueSweep knows lives in one database on this computer."
      >
        <dl className="mb-4 grid grid-cols-4 gap-2">
          {(
            [
              ["On disk", stats ? fmtBytes(stats.dbBytes) : "…"],
              ["Repositories", stats?.repos ?? "…"],
              ["Issues and PRs", stats?.items ?? "…"],
              ["Comments", stats?.comments ?? "…"],
            ] as const
          ).map(([k, v]) => (
            <div
              key={k}
              className="rounded-md bg-ground/50 px-3.5 py-3 shadow-[inset_0_0_0_1px_var(--line-1)]"
            >
              <dd className="counter text-xl text-text-1">{v}</dd>
              <dt className="text-xs text-text-3">{k}</dt>
            </div>
          ))}
        </dl>
        <Row title="Location" hint={<span className="mono select-text">{info?.dataDir}</span>}>
          <span />
        </Row>
        <Row title="Compact the database" hint="Reclaims space after lots of items were removed.">
          <Button
            size="sm"
            icon="refresh"
            onClick={async () => {
              await commands.cacheCompact();
              void refetch();
              toast.ok("Database compacted");
            }}
          >
            Compact
          </Button>
        </Row>
        <Row
          title="Reload closed history"
          hint="Fetches closed issues again for the history window you chose."
        >
          <Button
            size="sm"
            icon="stale"
            onClick={() => commands.historyRebuild().then(() => toast.info("History reload started"))}
          >
            Reload history
          </Button>
        </Row>
      </Section>
      <Section
        title="Export and import"
        description="Settings, saved views, boards, rules and saved replies, as one JSON file. Tokens are never included."
      >
        <div className="flex gap-2">
          <Button
            size="sm"
            icon="copy"
            onClick={async () => {
              const json = await commands.settingsExport();
              const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
              const a = document.createElement("a");
              a.href = url;
              a.download = `zissuesweep-settings-${new Date().toISOString().slice(0, 10)}.json`;
              a.click();
              URL.revokeObjectURL(url);
            }}
          >
            Export
          </Button>
          <Button size="sm" icon="file" onClick={() => file.current?.click()}>
            Import
          </Button>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                await commands.settingsImport(await f.text());
                void qc.invalidateQueries();
                toast.ok("Settings imported");
              } catch (err) {
                toast.error("Couldn't import that file", errorMessage(err));
              }
              e.target.value = "";
            }}
          />
        </div>
      </Section>
      <Section
        title="Start over"
        description="For a clean slate, for example to try things out. Neither of these touches anything on GitHub."
      >
        <Row
          title="Rescan from scratch"
          hint="Forgets every cached issue and pull request, with your read state, snoozes, plans and notes, then sweeps everything again. Accounts, settings, rules, views and orders stay."
        >
          <Button
            size="sm"
            tone="danger"
            icon="refresh"
            onClick={async () => {
              if (
                !(await confirm({
                  title: "Rescan from scratch?",
                  body: "Read and snoozed states, plans and notes are lost. The next sweep fetches everything again, which can take a few minutes.",
                  confirm: "Rescan",
                  danger: true,
                }))
              )
                return;
              await commands.cacheClear();
              void qc.invalidateQueries();
              toast.ok("Cache cleared, sweeping again");
            }}
          >
            Rescan
          </Button>
        </Row>
        <Row
          title="Reset everything"
          hint="Signs out every account and removes its token, deletes all settings, rules, views, saved replies, orders and cached data, and opens the welcome screen as if the app were just installed."
        >
          <Button size="sm" tone="danger" icon="trash" onClick={resetEverything}>
            Reset everything
          </Button>
        </Row>
      </Section>
    </>
  );
}

async function resetEverything() {
  const ok = await confirm({
    title: "Reset everything?",
    body: "Every account is signed out and all local data is deleted. This can't be undone. Your issues on GitHub stay exactly as they are.",
    confirm: "Reset everything",
    danger: true,
  });
  if (!ok) return;
  try {
    await commands.resetEverything();
  } catch (e) {
    toast.error("Couldn't reset", errorMessage(e));
    return;
  }
  for (const key of Object.keys(localStorage)) if (key.startsWith("zis-")) localStorage.removeItem(key);
  window.location.hash = "";
  window.location.reload();
}

const LINKS: { icon: IconName; title: string; url: string }[] = [
  { icon: "globe", title: "Homepage and downloads", url: "https://zsync.eu/zissuesweep/" },
  { icon: "code", title: "Source code", url: "https://github.com/TheHolyOneZ/ZIssueSweep" },
  { icon: "person", title: "Made by TheHolyOneZ", url: "https://github.com/TheHolyOneZ" },
  { icon: "shapes", title: "More projects", url: "https://zsync.eu" },
];

function About() {
  const { data: info } = useAppInfo();
  return (
    <Section title="About">
      <div className="overflow-hidden rounded-md shadow-[inset_0_0_0_1px_var(--line-1)]">
        <div className="flex items-center gap-4 bg-ground/50 px-5 py-4">
          <Logo size={40} />
          <div className="flex-1">
            <div className="text-md font-[680] text-text-1">ZIssueSweep {info?.version}</div>
            <div className="text-sm text-text-3">Free software under the GPL-3.0-or-later license.</div>
          </div>
        </div>
        <ul aria-label="Links" className="flex flex-col border-t border-line-1">
          {LINKS.map((l) => (
            <li key={l.url} className="border-b border-line-1 last:border-b-0">
              <button
                type="button"
                onClick={() => openExternal(l.url)}
                className="group/link flex w-full items-center gap-3 px-5 py-2.5 text-left transition-colors hover:bg-hover"
              >
                <Icon
                  name={l.icon}
                  size={16}
                  className="shrink-0 text-text-3 group-hover/link:text-signal-text"
                />
                <span className="flex-1 text-sm text-text-1">{l.title}</span>
                <span className="mono truncate text-xs text-text-3">
                  {l.url.replace(/^https:\/\//, "").replace(/\/$/, "")}
                </span>
                <Icon
                  name="external"
                  size={13}
                  className="shrink-0 text-text-4 transition-transform group-hover/link:translate-x-0.5 group-hover/link:-translate-y-0.5 group-hover/link:text-text-2"
                />
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-4 flex items-center gap-4 rounded-md px-5 py-3 shadow-[inset_0_0_0_1px_var(--line-1)]">
        <p className="flex-1 text-sm text-text-2">New here, or forgot where something lives?</p>
        <Button size="sm" icon="views" onClick={startTour}>
          Take the tour
        </Button>
      </div>
      <div className="mt-6 flex flex-col gap-2 text-sm text-text-2">
        <p>
          Built with Tauri, React, TanStack and SQLite. Animation by GSAP under its standard no-charge
          license.
        </p>
        <p>
          The radar, split-flap counter, spark and title shuffle effects come from React Bits by David Haz,
          licensed MIT with the Commons Clause. Icons are drawn on Lucide's geometry (ISC).
        </p>
        <p>Type set in Archivo and Martian Mono, both under the SIL Open Font License.</p>
        <p>
          The full license texts are in THIRD-PARTY-NOTICES.md, installed with the app and kept with the
          source code.
        </p>
      </div>
    </Section>
  );
}

export function SettingsScreen() {
  const route = useRoute();
  const { data: s } = useSettings();
  const tab = TABS.some((t) => t.id === route.tab) ? route.tab! : "appearance";
  return (
    <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-tl-lg bg-panel shadow-[inset_0_1px_0_var(--line-1),inset_1px_0_0_var(--line-1)]">
      <div
        role="tablist"
        aria-label="Settings"
        aria-orientation="vertical"
        className="flex w-[230px] shrink-0 flex-col gap-px border-r border-line-1 px-3 pt-8"
      >
        <SectionTitle text="Settings" className="mb-5 px-2" />
        {TABS.map((t) => (
          <TabButton key={t.id} {...t} active={tab === t.id} />
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[780px] px-10 pt-10 pb-16">
          {s && tab === "accounts" && <Accounts />}
          {s && tab === "appearance" && <Appearance s={s} />}
          {tab === "lists" && <ListsPanel />}
          {s && tab === "sweeping" && <Sweeping s={s} />}
          {s && tab === "planning" && <Planning s={s} />}
          {s && tab === "notifications" && <Notifications s={s} />}
          {s && tab === "sound" && <Sound s={s} />}
          {s && tab === "system" && <System s={s} />}
          {tab === "rules" && <RulesPanel />}
          {tab === "replies" && <SnippetsPanel />}
          {s && tab === "shortcuts" && <ShortcutsPanel s={s} />}
          {tab === "data" && <Data />}
          {tab === "about" && <About />}
        </div>
      </div>
    </div>
  );
}
