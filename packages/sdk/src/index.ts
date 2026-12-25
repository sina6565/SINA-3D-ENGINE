/** @sina/engine: unified, engine-independent game API. See docs/adr/ADR-0002-unified-engine-sdk.md */

export type Vec3 = readonly [number, number, number];
export type Color = readonly [number, number, number];

export const CAPABILITIES = [
  "scene.entity", "transform", "mesh.primitive", "material.pbr", "light.directional", "light.shadows",
  "camera.follow", "physics.character", "physics.static", "physics.trigger", "input.action",
  "ui.hud.label", "audio.sfx", "rules.collect", "rules.enemy.chase", "rules.winlose", "rules.killplane", "combat.hitscan", "particles", "physics.vehicle", "animation.procedural", "animation.skeletal",
] as const;
export type Capability = (typeof CAPABILITIES)[number];

export type MeshShape = "box" | "sphere" | "capsule" | "plane" | "cylinder";

export type Component =
  | { kind: "mesh"; shape: MeshShape; size: Vec3; material: { color: Color; metallic?: number; roughness?: number } }
  | { kind: "light"; type: "directional"; energy: number; shadows: boolean }
  | { kind: "camera"; follow?: string; offset?: Vec3; fov?: number }
  | { kind: "character"; speed: number; jump?: number; inputPrefix: string }
  | { kind: "staticBody" }
  | { kind: "trigger"; radius: number; onEnter: "collect" | "damage" }
  | { kind: "enemyChase"; target: string; speed: number }
  | { kind: "hudLabel"; text: string; bind?: "score" | "health" | "timer" }
  | { kind: "sfx"; event: "collect" | "hit" | "win" | "lose" }
  | { kind: "weapon"; /** input action that fires */ action: string; damage: number; range: number; cooldown: number }
  | { kind: "destructible"; hp: number }
  | { kind: "vehicle"; /** modifies a character on the same entity: heading-based arcade driving */ maxSpeed: number; acceleration: number; /** degrees/second */ steerRate: number }
  | { kind: "particles"; preset: "sparkle" | "dust" }
  | { kind: "animate"; /** degrees/second around Y */ spin?: number; /** vertical bob, world units */ bobAmplitude?: number; bobSpeed?: number }
  | { kind: "skeletalAnimation"; clip: string };

export interface EntityDef { id: string; position: Vec3; rotation?: Vec3; scale?: Vec3; components: Component[] }
export interface InputAction { name: string; keys: string[] }
export interface Rules { winScore?: number; startHealth?: number; /** seconds; the player loses when it runs out */ timeLimit?: number; /** player loses when falling below this world Y */ killY?: number }
export interface SceneDef { name: string; entities: EntityDef[]; actions: InputAction[]; rules: Rules }

export function capabilityOf(c: Component): Capability {
  switch (c.kind) {
    case "mesh": return "mesh.primitive";
    case "light": return "light.directional";
    case "camera": return "camera.follow";
    case "character": return "physics.character";
    case "staticBody": return "physics.static";
    case "trigger": return c.onEnter === "collect" ? "rules.collect" : "physics.trigger";
    case "enemyChase": return "rules.enemy.chase";
    case "hudLabel": return "ui.hud.label";
    case "sfx": return "audio.sfx";
    case "weapon":
    case "destructible": return "combat.hitscan";
    case "vehicle": return "physics.vehicle";
    case "particles": return "particles";
    case "animate": return "animation.procedural";
    case "skeletalAnimation": return "animation.skeletal";
  }
}

/** Capabilities a scene needs, including implicit ones. */
export function requiredCapabilities(s: SceneDef): Set<Capability> {
  const r = new Set<Capability>(["scene.entity", "transform"]);
  for (const e of s.entities) for (const c of e.components) {
    r.add(capabilityOf(c));
    if (c.kind === "mesh") r.add("material.pbr");
    if (c.kind === "light" && c.shadows) r.add("light.shadows");
  }
  if (s.actions.length) r.add("input.action");
  if (s.rules.winScore !== undefined || s.rules.startHealth !== undefined || s.rules.timeLimit !== undefined) r.add("rules.winlose");
  if (s.rules.killY !== undefined) r.add("rules.killplane");
  return r;
}

export type Support = "native" | "emulated" | "unsupported";
export interface BackendManifest { backend: "godot" | "unity" | "unreal"; engineVersion: string; support: Record<Capability, { level: Support; note?: string }> }

function manifest(backend: BackendManifest["backend"], engineVersion: string, over: Partial<Record<Capability, { level: Support; note?: string }>>): BackendManifest {
  const support = {} as BackendManifest["support"];
  for (const c of CAPABILITIES) support[c] = over[c] ?? { level: "native" };
  return { backend, engineVersion, support };
}

