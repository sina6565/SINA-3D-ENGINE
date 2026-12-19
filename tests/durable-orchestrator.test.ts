import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { InMemoryEngineAdapter } from "@sina/adapter-memory";
import type { CreateProjectOperation, ExecutionResult } from "@sina/contracts";
import { OPERATION_COMPLETED_TOPIC, Orchestrator, SqliteOutboxStore } from "@sina/orchestrator";

const workerPath = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "crash-worker.js");

function op(name: string): CreateProjectOperation {
  return { type: "createProject", input: { name, settings: {}, renderer: "forward", targetPlatform: "desktop" } };
}

function withDir(run: (dir: string) => Promise<void> | void): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "sina-durable-"));
  return Promise.resolve(run(dir)).finally(() => rmSync(dir, { recursive: true, force: true }));
}

function errorCode(execution: ExecutionResult<unknown>): string {
  return execution.result.ok ? "" : execution.result.error.code;
}

class CountingAdapter extends InMemoryEngineAdapter {
  calls = 0;
  override async createProject(input: Parameters<InMemoryEngineAdapter["createProject"]>[0]) {
    this.calls += 1;
    return super.createProject(input);
  }
}

test("durable mode replays a completed operation after reopen without re-executing it", () =>
  withDir(async (dir) => {
    const db = join(dir, "engine.sqlite");
    let store = new SqliteOutboxStore(db);
    const first = new CountingAdapter();
    const a = await new Orchestrator(first, { durable: { store, workerId: "a", leaseMs: 1000 } }).execute(op("p"), "key-1");
    assert.equal(a.state, "succeeded");
    assert.ok(a.trace.includes("durable:committed"));
    store.close();

    store = new SqliteOutboxStore(db);
    try {
      const second = new CountingAdapter();
      const orchestrator = new Orchestrator(second, { durable: { store, workerId: "b", leaseMs: 1000 } });
      assert.equal(orchestrator.persistentIdempotency, true);
      const b = await orchestrator.execute(op("p"), "key-1");
      assert.equal(second.calls, 0);
      assert.equal(b.executionId, a.executionId);
      assert.deepEqual(b.result, a.result);
      assert.ok(b.trace.includes("durable:replayed"));

      const reused = await orchestrator.execute(op("other"), "key-1");
      assert.equal(errorCode(reused), "CONFLICT");

      const messages = store.listByTask("idem:key-1");
      assert.ok(messages.ok);
      assert.deepEqual(
        messages.value.map((m) => [m.topic, m.status]),
        [[OPERATION_COMPLETED_TOPIC, "pending"]]
      );
    } finally {
      store.close();
    }
  }));

test("durable mode coalesces concurrent calls and rejects a key held by a live worker", () =>
  withDir(async (dir) => {
    const store = new SqliteOutboxStore(join(dir, "engine.sqlite"));
    try {
      const adapter = new CountingAdapter();
      const orchestrator = new Orchestrator(adapter, { durable: { store, workerId: "a", leaseMs: 60_000 } });
      const [x, y] = await Promise.all([orchestrator.execute(op("c"), "same"), orchestrator.execute(op("c"), "same")]);
      assert.equal(adapter.calls, 1);
      assert.equal(x.executionId, y.executionId);

      // Simulate another live worker holding the key.
      assert.ok(store.tasks.createTask("idem:held", op("h") as never).ok);
      assert.ok(store.tasks.claimTask("idem:held", "other", 60_000).ok);
      const blocked = await orchestrator.execute(op("h"), "held");
      assert.equal(errorCode(blocked), "CONFLICT");
      assert.equal(adapter.calls, 1);
    } finally {
      store.close();
    }
  }));

test("durable constructor rejects invalid options; in-memory recover() is a no-op", () => {
  assert.throws(
    () => new Orchestrator(new InMemoryEngineAdapter(), { durable: { store: {} as SqliteOutboxStore, workerId: "", leaseMs: 1 } }),
    TypeError
  );
  const plain = new Orchestrator(new InMemoryEngineAdapter());
  assert.equal(plain.persistentIdempotency, false);
  assert.deepEqual(plain.recover(), { ok: true, value: { releasedDeliveries: 0, releasedTasks: 0 } });
});

type WorkerRun = { status: number | null; signal: NodeJS.Signals | null; output?: { recovery: unknown; outcomes: Array<{ key: string; state: string; replayed: boolean }> } };

