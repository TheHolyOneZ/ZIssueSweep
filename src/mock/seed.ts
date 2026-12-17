import type { Account, Actor, ItemDetail, ItemSummary, Label, Milestone, Repo } from "@/bindings";

export interface Fixture {
  me: Record<string, string>;
  accounts: Account[];
  repos: Repo[];
  labels: Record<string, Label[]>;
  milestones: Record<string, Milestone[]>;
  items: { s: ItemSummary; involves: number; lastActorIsMe: boolean; host: string }[];
  details: Record<string, ItemDetail>;
}

export const fixture: Fixture | null = (globalThis as { __ZIS_FIXTURE__?: Fixture }).__ZIS_FIXTURE__ ?? null;

function fixtureWorld(fx: Fixture): World {
  const byRepo = <T>(m: Record<string, T[]>) => new Map(Object.entries(m).map(([k, v]) => [Number(k), v]));
  return {
    accounts: fx.accounts,
    repos: fx.repos,
    labels: byRepo(fx.labels),
    milestones: byRepo(fx.milestones),
    items: fx.items.map((it) => ({ ...it, seed: it.s.id })),
  };
}

export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_000) / 1_000_000;
  };
}

export const ME = "ezra-vale";
export const ME_GHE = "ezra";
export const GHE = "git.harbor.internal";