export const MANIFESTS: Record<BackendManifest["backend"], BackendManifest> = {
  godot: manifest("godot", "4.8 (min 4.7)", {
    "camera.follow": { level: "emulated", note: "GDScript script on Camera3D" },
    "rules.collect": { level: "emulated", note: "Area3D + GDScript game rules" },
    "rules.enemy.chase": { level: "emulated", note: "GDScript steering" },
    "rules.winlose": { level: "emulated", note: "GDScript game controller" },
    "rules.killplane": { level: "emulated", note: "GDScript fall check" },
    "combat.hitscan": { level: "emulated", note: "GDScript ray/cone hitscan with tracer flash" },
    "audio.sfx": { level: "emulated", note: "procedural AudioStreamWAV tones (collect/hit/win/lose)" },
    "physics.vehicle": { level: "emulated", note: "GDScript heading/accel arcade model on CharacterBody3D (no wheel physics)" },
    "animation.procedural": { level: "emulated", note: "GDScript spin/bob on the visual mesh" },
    "animation.skeletal": { level: "unsupported", note: "needs imported rigged asset; not generated yet" },
  }),
  unity: manifest("unity", "6 LTS (C# codegen, not executed)", {
    "combat.hitscan": { level: "emulated", note: "SinaWeapon/SinaTarget MonoBehaviours, facing-line hitscan (not compiled in editor)" },
    "camera.follow": { level: "emulated", note: "MonoBehaviour" },
    "rules.collect": { level: "emulated", note: "trigger collider + MonoBehaviour" },
    "rules.enemy.chase": { level: "emulated", note: "MonoBehaviour steering" },
    "rules.winlose": { level: "emulated", note: "GameManager MonoBehaviour" },
    "particles": { level: "emulated", note: "ParticleSystem preset" },
    "rules.killplane": { level: "emulated", note: "GameManager height check on player" },
    "animation.procedural": { level: "emulated", note: "SinaAnimate MonoBehaviour (spin/bob)" },
    "animation.skeletal": { level: "unsupported", note: "needs imported rigged asset" },
    "physics.vehicle": { level: "emulated", note: "arcade heading/accel model in generated runtime (no wheel physics; not compiled in editor)" },
    "audio.sfx": { level: "emulated", note: "procedural AudioClip.Create tones via SinaSfx (not compiled in editor)" },
  }),
  unreal: manifest("unreal", "5.x (C++ codegen, not executed)", {
    "combat.hitscan": { level: "emulated", note: "C++ GameMode TickWeapon facing-line hitscan (not compiled in editor)" },
    "camera.follow": { level: "emulated", note: "SpringArm + ACharacter" },
    "rules.collect": { level: "emulated", note: "overlap component in C++" },
    "rules.enemy.chase": { level: "emulated", note: "C++ tick steering" },
    "rules.winlose": { level: "emulated", note: "AGameModeBase subclass" },
    "ui.hud.label": { level: "emulated", note: "AHUD DrawText" },
    "rules.killplane": { level: "emulated", note: "GameMode Tick height check on player" },
    "particles": { level: "emulated", note: "timed spawned small cube actors (no Niagara asset; not compiled in editor)" },
    "animation.procedural": { level: "emulated", note: "GameMode Tick spin/bob on spawned actor" },
    "animation.skeletal": { level: "unsupported", note: "needs imported rigged asset" },
    "physics.vehicle": { level: "emulated", note: "arcade heading/accel model in generated runtime (no wheel physics; not compiled in editor)" },
    "audio.sfx": { level: "emulated", note: "procedural USoundWaveProcedural tones (not compiled in editor)" },
  }),
};

export interface Diagnostic { severity: "error" | "warning"; capability?: Capability; entity?: string; message: string }

/** Structural checks plus honest backend capability check. */
export function validateScene(s: SceneDef, backend: BackendManifest["backend"]): Diagnostic[] {
  const d: Diagnostic[] = [];
  const ids = new Set<string>();
  for (const e of s.entities) {
    if (ids.has(e.id)) d.push({ severity: "error", entity: e.id, message: `duplicate entity id ${e.id}` });
    ids.add(e.id);
  }
  for (const e of s.entities) for (const c of e.components) {
    if (c.kind === "camera" && c.follow && !ids.has(c.follow)) d.push({ severity: "error", entity: e.id, message: `camera follows unknown entity ${c.follow}` });
    if (c.kind === "weapon" && !s.actions.some((a) => a.name === c.action)) d.push({ severity: "error", entity: e.id, message: `weapon fires on unbound action ${c.action}` });
    if (c.kind === "vehicle" && !e.components.some((x) => x.kind === "character")) d.push({ severity: "error", entity: e.id, message: "vehicle requires a character component on the same entity" });
    if (c.kind === "enemyChase" && !ids.has(c.target)) d.push({ severity: "error", entity: e.id, message: `enemyChase targets unknown entity ${c.target}` });
  }
  const m = MANIFESTS[backend];
  for (const cap of requiredCapabilities(s)) {
    const sup = m.support[cap];
    if (sup.level === "unsupported") d.push({ severity: "error", capability: cap, message: `${backend} does not support ${cap}${sup.note ? ` (${sup.note})` : ""}` });
    else if (sup.level === "emulated") d.push({ severity: "warning", capability: cap, message: `${cap} is emulated on ${backend}${sup.note ? `: ${sup.note}` : ""}` });
  }
  return d;
}

