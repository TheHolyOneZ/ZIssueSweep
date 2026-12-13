import { create } from "zustand";
import { persist } from "zustand/middleware";

interface SelectionState {
  focused: number | null;
  selected: Set<number>;
  anchor: number | null;
  setFocused: (id: number | null) => void;
  toggle: (id: number) => void;
  selectRange: (ids: number[], to: number) => void;
  setSelected: (ids: number[]) => void;
  clear: () => void;
}

export const useSelection = create<SelectionState>((set, get) => ({
  focused: null,
  selected: new Set(),
  anchor: null,
  setFocused: (id) => set({ focused: id }),
  toggle: (id) => {
    const next = new Set(get().selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    set({ selected: next, anchor: id });
  },
  selectRange: (ids, to) => {
    const anchor = get().anchor ?? get().focused ?? to;
    const a = ids.indexOf(anchor);
    const b = ids.indexOf(to);
    if (a < 0 || b < 0) return;
    const [lo, hi] = a < b ? [a, b] : [b, a];
    const next = new Set(get().selected);
    for (const id of ids.slice(lo, hi + 1)) next.add(id);
    set({ selected: next, focused: to });
  },
  setSelected: (ids) => set({ selected: new Set(ids) }),
  clear: () => set({ selected: new Set(), anchor: null }),
}));

interface LayoutState {
  sidebar: boolean;
  listWidth: number;
  boardCollapsed: Record<string, boolean>;
  setSidebar: (open: boolean) => void;
  setListWidth: (w: number) => void;
}

export const useLayout = create<LayoutState>()(
  persist(
    (set) => ({
      sidebar: true,
      listWidth: 460,
      boardCollapsed: {},
      setSidebar: (sidebar) => set({ sidebar }),
      setListWidth: (listWidth) => set({ listWidth: Math.round(Math.min(760, Math.max(360, listWidth))) }),
    }),
    { name: "zis-layout" },
  ),
);

interface DraftState {
  drafts: Record<string, string>;
  returned: Record<string, { body: string }>;
  giveBack: (key: string, body: string) => void;
  set: (key: string, body: string) => void;
  clear: (key: string) => void;
}

export function joinDraft(body: string, current: string): string {
  if (!current.trim()) return body;
  return current.includes(body.trim()) ? current : `${body.trimEnd()}\n\n${current}`;
}

export const draftKey = (itemId: number) => `item:${itemId}`;

export const useDrafts = create<DraftState>()(
  persist(
    (set) => ({
      drafts: {},
      returned: {},
      giveBack: (key, body) =>
        set((s) => ({
          drafts: { ...s.drafts, [key]: joinDraft(body, s.drafts[key] ?? "") },
          returned: { ...s.returned, [key]: { body } },
        })),
      set: (key, body) =>
        set((s) => {
          const drafts = { ...s.drafts };
          if (body.trim()) drafts[key] = body;
          else delete drafts[key];
          return { drafts };
        }),
      clear: (key) =>
        set((s) => {
          const drafts = { ...s.drafts };
          delete drafts[key];
          return { drafts };
        }),
    }),
    { name: "zis-drafts", partialize: (s) => ({ drafts: s.drafts }) },
  ),
);

export type Overlay =
  | null
  | "palette"
  | "shortcuts"
  | "newIssue"
  | "followLink"
  | "snooze"
  | "labels"
  | "assignees"
  | "close"
  | "milestone"
  | "issueType"
  | "plan"
  | "signIn"
  | "autoPlan"
  | "react"
  | "confirm";

interface UiState {
  overlay: Overlay;
  overlayArg: unknown;
  composerFocus: number;
  composerAskedAt: number;
  replyTarget: { commentId: string | null; author: string | null; quote: string } | null;
  open: (o: Overlay, arg?: unknown) => void;
  close: () => void;
  focusComposer: (reply?: UiState["replyTarget"]) => void;
}

export const useUi = create<UiState>((set) => ({
  overlay: null,
  overlayArg: null,
  composerFocus: 0,
  composerAskedAt: 0,
  replyTarget: null,
  open: (overlay, overlayArg = null) => set({ overlay, overlayArg }),
  close: () => set({ overlay: null, overlayArg: null }),
  focusComposer: (replyTarget = null) =>
    set((s) => ({ composerFocus: s.composerFocus + 1, composerAskedAt: Date.now(), replyTarget })),
}));

export type HintId = "sweep" | "tour";

interface HintState {
  seen: Partial<Record<HintId, true>>;
  done: (id: HintId) => void;
  reset: () => void;
}

export const useHints = create<HintState>()(
  persist(
    (set) => ({
      seen: {},
      done: (id) => set((s) => (s.seen[id] ? s : { seen: { ...s.seen, [id]: true } })),
      reset: () => set({ seen: {} }),
    }),
    { name: "zis-hints" },
  ),
);
