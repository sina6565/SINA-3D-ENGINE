import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { arena3dConfig, detectGenre, detectPromptLanguage, detectGodotBinary, runArena3dAutotest, writeArena3dProject } from "@sina/adapter-godot";

test("arena3d config clamps and prompt language detection", () => {
  assert.equal(arena3dConfig({ pickups: 999 }).pickups, 24);
  assert.equal(arena3dConfig({ enemies: -2 }).enemies, 0);
  assert.equal(detectPromptLanguage("یک بازی سه‌بعدی جمع کردن سکه"), "fa");
  assert.equal(detectPromptLanguage("collect coins in an arena"), "en");
  assert.equal(detectGenre("بازی سه‌بعدی"), "arena3d");
});

test("arena3d project writes editor-openable files", async () => {
  const dir = await mkdtemp(join(tmpdir(), "sina-arena-"));
  const files = await writeArena3dProject(dir, { seed: 3 });
  assert.deepEqual(files.sort(), ["arena.gd", "main.tscn", "project.godot", "sina_config.json"]);
  assert.match(await readFile(join(dir, "project.godot"), "utf8"), /config_version=5/);
});

test("arena3d autopilot self-test proves the game is winnable on real Godot (skipped without binary)", async (t) => {
  if (!detectGodotBinary()) return t.skip("no Godot binary");
  const dir = await mkdtemp(join(tmpdir(), "sina-arena-run-"));
  await writeArena3dProject(dir, { seed: 7 });
  const r = await runArena3dAutotest(dir);
  assert.equal(r.passed, true, r.run.stdout + r.run.stderr);
  assert.equal(r.stats.collected, r.stats.total);
});

test("arena3d real gameplay screenshot via xvfb (skipped without binary/xvfb)", async (t) => {
  const bin = detectGodotBinary();
  if (!bin) return t.skip("no Godot binary");
  if (spawnSync("which", ["xvfb-run"]).status !== 0) return t.skip("no xvfb-run");
  const dir = await mkdtemp(join(tmpdir(), "sina-arena-shot-"));
  await writeArena3dProject(dir);
  const png = process.env.SINA_ARENA_SHOT ?? join(dir, "arena.png");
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
