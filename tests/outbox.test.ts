import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Result } from "@sina/contracts";
import { SqliteOutboxStore } from "@sina/orchestrator";

function valueOf<T>(result: Result<T>): T {
  if (!result.ok) assert.fail(`${result.error.code}: ${result.error.message}`);
  return result.value;
}

function errorCode<T>(result: Result<T>): string {
  assert.equal(result.ok, false);
  return result.ok ? "" : result.error.code;
}

function withDatabase(run: (path: string) => void): void {
  const directory = mkdtempSync(join(tmpdir(), "sina-outbox-"));
  try {
    run(join(directory, "engine.sqlite"));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("completion and outbox enqueue commit atomically and survive reopen", () => {
  withDatabase((path) => {
    let store = new SqliteOutboxStore(path);
    valueOf(store.tasks.createTask("t1", { op: "build" }, 1_000));
    const lease = valueOf(store.tasks.claimTask("t1", "w1", 100, 1_000));
    const done = valueOf(
      store.completeTaskWithOutbox(
        lease,
        { ok: true },
        [
          { messageId: "m1", topic: "scene.created", payload: { id: "s1" } },
          { messageId: "m2", topic: "entity.added", payload: { id: "e1" } }
        ],
        1_050
      )
    );
    assert.equal(done.task.status, "succeeded");
    assert.deepEqual(done.messages.map((m) => [m.messageId, m.sequence, m.producerFencingToken]), [
      ["m1", 1, 1],
      ["m2", 2, 1]
    ]);
    store.close();

    store = new SqliteOutboxStore(path);
    try {
      assert.equal(valueOf(store.tasks.getTask("t1")).status, "succeeded");
      assert.deepEqual(valueOf(store.listByTask("t1")).map((m) => m.status), ["pending", "pending"]);
    } finally {
      store.close();
    }
  });
});

test("a stale or expired lease writes neither task result nor outbox rows", () => {
  withDatabase((path) => {
    const store = new SqliteOutboxStore(path);
    try {
      valueOf(store.tasks.createTask("t1", {}, 0));
      const stale = valueOf(store.tasks.claimTask("t1", "w1", 100, 0));
      // Lease expires; another worker takes over with a higher fencing token.
      const fresh = valueOf(store.tasks.claimTask("t1", "w2", 100, 200));
      assert.equal(fresh.fencingToken, 2);

      assert.equal(
        errorCode(store.completeTaskWithOutbox(stale, { zombie: true }, [{ messageId: "z", topic: "x", payload: 1 }], 210)),
        "CONFLICT"
      );
      assert.equal(valueOf(store.tasks.getTask("t1")).status, "running");
      assert.equal(errorCode(store.getMessage("z")), "NOT_FOUND");

      // Expired-but-unreclaimed lease is also rejected at completion time.
      assert.equal(
        errorCode(store.completeTaskWithOutbox(fresh, {}, [{ messageId: "late", topic: "x", payload: 1 }], 300)),
        "CONFLICT"
      );
      assert.equal(errorCode(store.getMessage("late")), "NOT_FOUND");
    } finally {
      store.close();
    }
  });
});

test("duplicate message IDs roll back the whole completion", () => {
  withDatabase((path) => {
    const store = new SqliteOutboxStore(path);
    try {
      valueOf(store.tasks.createTask("a", {}, 0));
      valueOf(store.tasks.createTask("b", {}, 0));
      const la = valueOf(store.tasks.claimTask("a", "w", 1_000, 0));
      valueOf(store.completeTaskWithOutbox(la, {}, [{ messageId: "dup", topic: "t", payload: 1 }], 1));

      const lb = valueOf(store.tasks.claimTask("b", "w", 1_000, 2));
      assert.equal(
        errorCode(
          store.completeTaskWithOutbox(
            lb,
            {},
            [
              { messageId: "new", topic: "t", payload: 1 },
              { messageId: "dup", topic: "t", payload: 2 }
            ],
            3
          )
        ),
        "CONFLICT"
      );
      assert.equal(valueOf(store.tasks.getTask("b")).status, "running");
      assert.equal(errorCode(store.getMessage("new")), "NOT_FOUND");
      assert.equal(valueOf(store.getMessage("dup")).taskId, "a");

      assert.equal(
        errorCode(
          store.completeTaskWithOutbox(
            lb,
            {},
            [
              { messageId: "same", topic: "t", payload: 1 },
              { messageId: "same", topic: "t", payload: 1 }
            ],
            4
          )
        ),
        "CONFLICT"
      );
      // Non-JSON payloads are rejected before any write.
      assert.equal(
        errorCode(store.completeTaskWithOutbox(lb, {}, [{ messageId: "nan", topic: "t", payload: Number.NaN }], 5)),
        "VALIDATION_ERROR"
      );
      valueOf(store.completeTaskWithOutbox(lb, {}, [{ messageId: "ok", topic: "t", payload: 1 }], 6));
    } finally {
      store.close();
    }
  });
});

test("delivery respects per-task order, fencing, idempotent ack and expiry", () => {
  withDatabase((path) => {
    const store = new SqliteOutboxStore(path);
    try {
      valueOf(store.tasks.createTask("t", {}, 0));
      const lease = valueOf(store.tasks.claimTask("t", "w", 1_000, 0));
      valueOf(
        store.completeTaskWithOutbox(
          lease,
          {},
          [
            { messageId: "m1", topic: "t", payload: 1 },
            { messageId: "m2", topic: "t", payload: 2 }
          ],
          1
        )
      );

      const first = valueOf(store.claimDeliveries("d1", 50, 10, 10));
      assert.deepEqual(first.map((m) => m.messageId), ["m1"], "m2 waits for m1");
      assert.deepEqual(valueOf(store.claimDeliveries("d2", 50, 10, 20)), [], "m1 is leased");

      // d1 crashes; lease expires; d2 re-leases with a higher token.
      const retry = valueOf(store.claimDeliveries("d2", 50, 10, 100));
      assert.equal(retry[0]?.messageId, "m1");
      assert.equal(retry[0]?.deliveryAttempts, 2);
      assert.equal(errorCode(store.acknowledge(first[0]!.delivery, 110)), "CONFLICT", "zombie ack rejected");

      const acked = valueOf(store.acknowledge(retry[0]!.delivery, 110));
      assert.equal(acked.status, "delivered");
      assert.equal(valueOf(store.acknowledge(retry[0]!.delivery, 999)).deliveredAt, 110, "ack is idempotent");

      const second = valueOf(store.claimDeliveries("d2", 50, 10, 120));
      assert.deepEqual(second.map((m) => [m.messageId, m.sequence]), [["m2", 2]]);
      assert.equal(errorCode(store.acknowledge(second[0]!.delivery, 500)), "CONFLICT", "expired ack rejected");
    } finally {
      store.close();
    }
  });
});

test("recover() after a simulated crash releases expired leases and keeps fencing", () => {
  withDatabase((path) => {
    let store = new SqliteOutboxStore(path);
    valueOf(store.tasks.createTask("running", {}, 0));
    valueOf(store.tasks.createTask("done", {}, 0));
    const zombie = valueOf(store.tasks.claimTask("running", "crashed-worker", 100, 0));
    const lease = valueOf(store.tasks.claimTask("done", "w", 1_000, 0));
    valueOf(store.completeTaskWithOutbox(lease, {}, [{ messageId: "m", topic: "t", payload: 1 }], 1));
    const lost = valueOf(store.claimDeliveries("crashed-relay", 100, 10, 2));
    // Simulate process crash: drop the handle without releasing anything.
    store.close();

    store = new SqliteOutboxStore(path);
    try {
      assert.deepEqual(valueOf(store.recover(50)), { releasedDeliveries: 0, releasedTasks: 0 });
      assert.deepEqual(valueOf(store.recover(500)), { releasedDeliveries: 1, releasedTasks: 1 });
      assert.deepEqual(valueOf(store.recover(500)), { releasedDeliveries: 0, releasedTasks: 0 }, "idempotent");

      assert.equal(valueOf(store.tasks.getTask("running")).status, "pending");
      const next = valueOf(store.tasks.claimTask("running", "w2", 100, 600));
      assert.equal(next.fencingToken, zombie.fencingToken + 1);
      assert.equal(errorCode(store.completeTaskWithOutbox(zombie, {}, [], 610)), "CONFLICT");

      assert.equal(errorCode(store.acknowledge(lost[0]!.delivery, 600)), "CONFLICT");
      const redelivered = valueOf(store.claimDeliveries("relay2", 100, 10, 600));
      assert.equal(redelivered[0]?.deliveryToken, 2);
      valueOf(store.acknowledge(redelivered[0]!.delivery, 610));
    } finally {
      store.close();
    }
  });
});

test("two connections racing on the same database never double-claim", () => {
  withDatabase((path) => {
    const a = new SqliteOutboxStore(path);
    const b = new SqliteOutboxStore(path);
    try {
      for (let i = 0; i < 20; i += 1) valueOf(a.tasks.createTask(`t${i}`, { i }, 0));
      const winners = new Map<string, string>();
      for (let i = 0; i < 20; i += 1) {
        const ra = a.tasks.claimTask(`t${i}`, "A", 1_000, 1);
        const rb = b.tasks.claimTask(`t${i}`, "B", 1_000, 1);
        assert.equal(Number(ra.ok) + Number(rb.ok), 1, `exactly one claim wins for t${i}`);
        const lease = ra.ok ? ra.value : valueOf(rb);
        winners.set(`t${i}`, lease.workerId);
        const owner = ra.ok ? a : b;
        valueOf(owner.completeTaskWithOutbox(lease, {}, [{ messageId: `m${i}`, topic: "t", payload: i }], 2));
      }
      const fromA = valueOf(a.claimDeliveries("A", 1_000, 15, 3));
      const fromB = valueOf(b.claimDeliveries("B", 1_000, 15, 3));
      const ids = [...fromA, ...fromB].map((m) => m.messageId);
      assert.equal(ids.length, 20);
      assert.equal(new Set(ids).size, 20, "no message delivered to two relays");
    } finally {
      a.close();
      b.close();
    }
  });
});
