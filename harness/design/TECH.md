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
  balanceLines?: BalanceLine[];                 // P2-061 wires, ropes, chopsticks, pipes: { id, points (centre polyline, world m),
                                                //   radius 0.002 to 0.03, surface, slack? (rope sway, at most 0.03 m) }; add its collider too
  lights: THREE.Light[]; ambience: AmbienceSpec[];   // looping sfx ids with positions
  links: RegionLink[];                          // portals to other regions (for streaming)
  dispose(): void;
}
```

Regions are built from prefabs in code. Every anchor listed for the region in `regions.json` must exist (unit test checks this). Regions load via dynamic `import()` so each is a separate chunk.

### Region streaming

`regionManager` keeps the current region, preloads the next region named by the mission's objective graph, and disposes regions not needed by the mission (geometry, materials, textures through the registry ref-count, colliders, navmesh). Transitions happen at `links` (a pipe, a door gap, a drain) with a short fade or a continuous walk-through if both regions fit the budget. As built (P2-076): a link listed in `src/world/connectors/defs.ts` is a playable connector region (kit in `src/world/prefabs/connectors/`): the next region builds and its shaders, textures and buffers get ready in the background (`RenderSystem.precompile`) while the rat crosses it, and the exit hands over with a short fade and no frame over 100 ms; no loading screen. Scenario `connector_kitchen_pipe`.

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

Every core mission, and every side job once it is added back, must have a matching `solutions/Mxx.solution.ts` (see VERIFY.md "Final gate").

### Assets

- All textures, images and audio are referenced by **id** only (`getTexture('tex_wall_tile_grimy')`, `audio.play('sfx_rat_step_tile')`).
- `src/assets/ids.generated.ts` is generated by `npm run assets:sync` from `harness/requests/assets.json`, `sfx.json`, `music.json`, `voice.json`, so a missing id is a type error.
- At runtime the registry reads `public/assets/manifest.json` (written by `harness/bin/ingest.mjs`). If an id has no file yet, the registry returns a **procedural placeholder** built from the request's `placeholder` hint (base color, pattern: noise/tiles/planks/bricks/stripes, scale). Placeholders must look intentional (dark, gritty, on-palette), never magenta checkerboards in normal play.
- Rigged character models (P2-042): kind `model`, ids `model_human_<archetype>`, delivered as `.glb` (manifest `models`, files in `public/assets/models/`, at most 25k triangles and 3 materials, humanoid skeleton). The game uses one when listed and falls back to the procedural human otherwise. See docs/ARCHITECTURE.md (Rigged GLB humans).
- Full screen art (P2-080): `ingest.mjs` upscales `keyart` and `backdrop` files once from the original to 2560 wide (lanczos3, a gentle unsharp with no halos) at WebP quality 94, each under 1.5 MB; textures and the other kinds keep their target size and quality 85. The title and chapter cards draw key art with `src/ui/keyart.ts` (object-fit cover, slow drift, vignette, grain, no scanlines).
- Normal maps (P2-072): `ingest.mjs` bakes a texture's normal map from its luminance at strength 1.2 (was 2.5, which made every grain and stain a deep wet bump); a request can set `target.normalStrength` (0.3 to 3) or one run can pass `--normal-strength <n>`. In game, `materials.json` `normalScale` scales it again per texture (default `DEFAULT_NORMAL_SCALE` 0.25, ground textures 0.3 or less, the den concrete 0.12) and `SurfaceKit.surface({ normalScale })` can override it for one material. Rubric 16 in VERIFY.md: real size detail, faint bumps, palette colours.
- Roughness maps (P2B-008): `ingest.mjs` packs a roughness field into the alpha of every texture's normal map (no extra texture: the normal map was already RGBA, so texture memory is unchanged). The field comes from the delivered albedo (`src/assets/roughnessField.ts`: luminance, edge wear, a per material `roughnessRange`, `roughnessInvert`, `roughnessContrast`, `roughnessEdge` in `src/data/materials.json`; the mean is the material's `roughness`). The normal map's colour is never re-encoded: the field goes into the file's lossless alpha chunk (`harness/bin/webpalpha.mjs`), and re-running gives the same bytes. After changing a material's roughness numbers run `node harness/bin/ingest.mjs --roughness --id <id>` (`roughnessField.test.ts` names it when a file is stale). Placeholders get the same field from their pattern (a flat normal map with the field in alpha). The shader reads it in `src/render/roughness.ts`; wet surfaces break into mirror and dull patches through a world space noise mask (`WetSpec.cover`, default 0.5).
- A builder who needs a new asset adds a request with `node harness/bin/assets.mjs add ...` (see that file's help). The art-director turns intents into full prompts later.

### Web page head (P2B-001)

- `build/webHeadPlugin.mjs` (a Vite plugin) puts the favicon links, `theme-color`, the meta description, Open Graph (`og:title`, `og:description`, `og:type` website, `og:url`, `og:image` 1200x630 with `og:image:alt`) and Twitter (`summary_large_image`) tags into index.html, and writes favicon.svg, favicon-32.png, apple-touch-icon.png (180), icon-192.png, icon-512.png, site.webmanifest and og-image.jpg next to it. The tag list and texts live in `src/web/pageHead.ts`.
- **Site URL:** share images need absolute URLs. The build reads `VITE_SITE_URL` (env or a `.env` file), then `CF_PAGES_URL` (set by Cloudflare Pages builds), then falls back to `https://nezumi.pages.dev`. Set `VITE_SITE_URL` once the real address is known, for example `VITE_SITE_URL=https://nezumi.example npm run build`. Favicon links stay relative (`./favicon.svg`) so `/play/` works.
- **Art:** the favicon is a procedural rat head SVG and the share image is `src/web/og_share_placeholder.jpg` (re-render with `node harness/bin/sharecard.mjs`). When `icon_favicon` or `keyart_og_share` is ingested, the next build uses that art instead (icons from the icon, the share image cover cropped to 1200x630 JPEG under 1 MB). No code change needed.
- Checks: `src/web/pageHead.test.ts`, `node harness/bin/headcheck.mjs [--build] [--site <url>]` on dist, and the verify scenario `web_head`.

### Audio

`AudioBus` channels: master, music, sfx, voice, ambience. `sfx(id, {pos?})`, `voice(id)` (returns duration, used by dialogue to time subtitles; if no file, duration is estimated from text length), `music(id, {layer})`, ambience loops per region. Missing files: sfx plays a soft synthesized blip with pitch derived from the id hash; voice is silent (subtitles still show).

### Rat rig (mentor, 2026-10-08)

Every rat (player, clan, pups, Dobu-kai, Gonzo) is ONE skinned mesh on a bone rig generated in code from its `RatParams` (`src/actors/rat/skeleton.ts`). The smooth SDF body (P1-026) is kept: the field is meshed as before and skinned to the new bones (up to 4 influences, weights from distance to the bone segments), so the look stays smooth. Animation layers, in order: procedural locomotion (trot, gallop, foot IK, spine bend, tail counterbalance), pose keyframe clips (`src/actors/rat/clips/`, poses as named bone rotations written in code, crossfaded, with bone masks so a clip can own the spine and legs while the head keeps its look at), then the head and neck look at. Targets are in GAME.md "Rat anatomy".

### Save

`localStorage` key `nezumi.save.v1` (wrap every access in try/catch; fall back to in-memory). Stores: mission progress and best results, cheese, owned and equipped cosmetics, gadgets and upgrades, settings, current buff. Schema versioned with migrations.

### Input

Action layer: `move`, `look`, `sprint`, `sneak`, `jump`, `rear` (rear up, added 2026-10-08: keyboard R, gamepad left stick press; hold, or tap to stay up until the rat moves; sprint's pad button moved to the left trigger, P2-056), `interact`, `gnaw`, `squeak`, `gadget`, `dodge`, `attack`, `pause`, `ui_*`. Bindings for keyboard/mouse and gamepad. Pointer lock on click. Design so touch (virtual stick + buttons) can be added as another device without touching gameplay code. Every action needs keyboard, mouse and gamepad bindings and must stay touch-friendly (one action per button, no multi-finger combos); see GAME.md Player verbs, input rule. Prompts (P2-075) draw the glyphs of the device used last, in code (`src/ui/glyphs`): key caps and the mouse, Xbox letters, PlayStation shapes, or numbered buttons for other pads (family from the Gamepad API id); controller rumble plays on the pad in use; fullscreen is `ui_fullscreen` (F and the pad's View button, menus only) plus rows on the title, pause and Graphics pages.

## Movement feel (mentor, 2026-10-08)

