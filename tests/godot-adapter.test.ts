import assert from "node:assert/strict";
import { mkdtemp, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { ProjectSnapshot } from "@sina/contracts";
import { GodotEngineAdapter, captureScreenshot, detectGodotBinary, renderSceneTscn, basisRows, runGodotHeadless, writeGodotProject, nodeName, parseGodotVersion, isSupportedGodotVersion, GODOT_TARGET_VERSION } from "@sina/adapter-godot";

const v = (x: number, y: number, z: number) => ({ x, y, z });
const snapshot: ProjectSnapshot = {
  version: 1,
  project: { id: "p1", name: 'Demo "Game"', settings: {}, renderer: "forward", targetPlatform: "desktop", sceneIds: ["s1"], createdAt: "t", updatedAt: "t" },
  scenes: [{
    scene: { id: "s1", projectId: "p1", name: "Main Scene", settings: {}, environment: {}, entityIds: ["e1", "e2"] },
    entities: [
      { id: "e1", sceneId: "s1", name: "Cube.1", transform: { position: v(1, 2, 3), rotation: v(0, 0, 0), scale: v(1, 1, 1) }, components: [], properties: {} },
      { id: "e2", sceneId: "s1", name: "Cube.1", transform: { position: v(0, 0, 0), rotation: v(0, 0, 0), scale: v(2, 2, 2) }, components: [], properties: {} },
    ],
  }],
};

test("node names are sanitised and deduplicated in the generated scene", () => {
  assert.equal(nodeName("a.b c"), "a_b_c");
  const tscn = renderSceneTscn(snapshot);
  assert.match(tscn, /\[node name="Cube_1" type="Node3D" parent="\."\]/);
  assert.match(tscn, /\[node name="Cube_1_" type="Node3D" parent="\."\]/);
  assert.match(tscn, /Transform3D\(1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 2, 3\)/);
});

test("real headless Godot run loads the generated project (skipped without a binary)", async (t) => {
  const bin = detectGodotBinary();
  if (!bin) return t.skip("no Godot binary (set SINA_GODOT_BIN)");
  const dir = await mkdtemp(join(tmpdir(), "sina-godot-"));
  await writeGodotProject(snapshot, dir);
  assert.match(await readFile(join(dir, "project.godot"), "utf8"), /config\/name="Demo \\"Game\\""/);
  const r = await runGodotHeadless(dir, { timeoutMs: 60_000 });
  assert.equal(r.timedOut, false);
  assert.deepEqual(r.errors, []);
  assert.equal(r.exitCode, 0);
  assert.match(r.stdout, /Godot Engine v4/);
});

test("missing binary yields a structured failure", async () => {
  const r = await runGodotHeadless("/nonexistent", { binary: "/nonexistent/godot" });
  assert.equal(r.ok, false);
  assert.match(r.errors[0] ?? "", /not found/);
});

test("real rendered screenshot via xvfb (skipped without binary or xvfb-run)", async (t) => {
  const { spawnSync } = await import("node:child_process");
  if (!detectGodotBinary()) return t.skip("no Godot binary");
  if (spawnSync("which", ["xvfb-run"]).status !== 0) return t.skip("no xvfb-run");
  const dir = await mkdtemp(join(tmpdir(), "sina-shot-"));
  await writeGodotProject(snapshot, dir);
  const png = join(dir, "shot.png");
  const r = await captureScreenshot(dir, png);
  assert.equal(r.saved, true, r.stdout + r.stderr);
  const buf = await readFile(png);
  assert.equal(buf.subarray(1, 4).toString(), "PNG");
  assert.ok((await stat(png)).size > 1000);
});

test("GodotEngineAdapter.runProject runs real Godot and returns a screenshot (skipped without a binary)", async (t) => {
  if (!detectGodotBinary()) return t.skip("no Godot binary");
  const { spawnSync } = await import("node:child_process");
  if (spawnSync("which", ["xvfb-run"]).status !== 0) return t.skip("no xvfb-run");
  const adapter = new GodotEngineAdapter();
  const p = await adapter.loadProject(snapshot);
  assert.equal(p.ok, true);
  const r = await adapter.runProject("p1");
  assert.equal(r.ok, true, JSON.stringify(r));
  if (!r.ok) return;
  assert.equal(r.value.backend, "godot");
  assert.equal(r.value.rendered, true);
  assert.equal(r.value.entityCount, 2);
  assert.ok((await stat(r.value.screenshotPath!)).size > 500);
});

test("godot rotation export: 90deg about Y maps X axis to -Z", () => {
  const b = basisRows({ x: 0, y: Math.PI / 2, z: 0 }, { x: 1, y: 1, z: 1 });
  const near = (a: number, c: number) => assert.ok(Math.abs(a - c) < 1e-9, `${a} vs ${c}`);
  near(b[0]!, 0); near(b[2]!, 1); near(b[6]!, -1); near(b[8]!, 0); near(b[4]!, 1);
});

test("renderSceneTscn meshes option emits visible MeshInstance3D boxes", () => {
  const plain = renderSceneTscn(snapshot);
  assert.ok(!plain.includes("MeshInstance3D"));
  const withMeshes = renderSceneTscn(snapshot, 0, { meshes: true });
  assert.ok(withMeshes.includes('[sub_resource type="BoxMesh" id="SinaBox"]'));
  assert.equal((withMeshes.match(/type="MeshInstance3D"/g) ?? []).length, 2);
  assert.ok(withMeshes.includes('mesh = SubResource("SinaBox")'));
});

test("renderSceneTscn spin option attaches the spin GDScript to meshes", () => {
  const out = renderSceneTscn(snapshot, 0, { meshes: true, spin: true });
  assert.ok(out.includes('path="res://sina_spin.gd"'));
  assert.equal((out.match(/script = ExtResource\("spin"\)/g) ?? []).length, 2);
  assert.ok(!renderSceneTscn(snapshot, 0, { meshes: true }).includes("sina_spin"));
});

test("spin script is written and the spinning scene renders in real Godot", async (t) => {
  const { spawnSync } = await import("node:child_process");
  if (!detectGodotBinary()) return t.skip("no Godot binary");
  if (spawnSync("which", ["xvfb-run"]).status !== 0) return t.skip("no xvfb-run");
  const dir = await mkdtemp(join(tmpdir(), "sina-spin-"));
  const files = await writeGodotProject(snapshot, dir, { spin: true });
  assert.ok(files.some((f) => f.endsWith("sina_spin.gd")));
  assert.match(await readFile(join(dir, "main.tscn"), "utf8"), /sina_spin\.gd/);
  const png = join(dir, "shot.png");
  const r = await captureScreenshot(dir, png);
  assert.equal(r.saved, true, r.stdout + r.stderr);
  assert.ok((await stat(png)).size > 1000);
});

test("Godot version policy targets 4.8 with 4.7 minimum", () => {
  assert.equal(GODOT_TARGET_VERSION, "4.8");
  assert.deepEqual(parseGodotVersion("4.8.stable.official.abc123"), [4, 8]);
  assert.equal(isSupportedGodotVersion("4.8.stable.official.abc"), true);
  assert.equal(isSupportedGodotVersion("4.7.stable.official.abc"), true);
  assert.equal(isSupportedGodotVersion("4.3.stable.official.abc"), false);
  assert.equal(isSupportedGodotVersion("garbage"), false);
});

test("detected Godot binary reports a supported version (skipped without binary)", async (t) => {
  const bin = detectGodotBinary();
  if (!bin) return t.skip("no Godot binary");
  const { spawnSync } = await import("node:child_process");
  const out = spawnSync(bin, ["--version"], { encoding: "utf8" }).stdout;
  assert.equal(isSupportedGodotVersion(out), true, `unsupported Godot: ${out}`);
});
