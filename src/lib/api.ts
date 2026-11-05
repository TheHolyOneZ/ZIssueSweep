import type { ActivityEntry } from "@/bindings/ActivityEntry";
import type { AssignableUser } from "@/bindings/AssignableUser";
import type { BulkResult } from "@/bindings/BulkResult";
import type { CloseReason } from "@/bindings/CloseReason";
import type { Facets } from "@/bindings/Facets";
import type { IssueDetail } from "@/bindings/IssueDetail";
import type { IssueFilter } from "@/bindings/IssueFilter";
import type { IssuePage } from "@/bindings/IssuePage";
import type { IssueSummary } from "@/bindings/IssueSummary";
import type { Label } from "@/bindings/Label";
import type { LabelInput } from "@/bindings/LabelInput";
import type { LensCount } from "@/bindings/LensCount";
import type { NewIssueInput } from "@/bindings/NewIssueInput";
import type { Overview } from "@/bindings/Overview";
import type { RateLimit } from "@/bindings/RateLimit";
import type { ReactionContent } from "@/bindings/ReactionContent";
import type { Repo } from "@/bindings/Repo";
import type { SavedView } from "@/bindings/SavedView";
import type { Settings } from "@/bindings/Settings";
import type { SweepProgress } from "@/bindings/SweepProgress";
import type { SweepReport } from "@/bindings/SweepReport";
import type { Viewer } from "@/bindings/Viewer";
import { isTauri } from "./platform";

export interface AuthStatus {
  signedIn: boolean;
  viewer: Viewer | null;
  storage: "keychain" | "file" | null;
  ghAvailable: boolean;
}

export interface AppInfo {
  platform: "linux" | "windows" | "macos" | "web";
  version: string;
}

export interface SweepStatus {
  running: boolean;
  nextAt: string | null;
  last: SweepReport | null;
  lastError: string | null;
  rateLimit: RateLimit | null;
}

export interface RepoFlags {
  pinned?: boolean;
  muted?: boolean;
  excluded?: boolean;
}

export interface ApiError {
  kind: string;
  message: string;
}

export interface Backend {
  appInfo(): Promise<AppInfo>;
  authStatus(): Promise<AuthStatus>;
  signIn(token: string): Promise<Viewer>;
  importGhToken(): Promise<Viewer>;
  signOut(wipe: boolean): Promise<void>;
  listRepos(): Promise<Repo[]>;
  setRepoFlags(id: string, flags: RepoFlags): Promise<void>;
  addRepo(fullName: string): Promise<Repo>;
  removeRepo(id: string): Promise<void>;
  discoverRepos(): Promise<number>;
  listIssues(filter: IssueFilter, limit: number, offset: number): Promise<IssuePage>;
  lensCounts(): Promise<LensCount[]>;
  facets(): Promise<Facets>;
  getIssue(id: string): Promise<IssueSummary>;
  cachedDetail(id: string): Promise<IssueDetail | null>;
  issueDetail(id: string): Promise<IssueDetail>;
  markRead(ids: string[]): Promise<void>;
  markUnread(ids: string[]): Promise<void>;
  markFilterRead(filter: IssueFilter): Promise<number>;
  snooze(ids: string[], until: string): Promise<void>;
  unsnooze(ids: string[]): Promise<void>;
  addComment(issueId: string, body: string): Promise<IssueDetail>;
  updateComment(issueId: string, commentId: string, body: string): Promise<IssueDetail>;
  deleteComment(issueId: string, commentId: string): Promise<IssueDetail>;
  setReaction(
    issueId: string,
    subjectId: string,
    content: ReactionContent,
    on: boolean,
  ): Promise<IssueDetail>;
  repoLabels(repoId: string): Promise<Label[]>;
  createLabel(repoId: string, input: LabelInput): Promise<Label>;
  updateLabel(repoId: string, currentName: string, input: LabelInput): Promise<Label>;
  deleteLabel(repoId: string, name: string): Promise<void>;
  setLabels(issueId: string, add: string[], remove: string[]): Promise<IssueDetail>;
  assignableUsers(repoId: string, query: string | null): Promise<AssignableUser[]>;
  mentionableUsers(repoId: string, query: string | null): Promise<AssignableUser[]>;
  setAssignees(issueId: string, addIds: string[], removeLogins: string[]): Promise<IssueDetail>;
  closeIssue(issueId: string, reason: CloseReason): Promise<IssueDetail>;
  reopenIssue(issueId: string): Promise<IssueDetail>;
  updateIssue(issueId: string, title: string | null, body: string | null): Promise<IssueDetail>;
  createIssue(input: NewIssueInput): Promise<IssueSummary>;
  renderMarkdown(text: string, repoId: string | null): Promise<string>;
  sweepNow(full: boolean): Promise<SweepReport>;
  sweepStatus(): Promise<SweepStatus>;
  recentActivity(limit: number): Promise<ActivityEntry[]>;
  overview(): Promise<Overview>;
  getSettings(): Promise<Settings>;
  setSettings(settings: Settings): Promise<Settings>;
  savedViews(): Promise<SavedView[]>;
  saveView(id: number | null, name: string, query: string, icon: string): Promise<SavedView>;
  deleteView(id: number): Promise<void>;
  bulkAssignSelf(ids: string[]): Promise<BulkResult>;
  bulkAddLabel(ids: string[], name: string): Promise<BulkResult>;
  bulkClose(ids: string[], reason: CloseReason): Promise<BulkResult>;
  rebuildHistory(): Promise<void>;
}

