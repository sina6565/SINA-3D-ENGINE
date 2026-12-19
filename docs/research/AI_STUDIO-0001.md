# AI_STUDIO-0001 — provenance of ideas from github.com/sina6565/AI_Studio_AI

Source repo (same owner family, user-authorised internal resource, 2026-12-20), commit 991f3481f2d82b1c7fd872aa9de878e4478cdf86.
No code was copied. Files read and the *ideas* taken:
- backend/src/game/godot/genres/registry.ts, types.ts — per-genre registry with a pass marker and a self-test budget -> SINA: ARENA3D_GENRE, ARENA3D_PASS_MARKER, runArena3dAutotest.
- backend/src/game/godot/GodotGameBuilder.ts (SINA_AUTOTEST_PASS/FAIL markers, key=value stats) -> SINA markers "SINA_AUTOTEST_PASS genre=arena3d collected= total= hits= frames=".
- backend/src/game/godot/promptIntent.ts — bilingual (EN+FA) prompt intent -> SINA: detectPromptLanguage / detectGenre (minimal).
- tools/godot-engine-runner/vetted/player_3d.gd, follow_camera_3d.gd — read only to see what the 3D genres lack; SINA GDScript is newly written.
Improvements over the source's arena3d: CharacterBody3D third-person controller with camera-relative movement + jump, smoothed follow camera with Q/E orbit, sun with shadows + procedural sky + filmic tonemap, glowing orbs with lights, chasing enemies with hit/invulnerability, HUD (EN/FA), win/lose + restart, autopilot self-test avoiding enemies and pillars, real xvfb screenshot, editor-openable project (config_version 5, Godot 4.8).