Traversal feels like a classic 3D platformer rat (reference Ratatouille 2007): acrobatic and forgiving, and since 2026-10-09 weighty, grounded and cinematic like good third person games (Uncharted, Assassin's Creed, GTA). Stealth stays the core, so every fast or high move has a noise or sight cost. These numbers are the contract. They live in ONE tuning table in code (`src/actors/player/moveTuning.ts`, plain data, imported by the controller, the camera, the noise model and the tests) and a copy of the target ranges in `harness/verify/move_targets.json` that the verify script compares against. Change a number here, in the table and in the targets file in the same commit, with a decisions.md line.

**Presets (Anmol, 2026-10-09).** Movement comes in three data presets, Weighty (the default), Balanced and Snappy (the 2026-10-08 tuning), chosen in Controls, "Movement feel". Where a row below says "per preset", the full numbers are in "Movement presets" (the next section) and the number quoted here for Snappy is the old target. Every other number in this section holds for every preset.

Units: meters, seconds, Haru at scale 1. One body length (BL) is 0.2 m (nose to tail root, GAME.md). Fall height is the highest point since the rat last had support minus the landing height. "Flat" means level tile on `move_course`.

### How it is measured

- **Debug probe:** `debug.region('moveMetrics', {start: true})` starts recording the player every fixed step (feet pos, velocity, mode, grounded, support height, camera pivot, camera pos, FOV, arm length, noise events with radius and surface); `region('moveMetrics', {stop: true})` returns the samples and a summary (apex above take off, time to apex, top speed, time to 90% of top speed, stop distance, fall height, landing kind). Read only, so the autopilot guard allows it.
- **Region `move_course`** (debug, not story): stations in real meters, each with a named anchor and camera pose: run lane (8 m tile), jump wall with 0.1 m height marks, step boxes at 0.5, 0.72, 0.86 and 0.9 m, a long jump gap set (1.0, 1.6, 2.2 m), drop tower (0.5, 1.0, 2.5, 3.0, 6.5 m), ledges, a wall kick chimney (0.45 m wide, 1.2 m tall) and a single wall, a balance wire (4 m at 0.6 m), a rope, a chopstick bridge and a pipe, a pole (1.2 m), a broom handle, a towel on a 0.9 m counter, a hanging cord (0.6 m) over a 1.8 m gap, a gutter slide (25 degrees, 2 m), a rail, a spoon launcher beside a 0.9 m counter, landing pads of tile, metal, wood, cloth and cardboard, and a guard look up station (a cook beside a 2.1 m shelf). Tasks add their station when they add the move.
- **Script `harness/verify/scripts/move_feel.js`** (scenario `move_feel`) drives each move through `debug.input` only, reads `moveMetrics`, writes the measured value of every row below into the report (`scenarios.move_feel.metrics`) and FAILS any value outside its range in `move_targets.json`.
- **Frame sequences:** scenario step `{sequence: '<name>', frames: 6, every: <ms>, poses: ['side', 'three_quarter']}` (added with the course) shoots 6 frames of one move at `timeScale(0.25)` from fixed course poses: `seq_<move>_<pose>_<n>.png`; the pose `follow` keeps the game's own follow camera (P2-059). Every move in the table gets a sequence (`move_seq_*` scenarios).
- **Unit tests** (`vitest`) for the pure parts: jump arcs from the tuning table, noise radii, fall classes, gaze band and look up rule, camera deadzone and lookahead math.

### Run and momentum

| Item | Target | Measured by |
|---|---|---|
| Sneak speed | 0.45 m/s (+-0.05) | run lane, sneak held |
| Walk (trot) top speed | 1.1 m/s (+-0.08) | run lane |
| Sprint (gallop) top speed | 2.6 m/s (+-0.15), 13 BL/s | run lane, sprint held |
| Time to 90% of top speed from standstill | per preset: Weighty (default) walk 0.35 s, sprint 0.62 s; Snappy walk 0.12 s (+-0.04), sprint 0.30 s (+-0.06) | probe summary |
| Stop from sprint on release | per preset: Weighty 0.30 to 0.40 s with a 0.30 to 0.50 m skid; Snappy stopped within 0.20 s, skid 0.08 to 0.20 m; sneak stops within 0.03 m in every preset | probe |
| 180 degree reverse at sprint | per preset, never an instant flip: Weighty skid-turn, 50% of speed in the new direction in 0.50 to 0.65 s; Snappy within 0.25 s | probe |
| Carry | all speeds x0.8 (unchanged) | test |
| Speed effect | at 2.2 m/s or more: FOV and arm per Camera below, a dust puff every gallop stride (`state().player.speedFx` 0 to 1) | probe, sequence shot |
| Stamina | sprint drain unchanged from today | test |

### Jump

| Item | Target | Measured by |
|---|---|---|
| Tap jump (button held 0.08 s or less) apex | 0.20 m (+-0.03), 1 BL | jump wall |
| Full jump (held 0.25 s or more) apex | 0.50 m (+-0.04), 2.5 BL; time to apex 0.26 to 0.34 s | jump wall |
| Partial hold | apex grows monotonically with hold time between tap and full | test over 5 hold times |
| Double jump | once per air time, after 0.10 s of air; adds 0.25 m (+-0.04) above the height where pressed; forward flip clip 0.35 s | jump wall |
| Highest reach from flat floor | double jump apex 0.72 m (+-0.05), 3.6 BL; with a ledge grab tops up to 0.86 m; a 0.9 m top is NOT reachable | step boxes 0.86 (reached) and 0.9 (not) |
| Double jump restored by | landing, ledge grab, climb, balance line, cord grab; not by a wall kick | test |
| Coyote time | every preset: 120 ms after walking off an edge a jump is still a ground jump | edge test at 100 ms (jumps) and 160 ms (double jump only) |
| Jump buffer | every preset: a press up to 150 ms before landing jumps on the landing frame | test at 120 ms (jumps) and 200 ms (no jump) |
| Air control | per preset (committed jumps): Weighty air acceleration 25 to 35% of ground, a full reverse flips the horizontal velocity in 0.40 to 0.55 s from walk and 0.80 to 1.10 s from sprint; Snappy at least 60% of ground, within 0.25 s from walk and 0.40 s from sprint | probe |
| Air top speed | max(walk speed, take off speed) | probe |
| Long jump | sprint plus full jump on flat clears 1.0 to 1.3 m; with a double jump at apex 1.5 to 1.9 m; 2.2 m gap is never cleared | gap set |
| Terminal fall speed | 9 m/s | drop tower 6.5 m |

Physics hint, not a target: rise gravity about 16 m/s2 while jump is held, a cut to about 30 m/s2 when released, fall gravity about 22 m/s2. As built (P2-057, `moveTuning.ts`): take off 3.36 m/s with 10.8 m/s2 while held (a 0.30 s rise; 16 gives 0.25 s, under the 0.26 s floor), a release before 0.25 s keeps 40% of the rising speed but at least enough for the 0.2 m tap, then 30 m/s2; fall 40 m/s2 (22 flies a sprint jump 1.45 m and 32 flies 1.30 m, on the 1.3 m long jump cap; 40 flies 1.26 m with the double jump long jump at 1.69 m); double jump 3.75 m/s with 26 m/s2.

### Landings and falls

| Fall height | Result | Noise multiplier |
|---|---|---|
| under 0.6 m | normal landing: squash clip (body to 0.75 height for 0.06 s, back in 0.12 s), no loss of control | x1 |
| 0.6 to 2.5 m, horizontal speed 0.6 m/s or more | landing roll 0.3 s (+-0.05), keeps at least 80% of horizontal speed | x0.7 |
| 0.6 to 2.5 m, slower | crouch landing, movement at 30% for 0.15 s | x1 |
| 2.5 to 6.0 m | hard landing: 0.7 s stun (no move, no jump), camera shake per preset (Weighty 0.8 to 1.5 degrees; off with the Camera shake setting) | x1.5 |
| over 6.0 m, or a kill volume | knocked out: restart at the last checkpoint | none |

Sneak held on landing is a soft landing: noise x0.6 (stacks with the roll). Counters (0.9 m), the spice shelf top (1.6 m) and a fridge top (1.8 m) are all safe drops. Measured on the drop tower (0.5, 1.0, 2.5 is still a roll, 3.0 is hard, 6.5 is a knock out). The support a fall is measured from is the highest grounded feet height of the last 6 steps, in the game and in the probe alike (the round capsule tips about 2 cm over an edge while still grounded), so `lastLanding.height` is the real drop to the millimeter and the band edges hold for real drops (2.51 m is hard, 6.01 m knocks out).

### Traversal

| Move | Target | Station |
|---|---|---|
| Ledge grab | automatic (no button) when moving toward a wall within 0.06 m and its top is 0.04 to 0.14 m above the feet, rising or falling | ledges at 0.10 and 0.14 (grab), 0.18 (no grab) above the jump apex |
| Pull up | 0.35 s (+-0.05) on jump, or forward held 0.18 s; shimmy along the edge 0.3 m/s; sneak drops | ledge |
| Wall kick | in the air, touching a non climbable wall steeper than 70 degrees, jump within 0.15 s of contact: 1.6 m/s away and 2.6 m/s up; gains 0.15 to 0.30 m above the kick point and lands 0.35 to 0.65 m from the wall; the same wall is locked for 0.35 s | single wall |
| Chimney | two walls 0.3 to 0.6 m apart: up 1.2 m in 6 kicks or fewer | chimney |
| Balance line | wires, ropes, chopsticks, pipes (radius 0.002 to 0.03 m, `BuiltRegion.balanceLines`): snaps on landing within 0.07 m sideways and 0.05 m above the line; speed 0.8 m/s walk, 1.4 m/s sprint, 0.35 m/s sneak; never falls while the stick is within 70 degrees of the line; more than 70 degrees across for 0.5 s steps or hops off to that side; a slack rope sways up to 0.03 m; a normal jump works from the line | wire, rope, chopstick, pipe; 4 m end to end with the stick held 45 degrees off the line |
| Pole climb | poles, broom handles, cables (radius 0.008 to 0.05 m): up 0.55 m/s, down 0.7 m/s, slide down with sneak 1.5 m/s, sprint climb 0.85 m/s with stamina; left and right circle the pole at 2.5 rad/s; jump off goes 0.35 m out and 0.2 m up | pole 1.2 m in 2.2 s or less |
| Towel and wall climb | climbable surfaces: up 0.55 m/s, side 0.3 m/s, mantle over the top; grab from the air within 0.065 m | floor to the top of the 0.9 m counter by towel in 2.0 s or less |
| Cord swing | grab by touching a cord in the air within 0.08 m; pump with forward and back: from hanging still to a 65 degree (+-5) arc within 3.0 s; decays to 20 degrees in 4 s without input; climb the cord 0.4 m/s; jump releases with the swing velocity plus 1.0 m/s up | 0.6 m cord at max arc released at the forward peak lands 1.2 to 2.0 m from the pivot, across the 1.8 m gap |
| Slide | pipes, gutters, rails tilted 10 to 50 degrees (`BuiltRegion.slides`): starts when the rat steps or lands on one moving downhill; reaches 2.5 m/s within 1.2 s on 25 degrees, cap 3.2 m/s; sneak brakes to 1.0 m/s; lean 0.15 m/s on wide gutters, none on rails; jump off keeps the velocity (a ground jump, double jump allowed); run out at the bottom back to run speed within 0.3 s, never fall damage at the run out | gutter, rail |
| Spring launcher | spoons on edge, chopstick levers, sponges, bent tin (`BuiltRegion.launchers`): fires when the rat lands on the pad from 0.15 m or more, or presses jump on it; apex 1.1 m (+-0.08) above the pad, 0.4 to 0.9 m horizontal throw along the launcher's set direction (per launcher), normal air control, double jump allowed after | spoon beside the 0.9 m counter puts the rat on the counter |

As built (P2-061, balance lines; `src/systems/balance.ts` geometry, `src/actors/player/balance.ts` rules, `MOVE.balance`): a line is `BuiltRegion.balanceLines` (a polyline of its centre, a radius, a surface and an optional `slack`). The player mode `balance` drives the feet along the line's top (no gravity, like the climb), so the rat cannot fall while on it. It snaps on falling within 0.07 m sideways and 0.05 m over the top (this step or the next, so a fast fall does not skip the window), or walking onto it along it (stick within 70 degrees, from 0.02 m under to 0.05 m over its top; at an end only pointing onto it); a respawn on a line starts on it. Along it: 0.8 m/s walk, 1.4 sprint, 0.35 sneak (3.2 m/s2 up, 5 down), the stick within 70 degrees of either way; pointing back it stops, turns round in place and goes. More than 70 degrees across for 0.5 s hops off to that side (0.7 m/s out, 0.9 up), the line locked for 0.35 s; off a 0.6 m line that is a normal, crouch or roll landing, never a hurt one. Off its end the rat walks on (a platform at its height, or a fall). A jump from the line is a normal ground jump (no gather) and the double jump comes back on the line. The lean follows the stick across the line (5 degrees at 45 degrees off) plus a 1 degree wobble; the tail is held out behind (`TAIL_BALANCE_LINE`) and swings against the lean. Steps are 0.5 of a footstep on the line's surface. A slack rope sways sideways at 1.15 Hz, up to its slack (0.03 m) at the middle while the rat is on it, and settles when it leaves. Measured (move_feel, the same on Weighty, Balanced and Snappy): 4 m end to end on all four course lines with the stick 45 degrees off and no fall; 0.80, 1.40 and 0.35 m/s; across for 0.52 s steps off (a roll from 0.63 m, no stun); a full jump lands back on the wire; rope sway 0.030 m; lean 5.1 degrees, tail 16.9 degrees the other way; steps 0.50 of a footstep.

As built (P2-062, poles and towels; `src/systems/climb.ts` `CLIMB`, `POLE`, `ClimbPole`, `BuiltRegion.poles`): climbables are flat patches (`climbables`: towels, ladders, cords on a counter front) or free standing poles (`poles`: an axis from a foot to a top, which may lean like a broom on its cabinet, radius 0.008 to 0.05 m, an optional `arc` round it and an optional `exit` a mantle at the top lands on). The speeds are the same on both and in every preset, at full speed from the first step: up 0.55 m/s, down 0.7, sneak held slides down at 1.5 (and steps off at the foot), sprint climbs up at 0.85 while the stamina lasts, side 0.3 on a patch. On a pole left and right circle it at 2.5 rad/s; the way is latched when the stick goes over (the way that moves the rat toward the camera's right), so holding it goes on round as the rat passes behind the pole. A pole is taken pushing toward its axis within 0.065 m of its surface, from the floor, from the air, or (a broom head under its foot) from the floor up to 0.12 m under its foot in a hop; every grab eases the feet onto the climb line in 0.08 s. A free pole's top is no mantle (the rat stops there); a pole with an `exit` mantles onto it. The jump off turns the rat away and pushes off (1.37 m/s out, 2.17 m/s up, the press spent so no buffered double jump): 0.20 m up, back at the take off height 0.36 m out, 0.40 m out landing from 0.13 m up. The look: on a round pole the feet are 0.033 m off its surface and the body's floor plane 18 mm past its near line, so the belly lies on it; every paw and hind foot is put round the pole past its side (front 118, hind 106 degrees from the near line on a thin pole, as far as each leg reaches; spread like on a wall on a thick one), fingers and toes curled round it (`src/actors/rat/poleWrap.ts`); an upright pole is followed by the P2-081 surface follow (its face toward the rat), a leaning one tilts the whole drawn rat onto its axis and holds the tail clear of it. Measured (move_feel, the same on Weighty, Balanced and Snappy): pole 1.2 m in 2.15 s, towel floor to counter top 1.98 s, up 0.55 (pole, towel, broom), down 0.70, slide 1.50, sprint 0.85, side 0.30, circle 2.50 rad/s, jump off 0.20 m up and landing 0.40 m out, caught from the air 0.06 m off the pole, broom hopped onto, climbed and mantled onto its cabinet.

As built (P2-109, ledges; `ledge.ts`, `MOVE.ledge`): the grab reach is 0.155 m over the feet (the 0.14 m reach plus 15 mm of grip, because the full jump tops out at 0.495 m, so the 0.14 station is 0.145 m over the real apex; the 0.18 station and the 0.9 m step box from a double jump stay out of reach). The feet ease from the grab to the hang in 0.08 s; they hang at the top's height in front of the face, drawn as the climb pose at the top of the face (front paws on the edge). The pull up is the climb top mantle (0.35 s measured): the surface follow arches the back over the edge and the crest clip plays the pull up's limbs. It lands the feet 0.11 m in from the face (nearer on a shallower top), so the hips and hind feet end on the top; standing there, the body settles flat within about 0.45 s and the tail drapes down over the edge. While hanging the camera frames the body down the face, not the feet at the top. Sideways shimmies at 0.3 m/s and stops 4.5 cm before the edge ends; a jump pulls up, but with the stick held away from the wall it kicks back off it (1.0 m/s out, 1.8 m/s up, about 0.11 m up and 0.45 m out from a 0.6 m ledge); back alone does nothing, sneak drops. In the air, a ledge this jump will catch turns the drawn body onto the face from 0.18 m out (look only), so the snout never goes into the wall. Measured on Weighty, Balanced and Snappy alike: 0.10 and 0.14 grabbed, 0.18 not, pull up 0.35 s, shimmy 0.30 m/s. Wall kick and chimney: P3-002.

### Camera (platformer follow)

| Item | Target |
|---|---|
| Lookahead | the aim point leads the rat along its velocity: 0.12 m at walk, 0.30 m at sprint top speed (linear in speed), eased with tau 0.35 s, back to 0 within 0.8 s after stopping; none while climbing, hiding, squeezing or in a cutscene |
| Auto follow | (Anmol, 2026-10-09) moving faster than 0.3 m/s with no mouse or right-stick input for 1.5 s: the yaw swings smoothly to behind the rat movement direction, never a snap: Strong (default) up to 150 deg/s running and 70 deg/s walking, a 90 degree offset 90% closed within 1.2 s running; Gentle half those rates; Off disables it. Any look input wins at once and pauses follow until 1.5 s after it stops. While a move direction is held the movement reference yaw is locked (input stays camera-relative to the yaw at the moment the direction started), so the swing never makes the rat zigzag or spin; holding back turns the rat round fast and the camera swings behind it; left or right turns the rat and the camera follows round. Camera stays still when the rat is idle, sneaking under 0.3 m/s, during dialogue and cutscenes, hiding, climbing, squeezing and in tight-space framing. Setting "Camera follow": Off, Gentle, Strong (default Strong). As built (P2-059, `cameraFollow.ts`, numbers in `CAM_FEEL`): the rate cap grows with speed (0 at 0.3 m/s, 70 deg/s at walk, 150 at sprint), eases in and out (never a snap, no overshoot) and closes the last part with tau 0.25 s; a turn that leaves the camera near 180 degrees keeps one swing side; a held direction re-takes the camera yaw when the stick is let go or turned more than 0.6 rad. Measured: 90 degrees 90% closed in 0.83 s at a sprint (Gentle 1.5 times that). |
| Vertical deadzone | the pivot follows the last support height, not the rat: during a full jump on flat ground (apex 0.5 m) the pivot moves 0.03 m or less; on landing on a new support height it eases there (90% within 0.5 s); it follows the rat (tau 0.15 s) only when the rat is more than 0.6 m above the last support, and at once (tau 0.08 s) when the rat is more than 0.25 m below it; a drop (P2-092: in the air 3 cm or more under the support it left, a walk off a ledge or a fall past an edge) is followed down at once, the fall speed fed forward. As built (P2-059): a ramp is followed step by step (no lag); in the air an obstacle ahead that the jump clears (a box, a counter) raises the base steadily so the pivot passes over its top (never inside it, no pop at the edge); the pivot is never left inside geometry; the feet anchor tilt only grows in the air, so a full jump moves neither the camera height nor the view pitch (no horizon bob) |
| Framing | the rat stays inside the middle 70% of the screen height through every station of `move_course`. As built (P2-059): a framing guard (`CAMERA.guard`) tips the view by the missing angle on the step the middle of the rat's box would leave 0.155 to 0.845 of the height (a double jump, a drop past a deck edge) and eases back; a full jump on flat ground stays inside it (apex 0.16), so the guard never moves its horizon. Jump headroom (P2-092): in the air above the deadzone base the pivot slides back level along the arm, 0.62 m per m of height (at most 0.36 m; 0.19 and 0.15 until P2-105) and the lens widens 12 degrees per m (68 cap), so the raised tail tip stays in frame with room at a full jump's apex; the camera height and view pitch do not move. P2-136: in the air the guard also keeps the curled tail tip under 0.9 of the half height above the centre (only tipping up; no effect at the jump wall); from the M01 opening pitch (0.44) with a subtitle up a full jump tips the view up about 12 degrees, camera height unchanged (scenario `camera_m01_jump`). Ledge drops (P2-092): when the rat drops below the support it left and the normal arm is blocked by it (the 1 m pillar, a counter), the camera holds behind and above: the lift is searched for the rat's predicted fall path (so it rises before the pivot passes the edge), capped at 1.05 rad of orbit elevation (higher only where the rat lands or stands at the foot of the wall with less than the 0.3 m minimum arm), the arm shortens to 0.45 m, the swoop past the edge is eased through free space, the feet anchor is off and the framing band narrows to 0.45 so the whole rat stays in frame; it lets go once the normal arm is clear. P2-132: landed it lets go only once the normal arm is clear for 95% of its length, and from the touch down the camera cranes down (lift, arm and view pitch rate capped): no view pitch change over 3 degrees and no height change over 0.03 m in any 50 ms; in the air the arm is 0.55 m, the pivot leads 0.12 m along the fall and the lens widens to 68, so a 1 m drop lands with the rat at about 40% of the frame height, not a close-up. Proof: scenario `camera_walkoff` (1 m pillar at walk and sprint, 0.9 m counter at walk, 3 m tower at walk, release steps checked) |
| Fast run pull back | arm 0.7 m at walk to 0.95 m at sprint top speed, FOV 62 to 68 degrees in every preset, never above 68 (see Lens below); ease per preset: Snappy in over 0.4 s and back over 0.6 s, Weighty 90% in 0.60 to 0.80 s and back over 0.8 s |
| Collision | unchanged: the camera never ends inside geometry (existing sweep and `cameraInfo.clear`) |

Camera timing (P2-059): the follow camera steps on the fixed sim step (`PlayerSystem.postStep` calls `CameraRig.update`) and render frames interpolate between the last two steps (`applyTo(camera, alpha)`), like the rat. Every `cam_*` row is therefore exact at any frame rate or time scale, and a held sim (`region('simHold')`) shows the camera of that sim time. Move input is relative to `CameraRig.moveYaw` (locked while a direction is held, turned by look input), and `region('cameraYaw')` returns that yaw for the autopilot. Proofs: `move_feel` (every `cam_*` row enforced), the follow pose sequences `move_seq_camera_jump`, `move_seq_camera_follow` and `move_seq_camera_back`, and `camera_walls` (six poses by walls, `cameraInfo.clear` every 2 steps).

Lens and tight spaces (P2-071, decisions.md 2026-10-08 "Tight spaces"; the FOV rows of `move_targets.json` sit under "Fast run pull back"):

- **Lens:** FOV 62 degrees at walk and sneak, narrowing to about 58 as the arm shortens toward 0.34 m (tunnels, squeeze gaps), at most 68 at a sprint (`CAMERA.fov`, `lensFor`). Near plane 0.02 m (0.01 with the 2.2 cm tight sphere), always inside the camera sphere so no wall, fur or tail is cut at the frame edge.
- **Tight spaces:** the camera keeps at least 0.3 m (1.5 BL) from the pivot (`CAMERA.minArm`). If no direction has that room, it stays out at the arm beyond a thin obstacle (or any obstacle in a tunnel) where the spot is free and reports `through`; whatever sits between camera and rat is screen-door dithered (`src/render/occluderDither.ts`). Under a ceiling within 25 cm (pipes, slots, under furniture, also while the camera is still under it) the framing blends over 0.25 s to a raised behind the shoulder view: orbit 0.14 rad, pivot 4.5 cm lower and 2.5 cm to the right, arm 0.36 m, the level arm with the small sphere tried first. Behind a thick room wall it lifts as before. Proof: scenario `tight_spaces` (den drawer slot, move_course pipe and floor gap).
- **Den camera (P2-108):** drawn things without a collider (the shrine's torii, plate and omamori, a cloth, a nest rim) on the line to the rat's back or eyes turn the same dither on (`src/render/drawnOccluders.ts`, an index of the region's drawn triangles). A thin thing that would pull the arm under 60% (a rack post) is dithered while the camera holds where it stands free. Wall hugging: when the arm behind a rat pressed against a wall has no room at the normal pitch (short, or only a steep lift helps), while the rat moves the camera turns to the nearest open direction (not with Camera follow Off or right after look input; a still rat keeps its camera). Proof: scenario `camera_den`.
- **Ledge overlook (P2-163):** a rat on a ledge with its back to a wall and a drop ahead (the M02 spice shelf facing the room): the camera goes to the side along the wall (also for a still rat), never round behind the rat into the wall (look input stops there too), the view turns toward the room by up to 0.5 rad and tips down 0.3 rad, move input follows the view, and the view pitch is never steeper than -0.88 rad. Proof: scenario `camera_ledge_overlook` (view pitch every 2 steps, the cook below in frame).
- **Back to a wall (P2-168):** a still rat (no move input, P2-180) with its back to a wall on plain floor (or in a low nook) gets the same side camera, and move input stops a swing that has begun, and the view pitch is never steeper than -0.88 rad there. In the overlook, raising the view takes the 0.3 rad tilt off first, a turning rat moves the camera at most 2 rad/s, and a portrait screen keeps some view turn. Proof: scenario `camera_wall_back`.

### Stealth balance

| Item | Target |
|---|---|
| Landing noise radius on tile (loud 1.0) | r = 0.1 + 2.0 x sqrt(fall height) (+-10%): 0.2 m drop 1.0 m, 0.5 m drop 1.5 m, 1.0 m drop 2.1 m, 2.5 m drop 3.3 m; times the surface loudness (metal 1.4, gravel 1.1, tile 1.0, concrete 0.8, wood 0.7, water 0.6, cardboard 0.35, paper 0.3, cloth 0.25), the landing multiplier (roll 0.7, soft 0.6, hard 1.5) and `noiseMul` |
| Footsteps scale with speed | on tile: sneak 0.35 m, walk 1.4 m at 1.1 m/s, gallop 3.0 m at 2.6 m/s, linear between walk and sprint speeds |
| Other move noises (times surface where it touches one) | sprint skid stop or skid-turn scuff 0.8 m (P2-065), double jump whoosh 0.4 m (no surface), wall kick 1.0 m, launcher 2.0 m (metal spoon on steel 2.8 m), slide 1.2 m every 0.25 s, cord creak 0.5 m, balance line steps x0.5 of a footstep, pole and towel climb 0.5 m per second |
| Human gaze band | a human sees from 60 degrees below to 20 degrees above horizontal at eye height; a rat outside the band is not seen by either cone. Cats: 60 below to 60 above |
| Guards look up | a human who hears a noise whose source is 1.0 m or more above his feet turns toward it and opens his band to 30 below and 70 above for 4 s (and for as long as he investigates that point); his head pitches up at least 20 degrees so the player can read it |
| Look up check | `move_course` look up station: a rat on the 2.1 m shelf 1.0 m from the cook, in full light, keeps his meter at 0 for 5 s; after a full jump landing on the shelf (metal) the cook looks up within 0.6 s and his meter fills |

As built (P2-065; `src/systems/noise.ts` `LAND_NOISE`, `footstepRadius`, `MOVE_NOISE`; `src/actors/ai/lookUp.ts`; `GAZE_BAND` and `LOOK_UP` in `src/actors/ai/tuning.ts`): landings use the fall height (a 0.2 m walk off inside the coyote time makes its landing noise at touch down too); footsteps take the ground speed (on a balance line the line speed); the skid scuff is one pulse when a skid-turn starts or when the stick is let go at 2.0 m/s or more (never from a walk); the pole and towel climb is one 0.5 m pulse per second of moving, on no surface (claws on the thing itself, the towel included). The band is checked from the eyes to the rat's centre for both cones (perception reason `out_of_band`). A guard who is after something (suspicious, investigating, alert, searching, or standing on a spot he searches) also looks down at the floor round his shoes (90 below), so only a calm guard has the blind ring at his feet (about 0.86 m for a cook). A guard hears a noise by its distance to his body (the segment from his feet to his ears), so a noise on a high shelf counts from his head. Looking up: a calm guard stops and turns to the noise; the look up lasts 4 s, and while his last known point stays up high (within 0.75 m of it) he keeps looking at it; the head pitches toward it, 26 to 55 degrees up, easing in 0.1 s; the chest leans back with it. Cats keep their own look (head toward what they attend to) and see 60 below to 60 above. Measured (move_feel, Weighty): landing 0.99, 1.51, 2.10, 3.26 m (0.2, 0.5, 1.0, 2.5 m on tile, the last two slow walk offs, crouch landings), metal 2.12, wood 1.06, cloth 0.38, cardboard 0.53 (0.5 m), roll x0.70, hard x1.50, soft x0.60; steps sneak 0.35, walk 1.40, gallop 2.99; skid stop and skid-turn 0.80; climb 0.50 every 1.00 s; double jump 0.40; squeak 5.0; look up station: meter 0 for 5 s (`out_of_band`), the cook looks up 0.12 s after the metal landing (2.11 m), head 28.8 degrees up, meter 0.20 from the noise, then rising from sight (he goes suspicious within 4 s). Cats see in the dark, so while a cat has the rat in sight the light gem reads "Cat sees you" (amber frame, slit pupil).

### Level design rules that follow

- From a flat floor the rat reaches 0.86 m at most. Anything a guard should guard at counter height (0.9 m) needs a climb, a prop step, a launcher or a balance line to reach. A 0.2 m prop beside it puts it in reach.
- Gaps over 2.1 m are never jumpable; use them where a route must be forced.
- Shelf boards 0.2 to 0.45 m apart are single full jumps (a shelf run); 0.45 to 0.72 m need a double jump.
- High routes above 20 degrees of a guard's eye line are safe until the rat makes noise above him.

## Movement presets (mentor, 2026-10-09)

Anmol, 2026-10-09: the movement felt too snappy. It should feel weighty, grounded and cinematic like good third person games (Uncharted, Assassin's Creed, GTA), and keep every acrobatic move. This overrides the snappy parts of the 2026-10-08 rework (quick acceleration, strong air control); decisions.md "Weighty movement presets" lists what changed and what stayed.

Three presets live as plain data (`src/actors/player/movePresets.ts`, P2-101), one object per preset with the same keys: **Weighty** (the default), **Balanced** (in between) and **Snappy** (the 2026-10-08 tuning, kept for players who want it). Setting: Controls page, "Movement feel". With `?debug=1` a tuning panel (closed by default, F8 opens and closes it) shows and edits every value of the active preset live; `debug.region('movePreset', {name, set, get})` does the same for scripts, and the URL param `move=<preset>` (with `?debug=1`) starts a page on a preset.

**The same in every preset:** top speeds (sneak 0.45, walk 1.1, sprint 2.6 m/s), carry, stamina, every jump height and the double jump, highest reach, coyote time 120 ms, jump buffer 150 ms, air top speed, long jump ranges, terminal speed, the landing bands and their noise, every traversal move, the camera follow rules (2026-10-09 "Camera follow"), lookahead, deadzone, framing and collision, the lens and its 68 degree cap (2026-10-08 "Tight spaces"), and every stealth number.

**Rules:**

- **Next-frame response.** On the first sim step after a new move input (from rest, or the stick turned 30 degrees or more), the probe sees the body yaw, bank, lean or hips height change by at least 0.5 degrees or 1 mm toward the input, and the root speed toward the input grows on that step (an in-place turn shows its first yaw step instead). A jump press shows the gather or takes off on its first step. Full speed and a full turn take time; the first reaction never does. The rat must never feel sluggish.
- **Gather.** A ground jump takes off at most 50 ms (3 sim steps) after the press: Weighty 3 steps, Balanced 2, Snappy 0. The crouch starts on the press step. Jump height depends only on how long the button is held from the press, so the tap and full jump rows hold in every preset and the autopilot's mission clock taps (P2-090) keep their heights. No gather for a coyote press, a buffered jump (it takes off on the landing frame; the landing squash is the gather) or a double jump. A rat that leaves its support during the gather takes off on that step as a ground jump. A run gather never holds the root still: the weight shift plays while the rat already speeds up.
- **Turning.** The body yaw rate drops with speed, linear between the standing, walk and sprint numbers, and the rat runs where it faces (a little slip is fine). Stick more than 135 degrees off the heading: at 1.6 m/s or more a skid-turn (the rat slides on along the old line while the body swings round to one side, then pushes off); from 0.5 to 1.6 m/s a quick pivot (front paws plant, the hind end swings round); under 0.15 m/s with the stick more than 60 degrees off the facing, it turns in place with small steps and starts moving once it is within 45 degrees. No instant flip, ever.
- **Sneak stays precise** in every preset (stops within 0.03 m), because stealth needs it.
- **Camera lag** is on the camera following the rat only, horizontal only, with the velocity fed forward (it shows on speed and direction changes, not as extra distance in a steady run). Look input (mouse, right stick) is never lagged. The vertical deadzone, the drop follow (P2-092), the framing guard and the collision sweep act on top of it as before.
- **FOV widening at speed** is the existing 62 to 68 degree pull back. No preset goes above 68 (the Tight spaces cap). Weighty eases it in more slowly so the speed builds visibly.
- **Shake** is a rotation only (it never moves the camera into a wall) and is off with Accessibility "Camera shake".

**How it is measured.** `harness/verify/move_targets.json` key `preset_rows` (ids `w_` Weighty, `b_` Balanced, `s_` Snappy, `line` = the first cell of the tables below). P2-101 makes `move_feel` switch presets with `region('movePreset')` before each preset's rows (setup, like respawn), merges `preset_rows` into `rows` and extends `src/debug/moveTargets.test.ts` to these tables. Weighty rows are enforced by the task their `enforce_by` names (ground P2-102, body P2-103, air P2-104, camera P2-105) and all of them by P2-106; Balanced and Snappy rows are measured and reported. The old snappy rows of "Movement feel" (`walk_time_to_90`, `sprint_time_to_90`, `sprint_stop_time`, `sprint_skid`, `sprint_reverse_time`, `air_accel_ratio`, `air_reverse_walk`, `air_reverse_sprint`) are kept as the Snappy rows and name their replacements in `replaced_by`. Turn rows run on the open follow tile, a turn rate is the body yaw rate averaged over 0.2 s with the stick held 90 degrees off the heading at steady top speed, and the turn radius is speed over that rate. Proof for Anmol: scenario `move_proof` (P2-107), frame sequences of a slalom, a 180 degree reversal at full speed, a run to stop and a jump landing for each preset, with the measured numbers.

Build order (P2-101 to P2-107): the preset data, setting and panel first, with Snappy as the default in code so missions and scripts stay green; then Weighty ground, body, air and camera, each measured with the preset switched to Weighty; then P2-106 flips the default to Weighty and retunes the autopilot and the verify scripts (done: Weighty is the default, the old Snappy rows are measured, not enforced, and the autopilot plans its stops with the active preset); P2-107 shoots the proof. The traversal tasks (P2-060 to P2-065) are tuned after that, on Weighty.

As built (P2-107, scenario `move_proof`, the same input on each preset, measured in the game): **Weighty** walk to 90% in 0.37 s, sprint to 90% in 0.60 s; stop from walk 0.22 s and 0.09 m, from sprint 0.37 s and a 0.35 m skid; turn rate 300 deg/s at walk and 180 at sprint, sprint turn radius 0.82 m; sprint reversal faces back in 0.35 s and reaches 50% speed the new way in 0.55 s; jump gather 0.050 s; landing recovery 0.10 s after the full jump and 0.083 s after a 0.4 m drop; slalom closest pass 0.33 m, tightest arc 0.79 m, peak bank 20 degrees. **Balanced** 0.23 s, 0.43 s; 0.15 s and 0.06 m, 0.27 s and 0.26 m; 480 and 300 deg/s, 0.50 m; 0.23 s, 0.38 s; 0.033 s; 0.067 s and 0.050 s; slalom 0.29 m, 0.49 m, 12 degrees. **Snappy** 0.13 s, 0.30 s; 0.05 s and 0.02 m, 0.13 s and 0.13 m; 771 and 771 deg/s, 0.19 m; 0.20 s, 0.22 s; no gather; no recovery; slalom 0.13 m, 0.17 m, no bank. Every Weighty number is inside its range above (the scenario fails otherwise). Contact sheets `proof_slalom.png`, `proof_reversal.png`, `proof_stop.png`, `proof_jump.png` (presets in rows, a path or speed plot on top) and `move_proof_table.md` in harness/reports/shots; the slalom is the `slalom` station of move_course (four posts 1.5 m apart at z -1.6).

### Momentum and stopping

| Item | Weighty (default) | Balanced | Snappy (old tuning) | Measured by |
|---|---|---|---|---|
| Time to 90% of walk speed from standstill | 0.35 s (0.30 to 0.40) | 0.22 s (0.18 to 0.26) | 0.12 s (0.08 to 0.16) | run lane |
| Time to 90% of sprint speed from standstill | 0.62 s (0.55 to 0.70) | 0.45 s (0.40 to 0.50) | 0.30 s (0.24 to 0.36) | run lane |
| Time to 90% of sprint speed from a walk | 0.47 s (0.40 to 0.55) | 0.33 s (0.28 to 0.38) | 0.30 s or less | sprint pressed at walk top speed |
| Speed 0.10 s after a walk start | 0.25 to 0.60 m/s | 0.45 to 0.85 m/s | 0.80 to 1.15 m/s | probe (never sluggish) |
| Stop from walk on release | 0.22 s (0.18 to 0.26), slides 0.08 to 0.16 m | 0.12 to 0.18 s, 0.05 to 0.10 m | 0.10 s or less, 0.05 m or less | run lane |
| Stop from sprint on release (skid) | 0.35 s (0.30 to 0.40), skid 0.30 to 0.50 m | 0.24 to 0.30 s, 0.20 to 0.35 m | within 0.20 s, 0.08 to 0.20 m | run lane |
| Stop from sneak on release | 0.03 m or less | 0.03 m or less | 0.03 m or less | run lane |

### Turning

| Item | Weighty (default) | Balanced | Snappy (old tuning) | Measured by |
|---|---|---|---|---|
| Turn rate standing (in place) | 330 deg/s (280 to 380) | 540 deg/s (460 to 620) | about 800 deg/s, measured | follow tile |
| Steps in a standing 180 degree turn | 4 to 8 foot lifts, a planted foot slides 0.01 m or less | 2 to 6 lifts, 0.01 m | measured | follow tile, foot IK probe |
| Turn rate at walk | 300 deg/s (255 to 345) | 480 deg/s (410 to 550) | about 800 deg/s, measured | follow tile |
| Turn rate at sprint | 180 deg/s (155 to 205) | 300 deg/s (255 to 345) | about 800 deg/s, measured | follow tile |
| Sprint turn radius | 0.70 to 1.00 m | 0.42 to 0.60 m | 0.30 m or less | follow tile |
| 180 degree reversal at sprint (skid-turn) | faces the new way (within 20 degrees) in 0.30 to 0.45 s; 50% of sprint speed the new way in 0.50 to 0.65 s; overshoot along the old line 0.20 to 0.40 m; path offset 0.04 to 0.25 m to one side (a U, not a line) | 0.20 to 0.30 s; 0.35 to 0.45 s; 0.12 to 0.25 m; 0.02 to 0.18 m | 50% within 0.25 s (old row) | follow tile |
| 180 degree reversal at walk (pivot) | faces the new way in 0.22 to 0.32 s, root travel 0.10 m or less | 0.15 to 0.24 s, 0.08 m | 0.22 s or less, 0.12 m or less (the frozen old rule turns at about 800 deg/s; P2-069) | follow tile |
| No instant flip | 12 degrees of body yaw per sim step at most | 15 at most | 15 at most | probe, every reversal |

### Body weight

| Item | Weighty (default) | Balanced | Snappy (old tuning) | Measured by |
|---|---|---|---|---|
| Bank into turns | full stick turn at sprint 14 to 22 degrees, at walk 6 to 12, straight sprint 2 or less | 8 to 14, 3 to 8, 2 or less | measured | follow tile |
| Bank lag through the spine | the hips reach 63% of their bank 0.04 to 0.10 s after the shoulders (the P2-081 chain carries it) | 0.02 to 0.07 s | measured | probe |
| Lean on speed changes | forward 5 to 10 degrees in a sprint start; back 6 to 12 in a sprint skid, level within 0.3 s of stopping | 3 to 6; 3 to 7 | measured | run lane |
| Run gather | hips drop 2 to 5 mm in the first 0.10 s of a walk start, the root already moving | 1 to 3 mm | 1.8 mm, so the first step shows (P2-069), 2 mm or less | run lane |
| Jump gather | take off 50 ms (3 steps) after the press, hips drop 2 to 6 mm; leaving the support during the gather takes off on that step | 33 ms (2 steps), 1 to 4 mm | 0 ms | jump wall, drop tower |
| Landing recovery (normal landings) | under 0.25 m none; 0.25 to 0.6 m: speed capped at 60% for 0.05 to 0.11 s, linear in height (0.4 m drop: 0.06 to 0.10 s), jump allowed; squash depth at a 0.5 m drop at least 1.8x that at 0.2 m; roll, crouch, hard and knock out unchanged | 0.03 to 0.06 s at 0.4 m, 1.4x | none (as before) | drop tower |
| Tail and ear follow-through | sprint stop: tail tip swings 10 to 30 degrees past rest and settles under 3 degrees within 0.5 s, swings outward in turns; ears 10 to 25 degrees back at a sprint, settle within 0.4 s of stopping | 6 to 20 degrees, 0.45 s; ears 6 to 25 (the ear sweep is the gallop pose, the same in every preset; P2-069) | measured | run lane |
| Next-frame response | 12 of 12 input changes show a visible change on the first sim step (rule above) | same | same | follow tile |

Body weight is built in `src/actors/player/bodyWeight.ts` (P2-103), stepped on the sim step and drawn by the animator. Measuring notes: the squash ratio compares the full jump landing (0.5 m fall) with the tap jump landing (0.2 m), because a walk off the 0.2 m pillar lands inside the coyote time and makes no landing; the tail swing and settle compare the tail's line (root to tip, body frame) with where it rests 0.85 s after the stop (the idle tail sway waits 0.8 s after a stop); the ear angle is the drawn ear bone's sweep back. The gait itself also has more life for the player (P2-103, Anmol "feels too flat"): a stride bob and diagonal roll at a walk, the body rising in the gallop's flight, the head steadied against both (`GAIT_LIFE` in `animator.ts`).

### Air

| Item | Weighty (default) | Balanced | Snappy (old tuning) | Measured by |
|---|---|---|---|---|
| Air control by preset | air acceleration 25 to 35% of ground; a full reverse flips the horizontal velocity in 0.40 to 0.55 s from walk (a full jump is about 0.46 s in the air) and 0.80 to 1.10 s from sprint | 40 to 50%; 0.30 to 0.40 s; 0.55 to 0.75 s | at least 60%; within 0.25 s; within 0.40 s (old rows) | run lane |

As built (P2-104, `movePresets.ts` `air`): `air.control` scales the air speed up (Weighty 0.21, Balanced 0.39, Snappy 0.65), `air.brake` is the air braking for a reversed stick in m/s2 (Weighty 2.55, Balanced 3.57, Snappy 14.3, its old ground brake times its air control), and `air.turn` is the share of the ground turn rate the body turns at in the air (Weighty 0.35, Balanced 0.6), so a committed jump keeps facing along its flight. A released stick keeps the momentum (air drag 1.2 m/s2 in every preset); coyote, buffer, air top speed, heights and long jumps are unchanged. Measuring: a Weighty jump lands before a reverse flips it or before half a walk is reached, so `move_feel` then takes the mean air braking (or acceleration) over the air steps and extrapolates (`airReverse`). Proof sequence `move_seq_w_air_reverse`. The tail in a jump (P2-127, `TAIL_AIR` in `animator.ts`): its rest curve blends to a soft line up and back (tip flatter, a little side curl) that lowers as the rat falls, and it falls with the body; row `tail_fall_angle` (under 60 degrees), sequence `move_seq_w_jump_fall`.

### Camera weight

| Item | Weighty (default) | Balanced | Snappy (old tuning) | Measured by |
|---|---|---|---|---|
| Camera lag | sprint start: the camera's speed reaches 90% of the rat's 0.10 to 0.20 s after the rat's does (spring time constant about 0.08 to 0.12 s); steady sprint trail 0.03 m or less; overshoot after a sprint stop 0.02 m or less | 0.05 to 0.10 s, same trail and overshoot | 0.03 s or less (rigid, as before) | run lane |
| FOV at speed | 62 degrees at walk to 68 at sprint, never above 68; 90% of the change in 0.60 to 0.80 s, back in 0.8 s; the arm (0.7 to 0.95 m) on the same ease | 0.48 to 0.62 s | 0.35 to 0.45 s (in 0.4 s, out 0.6 s, as before) | run lane |
| Camera shake | hard landing (3.0 m) peak 0.8 to 1.5 degrees, under 0.1 within 0.4 s; roll landing at 2.5 m 0.3 to 0.6; landings under 1.0 m none; an impact (a stomp within 1.0 m, a hit) 0.3 to 0.8; 0 with the setting off | 0.6 to 1.2; 0.2 to 0.4; none; 0.2 to 0.6; 0 | hard landing only, as before; 0 off | drop tower, look up station |

As built (P2-105, `cameraRig.ts` `CAMERA.lag`, `lagStep`): the lag is on the pivot's horizontal position (the point the camera orbits), after the feet: a smoothed velocity eases in with `cam.lag` on speed-ups and turns, follows at once on slow downs, and the trail closes once the speed has settled; the lookahead keeps its own ease. Measured on the run lane (`move_feel`, Weighty): lag 0.133 s (the camera point reaches 90% of the rat's top speed that long after its unlagged goal), steady trail 3 mm, no overshoot at a stop, the trail at most about 0.22 m in a sprint start; Balanced 0.067 s; Snappy 0. Lens ease (`cam_fov_ease`) is the per step ease of the lens toward its goal (62 + 6 x the speed pull back) as 90% of a step: Weighty 0.70 s in, 0.80 s out. Shake (`landingShake`, `impactShake` in `moveTuning.ts`, probe `camShake` in degrees): Weighty hard landing 1.05 peak, under 0.1 after 0.27 s, roll at 2.5 m 0.41, under 1.0 m none, an impact 0.6 m away (`region('cameraImpact')` at the look up station, as a stomp's contact) 0.41; rolls and crouch landings ease in from 1.0 m to the hard edge; impacts are a stomp's contact within 1 m, a hit on the rat, and a prop knock of 4 m noise radius or more. Jump headroom: `CAMERA.apexBack` 0.62 m per m of height (at most 0.36 m) and the lens 12 degrees wider per m in the air (68 cap), so a full jump's curled tail stays in frame (camera height and view pitch still never move). Proofs: `move_seq_w_camera_start`, `move_seq_w_camera_land`, `camera_walls_w`, `camera_walkoff_w`, `tight_spaces_w`.

## Performance budgets (medium preset, 1080p, M1 MacBook Air class)

- Frame time, in ms (P2-118). Each perf block reports `cpuMs` (time spent inside the frame: input, fixed steps, pose, HUD and render submit, not the rAF interval) and `gpuMs` (the frame's GL work, timed with `EXT_disjoint_timer_query_webgl2`) as p50, p95 and max over a 5 s window, plus the rAF interval p95 (`p95FrameMs`) and `avgFps`. Budget 16.6 ms (60 fps): a p95 over it warns. The gate (`harness/bin/perfgate.mjs`):
  - CPU p95 over 22 ms (the old 45 fps floor) FAILS, after one automatic re-measure.
  - GPU p95 over 22 ms FAILS only when frames really drop: rAF p95 over 22 ms or average fps under 45. With frames held it only warns, "gpu timer over budget but 60 fps held (GPU overlap or contention)". `NEZUMI_PERF_STRICT=1` makes the GPU limit a hard fail on its own (use it on an idle machine).
  - Average fps under 45 FAILS on its own.
  - Machine load: each perf block stores `load` (`os.loadavg()[0]` before and after the window, the larger one, and the core count). Over 1 load per core every fail above becomes a "not judged: machine loaded (load X)" warning. The slow frame control is never downgraded.
- What the numbers miss: the CPU number is only the page's main thread inside the frame. It misses work in Chrome's GPU process (command decoding, ANGLE to Metal translation) and the compositor (presenting the canvas), so a frame can drop while `cpuMs` looks fine; rAF p95 and fps catch that. The GPU number is time on the GPU timeline: Apple tile overlap and other GPU users (a second verify, a video encoder) inflate it, which is why it alone does not fail. Where the browser hides the extension (Safari, Firefox, WebGL1) `gpuMs` is null, `gpuNote` says why, and the gate uses the CPU and fps alone. Results arrive 3 to 5 frames late and are dropped whole on a disjoint event (`src/debug/gpuTimer.ts`).
- Stable GPU cost (P2B-102), the GPU number the gate and the P2B budgets use. The raw GPU timer cannot show a 15 percent cut: at 60 fps the M2 Pro lowers its GPU clock on light frames, so the p95 of one build swings 12 to 20 ms run to run, and on Apple GPUs passes overlap, so the timer reads 2 to 3 times the work under load. `perf.gpuCost` (`harness/bin/gpucost.mjs`) instead draws the current frame back to back between two 1 pixel reads that wait for the GPU (`region('gpuBench', {n, reps})`), so the GPU is saturated and at full clock and the time is throughput. After a warm up (3 runs of 40), 7 interleaved pairs of runs at 8 and 40 draws are timed; `gpuCost.ms` is the slope of the median times (ms per frame), which drops the fixed part of a run (syncs and pipeline fill). `spread` is the spread of the 7 pair slopes. Rules: a stable cost over 16.6 ms warns, over 22 ms fails on its own (it is work at full clock, not overlap), still not judged on a loaded machine. Without it (`NEZUMI_GPU_COST=0`, an old build, a browser without the GPU timer) the raw p95 rules above apply. On a scene that is light on the GPU (den on Low) the bench is bound by the browser's command submission instead: still the frame's cost to draw. P2B GPU caps and before/after compares use `gpuCost.ms` against `harness/look_proof/perf_before_v2.json` (phase-P2, same metric), never the raw p95.
- Negative control: `NEZUMI_SLOW_FRAME_MS=25 node harness/bin/verify.mjs --only <perf scenario>` adds a 25 ms busy loop to every frame's update (URL `slowframe=25`, `debug.slowFrame(ms)`), and the gate must fail with "slow frame control on".
- Measured on 2026-10-10 while another project's ffmpeg and two other verify runs loaded the machine (so these read high; do not tune budgets from them): den night medium cpu p95 3.1 ms, gpu p95 11.1 ms; ramen kitchen night cpu 2.2, gpu 7.1; street high DPR 2 cpu 4.6, gpu 21.1 (warn); den high DPR 2 cpu 7.0, gpu 40.2 under load and 16.4 in a calmer moment (P2-119 trims den high).
- Draw calls < 250, triangles < 600k, textures resident < 256 MB.
- High preset budget (P2-002): draw calls under 500 and triangles under 1.0 M, judged at DPR 2 in the `quality: high` perf scenarios (`den_high_dpr2`, `street_high_dpr2`); `verify` FAILS above it. High gets more than medium because the planar puddle pass draws the scene twice. Medium stays 250 and 600k (verify warns). Measured on an idle M2 Pro on AC power: den medium 189 calls, 349k triangles; den high 459 calls, 861k triangles.
- Frame time is judged only on a real GPU (not software GL), and each perf block records the power source and battery percent (`pmset -g batt`), because a battery run throttles the GPU (27 to 30 fps was seen on battery at 15 percent).
- Texture memory is judged at devicePixelRatio 2 (a Retina Mac, the real player setup) in a 1280 x 720 CSS window: medium under 256 MB, high under 384 MB (`verify --all` fails above these). Measured (MB, before then after P1-024): den medium 268 then 220, den high 390 then 304, street high 356 then 269. The post targets scale with pixels, so each preset also caps drawing buffer pixels (`maxPixels`: medium 3.2 M, high 6.2 M, which only bites in windows larger than about 1500 x 1000 CSS) and the post stack avoids waste: no SMAA depth textures, no depth buffer on the output target, R11G11B10F bloom targets, RG8 SMAA edges.
- Use InstancedMesh for repeated props, merge static geometry per region, LOD or culling for far props, shadows only from the key light with a tight frustum.
- Low preset: no post except tone mapping, half-res shadows, fewer rain streaks. High: SMAA, planar puddle reflections on hero puddles.

## Lighting standard (P2B)

Picked by the P2B-004 spike (numbers and reasons in `harness/state/decisions.md`, 2026-10-15 "P2B-004 lighting approach"; raw data in `harness/look_proof/spike/spike.json`, shots beside it). Every P2B lighting task builds on this. High is the ceiling: there is no Ultra preset.

**Approaches.**
- **Ambient occlusion: screen space, N8AO (`n8ao` 2.0.1), half resolution on Medium and High.** Depth only (normals from depth), so no second geometry pass. Wired lean (P2B-005): the AO reads the render pass's own depth texture (not the composer's three depth textures and per frame depth blit), composites straight into the composer's output buffer (no own full resolution HDR target and copy) and keeps its history in RGBA8. Built (P2B-005, `src/render/ao.ts`): radius 0.15 m, distance falloff 0.5, intensity 1.3 (`QualityPreset.aoIntensity`), 16 samples, 8 denoise samples, 2 denoise passes. The half depth is the nearest depth of each 2 x 2 block (N8AO's checkerboard of nearest and farthest made the normals rebuilt from depth zigzag and darkened every flat wall). The composite is the first effect of the main pass: depth aware upsample, a full resolution thin test (whiskers, wires, balance lines get no AO), fog fade, and a luminance guard on colour x exposure from 0.3 to 0.8 that spares emissives (the candle flame, signs, tubes). The drawn rat box stays at most 5 percent darker (measured 0.955 to 0.972). Off in `art_bench` stills (unless `?benchao=1`) and the flashback look; `?ao=off` builds the stack as it was before P2B-005. Memory: with the AO built the post output buffer is 8 bit sRGB instead of RGBA16F, which frees more than the AO takes. Full resolution (`ao: 'full'`, debug only) is not used by any preset: it cost 4.0 ms on High.
- **Static light: a vertex bake of AO plus one bounce.** For every static lit opaque mesh of a region (walls, floors, merged statics, prop batches; not water, instanced, skinned or moving things): cosine rays through a `three-mesh-bvh` of the region's opaque meshes give AO (0.3 m radius) and one bounce of the region's practical lights (shadow rays, the follow fill and rim left out). Stored per vertex as normalized RGBA8 (RGB = sqrt of bounce over the file's max, A = AO) and applied in a `lights_fragment_end` patch to the indirect light only (indirect diffuse and specular times AO, plus bounce times the Lambert term). Wide triangles are split to 0.25 m first (`src/render/tessellate.ts`); slivers keep their own density. No texture, no draw call, one program variant per patched material.
  - Built (P2B-006, `src/render/bake.ts`, `bakeData.ts`, `bakeTrace.ts`, `harness/bin/bakelight.mjs`): the targets are what `mergeStaticMeshes` gets (walls, floor, vault, ribs, pipes); prop batches (merged and instanced) only occlude (their 120k vertices would put the den file over 400 KB, and the screen space AO shades them). Density is adaptive instead of a flat 0.25 m: a 0.5 m base, then rounds that split the triangles the bake changes most across (AO, bounce, a big triangle's centre AO), floor and low walls first, down to 0.08 m and at most 20k added triangles (40k cost 0.3 ms on Medium; 20k cost 0.11 ms Medium, 0.15 ms High). The splits are recorded in the file and replayed at load, so the runtime measures nothing. Bounce: each light's irradiance on a bounce surface is soft kneed (1.0) so a surface beside a candle does not outshine the room, and the bounce keeps its light's hue (the surface's albedo luminance, not its colour), so a cold lamp spills cyan even off red brick. Covered vertices (under a prop's foot) take their visible neighbours' value. Shader (`BAKE_LOOK`): AO^2 on indirect and on direct diffuse (`directAo` 1: the den's point lights cast no shadows, so contact shade comes from here), bounce = max x 30 x s^1.4. Every lit material of the region is patched in place, so the program count is unchanged (den Medium 75 and 75); meshes sharing a patched material without a bake get a neutral attribute. Layout hash (targets, occluders sampled, light places) in the file: a stale file is ignored at runtime and fails `bakeFiles.test.ts` with the bake command. Off on Low and with `?bake=0`; a time without a file is AO only (the den has night; it is used at night and day, day is AO only). The past era builds other geometry (no workshop, fresh flood marks), so the present bake is stale there and ignored (its flashback look is day lit anyway). Den night: 24 meshes, 29.9k vertices, 89 KB gzip, build hook 17 to 18 ms (hash 8, split 7, apply 3; the file is prefetched on idle). Bake fills (P2B-104, `addBakeFill`): a soft motivated spill only the bake sees (no light gem, no probes, no GPU cost), for a dark corner a player must read where a real light would move the stealth light or cost every lit pixel; statics only. The den has three, at the culvert, the gnawed hole and the pier arch (`DEN_BAKE_FILLS`).
- **Characters: an ambient cube probe grid.** Per region a grid (0.5 m across, 0.25 m up, from the floor to 1.3 m) of 6 faces each holding AO and bounce (RGBA8, 24 bytes a probe), from the same rays; floors under a probe do not occlude it (the hemisphere's ground colour is already that bounce). Sampled trilinearly on the CPU at each actor every frame and fed to the fur, skin and cloth shaders as a 6 entry uniform in the same `lights_fragment_end` patch. At night the follow fill and rim light the rat far more than ambient, so P2B-007 also scales the fill by the probe's irradiance (inside the readability floor) to reach its pool to shadow contrast.
  - Built (P2B-007, `src/render/probes.ts`, `probeData.ts`, `bakeTrace.ts` `computeProbes`, `harness/bin/probecheck.mjs`): files beside the vertex bake, `src/data/probes/<region>.<time>.bin` (its own hash: the grid, the solid colliders to 1 cm and the light places; a probes-only bake, `bakelight.mjs <region> --time night --probes-only`, takes seconds), so the regions without a vertex bake (kitchen, street, alley) have probes for their humans. Grid over the solid colliders' box, layers from 5 cm to 1.8 m (humans sample at the hips), 0.5 / 0.25 m in the den and the kitchen, 1 / 0.5 m elsewhere; 28 bytes a probe (6 faces of bounce and AO, plus the practicals' direct light at the probe, soft shadowed: a blocked light still gives 0.35, since the game draws practicals without shadows, and shadow rays stop 0.2 m short of a light, a lantern's own paper). Runtime: one trilinear sample per actor per frame, eased 90% in 0.15 s, written to the actor's uniforms (`probeAmt` 0 is the old flat ambient: Low, `?probes=0`, no or stale file). The player's sample scales the follow fill by (E / region median)^1.5, clamped 0.7 to 1.6, and shifts the fill's and rim's colours by the local light colour over the region's typical one (a region keeps its tuned look on average). Den night (probecheck, Medium): rat box luminance lantern pool / pantry shadow 2.23 (1.96 with the probes off), hue lantern to drain grate 28 degrees (5 off); probe share of a 20 frame walk across a cell edge at most 0.008 a frame; CPU 13 to 24 microseconds a frame for all actors (7 in the den hub); GPU +0.00 to +0.02 ms Medium, +0.02 to +0.06 High (noise, one sample to the next), no draw call, triangle or texture change. The light gem is identical with the probes on and off (`den_probes`).
- **Reflections (P2B-009): High half resolution SSR on wet materials (the planar hero puddles kept, the cards under it), Medium reflection cards, Low none.**
  - Weather drives them: `reflectWet(wetness)` is 0 up to wetness 0.5 (every clear or dry look, day clear included), 1 from 0.95 (rain), about 0.5 in day rain. It scales the SSR and the cards' floor share only in a region whose floor gets wet (`BuiltRegion.wetFloor`, default not `indoor`: the streets, the alley, the arcade's tiles), and there it also fades the region's puddle sets (`setPuddleWet`: hidden on a dry look, planar pass included). Indoor puddles (the den's drips) are wet in any weather; the den and the kitchen floors stay matt.
  - SSR (`src/render/ssr.ts`, `ssrMarker.ts`): wettable opaque materials write their mirror share into the scene alpha (`1 - 0.75 x wet x mirror(roughness)`, mirror falling from roughness 0.2 to 0.65: the P2B-008 per pixel roughness with its wet patches, so only the mirror patches reflect); a sentinel drawn first among the transparents blits the opaque colour into a half resolution R11G11B10F copy (rain, splashes, puddle films and steam are never reflected); the trace runs at half resolution on the AO's half depth (no AO, no SSR): normals from depth, 24 steps even across the screen to where the ray leaves it, a loose search, 4 binary halvings and a tight thickness confirmation (binary, not hierarchical: no depth mip pyramid to build for short rays in a small scene; a ray that passed behind something is no hit, so nothing behind opaque geometry is mirrored), Fresnel with f0 0.1 (style: a sign's mirror at rat height is seen 25 to 60 degrees down), fades at the screen edges (8 percent), with the ray length (from 8.8 to 16 m) and from 9 to 16 m from the camera. The composite adds it in the main pass after the AO and before the bloom reads anything (a reflected sign never blooms), smeared up and down by roughness and ray length, gated by the full resolution mask (never over the rat's outline). Targets 11.1 MB at High DPR 2. Optional `focusRadius` (the fallback the brief allows: SSR only within that many metres of the camera focus) is off: the cost fits (below).
  - Cards (`src/render/reflectionCards.ts`): one instanced mesh a region (1 draw call), no texture. Each emissive practical mesh (each instance, each merged piece) and each `BuiltRegion.reflectionCards` spec (bulbs lit by lights, the vending bodies) is a floor strip covering exactly where it can mirror for the camera, shaded analytically (the mirrored view ray against the emitter's box, a soft falloff stretched up and down with distance, Fresnel, the floor's wet patches softened, the region's puddles), capped at 0.4 (under the bloom threshold). A card fades while a ray from the camera to its emitter is blocked (12 physics rays a frame). High draws them under the SSR at 0.6 of their gain: the SSR's mirror of a lamp lands under the camera as a dot, the card adds the glossy streak.
- **Not used: a lightmap atlas with UV2.** The texture memory is not there on Medium (den 233 of 256 MB, shotengai_west 255.6), it needs an unwrap after `mergeStaticMeshes` and per instance UVs for prop batches, and an atlas per time of day. Revisit only for one hero region with spare memory.
- **Stored per region and per time of day:** `src/data/bake/<region>.<time>.bin` holds the vertex bake and the probe grid with a layout hash; a stale hash is ignored at runtime and fails `npm test`. Weather does not change it; a time without a bake falls back to AO only. Brotli or gzip on the wire: the den's vertex data is 698 KB raw, 346 KB gzip.
- **Stealth:** none of this feeds the light gem. `systems/light.ts` samples the light sources, never materials, vertex data or probes (the spike's 8 shots at one held pose all read light 0.284).

**File paths for the tasks that follow.**

| Task | Files |
|---|---|
| P2B-005 AO | `src/render/ao.ts` (lean N8AO wrapper), `src/render/post.ts`, `src/render/quality.ts` (`ao: 'off' \| 'half' \| 'full'`, no preset uses full), `harness/bin/aocheck.mjs` |
| P2B-006 bake | `harness/bin/bakelight.mjs` (node driving the game page, `three-mesh-bvh` 0.9.15, the spike's tracer), `harness/bin/bakecheck.mjs` (GPU cost A/B), `src/render/bake.ts` (hook, attribute, shader patch, hash check), `src/render/bakeData.ts` (targets, hash, container), `src/render/bakeTrace.ts` (tracer, tool only), `src/render/tessellate.ts` (`Refiner`), `src/data/bake/<region>.<time>.bin`; tests `bake.test.ts`, `bakeFiles.test.ts`; scenario `den_bake_light` |
| P2B-007 probes | `src/render/probes.ts` (grid sampling and smoothing), the same bake file, patches in `src/actors/rat/ratModel.ts` and `src/actors/human/humanModel.ts` |
| P2B-009 reflections | `src/render/ssr.ts` (High), `src/render/ssrMarker.ts` (the alpha mask, `reflectWet`), `src/render/reflectionCards.ts` (Medium, and under the SSR on High), `src/render/puddle.ts` (planar hero puddles stay, `setPuddleWet`), `harness/bin/reflectcheck.mjs` (GPU A/B on one page); tests `ssr.test.ts`, `reflectionCards.test.ts`; scenarios `reflections_low`, `reflections_medium`, `reflections_high` |
| P2B-010 grade | `src/render/grade.ts`, `src/data/grades.json` |
| P2B-024 shafts | `src/render/volumes.ts`, `BuiltRegion.volumes` |
| Spike (reference) | `src/render/lightSpike.ts` (debug only, `region('lightSpike')`), `harness/bin/lightspike.mjs`, `harness/look_proof/spike/` |

**Per preset budget.** GPU caps are the stable cost (`perf.gpuCost.ms`, P2B-102) a feature adds on `den_medium_dpr2` and `den_high_dpr2` (the pinned den view, DPR 2), measured against the same page without it. Memory caps are GPU memory at DPR 2 (`textureMB + renderbufferMB`). A task that goes over its cap fails, or cuts the feature on that preset and says so here.

| Feature | Low | Medium | High | GPU cap Medium | GPU cap High | Memory cap (Medium / High) | Measured in the spike (Medium / High) |
|---|---|---|---|---|---|---|---|
| AO (N8AO, lean) | off | half res | half res | 1.2 ms | 2.0 ms | 15 MB / 26 MB | spike 1.01 ms, 14.0 MB / 1.78 ms, 24.6 MB; built (P2B-005) 0.80 ms, 6.2 MB targets / 1.23 ms, 11.1 MB, net GPU memory -1.9 / -3.5 MB with the sRGB output buffer |
| Bake (vertex AO and bounce) | off | on | on | 0.2 ms | 0.2 ms | 0 MB texture (vertex data under 1 MB a region; at most 45k more triangles) | 0.14 ms / 0.10 ms; +39k / +76k triangles; built (P2B-006, `bakecheck.mjs`) 0.11 ms / 0.15 ms, +21k / +41k triangles at the pinned view (High draws the planar reflection too) |
| Probes (characters) | off | on | on | 0.05 ms (CPU 0.3 ms for 6 actors) | 0.05 ms (CPU 0.3 ms) | 0 MB | 0.01 / 0.02 ms (noise); 3 to 6 microseconds a sample; built (P2B-007, `probecheck.mjs --parts perf`) +0.00 to 0.02 ms / +0.02 to 0.06 ms (noise), CPU 13 to 24 microseconds a frame for every actor (7 in the den hub) |
| Reflections | none | reflection cards (1 draw call a region) | half res SSR on wet materials, the cards under it at 0.6, planar hero puddles kept | 0.3 ms | 2.5 ms | 1 MB / 16 MB | built (P2B-009, `reflectcheck.mjs`, same page on/off, load 2.7 to 4.3, wet rain looks): Medium shotengai_west +0.25 ms (+1 to 2 calls), street +0.20, back_alley +0.05, den and kitchen +0.00 (puddles only), 0 MB (shotengai_west stays 250.7 MB); High shotengai_west +1.25 ms, street_high +1.11, back_alley +0.65 (3 m focus would save 0.05 to 0.3: not used), den and kitchen +0.00 (no wet floor), 11.06 MB targets at DPR 2, +2 to 3 calls |
| Packed roughness and wet patches (P2B-008) | on (a material property like the texture: one program set for every preset; Low is bound by command submission) | on | on | 0.35 ms | 0.5 ms | 0 MB (alpha of the normal maps) | not in the spike; built (`roughcheck.mjs`, same page on/off, load 3) +0.18 ms Medium on the den and the kitchen, +0.31 den High, +0.43 kitchen High (about half the packed read, half the wet mask; on a loaded machine +0.15 to +0.33 Medium); texture MB identical |
| Grade (3D LUT) | none | on | on | 0.3 ms | 0.3 ms | 1 MB / 1 MB | not in the spike (P2B-010) |
| Shafts and motes | none | on (120 motes) | on (300 motes) | 0.4 ms | 1.0 ms | 4 MB / 4 MB | not in the spike (P2B-024) |
| All new lighting together | 0 | at most 2.8 ms | at most 6.55 ms | | | | AO + bake + probes: 1.14 ms, +14.0 MB / 1.94 ms, +24.6 MB |

- Headroom check (today's stable costs): den Medium 3.33 + 2.8 = 6.1 ms; den High 5.97 + 6.55 = 12.5 ms; shotengai_west High 7.34 + 6.55 = 13.9 ms. All stay under the 16.6 ms warn line.
- Medium texture memory is the binding limit. P2B-005 fit the AO by making the post output buffer 8 bit sRGB: shotengai_west Medium went from 255.6 to 253.7 of 256 MB with the AO on, the den from 233.3 to 231.4. P2B-008 packing must still free, not add. Draw call and triangle budgets are unchanged (Medium 250 and 600k, High 500 and 1.0M).
- Low builds none of these targets or attributes (texture memory on a Low page is not higher than before).

## Conventions

- Strict TS, no `any` without a comment. Small modules. Pure logic (detection math, objective graph, cooking scoring, save migration) gets vitest tests.
- No `console.error` in normal play; verification fails on any console error.
- Deterministic where it matters: seeded RNG for prop scatter so screenshots are stable between runs.
- Every region and mission must be runnable directly from the debug API (`__nezumi.debug.startMission('M07')`).
- Commit messages: `[TASK-ID] short title`.
