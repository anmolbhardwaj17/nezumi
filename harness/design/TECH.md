# NEZUMI: Technical Architecture

Builders follow this. If a decision here turns out wrong, change it through `harness/state/decisions.md` (date, decision, why) and update this file in the same commit.

## Stack (decided)

| Concern | Choice |
|---|---|
| Language / build | TypeScript (strict), Vite. `vite.config.ts` sets `base: './'` so `dist/` works from any path (the dashboard serves it at `/play/`). |
| Rendering | three (latest), pmndrs `postprocessing` (bloom, vignette, SMAA, LUT, noise) |
| Physics | `@dimforge/rapier3d-compat` (WASM, init once before world creation). Kinematic character controller for all walkers. |
| Navigation | `recast-navigation` + `@recast-navigation/three` (navmesh per region, crowd optional). Separate navmeshes for human-size agents and rat-size agents where needed. |
| Audio | `howler` (sfx, music, voice, spatial via pannerAttr) behind our own `AudioBus` wrapper. |
| Fonts | `@fontsource/noto-sans-jp`, `@fontsource/rajdhani` (bundled, no CDN) |
| Tests | `vitest` for logic. Playwright (in `harness/bin/`) for in-browser verification. |
| UI | DOM overlay with plain TS + CSS (no framework). Keep it in `src/ui/`. |

Do not add a game engine, ECS framework or UI framework without a decision entry.

## npm scripts (must exist after P0)

- `dev`: vite dev server (port 5173)
- `build`: `tsc --noEmit && vite build`
- `typecheck`: `tsc --noEmit`
- `test`: `vitest run`
- `verify`: `node harness/bin/verify.mjs`
- `assets:sync`: regenerates `src/assets/ids.generated.ts` from `harness/requests/*.json`

## Source layout

```
src/
  main.ts                 boot: init Rapier, fonts, renderer, then title screen
  core/                   loop (fixed 60 Hz physics, variable render), time (timeScale), events (typed bus), input (actions), rng (seeded)
  render/                 renderer, post stack, lighting presets, weather, materials (wet variants), quality presets
  assets/                 registry (getTexture/getAudio by id), placeholders (procedural), ids.generated.ts
  world/
    prefabs/              procedural prop builders (crate, can, pipe, shelf, stool, vending machine, bicycle, sign, ...)
    signage/              canvas text textures (Japanese/Latin), curated word lists
    regions/              one folder per region id (den/, ramen_kitchen/, ...) each exporting a RegionModule
    regionManager.ts      load/unload/stream regions, anchors lookup
  actors/
    player/               rat controller, verbs, stamina, carry, cosmetics sockets
    rat/                  procedural rat mesh + animation (shared by player, clan, Dobu-kai)
    cat/  human/  crow/   meshes + animation
    ai/                   perception, detection meter, state machine, archetypes, bosses
  systems/                stealth (noise, light sampling), hiding, interact, gnaw, cooking (minigame), combat, gadgets, hitch, swim, checkpoints
  missions/
    runtime/              objective graph engine, triggers, mission state, results
    defs/                 M01.ts ... M50.ts (each imports missions.json entry + adds logic)
    solutions/            M01.solution.ts ... (autopilot routes, see VERIFY.md)
  narrative/              dialogue runner, cutscene sequencer (camera rails + subtitles + voice ids)
  meta/                   save (localStorage, versioned), progression, shop, wardrobe, settings
  ui/                     hud/, menus/, dialogue/, cooking/, results/, styles.css
  debug/                  window.__nezumi API, overlay, perf probe, autopilot driver
  data/                   runtime JSON copied or imported from harness/data (missions, regions, items, signage words)
```

## Core contracts

### RegionModule

```ts
export interface RegionModule {
  id: string;                                   // matches regions.json id
  build(ctx: BuildContext, variant: RegionVariant): Promise<BuiltRegion>;
}
export interface RegionVariant { time: 'night'|'dusk'|'dawn'|'day'; weather: 'clear'|'rain'|'heavy_rain'|'storm'|'fog'; era: 'present'|'past'; }
export interface BuiltRegion {
  root: THREE.Object3D;
  colliders: ColliderDesc[];                    // static Rapier colliders
  navSources: THREE.Mesh[];                     // meshes fed to recast
  anchors: Record<string, THREE.Vector3 | { pos: THREE.Vector3; yaw: number }>;  // names from regions.json, e.g. 'hatch', 'stove'
  hideSpots: HideSpot[]; climbables: Climbable[]; squeezeGaps: SqueezeGap[]; gnawables: Gnawable[];
  lights: THREE.Light[]; ambience: AmbienceSpec[];   // looping sfx ids with positions
  links: RegionLink[];                          // portals to other regions (for streaming)
  dispose(): void;
}
```

Regions are built from prefabs in code. Every anchor listed for the region in `regions.json` must exist (unit test checks this). Regions load via dynamic `import()` so each is a separate chunk.

### Region streaming

`regionManager` keeps the current region, preloads the next region named by the mission's objective graph, and disposes regions not needed by the mission (geometry, materials, textures through the registry ref-count, colliders, navmesh). Transitions happen at `links` (a pipe, a door gap, a drain) with a short fade or a continuous walk-through if both regions fit the budget.

### Missions

`missions.json` (in `harness/data/`) is the design contract. Runtime mission definitions in `src/missions/defs/Mxx.ts` export:

```ts
export const mission: MissionDef = {
  id: 'M07', regions: [...], start: {region, anchor}, checkpoints: [...],
  objectives: ObjectiveNode[],                  // graph: reach | collect | deliver | cook | escort | survive | defeat | timer | tail | gnaw | hide_until | talk | cutscene
  actors: ActorSpawn[],                         // AIs with archetype, patrol route (anchor names), perception overrides
  pickups: { cheese: AnchorRef[3], ingredients?: ..., parts?: ... },
  optional: OptionalObjective,
  onEvent?(e: MissionEvent, api: MissionApi): void   // unique logic
};
```

Every mission must have a matching `solutions/Mxx.solution.ts` (see VERIFY.md).

### Assets

- All textures, images and audio are referenced by **id** only (`getTexture('tex_wall_tile_grimy')`, `audio.play('sfx_rat_step_tile')`).
- `src/assets/ids.generated.ts` is generated by `npm run assets:sync` from `harness/requests/assets.json`, `sfx.json`, `music.json`, `voice.json`, so a missing id is a type error.
- At runtime the registry reads `public/assets/manifest.json` (written by `harness/bin/ingest.mjs`). If an id has no file yet, the registry returns a **procedural placeholder** built from the request's `placeholder` hint (base color, pattern: noise/tiles/planks/bricks/stripes, scale). Placeholders must look intentional (dark, gritty, on-palette), never magenta checkerboards in normal play.
- Rigged character models (P2-042): kind `model`, ids `model_human_<archetype>`, delivered as `.glb` (manifest `models`, files in `public/assets/models/`, at most 25k triangles and 3 materials, humanoid skeleton). The game uses one when listed and falls back to the procedural human otherwise. See docs/ARCHITECTURE.md (Rigged GLB humans).
- A builder who needs a new asset adds a request with `node harness/bin/assets.mjs add ...` (see that file's help). The art-director turns intents into full prompts later.

### Audio

`AudioBus` channels: master, music, sfx, voice, ambience. `sfx(id, {pos?})`, `voice(id)` (returns duration, used by dialogue to time subtitles; if no file, duration is estimated from text length), `music(id, {layer})`, ambience loops per region. Missing files: sfx plays a soft synthesized blip with pitch derived from the id hash; voice is silent (subtitles still show).

### Save

`localStorage` key `nezumi.save.v1` (wrap every access in try/catch; fall back to in-memory). Stores: mission progress and best results, cheese, owned and equipped cosmetics, gadgets and upgrades, settings, current buff. Schema versioned with migrations.

### Input

Action layer: `move`, `look`, `sprint`, `sneak`, `jump`, `interact`, `gnaw`, `squeak`, `gadget`, `dodge`, `attack`, `pause`, `ui_*`. Bindings for keyboard/mouse and gamepad. Pointer lock on click. Design so touch (virtual stick + buttons) can be added as another device without touching gameplay code.

## Performance budgets (medium preset, 1080p, M1 MacBook Air class)

- 60 fps target, 16.6 ms frame; never below 45 fps in verify perf scenes.
- Draw calls < 250, triangles < 600k, textures resident < 256 MB.
- High preset budget (P2-002): draw calls under 500 and triangles under 1.0 M, judged at DPR 2 in the `quality: high` perf scenarios (`den_high_dpr2`, `street_high_dpr2`); `verify` FAILS above it. High gets more than medium because the planar puddle pass draws the scene twice. Medium stays 250 and 600k (verify warns). Measured on an idle M2 Pro on AC power: den medium 189 calls, 349k triangles, 60 fps; den high 459 calls, 861k triangles, 60 fps.
- Frame rate floor: every perf scenario must average at least 45 fps (one automatic re-measure before it counts). It is judged only on a real GPU (not software GL) and each perf block records the power source and battery percent (`pmset -g batt`), because a battery run throttles the GPU (27 to 30 fps was seen on battery at 15 percent).
- Texture memory is judged at devicePixelRatio 2 (a Retina Mac, the real player setup) in a 1280 x 720 CSS window: medium under 256 MB, high under 384 MB (`verify --all` fails above these). Measured (MB, before then after P1-024): den medium 268 then 220, den high 390 then 304, street high 356 then 269. The post targets scale with pixels, so each preset also caps drawing buffer pixels (`maxPixels`: medium 3.2 M, high 6.2 M, which only bites in windows larger than about 1500 x 1000 CSS) and the post stack avoids waste: no SMAA depth textures, no depth buffer on the output target, R11G11B10F bloom targets, RG8 SMAA edges.
- Use InstancedMesh for repeated props, merge static geometry per region, LOD or culling for far props, shadows only from the key light with a tight frustum.
- Low preset: no post except tone mapping, half-res shadows, fewer rain streaks. High: SMAA, planar puddle reflections on hero puddles.

## Conventions

- Strict TS, no `any` without a comment. Small modules. Pure logic (detection math, objective graph, cooking scoring, save migration) gets vitest tests.
- No `console.error` in normal play; verification fails on any console error.
- Deterministic where it matters: seeded RNG for prop scatter so screenshots are stable between runs.
- Every region and mission must be runnable directly from the debug API (`__nezumi.debug.startMission('M07')`).
- Commit messages: `[TASK-ID] short title`.
