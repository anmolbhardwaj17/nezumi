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
