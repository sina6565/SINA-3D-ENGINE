# SINA 3D Engine

An independent, extensible 3D creation and runtime platform designed to connect SINA AI STUDIO to real game engines through a secure adapter and MCP control plane.

> **Status:** Phase 1 in-memory engine skeleton. It is not a production-ready game runtime.

## Product direction

- Hybrid architecture: SINA-owned TypeScript control plane + native engine runtimes.
- Godot 4 is the first runtime. Unity and Unreal remain future adapter targets.
- MCP, REST and WebSocket integration for agent and application control.
- Real engine execution, project persistence, scene/entity/asset operations, screenshots, build/export and structured diagnostics.
- Extensible across 3D genres; the first vertical slice is intentionally narrow.
- Open formats where practical: glTF/GLB for 3D assets and JSON for portable project metadata.
- Target license: MIT, subject to the repository's initial license review.

## Planned V1 vertical slice

A future milestone aims for a Persian-language prompt to produce a runnable Godot 4 third-person prototype. This is a product goal, not a current capability.

Later scope:
- V1.1: enemies/AI and quests/collectibles.
- V2: model/asset generation and deeper AI-assisted editing.
- V3: multiplayer.

## Current repository map

- `packages/contracts/`: engine-neutral types and adapter interfaces.
- `packages/kernel/`: foundational ID, Result, serialization and sequence helpers.
- `packages/orchestrator/`: operation validation, dispatch and in-process idempotency.
- `packages/adapters/memory/`: in-memory project, scene and entity implementation.
- `src/`: public composition layer.
- `tests/`, `examples/`: automated tests and runnable workflow.

## Non-goals for the first slice

- Replacing Godot's renderer or editor.
- Implementing every game genre at once.
- Multiplayer or Unreal/Unity runtime support in V1.
- Executing arbitrary untrusted shell commands.

## Future security requirements

External requests, engine processes, project paths, network access, audit records, and secret handling will need the controls described in the architecture design before those systems are implemented. The current local library is not a secured remote service.

The expanded architecture and contracts are on the separate `docs/architecture-contract-foundation` branch; those design documents are not files in this Phase 1 branch.

## License

MIT is the intended project license. A LICENSE file will be added after the license decision is finalized.

## Phase 1 implementation

The repository now also includes a runnable TypeScript engine foundation. This implementation extends the existing architecture notes; it does not implement the planned production runtime.

### Setup and example

Requires Node.js 22 or newer and npm.

```sh
pnpm install
pnpm test
pnpm example
```

`examples/basic-workflow.ts` demonstrates creating a project and scene, adding and updating an entity, saving and reloading a project snapshot, inspecting a scene, and validating the project through the Orchestrator.

### Public API

Initialize with `createEngine()` from `src/index.ts`. The returned engine exposes `createProject`, `createScene`, `addEntity`, `updateEntity`, `getEntity`, `saveProject`, `loadProject`, `inspectScene`, `runProject`, and `orchestrator.execute`. Each operation takes an idempotency key and returns an execution ID, state, trace, and explicit `Result`.

Projects include settings, renderer and target platform. Scenes include settings and environment. Entities include a 3D transform, component data, and initial JSON properties. Projects, scenes and entities support create, retrieve/inspect, update and delete operations (deleting a project or scene removes its children). Project snapshots contain scene/entity data and relationships, and can be JSON-serialized by an application and loaded into a fresh engine instance.

### Implemented packages and limitations

- `packages/contracts`: domain types, operation interfaces and explicit result/error types.
- `packages/kernel`: ID generation, result helpers, cloning and stable request serialization.
- `packages/orchestrator`: request validation, adapter dispatch, lifecycle traces and idempotency.
- `packages/adapters/memory`: in-memory project, scene and entity storage, snapshot save/load, inspection and project validation.
- `src/index.ts`: public engine initialization and API; adapters remain behind the Orchestrator.

The memory adapter is actual in-memory storage, not a rendering engine. `runProject` validates the project graph and returns a structured result with `backend: "in-memory"` and `rendered: false`. Snapshots are portable JSON data; no filesystem/database persistence is supplied. Idempotency results are retained only for the life of the Orchestrator and are not crash-durable, so exactly-once execution across restarts is not claimed. The memory adapter reports `supports.persistentIdempotency: false`. The SQLite-backed `SqliteTaskStateStore` now persists task payloads, status, attempts, lease owner/expiry, and monotonically increasing fencing tokens. It supports atomic claim, renew, release, and completion operations. It is not yet integrated with the Orchestrator's in-process idempotency cache, so the memory adapter still reports `supports.persistentIdempotency: false`. There is no outbox, transactional acknowledgement, pending-ack recovery, or Orchestrator `recover()` yet. `bumpOperationSequence` remains a separate process-local helper; it is not the durable task-store fencing counter.

Godot 4 rendering/runtime integration, MCP, agent/model providers, REST/WebSocket services, durable persistence, assets, screenshots, and build/export remain planned and are not implemented. **This is Phase 1. Godot integration does not exist yet.**

The SQLite task-state implementation is in `packages/orchestrator/src/task-state-store.ts` and is exported from `@sina/orchestrator` as `SqliteTaskStateStore`. It uses Node's built-in `node:sqlite`; no external database service is required. Its four tests cover database reopen persistence, lease renewal/release/completion, expired-lease fencing, active duplicate claims, and invalid lease bounds. This does not yet provide an outbox or end-to-end crash recovery.

See [SCOPE.md](SCOPE.md) for the exact tested capabilities, limitations, and Phase 2 sequence.

### Verification

The Phase 1 engine baseline was local commit `ce44849234e14acdd532faf7a9f5542a5ac57088`; this stabilization implementation and `SCOPE.md` were committed as `06d42b7` on `feat/phase-1-working-engine`. At the baseline, `pnpm` was unavailable, so the five requested CONTRACT pnpm commands were not executed; this branch also does not contain the separate `test:arch` or `@sina/architecture-test` scripts/packages.

Current verification was run with Node `v26.13.0`, npm `11.20.0`, and pnpm `12.29.0`:

| Command | Exit | Actual output |
| --- | ---: | --- |
| `node --version` | 0 | `v26.13.0` |
| `npm --version` | 0 | `11.20.0` |
| `pnpm --version` | 0 | `12.29.0` |
| `pnpm install` | 0 | `Already up to date`; `Done in 3ms using pnpm v12.29.0` |
| `pnpm build` | 0 | `$ tsc -b` |
| `pnpm test` | 0 | 18 tests; 18 passed, 0 failed, 0 skipped |
| `pnpm example` | 0 | Printed a project ID, inspected the `Main` scene and `Player` entity, and returned `backend: "in-memory"`, `rendered: false`, `validated: true` |
### Latest CI verification — Phase 2 task-state milestone

GitHub Actions CI run #18 verified commit `bb77b1958bfa9327a0144738fed6764ef9fcc902` on Node `v22.23.5` / npm `10.9.9`:

| Command | Result |
| --- | --- |
| `npm install` | Passed; 0 vulnerabilities reported |
| `npm run typecheck` | Passed (`tsc -b`) |
| `npm test` | 23 passed, 0 failed, 0 skipped |
| `npm run example` | Passed; runtime explicitly reported `backend: "in-memory"`, `rendered: false`, `validated: true` |

The CI workflow runs these checks on pushes to feature branches and pull requests to `main`.
