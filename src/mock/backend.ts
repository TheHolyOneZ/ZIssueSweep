import {
  type Action,
  type ActivityEntry,
  type Board,
  type BoardColumn,
  type ChangeKind,
  type Comment,
  type Counts,
  events,
  type Facet,
  type IssueTemplates,
  type ItemDetail,
  type ItemSummary,
  type Lens,
  type MockCommandHandlers,
  mockCommands,
  type PlanEntry,
  type PlanInfo,
  type QueryCtx,
  type Queue,
  type QueueGroup,
  type ReactionGroup,
  type Recipe,
  type Repo,
  type RepoHit,
  type Rule,
  type SavedView,
  type Settings,
  type Snippet,
  type SyncState,
  type TimelineEvent,
} from "@/bindings";
import { addDays, dayAt, isDay, today as todayDay, weekday } from "@/lib/day";
import { renderMarkdown } from "@/lib/markdown";
import { lex, tokenize } from "@/lib/query";
import {
  accessOf,
  actor,
  avatar,
  buildWorld,
  fixture,
  GHE,
  INV,
  ME,
  ME_GHE,
  PEOPLE,
  rng,
  type SeedItem,
} from "./seed";

const now = () => Date.now();
const world = buildWorld();
const defaultAccounts = structuredClone(world.accounts);
if (
  typeof location !== "undefined" &&
  (new URLSearchParams(location.search).has("fresh") || sessionStorage.getItem("zis-mock-fresh"))
)
  world.accounts = [];

if (new URLSearchParams(location.search).has("signedout"))
  for (const a of world.accounts) {
    a.signedOut = true;
    a.lastError = "GitHub rejected the token. Sign in again to keep sweeping.";
  }

function ensureAccount() {
  sessionStorage.removeItem("zis-mock-fresh");
  if (!world.accounts.length) world.accounts.push(structuredClone(defaultAccounts[0]!));
  Object.assign(world.accounts[0]!, { signedOut: false, lastError: null });
  void events.domainsChangedEvent.emit({ domains: ["accounts"] });
  return structuredClone(world.accounts[0]!);
}
const byId = new Map(world.items.map((i) => [i.s.id, i]));
const details = new Map<number, ItemDetail>();
const undoJournal = new Map<
  string,
  { until: number; items: SeedItem[]; detail: [number, ItemDetail | undefined][] }
>();
const activityLog: ActivityEntry[] = [];
let tokenSeq = 0;
let uploadSeq = 0;
let seq = 1;

const settings: Required<Settings> = {
  sweepIntervalMin: 5,
  fullSweepHours: 12,
  importWindowDays: 14,
  staleDays: 30,
  closedHistory: "days365",
  includeContributed: true,
  outsideOnlyMine: true,
  trackParticipating: true,
  includeForks: false,
  includeArchived: false,
  syncPulls: true,
  notifyNewItems: true,
  notifyComments: true,
  notifyReviews: true,
  notifyMentionsOnly: false,
  theme: "night",
  signal: "sodium",
  density: "cozy",
  motion: "full",
  focusStyle: "outline",
  uiScale: 100,
  repoOwner: true,
  sounds: "actions",
  soundPack: "sonar",
  soundVolume: 45,
  bootAnimation: true,
  corners: "round",
  closeToTray: true,
  autostart: false,
  globalShortcut: "CommandOrControl+Shift+I",
  replyMarkers: true,
  undoSeconds: 6,
  countEditsAsUnread: false,
  keybindings: [],
  planDailyLimit: 4,
  planWorkdays: [1, 2, 3, 4, 5],
  planMorningSummary: true,
  planMorningAt: 540,
};

const notes = new Map<number, string>();

function setPlan(i: SeedItem, patch: Partial<PlanInfo>) {
  const cur: PlanInfo = i.s.plan ?? { day: null, hide: false, rank: null, remindAt: null, hasNote: false };
  const next: PlanInfo = { ...cur, ...patch, hasNote: !!notes.get(i.s.id) };
  const empty = next.day == null && next.rank == null && next.remindAt == null && !next.hasNote;
  const wasHidden = cur.hide;
  next.hide = next.hide && next.day != null;
  i.s.plan = empty ? null : next;
  if (next.hide && next.day) i.s.snoozedUntil = dayAt(next.day, 0);
  else if (wasHidden && !next.hide) i.s.snoozedUntil = null;
}

{
  const open = world.items.filter((i) => i.s.state === "open" && i.s.kind === "issue" && i.host !== GHE);
  const t = todayDay();
  const spots: [number, string, boolean][] = [
    [0, addDays(t, -2), false],
    [1, t, false],
    [2, t, false],
    [3, t, false],
    [4, addDays(t, 1), false],
    [5, addDays(t, 1), false],
    [6, addDays(t, 2), false],
    [7, addDays(t, 3), false],
    [8, addDays(t, 8), true],
  ];
  for (const [n, day, hide] of spots) {
    const i = open[n * 5];
    if (i) setPlan(i, { day, hide });
  }
  const noted = open[5];
  if (noted) {
    notes.set(noted.s.id, "Repro needs the **staging** config. Ask mira-chen for the flag name.");
    setPlan(noted, {});
  }
}

const DEFAULT_RECIPES: Recipe[] = [
  {
    id: 1,
    name: "Biggest repo first",
    group: "repo",
    groupOrder: ["pinnedFirst", "mostOpen", "oldestIssue"],
    itemOrder: ["manual", "priority", "oldest"],
    scope: "issues",
    who: "anyone",
    q: "",
  },
  {
    id: 2,
    name: "Oldest repo first",
    group: "repo",
    groupOrder: ["oldestIssue"],
    itemOrder: ["manual", "oldest"],
    scope: "issues",
    who: "anyone",
    q: "",
  },
  {
    id: 3,
    name: "Longest waiting",
    group: "none",
    groupOrder: [],
    itemOrder: ["manual", "oldest"],
    scope: "issues",
    who: "anyone",
    q: "",
  },
  {
    id: 4,
    name: "Most wanted",
    group: "none",
    groupOrder: [],
    itemOrder: ["manual", "priority", "mostReactions", "mostComments"],
    scope: "issues",
    who: "anyone",
    q: "",
  },
];
let recipes: Recipe[] = structuredClone(DEFAULT_RECIPES);

function labelPriority(labels: { name: string }[]): number {
  let best = 5;
  for (const l of labels) {
    const n = l.name
      .toLowerCase()
      .replace(/^priority/, "")
      .replace(/^[:/\- ]+/, "")
      .trim();
    const p = ["p0", "critical", "urgent", "blocker", "highest", "sev0", "sev1"].includes(n)
      ? 0
      : ["p1", "high", "important", "sev2"].includes(n)
        ? 1
        : ["p2", "medium", "normal", "sev3"].includes(n)
          ? 2
          : ["p3", "low", "minor"].includes(n)
            ? 3
            : ["p4", "lowest", "trivial"].includes(n)
              ? 4
              : 5;
    best = Math.min(best, p);
  }
  return best;
}

function orderQueue(recipe: Recipe, items: ItemSummary[]): Queue {
  const cmpItems = (a: ItemSummary, b: ItemSummary) => {
    for (const rule of recipe.itemOrder) {
      let o = 0;
      switch (rule) {
        case "manual": {
          const ra = a.plan?.rank ?? null;
          const rb = b.plan?.rank ?? null;
          o = ra != null && rb != null ? ra - rb : ra != null ? -1 : rb != null ? 1 : 0;
          break;
        }
        case "planned": {
          const da = a.plan?.day ?? null;
          const db = b.plan?.day ?? null;
          o = da && db ? da.localeCompare(db) : da ? -1 : db ? 1 : 0;
          break;
        }
        case "priority":
          o = labelPriority(a.labels) - labelPriority(b.labels);
          break;
        case "oldest":
          o = a.createdAt - b.createdAt;
          break;
        case "newest":
          o = b.createdAt - a.createdAt;
          break;
        case "mostReactions":
          o = b.reactionCount - a.reactionCount;
          break;
        case "mostComments":
          o = b.commentCount - a.commentCount;
          break;
        case "recentActivity":
          o = b.lastActivityAt - a.lastActivityAt;
          break;
        case "leastActivity":
          o = a.lastActivityAt - b.lastActivityAt;
          break;
      }
      if (o) return o;
    }
    return a.createdAt - b.createdAt || a.id - b.id;
  };
  const groups = new Map<string, QueueGroup & { pinned: boolean; recent: number }>();
  for (const s of items) {
    const owner = s.repoFullName.split("/")[0] ?? "";
    const [key, title, repoId, hue] =
      recipe.group === "repo"
        ? [`repo:${s.repoId}`, s.repoFullName, s.repoId, s.repoHue]
        : recipe.group === "owner"
          ? [`owner:${owner.toLowerCase()}`, owner, null, null]
          : recipe.group === "milestone"
            ? [
                `milestone:${s.milestone?.title.toLowerCase() ?? ""}`,
                s.milestone?.title ?? "No milestone",
                null,
                null,
              ]
            : recipe.group === "assignee"
              ? [
                  `assignee:${s.assignees[0]?.login.toLowerCase() ?? ""}`,
                  s.assignees[0]?.login ?? "Unassigned",
                  null,
                  null,
                ]
              : ["all", "Everything", null, null];
    let g = groups.get(key);
    if (!g) {
      const repo = repoId != null ? world.repos.find((r) => r.id === repoId) : undefined;
      g = {
        key,
        title,
        repoId,
        hue,
        count: 0,
        oldestAt: null,
        planned: 0,
        items: [],
        pinned: !!repo?.pinned,
        recent: 0,
      };
      groups.set(key, g);
    }
    g.items.push(s);
    g.count++;
    g.oldestAt = g.oldestAt == null ? s.createdAt : Math.min(g.oldestAt, s.createdAt);
    g.recent = Math.max(g.recent, s.lastActivityAt);
    if (s.plan?.day) g.planned++;
  }
  const list = [...groups.values()];
  for (const g of list) g.items.sort(cmpItems);
  list.sort((a, b) => {
    for (const rule of recipe.groupOrder) {
      const o =
        rule === "mostOpen"
          ? b.count - a.count
          : rule === "fewestOpen"
            ? a.count - b.count
            : rule === "oldestIssue"
              ? (a.oldestAt ?? 0) - (b.oldestAt ?? 0)
              : rule === "recentActivity"
                ? b.recent - a.recent
                : rule === "pinnedFirst"
                  ? Number(b.pinned) - Number(a.pinned)
                  : rule === "mostPlanned"
                    ? b.planned - a.planned
                    : a.title.localeCompare(b.title);
      if (o) return o;
    }
    return a.title.localeCompare(b.title);
  });
  return {
    total: items.length,
    groups: list.map(({ pinned: _p, recent: _r, ...g }) => g),
  };
}

function queueItems(recipe: Recipe): ItemSummary[] {
  const who = (i: SeedItem) =>
    recipe.who === "anyone"
      ? true
      : recipe.who === "me"
        ? (i.involves & INV.ASSIGNED) !== 0
        : recipe.who === "unassigned"
          ? !i.s.assignees.length
          : (i.involves & INV.ASSIGNED) !== 0 || !i.s.assignees.length;
  return query({ scope: recipe.scope, lens: "open", q: recipe.q })
    .filter((i) => !isSnoozed(i) && who(i))
    .map((i) => structuredClone(i.s));
}

let views: SavedView[] = [
  {
    id: "v1",
    name: "Bugs on my repos",
    query: "label:bug is:open",
    icon: "label",
    scope: "issues",
    position: 0,
  },
  {
    id: "v2",
    name: "Router work",
    query: "repo:welcome-router,trivia-router",
    icon: "views",
    scope: "all",
    position: 1,
  },
  {
    id: "v3",
    name: "Quiet for a month",
    query: "updated:>30d is:open",
    icon: "stale",
    scope: "issues",
    position: 2,
  },
];

