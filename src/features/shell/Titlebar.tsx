import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { api, openExternal } from "@/lib/api";
import { isTauri } from "@/lib/platform";
import { useAppInfo, useAuth, useSettings, useStatus, useSweepNow } from "@/lib/queries";
import { ago } from "@/lib/time";
import { useSweep, useUi } from "@/stores/ui";
import { Avatar, Kbd } from "@/ui/Bits";
import { Icon, Logo } from "@/ui/icons";
import { Menu } from "@/ui/Popover";
import { Tooltip } from "@/ui/Tooltip";
import s from "./Titlebar.module.css";

function useNow(interval = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(t);
  }, [interval]);
  return now;
}

function SweepDial() {
  const { data: status } = useStatus();
  const sweep = useSweep();
  const sweepNow = useSweepNow();
  const now = useNow(1000);
  const { data: settings } = useSettings();
  const intervalMs = (settings?.sweepIntervalMin ?? 5) * 60000;
  const nextAt = status?.nextAt ? new Date(status.nextAt).getTime() : null;
  const remaining = nextAt ? Math.max(0, nextAt - now) : 0;
  const progress = sweep.running
    ? sweep.total
      ? sweep.done / sweep.total
      : 0.08
    : nextAt
      ? 1 - Math.min(1, remaining / intervalMs)
      : 0;
  const r = 15;
  const c = 2 * Math.PI * r;
  const label = sweep.running
    ? "Sweeping…"
    : nextAt
      ? `Next sweep in ${Math.ceil(remaining / 60000)}m · click to sweep now`
      : "Sweep now";
  return (
    <Menu
      placement="bottom-end"
      width={220}
      items={[
        {
          key: "sweep",
          label: "Sweep now",
          icon: "sweep",
          kbd: "Ctrl+R",
          onSelect: () => sweepNow.mutate(false),
        },
        {
          key: "deep",
          label: "Deep sweep",
          icon: "layers",
          hint: "rediscover + full",
          onSelect: () => sweepNow.mutate(true),
        },
      ]}
      trigger={
        <button
          type="button"
          className={s.dial}
          data-running={sweep.running}
          aria-label={label}
          title={label}
          onDoubleClick={() => sweepNow.mutate(false)}
        >
          <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">
            <circle cx="17" cy="17" r={r} fill="none" stroke="var(--line-2)" strokeWidth="2" />
            <motion.circle
              cx="17"
              cy="17"
              r={r}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray={c}
              animate={{ strokeDashoffset: c * (1 - progress) }}
              transition={{ type: "spring", stiffness: 80, damping: 20 }}
              transform="rotate(-90 17 17)"
              style={{ filter: "drop-shadow(0 0 3px var(--accent-glow))" }}
            />
            {sweep.running && (
              <g className={s.sweepArc}>
                <path
                  d="M17 2a15 15 0 0 1 10.6 4.4"
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  opacity="0.9"
                />
              </g>
            )}
          </svg>
          <span className={s.dialGlyph}>
            <Icon name="sweep" size={15} stroke={1.8} />
          </span>
        </button>
      }
    />
  );
}

function SweepStatusText() {
  const { data: status } = useStatus();
  const sweep = useSweep();
  useNow(15000);
  const rate = status?.rateLimit;
  let main = "Not swept yet";
  if (sweep.running) {
    main =
      sweep.phase === "discover"
        ? "Discovering repos…"
        : `Sweeping ${sweep.done}/${sweep.total || "…"}`;
  } else if (status?.last?.finishedAt) {
    main = `Swept ${ago(status.last.finishedAt)} ago`.replace("now ago", "just now");
  }
  const sub = sweep.running
    ? (sweep.current ?? "")
    : rate
      ? `${rate.remaining.toLocaleString()} / ${rate.limit.toLocaleString()} API`
      : "";
  return (
    <div className={s.status}>
      <span className={s.statusMain}>{main}</span>
      <span className={s.statusSub}>{sub}</span>
    </div>
  );
}

async function win(action: "minimize" | "toggleMaximize" | "close") {
  if (!isTauri) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  const w = getCurrentWindow();
  if (action === "minimize") await w.minimize();
  if (action === "toggleMaximize") await w.toggleMaximize();
  if (action === "close") await w.close();
}

