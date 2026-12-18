# REA-0001 — REA tool audit and Phase 2 outbox research

Date: 2026-12-19. Research notes only; no code from any analyzed project is copied into SINA.

## REA (Reverse Engineer Anything) — verified facts

- Repository: https://github.com/morluto/rea (MIT). Inspected at commit `a8abec0c5f176f1c44f96ae4b5cc7dbe6b2457d1`.
- Distribution: npm package `rea-agents`; set up with `npx rea-agents setup`; exposes an MCP server plus a CLI.
- Targets: native binaries (via Hopper, Ghidra, IDA or Kuna backends), JavaScript/Electron apps, .NET assemblies, websites.
- Native analysis needs a disassembler backend installed locally. None is installed in the current agent sandbox,
  so no binary-level REA run was performed in this cycle.

## Relevance to SINA

- Phase 2 (task store, outbox, recovery) is internal persistence design; there is no third-party binary whose
  behaviour must be recovered, so REA was not the right instrument for this cycle.
- REA becomes relevant in Phase 3: analysing the Godot 4 editor/runtime binary behaviour (headless CLI flags,
  `--headless`, `--script`, exit codes, log formats, `.tscn`/`project.godot` text formats). Godot is MIT and
  open-source, so its public documentation and file formats are the primary source; REA is used only to confirm
  observed runtime behaviour.

## Transactional outbox — design findings applied to SINA

- Task completion and message enqueue must share one database transaction; otherwise a crash between them either
  loses events or emits events for work that never committed.
- Consumers receive at-least-once delivery; a unique message ID is the dedupe key.
- Delivery leases need their own monotonically increasing token so a slow/zombie relay cannot ack a message that
  was re-leased.
- Per-producer ordering: a message is deliverable only after all earlier messages of the same task are delivered.
- Finding from our own tests: with SQLite WAL, reading through a *second* connection inside an open write
  transaction returns the pre-transaction snapshot. All reads inside the outbox transaction now go through the
  same connection.
