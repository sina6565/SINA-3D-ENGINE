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
- Persist task payloads, task status, attempts, lease ownership, lease expiry, and fencing tokens in SQLite. Reopen the database without losing task/lease state. Covered by `SQLite task state persists payload, lease, and completion across reopen`.
- Claim pending or expired tasks with monotonically increasing persisted fencing tokens; prevent a second active claim, reject stale/expired worker leases, renew/release leases, and complete tasks. Covered by the four tests in `tests/task-state-store.test.ts`.

- Complete a task and enqueue its outbox messages in one SQLite transaction; reject stale leases and duplicate message IDs with no partial writes; deliver with fenced leases in per-task order; acknowledge idempotently; recover expired task and delivery leases after a simulated crash. Covered by the six tests in `tests/outbox.test.ts`.

The runnable end-to-end example is `examples/basic-workflow.ts`; run it with `npm run example`.

## B. What this codebase cannot do today

- Render 3D, simulate game physics, or produce playable game output.
- Integrate with Godot, Unity, or Unreal. **Godot integration does not exist yet.**
- Provide an MCP server, remote API, AI agent, or model-provider integration.
- Persist project snapshots to disk or a database; snapshots are returned as data for callers to store.
- Persist idempotency records across process restarts. The memory adapter explicitly reports this as unsupported.
- Recover incomplete Orchestrator operations after a crash. There is no `recover()` implementation.
- Integrate the SQLite task store with the Orchestrator's in-process idempotency cache; therefore the engine adapter still reports `persistentIdempotency: false`.
- Wire the outbox into the Orchestrator execution lifecycle (the outbox exists as a store-level primitive only).
- Persist the standalone `bumpOperationSequence` utility; its map is process-local and resets on restart. Task-store fencing tokens are persisted separately in SQLite.
- Claim exactly-once execution, production readiness, or the complete architecture contract.
- Run the separate historical `test:arch` / `@sina/architecture-test` verification: these scripts/packages are not in this workspace. The earlier attempts also could not invoke pnpm because it was not installed at that time. The current workspace verification commands are `pnpm build`, `pnpm test`, and `pnpm example`.

## C. Phase 2 plan

The kernel utilities `canonicalJSON`, `replayResult`, and `bumpOperationSequence` are implemented and tested. A SQLite-backed `SqliteTaskStateStore` now persists task state and implements claim/renew/release/complete with lease ownership and fencing tokens. Next: add a durable outbox, transactional acknowledgement and pending-ack recovery; then implement Orchestrator restart recovery and crash/concurrency tests; then harden InMemoryAdapter against the shared contract. Godot and MCP remain out of scope until these reliability foundations are complete.
