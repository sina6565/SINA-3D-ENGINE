import { DatabaseSync } from "node:sqlite";
import type { JsonValue, Result } from "@sina/contracts";
import { canonicalJSON, failure, success } from "@sina/kernel";
import type { StoredTask, TaskLease } from "./task-state-store.js";
import { SqliteTaskStateStore } from "./task-state-store.js";

export type OutboxStatus = "pending" | "delivering" | "delivered";

export interface OutboxMessageInput {
  /** Globally unique, caller-chosen message ID (used for consumer-side dedupe). */
  messageId: string;
  topic: string;
  payload: JsonValue;
}

export interface OutboxMessage extends OutboxMessageInput {
  taskId: string;
  /** Fencing token of the task lease that produced the message. */
  producerFencingToken: number;
  /** Per-task, gapless, 1-based sequence assigned at commit time. */
  sequence: number;
  status: OutboxStatus;
  deliveryAttempts: number;
  deliveryToken: number;
  deliveryOwner?: string;
  deliveryExpiresAt?: number;
  createdAt: number;
  deliveredAt?: number;
}

export interface OutboxDelivery {
  messageId: string;
  workerId: string;
  deliveryToken: number;
  deliveryExpiresAt: number;
}

export interface CompletionWithOutbox {
  task: StoredTask;
  messages: OutboxMessage[];
}

export interface OutboxRecoveryReport {
  /** Deliveries whose lease expired and were returned to pending. */
  releasedDeliveries: number;
  /** Tasks whose execution lease expired and were returned to pending. */
  releasedTasks: number;
}

/**
 * Transactional outbox stored in the same SQLite database as the task state.
 *
 * Task completion and outbox enqueue commit in ONE transaction: either the task
 * becomes `succeeded` and every message is durably queued, or nothing changes.
 * Delivery is at-least-once with fenced delivery leases; consumers must dedupe
 * on `messageId` (which is a primary key here, so a duplicate can never be queued).
 */
export class SqliteOutboxStore {
  private readonly database: DatabaseSync;
  readonly tasks: SqliteTaskStateStore;

