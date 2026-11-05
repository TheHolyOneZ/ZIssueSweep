import type { DayCount } from "./DayCount";
import type { IssueRef } from "./IssueRef";
import type { RepoStat } from "./RepoStat";

export type Overview = { totalOpen: number, totalClosed: number, closedRecent: number, totalUnread: number, needsReply: number, assigned: number, stale: number, reposTracked: number, reposWithIssues: number, topRepos: Array<RepoStat>, days: Array<DayCount>, oldestUnanswered: Array<IssueRef>, };