let boards: Board[] = [
  {
    id: "b1",
    name: "Triage",
    scope: "issues",
    query: "is:open",
    group: { by: "labels", names: ["needs triage", "bug", "enhancement", "p1"] },
    position: 0,
  },
  { id: "b2", name: "By owner", scope: "all", query: "is:open", group: { by: "assignee" }, position: 1 },
  { id: "b3", name: "Release", scope: "issues", query: "", group: { by: "milestone" }, position: 2 },
];

let snippets: Snippet[] = [
  {
    id: "s1",
    name: "Need a repro",
    body: "Thanks for the report, {{author}}. Could you share the smallest config that reproduces this, plus the version you're on? That lets us check it against main.",
    shortcut: "repro",
    position: 0,
    updatedAt: now(),
  },
  {
    id: "s2",
    name: "Fixed in main",
    body: "This is fixed on main and ships in the next release. Thanks for the patience!",
    shortcut: "fixed",
    position: 1,
    updatedAt: now(),
  },
  {
    id: "s3",
    name: "Duplicate",
    body: "Closing as a duplicate so the discussion stays in one place. Please add your details to the original issue.",
    shortcut: "dupe",
    position: 2,
    updatedAt: now(),
  },
];

let rules: Rule[] = [
  {
    id: "r1",
    name: "Sweep dependency bumps",
    enabled: true,
    scope: "pulls",
    query: "author:renovate[bot],dependabot[bot]",
    trigger: "newItem",
    actions: [{ action: "markRead" }],
    fireCount: 37,
    lastFiredAt: now() - 3 * 3600_000,
    position: 0,
  },
  {
    id: "r2",
    name: "Triage label for new bugs",
    enabled: true,
    scope: "issues",
    query: "repo:anti-toolkit no:label",
    trigger: "newItem",
    actions: [{ action: "addLabel", name: "needs triage" }],
    fireCount: 6,
    lastFiredAt: now() - 2 * 86400_000,
    position: 1,
  },
];

let sync: SyncState = {
  running: false,
  full: false,
  phase: "idle",
  accountId: null,
  done: 0,
  total: 0,
  current: null,
  startedAt: null,
  nextAt: now() + 4 * 60_000 + 12_000,
  last: {
    startedAt: now() - 62_000,
    finishedAt: now() - 58_000,
    full: false,
    reposChecked: world.repos.length,
    reposFetched: 4,
    itemsTouched: 11,
    newItems: 2,
    newComments: 7,
    historyLoaded: 0,
    errors: [],
  },
  lastError: null,
  budgets: world.accounts.filter((a) => a.rate).map((a) => ({ accountId: a.id, rate: a.rate! })),
};

function meFor(host: string) {
  return fixture?.me[host] ?? (host === GHE ? ME_GHE : ME);
}

const MAINTAINER_AFFILIATIONS = new Set(["owner", "member", "collaborator", "manual"]);
const TRIAGE_UP = new Set(["triage", "write", "maintain", "admin"]);

function onlyMine(r: Repo): boolean {
  if (r.scope === "all") return false;
  if (r.scope === "mine") return true;
  if (r.access.some((a) => MAINTAINER_AFFILIATIONS.has(a.affiliation) || TRIAGE_UP.has(a.permission ?? "")))
    return false;
  if (r.access.some((a) => a.affiliation === "contributor")) return settings.outsideOnlyMine;
  return true;
}

function inScope(i: SeedItem, repo: Repo) {
  return !onlyMine(repo) || i.involves !== 0 || i.s.following;
}

function visible(i: SeedItem) {
  const repo = world.repos.find((r) => r.id === i.s.repoId);
  return !!repo && !repo.excluded && repo.present && inScope(i, repo);
}

function isSnoozed(i: SeedItem) {
  return i.s.snoozedUntil != null && i.s.snoozedUntil > now();
}

function muted(i: SeedItem) {
  return world.repos.find((r) => r.id === i.s.repoId)?.muted ?? false;
}

function lensMatch(i: SeedItem, lens: Lens): boolean {
  const s = i.s;
  switch (lens) {
    case "inbox":
      return (
        s.unread !== "none" &&
        !isSnoozed(i) &&
        (!muted(i) || (i.involves & (INV.MENTIONED | INV.REVIEW)) !== 0)
      );
    case "review":
      return s.kind === "pr" && (i.involves & INV.REVIEW) !== 0 && !isSnoozed(i);
    case "assigned":
      return (i.involves & INV.ASSIGNED) !== 0 && !isSnoozed(i);
    case "mentioned":
      return (i.involves & INV.MENTIONED) !== 0 && !isSnoozed(i);
    case "needsReply":
      return s.needsReply && !isSnoozed(i) && !muted(i);
    case "created":
      return (i.involves & INV.AUTHOR) !== 0;
    case "stale":
      return s.updatedAt < now() - settings.staleDays * 86400000;
    case "snoozed":
      return isSnoozed(i);
    case "today":
      return !!s.plan?.day && s.plan.day <= todayDay() && !isSnoozed(i);
    default:
      return true;
  }
}

function defaultState(lens: Lens): "open" | "closed" | "all" {
  if (lens === "inbox" || lens === "snoozed" || lens === "all") return "all";
  if (lens === "closed") return "closed";
  return "open";
}

interface Compiled {
  test: (i: SeedItem) => boolean;
  sort: (a: SeedItem, b: SeedItem) => number;
  state: "open" | "closed" | "merged" | "all" | null;
}

function values(v: string) {
  return v
    .split(",")
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
}

function rangeTest(v: string, value: number, isTime: boolean): boolean {
  const m = /^([<>])=?\s*(\d+)\s*([dwmy]?)$/i.exec(v.trim());
  if (!m) return true;
  const n = Number(m[2]);
  if (!isTime) return m[1] === "<" ? value < n : value > n;
  const mult = { "": 1, d: 1, w: 7, m: 30, y: 365 }[(m[3] ?? "").toLowerCase() as "" | "d"] ?? 1;
  const cutoff = now() - n * mult * 86400000;
  return m[1] === "<" ? value >= cutoff : value < cutoff;
}

function compile(q: string): Compiled {
  const tests: ((i: SeedItem) => boolean)[] = [];
  let state: Compiled["state"] = null;
  let sort: Compiled["sort"] = (a, b) => b.s.updatedAt - a.s.updatedAt;
  const text: string[] = [];
  for (const t of lex(q)) {
    if (!t.key) {
      if (/^#\d+$/.test(t.value)) {
        const n = Number(t.value.slice(1));
        tests.push((i) => i.s.number === n);
      } else text.push(t.value.toLowerCase());
      continue;
    }
    const vs = values(t.value);
    let test: ((i: SeedItem) => boolean) | null = null;
    switch (t.key) {
      case "is": {
        const flags = vs.filter((v) => !["open", "closed", "merged", "all", "any", "both"].includes(v));
        const st = vs.find((v) => ["open", "closed", "merged", "all", "any", "both"].includes(v));
        if (st && !t.negated) state = st === "any" || st === "both" ? "all" : (st as Compiled["state"]);
        if (flags.length)
          test = (i) =>
            flags.some((f) => {
              switch (f) {
                case "unread":
                  return i.s.unread !== "none";
                case "needs-reply":
                  return i.s.needsReply;
                case "mentioned":
                  return i.s.mentioned;
                case "snoozed":
                  return isSnoozed(i);
                case "draft":
                  return !!i.s.pr?.draft;
                case "ready":
                  return !!i.s.pr && !i.s.pr.draft;
                case "issue":
                  return i.s.kind === "issue";
                case "pr":
                  return i.s.kind === "pr";
                default:
                  return true;
              }
            });
        break;
      }
      case "type":
        test = (i) => vs.some((v) => (v.startsWith("p") ? i.s.kind === "pr" : i.s.kind === "issue"));
        break;
      case "repo":
        test = (i) =>
          vs.some((v) =>
            v.includes("/")
              ? i.s.repoFullName.toLowerCase() === v
              : i.s.repoFullName.toLowerCase().split("/")[1] === v,
          );
        break;
      case "owner":
        test = (i) => vs.includes(i.s.repoFullName.toLowerCase().split("/")[0] ?? "");
        break;
      case "label":
        test = (i) => vs.some((v) => i.s.labels.some((l) => l.name.toLowerCase() === v));
        break;
      case "author":
        test = (i) =>
          vs.some((v) =>
            v === "@me" ? (i.involves & INV.AUTHOR) !== 0 : i.s.author?.login.toLowerCase() === v,
          );
        break;
      case "assignee":
        test = (i) =>
          vs.some((v) =>
            v === "@me"
              ? (i.involves & INV.ASSIGNED) !== 0
              : i.s.assignees.some((a) => a.login.toLowerCase() === v),
          );
        break;
      case "involves":
        test = (i) =>
          vs.some((v) =>
            v === "@me"
              ? i.involves !== 0
              : i.s.author?.login.toLowerCase() === v ||
                i.s.assignees.some((a) => a.login.toLowerCase() === v),
          );
        break;
      case "milestone":
        test = (i) => vs.some((v) => i.s.milestone?.title.toLowerCase() === v);
        break;
      case "planned": {
        const t = todayDay();
        test = (i) =>
          vs.some((v) => {
            const d = i.s.plan?.day ?? null;
            if (v === "none" || v === "no") return d == null;
            if (d == null) return false;
            if (v === "today") return d === t;
            if (v === "overdue" || v === "late") return d < t && i.s.state === "open";
            if (v === "week") return d >= t && d <= addDays(t, 6);
            if (v === "any" || v === "yes") return true;
            return d === v;
          });
        break;
      }
      case "has":
        test = (i) => vs.includes("note") && !!notes.get(i.s.id);
        break;
      case "no":
        test = (i) =>
          vs.every((v) =>
            v === "plan"
              ? !i.s.plan?.day
              : v === "label"
                ? !i.s.labels.length
                : v === "assignee"
                  ? !i.s.assignees.length
                  : v === "milestone"
                    ? !i.s.milestone
                    : v.startsWith("comment")
                      ? !i.s.commentCount
                      : true,
          );
        break;
      case "review":
        test = (i) =>
          vs.some((v) =>
            v === "requested"
              ? !!i.s.pr?.reviewRequestedMe
              : v === "approved"
                ? i.s.pr?.reviewDecision === "approved"
                : v.startsWith("changes")
                  ? i.s.pr?.reviewDecision === "changesRequested"
                  : v === "required"
                    ? i.s.pr?.reviewDecision === "reviewRequired"
                    : i.s.pr?.reviewDecision == null,
          );
        break;
      case "checks":
        test = (i) =>
          vs.some((v) =>
            v.startsWith("fail")
              ? i.s.pr?.checks === "failure"
              : v === "pending"
                ? i.s.pr?.checks === "pending"
                : i.s.pr?.checks === "success",
          );
        break;
      case "reason":
        test = (i) => vs.some((v) => (i.s.stateReason ?? "").toLowerCase() === v.replace(/[-_]/g, ""));
        break;
      case "updated":
        test = (i) => rangeTest(t.value, i.s.updatedAt, true);
        break;
      case "created":
        test = (i) => rangeTest(t.value, i.s.createdAt, true);
        break;
      case "closed":
        test = (i) => i.s.closedAt != null && rangeTest(t.value, i.s.closedAt, true);
        break;
      case "comments":
        test = (i) => rangeTest(t.value, i.s.commentCount, false);
        break;
      case "reactions":
        test = (i) => rangeTest(t.value, i.s.reactionCount, false);
        break;
      case "sort": {
        const v = vs[0] ?? "updated";
        sort =
          v === "created" || v === "newest"
            ? (a, b) => b.s.createdAt - a.s.createdAt
            : v === "oldest"
              ? (a, b) => a.s.createdAt - b.s.createdAt
              : v === "stale" || v === "least-updated"
                ? (a, b) => a.s.updatedAt - b.s.updatedAt
                : v === "comments"
                  ? (a, b) => b.s.commentCount - a.s.commentCount
                  : v === "reactions"
                    ? (a, b) => b.s.reactionCount - a.s.reactionCount
                    : v === "repo"
                      ? (a, b) =>
                          a.s.repoFullName.localeCompare(b.s.repoFullName) || b.s.updatedAt - a.s.updatedAt
                      : (a, b) => b.s.updatedAt - a.s.updatedAt;
        break;
      }
    }
    if (test) {
      const tt = test;
      tests.push(t.negated ? (i) => !tt(i) : tt);
    }
  }
  if (text.length) {
    tests.push((i) => {
      const hay = `${i.s.title} ${i.s.snippet} ${i.s.repoFullName} ${notes.get(i.s.id) ?? ""}`.toLowerCase();
      return text.every((w) => hay.includes(w));
    });
  }
  return { test: (i) => tests.every((t) => t(i)), sort, state };
}

