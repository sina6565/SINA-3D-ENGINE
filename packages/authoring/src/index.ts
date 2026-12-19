import type { EngineAdapter, Entity, Project, Result, Scene, Transform } from "@sina/contracts";

/** A declarative game description, the output of an AI planner (or hand-written). Engine-neutral. */
export interface GameSpec {
  name: string;
  sceneName: string;
  entities: Array<{
    name: string;
    kind: "player" | "enemy" | "pickup" | "platform" | "prop";
    position: [number, number, number];
    scale?: [number, number, number];
  }>;
}

const KIND_ORDER = ["platform", "player", "pickup", "enemy", "prop"] as const;
const WORD_COUNTS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

function countOf(prompt: string, word: string): number {
  const re = new RegExp(`(\\d+|one|two|three|four|five|six)\\s+${word}\\b`, "i");
  const m = re.exec(prompt);
  if (!m) return new RegExp(`\\b${word}\\b`, "i").test(prompt) ? 1 : 0;
  const raw = m[1]!.toLowerCase();
  return Math.min(WORD_COUNTS[raw] ?? Number(raw), 12);
}

/**
 * Deterministic baseline planner: keyword prompt -> GameSpec. This is the offline fallback behind the
 * (future) LLM planner; both must emit the same GameSpec so the build path below stays verifiable.
 */
export function planGameFromPrompt(prompt: string): GameSpec {
  const text = prompt.trim();
  if (text.length === 0) throw new Error("prompt must not be empty");
  const entities: GameSpec["entities"] = [{ name: "Ground", kind: "platform", position: [0, -0.5, 0], scale: [20, 1, 20] }];
  entities.push({ name: "Player", kind: "player", position: [0, 1, 0] });
  const pickups = countOf(text, "coins?") + countOf(text, "gems?") + countOf(text, "pickups?");
  const enemies = countOf(text, "(?:enemy|enemies)") + countOf(text, "monsters?");
  for (let i = 0; i < pickups; i++) entities.push({ name: `Pickup${i + 1}`, kind: "pickup", position: [-4 + 2 * i, 1, -3] });
  for (let i = 0; i < enemies; i++) entities.push({ name: `Enemy${i + 1}`, kind: "enemy", position: [4 - 2 * i, 1, 3] });
  const platforms = countOf(text, "platforms?");
  for (let i = 0; i < platforms; i++) entities.push({ name: `Platform${i + 1}`, kind: "platform", position: [3 * i, 2 + i, -6], scale: [3, 0.5, 3] });
  entities.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  const title = text.split(/[.\n]/)[0]!.slice(0, 40).trim();
  return { name: title || "Untitled Game", sceneName: "Main", entities };
}

export function validateGameSpec(spec: GameSpec): string[] {
  const errors: string[] = [];
  if (!spec.name.trim()) errors.push("name is empty");
  if (!spec.entities.some((e) => e.kind === "player")) errors.push("spec needs a player");
  const names = new Set<string>();
  for (const e of spec.entities) {
    if (names.has(e.name)) errors.push(`duplicate entity name ${e.name}`);
    names.add(e.name);
    if (e.position.some((n) => !Number.isFinite(n))) errors.push(`entity ${e.name} has non-finite position`);
  }
  return errors;
}

export interface BuiltGame {
  project: Project;
  scene: Scene;
  entities: Entity[];
}

/** Applies a GameSpec to any EngineAdapter through its public contract only. */
export async function buildGame(adapter: EngineAdapter, spec: GameSpec): Promise<Result<BuiltGame>> {
  const errors = validateGameSpec(spec);
  if (errors.length > 0) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: errors.join("; ") } } as unknown as Result<BuiltGame>;
  }
  const project = await adapter.createProject({ name: spec.name, settings: {}, renderer: "gl_compatibility", targetPlatform: "desktop" });
  if (!project.ok) return project as unknown as Result<BuiltGame>;
  const scene = await adapter.createScene({ projectId: project.value.id, name: spec.sceneName });
  if (!scene.ok) return scene as unknown as Result<BuiltGame>;
  const entities: Entity[] = [];
  for (const e of spec.entities) {
    const s = e.scale ?? [1, 1, 1];
    const transform: Transform = {
      position: { x: e.position[0], y: e.position[1], z: e.position[2] },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: s[0], y: s[1], z: s[2] }
    };
    const added = await adapter.addEntity({ sceneId: scene.value.id, name: e.name, transform, properties: { kind: e.kind } });
    if (!added.ok) return added as unknown as Result<BuiltGame>;
    entities.push(added.value);
  }
  return { ok: true, value: { project: project.value, scene: scene.value, entities } } as unknown as Result<BuiltGame>;
}

/** Pluggable planner (e.g. an LLM). Must return a GameSpec; output is always validated. */
export interface GamePlanner {
  plan(prompt: string): Promise<GameSpec>;
}

/**
 * Runs the given planner; if it throws or yields an invalid spec, falls back to the deterministic
 * planner. Returns which planner produced the spec.
 */
export async function planWithFallback(
  prompt: string,
  planner?: GamePlanner,
): Promise<{ spec: GameSpec; source: "planner" | "fallback"; reason?: string }> {
  if (planner) {
    try {
      const spec = await planner.plan(prompt);
      const errors = validateGameSpec(spec);
      if (errors.length === 0) return { spec, source: "planner" };
      return { spec: planGameFromPrompt(prompt), source: "fallback", reason: errors.join("; ") };
    } catch (e) {
      return { spec: planGameFromPrompt(prompt), source: "fallback", reason: e instanceof Error ? e.message : String(e) };
    }
  }
  return { spec: planGameFromPrompt(prompt), source: "fallback", reason: "no planner configured" };
}
