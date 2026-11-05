import type { Actor } from "@/bindings/Actor";
import type { Comment } from "@/bindings/Comment";
import type { Label } from "@/bindings/Label";
import type { ReactionGroup } from "@/bindings/ReactionGroup";
import type { Repo } from "@/bindings/Repo";
import type { TimelineEvent } from "@/bindings/TimelineEvent";
import { REACTIONS } from "../emoji";

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const VIEWER = "TheHolyOneZ";

const OWNERS = [
  { login: VIEWER, kind: "owner" as const, weight: 9 },
  { login: "zcore-labs", kind: "member" as const, weight: 4 },
  { login: "nightshift-dev", kind: "member" as const, weight: 3 },
  { login: "aurora-cogs", kind: "member" as const, weight: 3 },
  { login: "pixelforge", kind: "collaborator" as const, weight: 2 },
  { login: "emberkit", kind: "contributor" as const, weight: 2 },
  { login: "loomworks", kind: "contributor" as const, weight: 1 },
];

const NAME_A = [
  "discord",
  "z",
  "music",
  "ticket",
  "mod",
  "level",
  "economy",
  "welcome",
  "giveaway",
  "poll",
  "audit",
  "starboard",
  "reaction",
  "voice",
  "anti",
  "auto",
  "cog",
  "slash",
  "embed",
  "shard",
  "guild",
  "role",
  "verify",
  "stats",
  "reminder",
  "karma",
  "trivia",
  "logger",
  "backup",
  "status",
];
const NAME_B = [
  "cogs",
  "bot",
  "suite",
  "system",
  "kit",
  "engine",
  "core",
  "toolkit",
  "dash",
  "api",
  "relay",
  "sync",
  "hub",
  "manager",
  "tracker",
  "framework",
  "gateway",
  "utils",
  "panel",
  "cli",
  "lite",
  "pro",
  "worker",
  "router",
];
const LANG_DESC = [
  "Modular cogs for discord.py bots",
  "A fast, typed Discord framework",
  "Self-hosted dashboard for guild owners",
  "Ticketing with transcripts and SLAs",
  "Moderation toolkit with auto-actions",
  "Music playback with Lavalink support",
  "Economy and leveling done right",
  "Rust gateway client with sharding",
  null,
];

export const LABELS: Omit<Label, "id">[] = [
  { name: "bug", color: "d73a4a", description: "Something isn't working" },
  { name: "enhancement", color: "a2eeef", description: "New feature or request" },
  {
    name: "documentation",
    color: "0075ca",
    description: "Improvements or additions to documentation",
  },
  { name: "good first issue", color: "7057ff", description: "Good for newcomers" },
  { name: "help wanted", color: "008672", description: "Extra attention is needed" },
  { name: "question", color: "d876e3", description: "Further information is requested" },
  { name: "priority: high", color: "b60205", description: null },
  { name: "priority: low", color: "c2e0c6", description: null },
  { name: "performance", color: "f9d0c4", description: null },
  { name: "security", color: "ee0701", description: null },
  { name: "needs triage", color: "fbca04", description: null },
  { name: "ui", color: "c5def5", description: null },
  { name: "breaking change", color: "5319e7", description: null },
  { name: "duplicate", color: "cfd3d7", description: "This issue or pull request already exists" },
  { name: "wontfix", color: "ffffff", description: "This will not be worked on" },
];

export const USERS = [
  "bytewolf",
  "n0va",
  "kairo",
  "mira-ts",
  "quietfox",
  "ollie-k",
  "sunpark",
  "dex",
  "hexagon",
  "voltz",
  "lumen",
  "rin-a",
  "cobalt",
  "ashgrey",
  "pyrite",
  "jun0",
  "maple",
  "tidal",
  "orbitz",
  "fennec",
  "dependabot[bot]",
  "renovate[bot]",
];

