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

function SweepControl() {
  const { data: status } = useStatus();
  const { data: settings } = useSettings();
  const sweep = useSweep();
  const sweepNow = useSweepNow();
  const now = useNow(1000);
  const intervalMs = (settings?.sweepIntervalMin ?? 5) * 60000;
  const nextAt = status?.nextAt ? new Date(status.nextAt).getTime() : null;
  const remaining = nextAt ? Math.max(0, nextAt - now) : 0;
  const known = (sweep.phase === "sweep" || sweep.phase === "history") && sweep.total > 0;
  const fraction = sweep.running
    ? known
      ? sweep.done / sweep.total
      : null
    : nextAt
      ? 1 - Math.min(1, remaining / intervalMs)
      : 0;
  const r = 7.5;
  const c = 2 * Math.PI * r;
  const rate = status?.rateLimit;
  let main = "Not swept yet";
  let sub = "";
  if (sweep.running) {
    main = !known
      ? "Finding repos…"
      : sweep.phase === "history"
        ? `Closed history ${sweep.done}/${sweep.total}`
        : `Sweeping ${sweep.done}/${sweep.total}`;
    sub = sweep.current ?? "";
  } else {
    if (status?.last?.finishedAt)
      main = `Swept ${ago(status.last.finishedAt)} ago`.replace("now ago", "just now");
    const next = nextAt
      ? remaining < 60000
        ? "next in <1m"
        : `next in ${Math.ceil(remaining / 60000)}m`
      : "";
    sub = [next, rate ? `${rate.remaining.toLocaleString()} API left` : ""]
      .filter(Boolean)
      .join(" · ");
  }
  const items = sweep.running
    ? [
        {
          key: "running",
          label: known ? `Sweeping ${sweep.done} of ${sweep.total} repos` : "Finding repositories…",
          icon: "refresh" as const,
          disabled: true,
          onSelect: () => {},
        },
      ]
    : [
        {
          key: "sweep",
          label: "Sweep now",
          icon: "sweep" as const,
          kbd: "Ctrl+R",
          onSelect: () => sweepNow.mutate(false),
        },
        {
          key: "deep",
          label: "Deep sweep",
          icon: "layers" as const,
          hint: "rediscover + refetch",
          onSelect: () => sweepNow.mutate(true),
        },
      ];
  return (
    <Menu
      placement="bottom-end"
      width={250}
      items={items}
      trigger={
        <button
          type="button"
          className={s.control}
          data-running={sweep.running}
          aria-label={`${main}. ${sub}`}
        >
          <svg
            className={fraction === null ? s.ringSpin : undefined}
            width="20"
            height="20"
            viewBox="0 0 20 20"
            aria-hidden="true"
          >
            <circle cx="10" cy="10" r={r} fill="none" stroke="var(--line-3)" strokeWidth="2" />
            {fraction === null ? (
              <circle
                cx="10"
                cy="10"
                r={r}
                fill="none"
                stroke="var(--accent)"
                strokeWidth="2"
                strokeLinecap="round"
                strokeDasharray={`${c * 0.28} ${c}`}
              />
            ) : (
              <motion.circle
                cx="10"
                cy="10"
                r={r}
                fill="none"
                stroke="var(--accent)"
                strokeWidth="2"
                strokeLinecap="round"
                strokeDasharray={c}
                initial={false}
                animate={{ strokeDashoffset: c * (1 - Math.max(0.02, fraction)) }}
                transition={{ type: "spring", stiffness: 80, damping: 20 }}
                transform="rotate(-90 10 10)"
              />
            )}
          </svg>
          <span className={s.status}>
            <span className={s.statusMain}>{main}</span>
            <span className={s.statusSub}>{sub}</span>
          </span>
          <Icon name="chevronDown" size={13} className={s.controlChevron} />
        </button>
      }
    />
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
        <Kbd size="sm">{mac ? "⌘+K" : "Ctrl+K"}</Kbd>
      </button>
      <div className={s.right} data-tauri-drag-region>
        <SweepControl />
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
