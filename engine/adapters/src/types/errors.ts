import type { ProjectId, RunId, TraceId } from "./ids.js";

export type SinaErrorCode =
  | "VALIDATION" | "NOT_FOUND" | "CONFLICT" | "UNAUTHORIZED" | "FORBIDDEN"
  | "TIMEOUT" | "CANCELLED" | "RATE_LIMITED" | "PERSISTENCE"
  | "ADAPTER_UNAVAILABLE" | "INTERNAL";

export interface SinaError extends Error {
  readonly name: "SinaError";
  readonly code: SinaErrorCode;
  readonly retryable: boolean;
  readonly traceId?: TraceId;
  readonly cause?: unknown;
}

export type SinaErrorExtra = Partial<Pick<SinaError, "traceId" | "cause">>;

export function makeSinaError(
  code: SinaErrorCode,
  message: string,
  retryable = false,
  extra: SinaErrorExtra = {},
): SinaError {
  const error = new Error(message) as SinaError;
  Object.defineProperties(error, {
    name: { value: "SinaError", enumerable: true },
    code: { value: code, enumerable: true },
    retryable: { value: retryable, enumerable: true },
    ...("traceId" in extra ? { traceId: { value: extra.traceId, enumerable: true } } : {}),
    ...("cause" in extra ? { cause: { value: extra.cause, enumerable: false } } : {}),
  });
  return error;
}

export type EngineErrorSeverity = "info" | "warning" | "error" | "fatal";
export type EngineErrorCategory = "script" | "resource" | "physics" | "render" | "runtime" | "build" | "unknown";

export interface EngineError {
  readonly id: string;
  readonly message: string;
  readonly severity: EngineErrorSeverity;
  readonly category: EngineErrorCategory;
  readonly projectId: ProjectId;
  readonly runId?: RunId;
  readonly fingerprint?: string;
  readonly occurredAt: string;
  /** Internal stack is not exposed through MCP responses. */
  readonly stack?: string;
}
