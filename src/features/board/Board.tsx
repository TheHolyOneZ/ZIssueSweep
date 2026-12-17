import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { REOPEN_DENIED, REOPEN_DETAIL } from "@/actions/registry";
import { go, useRoute } from "@/app/nav";
import { useSelection } from "@/app/stores";
import type { Board, BoardData, BoardGroup, ItemSummary } from "@/bindings";
import { act } from "@/data/act";
import { useBoardData, useBoards, useFacets } from "@/data/hooks";
import { commands, errorMessage } from "@/data/ipc";
import { qk } from "@/data/keys";
import { toast } from "@/data/toasts";
import { DetailPane } from "@/features/item/Detail";
import * as ops from "@/features/item/ops";
import { Icon } from "@/icons/Icon";
import { hueVars, labelVars } from "@/lib/color";
import { ago } from "@/lib/time";
import { Draggable, Flip, gsap } from "@/motion/gsap";
import { dur, moving } from "@/motion/level";
import { AvatarStack } from "@/ui/Avatar";
import { Button } from "@/ui/Button";
import { confirm } from "@/ui/Confirm";
import { Field, Segmented, TextInput } from "@/ui/Controls";
import { cn } from "@/ui/cx";
import { Dialog } from "@/ui/Dialog";
import { Empty, Skeleton } from "@/ui/Empty";
import { SectionTitle } from "@/ui/Flair";
import { IconButton } from "@/ui/IconButton";
import { LabelRow } from "@/ui/LabelChip";
import { StateIcon } from "@/ui/State";

function Card({ item, open, onOpen }: { item: ItemSummary; open: boolean; onOpen: () => void }) {
  return (
    <div
      data-card={item.id}
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => e.key === "Enter" && onOpen()}
      style={hueVars(item.repoHue)}
      className={cn(
        "group/card relative flex cursor-grab flex-col gap-1.5 rounded-md bg-raised px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--line-1)] transition-shadow active:cursor-grabbing",
        open
          ? "shadow-[inset_0_0_0_1px_var(--signal-line),0_0_0_3px_var(--signal-soft)]"
          : "hover:shadow-[inset_0_0_0_1px_var(--line-3)]",
      )}
    >
      <div className="flex items-center gap-2">
        <StateIcon item={item} size={14} />
        <span className="mono min-w-0 flex-1 truncate text-[11px]">
          <span className="repo-hue">{item.repoFullName.split("/")[1]}</span>
          <span className="text-text-3"> #{item.number}</span>
        </span>
        {item.unread !== "none" && <span className="size-1.5 rounded-full bg-signal" />}
        <span className="num text-[11px] text-text-3">{ago(item.updatedAt)}</span>
      </div>
      <div
        className={cn(
          "line-clamp-2 text-[13.5px] leading-[1.35]",
          item.unread !== "none" ? "font-[600] text-text-1" : "text-text-2",
        )}
      >
        {item.title}
      </div>
      {(item.labels.length > 0 || item.assignees.length > 0) && (
        <div className="flex items-center gap-2">
          <LabelRow labels={item.labels} max={2} />
          <span className="flex-1" />
          {item.assignees.length > 0 && <AvatarStack actors={item.assignees} size={18} max={3} />}
        </div>
      )}
    </div>
  );
}

