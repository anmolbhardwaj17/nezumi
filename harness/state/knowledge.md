# Knowledge (core)

Every agent reads this file. Then read only the notes for your task's area: `harness/state/knowledge/<area>.md`, named like the `docs/READ_MAP.md` area headings:

| Area file | Covers |
|---|---|
| `rat-rig-anatomy-face.md` | rat body, gait, clips, face, cosmetics |
| `player-movement-and-camera.md` | verbs, feel, climbing, swing, throw, camera |
| `traversal-gadgets-and-zones.md` | slides, launchers, swing cords, Thread-Line, wet tiles, slow gnaw, gusts, swimming, currents, throwables |
| `combat-and-takedown.md` | the rat's combat verbs, sneak takedown, health and damage, rivals |
| `physics-and-squeeze.md` | Rapier, KCC, rays, navmesh, jump reach for layouts |
| `ai-and-stealth.md` | guards, senses, cats, crows, Shiro, pups, hazards |
| `humans.md` | human rig, outfits, variants |
| `regions-and-prefabs.md` | region build rules, per region layout and route notes (not storm_drains or koban) |
| `storm-drains-and-rafts.md` | storm_drains chamber, reach, fortress, flow_lab rafts |
| `koban-and-heist.md` | koban police station, evidence wing, heist kit (pullables, keypad, drawers) |
| `rendering-and-lighting.md` | tone map, lights, materials, swap frames, GPU cost |
| `look-and-life.md` | AO, bake, reflections, grade, volumes, look passes, all audio |
| `ui-menus-and-input.md` | input, bindings, menus, HUD, loading, workshop |
| `ui-touch-and-phone.md` | touch overlay, rotate card, phone and tablet HUD, cards, loading card |
| `missions-dialogue-and-autopilot.md` | mission runtime, dialogue, cutscenes, speakers |
| `den-save-and-shop.md` | den region, den hub lines, save, shop, keepsakes, prizes |
| `autopilot-and-solutions.md` | the autopilot bot, steps, timed presses, mission solution scripts, checkpoints in scripts |
| `verify-scripts-and-harness-tooling.md` | verify, shoot, perf, look proof, scenario scripts |
| `verify-stills-and-frame-checks.md` | stills, look proof, frame sequences, negative controls, framing checks |
| `assets-and-ingest.md` | art ingest, materials, share image |

Adding a gotcha: one short line, appended to the area file (merge into an existing line when the topic is there). Put it in this core file only when it holds across areas. Keep this file under 12 KB and each area file under 12 KB. Older long explanations are in `harness/state/knowledge_archive.md` (grep by topic, for example `### rig-tail`, `### move-ledges`). Older history is in git before 2026-10-27.

## Bash and environment
- Never `cat > file` without a heredoc (it hangs). zsh does not word split `$var`. macOS `sed -i` needs `''`: edit with python or the Edit tool. A shared scratchpad script name can be overwritten by another agent: use unique names.
- tsconfig has `noUncheckedIndexedAccess` and `noUnusedLocals`: array indexing returns `T | undefined`.
- Freezes: keep shots and sheets under 2 MB (downscale to ~1600 px before Read), no foreground dev servers or watchers, timeout every long command, write long output to harness/reports and print the tail.
- sweep.mjs takes 45 to 60+ min: its own background command, timeout 5400 s or more. Sweep and verify snapshots live in `.worktrees/` (git ignored). Never `pkill -f vitest` or verify patterns (a verifier runs its own); never wait with a `while pgrep -f` loop: run the job in the background and wait for its notification.
- Long runs: if the Mac sleeps 900 s every vitest file fails at ~897 s; rerun under `caffeinate -i`.

## Harness, git, process
- Dashboard on 4477 is Anmol's: never stop it. Problems Anmol must act on go on "Needs you" (`node harness/bin/notice.mjs add "<text>"`, `resolve <id>`). After editing `dashboard.mjs` restart only the listener (`lsof -nP -iTCP:4477 -sTCP:LISTEN`) with nohup. `gallery.mjs` writes ~/Downloads/ratgame (`NEZUMI_NO_GALLERY=1`).
- Never add tasks to an unplanned phase; use the active phase or P7. A new flake (fails, then passes with no code change) is a priority 1 bug task.
- Commits carry no Claude attribution lines. Push after each verified commit. Never commit files over 50 MB, secrets or `.env`.
- Delete scratch tests (`src/actors/rat/__scratch/` and similar) before returning.
- Docs rule: add the ARCHITECTURE row or READ_MAP line when you add a module (docpaths test names it). A new folder the game or verify reads at run time goes in `TREE_HASH_PATHS` (lib.mjs).

