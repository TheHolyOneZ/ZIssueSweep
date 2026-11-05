import type { RateLimit } from "./RateLimit";
import type { SweepEvent } from "./SweepEvent";

export type SweepReport = { startedAt: string, finishedAt: string, full: boolean, reposSwept: number, issuesTouched: number, newIssues: number, newComments: number, historyLoaded: number, events: Array<SweepEvent>, errors: Array<string>, rateLimit: RateLimit | null, };