/** Fluent builder: the only way agents/samples author scenes. */
export class SceneBuilder {
  private readonly scene: SceneDef;
  constructor(name: string) { this.scene = { name, entities: [], actions: [], rules: {} }; }
  entity(id: string, position: Vec3, components: Component[], extra: { rotation?: Vec3; scale?: Vec3 } = {}): this {
    this.scene.entities.push({ id, position, components, ...extra });
    return this;
  }
  action(name: string, keys: string[]): this { this.scene.actions.push({ name, keys }); return this; }
  rules(r: Rules): this { Object.assign(this.scene.rules, r); return this; }
  build(): SceneDef { return structuredClone(this.scene); }
}

/** The operation table: single source for the SDK surface and the generated agent tool schema. */
export const OPERATIONS = [
  { name: "sina.scene.create", description: "Create an empty scene", props: { name: { type: "string" } }, required: ["name"] },
  { name: "sina.entity.add", description: "Add an entity with components", props: { id: { type: "string" }, position: { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 }, components: { type: "array", items: { type: "object" } } }, required: ["id", "position", "components"] },
  { name: "sina.input.bind", description: "Bind an input action to keys", props: { name: { type: "string" }, keys: { type: "array", items: { type: "string" } } }, required: ["name", "keys"] },
  { name: "sina.rules.set", description: "Set win score / start health / time limit (seconds)", props: { winScore: { type: "integer" }, killY: { type: "number" }, startHealth: { type: "integer" }, timeLimit: { type: "number", minimum: 1 } }, required: [] },
  { name: "sina.scene.validate", description: "Validate scene against a backend capability manifest", props: { backend: { enum: ["godot", "unity", "unreal"] } }, required: ["backend"] },
  { name: "sina.project.export", description: "Generate an engine project from the scene", props: { backend: { enum: ["godot", "unity", "unreal"] } }, required: ["backend"] },
] as const;

export function generateToolSchema(): { name: string; description: string; input_schema: object }[] {
  return OPERATIONS.map((o) => ({
    name: o.name,
    description: o.description,
    input_schema: { type: "object", properties: o.props, required: [...o.required], additionalProperties: false },
  }));
}

/** Applies a sina.* tool call to a builder. Unknown tools are rejected. */
export function applyToolCall(b: SceneBuilder, name: string, args: Record<string, unknown>): void {
  switch (name) {
    case "sina.entity.add": b.entity(String(args.id), args.position as Vec3, args.components as Component[]); return;
    case "sina.input.bind": b.action(String(args.name), args.keys as string[]); return;
    case "sina.rules.set": b.rules(args as Rules); return;
    default: throw new Error(`unknown or non-mutating tool: ${name}`);
  }
}

/** Reference sample authored ONLY through the SDK: third-person collect-and-evade arena. */
const ARENA_PILLARS: readonly (readonly [number, number])[] = [[8, 8], [-9, 6], [-7, -10], [10, -8]];