function stateOk(i: SeedItem, st: "open" | "closed" | "merged" | "all") {
  if (st === "all") return true;
  if (st === "open") return i.s.state === "open";
  if (st === "merged") return i.s.state === "merged";
  return i.s.state !== "open";
}

function scopeOk(i: SeedItem, scope: QueryCtx["scope"]) {
  return scope === "all" || (scope === "issues" ? i.s.kind === "issue" : i.s.kind === "pr");
}

function query(
  ctx: QueryCtx,
  opts: { withLens?: boolean; stateOverride?: "open" | "closed" | "all" | null } = {},
) {
  const c = compile(ctx.q);
  const st = opts.stateOverride ?? c.state ?? defaultState(ctx.lens);
  return world.items
    .filter(
      (i) =>
        visible(i) &&
        scopeOk(i, ctx.scope) &&
        (opts.withLens === false || lensMatch(i, ctx.lens)) &&
        stateOk(i, st) &&
        c.test(i),
    )
    .sort(c.sort);
}

function emitItems(ids: number[], reason: "sync" | "op" | "undo" | "local" = "op", removed: number[] = []) {
  seq++;
  void events.itemsChangedEvent.emit({ seq, reason, ids, removed, details: ids });
  void events.countsChangedEvent.emit({ seq });
}

function repoStats() {
  for (const r of world.repos) {
    r.onlyMine = onlyMine(r);
    const its = world.items.filter((i) => i.s.repoId === r.id && inScope(i, r));
    r.openIssues = its.filter((i) => i.s.kind === "issue" && i.s.state === "open").length;
    r.openPrs = its.filter((i) => i.s.kind === "pr" && i.s.state === "open").length;
    r.closed = its.filter((i) => i.s.state !== "open").length;
    r.unread = its.filter((i) => i.s.unread !== "none").length;
    r.activeAt = its.length ? Math.max(...its.map((i) => i.s.updatedAt)) : null;
  }
  for (const [repoId, ms] of world.milestones) {
    for (const m of ms) {
      const its = world.items.filter((i) => i.s.repoId === repoId && i.s.milestone?.id === m.id);
      m.openCount = its.filter((i) => i.s.state === "open").length;
      m.closedCount = its.length - m.openCount;
    }
  }
}
repoStats();

const COMMENT_LINES = [
  "I can reproduce this on main. It only shows up after the second reload.",
  "Looks like the handler keeps a reference to the old config. Clearing it on reload should be enough.",
  "Could you share the config you're using? The default one works for me.",
  "Same here, we started seeing it after upgrading.",
  "I pushed a branch with a fix. Happy to open a PR if the approach looks right.",
  "This is on the list for the next release.",
  "Thanks! Confirmed the fix works on our staging cluster.",
  "We should add a test for this so it doesn't come back.",
  "Is there a workaround until this ships? Restarting every hour isn't great.",
  "```rust\nlet cfg = Config::load(path)?;\nrouter.reload(cfg).await?;\n```\nThis is the call that leaks.",
];

function reactionsFor(r: () => number): ReactionGroup[] {
  const all: ReactionGroup["content"][] = ["THUMBS_UP", "HEART", "HOORAY", "EYES", "ROCKET", "LAUGH"];
  return all
    .filter(() => r() < 0.22)
    .map((content) => ({ content, count: 1 + Math.floor(r() * 5), viewerHasReacted: r() < 0.3 }));
}

function buildDetail(i: SeedItem): ItemDetail {
  const cached = details.get(i.s.id);
  if (cached) return { ...cached, summary: { ...i.s } };
  const exported = fixture?.details[String(i.s.id)];
  if (exported) {
    details.set(i.s.id, exported);
    return { ...exported, summary: { ...i.s } };
  }
  const r = rng(i.seed);
  const me = meFor(i.host);
  const body = `${i.s.snippet}\n\n**Version:** 2.${Math.floor(r() * 9)}.${Math.floor(r() * 9)}\n\n- [x] Checked the docs\n- [ ] Tried the latest release\n\n\`\`\`\n${i.s.kind === "pr" ? "cargo test --workspace" : "error: handler dropped while request in flight"}\n\`\`\``;
  const comments: Comment[] = [];
  let t = i.s.createdAt;
  const span = Math.max(60_000, i.s.updatedAt - i.s.createdAt);
  for (let k = 0; k < i.s.commentCount; k++) {
    t += Math.floor(span / (i.s.commentCount + 1));
    const login =
      k === i.s.commentCount - 1 && i.s.lastActor
        ? i.s.lastActor
        : r() < 0.2
          ? me
          : (PEOPLE[Math.floor(r() * PEOPLE.length)] ?? "bytewolf");
    const text = COMMENT_LINES[Math.floor(r() * COMMENT_LINES.length)] ?? "";
    const bodyMd =
      k > 0 && r() < 0.15
        ? `> ${COMMENT_LINES[Math.floor(r() * COMMENT_LINES.length)]?.split("\n")[0]}\n\n${text}`
        : text;
    comments.push({
      id: `IC_${i.s.id}_${k}`,
      url: `${i.s.url}#issuecomment-${i.s.id * 100 + k}`,
      author: actor(login),
      authorAssociation: login === me ? "OWNER" : r() < 0.3 ? "MEMBER" : "CONTRIBUTOR",
      body: bodyMd,
      bodyHtml: renderMarkdown(bodyMd),
      createdAt: t,
      updatedAt: t,
      edited: r() < 0.08,
      minimized: null,
      viewerCanUpdate: login === me,
      viewerCanDelete: login === me,
      viewerDidAuthor: login === me,
      reactions: reactionsFor(r),
      replyTo: null,
      pending: false,
    });
  }
  const timeline: TimelineEvent[] = [];
  for (const l of i.s.labels)
    timeline.push({
      kind: "labeled",
      actor: PEOPLE[Math.floor(r() * PEOPLE.length)] ?? null,
      at: i.s.createdAt + 120_000,
      label: l,
    });
  for (const a of i.s.assignees)
    timeline.push({ kind: "assigned", actor: me, at: i.s.createdAt + 300_000, assignee: a.login });
  if (i.s.milestone)
    timeline.push({ kind: "milestoned", actor: me, at: i.s.createdAt + 400_000, title: i.s.milestone.title });
  if (i.s.state === "closed")
    timeline.push({ kind: "closed", actor: me, at: i.s.closedAt ?? i.s.updatedAt, reason: i.s.stateReason });
  if (i.s.state === "merged")
    timeline.push({ kind: "merged", actor: me, at: i.s.closedAt ?? i.s.updatedAt, commit: "4f1c2ab" });
  const d: ItemDetail = {
    summary: { ...i.s },
    nodeId: `I_${i.s.id}`,
    body,
    bodyHtml: renderMarkdown(body),
    viewerCanUpdate: true,
    viewerDidAuthor: i.s.author?.login === me,
    reactions: reactionsFor(r),
    comments,
    timeline,
    reviews:
      i.s.kind === "pr" && i.s.pr?.reviewDecision && i.s.pr.reviewDecision !== "reviewRequired"
        ? [
            {
              id: `PRR_${i.s.id}`,
              author: actor(PEOPLE[2] ?? "kofi-adu"),
              state: i.s.pr.reviewDecision === "approved" ? "approved" : "changesRequested",
              body:
                i.s.pr.reviewDecision === "approved"
                  ? "Looks good. Nice cleanup."
                  : "Can we keep the old flag as an alias for one release?",
              bodyHtml: renderMarkdown(
                i.s.pr.reviewDecision === "approved"
                  ? "Looks good. Nice cleanup."
                  : "Can we keep the old flag as an alias for one release?",
              ),
              submittedAt: i.s.updatedAt - 3600_000,
              url: i.s.url,
            },
          ]
        : [],
    subIssues: i.s.subIssues
      ? Array.from({ length: i.s.subIssues.total }, (_, k) => ({
          id: null,
          kind: "issue" as const,
          repoFullName: i.s.repoFullName,
          number: i.s.number + 100 + k,
          title:
            ["Split the config loader", "Add reload test", "Update the docs", "Ship behind a flag"][k] ??
            "Follow-up",
          state: k < (i.s.subIssues?.completed ?? 0) ? ("closed" as const) : ("open" as const),
          url: i.s.url,
        }))
      : [],
    pr:
      i.s.kind === "pr" && i.s.pr
        ? {
            headRef: i.s.pr.headRef,
            baseRef: i.s.pr.baseRef,
            headSha: "4f1c2ab9e0d8c7b6a5f4e3d2c1b0a9f8e7d6c5b4",
            mergeable: i.s.pr.mergeable,
            mergeState:
              i.s.pr.mergeable === "conflicting"
                ? "DIRTY"
                : i.s.pr.checks === "failure"
                  ? "UNSTABLE"
                  : "CLEAN",
            viewerCanMerge: true,
            mergeMethods: ["squash", "merge", "rebase"],
            checks: [
              {
                name: "build / linux",
                status: "completed",
                state: "success",
                url: i.s.url,
                summary: "Finished in 3m 12s",
                startedAt: i.s.updatedAt - 900_000,
                completedAt: i.s.updatedAt - 700_000,
              },
              {
                name: "build / windows",
                status: i.s.pr.checks === "pending" ? "inProgress" : "completed",
                state: i.s.pr.checks === "pending" ? "pending" : "success",
                url: i.s.url,
                summary: null,
                startedAt: i.s.updatedAt - 900_000,
                completedAt: null,
              },
              {
                name: "test",
                status: "completed",
                state: i.s.pr.checks === "failure" ? "failure" : "success",
                url: i.s.url,
                summary:
                  i.s.pr.checks === "failure"
                    ? "2 tests failed: reload::keeps_handlers, reload::drops_old"
                    : "214 passed",
                startedAt: i.s.updatedAt - 800_000,
                completedAt: i.s.updatedAt - 500_000,
              },
              {
                name: "lint",
                status: "completed",
                state: "success",
                url: i.s.url,
                summary: null,
                startedAt: i.s.updatedAt - 800_000,
                completedAt: i.s.updatedAt - 760_000,
              },
            ],
            reviewRequests: i.s.pr.reviewRequestedMe ? [me] : [],
            commits: 1 + Math.floor(r() * 7),
            autoMerge: false,
          }
        : null,
    actAs: [i.host === GHE ? 2 : 1],
    syncedAt: i.seed % 4 === 0 ? null : now(),
    note: notes.get(i.s.id) ?? "",
  };
  details.set(i.s.id, d);
  return d;
}

