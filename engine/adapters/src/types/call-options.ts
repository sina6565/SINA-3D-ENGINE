import type { TraceId } from "./ids.js";

export interface CallOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly idempotencyKey?: string;
  readonly traceId?: TraceId;
  readonly auditTags?: Readonly<Record<string, string>>;
}

export const DEFAULT_TIMEOUTS = {
  read: 10_000,
  write: 30_000,
  runtime: 180_000,
  build: 600_000,
} as const;

export type TimeoutClass = keyof typeof DEFAULT_TIMEOUTS;
