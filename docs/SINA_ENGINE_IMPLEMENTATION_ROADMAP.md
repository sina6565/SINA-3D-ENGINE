# SINA 3D Engine — Implementation Roadmap

## Phase 0 — Contract and foundation
- [x] Confirm hybrid, engine-neutral architecture.
- [x] Select Godot 4 as first runtime.
- [x] Define adapter lifecycle and domain surface.
- [ ] Review/reconcile all TypeScript contract source.
- [ ] Establish strict TypeScript project configuration and CI.
- [ ] Implement ID parsing, Result/error utilities and shared schemas.

## Phase 1 — In-memory core
- [ ] InMemoryAdapter with JSON-backed project/scene/entity/asset state.
- [ ] Durable idempotency store (24-hour replay window).
- [ ] Snapshot and recovery behavior.
- [ ] Shared adapter contract tests.
- [ ] Structured append-only audit log.

## Phase 2 — Godot 4 runtime
- [ ] GodotAdapter process lifecycle and health checks.
- [ ] Confined project generation and save/reopen.
- [ ] Scene/entity/asset translation.
- [ ] Run/stop with process-tree cleanup.
- [ ] Screenshot capture and diagnostics.
- [ ] Build/export and artifact validation.

## Phase 3 — Secure MCP/API
- [ ] Strict schemas and project-scoped capability tokens.
- [ ] Tools for project, scene, object, asset, runtime, screenshot, diagnostics and build.
- [ ] Mandatory client idempotency keys on writes.
- [ ] Trace propagation, cancellation and audit events.
- [ ] REST and WebSocket gateway where required by SINA AI STUDIO.

## Phase 4 — V1 playable vertical slice
- [ ] Persian prompt to third-person prototype.
- [ ] Character controller and follow camera.
- [ ] Physics/collision and approved assets.
- [ ] Real run, screenshot, save/reopen.
- [ ] End-to-end acceptance and evidence capture.

## Phase 5 — Expansion
- V1.1: enemies, basic AI, quests and collectibles.
- V2: AI-assisted model/asset generation and advanced editing.
- V3: multiplayer foundations.
- Future adapters: Unity and Unreal after the contract is stable.

## Engineering gates

- No engine-specific types in the core contract.
- No arbitrary shell execution or unrestricted network egress.
- Every write has idempotency and audit coverage.
- Every long operation supports cancellation and bounded timeout.
- Every capability is explicitly negotiated.
- Do not mark a phase complete based on documentation alone.