export function arenaSample(opts: { orbs?: number; enemies?: number } = {}): SceneDef {
  const orbs = opts.orbs ?? 8;
  const enemies = opts.enemies ?? 3;
  const b = new SceneBuilder("SINA SDK Arena")
    .entity("sun", [0, 12, 0], [{ kind: "light", type: "directional", energy: 0.9, shadows: true }])
    .entity("floor", [0, -0.5, 0], [{ kind: "mesh", shape: "box", size: [36, 1, 36], material: { color: [0.22, 0.4, 0.26], roughness: 0.9 } }, { kind: "staticBody" }])
    .entity("player", [0, 1, 0], [{ kind: "mesh", shape: "capsule", size: [0.8, 1.8, 0.8], material: { color: [0.2, 0.5, 0.95], roughness: 0.4 } }, { kind: "character", speed: 7, jump: 7, inputPrefix: "move" }])
    .entity("camera", [0, 6, 8], [{ kind: "camera", follow: "player", offset: [0, 5.5, 8], fov: 70 }])
    .entity("hud_score", [0, 0, 0], [{ kind: "hudLabel", text: "Orbs", bind: "score" }])
    .entity("hud_hp", [0, 0, 0], [{ kind: "hudLabel", text: "Health", bind: "health" }]);
  const walls: [string, [number, number, number], [number, number, number]][] = [
    ["wall_n", [0, 1.5, -18.5], [38, 3, 1]], ["wall_s", [0, 1.5, 18.5], [38, 3, 1]],
    ["wall_w", [-18.5, 1.5, 0], [1, 3, 36]], ["wall_e", [18.5, 1.5, 0], [1, 3, 36]],
  ];
  for (const [id, pos, size] of walls) b.entity(id, pos, [{ kind: "mesh", shape: "box", size, material: { color: [0.55, 0.52, 0.6], roughness: 0.8 } }, { kind: "staticBody" }]);
  for (let i = 0; i < orbs; i++) {
    let a = (Math.PI * 2 * i) / orbs;
    const r = 6 + (i % 3) * 3;
    // never place a collectible inside a pillar (unreachable orbs made generated games unwinnable)
    for (let k = 0; k < 20 && ARENA_PILLARS.some(([px, pz]) => Math.hypot(Math.cos(a) * r - px, Math.sin(a) * r - pz) < 2.6); k++) a += 0.2;
    b.entity(`orb_${i}`, [Math.cos(a) * r, 1, Math.sin(a) * r], [{ kind: "mesh", shape: "sphere", size: [0.8, 0.8, 0.8], material: { color: [1, 0.8, 0.1], roughness: 0.2 } }, { kind: "trigger", radius: 0.7, onEnter: "collect" }, { kind: "animate", bobAmplitude: 0.25, bobSpeed: 2.5 }]);
  }
  for (let i = 0; i < enemies; i++) {
    const a = (Math.PI * 2 * i) / Math.max(1, enemies) + 0.5;
    b.entity(`enemy_${i}`, [Math.cos(a) * 14, 0.9, Math.sin(a) * 14], [{ kind: "mesh", shape: "box", size: [1.2, 1.6, 1.2], material: { color: [0.9, 0.15, 0.15], roughness: 0.5 } }, { kind: "enemyChase", target: "player", speed: 3.2 }, { kind: "animate", bobAmplitude: 0.12, bobSpeed: 6 }]);
  }
  for (const [x, z] of ARENA_PILLARS) b.entity(`pillar_${x}_${z}`, [x, 1.5, z], [{ kind: "mesh", shape: "box", size: [2, 3, 2], material: { color: [0.7, 0.45, 0.3], roughness: 0.6 } }, { kind: "staticBody" }]);
  return b.action("move_left", ["A", "Left"]).action("move_right", ["D", "Right"]).action("move_forward", ["W", "Up"]).action("move_back", ["S", "Down"]).action("jump", ["Space"]).action("restart", ["R"])
    .rules({ winScore: orbs, startHealth: 3 }).build();
}

/** Reference platformer authored ONLY through the SDK: jump a staircase of floating platforms over a void. */
export function platformerSample(opts: { platforms?: number } = {}): SceneDef {
  const n = Math.max(2, Math.min(opts.platforms ?? 6, 12));
  const b = new SceneBuilder("SINA SDK Platformer")
    .entity("sun", [0, 20, 0], [{ kind: "light", type: "directional", energy: 0.95, shadows: true }])
    .entity("player", [0, 1.2, 0], [{ kind: "mesh", shape: "capsule", size: [0.8, 1.8, 0.8], material: { color: [0.2, 0.5, 0.95], roughness: 0.4 } }, { kind: "character", speed: 6, jump: 9, inputPrefix: "move" }])
    .entity("camera", [0, 6, 10], [{ kind: "camera", follow: "player", offset: [-4, 5, 9], fov: 70 }])
    .entity("hud_score", [0, 0, 0], [{ kind: "hudLabel", text: "Coins", bind: "score" }]);
  for (let i = 0; i < n; i++) {
    const top = i * 0.8;
    b.entity(`platform_${i}`, [i * 5, top - 0.3, 0], [{ kind: "mesh", shape: "box", size: [4.4, 0.6, 4.4], material: { color: [0.35 + 0.05 * (i % 3), 0.5, 0.7 - 0.05 * (i % 3)], roughness: 0.7 } }, { kind: "staticBody" }]);
    if (i > 0) b.entity(`coin_${i}`, [i * 5, top + 1, 0], [{ kind: "mesh", shape: "sphere", size: [0.7, 0.7, 0.7], material: { color: [1, 0.8, 0.1], roughness: 0.2 } }, { kind: "trigger", radius: 0.8, onEnter: "collect" }]);
  }
  return b.action("move_left", ["A", "Left"]).action("move_right", ["D", "Right"]).action("move_forward", ["W", "Up"]).action("move_back", ["S", "Down"]).action("jump", ["Space"]).action("restart", ["R"])
    .rules({ winScore: n - 1, startHealth: 1, killY: -12 }).build();
}

