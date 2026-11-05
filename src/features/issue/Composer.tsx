import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { searchEmoji } from "@/lib/emoji";
import { modKey } from "@/lib/platform";
import { useMentionable, useSettings } from "@/lib/queries";
import { buildReplyPrefix, finalizeBody } from "@/lib/reply";
import { useDrafts, useUi } from "@/stores/ui";
import { Avatar, Spinner } from "@/ui/Bits";
import { Button, IconButton } from "@/ui/Button";
import { controlStyles, Segmented } from "@/ui/Controls";
import { Icon } from "@/ui/icons";
import s from "./Composer.module.css";
import { Markdown } from "./Markdown";

type Trigger = { kind: "mention" | "emoji"; query: string; start: number } | null;

function detectTrigger(text: string, caret: number): Trigger {
  const before = text.slice(0, caret);
  const mention = /(^|[\s(])@([A-Za-z0-9-]{0,39})$/.exec(before);
  if (mention)
    return {
      kind: "mention",
      query: mention[2] ?? "",
      start: caret - (mention[2]?.length ?? 0) - 1,
    };
  const emoji = /(^|\s):([a-z0-9_+-]{2,30})$/.exec(before);
  if (emoji)
    return { kind: "emoji", query: emoji[2] ?? "", start: caret - (emoji[2]?.length ?? 0) - 1 };
  return null;
}

function wrap(el: HTMLTextAreaElement, before: string, after = before, placeholder = "") {
  const { selectionStart: a, selectionEnd: b, value } = el;
  const selected = value.slice(a, b) || placeholder;
  const next = `${value.slice(0, a)}${before}${selected}${after}${value.slice(b)}`;
  return { next, start: a + before.length, end: a + before.length + selected.length };
}

function linePrefix(el: HTMLTextAreaElement, prefix: string) {
  const { selectionStart: a, selectionEnd: b, value } = el;
  const lineStart = value.lastIndexOf("\n", a - 1) + 1;
  const block = value.slice(lineStart, b);
  const replaced = block
    .split("\n")
    .map((l) => `${prefix}${l}`)
    .join("\n");
  return {
    next: `${value.slice(0, lineStart)}${replaced}${value.slice(b)}`,
    start: lineStart,
    end: lineStart + replaced.length,
  };
}

export function Composer({
  issueId,
  repoId,
  repoFullName,
  onSubmit,
  onCloseWith,
  busy,
  closed,
}: {
  issueId: string;
  repoId: string;
  repoFullName: string;
  onSubmit: (body: string) => Promise<unknown>;
  onCloseWith: (body: string) => void;
  busy: boolean;
  closed: boolean;
}) {
  const draftKey = `issue:${issueId}`;
  const draft = useDrafts((st) => st.drafts[draftKey] ?? "");
  const setDraft = useDrafts((st) => st.setDraft);
  const clearDraft = useDrafts((st) => st.clearDraft);
  const reply = useUi((st) => (st.reply?.issueId === issueId ? st.reply : null));
  const setReply = useUi((st) => st.setReply);
  const composerNonce = useUi((st) => st.composerNonce);
  const { data: settings } = useSettings();
  const [text, setText] = useState(draft);
  const [mode, setMode] = useState<"write" | "preview">("write");
  const [preview, setPreview] = useState<{ html: string; loading: boolean; error?: string }>({
    html: "",
    loading: false,
  });
  const [focus, setFocus] = useState(false);
  const [trigger, setTrigger] = useState<Trigger>(null);
  const [active, setActive] = useState(0);
  const area = useRef<HTMLTextAreaElement>(null);
  const lastReply = useRef<string | null>(null);
  const { data: mentionUsers } = useMentionable(
    repoId,
    trigger?.kind === "mention" ? trigger.query : "",
    trigger?.kind === "mention",
  );

  useEffect(() => setText(useDrafts.getState().drafts[draftKey] ?? ""), [draftKey]);
  useEffect(() => {
    const t = setTimeout(() => setDraft(draftKey, text), 300);
    return () => clearTimeout(t);
  }, [text, draftKey, setDraft]);

  useEffect(() => {
    if (!reply) return;
    const sig = `${reply.commentId}|${reply.quote}`;
    if (lastReply.current === sig) return;
    lastReply.current = sig;
    const prefix = buildReplyPrefix(reply);
    setText((t) => (t.trim() ? `${t.trimEnd()}\n\n${prefix}` : prefix));
    setMode("write");
  }, [reply]);

  useEffect(() => {
    if (composerNonce > 0) {
      setMode("write");
      requestAnimationFrame(() => {
        const el = area.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      });
    }
  }, [composerNonce]);

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(340, Math.max(64, el.scrollHeight))}px`;
  }, [text, mode]);

  useEffect(() => {
    if (mode !== "preview") return;
    if (!text.trim()) {
      setPreview({ html: "", loading: false });
      return;
    }
    let cancelled = false;
    setPreview((p) => ({ ...p, loading: true }));
    api
      .renderMarkdown(text, repoId)
      .then((html) => !cancelled && setPreview({ html, loading: false }))
      .catch((e) => !cancelled && setPreview({ html: "", loading: false, error: errorMessage(e) }));
    return () => {
      cancelled = true;
    };
  }, [mode, text, repoId]);

  const suggestions =
    trigger?.kind === "emoji"
      ? searchEmoji(trigger.query, 7).map((e) => ({
          key: e.code,
          insert: `${e.emoji} `,
          node: (
            <>
              <span className={s.sEmoji}>{e.emoji}</span>
              <span className={s.sCode}>:{e.code}:</span>
            </>
          ),
        }))
      : trigger?.kind === "mention"
        ? (mentionUsers ?? []).slice(0, 7).map((u) => ({
            key: u.login,
            insert: `@${u.login} `,
            node: (
              <>
                <Avatar login={u.login} url={u.avatarUrl} size={20} />
                <b>{u.login}</b>
                {u.name && <span className={s.sMuted}>{u.name}</span>}
              </>
            ),
          }))
        : [];

  const applyEdit = (edit: { next: string; start: number; end: number }) => {
    setText(edit.next);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(edit.start, edit.end);
    });
  };

  const pick = (i: number) => {
    const sugg = suggestions[i];
    const el = area.current;
    if (!sugg || !trigger || !el) return;
    const caret = el.selectionStart;
    const next = `${text.slice(0, trigger.start)}${sugg.insert}${text.slice(caret)}`;
    const pos = trigger.start + sugg.insert.length;
    setTrigger(null);
    applyEdit({ next, start: pos, end: pos });
  };

  const send = async (andClose = false) => {
    const body = finalizeBody(text, reply, settings?.replyMarkers ?? true);
    if (!body.trim()) {
      if (andClose) onCloseWith("");
      return;
    }
    setText("");
    clearDraft(draftKey);
    setReply(null);
    lastReply.current = null;
    if (andClose) onCloseWith(body);
    else {
      try {
        await onSubmit(body);
      } catch {
        setText(text);
      }
    }
  };

  const tool =
    (fn: (el: HTMLTextAreaElement) => { next: string; start: number; end: number }) => () => {
      const el = area.current;
      if (el) applyEdit(fn(el));
    };

  return (
    <div className={s.composer} data-focus={focus}>
      <AnimatePresence>
        {reply && (
          <motion.div
            className={s.reply}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
          >
            <Icon name="corner" size={14} />
            <span>
              Replying to <b>@{reply.author ?? "comment"}</b> — “
              {reply.quote.replace(/\s+/g, " ").slice(0, 90)}”
            </span>
            <IconButton
              small
              icon="x"
              label="Cancel reply"
              onClick={() => {
                setReply(null);
                lastReply.current = null;
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>
      <div className={s.toolbar}>
        <Segmented
          size="sm"
          value={mode}
          onChange={setMode}
          options={[
            { value: "write", label: "Write", icon: "edit" },
            { value: "preview", label: "Preview", icon: "eye" },
          ]}
        />
        <span className={s.spacer} />
        {mode === "write" && (
          <>
            <IconButton
              small
              icon="bold"
              label="Bold"
              kbd={`${modKey()}+B`}
              onClick={tool((el) => wrap(el, "**", "**", "bold"))}
            />
            <IconButton
              small
              icon="italic"
              label="Italic"
              kbd={`${modKey()}+I`}
              onClick={tool((el) => wrap(el, "_", "_", "italic"))}
            />
            <IconButton
              small
              icon="code"
              label="Code"
              kbd={`${modKey()}+E`}
              onClick={tool((el) =>
                el.value.slice(el.selectionStart, el.selectionEnd).includes("\n")
                  ? wrap(el, "```\n", "\n```")
                  : wrap(el, "`", "`", "code"),
              )}
            />
            <IconButton
              small
              icon="link"
              label="Link"
              kbd={`${modKey()}+L`}
              onClick={tool((el) => wrap(el, "[", "](https://)", "text"))}
            />
            <IconButton
              small
              icon="quote"
              label="Quote"
              onClick={tool((el) => linePrefix(el, "> "))}
            />
            <IconButton
              small
              icon="list"
              label="List"
              onClick={tool((el) => linePrefix(el, "- "))}
            />
            <IconButton
              small
              icon="taskList"
              label="Task list"
              onClick={tool((el) => linePrefix(el, "- [ ] "))}
            />
            <IconButton
              small
              icon="at"
              label="Mention"
              onClick={tool((el) => wrap(el, "@", "", ""))}
            />
          </>
        )}
      </div>
      {mode === "write" ? (
        <div className={s.area}>
          <textarea
            ref={area}
            className={controlStyles.textarea}
            value={text}
            placeholder={
              closed
                ? "Leave a comment on this closed issue…"
                : "Write a reply… Markdown, @mentions and :emoji: work here"
            }
            onFocus={() => setFocus(true)}
            onBlur={() => {
              setFocus(false);
              setTimeout(() => setTrigger(null), 120);
            }}
            onChange={(e) => {
              setText(e.target.value);
              setTrigger(detectTrigger(e.target.value, e.target.selectionStart));
              setActive(0);
            }}
            onKeyDown={(e) => {
              const mod = e.ctrlKey || e.metaKey;
              if (suggestions.length && trigger) {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive(
                    (a) =>
                      (a + (e.key === "ArrowDown" ? 1 : suggestions.length - 1)) %
                      suggestions.length,
                  );
                  return;
                }
                if (e.key === "Enter" || e.key === "Tab") {
                  e.preventDefault();
                  pick(active);
                  return;
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  setTrigger(null);
                  return;
                }
              }
              if (mod && e.key === "Enter") {
                e.preventDefault();
                send(e.shiftKey);
              }
              if (mod && e.key.toLowerCase() === "b") {
                e.preventDefault();
                tool((el) => wrap(el, "**", "**", "bold"))();
              }
              if (mod && e.key.toLowerCase() === "i") {
                e.preventDefault();
                tool((el) => wrap(el, "_", "_", "italic"))();
              }
              if (mod && e.key.toLowerCase() === "e") {
                e.preventDefault();
                tool((el) => wrap(el, "`", "`", "code"))();
              }
              if (mod && e.key.toLowerCase() === "l") {
                e.preventDefault();
                tool((el) => wrap(el, "[", "](https://)", "text"))();
              }
              if (e.key === "Escape") {
                e.currentTarget.blur();
              }
            }}
          />
        </div>
      ) : (
        <div className={s.preview}>
          {preview.loading ? (
            <Spinner />
          ) : preview.error ? (
            <span style={{ color: "var(--danger)" }}>{preview.error}</span>
          ) : (
            <Markdown html={preview.html} emptyText="Nothing to preview." />
          )}
        </div>
      )}
      <AnimatePresence>
        {focus && trigger && suggestions.length > 0 && (
          <motion.div
            className={s.suggest}
            initial={{ opacity: 0, y: 6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ type: "spring", stiffness: 600, damping: 34 }}
          >
            {suggestions.map((sugg, i) => (
              <button
                type="button"
                key={sugg.key}
                className={s.sOption}
                data-active={i === active}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(i);
                }}
              >
                {i === active && (
                  <motion.span
                    layoutId="composer-hl"
                    className={s.sHl}
                    transition={{ type: "spring", stiffness: 700, damping: 45 }}
                  />
                )}
                {sugg.node}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
      <div className={s.foot}>
        <span className={s.hint}>
          <Icon name="globe" size={13} />
          Posts to <span className="mono">{repoFullName}</span> as you
        </span>
        {!closed && (
          <Button
            size="sm"
            variant="ghost"
            icon="issueDone"
            onClick={() => send(true)}
            title={`${modKey()}+Shift+Enter`}
          >
            {text.trim() ? "Comment & close" : "Close issue"}
          </Button>
        )}
        <Button
          size="sm"
          variant="primary"
          icon="arrowUp"
          busy={busy}
          disabled={!text.trim()}
          onClick={() => send(false)}
          kbd={`${modKey()}+↵`}
        >
          Comment
        </Button>
      </div>
    </div>
  );
}
