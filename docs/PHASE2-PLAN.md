# Phase 2 — Execution Reliability Plan

## Scope

Phase 2 does not implement Godot or MCP. Its purpose is to evolve the execution core from an in-memory, process-local system into infrastructure that can recover safely and tolerate process crashes.

## Implementation order and current progress

1. **Completed:** stabilize `canonicalJSON`, `replayResult`, and `bumpOperationSequence`; cover the specified edge cases with kernel tests.
2. **Initial implementation completed:** `SqliteTaskStateStore` persists task state in SQLite and provides claim, renew, release, complete, lease expiry, and monotonically increasing fencing tokens. Tests cover reopen persistence, stale-lease rejection, active-claim exclusion, release/reclaim, and input bounds.
3. **Initial implementation completed:** `SqliteOutboxStore` — durable outbox with unique message IDs, enqueue in the same transaction as fenced task completion, per-task ordering.
4. **Initial implementation completed:** fenced delivery leases, idempotent acknowledgement, and store-level `recover()` for expired task and delivery leases.
5. **Next:** wire persistent idempotency and the outbox into the Orchestrator (`Orchestrator.recover()`) and add multi-process crash-injection tests.
6. Run multi-connection concurrency, duplicate-request, and recovery tests; then harden the InMemoryAdapter against the shared contract.

The task store is a standalone persistence primitive at this milestone. It is not yet wired into the Orchestrator's idempotency cache or execution lifecycle.

## Existing capability boundary

The `InMemoryEngineAdapter` reports `persistentIdempotency: false`. This explicitly means idempotency keys are not guaranteed to survive a process restart.

The existing capability test must be retained. It verifies the adapter's declared capability only; it does not prove durable persistence, crash recovery, or cross-process duplicate-execution prevention.

The SQLite task store persists task state and fencing tokens, but the engine's in-memory adapter and Orchestrator idempotency cache remain process-local. Therefore the adapter must continue reporting `persistentIdempotency: false` until durable idempotency is integrated end-to-end. Do not weaken or rewrite the existing capability test merely to make the suite pass.

## Verification boundary

The Phase 2 plan is an architectural plan, not evidence that these capabilities have been implemented or tested. Godot and MCP remain outside this phase.
