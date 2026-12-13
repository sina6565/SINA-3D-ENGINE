# Repository Engineering Contract

This file defines mandatory review rules for contributions.

1. Keep the core engine-neutral. Godot, Unity and Unreal details belong in their adapters.
2. Use explicit project/scene/entity/asset/run/build IDs. Never rely on global active-project state.
3. Public adapter methods return typed Result values for expected failures.
4. Avoid `any`; use `unknown` for untrusted values and narrow through validation.
5. Validate every external input at the boundary. TypeScript brands do not validate runtime data.
6. All writes are idempotent; MCP clients provide the key.
7. Long operations are cancellable and time-bounded.
8. All tool calls are authorized and audited, including failures.
9. Confine paths to the project sandbox. No arbitrary shell and no unrestricted network access.
10. Shutdown stops active runs, reaps child processes and removes owned sandboxes.
11. Do not expose stack traces, secrets, process environment or internal absolute paths.
12. Tests must cover InMemoryAdapter and GodotAdapter contract behavior.
13. Do not claim features complete without passing acceptance evidence.
14. Preserve provenance: asset licenses, hashes, prompt/template versions, engine/tool versions and mutation history.
