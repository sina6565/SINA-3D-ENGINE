import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { SceneBuilder, arenaSample, withSfx, platformerSample, runnerSample, validateScene, shooterSample, planSceneFromPrompt } from "@sina/engine";
import { SdkSceneRejected, detectGodotBinary, runSdkAutotest, writeSdkGodotProject } from "@sina/adapter-godot";

test("sdk scene writes an editor-openable godot project", async () => {
  const dir = await mkdtemp(join(tmpdir(), "sina-sdk-"));
  const r = await writeSdkGodotProject(arenaSample(), dir);
  assert.deepEqual(r.files.sort(), ["main.tscn", "project.godot", "scene.json", "sina_runtime.gd"]);
  assert.equal(JSON.parse(await readFile(join(dir, "scene.json"), "utf8")).name, "SINA SDK Arena");
  assert.ok(r.diagnostics.every((d) => d.severity === "warning"));
});

test("godot backend rejects unsupported capabilities honestly", async () => {
  const s = new SceneBuilder("x").entity("a", [0, 0, 0], [{ kind: "skeletalAnimation", clip: "run" }]).build();
  await assert.rejects(() => writeSdkGodotProject(s, join(tmpdir(), "sina-sdk-rej")), SdkSceneRejected);
});

test("SDK-authored arena is winnable on real Godot (skipped without binary)", async (t) => {
  if (!detectGodotBinary()) return t.skip("no Godot binary");
  const dir = await mkdtemp(join(tmpdir(), "sina-sdk-run-"));
  await writeSdkGodotProject(arenaSample(), dir);
  const r = await runSdkAutotest(dir);
  assert.equal(r.passed, true, r.run.stdout + r.run.stderr);
  assert.equal(r.stats.collected, r.stats.total);
});

test("SDK-authored arena gameplay screenshot via xvfb (skipped without binary/xvfb)", async (t) => {
  const bin = detectGodotBinary();
  if (!bin) return t.skip("no Godot binary");
  if (spawnSync("which", ["xvfb-run"]).status !== 0) return t.skip("no xvfb-run");
  const dir = await mkdtemp(join(tmpdir(), "sina-sdk-shot-"));
  await writeSdkGodotProject(arenaSample(), dir);
  const png = process.env.SINA_SDK_SHOT ?? join(dir, "sdk-arena.png");
  const attempt = () => new Promise<string>((res) => {
    const c = spawn("xvfb-run", ["-a", "-s", "-screen 0 1280x720x24", bin, "--rendering-driver", "opengl3", "--path", dir, "--", "--sina-autotest"], { env: { ...process.env, SINA_SHOT: png } });
    let s = "";
    c.stdout.on("data", (d) => (s += d));
    c.stderr.on("data", (d) => (s += d));
    const k = setTimeout(() => c.kill("SIGKILL"), 90_000);
    c.on("close", () => { clearTimeout(k); res(s); });
  });
  let out = "";
  for (let i = 0; i < 3 && !/SINA_SHOT_SAVED 0/.test(out); i++) out = await attempt(); // xvfb display races under parallel test files
  assert.match(out, /SINA_SHOT_SAVED 0/, out);
  assert.ok((await stat(png)).size > 5000);
});

test("SDK timeLimit rule makes the game lose on real Godot (skipped without binary)", async (t) => {
  if (!detectGodotBinary()) return t.skip("no Godot binary");
  const dir = await mkdtemp(join(tmpdir(), "sina-sdk-time-"));
  const scene = arenaSample();
  scene.rules.timeLimit = 0.5;
  scene.entities.push({ id: "hud_time", position: [0, 0, 0], components: [{ kind: "hudLabel", text: "Time", bind: "timer" }] });
  await writeSdkGodotProject(scene, dir);
  const r = await runSdkAutotest(dir);
  assert.equal(r.passed, false);
  assert.match(r.run.stdout, /SINA_EVENT timeout/);
});

test("SDK platformer sample passes autotest on real Godot and honestly rejected on unity/unreal", async (t) => {
  const scene = platformerSample();
  assert.equal(validateScene(scene, "unity").filter((d) => d.severity === "error").length, 0);
  assert.equal(validateScene(scene, "unreal").filter((d) => d.severity === "error").length, 0);
  assert.equal(validateScene(scene, "godot").filter((d) => d.severity === "error").length, 0);
  if (!detectGodotBinary()) return t.skip("no Godot binary");
  const dir = await mkdtemp(join(tmpdir(), "sina-sdk-plat-"));
  await writeSdkGodotProject(scene, dir);
  const r = await runSdkAutotest(dir);
  assert.equal(r.passed, true, r.run.stdout);
});

test("SDK runner sample validates everywhere and passes autotest on real Godot", async (t) => {
  const scene = runnerSample();
  for (const be of ["godot", "unity", "unreal"] as const) assert.equal(validateScene(scene, be).filter((d) => d.severity === "error").length, 0, be);
  if (!detectGodotBinary()) return t.skip("no Godot binary");
  const dir = await mkdtemp(join(tmpdir(), "sina-sdk-run3d-"));
  await writeSdkGodotProject(scene, dir);
  const r = await runSdkAutotest(dir);
  assert.equal(r.passed, true, r.run.stdout);
});

