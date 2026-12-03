import { useEffect, useState } from "react";
import { create } from "zustand";
import type { GroupBy, GroupRule, ItemRule, Recipe, Scope, Who } from "@/bindings";
import { queryClient } from "@/data/client";
import { commands } from "@/data/ipc";
import { toast } from "@/data/toasts";
import { FilterBar } from "@/features/inbox/FilterBar";
import { Button } from "@/ui/Button";
import { Combo } from "@/ui/Combo";
import { confirm } from "@/ui/Confirm";
import { Field, Segmented, TextInput } from "@/ui/Controls";
import { cn } from "@/ui/cx";
import { Dialog } from "@/ui/Dialog";
import { IconButton } from "@/ui/IconButton";
import { Popover } from "@/ui/Popover";
import {
  GROUP_RULES,
  ITEM_RULES,
  planKeys,
  ruleLabel,
  useActiveRecipe,
  usePlanUi,
  useQueue,
  useRecipes,
} from "./data";

interface EditorState {
  draft: Recipe | null;
  initial: Recipe | null;
  open: (r: Recipe) => void;
  update: (patch: Partial<Recipe>) => void;
  close: () => void;
}

const useEditor = create<EditorState>()((set) => ({
  draft: null,
  initial: null,
  open: (r) => set({ draft: structuredClone(r), initial: r }),
  update: (patch) => set((s) => (s.draft ? { draft: { ...s.draft, ...patch } } : s)),
  close: () => set({ draft: null, initial: null }),
}));

const BLANK: Recipe = {
  id: 0,
  name: "",
  group: "repo",
  groupOrder: ["mostOpen"],
  itemOrder: ["manual", "oldest"],
  scope: "issues",
  who: "anyone",
  q: "",
};

export function RecipeMenu({ size = "sm" }: { size?: "sm" | "md" }) {
  const { data: recipes } = useRecipes();
  const active = useActiveRecipe();
  const open = useEditor((s) => s.open);
  return (
    <Popover
      placement="bottom-start"
      width={260}
      trigger={
        <Button size={size} tone="default" icon="sort" iconRight="chevronDown" data-tour="recipe">
          <span className="max-w-44 truncate">{active?.name ?? "Order"}</span>
        </Button>
      }
    >
      {(close) => (
        <Combo
          search={false}
          items={[
            ...(recipes ?? []).map((r) => ({
              id: String(r.id),
              label: r.name,
              hint: r.group === "none" ? "One list" : `By ${r.group}`,
              checked: r.id === active?.id,
              group: "Orders",
            })),
            { id: "new", label: "New order…", icon: "plus" as const, group: "Manage" },
            ...(active
              ? [{ id: "edit", label: `Edit "${active.name}"…`, icon: "edit" as const, group: "Manage" }]
              : []),
          ]}
          onSelect={(it) => {
            close();
            if (it.id === "new") open({ ...BLANK, name: "" });
            else if (it.id === "edit" && active) open(active);
            else usePlanUi.getState().setRecipe(Number(it.id));
          }}
        />
      )}
    </Popover>
  );
}

