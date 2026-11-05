import type { IssueFilter } from "@/bindings/IssueFilter";
import type { SortKey } from "@/bindings/SortKey";

export type QueryKey = "repo" | "owner" | "label" | "assignee" | "author" | "is" | "no" | "sort";

export interface Token {
  key: QueryKey | null;
  value: string;
  negated: boolean;
  raw: string;
  start: number;
  end: number;
}

export const QUERY_KEYS: { key: QueryKey; hint: string; values?: string[] }[] = [
  { key: "repo", hint: "owner/name or name" },
  { key: "owner", hint: "user or organization" },
  { key: "label", hint: "label name, prefix with - to exclude" },
  { key: "assignee", hint: "login or @me, prefix with - to exclude" },
  { key: "author", hint: "login or @me, prefix with - to exclude" },
  {
    key: "is",
    hint: "state, unread or needs-reply",
    values: ["open", "closed", "unread", "needs-reply"],
  },
  { key: "no", hint: "missing field", values: ["assignee", "label", "comment"] },
  {
    key: "sort",
    hint: "ordering",
    values: ["updated", "created", "oldest", "comments", "reactions", "repo"],
  },
];

const KEYS = new Set<string>(QUERY_KEYS.map((k) => k.key));
const SORTS = new Set<string>(["updated", "created", "oldest", "comments", "reactions", "repo"]);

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

export function parseQuery(input: string): {
  filter: Partial<IssueFilter>;
  tokens: Token[];
  text: string;
} {
  const tokens = tokenize(input);
  const filter: Partial<IssueFilter> = {};
  const text: string[] = [];
  const push = (
    field:
      | "repos"
      | "owners"
      | "labels"
      | "excludeLabels"
      | "assignees"
      | "excludeAssignees"
      | "authors"
      | "excludeAuthors",
    values: string[],
  ) => {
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
        push("repos", values);
        break;
      case "owner":
        push("owners", values);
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
      case "is":
        for (const v of values.map((x) => x.toLowerCase())) {
          if (v === "open" || v === "closed") filter.state = v;
          if (v === "unread") filter.unreadOnly = true;
          if (v === "needs-reply") filter.needsReply = true;
        }
        break;
      case "no":
        for (const v of values.map((x) => x.toLowerCase())) {
          if (v === "assignee") filter.noAssignee = true;
          if (v === "label") filter.noLabel = true;
          if (v === "comment" || v === "comments") filter.noComments = true;
        }
        break;
      case "sort": {
        const v = values[0]?.toLowerCase() ?? "";
        if (SORTS.has(v)) filter.sort = v as SortKey;
        break;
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
    owners: [],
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
    text: null,
    sort: "updated",
    includeMuted: false,
  };
}

export function buildFilter(base: Partial<IssueFilter>, query: string): IssueFilter {
  const parsed = parseQuery(query).filter;
  const merged = { ...emptyFilter(), ...base };
  return {
    ...merged,
    ...parsed,
    repos: [...merged.repos, ...(parsed.repos ?? [])],
    owners: [...merged.owners, ...(parsed.owners ?? [])],
    labels: [...merged.labels, ...(parsed.labels ?? [])],
    excludeLabels: [...merged.excludeLabels, ...(parsed.excludeLabels ?? [])],
    assignees: [...merged.assignees, ...(parsed.assignees ?? [])],
    excludeAssignees: [...merged.excludeAssignees, ...(parsed.excludeAssignees ?? [])],
    authors: [...merged.authors, ...(parsed.authors ?? [])],
    excludeAuthors: [...merged.excludeAuthors, ...(parsed.excludeAuthors ?? [])],
  };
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
  if (SINGLE.has(key) || (key === "is" && (value === "open" || value === "closed"))) {
    base = tokens
      .filter((t) => {
        if (t.key !== key) return true;
        if (key === "is") return !["open", "closed"].includes(t.value.toLowerCase());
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
