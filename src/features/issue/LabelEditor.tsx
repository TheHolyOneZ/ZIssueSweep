import { AnimatePresence, motion } from "motion/react";
import { type ReactElement, useEffect, useMemo, useState } from "react";
import type { Label } from "@/bindings/Label";
import { LABEL_SWATCHES, normalizeHex, randomSwatch } from "@/lib/color";
import { useLabelAdmin, useRepoLabels } from "@/lib/queries";
import { LabelChip, Skeleton } from "@/ui/Bits";
import { Button, IconButton } from "@/ui/Button";
import { Checkbox, Swatch, TextField } from "@/ui/Controls";
import { Icon } from "@/ui/icons";
import { Popover } from "@/ui/Popover";
import s from "./Editors.module.css";

function LabelForm({
  initial,
  onCancel,
  onSubmit,
  busy,
  submitLabel,
}: {
  initial: { name: string; color: string; description: string };
  onCancel: () => void;
  onSubmit: (v: { name: string; color: string; description: string }) => void;
  busy: boolean;
  submitLabel: string;
}) {
  const [name, setName] = useState(initial.name);
  const [color, setColor] = useState(initial.color);
  const [description, setDescription] = useState(initial.description);
  const [hex, setHex] = useState(initial.color);
  useEffect(() => setHex(color), [color]);
  return (
    <motion.div
      className={s.create}
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0 }}
    >
      <div className={s.preview}>
        <motion.span
          key={`${name}-${color}`}
          initial={{ scale: 0.9 }}
          animate={{ scale: 1 }}
          transition={{ type: "spring", stiffness: 600, damping: 18 }}
        >
          <LabelChip
            large
            label={{ name: name.trim() || "label preview", color, description: null }}
          />
        </motion.span>
      </div>
      <TextField
        autoFocus
        placeholder="Label name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={50}
        onKeyDown={(e) =>
          e.key === "Enter" && name.trim() && onSubmit({ name, color, description })
        }
      />
      <div className={s.swatches}>
        {LABEL_SWATCHES.map((c) => (
          <Swatch key={c} color={c} on={c === color} onClick={() => setColor(c)} />
        ))}
      </div>
      <div className={s.hexRow}>
        <TextField
          icon="palette"
          value={`#${hex}`}
          onChange={(e) => {
            const v = e.target.value.replace(/[^0-9a-f]/gi, "").slice(0, 6);
            setHex(v);
            if (v.length === 6 || v.length === 3) setColor(normalizeHex(v));
          }}
          style={{ fontFamily: "var(--font-mono)" }}
        />
        <IconButton icon="refresh" label="Random color" onClick={() => setColor(randomSwatch())} />
      </div>
      <TextField
        placeholder="Description (optional)"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        maxLength={100}
      />
      <div className={s.foot}>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          size="sm"
          variant="primary"
          icon="check"
          busy={busy}
          disabled={!name.trim()}
          onClick={() => onSubmit({ name, color, description })}
        >
          {submitLabel}
        </Button>
      </div>
    </motion.div>
  );
}

