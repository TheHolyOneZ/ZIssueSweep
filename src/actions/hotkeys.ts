import { useNav } from "@/app/nav";
import { useUi } from "@/app/stores";
import { type ActionScope, allActions, keysFor } from "./registry";
import { canRun, currentCtx, refusal, run } from "./run";

function chord(e: KeyboardEvent): string | null {
  const k = e.key;
  if (["Control", "Shift", "Alt", "Meta", "CapsLock", "Dead"].includes(k)) return null;
  let key = k.length === 1 ? k.toLowerCase() : k.toLowerCase();
  if (key === " ") key = "space";
  if (key === "esc") key = "escape";
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("mod");
  if (e.altKey) parts.push("alt");
  const printable = k.length === 1 && !/[a-z]/i.test(k);
  if (e.shiftKey && !printable) parts.push("shift");
  parts.push(key);
  return parts.join("+");
}

function activeScopes(): Set<ActionScope> {
  const { section } = useNav.getState().route;
  const s = new Set<ActionScope>(["global"]);
  if (section === "session") s.add("session");
  if (section === "inbox" || section === "pulls" || section === "plan") {
    s.add("list");
    s.add("items");
  }
  if (section === "board") {
    s.add("board");
    s.add("items");
  }
  if (section === "activity" || section === "overview") s.add("items");
  return s;
}

function inField(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT";
}

function inLayer(t: EventTarget | null): boolean {
  return (
    t instanceof HTMLElement &&
    !!t.closest('[role="dialog"],[role="menu"],[role="listbox"]:not([data-list]),[data-layer]')
  );
}

let prefix: string | null = null;
let prefixTimer: ReturnType<typeof setTimeout> | null = null;

export function installHotkeys(): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing) return;
    const c = chord(e);
    if (!c) return;
    if (useUi.getState().overlay && c !== "mod+k") return;
    const field = inField(e.target);
    const layer = inLayer(e.target) || inLayer(document.activeElement);
    if (layer && c !== "mod+k") return;
    const seq = prefix ? `${prefix} ${c}` : c;
    const scopes = activeScopes();
    const ctx = currentCtx();
    const candidates = allActions().filter((a) => scopes.has(a.scope) && (!field || a.allowInInput));
    const hit =
      candidates.find((a) => keysFor(a.id).includes(seq) && canRun(a.id, ctx)) ??
      (prefix ? candidates.find((a) => keysFor(a.id).includes(c) && canRun(a.id, ctx)) : undefined) ??
      candidates.find((a) => keysFor(a.id).includes(seq) && refusal(a.id, ctx));
    if (prefixTimer) clearTimeout(prefixTimer);
    prefix = null;
    if (hit) {
      e.preventDefault();
      e.stopPropagation();
      run(hit.id, { teach: true });
      return;
    }
    if (!field && candidates.some((a) => keysFor(a.id).some((k) => k.startsWith(`${c} `)))) {
      prefix = c;
      e.preventDefault();
      prefixTimer = setTimeout(() => {
        prefix = null;
      }, 1100);
    }
  };
  window.addEventListener("keydown", onKey);
  const onMouse = (e: MouseEvent) => {
    if (e.button === 3) {
      e.preventDefault();
      useNav.getState().back();
    } else if (e.button === 4) {
      e.preventDefault();
      useNav.getState().forward();
    }
  };
  window.addEventListener("mouseup", onMouse);
  return () => {
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("mouseup", onMouse);
  };
}
