import test from "node:test";
import assert from "node:assert/strict";
import { planSceneFromPrompt, validateScene } from "@sina/engine";

const count = (p: ReturnType<typeof planSceneFromPrompt>, pre: string) => p.scene.entities.filter((e) => e.id.startsWith(pre)).length;

test("english prompt sets counts", () => {
  const p = planSceneFromPrompt("a 3D arena with 5 coins and two enemies");
  assert.equal(count(p, "orb_"), 5);
  assert.equal(count(p, "enemy_"), 2);
  assert.equal(p.intent.language, "en");
  assert.equal(validateScene(p.scene, "godot").filter((d) => d.severity === "error").length, 0);
});
test("persian prompt with persian digits", () => {
  const p = planSceneFromPrompt("بازی سه‌بعدی با ۶ سکه و ۴ دشمن");
  assert.equal(count(p, "orb_"), 6);
  assert.equal(count(p, "enemy_"), 4);
  assert.equal(p.intent.language, "fa");
});
test("defaults and empty prompt", () => {
  const p = planSceneFromPrompt("an arena game");
  assert.equal(count(p, "orb_"), 8);
  assert.throws(() => planSceneFromPrompt("  "));
});

test("planner picks genre from prompt (en + fa)", () => {
  assert.equal(planSceneFromPrompt("a 3D platformer with 5 coins").intent.genre, "platformer");
  assert.equal(planSceneFromPrompt("an endless runner with 6 coins").intent.genre, "runner");
  assert.equal(planSceneFromPrompt("بازی پلتفرم سه‌بعدی").intent.genre, "platformer");
  assert.equal(planSceneFromPrompt("an arena game").intent.genre, "arena");
  for (const g of ["platformer", "runner"]) {
    const p = planSceneFromPrompt(`a ${g} game`);
    assert.equal(validateScene(p.scene, "godot").filter((d) => d.severity === "error").length, 0);
  }
});