## Build, test and debug API basics
- `npm run build` runs `tsc --noEmit` first. Check for "built in" in the output; with output piped to /dev/null later shots use the old dist.
- Any console error fails verify. `window.__nezumi.ready` only with `?debug=1` (45 s boot).
- vitest hides `console.log`: throw an Error with the data. `await initRapier()` (and `initNav()`) in `beforeAll` before any world. Never lower a test timeout or assert wall ms: use `measureCpu`/`medianSteady` (`src/testing/cpuBudget.ts`).
- The debug event log is a ring of 600: never mark it by `events().length`; mark by event time `t` (or wall stamp `w`). Event payloads sit under `data`. Filter by sim time mark. A few events (`sfx:play`) are not in `D.events()`: assert from the game event.
- Sim clock vs wall clock: missions run at time scale 4, so never time precise moves in sim seconds; fades, the audio meter and music envelopes are wall clock.
- `region('<name>', {...})` is the staging and probe API; each system's probe is named in its area file.
- Perf judging: only with nothing else on the GPU, compare p95 and draw calls, rerun. Never compare raw `debug.perf` GPU ms across runs.
- Rebake rule: after changing a baked region's static geometry, props, solid colliders or any light (even hidden or intensity 0), run `node harness/bin/bakelight.mjs <region> --time <t>` for day, dusk and night as the region has them (details in `look-and-life.md`).
- Teleport the player only with `PlayerSystem.place(feet, yaw, pitch?)`.
- `getVertexPosition` and `Box3.setFromObject(o, true)` on a SkinnedMesh use the bone matrices of the last render: call `skeleton.update()` after posing, before measuring.
- Never use `Math.random` in game code (a hash gives offsets). Wrap localStorage in try/catch.

## Writing
- Plain direct English, short lines, no em dashes, in docs, dialogue, journal and dashboard text.
- Orchestrator rule: after registering assets, run npm test before committing (sfxSynth test fails on any unmapped sfx id).
- While a builder works in the main checkout, orchestrator bookkeeping commits must add only harness/state (git add harness/state), never git add -A, or they sweep the builder's half-done files into the wrong commit (P5-032, 2026-11-04).
- verify.mjs --only --no-build in a verify worktree uses whatever dist is there; after snapshot.mjs build first or stale dist gives false fails (P5-032).
- Adding many asset requests (assets.mjs add) breaks npm test until assets:sync, sfx placeholder recipes and assetwiring entries are added; after an art-director run-ahead, add a small builder task right away (P5-111, 2026-11-04).
- snapshot.mjs does not rebuild dist/: a verifier in .worktrees/verify must run npm run build (or let verify.mjs build) before any --no-build run, or it tests a stale game (P6-043, 2026-11-05).
- Swap stalls: with ~13 GB of 14 GB swap in use (builder + verifier + browsers), single frames hit 1.2 s and any frame-time check can fail. Close stale browsers and avoid two heavy verify runs at once when a perf check matters (P6-046, 2026-11-05).
- Art-director tasks that add asset ids leave npm test red until materials.json has rows for them: run npm test (not only typecheck) when self-checking an art task, or add the rows in the same commit. (P7-188, 2026-11-11)
- A scenario mapped in quick.json only to certain files can stay broken for several tasks without anyone noticing (loading_m01_m02 broke in P7-175 and showed up only in P7-190). When a builder blames an older task, run that scenario alone on the commit before the task to confirm. (2026-11-11)
- Start the dashboard with node harness/bin/dashkeep.mjs start (survives the shell and restarts it); plain node dashboard.mjs dies with the session. `status` and `stop` work from the same script (P7-212, 2026-11-13).
- verify: in a snapshot worktree, dist/ can be older than the commit; never use --no-build there before one normal build, or scenarios fail on stale code (P7-169 verifier saw a fake 'Tetsu is drawn as undefined'). (2026-11-13)
- Never wait on a run with `until ! pgrep -f "verify.mjs ..."`: pgrep -f matches the waiting shell's own command line, so the loop never ends and shells pile up (P7-333, 2026-11-17). Run the verify in the background and wait for its notification; if polling is a must, use a self-proof pattern like `pgrep -f "[v]erify.mjs"`, one waiter per run.
- Math.sin and Math.cos differ in their last bits between Node and Chrome (P7-299): never feed a baked region's geometry from a fract(sin(n) * 43758) hash (the noise moved vertices, so the Node bake test's layout hash missed the browser bake's: stale right after a fresh bake). Use an integer hash (Math.imul). To find such a split: build, read the page hash with `shoot.mjs --url "index.html?debug=1&bake=0&bakehash=1&quality=medium" --region <r> --eval "JSON.stringify(window.__nezumi.debug.region('bake'))"` and compare with `npx vitest run src/render/bakeFiles.test.ts -t <r>`.