/** Reference endless-lane style runner authored ONLY through the SDK: run down a long lane, grab coins, weave round barriers. */
export function runnerSample(opts: { coins?: number; length?: number } = {}): SceneDef {
  const coins = Math.max(3, Math.min(opts.coins ?? 8, 20));
  const len = Math.max(30, Math.min(opts.length ?? 70, 200));
  const b = new SceneBuilder("SINA SDK Runner")
    .entity("sun", [0, 20, 0], [{ kind: "light", type: "directional", energy: 0.95, shadows: true }])
    .entity("lane", [0, -0.5, -len / 2 + 4], [{ kind: "mesh", shape: "box", size: [10, 1, len + 8], material: { color: [0.3, 0.3, 0.36], roughness: 0.85 } }, { kind: "staticBody" }])
    .entity("wall_l", [-5.5, 1, -len / 2 + 4], [{ kind: "mesh", shape: "box", size: [1, 2, len + 8], material: { color: [0.6, 0.5, 0.7], roughness: 0.7 } }, { kind: "staticBody" }])
    .entity("wall_r", [5.5, 1, -len / 2 + 4], [{ kind: "mesh", shape: "box", size: [1, 2, len + 8], material: { color: [0.6, 0.5, 0.7], roughness: 0.7 } }, { kind: "staticBody" }])
    .entity("player", [0, 1, 0], [{ kind: "mesh", shape: "capsule", size: [0.8, 1.8, 0.8], material: { color: [0.95, 0.5, 0.2], roughness: 0.4 } }, { kind: "character", speed: 8, jump: 7, inputPrefix: "move" }])
    .entity("camera", [0, 5, 9], [{ kind: "camera", follow: "player", offset: [0, 4.5, 8], fov: 72 }])
    .entity("hud_score", [0, 0, 0], [{ kind: "hudLabel", text: "Coins", bind: "score" }])
    .entity("hud_hp", [0, 0, 0], [{ kind: "hudLabel", text: "Health", bind: "health" }]);
  const step = (len - 8) / coins;
  for (let i = 0; i < coins; i++) {
    const z = -8 - i * step;
    const x = (i % 2 === 0 ? -1 : 1) * 2.2;
    b.entity(`coin_${i}`, [x, 1, z], [{ kind: "mesh", shape: "sphere", size: [0.8, 0.8, 0.8], material: { color: [1, 0.8, 0.1], roughness: 0.2 } }, { kind: "trigger", radius: 0.8, onEnter: "collect" }]);
    // barrier on the opposite side of the lane, half a step further on
    b.entity(`barrier_${i}`, [-x, 0.8, z - step / 2], [{ kind: "mesh", shape: "box", size: [3, 1.6, 1], material: { color: [0.8, 0.2, 0.2], roughness: 0.6 } }, { kind: "staticBody" }]);
  }
  return b.action("move_left", ["A", "Left"]).action("move_right", ["D", "Right"]).action("move_forward", ["W", "Up"]).action("move_back", ["S", "Down"]).action("jump", ["Space"]).action("restart", ["R"])
    .rules({ winScore: coins, startHealth: 3, timeLimit: 90 }).build();
}

/** Reference checkpoint rally authored ONLY through the SDK: fast driver-style run through a ring of gates on a wide plain, against the clock. */
export function rallySample(opts: { gates?: number } = {}): SceneDef {
  const gates = Math.max(3, Math.min(opts.gates ?? 8, 16));
  const b = new SceneBuilder("SINA SDK Rally")
    .entity("sun", [0, 25, 0], [{ kind: "light", type: "directional", energy: 1, shadows: true }])
    .entity("plain", [0, -0.5, 0], [{ kind: "mesh", shape: "box", size: [90, 1, 90], material: { color: [0.55, 0.45, 0.3], roughness: 0.95 } }, { kind: "staticBody" }])
    .entity("player", [0, 1, 0], [{ kind: "mesh", shape: "box", size: [1.4, 0.8, 2.4], material: { color: [0.9, 0.1, 0.15], metallic: 0.6, roughness: 0.3 } }, { kind: "character", speed: 14, jump: 5, inputPrefix: "move" }])
    .entity("camera", [0, 6, 10], [{ kind: "camera", follow: "player", offset: [0, 5, 9], fov: 75 }])
    .entity("hud_score", [0, 0, 0], [{ kind: "hudLabel", text: "Gates", bind: "score" }]);
  for (const [id, pos, size] of [["edge_n", [0, 1, -45.5], [92, 2, 1]], ["edge_s", [0, 1, 45.5], [92, 2, 1]], ["edge_w", [-45.5, 1, 0], [1, 2, 90]], ["edge_e", [45.5, 1, 0], [1, 2, 90]]] as [string, [number, number, number], [number, number, number]][])
    b.entity(id, pos, [{ kind: "mesh", shape: "box", size, material: { color: [0.8, 0.8, 0.85], roughness: 0.7 } }, { kind: "staticBody" }]);
  for (let i = 0; i < gates; i++) {
    const a = (Math.PI * 2 * i) / gates;
    const r = 14 + (i % 2) * 14;
    b.entity(`gate_${i}`, [Math.cos(a) * r, 1.2, Math.sin(a) * r], [{ kind: "mesh", shape: "sphere", size: [1.6, 1.6, 1.6], material: { color: [0.2, 0.9, 0.4], roughness: 0.3 } }, { kind: "trigger", radius: 1.4, onEnter: "collect" }, { kind: "animate", spin: 90 }]);
  }
  return b.action("move_left", ["A", "Left"]).action("move_right", ["D", "Right"]).action("move_forward", ["W", "Up"]).action("move_back", ["S", "Down"]).action("jump", ["Space"]).action("restart", ["R"])
    .rules({ winScore: gates, startHealth: 1, timeLimit: 60 }).build();
}