function RuleList<T extends GroupRule | ItemRule>({
  kind,
  value,
  onChange,
  disabled,
}: {
  kind: "group" | "item";
  value: T[];
  onChange: (v: T[]) => void;
  disabled?: boolean;
}) {
  const all = (kind === "group" ? GROUP_RULES : ITEM_RULES) as { id: T; label: string }[];
  const left = all.filter((r) => !value.includes(r.id));
  const move = (i: number, d: number) => {
    const next = [...value];
    const [r] = next.splice(i, 1);
    next.splice(i + d, 0, r!);
    onChange(next);
  };
  return (
    <div className={cn("flex flex-col gap-1", disabled && "pointer-events-none opacity-45")}>
      {value.map((r, i) => (
        <div
          key={r}
          className="flex h-8 items-center gap-2 rounded-sm bg-sunken/70 pr-1 pl-2.5 shadow-[inset_0_0_0_1px_var(--line-1)]"
        >
          <span className="w-12 shrink-0 text-xs text-text-4">{i === 0 ? "First" : "Then"}</span>
          <span className="min-w-0 flex-1 truncate text-sm text-text-1">{ruleLabel(r, kind)}</span>
          <IconButton
            icon="chevronUp"
            label="Move up"
            size="xs"
            disabled={i === 0}
            onClick={() => move(i, -1)}
          />
          <IconButton
            icon="chevronDown"
            label="Move down"
            size="xs"
            disabled={i === value.length - 1}
            onClick={() => move(i, 1)}
          />
          <IconButton
            icon="close"
            label="Remove"
            size="xs"
            onClick={() => onChange(value.filter((x) => x !== r))}
          />
        </div>
      ))}
      {left.length > 0 && (
        <Popover
          placement="bottom-start"
          width={240}
          trigger={
            <Button size="sm" tone="quiet" icon="plus" className="self-start">
              {value.length ? "Then by…" : "Order by…"}
            </Button>
          }
        >
          {(close) => (
            <Combo
              search={false}
              items={left.map((r) => ({ id: r.id, label: r.label }))}
              onSelect={(it) => {
                close();
                onChange([...value, it.id as T]);
              }}
            />
          )}
        </Popover>
      )}
    </div>
  );
}

function Preview({ draft }: { draft: Recipe }) {
  const [settled, setSettled] = useState(draft);
  useEffect(() => {
    const t = setTimeout(() => setSettled(draft), 250);
    return () => clearTimeout(t);
  }, [draft]);
  const { data, isFetching } = useQueue(settled);
  if (!data) return <div className="h-14" />;
  return (
    <div className={cn("rounded-md bg-sunken/60 px-3 py-2.5 transition-opacity", isFetching && "opacity-60")}>
      <div className="num text-sm text-text-2">
        <span className="font-[650] text-text-1">{data.total}</span> open{" "}
        {data.total === 1 ? "item" : "items"}
        {draft.group !== "none" &&
          ` in ${data.groups.length} ${data.groups.length === 1 ? "group" : "groups"}`}
      </div>
      <ol className="mt-1.5 flex flex-col gap-0.5">
        {(draft.group === "none" ? (data.groups[0]?.items ?? []).slice(0, 4) : data.groups.slice(0, 4)).map(
          (x) =>
            "items" in x ? (
              <li key={x.key} className="flex items-center gap-2 text-xs">
                <span className="min-w-0 flex-1 truncate text-text-2">{x.title}</span>
                <span className="num text-text-3">{x.count}</span>
              </li>
            ) : (
              <li key={x.id} className="truncate text-xs text-text-2">
                {x.title}
              </li>
            ),
        )}
      </ol>
    </div>
  );
}

