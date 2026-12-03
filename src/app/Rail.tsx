import { useLayoutEffect, useRef, useState } from "react";
import { primaryKey } from "@/actions/registry";
import { useCounts } from "@/data/hooks";
import { Icon, type IconName } from "@/icons/Icon";
import { useIconHover } from "@/icons/useIconMotion";
import { gsap } from "@/motion/gsap";
import { usePress } from "@/motion/hooks";
import { dur, moving } from "@/motion/level";
import { cn } from "@/ui/cx";
import { type Box, TargetLock } from "@/ui/TargetLock";
import { Tooltip } from "@/ui/Tooltip";
import { useLook } from "./look";
import { DEFAULTS, go, type Section, useNav } from "./nav";

function RailPip({ box }: { box: Box | null }) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!box) {
      gsap.to(el, { autoAlpha: 0, duration: dur(0.12) });
      shown.current = false;
      return;
    }
    const y = box.y + box.h / 2 - 10;
    if (shown.current && moving())
      gsap.to(el, { y, autoAlpha: 1, duration: dur(0.26), ease: "sweep", overwrite: "auto" });
    else gsap.set(el, { y, autoAlpha: 1, overwrite: true });
    shown.current = true;
  }, [box?.y, box?.h, box]);
  return (
    <span
      ref={ref}
      aria-hidden
      style={{ visibility: "hidden" }}
      className="pointer-events-none absolute top-0 left-0 z-[3] h-5 w-[3px] rounded-r-full bg-signal"
    />
  );
}

const ITEMS: { section: Section; icon: IconName; label: string; action: string }[] = [
  { section: "inbox", icon: "inbox", label: "Inbox", action: "nav.inbox" },
  { section: "pulls", icon: "pulls", label: "Pull requests", action: "nav.pulls" },
  { section: "plan", icon: "calendar", label: "Plan", action: "nav.plan" },
  { section: "board", icon: "board", label: "Board", action: "nav.board" },
  { section: "overview", icon: "overview", label: "Overview", action: "nav.overview" },
  { section: "activity", icon: "activity", label: "Activity", action: "nav.activity" },
  { section: "repos", icon: "repos", label: "Repositories", action: "nav.repos" },
];

function RailButton({
  icon,
  label,
  active,
  onClick,
  action,
  badge,
}: {
  icon: IconName;
  label: string;
  active: boolean;
  onClick: () => void;
  action: string;
  badge?: number;
}) {
  const btn = useRef<HTMLButtonElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  usePress(btn);
  useIconHover(btn, svg, icon);
  return (
    <Tooltip label={label} keys={primaryKey(action)} placement="right">
      <button
        ref={btn}
        type="button"
        aria-label={label}
        aria-current={active ? "page" : undefined}
        data-action={action}
        data-rail={active ? "active" : undefined}
        onClick={onClick}
        className={cn(
          "relative grid size-10 place-items-center rounded-md transition-colors duration-150",
          active ? "bg-raised text-signal-text" : "text-text-3 hover:bg-hover hover:text-text-1",
        )}
      >
        <Icon ref={svg} name={icon} size={20} />
        {!!badge && (
          <span className="num absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-signal px-1 text-[10px] font-[750] text-signal-ink [font-stretch:75%]">
            {badge > 99 ? "99+" : badge}
          </span>
        )}
      </button>
    </Tooltip>
  );
}

export function Rail() {
  const section = useNav((s) => s.route.section);
  const { data: counts } = useCounts({ scope: "all", lens: "inbox", q: "" }, []);
  const root = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const el = root.current?.querySelector<HTMLElement>('[data-rail="active"]');
      if (!el || !root.current) return setBox(null);
      const r = el.getBoundingClientRect();
      const p = root.current.getBoundingClientRect();
      setBox({ x: r.left - p.left, y: r.top - p.top, w: r.width, h: r.height });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [section]);
  const session = counts?.session ?? 0;
  const focus = useLook((l) => l.focus);
  return (
    <nav
      ref={root}
      aria-label="Sections"
      data-tour="rail"
      className="chrome relative flex w-[var(--rail-w)] shrink-0 flex-col items-center gap-1 bg-ground pt-2 pb-3"
    >
      {focus === "outline" ? <RailPip box={box} /> : <TargetLock box={box} pad={2} />}
      {ITEMS.map((it) => (
        <RailButton
          key={it.section}
          icon={it.icon}
          label={it.label}
          action={it.action}
          active={section === it.section}
          badge={
            it.section === "pulls"
              ? (counts?.lenses.find((l) => l.lens === "review")?.count ?? 0)
              : it.section === "plan"
                ? (counts?.lenses.find((l) => l.lens === "today")?.count ?? 0)
                : undefined
          }
          onClick={() => go({ section: it.section })}
        />
      ))}
      <div className="flex-1" />
      <Tooltip
        label={session ? `Sweep session: ${session} unread` : "Sweep session"}
        keys={primaryKey("nav.session")}
        placement="right"
      >
        <button
          type="button"
          aria-label="Start a sweep session"
          data-action="nav.session"
          data-rail={section === "session" ? "active" : undefined}
          onClick={() => go({ ...DEFAULTS.session })}
          className={cn(
            "group/sess relative mb-1 grid size-10 place-items-center rounded-full transition-[background-color,box-shadow] duration-200",
            session
              ? "bg-signal text-signal-ink hover:shadow-[0_0_0_4px_var(--signal-soft)]"
              : "bg-raised text-text-3 hover:text-text-1",
          )}
        >
          <Icon name="session" size={20} />
          {!!session && (
            <span className="num absolute -right-1 -bottom-1 grid h-4 min-w-4 place-items-center rounded-full bg-ground px-1 text-[10px] font-[750] text-signal-text ring-1 ring-signal-line [font-stretch:75%]">
              {session > 99 ? "99+" : session}
            </span>
          )}
        </button>
      </Tooltip>
      <RailButton
        icon="settings"
        label="Settings"
        action="nav.settings"
        active={section === "settings"}
        onClick={() => go({ section: "settings" })}
      />
    </nav>
  );
}
