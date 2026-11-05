import type { SweepEventKind } from "./SweepEventKind";

export type SweepEvent = { kind: SweepEventKind, issueId: string, repoFullName: string, number: number, title: string, actor: string | null, at: string, mentionsViewer: boolean, };
