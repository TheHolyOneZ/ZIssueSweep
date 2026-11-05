import type { ActivityEntry } from "@/bindings/ActivityEntry";
import type { IssueDetail } from "@/bindings/IssueDetail";
import type { IssueFilter } from "@/bindings/IssueFilter";
import type { IssueSummary } from "@/bindings/IssueSummary";
import type { Label } from "@/bindings/Label";
import type { Lens } from "@/bindings/Lens";
import type { Repo } from "@/bindings/Repo";
import type { SavedView } from "@/bindings/SavedView";
import type { Settings } from "@/bindings/Settings";
import type { SweepEvent } from "@/bindings/SweepEvent";
import type { SweepProgress } from "@/bindings/SweepProgress";
import type { SweepReport } from "@/bindings/SweepReport";
import type { Viewer } from "@/bindings/Viewer";
import type { ApiError, Backend, BackendEvents, SweepStatus } from "../api";
import { effectiveState, emptyFilter } from "../filter-lang";
import {
  actor,
  emptyReactions,
  generate,
  generateComments,
  generateTimeline,
  iso,
  type MockIssue,
  mdToHtml,
  USERS,
  VIEWER,
} from "./data";

const LENSES: Lens[] = [
  "inbox",
  "assigned",
  "mentioned",
  "needsReply",
  "created",
  "stale",
  "snoozed",
  "open",
  "closed",
  "all",
];

const DEFAULT_SETTINGS: Settings = {
  sweepIntervalMin: 5,
  fullSweepHours: 12,
  notifyNewIssues: true,
  notifyNewComments: true,
  notifyMentionsOnly: false,
  theme: "ink",
  accent: "lime",
  density: "cozy",
  reduceMotion: false,
  closeToTray: true,
  autostart: false,
  globalShortcut: "CommandOrControl+Shift+I",
  includeArchived: false,
  includeForks: true,
  includeContributed: true,
  replyMarkers: true,
  importWindowDays: 14,
  staleDays: 30,
  closedHistory: "all",
};

type Listener<T> = (payload: T) => void;

