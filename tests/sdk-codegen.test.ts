import test from "node:test";
import assert from "node:assert/strict";
import { SceneBuilder, arenaSample, platformerSample, shooterSample, driftRallySample } from "@sina/engine";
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
  assert.doesNotThrow(() => generateUnrealProject(fx));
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

test("procedural animation is generated for unity and unreal and in the arena sample", () => {
  const s = new SceneBuilder("anim").entity("c", [1, 1, 0], [{ kind: "mesh", shape: "box", size: [1, 1, 1], material: { color: [1, 0, 0] } }, { kind: "animate", spin: 90, bobAmplitude: 0.3, bobSpeed: 3 }]).build();
  const u = generateUnityProject(s), r = generateUnrealProject(s);
  assert.match(JSON.stringify(u.files), /SinaAnimate/);
  assert.match(JSON.stringify(r.files), /SpinDeg = 90/);
  assert.ok(JSON.stringify(arenaSample()).includes('"animate"'));
});

test("unity codegen wires sfx events into the game manager", async () => {
  const { withSfx } = await import("@sina/engine");
  const u = generateUnityProject(withSfx(arenaSample()));
  const all = JSON.stringify(u.files);
  assert.match(all, /class SinaSfx/);
  assert.match(all, /gm\.sfx\.Add\(\\"collect\\"\)/);
  assert.match(all, /Sfx\(\\"win\\"\)/);
});

test("unreal codegen wires sfx events into the game mode", async () => {
  const { withSfx } = await import("@sina/engine");
  const { generateUnrealProject } = await import("@sina/adapter-engine-export");
  const u = generateUnrealProject(withSfx(arenaSample()));
  const all = JSON.stringify(u.files);
  assert.equal(u.diagnostics.filter((d) => d.severity === "error").length, 0);
  assert.match(all, /USoundWaveProcedural/);
  assert.match(all, /SfxEvents\.Add\(TEXT\(\\"collect\\"\)\)/);
  assert.match(all, /PlaySfx\(TEXT\(\\"win\\"\)\)/);
});

test("shooter hitscan weapon is generated for unity and unreal", () => {
  const sc = shooterSample();
  const u = generateUnityProject(sc);
  const boot = g(u, "Assets/Sina/Scripts/SinaBootstrap.cs");
  assert.match(boot, /AddComponent<SinaWeapon>/);
  assert.match(boot, /KeyCode\.F, KeyCode\.Return/);
  assert.match(boot, /AddComponent<SinaTarget>\(\)\.hp = 2/);
  assert.ok(g(u, "Assets/Sina/Scripts/SinaRuntime.cs").includes("class SinaWeapon"));
  const r = generateUnrealProject(sc);
  const cpp = g(r, "Source/SinaGame/SinaGameMode.cpp");
  assert.match(cpp, /E\.bWeapon = true/);
  assert.match(cpp, /EKeys::F/);
  assert.match(cpp, /EKeys::Enter/);
  assert.match(cpp, /TickWeapon/);
  for (const k of ["Source/SinaGame/SinaGameMode.cpp", "Source/SinaGame/SinaGameMode.h"]) assert.equal(g(r, k).split("{").length, g(r, k).split("}").length, k);
  assert.equal(boot.split("{").length, boot.split("}").length);
});

test("vehicle component is generated for unity and unreal", () => {
  const sc = driftRallySample();
  const boot = g(generateUnityProject(sc), "Assets/Sina/Scripts/SinaBootstrap.cs");
  assert.match(boot, /vh\.vehicle = true/);
  const r = generateUnrealProject(sc);
  const cpp = g(r, "Source/SinaGame/SinaGameMode.cpp");
  assert.match(cpp, /E\.bVehicle = true/);
  assert.match(cpp, /VehSpeed/);
  assert.equal(cpp.split("{").length, cpp.split("}").length);
  assert.equal(boot.split("{").length, boot.split("}").length);
  assert.equal(sc.entities.length > 0 && generateUnityProject(sc).diagnostics.filter((d) => d.severity === "error").length, 0);
});
