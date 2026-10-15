# NEZUMI: Verification

Nothing is "done" without evidence. Evidence is produced by `harness/bin/verify.mjs` and `harness/bin/shoot.mjs`, which drive a real Chromium (Playwright) against the built game, and is judged by the `verifier` agent, which looks at the screenshots itself.

## Levels

| Level | Command | What it proves |
|---|---|---|
| L0 static | `npm run typecheck && npm test` | Types and pure logic. |
| L1 boot | `node harness/bin/verify.mjs --quick` | `npm run build` succeeds, the build boots in a browser, `__nezumi.ready` becomes true, zero console errors, screenshots of the title screen and of the quick set: the core scenarios plus at most 12 mapped to the changed files ("Quick set" below; `--quick --full` runs every scenario that is not `allOnly`). |
| L2 mission | `node harness/bin/verify.mjs --mission M07` | The autopilot beats the mission under real rules within its time limit; screenshots at start, each checkpoint and the results screen. |
| L3 full | `node harness/bin/verify.mjs --all` | L1 + every implemented mission + perf probes. Required for every phase gate and the final gate. |
| L1 focused | `node harness/bin/verify.mjs --only <name,prefix*>` | Typecheck, tests, build, boot and only the named scenarios. For builders iterating on one feature. Its report has mode "only" and never counts for a gate. |
| Ad hoc | `node harness/bin/shoot.mjs ...` | Any view, any input sequence, any eval. Use it freely while building. |

### shoot.mjs behaviour

Run `node harness/bin/shoot.mjs` with no arguments for the option list. Order of operations: `--region`, `--mission`, `--keys`, `--camera`, `--hud`, `--eval`, `--wait`, `--input`, then the shots.

- `--keys` runs before `--camera`. If the key press changes `state().scene` (for example Enter on the title), shoot waits for that change (up to 10 s from the title, 1 s elsewhere) before applying the pose. So `shoot.mjs --keys Enter --camera "0.6,0.3,0.8;0,0.1,0"` shoots the test scene (rat scale, poses about 1 m away) with no title overlay. A camera pose set before a movement key sequence is therefore not possible; use `--eval` or write a scenario for that.
- `--input` values may be numbers (`jump:1`), booleans (`sneak:true`) or pairs (`move:0,1:1500`). A bad value is reported under `problems`.
- `--quality low|medium|high` adds `&quality=<q>` to the URL.
- The debug input box (bottom right: input, move, look) is hidden in every shot (rubric 12). `--show-input` (or a bare `--input` with no value) shows it; it adds `&input=1` to the URL. The `--input "<actions>"` form injects actions and keeps the box hidden.

### Scenario options

A step's `wait` next to an action is the settle time after it (`{viewport: [w, h], wait: 900}` resizes, then waits); shots named `..._<w>x<h>` or `..._<w>x<h>_dpr<n>` fail unless the PNG has that size. Steps also include `{viewport: [w, h]}` (resize, for phone width checks) and `{reload: true}` (reload the page, localStorage survives, waits for ready; use it for persistence checks, page-side state is lost). `{script, data: <json path>}` hands the script a JSON file as `window.__scriptData` (move_feel reads `harness/verify/move_targets.json`). `{sequence: '<move>', station, frames, every, start, poses, actions}` shoots a frame sequence on `move_course` (`seq_<move>_<pose>_<n>.png`, see docs/ARCHITECTURE.md P2-049). Each entry in `harness/verify/scenarios.json` has `name`, `steps`, and optional `perf` (measure fps in `--all`), `allOnly` (skip in `--quick`) and `quality` (`low`, `medium` or `high`, passed as the `quality` URL param; default is the game default, medium). Perf budgets are judged on medium only, so do not set `quality` on a `perf` scenario. `query` (P2-101) adds URL params to the page (`"move=balanced"` starts on a movement preset). `showInput: true` shows the debug input box in that scenario (the page gets `input=1`); every other scenario hides it, and verify fails a scenario whose page has the box without `showInput` (rubric 12; scenario `debug_input_overlay` is the one that opts in). Step `{emulate: {reducedMotion: 'reduce'}}` calls Playwright `page.emulateMedia` (`title_reduced_motion` uses it). Step `{settle: s}` (P2-122) lets `s` seconds of SIM pass, polled once per render frame, where a lone `{wait: ms}` would wait wall time: use it after a `loadRegion` or `startMission` and before a game shot. Wall `wait` stays only where there is no sim to wait on: the first step of a fresh page, a title screen, a reload, and next to `key`, `viewport` or `emulate` actions that wait on the browser (a pause menu stops the sim, so a sim settle there would never end). `lockstep: true` (P2-093) gives the page `lockstep=1`: every render frame runs exactly `timeScale` steps of sim, so a loaded page runs slower instead of catching up in bursts of up to 12 steps (`debug.lockstep()`); use it for any scenario whose script steers the rat or reads AI timing.

### Speed (P2-044)

`--quick` took 11 min 27 s (64 scenarios, 675 s of scenario wall time, no single scenario over 40 s, so nothing to fix one by one). Now it runs scenarios in a pool of pages of the one Chromium (each page is its own context: own localStorage and game state), default 4 at a time: about 3.3 min on the M2 Pro (jobs 3: 4.1 min, jobs 6: 2.4 min; the sum of the per scenario times only grows from 675 s to about 730 s, so the shared GPU is not the limit). `--jobs N` or `NEZUMI_JOBS=N` changes it, `--jobs 1` is the old serial run.

