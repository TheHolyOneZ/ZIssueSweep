import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";
import type { Lens, Scope } from "@/bindings";
import { homeLens } from "@/features/inbox/lenses";

export type Section =
  | "inbox"
  | "pulls"
  | "plan"
  | "board"
  | "overview"
  | "activity"
  | "repos"
  | "settings"
  | "session"
  | "onboarding";

export interface Route {
  section: Section;
  lens: Lens;
  scope: Scope;
  q: string;
  item: number | null;
  view: string | null;
  board: string | null;
  tab: string | null;
}

export const SECTIONS: Section[] = [
  "inbox",
  "pulls",
  "plan",
  "board",
  "overview",
  "activity",
  "repos",
  "settings",
  "session",
  "onboarding",
];
const LENSES: Lens[] = [
  "inbox",
  "review",
  "assigned",
  "mentioned",
  "needsReply",
  "created",
  "stale",
  "snoozed",
  "today",
  "open",
  "closed",
  "all",
];

export const DEFAULTS: Record<Section, Route> = {
  inbox: {
    section: "inbox",
    lens: "open",
    scope: "all",
    q: "",
    item: null,
    view: null,
    board: null,
    tab: null,
  },
  pulls: {
    section: "pulls",
    lens: "review",
    scope: "pulls",
    q: "",
    item: null,
    view: null,
    board: null,
    tab: null,
  },
  plan: {
    section: "plan",
    lens: "open",
    scope: "issues",
    q: "",
    item: null,
    view: null,
    board: null,
    tab: "today",
  },
  board: {
    section: "board",
    lens: "open",
    scope: "issues",
    q: "",
    item: null,
    view: null,
    board: null,
    tab: null,
  },
  overview: {
    section: "overview",
    lens: "inbox",
    scope: "all",
    q: "",
    item: null,
    view: null,
    board: null,
    tab: null,
  },
  activity: {
    section: "activity",
    lens: "inbox",
    scope: "all",
    q: "",
    item: null,
    view: null,
    board: null,
    tab: null,
  },
  repos: {
    section: "repos",
    lens: "inbox",
    scope: "all",
    q: "",
    item: null,
    view: null,
    board: null,
    tab: null,
  },
  settings: {
    section: "settings",
    lens: "inbox",
    scope: "all",
    q: "",
    item: null,
    view: null,
    board: null,
    tab: "appearance",
  },
  session: {
    section: "session",
    lens: "inbox",
    scope: "all",
    q: "",
    item: null,
    view: null,
    board: null,
    tab: null,
  },
  onboarding: {
    section: "onboarding",
    lens: "inbox",
    scope: "all",
    q: "",
    item: null,
    view: null,
    board: null,
    tab: null,
  },
};

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#\/?/, "");
  const [path = "", search = ""] = raw.split("?");
  const section = (SECTIONS.includes(path as Section) ? path : "inbox") as Section;
  const base = DEFAULTS[section];
  const p = new URLSearchParams(search);
  const lens = p.get("lens");
  const scope = p.get("scope");
  const item = Number(p.get("item"));
  return {
    section,
    lens: lens && LENSES.includes(lens as Lens) ? (lens as Lens) : base.lens,
    scope: scope === "issues" || scope === "pulls" || scope === "all" ? scope : base.scope,
    q: p.get("q") ?? "",
    item: Number.isFinite(item) && item > 0 ? item : null,
    view: p.get("view"),
    board: p.get("board"),
    tab: p.get("tab") ?? base.tab,
  };
}

export function toHash(r: Route): string {
  const base = DEFAULTS[r.section];
  const p = new URLSearchParams();
  if (r.lens !== base.lens) p.set("lens", r.lens);
  if (r.scope !== base.scope) p.set("scope", r.scope);
  if (r.q) p.set("q", r.q);
  if (r.item != null) p.set("item", String(r.item));
  if (r.view) p.set("view", r.view);
  if (r.board) p.set("board", r.board);
  if (r.tab && r.tab !== base.tab) p.set("tab", r.tab);
  const s = p.toString();
  return `#/${r.section}${s ? `?${s}` : ""}`;
}

interface NavState {
  route: Route;
  memory: Partial<Record<Section, Route>>;
  depth: number;
  maxDepth: number;
  go: (patch: Partial<Route>, opts?: { replace?: boolean }) => void;
  back: () => void;
  forward: () => void;
}

export function homeRoute(section: Section): Route {
  const base = DEFAULTS[section];
  if (section !== "inbox" && section !== "pulls") return base;
  const def = homeLens(section);
  if (!def) return base;
  return { ...base, lens: def.lens, q: def.q ?? "", view: def.q ? def.id : null };
}

function initial(): Route {
  if (typeof window === "undefined") return DEFAULTS.inbox;
  const hash = window.location.hash;
  if (!hash || hash === "#" || hash === "#/") return homeRoute("inbox");
  return parseHash(hash);
}

export const useNav = create<NavState>((set, get) => ({
  route: initial(),
  memory: {},
  depth: 0,
  maxDepth: 0,
  go: (patch, opts = {}) => {
    const { route, memory, depth } = get();
    let next: Route;
    if (patch.section && patch.section !== route.section) {
      const remembered = memory[patch.section] ?? homeRoute(patch.section);
      next = { ...remembered, ...patch } as Route;
    } else {
      next = { ...route, ...patch };
    }
    const sameHash = toHash(next) === toHash(route);
    const mem = { ...memory, [route.section]: route, [next.section]: next };
    if (sameHash) {
      set({ route: next, memory: mem });
      return;
    }
    if (opts.replace) {
      window.history.replaceState({ depth }, "", toHash(next));
      set({ route: next, memory: mem });
    } else {
      window.history.pushState({ depth: depth + 1 }, "", toHash(next));
      set({ route: next, memory: mem, depth: depth + 1, maxDepth: depth + 1 });
    }
  },
  back: () => {
    if (get().depth > 0) window.history.back();
  },
  forward: () => {
    if (get().depth < get().maxDepth) window.history.forward();
  },
}));

if (typeof window !== "undefined") {
  window.history.replaceState({ depth: 0 }, "", toHash(useNav.getState().route));
  window.addEventListener("popstate", (e) => {
    const depth = typeof e.state?.depth === "number" ? e.state.depth : 0;
    const route = parseHash(window.location.hash);
    useNav.setState((s) => ({
      route,
      depth,
      maxDepth: Math.max(s.maxDepth, depth),
      memory: { ...s.memory, [route.section]: route },
    }));
  });
}

export function useRoute() {
  return useNav((s) => s.route);
}

export function useRouteBase(): Omit<Route, "item" | "tab"> {
  return useNav(
    useShallow((s) => ({
      section: s.route.section,
      lens: s.route.lens,
      scope: s.route.scope,
      q: s.route.q,
      view: s.route.view,
      board: s.route.board,
    })),
  );
}

export const go = (patch: Partial<Route>, opts?: { replace?: boolean }) => useNav.getState().go(patch, opts);
