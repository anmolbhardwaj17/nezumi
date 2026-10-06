# Journal

One line per event, appended by `harness/bin/task.mjs`. The orchestrator reads only the tail (`tail -n 30`).

- 2026-10-06 16:45 Kit created: design docs, 50 missions, regions, backlog P0-P1, harness scripts, dashboard.
- 2026-10-06 18:05 [P0-001] start (attempt 1): Scaffold the game project
- 2026-10-06 18:08 [P0-001] done: Vite + strict TS scaffold, TECH.md stack installed, lit test scene, vitest sanity test, sync-ids script. Verifier: typecheck, test, build all exit 0; playwright and sharp kept; verify --quick OK, boot.png read.
- 2026-10-06 18:08 [P0-002] start (attempt 1): Core loop, debug API skeleton and title screen
- 2026-10-06 18:12 [P0-002] done: Fixed 60 Hz loop with timeScale and pause, typed event bus, seeded RNG, ?debug=1 window.__nezumi API with quiet not-implemented stubs, DOM title screen with bundled fonts. Verifier: 20 tests pass, verify --quick OK with 0 console errors, title screenshots at 3 sizes read and on-style.
- 2026-10-06 18:12 [P0-003] start (attempt 1): Get the verification pipeline green on this machine
- 2026-10-06 18:14 [P0-003] done: Added test_scene scenario, shoot.mjs --eval prints results, GL backend (hardware Metal, M2 Pro) in knowledge.md; verify.mjs unchanged. Verifier: fresh verify --quick ok:true, gl.renderer filled, title.png and test_scene.png read and correct.
- 2026-10-06 18:14 [P0-004] start (attempt 1): Asset registry, procedural placeholders and assets:sync
- 2026-10-06 18:21 [P0-004] done: AssetRegistry with manifest lookup, ref-counted textures, audio URL lookup; palette-graded procedural placeholders (6 patterns); assets:sync emits id unions plus hints. Verifier: sync stable, 29 tests pass incl. every texture id from assets.json, verify --quick OK, test_scene shots read and on-palette.
- 2026-10-06 18:21 [P0-009] added: shoot.mjs: --keys and --camera work together
- 2026-10-06 18:21 [P0-005] start (attempt 1): Input action layer
- 2026-10-06 18:28 [P0-005] done: Action layer in src/core/input: keyboard/mouse, standard gamepad, injected device, rebinding model, pointer lock, ?debug=1 overlay; title uses ui_* actions. Verifier: 50 tests pass, code read confirms debug.input shares the same poll/resolve path, verify --quick 0 errors, overlay shots read.
- 2026-10-06 18:28 [P0-006] start (attempt 1): Render baseline: lighting presets, post stack, rain, quality
- 2026-10-06 18:48 [P0-006] done: src/render: ACES+sRGB renderer, low/medium/high presets, bloom/vignette/SMAA/grain/sepia post, night/dusk/dawn/day/flashback looks, fog, wet materials, instanced rain; test_street region via loadRegion. Verifier: own shots of night+rain, day, flashback at medium and high read and on-style; perf in latest.json (60 fps, 200 calls medium); rain toggled 6x with 0 errors; verify --all OK.
- 2026-10-06 18:48 [P0-010] added: Puddle and day-look polish
- 2026-10-06 18:48 [P0-009] start (attempt 1): shoot.mjs: --keys and --camera work together
- 2026-10-06 20:33 [P0-009] done: shoot.mjs runs keys, waits for scene change, then camera; --input accepts true/false and reports bad values; --quality flag; per-scenario quality in verify (test_scene_high). Verifier: two poses and a high-quality shot read, no title overlay; verify --all OK 0 errors; verify.mjs diff additive.
- 2026-10-06 20:33 [P0-007] start (attempt 1): Japanese signage system
- 2026-10-06 20:42 [P0-007] done: Canvas signage (neon, lit box, plate, poster, sticker; horizontal and vertical), 93-entry words.json with glyph-coverage test, 9 signs in test_street, night and day sign scenarios. Verifier: 8 night/day shots read, crisp Japanese, no tofu, vertical ー correct; all 93 entries checked correct; glow at night, dull by day; verify --all OK, 209 draw calls.
- 2026-10-06 20:42 [P0-008] start (attempt 1): Dashboard wiring check and architecture notes
- 2026-10-06 20:45 [P0-008] done: Dashboard on 4477 confirmed serving report, tasks, missions, shots, requests and /play/ (current dist); ARCHITECTURE.md tidied to an as-built map; knowledge.md deduped plus dashboard and shoot --url notes. Verifier: /api/state JSON checked, --play shot read (current build hash), dashboard tabs screenshotted and read.
- 2026-10-06 20:45 [P0-010] start (attempt 1): Puddle and day-look polish
- 2026-10-06 20:53 [P0-010] done: Soft-edge puddle with vertex alpha, tamed specular/env, planar alpha fade, PCFShadowMap, vending light split from panel, larger 準備中 plate. Verifier: own medium night/day/flashback and puddle-pose shots read, no clipped wash, no white column, soft edge; tan shape identified as a paper receipt prop; verify --all OK 0 errors, 209 draw calls.
- 2026-10-06 20:55 [P1-013] added: Verify tooling: texture memory in perf and a high-quality street scenario
- 2026-10-06 20:56 PHASE P0 DONE: Bootstrap and verification pipeline. Next: P1 Core feel and Mission 1
- 2026-10-06 20:56 [P1-001] start (attempt 1): Physics world and rat character controller
- 2026-10-06 21:10 [P1-001] done: Rapier compat physics world on the fixed loop, collision groups, kinematic rat controller (2 cm step, 45 deg slope, snap, gravity), debug collider draw, test_room region, player reading InputManager. Verifier: real-Rapier tests pass (1.5 cm step climbed, 5 cm wall blocks), own collider shots read, verify --all OK 0 errors.
- 2026-10-06 21:10 [P1-002] start (attempt 1): Procedural rat model and animation
- 2026-10-06 21:37 [P1-002] done: Code-built skinned rat (head, ears, eyes, whiskers, legs, verlet tail), procedural gait (idle, walk, run, sneak, climb, carry, gnaw), 5 character variants, cosmetic sockets; rat_lab region and 8 scenarios; player uses the rat. Verifier: 101 tests, verify --all OK 0 errors, builder and own shots read: clearly a rat from all angles, verlet tail tested, lineup of 5 distinct, sockets attach.
- 2026-10-06 21:37 [P1-014] added: Rat polish: run stride, tail whip, lineup framing, face shading
- 2026-10-06 21:37 [P1-003] start (attempt 1): Low third-person camera