export interface BackendEvents {
  onProgress(cb: (p: SweepProgress) => void): () => void;
  onDone(cb: (r: SweepReport) => void): () => void;
  onError(cb: (e: ApiError) => void): () => void;
  onStarted(cb: (full: boolean) => void): () => void;
  onScheduled(cb: (nextAt: string | null) => void): () => void;
}

async function tauriBackend(): Promise<{ backend: Backend; events: BackendEvents }> {
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  const call =
    <T>(cmd: string) =>
    (args?: Record<string, unknown>) =>
      invoke<T>(cmd, args);
  const backend: Backend = {
    appInfo: () => call<AppInfo>("app_info")(),
    authStatus: () => call<AuthStatus>("auth_status")(),
    signIn: (token) => call<Viewer>("sign_in")({ token }),
    importGhToken: () => call<Viewer>("import_gh_token")(),
    signOut: (wipe) => call<void>("sign_out")({ wipe }),
    listRepos: () => call<Repo[]>("list_repos")(),
    setRepoFlags: (id, flags) => call<void>("set_repo_flags")({ id, flags }),
    addRepo: (fullName) => call<Repo>("add_repo")({ fullName }),
    removeRepo: (id) => call<void>("remove_repo")({ id }),
    discoverRepos: () => call<number>("discover_repos")(),
    listIssues: (filter, limit, offset) =>
      call<IssuePage>("list_issues")({ filter, limit, offset }),
    lensCounts: () => call<LensCount[]>("lens_counts")(),
    facets: () => call<Facets>("facets")(),
    getIssue: (id) => call<IssueSummary>("get_issue")({ id }),
    cachedDetail: (id) => call<IssueDetail | null>("cached_detail")({ id }),
    issueDetail: (id) => call<IssueDetail>("issue_detail")({ id }),
    markRead: (ids) => call<void>("mark_read")({ ids }),
    markUnread: (ids) => call<void>("mark_unread")({ ids }),
    markFilterRead: (filter) => call<number>("mark_filter_read")({ filter }),
    snooze: (ids, until) => call<void>("snooze")({ ids, until }),
    unsnooze: (ids) => call<void>("unsnooze")({ ids }),
    addComment: (issueId, body) => call<IssueDetail>("add_comment")({ issueId, body }),
    updateComment: (issueId, commentId, body) =>
      call<IssueDetail>("update_comment")({ issueId, commentId, body }),
    deleteComment: (issueId, commentId) =>
      call<IssueDetail>("delete_comment")({ issueId, commentId }),
    setReaction: (issueId, subjectId, content, on) =>
      call<IssueDetail>("set_reaction")({ issueId, subjectId, content, on }),
    repoLabels: (repoId) => call<Label[]>("repo_labels")({ repoId }),
    createLabel: (repoId, input) => call<Label>("create_label")({ repoId, input }),
    updateLabel: (repoId, currentName, input) =>
      call<Label>("update_label")({ repoId, currentName, input }),
    deleteLabel: (repoId, name) => call<void>("delete_label")({ repoId, name }),
    setLabels: (issueId, add, remove) => call<IssueDetail>("set_labels")({ issueId, add, remove }),
    assignableUsers: (repoId, query) =>
      call<AssignableUser[]>("assignable_users")({ repoId, query }),
    mentionableUsers: (repoId, query) =>
      call<AssignableUser[]>("mentionable_users")({ repoId, query }),
    setAssignees: (issueId, addIds, removeLogins) =>
      call<IssueDetail>("set_assignees")({ issueId, addIds, removeLogins }),
    closeIssue: (issueId, reason) => call<IssueDetail>("close_issue")({ issueId, reason }),
    reopenIssue: (issueId) => call<IssueDetail>("reopen_issue")({ issueId }),
    updateIssue: (issueId, title, body) =>
      call<IssueDetail>("update_issue")({ issueId, title, body }),
    createIssue: (input) => call<IssueSummary>("create_issue")({ input }),
    renderMarkdown: (text, repoId) => call<string>("render_markdown")({ text, repoId }),
    sweepNow: (full) => call<SweepReport>("sweep_now")({ full }),
    sweepStatus: () => call<SweepStatus>("sweep_status")(),
    recentActivity: (limit) => call<ActivityEntry[]>("recent_activity")({ limit }),
    overview: () => call<Overview>("overview")(),
    getSettings: () => call<Settings>("get_settings")(),
    setSettings: (settings) => call<Settings>("set_settings")({ settings }),
    savedViews: () => call<SavedView[]>("saved_views")(),
    saveView: (id, name, query, icon) => call<SavedView>("save_view")({ id, name, query, icon }),
    deleteView: (id) => call<void>("delete_view")({ id }),
    bulkAssignSelf: (ids) => call<BulkResult>("bulk_assign_self")({ ids }),
    bulkAddLabel: (ids, name) => call<BulkResult>("bulk_add_label")({ ids, name }),
    bulkClose: (ids, reason) => call<BulkResult>("bulk_close")({ ids, reason }),
    rebuildHistory: () => call<void>("rebuild_history")(),
  };
  const sub =
    <T>(name: string) =>
    (cb: (payload: T) => void) => {
      let off: (() => void) | null = null;
      let cancelled = false;
      listen<T>(name, (e) => cb(e.payload)).then((unlisten) => {
        if (cancelled) unlisten();
        else off = unlisten;
      });
      return () => {
        cancelled = true;
        off?.();
      };
    };
  const events: BackendEvents = {
    onProgress: sub<SweepProgress>("sweep://progress"),
    onDone: sub<SweepReport>("sweep://done"),
    onError: sub<ApiError>("sweep://error"),
    onStarted: sub<boolean>("sweep://started"),
    onScheduled: (cb) => sub<{ nextAt: string | null }>("sweep://scheduled")((p) => cb(p.nextAt)),
  };
  return { backend, events };
}

