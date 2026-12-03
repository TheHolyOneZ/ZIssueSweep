import type { QueryToken } from "@/bindings";

export const KEYS = [
  "is",
  "type",
  "repo",
  "owner",
  "label",
  "assignee",
  "author",
  "involves",
  "no",
  "reason",
  "milestone",
  "review",
  "checks",
  "updated",
  "created",
  "closed",
  "comments",
  "reactions",
  "sort",
  "planned",
  "has",
] as const;

export type QueryKey = (typeof KEYS)[number];

const KEY_SET = new Set<string>(KEYS);

export const VALUE_HINTS: Partial<Record<QueryKey, string[]>> = {
  is: [
    "open",
    "closed",
    "merged",
    "all",
    "unread",
    "needs-reply",
    "mentioned",
    "snoozed",
    "draft",
    "ready",
    "issue",
    "pr",
  ],
  type: ["issue", "pr"],
  no: ["assignee", "label", "comments", "milestone", "review", "plan"],
  planned: ["today", "overdue", "week", "any", "none"],
  has: ["note"],
  reason: ["completed", "not-planned", "duplicate", "reopened"],
  review: ["requested", "approved", "changes", "required", "none"],
  checks: ["failing", "passing", "pending"],
  sort: ["updated", "created", "oldest", "closed", "stale", "comments", "reactions", "repo", "activity"],
  updated: ["<1d", "<7d", ">30d", ">90d"],
  created: ["<7d", "<30d", ">1y"],
  closed: ["<7d", "<30d"],
  comments: [">0", ">10", "<1"],
  reactions: [">0", ">5"],
};

export const KEY_HELP: Record<QueryKey, string> = {
  is: "State or triage flag",
  type: "Issues or pull requests",
  repo: "Repository name or owner/name",
  owner: "User or organization",
  label: "Has this label",
  assignee: "Assigned to someone, or @me",
  author: "Opened by someone, or @me",
  involves: "Author, assignee, commenter or mention",
  no: "Missing a field",
  reason: "Why it was closed",
  milestone: "In this milestone",
  review: "Pull request review status",
  checks: "Pull request checks",
  updated: "Last updated, like <7d",
  created: "Opened, like >30d",
  closed: "Closed, like <7d",
  comments: "Comment count, like >10",
  reactions: "Reaction count, like >5",
  sort: "Order of the list",
  planned: "Planned day, like today or 2026-12-24",
  has: "Has your private note",
};

const IS_VALUES = new Set([
  "open",
  "closed",
  "merged",
  "all",
  "any",
  "both",
  "unread",
  "needs-reply",
  "mentioned",
  "snoozed",
  "draft",
  "ready",
  "issue",
  "pr",
]);
const SORTS = new Set([
  "updated",
  "recent",
  "created",
  "newest",
  "oldest",
  "closed",
  "least-updated",
  "stale",
  "comments",
  "reactions",
  "repo",
  "activity",
]);
const RANGE_COUNT = new Set(["comments", "reactions"]);
const RANGE_TIME = new Set(["updated", "created", "closed"]);

interface Lexeme {
  key: string | null;
  value: string;
  negated: boolean;
  start: number;
  end: number;
}

const isSpace = (c: string | undefined) =>
  c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f" || c === "\v";
const isAlpha = (c: string | undefined) => !!c && /^[A-Za-z]$/.test(c);

function quoted(input: string, start: number): [string, number] {
  const close = input.indexOf('"', start + 1);
  if (close === -1) return [input.slice(start + 1), input.length];
  return [input.slice(start + 1, close), close + 1];
}

function qualifier(input: string, start: number): [Lexeme, number] | null {
  let i = start;
  const negated = input[i] === "-";
  if (negated) i++;
  const keyStart = i;
  while (i < input.length && isAlpha(input[i])) i++;
  if (i === keyStart || input[i] !== ":") return null;
  const key = input.slice(keyStart, i).toLowerCase();
  i++;
  let value: string;
  let end: number;
  if (input[i] === '"') {
    [value, end] = quoted(input, i);
  } else {
    let j = i;
    while (j < input.length && !isSpace(input[j])) j++;
    value = input.slice(i, j);
    end = j;
  }
  if (KEY_SET.has(key)) return [{ key, value, negated, start, end }, end];
  return [{ key: null, value: input.slice(start, end), negated: false, start, end }, end];
}

export function lex(input: string): Lexeme[] {
  const out: Lexeme[] = [];
  let i = 0;
  while (i < input.length) {
    if (isSpace(input[i])) {
      i++;
      continue;
    }
    const start = i;
    const q = qualifier(input, i);
    if (q) {
      out.push(q[0]);
      i = q[1];
      continue;
    }
    if (input[i] === '"') {
      const [value, next] = quoted(input, i);
      out.push({ key: null, value, negated: false, start, end: next });
      i = next;
      continue;
    }
    let j = i;
    while (j < input.length && !isSpace(input[j])) j++;
    out.push({ key: null, value: input.slice(i, j), negated: false, start, end: j });
    i = j;
  }
  return out;
}

