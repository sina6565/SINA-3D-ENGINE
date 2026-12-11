import type { BuildId, ProjectId } from "./ids.js";
export interface BuildInput {
  readonly projectId: ProjectId; readonly target: string; readonly preset?: string;
  readonly outputFormat?: string; readonly options?: Readonly<Record<string, string | number | boolean>>;
}
export type BuildStatusValue = "queued" | "running" | "succeeded" | "failed" | "cancelled";
export interface BuildHandle { readonly projectId: ProjectId; readonly buildId: BuildId; readonly status: BuildStatusValue; }
export interface BuildStatusQuery { readonly projectId: ProjectId; readonly buildId: BuildId; }
export interface BuildArtifact {
  readonly name: string; readonly target: string; readonly sizeBytes: number;
  readonly sha256: string; readonly downloadToken?: string;
}
export interface BuildStatus extends BuildHandle {
  readonly progress: number; readonly startedAt?: string; readonly completedAt?: string;
  readonly errorCode?: string; readonly artifacts: readonly BuildArtifact[];
}