function hash(s: string) {
  let h = 0x811c9dc5;
  for (const ch of s.toLowerCase()) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export function hueOf(name: string) {
  return hash(name) % 360;
}

export function avatar(login: string): string {
  const h = hueOf(login);
  const initials = login
    .replace(/\[bot\]$/, "")
    .split(/[-_]/)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("")
    .slice(0, 2);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="hsl(${h} 34% 30%)"/><text x="20" y="25.5" font-family="sans-serif" font-size="15" font-weight="700" fill="hsl(${h} 60% 86%)" text-anchor="middle">${initials}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const actor = (login: string): Actor => ({ login, avatarUrl: avatar(login) });

export const PEOPLE = [
  "bytewolf",
  "mira-chen",
  "kofi-adu",
  "lena-park",
  "sato-r",
  "dmitri-v",
  "priya-n",
  "jonas-h",
  "ana-lucia",
  "tobi-o",
  "wren-k",
  "olu-b",
];
const BOTS = ["renovate[bot]", "dependabot[bot]"];

interface RepoSeed {
  owner: string;
  name: string;
  desc: string;
  host?: string;
  issues: number;
  prs: number;
  aff: Repo["affiliation"];
  perm: Repo["permission"];
  priv?: boolean;
  archived?: boolean;
}

const REPOS: RepoSeed[] = [
  {
    owner: "zcore-labs",
    name: "welcome-router",
    desc: "Routes new members to the right channels",
    issues: 34,
    prs: 9,
    aff: "member",
    perm: "admin",
  },
  {
    owner: "zcore-labs",
    name: "trivia-router",
    desc: "Question rotation and scoring service",
    issues: 26,
    prs: 6,
    aff: "member",
    perm: "maintain",
  },
  {
    owner: "zcore-labs",
    name: "anti-toolkit",
    desc: "Moderation toolkit for large servers",
    issues: 41,
    prs: 12,
    aff: "member",
    perm: "admin",
  },
  {
    owner: "zcore-labs",
    name: "zcore-gateway",
    desc: "Edge gateway and rate limiter",
    issues: 22,
    prs: 7,
    aff: "member",
    perm: "write",
  },
  {
    owner: "zcore-labs",
    name: "zcore-cli",
    desc: "Command line client",
    issues: 18,
    prs: 5,
    aff: "member",
    perm: "write",
  },
  {
    owner: "zcore-labs",
    name: "docs-site",
    desc: "Documentation website",
    issues: 12,
    prs: 8,
    aff: "member",
    perm: "write",
  },
  {
    owner: "zcore-labs",
    name: "ui-kit",
    desc: "Shared interface components",
    issues: 15,
    prs: 4,
    aff: "member",
    perm: "maintain",
  },
  {
    owner: "zcore-labs",
    name: "metrics-agent",
    desc: "Collects service metrics",
    issues: 9,
    prs: 3,
    aff: "member",
    perm: "write",
  },
  {
    owner: "zcore-labs",
    name: "queue-worker",
    desc: "Background job runner",
    issues: 11,
    prs: 2,
    aff: "member",
    perm: "write",
  },
  {
    owner: "zcore-labs",
    name: "auth-service",
    desc: "Sessions and tokens",
    issues: 14,
    prs: 4,
    aff: "member",
    perm: "admin",
    priv: true,
  },
  {
    owner: "zcore-labs",
    name: "status-page",
    desc: "Public status page",
    issues: 4,
    prs: 1,
    aff: "member",
    perm: "write",
  },
  {
    owner: "lumen-tools",
    name: "lumen",
    desc: "A fast static site generator",
    issues: 38,
    prs: 11,
    aff: "collaborator",
    perm: "maintain",
  },
  {
    owner: "lumen-tools",
    name: "lumen-vscode",
    desc: "Editor extension for Lumen",
    issues: 17,
    prs: 4,
    aff: "collaborator",
    perm: "write",
  },
  {
    owner: "lumen-tools",
    name: "lumen-docs",
    desc: "Guides and API reference",
    issues: 8,
    prs: 3,
    aff: "collaborator",
    perm: "write",
  },
  {
    owner: "lumen-tools",
    name: "shader-park",
    desc: "Playground for fragment shaders",
    issues: 13,
    prs: 2,
    aff: "contributor",
    perm: "read",
  },
  {
    owner: "lumen-tools",
    name: "color-math",
    desc: "Color space conversions",
    issues: 6,
    prs: 2,
    aff: "contributor",
    perm: "read",
  },
  {
    owner: "lumen-tools",
    name: "font-forge",
    desc: "Subsetting and hinting pipeline",
    issues: 7,
    prs: 1,
    aff: "collaborator",
    perm: "triage",
  },
  {
    owner: "ezra-vale",
    name: "dotfiles-sync",
    desc: "Keeps my machines in step",
    issues: 5,
    prs: 2,
    aff: "owner",
    perm: "admin",
  },
  {
    owner: "ezra-vale",
    name: "radar-notes",
    desc: "Notes on signal processing",
    issues: 3,
    prs: 0,
    aff: "owner",
    perm: "admin",
  },
  {
    owner: "ezra-vale",
    name: "tiny-tally",
    desc: "Counter for the terminal",
    issues: 6,
    prs: 1,
    aff: "owner",
    perm: "admin",
  },
  {
    owner: "ezra-vale",
    name: "pocket-kanban",
    desc: "A kanban board in one file",
    issues: 4,
    prs: 1,
    aff: "owner",
    perm: "admin",
    archived: true,
  },
  {
    owner: "harbor-ops",
    name: "deploy-bot",
    desc: "Chat-driven deploys",
    host: GHE,
    issues: 19,
    prs: 6,
    aff: "member",
    perm: "write",
    priv: true,
  },
  {
    owner: "harbor-ops",
    name: "infra-runbooks",
    desc: "Runbooks for on-call",
    host: GHE,
    issues: 10,
    prs: 3,
    aff: "member",
    perm: "write",
    priv: true,
  },
  {
    owner: "harbor-ops",
    name: "payments-ledger",
    desc: "Double-entry ledger service",
    host: GHE,
    issues: 16,
    prs: 5,
    aff: "member",
    perm: "maintain",
    priv: true,
  },
  {
    owner: "harbor-ops",
    name: "k8s-charts",
    desc: "Helm charts",
    host: GHE,
    issues: 8,
    prs: 4,
    aff: "member",
    perm: "write",
    priv: true,
  },
  {
    owner: "harbor-ops",
    name: "oncall-rota",
    desc: "Rotation scheduler",
    host: GHE,
    issues: 5,
    prs: 1,
    aff: "member",
    perm: "write",
    priv: true,
  },
];

export const BASE_LABELS: Label[] = [
  { name: "bug", color: "d73a4a", description: "Something isn't working" },
  { name: "enhancement", color: "a2eeef", description: "New feature or request" },
  { name: "documentation", color: "0075ca", description: "Improvements or additions to documentation" },
  { name: "good first issue", color: "7057ff", description: "Good for newcomers" },
  { name: "question", color: "d876e3", description: "Further information is requested" },
  { name: "needs triage", color: "fbca04", description: "Not looked at yet" },
  { name: "p1", color: "b60205", description: "Fix this week" },
  { name: "performance", color: "f9a03f", description: null },
  { name: "security", color: "ee0701", description: null },
  { name: "dependencies", color: "0366d6", description: "Pull requests that update a dependency" },
  { name: "wontfix", color: "ffffff", description: "This will not be worked on" },
];

const AREAS = [
  "router",
  "cache",
  "auth",
  "cli",
  "config",
  "parser",
  "scheduler",
  "webhooks",
  "metrics",
  "storage",
  "ui",
  "docs",
  "build",
  "api",
];
const ISSUE_TITLES = [
  "Memory leak when {area} reloads under load",
  "Allow disabling {area} per role",
  "{Area} crashes on empty config file",
  "Support custom timeouts in {area}",
  "Document the {area} retry behaviour",
  "Flaky test in {area} on Windows",
  "Add metrics for {area} queue depth",
  "{Area}: error message is unclear when the token expires",
  "Race between {area} shutdown and in-flight requests",
  "Make {area} respect NO_COLOR",
  "Panic: index out of range in {area}",
  "{Area} ignores the --quiet flag",
  "Slow startup with more than 500 entries in {area}",
  "Export {area} events as JSON",
  "Dark mode contrast in {area} settings",
  "Upgrade guide for the new {area} format",
  "Duplicate notifications from {area}",
  "Rate limit headers missing from {area} responses",
  "Typo in {area} help text",
  "Ability to pause {area} without restarting",
];
const PR_TITLES = [
  "Fix {area} reload leak",
  "Add per-role toggle for {area}",
  "Refactor {area} into smaller modules",
  "Speed up {area} startup",
  "Handle expired tokens in {area}",
  "Bump {dep} from {v1} to {v2}",
  "Docs: explain {area} retries",
  "Add JSON output to {area}",
  "Stop {area} from double-sending",
  "Test {area} shutdown ordering",
];
const DEPS = [
  "serde",
  "tokio",
  "reqwest",
  "vite",
  "typescript",
  "eslint",
  "clap",
  "rusqlite",
  "react",
  "zod",
];

const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

export interface SeedItem {
  s: ItemSummary;
  involves: number;
  lastActorIsMe: boolean;
  seed: number;
  host: string;
}

export interface World {
  accounts: Account[];
  repos: Repo[];
  labels: Map<number, Label[]>;
  milestones: Map<number, Milestone[]>;
  items: SeedItem[];
}

export const INV = {
  AUTHOR: 1,
  ASSIGNED: 2,
  MENTIONED: 4,
  REVIEW: 16,
  COMMENTED: 64,
  PARTICIPATING: 256,
  FOLLOWING: 512,
};

export function accessOf(permission: Repo["permission"], author: boolean): ItemSummary["can"] {
  const triage = permission !== "read";
  return {
    comment: true,
    triage,
    write: triage && permission !== "triage",
    close: triage || author,
    reopen: triage || author,
  };
}

export function buildWorld(now = Date.now()): World {
  if (fixture) return fixtureWorld(fixture);
  const r = rng(20261201);
  const pick = <T>(arr: T[]) => arr[Math.floor(r() * arr.length)] as T;
  const accounts: Account[] = [
    {
      id: 1,
      host: "github.com",
      login: ME,
      name: "Ezra Vale",
      avatarUrl: avatar(ME),
      kind: "oauth",
      scopes: ["repo", "read:org", "notifications"],
      notificationsOk: true,
      enabled: true,
      storage: "keychain",
      lastError: null,
      signedOut: false,
      rate: { remaining: 4612, limit: 5000, resetAt: now + 38 * 60_000 },
      position: 0,
    },
    {
      id: 2,
      host: GHE,
      login: ME_GHE,
      name: "Ezra Vale",
      avatarUrl: avatar("ezra"),
      kind: "pat",
      scopes: ["repo", "read:org"],
      notificationsOk: false,
      enabled: true,
      storage: "keychain",
      lastError: null,
      signedOut: false,
      rate: { remaining: 4980, limit: 5000, resetAt: now + 51 * 60_000 },
      position: 1,
    },
  ];
  const repos: Repo[] = [];
  const labels = new Map<number, Label[]>();
  const milestones = new Map<number, Milestone[]>();
  const items: SeedItem[] = [];
  let itemId = 1;
  REPOS.forEach((seed, idx) => {
    const id = idx + 1;
    const host = seed.host ?? "github.com";
    const fullName = `${seed.owner}/${seed.name}`;
    const repoLabels = [...BASE_LABELS, { name: `area: ${pick(AREAS)}`, color: "c5def5", description: null }];
    labels.set(id, repoLabels);
    const ms: Milestone[] =
      seed.issues > 10
        ? [
            {
              id: `MS_${id}_1`,
              number: 1,
              title: "v1.4",
              state: "open",
              dueOn: now + 12 * 86400000,
              description: null,
              openCount: 0,
              closedCount: 0,
            },
            {
              id: `MS_${id}_2`,
              number: 2,
              title: "v2.0",
              state: "open",
              dueOn: null,
              description: "Breaking changes",
              openCount: 0,
              closedCount: 0,
            },
          ]
        : [];
    milestones.set(id, ms);
    const me = host === GHE ? ME_GHE : ME;
    const pushed = now - Math.floor(r() * 40) * 86400000 - Math.floor(r() * 86400000);
    const repo: Repo = {
      id,
      host,
      owner: seed.owner,
      name: seed.name,
      fullName,
      description: seed.desc,
      url: `https://${host}/${fullName}`,
      isPrivate: !!seed.priv,
      isArchived: !!seed.archived,
      isFork: false,
      hasIssues: true,
      pushedAt: pushed,
      access: [{ accountId: host === GHE ? 2 : 1, affiliation: seed.aff, permission: seed.perm }],
      affiliation: seed.aff,
      permission: seed.perm,
      pinned: ["welcome-router", "lumen", "anti-toolkit"].includes(seed.name),
      muted: seed.name === "status-page",
      excluded: false,
      manual: false,
      present: true,
      hue: null,
      scope: "auto",
      onlyMine: false,
      openIssues: 0,
      openPrs: 0,
      closed: 0,
      unread: 0,
      activeAt: null,
      lastSyncedAt: now - 4 * 60_000,
      history: "done",
      error: seed.name === "font-forge" ? "Resource not accessible by integration" : null,
    };
    repos.push(repo);
    const makeItem = (kind: "issue" | "pr", number: number) => {
      const area = pick(AREAS);
      const tpl = kind === "issue" ? pick(ISSUE_TITLES) : pick(PR_TITLES);
      const dep = pick(DEPS);
      const bot = kind === "pr" && tpl.startsWith("Bump");
      const title = tpl
        .replace("{area}", area)
        .replace("{Area}", cap(area))
        .replace("{dep}", dep)
        .replace("{v1}", `${1 + Math.floor(r() * 3)}.${Math.floor(r() * 9)}.0`)
        .replace("{v2}", `${4 + Math.floor(r() * 3)}.${Math.floor(r() * 9)}.1`);
      const age = Math.floor(r() ** 1.8 * 380 * 86400000);
      const createdAt = now - age;
      const updatedAt = Math.min(now - 60_000, createdAt + Math.floor(r() * Math.min(age, 30 * 86400000)));
      const openRoll = r();
      const state = openRoll < 0.62 ? "open" : kind === "pr" && openRoll < 0.85 ? "merged" : "closed";
      const authorMe = r() < 0.16;
      const author = bot ? pick(BOTS) : authorMe ? me : pick(PEOPLE);
      const assigned = r() < 0.18;
      const mentioned = r() < 0.1;
      const reviewReq = kind === "pr" && r() < 0.32 && !authorMe;
      let involves = 0;
      if (authorMe) involves |= INV.AUTHOR;
      if (assigned) involves |= INV.ASSIGNED;
      if (mentioned) involves |= INV.MENTIONED;
      if (reviewReq) involves |= INV.REVIEW;
      const commentCount = Math.floor(r() ** 2 * 24);
      const recent = now - updatedAt < 9 * 86400000;
      const unreadRoll = r();
      const unread =
        state === "open" && recent && unreadRoll < 0.6
          ? unreadRoll < 0.2
            ? "new"
            : unreadRoll < 0.5
              ? "comments"
              : "updated"
          : "none";
      const lastActor = commentCount ? (r() < 0.25 ? me : pick(PEOPLE)) : author;
      const itemLabels: Label[] = [];
      const nl = bot ? 1 : Math.floor(r() * 3.2);
      if (bot) itemLabels.push(repoLabels.find((l) => l.name === "dependencies")!);
      else
        for (let k = 0; k < nl; k++) {
          const l = pick(repoLabels.filter((x) => x.name !== "dependencies"));
          if (!itemLabels.includes(l)) itemLabels.push(l);
        }
      const assignees: Actor[] = [];
      if (assigned) assignees.push(actor(me));
      if (r() < 0.25) assignees.push(actor(pick(PEOPLE)));
      const milestone = ms.length && r() < 0.3 ? pick(ms) : null;
      const checks =
        kind === "pr"
          ? (pick(["success", "success", "success", "failure", "pending"]) as
              | "success"
              | "failure"
              | "pending")
          : null;
      const decision =
        kind === "pr"
          ? pick(["approved", "reviewRequired", "reviewRequired", "changesRequested", null] as const)
          : null;
      const s: ItemSummary = {
        id: itemId,
        kind,
        repoId: id,
        repoFullName: fullName,
        repoHue: hueOf(fullName),
        host,
        number,
        title,
        url: `https://${host}/${fullName}/${kind === "pr" ? "pull" : "issues"}/${number}`,
        state,
        stateReason: state === "closed" ? (r() < 0.8 ? "completed" : "notPlanned") : null,
        author: actor(author),
        createdAt,
        updatedAt,
        closedAt: state === "open" ? null : updatedAt,
        labels: itemLabels,
        assignees,
        milestone: milestone ? { id: milestone.id, number: milestone.number, title: milestone.title } : null,
        issueType: kind === "issue" && r() < 0.2 ? { id: "IT_bug", name: "Bug", color: "red" } : null,
        commentCount,
        reactionCount: Math.floor(r() ** 3 * 14),
        lastActor,
        lastActivityAt: updatedAt,
        snippet: "",
        unread,
        newComments: unread === "comments" ? 1 + Math.floor(r() * 4) : 0,
        snoozedUntil: state === "open" && r() < 0.04 ? now + Math.floor(r() * 5 + 1) * 86400000 : null,
        needsReply: false,
        mentioned,
        following: false,
        locked: false,
        can: accessOf(seed.perm, authorMe),
        pr:
          kind === "pr"
            ? {
                draft: r() < 0.14,
                reviewDecision: decision,
                checks,
                mergeable: r() < 0.88 ? "mergeable" : "conflicting",
                reviewRequestedMe: reviewReq,
                additions: Math.floor(r() ** 2 * 900) + 2,
                deletions: Math.floor(r() ** 2 * 400),
                changedFiles: 1 + Math.floor(r() * 14),
                headRef: bot
                  ? `renovate/${dep}-${Math.floor(r() * 9)}.x`
                  : `${pick(PEOPLE)}/${area}-${pick(["fix", "speedup", "refactor", "toggle"])}`,
                baseRef: "main",
              }
            : null,
        parent: null,
        subIssues: kind === "issue" && r() < 0.06 ? { total: 4, completed: Math.floor(r() * 4) } : null,
        plan: null,
      };
      s.needsReply =
        state === "open" &&
        !authorMe &&
        lastActor !== me &&
        commentCount > 0 &&
        seed.perm !== "read" &&
        r() < 0.5;
      if (state === "open" && authorMe && kind === "issue" && commentCount > 0 && lastActor !== me)
        s.needsReply = true;
      s.snippet = snippetFor(s, r);
      items.push({ s, involves, lastActorIsMe: lastActor === me, seed: Math.floor(r() * 1e9), host });
      itemId++;
    };
    let n = 1;
    const total = seed.issues + seed.prs;
    const kinds: ("issue" | "pr")[] = [];
    for (let k = 0; k < seed.issues; k++) kinds.push("issue");
    for (let k = 0; k < seed.prs; k++) kinds.push("pr");
    kinds.sort(() => r() - 0.5);
    for (const kind of kinds.slice(0, total)) makeItem(kind, n++ + Math.floor(r() * 3));
  });
  const park = repos.find((x) => x.name === "shader-park");
  const shut = items.find((i) => i.s.repoId === park?.id && i.s.kind === "issue" && i.s.state === "closed");
  if (shut) {
    shut.s.title = "Exported shaders lose their alpha channel";
    shut.s.author = actor(ME);
    shut.s.stateReason = "notPlanned";
    shut.involves |= INV.AUTHOR;
    shut.s.can = { ...accessOf("read", true), reopen: false };
  }
  return { accounts, repos, labels, milestones, items };
}

function snippetFor(s: ItemSummary, r: () => number): string {
  const lines = [
    "Steps to reproduce: start the service with the default config, wait a minute, then send a reload.",
    "This started after the last release. Rolling back fixes it.",
    "Would be great to have this behind a flag so we can roll it out gradually.",
    "I can open a PR if someone points me at the right module.",
    "Logs attached below. The second request never returns.",
    "We hit this in production twice this week.",
    "Is this expected? The docs say it should retry three times.",
    "Small change, but it saves a round trip on every request.",
  ];
  if (s.kind === "pr" && s.title.startsWith("Bump"))
    return "Bumps the dependency. Release notes and changelog are linked below.";
  return lines[Math.floor(r() * lines.length)] ?? "";
}
