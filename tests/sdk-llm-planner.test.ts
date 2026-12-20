import test from "node:test";
import assert from "node:assert/strict";
import { arenaSample, planSceneWithLlm, parseSceneDef } from "@sina/engine";

test("valid LLM scene (fenced JSON) is used", async () => {
  const scene = arenaSample({ orbs: 2, enemies: 1 });
  const r = await planSceneWithLlm("arena", async () => "Here:\n```json\n" + JSON.stringify(scene) + "\n```");
  assert.equal(r.source, "llm");
  assert.equal(r.scene.entities.length, scene.entities.length);
});
test("malformed output falls back with reason", async () => {
  const r = await planSceneWithLlm("a platformer with 3 coins", async () => "sorry no");
  assert.equal(r.source, "heuristic");
  assert.match(r.fallbackReason!, /llm:/);
});
test("llm throwing falls back", async () => {
  const r = await planSceneWithLlm("an arena game", async () => { throw new Error("timeout"); });
  assert.equal(r.source, "heuristic");
  assert.match(r.fallbackReason!, /timeout/);
});
test("duplicate ids and bad position rejected", () => {
  const s = arenaSample({ orbs: 1, enemies: 0 });
  const dup = { ...s, entities: [s.entities[0]!, s.entities[0]!] };
  assert.throws(() => parseSceneDef(JSON.stringify(dup)), /duplicate/);
  const bad = { ...s, entities: [{ ...s.entities[0]!, position: [1, 2] }] };
  assert.throws(() => parseSceneDef(JSON.stringify(bad)), /position/);
});
test("empty prompt rejected", async () => {
  await assert.rejects(planSceneWithLlm(" ", async () => "{}"));
});
