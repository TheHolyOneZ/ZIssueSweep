import { autoUpdate, FloatingPortal, flip, offset, shift, useFloating } from "@floating-ui/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { draftKey, joinDraft, useDrafts, useUi } from "@/app/stores";
import type { ItemSummary } from "@/bindings";
import { act } from "@/data/act";
import { useActAs } from "@/data/actAs";
import { useMarkdown, useSettings, useSnippets, useUsers } from "@/data/hooks";
import { commands } from "@/data/ipc";
import { Icon, type IconName } from "@/icons/Icon";
import { searchEmoji } from "@/lib/emoji";
import { buildReplyPrefix, REPLY_MARKER, type ReplyTarget } from "@/lib/reply";
import { gsap } from "@/motion/gsap";
import { dur, moving } from "@/motion/level";
import { Avatar } from "@/ui/Avatar";
import { Button } from "@/ui/Button";
import { Segmented } from "@/ui/Controls";
import { cn } from "@/ui/cx";
import { Kbd } from "@/ui/Kbd";
import { Tooltip } from "@/ui/Tooltip";
import { Markdown } from "./Markdown";
import * as ops from "./ops";
import { AttachNote, useAttach } from "./useAttach";

interface Trigger {
  kind: "@" | ":" | ";";
  query: string;
  start: number;
}

interface Suggestion {
  id: string;
  label: string;
  hint?: string;
  insert: string | (() => Promise<string>);
  lead?: React.ReactNode;
}

function findTrigger(text: string, caret: number): Trigger | null {
  const before = text.slice(0, caret);
  const m = /(^|\s)([@:;])([\w\-[\]]*)$/.exec(before);
  if (!m) return null;
  const kind = m[2] as Trigger["kind"];
  const query = m[3] ?? "";
  if (kind === ":" && query.length < 2) return null;
  return { kind, query, start: caret - query.length - 1 };
}

const TOOLS: { icon: IconName; label: string; wrap: [string, string]; block?: boolean; keys?: string }[] = [
  { icon: "bold", label: "Bold", wrap: ["**", "**"], keys: "mod+b" },
  { icon: "italic", label: "Italic", wrap: ["_", "_"], keys: "mod+i" },
  { icon: "code", label: "Code", wrap: ["`", "`"], keys: "mod+e" },
  { icon: "link", label: "Link", wrap: ["[", "](url)"], keys: "mod+k" },
  { icon: "quote", label: "Quote", wrap: ["> ", ""], block: true },
  { icon: "list", label: "Bulleted list", wrap: ["- ", ""], block: true },
  { icon: "tasks", label: "Task list", wrap: ["- [ ] ", ""], block: true },
];

let answeredFocus = 0;