function counts(ctx: QueryCtx, chips: { key: string; q: string }[]): Counts {
  const lenses = (
    [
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
    ] as Lens[]
  ).map((lens) => ({
    lens,
    count: query({ ...ctx, lens }).length,
  }));
  const st = (s: "open" | "closed" | "all") => query(ctx, { stateOverride: s }).length;
  const inbox = world.items.filter((i) => visible(i) && lensMatch(i, "inbox"));
  return {
    total: query(ctx).length,
    lenses,
    states: { open: st("open"), closed: st("closed"), all: st("all") },
    chips: chips.map((c) => ({ key: c.key, count: query({ ...ctx, q: `${ctx.q} ${c.q}` }).length })),
    unread: {
      issues: inbox.filter((i) => i.s.kind === "issue").length,
      pulls: inbox.filter((i) => i.s.kind === "pr").length,
    },
    session: inbox.length,
  };
}

function facet(values: { value: string; color?: string | null }[]): Facet[] {
  const m = new Map<string, Facet>();
  for (const v of values) {
    const f = m.get(v.value) ?? { value: v.value, color: v.color ?? null, count: 0 };
    f.count++;
    m.set(v.value, f);
  }
  return [...m.values()].sort((a, b) => b.count - a.count).slice(0, 60);
}

function snapshot(ids: number[]) {
  return {
    items: ids
      .map((id) => byId.get(id))
      .filter(Boolean)
      .map((i) => ({ ...i!, s: structuredClone(i!.s) })),
    detail: ids.map(
      (id) =>
        [id, details.get(id) ? structuredClone(details.get(id)) : undefined] as [
          number,
          ItemDetail | undefined,
        ],
    ),
  };
}

function log(kind: ChangeKind, i: SeedItem, actorLogin: string | null, detail: string | null = null) {
  activityLog.unshift({
    id: activityLog.length + 10_000,
    kind,
    at: now(),
    item: {
      id: i.s.id,
      kind: i.s.kind,
      repoFullName: i.s.repoFullName,
      number: i.s.number,
      title: i.s.title,
      state: i.s.state,
      url: i.s.url,
    },
    actor: actorLogin,
    mentionsMe: false,
    detail,
  });
}

function apply(action: Action) {
  const t = now();
  const each = (ids: number[], fn: (i: SeedItem) => void) => {
    for (const id of ids) {
      const i = byId.get(id);
      if (i) {
        fn(i);
        i.s.updatedAt = Math.max(i.s.updatedAt, t);
        const d = details.get(id);
        if (d) d.summary = { ...i.s };
      }
    }
  };
  const local = (ids: number[], fn: (i: SeedItem) => void) => {
    for (const id of ids) {
      const i = byId.get(id);
      if (i) {
        fn(i);
        const d = details.get(id);
        if (d) d.summary = { ...i.s };
      }
    }
  };
  switch (action.type) {
    case "markRead":
      each(action.ids, (i) => {
        i.s.unread = "none";
        i.s.newComments = 0;
      });
      return action.ids;
    case "markUnread":
      each(action.ids, (i) => {
        i.s.unread = "updated";
      });
      return action.ids;
    case "markQueryRead": {
      const ids = query(action.ctx).map((i) => i.s.id);
      each(ids, (i) => {
        i.s.unread = "none";
        i.s.newComments = 0;
      });
      return ids;
    }
    case "snooze":
      each(action.ids, (i) => {
        i.s.snoozedUntil = action.until;
      });
      return action.ids;
    case "unsnooze":
      each(action.ids, (i) => {
        i.s.snoozedUntil = null;
      });
      return action.ids;
    case "labels":
      each(action.ids, (i) => {
        const known = world.labels.get(i.s.repoId) ?? [];
        i.s.labels = i.s.labels.filter(
          (l) => !action.remove.some((n) => n.toLowerCase() === l.name.toLowerCase()),
        );
        for (const name of action.add) {
          if (!i.s.labels.some((l) => l.name.toLowerCase() === name.toLowerCase())) {
            i.s.labels.push(
              known.find((l) => l.name.toLowerCase() === name.toLowerCase()) ?? {
                name,
                color: "c5def5",
                description: null,
              },
            );
            details
              .get(i.s.id)
              ?.timeline.push({ kind: "labeled", actor: meFor(i.host), at: t, label: i.s.labels.at(-1)! });
          }
        }
      });
      return action.ids;
    case "assignees":
      each(action.ids, (i) => {
        i.s.assignees = i.s.assignees.filter((a) => !action.remove.includes(a.login));
        for (const login of action.add)
          if (!i.s.assignees.some((a) => a.login === login)) i.s.assignees.push(actor(login));
        if (action.add.includes(meFor(i.host))) i.involves |= INV.ASSIGNED;
        if (action.remove.includes(meFor(i.host))) i.involves &= ~INV.ASSIGNED;
      });
      return action.ids;
    case "close":
      each(action.ids, (i) => {
        i.s.state = "closed";
        i.s.stateReason = action.reason;
        i.s.closedAt = t;
        i.s.unread = "none";
        i.s.can = { ...i.s.can, reopen: i.s.can.close };
        details
          .get(i.s.id)
          ?.timeline.push({ kind: "closed", actor: meFor(i.host), at: t, reason: action.reason });
        log("closed", i, meFor(i.host));
      });
      return action.ids;
    case "reopen":
      each(action.ids, (i) => {
        i.s.state = "open";
        i.s.stateReason = "reopened";
        i.s.closedAt = null;
        details.get(i.s.id)?.timeline.push({ kind: "reopened", actor: meFor(i.host), at: t });
        log("reopened", i, meFor(i.host));
      });
      return action.ids;
    case "comment":
      each([action.itemId], (i) => {
        const d = buildDetail(i);
        const me = meFor(i.host);
        d.comments.push({
          id: `IC_new_${t}`,
          url: `${i.s.url}#issuecomment-${t}`,
          author: actor(me),
          authorAssociation: "OWNER",
          body: action.body,
          bodyHtml: renderMarkdown(action.body),
          createdAt: t,
          updatedAt: t,
          edited: false,
          minimized: null,
          viewerCanUpdate: true,
          viewerCanDelete: true,
          viewerDidAuthor: true,
          reactions: [],
          replyTo: action.replyTo,
          pending: false,
        });
        i.s.commentCount++;
        i.s.lastActor = me;
        i.s.lastActivityAt = t;
        i.s.needsReply = false;
        i.s.unread = "none";
        i.lastActorIsMe = true;
        i.involves |= INV.COMMENTED;
        log("newComment", i, me);
      });
      return [action.itemId];
    case "editComment":
      each([action.itemId], (i) => {
        const c = buildDetail(i).comments.find((c) => c.id === action.commentId);
        if (c) {
          c.body = action.body;
          c.bodyHtml = renderMarkdown(action.body);
          c.edited = true;
        }
      });
      return [action.itemId];
    case "deleteComment":
      each([action.itemId], (i) => {
        const d = buildDetail(i);
        d.comments = d.comments.filter((c) => c.id !== action.commentId);
        i.s.commentCount = Math.max(0, i.s.commentCount - 1);
      });
      return [action.itemId];
    case "react":
      each([action.itemId], (i) => {
        const d = buildDetail(i);
        const groups =
          action.subjectId === `I_${i.s.id}`
            ? d.reactions
            : (d.comments.find((c) => c.id === action.subjectId)?.reactions ?? d.reactions);
        const g = groups.find((x) => x.content === action.content);
        if (action.on) {
          if (g) {
            if (!g.viewerHasReacted) {
              g.count++;
              g.viewerHasReacted = true;
            }
          } else groups.push({ content: action.content, count: 1, viewerHasReacted: true });
        } else if (g?.viewerHasReacted) {
          g.count--;
          g.viewerHasReacted = false;
          if (g.count <= 0) groups.splice(groups.indexOf(g), 1);
        }
      });
      return [action.itemId];
    case "editItem":
      each([action.itemId], (i) => {
        const d = buildDetail(i);
        if (action.title) {
          d.timeline.push({
            kind: "renamed",
            actor: meFor(i.host),
            at: t,
            from: i.s.title,
            to: action.title,
          });
          i.s.title = action.title;
        }
        if (action.body != null) {
          d.body = action.body;
          d.bodyHtml = renderMarkdown(action.body);
        }
      });
      return [action.itemId];
    case "planDay":
      local(action.ids, (i) => setPlan(i, { day: action.day, hide: action.hide }));
      return action.ids;
    case "planDays":
      local(
        action.entries.map((e) => e.itemId),
        (i) => setPlan(i, { day: action.entries.find((e) => e.itemId === i.s.id)?.day ?? null, hide: false }),
      );
      return action.entries.map((e) => e.itemId);
    case "planRemind":
      local(action.ids, (i) => setPlan(i, { remindAt: action.at }));
      return action.ids;
    case "planRank":
      action.ids.forEach((id, n) => {
        const i = byId.get(id);
        if (i) setPlan(i, { rank: n + 1 });
      });
      local(action.ids, () => {});
      return action.ids;
    case "setIssueType":
      each(action.ids, (i) => {
        if (i.s.kind === "issue") i.s.issueType = action.issueType;
      });
      return action.ids;
    case "setMilestone":
      each(action.ids, (i) => {
        const ms = world.milestones.get(i.s.repoId)?.find((m) => m.id === action.milestoneId);
        i.s.milestone = ms ? { id: ms.id, number: ms.number, title: ms.title } : null;
      });
      return action.ids;
    case "review":
      each([action.itemId], (i) => {
        if (i.s.pr) {
          i.s.pr.reviewRequestedMe = false;
          if (action.event === "approve") i.s.pr.reviewDecision = "approved";
          if (action.event === "requestChanges") i.s.pr.reviewDecision = "changesRequested";
        }
        i.involves &= ~INV.REVIEW;
        const d = buildDetail(i);
        d.reviews.push({
          id: `PRR_new_${t}`,
          author: actor(meFor(i.host)),
          state:
            action.event === "approve"
              ? "approved"
              : action.event === "requestChanges"
                ? "changesRequested"
                : "commented",
          body: action.body,
          bodyHtml: renderMarkdown(action.body),
          submittedAt: t,
          url: i.s.url,
        });
        log("reviewSubmitted", i, meFor(i.host));
      });
      return [action.itemId];
    case "merge":
      each([action.itemId], (i) => {
        i.s.state = "merged";
        i.s.closedAt = t;
        i.s.unread = "none";
        details
          .get(i.s.id)
          ?.timeline.push({ kind: "merged", actor: meFor(i.host), at: t, commit: "9a8b7c6" });
        log("merged", i, meFor(i.host));
      });
      return [action.itemId];
    case "readyForReview":
      each([action.itemId], (i) => {
        if (i.s.pr) i.s.pr.draft = false;
      });
      return [action.itemId];
    case "requestReviews":
      each([action.itemId], (i) => {
        const d = buildDetail(i);
        for (const login of action.logins) {
          d.timeline.push({ kind: "reviewRequested", actor: meFor(i.host), at: t, reviewer: login });
          if (d.pr && !d.pr.reviewRequests.includes(login)) d.pr.reviewRequests.push(login);
        }
      });
      return [action.itemId];
    case "subIssue": {
      const parent = byId.get(action.parentId);
      const child = byId.get(action.childId);
      if (!parent || !child) fail("That issue isn't in the cache", "notFound");
      const ref = (i: SeedItem) => ({
        id: i.s.id,
        kind: i.s.kind,
        repoFullName: i.s.repoFullName,
        number: i.s.number,
        title: i.s.title,
        state: i.s.state,
        url: i.s.url,
      });
      const d = buildDetail(parent);
      const subs = action.add
        ? [...d.subIssues.filter((x) => x.id !== child.s.id), ref(child)]
        : d.subIssues.filter((x) => x.id !== child.s.id);
      parent.s.subIssues = subs.length
        ? { total: subs.length, completed: subs.filter((x) => x.state !== "open").length }
        : null;
      parent.s.updatedAt = t;
      child.s.parent = action.add ? ref(parent) : null;
      child.s.updatedAt = t;
      details.set(parent.s.id, { ...d, subIssues: subs, summary: { ...parent.s } });
      const cd = details.get(child.s.id);
      if (cd) details.set(child.s.id, { ...cd, summary: { ...child.s } });
      return [action.parentId, action.childId];
    }
  }
}