/** Rally with arcade vehicle driving (heading, acceleration, steering) instead of strafing. */
export function driftRallySample(opts: { gates?: number } = {}): SceneDef {
  const scene = rallySample(opts);
  scene.name = "SINA SDK Drift Rally";
  const player = scene.entities.find((e) => e.id === "player")!;
  player.components.push({ kind: "vehicle", maxSpeed: 16, acceleration: 14, steerRate: 150 });
  return scene;
}

/** Third-person target range: shoot every drone before time runs out. Hitscan weapon on "fire". */
export function shooterSample(opts: { targets?: number } = {}): SceneDef {
  const n = Math.max(2, Math.min(opts.targets ?? 6, 12));
  const b = new SceneBuilder("SINA SDK Shooter")
    .entity("sun", [0, 20, 0], [{ kind: "light", type: "directional", energy: 1, shadows: true }])
    .entity("range", [0, -0.5, 0], [{ kind: "mesh", shape: "box", size: [60, 1, 60], material: { color: [0.3, 0.32, 0.36], roughness: 0.9 } }, { kind: "staticBody" }])
    .entity("player", [0, 1, 12], [{ kind: "mesh", shape: "capsule", size: [0.8, 1.8, 0.8], material: { color: [0.95, 0.6, 0.15], roughness: 0.4 } }, { kind: "character", speed: 8, jump: 6, inputPrefix: "move" }, { kind: "weapon", action: "fire", damage: 1, range: 40, cooldown: 0.25 }])
    .entity("camera", [0, 6, 20], [{ kind: "camera", follow: "player", offset: [0, 5, 8], fov: 70 }])
    .entity("hud_score", [0, 0, 0], [{ kind: "hudLabel", text: "Targets", bind: "score" }])
    .entity("hud_time", [0, 0, 0], [{ kind: "hudLabel", text: "Time", bind: "timer" }]);
  for (let i = 0; i < n; i++) {
    const x = -20 + (40 * i) / (n - 1);
    const z = -16 + (i % 3) * 7;
    b.entity(`drone_${i}`, [x, 1.6, z], [{ kind: "mesh", shape: "sphere", size: [1.8, 1.8, 1.8], material: { color: [0.9, 0.15, 0.2], metallic: 0.5, roughness: 0.25 } }, { kind: "destructible", hp: 2 }, { kind: "animate", bobAmplitude: 0.3, bobSpeed: 2 }]);
  }
  return b.action("move_left", ["A", "Left"]).action("move_right", ["D", "Right"]).action("move_forward", ["W", "Up"]).action("move_back", ["S", "Down"]).action("jump", ["Space"]).action("fire", ["F", "Enter"]).action("restart", ["R"])
    .rules({ winScore: n, startHealth: 1, timeLimit: 90 }).build();
}

const FA_DIGITS: Record<string, string> = { "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4", "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9" };
const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, "یک": 1, "دو": 2, "سه": 3, "چهار": 4, "پنج": 5, "شش": 6 };

function promptCount(text: string, nouns: string[], fallback: number): number {
  const alt = nouns.join("|");
  const re = new RegExp(`(\\d+|${Object.keys(WORDS).join("|")})\\s*(?:${alt})`, "iu");
  const m = re.exec(text);
  if (m) return Math.min(WORDS[m[1]!.toLowerCase()] ?? Number(m[1]), 20);
  return new RegExp(alt, "iu").test(text) ? fallback : -1;
}