export function Composer({ item, onSent }: { item: ItemSummary; onSent?: () => void }) {
  const key = draftKey(item.id);
  const draft = useDrafts((s) => s.drafts[key] ?? "");
  const returned = useDrafts((s) => s.returned[key]);
  const setDraft = useDrafts((s) => s.set);
  const clearDraft = useDrafts((s) => s.clear);
  const [text, setText] = useState(draft);
  const [mode, setMode] = useState<"write" | "preview">("write");
  const [reply, setReply] = useState<ReplyTarget | null>(null);
  const [busy, setBusy] = useState<null | "comment" | "close">(null);
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [focused, setFocused] = useState(false);
  const shell = useRef<HTMLDivElement>(null);
  const { data: settings } = useSettings();
  const focusSignal = useUi((s) => s.composerFocus);
  const replyTarget = useUi((s) => s.replyTarget);

  const asAccount = useActAs((s) => s.byItem[item.id] ?? null);
  const attach = useAttach({
    value: text,
    onChange: setText,
    target: { host: item.host, fullName: item.repoFullName, write: item.can.write, asAccount },
    onBrowser: () => void ops.finishOnGitHub(item.url, text),
    disabled: !item.can.comment,
  });
  const area = attach.area;

  const taken = useRef(returned);
  useEffect(() => {
    taken.current = useDrafts.getState().returned[key];
    setText(draft);
  }, [key]);
  useEffect(() => {
    if (!returned || taken.current === returned) return;
    taken.current = returned;
    setText((t) => joinDraft(returned.body, t));
  }, [returned]);
  useEffect(() => {
    const t = setTimeout(() => setDraft(key, text), 300);
    return () => clearTimeout(t);
  }, [text, key, setDraft]);
  const typed = useRef(text);
  typed.current = text;
  useEffect(() => () => setDraft(key, typed.current), [key, setDraft]);

  useEffect(() => {
    if (!focusSignal || focusSignal === answeredFocus) return;
    answeredFocus = focusSignal;
    if (Date.now() - useUi.getState().composerAskedAt > 1500) return;
    setMode("write");
    const target = useUi.getState().replyTarget;
    if (target) {
      setReply(target);
      const prefix = buildReplyPrefix(target);
      setText((t) => (t.trim() ? `${t.trimEnd()}\n\n${prefix}` : prefix));
    }
    requestAnimationFrame(() => {
      const el = area.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
      el.scrollIntoView({ block: "nearest", behavior: moving() ? "smooth" : "auto" });
      if (shell.current && moving())
        gsap.fromTo(
          shell.current,
          { boxShadow: "0 0 0 6px var(--signal-soft)" },
          { boxShadow: "0 0 0 0px var(--signal-soft)", duration: dur(0.6), ease: "power2.out" },
        );
    });
  }, [focusSignal, replyTarget]);

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    const min = focused || text ? 96 : 44;
    if (!text) {
      el.style.height = `${min}px`;
      return;
    }
    el.style.height = "0px";
    el.style.height = `${Math.min(window.innerHeight * 0.4, Math.max(min, el.scrollHeight))}px`;
  }, [text, focused, mode]);

  const trigger = useMemo(() => (mode === "write" ? findTrigger(text, caret) : null), [text, caret, mode]);
  const { data: users } = useUsers(trigger?.kind === "@" ? item.repoId : null, trigger?.query ?? "", true);
  const { data: snippets } = useSnippets();
  const suggestions: Suggestion[] = useMemo(() => {
    if (!trigger) return [];
    if (trigger.kind === "@")
      return (users ?? []).slice(0, 7).map((u) => ({
        id: u.login,
        label: u.login,
        hint: u.name ?? undefined,
        insert: `@${u.login} `,
        lead: <Avatar actor={u} size={18} />,
      }));
    if (trigger.kind === ":")
      return searchEmoji(trigger.query, 7).map((e) => ({
        id: e.code,
        label: `:${e.code}:`,
        insert: `${e.emoji} `,
        lead: <span className="w-5 text-center">{e.emoji}</span>,
      }));
    const q = trigger.query.toLowerCase();
    return (snippets ?? [])
      .filter((s) => !q || s.name.toLowerCase().includes(q) || (s.shortcut ?? "").toLowerCase().startsWith(q))
      .slice(0, 7)
      .map((s) => ({
        id: s.id,
        label: s.name,
        hint: s.shortcut ? `;${s.shortcut}` : undefined,
        insert: () => commands.snippetExpand(s.body, item.id),
        lead: <Icon name="snippet" size={15} className="text-text-3" />,
      }));
  }, [trigger, users, snippets, item.id]);
  const open = focused && !!trigger && suggestions.length > 0;
  useEffect(() => setActive(0), [trigger?.kind, trigger?.query]);

  const { refs, floatingStyles } = useFloating({
    open,
    placement: "top-start",
    whileElementsMounted: autoUpdate,
    middleware: [offset(6), flip(), shift({ padding: 8 })],
  });

  const accept = async (s: Suggestion) => {
    if (!trigger) return;
    const ins = typeof s.insert === "string" ? s.insert : await s.insert();
    const next = `${text.slice(0, trigger.start)}${ins}${text.slice(caret)}`;
    const pos = trigger.start + ins.length;
    setText(next);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(pos, pos);
      setCaret(pos);
    });
  };

  const applyTool = (t: (typeof TOOLS)[number]) => {
    const el = area.current;
    if (!el) return;
    const { selectionStart: a, selectionEnd: b } = el;
    let next: string;
    let selA: number;
    let selB: number;
    if (t.block) {
      const lineStart = text.lastIndexOf("\n", a - 1) + 1;
      const block = text.slice(lineStart, b);
      const prefixed = block
        .split("\n")
        .map((l) => `${t.wrap[0]}${l}`)
        .join("\n");
      next = text.slice(0, lineStart) + prefixed + text.slice(b);
      selA = lineStart;
      selB = lineStart + prefixed.length;
    } else {
      const sel = text.slice(a, b);
      next = `${text.slice(0, a)}${t.wrap[0]}${sel}${t.wrap[1]}${text.slice(b)}`;
      selA = a + t.wrap[0].length;
      selB = selA + sel.length;
    }
    setText(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(selA, selB);
    });
  };

  const finalBody = () => {
    const body = text.trimEnd();
    if (!reply?.commentId || !settings?.replyMarkers) return body;
    return `${body}\n\n${REPLY_MARKER(reply.commentId)}`;
  };

  const send = async (thenClose: boolean) => {
    if (attach.busy || (!text.trim() && !thenClose)) return;
    setBusy(thenClose ? "close" : "comment");
    let ok = true;
    if (text.trim()) {
      const r = await act(
        { type: "comment", itemId: item.id, body: finalBody(), replyTo: reply?.commentId ?? null },
        { label: "Comment posted" },
      );
      ok = !!r;
    }
    if (ok && thenClose) {
      if (item.state === "open") await ops.close([item.id], "completed");
      else await ops.reopen([item.id]);
    }
    setBusy(null);
    if (ok) {
      typed.current = "";
      setText("");
      setReply(null);
      clearDraft(key);
      setMode("write");
      onSent?.();
    }
  };

  const canClose =
    item.state === "open"
      ? item.can.close
      : item.kind === "issue" && item.state === "closed" && item.can.reopen;
  const closeLabel =
    item.state === "open"
      ? text.trim()
        ? "Comment and close"
        : "Close"
      : text.trim()
        ? "Comment and reopen"
        : "Reopen";

  return (
    <div
      ref={shell}
      {...attach.drop}
      className={cn(
        "rounded-md bg-sunken shadow-[inset_0_0_0_1px_var(--line-2)] transition-shadow duration-150",
        (focused || attach.over) &&
          "shadow-[inset_0_0_0_1px_var(--signal-line),0_0_0_3px_var(--signal-soft)]",
      )}
    >
      {(focused || text) && (
        <div className="chrome flex h-9 items-center gap-1 border-b border-line-1 px-2">
          <Segmented
            label="Composer mode"
            size="sm"
            value={mode}
            onChange={setMode}
            options={[
              { value: "write", label: "Write" },
              { value: "preview", label: "Preview" },
            ]}
          />
          <span className="mx-1 h-4 w-px bg-line-2" />
          {TOOLS.map((t) => (
            <Tooltip key={t.label} label={t.label}>
              <button
                type="button"
                aria-label={t.label}
                disabled={mode !== "write"}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyTool(t)}
                className="grid size-7 place-items-center rounded-xs text-text-3 hover:bg-hover hover:text-text-1 disabled:opacity-40"
              >
                <Icon name={t.icon} size={15} />
              </button>
            </Tooltip>
          ))}
          <Tooltip label="Add images or videos">
            <button
              type="button"
              aria-label="Add images or videos"
              disabled={mode !== "write"}
              onMouseDown={(e) => e.preventDefault()}
              onClick={attach.pick}
              className="grid size-7 place-items-center rounded-xs text-text-3 hover:bg-hover hover:text-text-1 disabled:opacity-40"
            >
              <Icon name="image" size={15} />
            </button>
          </Tooltip>
          {reply && (
            <span className="ml-auto flex items-center gap-1.5 rounded-full bg-signal-soft py-0.5 pr-1 pl-2.5 text-xs text-signal-text">
              <Icon name="reply" size={12} />
              Replying to {reply.author ?? "the description"}
              <button
                type="button"
                aria-label="Stop replying"
                onClick={() => setReply(null)}
                className="grid size-5 place-items-center rounded-full hover:bg-signal-soft"
              >
                <Icon name="x" size={11} />
              </button>
            </span>
          )}
        </div>
      )}
      {mode === "preview" ? (
        <Preview text={text} repoId={item.repoId} />
      ) : (
        <div ref={refs.setReference}>
          <textarea
            ref={area}
            value={text}
            aria-label="Comment"
            placeholder={
              !item.can.comment
                ? item.locked
                  ? "This conversation is locked"
                  : "This repository is archived and takes no new comments"
                : "Write a reply. Type @ to mention, ; for a saved reply"
            }
            disabled={!item.can.comment}
            onPaste={attach.onPaste}
            onChange={(e) => {
              setText(e.target.value);
              setCaret(e.target.selectionStart);
            }}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => {
              if (open) {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive(
                    (a) => (a + (e.key === "ArrowDown" ? 1 : -1) + suggestions.length) % suggestions.length,
                  );
                  return;
                }
                if (e.key === "Enter" || e.key === "Tab") {
                  e.preventDefault();
                  const s = suggestions[active];
                  if (s) void accept(s);
                  return;
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  setCaret(-1);
                  return;
                }
              }
              const mod = e.ctrlKey || e.metaKey;
              if (mod && e.key === "Enter") {
                e.preventDefault();
                void send(e.shiftKey && canClose);
                return;
              }
              if (mod && !e.shiftKey) {
                const t = TOOLS.find((x) => x.keys === `mod+${e.key.toLowerCase()}`);
                if (t) {
                  e.preventDefault();
                  applyTool(t);
                }
              }
              if (e.key === "Escape") {
                e.preventDefault();
                area.current?.blur();
              }
            }}
            className="block w-full resize-none bg-transparent px-3.5 py-3 text-[14.5px] leading-6 text-text-1 placeholder:text-text-4 focus-visible:outline-none"
          />
        </div>
      )}
      {attach.input}
      {attach.refused && (
        <div className="px-2 pb-2">
          <AttachNote attach={attach} copies={!!text.trim()} />
        </div>
      )}
      {(focused || text) && (
        <div className="chrome flex items-center gap-2 border-t border-line-1 px-2 py-2">
          <span className="flex items-center gap-1.5 pl-1.5 text-xs text-text-3">
            {attach.busy ? (
              <>
                <span className="size-1.5 animate-pulse rounded-full bg-signal" /> Uploading
              </>
            ) : (
              <>
                <Kbd keys=";" /> saved replies
              </>
            )}
          </span>
          <span className="flex-1" />
          {canClose && (
            <Button
              size="sm"
              tone="default"
              icon={item.state === "open" ? "issueClosed" : "issueOpen"}
              keys="mod+shift+enter"
              loading={busy === "close"}
              disabled={!!busy || attach.busy}
              onClick={() => send(true)}
            >
              {closeLabel}
            </Button>
          )}
          <Button
            size="sm"
            tone="signal"
            icon="comment"
            keys="mod+enter"
            loading={busy === "comment"}
            disabled={!text.trim() || !!busy || attach.busy}
            onClick={() => send(false)}
          >
            Comment
          </Button>
        </div>
      )}
      {open && (
        <FloatingPortal>
          <div
            ref={refs.setFloating}
            style={floatingStyles}
            role="listbox"
            data-layer
            className="chrome z-[80] w-[300px] rounded-md bg-raised p-1 shadow-lift ring-1 ring-line-2"
            onMouseDown={(e) => e.preventDefault()}
          >
            {suggestions.map((s, i) => (
              // biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/useFocusableInteractive: focus stays in the textarea, suggestions are picked with the arrow keys
              <div
                role="option"
                aria-selected={i === active}
                key={s.id}
                onPointerMove={() => setActive(i)}
                onClick={() => void accept(s)}
                className={cn(
                  "flex h-8 items-center gap-2 rounded-sm px-2 text-sm",
                  i === active ? "bg-hover text-text-1" : "text-text-2",
                )}
              >
                {s.lead}
                <span className="truncate">{s.label}</span>
                {s.hint && <span className="ml-auto truncate text-xs text-text-3">{s.hint}</span>}
              </div>
            ))}
          </div>
        </FloatingPortal>
      )}
    </div>
  );
}

function Preview({ text, repoId }: { text: string; repoId: number }) {
  const { data, isFetching } = useMarkdown(text, repoId, true);
  if (!text.trim()) return <p className="px-3.5 py-3 text-sm text-text-3">Nothing to preview yet.</p>;
  return (
    <div className={cn("min-h-24 px-3.5 py-3 transition-opacity", isFetching && "opacity-60")}>
      <Markdown html={data ?? ""} />
    </div>
  );
}
