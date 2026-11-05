import type { IssueFilter } from "@/bindings/IssueFilter";
import type { Lens } from "@/bindings/Lens";
import type { RangeField } from "@/bindings/RangeField";
import type { RangeFilter } from "@/bindings/RangeFilter";
import type { SortKey } from "@/bindings/SortKey";

export type QueryKey =
  | "repo"
  | "owner"
  | "label"
  | "assignee"
  | "author"
  | "is"
  | "no"
  | "sort"
  | "reason"
  | "milestone"
  | "updated"
  | "created"
  | "closed"
  | "comments"
  | "reactions";

export type IssueState = "open" | "closed" | "all";

export interface Token {
  key: QueryKey | null;
  value: string;
  negated: boolean;
  raw: string;
  start: number;
  end: number;
}

export const QUERY_KEYS: { key: QueryKey; hint: string; values?: string[] }[] = [
  {
    key: "is",
    hint: "open, closed, all, unread, needs-reply",
    values: ["open", "closed", "all", "unread", "needs-reply"],
  },
  { key: "repo", hint: "owner/name or name, - to exclude" },
  { key: "owner", hint: "user or organization, - to exclude" },
  { key: "label", hint: "label name, - to exclude" },
  { key: "assignee", hint: "login or @me, - to exclude" },
  { key: "author", hint: "login or @me, - to exclude" },
  { key: "no", hint: "missing field", values: ["assignee", "label", "comment", "milestone"] },
  { key: "reason", hint: "why it was closed", values: ["completed", "not-planned", "duplicate"] },
  { key: "milestone", hint: "milestone title" },
  {
    key: "updated",
    hint: "<7d recent, >30d older",
    values: ["<1d", "<7d", "<30d", ">30d", ">90d", ">1y"],
  },
  {
    key: "created",
    hint: "<7d recent, >30d older",
    values: ["<1d", "<7d", "<30d", ">30d", ">90d", ">1y"],
  },
  { key: "closed", hint: "<7d recently closed", values: ["<1d", "<7d", "<30d", ">30d", ">1y"] },
  { key: "comments", hint: "number of comments", values: [">0", ">5", ">20", "<1"] },
  { key: "reactions", hint: "number of reactions", values: [">0", ">2", ">10"] },
  {
    key: "sort",
    hint: "ordering",
    values: [
      "updated",
      "created",
      "oldest",
      "closed",
      "least-updated",
      "comments",
      "reactions",
      "repo",
    ],
  },
];

const KEYS = new Set<string>(QUERY_KEYS.map((k) => k.key));

const SORT_MAP: Record<string, SortKey> = {
  updated: "updated",
  created: "created",
  newest: "created",
  oldest: "oldest",
  closed: "closed",
  "least-updated": "leastUpdated",
  stale: "leastUpdated",
  comments: "comments",
  reactions: "reactions",
  repo: "repo",
};

const STATE_ALIASES: Record<string, IssueState> = {
  open: "open",
  closed: "closed",
  all: "all",
  any: "all",
  "open-closed": "all",
  open_closed: "all",
  both: "all",
};

export const LENS_DEFAULT_STATE: Record<Lens, IssueState> = {
  inbox: "all",
  assigned: "open",
  mentioned: "open",
  needsReply: "open",
  created: "open",
  stale: "open",
  snoozed: "all",
  open: "open",
  closed: "closed",
  all: "all",
};

const RANGE_FIELDS: Partial<Record<QueryKey, RangeField>> = {
  updated: "updated",
  created: "created",
  closed: "closed",
  comments: "comments",
  reactions: "reactions",
};

const UNIT_DAYS: Record<string, number> = { "": 1, d: 1, w: 7, m: 30, y: 365 };

export function parseRange(key: QueryKey, value: string): RangeFilter | null {
  const field = RANGE_FIELDS[key];
  if (!field) return null;
  const match = /^([<>])=?\s*(\d+)\s*([dwmy]?)$/i.exec(value.trim());
  if (!match) return null;
  const [, op, amount, unit] = match;
  const isCount = field === "comments" || field === "reactions";
  const n = Number(amount) * (isCount ? 1 : (UNIT_DAYS[(unit ?? "").toLowerCase()] ?? 1));
  return { field, op: op === "<" ? "lt" : "gt", value: n };
}

