import { LayoutGroup, motion } from "motion/react";
import { type ReactNode, useState } from "react";
import type { Settings } from "@/bindings/Settings";
import { api, openExternal } from "@/lib/api";
import {
  useAppInfo,
  useAuth,
  useOverview,
  useSettings,
  useSettingsUpdate,
  useSweepNow,
} from "@/lib/queries";
import { toast } from "@/stores/ui";
import { Avatar, Skeleton } from "@/ui/Bits";
import { Button } from "@/ui/Button";
import { Segmented, Switch, TextField } from "@/ui/Controls";
import { Icon, type IconName, Logo } from "@/ui/icons";
import p from "../Page.module.css";
import s from "./Settings.module.css";

const ACCENTS: { key: string; color: string; name: string }[] = [
  { key: "lime", color: "#c8ff3d", name: "Lime" },
  { key: "ember", color: "#ff7a3d", name: "Ember" },
  { key: "cyan", color: "#3de0ff", name: "Cyan" },
  { key: "violet", color: "#b48cff", name: "Violet" },
  { key: "rose", color: "#ff5fa2", name: "Rose" },
  { key: "gold", color: "#ffd23d", name: "Gold" },
];

const SECTIONS: { id: string; label: string; icon: IconName }[] = [
  { id: "appearance", label: "Appearance", icon: "palette" },
  { id: "sweeping", label: "Sweeping", icon: "sweep" },
  { id: "notifications", label: "Notifications", icon: "bell" },
  { id: "behavior", label: "Behavior", icon: "bolt" },
  { id: "account", label: "Account", icon: "user" },
  { id: "about", label: "About", icon: "info" },
];

function Row({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className={s.row}>
      <div className={s.rowText}>
        <div className={s.rowTitle}>{title}</div>
        {hint && <div className={s.rowHint}>{hint}</div>}
      </div>
      {children}
    </div>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={`settings-${id}`} className={`${p.card} ${s.section}`}>
      <div className={p.cardHead}>
        <h3 className={p.cardTitle}>{title}</h3>
      </div>
      {children}
    </section>
  );
}

function ThemePreview({
  bg,
  panel,
  card,
  text,
  accent,
}: {
  bg: string;
  panel: string;
  card: string;
  text: string;
  accent: string;
}) {
  return (
    <div className={s.mini} style={{ background: bg }}>
      <div className={s.miniRail} style={{ background: panel }} />
      <div className={s.miniSide} style={{ background: panel }}>
        <i style={{ background: accent, width: "70%" }} />
        <i />
        <i style={{ width: "60%" }} />
        <i style={{ width: "80%" }} />
      </div>
      <div className={s.miniMain}>
        <i style={{ width: "40%", height: 7, background: text, opacity: 0.8 }} />
        {[0, 1].map((k) => (
          <div key={k} className={s.miniCard} style={{ background: card }}>
            <i style={{ width: "30%" }} />
            <i style={{ width: "75%", background: text, opacity: 0.6 }} />
            <i style={{ width: 18, background: accent }} />
          </div>
        ))}
      </div>
    </div>
  );
}

function NumberField({
  value,
  onChange,
  min,
  max,
  suffix,
}: {
  value: number;
  onChange: (n: number) => void;
  min: number;
  max: number;
  suffix: string;
}) {
  const [text, setText] = useState(String(value));
  return (
    <TextField
      className={s.number}
      value={text}
      onChange={(e) => setText(e.target.value.replace(/\D/g, ""))}
      onBlur={() => {
        const n = Math.max(min, Math.min(max, Number(text) || value));
        setText(String(n));
        if (n !== value) onChange(n);
      }}
      trailing={<span style={{ fontSize: 11, color: "var(--text-3)" }}>{suffix}</span>}
    />
  );
}

