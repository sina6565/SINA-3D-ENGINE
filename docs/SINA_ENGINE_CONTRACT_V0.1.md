# SINA Engine Adapter Contract v0.1

**Status:** Draft contract for implementation and review.  
**Rule:** Engine-specific details stay behind adapters; public operations return typed results.

## 1. Core invariants

1. **Stateless addressing:** no hidden “active project”. Every operation carries the relevant project/scene/entity/run/build ID.
2. **Async lifecycle:** long-running work is asynchronous and cancellable.
3. **Timeouts:** apply internal defaults from call options: read 10s, write 30s, runtime 180s, build 600s unless a bounded override is allowed.
4. **Idempotency:** writes accept a caller-supplied idempotency key. The same key and canonical request replay the original result for up to 24 hours; key reuse with a different request is a conflict.
5. **Tracing:** propagate trace IDs through adapter calls, logs and errors. Generate UUIDv7 at the trusted boundary if absent.
6. **Error separation:** operational SINA errors are distinct from engine-originated diagnostics. Engine diagnostics are retrieved through the run/project error query.
7. **Shutdown:** stop all owned active runs, reap child processes and remove owned sandboxes even if callers forgot to stop a run.
8. **Capability negotiation:** clients query adapter capabilities; unsupported operations fail explicitly rather than silently degrading.

## 2. Result and error model

Use a discriminated `Result<T>` union for expected failures. Do not throw for ordinary adapter failures. Unexpected exceptions are caught at the boundary and converted to sanitized SINA errors.

- `SinaError`: transport, validation, authorization, timeout, cancellation, persistence and adapter-level failures.
- `EngineError`: diagnostics emitted by the game engine, with severity, category, project/run context and stable fingerprint where available.

Do not expose stack traces, raw causes, internal paths, process environment or secrets to MCP clients. Preserve safe diagnostic context in restricted logs.

## 3. Lifecycle surface

The adapter contract covers:
- initialize / getCapabilities / shutdown
- create / open / save / close project
- create / load scene
- add / update / remove entity
- load / unload asset
- run / stop game
- capture screenshot
- query engine errors and run logs
- build and query build status

All operations must validate ownership: a scene, entity, asset, run or build must belong to the addressed project.

## 4. Type and boundary validation

Validate all untrusted inputs at the MCP/API boundary and again where the adapter crosses a process boundary.

- IDs: validate format and namespace/ownership; branded TypeScript types are not runtime validation.
- Numeric transforms: finite values only; quaternion must be non-zero and normalized; reject invalid scale.
- Entity graph: reject parent cycles and invalid references; define recursive deletion behavior.
- Script paths and asset paths: canonicalize and confine to project root.
- Metadata and payloads: enforce size/depth limits.
- Asset references: allowlist library providers; block arbitrary local paths and SSRF.
- Runtime environment: allowlist variables; never pass arbitrary caller environment through.
- Screenshot: cap dimensions, bytes and frame count.
- Replay: version schema and persist seed/input format.
- Build artifact: validate target, path, size and cryptographic hash.

## 5. Idempotency and cancellation

The MCP client supplies idempotency keys for every write tool. The MCP layer must not invent a replacement key. A request disconnect maps to AbortSignal. Cancellation must reach subprocesses and child processes; after cancellation, the operation returns a stable cancelled result and cleans up partial resources.

## 6. Persistence

Persist project metadata and snapshots atomically. Writes should support snapshot-before-mutation when configured. Recovery must detect incomplete operations and reconcile process state with persisted run state. Idempotency records are durable for at least 24 hours.

## 7. Adapter metadata

Adapter metadata uses the shared EngineName union, semantic engine/adapter versions and sanitized capability information. Never return private workspace paths.

## 8. Test adapters

- **InMemoryAdapter:** same contract, no Godot dependency; deterministic fake runtime and JSON-backed state for fast contract tests.
- **GodotAdapter:** real Godot 4 integration. It must pass the same structural contract tests; engine-specific diagnostic detail may differ.

## 9. Known review items

This document is a baseline, not proof that all requirements are implemented. Before release, verify the complete original TypeScript source, strict TypeScript settings, no implicit `any`, import graph, persistence guarantees, process cleanup and idempotency storage.
