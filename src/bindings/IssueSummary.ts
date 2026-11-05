import type { Actor } from "./Actor";
import type { Label } from "./Label";
import type { UnreadKind } from "./UnreadKind";

export type IssueSummary = { id: string, repoId: string, repoFullName: string, repoOwner: string, repoName: string, number: number, title: string, state: string, stateReason: string | null, url: string, author: Actor | null, createdAt: string, updatedAt: string, closedAt: string | null, labels: Array<Label>, assignees: Array<Actor>, milestone: string | null, commentCount: number, reactionCount: number, lastCommentAuthor: string | null, lastCommentAt: string | null, snippet: string, locked: boolean, unread: UnreadKind, newComments: number, snoozedUntil: string | null, needsReply: boolean, };