const SUBJECTS = [
  "slash commands",
  "the music cog",
  "ticket transcripts",
  "voice reconnects",
  "the leveling cog",
  "embed builder",
  "auto-moderation",
  "the giveaway timer",
  "reaction roles",
  "sharding",
  "the dashboard login",
  "rate limit handling",
  "the starboard",
  "audit log sync",
  "welcome images",
  "button interactions",
  "select menus",
  "context menus",
  "the economy shop",
  "the poll cog",
  "webhook relays",
  "backup restore",
  "the CLI installer",
  "hybrid commands",
  "localization",
];
const TEMPLATES = [
  "Crash when {s} receive an empty payload",
  "{S} time out after the 3s interaction window",
  "Add support for {s} in DMs",
  "Memory leak in {s} after long uptime",
  "{S} ignore the guild prefix override",
  "Docs: clarify how {s} handle permissions",
  "429 Too Many Requests from {s}",
  "Feature request: per-channel config for {s}",
  "Regression in 2.4: {s} no longer sync",
  "Typing hints are wrong for {s}",
  "Allow disabling {s} per role",
  "Unicode emoji break {s}",
  "{S} should respect the locale setting",
  "Race condition between {s} and cache warmup",
  "Improve error message when {s} fail",
  "Migrate {s} to app_commands",
  "Make {s} configurable from the dashboard",
  "{S} double-fire on reconnect",
];
const BODIES = [
  '### Steps to reproduce\n1. Load the cog\n2. Run the command in a busy guild\n3. Wait a few minutes\n\n### Expected\nIt keeps working.\n\n### Actual\n```py\nTraceback (most recent call last):\n  File "cogs/core.py", line 214, in on_interaction\n    await self.bot.process(payload)\ndiscord.errors.NotFound: 404 Unknown interaction\n```\nRunning `discord.py 2.4.0` on Python 3.12.',
  "It would be really helpful if this could be toggled per guild. Right now we have to fork the repo to change it.\n\n- [ ] config option\n- [ ] dashboard toggle\n- [x] docs",
  "Seeing this on **Windows 11** and **Ubuntu 24.04**. Happens roughly once a day, logs attached below.\n\n> Possibly related to the gateway resume changes.",
  "Small one: the README says `!setup` but the command is `/setup` since the slash migration.",
  "We hit the global rate limit when 30+ guilds trigger it at once. Maybe a bucket queue would help? Happy to open a PR.",
  "Not sure if this is a bug or intended. @{viewer} could you take a look when you get a chance?",
];
const COMMENTS = [
  "Can confirm, same here on the latest release.",
  "Thanks for the report! Could you share your config (minus tokens)?",
  "I have a fix locally, will open a PR tonight.",
  "This looks like the same root cause as the reconnect issue.",
  "Bumping this, it's hitting our production bot daily.",
  "@{viewer} any update on this? Happy to help test.",
  "Tried the workaround from above and it works 👍",
  "I think we should gate this behind a feature flag first.",
  "```py\nawait interaction.response.defer(thinking=True)\n```\nDeferring first fixes it for me.",
  "Closing my duplicate in favor of this one.",
];

export interface MockIssue {
  id: string;
  repoId: string;
  number: number;
  title: string;
  state: "OPEN" | "CLOSED";
  stateReason: string | null;
  author: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  labels: Label[];
  assignees: string[];
  milestone: string | null;
  body: string;
  comments: Comment[] | null;
  commentCount: number;
  reactionCount: number;
  lastCommentAuthor: string | null;
  lastCommentAt: string | null;
  lastCommentText: string;
  seen: { updatedAt: string; commentCount: number } | null;
  snoozedUntil: string | null;
  mentioned: boolean;
  reactions: ReactionGroup[];
  timeline: TimelineEvent[];
}

