# SINA 3D Engine — Current Scope

## A. What this codebase can do today

- Create, retrieve, update, and delete in-memory projects, including settings, renderer, and target platform. Covered by `supports project, scene, and entity update and delete operations` and the example.
- Create multiple scenes per project with settings and environment; inspect scenes and their entities. Covered by `creates, saves, reloads, inspects, and validates a complete project` and the example.
- Add, retrieve, update, and remove entities scoped to their project and scene, including transforms, components, and JSON properties. Covered by `supports project, scene, and entity update and delete operations`, `rejects invalid project, scene, entity references and key reuse`, and the example.
- Save a project as a JSON-compatible snapshot and load it into a fresh in-memory engine; reject corrupt project/scene/entity relationships without partial loading. Covered by `creates, saves, reloads, inspects, and validates a complete project` and `rejects malformed project data without partially loading it`.
- Dispatch validated engine operations through the Orchestrator, returning execution IDs, operation states, and traces. Covered by `creates, saves, reloads, inspects, and validates a complete project` and the example.
- Cache idempotency results within the current Orchestrator process. Retrying the same key and request returns the prior result; a different request with the same key conflicts. Covered by `creates, saves, reloads, inspects, and validates a complete project` and `rejects invalid project, scene, entity references and key reuse`.
- Validate the project graph and return an explicitly non-rendering in-memory runtime result. Covered by `creates, saves, reloads, inspects, and validates a complete project` and the example.
- Report `supports.persistentIdempotency: false` from the memory adapter. Covered by `memory adapter reports that idempotency is not persistent`.
- Canonicalize supported JSON values and reject NaN, Infinity, invalid Date, sparse arrays, getters, symbol keys, circular references, and an own `__proto__` key. Covered by the eight tests named `canonicalJSON ...` in `tests/kernel.test.ts`.
- Replay a Result using shallow-copy semantics, preserving result payload/error references and prior metadata while marking replay metadata. Covered by the three tests named `replayResult ...` in `tests/kernel.test.ts`.
- Advance process-local operation sequences and reject stale fencing tokens. Covered by the two tests named `bumpOperationSequence ...` in `tests/kernel.test.ts`.

The runnable end-to-end example is `examples/basic-workflow.ts`; run it with `pnpm example`.

## B. What this codebase cannot do today

- Render 3D, simulate game physics, or produce playable game output.
- Integrate with Godot, Unity, or Unreal. **Godot integration does not exist yet.**
- Provide an MCP server, remote API, AI agent, or model-provider integration.
- Persist project snapshots to disk or a database; snapshots are returned as data for callers to store.
- Persist idempotency records across process restarts. The memory adapter explicitly reports this as unsupported.
- Recover incomplete operations after a crash. There is no `recover()` implementation.
- Provide task claiming, fencing infrastructure for workers, an outbox, or pending-ack recovery. The sequence utility is a local counter, not a task-state or crash-safety subsystem.
- Provide durable operation-sequence state; its map is process-local and resets on restart.
- Claim exactly-once execution, production readiness, or the complete architecture contract.
- Run the separate historical `test:arch` / `@sina/architecture-test` verification: these scripts/packages are not in this workspace. The earlier attempts also could not invoke pnpm because it was not installed at that time. The current workspace verification commands are `pnpm build`, `pnpm test`, and `pnpm example`.

## C. Phase 2 plan

Phase 2 will develop the kernel utilities and fencing semantics into a durable task-state system: implement and verify `canonicalJSON`, `replayResult`, and `bumpOperationSequence`; add a `TaskStateStore` with claim/renew/release and fencing; add an outbox and crash-safe acknowledgement; and implement restart recovery. Then harden the InMemoryAdapter against the shared contract. Godot adapter design and integration come much later, after these foundations work. No Godot, MCP, or Phase 2 task-state infrastructure is part of the current implementation.
