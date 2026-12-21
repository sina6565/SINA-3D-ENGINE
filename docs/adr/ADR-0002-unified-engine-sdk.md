# ADR-0002: Unified engine SDK (`@sina/engine`)

Status: accepted (2026-12-20). Owner: SINA engineering.

## Context
SINA must be a comprehensive, independent engine. The AI agent should treat Godot, Unity and Unreal libraries as its own native library instead of learning three APIs.

## Decision
1. `packages/sdk` (`@sina/engine`) defines one typed, engine-independent API: scene / entity / component, transform, mesh / material / light, physics, input actions, camera, UI/HUD, audio, game rules.
2. Every backend publishes a **capability manifest**: each capability is `native`, `emulated` or `unsupported`. Validating a scene against a backend returns honest diagnostics; an unsupported capability is rejected, never silently dropped.
3. The agent tool schema (`sina.*` tools, JSON Schema) is **generated** from the SDK's operation table, so SDK and agent surface cannot drift.
4. Backends: `godot` (real headless run, target 4.8, min 4.7), `unity` (C# project codegen), `unreal` (C++ codegen). A standalone SINA runtime is a later backend implementing the same contract.
5. The scene is plain serializable data (`SceneDef`); backends are pure functions from `SceneDef` to project files, plus optional runners.
6. The first 3D sample must be authored only through this SDK.

## Consequences
- Adding a capability = add it to the `CAPABILITIES` table, all three manifests, and (auto) the tool schema; tests enforce completeness.
- Emulated features must document the emulation in the manifest `note`.

## Implementation status (2026-12-22)
- All three backends implemented; Godot 4.8 is run for real (headless self-test + screenshots). Unity (C#) and Unreal (C++) output is generated but **not yet compiled in their editors**; this remains the main verification gap.
- `physics.vehicle` is `emulated` on all backends (arcade heading model) and requires a `character` on the same entity.
- Open: editor compile verification, more genres, standalone SINA runtime backend.