const delay = <T>(v: T, ms = 60 + Math.random() * 90) =>
  new Promise<T>((res) => setTimeout(() => res(v), ms));

function fail(message: string, kind: "validation" | "notFound" = "validation"): never {
  throw { kind, message, retryAt: null };
}

function emitSync() {
  void events.syncStateEvent.emit({ state: structuredClone(sync) });
}

let sweeping = false;

async function runSweep(full: boolean) {
  if (sweeping) return;
  sweeping = true;
  const repos = world.repos.filter((r) => !r.excluded);
  const started = now();
  sync = {
    ...sync,
    running: true,
    full,
    phase: "discover",
    done: 0,
    total: repos.length,
    current: null,
    startedAt: started,
  };
  emitSync();
  await delay(null, 420);
  sync = { ...sync, phase: "probe" };
  emitSync();
  await delay(null, 380);
  sync = { ...sync, phase: "fetch" };
  for (let k = 0; k < repos.length; k++) {
    sync = { ...sync, done: k + 1, current: repos[k]?.fullName ?? null };
    emitSync();
    await delay(null, full ? 140 : 70);
  }
  const target = world.items.filter((i) => i.s.state === "open" && i.s.unread === "none" && visible(i));
  const fresh = target.slice(0, 2 + Math.floor(Math.random() * 2)).map((i) => {
    i.s.unread = "comments";
    i.s.newComments = 1;
    i.s.commentCount++;
    i.s.updatedAt = now() - Math.floor(Math.random() * 40_000);
    i.s.lastActivityAt = i.s.updatedAt;
    i.s.lastActor = PEOPLE[Math.floor(Math.random() * PEOPLE.length)] ?? "bytewolf";
    details.delete(i.s.id);
    log("newComment", i, i.s.lastActor);
    return i.s.id;
  });
  repoStats();
  emitItems(fresh, "sync");
  const report = {
    startedAt: started,
    finishedAt: now(),
    full,
    reposChecked: repos.length,
    reposFetched: fresh.length + 2,
    itemsTouched: fresh.length + 3,
    newItems: 0,
    newComments: fresh.length,
    historyLoaded: full ? 40 : 0,
    errors: [
      { repo: "lumen-tools/font-forge", accountId: 1, message: "Resource not accessible by integration" },
    ],
  };
  sync = {
    ...sync,
    running: false,
    phase: "idle",
    done: 0,
    total: 0,
    current: null,
    startedAt: null,
    last: report,
    nextAt: now() + settings.sweepIntervalMin * 60_000,
  };
  emitSync();
  void events.syncFinishedEvent.emit({ report });
  sweeping = false;
}

function boardColumns(board: Board): BoardColumn[] {
  const items = query({ scope: board.scope, lens: "all", q: board.query || "is:open" });
  const take = (
    key: string,
    title: string,
    color: string | null,
    pred: (i: SeedItem) => boolean,
  ): BoardColumn => {
    const hit = items.filter(pred);
    return { key, title, color, total: hit.length, items: hit.slice(0, 60).map((i) => ({ ...i.s })) };
  };
  switch (board.group.by) {
    case "labels": {
      const names = board.group.names;
      const cols = names.map((n) =>
        take(`label:${n}`, n, world.labels.get(1)?.find((l) => l.name === n)?.color ?? null, (i) =>
          i.s.labels.some((l) => l.name === n),
        ),
      );
      cols.unshift(take("none", "No label", null, (i) => !i.s.labels.some((l) => names.includes(l.name))));
      return cols;
    }
    case "assignee": {
      const people = [ME, ...PEOPLE.slice(0, 4)];
      return [
        take("none", "Unassigned", null, (i) => !i.s.assignees.length),
        ...people.map((p) => take(`assignee:${p}`, p, null, (i) => i.s.assignees.some((a) => a.login === p))),
      ];
    }
    case "milestone":
      return [
        take("none", "No milestone", null, (i) => !i.s.milestone),
        take("milestone:v1.4", "v1.4", null, (i) => i.s.milestone?.title === "v1.4"),
        take("milestone:v2.0", "v2.0", null, (i) => i.s.milestone?.title === "v2.0"),
      ];
    case "state":
      return [
        take("state:open", "Open", null, (i) => i.s.state === "open"),
        take("state:closed", "Closed", null, (i) => i.s.state === "closed"),
      ];
  }
}

function seedActivity() {
  const recent = [...world.items].sort((a, b) => b.s.updatedAt - a.s.updatedAt).slice(0, 160);
  let id = 1;
  for (const i of recent) {
    const kinds: ChangeKind[] =
      i.s.kind === "pr"
        ? ["newItem", "newComment", "reviewRequested", "reviewSubmitted", "checksFailed", "merged"]
        : ["newItem", "newComment", "closed", "labeled", "assigned"];
    const kind = kinds[i.seed % kinds.length] ?? "newComment";
    activityLog.push({
      id: id++,
      kind:
        i.s.state === "merged" ? "merged" : i.s.state === "closed" && kind === "newItem" ? "closed" : kind,
      at: i.s.updatedAt,
      item: {
        id: i.s.id,
        kind: i.s.kind,
        repoFullName: i.s.repoFullName,
        number: i.s.number,
        title: i.s.title,
        state: i.s.state,
        url: i.s.url,
      },
      actor: i.s.lastActor,
      mentionsMe: i.s.mentioned,
      detail: kind === "labeled" ? (i.s.labels[0]?.name ?? null) : null,
    });
    if (i.seed % 11 === 0) {
      activityLog.push({
        id: id++,
        kind: "ruleFired",
        at: i.s.updatedAt - 1000,
        item: {
          id: i.s.id,
          kind: i.s.kind,
          repoFullName: i.s.repoFullName,
          number: i.s.number,
          title: i.s.title,
          state: i.s.state,
          url: i.s.url,
        },
        actor: null,
        mentionsMe: false,
        detail: "Sweep dependency bumps",
      });
    }
  }
}
seedActivity();

const oauthClients = new Map<string, string>();

interface CatalogueIssue {
  number: number;
  title: string;
  state: ItemSummary["state"];
  stateReason: ItemSummary["stateReason"];
  commentCount: number;
  ageDays: number;
  author: string;
}

const CATALOGUE: { fullName: string; description: string; stars: number; issues: CatalogueIssue[] }[] = [
  {
    fullName: "orchard-dev/pressure",
    description: "Load testing for HTTP and gRPC services",
    stars: 18_400,
    issues: [
      {
        number: 812,
        title: "Crash when the target closes the connection early",
        state: "open",
        stateReason: null,
        commentCount: 14,
        ageDays: 3,
        author: "talia-m",
      },
      {
        number: 640,
        title: "Report shows negative latency on Windows",
        state: "closed",
        stateReason: "completed",
        commentCount: 6,
        ageDays: 90,
        author: "jun-park",
      },
      {
        number: 777,
        title: "Crash on startup when the config has a trailing comma",
        state: "closed",
        stateReason: "duplicate",
        commentCount: 2,
        ageDays: 21,
        author: "okafor",
      },
    ],
  },
  {
    fullName: "nimbus-labs/skyline",
    description: "A tiling window manager for Wayland",
    stars: 9_200,
    issues: [
      {
        number: 2210,
        title: "Windows lose focus after waking from sleep",
        state: "open",
        stateReason: null,
        commentCount: 31,
        ageDays: 12,
        author: "rhea-b",
      },
    ],
  },
  {
    fullName: "paperkite/inkwell",
    description: "Markdown editor with live preview",
    stars: 3_100,
    issues: [],
  },
  {
    fullName: "fernhill/tidewater",
    description: "Database migrations that run in CI",
    stars: 640,
    issues: [],
  },
];

const NO_TEMPLATES: IssueTemplates = { templates: [], blankAllowed: true, contactLinks: [] };

const TEMPLATES: Record<string, IssueTemplates> = {
  "orchard-dev/pressure": {
    blankAllowed: false,
    contactLinks: [
      {
        name: "Questions and help",
        url: "https://github.com/orchard-dev/pressure/discussions",
        about: "Ask how to use pressure in Discussions.",
      },
    ],
    templates: [
      {
        file: "bug.yml",
        name: "Bug report",
        about: "Something crashed or gave a wrong result",
        title: "[Bug]: ",
        labels: ["bug"],
        body: null,
        fields: [
          {
            kind: "markdown",
            id: "field-0",
            label: "",
            description: null,
            placeholder: null,
            value: "Thanks for reporting! Please check the open issues first.",
            render: null,
            required: false,
            multiple: false,
            defaultIndex: null,
            options: [],
          },
          {
            kind: "input",
            id: "version",
            label: "Version",
            description: "Run `pressure --version`.",
            placeholder: "2.4.1",
            value: null,
            render: null,
            required: true,
            multiple: false,
            defaultIndex: null,
            options: [],
          },
          {
            kind: "textarea",
            id: "what",
            label: "What happened?",
            description: "Also tell us what you expected.",
            placeholder: "When I run…",
            value: null,
            render: null,
            required: true,
            multiple: false,
            defaultIndex: null,
            options: [],
          },
          {
            kind: "dropdown",
            id: "os",
            label: "Operating system",
            description: null,
            placeholder: null,
            value: null,
            render: null,
            required: false,
            multiple: true,
            defaultIndex: null,
            options: [
              { label: "Windows", required: false },
              { label: "macOS", required: false },
              { label: "Linux", required: false },
            ],
          },
          {
            kind: "textarea",
            id: "logs",
            label: "Logs",
            description: null,
            placeholder: null,
            value: null,
            render: "shell",
            required: false,
            multiple: false,
            defaultIndex: null,
            options: [],
          },
          {
            kind: "checkboxes",
            id: "terms",
            label: "Before you post",
            description: null,
            placeholder: null,
            value: null,
            render: null,
            required: false,
            multiple: false,
            defaultIndex: null,
            options: [{ label: "I searched the open issues", required: true }],
          },
        ],
      },
      {
        file: "feature.md",
        name: "Feature request",
        about: "Suggest an idea for pressure",
        title: null,
        labels: ["enhancement"],
        body: "**What would you like to do?**\n\n**How do you do it today?**\n",
        fields: [],
      },
    ],
  },
  "paperkite/inkwell": {
    blankAllowed: true,
    contactLinks: [],
    templates: [
      {
        file: "ISSUE_TEMPLATE.md",
        name: "Issue",
        about: null,
        title: null,
        labels: [],
        body: "### Steps to reproduce\n\n1. \n\n### What happened\n",
        fields: [],
      },
    ],
  },
};

const STOP = new Set([
  "the",
  "and",
  "for",
  "with",
  "when",
  "that",
  "this",
  "from",
  "into",
  "not",
  "are",
  "was",
  "but",
  "can",
  "after",
  "have",
  "has",
  "you",
  "your",
]);

