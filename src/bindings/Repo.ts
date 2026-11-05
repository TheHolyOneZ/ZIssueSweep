import type { Affiliation } from "./Affiliation";

export type Repo = { id: string, owner: string, name: string, fullName: string, description: string | null, url: string, isPrivate: boolean, isArchived: boolean, isFork: boolean, hasIssues: boolean, affiliation: Affiliation, viewerPermission: string | null, pushedAt: string | null, openIssueCount: number, pinned: boolean, muted: boolean, excluded: boolean, lastSweptAt: string | null, cachedOpen: number, cachedClosed: number, unread: number, history: string, };