- `--quick` runs the quick set (next section), not every scenario; `--quick --full` runs every non `allOnly` scenario in the pool.
- A scenario that measures perf (`perf: true` in `--all`, or `budgetMB` in `--only`: fps, draw calls, texture memory) runs ALONE and FIRST, one at a time, right after boot, before any pool page has used the GPU (P2-182: run after the pool and the art bench, three DPR 2 scenarios read 57 to 79 ms of GPU time that read under 25 ms alone). The art bench runs alone after the pool. `verify.mjs --all --dry` prints the order. Perf numbers are identical to the serial run (checked on the five DPR 2 scenarios: same fps, calls, triangles, MB).
- A scenario with `overlay` gets its own static server (`startServer({overlay})`), so it can run next to others; `prepare` still runs right before it.
- Per scenario wall time is in `latest.json` as `scenarios.<name>.ms` (and `report.poolMs`, `report.jobs`, `report.lightMs`); the run prints the 10 slowest. Last known times go to `harness/reports/timings.json` and order the pool longest first. The report content does not depend on which page finished first (scenarios are stored in `scenarios.json` order).
- Pages share the GPU, so a new scenario must not assume a frame rate: wait on state (`waitFor`, `__nezumi.debug.state()`), not on a fixed `wait` that is just long enough. A scenario that only passes with `--jobs 1` is a flaky scenario.
- Sim timed scripts (P2-093): every script step gets `window.__sim` (`harness/verify/scripts/lib/sim.js`): `until(what, fn, simSec)` polls once per render frame with a sim second timeout and a clear message, `waitSim`, `frames`, `holdAt` and `simPress` (exact steps on `region('simHold')`), `press` and `key` (whole frames), `shot` (holds the sim on one step, after the subtitle framing settles), `uiIdle` (P2-122: waits until no finite CSS animation or transition runs, for menu, results and title shots, where the sim is paused and the UI animates on the wall clock). A script never sleeps a fixed number of wall ms for the game; since P2-122 no script in `harness/verify/scripts/` but `teleport_pose.js` (needs a game fix first) has a `sleep` or `setTimeout` (`debug.perf` still measures wall time on purpose). With `lockstep: true` such a script steers the same steps on every run, from the state it starts in: the steps a scenario runs before its script (a `waitFor` polled every 200 ms, the start shot) are wall clock and an idle rat's contact alternates 0.1 mm a step, so a script whose run is chaotic (a tumbling prop) starts with `await S.freshStart(anchor, settle)` (P2-155: holds a step, respawns, settles on exact holds, then runs on).
- Flake check: `node harness/bin/flakecheck.mjs a,b --runs 10 --jobs 2 --load 2` builds once, runs each scenario N times (`verify --only --repeat N`, report in `harness/reports/flakecheck/last.json`, never `latest.json`) while a second verify loads the machine, and prints pass counts. Any count under N is a flake to fix at the root. Each run keeps its shots (`shots/r<k>/`) and measures them (P2B-105): a lightcheck FAIL fails the run, `--min-mean 0.07` also fails a run with a darker shot, and the table names the darkest shot (per shot means in `last.json` `scenarios.<name#k>.lightShots`). Stills that must match run to run hold the region visuals' clock (`region('visualClock', {at})`; tube and candle flicker, drips). A UI animation (fade, menu, toast) is timed on its own animation clock or the flow's phase marks, never by sampling rAF frames of a loaded page (P2-139). `NEZUMI_QUERY='a=1&b=2'` adds URL params to every scenario page, for negative controls such as `retryfade=900` (the caught flow fade checks must fail).

### Quick set (P2-167)

`verify --quick` runs the core set of `harness/verify/quick.json` (30 scenarios that boot every main region, the rat, the camera, UI, stealth and a mission) plus at most `maxExtras` (12) scenarios mapped to the changed files (`git status` against HEAD, untracked included). Target: 30 to 45 scenarios and about 5 minutes. Selection code: `harness/bin/quickset.mjs`, tests `harness/bin/quickset.test.mjs`.

- An area `{path, scenarios}` maps a path prefix to the scenarios that really exercise it (`src/actors/player/camera` matches `cameraRig.ts` and `cameraFollow.ts`). A file uses ONLY its most specific areas (longest matching path), so a fallback like `src/ui/` or `src/world/` never adds its list on top of a narrow one. Keep lists short and specific; never map a directory to every scenario of a region (`den_*` style catch alls). The tests fail on unknown scenario names, area paths that match no file, and fallbacks with more than 10 names.
- Test files (`*.test.ts`, `*.test.mjs`) and `harness/state`, `harness/reports`, `harness/requests` map to nothing.
- A changed `harness/verify/scripts/<name>.js` adds every scenario that uses it, and a `scenarios.json` entry that differs from HEAD adds that scenario. Both rank first.
- Ranking of the extras: path length (more specific first), exact names before a `prefix*` expansion, more changed files pointing at it, then the order seen. Past the cap they print as `skipped by the cap`; run them with `--only` when they matter for the task.
- The run prints `quick set: N of M scenarios: core 30, plus K mapped from ...`, one `+ <reason>: names` line per reason, the skipped ones, and an estimate of the scenario time from `harness/reports/timings.json` (max of the longest scenario and the sum over the pages). `report.quickSet` keeps `extras` (name, why), `capped` and `estSec`.
- `--quick --dry` prints the set and exits; `--changed a,b` replaces the git file list (dry runs, or timing a pretend change). A real run with `--changed` is marked `quickSet.simulated`, and `freshreport.mjs` never reuses it.
- `move_feel` (about 280 s) is not core: it runs for movement files (`moveTuning`, `movePresets`, `motion`, `bodyWeight`, `player.ts`, `src/physics/`, `src/core/loop`, `move_targets.json`), so a movement change takes about 5.5 minutes and everything else about 4.
- Nothing is dropped from `--all`: the sweep and the phase gates still run every scenario.