  constructor(databasePath: string) {
    this.tasks = new SqliteTaskStateStore(databasePath);
    this.database = new DatabaseSync(databasePath);
    this.database.exec("PRAGMA busy_timeout = 5000; PRAGMA synchronous = FULL;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS sina_outbox (
        message_id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES sina_tasks(task_id),
        producer_fencing_token INTEGER NOT NULL CHECK (producer_fencing_token > 0),
        sequence INTEGER NOT NULL CHECK (sequence > 0),
        topic TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending', 'delivering', 'delivered')),
        delivery_attempts INTEGER NOT NULL DEFAULT 0 CHECK (delivery_attempts >= 0),
        delivery_token INTEGER NOT NULL DEFAULT 0 CHECK (delivery_token >= 0),
        delivery_owner TEXT,
        delivery_expires_at INTEGER,
        created_at INTEGER NOT NULL,
        delivered_at INTEGER,
        UNIQUE (task_id, sequence),
        CHECK (
          (status = 'delivering' AND delivery_owner IS NOT NULL AND delivery_expires_at IS NOT NULL)
          OR (status != 'delivering' AND delivery_owner IS NULL AND delivery_expires_at IS NULL)
        ),
        CHECK ((status = 'delivered') = (delivered_at IS NOT NULL))
      );
      CREATE INDEX IF NOT EXISTS sina_outbox_ready ON sina_outbox (status, created_at, task_id, sequence);
    `);
  }

  /**
   * Atomically completes a task under its lease and enqueues its outbox messages.
   * Fails without side effects if the lease is stale/expired, a message ID is
   * reused, or any payload is not canonical JSON.
   */
  completeTaskWithOutbox(
    lease: TaskLease,
    result: JsonValue,
    messages: readonly OutboxMessageInput[],
    now = Date.now()
  ): Result<CompletionWithOutbox> {
    if (!isTimestamp(now) || !Array.isArray(messages)) {
      return failure("VALIDATION_ERROR", "Completion parameters are invalid.");
    }
    let resultJson: string;
    const prepared: Array<{ input: OutboxMessageInput; payloadJson: string }> = [];
    try {
      resultJson = canonicalJSON(result);
      const seen = new Set<string>();
      for (const message of messages) {
        if (!isNonEmptyString(message?.messageId) || !isNonEmptyString(message?.topic)) {
          return failure("VALIDATION_ERROR", "Outbox messages need a non-empty messageId and topic.");
        }
        if (seen.has(message.messageId)) {
          return failure("CONFLICT", "Duplicate messageId within one completion.", {
            messageId: message.messageId
          });
        }
        seen.add(message.messageId);
        prepared.push({ input: message, payloadJson: canonicalJSON(message.payload) });
      }
    } catch (error) {
      return failure("VALIDATION_ERROR", safeMessage(error));
    }

    try {
      return this.transaction(() => {
        const updated = this.database
          .prepare(
            "UPDATE sina_tasks SET status = 'succeeded', result_json = ?, lease_owner = NULL, " +
              "lease_expires_at = NULL, updated_at = ? " +
              "WHERE task_id = ? AND status = 'running' AND lease_owner = ? AND fencing_token = ? " +
              "AND lease_expires_at > ?"
          )
          .run(resultJson, now, lease.taskId, lease.workerId, lease.fencingToken, now);
        if (Number(updated.changes) !== 1) {
          throw new Rollback(
            failure("CONFLICT", "Lease is stale, expired, or owned by another worker.", {
              taskId: lease.taskId
            })
          );
        }

        const base = this.database
          .prepare("SELECT COALESCE(MAX(sequence), 0) AS s FROM sina_outbox WHERE task_id = ?")
          .get(lease.taskId) as { s: number };
        const insert = this.database.prepare(
          "INSERT INTO sina_outbox (message_id, task_id, producer_fencing_token, sequence, topic, " +
            "payload_json, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)"
        );
        prepared.forEach(({ input, payloadJson }, index) => {
          try {
            insert.run(
              input.messageId,
              lease.taskId,
              lease.fencingToken,
              base.s + index + 1,
              input.topic,
              payloadJson,
              now
            );
          } catch {
            throw new Rollback(
              failure("CONFLICT", "Outbox messageId already exists.", { messageId: input.messageId })
            );
          }
        });

        // Read through THIS connection: another connection would see the
        // pre-transaction WAL snapshot and report the task as still running.
        const task = this.readTask(lease.taskId);
        if (!task.ok) throw new Rollback(task);
        const stored = this.listByTask(lease.taskId);
        if (!stored.ok) throw new Rollback(stored);
        return success({ task: task.value, messages: stored.value });
      });
    } catch (error) {
      if (error instanceof Rollback) return error.result as Result<CompletionWithOutbox>;
      return failure("INTERNAL_ERROR", safeMessage(error));
    }
  }

  /**
   * Claims up to `limit` deliverable messages (pending, or delivering with an
   * expired lease), oldest first, preserving per-task sequence order: a message
   * is only claimable when every earlier message of its task is delivered.
   */
  claimDeliveries(
    workerId: string,
    leaseMs: number,
    limit: number,
    now = Date.now()
  ): Result<Array<OutboxMessage & { delivery: OutboxDelivery }>> {
    if (
      !isNonEmptyString(workerId) ||
      !Number.isSafeInteger(leaseMs) ||
      leaseMs <= 0 ||
      !Number.isSafeInteger(limit) ||
      limit <= 0 ||
      !isTimestamp(now) ||
      !Number.isSafeInteger(now + leaseMs)
    ) {
      return failure("VALIDATION_ERROR", "Delivery claim parameters are invalid.");
    }
    try {
      return this.transaction(() => {
        const rows = this.database
          .prepare(
            "SELECT o.* FROM sina_outbox o WHERE " +
              "(o.status = 'pending' OR (o.status = 'delivering' AND o.delivery_expires_at <= ?)) " +
              "AND NOT EXISTS (SELECT 1 FROM sina_outbox p WHERE p.task_id = o.task_id " +
              "AND p.sequence < o.sequence AND p.status != 'delivered') " +
              "ORDER BY o.created_at, o.task_id, o.sequence LIMIT ?"
          )
          .all(now, limit) as unknown as OutboxRow[];
        const claimed: Array<OutboxMessage & { delivery: OutboxDelivery }> = [];
        const update = this.database.prepare(
          "UPDATE sina_outbox SET status = 'delivering', delivery_attempts = delivery_attempts + 1, " +
            "delivery_token = delivery_token + 1, delivery_owner = ?, delivery_expires_at = ? " +
            "WHERE message_id = ? AND delivery_token = ?"
        );
        for (const row of rows) {
          const changed = update.run(workerId, now + leaseMs, row.message_id, row.delivery_token);
          if (Number(changed.changes) !== 1) continue;
          const message = this.toMessage(this.readRow(row.message_id)!);
          if (!message.ok) throw new Rollback(message);
          claimed.push({
            ...message.value,
            delivery: {
              messageId: row.message_id,
              workerId,
              deliveryToken: row.delivery_token + 1,
              deliveryExpiresAt: now + leaseMs
            }
          });
        }
        return success(claimed);
      });
    } catch (error) {
      if (error instanceof Rollback) return error.result as Result<never>;
      return failure("INTERNAL_ERROR", safeMessage(error));
    }
  }

  /**
   * Acknowledges a delivery. Idempotent for the same delivery token once
   * delivered; rejects stale/foreign tokens so a slow worker cannot ack a
   * message that was re-leased to someone else.
   */
  acknowledge(delivery: OutboxDelivery, now = Date.now()): Result<OutboxMessage> {
    if (
      !isNonEmptyString(delivery?.messageId) ||
      !isNonEmptyString(delivery?.workerId) ||
      !Number.isSafeInteger(delivery?.deliveryToken) ||
      delivery.deliveryToken <= 0 ||
      !isTimestamp(now)
    ) {
      return failure("VALIDATION_ERROR", "Acknowledgement parameters are invalid.");
    }
    try {
      return this.transaction(() => {
        const row = this.readRow(delivery.messageId);
        if (row === undefined) {
          return failure("NOT_FOUND", "Outbox message does not exist.", { messageId: delivery.messageId });
        }
        if (row.status === "delivered" && row.delivery_token === delivery.deliveryToken) {
          return this.toMessage(row);
        }
        if (
          row.status !== "delivering" ||
          row.delivery_owner !== delivery.workerId ||
          row.delivery_token !== delivery.deliveryToken ||
          row.delivery_expires_at === null ||
          row.delivery_expires_at <= now
        ) {
          return failure("CONFLICT", "Delivery lease is stale, expired, or owned by another worker.", {
            messageId: delivery.messageId
          });
        }
        this.database
          .prepare(
            "UPDATE sina_outbox SET status = 'delivered', delivery_owner = NULL, " +
              "delivery_expires_at = NULL, delivered_at = ? WHERE message_id = ? AND delivery_token = ?"
          )
          .run(now, delivery.messageId, delivery.deliveryToken);
        return this.toMessage(this.readRow(delivery.messageId)!);
      });
    } catch (error) {
      return failure("INTERNAL_ERROR", safeMessage(error));
    }
  }

  /**
   * Crash recovery: returns expired task leases and expired delivery leases to
   * `pending`. Safe to run concurrently and repeatedly; fencing tokens are kept
   * so any zombie holder of an old lease is still rejected afterwards.
   */
  recover(now = Date.now()): Result<OutboxRecoveryReport> {
    if (!isTimestamp(now)) return failure("VALIDATION_ERROR", "Recovery timestamp is invalid.");
    try {
      return this.transaction(() => {
        const deliveries = this.database
          .prepare(
            "UPDATE sina_outbox SET status = 'pending', delivery_owner = NULL, delivery_expires_at = NULL " +
              "WHERE status = 'delivering' AND delivery_expires_at <= ?"
          )
          .run(now);
        const tasks = this.database
          .prepare(
            "UPDATE sina_tasks SET status = 'pending', lease_owner = NULL, lease_expires_at = NULL, " +
              "updated_at = ? WHERE status = 'running' AND lease_expires_at <= ?"
          )
          .run(now, now);
        return success({
          releasedDeliveries: Number(deliveries.changes),
          releasedTasks: Number(tasks.changes)
        });
      });
    } catch (error) {
      return failure("INTERNAL_ERROR", safeMessage(error));
    }
  }

  getMessage(messageId: string): Result<OutboxMessage> {
    if (!isNonEmptyString(messageId)) return failure("VALIDATION_ERROR", "messageId is invalid.");
    const row = this.readRow(messageId);
    return row === undefined
      ? failure("NOT_FOUND", "Outbox message does not exist.", { messageId })
      : this.toMessage(row);
  }

  listByTask(taskId: string): Result<OutboxMessage[]> {
    if (!isNonEmptyString(taskId)) return failure("VALIDATION_ERROR", "taskId is invalid.");
    const rows = this.database
      .prepare("SELECT * FROM sina_outbox WHERE task_id = ? ORDER BY sequence")
      .all(taskId) as unknown as OutboxRow[];
    const messages: OutboxMessage[] = [];
    for (const row of rows) {
      const message = this.toMessage(row);
      if (!message.ok) return message;
      messages.push(message.value);
    }
    return success(messages);
  }

  close(): void {
    this.database.close();
    this.tasks.close();
  }

  private readTask(taskId: string): Result<StoredTask> {
    const row = this.database.prepare("SELECT * FROM sina_tasks WHERE task_id = ?").get(taskId) as
      | Record<string, string | number | null>
      | undefined;
    if (row === undefined) return failure("NOT_FOUND", "Task does not exist.", { taskId });
    try {
      return success({
        taskId: String(row.task_id),
        status: row.status as StoredTask["status"],
        payload: JSON.parse(String(row.payload_json)) as JsonValue,
        ...(row.result_json === null ? {} : { result: JSON.parse(String(row.result_json)) as JsonValue }),
        attempts: Number(row.attempts),
        fencingToken: Number(row.fencing_token),
        ...(row.lease_owner === null ? {} : { leaseOwner: String(row.lease_owner) }),
        ...(row.lease_expires_at === null ? {} : { leaseExpiresAt: Number(row.lease_expires_at) }),
        createdAt: Number(row.created_at),
        updatedAt: Number(row.updated_at)
      });
    } catch {
      return failure("INTEGRITY_ERROR", "Stored task JSON is corrupt.", { taskId });
    }
  }

  private readRow(messageId: string): OutboxRow | undefined {
    return this.database.prepare("SELECT * FROM sina_outbox WHERE message_id = ?").get(messageId) as
      | OutboxRow
      | undefined;
  }

  private toMessage(row: OutboxRow): Result<OutboxMessage> {
    let payload: JsonValue;
    try {
      payload = JSON.parse(row.payload_json) as JsonValue;
    } catch {
      return failure("INTEGRITY_ERROR", "Stored outbox payload is corrupt.", { messageId: row.message_id });
    }
    return success({
      messageId: row.message_id,
      taskId: row.task_id,
      topic: row.topic,
      payload,
      producerFencingToken: row.producer_fencing_token,
      sequence: row.sequence,
      status: row.status,
      deliveryAttempts: row.delivery_attempts,
      deliveryToken: row.delivery_token,
      ...(row.delivery_owner === null ? {} : { deliveryOwner: row.delivery_owner }),
      ...(row.delivery_expires_at === null ? {} : { deliveryExpiresAt: row.delivery_expires_at }),
      createdAt: row.created_at,
      ...(row.delivered_at === null ? {} : { deliveredAt: row.delivered_at })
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

class Rollback {
  constructor(readonly result: Result<unknown>) {}
}

interface OutboxRow {
  message_id: string;
  task_id: string;
  producer_fencing_token: number;
  sequence: number;
  topic: string;
  payload_json: string;
  status: OutboxStatus;
  delivery_attempts: number;
  delivery_token: number;
  delivery_owner: string | null;
  delivery_expires_at: number | null;
  created_at: number;
  delivered_at: number | null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isTimestamp(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function safeMessage(error: unknown): string {
  return error instanceof Error ? error.message : "SQLite outbox operation failed.";
}
