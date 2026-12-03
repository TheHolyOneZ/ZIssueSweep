import { create } from "zustand";

export type ToastTone = "neutral" | "success" | "danger" | "signal";

export interface Toast {
  id: string;
  title: string;
  detail?: string;
  tone: ToastTone;
  undoToken?: string;
  until: number;
  action?: { label: string; run: () => void };
}

interface ToastState {
  toasts: Toast[];
  push: (t: Omit<Toast, "id" | "until"> & { id?: string; ms?: number }) => string;
  dismiss: (id: string) => void;
}

let seq = 0;

export const useToasts = create<ToastState>((set) => ({
  toasts: [],
  push: ({ id, ms, ...t }) => {
    const tid = id ?? `t${++seq}`;
    const until = Date.now() + (ms ?? (t.tone === "danger" ? 7000 : 4200));
    set((s) => ({ toasts: [...s.toasts.filter((x) => x.id !== tid), { ...t, id: tid, until }].slice(-4) }));
    return tid;
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export const toast = {
  info: (title: string, detail?: string) => useToasts.getState().push({ title, detail, tone: "neutral" }),
  ok: (title: string, detail?: string) => useToasts.getState().push({ title, detail, tone: "success" }),
  error: (title: string, detail?: string) => useToasts.getState().push({ title, detail, tone: "danger" }),
};
