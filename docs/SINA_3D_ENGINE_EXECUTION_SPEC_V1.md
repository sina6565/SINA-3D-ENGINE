# SINA 3D Engine — Execution Specification V1

**Status:** Draft baseline consolidated from design decisions.  
**Initial runtime:** Godot 4.  
**Control plane:** TypeScript.  
**Integration:** MCP + REST + WebSocket.

## 1. Purpose

SINA 3D Engine is an independent, engine-neutral control and orchestration layer that turns structured user intent into real 3D projects and runnable experiences. It does not replace a game engine renderer. It coordinates native engines through adapters, enforces policy, records provenance, and returns verifiable artifacts.

## 2. Architecture

1. **SINA Core / Control Plane (TypeScript):** request validation, project identity, orchestration, capability negotiation, job lifecycle, audit and policy.
2. **Adapter Layer:** a stable contract that isolates engine-specific behavior. No Godot types may leak into the generic interface.
3. **Native Runtime:** Godot 4 first. Unity and Unreal are future adapters, not V1 dependencies.
4. **MCP Server:** agent-facing tools; every tool validates input, authorizes scope, applies idempotency, propagates cancellation and records audit events.
5. **Sandbox:** one confined workspace/process boundary per project or run, with resource and time budgets.
6. **Persistence:** project metadata, scene snapshots, asset references, run/build records and audit trail.

## 3. V1 vertical slice

Input: a Persian-language natural-language request for a simple third-person game.

Expected output:
- A Godot project with a controllable third-person character.
- Follow camera.
- Ground and collision/physics.
- Reusable, license-reviewed assets.
- A real engine process that can start and stop.
- Screenshot captured from the running project.
- Save, close and reopen behavior.
- Structured logs and engine errors retrievable by run/project ID.

Acceptance is based on an actual runnable Godot project and captured evidence, not a mock rendering.

## 4. Scope staging

| Stage | Scope |
|---|---|
| V1 | Project/scene/entity/asset contract, Godot runtime, run/stop, screenshot, save/reopen, basic third-person slice |
| V1.1 | Enemies, basic AI, quests and collectibles |
| V2 | AI-assisted asset/model generation and richer editing |
| V3 | Multiplayer foundations and networking |

All 3D genres are a long-term supported design goal. V1 must not claim that all genres are implemented.

## 5. Project and asset interchange

- Prefer glTF/GLB for interoperable 3D assets.
- Use versioned JSON for project metadata, scene snapshots, replay input and tool payloads.
- Record asset origin, license, source, content hash and import metadata.
- Never treat a filename or user-supplied URL as proof of a safe asset.

## 6. SINA AI STUDIO integration

SINA AI STUDIO calls the engine through a versioned API/MCP boundary. The engine remains independently usable. Integration must not make the engine dependent on private application internals. Authentication, project-scoped capabilities, quotas and trace context are explicit.

## 7. Reproducibility and provenance

Persist:
- Prompt and normalized request.
- Prompt/template version and content hash.
- Model/provider identifier and version when used.
- Random seed and replay inputs.
- Asset hashes and license/provenance records.
- Engine, adapter, dependency and tool versions.
- Scene graph snapshot and mutation log.
- Relevant decisions, warnings and audit events.

A seed alone does not guarantee deterministic output. Engine version, assets, dependencies, physics behavior and external services also affect reproducibility.

## 8. Operational requirements

- Explicit project/run/build identifiers; no implicit active-project state.
- Async operations with cancellation and bounded timeouts.
- Idempotent writes.
- Structured, sanitized errors and logs.
- Shutdown stops active processes and removes owned sandboxes.
- No untrusted shell execution.
- Capability negotiation before using optional features.

## 9. Out of scope for V1

Custom renderer, universal genre templates, multiplayer, automatic unrestricted code execution, and production-grade Unity/Unreal adapters.