export function SettingsPage() {
  const { data: settings } = useSettings();
  const { data: auth } = useAuth();
  const { data: info } = useAppInfo();
  const update = useSettingsUpdate();
  const { data: overview } = useOverview();
  const sweepNow = useSweepNow();
  const [active, setActive] = useState("appearance");
  const [shortcut, setShortcut] = useState<string | null>(null);
  if (!settings) {
    return (
      <div className={p.page}>
        <Skeleton height={400} style={{ borderRadius: 16 }} />
      </div>
    );
  }
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    update.mutate({ ...settings, [key]: value });
  const jump = (id: string) => {
    setActive(id);
    document
      .getElementById(`settings-${id}`)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  return (
    <div className={p.page}>
      <div className={p.head}>
        <div>
          <div className={p.kicker}>Settings</div>
          <h1 className={p.title}>Make it yours.</h1>
          <p className={p.lede}>Everything saves instantly and stays on this machine.</p>
        </div>
      </div>
      <div className={s.layout}>
        <LayoutGroup id="settings-nav">
          <nav className={s.nav}>
            {SECTIONS.map((sec) => (
              <button
                key={sec.id}
                type="button"
                className={s.navItem}
                data-active={active === sec.id}
                onClick={() => jump(sec.id)}
              >
                {active === sec.id && (
                  <motion.span
                    layoutId="settings-pill"
                    className={s.navPill}
                    transition={{ type: "spring", stiffness: 500, damping: 38 }}
                  />
                )}
                <Icon name={sec.icon} size={16} />
                {sec.label}
              </button>
            ))}
          </nav>
        </LayoutGroup>
        <div className={s.sections}>
          <Section id="appearance" title="Appearance">
            <div className={s.themes}>
              {[
                {
                  key: "ink",
                  label: "Ink",
                  icon: "moon" as const,
                  preview: (
                    <ThemePreview
                      bg="#07080a"
                      panel="#0d0f13"
                      card="#13161b"
                      text="#f3f5f8"
                      accent="var(--accent)"
                    />
                  ),
                },
                {
                  key: "paper",
                  label: "Paper",
                  icon: "sun" as const,
                  preview: (
                    <ThemePreview
                      bg="#ece9e2"
                      panel="#f6f4ef"
                      card="#ffffff"
                      text="#16181d"
                      accent="var(--accent)"
                    />
                  ),
                },
                {
                  key: "system",
                  label: "Match system",
                  icon: "monitor" as const,
                  preview: (
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr",
                        borderRadius: 9,
                        overflow: "hidden",
                      }}
                    >
                      <ThemePreview
                        bg="#07080a"
                        panel="#0d0f13"
                        card="#13161b"
                        text="#f3f5f8"
                        accent="var(--accent)"
                      />
                      <ThemePreview
                        bg="#ece9e2"
                        panel="#f6f4ef"
                        card="#ffffff"
                        text="#16181d"
                        accent="var(--accent)"
                      />
                    </div>
                  ),
                },
              ].map((t) => (
                <button
                  key={t.key}
                  type="button"
                  className={s.theme}
                  data-on={settings.theme === t.key}
                  onClick={() => set("theme", t.key)}
                >
                  {t.preview}
                  <span>
                    <Icon name={t.icon} size={14} />
                    {t.label}
                  </span>
                </button>
              ))}
            </div>
            <div className={s.rows}>
              <Row
                title="Accent"
                hint="Used for the sweep beam, unread markers and primary actions."
              >
                <div className={s.accents}>
                  {ACCENTS.map((a) => (
                    <motion.button
                      key={a.key}
                      type="button"
                      className={s.accent}
                      data-on={settings.accent === a.key}
                      style={{ background: a.color, color: a.color }}
                      onClick={() => set("accent", a.key)}
                      title={a.name}
                      whileTap={{ scale: 0.85 }}
                    >
                      {settings.accent === a.key && (
                        <Icon
                          name="check"
                          size={15}
                          stroke={2.4}
                          style={{ color: "rgba(0,0,0,0.75)" }}
                        />
                      )}
                    </motion.button>
                  ))}
                </div>
              </Row>
              <Row title="Density" hint="Compact hides snippets and tightens the issue list.">
                <Segmented
                  value={settings.density as "cozy" | "compact"}
                  onChange={(v) => set("density", v)}
                  options={[
                    { value: "cozy", label: "Cozy" },
                    { value: "compact", label: "Compact" },
                  ]}
                />
              </Row>
              <Row title="Reduce motion" hint="Turns off springs, sweeps and particle effects.">
                <Switch
                  on={settings.reduceMotion}
                  onChange={(v) => set("reduceMotion", v)}
                  label="Reduce motion"
                />
              </Row>
            </div>
          </Section>
          <Section id="sweeping" title="Sweeping">
            <div className={s.rows}>
              <Row
                title="Sweep every"
                hint="How often new issues and replies are fetched in the background. One sweep across 200 repos costs about a dozen API calls."
              >
                <Segmented
                  value={String(settings.sweepIntervalMin)}
                  onChange={(v) => set("sweepIntervalMin", Number(v))}
                  options={["2", "5", "10", "15", "30"].map((m) => ({ value: m, label: `${m}m` }))}
                />
              </Row>
              <Row
                title="Deep sweep every"
                hint="Refetches every open issue to catch closures and transfers that quick sweeps can miss."
              >
                <NumberField
                  value={settings.fullSweepHours}
                  min={1}
                  max={168}
                  suffix="h"
                  onChange={(n) => set("fullSweepHours", n)}
                />
              </Row>
              <Row
                title="First import window"
                hint="Issues updated within this many days start unread the first time a repo is swept. Older ones start as read."
              >
                <NumberField
                  value={settings.importWindowDays}
                  min={0}
                  max={365}
                  suffix="d"
                  onChange={(n) => set("importWindowDays", n)}
                />
              </Row>
              <Row
                title="Stale after"
                hint="Open issues with no activity for this long show up in the Stale lens."
              >
                <NumberField
                  value={settings.staleDays}
                  min={1}
                  max={365}
                  suffix="d"
                  onChange={(n) => set("staleDays", n)}
                />
              </Row>
              <Row
                title="Closed issue history"
                hint={
                  <>
                    Also load closed issues so <b>Closed</b> and <b>All</b> show your full history.
                    It loads a little with every sweep so normal sweeps stay fast.{" "}
                    {overview
                      ? `${overview.totalClosed.toLocaleString()} closed issues cached.`
                      : ""}
                  </>
                }
              >
                <div className={s.historyControls}>
                  <Segmented
                    value={settings.closedHistory as "off" | "90d" | "365d" | "all"}
                    onChange={(v) => set("closedHistory", v)}
                    options={[
                      { value: "off", label: "Off" },
                      { value: "90d", label: "90 days" },
                      { value: "365d", label: "1 year" },
                      { value: "all", label: "All time" },
                    ]}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="refresh"
                    disabled={settings.closedHistory === "off"}
                    onClick={() =>
                      api.rebuildHistory().then(() => {
                        sweepNow.mutate(true);
                        toast({
                          tone: "neutral",
                          title: "Rebuilding closed history",
                          body: "A deep sweep is loading every closed issue again.",
                        });
                      })
                    }
                  >
                    Rebuild
                  </Button>
                </div>
              </Row>
              <Row
                title="Repos I contributed to"
                hint="Also sweep repositories where you opened issues, PRs or reviews."
              >
                <Switch
                  on={settings.includeContributed}
                  onChange={(v) => set("includeContributed", v)}
                  label="Include contributed repos"
                />
              </Row>
              <Row title="Forks">
                <Switch
                  on={settings.includeForks}
                  onChange={(v) => set("includeForks", v)}
                  label="Include forks"
                />
              </Row>
              <Row title="Archived repositories">
                <Switch
                  on={settings.includeArchived}
                  onChange={(v) => set("includeArchived", v)}
                  label="Include archived"
                />
              </Row>
            </div>
          </Section>
          <Section id="notifications" title="Notifications">
            <div className={s.rows}>
              <Row title="New issues" hint="Desktop notification when a sweep finds a new issue.">
                <Switch
                  on={settings.notifyNewIssues}
                  onChange={(v) => set("notifyNewIssues", v)}
                  label="Notify on new issues"
                />
              </Row>
              <Row title="New replies" hint="Desktop notification when someone else comments.">
                <Switch
                  on={settings.notifyNewComments}
                  onChange={(v) => set("notifyNewComments", v)}
                  label="Notify on new comments"
                />
              </Row>
              <Row title="Only when I'm mentioned" hint="Silence everything except @mentions.">
                <Switch
                  on={settings.notifyMentionsOnly}
                  onChange={(v) => set("notifyMentionsOnly", v)}
                  label="Mentions only"
                />
              </Row>
            </div>
          </Section>
          <Section id="behavior" title="Behavior">
            <div className={s.rows}>
              <Row
                title="Keep running in the tray"
                hint="Closing the window hides it so sweeps keep running."
              >
                <Switch
                  on={settings.closeToTray}
                  onChange={(v) => set("closeToTray", v)}
                  label="Close to tray"
                />
              </Row>
              <Row
                title="Start on login"
                hint="Launch hidden in the tray when you sign in to your computer."
              >
                <Switch
                  on={settings.autostart}
                  onChange={(v) => set("autostart", v)}
                  label="Start on login"
                />
              </Row>
              <Row
                title="Summon shortcut"
                hint="A global hotkey that shows or hides ZIssueSweep from anywhere. Leave empty to disable."
              >
                <TextField
                  className={s.shortcutInput}
                  icon="keyboard"
                  value={shortcut ?? settings.globalShortcut ?? ""}
                  placeholder="CommandOrControl+Shift+I"
                  onChange={(e) => setShortcut(e.target.value)}
                  onBlur={() => {
                    if (shortcut === null) return;
                    set("globalShortcut", shortcut.trim() || null);
                    setShortcut(null);
                  }}
                />
              </Row>
              <Row
                title="Invisible reply links"
                hint="Replies include a hidden marker so ZIssueSweep can thread them. GitHub shows a normal quote reply."
              >
                <Switch
                  on={settings.replyMarkers}
                  onChange={(v) => set("replyMarkers", v)}
                  label="Reply markers"
                />
              </Row>
            </div>
          </Section>
          <Section id="account" title="Account">
            {auth?.viewer && (
              <div className={s.account}>
                <Avatar login={auth.viewer.login} url={auth.viewer.avatarUrl} size={48} />
                <div style={{ flex: 1 }}>
                  <b>@{auth.viewer.login}</b>
                  <div className={s.storage}>
                    <Icon name={auth.storage === "keychain" ? "shield" : "warning"} size={13} />
                    {auth.storage === "keychain"
                      ? "Token stored in your system keychain"
                      : "Token stored in a private file (no keychain available)"}
                  </div>
                </div>
                <Button
                  variant="secondary"
                  icon="logout"
                  onClick={() => api.signOut(false).then(() => window.location.reload())}
                >
                  Sign out
                </Button>
                <Button
                  variant="danger"
                  icon="trash"
                  onClick={() =>
                    api.signOut(true).then(() => {
                      toast({ tone: "neutral", title: "Signed out and cache cleared" });
                      window.location.reload();
                    })
                  }
                >
                  Sign out & wipe
                </Button>
              </div>
            )}
          </Section>
          <Section id="about" title="About">
            <div className={s.about}>
              <Logo size={52} />
              <div className={s.aboutText}>
                <b>ZIssueSweep</b> <span className="mono">v{info?.version ?? "0.1.0"}</span>
                <br />
                Every issue from every repo, in one inbox. Free software under the GNU GPL v3.0 or
                later.
              </div>
              <Button
                variant="secondary"
                icon="external"
                onClick={() => openExternal("https://github.com/TheHolyOneZ/ZIssueSweep")}
              >
                Source
              </Button>
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}
