# SINA 3D Engine

SINA is an engine-neutral TypeScript authoring and orchestration layer for creating game scenes and targeting Godot, Unity, or Unreal. A shared `SceneDef` and capability manifest keep agent-authored projects on one SINA API instead of exposing three unrelated engine APIs.

## Monorepo packages

- `packages/contracts`: engine-neutral project, scene, entity, adapter, and result contracts.
- `packages/kernel` and `packages/orchestrator`: validation, execution, idempotency, SQLite task state, and outbox/recovery primitives.
- `packages/sdk` (`@sina/engine`): shared scene/component model, builder, backend capability manifests, validation, generated agent tool schemas, prompt planning, and sample games.
- `packages/adapters/godot`: Godot project generation, headless execution, and SDK runtime/autotest.
- `packages/adapters/engine-export`: Unity C# and Unreal C++ project code generation, plus the export-only project adapters.
- `packages/authoring`: prompt-to-game authoring over the engine-neutral adapter contract.
- `src/index.ts`: unified package entry point re-exporting the contracts, SDK, authoring APIs, and all three backend APIs.

## Backend maturity

| Backend | Current support | Verification boundary |
| --- | --- | --- |
| Godot 4.8 (minimum 4.7) | Generates a runnable Godot project; SDK scenes can run headlessly and be autotested. | Real-engine checks require a Godot binary; rendered screenshots also require `xvfb-run`. |
| Unity 6 LTS | Generates C# scripts and project files from the same SDK scene. | SINA does not compile or run the generated project in Unity. |
| Unreal 5.x | Generates a C++ module and project files from the same SDK scene. | SINA does not compile or run the generated project in Unreal. |

Backend support is intentionally not assumed to be identical. `validateScene` reports emulated features and rejects unsupported capabilities before code generation. The capability manifests are the source of truth; Unity and Unreal code generation is not equivalent to editor-verified runtime support.

The adapters and code generators in this repository are SINA implementations of its own scene contract; they do not embed or copy Godot, Unity, or Unreal source code. Each engine/editor remains separately installed and governed by its own license.

## Unified API

From the workspace root, agents and applications can import the shared scene authoring and target generation APIs through the package entry point:

```ts
import {
  SceneBuilder,
  validateScene,
  writeSdkGodotProject,
  generateUnityProject,
  generateUnrealProject,
} from "sina-3d-engine";

const scene = new SceneBuilder("Example")
  .entity("player", [0, 1, 0], [
    { kind: "mesh", shape: "capsule", size: [1, 2, 1], material: { color: [0.2, 0.5, 0.9] } },
    { kind: "character", speed: 6, inputPrefix: "move" },
  ])
  .build();

for (const backend of ["godot", "unity", "unreal"] as const) {
  const errors = validateScene(scene, backend).filter((d) => d.severity === "error");
  if (errors.length) throw new Error(`${backend}: ${errors.map((d) => d.message).join("; ")}`);
}

const unityFiles = generateUnityProject(scene).files;
const unrealFiles = generateUnrealProject(scene).files;
await writeSdkGodotProject(scene, "./out/godot");
```

Generated Unity/Unreal files are returned as relative-path-to-text maps; Godot project generation writes its project files to the requested directory. Engine validation diagnostics should be retained and surfaced to the agent rather than ignored.

## Build and tests

Requires Node.js 22 or newer.

```sh
npm ci
npm test
npm run example
```

Godot integration tests run when a supported Godot binary is available (`SINA_GODOT_BIN` or `godot`/`godot4` on `PATH`). Screenshot tests additionally need `xvfb-run`. Unity and Unreal editor verification must be performed separately in their installed editors.

## License and provenance

The repository does not currently contain a finalized `LICENSE` file. Do not assume a repository-wide license or that the three upstream engine products share a license. SINA-generated code is maintained in this repository; generated projects and any third-party assets or dependencies still need their own applicable license/provenance review. Research boundaries and previously reviewed references are recorded under `docs/research/`.
