import type { Comment } from "./Comment";
import type { IssueSummary } from "./IssueSummary";
import type { ReactionGroup } from "./ReactionGroup";
import type { TimelineEvent } from "./TimelineEvent";

export type IssueDetail = { summary: IssueSummary, body: string, bodyHtml: string, viewerCanUpdate: boolean, viewerDidAuthor: boolean, reactions: Array<ReactionGroup>, comments: Array<Comment>, timeline: Array<TimelineEvent>, fetchedAt: string, };