function similarTerms(text: string): string[] {
  const words = text
    .toLowerCase()
    .split(/[^\p{L}\p{N}_.-]+/u)
    .filter((w) => w.length >= 3 && !STOP.has(w));
  return [...new Set(words)].slice(0, 6);
}

function trackRepo(fullName: string): Repo {
  const existing = world.repos.find((r) => r.fullName.toLowerCase() === fullName.trim().toLowerCase());
  if (existing) return existing;
  const entry = CATALOGUE.find((c) => c.fullName === fullName.trim());
  if (!entry) fail(`${fullName} isn't available`, "notFound");
  const [owner = "", name = ""] = entry.fullName.split("/");
  const id = Math.max(...world.repos.map((r) => r.id)) + 1;
  const repo: Repo = {
    ...structuredClone(world.repos[0]!),
    id,
    host: "github.com",
    owner,
    name,
    fullName: entry.fullName,
    description: entry.description,
    url: `https://github.com/${entry.fullName}`,
    isPrivate: false,
    access: [{ accountId: 1, affiliation: "participant", permission: "read" }],
    affiliation: "participant",
    permission: "read",
    pinned: false,
    muted: false,
    excluded: false,
    manual: false,
    hue: null,
    scope: "auto",
    onlyMine: true,
    error: null,
  };
  world.repos.push(repo);
  world.labels.set(id, []);
  void events.domainsChangedEvent.emit({ domains: ["repos"] });
  return repo;
}

function addOutsideItem(repo: Repo, x: CatalogueIssue): SeedItem {
  const id = Math.max(...world.items.map((i) => i.s.id)) + 1;
  const updatedAt = now() - x.ageDays * 86400000;
  const s: ItemSummary = {
    ...structuredClone(world.items[0]!.s),
    id,
    kind: "issue",
    repoId: repo.id,
    repoFullName: repo.fullName,
    repoHue: 32,
    host: repo.host,
    number: x.number,
    title: x.title,
    url: `${repo.url}/issues/${x.number}`,
    state: x.state,
    stateReason: x.stateReason,
    author: actor(x.author),
    createdAt: updatedAt - 5 * 86400000,
    updatedAt,
    closedAt: x.state === "open" ? null : updatedAt,
    labels: [],
    assignees: [],
    milestone: null,
    issueType: null,
    commentCount: x.commentCount,
    reactionCount: 3,
    lastActor: x.author,
    lastActivityAt: updatedAt,
    snippet: "Steps to reproduce are in the first comment.",
    unread: "none",
    newComments: 0,
    snoozedUntil: null,
    needsReply: false,
    mentioned: false,
    following: true,
    locked: false,
    can: accessOf(repo.permission, false),
    pr: null,
    parent: null,
    subIssues: null,
    plan: null,
  };
  const seedItem: SeedItem = {
    s,
    involves: INV.FOLLOWING,
    lastActorIsMe: false,
    seed: id * 7919,
    host: repo.host,
  };
  world.items.push(seedItem);
  byId.set(id, seedItem);
  return seedItem;
}

