import test from "node:test";
import assert from "node:assert/strict";
import { SceneBuilder, arenaSample, platformerSample } from "@sina/engine";
import { SdkCodegenRejected, generateUnityProject, generateUnrealProject } from "@sina/adapter-engine-export";
const g = (r: { files: Record<string, string> }, k: string): string => { const v = r.files[k]; assert.ok(v, k); return v; };

test("unity codegen emits C# for every arena entity", () => {
  const r = generateUnityProject(arenaSample());
  const boot = g(r, "Assets/Sina/Scripts/SinaBootstrap.cs");
  for (const id of ["player", "orb_7", "enemy_2", "wall_n", "sun"]) assert.ok(boot.includes(`go.name = "${id}"`), id);
  assert.ok(boot.includes("gm.winScore = 8"));
  assert.ok(g(r, "Assets/Sina/Scripts/SinaRuntime.cs").includes("class SinaGameManager"));
  assert.ok(r.diagnostics.every((d) => d.severity === "warning"));
  assert.equal(boot.split("{").length, boot.split("}").length);
});

test("unreal codegen emits C++ module with balanced braces", () => {
  const r = generateUnrealProject(arenaSample());
  assert.ok(g(r, "SinaGame.uproject").includes("SinaGame"));
  const cpp = g(r, "Source/SinaGame/SinaGameMode.cpp");
  assert.ok(cpp.includes('E.Id = TEXT("orb_0")'));
  assert.ok(cpp.includes("E.bChaser = true"));
  for (const k of ["Source/SinaGame/SinaGameMode.cpp", "Source/SinaGame/SinaGameMode.h"]) assert.equal(g(r, k).split("{").length, g(r, k).split("}").length, k);
});

test("codegen honestly rejects unsupported capabilities and bad references", () => {
  const rigged = new SceneBuilder("rig").entity("hero", [0, 0, 0], [{ kind: "skeletalAnimation", clip: "run" }]).build();
  assert.throws(() => generateUnityProject(rigged), SdkCodegenRejected);
  assert.throws(() => generateUnrealProject(rigged), SdkCodegenRejected);
  const fx = new SceneBuilder("fx").entity("p", [0, 0, 0], [{ kind: "particles", preset: "dust" }]).build();
  assert.doesNotThrow(() => generateUnityProject(fx));
  assert.throws(() => generateUnrealProject(fx), /particles/);
});

test("platformer killY is generated for unity and unreal", () => {
  const sc = platformerSample();
  const boot = g(generateUnityProject(sc), "Assets/Sina/Scripts/SinaBootstrap.cs");
  assert.ok(boot.includes("gm.killY = -12.0f"));
  assert.ok(boot.includes("gm.player = byId["));
  assert.ok(g(generateUnityProject(sc), "Assets/Sina/Scripts/SinaRuntime.cs").includes("player.position.y < killY"));
  const u = generateUnrealProject(sc);
  assert.ok(g(u, "Source/SinaGame/SinaGameMode.h").includes("KillZ = -1200.0f"));
  assert.ok(g(u, "Source/SinaGame/SinaGameMode.cpp").includes("Z < KillZ"));
});
