import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  SceneBuilder,
  generateUnityProject,
  generateUnrealProject,
  validateScene,
  writeSdkGodotProject,
} from "../src/index.js";

test("root entrypoint generates the same SDK scene for Godot, Unity, and Unreal", async () => {
  const scene = new SceneBuilder("Shared Scene")
    .entity("player", [0, 1, 0], [
      { kind: "mesh", shape: "capsule", size: [1, 2, 1], material: { color: [0.2, 0.5, 0.9] } },
      { kind: "character", speed: 6, inputPrefix: "move" },
    ])
    .action("move_forward", ["W"])
    .build();

  for (const backend of ["godot", "unity", "unreal"] as const) {
    assert.equal(validateScene(scene, backend).some((diagnostic) => diagnostic.severity === "error"), false, backend);
  }

  const unity = generateUnityProject(scene);
  assert.ok(unity.files["Assets/Sina/Scripts/SinaBootstrap.cs"]?.includes('go.name = "player"'));

  const unreal = generateUnrealProject(scene);
  assert.ok(unreal.files["Source/SinaGame/SinaGameMode.cpp"]?.includes('E.Id = TEXT("player")'));

  const dir = await mkdtemp(join(tmpdir(), "sina-unified-backend-"));
  try {
    const godot = await writeSdkGodotProject(scene, dir);
    assert.deepEqual(godot.files, ["project.godot", "main.tscn", "sina_runtime.gd", "scene.json"]);
    assert.deepEqual(JSON.parse(await readFile(join(dir, "scene.json"), "utf8")), scene);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
