import { useEffect, useState } from "react";
import { allActions, getAction, keysFor } from "@/actions/registry";
import type { FullSettings } from "@/data/hooks";
import { saveSettings } from "@/data/settings";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cx";
import { Kbd } from "@/ui/Kbd";
import { Section } from "./Settings";

function chordOf(e: KeyboardEvent): string | null {
  if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return null;
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("mod");
  if (e.altKey) parts.push("alt");
  const printable = e.key.length === 1 && !/[a-z]/i.test(e.key);
  if (e.shiftKey && !printable) parts.push("shift");
  parts.push(e.key === " " ? "space" : e.key.toLowerCase());
  return parts.join("+");
}

export function ShortcutsPanel({ s }: { s: FullSettings }) {
  const [capturing, setCapturing] = useState<string | null>(null);
  const groups = ["Sweep", "Items", "Pull requests", "List", "Navigate", "Session", "App"];
  const save = (action: string, keys: string | null) => {
    const rest = s.keybindings.filter((k) => k.action !== action);
    void saveSettings({ keybindings: keys === null ? rest : [...rest, { action, keys }] });
  };
  useEffect(() => {
    if (!capturing) return;
    const on = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return setCapturing(null);
      const c = chordOf(e);
      if (!c) return;
      save(capturing, c);
      setCapturing(null);
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  });
  const all = allActions().filter((a) => a.keys?.length || s.keybindings.some((k) => k.action === a.id));
  const clashes = new Map<string, string[]>();
  for (const a of all)
    for (const k of keysFor(a.id))
      clashes.set(`${a.scope}:${k}`, [...(clashes.get(`${a.scope}:${k}`) ?? []), a.id]);
  return (
    <Section title="Shortcuts" description="Click a shortcut and press the new keys. Escape cancels.">
      {groups.map((g) => {
        const list = all.filter((a) => a.group === g);
        if (!list.length) return null;
        return (
          <div key={g} className="mb-6">
            <h3 className="mb-1 text-xs font-[650] text-text-3">{g}</h3>
            {list.map((a) => {
              const keys = keysFor(a.id);
              const custom = s.keybindings.some((k) => k.action === a.id);
              const clash = keys.some((k) => (clashes.get(`${a.scope}:${k}`)?.length ?? 0) > 1);
              return (
                <div key={a.id} className="flex h-10 items-center gap-3 border-b border-line-1 text-sm">
                  <span className="flex-1 text-text-2">{a.title.replace("…", "")}</span>
                  {clash && (
                    <span className="text-xs text-danger">
                      Same keys as{" "}
                      {clashes
                        .get(`${a.scope}:${keys[0]}`)
                        ?.filter((x) => x !== a.id)
                        .map((x) => getAction(x)?.title)
                        .join(", ")}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setCapturing(a.id)}
                    className={cn(
                      "flex h-7 min-w-24 items-center justify-end gap-1.5 rounded-sm px-2 hover:bg-hover",
                      capturing === a.id && "shadow-[inset_0_0_0_1px_var(--signal-line)]",
                    )}
                  >
                    {capturing === a.id ? (
                      <span className="text-xs text-signal-text">Press keys</span>
                    ) : keys.length ? (
                      keys.slice(0, 2).map((k) => <Kbd key={k} keys={k} />)
                    ) : (
                      <span className="text-xs text-text-4">None</span>
                    )}
                  </button>
                  <Button
                    size="xs"
                    tone="ghost"
                    disabled={!custom}
                    onClick={() => save(a.id, null)}
                    className={custom ? "" : "invisible"}
                  >
                    Reset
                  </Button>
                </div>
              );
            })}
          </div>
        );
      })}
    </Section>
  );
}