let ready: Promise<{ backend: Backend; events: BackendEvents }> | null = null;

export function connect(): Promise<{ backend: Backend; events: BackendEvents }> {
  if (!ready) {
    ready = isTauri ? tauriBackend() : import("./mock/backend").then((m) => m.createMockBackend());
  }
  return ready;
}

export let api: Backend = new Proxy({} as Backend, {
  get(_, prop: keyof Backend) {
    return async (...args: unknown[]) => {
      const { backend } = await connect();
      const fn = backend[prop] as (...a: unknown[]) => Promise<unknown>;
      return fn(...args);
    };
  },
});

export let events: BackendEvents = {
  onProgress: (cb) => deferred((e) => e.onProgress(cb)),
  onDone: (cb) => deferred((e) => e.onDone(cb)),
  onError: (cb) => deferred((e) => e.onError(cb)),
  onStarted: (cb) => deferred((e) => e.onStarted(cb)),
  onScheduled: (cb) => deferred((e) => e.onScheduled(cb)),
};

function deferred(attach: (e: BackendEvents) => () => void): () => void {
  let off: (() => void) | null = null;
  let cancelled = false;
  connect().then(({ events: e }) => {
    if (!cancelled) off = attach(e);
  });
  return () => {
    cancelled = true;
    off?.();
  };
}

export function setBackendForTests(b: Backend, e: BackendEvents) {
  api = b;
  events = e;
}

export function errorMessage(error: unknown): string {
  if (!error) return "Something went wrong";
  if (typeof error === "string") return error;
  if (typeof error === "object" && "message" in error) return String((error as ApiError).message);
  return String(error);
}

export async function openExternal(url: string) {
  if (isTauri) {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  } else {
    window.open(url, "_blank", "noopener");
  }
}