Reports: `harness/reports/latest.json` (+ `history/`), screenshots in `harness/reports/shots/`. The dashboard shows both.

## Debug API contract (`window.__nezumi`)

The game must expose this when the URL has `?debug=1` (verify always uses it). Builders implement it in P0/P1 and extend it as systems land.

```ts
window.__nezumi = {
  ready: boolean,                       // true once boot finished and the title screen is interactive
  version: string,                      // git short sha or build time
  debug: {
    state(): { scene: string; mission?: string; region?: string; objective?: string; player?: {pos:[number,number,number]; hidden:boolean; detected:boolean}; fps: number },
    startMission(id: string, opts?: { checkpoint?: number; seed?: number }): Promise<void>,
    loadRegion(id: string, variant?: Partial<RegionVariant>): Promise<void>,      // free-roam a region for screenshots
    setCamera(anchorOrPose: string | { pos: [number,number,number]; target: [number,number,number] }): void,
    setTime(time: string): void, setWeather(weather: string): void,
    timeScale(n: number): void,          // 0.25..4
    lockstep(on?: boolean): boolean,      // P2-093: a fixed slice of sim per render frame (scenario option lockstep: true)
    clock(): { t: number; steps: number; frame: number; paused: boolean; lockstep: boolean; scale: number },
    frames(n?: number): Promise<clock>,   // resolves right after n more render frames, before the next one
    autopilot(missionId: string, opts?: { timeScale?: number; timeoutMs?: number }): Promise<{ ok: boolean; ms: number; reason?: string; detections: number }>,
    perf(ms: number): Promise<{ cpuMs: {p50, p95, max, n} | null; gpuMs: {p50, p95, max, n} | null; gpuNote: string | null; frames: number; gpuDropped: number; gpuSkipped: number; gpuLatencyFrames: number; slowFrameMs: number; avgFps: number; p95FrameMs: number; drawCalls: number; triangles: number; textures: number; textureMB: number; glTextures: number; renderbufferMB: number; textureTop: string[] }>,
    events(): Array<{ t: number; type: string; data?: unknown }>,  // recent mission events (objective_complete, detected, checkpoint, fail, complete)
    hud(visible: boolean): void,
    colliders(visible?: boolean): boolean,   // Rapier collider debug lines (off by default); no argument reads the state; state().colliders mirrors it
    respawn(anchor?: string): boolean,        // debug only: put the player on a region anchor (default 'start'); autopilot must never use it. state().player has pos, grounded, yaw
    input(action: string, value: boolean | number | null | [number, number] | {x:number;y:number}): void,  // injects through the real action layer; buttons true/false, axes (move, look) [x,y]; held until released
    ui(cmd: string, args?: object): unknown,  // UI state: open menu page and rows, HUD facts, stored and applied settings, bindings; demoObjective, light, setting
    screenshotPoses(): string[],          // named camera poses for the current region (for visual review)
    audio(cmd: 'state' | 'log' | 'meter'): unknown,  // P2B-011 audio probe, read only (the autopilot may use it); fields below
  }
}
```

### Audio probe (`debug.audio`, P2B-011)

The verifier cannot hear, so sound is measured. The probe is read only and never changes gameplay. Code: `src/audio/probe.ts` (pure parts, vitest) and `AudioBus` (`src/audio/audioBus.ts`). Times `t` are sim seconds; gains are linear 0..1 after distance, channel and master volume; positions are world meters.

