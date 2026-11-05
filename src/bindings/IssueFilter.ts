import type { Lens } from "./Lens";
import type { RangeFilter } from "./RangeFilter";
import type { SortKey } from "./SortKey";

export type IssueFilter = { lens: Lens, repos: Array<string>, excludeRepos: Array<string>, owners: Array<string>, excludeOwners: Array<string>, labels: Array<string>, excludeLabels: Array<string>, assignees: Array<string>, excludeAssignees: Array<string>, authors: Array<string>, excludeAuthors: Array<string>, state: string | null, unreadOnly: boolean, needsReply: boolean, noAssignee: boolean, noLabel: boolean, noComments: boolean, reasons: Array<string>, milestones: Array<string>, noMilestone: boolean, ranges: Array<RangeFilter>, text: string | null, sort: SortKey, includeMuted: boolean, };