async function moveCard(board: Board, item: ItemSummary, from: string, to: string) {
  if (from === to) return true;
  const g = board.group;
  const closing = g.by === "state";
  const reopening = closing && to === "state:open";
  if (!(closing ? (reopening ? item.can.reopen : item.can.close) : item.can.triage)) {
    toast.info(
      reopening
        ? REOPEN_DENIED
        : closing
          ? "Only its author and maintainers can do that"
          : "Only maintainers can change that",
      reopening ? REOPEN_DETAIL : `You don't have the access for it in ${item.repoFullName}.`,
    );
    return false;
  }
  const val = (key: string) => key.slice(key.indexOf(":") + 1);
  if (g.by === "labels") {
    const remove = from === "none" ? [] : [val(from)];
    const add = to === "none" ? [] : [val(to)];
    if (to === "none") remove.push(...item.labels.filter((l) => g.names.includes(l.name)).map((l) => l.name));
    return !!(await act(
      { type: "labels", ids: [item.id], add, remove: [...new Set(remove)] },
      { label: to === "none" ? "Label removed" : `Labeled ${val(to)}` },
    ));
  }
  if (g.by === "assignee") {
    const remove = from === "none" ? [] : [val(from)];
    const add = to === "none" ? [] : [val(to)];
    return !!(await act(
      { type: "assignees", ids: [item.id], add, remove },
      { label: to === "none" ? "Unassigned" : `Assigned to ${val(to)}` },
    ));
  }
  if (g.by === "milestone") {
    let id: string | null = null;
    if (to !== "none") {
      const list = await commands.milestonesList(item.repoId, false);
      const m = list.find((x) => x.title === val(to));
      if (!m) {
        toast.error(`${item.repoFullName} has no milestone called ${val(to)}`);
        return false;
      }
      id = m.id;
    }
    return !!(await act({ type: "setMilestone", ids: [item.id], milestoneId: id }));
  }
  if (to === "state:closed") return !!(await ops.close([item.id], "completed"));
  return !!(await ops.reopen([item.id]));
}