- `audio('state')` returns:
  - `context: {state, created, sampleRate, time, gestureAtBoot, afterGesture}`: `state` is `running`, `suspended`, `closed` or `interrupted`. With no context yet (no user gesture) it says `suspended` with `created: false`, and the rest of the probe still works. `gestureAtBoot` says whether the page had a user gesture when the game loaded (a player's page: false); `afterGesture` whether the context was made after the first gesture (null: none made yet). Playwright's `page.evaluate` counts as a gesture, so scripts check these two instead of "no context yet".
  - `listener: {pos, forward, up}`: the rat's feet and the camera's view direction and up.
  - `loops: [{id, channel, gain, pan, distance, occlusion, cutoff, heard, send, pos}]`: every playing loop. `channel` is `ambience` for `amb_` ids, else `sfx`. `pan` -1 left to 1 right from the listener. `gain` is before occlusion; `occlusion` (P2B-014) is 0 open to 1 blocked by walls between the camera and the source (smoothed, 90 percent in 0.15 s), `cutoff` its low-pass (20000 Hz open, 700 blocked) and `heard` the gain after its drop (0 to -9 dB). `send` (P2B-013) is the reverb send (ambience 0.1, footsteps 0.3, impacts 0.35, voices 0.15, `sendFor` in `src/audio/reverb.ts`). Region ambience loops (P2B-012, channel `ambience`) also carry `key` (one id can play at several spots), `bed`, `fade` (the 0..1 fade envelope), `leaving` (fading out with the region it belonged to) and `region`; their `distance` and `pan` are from the mixer's listener, the camera.
  - `ambience: {region, listener: {pos, forward}}` (P2B-012): the region the mixer plays and its listener (the camera's position and horizontal view direction). After quit to title `region` is null and no ambience loop is listed.
  - `oneShots: [{id, t, gain, pos, surface?, file, skipped?, occlusion?, cutoff?, send}]`: one-shots of the last 5 s (`occlusion` and `cutoff` tested when a positioned one-shot started; sounds within 0.6 m of the rat are open). `surface` is the floor of a footstep. `file` true for a delivered file, false for the synthesized blip. `skipped: true` when the volume made it inaudible (nothing played).
  - `reverb: {space, wet, decay, ir, convolvers, maxConvolvers, fadeSec, fading, quality, lateBuilds, cached}` (P2B-013): the region's space (`none`: dry), the wet return level now (a straight line between the old and new level during a cross-fade: 1.0 s per region swap, 0.6 s into or out of a connector, none on Low), the RT60 measured on the IR playing, the IR (`low_shared` on Low), ConvolverNodes alive and the most at once since `audio('reverbResetPeak')`, and the IRs made in a swap instead of the build hook.
  - `occlusion: {raysLastFrame, maxRaysFrame, rays, frames, oneShots, oneShotsShort, msMean, msP95, msMax, tracked, interval, world}` (P2B-014): the ray schedule (at most 8 rays a frame) and its own CPU ms a frame since `audio('occlusion', {reset: true})`.
  - `music: {track, layers: [{id, gain}]}`: the track asked for (null: none) and its layers.
  - `meter`: the same as `audio('meter')`.
  - `muted`, `volumes: {master, music, sfx, voice, ambience}`.
- `audio('log')` returns `{events, dropped}` and clears the log (a ring of 2000; `dropped` counts events pushed out since the last call). Events: `{t, type: 'sfx:play', id, pos, gain, surface?, skipped?}`, `{t, type: 'loop:start' | 'loop:stop' | 'ambience:start' | 'ambience:stop', id, pos?, gain?}`, `{t, type: 'music:change', track, from}`, `{t, type: 'context', state}`.
- `audio('reverbOffline', {kind})` (P2B-013) renders a click through a space's IR in an OfflineAudioContext and resolves to `{rt60, tail40, irRt60}`; `audio('occlusion', {reset?})` returns the occlusion stats.
- `audio('meter')` returns `{rmsDb, peakDb, sec, samples, running}`: RMS and peak dBFS of the master bus over the last 1 s of audio, from an `AnalyserNode` after the master gain, polled every 50 ms on debug pages. Silence, no context or a suspended one read -120 (the floor). `sec` is the audio the reading covers.
- Harness: `browser.mjs` launches Chromium with `--autoplay-policy=no-user-gesture-required` (verify, shoot and every tool that uses `launch`), so the meter is real. It is a test launch option only: the game still makes no AudioContext before a user gesture.
- Negative controls: `mute=1` on the URL (verify: `NEZUMI_MUTE=1`) sets the master bus gain to 0, so `audio_probe` must fail its "above -90 dBFS" check; master volume 0 (`ui('setting', {path: 'audio.master', value: 0})`) must read under -80 dBFS.
- Scenario `audio_mix` (P2B-012, quick set for `src/audio/`): in ramen_kitchen (night, rain) the rat is placed by the fridge, then on the stove; the fridge hum, pot simmer and rain on the window are listed, each gain is its distance gain times the volumes, and the fridge and the pot are each at least 6 dB louder at their own spot. Ambience 0.35 halves every loop's gain, Ambience 0 reads under -80 dBFS; a swap to shotengai shows the cross-fade and the roof rain bed; quit to title leaves no loop.
- Scenario `audio_reverb` (P2B-013, Medium) and `audio_reverb_low`: den, ramen_kitchen, shotengai and back_alley answer with their space, wet level, IR and decay (within 20 percent of the RT60), ambience sends 0.1 and footsteps 0.3; the kitchen pipe trip goes vault > pipe > kitchen with the wet level falling monotonically (no step over 0.2 per 0.1 s), at most 2 convolvers (Low 1, the shared IR, no fade), no IR made in a swap; Medium: no frame over 40 ms of CPU round the hand over, and the offline render's kitchen tail is longer than the alley's (RT60 ratio within 25 percent of 1.4). A silence check after a sound now waits for the room's tail too (audio_mix: 2.2 s).
- Scenario `audio_occlusion` (P2B-014): the kitchen's dining cooler behind the noren wall and the arcade's ramen shop behind its front read above 0.7 behind the wall and below 0.1 in the doorway line (cutoff at least 4x apart); the night cook's steps behind the island are filtered; the alley TV and the den's kitchen above read occluded; on shotengai west at most 8 rays a frame and at most 0.2 ms of occlusion CPU a frame (printed with the frame probe's CPU).
- Scenario `audio_probe` (quick set for `src/audio/`): no context before the first gesture, a key press, the context runs; in the den the rat walks to a laid item (`region('debugItem')`) and picks it up with interact (the log has the footsteps with position and surface, and the pickup); the meter is above -90 dBFS while it walks and under -80 at master 0; then ramen_kitchen, shotengai (west) and back_alley each answer after 3 s of sim with the context running.

## Autopilot rules (anti-cheat for our own bot)

The autopilot proves a mission is completable by a player. So it must play by the same rules:

- It drives the **same input actions** a player uses (move, sneak, jump, interact, gnaw...). It never sets positions, never teleports, never disables or edits AI, never skips objectives.
- It may: read game state (AI positions, cones, objective targets), use the navmesh for path planning, wait, and run at `timeScale` up to 4.
- It follows a **solution script** per mission (`src/missions/solutions/Mxx.solution.ts`): an ordered list of steps such as `goto(anchor, {mode:'sneak'})`, `waitUntil(() => !guardSees('cook', 'shelf_gap'))`, `interact('capsule')`, `hideUntil(spot, until)` (walks to the spot's anchor, presses interact at the `hide:<id>` prompt, sends no input until `until` holds, presses interact to come out), `gnaw('rope_a')`, `cook({grade:'B'})`, `fight({style:'dodge_bite'})`. Solution steps are allowed to be smart, not omniscient-cheating.
- The cooking minigame and combat accept bot input through the same action layer (the bot presses at the right times by reading the minigame state).
- A mission "passes" when the bot completes it with zero hard fails. Detection is allowed if the mission design allows recovery.

If a mission is impossible for the autopilot, that is a real design bug until proven otherwise.

## Visual review rubric (verifier agent)

For each screenshot the verifier reads, check:

1. Not blank, not black, not a magenta/missing texture, not a WebGL error screen.
2. The camera is at rat height and not clipped inside geometry.
3. Lighting matches the mission's time and weather (night = moody with neon/sodium pools; day = pale overcast; flashback = sepia). **The rat, the floor around it and the next objective must be clearly visible in every shot, including night.** "Very dark" is a FAIL, never a placeholder look. `verify.mjs` enforces it with the light check below.
4. HUD present and readable (objective text, prompts) unless the shot is a cutscene.
5. Small-detail rule: there are small props near the rat.
6. No obvious z-fighting, floating props, giant or tiny scale errors (a door is a door from a rat's view).
7. Japanese text on signs is real Japanese from the word lists (not tofu boxes, not garbage).
8. Matches STYLE_BIBLE palette and mood.
9. Openings (Anmol, 2026-10-08): no clean rectangular hole cut into a wall anywhere. A gnawed wall hole is arch shaped with a rounded top, chewed irregular edges, crumbled plaster, exposed brick and debris at the threshold. Gaps under furniture keep their real shape but show real detail (leveling feet, vent grille, coils, dust, cables). Any opening interior has depth: textured surfaces, gnaw marks, ambient occlusion, a little light leaking in. A flat dark rectangle is a FAIL.
10. Rat tail: one smooth tapered tube, thick at the base and very thin at the tip, about body length, pinkish with a subtle ring texture. Visible bead segments, a uniform thickness or a blunt tip is a FAIL, on every rat variant.
11. Night lighting: bloom only on small emissives (bulbs, signs, pilot lights, screens). A large blown-out glow that washes out part of a night frame is a FAIL. Night reads as a dark scene with warm light pools (STYLE_BIBLE).
12. No debug overlay in game screenshots: the debug input box (bottom right, "input move look") must not appear unless the scenario asks for it (`showInput: true`, see Scenario options). Its presence in a mission, region or beat shot is a FAIL. Verify enforces it: the page hides the box (`verify=1`, `navigator.webdriver`) and a scenario that shows it without `showInput` fails.
13. Tight spaces (Anmol, 2026-10-08): in tunnels, under furniture and in gaps the camera never sits right against the rat. It keeps about 1.5 body lengths (0.3 m) from the rat; walls between camera and rat fade or dither instead of pushing the camera in. A frame where the rat fills most of the screen, or the view looks squished, is a FAIL.
14. Lens: no wide-angle look. Field of view 60 to 65 degrees (a little narrower when close, at most 68 when sprinting). No near-plane clipping: no cut-open walls, fur or tail at the frame edge.
15. Rat proportions: the rat looks the same in every shot. It is never flattened or stretched on one axis; squeezing shows as a pose (lower, longer, legs tucked, head first, ears back). Compare against an open-floor shot of the same rat; any squash is a FAIL.
16. Surface scale: textures read at real size from rat height. Huge colour blobs, stretched detail or strong fake bumps (normal map too strong) are a FAIL, as are colours outside the STYLE_BIBLE palette (no purple or teal blotches on a den floor).
17. Surface transitions (Anmol, 2026-10-09): at wall corners, edges, outside corners, climbing down and pipe or wire wraps the rat curves its spine through the corner like a chain; it never rotates as a rigid block. In a side-view frame sequence of a transition at least 3 frames show the body bent across the corner, no spine or tail joint bends more than about 35 degrees, the body root turns only a few degrees per frame (no snap), and no body part passes through the wall or surface. Feet sit on the local surface.

**Severity rule (Anmol, 2026-10-09):** fail a task only for (a) an acceptance criterion or enforced number that is not met, (b) a rubric problem a player would notice at normal play distance: visible at 1x in a game, mission, region or beat shot from the play or follow camera, or (c) a flaky or failing check. A cosmetic flaw that only shows at 2x or more zoom, only in a lab or gallery close-up, or only from a debug camera angle a player never gets, is NOT a fail: list it under POLISH (one line each, with the shot) so the orchestrator files it for the polish phase. When unsure whether a player would notice, say so and lean to POLISH for cosmetic issues and to FAIL for anything that breaks the body (parts through each other at play distance), readability or play.

Verifier output: `PASS` or `FAIL` with a numbered list of concrete problems and the screenshot paths that show them.

## Art bench (every delivered image in a real scene)

A check that an image works in the game, not only as a picture. The debug region `art_bench` (not part of the story) is a room corner: a 4 x 4 m floor patch with a wall along its back edge, lit by the normal lighting rig plus two wall sconces and a hanging bulb. Everything is drawn through the same registry, `SurfaceKit` and `src/data/materials.json` the real regions use, so a wrong tile size or a texture that stamps out a grid shows up here.

Run it: `node harness/bin/verify.mjs --only art_bench --no-build` (about 75 s, 317 shots plus 2 decal sheets, one page load) or as part of `--all` (scenario `art_bench` is `allOnly`, so `--quick` stays fast). `verify.mjs` fails if any ready image id (`assets.mjs stats`) has no shot and prints `art bench: N shots for X of Y ready ids`. All shots go through the light check like every other shot.

Shots are `harness/reports/shots/art_<id>_<view>.png`, labelled with the id, view and look in the top right corner:

| Kind | Views (look in the name) | What to judge |
|---|---|---|
| texture | `floor_rat`, `floor_high`, `wall_rat`, `wall_high`, each under `night` (night rain) and `day`; plus `prop` (on a cardboard box, crate, pipe, tatami mat, sack ...) when `materials.json` lists a prop | Obvious repeat or a stain that stamps a grid, tile size against the rat, texel density from rat height (camera 0.1 m) and from 1.5 m, normal map under the lamps, wet look |
| decal | `asphalt_night`, `concrete_night`, `asphalt_day`, and `wall_night`, `wall_day` for wall decals; `art_decals_sheet_night/day` shows all of them | Real size next to a rat, edges blend, not a sticker floating on top |
| icon | `hud` (HUD icons and gadgets: the real HUD chip and interact prompt builders from `src/ui/hud/parts.ts` at 40 px, with a 4x zoom), `grid` (gadgets and dishes: 72 px slots), `wardrobe` (card next to the 3D cosmetic on the rat, note says "no 3D item yet" when there is none) | Readable at real size, wardrobe icon shows the same item as the 3D cosmetic |
| portrait | `subtitle` (the real subtitle box over a game frame), `vs3d` (portrait card beside that character's 3D rat) | Face survives the 64 px square crop, matches the 3D variant |
| keyart | `title_panel` (the real title panel over the art), `card` (chapter card) | Nothing fights the UI text |
| backdrop | `sky_rat`, `sky_high`, under the look that matches (night, dawn, day, storm) | Reads as a sky behind a parapet |

Fresh uploads without a rebuild: `shoot.mjs`, `verify.mjs` and the dashboard `/play/` route serve `public/` before `dist/` (public holds only art, audio and `assets/manifest.json`; index.html and Vite's hashed JS/CSS exist only in dist and are still served from there), all with `Cache-Control: no-store`. After `ingest.mjs` replaces a file, the next shot or a refresh of `/play/` shows it. Rebuild only for code changes. To prove it: swap a file in `public/assets/textures`, take the same art bench shot before and after, and restore the file.

Frame one asset yourself (for an art review or a fix): `node harness/bin/shoot.mjs --region art_bench --eval "window.__nezumi.debug.region('artBench', {id: 'tex_concrete_wet', view: 'wall_rat_night'})" --out mine`. `view` is the framing plus the look (`floor_rat_day`), or only the framing with `look: 'day'`; without a view the asset's first view is used. `normal: 0` flattens the normal maps (what does the normal map add?), `{cmd: 'plan'}` lists every view. To run only part of the bench: `node harness/bin/shoot.mjs --url "index.html?debug=1&bench=tex_" --script harness/verify/scripts/art_bench.js` (the filter is an id prefix). Scales live in `src/data/materials.json`: if only the tile size is wrong, fix that number, not the image.

UI sizes are CSS pixels at the 1280 x 720 shot size (`UI_SIZES` in `src/world/artBench/plan.ts`): HUD icon 40, inventory slot 72 with a 64 icon, wardrobe card 176.

## Movement feel and rat anatomy (mentor, 2026-10-08)

- Scenario `move_feel` (script `harness/verify/scripts/move_feel.js`) plays every station of the debug region `move_course` through `debug.input` only, reads `debug.region('moveMetrics')` and writes each measured value to `scenarios.move_feel.metrics`. It FAILS any value outside `harness/verify/move_targets.json` (the ranges from TECH.md "Movement feel"). A verifier quotes the measured numbers, not only the pass.
- Frame sequences: scenarios `move_seq_<move>` shoot 6 frames per move at `timeScale(0.25)` from the `side` and `three_quarter` course poses (`seq_<move>_<pose>_<n>.png`). The verifier Reads every frame of a sequence it judges: the pose reads (flip, roll, pull up, swing), the camera does not bob on a plain jump, nothing clips. The `move_seq_camera_*` sequences use the pose `follow` (the game's own follow camera, `seq_camera_<move>_follow_<n>.png`): `camera_jump` (the horizon and the wall marks stay put while the rat jumps), `camera_follow` (walk forward, then hold right: the camera swings round behind the rat, the rat turns once and runs straight) and `camera_back` (sprint holding back: the rat turns round, the camera swings behind it one way). Scenario `camera_walls` shoots `camwall_<n>.png` at the top of a jump next to six walls and fails when the camera touches geometry.
- Rig (P2-051): scenario `rat_anatomy` FAILS any variant whose `debug.region('anatomy', {variant})` is outside GAME.md "Rat anatomy" (bones, 60k triangles, 3 draw calls, 4 influences, tail 0.9 to 1.1 BL and tip 20% or less) and shoots `rat_anat_<variant>_tail`, `_side`, `_three_quarter`, `_run_side`; `rat_tail_seq` shoots 6 frame tail sequences (`rat_seq_tail_run_side_<n>`, `_turn_top_wide_<n>`, `_climb_side_<n>`) and fails if the 13 verlet points drift in length, the tail does not lag while running or its shape does not change.
- Rat anatomy: `rat_lab` measures foot slide per planted step, spine yaw in turns, gallop back flex and rear up eye height (`debug.region('anatomy', {...})`, numbers in GAME.md "Rat anatomy") and shoots sequences of walk, run, jump, land, climb, wire balance, squeeze and rear up from the side and three quarter (`rat_seq_<move>_<pose>_<n>.png`). Fail on foot slide over the limit, a spine that does not bend in turns or the gallop, or any body part passing through another.

## Perf probes

`verify.mjs --all` runs `__nezumi.debug.perf(5000)` in each region's heaviest scenario (listed in `harness/verify/scenarios.json` with `"perf": true`). If the browser fell back to software WebGL (SwiftShader), perf numbers are recorded but not judged (`perfJudged: false`). Budgets come from TECH.md.

Frame time (P2-118): every perf block has `cpuMs` and `gpuMs` (p50, p95, max in ms, `src/debug/frameProbe.ts`), `gpuNote` (why the GPU timer is unavailable, or how many results a disjoint event dropped) and the verdict `frameGate` (ok, warn, fail), `frameP95Ms` and `frameBound` (cpu or gpu). The gate (`harness/bin/perfgate.mjs`, rules in TECH.md "Performance budgets"): the larger p95 of CPU and GPU over 16.6 ms warns; CPU p95 over 22 ms FAILS after one re-measure (`firstP95Ms`); GPU p95 over 22 ms FAILS only when frames drop (rAF p95 over 22 ms or fps under 45) or with `NEZUMI_PERF_STRICT=1`, else it warns as GPU overlap; fps under 45 FAILS. Each block also has `load` ({avg1, cores, before, after}, `os.loadavg()`), `strict` and `frameReason`; over 1 load per core a fail is downgraded to a "not judged: machine loaded" warning (never with the slow frame control on). `avgFps` and `p95FrameMs` (the rAF interval) stay as secondary columns. `--only` measures every picked perf scenario (not only the DPR 2 ones); `--quick` measures none. The run ends with a FRAME TIME table, `report.perfSummary` holds the same rows, the sweep summary has `perf` per scenario, and the dashboard overview shows the newest run that measured them. Negative control: `NEZUMI_SLOW_FRAME_MS=25` (a 25 ms busy loop in every frame) must fail the gate.

Stable GPU cost (P2B-102): after the 5 s window every perf block also gets `gpuCost` ({ms, perFrameHi, fixedMs, spread, pairs, lo, hi, reps}, or {error}), measured by `harness/bin/gpucost.mjs` (TECH.md "Performance budgets"): ms per frame with the GPU saturated and at full clock. When present it is the gate's GPU number (`frameP95Ms` with `frameBound: gpu`), the raw `gpuMs` stays in the block and in the FRAME TIME table (`gpu cost` column next to the raw triple, `report.perfSummary.<scenario>.gpuCost`). It adds about 5 s per perf scenario; `NEZUMI_GPU_COST=0` skips it. Compare GPU cost between builds only with `gpuCost.ms`: the raw p95 swings 12 to 20 ms on one build. `lookproof --perf <set>` writes it per row and prints the change against `perf_before_v2.json` (`--base <set>` for another one); a row waits until the load is under 2 and no verify, shoot, sweep or flakecheck run is going.

Each perf block in `latest.json` also has (additive): `textureMB` (estimated resident texture memory), `glTextures` (live GL texture objects with storage), `renderbufferMB` (depth and multisample renderbuffers, not counted in `textureMB`) and `textureTop` (the five biggest textures, `MB WxH`). `textureMB` is not a guess from `renderer.info`: `src/debug/textureMemory.ts` (installed first thing when the URL has `?debug`) wraps the WebGL2 calls that allocate or free texture storage (`texImage2D/3D`, `texStorage2D/3D`, `compressedTexImage2D`, `copyTexImage2D`, `generateMipmap`, `deleteTexture`) and sums width x height x depth x bytes per pixel for every live level and cube face, so mip chains (about 1.33 x the base level) are counted from the levels actually allocated. Render targets (post stack, planar puddle reflection, shadow maps, PMREM environments) are textures and are included, canvas and signage textures too. RGB8 is counted as 4 bytes (drivers pad it); the drawing buffer itself is not counted. It is an estimate of what the driver holds, not a driver query. The number is taken at the end of the perf scenario, so it is the resident set for that region and quality. The `--all` console line prints it (`52 fps, 177 MB tex`) and a value above 256 MB in a scenario without `budgetMB` is printed as `WARN texture memory ...` and added to `report.warnings`; in a scenario with `budgetMB` (the DPR 2 ones) it fails the scenario. Budget basis (P1-024): the budget is judged at device pixel ratio 2 in a 1280x720 CSS window (a Retina Mac), where medium draws 1920x1080 and high 2560x1440. Scenarios `den_medium_dpr2`, `den_high_dpr2` and `street_high_dpr2` (allOnly, `dpr: 2`, `budgetMB`) measure that footprint and FAIL when medium is over 256 MB or high over 384 MB (every perf scenario also runs perf under `--only`). Scenario field `dpr` sets `deviceScaleFactor`, and `shoot.mjs --dpr 2` does the same for ad hoc shots. Measured at DPR 2: den medium 220 MB (was 268), den high 304 MB (was 390), street high 269 MB (was 356). `renderbufferMB` (depth buffers, not in `textureMB`) is 11 MB medium and 25 MB high there. Older numbers, measured at 1280x720, device pixel ratio 1: test_street 177 MB medium and 215 MB high, den 210 MB medium and 250 MB high (close to the budget), art bench and test room 105 MB medium. A real 1080p window at pixel ratio 1.5 makes the post targets bigger, so treat den high as the number to watch.

## High quality street

Scenario `test_street_high_night_rain` (`allOnly`, `quality: high`) loads the street at night in rain and shoots the planar puddle reflection from three viewpoints: `test_street_high_night_rain` (the `puddle` pose, rat height), `_high` (a raised overview) and `_side` (low from the right). The mirrored vending machine, caution sign and cans must be visible in the puddle in the rat height shot; the medium shot of the same pose (`test_street_night_rain` area) only shows a dim environment reflection. `test_street_night_rain` itself now also takes `_high` and `_side` alternate shots, so the three viewpoint rule is covered by `verify.mjs` for the street; it returns the camera to the `default` pose before its perf probe. The scenario throws if the page was not loaded with `quality=high`.

## Final gate

`node harness/bin/task.mjs gate --final` prints `ALL GATES PASSED` only when:

- every phase in the backlog is `done`,
- the latest full report (`verify.mjs --all`) is newer than the last commit to `src/`, has zero console errors, and shows every counted mission with `ok: true`: the 30 core missions plus any side job that is `side_ready` or has a solution file (docs/CORE_30.md, `harness/bin/missionset.mjs`; a phase gate counts the same set from M01 to the phase end),
- no task is `blocked`.

## Light check (automatic)

At the end of every `verify.mjs` run, each screenshot taken by scenarios and missions is measured with `harness/bin/lightcheck.mjs` (`checkShots`, `shotsFromReport`, `LIMITS`). The report gets an additive `visibility` map: `{ "<shot path>": { mean, dark, verdict, from } }`, verdict `ok`, `WARN`, `FAIL` or `dark-ok`.

- FAIL (mean luminance below 0.06 or more than 70% near-black) fails the run, listed as `FAIL too dark: <shot>`. Exception: a scenario with `"darkOk": "<reason>"` in `scenarios.json` is `dark-ok`; a single shot dark on purpose (a frame held half way to black) is listed in the scenario's `"darkOkShots": { "<file>.png": "<reason>" }` and only that shot is `dark-ok` (P2-177, `caught_flow_fade.png`).
- WARN (mean below 0.09 or more than 55% near-black) prints `WARN too dim:` and does not fail. Verifiers should still look at WARN shots and report them.
- Run it alone on the latest report: `node harness/bin/lightcheck.mjs` (prints `LIGHTCHECK: OK` or `FAIL`), or on files: `node harness/bin/lightcheck.mjs a.png b.png`.
- Numbers and the lighting rules behind them: STYLE_BIBLE.md, "Readability floor".
- A dim night cutscene shot (P7-097) is lifted in its data, render only: `ShotDef.grade` (a `GradeLift`: toe and gain layered on the region's grade, so its tints stay), e.g. `"grade": {"gain": [1.15, 1.15, 1.15], "toe": 0.16}`. The end card lifts the paused scene behind it (`END_CARD_LIFT`) over a pinned frame (`RegionRuntime.pinEndCamera`, `END_CAMERA`), so `<Mxx>_end` shots repeat run to run. Try a lift live with `region('grade', {lift})` and an end frame with `region('endCamera', {pitch, yawOff})`. Gameplay shots are never lifted this way: a dark gameplay view needs light in the region.
- Stills that must show the HUD toast (wall clock, 1.5 s): `ui('toastHold', {on: true})` before the event keeps the toast up once shown, `{on: false}` lets it go (like the caught flow's `retryHold`).

### Frame sequence contact sheets (`seqsheet.mjs`)

`node harness/bin/seqsheet.mjs [--report harness/reports/latest.json] [--scenario move_proof] [--shots <dir>] [--out <dir>]` redraws the contact sheets of a `move_proof`, `move_seq_*` or other `{sheets: true}` scenario from its report, without running the game again: one PNG per move, one row per preset or pose, a header with the frame times, a label column with the row's own numbers, and an optional plot strip (top down paths or a value over time). In a scenario, the browser step `{sheets: true}` draws every sheet the page script returned in `summary.sheets` into the shots folder. Sheet spec and options: the header of `harness/bin/seqsheet.mjs`. Read the sheets (downscaled to about 1600 px) instead of each frame.

- Framing rule (2026-10-10, P2-151 verifier): "rat inside the central 70%" means the rat box middle stays within 0.15 to 0.85 of the screen height and no edge cuts the body (move_feel cam_framing uses the same rule).
