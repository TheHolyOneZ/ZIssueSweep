import { useEffect, useRef } from "react";

export type HotkeyMap = Record<string, (e: KeyboardEvent) => void>;

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

export function comboOf(e: KeyboardEvent): string {
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("mod");
  if (e.altKey) parts.push("alt");
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (e.shiftKey && (e.key.length > 1 || /[a-z]/i.test(e.key))) parts.push("shift");
  parts.push(key === " " ? "space" : key);
  return parts.join("+");
}

export function useHotkeys(map: HotkeyMap, enabled = true) {
  const ref = useRef(map);
  ref.current = map;
  useEffect(() => {
    if (!enabled) return;
    let chord: string | null = null;
    let chordTimer: ReturnType<typeof setTimeout> | undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      const combo = comboOf(e);
      const typing = isTyping(e.target);
      const global = combo.startsWith("mod+") || combo === "Escape";
      if (typing && !global) return;
      if (
        document.querySelector(
          "[data-floating-ui-portal] [role='dialog'], [data-floating-ui-portal] [role='menu']",
        ) &&
        !global
      )
        return;
      if (chord) {
        const full = `${chord} ${combo}`;
        chord = null;
        clearTimeout(chordTimer);
        const fn = ref.current[full];
        if (fn) {
          e.preventDefault();
          fn(e);
        }
        return;
      }
      if (Object.keys(ref.current).some((k) => k.startsWith(`${combo} `))) {
        chord = combo;
        chordTimer = setTimeout(() => {
          chord = null;
        }, 900);
        e.preventDefault();
        return;
      }
      const fn = ref.current[combo];
      if (fn) {
        e.preventDefault();
        fn(e);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      clearTimeout(chordTimer);
    };
  }, [enabled]);
}

export const SHORTCUTS: { group: string; items: { keys: string; label: string }[] }[] = [
  {
    group: "Navigate",
    items: [
      { keys: "J / K", label: "Next / previous issue" },
      { keys: "Enter", label: "Open issue" },
      { keys: "Esc", label: "Close panel or clear selection" },
      { keys: "G I", label: "Go to inbox" },
      { keys: "G O", label: "Go to overview" },
      { keys: "G A", label: "Go to activity" },
      { keys: "G R", label: "Go to repositories" },
      { keys: "G S", label: "Go to settings" },
      { keys: "[", label: "Toggle sidebar" },
    ],
  },
  {
    group: "Triage",
    items: [
      { keys: "E", label: "Sweep (mark read)" },
      { keys: "Shift+E", label: "Sweep everything in view" },
      { keys: "U", label: "Mark unread" },
      { keys: "X", label: "Select for bulk actions" },
      { keys: "S", label: "Snooze" },
      { keys: "L", label: "Edit labels" },
      { keys: "A", label: "Edit assignees" },
      { keys: "Shift+A", label: "Assign me (selection or focused)" },
      { keys: "Shift+C", label: "Close or reopen" },
      { keys: "O", label: "Open on GitHub" },
    ],
  },
  {
    group: "Write",
    items: [
      { keys: "C", label: "Comment" },
      { keys: "R", label: "Reply to latest comment" },
      { keys: "Ctrl+Enter", label: "Send comment" },
      { keys: "N", label: "New issue" },
    ],
  },
  {
    group: "Everywhere",
    items: [
      { keys: "Ctrl+K", label: "Command palette" },
      { keys: "/", label: "Filter issues" },
      { keys: "Ctrl+R", label: "Sweep now" },
      { keys: "?", label: "Show shortcuts" },
    ],
  },
];

export const FILTER_SYNTAX: { token: string; meaning: string }[] = [
  {
    token: "is:open · is:closed · is:all",
    meaning: "Issue state. Lists start on open; All shows both",
  },
  { token: "is:unread · is:needs-reply", meaning: "Unread, or the last word is not yours" },
  { token: "repo:name · -repo:name", meaning: "Only or never this repository" },
  { token: "owner:org · -owner:org", meaning: "Only or never this owner" },
  { token: "label:bug · -label:wontfix", meaning: "With or without a label" },
  { token: "assignee:@me · -assignee:@me", meaning: "Assigned or not assigned to someone" },
  { token: "author:@me · -author:@me", meaning: "Opened or not opened by someone" },
  { token: "no:label · no:assignee · no:comment · no:milestone", meaning: "Missing a field" },
  { token: "reason:completed · reason:not-planned", meaning: "Why a closed issue was closed" },
  { token: "milestone:v2.0", meaning: "In a milestone" },
  {
    token: "updated:<7d · created:>30d · closed:<1m",
    meaning: "Recent (<) or older (>) than d, w, m or y",
  },
  { token: "comments:>5 · reactions:>2", meaning: "Busy or popular issues" },
  {
    token: "sort:updated · created · oldest · closed · least-updated · comments · reactions",
    meaning: "Ordering",
  },
  { token: "#123 or any words", meaning: "Issue number or full-text search" },
];
