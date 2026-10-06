# Knowledge

Short, durable facts builders learned the hard way (gotchas, environment quirks, conventions that emerged). Keep under 150 lines; the planner consolidates it at each phase gate. Read before starting any task.

- Rapier compat must be initialised (`await RAPIER.init()`) before creating any world.
- Wrap every localStorage access in try/catch; artifacts and private windows can throw.
- Verification fails on any console error, so no console.error for expected situations (missing optional asset files are expected).
- `npm run assets:sync` runs `harness/bin/sync-ids.mjs` and rewrites `src/assets/ids.generated.ts`; run it after every `assets.mjs add`.
- tsconfig has `noUncheckedIndexedAccess` and `noUnusedLocals`: array indexing returns `T | undefined`.
- `window.__nezumi` must set `ready = true` or verify.mjs boot step times out (45 s); only installed with `?debug=1`.
- Import only `@fontsource/noto-sans-jp/japanese-<weight>.css` (one file); the plain `<weight>.css` pulls 124 slices into dist.
- Game state changes go through `Game` (src/core/game.ts); fixed-step logic must use `game.addSystem`, never read `performance.now()` for gameplay.
- `debug.setCamera` sets `world.manualCamera` so the scene stops driving the camera; clear it when real camera rigs land.
- GL backend on this Mac: hardware Metal via ANGLE (Apple M2 Pro, `gl.software: false`), so fps/perf numbers from verify --all are meaningful. If a report ever shows `software: true` (SwiftShader), perf is not judged.
- `shoot.mjs --eval "<expr>"` prints `eval <expr> => <json>`; separate several with `;;`. Scenario steps `{waitFor, timeout}` poll a JS expression (used by test_scene to wait for the scene change).
- Textures from `getTexture(id)` are shared and ref-counted; `repeat` is texture-level, so set it only for single-use ids (or scale UVs in geometry). Always pair with `releaseTexture(id)`.
- Placeholder pixels come from `makePlaceholderPixels` (pure, no DOM); after `assets.mjs add` run `npm run assets:sync` or the ids.generated sync test fails.
- Gameplay reads actions via `InputManager` (`down/pressed/released/axis`), never raw keys; `pressed` and accumulated `look` persist until `endStep()` (late system), so read them in fixed steps. Use `onPress` for UI and pause (fires in `poll`, works while paused).
- `debug.input(action, value)` values are held until released; a set-then-release between frames still registers one press (SourceLatch). `look` injected is a rate in rad/s. Axis conventions: move.y +1 forward, look.y +1 down.
- Headless Chromium denies pointer lock silently; `attachPointerLock` swallows it. Mouse look only counts while `document.pointerLockElement` is set.
- Render: three only tone maps when drawing to the screen, so the post path needs `ToneMappingEffect` (ACES) while the low preset uses `renderer.toneMapping`; `renderer.info.autoReset` is false and `RenderSystem.render` resets it so multi-pass frames report real draw calls.
- Render: `material.envMapIntensity` is ignored for `scene.environment`; wettable and metallic materials get `envMap` assigned explicitly by `setWetness`.
- Render: pmndrs `Reflector` assumes a plane in local XY with normal +Z; rotate the mesh by -90 degrees on X and bake any yaw into the geometry (setting `rotation.y` afterwards tilts the plane).
- Render: bloom is luminance threshold based (emissive intensity above about 1 blooms); give signs `emissiveIntensity` 2 to 5 and keep lit surfaces under the threshold.
- Rat scale lights: a wide shadow box makes can-sized shadows blocky; keep `shadow.halfSize` near 5 m or follow the player.
- Bash gotcha for builders: never run `cat > file` without a heredoc (it blocks on stdin and hangs the tool); zsh does not word-split `$var` in `set -- $var`.