/** Reference maze authored ONLY through the SDK: a seeded perfect maze (recursive backtracker) with gems in dead ends; needs real path-finding to win. */
export function mazeSample(opts: { gems?: number; size?: number; seed?: number } = {}): SceneDef {
  const n = Math.max(3, Math.min(opts.size ?? 6, 10));
  const gems = Math.max(1, Math.min(opts.gems ?? 4, n * n - 1));
  let rng = (opts.seed ?? 7) >>> 0 || 1;
  const rand = () => { rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0; return rng / 4294967296; };
  const CELL = 6;
  const open = new Set<string>();
  const seen = new Set<string>(["0,0"]);
  const stack: [number, number][] = [[0, 0]];
  while (stack.length) {
    const [x, z] = stack[stack.length - 1]!;
    const nb = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([dx, dz]) => [x + dx, z + dz] as const).filter(([a, c]) => a >= 0 && c >= 0 && a < n && c < n && !seen.has(`${a},${c}`));
    if (!nb.length) { stack.pop(); continue; }
    const [a, c] = nb[Math.floor(rand() * nb.length)]!;
    open.add(`${x},${z}|${a},${c}`); open.add(`${a},${c}|${x},${z}`);
    seen.add(`${a},${c}`); stack.push([a, c]);
  }
  const half = (n * CELL) / 2;
  const cc = (i: number) => i * CELL - half + CELL / 2;
  const b = new SceneBuilder("SINA SDK Maze")
    .entity("sun", [0, 30, 0], [{ kind: "light", type: "directional", energy: 1, shadows: true }])
    .entity("floor", [0, -0.5, 0], [{ kind: "mesh", shape: "box", size: [n * CELL + 8, 1, n * CELL + 8], material: { color: [0.25, 0.27, 0.33], roughness: 0.9 } }, { kind: "staticBody" }])
    .entity("player", [cc(0), 1, cc(0)], [{ kind: "mesh", shape: "capsule", size: [0.8, 1.8, 0.8], material: { color: [0.2, 0.5, 0.95], roughness: 0.4 } }, { kind: "character", speed: 7, jump: 0, inputPrefix: "move" }])
    .entity("camera", [cc(0), 14, cc(0) + 6], [{ kind: "camera", follow: "player", offset: [0, 15, 6], fov: 60 }])
    .entity("hud_score", [0, 0, 0], [{ kind: "hudLabel", text: "Gems", bind: "score" }])
    .entity("hud_time", [0, 0, 0], [{ kind: "hudLabel", text: "Time", bind: "timer" }]);
  const wallMat = { color: [0.62, 0.5, 0.42] as Color, roughness: 0.8 };
  for (let i = 0; i <= n; i++) for (let j = 0; j < n; j++) {
    // vertical wall on the boundary between column i-1 and i, row j
    if (i === 0 || i === n || !open.has(`${i - 1},${j}|${i},${j}`))
      b.entity(`wallv_${i}_${j}`, [i * CELL - half, 1.5, cc(j)], [{ kind: "mesh", shape: "box", size: [1, 3, CELL + 1], material: wallMat }, { kind: "staticBody" }]);
    // horizontal wall between row i-1 and i, column j
    if (i === 0 || i === n || !open.has(`${j},${i - 1}|${j},${i}`))
      b.entity(`wallh_${j}_${i}`, [cc(j), 1.5, i * CELL - half], [{ kind: "mesh", shape: "box", size: [CELL + 1, 3, 1], material: wallMat }, { kind: "staticBody" }]);
  }
  // gems in the cells farthest (by index order of a seeded shuffle) from the start
  const cells: [number, number][] = [];
  for (let x = 0; x < n; x++) for (let z = 0; z < n; z++) if (x + z > 0) cells.push([x, z]);
  for (let i = cells.length - 1; i > 0; i--) { const k = Math.floor(rand() * (i + 1)); [cells[i], cells[k]] = [cells[k]!, cells[i]!]; }
  cells.slice(0, gems).forEach(([x, z], i) =>
    b.entity(`gem_${i}`, [cc(x), 1, cc(z)], [{ kind: "mesh", shape: "sphere", size: [0.9, 0.9, 0.9], material: { color: [0.3, 0.95, 1], roughness: 0.15 } }, { kind: "trigger", radius: 0.9, onEnter: "collect" }, { kind: "animate", spin: 90, bobAmplitude: 0.2, bobSpeed: 3 }]));
  return b.action("move_left", ["A", "Left"]).action("move_right", ["D", "Right"]).action("move_forward", ["W", "Up"]).action("move_back", ["S", "Down"]).action("restart", ["R"])
    .rules({ winScore: gems, startHealth: 1, timeLimit: 150 }).build();
}

export interface PromptPlan { scene: SceneDef; intent: { orbs: number; enemies: number; language: "en" | "fa"; genre: "arena" | "platformer" | "runner" | "rally" | "shooter" | "maze" }; }

/**
 * Deterministic offline planner (English + Persian): prompt -> SceneDef through the SDK only.
 * A future LLM planner must emit the same SceneDef so validation stays the gate.
 */