function runWorker(db: string, effects: string, crashIndex: number, phase: string, offsetMs: number): WorkerRun {
  const child = spawnSync(
    process.execPath,
    ["--no-warnings", workerPath, db, effects, "5", String(crashIndex), phase, String(offsetMs)],
    { encoding: "utf8", timeout: 30_000 }
  );
  if (child.status !== 0 && child.signal === null) assert.fail(`worker failed: ${child.stderr}`);
  return {
    status: child.status,
    signal: child.signal,
    ...(child.status === 0 ? { output: JSON.parse(child.stdout) } : {})
  };
}

function effectCounts(path: string): Record<string, number> {
  const counts: Record<string, number> = {};
  if (!existsSync(path)) return counts;
  for (const line of readFileSync(path, "utf8").split("\n").filter(Boolean)) counts[line] = (counts[line] ?? 0) + 1;
  return counts;
}

function assertAllCommittedOnce(db: string): void {
  const store = new SqliteOutboxStore(db);
  try {
    for (let i = 0; i < 5; i += 1) {
      const task = store.tasks.getTask(`idem:k${i}`);
      assert.ok(task.ok && task.value.status === "succeeded", `k${i} committed`);
      const messages = store.listByTask(`idem:k${i}`);
      assert.ok(messages.ok);
      assert.equal(messages.value.length, 1, `exactly one completion message for k${i}`);
    }
  } finally {
    store.close();
  }
}

test("crash-injection (child process): SIGKILL after commit never re-executes the committed operation", () =>
  withDir((dir) => {
    const db = join(dir, "engine.sqlite");
    const effects = join(dir, "effects.log");
    const crashed = runWorker(db, effects, 2, "after", 0);
    assert.equal(crashed.signal, "SIGKILL");
    assert.deepEqual(effectCounts(effects), { k0: 1, k1: 1, k2: 1 });

    const restarted = runWorker(db, effects, -1, "none", 0);
    assert.equal(restarted.status, 0);
    assert.deepEqual(restarted.output!.recovery, { ok: true, value: { releasedDeliveries: 0, releasedTasks: 0 } });
    assert.deepEqual(
      restarted.output!.outcomes.map((o) => o.replayed),
      [true, true, true, false, false]
    );
    assert.deepEqual(effectCounts(effects), { k0: 1, k1: 1, k2: 1, k3: 1, k4: 1 });
    assertAllCommittedOnce(db);
  }));

test("crash-injection (child process): SIGKILL mid-operation is recovered after lease expiry and committed once", () =>
  withDir((dir) => {
    const db = join(dir, "engine.sqlite");
    const effects = join(dir, "effects.log");
    const crashed = runWorker(db, effects, 2, "during", 0);
    assert.equal(crashed.signal, "SIGKILL");
    assert.deepEqual(effectCounts(effects), { k0: 1, k1: 1, k2: 1 });

    // Before the 60s lease expires a restarted worker must NOT steal k2.
    const early = runWorker(db, effects, -1, "none", 0);
    assert.equal(early.status, 0);
    assert.equal(early.output!.outcomes[2]!.state, "failed");
    assert.deepEqual(effectCounts(effects), { k0: 1, k1: 1, k2: 1, k3: 1, k4: 1 });

    // After expiry (clock moved 2 minutes) recover() releases it and it runs again exactly once more.
    const late = runWorker(db, effects, -1, "none", 120_000);
    assert.equal(late.status, 0);
    assert.deepEqual(late.output!.recovery, { ok: true, value: { releasedDeliveries: 0, releasedTasks: 1 } });
    assert.deepEqual(
      late.output!.outcomes.map((o) => [o.state, o.replayed]),
      [["succeeded", true], ["succeeded", true], ["succeeded", false], ["succeeded", true], ["succeeded", true]]
    );
    // The in-flight operation is at-least-once (2 attempts); everything committed is exactly-once.
    assert.deepEqual(effectCounts(effects), { k0: 1, k1: 1, k2: 2, k3: 1, k4: 1 });
    assertAllCommittedOnce(db);

    // A third restart is a pure replay.
    runWorker(db, effects, -1, "none", 240_000);
    assert.deepEqual(effectCounts(effects), { k0: 1, k1: 1, k2: 2, k3: 1, k4: 1 });
  }));