export function isNumberRef(value: string): boolean {
  return /^#\d{1,9}$/.test(value);
}

export function looksLikeUnknownQualifier(value: string): boolean {
  const v = value.startsWith("-") ? value.slice(1) : value;
  const idx = v.indexOf(":");
  if (idx <= 0) return false;
  const key = v.slice(0, idx);
  const rest = v.slice(idx + 1);
  return !rest.startsWith("//") && /^[A-Za-z]+$/.test(key) && !KEY_SET.has(key.toLowerCase());
}

function rangeOk(key: string, v: string): boolean {
  const m = /^([<>])=?\s*(\d+)\s*([a-zA-Z]*)$/.exec(v.trim());
  if (!m) return false;
  const unit = (m[3] ?? "").toLowerCase();
  if (RANGE_COUNT.has(key)) return unit === "";
  return ["", "d", "w", "m", "y"].includes(unit);
}

export function validate(key: string, value: string): string | null {
  const values = value
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
  if (!values.length) return `${key}: needs a value`;
  for (const v of values) {
    const lower = v.toLowerCase();
    const bad = `${key}:${v} is not a known value`;
    switch (key) {
      case "is":
        if (!IS_VALUES.has(lower)) return bad;
        break;
      case "type":
        if (!["issue", "issues", "pr", "prs", "pull", "pulls"].includes(lower)) return bad;
        break;
      case "no":
        if (!["assignee", "label", "comment", "comments", "milestone", "review", "plan"].includes(lower))
          return bad;
        break;
      case "reason":
        if (!["completed", "not_planned", "duplicate", "reopened"].includes(lower.replaceAll("-", "_")))
          return bad;
        break;
      case "review":
        if (!["requested", "approved", "changes", "changes-requested", "required", "none"].includes(lower))
          return bad;
        break;
      case "checks":
        if (!["failing", "failure", "passing", "success", "pending"].includes(lower)) return bad;
        break;
      case "sort":
        if (!SORTS.has(lower)) return bad;
        break;
      case "planned":
        if (
          !["today", "overdue", "late", "week", "any", "yes", "none", "no"].includes(lower) &&
          !/^\d{4}-\d{2}-\d{2}$/.test(lower)
        )
          return `${key}:${v} should be today, overdue, week, any, none or a date like 2026-12-24`;
        break;
      case "has":
        if (lower !== "note") return bad;
        break;
      default:
        if ((RANGE_COUNT.has(key) || RANGE_TIME.has(key)) && !rangeOk(key, v)) {
          return `${key}:${v} should look like <7d or >30d`;
        }
    }
  }
  return null;
}

export function tokenize(input: string): QueryToken[] {
  return lex(input).map((l) => ({
    kind: l.key ? "qualifier" : isNumberRef(l.value) ? "number" : "text",
    negated: l.negated,
    key: l.key,
    value: l.value,
    start: l.start,
    end: l.end,
    valid: l.key ? validate(l.key, l.value) === null : !looksLikeUnknownQualifier(l.value),
  }));
}

export function hasToken(q: string, key: string, value: string, negated = false): boolean {
  return lex(q).some(
    (l) => l.key === key && l.negated === negated && l.value.toLowerCase() === value.toLowerCase(),
  );
}

export function toggleToken(q: string, token: string): string {
  const parts = lex(q);
  const target = lex(token)[0];
  if (!target) return q;
  const hit = parts.find(
    (p) =>
      p.key === target.key &&
      p.negated === target.negated &&
      p.value.toLowerCase() === target.value.toLowerCase(),
  );
  if (hit) return `${q.slice(0, hit.start)}${q.slice(hit.end)}`.replace(/\s{2,}/g, " ").trim();
  return `${q.trim()} ${token}`.trim();
}

export function quoteValue(value: string): string {
  return /[\s,"]/.test(value) ? `"${value.replaceAll('"', "")}"` : value;
}

export interface Cursor {
  key: string | null;
  partial: string;
  start: number;
  end: number;
  negated: boolean;
}

export function cursorToken(q: string, caret: number): Cursor {
  let start = caret;
  while (start > 0 && !isSpace(q[start - 1])) start--;
  let end = caret;
  while (end < q.length && !isSpace(q[end])) end++;
  const word = q.slice(start, caret);
  const negated = word.startsWith("-");
  const body = negated ? word.slice(1) : word;
  const idx = body.indexOf(":");
  if (idx > 0 && KEY_SET.has(body.slice(0, idx).toLowerCase())) {
    return {
      key: body.slice(0, idx).toLowerCase(),
      partial: body.slice(idx + 1).replace(/^"/, ""),
      start,
      end,
      negated,
    };
  }
  return { key: null, partial: body, start, end, negated };
}
