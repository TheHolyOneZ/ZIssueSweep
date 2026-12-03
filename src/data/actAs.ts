import { create } from "zustand";

interface ActAsState {
  byItem: Record<number, number>;
  set: (itemId: number, accountId: number) => void;
}

export const useActAs = create<ActAsState>((set) => ({
  byItem: {},
  set: (itemId, accountId) => set((s) => ({ byItem: { ...s.byItem, [itemId]: accountId } })),
}));

export function actAsFor(itemIds: number[]): number | null {
  if (itemIds.length !== 1) return null;
  return useActAs.getState().byItem[itemIds[0]!] ?? null;
}