export function LabelEditor({
  repoId,
  current,
  onApply,
  trigger,
  open,
  onOpenChange,
}: {
  repoId: string;
  current: Label[];
  onApply: (add: Label[], remove: Label[]) => void;
  trigger: ReactElement;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { data: labels, isLoading } = useRepoLabels(open ? repoId : null);
  const admin = useLabelAdmin(repoId);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [active, setActive] = useState(0);
  const [form, setForm] = useState<{ mode: "create" | "edit"; label?: Label } | null>(null);

  useEffect(() => {
    if (open) {
      setPicked(new Set(current.map((l) => l.name.toLowerCase())));
      setQuery("");
      setForm(null);
      setActive(0);
    }
  }, [open, current]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = labels ?? [];
    return q
      ? list.filter(
          (l) => l.name.toLowerCase().includes(q) || l.description?.toLowerCase().includes(q),
        )
      : list;
  }, [labels, query]);
  const exact = filtered.some((l) => l.name.toLowerCase() === query.trim().toLowerCase());

  const close = (next: boolean) => {
    if (!next && labels) {
      const before = new Set(current.map((l) => l.name.toLowerCase()));
      const add = labels.filter(
        (l) => picked.has(l.name.toLowerCase()) && !before.has(l.name.toLowerCase()),
      );
      const remove = current
        .filter((l) => !picked.has(l.name.toLowerCase()))
        .map((l) => labels.find((x) => x.name.toLowerCase() === l.name.toLowerCase()) ?? l);
      if (add.length || remove.length) onApply(add, remove);
    }
    onOpenChange(next);
  };

  const toggle = (l: Label) =>
    setPicked((p) => {
      const n = new Set(p);
      const k = l.name.toLowerCase();
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  const changes = (() => {
    const before = new Set(current.map((l) => l.name.toLowerCase()));
    let n = 0;
    for (const k of picked) if (!before.has(k)) n++;
    for (const k of before) if (!picked.has(k)) n++;
    return n;
  })();

  return (
    <Popover open={open} onOpenChange={close} trigger={trigger} placement="bottom-start">
      <div className={s.editor}>
        <div className={s.head}>
          <div className={s.title}>
            <span>Labels</span>
            {changes > 0 && (
              <span className={s.pending}>
                {changes} change{changes === 1 ? "" : "s"} · applies on close
              </span>
            )}
          </div>
          {!form && (
            <TextField
              autoFocus
              icon="search"
              placeholder="Filter or create labels"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                const max = filtered.length + (query.trim() && !exact ? 1 : 0);
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActive((a) => Math.min(max - 1, a + 1));
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((a) => Math.max(0, a - 1));
                }
                if (e.key === "Enter") {
                  e.preventDefault();
                  const l = filtered[active];
                  if (l) toggle(l);
                  else if (query.trim()) setForm({ mode: "create" });
                }
              }}
            />
          )}
        </div>
        {!form && (
          <div className={s.list}>
            {isLoading &&
              Array.from({ length: 5 }, (_, i) => (
                <div key={i} className={s.option}>
                  <Skeleton width={17} height={17} />
                  <Skeleton width={`${50 + i * 7}%`} height={18} />
                </div>
              ))}
            {filtered.map((l, i) => (
              <div
                key={l.id}
                role="option"
                aria-selected={picked.has(l.name.toLowerCase())}
                tabIndex={-1}
                className={s.option}
                data-active={i === active}
                onMouseEnter={() => setActive(i)}
                onClick={() => toggle(l)}
              >
                <span className={s.hl} />
                <Checkbox
                  on={picked.has(l.name.toLowerCase())}
                  onChange={() => toggle(l)}
                  label={l.name}
                />
                <span className={s.optMain}>
                  <span>
                    <LabelChip label={l} />
                  </span>
                  {l.description && <span className={s.desc}>{l.description}</span>}
                </span>
                <IconButton
                  small
                  icon="edit"
                  label="Edit label"
                  className={s.edit}
                  onClick={(e) => {
                    e.stopPropagation();
                    setForm({ mode: "edit", label: l });
                  }}
                />
              </div>
            ))}
            {!isLoading && labels && filtered.length === 0 && !query.trim() && (
              <div className={s.empty}>This repository has no labels yet.</div>
            )}
            {query.trim() && !exact && !isLoading && (
              <button
                type="button"
                className={s.createBtn}
                data-active={active === filtered.length}
                onMouseEnter={() => setActive(filtered.length)}
                onClick={() => setForm({ mode: "create" })}
              >
                <Icon name="plus" size={15} stroke={2} />
                Create label “{query.trim()}”
              </button>
            )}
          </div>
        )}
        <AnimatePresence>
          {form && (
            <LabelForm
              key={form.label?.id ?? "new"}
              initial={
                form.mode === "edit" && form.label
                  ? {
                      name: form.label.name,
                      color: form.label.color,
                      description: form.label.description ?? "",
                    }
                  : { name: query.trim(), color: randomSwatch(query), description: "" }
              }
              busy={admin.create.isPending || admin.update.isPending}
              submitLabel={form.mode === "edit" ? "Save label" : "Create label"}
              onCancel={() => setForm(null)}
              onSubmit={(v) => {
                const input = {
                  name: v.name.trim(),
                  color: v.color,
                  description: v.description.trim() || null,
                };
                if (form.mode === "edit" && form.label) {
                  admin.update.mutate(
                    { current: form.label.name, input },
                    { onSuccess: () => setForm(null) },
                  );
                } else {
                  admin.create.mutate(input, {
                    onSuccess: (label) => {
                      setPicked((p) => new Set([...p, label.name.toLowerCase()]));
                      setForm(null);
                      setQuery("");
                    },
                  });
                }
              }}
            />
          )}
        </AnimatePresence>
      </div>
    </Popover>
  );
}