function WindowControls({ platform }: { platform: string }) {
  if (platform === "macos") return null;
  if (platform === "linux") {
    return (
      <div className={s.linuxWin}>
        <button
          type="button"
          className={s.linuxBtn}
          aria-label="Minimize"
          onClick={() => win("minimize")}
        >
          <Icon name="winMin" size={12} stroke={2} />
        </button>
        <button
          type="button"
          className={s.linuxBtn}
          aria-label="Maximize"
          onClick={() => win("toggleMaximize")}
        >
          <Icon name="winMax" size={11} stroke={1.8} />
        </button>
        <button
          type="button"
          className={`${s.linuxBtn} ${s.linuxClose}`}
          aria-label="Close"
          onClick={() => win("close")}
        >
          <Icon name="winClose" size={11} stroke={2} />
        </button>
      </div>
    );
  }
  return (
    <div className={s.win}>
      <button
        type="button"
        className={s.winBtn}
        aria-label="Minimize"
        onClick={() => win("minimize")}
      >
        <Icon name="winMin" size={14} stroke={1.2} />
      </button>
      <button
        type="button"
        className={s.winBtn}
        aria-label="Maximize"
        onClick={() => win("toggleMaximize")}
      >
        <Icon name="winMax" size={12} stroke={1.2} />
      </button>
      <button
        type="button"
        className={`${s.winBtn} ${s.winClose}`}
        aria-label="Close"
        onClick={() => win("close")}
      >
        <Icon name="winClose" size={13} stroke={1.2} />
      </button>
    </div>
  );
}

export function Titlebar({ sectionLabel }: { sectionLabel: string }) {
  const { data: info } = useAppInfo();
  const { data: auth } = useAuth();
  const setPaletteOpen = useUi((st) => st.setPaletteOpen);
  const setSection = useUi((st) => st.setSection);
  const setShortcutsOpen = useUi((st) => st.setShortcutsOpen);
  const platform = info?.platform ?? "web";
  const mac = platform === "macos";
  const viewer = auth?.viewer;
  return (
    <header
      className={s.bar}
      data-mac={mac}
      data-tauri-drag-region
      onDoubleClick={(e) => e.target === e.currentTarget && win("toggleMaximize")}
    >
      <div className={s.left} data-tauri-drag-region>
        <span className={s.brand} data-tauri-drag-region>
          <Logo size={22} />
          <span data-tauri-drag-region>
            <b>Z</b>IssueSweep
          </span>
        </span>
        <span className={s.crumb} data-tauri-drag-region>
          <Icon name="chevronRight" size={13} />
          {sectionLabel}
        </span>
      </div>
      <button type="button" className={s.search} onClick={() => setPaletteOpen(true)}>
        <Icon name="search" size={15} />
        <span className={s.searchLabel}>Search issues, repos, actions…</span>
        <Kbd>{mac ? "⌘+K" : "Ctrl+K"}</Kbd>
      </button>
      <div className={s.right} data-tauri-drag-region>
        <SweepStatusText />
        <SweepDial />
        <span className={s.divider} />
        {viewer && (
          <Menu
            placement="bottom-end"
            width={230}
            items={[
              { key: "who", section: `Signed in as @${viewer.login}`, label: "" },
              {
                key: "settings",
                label: "Settings",
                icon: "gear",
                kbd: "G+S",
                onSelect: () => setSection("settings"),
              },
              {
                key: "keys",
                label: "Keyboard shortcuts",
                icon: "keyboard",
                kbd: "?",
                onSelect: () => setShortcutsOpen(true),
              },
              {
                key: "gh",
                label: "Open GitHub profile",
                icon: "external",
                onSelect: () => openExternal(`https://github.com/${viewer.login}`),
              },
              { key: "d", divider: true, label: "" },
              {
                key: "out",
                label: "Sign out",
                icon: "logout",
                danger: true,
                onSelect: () => api.signOut(false).then(() => window.location.reload()),
              },
            ]}
            trigger={
              <button type="button" className={s.avatarBtn} aria-label="Account">
                <Tooltip label={`@${viewer.login}`}>
                  <span>
                    <Avatar login={viewer.login} url={viewer.avatarUrl} size={26} />
                  </span>
                </Tooltip>
              </button>
            }
          />
        )}
        <WindowControls platform={platform === "web" ? "windows" : platform} />
      </div>
    </header>
  );
}
