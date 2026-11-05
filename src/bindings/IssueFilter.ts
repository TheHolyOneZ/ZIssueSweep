import type { Lens } from "./Lens";
import type { SortKey } from "./SortKey";

export type IssueFilter = { lens: Lens, repos: Array<string>, owners: Array<string>, labels: Array<string>, excludeLabels: Array<string>, assignees: Array<string>, authors: Array<string>, state: string | null, unreadOnly: boolean, noAssignee: boolean, noLabel: boolean, text: string | null, sort: SortKey, includeMuted: boolean, };