function bus<T>() {
  const set = new Set<Listener<T>>();
  return {
    on: (cb: Listener<T>) => {
      set.add(cb);
      return () => {
        set.delete(cb);
      };
    },
    emit: (payload: T) => {
      for (const cb of set) cb(payload);
    },
  };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const params =
  typeof window !== "undefined"
    ? new URLSearchParams(window.location.search)
    : new URLSearchParams();

export function createMockBackend(): { backend: Backend; events: BackendEvents } {
  const data = generate(7);
  const repos = data.repos;
  const issues = data.issues;
  const labelSets = data.labelSets;
  const byId = new Map(issues.map((i) => [i.id, i]));
  const repoById = new Map(repos.map((r) => [r.id, r]));
  let settings: Settings = {
    ...DEFAULT_SETTINGS,
    theme: params.get("theme") ?? "ink",
    density: params.get("density") ?? "cozy",
    accent: params.get("accent") ?? "lime",
  };
  let signedIn = params.get("onboarding") !== "1";
  let views: SavedView[] = [
    { id: 1, name: "Bugs to fix", query: "label:bug is:open", icon: "bug", position: 1 },
    {
      id: 2,
      name: "Good first issues",
      query: 'label:"good first issue"',
      icon: "spark",
      position: 2,
    },
  ];
  let activity: ActivityEntry[] = [];
  let sweeping = false;
  const historyPending = new Set<string>();
  let running: Promise<SweepReport> | null = null;
  let lastReport: SweepReport | null = null;
  let nextAt: string | null = iso(Date.now() + 4 * 60000 + 12000);
  const latency = Number(params.get("latency") ?? 140);

  const progress = bus<SweepProgress>();
  const done = bus<SweepReport>();
  const failed = bus<ApiError>();
  const started = bus<boolean>();
  const scheduled = bus<string | null>();

  const seed = issues
    .filter((i) => i.seen === null || (i.seen && i.commentCount > i.seen.commentCount))
    .slice(0, 40);
  activity = seed.map((i, idx) => ({
    id: idx + 1,
    event: {
      kind: i.seen === null ? "newIssue" : "newComment",
      issueId: i.id,
      repoFullName: repoById.get(i.repoId)?.fullName ?? "",
      number: i.number,
      title: i.title,
      actor: i.seen === null ? i.author : i.lastCommentAuthor,
      at: i.seen === null ? i.createdAt : (i.lastCommentAt ?? i.updatedAt),
      mentionsViewer: i.lastCommentText.includes(`@${VIEWER}`),
    },
  }));
  activity.sort((a, b) => b.event.at.localeCompare(a.event.at));

  const viewer: Viewer = { login: VIEWER, name: "Z", avatarUrl: "" };

  const isSnoozed = (i: MockIssue) => !!i.snoozedUntil && i.snoozedUntil > iso(Date.now());
  const unreadKind = (i: MockIssue) => {
    if (!i.seen) return "new" as const;
    if (i.commentCount > i.seen.commentCount) return "comments" as const;
    if (i.updatedAt > i.seen.updatedAt) return "updated" as const;
    return "none" as const;
  };
  const lastActor = (i: MockIssue) => (i.commentCount > 0 ? i.lastCommentAuthor : i.author);
  const needsReply = (i: MockIssue) =>
    i.state === "OPEN" &&
    i.author.toLowerCase() !== VIEWER.toLowerCase() &&
    (lastActor(i) ?? "").toLowerCase() !== VIEWER.toLowerCase();

  const summary = (i: MockIssue): IssueSummary => {
    const repo = repoById.get(i.repoId) as Repo;
    const kind = unreadKind(i);
    return {
      id: i.id,
      repoId: i.repoId,
      repoFullName: repo.fullName,
      repoOwner: repo.owner,
      repoName: repo.name,
      number: i.number,
      title: i.title,
      state: i.state,
      stateReason: i.stateReason,
      url: `${repo.url}/issues/${i.number}`,
      author: actor(i.author),
      createdAt: i.createdAt,
      updatedAt: i.updatedAt,
      closedAt: i.closedAt,
      labels: i.labels,
      assignees: i.assignees.map(actor),
      milestone: i.milestone,
      commentCount: i.commentCount,
      reactionCount: i.reactionCount,
      lastCommentAuthor: i.lastCommentAuthor,
      lastCommentAt: i.lastCommentAt,
      snippet: i.body
        .replace(/```[\s\S]*?```/g, " ")
        .replace(/[#>*`\-[\]]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 280),
      locked: false,
      unread: kind,
      newComments: i.seen ? Math.max(0, i.commentCount - i.seen.commentCount) : 0,
      snoozedUntil: isSnoozed(i) ? i.snoozedUntil : null,
      needsReply: needsReply(i),
    };
  };

  const replyOwed = (i: MockIssue) =>
    i.author.toLowerCase() !== VIEWER.toLowerCase() &&
    (lastActor(i) ?? "").toLowerCase() !== VIEWER.toLowerCase();

  const matchLens = (i: MockIssue, lens: Lens) => {
    const snoozed = isSnoozed(i);
    const kind = unreadKind(i);
    const me = VIEWER.toLowerCase();
    switch (lens) {
      case "inbox":
        return (kind === "new" || kind === "comments") && !snoozed;
      case "assigned":
        return !snoozed && i.assignees.some((a) => a.toLowerCase() === me);
      case "mentioned":
        return (
          !snoozed &&
          (i.mentioned ||
            i.body.toLowerCase().includes(`@${me}`) ||
            i.lastCommentText.toLowerCase().includes(`@${me}`))
        );
      case "needsReply":
        return replyOwed(i) && !snoozed;
      case "created":
        return i.author.toLowerCase() === me && !snoozed;
      case "stale":
        return !snoozed && i.updatedAt < iso(Date.now() - settings.staleDays * 86400000);
      case "snoozed":
        return snoozed;
      case "open":
        return !snoozed;
      default:
        return true;
    }
  };

  const daysAgo = (n: number) => iso(Date.now() - n * 86400000);
  const reasonValue = (r: string) =>
    ({
      completed: "COMPLETED",
      done: "COMPLETED",
      "not-planned": "NOT_PLANNED",
      notplanned: "NOT_PLANNED",
      wontfix: "NOT_PLANNED",
      duplicate: "DUPLICATE",
      dup: "DUPLICATE",
      reopened: "REOPENED",
    })[r.trim().toLowerCase().replace(/[_ ]/g, "-")];
  const inRange = (i: MockIssue, r: IssueFilter["ranges"][number]) => {
    const count =
      r.field === "comments" ? i.commentCount : r.field === "reactions" ? i.reactionCount : null;
    if (count !== null) return r.op === "gt" ? count > r.value : count < r.value;
    const value =
      r.field === "updated" ? i.updatedAt : r.field === "created" ? i.createdAt : i.closedAt;
    if (!value) return false;
    return r.op === "lt" ? value >= daysAgo(r.value) : value < daysAgo(r.value);
  };

  const lower = (xs: string[]) =>
    xs
      .map((x) => x.replace(/^@/, "").toLowerCase())
      .map((x) => (x === "me" ? VIEWER.toLowerCase() : x));

  const filtered = (f: IssueFilter) => {
    const repos = lower(f.repos);
    const owners = lower(f.owners);
    const excludeRepos = lower(f.excludeRepos);
    const excludeOwners = lower(f.excludeOwners);
    const labels = f.labels.map((l) => l.toLowerCase());
    const excl = f.excludeLabels.map((l) => l.toLowerCase());
    const assignees = lower(f.assignees);
    const notAssignees = lower(f.excludeAssignees);
    const authors = lower(f.authors);
    const notAuthors = lower(f.excludeAuthors);
    const text = f.text?.trim().toLowerCase() ?? "";
    const num = /^#?(\d+)$/.exec(text)?.[1];
    const out = issues.filter((i) => {
      const repo = repoById.get(i.repoId);
      if (!repo || repo.excluded) return false;
      if (!matchLens(i, f.lens)) return false;
      if (!f.includeMuted && repos.length === 0 && f.lens !== "all" && repo.muted) return false;
      if (
        repos.length &&
        !repos.includes(repo.fullName.toLowerCase()) &&
        !repos.includes(repo.name.toLowerCase())
      )
        return false;
      if (owners.length && !owners.includes(repo.owner.toLowerCase())) return false;
      if (labels.some((l) => !i.labels.some((x) => x.name.toLowerCase() === l))) return false;
      if (excl.some((l) => i.labels.some((x) => x.name.toLowerCase() === l))) return false;
      if (assignees.length && !i.assignees.some((a) => assignees.includes(a.toLowerCase())))
        return false;
      if (authors.length && !authors.includes(i.author.toLowerCase())) return false;
      if (notAuthors.length && notAuthors.includes(i.author.toLowerCase())) return false;
      if (notAssignees.length && i.assignees.some((a) => notAssignees.includes(a.toLowerCase())))
        return false;
      if (f.needsReply && !replyOwed(i)) return false;
      if (f.noComments && i.commentCount > 0) return false;
      const state = effectiveState(f.lens, f.state ? `is:${f.state}` : "");
      if (state === "open" && i.state !== "OPEN") return false;
      if (state === "closed" && i.state !== "CLOSED") return false;
      if (
        excludeRepos.length &&
        (excludeRepos.includes(repo.fullName.toLowerCase()) ||
          excludeRepos.includes(repo.name.toLowerCase()))
      )
        return false;
      if (excludeOwners.length && excludeOwners.includes(repo.owner.toLowerCase())) return false;
      const reasons = f.reasons.map(reasonValue).filter(Boolean);
      if (reasons.length && !reasons.includes(i.stateReason ?? "")) return false;
      if (
        f.milestones.length &&
        !f.milestones.some((m) => m.toLowerCase() === (i.milestone ?? "").toLowerCase())
      )
        return false;
      if (f.noMilestone && i.milestone) return false;
      if (f.ranges.some((r) => !inRange(i, r))) return false;
      if (f.unreadOnly && !["new", "comments"].includes(unreadKind(i))) return false;
      if (f.noAssignee && i.assignees.length) return false;
      if (f.noLabel && i.labels.length) return false;
      if (text) {
        if (num) return String(i.number) === num;
        const hay = `${i.title} ${i.body} ${i.lastCommentText}`.toLowerCase();
        if (!text.split(/\s+/).every((t) => hay.includes(t))) return false;
      }
      return true;
    });
    const by = {
      updated: (a: MockIssue, b: MockIssue) => b.updatedAt.localeCompare(a.updatedAt),
      created: (a: MockIssue, b: MockIssue) => b.createdAt.localeCompare(a.createdAt),
      oldest: (a: MockIssue, b: MockIssue) => a.createdAt.localeCompare(b.createdAt),
      comments: (a: MockIssue, b: MockIssue) =>
        b.commentCount - a.commentCount || b.updatedAt.localeCompare(a.updatedAt),
      reactions: (a: MockIssue, b: MockIssue) =>
        b.reactionCount - a.reactionCount || b.updatedAt.localeCompare(a.updatedAt),
      repo: (a: MockIssue, b: MockIssue) =>
        (repoById.get(a.repoId)?.fullName ?? "").localeCompare(
          repoById.get(b.repoId)?.fullName ?? "",
        ) || b.updatedAt.localeCompare(a.updatedAt),
      closed: (a: MockIssue, b: MockIssue) =>
        (b.closedAt ?? "").localeCompare(a.closedAt ?? "") ||
        b.updatedAt.localeCompare(a.updatedAt),
      leastUpdated: (a: MockIssue, b: MockIssue) => a.updatedAt.localeCompare(b.updatedAt),
    };
    return out.sort(by[f.sort]);
  };

  const ensureDetail = (i: MockIssue) => {
    if (!i.comments) {
      i.comments = generateComments(i, Number.parseInt(i.id.slice(2), 36) * 31);
      i.timeline = generateTimeline(i, Number.parseInt(i.id.slice(2), 36) * 17);
    }
  };

  const detail = (id: string): IssueDetail => {
    const i = byId.get(id);
    if (!i) throw { kind: "notFound", message: `issue ${id}` };
    ensureDetail(i);
    return {
      summary: summary(i),
      body: i.body,
      bodyHtml: mdToHtml(i.body),
      viewerCanUpdate: true,
      viewerDidAuthor: i.author === VIEWER,
      reactions: i.reactions,
      comments: i.comments ?? [],
      timeline: i.timeline,
      fetchedAt: iso(Date.now()),
    };
  };

  const touch = (i: MockIssue) => {
    i.updatedAt = iso(Date.now());
    i.seen = { updatedAt: i.updatedAt, commentCount: i.commentCount };
  };

  const repoStats = (repo: Repo): Repo => {
    const mine = issues.filter((i) => i.repoId === repo.id);
    return {
      ...repo,
      cachedOpen: mine.filter((i) => i.state === "OPEN").length,
      openIssueCount: mine.filter((i) => i.state === "OPEN").length,
      cachedClosed: mine.filter((i) => i.state === "CLOSED").length,
      history: historyPending.has(repo.id) ? "pending" : "done",
      unread: mine.filter((i) => !isSnoozed(i) && ["new", "comments"].includes(unreadKind(i)))
        .length,
    };
  };

  const later = async <T>(fn: () => T, ms = latency): Promise<T> => {
    await wait(ms);
    return fn();
  };

  const backend: Backend = {
    appInfo: async () => ({ platform: "web", version: "0.1.0" }),
    authStatus: () =>
      later(
        () => ({
          signedIn,
          viewer: signedIn ? viewer : null,
          storage: signedIn ? "keychain" : null,
          ghAvailable: true,
        }),
        60,
      ),
    signIn: (token) =>
      later(() => {
        if (token.trim().length < 8)
          throw {
            kind: "unauthorized",
            message: "GitHub rejected the token. Check that it is valid and has the repo scope.",
          };
        signedIn = true;
        return viewer;
      }, 900),
    importGhToken: () =>
      later(() => {
        signedIn = true;
        return viewer;
      }, 700),
    signOut: () =>
      later(() => {
        signedIn = false;
      }),
    listRepos: () =>
      later(() =>
        repos
          .map(repoStats)
          .sort(
            (a, b) =>
              Number(b.pinned) - Number(a.pinned) ||
              a.owner.toLowerCase().localeCompare(b.owner.toLowerCase()) ||
              a.name.localeCompare(b.name),
          ),
      ),
    setRepoFlags: (id, flags) =>
      later(() => {
        const repo = repoById.get(id);
        if (!repo) return;
        if (flags.pinned !== undefined) repo.pinned = flags.pinned;
        if (flags.muted !== undefined) repo.muted = flags.muted;
        if (flags.excluded !== undefined) repo.excluded = flags.excluded;
      }, 60),
    addRepo: (fullName) =>
      later(() => {
        const [owner, name] = fullName.split("/");
        if (!owner || !name) throw { kind: "other", message: "use the owner/name format" };
        const repo: Repo = {
          id: `R_m${repos.length}`,
          owner,
          name,
          fullName: `${owner}/${name}`,
          description: null,
          url: `https://github.com/${owner}/${name}`,
          isPrivate: false,
          isArchived: false,
          isFork: false,
          hasIssues: true,
          affiliation: "manual",
          viewerPermission: "READ",
          pushedAt: iso(Date.now()),
          openIssueCount: 0,
          pinned: false,
          muted: false,
          excluded: false,
          lastSweptAt: null,
          cachedOpen: 0,
          cachedClosed: 0,
          history: "pending",
          unread: 0,
        };
        repos.push(repo);
        repoById.set(repo.id, repo);
        labelSets.set(repo.id, []);
        return repo;
      }, 600),
    removeRepo: (id) =>
      later(() => {
        const index = repos.findIndex((r) => r.id === id);
        if (index >= 0) repos.splice(index, 1);
        repoById.delete(id);
      }),
    discoverRepos: () => later(() => repos.length, 1200),
    listIssues: (filter, limit, offset) =>
      later(() => {
        const all = filtered(filter);
        return { items: all.slice(offset, offset + limit).map(summary), total: all.length };
      }),
    lensCounts: () =>
      later(() =>
        LENSES.map((lens) => ({ lens, count: filtered({ ...emptyFilter(), lens }).length })),
      ),
    facets: () =>
      later(() => {
        const labels = new Map<string, { value: string; color: string; count: number }>();
        const authors = new Map<string, number>();
        const assignees = new Map<string, number>();
        for (const i of issues) {
          if (i.state === "OPEN") {
            for (const l of i.labels) {
              const cur = labels.get(l.name.toLowerCase()) ?? {
                value: l.name,
                color: l.color,
                count: 0,
              };
              cur.count++;
              labels.set(l.name.toLowerCase(), cur);
            }
            for (const a of i.assignees) assignees.set(a, (assignees.get(a) ?? 0) + 1);
          }
          authors.set(i.author, (authors.get(i.author) ?? 0) + 1);
        }
        const owners = new Map<string, number>();
        for (const r of repos) owners.set(r.owner, (owners.get(r.owner) ?? 0) + 1);
        const list = (m: Map<string, number>) =>
          [...m.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([value, count]) => ({ value, color: null, count }));
        return {
          labels: [...labels.values()].sort((a, b) => b.count - a.count),
          authors: list(authors),
          assignees: list(assignees),
          owners: list(owners),
          milestones: list(
            issues.reduce((m, i) => {
              if (i.milestone) m.set(i.milestone, (m.get(i.milestone) ?? 0) + 1);
              return m;
            }, new Map<string, number>()),
          ),
        };
      }, 80),
    getIssue: (id) =>
      later(() => {
        const i = byId.get(id);
        if (!i) throw { kind: "notFound", message: id };
        return summary(i);
      }, 40),
    cachedDetail: (id) => later(() => (byId.get(id)?.comments ? detail(id) : null), 20),
    issueDetail: (id) => later(() => detail(id), latency * 3),
    markRead: (ids) =>
      later(() => {
        for (const id of ids) {
          const i = byId.get(id);
          if (i) i.seen = { updatedAt: i.updatedAt, commentCount: i.commentCount };
        }
      }, 50),
    markUnread: (ids) =>
      later(() => {
        for (const id of ids) {
          const i = byId.get(id);
          if (i) i.seen = null;
        }
      }, 50),
    markFilterRead: (filter) =>
      later(() => {
        const all = filtered(filter);
        for (const i of all) i.seen = { updatedAt: i.updatedAt, commentCount: i.commentCount };
        return all.length;
      }),
    snooze: (ids, until) =>
      later(() => {
        for (const id of ids) {
          const i = byId.get(id);
          if (i) i.snoozedUntil = until;
        }
      }, 50),
    unsnooze: (ids) =>
      later(() => {
        for (const id of ids) {
          const i = byId.get(id);
          if (i) i.snoozedUntil = null;
        }
      }, 50),
    addComment: (issueId, body) =>
      later(() => {
        const i = byId.get(issueId);
        if (!i) throw { kind: "notFound", message: issueId };
        ensureDetail(i);
        const now = iso(Date.now());
        const replyTo = /<!-- zis:reply-to:([^ ]+) -->/.exec(body)?.[1] ?? null;
        i.comments?.push({
          id: `${i.id}_C${i.commentCount}_${Date.now()}`,
          url: "https://github.com",
          author: actor(VIEWER),
          authorAssociation: "OWNER",
          body,
          bodyHtml: mdToHtml(body),
          createdAt: now,
          updatedAt: now,
          lastEditedAt: null,
          isMinimized: false,
          minimizedReason: null,
          viewerDidAuthor: true,
          viewerCanUpdate: true,
          viewerCanDelete: true,
          reactions: emptyReactions(),
          replyTo,
        });
        i.commentCount++;
        i.lastCommentAuthor = VIEWER;
        i.lastCommentAt = now;
        i.lastCommentText = body;
        touch(i);
        return detail(issueId);
      }, 700),
    updateComment: (issueId, commentId, body) =>
      later(() => {
        const i = byId.get(issueId);
        const c = i?.comments?.find((x) => x.id === commentId);
        if (c) {
          c.body = body;
          c.bodyHtml = mdToHtml(body);
          c.lastEditedAt = iso(Date.now());
        }
        return detail(issueId);
      }, 500),
    deleteComment: (issueId, commentId) =>
      later(() => {
        const i = byId.get(issueId);
        if (i?.comments) {
          i.comments = i.comments.filter((x) => x.id !== commentId);
          i.commentCount = i.comments.length;
          touch(i);
        }
        return detail(issueId);
      }, 500),
    setReaction: (issueId, subjectId, content, on) =>
      later(() => {
        const i = byId.get(issueId);
        if (!i) throw { kind: "notFound", message: issueId };
        ensureDetail(i);
        const groups =
          subjectId === issueId
            ? i.reactions
            : i.comments?.find((c) => c.id === subjectId)?.reactions;
        const g = groups?.find((x) => x.content === content);
        if (g && g.viewerHasReacted !== on) {
          g.viewerHasReacted = on;
          g.count += on ? 1 : -1;
        }
        i.reactionCount = i.reactions.reduce((s, x) => s + x.count, 0);
        return detail(issueId);
      }, 350),
    repoLabels: (repoId) =>
      later(
        () => [...(labelSets.get(repoId) ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
        260,
      ),
    createLabel: (repoId, input) =>
      later(() => {
        const set = labelSets.get(repoId) ?? [];
        if (set.some((l) => l.name.toLowerCase() === input.name.trim().toLowerCase())) {
          throw { kind: "status", message: "GitHub returned 422: Label already exists" };
        }
        const label: Label = {
          id: `L_new_${Date.now()}`,
          name: input.name.trim(),
          color: input.color.replace("#", ""),
          description: input.description,
        };
        set.push(label);
        labelSets.set(repoId, set);
        return label;
      }, 500),
    updateLabel: (repoId, currentName, input) =>
      later(() => {
        const set = labelSets.get(repoId) ?? [];
        const label = set.find((l) => l.name === currentName);
        if (!label) throw { kind: "notFound", message: currentName };
        label.name = input.name;
        label.color = input.color.replace("#", "");
        label.description = input.description;
        return label;
      }, 400),
    deleteLabel: (repoId, name) =>
      later(() => {
        labelSets.set(
          repoId,
          (labelSets.get(repoId) ?? []).filter((l) => l.name !== name),
        );
      }, 400),
    setLabels: (issueId, add, remove) =>
      later(() => {
        const i = byId.get(issueId);
        if (!i) throw { kind: "notFound", message: issueId };
        const set = labelSets.get(i.repoId) ?? [];
        i.labels = i.labels.filter((l) => !remove.includes(l.id));
        for (const id of add) {
          const l = set.find((x) => x.id === id);
          if (l && !i.labels.some((x) => x.id === id)) i.labels.push(l);
        }
        ensureDetail(i);
        touch(i);
        return detail(issueId);
      }, 420),
    assignableUsers: (_repoId, query) =>
      later(
        () =>
          [VIEWER, ...USERS.filter((u) => !u.includes("[bot]"))]
            .filter((u) => !query || u.toLowerCase().includes(query.toLowerCase()))
            .slice(0, 30)
            .map((login) => ({
              id: `U_${login}`,
              login,
              name: login === VIEWER ? "Z" : null,
              avatarUrl: "",
            })),
        200,
      ),
    mentionableUsers: (_repoId, query) =>
      later(
        () =>
          [VIEWER, ...USERS]
            .filter((u) => !query || u.toLowerCase().startsWith(query.toLowerCase()))
            .slice(0, 8)
            .map((login) => ({ id: `U_${login}`, login, name: null, avatarUrl: "" })),
        120,
      ),
    setAssignees: (issueId, addIds, removeLogins) =>
      later(() => {
        const i = byId.get(issueId);
        if (!i) throw { kind: "notFound", message: issueId };
        i.assignees = i.assignees.filter((a) => !removeLogins.includes(a));
        for (const id of addIds) {
          const login = id.replace(/^(U_|login:)/, "");
          if (!i.assignees.includes(login)) i.assignees.push(login);
        }
        ensureDetail(i);
        touch(i);
        return detail(issueId);
      }, 420),
    closeIssue: (issueId, reason) =>
      later(() => {
        const i = byId.get(issueId);
        if (!i) throw { kind: "notFound", message: issueId };
        ensureDetail(i);
        i.state = "CLOSED";
        i.stateReason = reason;
        i.closedAt = iso(Date.now());
        i.timeline.push({
          kind: "closed",
          id: `${i.id}_EC${Date.now()}`,
          createdAt: i.closedAt,
          actor: actor(VIEWER),
          stateReason: reason,
        });
        touch(i);
        return detail(issueId);
      }, 500),
    reopenIssue: (issueId) =>
      later(() => {
        const i = byId.get(issueId);
        if (!i) throw { kind: "notFound", message: issueId };
        ensureDetail(i);
        i.state = "OPEN";
        i.stateReason = "REOPENED";
        i.closedAt = null;
        i.timeline.push({
          kind: "reopened",
          id: `${i.id}_ER${Date.now()}`,
          createdAt: iso(Date.now()),
          actor: actor(VIEWER),
        });
        touch(i);
        return detail(issueId);
      }, 500),
    updateIssue: (issueId, title, body) =>
      later(() => {
        const i = byId.get(issueId);
        if (!i) throw { kind: "notFound", message: issueId };
        if (title !== null) i.title = title;
        if (body !== null) i.body = body;
        touch(i);
        return detail(issueId);
      }, 500),
    createIssue: (input) =>
      later(() => {
        const repo = repoById.get(input.repoId);
        if (!repo) throw { kind: "notFound", message: input.repoId };
        const set = labelSets.get(repo.id) ?? [];
        const now = iso(Date.now());
        const issue: MockIssue = {
          id: `I_new${Date.now().toString(36)}`,
          repoId: repo.id,
          number:
            Math.max(0, ...issues.filter((i) => i.repoId === repo.id).map((i) => i.number)) + 1,
          title: input.title,
          state: "OPEN",
          stateReason: null,
          author: VIEWER,
          createdAt: now,
          updatedAt: now,
          closedAt: null,
          labels: set.filter((l) => input.labelIds.includes(l.id)),
          assignees: input.assigneeIds.map((id) => id.replace(/^U_/, "")),
          milestone: null,
          body: input.body,
          comments: [],
          commentCount: 0,
          reactionCount: 0,
          lastCommentAuthor: null,
          lastCommentAt: null,
          lastCommentText: "",
          seen: { updatedAt: now, commentCount: 0 },
          snoozedUntil: null,
          mentioned: false,
          reactions: emptyReactions(),
          timeline: [],
        };
        issues.push(issue);
        byId.set(issue.id, issue);
        return summary(issue);
      }, 700),
    renderMarkdown: (text) => later(() => mdToHtml(text), 200),
    sweepNow: async (full) => {
      if (sweeping && running) return running;
      sweeping = true;
      let resolveRun: (r: SweepReport) => void = () => {};
      running = new Promise<SweepReport>((r) => {
        resolveRun = r;
      });
      started.emit(full);
      const startedAt = iso(Date.now());
      progress.emit({ phase: "discover", done: 0, total: 0, current: null });
      await wait(500);
      const active = repos.filter((r) => !r.excluded);
      const total = active.length;
      const steps = Number(params.get("steps") ?? 24);
      for (let s = 1; s <= steps; s++) {
        await wait(full ? 110 : 70);
        const doneCount = Math.round((total * s) / steps);
        progress.emit({
          phase: "sweep",
          done: doneCount,
          total,
          current: active[Math.min(total - 1, doneCount)]?.fullName ?? null,
        });
      }
      const events: SweepEvent[] = [];
      const pickRepo = () =>
        active[Math.floor(Math.random() * Math.min(active.length, 40))] as Repo;
      const fresh = 1 + Math.floor(Math.random() * 3);
      for (let k = 0; k < fresh; k++) {
        const repo = pickRepo();
        const now = iso(Date.now() - k * 30000);
        const issue: MockIssue = {
          id: `I_sw${Date.now().toString(36)}${k}`,
          repoId: repo.id,
          number: 400 + Math.floor(Math.random() * 300),
          title: [
            "Bot goes offline after gateway resume",
            "Add /purge filters by user",
            "Ticket panel buttons stop responding",
            "Leaderboard pagination skips page 2",
          ][k % 4] as string,
          state: "OPEN",
          stateReason: null,
          author: USERS[Math.floor(Math.random() * 10)] as string,
          createdAt: now,
          updatedAt: now,
          closedAt: null,
          labels: (labelSets.get(repo.id) ?? []).slice(0, 1),
          assignees: [],
          milestone: null,
          body: "Found during the last deploy. Happens every time the shard reconnects.",
          comments: null,
          commentCount: 0,
          reactionCount: 0,
          lastCommentAuthor: null,
          lastCommentAt: null,
          lastCommentText: "",
          seen: null,
          snoozedUntil: null,
          mentioned: false,
          reactions: emptyReactions(),
          timeline: [],
        };
        issues.unshift(issue);
        byId.set(issue.id, issue);
        events.push({
          kind: "newIssue",
          issueId: issue.id,
          repoFullName: repo.fullName,
          number: issue.number,
          title: issue.title,
          actor: issue.author,
          at: now,
          mentionsViewer: false,
        });
      }
      const commented = issues.filter((i) => i.state === "OPEN" && i.seen).slice(5, 7);
      for (const i of commented) {
        i.commentCount++;
        i.lastCommentAuthor = USERS[3] as string;
        i.lastCommentAt = iso(Date.now());
        i.lastCommentText = `@${VIEWER} pushed a fix to my branch, can you review?`;
        i.updatedAt = i.lastCommentAt;
        if (i.comments) i.comments = null;
        events.push({
          kind: "newComment",
          issueId: i.id,
          repoFullName: repoById.get(i.repoId)?.fullName ?? "",
          number: i.number,
          title: i.title,
          actor: i.lastCommentAuthor,
          at: i.lastCommentAt,
          mentionsViewer: true,
        });
      }
      const base = activity.length;
      activity = [...events.map((event, idx) => ({ id: base + idx + 1, event })), ...activity];
      let historyLoaded = 0;
      if (settings.closedHistory !== "off" && (historyPending.size > 0 || full)) {
        const pending = full ? active.map((r) => r.id) : [...historyPending];
        for (let step = 1; step <= 10; step++) {
          await wait(90);
          const doneCount = Math.round((pending.length * step) / 10);
          progress.emit({
            phase: "history",
            done: doneCount,
            total: pending.length,
            current:
              repoById.get(pending[Math.min(pending.length - 1, doneCount)] ?? "")?.fullName ??
              null,
          });
        }
        historyLoaded = issues.filter((i) => i.state === "CLOSED").length;
        historyPending.clear();
      }
      progress.emit({ phase: "finish", done: total, total, current: null });
      const report: SweepReport = {
        historyLoaded,
        startedAt,
        finishedAt: iso(Date.now()),
        full,
        reposSwept: total,
        issuesTouched: events.length + 37,
        newIssues: fresh,
        newComments: commented.length,
        events,
        errors: [],
        rateLimit: {
          remaining: 4870 - Math.floor(Math.random() * 40),
          limit: 5000,
          resetAt: iso(Date.now() + 2400000),
        },
      };
      for (const r of repos) r.lastSweptAt = report.finishedAt;
      lastReport = report;
      sweeping = false;
      nextAt = iso(Date.now() + settings.sweepIntervalMin * 60000);
      done.emit(report);
      scheduled.emit(nextAt);
      resolveRun(report);
      running = null;
      return report;
    },
    sweepStatus: () =>
      later(
        (): SweepStatus => ({
          running: sweeping,
          nextAt,
          last: lastReport ?? {
            startedAt: iso(Date.now() - 4 * 60000),
            finishedAt: iso(Date.now() - 4 * 60000 + 3100),
            full: false,
            reposSwept: repos.length,
            issuesTouched: 41,
            newIssues: 3,
            newComments: 7,
            historyLoaded: 0,
            events: [],
            errors: [],
            rateLimit: { remaining: 4912, limit: 5000, resetAt: iso(Date.now() + 2400000) },
          },
          lastError: null,
          rateLimit: lastReport?.rateLimit ?? {
            remaining: 4912,
            limit: 5000,
            resetAt: iso(Date.now() + 2400000),
          },
        }),
        30,
      ),
    recentActivity: (limit) => later(() => activity.slice(0, limit)),
    overview: () =>
      later(() => {
        const count = (lens: Lens) => filtered({ ...emptyFilter(), lens }).length;
        const stats = repos
          .map(repoStats)
          .map((r) => ({
            repoId: r.id,
            fullName: r.fullName,
            open: r.cachedOpen,
            unread: r.unread,
            needsReply: issues.filter((i) => i.repoId === r.id && needsReply(i)).length,
            oldestOpenAt:
              issues
                .filter((i) => i.repoId === r.id && i.state === "OPEN")
                .map((i) => i.createdAt)
                .sort()[0] ?? null,
          }))
          .filter((r) => r.open > 0)
          .sort((a, b) => b.open - a.open || b.unread - a.unread)
          .slice(0, 12);
        const days = new Map<string, { opened: number; closed: number; activity: number }>();
        const since = iso(Date.now() - 181 * 86400000);
        for (const i of issues) {
          if (i.createdAt >= since) {
            const d = i.createdAt.slice(0, 10);
            const cur = days.get(d) ?? { opened: 0, closed: 0, activity: 0 };
            cur.opened++;
            days.set(d, cur);
          }
          if (i.closedAt && i.closedAt >= since) {
            const d = i.closedAt.slice(0, 10);
            const cur = days.get(d) ?? { opened: 0, closed: 0, activity: 0 };
            cur.closed++;
            days.set(d, cur);
          }
          if (i.updatedAt >= since) {
            const d = i.updatedAt.slice(0, 10);
            const cur = days.get(d) ?? { opened: 0, closed: 0, activity: 0 };
            cur.activity += 1 + Math.min(3, i.commentCount);
            days.set(d, cur);
          }
        }
        const waiting = issues
          .filter((i) => needsReply(i) && !isSnoozed(i))
          .sort((a, b) =>
            (a.lastCommentAt ?? a.createdAt).localeCompare(b.lastCommentAt ?? b.createdAt),
          )
          .slice(0, 8)
          .map((i) => ({
            id: i.id,
            repoFullName: repoById.get(i.repoId)?.fullName ?? "",
            number: i.number,
            title: i.title,
            at: i.lastCommentAt ?? i.createdAt,
          }));
        return {
          totalOpen: count("open"),
          totalClosed: count("closed"),
          closedRecent: issues.filter(
            (i) => i.state === "CLOSED" && (i.closedAt ?? "") >= daysAgo(30),
          ).length,
          totalUnread: count("inbox"),
          needsReply: count("needsReply"),
          assigned: count("assigned"),
          stale: count("stale"),
          reposTracked: repos.filter((r) => !r.excluded).length,
          reposWithIssues: new Set(issues.filter((i) => i.state === "OPEN").map((i) => i.repoId))
            .size,
          topRepos: stats,
          days: [...days.entries()]
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([day, v]) => ({ day, ...v })),
          oldestUnanswered: waiting,
        };
      }),
    getSettings: () => later(() => settings, 30),
    setSettings: (next) =>
      later(() => {
        if (next.closedHistory !== settings.closedHistory)
          for (const r of repos) historyPending.add(r.id);
        settings = next;
        return settings;
      }, 60),
    savedViews: () => later(() => views, 30),
    saveView: (id, name, query, icon) =>
      later(() => {
        if (id !== null) {
          views = views.map((v) => (v.id === id ? { ...v, name, query, icon } : v));
          return views.find((v) => v.id === id) as SavedView;
        }
        const view = { id: Date.now(), name, query, icon, position: views.length + 1 };
        views = [...views, view];
        return view;
      }),
    deleteView: (id) =>
      later(() => {
        views = views.filter((v) => v.id !== id);
      }),
    rebuildHistory: () =>
      later(() => {
        for (const r of repos) historyPending.add(r.id);
      }, 80),
    bulkAssignSelf: (ids) =>
      later(() => {
        let done = 0;
        for (const id of ids) {
          const i = byId.get(id);
          if (!i || i.assignees.includes(VIEWER)) continue;
          i.assignees.push(VIEWER);
          i.comments = null;
          done++;
        }
        return { done, skipped: ids.length - done, failed: [] };
      }, 700),
    bulkAddLabel: (ids, name) =>
      later(() => {
        let done = 0;
        for (const id of ids) {
          const i = byId.get(id);
          const label =
            i &&
            (labelSets.get(i.repoId) ?? []).find(
              (l) => l.name.toLowerCase() === name.toLowerCase(),
            );
          if (!i || !label || i.labels.some((l) => l.name === label.name)) continue;
          i.labels.push(label);
          i.comments = null;
          done++;
        }
        return { done, skipped: ids.length - done, failed: [] };
      }, 800),
    bulkClose: (ids, reason) =>
      later(() => {
        let done = 0;
        for (const id of ids) {
          const i = byId.get(id);
          if (!i || i.state === "CLOSED") continue;
          i.state = "CLOSED";
          i.stateReason = reason;
          i.closedAt = iso(Date.now());
          i.seen = { updatedAt: i.updatedAt, commentCount: i.commentCount };
          i.comments = null;
          done++;
        }
        return { done, skipped: ids.length - done, failed: [] };
      }, 800),
  };

  const events: BackendEvents = {
    onProgress: progress.on,
    onDone: done.on,
    onError: failed.on,
    onStarted: started.on,
    onScheduled: scheduled.on,
  };
  return { backend, events };
}