function Editor({ draft }: { draft: Recipe }) {
  const update = useEditor((s) => s.update);
  const set = <K extends keyof Recipe>(k: K, v: Recipe[K]) => update({ [k]: v } as Partial<Recipe>);
  return (
    <form
      id="recipe-form"
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void saveDraft();
      }}
    >
      <Field label="Name">
        <TextInput
          autoFocus
          value={draft.name}
          onChange={(e) => set("name", e.target.value)}
          placeholder="Biggest repo first"
          maxLength={60}
        />
      </Field>
      <Field label="Keep together">
        <Segmented<GroupBy>
          label="Group by"
          size="sm"
          value={draft.group}
          onChange={(v) => set("group", v)}
          options={[
            { value: "repo", label: "Repository" },
            { value: "owner", label: "Owner" },
            { value: "milestone", label: "Milestone" },
            { value: "assignee", label: "Assignee" },
            { value: "none", label: "No groups" },
          ]}
        />
      </Field>
      <div className="grid grid-cols-2 gap-5">
        <Field label="Order groups by">
          <RuleList
            kind="group"
            value={draft.groupOrder}
            onChange={(v) => set("groupOrder", v)}
            disabled={draft.group === "none"}
          />
        </Field>
        <Field
          label={draft.group === "none" ? "Order issues by" : "Inside each group"}
          hint={draft.itemOrder[0] === "manual" ? "Drag issues in the queue to set your order" : undefined}
        >
          <RuleList kind="item" value={draft.itemOrder} onChange={(v) => set("itemOrder", v)} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-5">
        <Field label="Include">
          <Segmented<Scope>
            label="Kinds"
            size="sm"
            value={draft.scope}
            onChange={(v) => set("scope", v)}
            options={[
              { value: "issues", label: "Issues" },
              { value: "pulls", label: "Pull requests" },
              { value: "all", label: "Both" },
            ]}
          />
        </Field>
        <Field label="Assigned to">
          <Segmented<Who>
            label="Assigned to"
            size="sm"
            value={draft.who}
            onChange={(v) => set("who", v)}
            options={[
              { value: "anyone", label: "Anyone" },
              { value: "me", label: "Me" },
              { value: "unassigned", label: "No one" },
              { value: "meOrUnassigned", label: "Me or no one" },
            ]}
          />
        </Field>
      </div>
      <Field
        label="Only items matching"
        hint="Uses the same filters as the inbox, like label:bug or repo:lumen"
      >
        <FilterBar
          value={draft.q}
          scope={draft.scope}
          onChange={(q) => set("q", q)}
          placeholder="Everything open"
        />
      </Field>
      <Preview draft={draft} />
    </form>
  );
}

async function saveDraft() {
  const { draft, initial, close } = useEditor.getState();
  if (!draft) return;
  if (!draft.name.trim()) {
    toast.error("Give the order a name");
    return;
  }
  try {
    const saved = await commands.planRecipeSave(draft);
    await queryClient.invalidateQueries({ queryKey: planKeys.recipes() });
    usePlanUi.getState().setRecipe(saved.id);
    toast.info(initial?.id ? "Order saved" : `Now ordering by "${saved.name}"`);
    close();
  } catch (e) {
    toast.error("Couldn't save the order", String(e));
  }
}

async function deleteDraft() {
  const { initial, close } = useEditor.getState();
  if (!initial?.id) return;
  const recipes = queryClient.getQueryData<Recipe[]>(planKeys.recipes());
  if ((recipes?.length ?? 0) <= 1) {
    toast.error("Keep at least one order");
    return;
  }
  const ok = await confirm({
    title: `Delete "${initial.name}"?`,
    body: "Your manual order and plans stay as they are.",
    confirm: "Delete order",
    danger: true,
  });
  if (!ok) return;
  await commands.planRecipeDelete(initial.id);
  await queryClient.invalidateQueries({ queryKey: planKeys.recipes() });
  close();
}

export function RecipeEditor() {
  const draft = useEditor((s) => s.draft);
  const initial = useEditor((s) => s.initial);
  const close = useEditor((s) => s.close);
  const [busy, setBusy] = useState(false);
  const existing = !!initial?.id;
  return (
    <Dialog
      open={draft != null}
      onClose={close}
      title={existing ? "Edit order" : "New order"}
      description="Decide which issues come first. Groups keep a repository's issues next to each other."
      width={680}
      footer={
        <>
          {existing && (
            <Button type="button" tone="danger" icon="trash" onClick={deleteDraft}>
              Delete
            </Button>
          )}
          <span className="flex-1" />
          <Button type="button" tone="quiet" onClick={close}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="recipe-form"
            tone="signal"
            loading={busy}
            onClick={async (e) => {
              e.preventDefault();
              setBusy(true);
              await saveDraft();
              setBusy(false);
            }}
          >
            {existing ? "Save order" : "Create order"}
          </Button>
        </>
      }
    >
      {draft && <Editor draft={draft} />}
    </Dialog>
  );
}
