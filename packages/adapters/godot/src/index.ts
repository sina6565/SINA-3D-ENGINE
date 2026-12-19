import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Entity, ProjectSnapshot, Result, RuntimeResult } from "@sina/contracts";
import { InMemoryEngineAdapter } from "@sina/adapter-memory";

/** Escape a string for a Godot text-resource (.tscn/.godot) quoted value. */
export function gdString(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`;
}

/** Godot node names cannot contain . : @ / " % */
export function nodeName(value: string): string {
  const cleaned = value.replace(/[.:@/"%\s]+/g, "_");
  return cleaned.length > 0 ? cleaned : "Node";
}

function num(n: number): string {
  const r = Math.round(n * 1e6) / 1e6;
  return String(Object.is(r, -0) ? 0 : r);
}

/** Basis rows (row-major) for Euler radians in Godot's default YXZ order, times scale on the columns. */
export function basisRows(rot: { x: number; y: number; z: number }, s: { x: number; y: number; z: number }): number[] {
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(rot.x), Math.sin(rot.x), Math.cos(rot.y), Math.sin(rot.y), Math.cos(rot.z), Math.sin(rot.z)];
  // R = Ry * Rx * Rz
  const r = [
    cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx,
    cx * sz, cx * cz, -sx,
    -sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx,
  ];
  return [r[0]! * s.x, r[1]! * s.y, r[2]! * s.z, r[3]! * s.x, r[4]! * s.y, r[5]! * s.z, r[6]! * s.x, r[7]! * s.y, r[8]! * s.z];
}

function transformLiteral(e: Entity): string {
  const { position: p, rotation: r, scale: s } = e.transform;
  const b = basisRows(r, s);
  return `Transform3D(${[...b, p.x, p.y, p.z].map(num).join(", ")})`;
}

/** Original GDScript template: rotates a node around Y at a fixed speed (radians/sec). */
export const SPIN_SCRIPT = `extends Node3D
@export var speed: float = 1.0
func _process(delta: float) -> void:
\trotate_y(speed * delta)
`;

/** Renders one scene of a snapshot as a Godot 4 .tscn text scene. Original generator. */
export function renderSceneTscn(snapshot: ProjectSnapshot, sceneIndex = 0, options: { meshes?: boolean; spin?: boolean } = {}): string {
  const entry = snapshot.scenes[sceneIndex];
  if (!entry) throw new Error(`snapshot has no scene at index ${sceneIndex}`);
  const lines: string[] = options.meshes
    ? ["[gd_scene load_steps=3 format=3]", "", ...(options.spin ? ['[ext_resource type="Script" path="res://sina_spin.gd" id="spin"]', ""] : []), '[sub_resource type="BoxMesh" id="SinaBox"]', ""]
    : ["[gd_scene format=3]", ""];
  lines.push(`[node name=${gdString(nodeName(entry.scene.name))} type="Node3D"]`);
  const used = new Set<string>();
  for (const e of entry.entities) {
    let name = nodeName(e.name);
    while (used.has(name)) name += "_";
    used.add(name);
    lines.push("", `[node name=${gdString(name)} type="${options.meshes ? "MeshInstance3D" : "Node3D"}" parent="."]`);
    if (options.meshes) lines.push('mesh = SubResource("SinaBox")');
    if (options.meshes && options.spin) lines.push('script = ExtResource("spin")');
    lines.push(`transform = ${transformLiteral(e)}`);
    lines.push(`metadata/sina_entity_id = ${gdString(e.id)}`);
  }
  // Preview rig so a rendered screenshot shows something: light + camera (original defaults).
  lines.push("", '[node name="SinaLight" type="DirectionalLight3D" parent="."]');
  lines.push("transform = Transform3D(1, 0, 0, 0, 0.7071, 0.7071, 0, -0.7071, 0.7071, 0, 5, 5)");
  lines.push("", '[node name="SinaCamera" type="Camera3D" parent="."]');
  lines.push("transform = Transform3D(1, 0, 0, 0, 0.9397, 0.3420, 0, -0.3420, 0.9397, 0, 4, 10)");
  return lines.join("\n") + "\n";
}

/** GDScript that waits a few frames, saves the viewport to a PNG path from env SINA_SHOT, and quits. */
export const CAPTURE_SCRIPT = `extends SceneTree
func _initialize():
\tvar scene = load("res://main.tscn").instantiate()
\troot.add_child(scene)
var frames = 0
func _process(_delta):
\tframes += 1
\tif frames >= 5:
\t\tvar img = root.get_texture().get_image()
\t\tvar err = img.save_png(OS.get_environment("SINA_SHOT"))
\t\tprint("SINA_SHOT_SAVED ", err)
\t\tquit(0 if err == OK else 1)
\treturn false
`;

/** Godot version this adapter targets (verified with real runs) and the oldest accepted. */
export const GODOT_TARGET_VERSION = "4.8";
export const GODOT_MIN_VERSION = "4.7";
/** project.godot format shared by Godot 4.0 – 4.8. */
export const GODOT_CONFIG_VERSION = 5;

/** Parses "Godot Engine v4.8.stable.official.xxx" or "4.8.stable..." into [major, minor]. */
export function parseGodotVersion(text: string): [number, number] | null {
  const m = /(?:v)?(\d+)\.(\d+)(?:\.\d+)?(?:\.|-)(?:stable|beta|rc|dev)/.exec(text.trim());
  return m ? [Number(m[1]), Number(m[2])] : null;
}

export function isSupportedGodotVersion(text: string): boolean {
  const v = parseGodotVersion(text);
  if (!v) return false;
  const [maj, min] = GODOT_MIN_VERSION.split(".").map(Number) as [number, number];
  return v[0] > maj || (v[0] === maj && v[1] >= min);
}

export function renderProjectGodot(snapshot: ProjectSnapshot, mainScene = "res://main.tscn"): string {
  return [
    `config_version=${GODOT_CONFIG_VERSION}`,
    "",
    "[application]",
    `config/name=${gdString(snapshot.project.name)}`,
    `run/main_scene=${gdString(mainScene)}`,
    "",
    "[rendering]",
    'renderer/rendering_method="gl_compatibility"',
    "",
  ].join("\n");
}

/** Writes project.godot + main.tscn into dir; returns written file paths. */
export async function writeGodotProject(snapshot: ProjectSnapshot, dir: string, options: { spin?: boolean } = {}): Promise<string[]> {
  await mkdir(dir, { recursive: true });
  const files = [join(dir, "project.godot"), join(dir, "main.tscn")];
  await writeFile(files[0]!, renderProjectGodot(snapshot));
  await writeFile(files[1]!, renderSceneTscn(snapshot, 0, { meshes: true, spin: options.spin === true }));
  if (options.spin) {
    const spinPath = join(dir, "sina_spin.gd");
    await writeFile(spinPath, SPIN_SCRIPT);
    files.push(spinPath);
  }
  return files;
}

export interface GodotRunOptions {
  binary?: string;
  timeoutMs?: number;
  /** Frames to run before quitting (default 5). */
  quitAfterFrames?: number;
  extraArgs?: string[];
}

export interface GodotRunResult {
  ok: boolean;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  stdout: string;
  stderr: string;
  errors: string[];
}

export function detectGodotBinary(explicit?: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const candidates = explicit ? [explicit] : [env.SINA_GODOT_BIN, "godot4", "godot"].filter((x): x is string => !!x);
  for (const c of candidates) {
    if (c.includes("/")) {
      if (existsSync(c)) return c;
      continue;
    }
    for (const d of (env.PATH ?? "").split(":")) {
      if (d && existsSync(join(d, c))) return join(d, c);
    }
  }
  return undefined;
}

/** Runs the project with `--headless`, bounded by a timeout; captures logs. */
export function runGodotHeadless(projectDir: string, options: GodotRunOptions = {}): Promise<GodotRunResult> {
  const binary = detectGodotBinary(options.binary);
  if (!binary) {
    return Promise.resolve({
      ok: false, exitCode: null, timedOut: false, durationMs: 0, stdout: "", stderr: "",
      errors: ["Godot binary not found (set SINA_GODOT_BIN or put godot4 on PATH)"],
    });
  }
  const args = ["--headless", "--path", projectDir, "--quit-after", String(options.quitAfterFrames ?? 5), ...(options.extraArgs ?? [])];
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn(binary, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    child.stdout.on("data", (d: Buffer) => { stdout += d.toString(); });
    child.stderr.on("data", (d: Buffer) => { stderr += d.toString(); });
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, options.timeoutMs ?? 30_000);
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ ok: false, exitCode: null, timedOut, durationMs: Date.now() - started, stdout, stderr, errors: [String(err)] });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const errors = `${stdout}\n${stderr}`.split("\n").filter((l) => /^(SCRIPT ERROR|ERROR):/.test(l.trim()));
      resolve({ ok: code === 0 && !timedOut && errors.length === 0, exitCode: code, timedOut, durationMs: Date.now() - started, stdout, stderr, errors });
    });
  });
}

export interface ScreenshotResult extends GodotRunResult {
  screenshotPath: string;
  saved: boolean;
}

/**
 * Real rendered screenshot: runs Godot under xvfb-run with the OpenGL compatibility driver.
 * Requires `xvfb-run`; ALSA warnings are harmless. (Godot --headless cannot render.)
 */
export function captureScreenshot(projectDir: string, outPng: string, options: GodotRunOptions & { size?: string } = {}): Promise<ScreenshotResult> {
  const binary = detectGodotBinary(options.binary);
  const empty = { ok: false, exitCode: null, timedOut: false, durationMs: 0, stdout: "", stderr: "", screenshotPath: outPng, saved: false };
  if (!binary) return Promise.resolve({ ...empty, errors: ["Godot binary not found (set SINA_GODOT_BIN or put godot4 on PATH)"] });
  const scriptPath = join(projectDir, "sina_capture.gd");
  const started = Date.now();
  return writeFile(scriptPath, CAPTURE_SCRIPT).then(() => new Promise<ScreenshotResult>((resolve) => {
    const args = ["-a", "-s", `-screen 0 ${options.size ?? "640x480x24"}`, binary, "--rendering-driver", "opengl3", "--path", projectDir, "-s", "res://sina_capture.gd", ...(options.extraArgs ?? [])];
    const child = spawn("xvfb-run", args, { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, SINA_SHOT: outPng } });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    child.stdout.on("data", (d: Buffer) => { stdout += d.toString(); });
    child.stderr.on("data", (d: Buffer) => { stderr += d.toString(); });
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, options.timeoutMs ?? 60_000);
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ ...empty, timedOut, durationMs: Date.now() - started, stdout, stderr, errors: [String(err)] });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const errors = `${stdout}\n${stderr}`.split("\n").filter((l) => /^(SCRIPT ERROR|ERROR):/.test(l.trim()));
      const saved = existsSync(outPng) && /SINA_SHOT_SAVED 0/.test(stdout);
      resolve({ ok: code === 0 && saved && !timedOut, exitCode: code, timedOut, durationMs: Date.now() - started, stdout, stderr, errors, screenshotPath: outPng, saved });
    });
  }));
}

export interface GodotEngineAdapterOptions {
  binary?: string;
  /** Directory for generated projects and screenshots (default: a fresh temp dir). */
  workDir?: string;
  timeoutMs?: number;
  spin?: boolean;
}

/**
 * EngineAdapter whose runProject really executes the project in Godot 4:
 * headless validation run, then an xvfb-rendered screenshot. Data model reuses the in-memory adapter.
 */
export class GodotEngineAdapter extends InMemoryEngineAdapter {
  constructor(private readonly godot: GodotEngineAdapterOptions = {}) {
    super();
  }

  override async runProject(projectId: string): Promise<Result<RuntimeResult>> {
    const snap = await this.saveProject(projectId);
    if (!snap.ok) return snap;
    const snapshot = snap.value;
    const base = await super.runProject(projectId);
    if (!base.ok) return base;
    const binary = detectGodotBinary(this.godot.binary);
    if (!binary) return { ok: false, error: { code: "INTERNAL_ERROR", message: "Godot binary not found (set SINA_GODOT_BIN)" } } as Result<RuntimeResult>;
    if (snapshot.scenes.length === 0) return base;
    const dir = this.godot.workDir ?? (await mkdtemp(join(tmpdir(), "sina-run-")));
    await mkdir(dir, { recursive: true });
    await writeGodotProject(snapshot, dir, { spin: this.godot.spin === true });
    const run = await runGodotHeadless(dir, { binary, ...(this.godot.timeoutMs !== undefined ? { timeoutMs: this.godot.timeoutMs } : {}) });
    const shot = await captureScreenshot(dir, join(dir, "screenshot.png"), { binary, ...(this.godot.timeoutMs !== undefined ? { timeoutMs: this.godot.timeoutMs } : {}) });
    const errors = [...run.errors, ...shot.errors];
    if (!run.ok || run.timedOut) {
      return { ok: false, error: { code: "INTERNAL_ERROR", message: `Godot run failed (exit ${run.exitCode}, timedOut ${run.timedOut}): ${errors.join("; ")}` } } as Result<RuntimeResult>;
    }
    return { ok: true, value: {
      ...base.value,
      backend: "godot",
      rendered: shot.saved,
      message: shot.saved ? "Project ran in Godot 4 headless and a real screenshot was rendered." : "Project ran in Godot 4 headless; screenshot unavailable.",
      ...(shot.saved ? { screenshotPath: shot.screenshotPath } : {}),
      logs: run.stdout.split("\n").filter(Boolean).slice(0, 50),
      errors,
    } } as Result<RuntimeResult>;
  }
}
export * from "./arena3d.js";
export * from "./sdk-backend.js";