const handlers: MockCommandHandlers = {
  appInfo: () => ({
    version: "1.0.0",
    platform: "linux",
    dataDir: "~/.local/share/dev.theholyonez.zissuesweep",
    ghAvailable: true,
    wayland: false,
  }),
  cacheStats: () => ({
    dbBytes: 38_400_000,
    repos: world.repos.length,
    items: world.items.length,
    comments: 4210,
    pendingOps: 0,
  }),
  cacheCompact: () => delay(null, 600),
  cacheClear: () => delay(null, 400),
  accountsList: () => delay(structuredClone(world.accounts)),
  accountAddToken: ({ host }) => {
    if (!world.accounts.length) return delay(ensureAccount(), 900);
    const exists = world.accounts.find((a) => a.host === host);
    if (exists) {
      Object.assign(exists, { signedOut: false, lastError: null });
      void events.domainsChangedEvent.emit({ domains: ["accounts"] });
      return delay(structuredClone(exists), 900);
    }
    const a = {
      ...structuredClone(world.accounts[0]!),
      id: world.accounts.length + 1,
      host,
      login: "ezra-new",
      avatarUrl: avatar("ezra-new"),
      kind: "pat" as const,
      position: world.accounts.length,
    };
    world.accounts.push(a);
    return delay(a, 900);
  },
  accountImportGh: () => delay(ensureAccount(), 700),
  oauthClient: ({ host }) => delay({ host, clientId: oauthClients.get(host) ?? null, bundled: false }),
  oauthClientSet: ({ host, clientId }) => {
    const id = clientId?.trim() ?? "";
    if (/^[0-9a-f]{40}$/i.test(id))
      fail(
        "That's a client secret. ZIssueSweep only needs the Client ID, the shorter code at the top of the page.",
      );
    if (clientId != null && !/^[A-Za-z0-9.]{16,40}$/.test(id))
      fail(
        "That doesn't look like a Client ID. Copy the code shown under Client ID on your OAuth App's page.",
      );
    if (clientId == null) oauthClients.delete(host);
    else oauthClients.set(host, id);
    return delay({ host, clientId: oauthClients.get(host) ?? null, bundled: false });
  },
  deviceFlowStart: ({ host }) => {
    if (!oauthClients.has(host)) fail("Browser sign-in needs your OAuth App's Client ID first");
    return delay({
      flowId: "flow-1",
      userCode: "WDJB-MJHT",
      verificationUri: "https://github.com/login/device",
      expiresAt: now() + 900_000,
      intervalSecs: 2,
    });
  },
  deviceFlowPoll: (() => {
    let polls = 0;
    return () => {
      polls++;
      return delay(
        polls < 3 ? { status: "pending" as const } : { status: "done" as const, account: ensureAccount() },
      );
    };
  })(),
  accountUpdate: ({ id, patch }) => {
    const a = world.accounts.find((x) => x.id === id);
    if (!a) fail("No such account", "notFound");
    if (patch.enabled != null) a.enabled = patch.enabled;
    if (patch.position != null) a.position = patch.position;
    void events.domainsChangedEvent.emit({ domains: ["accounts"] });
    return delay(structuredClone(a));
  },
  accountRemove: ({ id }) => {
    world.accounts = world.accounts.filter((a) => a.id !== id);
    void events.domainsChangedEvent.emit({ domains: ["accounts"] });
    return delay(null);
  },
  reposList: () => delay(structuredClone(world.repos)),
  repoUpdate: ({ id, patch }) => {
    const r = world.repos.find((x) => x.id === id);
    if (!r) fail("No such repo", "notFound");
    if (patch.pinned != null) r.pinned = patch.pinned;
    if (patch.muted != null) r.muted = patch.muted;
    if (patch.excluded != null) r.excluded = patch.excluded;
    if (patch.hue != null) r.hue = patch.hue < 0 ? null : patch.hue;
    if (patch.scope != null) r.scope = patch.scope;
    repoStats();
    void events.domainsChangedEvent.emit({ domains: ["repos"] });
    if (patch.scope != null) emitItems([], "sync");
    return delay(structuredClone(r));
  },
  repoAdd: ({ fullName }) => {
    if (!/^[\w.-]+\/[\w.-]+$/.test(fullName.trim()))
      fail("Use the owner/name form, like octocat/hello-world");
    const base = structuredClone(world.repos[0]!);
    const [owner = "", name = ""] = fullName.trim().split("/");
    const r = {
      ...base,
      id: world.repos.length + 1,
      owner,
      name,
      fullName: fullName.trim(),
      manual: true,
      affiliation: "manual" as const,
      openIssues: 0,
      openPrs: 0,
      closed: 0,
      unread: 0,
      pinned: false,
    };
    world.repos.push(r);
    void events.domainsChangedEvent.emit({ domains: ["repos"] });
    return delay(r, 700);
  },
  repoRemove: ({ id }) => {
    world.repos = world.repos.filter((r) => r.id !== id);
    void events.domainsChangedEvent.emit({ domains: ["repos"] });
    return delay(null);
  },
  reposRediscover: () => {
    void runSweep(false);
    return delay(null);
  },
  itemsQuery: ({ ctx, offset, limit }) => {
    const all = query(ctx);
    return delay({ items: all.slice(offset, offset + limit).map((i) => ({ ...i.s })), total: all.length });
  },
  itemsGet: ({ ids }) =>
    delay(
      ids
        .map((id) => byId.get(id))
        .filter(Boolean)
        .map((i) => ({ ...i!.s })),
    ),
  itemDetail: ({ id }) => {
    const i = byId.get(id);
    if (!i) fail("That item is no longer in the cache", "notFound");
    return delay(structuredClone(buildDetail(i)), 140);
  },
  itemRefresh: ({ id }) => {
    const i = byId.get(id);
    if (!i) fail("That item is no longer in the cache", "notFound");
    const d = buildDetail(i);
    d.syncedAt = now();
    details.set(id, d);
    return delay(structuredClone(d), 500);
  },
  itemSeen: ({ id }) => {
    const i = byId.get(id);
    if (!i || i.s.unread === "none") return delay(false);
    return delay(false);
  },
  counts: ({ ctx, chips }) => delay(counts(ctx, chips), 50),
  facets: ({ scope }) => {
    const its = world.items.filter((i) => visible(i) && scopeOk(i, scope) && i.s.state === "open");
    return delay({
      labels: facet(its.flatMap((i) => i.s.labels.map((l) => ({ value: l.name, color: l.color })))),
      authors: facet(its.map((i) => ({ value: i.s.author?.login ?? "ghost" }))),
      assignees: facet(its.flatMap((i) => i.s.assignees.map((a) => ({ value: a.login })))),
      owners: facet(its.map((i) => ({ value: i.s.repoFullName.split("/")[0] ?? "" }))),
      repos: facet(its.map((i) => ({ value: i.s.repoFullName }))),
      milestones: facet(its.filter((i) => i.s.milestone).map((i) => ({ value: i.s.milestone!.title }))),
    });
  },
  queryCheck: ({ q }) => ({ tokens: tokenize(q), errors: [] }),
  act: async ({ action }) => {
    const ids = action.type === "markQueryRead" ? query(action.ctx).map((i) => i.s.id) : [];
    const snap = snapshot(action.type === "markQueryRead" ? ids : actionIds(action));
    const affected = apply(action);
    repoStats();
    if (action.type === "comment" && action.body.startsWith("Refused:")) {
      const { itemId, body } = action;
      setTimeout(() => {
        const d = details.get(itemId);
        if (d) d.comments = d.comments.filter((c) => c.body !== body);
        void events.opEvent.emit({
          op: {
            opId: `op-${itemId}`,
            kind: "comment",
            state: "failed",
            itemIds: [itemId],
            error: "Commenting is limited to collaborators.",
            lostText: body,
            undoUntil: now(),
            createdAt: now(),
          },
        });
      }, 500);
    }
    await delay(null, 90);
    emitItems(
      affected,
      action.type === "markRead" ||
        action.type === "snooze" ||
        action.type === "markUnread" ||
        action.type === "unsnooze" ||
        action.type === "markQueryRead"
        ? "local"
        : "op",
    );
    const undoable = ![
      "comment",
      "editComment",
      "deleteComment",
      "merge",
      "review",
      "requestReviews",
      "react",
    ].includes(action.type);
    const token = undoable ? `u${++tokenSeq}` : null;
    const until = now() + settings.undoSeconds * 1000;
    if (token) undoJournal.set(token, { until, items: snap.items, detail: snap.detail });
    return { token, undoUntil: token ? until : null, ops: [], affected };
  },
  undo: ({ token }) => {
    const j = undoJournal.get(token);
    if (!j) return delay("tooLate" as const);
    undoJournal.delete(token);
    for (const it of j.items) {
      const cur = byId.get(it.s.id);
      if (cur) {
        cur.s = it.s;
        cur.involves = it.involves;
      }
    }
    for (const [id, d] of j.detail) {
      if (d) details.set(id, d);
      else details.delete(id);
    }
    repoStats();
    emitItems(
      j.items.map((i) => i.s.id),
      "undo",
    );
    return delay(j.until > now() ? ("undone" as const) : ("compensating" as const));
  },
  opsList: () => delay([]),
  createIssue: ({ input }) => {
    const repo =
      input.repoId != null
        ? world.repos.find((r) => r.id === input.repoId)
        : input.repoFullName
          ? trackRepo(input.repoFullName)
          : undefined;
    if (!repo) fail("Pick a repository first");
    if (!input.title.trim()) fail("The title can't be empty");
    const id = Math.max(...world.items.map((i) => i.s.id)) + 1;
    const number =
      Math.max(0, ...world.items.filter((i) => i.s.repoId === repo.id).map((i) => i.s.number)) + 1;
    const me = meFor(repo.host);
    const s: ItemSummary = {
      ...structuredClone(world.items[0]!.s),
      id,
      kind: "issue",
      repoId: repo.id,
      repoFullName: repo.fullName,
      repoHue: world.items.find((i) => i.s.repoId === repo.id)?.s.repoHue ?? 200,
      host: repo.host,
      number,
      title: input.title.trim(),
      url: `${repo.url}/issues/${number}`,
      state: "open",
      stateReason: null,
      author: actor(me),
      createdAt: now(),
      updatedAt: now(),
      closedAt: null,
      labels: [
        ...(world.labels.get(repo.id) ?? []).filter((l) => input.labels.includes(l.name)),
        ...(TEMPLATES[repo.fullName]?.templates.find((t) => t.name === input.template)?.labels ?? [])
          .filter((name) => !input.labels.includes(name))
          .map((name) => ({ name, color: "d73a4a", description: null })),
      ],
      assignees: input.assignees.map(actor),
      milestone: null,
      issueType: null,
      commentCount: 0,
      reactionCount: 0,
      lastActor: me,
      lastActivityAt: now(),
      snippet: input.body.slice(0, 140),
      unread: "none",
      newComments: 0,
      snoozedUntil: null,
      needsReply: false,
      mentioned: false,
      following: false,
      locked: false,
      can: accessOf(repo.permission, true),
      pr: null,
      parent: null,
      subIssues: null,
    };
    const seedItem: SeedItem = {
      s,
      involves: INV.AUTHOR,
      lastActorIsMe: true,
      seed: id * 7919,
      host: repo.host,
    };
    world.items.push(seedItem);
    byId.set(id, seedItem);
    repoStats();
    log("newItem", seedItem, me);
    emitItems([id], "op");
    return delay({ ...s }, 600);
  },
  assetUpload: ({ fullName, name }) => {
    const repo = world.repos.find((r) => r.fullName === fullName);
    if (!["write", "maintain", "admin"].includes(repo?.permission ?? "read"))
      fail(`GitHub only takes images from apps where you have write access to ${fullName}.`);
    if (name.startsWith("broken")) fail("GitHub returned 500: try again");
    uploadSeq += 1;
    return delay(
      `https://github.com/user-attachments/assets/00000000-0000-4000-8000-${String(uploadSeq).padStart(12, "0")}`,
      350,
    );
  },
  repoSearch: ({ host, text }) => {
    const q = text.trim().toLowerCase();
    if (q.length < 2) return delay([]);
    const h = host ?? "github.com";
    const ref = /^(?:https?:\/\/)?(?:[\w.-]+\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?(?:[/#?].*)?$/.exec(q)?.[1];
    const words = q.split(/\s+/).filter(Boolean);
    const known: RepoHit[] = world.repos
      .filter(
        (r) =>
          r.host === h &&
          words.every((w) => `${r.fullName} ${r.description ?? ""}`.toLowerCase().includes(w)),
      )
      .map((r) => ({
        host: r.host,
        fullName: r.fullName,
        description: r.description,
        stars: 40 + ((r.id * 37) % 400),
        isPrivate: r.isPrivate,
        isArchived: r.isArchived,
        hasIssues: r.hasIssues,
        permission: r.permission,
        repoId: r.id,
      }));
    const remote: RepoHit[] = CATALOGUE.filter(
      (c) =>
        h === "github.com" &&
        !known.some((k) => k.fullName === c.fullName) &&
        (ref
          ? c.fullName === ref
          : words.every((w) => `${c.fullName} ${c.description}`.toLowerCase().includes(w))),
    ).map((c) => ({
      host: "github.com",
      fullName: c.fullName,
      description: c.description,
      stars: c.stars,
      isPrivate: false,
      isArchived: false,
      hasIssues: true,
      permission: "read",
      repoId: world.repos.find((r) => r.fullName === c.fullName)?.id ?? null,
    }));
    const exact = [...known, ...remote].sort(
      (a, b) => Number(b.fullName.toLowerCase() === ref) - Number(a.fullName.toLowerCase() === ref),
    );
    return delay(exact.slice(0, 12), 260);
  },
  issueTemplates: ({ fullName }) => delay(structuredClone(TEMPLATES[fullName] ?? NO_TEMPLATES), 180),
  issuesSimilar: ({ fullName, text }) => {
    const terms = similarTerms(text);
    if (!terms.length) return delay([]);
    const local = world.items
      .filter((i) => i.s.repoFullName === fullName && i.s.kind === "issue")
      .map((i) => ({
        number: i.s.number,
        title: i.s.title,
        url: i.s.url,
        state: i.s.state,
        stateReason: i.s.stateReason,
        commentCount: i.s.commentCount,
        updatedAt: i.s.updatedAt,
        itemId: visible(i) ? i.s.id : null,
      }));
    const remote = (CATALOGUE.find((c) => c.fullName === fullName)?.issues ?? []).map((x) => ({
      ...x,
      url: `https://github.com/${fullName}/issues/${x.number}`,
      updatedAt: now() - x.ageDays * 86400000,
      itemId: world.items.find((i) => i.s.repoFullName === fullName && i.s.number === x.number)?.s.id ?? null,
    }));
    const scored = [...local, ...remote]
      .map((x) => ({ x, hits: terms.filter((t) => x.title.toLowerCase().includes(t)).length }))
      .filter((r) => r.hits > 0)
      .sort((a, b) => b.hits - a.hits || b.x.updatedAt - a.x.updatedAt)
      .slice(0, 6)
      .map((r) => r.x);
    return delay(scored, 320);
  },
  itemFollowLink: ({ link }) => {
    const m = /(?:github\.com\/)?([\w.-]+\/[\w.-]+)(?:\/(?:issues|pull)\/|#)(\d+)/.exec(link.trim()) ?? null;
    if (!m)
      fail("Paste a link to an issue or pull request, like github.com/owner/name/issues/12", "validation");
    const [, fullName = "", num = "0"] = m;
    const number = Number(num);
    let it = world.items.find(
      (i) => i.s.repoFullName.toLowerCase() === fullName.toLowerCase() && i.s.number === number,
    );
    if (!it) {
      const remote = CATALOGUE.find((c) => c.fullName === fullName)?.issues.find((x) => x.number === number);
      if (!remote) fail(`${fullName}#${number} was not found`, "notFound");
      const repo = trackRepo(fullName);
      it = addOutsideItem(repo, remote);
    }
    it.involves |= INV.FOLLOWING;
    it.s.following = true;
    repoStats();
    emitItems([it.s.id], "op");
    return delay(structuredClone(it.s), 420);
  },
  itemFollow: ({ id, on }) => {
    const it = byId.get(id);
    if (!it) fail("That item is no longer in the cache", "notFound");
    it.s.following = on;
    it.involves = on ? it.involves | INV.FOLLOWING : it.involves & ~INV.FOLLOWING;
    repoStats();
    emitItems([id], "op");
    return delay(visible(it) ? structuredClone(it.s) : null);
  },
  labelsList: ({ repoId }) => delay(structuredClone(world.labels.get(repoId) ?? [])),
  labelSave: ({ repoId, current, input }) => {
    const list = world.labels.get(repoId) ?? [];
    if (!input.name.trim()) fail("Labels need a name");
    const existing = list.find((l) => l.name === (current ?? input.name));
    if (existing) Object.assign(existing, input);
    else list.push({ ...input });
    world.labels.set(repoId, list);
    return delay({ ...input });
  },
  labelDelete: ({ repoId, name }) => {
    world.labels.set(
      repoId,
      (world.labels.get(repoId) ?? []).filter((l) => l.name !== name),
    );
    return delay(null);
  },
  issueTypesList: ({ repoId }) => {
    const repo = world.repos.find((r) => r.id === repoId);
    if (!repo || repo.owner === ME) return delay([]);
    return delay([
      { id: "IT_bug", name: "Bug", color: "red", description: "Something isn't working" },
      {
        id: "IT_feature",
        name: "Feature",
        color: "blue",
        description: "A request, idea or new functionality",
      },
      { id: "IT_task", name: "Task", color: "yellow", description: "A specific piece of work" },
    ]);
  },
  planQueue: ({ recipe }) => delay(orderQueue(recipe, queueItems(recipe)), 70),
  planBetween: ({ from, to }) => {
    if (!isDay(from) || !isDay(to)) fail("Days look like 2026-12-24");
    const items = world.items
      .filter((i) => visible(i) && i.s.plan?.day && i.s.plan.day >= from && i.s.plan.day <= to)
      .sort(
        (a, b) =>
          (a.s.plan?.day ?? "").localeCompare(b.s.plan?.day ?? "") ||
          (a.s.plan?.rank ?? 1e9) - (b.s.plan?.rank ?? 1e9) ||
          a.s.createdAt - b.s.createdAt,
      )
      .map((i) => structuredClone(i.s));
    return delay(items, 60);
  },
  planAuto: ({ recipe, horizonDays }) => {
    const order = orderQueue(recipe, queueItems(recipe))
      .groups.flatMap((g) => g.items)
      .filter((s) => !s.plan?.day)
      .map((s) => s.id);
    const t = todayDay();
    const load = new Map<string, number>();
    for (const i of world.items)
      if (i.s.state === "open" && i.s.plan?.day && i.s.plan.day >= t)
        load.set(i.s.plan.day, (load.get(i.s.plan.day) ?? 0) + 1);
    const out: PlanEntry[] = [];
    let next = 0;
    for (let d = 0; d < Math.max(1, Math.min(90, horizonDays)) && next < order.length; d++) {
      const day = addDays(t, d);
      if (!settings.planWorkdays.includes(weekday(day))) continue;
      for (let free = settings.planDailyLimit - (load.get(day) ?? 0); free > 0 && next < order.length; free--)
        out.push({ itemId: order[next++]!, day });
    }
    return delay(out, 90);
  },
  planRecipes: () => delay(structuredClone(recipes)),
  planRecipeSave: ({ recipe }) => {
    if (!recipe.name.trim()) fail("Give the order a name");
    const saved = {
      ...recipe,
      name: recipe.name.trim(),
      id: recipe.id || Math.max(0, ...recipes.map((r) => r.id)) + 1,
    };
    recipes = recipes.some((r) => r.id === saved.id)
      ? recipes.map((r) => (r.id === saved.id ? saved : r))
      : [...recipes, saved];
    return delay(structuredClone(saved));
  },
  planRecipeDelete: ({ id }) => {
    recipes = recipes.filter((r) => r.id !== id);
    return delay(null);
  },
  resetEverything: () => {
    sessionStorage.setItem("zis-mock-fresh", "1");
    return delay(null, 300);
  },
  noteSet: ({ itemId, body }) => {
    const i = byId.get(itemId);
    if (!i) fail("That item isn't in the cache", "notFound");
    const text = body.trimEnd();
    if (text) notes.set(itemId, text);
    else notes.delete(itemId);
    setPlan(i, {});
    const d = details.get(itemId);
    if (d) details.set(itemId, { ...d, note: text, summary: { ...i.s } });
    emitItems([itemId]);
    return delay(null, 40);
  },
  milestonesList: ({ repoId }) => delay(structuredClone(world.milestones.get(repoId) ?? [])),
  milestoneCreate: ({ repoId, input }) => {
    const list = world.milestones.get(repoId) ?? [];
    const m = {
      id: `MS_${repoId}_${list.length + 1}`,
      number: list.length + 1,
      title: input.title,
      state: "open" as const,
      dueOn: input.dueOn,
      description: input.description,
      openCount: 0,
      closedCount: 0,
    };
    list.push(m);
    world.milestones.set(repoId, list);
    return delay(m);
  },
  usersSearch: ({ repoId, query: q }) => {
    const repo = world.repos.find((r) => r.id === repoId);
    const people = [meFor(repo?.host ?? "github.com"), ...PEOPLE].filter(
      (p) => !q || p.includes(q.toLowerCase()),
    );
    return delay(people.map((login) => ({ login, name: null, avatarUrl: avatar(login) })));
  },
  prFiles: ({ itemId }) => {
    const i = byId.get(itemId);
    const n = i?.s.pr?.changedFiles ?? 2;
    const files = [
      "src/router/reload.rs",
      "src/router/mod.rs",
      "tests/reload.rs",
      "docs/config.md",
      "Cargo.toml",
      "src/config/load.rs",
      "src/lib.rs",
    ];
    return delay(
      files.slice(0, Math.min(n, files.length)).map((path, k) => ({
        path,
        previousPath: null,
        status: k === 2 ? ("added" as const) : ("modified" as const),
        additions: 4 + k * 3,
        deletions: k === 2 ? 0 : 2 + k,
        patch: path.endsWith(".md")
          ? "@@ -12,6 +12,10 @@ ## Reloading\n \n The router reloads its config on SIGHUP.\n-Handlers are kept between reloads.\n+Handlers from the old config are dropped once\n+their in-flight requests finish.\n+\n+Set `reload.drain_timeout` to cap how long that takes.\n \n ## Timeouts\n"
          : path.endsWith(".toml")
            ? '@@ -8,7 +8,7 @@ edition = "2024"\n [dependencies]\n-tokio = { version = "1.44", features = ["full"] }\n+tokio = { version = "1.47", features = ["full"] }\n serde = { version = "1", features = ["derive"] }\n'
            : `@@ -40,12 +40,18 @@ impl Router {\n     pub async fn reload(&self, cfg: Config) -> Result<()> {\n-        let handlers = self.handlers.clone();\n-        *self.config.write().await = cfg;\n-        self.install(handlers).await\n+        let old = std::mem::take(&mut *self.handlers.write().await);\n+        *self.config.write().await = cfg;\n+        self.install_fresh().await?;\n+        tokio::spawn(async move {\n+            drain(old, DRAIN_TIMEOUT).await;\n+        });\n+        Ok(())\n     }\n \n     fn install_fresh(&self) -> impl Future<Output = Result<()>> + '_ {\n`,
      })),
      300,
    );
  },
  markdownRender: ({ text }) => delay(renderMarkdown(text), 80),
  sweepNow: ({ full }) => {
    void runSweep(full);
    return delay(null, 20);
  },
  syncStatus: () => structuredClone(sync),
  overview: () => {
    const open = world.items.filter((i) => visible(i) && i.s.state === "open");
    const days = Array.from({ length: 182 }, (_, k) => {
      const d = new Date(now() - (181 - k) * 86400000);
      const day = d.toISOString().slice(0, 10);
      const inDay = (t: number | null) => t != null && new Date(t).toISOString().slice(0, 10) === day;
      return {
        day,
        opened: world.items.filter((i) => inDay(i.s.createdAt)).length,
        closed: world.items.filter((i) => inDay(i.s.closedAt)).length,
        activity: world.items.filter((i) => inDay(i.s.updatedAt)).length,
      };
    });
    const waiting = open
      .filter((i) => i.s.needsReply)
      .sort((a, b) => a.s.updatedAt - b.s.updatedAt)
      .slice(0, 6)
      .map((i) => ({
        item: {
          id: i.s.id,
          kind: i.s.kind,
          repoFullName: i.s.repoFullName,
          number: i.s.number,
          title: i.s.title,
          state: i.s.state,
          url: i.s.url,
        },
        since: i.s.updatedAt,
        repoHue: i.s.repoHue,
      }));
    return delay({
      unread: open.filter((i) => lensMatch(i, "inbox")).length,
      needsReply: open.filter((i) => lensMatch(i, "needsReply")).length,
      reviewRequested: open.filter((i) => lensMatch(i, "review")).length,
      assigned: open.filter((i) => lensMatch(i, "assigned")).length,
      openIssues: open.filter((i) => i.s.kind === "issue").length,
      openPrs: open.filter((i) => i.s.kind === "pr").length,
      stale: open.filter((i) => lensMatch(i, "stale")).length,
      closedRecent: world.items.filter((i) => i.s.closedAt && i.s.closedAt > now() - 7 * 86400000).length,
      reposTracked: world.repos.length,
      reposWithItems: world.repos.filter((r) => r.openIssues + r.openPrs > 0).length,
      scope: world.repos.map((r) => {
        const its = world.items.filter((i) => i.s.repoId === r.id);
        return {
          repoId: r.id,
          fullName: r.fullName,
          owner: r.owner,
          hue: r.hue ?? its[0]?.s.repoHue ?? 200,
          open: r.openIssues + r.openPrs,
          unread: r.unread,
          lastActivityAt: its.reduce((m, i) => Math.max(m, i.s.updatedAt), 0) || null,
        };
      }),
      days,
      waiting,
    });
  },
  activity: ({ filter }) => {
    let list = activityLog;
    if (filter.kinds.length) list = list.filter((e) => filter.kinds.includes(e.kind));
    if (filter.mentionsOnly) list = list.filter((e) => e.mentionsMe);
    if (filter.beforeId != null) list = list.filter((e) => e.id < filter.beforeId!);
    return delay([...list].sort((a, b) => b.at - a.at).slice(0, filter.limit));
  },
  viewsList: () => delay(structuredClone(views)),
  viewSave: ({ view }) => {
    const v = { ...view, id: view.id || `v${Date.now()}` };
    views = [...views.filter((x) => x.id !== v.id), v].sort((a, b) => a.position - b.position);
    void events.domainsChangedEvent.emit({ domains: ["views"] });
    return delay(v);
  },
  viewDelete: ({ id }) => {
    views = views.filter((v) => v.id !== id);
    void events.domainsChangedEvent.emit({ domains: ["views"] });
    return delay(null);
  },
  boardsList: () => delay(structuredClone(boards)),
  boardSave: ({ board }) => {
    const b = { ...board, id: board.id || `b${Date.now()}` };
    boards = [...boards.filter((x) => x.id !== b.id), b].sort((a, c) => a.position - c.position);
    void events.domainsChangedEvent.emit({ domains: ["boards"] });
    return delay(b);
  },
  boardDelete: ({ id }) => {
    boards = boards.filter((b) => b.id !== id);
    void events.domainsChangedEvent.emit({ domains: ["boards"] });
    return delay(null);
  },
  boardData: ({ board }) => delay({ board, columns: boardColumns(board) }, 120),
  snippetsList: () => delay(structuredClone(snippets)),
  snippetSave: ({ snippet }) => {
    const s = { ...snippet, id: snippet.id || `s${Date.now()}`, updatedAt: now() };
    snippets = [...snippets.filter((x) => x.id !== s.id), s].sort((a, b) => a.position - b.position);
    void events.domainsChangedEvent.emit({ domains: ["snippets"] });
    return delay(s);
  },
  snippetDelete: ({ id }) => {
    snippets = snippets.filter((s) => s.id !== id);
    void events.domainsChangedEvent.emit({ domains: ["snippets"] });
    return delay(null);
  },
  snippetExpand: ({ body, itemId }) => {
    const i = itemId != null ? byId.get(itemId) : undefined;
    let out = body.replaceAll("{{date}}", new Date().toISOString().slice(0, 10));
    if (i) {
      out = out
        .replaceAll("{{author}}", i.s.author ? `@${i.s.author.login}` : "")
        .replaceAll("{{repo}}", i.s.repoFullName)
        .replaceAll("{{number}}", String(i.s.number))
        .replaceAll("{{title}}", i.s.title)
        .replaceAll("{{me}}", `@${meFor(i.host)}`);
    }
    return delay(out, 30);
  },
  rulesList: () => delay(structuredClone(rules)),
  ruleSave: ({ rule }) => {
    const r = { ...rule, id: rule.id || `r${Date.now()}` };
    rules = [...rules.filter((x) => x.id !== r.id), r].sort((a, b) => a.position - b.position);
    void events.domainsChangedEvent.emit({ domains: ["rules"] });
    return delay(r);
  },
  ruleDelete: ({ id }) => {
    rules = rules.filter((r) => r.id !== id);
    void events.domainsChangedEvent.emit({ domains: ["rules"] });
    return delay(null);
  },
  ruleDryRun: ({ rule }) => {
    const bad = tokenize(rule.query).find((t) => !t.valid);
    if (bad)
      return delay({ count: 0, sample: [], error: `${bad.value} isn't a filter this app understands` });
    const hits = query({ scope: rule.scope, lens: "all", q: `${rule.query} is:open` });
    return delay(
      { count: hits.length, sample: hits.slice(0, 10).map((i) => ({ ...i.s })), error: null },
      160,
    );
  },
  settingsGet: () => delay(structuredClone(settings)),
  settingsSet: ({ settings: next }) => {
    const rescoped = next.outsideOnlyMine != null && next.outsideOnlyMine !== settings.outsideOnlyMine;
    Object.assign(settings, next);
    if (rescoped) {
      repoStats();
      emitItems([], "sync");
      void events.domainsChangedEvent.emit({ domains: ["repos"] });
    }
    void events.domainsChangedEvent.emit({ domains: ["settings"] });
    return delay(structuredClone(settings));
  },
  historyRebuild: () => delay(null),
  settingsExport: () =>
    delay(JSON.stringify({ version: 1, settings, views, snippets, rules, boards }, null, 2)),
  settingsImport: () => delay(null),
  notifyTest: () => {
    void events.noticeEvent.emit({
      title: "Notifications work",
      body: "This is how replies, new issues and review requests will reach you.",
      itemId: null,
      section: "settings",
    });
  },
};

function actionIds(action: Action): number[] {
  switch (action.type) {
    case "markQueryRead":
      return [];
    case "comment":
    case "editComment":
    case "deleteComment":
    case "react":
    case "editItem":
    case "review":
    case "merge":
    case "readyForReview":
    case "requestReviews":
      return [action.itemId];
    case "subIssue":
      return [action.parentId, action.childId];
    case "planDays":
      return action.entries.map((e) => e.itemId);
    default:
      return action.ids;
  }
}

export function install() {
  (window as { __ZIS_MOCK__?: boolean }).__ZIS_MOCK__ = true;
  mockCommands(handlers);
  setInterval(() => {
    if (!sweeping && sync.nextAt && sync.nextAt < now()) void runSweep(false);
  }, 5000);
}
