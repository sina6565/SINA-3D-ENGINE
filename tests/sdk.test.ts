import test from "node:test";
import assert from "node:assert/strict";
import { SceneBuilder, validateScene, MANIFESTS, CAPABILITIES, generateToolSchema, OPERATIONS, requiredCapabilities, applyToolCall } from "@sina/engine";

const scene = () => new SceneBuilder("t")
  .entity("player", [0, 1, 0], [{ kind: "mesh", shape: "capsule", size: [1, 2, 1], material: { color: [1, 0, 0] } }, { kind: "character", speed: 6, inputPrefix: "move" }])
  .entity("cam", [0, 5, 8], [{ kind: "camera", follow: "player" }])
  .entity("sun", [0, 10, 0], [{ kind: "light", type: "directional", energy: 1, shadows: true }])
  .action("move_left", ["A"]).rules({ winScore: 5 }).build();

test("manifests cover every capability", () => {
  for (const m of Object.values(MANIFESTS)) for (const c of CAPABILITIES) assert.ok(m.support[c], `${m.backend} missing ${c}`);
});
test("valid scene yields only warnings on godot", () => {
  const d = validateScene(scene(), "godot");
  assert.equal(d.filter((x) => x.severity === "error").length, 0);
  assert.ok(d.some((x) => x.capability === "camera.follow"));
});
test("unsupported capability is rejected honestly", () => {
  const s = new SceneBuilder("p").entity("fx", [0, 0, 0], [{ kind: "particles", preset: "sparkle" }]).build();
  const d = validateScene(s, "unreal");
  assert.ok(d.some((x) => x.severity === "error" && x.capability === "particles"));
  assert.equal(validateScene(s, "godot").filter((x) => x.severity === "error").length, 0);
});
test("dangling references and duplicate ids are errors", () => {
  const s = new SceneBuilder("b").entity("a", [0, 0, 0], [{ kind: "camera", follow: "ghost" }]).entity("a", [0, 0, 0], []).build();
  const msgs = validateScene(s, "godot").map((x) => x.message).join("|");
  assert.match(msgs, /unknown entity ghost/);
  assert.match(msgs, /duplicate entity id a/);
});
test("required capabilities include implicit ones", () => {
  const r = requiredCapabilities(scene());
  for (const c of ["material.pbr", "light.shadows", "input.action", "rules.winlose"] as const) assert.ok(r.has(c), c);
});
test("tool schema is generated from operations and tool calls apply", () => {
  const t = generateToolSchema();
  assert.equal(t.length, OPERATIONS.length);
  assert.ok(t.every((x) => x.name.startsWith("sina.")));
  const b = new SceneBuilder("x");
  applyToolCall(b, "sina.entity.add", { id: "e", position: [0, 0, 0], components: [] });
  assert.equal(b.build().entities.length, 1);
  assert.throws(() => applyToolCall(b, "godot.raw", {}));
});
