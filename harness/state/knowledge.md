# Knowledge

Short, durable facts builders learned the hard way (gotchas, environment quirks, conventions that emerged). Keep under 150 lines; the planner consolidates it at each phase gate. Read before starting any task.

- Rapier compat must be initialised (`await RAPIER.init()`) before creating any world.
- Wrap every localStorage access in try/catch; artifacts and private windows can throw.
- Verification fails on any console error, so no console.error for expected situations (missing optional asset files are expected).
- `npm run assets:sync` runs `harness/bin/sync-ids.mjs` and rewrites `src/assets/ids.generated.ts`; run it after every `assets.mjs add`.
- tsconfig has `noUncheckedIndexedAccess` and `noUnusedLocals`: array indexing returns `T | undefined`.
- `window.__nezumi` must set `ready = true` or verify.mjs boot step times out (45 s); only installed with `?debug=1`.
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