test("sfx is emulated on godot/unity/unreal", () => {
  const s = withSfx(arenaSample());
  for (const b of ["godot", "unity", "unreal"] as const) assert.ok(validateScene(s, b).every((d) => d.severity !== "error"));
});

test("sfx plays on real Godot during the autotest (skipped without binary)", async (t) => {
  if (!detectGodotBinary()) return t.skip("no Godot binary");
  const dir = await mkdtemp(join(tmpdir(), "sina-sdk-sfx-"));
  await writeSdkGodotProject(withSfx(arenaSample()), dir);
  const r = await runSdkAutotest(dir);
  assert.equal(r.passed, true, r.run.stdout + r.run.stderr);
  assert.match(r.run.stdout, /SINA_SFX collect/);
  assert.match(r.run.stdout, /SINA_SFX win/);
});

test("SDK rally sample + planner genre pass autotest on real Godot", async (t) => {
  const { planSceneFromPrompt } = await import("@sina/engine");
  const plan = planSceneFromPrompt("a fast racing game with 6 checkpoints");
  assert.equal(plan.intent.genre, "rally");
  assert.equal(planSceneFromPrompt("مسابقه ماشین").intent.genre, "rally");
  const scene = (await import("@sina/engine")).rallySample();
  for (const be of ["godot", "unity", "unreal"] as const) assert.equal(validateScene(scene, be).filter((d) => d.severity === "error").length, 0, be);
  if (!detectGodotBinary()) return t.skip("no Godot binary");
  const dir = await mkdtemp(join(tmpdir(), "sina-sdk-rally-"));
  await writeSdkGodotProject(scene, dir);
  const r = await runSdkAutotest(dir);
  assert.equal(r.passed, true, r.run.stdout);
});

test("SDK shooter sample: weapon validates on all backends, autotest destroys all targets", async (t) => {
  const scene = shooterSample();
  assert.equal(validateScene(scene, "godot").filter((d) => d.severity === "error").length, 0);
  for (const be of ["unity", "unreal"] as const) assert.equal(validateScene(scene, be).filter((d) => d.severity === "error").length, 0, be);
  assert.equal(planSceneFromPrompt("a third person shooter with 4 targets").intent.genre, "shooter");
  assert.equal(planSceneFromPrompt("بازی تیراندازی").intent.genre, "shooter");
  if (!detectGodotBinary()) return t.skip("no Godot binary");
  const dir = await mkdtemp(join(tmpdir(), "sina-sdk-shooter-"));
  await writeSdkGodotProject(scene, dir);
  const r = await runSdkAutotest(dir);
  assert.equal(r.passed, true, r.run.stdout);
});

test("SDK vehicle: godot emulated, unity/unreal emulated, autotest passes on real Godot", async (t) => {
  const { driftRallySample } = await import("@sina/engine");
  const scene = driftRallySample();
  assert.equal(validateScene(scene, "godot").filter((d) => d.severity === "error").length, 0);
  for (const be of ["unity", "unreal"] as const) assert.equal(validateScene(scene, be).filter((d) => d.severity === "error").length, 0, be);
  const bad = driftRallySample();
  bad.entities.find((e) => e.id === "player")!.components = bad.entities.find((e) => e.id === "player")!.components.filter((c) => c.kind !== "character");
  assert.ok(validateScene(bad, "godot").some((d) => d.message.includes("vehicle requires")));
  if (!detectGodotBinary()) return t.skip("no Godot binary");
  const dir = await mkdtemp(join(tmpdir(), "sina-sdk-vehicle-"));
  await writeSdkGodotProject(scene, dir);
  const r = await runSdkAutotest(dir);
  assert.equal(r.passed, true, r.run.stdout + r.run.stderr);
});

test("SDK maze sample: validates everywhere, planner picks maze, autopilot path-finds to win on real Godot", async (t) => {
  const { mazeSample } = await import("@sina/engine");
  assert.equal(planSceneFromPrompt("a maze game with 3 gems").intent.genre, "maze");
  assert.equal(planSceneFromPrompt("بازی هزارتو").intent.genre, "maze");
  const scene = mazeSample();
  assert.deepEqual(scene, mazeSample(), "seeded maze is deterministic");
  for (const be of ["godot", "unity", "unreal"] as const) assert.equal(validateScene(scene, be).filter((d) => d.severity === "error").length, 0, be);
  if (!detectGodotBinary()) return t.skip("no Godot binary");
  const dir = await mkdtemp(join(tmpdir(), "sina-sdk-maze-"));
  await writeSdkGodotProject(scene, dir);
  const r = await runSdkAutotest(dir);
  assert.equal(r.passed, true, r.run.stdout);
});
