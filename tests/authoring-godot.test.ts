import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { stat } from "node:fs/promises";
import test from "node:test";
import { GodotEngineAdapter, detectGodotBinary } from "@sina/adapter-godot";
import { buildGame, planGameFromPrompt } from "@sina/authoring";

test("prompt -> GameSpec -> buildGame -> real Godot run + screenshot (skipped without Godot/xvfb)", async (t) => {
  if (!detectGodotBinary()) return t.skip("no Godot binary");
  if (spawnSync("which", ["xvfb-run"]).status !== 0) return t.skip("no xvfb-run");
  const adapter = new GodotEngineAdapter();
  const built = await buildGame(adapter, planGameFromPrompt("Collect 3 coins and avoid 2 enemies on a platform"));
  assert.equal(built.ok, true, JSON.stringify(built));
  if (!built.ok) return;
  const run = await adapter.runProject(built.value.project.id);
  assert.equal(run.ok, true, JSON.stringify(run));
  if (!run.ok) return;
  assert.equal(run.value.backend, "godot");
  assert.equal(run.value.rendered, true);
  assert.ok((await stat(run.value.screenshotPath!)).size > 500);
});

test("GodotEngineAdapter spin option writes sina_spin.gd into the run project (skipped without Godot/xvfb)", async (t) => {
  if (!detectGodotBinary()) return t.skip("no Godot binary");
  if (spawnSync("which", ["xvfb-run"]).status !== 0) return t.skip("no xvfb-run");
  const { mkdtemp } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "sina-spin-"));
  const adapter = new GodotEngineAdapter({ spin: true, workDir: dir });
  const built = await buildGame(adapter, planGameFromPrompt("Collect 2 coins"));
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const run = await adapter.runProject(built.value.project.id);
  assert.equal(run.ok, true, JSON.stringify(run));
  assert.ok((await stat(join(dir, "sina_spin.gd"))).size > 10);
  if (run.ok) assert.equal(run.value.rendered, true);
});
