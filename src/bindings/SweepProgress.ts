import type { SweepPhase } from "./SweepPhase";

export type SweepProgress = { phase: SweepPhase, done: number, total: number, current: string | null, };
