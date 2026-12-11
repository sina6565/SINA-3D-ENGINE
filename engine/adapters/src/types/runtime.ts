import type { ProjectId, SceneId, RunId } from "./ids.js";
import type { CallOptions } from "./call-options.js";
export type RunStatus = "starting" | "running" | "exited" | "crashed" | "stopped";
export interface RunGameInput {
  readonly projectId: ProjectId; readonly sceneId: SceneId; readonly headless?: boolean;
  readonly timeoutMs?: number; readonly recordFrames?: boolean;
  readonly replayInputs?: Readonly<Record<string, unknown>>; readonly env?: Readonly<Record<string, string>>;
}
export interface RuntimeHandle {
  readonly projectId: ProjectId; readonly runId: RunId; readonly status: RunStatus;
  readonly startedAt: string; readonly endedAt?: string; readonly exitCode?: number;
}
export interface StopGameInput { readonly projectId: ProjectId; readonly runId: RunId; }
export interface ScreenshotInput {
  readonly projectId: ProjectId; readonly runId: RunId; readonly width?: number; readonly height?: number;
}
export interface ScreenshotResult {
  readonly runId: RunId; readonly mimeType: "image/png" | "image/jpeg";
  readonly base64: string; readonly width: number; readonly height: number; readonly capturedAt: string;
}
export interface ErrorQuery { readonly projectId: ProjectId; readonly runId?: RunId; readonly since?: string; readonly limit?: number; }
export interface RunLogQuery { readonly projectId: ProjectId; readonly runId: RunId; readonly cursor?: string; readonly limit?: number; }
export interface LogEntry {
  readonly timestamp: string; readonly level: "debug" | "info" | "warning" | "error";
  readonly message: string; readonly fields?: Readonly<Record<string, string | number | boolean>>;
}
export type RuntimeCallOptions = CallOptions;
