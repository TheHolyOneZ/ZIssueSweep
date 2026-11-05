import type { Actor } from "./Actor";
import type { ReactionGroup } from "./ReactionGroup";

export type Comment = { id: string, url: string, author: Actor | null, authorAssociation: string | null, body: string, bodyHtml: string, createdAt: string, updatedAt: string, lastEditedAt: string | null, isMinimized: boolean, minimizedReason: string | null, viewerDidAuthor: boolean, viewerCanUpdate: boolean, viewerCanDelete: boolean, reactions: Array<ReactionGroup>, replyTo: string | null, };