function Columns({ board }: { board: Board }) {
  const qc = useQueryClient();
  const { data, isPending } = useBoardData(board);
  const route = useRoute();
  const root = useRef<HTMLDivElement>(null);
  const flipState = useRef<Flip.FlipState | null>(null);

  useLayoutEffect(() => {
    if (!flipState.current) return;
    const s = flipState.current;
    flipState.current = null;
    Flip.from(s, {
      duration: dur(0.36),
      ease: "sweep",
      targets: root.current?.querySelectorAll("[data-card]"),
      absolute: true,
    });
  }, [data]);

  useEffect(() => {
    const el = root.current;
    if (!el || !data) return;
    const columns = [...el.querySelectorAll<HTMLElement>("[data-column]")];
    const drags = new Map<HTMLElement, Draggable>();
    const make = (card: HTMLElement) =>
      Draggable.create(card, {
        type: "x,y",
        zIndexBoost: true,
        minimumMovement: 6,
        onPress() {
          gsap.to(card, { scale: 1.02, rotation: -1, boxShadow: "var(--shadow-lift)", duration: 0.15 });
        },
        onDrag() {
          for (const c of columns) c.dataset.over = this.hitTest(c, "30%") ? "1" : "";
        },
        onRelease() {
          if (!this.isDragging)
            gsap.to(card, { scale: 1, rotation: 0, boxShadow: "", duration: 0.2, clearProps: "boxShadow" });
        },
        async onDragEnd() {
          const target = columns.find((c) => this.hitTest(c, "30%"));
          for (const c of columns) c.dataset.over = "";
          const fromKey = card.closest<HTMLElement>("[data-column]")?.dataset.column ?? "";
          const toKey = target?.dataset.column ?? fromKey;
          const id = Number(card.dataset.card);
          const item = data.columns.flatMap((c) => c.items).find((i) => i.id === id);
          if (!item || toKey === fromKey) {
            gsap.to(card, {
              x: 0,
              y: 0,
              scale: 1,
              rotation: 0,
              duration: moving() ? 0.45 : 0,
              ease: "elastic.out(1, 0.7)",
              clearProps: "transform,boxShadow,zIndex",
            });
            return;
          }
          if (moving()) flipState.current = Flip.getState(el.querySelectorAll("[data-card]"));
          gsap.set(card, { clearProps: "transform,boxShadow,zIndex" });
          const key = qk.board(board);
          const prev = qc.getQueryData<BoardData>(key);
          qc.setQueryData<BoardData>(key, (d) => {
            if (!d) return d;
            return {
              ...d,
              columns: d.columns.map((c) =>
                c.key === fromKey
                  ? { ...c, total: c.total - 1, items: c.items.filter((i) => i.id !== id) }
                  : c.key === toKey
                    ? { ...c, total: c.total + 1, items: [item, ...c.items] }
                    : c,
              ),
            };
          });
          const ok = await moveCard(board, item, fromKey, toKey);
          if (!ok) qc.setQueryData(key, prev);
        },
      })[0];
    const arm = (e: PointerEvent) => {
      const card = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-card]");
      if (!card || drags.has(card) || !el.contains(card)) return;
      const d = make(card);
      if (d) drags.set(card, d);
    };
    el.addEventListener("pointerover", arm);
    return () => {
      el.removeEventListener("pointerover", arm);
      for (const d of drags.values()) d.kill();
    };
  }, [data, board, qc]);

  if (isPending)
    return (
      <div className="flex gap-4 px-8">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-96 w-[300px] shrink-0" />
        ))}
      </div>
    );
  if (!data) return null;
  return (
    <div ref={root} className="flex min-h-0 flex-1 gap-3 overflow-x-auto px-8 pb-6">
      {data.columns.map((col) => (
        <section
          key={col.key}
          data-column={col.key}
          aria-label={col.title}
          className="flex w-[300px] shrink-0 flex-col rounded-lg bg-ground/60 shadow-[inset_0_0_0_1px_var(--line-1)] transition-[box-shadow,background-color] duration-150 data-[over=1]:bg-signal-soft data-[over=1]:shadow-[inset_0_0_0_1px_var(--signal-line)]"
        >
          <header className="chrome flex h-11 shrink-0 items-center gap-2 px-3.5">
            {col.color ? (
              <span className="size-2.5 rounded-[3px]" style={{ background: `#${col.color}` }} />
            ) : col.key === "none" ? (
              <span aria-hidden className="size-2.5 rounded-[3px] border border-dashed border-text-4" />
            ) : (
              <Icon name="board" size={13} className="text-text-3" />
            )}
            <h3 className="min-w-0 flex-1 truncate text-sm font-[650] text-text-1">{col.title}</h3>
            <span className="counter text-sm text-text-3">{col.total}</span>
          </header>
          <div className="flex min-h-24 flex-col gap-2 overflow-y-auto px-2 pb-2">
            {col.items.map((it) => (
              <Card
                key={it.id}
                item={it}
                open={route.item === it.id}
                onOpen={() => {
                  useSelection.getState().setFocused(it.id);
                  go({ item: it.id }, { replace: route.item != null });
                }}
              />
            ))}
            {col.total > col.items.length && (
              <p className="px-2 py-1 text-xs text-text-3">{col.total - col.items.length} more not shown</p>
            )}
            {col.items.length === 0 && (
              <p className="px-2 py-6 text-center text-xs text-text-4">Drop a card here</p>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}

function BoardEditor({ board, onClose }: { board: Board | null; onClose: () => void }) {
  const [draft, setDraft] = useState<Board | null>(board);
  const [labels, setLabels] = useState("");
  const { data: facets } = useFacets(board?.scope ?? "issues");
  useEffect(() => {
    setDraft(board);
    setLabels(board?.group.by === "labels" ? board.group.names.join(", ") : "");
  }, [board]);
  if (!draft) return null;
  const group = (by: BoardGroup["by"]): BoardGroup =>
    by === "labels"
      ? {
          by,
          names: labels
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        }
      : ({ by } as BoardGroup);
  const save = async () => {
    try {
      const saved = await commands.boardSave({ ...draft, group: group(draft.group.by) });
      go({ board: saved.id }, { replace: true });
      onClose();
    } catch (e) {
      toast.error("Couldn't save the board", errorMessage(e));
    }
  };
  return (
    <Dialog
      open={!!board}
      onClose={onClose}
      title={draft.id ? "Edit board" : "New board"}
      description="A board groups the items that match a filter into columns. Dragging a card between columns changes it on GitHub."
      width={540}
      footer={
        <>
          {draft.id && (
            <Button
              tone="danger"
              className="mr-auto"
              onClick={async () => {
                if (
                  await confirm({
                    title: `Delete “${draft.name}”?`,
                    body: "Only the board goes away. No issues change.",
                    confirm: "Delete board",
                    danger: true,
                  })
                ) {
                  await commands.boardDelete(draft.id);
                  go({ board: null }, { replace: true });
                  onClose();
                }
              }}
            >
              Delete
            </Button>
          )}
          <Button tone="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button tone="signal" disabled={!draft.name.trim()} onClick={save}>
            Save board
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Name">
          <TextInput
            autoFocus
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            placeholder="Triage"
          />
        </Field>
        <Field label="Shows">
          <Segmented
            label="Shows"
            value={draft.scope}
            onChange={(scope) => setDraft({ ...draft, scope })}
            options={[
              { value: "issues", label: "Issues" },
              { value: "pulls", label: "Pull requests" },
              { value: "all", label: "Both" },
            ]}
          />
        </Field>
        <Field label="Filter" hint="Same syntax as the filter bar. Leave it empty for every open item.">
          <TextInput
            value={draft.query}
            onChange={(e) => setDraft({ ...draft, query: e.target.value })}
            className="mono"
            placeholder="is:open repo:lumen"
          />
        </Field>
        <Field label="Columns">
          <Segmented
            label="Columns"
            value={draft.group.by}
            onChange={(by) => setDraft({ ...draft, group: group(by) })}
            options={[
              { value: "labels", label: "Labels" },
              { value: "assignee", label: "Assignee" },
              { value: "milestone", label: "Milestone" },
              { value: "state", label: "Open or closed" },
            ]}
          />
        </Field>
        {draft.group.by === "labels" && (
          <Field
            label="Label columns"
            hint="One column per label, in this order, plus one for items with none of them."
          >
            <TextInput
              value={labels}
              onChange={(e) => setLabels(e.target.value)}
              placeholder="needs triage, bug, enhancement"
            />
            <div className="mt-1 flex flex-wrap gap-1">
              {facets?.labels.slice(0, 14).map((l) => (
                <button
                  key={l.value}
                  type="button"
                  onClick={() =>
                    setLabels((s) =>
                      s
                        .split(",")
                        .map((x) => x.trim())
                        .includes(l.value)
                        ? s
                        : `${s ? `${s}, ` : ""}${l.value}`,
                    )
                  }
                  className="label-chip opacity-70 hover:opacity-100"
                  style={labelVars(l.color ?? "a0aab9")}
                >
                  {l.value}
                </button>
              ))}
            </div>
          </Field>
        )}
      </div>
    </Dialog>
  );
}

export function BoardScreen() {
  const route = useRoute();
  const { data: boards, isPending } = useBoards();
  const [editing, setEditing] = useState<Board | null>(null);
  const board = boards?.find((b) => b.id === route.board) ?? boards?.[0] ?? null;
  const blank = (): Board => ({
    id: "",
    name: "",
    scope: "issues",
    query: "is:open",
    group: { by: "labels", names: [] },
    position: boards?.length ?? 0,
  });
  return (
    <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-tl-lg bg-panel shadow-[inset_0_1px_0_var(--line-1),inset_1px_0_0_var(--line-1)]">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="chrome flex shrink-0 flex-col gap-4 px-8 pt-8 pb-5">
          <div className="flex items-center gap-3">
            <SectionTitle text={board?.name ?? "Board"} className="flex-1" />
            {board && (
              <IconButton
                icon="settings"
                label="Edit board"
                tone="default"
                onClick={() => setEditing(board)}
              />
            )}
            <Button size="sm" tone="signal" icon="plus" onClick={() => setEditing(blank())}>
              New board
            </Button>
          </div>
          {!!boards?.length && (
            <div className="flex gap-1.5" role="tablist" aria-label="Boards">
              {boards.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  role="tab"
                  aria-selected={board?.id === b.id}
                  onClick={() => go({ board: b.id, item: null })}
                  className={cn(
                    "h-7 rounded-full px-3 text-xs font-[550] transition-[background-color,color,box-shadow] duration-150",
                    board?.id === b.id
                      ? "bg-signal-soft text-signal-text shadow-[inset_0_0_0_1px_var(--signal-line)]"
                      : "text-text-2 shadow-[inset_0_0_0_1px_var(--line-2)] hover:text-text-1",
                  )}
                >
                  {b.name}
                </button>
              ))}
            </div>
          )}
        </header>
        {board ? (
          <Columns board={board} />
        ) : isPending ? null : (
          <Empty
            icon="board"
            title="No boards yet"
            body="Make one to sort open issues into columns by label, assignee, milestone or state."
            action={
              <Button tone="signal" icon="plus" onClick={() => setEditing(blank())}>
                New board
              </Button>
            }
            className="flex-1"
          />
        )}
      </div>
      {route.item != null && (
        <aside className="flex w-[min(560px,45%)] shrink-0 flex-col border-l border-line-1 bg-panel">
          <DetailPane id={route.item} />
        </aside>
      )}
      <BoardEditor board={editing} onClose={() => setEditing(null)} />
    </div>
  );
}
