import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { GroupRule, ItemRule, Recipe } from "@/bindings";
import { commands } from "@/data/ipc";

export const planKeys = {
  recipes: () => ["zis", "planRecipes"] as const,
  queue: (r: Recipe) => ["zis", "items", "plan", "queue", r] as const,
  between: (from: string, to: string) => ["zis", "items", "plan", "between", from, to] as const,
};

export function useRecipes() {
  return useQuery({
    queryKey: planKeys.recipes(),
    queryFn: () => commands.planRecipes(),
    staleTime: Infinity,
  });
}

interface PlanUi {
  recipeId: number | null;
  collapsed: string[];
  expanded: string[];
  setRecipe: (id: number) => void;
  toggle: (key: string) => void;
  expand: (key: string) => void;
}

export const usePlanUi = create<PlanUi>()(
  persist(
    (set) => ({
      recipeId: null,
      collapsed: [],
      expanded: [],
      setRecipe: (recipeId) => set({ recipeId, expanded: [] }),
      expand: (key) => set((s) => ({ expanded: [...s.expanded, key] })),
      toggle: (key) =>
        set((s) => ({
          collapsed: s.collapsed.includes(key) ? s.collapsed.filter((k) => k !== key) : [...s.collapsed, key],
        })),
    }),
    { name: "zis-plan", partialize: (s) => ({ recipeId: s.recipeId, collapsed: s.collapsed }) },
  ),
);

export function useActiveRecipe(): Recipe | undefined {
  const { data } = useRecipes();
  const id = usePlanUi((s) => s.recipeId);
  return data?.find((r) => r.id === id) ?? data?.[0];
}

export function narrowed(recipe: Recipe | undefined, ...q: string[]): Recipe | undefined {
  if (!recipe) return undefined;
  const extra = q.map((x) => x.trim()).filter(Boolean);
  if (!extra.length) return recipe;
  return { ...recipe, q: [recipe.q.trim(), ...extra].filter(Boolean).join(" ") };
}

export function useQueue(recipe: Recipe | undefined) {
  return useQuery({
    queryKey: planKeys.queue(recipe ?? ({} as Recipe)),
    queryFn: () => commands.planQueue(recipe as Recipe),
    enabled: !!recipe,
    placeholderData: keepPreviousData,
  });
}

export function usePlanned(from: string, to: string) {
  return useQuery({
    queryKey: planKeys.between(from, to),
    queryFn: () => commands.planBetween(from, to),
    placeholderData: keepPreviousData,
  });
}

export const GROUP_RULES: { id: GroupRule; label: string }[] = [
  { id: "mostOpen", label: "Most open issues" },
  { id: "fewestOpen", label: "Fewest open issues" },
  { id: "oldestIssue", label: "Has the oldest issue" },
  { id: "recentActivity", label: "Most recent activity" },
  { id: "pinnedFirst", label: "Pinned repositories" },
  { id: "mostPlanned", label: "Most planned" },
  { id: "name", label: "Name" },
];

export const ITEM_RULES: { id: ItemRule; label: string }[] = [
  { id: "manual", label: "Your order" },
  { id: "planned", label: "Planned day" },
  { id: "priority", label: "Priority label" },
  { id: "oldest", label: "Oldest first" },
  { id: "newest", label: "Newest first" },
  { id: "mostReactions", label: "Most reactions" },
  { id: "mostComments", label: "Most comments" },
  { id: "recentActivity", label: "Recently active" },
  { id: "leastActivity", label: "Quiet the longest" },
];

export const ruleLabel = (id: GroupRule | ItemRule, kind: "group" | "item") =>
  (kind === "group" ? GROUP_RULES : ITEM_RULES).find((r) => r.id === id)?.label ?? id;

export const useNoteEdit = create<{ id: number | null; edit: (id: number | null) => void }>()((set) => ({
  id: null,
  edit: (id) => set({ id }),
}));
