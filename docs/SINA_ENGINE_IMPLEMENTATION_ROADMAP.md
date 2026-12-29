# SINA 3D Engine — Implementation Roadmap

## Completed foundations

- [x] Engine-neutral contracts and TypeScript workspace structure.
- [x] In-memory project/scene/entity adapter and public composition API.
- [x] Shared `@sina/engine` scene model, builder, capability manifests, validation, and agent tool-schema generation.
- [x] Godot 4.8 project generation and headless execution path (minimum supported version 4.7).
- [x] Unity 6 LTS C# and Unreal 5.x C++ generation from the shared SDK scene model.
- [x] SQLite task-state persistence, fenced leases, transactional outbox, and recovery primitives.
- [x] Unified root package entry point for contracts, authoring, SDK, and backend APIs.

## Current verification boundary

- Godot runtime/autotest and screenshot checks depend on a local Godot binary and `xvfb-run`; skipped checks are not engine verification.
- Unity and Unreal outputs are generated but are not compiled or run by SINA. Editor-level verification remains outstanding.
- Engine capability parity is partial. Keep the capability manifests honest and reject unsupported requirements.

## Next engineering priorities

- [ ] Add repeatable Unity and Unreal editor/CI compile validation where licensed toolchains are available.
- [ ] Expand backend tests for behavioral parity, not just generated source shape.
- [ ] Improve portable asset references and license/provenance handling across all targets.
- [ ] Continue security hardening before exposing execution through a remote MCP or application service.
- [ ] Finalize the repository license and document compatibility boundaries for engine-specific generated output.

## Engineering gates

- Keep core contracts and `SceneDef` engine-neutral.
- Treat backend capability manifests as the contract; never silently drop unsupported features.
- Make runtime verification requirements explicit for every backend and report unverified code generation honestly.
- Preserve source, license, and provenance metadata for assets and generated artifacts.
- Do not claim a phase complete based on documentation or generated-file tests alone.