export function planSceneFromPrompt(prompt: string): PromptPlan {
  const text = prompt.trim().replace(/[۰-۹]/g, (d) => FA_DIGITS[d]!);
  if (!text) throw new Error("prompt must not be empty");
  const language = /[\u0600-\u06FF]/.test(text) ? "fa" : "en";
  const orbs = promptCount(text, ["orbs?", "coins?", "gems?", "collectibles?", "سکه", "گوی", "جواهر"], 8);
  const enemies = promptCount(text, ["enem(?:y|ies)", "monsters?", "دشمن", "هیولا"], 3);
  const o = orbs < 0 ? 8 : orbs;
  const e = enemies < 0 ? 3 : enemies;
  const targets = promptCount(text, ["targets?", "drones?", "هدف", "پهپاد"], 6);
  const genre: "arena" | "platformer" | "runner" | "rally" | "shooter" | "maze" =
    /maze|labyrinth|هزارتو|پیچ‌?در‌?پیچ/iu.test(text) ? "maze"
    : /shoot(?:er|ing)?|gun|target practice|تیراندازی|شلیک|تفنگ/iu.test(text) ? "shooter"
    : /rac(?:e|ing)|rally|checkpoint|car\b|مسابقه|رالی|ماشین/iu.test(text) ? "rally"
    :     /platform|jump(?:ing)?\s+game|پلتفرم|پرش/iu.test(text) ? "platformer"
    : /runner|endless|lane|running|دو(?:یدن|نده)|مسیر/iu.test(text) ? "runner" : "arena";
  const scene = genre === "maze" ? mazeSample(orbs < 0 ? {} : { gems: orbs })
    : genre === "shooter" ? shooterSample(targets < 0 ? {} : { targets })
    : genre === "platformer" ? platformerSample(orbs < 0 ? {} : { platforms: orbs + 1 })
    : genre === "runner" ? runnerSample(orbs < 0 ? {} : { coins: orbs })
    : genre === "rally" ? rallySample(orbs < 0 ? {} : { gates: orbs })
    : arenaSample({ orbs: o, enemies: e });
  scene.name = text.slice(0, 48);
  return { scene, intent: { orbs: o, enemies: genre === "arena" ? e : 0, language, genre } };
}

// ---- LLM planner hook -------------------------------------------------------
export type SceneLlm = (request: { system: string; prompt: string; toolSchema: ReturnType<typeof generateToolSchema> }) => Promise<string>;
export interface LlmPlanResult { scene: SceneDef; source: "llm" | "heuristic"; diagnostics: Diagnostic[]; fallbackReason?: string }

function extractJsonObject(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const body = fenced ? fenced[1]! : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON object in LLM output");
  return JSON.parse(body.slice(start, end + 1));
}

/** Parses and structurally checks an LLM-emitted SceneDef; throws on malformed shape. */
export function parseSceneDef(text: string): SceneDef {
  const raw = extractJsonObject(text) as Partial<SceneDef> | null;
  if (!raw || typeof raw !== "object") throw new Error("LLM output is not an object");
  if (typeof raw.name !== "string" || !raw.name) throw new Error("scene.name missing");
  if (!Array.isArray(raw.entities) || raw.entities.length === 0) throw new Error("scene.entities missing");
  const ids = new Set<string>();
  for (const e of raw.entities) {
    if (!e || typeof e.id !== "string" || !e.id) throw new Error("entity without id");
    if (ids.has(e.id)) throw new Error(`duplicate entity id ${e.id}`);
    ids.add(e.id);
    if (!Array.isArray(e.position) || e.position.length !== 3 || e.position.some((n) => typeof n !== "number" || !Number.isFinite(n))) throw new Error(`entity ${e.id}: bad position`);
    if (!Array.isArray(e.components)) throw new Error(`entity ${e.id}: components missing`);
    for (const c of e.components) { try { capabilityOf(c as Component); } catch { throw new Error(`entity ${e.id}: unknown component`); } }
  }
  return { name: raw.name, entities: raw.entities as EntityDef[], actions: Array.isArray(raw.actions) ? raw.actions : [], rules: raw.rules && typeof raw.rules === "object" ? raw.rules : {} };
}

/**
 * Asks an LLM for a SceneDef; if it fails, is malformed, or the scene has
 * capability errors on the target backend, falls back to the heuristic planner
 * and says why (never silently).
 */
export async function planSceneWithLlm(prompt: string, llm: SceneLlm, backend: BackendManifest["backend"] = "godot"): Promise<LlmPlanResult> {
  const fallback = (reason: string): LlmPlanResult => {
    const scene = planSceneFromPrompt(prompt).scene;
    return { scene, source: "heuristic", diagnostics: validateScene(scene, backend), fallbackReason: reason };
  };
  if (!prompt.trim()) throw new Error("prompt must not be empty");
  let scene: SceneDef;
  try {
    const out = await llm({ system: "Return ONE JSON SceneDef {name,entities,actions,rules}. Use only supported components.", prompt, toolSchema: generateToolSchema() });
    scene = parseSceneDef(out);
  } catch (err) {
    return fallback(`llm: ${(err as Error).message}`);
  }
  const diagnostics = validateScene(scene, backend);
  if (diagnostics.some((d) => d.severity === "error")) return fallback(`llm scene rejected: ${diagnostics.filter((d) => d.severity === "error").map((d) => d.message).join("; ")}`);
  return { scene, source: "llm", diagnostics };
}

/** Adds procedural sound effects for collect/hit/win/lose (Godot backend only for now). */
export function withSfx(s: SceneDef): SceneDef {
  const events = ["collect", "hit", "win", "lose"] as const;
  return { ...s, entities: [...s.entities, ...events.map((event) => ({ id: `sfx_${event}`, position: [0, 0, 0] as const, components: [{ kind: "sfx" as const, event }] }))] };
}
