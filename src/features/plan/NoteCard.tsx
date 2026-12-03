import { useEffect, useRef, useState } from "react";
import type { ItemDetail } from "@/bindings";
import { withPlan } from "@/data/act";
import { commands } from "@/data/ipc";
import { patchSummaries } from "@/data/patch";
import { toast } from "@/data/toasts";
import { Markdown } from "@/features/item/Markdown";
import { Icon } from "@/icons/Icon";
import { renderMarkdown } from "@/lib/markdown";
import { gsap } from "@/motion/gsap";
import { dur, moving } from "@/motion/level";
import { Button } from "@/ui/Button";
import { TextArea } from "@/ui/Controls";
import { cn } from "@/ui/cx";
import { useNoteEdit } from "./data";

type Saved = "idle" | "saving" | "saved";

export function NoteCard({ detail }: { detail: ItemDetail }) {
  const id = detail.summary.id;
  const editing = useNoteEdit((s) => s.id === id);
  const edit = useNoteEdit((s) => s.edit);
  const [text, setText] = useState(detail.note);
  const [saved, setSaved] = useState<Saved>("idle");
  const last = useRef(detail.note);
  const area = useRef<HTMLTextAreaElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!editing) {
      setText(detail.note);
      last.current = detail.note;
    }
  }, [detail.note, editing]);

  const save = async (body: string) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const value = body.trimEnd();
    if (value === last.current) return;
    last.current = value;
    setSaved("saving");
    patchSummaries(new Set([id]), (s) => withPlan(s, { hasNote: value.length > 0 }));
    try {
      await commands.noteSet(id, value);
      setSaved("saved");
    } catch (e) {
      setSaved("idle");
      toast.error("Couldn't save your note", String(e));
    }
  };

  useEffect(() => {
    if (!editing) return;
    const el = area.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    if (card.current && moving())
      gsap.fromTo(
        card.current,
        { autoAlpha: 0, y: -6 },
        { autoAlpha: 1, y: 0, duration: dur(0.22), ease: "sweep", clearProps: "all" },
      );
    card.current?.scrollIntoView({ block: "nearest" });
  }, [editing]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: flush the pending save once, on unmount
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        void save(area.current?.value ?? text);
      }
    },
    [],
  );

  const autosize = () => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(360, el.scrollHeight + 2)}px`;
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: size the box once when editing starts
  useEffect(() => {
    if (editing) autosize();
  }, [editing]);

  const finish = () => {
    void save(text);
    edit(null);
  };

  if (!editing && !text.trim()) return null;

  return (
    <section
      ref={card}
      aria-label="Your note"
      className="mb-6 rounded-md bg-raised shadow-[inset_0_0_0_1px_var(--line-2)]"
    >
      <header className="chrome flex h-9 items-center gap-2 px-3">
        <Icon name="note" size={14} className="text-text-3" />
        <h3 className="text-xs font-[650] text-text-2">Your note</h3>
        <span className="text-xs text-text-4">Only on this computer</span>
        <span className="flex-1" />
        <span
          aria-live="polite"
          className={cn("text-xs text-text-4 transition-opacity", saved === "idle" && "opacity-0")}
        >
          {saved === "saving" ? "Saving" : "Saved"}
        </span>
        {editing ? (
          <Button size="xs" tone="quiet" onClick={finish}>
            Done
          </Button>
        ) : (
          <Button size="xs" tone="quiet" icon="edit" onClick={() => edit(id)}>
            Edit
          </Button>
        )}
      </header>
      <div className="px-3 pb-3">
        {editing ? (
          <TextArea
            ref={area}
            value={text}
            rows={3}
            aria-label="Your note"
            placeholder="What to try next, who to ask, why it matters. Markdown works."
            onChange={(e) => {
              setText(e.target.value);
              setSaved("idle");
              autosize();
              if (timer.current) clearTimeout(timer.current);
              const v = e.target.value;
              timer.current = setTimeout(() => void save(v), 700);
            }}
            onBlur={() => void save(text)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) {
                e.preventDefault();
                finish();
              }
            }}
            className="min-h-20"
          />
        ) : (
          <Markdown html={renderMarkdown(text)} className="text-sm" />
        )}
      </div>
    </section>
  );
}
