# Phase 2 — Execution Reliability Plan

## Scope

Phase 2 does not implement Godot or MCP. Its purpose is to evolve the execution core from an in-memory, process-local system into infrastructure that can recover safely and tolerate process crashes.

## Implementation order

1. Stabilize the contracts and behavior of `canonicalJSON`, `replayResult`, and `bumpOperationSequence`.
2. Design and implement `TaskStateStore` with leases and fencing.
3. Add an outbox with durable records and unique identifiers.
4. Implement safe operation acknowledgement and recovery of incomplete acknowledgements.
5. Add `recover()` and crash/restart scenario tests.
6. Run concurrency, duplicate-request, and recovery tests.

## Existing capability boundary

The `InMemoryEngineAdapter` reports `persistentIdempotency: false`. This explicitly means idempotency keys are not guaranteed to survive a process restart.

The existing capability test must be retained. It verifies the adapter's declared capability only; it does not prove durable persistence, crash recovery, or cross-process duplicate-execution prevention.

When a persistent `TaskStateStore` or another durable adapter is introduced, capability reporting and tests must reflect that adapter's actual guarantees. Do not weaken or rewrite the current in-memory test merely to make the suite pass.

## Verification boundary

The Phase 2 plan is an architectural plan, not evidence that these capabilities have been implemented or tested. Godot and MCP remain outside this phase.
