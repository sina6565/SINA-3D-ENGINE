import test from "node:test";
import assert from "node:assert/strict";
import { InMemoryEngineAdapter } from "@sina/adapter-memory";
import { buildGame, planGameFromPrompt, validateGameSpec } from "@sina/authoring";

test("planner turns a prompt into a valid spec with counted entities", () => {
  const spec = planGameFromPrompt("A coin hunt. Collect three coins and avoid two enemies on one platform.");
  assert.deepEqual(validateGameSpec(spec), []);
  assert.equal(spec.entities.filter((e) => e.kind === "pickup").length, 3);
  assert.equal(spec.entities.filter((e) => e.kind === "enemy").length, 2);
  assert.ok(spec.entities.some((e) => e.kind === "player"));
});

test("planner rejects empty prompt and validator catches duplicates", () => {
  assert.throws(() => planGameFromPrompt("  "));
  const spec = planGameFromPrompt("a game");
  spec.entities.push({ ...spec.entities[0]! });
  assert.ok(validateGameSpec(spec).some((e) => e.includes("duplicate")));
});

test("buildGame creates project, scene and entities through the adapter", async () => {
  const adapter = new InMemoryEngineAdapter();
  const built = await buildGame(adapter, planGameFromPrompt("Collect 2 coins, dodge an enemy"));
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.value.entities.length, 5);
  const snap = await adapter.saveProject(built.value.project.id);
  assert.equal(snap.ok, true);
  const run = await adapter.runProject(built.value.project.id);
  assert.equal(run.ok, true);
});

test("buildGame reports validation errors instead of throwing", async () => {
  const res = await buildGame(new InMemoryEngineAdapter(), { name: "x", sceneName: "Main", entities: [] });
  assert.equal(res.ok, false);
});