- shoot.mjs runs --keys before --camera and waits for a scene change; scenarios.json accepts "quality" (URL param). Perf scenarios should stay on medium.
- Signage: `await ensureSignageFonts()` (src/world/signage/draw.ts) before drawing any canvas text, or Noto Sans JP silently falls back to a system font; region `build` may be async so it can await it.
- Signage: every sign text must be in `src/data/signage/words.json`; words.test.ts also parses the bundled .woff cmap to prove every word-list glyph exists in Noto Sans JP 700 (no tofu); test_street.signs.test.ts checks placed signs.
- Signage: glow comes from `emissiveMap` (neon) or shared map (box) scaled by a Practical, so day/night follows `look.lighting.practicals`; neon day face is a separate greyed canvas. Each sign is 2 draw calls (frame box plus face), posters and stickers 1.
- Dashboard: runs on 4477 as a plain node process (not auto-restarted); `/play/` serves the current `dist/`, so run `npm run build` first. After editing `dashboard.mjs`, kill only the PID listening on 4477 (`lsof -ti :4477` also lists browser clients, use `lsof -nP -iTCP:4477 -sTCP:LISTEN`) and restart with nohup.
- `shoot.mjs --url` takes a path for its own dist server (e.g. `index.html?debug=1`), not a full URL; use `--play` to check the dashboard `/play/` route.
- Render: puddles use per-vertex alpha (color itemSize 4, vertexColors) for a soft edge and MeshPhysicalMaterial specularIntensity 0.3 so point-light specular cannot clip; split a region light and its emissive panel into separate Practical entries when the light must go dark in day (vending machine light minOn 0.04, panel 0.45).
- Verifiers and builders must not stop the dashboard on 4477; it is Anmol's long-running view. If you start a second one, use another port or leave the original running.
- Physics: Rapier KCC `computedGrounded()` stays true up to about 5 cm above a surface (too generous for a 9 cm rat); RatController derives grounded from the vertical move being changed (blocked, snapped or stepped) and applies gravity every step so standing still keeps producing that signal.
- Physics: Rapier compat inits fine in vitest (Node), so step/wall/slope tests use the real engine (src/physics/ratController.test.ts); call `await initRapier()` in `beforeAll`.
- Physics: kinematic bodies commit their new position only in `world.step()`, so order is controller.step (queues translation), then physics.step, then read the position. `vitest` hides console.log output; throw an Error with the data when debugging.
- Physics: `debug.colliders(true)` draws depth-test-off wireframes; the Rapier gizmo axes at the rat are the kinematic body, not a bug.
- Rat model: positive leg angle swings the foot backward, positive pitch tips the nose down; model faces +z and +x is the rat's left. Rig is scaled by `params.scale` on `rig`, owner positions `object` (feet on the floor).
- Rat model: skinned parts must be built in the rest pose in model space; bones have identity rotation at rest, so bone local position = rest world minus parent rest world (see `REST` in ratModel.ts).
- Rat tail verlet runs in world space and its rest targets are clamped to the floor, otherwise the lag metric is dominated by ground contact.
- Rat lab stills: `debug.region('hero', {..., steps: N, hold: true})` simulates N fixed steps then freezes the lab, so screenshots are repeatable; shoot/verify steps use `{call:'region', args:[cmd, opts]}`.
- Rat lab lights follow the camera and scale with distance squared; keep it that way or close-ups go black and lineups blow out.
- Camera: `CameraRig` (src/actors/player/cameraRig.ts) sweeps a sphere from the pivot with `PhysicsWorld.castSphere` (filter `cameraQueryGroups`, world colliders only, `stopAtPenetration` false so a rat a few mm from a wall does not report a hit); every frame the final smoothed arm is re-swept, so smoothing can never put the camera in geometry.
- Camera: a camera sphere of 0.04 m is needed for the 0.02 near plane (corner distance 0.035); when hemmed in the rig switches to 0.022 m and near 0.01 (`state.near`, applied in `applyTo`), so always call `rig.applyTo(camera)` rather than copying position yourself.
- Camera: view pitch = `lookUp (0.3) - elevation`, so the default (elevation 0.16) tilts slightly up; the rat sits in the lower third and walls tower. Never use `camera.lookAt` for the follow rig.
- Debug: `debug.region('cameraPlace', {feet, yaw, pitch})` puts the rat and settled camera anywhere; `region('cameraInfo')` returns `clear` (false if the camera sphere or the rat-to-camera line touches the world); `region('cameraSettings', {sensitivity, invertX, invertY})`; `region('cameraShot', {pivotOffset, lookAt, weight, distance} | {clear:true})` for cutscene framing.
- Scenario `eval` steps are wrapped as one expression, so statements need an IIFE: `(() => { ...; })()`. Injected `look` is a rate in rad/s, so look checks compare ratios over a held duration, not exact angles.
- macOS `sed -i` needs a suffix argument (`sed -i ''`); do file edits with python or the Edit tool.
