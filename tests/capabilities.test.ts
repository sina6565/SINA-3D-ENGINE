import assert from "node:assert/strict";
import test from "node:test";
import { InMemoryEngineAdapter } from "@sina/adapter-memory";

test("memory adapter reports that idempotency is not persistent", () => {
  const capabilities = new InMemoryEngineAdapter().getCapabilities();
  assert.equal(capabilities.supports.persistentIdempotency, false);
});
