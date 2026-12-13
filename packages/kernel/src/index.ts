import { randomUUID } from "node:crypto";
import type {
  EngineError,
  EngineErrorCode,
  JsonValue,
  Result,
  ResultMeta
} from "@sina/contracts";

export function createId(prefix: string): string {
  return `${prefix}_${randomUUID()}`;
}

export function success<T>(value: T): Result<T> {
  return { ok: true, value };
}

export function failure<T = never>(
  code: EngineErrorCode,
  message: string,
  details?: EngineError["details"]
): Result<T> {
  const error: EngineError =
    details === undefined ? { code, message } : { code, message, details };
  return { ok: false, error };
}

export function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableSerialize).join(",")}]`;
  }
  const entries = Object.entries(value).sort(([left], [right]) =>
    left < right ? -1 : left > right ? 1 : 0
  );
  return `{${entries
    .map(([key, item]) => `${JSON.stringify(key)}:${stableSerialize(item)}`)
    .join(",")}}`;
}

export function clone<T>(value: T): T {
  return structuredClone(value);
}

export function canonicalJSON(value: unknown): string {
  return serializeCanonical(value, new WeakSet<object>());
}

function serializeCanonical(value: unknown, ancestors: WeakSet<object>): string {
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError("canonicalJSON rejects NaN and Infinity.");
    }
    return JSON.stringify(value);
  }
  if (typeof value !== "object") {
    throw new TypeError(`canonicalJSON rejects ${typeof value} values.`);
  }
  if (ancestors.has(value)) {
    throw new TypeError("canonicalJSON rejects circular references.");
  }

  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) {
      throw new TypeError("canonicalJSON rejects invalid Dates.");
    }
    throw new TypeError("canonicalJSON rejects Date values.");
  }

  if (Array.isArray(value)) {
    const ownKeys = Reflect.ownKeys(value);
    if (
      ownKeys.length !== value.length + 1 ||
      ownKeys.some(
        (key) =>
          typeof key === "symbol" ||
          (key !== "length" &&
            (!/^(0|[1-9]\\d*)$/.test(key) ||
              Number(key) >= value.length))
      )
    ) {
      throw new TypeError(
        "canonicalJSON rejects sparse arrays and extra array properties."
      );
    }

    ancestors.add(value);
    const entries: string[] = [];
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (descriptor === undefined) {
        ancestors.delete(value);
        throw new TypeError("canonicalJSON rejects sparse arrays.");
      }
      if (!("value" in descriptor)) {
        ancestors.delete(value);
        throw new TypeError("canonicalJSON rejects array getters.");
      }
      entries.push(serializeCanonical(descriptor.value, ancestors));
    }
    ancestors.delete(value);
    return `[${entries.join(",")}]`;
  }

  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError("canonicalJSON rejects non-plain objects.");
  }
  if (Object.getOwnPropertySymbols(value).length > 0) {
    throw new TypeError("canonicalJSON rejects symbol-keyed properties.");
  }

  const normalized: Record<string, unknown> = Object.create(null) as Record<
    string,
    unknown
  >;
  ancestors.add(value);
  const keys = Object.keys(value).sort((left, right) =>
    left < right ? -1 : left > right ? 1 : 0
  );
  if (Reflect.ownKeys(value).length !== keys.length) {
    ancestors.delete(value);
    throw new TypeError("canonicalJSON rejects non-enumerable properties.");
  }
  for (const key of keys) {
    if (key === "__proto__") {
      ancestors.delete(value);
      throw new TypeError('canonicalJSON rejects the "__proto__" key.');
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor === undefined) continue;
    if (!("value" in descriptor)) {
      ancestors.delete(value);
      throw new TypeError("canonicalJSON rejects object getters.");
    }
    normalized[key] = descriptor.value;
  }
  const entries = Object.keys(normalized).map(
    (key) =>
      `${JSON.stringify(key)}:${serializeCanonical(normalized[key], ancestors)}`
  );
  ancestors.delete(value);
  return `{${entries.join(",")}}`;
}

export function replayResult<T>(stored: Result<T>, key: string): Result<T> {
  const meta: ResultMeta = {
    ...(stored.meta ?? {}),
    idempotencyKey: key,
    replayed: true
  };
  if (stored.ok) {
    return { ok: true, value: stored.value, meta };
  }
  return { ok: false, error: stored.error, meta };
}

interface OperationSequence {
  sequence: number;
  fencingToken: number;
}

const operationSequences = new Map<string, OperationSequence>();

/**
 * Advances an operation sequence in process-local state. Phase 2 must move
 * this state to persistent storage before it can fence operations across restarts.
 */
export function bumpOperationSequence(
  taskId: string,
  fencingToken = 0
): number {
  if (taskId.length === 0) {
    throw new TypeError("taskId must be a non-empty string.");
  }
  if (!Number.isSafeInteger(fencingToken) || fencingToken < 0) {
    throw new TypeError("Fencing token must be a non-negative safe integer.");
  }

  const current = operationSequences.get(taskId);
  if (current !== undefined && fencingToken < current.fencingToken) {
    throw new RangeError("Stale fencing token.");
  }
  const sequence = (current?.sequence ?? 0) + 1;
  operationSequences.set(taskId, { sequence, fencingToken });
  return sequence;
}