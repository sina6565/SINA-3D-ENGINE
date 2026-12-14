import assert from "node:assert/strict";
import test from "node:test";
import {
  bumpOperationSequence,
  canonicalJSON,
  replayResult
} from "@sina/kernel";
import type { Result } from "@sina/contracts";

test("canonicalJSON sorts object keys and serializes dense arrays", () => {
  assert.equal(
    canonicalJSON({ z: [1, "two", null], a: { y: true, x: 2 } }),
    '{"a":{"x":2,"y":true},"z":[1,"two",null]}'
  );
});

test("canonicalJSON rejects NaN", () => {
  assert.throws(() => canonicalJSON(Number.NaN), /NaN and Infinity/);
});

test("canonicalJSON rejects Infinity", () => {
  assert.throws(() => canonicalJSON(Number.POSITIVE_INFINITY), /NaN and Infinity/);
});

test("canonicalJSON rejects invalid Date", () => {
  assert.throws(() => canonicalJSON(new Date("invalid")), /invalid Dates/);
});

test("canonicalJSON rejects sparse arrays", () => {
  const sparse = [1, , 3];
  assert.throws(() => canonicalJSON(sparse), /sparse arrays/);
});

test("canonicalJSON rejects objects with getters", () => {
  const value = Object.defineProperty({}, "value", {
    enumerable: true,
    get: () => 1
  });
  assert.throws(() => canonicalJSON(value), /getters/);
});

test("canonicalJSON rejects symbol-keyed properties", () => {
  const value = { value: 1, [Symbol("hidden")]: 2 };
  assert.throws(() => canonicalJSON(value), /symbol-keyed/);
});

test("canonicalJSON rejects circular references", () => {
  const value: { self?: unknown } = {};
  value.self = value;
  assert.throws(() => canonicalJSON(value), /circular references/);
});

test("canonicalJSON rejects __proto__ as an own key", () => {
  const value = Object.create(null) as Record<string, unknown>;
  Object.defineProperty(value, "__proto__", {
    value: "polluted",
    enumerable: true
  });
  assert.throws(() => canonicalJSON(value), /__proto__/);
});

test("replayResult preserves metadata and does not mutate the stored result", () => {
  const stored: Result<{ id: string }> = {
    ok: true,
    value: { id: "original" },
    meta: { source: "adapter", replayed: false }
  };
  const replayed = replayResult(stored, "retry-key");
  assert.deepEqual(stored.meta, { source: "adapter", replayed: false });
  assert.deepEqual(replayed.meta, {
    source: "adapter",
    replayed: true,
    idempotencyKey: "retry-key"
  });
});

test("replayResult returns new result and metadata objects with shallow-copy semantics", () => {
  const value = { id: "shared" };
  const stored: Result<typeof value> = { ok: true, value };
  const replayed = replayResult(stored, "retry-key");
  assert.notStrictEqual(replayed, stored);
  assert.notStrictEqual(replayed.meta, stored.meta);
  assert.equal(replayed.ok, true);
  if (replayed.ok) assert.strictEqual(replayed.value, value);
});

test("replayResult marks replay metadata for successful and failed results", () => {
  const success = replayResult({ ok: true, value: 1 }, "success-key");
  const failure = replayResult(
    { ok: false, error: { code: "NOT_FOUND", message: "missing" } },
    "failure-key"
  );
  assert.equal(success.meta?.replayed, true);
  assert.equal(failure.meta?.replayed, true);
});

test("bumpOperationSequence returns monotonically increasing integers", () => {
  const taskId = `sequence-${crypto.randomUUID()}`;
  assert.equal(bumpOperationSequence(taskId), 1);
  assert.equal(bumpOperationSequence(taskId), 2);
  assert.equal(bumpOperationSequence(taskId), 3);
});

test("bumpOperationSequence rejects stale fencing tokens", () => {
  const taskId = `fencing-${crypto.randomUUID()}`;
  assert.equal(bumpOperationSequence(taskId, 8), 1);
  assert.equal(bumpOperationSequence(taskId, 8), 2);
  assert.throws(() => bumpOperationSequence(taskId, 7), /Stale fencing token/);
  assert.equal(bumpOperationSequence(taskId, 9), 3);
});
