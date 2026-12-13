# SINA 3D Engine — MVP Acceptance Tests V1

## Test strategy

The same adapter contract suite runs against InMemoryAdapter and GodotAdapter. InMemoryAdapter validates core/MCP behavior without rendering or requiring Godot. GodotAdapter validates real process and project integration. Structural outcomes should match; engine-specific diagnostic text may differ.

## A. Core contract

- [ ] Initialize and report capabilities.
- [ ] Create, open, save and close a project.
- [ ] Create and load a scene.
- [ ] Add, update and remove entities.
- [ ] Load and unload an asset with origin/license/hash metadata.
- [ ] Reject malformed IDs and cross-project references.
- [ ] Reject non-finite transforms, invalid quaternions and invalid scales.
- [ ] Reject parent cycles and path traversal.
- [ ] Verify persistence after close/reopen.
- [ ] Verify snapshot/recovery behavior after interrupted mutation.

## B. Runtime

- [ ] Start a game for an explicit project/scene.
- [ ] Return a run ID and state transition.
- [ ] Stop a run and verify the process tree is gone.
- [ ] Auto-stop a run on configured timeout (initial target: 5 seconds for the dedicated stop cleanup path).
- [ ] Capture a bounded screenshot from a real run.
- [ ] Query logs and engine errors by project/run.
- [ ] Verify cancellation cleans partial resources.
- [ ] Verify shutdown stops all active runs and removes owned sandboxes.

## C. Build

- [ ] Queue and query a build.
- [ ] Report queued/running/succeeded/failed/cancelled states.
- [ ] Validate artifact path, target, size and hash.
- [ ] Do not expose internal absolute paths.

## D. MCP security

- [ ] Every write tool rejects a missing idempotency key.
- [ ] Same key + same request replays first result for 24 hours.
- [ ] Same key + different request returns conflict.
- [ ] Disconnect propagates cancellation.
- [ ] Every operation produces an audit event, including denied/failed calls.
- [ ] Scope and ownership checks prevent cross-project access.
- [ ] Sandbox blocks traversal, symlink escape and unauthorized network access.
- [ ] Logs and outputs redact secrets and internal paths.

## E. V1 vertical slice

Given a Persian prompt for a simple third-person game, the system must:
1. Create a Godot 4 project.
2. Create a playable scene with a controllable character.
3. Configure follow camera, ground, collision and physics.
4. Import only license-reviewed assets.
5. Launch the actual Godot runtime.
6. Capture a screenshot from that runtime.
7. Save, close and reopen the project.
8. Return project/run IDs, audit trace and evidence.

A mocked screenshot or a static preview does not satisfy this acceptance test.

## F. Required adapter implementations

**InMemoryAdapter:** contract-complete fake runtime, JSON-backed state, deterministic tests and no Godot installation requirement.

**GodotAdapter minimum:** initialize, createProject, createScene, addEntity, runGame, stopGame, getErrors, captureScreenshot and shutdown; remaining contract operations follow before V1 release.

## G. Release gate

No V1 completion claim until core contract tests, MCP security tests, real Godot vertical-slice acceptance and cleanup/recovery tests pass in CI or documented reproducible local runs.
