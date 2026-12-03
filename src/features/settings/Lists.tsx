import { useEffect, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import { type ListSection, useListPrefs } from "@/app/listPrefs";
import { arrangedLenses } from "@/features/inbox/lenses";
import { Icon } from "@/icons/Icon";
import { Draggable, gsap } from "@/motion/gsap";
import { dur, moving } from "@/motion/level";
import { Button } from "@/ui/Button";
import { Switch } from "@/ui/Controls";
import { cn } from "@/ui/cx";
import { IconButton } from "@/ui/IconButton";
import { Section } from "./Settings";

function ListOrder({ section, title }: { section: ListSection; title: string }) {
  const prefs = useListPrefs(useShallow((s) => ({ order: s.order, hidden: s.hidden })));
  const rows = arrangedLenses(section, prefs);
  const ids = rows.map((r) => r.def.id);
  const visible = rows.filter((r) => !r.hidden).length;
  const firstVisible = rows.find((r) => !r.hidden)?.def.id;
  const root = useRef<HTMLOListElement>(null);
  const latest = useRef(ids);
  latest.current = ids;
  const customised = !!prefs.order[section]?.length || !!prefs.hidden[section]?.length;

  const moveTo = (from: number, to: number) => {
    const next = [...latest.current];
    const [id] = next.splice(from, 1);
    next.splice(Math.max(0, Math.min(next.length, to)), 0, id!);
    useListPrefs.getState().setOrder(section, next);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: rows re-render in their new order, so re-arm them
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const line = document.createElement("div");
    line.className = "pointer-events-none absolute inset-x-2 z-[5] h-0.5 rounded-full bg-signal opacity-0";
    el.appendChild(line);
    const drags: Draggable[] = [];
    for (const row of el.querySelectorAll<HTMLElement>("[data-list-row]")) {
      const grip = row.querySelector<HTMLElement>("[data-grip]");
      if (!grip) continue;
      let slot = -1;
      const [d] = Draggable.create(row, {
        type: "y",
        trigger: grip,
        bounds: el,
        zIndexBoost: true,
        onPress() {
          gsap.to(row, { scale: 1.01, duration: 0.12 });
        },
        onDrag() {
          const others = [...el.querySelectorAll<HTMLElement>("[data-list-row]")].filter((r) => r !== row);
          const mid = row.getBoundingClientRect().top + row.offsetHeight / 2;
          slot = others.findIndex((r) => mid < r.getBoundingClientRect().top + r.offsetHeight / 2);
          if (slot < 0) slot = others.length;
          const ref = others[slot] ?? others[others.length - 1];
          if (!ref) return;
          const rr = ref.getBoundingClientRect();
          const cr = el.getBoundingClientRect();
          gsap.set(line, { y: (slot < others.length ? rr.top : rr.bottom) - cr.top - 1, opacity: 1 });
        },
        onRelease() {
          gsap.set(line, { opacity: 0 });
          gsap.to(row, { scale: 1, y: 0, duration: moving() ? dur(0.2) : 0, clearProps: "transform,zIndex" });
          const from = latest.current.indexOf(row.dataset.listRow ?? "");
          if (slot >= 0 && from >= 0 && slot !== from) moveTo(from, slot);
          slot = -1;
        },
      });
      if (d) drags.push(d);
    }
    return () => {
      for (const d of drags) d.kill();
      line.remove();
    };
  }, [ids.join(",")]);

  return (
    <Section
      title={title}
      description={
        section === "inbox"
          ? "Pick which lists the Inbox sidebar shows and in what order. The first one opens when you go to the Inbox."
          : "Pick which lists the Pull requests sidebar shows and in what order. The first one opens when you go there."
      }
      action={
        customised ? (
          <Button size="sm" tone="quiet" icon="undo" onClick={() => useListPrefs.getState().reset(section)}>
            Default order
          </Button>
        ) : undefined
      }
    >
      <ol ref={root} aria-label={`${title} lists`} className="relative flex flex-col gap-1">
        {rows.map(({ def, hidden }, i) => (
          <li
            key={def.id}
            data-list-row={def.id}
            className={cn(
              "flex h-11 items-center gap-3 rounded-sm bg-ground/50 pr-2 pl-1 shadow-[inset_0_0_0_1px_var(--line-1)]",
              hidden && "opacity-55",
            )}
          >
            <span
              data-grip
              title="Drag to reorder"
              className="grid h-8 w-5 cursor-grab place-items-center text-text-4 hover:text-text-2 active:cursor-grabbing"
            >
              <Icon name="grip" size={16} />
            </span>
            <Icon name={def.icon} size={16} className={hidden ? "text-text-4" : "text-text-3"} />
            <span className="min-w-0 flex-1 truncate text-sm font-[550] text-text-1">{def.label}</span>
            {def.id === firstVisible && <span className="text-xs text-signal-text">Opens first</span>}
            <IconButton
              icon="chevronUp"
              label={`Move ${def.label} up`}
              size="xs"
              disabled={i === 0}
              onClick={() => moveTo(i, i - 1)}
            />
            <IconButton
              icon="chevronDown"
              label={`Move ${def.label} down`}
              size="xs"
              disabled={i === rows.length - 1}
              onClick={() => moveTo(i, i + 1)}
            />
            <Switch
              label={`Show ${def.label}`}
              checked={!hidden}
              disabled={!hidden && visible <= 1}
              onChange={(on) => useListPrefs.getState().setHidden(section, def.id, !on)}
            />
          </li>
        ))}
      </ol>
    </Section>
  );
}

export function ListsPanel() {
  return (
    <>
      <ListOrder section="inbox" title="Inbox lists" />
      <ListOrder section="pulls" title="Pull request lists" />
    </>
  );
}
