import test from "node:test";
import assert from "node:assert/strict";
import { ENGINE_TARGETS } from "@sina/contracts";

test("engine targets list godot, unity, unreal with unique ids", () => {
  const ids = ENGINE_TARGETS.map((t) => t.engine);
  assert.deepEqual([...ids].sort(), ["godot", "unity", "unreal"]);
  assert.equal(new Set(ids).size, ids.length);
});
