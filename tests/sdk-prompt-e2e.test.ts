import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildGameFromPrompt, detectGodotBinary } from "@sina/adapter-godot";

for (const [name, prompt, orbs, enemies] of [
  ["english", "a 3D arena game with 5 orbs and 2 enemies", 5, 2],
  ["persian", "یک بازی سه‌بعدی با ۴ سکه و ۲ دشمن", 4, 2],
] as const) {
  test(`prompt (${name}) -> SDK -> Godot project is winnable on real Godot`, async (t) => {
    if (!detectGodotBinary()) return t.skip("no Godot binary");
    const dir = await mkdtemp(join(tmpdir(), "sina-e2e-"));
    const r = await buildGameFromPrompt(prompt, join(dir, "g"));
    assert.equal(r.plan.intent?.orbs, orbs);
    assert.equal(r.plan.intent?.enemies, enemies);
    assert.equal(r.autotest.passed, true, r.autotest.run.stdout + r.autotest.run.stderr);
    assert.equal(r.autotest.stats.collected, orbs);
  });
}

test("buildGameFromPrompt with a failing LLM falls back honestly", async (t) => {
  if (!detectGodotBinary()) return t.skip("no Godot binary");
  const dir = await mkdtemp(join(tmpdir(), "sina-e2e-"));
  const r = await buildGameFromPrompt("a 3D arena game with 3 orbs", join(dir, "g"), { llm: async () => "not json" });
  assert.equal(r.source, "heuristic");
  assert.ok(r.fallbackReason);
  assert.equal(r.autotest.passed, true);
});
