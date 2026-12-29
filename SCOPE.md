# SINA 3D Engine — Current Scope

## Implemented

- TypeScript/npm-workspaces monorepo with engine-neutral contracts, shared SDK, authoring package, adapters, and a unified root entry point.
- Create, retrieve, update, and delete projects, scenes, and entities through typed operations; scenes and entities are scoped by explicit project/scene IDs.
- Save portable JSON project snapshots and load them into a fresh in-memory engine, validating the project/scene/entity graph before loading.
- Dispatch operations through the Orchestrator with execution IDs, operation states, traces, request validation, and process-local idempotency.
- SQLite task-state persistence with leases and monotonically increasing fencing tokens; transactional outbox enqueue, ordered delivery, idempotent acknowledgements, and expired-lease recovery.
- The in-memory adapter explicitly reports non-rendering behavior and lack of persistent idempotency. SQLite task/outbox primitives do not claim end-to-end Orchestrator recovery.
- One `SceneDef` format and `SceneBuilder` for all three target engines.
- Capability manifests for Godot, Unity, and Unreal with `native`, `emulated`, and `unsupported` status. Validation reports structural issues and rejects unsupported capabilities instead of silently discarding them.
- Agent tool schemas generated from the SDK operation table, plus deterministic English/Persian prompt planning and an optional validated LLM planning path.
- Godot 4.8 project generation (minimum supported version 4.7), real headless execution, and SDK gameplay autotests when Godot is installed.
- Unity 6 LTS C# and Unreal 5.x C++ project code generation from the same SDK scene model.
- Reference samples include arena, platformer, runner, rally, shooter, and maze; the SDK also provides bilingual prompt planning, validated LLM output with fallback, and optional SFX composition.
- Legacy snapshot export adapters remain alongside SDK code generation; their `runProject` methods do not pretend to execute Unity or Unreal.
- Cross-backend validation and root-entrypoint tests that generate all three outputs from one scene.

## Limitations

- Unity and Unreal are code-generation targets only: SINA does not compile or run generated projects in their editors. Generated source tests do not prove runtime parity.
- Godot runtime/autotest and screenshot checks require a local Godot binary and, for screenshots, `xvfb-run`. Skipped checks are not evidence of a real-engine pass.
- Capability parity is incomplete. Some features are emulated differently per backend and others, including skeletal animation, are explicitly unsupported.
- This repository does not provide a production MCP/API service or a complete asset-ingestion and provenance pipeline.
- No finalized repository `LICENSE` file is present. Review licenses for SINA, engine products, dependencies, assets, and generated-project use separately.

## Verification

Run `npm ci` and `npm test`. Unity and Unreal editor verification must be performed separately in their respective installed editors.
