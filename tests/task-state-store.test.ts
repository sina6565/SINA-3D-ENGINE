import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Result } from "@sina/contracts";
import { SqliteTaskStateStore } from "@sina/orchestrator";

function valueOf<T>(result: Result<T>): T {
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

function withDatabase(run: (path: string) => void): void {
  const directory = mkdtempSync(join(tmpdir(), "sina-task-state-"));
  try {
    run(join(directory, "tasks.sqlite"));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("SQLite task state persists payload, lease, and completion across reopen", () => {
  withDatabase((path) => {
    let store = new SqliteTaskStateStore(path);
    valueOf(store.createTask("task-persist", { prompt: "build scene" }, 1_000));
    const lease = valueOf(store.claimTask("task-persist", "worker-a", 100, 1_000));
    assert.equal(lease.fencingToken, 1);
    assert.equal(lease.leaseExpiresAt, 1_100);
    store.close();

    store = new SqliteTaskStateStore(path);
    try {
      const persisted = valueOf(store.getTask("task-persist"));
      assert.equal(persisted.status, "running");
      assert.equal(persisted.leaseOwner, "worker-a");
      assert.equal(persisted.fencingToken, 1);
      assert.deepEqual(persisted.payload, { prompt: "build scene" });

      const renewed = valueOf(store.renewClaim(lease, 200, 1_050));
      assert.equal(renewed.leaseExpiresAt, 1_250);
      const completed = valueOf(
        store.completeTask(renewed, { artifact: "scene.json" }, 1_100)
      );
      assert.equal(completed.status, "succeeded");
      assert.deepEqual(completed.result, { artifact: "scene.json" });
      assert.equal(completed.leaseOwner, undefined);
    } finally {
      store.close();
    }
  });
});

test("expired leases are reclaimed with a higher fencing token", () => {
  withDatabase((path) => {
    const store = new SqliteTaskStateStore(path);
    try {
      valueOf(store.createTask("task-fence", { work: 1 }, 2_000));
      const first = valueOf(store.claimTask("task-fence", "worker-a", 10, 2_000));
      const second = valueOf(store.claimTask("task-fence", "worker-b", 10, 2_010));
      assert.equal(second.fencingToken, first.fencingToken + 1);

      const staleCompletion = store.completeTask(first, { stale: true }, 2_011);
      assert.equal(staleCompletion.ok, false);
      if (!staleCompletion.ok) assert.equal(staleCompletion.error.code, "CONFLICT");

      const completion = valueOf(
        store.completeTask(second, { accepted: true }, 2_011)
      );
      assert.equal(completion.status, "succeeded");
    } finally {
      store.close();
    }
  });
});

test("active tasks cannot be claimed twice and release permits a fenced retry", () => {
  withDatabase((path) => {
    const store = new SqliteTaskStateStore(path);
    try {
      valueOf(store.createTask("task-release", { work: "retry" }, 3_000));
      const first = valueOf(store.claimTask("task-release", "worker-a", 100, 3_000));
      const duplicate = store.claimTask("task-release", "worker-b", 100, 3_050);
      assert.equal(duplicate.ok, false);
      if (!duplicate.ok) assert.equal(duplicate.error.code, "CONFLICT");

      valueOf(store.releaseClaim(first, 3_060));
      const second = valueOf(store.claimTask("task-release", "worker-b", 100, 3_061));
      assert.equal(second.fencingToken, first.fencingToken + 1);
      assert.equal(second.workerId, "worker-b");
    } finally {
      store.close();
    }
  });
});

test("task store rejects invalid lease durations and timestamp overflow", () => {
  withDatabase((path) => {
    const store = new SqliteTaskStateStore(path);
    try {
      valueOf(store.createTask("task-invalid", {}, 4_000));
      assert.equal(store.claimTask("task-invalid", "worker", 0, 4_000).ok, false);
      assert.equal(
        store.claimTask("task-invalid", "worker", 2, Number.MAX_SAFE_INTEGER).ok,
        false
      );
    } finally {
      store.close();
    }
  });
});