export function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  const pattern = /(-?)([a-z]+):("([^"]*)"?|[^\s]*)|"([^"]*)"?|(\S+)/gi;
  for (const match of input.matchAll(pattern)) {
    const start = match.index ?? 0;
    const raw = match[0];
    const end = start + raw.length;
    const [, neg, key, valuePart, quotedValue, quotedText, word] = match;
    if (key !== undefined && KEYS.has(key.toLowerCase())) {
      tokens.push({
        key: key.toLowerCase() as QueryKey,
        value: quotedValue ?? valuePart ?? "",
        negated: neg === "-",
        raw,
        start,
        end,
      });
    } else {
      tokens.push({ key: null, value: quotedText ?? word ?? raw, negated: false, raw, start, end });
    }
  }
  return tokens;
}

function splitValues(value: string): string[] {
  return value
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
}

type ListField =
  | "repos"
  | "excludeRepos"
  | "owners"
  | "excludeOwners"
  | "labels"
  | "excludeLabels"
  | "assignees"
  | "excludeAssignees"
  | "authors"
  | "excludeAuthors"
  | "reasons"
  | "milestones";

const LIST_FIELDS: ListField[] = [
  "repos",
  "excludeRepos",
  "owners",
  "excludeOwners",
  "labels",
  "excludeLabels",
  "assignees",
  "excludeAssignees",
  "authors",
  "excludeAuthors",
  "reasons",
  "milestones",
];

export function parseQuery(input: string): {
  filter: Partial<IssueFilter>;
  tokens: Token[];
  text: string;
} {
  const tokens = tokenize(input);
  const filter: Partial<IssueFilter> = {};
  const text: string[] = [];
  const push = (field: ListField, values: string[]) => {
    filter[field] = [...(filter[field] ?? []), ...values];
  };
  for (const token of tokens) {
    if (!token.key) {
      text.push(token.value);
      continue;
    }
    const values = splitValues(token.value);
    if (values.length === 0) continue;
    switch (token.key) {
      case "repo":
        push(token.negated ? "excludeRepos" : "repos", values);
        break;
      case "owner":
        push(token.negated ? "excludeOwners" : "owners", values);
        break;
      case "label":
        push(token.negated ? "excludeLabels" : "labels", values);
        break;
      case "assignee":
        push(token.negated ? "excludeAssignees" : "assignees", values);
        break;
      case "author":
        push(token.negated ? "excludeAuthors" : "authors", values);
        break;
      case "reason":
        push("reasons", values);
        break;
      case "milestone":
        push("milestones", values);
        break;
      case "is":
        for (const v of values.map((x) => x.toLowerCase())) {
          const state = STATE_ALIASES[v];
          if (state) filter.state = state;
          if (v === "unread") filter.unreadOnly = true;
          if (v === "needs-reply") filter.needsReply = true;
        }
        break;
      case "no":
        for (const v of values.map((x) => x.toLowerCase())) {
          if (v === "assignee") filter.noAssignee = true;
          if (v === "label") filter.noLabel = true;
          if (v === "comment" || v === "comments") filter.noComments = true;
          if (v === "milestone") filter.noMilestone = true;
        }
        break;
      case "sort": {
        const v = SORT_MAP[values[0]?.toLowerCase() ?? ""];
        if (v) filter.sort = v;
        break;
      }
      default: {
        for (const v of values) {
          const range = parseRange(token.key, v);
          if (range) filter.ranges = [...(filter.ranges ?? []), range];
        }
      }
    }
  }
  const joined = text.join(" ").trim();
  if (joined) filter.text = joined;
  return { filter, tokens, text: joined };
}

export function emptyFilter(): IssueFilter {
  return {
    lens: "inbox",
    repos: [],
    excludeRepos: [],
    owners: [],
    excludeOwners: [],
    labels: [],
    excludeLabels: [],
    assignees: [],
    excludeAssignees: [],
    authors: [],
    excludeAuthors: [],
    state: null,
    unreadOnly: false,
    needsReply: false,
    noAssignee: false,
    noLabel: false,
    noComments: false,
    reasons: [],
    milestones: [],
    noMilestone: false,
    ranges: [],
    text: null,
    sort: "updated",
    includeMuted: false,
  };
}

export function buildFilter(base: Partial<IssueFilter>, query: string): IssueFilter {
  const parsed = parseQuery(query).filter;
  const merged = { ...emptyFilter(), ...base };
  const out: IssueFilter = {
    ...merged,
    ...parsed,
    ranges: [...merged.ranges, ...(parsed.ranges ?? [])],
  };
  for (const field of LIST_FIELDS) out[field] = [...merged[field], ...(parsed[field] ?? [])];
  return out;
}

export function queryState(query: string): IssueState | null {
  let state: IssueState | null = null;
  for (const t of tokenize(query)) {
    if (t.key !== "is" || t.negated) continue;
    for (const v of splitValues(t.value)) {
      const s = STATE_ALIASES[v.toLowerCase()];
      if (s) state = s;
    }
  }
  return state;
}

export function effectiveState(lens: Lens, query: string): IssueState {
  return queryState(query) ?? LENS_DEFAULT_STATE[lens];
}

export function withState(query: string, lens: Lens, state: IssueState): string {
  const cleaned = tokenize(query)
    .filter(
      (t) =>
        !(
          t.key === "is" &&
          !t.negated &&
          splitValues(t.value).every((v) => STATE_ALIASES[v.toLowerCase()])
        ),
    )
    .map((t) => t.raw)
    .join(" ")
    .trim();
  return state === LENS_DEFAULT_STATE[lens] ? cleaned : `${cleaned} is:${state}`.trim();
}

export function quoteValue(value: string): string {
  return /[\s,"]/.test(value) ? `"${value.replace(/"/g, "")}"` : value;
}

export function formatToken(key: QueryKey, value: string, negated = false): string {
  return `${negated ? "-" : ""}${key}:${quoteValue(value)}`;
}

const SINGLE: Set<QueryKey> = new Set(["sort"]);

export function withToken(query: string, key: QueryKey, value: string, negated = false): string {
  const tokens = tokenize(query);
  const exists = tokens.some(
    (t) =>
      t.key === key &&
      t.negated === negated &&
      splitValues(t.value).some((v) => v.toLowerCase() === value.toLowerCase()),
  );
  if (exists) return query;
  let base = query;
  if (SINGLE.has(key) || (key === "is" && STATE_ALIASES[value.toLowerCase()])) {
    base = tokens
      .filter((t) => {
        if (t.key !== key) return true;
        if (key === "is") return !STATE_ALIASES[t.value.toLowerCase()];
        return false;
      })
      .map((t) => t.raw)
      .join(" ");
  }
  return `${base.trim()} ${formatToken(key, value, negated)}`.trim();
}

export function withoutToken(query: string, token: Pick<Token, "start" | "end">): string {
  return `${query.slice(0, token.start)}${query.slice(token.end)}`.replace(/\s{2,}/g, " ").trim();
}

export function hasToken(query: string, key: QueryKey, value: string): boolean {
  return tokenize(query).some(
    (t) =>
      t.key === key && splitValues(t.value).some((v) => v.toLowerCase() === value.toLowerCase()),
  );
}

export function activeFragment(
  query: string,
  caret: number,
): { key: QueryKey | null; partial: string; start: number; negated: boolean } | null {
  const before = query.slice(0, caret);
  const match = /(-?)(?:([a-z]+):)?("?[^\s"]*)$/i.exec(before);
  if (!match) return null;
  const [whole, neg, key, partial] = match;
  const start = caret - whole.length;
  if (key && KEYS.has(key.toLowerCase())) {
    return {
      key: key.toLowerCase() as QueryKey,
      partial: (partial ?? "").replace(/^"/, ""),
      start,
      negated: neg === "-",
    };
  }
  return { key: null, partial: `${neg}${partial ?? ""}`, start, negated: false };
}

export function toggleToken(query: string, key: QueryKey, value: string, negated = false): string {
  const match = tokenize(query).find(
    (t) => t.key === key && t.negated === negated && t.value.toLowerCase() === value.toLowerCase(),
  );
  if (match) return withoutToken(query, match);
  const opposite = tokenize(query).find(
    (t) => t.key === key && t.negated !== negated && t.value.toLowerCase() === value.toLowerCase(),
  );
  const base = opposite ? withoutToken(query, opposite) : query;
  return withToken(base, key, value, negated);
}

export function tokenActive(query: string, key: QueryKey, value: string, negated = false): boolean {
  return tokenize(query).some(
    (t) => t.key === key && t.negated === negated && t.value.toLowerCase() === value.toLowerCase(),
  );
}
