import { DatabaseSync } from "node:sqlite";
import type { JsonValue, Result } from "@sina/contracts";
import { canonicalJSON, failure, success } from "@sina/kernel";

export type TaskStatus = "pending" | "running" | "succeeded";

export interface StoredTask {
  taskId: string;
  status: TaskStatus;
  payload: JsonValue;
  result?: JsonValue;
  attempts: number;
  fencingToken: number;
  leaseOwner?: string;
  leaseExpiresAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface TaskLease {
  taskId: string;
  workerId: string;
  fencingToken: number;
  leaseExpiresAt: number;
  payload: JsonValue;
}

/**
 * SQLite-backed task state with atomic claims and monotonically increasing
 * fencing tokens. Outbox delivery and crash-safe acknowledgement are separate
 * Phase 2 milestones and are intentionally not implemented here.
 */
export class SqliteTaskStateStore {
  private readonly database: DatabaseSync;

  constructor(databasePath: string) {
    if (databasePath.trim().length === 0) {
      throw new TypeError("databasePath must be a non-empty string.");
    }
    this.database = new DatabaseSync(databasePath);
    this.database.exec(
      "PRAGMA journal_mode = WAL; " +
        "PRAGMA synchronous = FULL; " +
        "PRAGMA busy_timeout = 5000; " +
        "PRAGMA foreign_keys = ON;"
    );
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS sina_tasks (
        task_id TEXT PRIMARY KEY,
        status TEXT NOT NULL CHECK (status IN ('pending', 'running', 'succeeded')),
        payload_json TEXT NOT NULL,
        result_json TEXT,
        attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
        fencing_token INTEGER NOT NULL DEFAULT 0 CHECK (fencing_token >= 0),
        lease_owner TEXT,
        lease_expires_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        CHECK (
          (status = 'running' AND lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL)
          OR
          (status != 'running' AND lease_owner IS NULL AND lease_expires_at IS NULL)
        )
      )
    `);
  }

  createTask(taskId: string, payload: JsonValue, now = Date.now()): Result<StoredTask> {
    if (!isNonEmptyString(taskId) || !isTimestamp(now)) {
      return failure("VALIDATION_ERROR", "Task ID and creation timestamp are invalid.");
    }
    let payloadJson: string;
    try {
      payloadJson = canonicalJSON(payload);
    } catch (error) {
      return failure("VALIDATION_ERROR", safeMessage(error));
    }
    try {
      this.database
        .prepare(
          "INSERT INTO sina_tasks " +
            "(task_id, status, payload_json, attempts, fencing_token, created_at, updated_at) " +
            "VALUES (?, 'pending', ?, 0, 0, ?, ?)"
        )
        .run(taskId, payloadJson, now, now);
      return this.getTask(taskId);
    } catch {
      return failure("CONFLICT", "Task already exists or could not be created.");
    }
  }

  getTask(taskId: string): Result<StoredTask> {
    if (!isNonEmptyString(taskId)) {
      return failure("VALIDATION_ERROR", "Task ID must be a non-empty string.");
    }
    try {
      const row = this.readRow(taskId);
      if (row === undefined) {
        return failure("NOT_FOUND", "Task does not exist.", { taskId });
      }
      return this.toStoredTask(row);
    } catch (error) {
      return failure("INTEGRITY_ERROR", safeMessage(error), { taskId });
    }
  }

  claimTask(
    taskId: string,
    workerId: string,
    leaseMs: number,
    now = Date.now()
  ): Result<TaskLease> {
    if (
      !isNonEmptyString(taskId) ||
      !isNonEmptyString(workerId) ||
      !Number.isSafeInteger(leaseMs) ||
      leaseMs <= 0 ||
      !isTimestamp(now) ||
      !Number.isSafeInteger(now + leaseMs)
    ) {
      return failure("VALIDATION_ERROR", "Task claim parameters are invalid.");
    }

    try {
      return this.transaction(() => {
        const row = this.readRow(taskId);
        if (row === undefined) {
          return failure("NOT_FOUND", "Task does not exist.", { taskId });
        }
        if (row.status === "succeeded") {
          return failure("CONFLICT", "A completed task cannot be claimed.", { taskId });
        }
        if (row.status === "running" && row.lease_expires_at !== null && row.lease_expires_at > now) {
          return failure("CONFLICT", "Task already has an active lease.", { taskId });
        }
        if (row.status === "running" && (row.lease_expires_at === null || row.lease_owner === null)) {
          return failure("INTEGRITY_ERROR", "Running task has incomplete lease metadata.", { taskId });
        }

        const fencingToken = row.fencing_token + 1;
        const attempts = row.attempts + 1;
        const leaseExpiresAt = now + leaseMs;
        if (!Number.isSafeInteger(fencingToken) || !Number.isSafeInteger(attempts)) {
          return failure("INTEGRITY_ERROR", "Task fencing or attempt counter exceeded safe integer range.", { taskId });
        }

        this.database
          .prepare(
            "UPDATE sina_tasks SET status = 'running', attempts = ?, fencing_token = ?, " +
              "lease_owner = ?, lease_expires_at = ?, updated_at = ? WHERE task_id = ?"
          )
          .run(attempts, fencingToken, workerId, leaseExpiresAt, now, taskId);

        const payload = parseJson(row.payload_json);
        if (payload === undefined) {
          return failure("INTEGRITY_ERROR", "Stored task payload is not valid JSON.", { taskId });
        }
        return success({ taskId, workerId, fencingToken, leaseExpiresAt, payload });
      });
    } catch (error) {
      return failure("INTERNAL_ERROR", safeMessage(error));
    }
  }

  renewClaim(lease: TaskLease, leaseMs: number, now = Date.now()): Result<TaskLease> {
    if (!isValidLease(lease) || !Number.isSafeInteger(leaseMs) || leaseMs <= 0 ||
        !isTimestamp(now) || !Number.isSafeInteger(now + leaseMs)) {
      return failure("VALIDATION_ERROR", "Lease renewal parameters are invalid.");
    }
    try {
      return this.transaction(() => {
        const row = this.readRow(lease.taskId);
        if (!this.ownsActiveLease(row, lease, now)) {
          return failure("CONFLICT", "Lease is stale, expired, or owned by another worker.", {
            taskId: lease.taskId
          });
        }
        const leaseExpiresAt = now + leaseMs;
        this.database
          .prepare(
            "UPDATE sina_tasks SET lease_expires_at = ?, updated_at = ? " +
              "WHERE task_id = ? AND status = 'running' AND lease_owner = ? AND fencing_token = ?"
          )
          .run(leaseExpiresAt, now, lease.taskId, lease.workerId, lease.fencingToken);
        return success({ ...lease, leaseExpiresAt });
      });
    } catch (error) {
      return failure("INTERNAL_ERROR", safeMessage(error));
    }
  }

  releaseClaim(lease: TaskLease, now = Date.now()): Result<StoredTask> {
    if (!isValidLease(lease) || !isTimestamp(now)) {
      return failure("VALIDATION_ERROR", "Lease release parameters are invalid.");
    }
    try {
      return this.transaction(() => {
        const row = this.readRow(lease.taskId);
        if (!this.ownsActiveLease(row, lease, now)) {
          return failure("CONFLICT", "Lease is stale, expired, or owned by another worker.", {
            taskId: lease.taskId
          });
        }
        this.database
          .prepare(
            "UPDATE sina_tasks SET status = 'pending', lease_owner = NULL, " +
              "lease_expires_at = NULL, updated_at = ? " +
              "WHERE task_id = ? AND status = 'running' AND lease_owner = ? AND fencing_token = ?"
          )
          .run(now, lease.taskId, lease.workerId, lease.fencingToken);
        return this.getTask(lease.taskId);
      });
    } catch (error) {
      return failure("INTERNAL_ERROR", safeMessage(error));
    }
  }

  completeTask(lease: TaskLease, result: JsonValue, now = Date.now()): Result<StoredTask> {
    if (!isValidLease(lease) || !isTimestamp(now)) {
      return failure("VALIDATION_ERROR", "Task completion parameters are invalid.");
    }
    let resultJson: string;
    try {
      resultJson = canonicalJSON(result);
    } catch (error) {
      return failure("VALIDATION_ERROR", safeMessage(error));
    }
    try {
      return this.transaction(() => {
        const row = this.readRow(lease.taskId);
        if (!this.ownsActiveLease(row, lease, now)) {
          return failure("CONFLICT", "Lease is stale, expired, or owned by another worker.", {
            taskId: lease.taskId
          });
        }
        this.database
          .prepare(
            "UPDATE sina_tasks SET status = 'succeeded', result_json = ?, lease_owner = NULL, " +
              "lease_expires_at = NULL, updated_at = ? " +
              "WHERE task_id = ? AND status = 'running' AND lease_owner = ? AND fencing_token = ?"
          )
          .run(resultJson, now, lease.taskId, lease.workerId, lease.fencingToken);
        return this.getTask(lease.taskId);
      });
    } catch (error) {
      return failure("INTERNAL_ERROR", safeMessage(error));
    }
  }

  close(): void {
    this.database.close();
  }

  private readRow(taskId: string): TaskRow | undefined {
    return this.database
      .prepare("SELECT * FROM sina_tasks WHERE task_id = ?")
      .get(taskId) as TaskRow | undefined;
  }

  private ownsActiveLease(
    row: TaskRow | undefined,
    lease: TaskLease,
    now: number
  ): row is TaskRow {
    return (
      row !== undefined &&
      row.status === "running" &&
      row.lease_owner === lease.workerId &&
      row.fencing_token === lease.fencingToken &&
      row.lease_expires_at !== null &&
      row.lease_expires_at > now
    );
  }

  private toStoredTask(row: TaskRow): Result<StoredTask> {
    const payload = parseJson(row.payload_json);
    const result = row.result_json === null ? undefined : parseJson(row.result_json);
    if (payload === undefined || (row.result_json !== null && result === undefined)) {
      return failure("INTEGRITY_ERROR", "Stored task JSON is corrupt.", { taskId: row.task_id });
    }
    return success({
      taskId: row.task_id,
      status: row.status,
      payload,
      ...(result === undefined ? {} : { result }),
      attempts: row.attempts,
      fencingToken: row.fencing_token,
      ...(row.lease_owner === null ? {} : { leaseOwner: row.lease_owner }),
      ...(row.lease_expires_at === null ? {} : { leaseExpiresAt: row.lease_expires_at }),
      createdAt: row.created_at,
      updatedAt: row.updated_at
    });
  }

  private transaction<T>(callback: () => T): T {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const value = callback();
      this.database.exec("COMMIT");
      return value;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }
}

interface TaskRow {
  task_id: string;
  status: TaskStatus;
  payload_json: string;
  result_json: string | null;
  attempts: number;
  fencing_token: number;
  lease_owner: string | null;
  lease_expires_at: number | null;
  created_at: number;
  updated_at: number;
}

function parseJson(value: string): JsonValue | undefined {
  try {
    const parsed: unknown = JSON.parse(value);
    return isJsonValue(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function isJsonValue(value: unknown): value is JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return true;
  }
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return (
    (prototype === Object.prototype || prototype === null) &&
    Object.values(value).every(isJsonValue)
  );
}

function isValidLease(value: TaskLease): boolean {
  return (
    isNonEmptyString(value.taskId) &&
    isNonEmptyString(value.workerId) &&
    Number.isSafeInteger(value.fencingToken) &&
    value.fencingToken > 0 &&
    isTimestamp(value.leaseExpiresAt)
  );
}

function isNonEmptyString(value: string): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

function isTimestamp(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function safeMessage(error: unknown): string {
  return error instanceof Error ? error.message : "SQLite task state operation failed.";
}
