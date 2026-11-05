import type { Lens } from "./Lens";
import type { SortKey } from "./SortKey";

export type IssueFilter = { lens: Lens, repos: Array<string>, owners: Array<string>, labels: Array<string>, excludeLabels: Array<string>, assignees: Array<string>, excludeAssignees: Array<string>, authors: Array<string>, excludeAuthors: Array<string>, state: string | null, unreadOnly: boolean, needsReply: boolean, noAssignee: boolean, noLabel: boolean, noComments: boolean, text: string | null, sort: SortKey, includeMuted: boolean, };
