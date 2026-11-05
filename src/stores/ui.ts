import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { Lens } from "@/bindings/Lens";

export type Section = "inbox" | "overview" | "activity" | "repos" | "settings";
export type GroupBy = "none" | "repo" | "owner" | "label" | "state" | "author";
export type EditorKind = "labels" | "assignees" | "snooze" | "close" | null;

export interface ReplyState {
  issueId: string;
  commentId: string | null;
  author: string | null;
  quote: string;
}

interface UiState {
  section: Section;
  lens: Lens;
  query: string;
  viewId: number | null;
  selectedId: string | null;
  checked: string[];
  focusIndex: number;
  paletteOpen: boolean;
  shortcutsOpen: boolean;
  newIssueOpen: boolean;
  sidebarCollapsed: boolean;
  groupBy: GroupBy;
  filtersOpen: boolean;
  editor: EditorKind;
  editorNonce: number;
  composerNonce: number;
  filterNonce: number;
  reply: ReplyState | null;
  sweepingIds: string[];
  setSection: (section: Section) => void;
  setLens: (lens: Lens) => void;
  setQuery: (query: string) => void;
  applyView: (id: number | null, query: string) => void;
  select: (id: string | null) => void;
  toggleChecked: (id: string) => void;
  setChecked: (ids: string[]) => void;
  setFocusIndex: (index: number) => void;
  setPaletteOpen: (open: boolean) => void;
  setShortcutsOpen: (open: boolean) => void;
  setNewIssueOpen: (open: boolean) => void;
  toggleSidebar: () => void;
  setGroupBy: (groupBy: GroupBy) => void;
  toggleFilters: () => void;
  openEditor: (editor: EditorKind) => void;
  focusComposer: () => void;
  focusFilter: () => void;
  setReply: (reply: ReplyState | null) => void;
  markSweeping: (ids: string[], kind: "read" | "snooze") => void;
  clearSweeping: (ids: string[], kind: "read" | "snooze") => void;
}

export const useUi = create<UiState>()(
  persist(
    (set) => ({
      section: "inbox",
      lens: "inbox",
      query: "",
      viewId: null,
      selectedId: null,
      checked: [],
      focusIndex: 0,
      paletteOpen: false,
      shortcutsOpen: false,
      newIssueOpen: false,
      sidebarCollapsed: false,
      groupBy: "none",
      filtersOpen: true,
      editor: null,
      editorNonce: 0,
      composerNonce: 0,
      filterNonce: 0,
      reply: null,
      sweepingIds: [],
      setSection: (section) => set({ section }),
      setLens: (lens) =>
        set({ lens, section: "inbox", viewId: null, query: "", checked: [], focusIndex: 0 }),
      setQuery: (query) => set({ query, focusIndex: 0 }),
      applyView: (viewId, query) =>
        set({ viewId, query, section: "inbox", lens: "all", checked: [], focusIndex: 0 }),
      select: (selectedId) =>
        set((s) => ({
          selectedId,
          reply: s.reply && s.reply.issueId === selectedId ? s.reply : null,
        })),
      toggleChecked: (id) =>
        set((s) => ({
          checked: s.checked.includes(id) ? s.checked.filter((x) => x !== id) : [...s.checked, id],
        })),
      setChecked: (checked) => set({ checked }),
      setFocusIndex: (focusIndex) => set({ focusIndex }),
      setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
      setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
      setNewIssueOpen: (newIssueOpen) => set({ newIssueOpen }),
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setGroupBy: (groupBy) => set({ groupBy }),
      toggleFilters: () => set((s) => ({ filtersOpen: !s.filtersOpen })),
      openEditor: (editor) => set((s) => ({ editor, editorNonce: s.editorNonce + 1 })),
      focusComposer: () => set((s) => ({ composerNonce: s.composerNonce + 1 })),
      focusFilter: () => set((s) => ({ filterNonce: s.filterNonce + 1, section: "inbox" })),
      setReply: (reply) => set((s) => ({ reply, composerNonce: s.composerNonce + 1 })),
      markSweeping: (ids, kind) =>
        set((s) => ({
          sweepingIds: [...s.sweepingIds, ...ids.map((id) => `${kind}:${id}`)].slice(-300),
        })),
      clearSweeping: (ids, kind) => {
        const drop = new Set(ids.map((id) => `${kind}:${id}`));
        set((s) => ({ sweepingIds: s.sweepingIds.filter((k) => !drop.has(k)) }));
      },
    }),
    {
      name: "zis-ui",
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({
        lens: s.lens,
        sidebarCollapsed: s.sidebarCollapsed,
        groupBy: s.groupBy,
        filtersOpen: s.filtersOpen,
        section: s.section === "settings" ? "inbox" : s.section,
      }),
    },
  ),
);

interface DraftState {
  drafts: Record<string, string>;
  setDraft: (key: string, text: string) => void;
  clearDraft: (key: string) => void;
}

export const useDrafts = create<DraftState>()(
  persist(
    (set) => ({
      drafts: {},
      setDraft: (key, text) =>
        set((s) => {
          const drafts = { ...s.drafts };
          if (text.trim()) drafts[key] = text;
          else delete drafts[key];
          return { drafts };
        }),
      clearDraft: (key) =>
        set((s) => {
          const drafts = { ...s.drafts };
          delete drafts[key];
          return { drafts };
        }),
    }),
    { name: "zis-drafts", storage: createJSONStorage(() => localStorage) },
  ),
);

export type ToastTone = "neutral" | "success" | "danger" | "accent";

export interface Toast {
  id: number;
  tone: ToastTone;
  title: string;
  body?: string;
  action?: { label: string; run: () => void };
  duration: number;
}

interface ToastState {
  toasts: Toast[];
  push: (toast: Omit<Toast, "id" | "duration"> & { duration?: number }) => number;
  dismiss: (id: number) => void;
}

let toastId = 0;

export const useToasts = create<ToastState>()((set) => ({
  toasts: [],
  push: (toast) => {
    const id = ++toastId;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { duration: 4200, ...toast, id }] }));
    return id;
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export const toast = (t: Omit<Toast, "id" | "duration"> & { duration?: number }) =>
  useToasts.getState().push(t);

export interface SweepOutcome {
  at: number;
  ok: boolean;
  newIssues: number;
  newComments: number;
  repos: number;
  errors: number;
  historyLoaded: number;
  message: string | null;
}

interface SweepState {
  running: boolean;
  full: boolean;
  done: number;
  total: number;
  phase: "idle" | "discover" | "sweep" | "history" | "finish";
  current: string | null;
  startedAt: number | null;
  wave: number;
  outcome: SweepOutcome | null;
  set: (patch: Partial<Omit<SweepState, "set">>) => void;
}

export const useSweep = create<SweepState>()((set) => ({
  running: false,
  full: false,
  done: 0,
  total: 0,
  phase: "idle",
  current: null,
  startedAt: null,
  wave: 0,
  outcome: null,
  set: (patch) => set(patch),
}));
