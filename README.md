# SINA 3D Engine

An independent, extensible 3D creation and runtime platform designed to connect SINA AI STUDIO to real game engines through a secure adapter and MCP control plane.

> **Status:** Architecture and contract foundation. This repository is not yet a completed engine or a production-ready game runtime.

## Product direction

- Hybrid architecture: SINA-owned TypeScript control plane + native engine runtimes.
- Godot 4 is the first runtime. Unity and Unreal remain future adapter targets.
- MCP, REST and WebSocket integration for agent and application control.
- Real engine execution, project persistence, scene/entity/asset operations, screenshots, build/export and structured diagnostics.
- Extensible across 3D genres; the first vertical slice is intentionally narrow.
- Open formats where practical: glTF/GLB for 3D assets and JSON for portable project metadata.
- Target license: MIT, subject to the repository's initial license review.

## V1 vertical slice

A Persian-language prompt produces a runnable Godot 4 third-person prototype with a controllable character, follow camera, collision/physics, reusable assets, real execution, screenshot capture, and save/reopen support.

Later scope:
- V1.1: enemies/AI and quests/collectibles.
- V2: model/asset generation and deeper AI-assisted editing.
- V3: multiplayer.

## Repository map

- `docs/`: architecture, security, acceptance criteria and roadmap.
- `engine/adapters/`: engine-neutral TypeScript contracts and adapter implementations.
- `mcp/`: MCP server and validated tool wrappers.
- `packages/core/`: shared domain and orchestration logic.
- `tests/`: contract, integration and acceptance tests.

## Non-goals for the first slice

- Replacing Godot's renderer or editor.
- Implementing every game genre at once.
- Multiplayer or Unreal/Unity runtime support in V1.
- Executing arbitrary untrusted shell commands.

## Security baseline

All external requests must be schema-validated and authorized. Engine processes run in a confined workspace with resource/time limits. Paths are confined to the project sandbox; network access is denied by default; audit events are append-only; secrets and internal filesystem paths must not be exposed to MCP clients.

See [Execution Spec](docs/SINA_3D_ENGINE_EXECUTION_SPEC_V1.md), [Engine Contract](docs/SINA_ENGINE_CONTRACT_V0.1.md), [MCP Security](docs/SINA_MCP_SECURITY_SPEC_V1.md), [Acceptance Tests](docs/SINA_MVP_ACCEPTANCE_TESTS_V1.md), and [Roadmap](docs/SINA_ENGINE_IMPLEMENTATION_ROADMAP.md).

## Important implementation note

The initial architecture and contract documents consolidate decisions from the design discussions. The original complete source text was recoverable for only part of the submitted TypeScript contract; reconstructed contract files must be reviewed against the original conversation before being treated as verbatim user-authored source.

## License

MIT is the intended project license. A LICENSE file will be added after the license decision is finalized.