export function iso(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function avatar(_login: string): string {
  return "";
}

export function actor(login: string): Actor {
  return { login, avatarUrl: avatar(login) };
}

function pick<T>(r: () => number, list: readonly T[]): T {
  return list[Math.floor(r() * list.length)] as T;
}

function weighted<T extends { weight: number }>(r: () => number, list: readonly T[]): T {
  const total = list.reduce((s, x) => s + x.weight, 0);
  let n = r() * total;
  for (const item of list) {
    n -= item.weight;
    if (n <= 0) return item;
  }
  return list[0] as T;
}

export function emptyReactions(): ReactionGroup[] {
  return REACTIONS.map((r) => ({ content: r.content, count: 0, viewerHasReacted: false }));
}

function randomReactions(r: () => number): ReactionGroup[] {
  return REACTIONS.map((x) => {
    const count = r() < 0.22 ? Math.floor(r() * 9) + 1 : 0;
    return { content: x.content, count, viewerHasReacted: count > 0 && r() < 0.3 };
  });
}

export function generate(seed = 7) {
  const r = rng(seed);
  const now = Date.now();
  const repos: Repo[] = [];
  const used = new Set<string>();
  const special = [
    { owner: VIEWER, name: "ZIssueSweep", desc: "Every issue from every repo, in one inbox." },
    { owner: VIEWER, name: "discord-cogs", desc: "My collection of discord.py cogs" },
    { owner: VIEWER, name: "zbot", desc: "The Z bot" },
  ];
  const labelSets = new Map<string, Label[]>();
  for (let i = 0; i < 200; i++) {
    let owner: (typeof OWNERS)[number];
    let name: string;
    let desc: string | null;
    const preset = special[i];
    if (preset) {
      owner = OWNERS[0] as (typeof OWNERS)[number];
      name = preset.name;
      desc = preset.desc;
    } else {
      owner = weighted(r, OWNERS);
      do {
        name = `${pick(r, NAME_A)}-${pick(r, NAME_B)}`;
      } while (used.has(`${owner.login}/${name}`));
      desc = pick(r, LANG_DESC);
    }
    used.add(`${owner.login}/${name}`);
    const id = `R_${i.toString(36).padStart(4, "0")}`;
    const fullName = `${owner.login}/${name}`;
    repos.push({
      id,
      owner: owner.login,
      name,
      fullName,
      description: desc,
      url: `https://github.com/${fullName}`,
      isPrivate: r() < 0.3,
      isArchived: r() < 0.04,
      isFork: r() < 0.08,
      hasIssues: true,
      affiliation: owner.kind,
      viewerPermission:
        owner.kind === "contributor" ? "READ" : owner.kind === "owner" ? "ADMIN" : "WRITE",
      pushedAt: iso(now - Math.floor(r() * 120) * 86400000),
      openIssueCount: 0,
      pinned: i < 3,
      muted: false,
      excluded: false,
      lastSweptAt: iso(now - 4 * 60000),
      cachedOpen: 0,
      cachedClosed: 0,
      history: "done",
      unread: 0,
    });
    labelSets.set(
      id,
      LABELS.map((l, li) => ({ ...l, id: `L_${i}_${li}` })),
    );
  }

  const issues: MockIssue[] = [];
  let counter = 0;
  for (const repo of repos) {
    const busy = repo.pinned ? 30 : r() < 0.25 ? 18 + Math.floor(r() * 20) : Math.floor(r() * 12);
    const labels = labelSets.get(repo.id) ?? [];
    for (let n = 0; n < busy; n++) {
      counter++;
      const ageDays = r() ** 2.2 * 400;
      const created = now - ageDays * 86400000;
      const updated = Math.min(now - 60000, created + r() * (now - created));
      const author = r() < 0.12 ? VIEWER : pick(r, USERS);
      const subject = pick(r, SUBJECTS);
      const template = pick(r, TEMPLATES);
      const title = template
        .replace("{s}", subject)
        .replace("{S}", subject[0]?.toUpperCase() + subject.slice(1));
      const issueLabels: Label[] = [];
      const labelCount = r() < 0.2 ? 0 : 1 + Math.floor(r() * 2.6);
      for (let k = 0; k < labelCount; k++) {
        const l = pick(r, labels);
        if (!issueLabels.some((x) => x.name === l.name)) issueLabels.push(l);
      }
      const commentCount = r() < 0.3 ? 0 : Math.floor(r() ** 1.7 * 22);
      const lastCommentAuthor = commentCount > 0 ? (r() < 0.25 ? VIEWER : pick(r, USERS)) : null;
      const closed = r() < (ageDays > 30 ? 0.45 : 0.12);
      const assignees = r() < 0.35 ? [r() < 0.6 ? VIEWER : pick(r, USERS)] : [];
      const recent = now - updated < 10 * 86400000;
      const seenAll = !recent || r() < 0.45;
      const issue: MockIssue = {
        id: `I_${counter.toString(36)}`,
        repoId: repo.id,
        number: 1 + n * 3 + Math.floor(r() * 3),
        title,
        state: closed ? "CLOSED" : "OPEN",
        stateReason: closed ? (r() < 0.7 ? "COMPLETED" : "NOT_PLANNED") : null,
        author,
        createdAt: iso(created),
        updatedAt: iso(updated),
        closedAt: closed ? iso(updated) : null,
        labels: issueLabels,
        assignees,
        milestone: r() < 0.15 ? pick(r, ["v2.5", "v3.0", "Backlog", "Q1"]) : null,
        body: pick(r, BODIES).replaceAll("{viewer}", VIEWER),
        comments: null,
        commentCount,
        reactionCount: 0,
        lastCommentAuthor,
        lastCommentAt: commentCount > 0 ? iso(updated) : null,
        lastCommentText: commentCount > 0 ? pick(r, COMMENTS).replaceAll("{viewer}", VIEWER) : "",
        seen: seenAll
          ? { updatedAt: iso(updated), commentCount }
          : r() < 0.5 && commentCount > 0
            ? {
                updatedAt: iso(updated - 3600000),
                commentCount: Math.max(0, commentCount - 1 - Math.floor(r() * 3)),
              }
            : null,
        snoozedUntil: null,
        mentioned: false,
        reactions: randomReactions(r),
        timeline: [],
      };
      issue.reactionCount = issue.reactions.reduce((s, x) => s + x.count, 0);
      issue.mentioned =
        issue.body.includes(`@${VIEWER}`) ||
        issue.lastCommentText.includes(`@${VIEWER}`) ||
        r() < 0.06;
      if (issue.lastCommentAuthor === VIEWER || (commentCount === 0 && author === VIEWER)) {
        issue.seen = { updatedAt: issue.updatedAt, commentCount };
      }
      issues.push(issue);
    }
  }
  return { repos, issues, labelSets };
}

export function mdToHtml(md: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const inline = (s: string) =>
    esc(s)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|\s)_([^_]+)_/g, "$1<em>$2</em>")
      .replace(
        /(^|[\s(])@([A-Za-z0-9-]+(?:\[bot\])?)/g,
        '$1<a class="user-mention" href="https://github.com/$2">@$2</a>',
      )
      .replace(/(^|\s)#(\d+)/g, '$1<a class="issue-link" href="#">#$2</a>');
  const lines = md.replace(/<!--[\s\S]*?-->/g, "").split("\n");
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (line.startsWith("```")) {
      const lang = line.slice(3).trim();
      const buf: string[] = [];
      i++;
      while (i < lines.length && !(lines[i] ?? "").startsWith("```")) buf.push(lines[i++] ?? "");
      i++;
      out.push(
        `<div class="highlight"><pre lang="${esc(lang)}"><code>${esc(buf.join("\n"))}</code></pre></div>`,
      );
      continue;
    }
    if (/^#{1,6}\s/.test(line)) {
      const level = line.match(/^#+/)?.[0].length ?? 3;
      out.push(`<h${level}>${inline(line.replace(/^#+\s/, ""))}</h${level}>`);
      i++;
      continue;
    }
    if (line.startsWith(">")) {
      const buf: string[] = [];
      while (i < lines.length && (lines[i] ?? "").startsWith(">"))
        buf.push((lines[i++] ?? "").replace(/^>\s?/, ""));
      out.push(`<blockquote>${mdToHtml(buf.join("\n"))}</blockquote>`);
      continue;
    }
    if (/^(\s*[-*]|\s*\d+\.)\s/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const buf: string[] = [];
      while (i < lines.length && /^(\s*[-*]|\s*\d+\.)\s/.test(lines[i] ?? "")) {
        const item = (lines[i++] ?? "").replace(/^(\s*[-*]|\s*\d+\.)\s/, "");
        const task = /^\[( |x)\]\s/.exec(item);
        buf.push(
          task
            ? `<li class="task-list-item"><input type="checkbox" class="task-list-item-checkbox" disabled ${task[1] === "x" ? "checked" : ""}> ${inline(item.slice(4))}</li>`
            : `<li>${inline(item)}</li>`,
        );
      }
      out.push(ordered ? `<ol>${buf.join("")}</ol>` : `<ul>${buf.join("")}</ul>`);
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const buf: string[] = [];
    while (
      i < lines.length &&
      (lines[i] ?? "").trim() &&
      !/^(```|>|#{1,6}\s|\s*[-*]\s|\s*\d+\.\s)/.test(lines[i] ?? "")
    ) {
      buf.push(lines[i++] ?? "");
    }
    out.push(`<p>${buf.map(inline).join("<br>")}</p>`);
  }
  return out.join("\n");
}

export function generateComments(issue: MockIssue, seed: number): Comment[] {
  const r = rng(seed);
  const comments: Comment[] = [];
  const start = new Date(issue.createdAt).getTime();
  const end = new Date(issue.updatedAt).getTime();
  for (let i = 0; i < issue.commentCount; i++) {
    const last = i === issue.commentCount - 1;
    const author =
      last && issue.lastCommentAuthor ? issue.lastCommentAuthor : pick(r, USERS.slice(0, 18));
    const at = last ? end : start + ((end - start) * (i + 1)) / (issue.commentCount + 1);
    let body =
      last && issue.lastCommentText
        ? issue.lastCommentText
        : pick(r, COMMENTS).replaceAll("{viewer}", VIEWER);
    let replyTo: string | null = null;
    const prev = comments[comments.length - 1];
    if (prev && r() < 0.28) {
      const quoted = prev.body.split("\n")[0] ?? "";
      body = `> ${quoted}\n\n@${prev.author?.login ?? ""} ${body}\n\n<!-- zis:reply-to:${prev.id} -->`;
      replyTo = prev.id;
    }
    const mine = author === VIEWER;
    comments.push({
      id: `${issue.id}_C${i}`,
      url: `https://github.com/x/y/issues/1#issuecomment-${i}`,
      author: actor(author),
      authorAssociation: mine ? "OWNER" : r() < 0.2 ? "CONTRIBUTOR" : "NONE",
      body,
      bodyHtml: mdToHtml(body),
      createdAt: iso(at),
      updatedAt: iso(at),
      lastEditedAt: r() < 0.08 ? iso(at + 600000) : null,
      isMinimized: false,
      minimizedReason: null,
      viewerDidAuthor: mine,
      viewerCanUpdate: mine,
      viewerCanDelete: mine,
      reactions: randomReactions(r),
      replyTo,
    });
  }
  return comments;
}

export function generateTimeline(issue: MockIssue, seed: number): TimelineEvent[] {
  const r = rng(seed);
  const events: TimelineEvent[] = [];
  const start = new Date(issue.createdAt).getTime();
  const end = new Date(issue.updatedAt).getTime();
  const at = (f: number) => iso(start + (end - start) * f);
  issue.labels.forEach((label, i) => {
    events.push({
      kind: "labeled",
      id: `${issue.id}_EL${i}`,
      createdAt: at(0.02 + i * 0.01),
      actor: actor(VIEWER),
      label,
    });
  });
  issue.assignees.forEach((login, i) => {
    events.push({
      kind: "assigned",
      id: `${issue.id}_EA${i}`,
      createdAt: at(0.05),
      actor: actor(VIEWER),
      assignee: actor(login),
    });
  });
  if (r() < 0.3) {
    events.push({
      kind: "crossReferenced",
      id: `${issue.id}_EX`,
      createdAt: at(0.6),
      actor: actor(pick(r, USERS)),
      sourceTitle: `Fix: ${issue.title.toLowerCase()}`,
      sourceUrl: "https://github.com",
      sourceNumber: issue.number + 1,
      sourceRepo: "",
      isPullRequest: true,
    });
  }
  if (issue.state === "CLOSED") {
    events.push({
      kind: "closed",
      id: `${issue.id}_EC`,
      createdAt: issue.closedAt ?? issue.updatedAt,
      actor: actor(VIEWER),
      stateReason: issue.stateReason,
    });
  }
  return events;
}
