# Decisions

The decisions in force now, grouped by area, one or two lines each with the date they were made. Superseded decisions are left out. `harness/state/decisions_archive.md` holds the full history with the reasons: grep it by date or title when you need the why behind a rule.

Append new entries at the END of this file in the usual form: `## YYYY-MM-DD <title>`, then the decision and a "Why" line. The planner folds them into the areas below when it consolidates. Builders read this before changing architecture.

## Process and loop
- 2026-10-06 Never block on Anmol: missing art and audio use procedural placeholders; the orchestrator resolves ambiguity and records it here.
- 2026-10-06 Rolling wave planning: each phase is planned by the planner when it becomes active, against what was actually built. Never add tasks to an unplanned phase.
- 2026-10-07 Faster loop: verification tiers (verifier only for visuals, gameplay, regions, missions and gates; tooling, data, content, docs and pure logic are self-checked), batching of 2 or 3 small related tasks, `verify --all` only at phase gates and sweeps.
- 2026-10-07 and 2026-10-08 Parallel tracks: content-writer, art-director and art-reviewer run beside the builder and only touch their own files; content and art run ahead to the next missions and chapter. Still exactly one builder at a time.
- 2026-10-08 Regression sweep: `harness/bin/sweep.mjs --due` runs `verify --all` in `.worktrees/sweep` after every 5 tasks done; any failure is a priority 1 bug (perf only failures get one solo re-run first).
- 2026-10-08 and 2026-10-09 Agent models: builder, planner, verifier and art-reviewer on Opus at effort high; content-writer and art-director on sonnet. No agent ever uses the fable model.
- 2026-10-09 Option 1, verify on a snapshot: builder work is committed at once as "(verifying)" and checked in `.worktrees/verify` (`snapshot.mjs`) while the next builder starts, only if it touches different files and systems. A failed check is fixed on top; history is never rewritten.
- 2026-10-09 Faster movement block: related movement tasks go to one builder run; number only tasks are self-checked against probes and named scenarios; P2-069 does the full visual pass.
- 2026-10-09 Speed-up (Anmol): quick runs a core set plus mapped scenarios; reports carry a tree hash so the verifier skips a quick run the builder already made on the same tree; builders run quick once at the end; the sweep waits for gaps; flakes get root fixes (P2-093) and any new flake is a priority 1 bug; knowledge.md and this file stay short, builders read `docs/READ_MAP.md` for their area.
- 2026-10-07 Game history gallery: `gallery.mjs` copies a trickle of shots (at most 3 game plus 1 other per batch, one batch per 2 hours, no near duplicates) to ~/Downloads/ratgame; the one allowed write outside the repo.
- 2026-10-07 Dashboard: progress percent and time estimates in the sidebar; the Needs tab keeps image batches in batch order and the badge counts every open card.

## Verification
- 2026-10-06 The test course proof and every mission proof use `debug.input` only (VERIFY.md anti-cheat rules); region triggers emit `mission:event`, the same event the mission runtime uses.
- 2026-10-07 The autopilot is in-game TypeScript (`src/debug/autopilot`) behind `makeSafeDebug`, a runtime whitelist of input plus read only commands; solutions are plain `Step[]` data in `src/missions/solutions/`. A unit test greps for cheats as a second line.
- 2026-10-07 Playability is checked by numbers: `lightcheck.mjs` fails dark shots (mean under 0.06 or over 70% near black) and verifiers treat "hard to see" as a defect.
- 2026-10-07 Leak checks are exact: a created minus disposed geometry registry (debug builds) with no slack, and `RenderSystem.warm()` (one real frame, culling off) at the end of every region load.
- 2026-10-07 Budgets at devicePixelRatio 2: medium 256 MB GPU memory, 250 draw calls, 600k triangles; high 384 MB, under 500 calls and 1.0 M triangles (fail); any judged perf scenario fails under 45 fps after one re-measure, with power source recorded. P1-024: presets cap pixels (`maxPixels`) so big Retina windows stay in budget.
- 2026-10-08 P2-044 verify runs scenarios in a pool of 4 pages (`--jobs`); perf scenarios and the art bench run alone after the pool.
- 2026-10-08 P2-049 movement is measured on `move_course` by a read only probe (`moveMetrics`) with exact timing from `simHold`; move_feel fails only `enforced: true` rows. Anatomy targets live in `harness/verify/anatomy_targets.json`.
- 2026-10-08 P2-070 attack phases are bus events (`ai:attack`) and scripts assert them from the event log, never from a polled state.
- 2026-10-09 Verifier reuses a fresh builder quick run on the same tree (`freshreport.mjs`) and spends its time on targeted runs and shots.
- 2026-10-09 P2-045 the debug input box is hidden on every automated page (`verify=1` or `navigator.webdriver`); `input=1` opts in.
- 2026-10-09 Verifier severity rule: a task fails only for unmet criteria, enforced numbers, flaws visible at normal play distance, or flaky checks; close-up cosmetics become POLISH items in P7 polish tasks.
- 2026-10-09 P2-057 and P2-090 scripts press jumps with the sim exact `simPress` on `simHold`; the autopilot (not allowed `simHold`) taps on the mission clock and creeps back for a missed prompt.

## Movement and camera
- 2026-10-08 Mentor: platformer movement (reference Ratatouille 2007): variable jump (tap 0.20 m, hold 0.50 m), double jump with flip, coyote 120 ms, buffer 150 ms, 2.6 m/s gallop, landing squash and roll, falls hurt above 2.5 m and knock out above 6 m, plus balance lines, poles, swings, slides, launchers, ledge grab and wall kick. All numbers live in TECH.md "Movement feel" and `moveTuning.ts`.
- 2026-10-09 Weighty movement presets (Anmol): Weighty (default), Balanced and Snappy (the old tuning) in Controls "Movement feel". Weighty changes acceleration, stopping, turning, air control, body weight and camera lag; top speeds, jump heights, forgiveness, traversal, camera follow rules and all stealth numbers are kept in every preset. Sneak stays precise. A ground jump gathers at most 50 ms. Targets in TECH.md "Movement presets" and move_targets.json `preset_rows`.
- 2026-10-08 World scale rule: from a flat floor the rat reaches at most 0.86 m (double jump plus ledge grab), so a 0.9 m counter needs a climb, prop step or launcher; gaps over 2.1 m are never jumpable.
- 2026-10-06 and 2026-10-08 Player verbs are one pure mode machine (`nextMode`); climb, hang, mantle and squeeze drive the body (`driveTo`); carry is a flag. Every footstep, jump, land, knock and squeak is a `noise:emit` bus event with a radius, and sounds are `sfx:play` events.
- 2026-10-08 Tight spaces (P2-071, P2-072): the rat is never scaled; squeeze and hide are a crawl pose plus a low collider, every squeeze gap is 9 cm. The camera keeps at least 0.3 m, dithers occluders instead of pulling in, uses tunnel framing under ceilings within 25 cm. Lens 62 degrees, 58 close, 68 at a sprint.
- 2026-10-09 P2-058 landings: roll, crouch and hard classes by fall height; hard is a 0.7 s stun; knock out restarts the mission from its checkpoint with a short message (no results screen); camera shake is rotation only behind the Accessibility "Camera shake" setting.
- 2026-10-09 Camera follow (Anmol): auto follow starts 1.5 s after the last look input, swings behind the movement direction (faster when running), look input always wins, the move reference locks while a direction is held; still when idle, sneaking slowly, in dialogue, hiding, climbing and in tight spaces. Setting Camera follow Off, Gentle, Strong (default Strong).
- 2026-10-09 P2-059 the follow camera steps on the sim clock and render frames interpolate, so every camera number is the same at any frame rate. A framing guard keeps the rat inside 0.155 to 0.845 of the screen height.
- 2026-10-09 P2-092 ledge drops follow the feet down at once with a behind and above hold when the arm is blocked; jump headroom is a level slide of the pivot back, never a tilt.
- 2026-10-07 P1-023 subtitles: the camera, not the box, makes room for the rat (view tips down while a line shows); every shot is checked for rat and subtitle overlap.
- 2026-10-09 P2-087 every teleport goes through `PlayerSystem.place`, which snaps animator, IK, tail and camera.
- 2026-10-09 P2-091 a bulky carry is physically refused at squeeze gaps by a `bulkyBlock` collision group only the carrying player's query sees.
- 2026-10-09 P2-079 a fully blocked grounded walk retries the horizontal move alone (crease fix).

## Rat anatomy and face
- 2026-10-07 Smooth rounded rats: the body is a blended signed distance field, meshed once per look and cached; stylized (chunky head, big round ears), never faceted. Props and background stay low poly.
- 2026-10-08 Mentor: a real bone rig generated in code (skull, jaw, 2 neck, 5 or 6 spine, shoulders, hips, 3 bones per front leg, 4 per hind leg, 12 tail) skinned from the SDF body by body part chains with a stretch relax; one rig for every variant. Targets in GAME.md "Rat anatomy".
- 2026-10-08 P2-052 shape: a low slung pear with heavy haunches, slender legs, real hands and long hind feet; heavy builds grow wider not taller; per variant `snout`, `neck`, `haunch`. Measured by `RatModel.anatomy().shape`.
- 2026-10-09 Ears splay out (P2-082): ears stay wide like portrait_haru, rolled 0.4 rad outward and seated on a small fur mound inside the head outline; no collar mesh.
- 2026-10-09 P2-053 pose clips: euler poses blended per component over the procedural gait (layers gait, driven, override clips, additive, head look at, verlet tail); crossfades 0.06 to 0.2 s, stretched to 0.5 s for long moves; the head look at is a delta on the pose.
- 2026-10-09 P2-054 and P2-055 foot IK onto planted world points; walk is a trot (11.5 cm stride), sneak a low trot, run a bound; slopes shorten the stride; swinging legs never pass 0.95 rad (arm) or 1.2 rad (thigh) back; the snout keeps 4 mm over the ground.
- 2026-10-09 P2-054 tail: one smooth tapered tube on a 13 point verlet chain that samples the ground itself; radius 9.4 to 1.1 mm.
- 2026-10-09 Spine follows the surface at corners (Anmol, P2-081): a follow the leader spine and tail chain aligned to the surface from short raycasts, per joint limit about 35 degrees; floor to wall and wall to top transitions as in the archive entry; the physics collider stays simple. Rubric item 17.
- 2026-10-09 P2-081 built: the surface follow works in one plane per transition (the rat's sagittal plane: a vertical section along its heading for climbables) on 2D signed distance fields (`src/actors/rat/spine/`). The spine path is a level set of a smoothed solid (inside corners filleted by a smooth union, k 0.1; outside edges get a small round bulge so the back arches over them); the lead moves along it no faster than the pelvis may turn (3.8 degrees per 60 Hz step, so the visual body lags a fast walk over an edge for a moment, then catches up before the follow ends); the chain follows its breadcrumbs with exact chord lengths. The pelvis is one rigid chord (tail base to the first spine joint), the bones get the bends, the hips are placed on the path. The tail follows its own path (a bigger edge bulge: it bridges an outside edge 4 to 6 cm off it rather than fold more than 35 degrees). Feet go onto the surface with the P2-054 leg solver wherever the walking IK is not. Over an edge the `crest` clip plays the pull up's limbs. The physics capsule is unchanged. Why: a 2D plane covers every climbable in the game (vertical walls, level tops) and keeps the math testable; a full 3D chain was not needed for any move the player has.
- 2026-10-09 P2-056 climb is a pose on the body's floor plane turned onto the wall by the animator; the squeeze crawl curls side to side with flat ears; rear up is R or the left stick press (hold, or tap to latch), sprint on the pad's left trigger; a reared rat is seen 1.3x as easily.
- 2026-10-09 Rats look cute and happy (Anmol): big round very dark glossy eyes with white catch lights, no red, orange or amber irises (Tetsu keeps a soft cloudy eye); neutral reads gently happy, angry and suspicious read cute grumpy.
- 2026-10-09 P2-073 face rig: no extra meshes or bones; lids, pupils and catch lights in the eye shader, brows, nose and mouth in the fur vertex shader; ten presets as data in `face/expressions.json`; blinks every 2 to 6 s; rat stays at 3 draw calls.

## Art and key art
- 2026-10-06 Japanese text is rendered in code from `words.json` (canvas signage, Noto Sans JP), never in AI images.
- 2026-10-06 Art review for every upload: the art-reviewer approves or rewrites the prompt as a redo (removing unusable files), fair not harsh, and records game fit (ok, pending, mismatch) after a real scene check on the art bench; FIT RECHECK at each phase gate.
- 2026-10-07 P1-018 world scale lives in `src/data/materials.json` (meters per tile, roughness, metalness, wetness, normal scale, decal sizes); the art bench shows every image in the real renderer.
- 2026-10-09 Key art stays in style B: painted cinematic video game cover art (visible brushstrokes, dramatic light, muted palette with one warm accent, no text). The ink and storybook experiments are dropped.
- 2026-10-09 P2-080 and P2-085 key art is upscaled once at ingest (2560 wide, WebP q94) and shown by `src/ui/keyart.ts` (cover, drift, vignette, grain, no scanlines); the title is full bleed with the menu on the dark left; chapter cards use a per image safe box (`KEYART_FRAMES`).
- 2026-10-08 Art fixes are rubric items 9 to 12 in VERIFY.md (gnawed openings, smooth tail, small emissive bloom only, no debug box in shots); tight space items are 13 to 16, surface spine 17.
- 2026-10-09 P2-048 and P2-086 openings are real holes cut in extruded walls (`holedSlab`) with the opening prefab behind; colliders unchanged; tunnels turn so no end is seen head on; far light is additive haze; procedural `enamel` and `clay` surfaces until textures arrive.

## World and regions
- 2026-10-06 Stack: Three.js, Rapier, recast-navigation, Howler, TypeScript, Vite. No engine, ECS or UI framework.
- 2026-10-06 The loop is a pure `FixedStepLoop` owned by `Game`; `__nezumi.ready` means the title is interactive; every bus event reaches the debug event log. Placeholder hints are baked into `ids.generated.ts`.
- 2026-10-06 One `PhysicsWorld` per region; regions list static colliders as data from the same table as their visuals. The rat is a 9 cm capsule on a kinematic controller (2 cm auto step), grounded from the vertical move.
- 2026-10-06 Region streaming: `RegionManager` prepares and commits; disposal is the region's hook plus a scene graph sweep; variants are clamped to regions.json; transitions are link based.
- 2026-10-06 Render: pmndrs postprocessing with threshold bloom; time, weather and era resolve to one `ResolvedLook`; wetness per material by `makeWettable`.
- 2026-10-07 P1-019 readability: every lit look has an ambient floor plus two non shadow follow lights (fill and rim) on the rat; regions add motivated practicals.
- 2026-10-09 P2-047 bloom only on small emissives (night threshold 1.05, 5 levels); follow lights have no specular; regions lift night with render only `exposureBoost`.
- 2026-10-07 P1-005 props are parts merged by surface (`PartBuilder`), placed through `PropBatch` (instanced at 4 or more per cell); colliders come from the prefab; `scatter()` is seeded.
- 2026-10-07 P1-007 windowless interiors set `BuiltRegion.indoor` (`indoorLook`) and their own reflection `env` (`interior`, `lantern`); region only props are registered per region; `PrefabDef.modern` plus `eraFilter` is the era mechanism.
- 2026-10-07 P2-009 human navmesh from solid down facing obstacle volumes, built only for regions with `navSources`, cached per variant and disposed with the region.
- 2026-10-08 Traversal routes in every region (shelf runs, balance lines, poles, launch points) as alternative stealth paths, which is why humans get a vertical gaze band.
- 2026-10-08 Playable connectors (Anmol): region links through pipes, gutters and gaps are short 3D connector spaces (10 to 20 s first trip, one clear way, no guards, next region loads during it, short or skippable on repeats) from a reusable connector kit. First one: den kitchen pipe to the ramen kitchen drain.
- 2026-10-08 P2-014 kitchen: `env: 'interior'`, steel at metalness 0.45; the human navmesh floor is the visible floor mesh; the fridge slot is a real squeeze gap with a 13 cm pocket. 2026-10-09 P2-088 night mood: exposure 0.7, tubes 5.5 cd at night, fridge glow as haze.

## Stealth, AI and humans
- 2026-10-07 P2-007 light level is `ambient + (1 - ambient) * (1 - exp(-E / 12))` from the region's real lights with shadow rays; gem steps Hidden under 0.25, Dim to 0.45, Lit to 0.7, Bright above.
- 2026-10-07 P2-008 senses: every number is one lookup in `tuning.ts`; a rate under 0.03 is never noticed; escalation slows sight fill above suspicious; suspicious has hysteresis.
- 2026-10-07 P2-011 the brain is a pure state machine (idle, patrol, suspicious, investigate, return, alert, search); `Guard` wraps `HumanActor`; spawning is data (`ActorSpawn`); a squeak or prop knock lifts the meter to at least 0.62.
- 2026-10-07 P2-012 stomp fairness: the spot is fixed and drawn at wind up (0.6 s), only a rat already within 0.16 m is aimed at, a 12 cm hop clears it, a wall between shoe and rat means no attack. A searching guard finds any rat within 0.5 m. A catch fails the mission with Caught. Colorblind eyes: blue, lavender, orange with shapes.
- 2026-10-08 P2-013 hide is a player mode at `hide:<id>` prompts; a hidden rat is found only by a guard that searches that spot, stands within 0.5 m and faces it. P2-043: one Hide prompt gate (`hideAvailable`), and the hide camera keeps off the nearest human.
- 2026-10-08 Humans stay procedural: smooth parametric lofts (P2-036, P2-037, P2-041), sculpted shared body plus per variant outfits, faces painted in the shader, 25k triangles and 3 draw calls each. Model requests are parked in `harness/requests/parked_models.json`; ask once at P7 whether to restore them. The GLB pipeline (P2-042) stays in code as an option.
- 2026-10-07 P2-010 human gait is planar two bone IK against fixed ground contacts; the bicycle is a library prefab shared with `BicycleRig`.

## Missions, dialogue and story
- 2026-10-06 Dialogue is English with Japanese words sprinkled in; humans speak only short Japanese barks (with romaji and meaning); rats speak English. Voice files come from `harness/requests/voice.json`; dialogue may reference voice ids with no file yet.
- 2026-10-06 Cooking is a short real time stovetop minigame (chop, stir, heat, season, plate; 30 to 60 s) with one buff for the next mission.
- 2026-10-06 Mission runtime talks to the world through `MissionHost`; the objective graph is pure and event queued; restart reloads the checkpoint region.
- 2026-10-06 Cheese pays at completion (2 per new wedge, once ever); replays pay half; grade S no detections plus optional, A no detections, B up to 2, C more. Save key `nezumi.save.v1`, migrated on read.
- 2026-10-07 P1-012 `MissionDef.script(host)` is the per run director for anything the graph cannot do; pups are region actors with a wake meter, a woken pup is a `detected` event.
- 2026-10-07 P2 plan: M06 needs 6 of 8 coins; M08 capsules one at a time; M10 rice comes from Obaa Miso; an alert while carrying a capsule fails the mission (M04 on); the M05 laundry line is a walkable rope; Denki is a small mouse variant; Kobu's escort follows Haru's recorded trail.
- 2026-10-07 Dialogue conventions: human barks once per chapter file (`CH<n>_bark_<archetype>_<state>`, triggers `ai:<state>`); mission triggers `start`, `beat:2` to `beat:N`, `end`; voice ids `vo_<line id>`.
- 2026-10-08 M02 (P2-015): the mission script owns the kitchen content; the cook patrols two stops with a window of about 12 s; the hide beat starts at the lid clang and ends only when the cook's search ends with the rat tucked in; the vision cone is drawn on the floor.
- 2026-10-08 and 2026-10-09 Story calls: Shiro stays hidden until Chapter 3 (Tetsu says the name first in M25); flashbacks are narrated by old Tetsu; M35 keypad lines never name digits; M36 has Ginko tell the flood story before M40.

## UI and input
- 2026-10-06 Input is source frames resolved through pure bindings; `debug.input` is just another device; edges latch per render frame and clear in a late fixed step.
- 2026-10-07 P1-008 one menu engine (`MenuStack` pages) drives title, pause, settings and results; the HUD is DOM fed by injected sources. Escape fires `pause` and `ui_cancel` with one deduped handler.
- 2026-10-08 Input polish: every action works on keyboard, mouse and gamepad and stays touch friendly (GAME.md Player verbs rule).
- 2026-10-09 P2-075 device aware prompts (keyboard, Xbox, PlayStation, generic from the Gamepad id), every glyph drawn in code, objective hints with `{action}` tokens, rumble with settings, fullscreen as `ui_fullscreen` (F only in menus).
- 2026-10-08 Landscape on phones and tablets, fullscreen everywhere: portrait pauses with a "Turn your device sideways" screen; fullscreen setting and buttons on every device; a web app manifest for iPhone home screen launch.

## Scope and phases
- 2026-10-07 Close P1 on its exit criteria; polish moved to P7 (P7-001 plans the rest of P7).
- 2026-10-09 Look and life phase P2B after P2, trimmed by scope control to lighting and sound only (`harness/state/next_phase_notes.md`).
- 2026-10-09 Scope control (Anmol): priority 1 is movement feel, rat anatomy and spine, camera follow and tight spaces, and art fixes. Moved to P7 at priority 4: expression driving (P2-074), idle behaviours (P2-077, six idles as designed 2026-10-08), atmosphere effects (P2-083), cinematic presentation and the living world. No new features until the Chapter 1 gate unless Anmol asks.

## 2026-10-10 Audit decisions (Anmol)
Why: the experience audit (docs/EXPERIENCE_AUDIT.md) showed a game with good movement work but no wrapper around its two missions, a weak first minute and moves being built before any mission needs them. Anmol answered with nine points; the planner applied them to the backlog the same day.
1. Order: finish P2-081 and P2-093, then the weighty movement core P2-101 to P2-106. P2-107 (feel proof sheets) runs right after P2-106 to close the core before anything is tuned on Weighty. Then the game wrapper, the first impression fixes and the caught flow (priority 1), then Chapter 1 content (priority 2, explicit order) with each traversal move built just before the first task that needs it.
2. Just-in-time moves: Chapter 1 keeps ledge grab and pull up (P2-109, split from P2-060), balance lines (P2-061), poles and towels (P2-062), stealth noise (P2-065), den and kitchen routes with the M01 and M02 retunes (P2-066, P2-067) and the den to kitchen connector (P2-076). Moved: wall kick and chimney to P3 (P3-002), cord swing to P3 (P2-063, first use M18), slides and launchers to P4 (P2-064, first use M21, M22, M26), test_street routes to P7 at priority 5 (P2-068, no mission uses test_street). Region and mission tasks depend on the moves they use, not on the audit. The feel audit P2-069 stays in P2 after M10, scoped to what was built.
3. Game wrapper, priority 1: den hub with Ginko briefing and mission select (P2-026, no longer waits for cooking), results Next goes to the real next mission (P2-110, bug), in-game chapter card (P2-111), loading screen with tips.json (P2-112), cutscene sequencer (P2-032, moved up).
4. First impression fixes, priority 1: M01 opening shot and a soft nest that matches the painted title and never hides the rat (P2-114), HUD off the rat (P2-115), objective text and Ginko agree plus the night cook portrait and the stray period (P2-116), the rat hanging upside down from the kitchen cord (P2-117).
5. Caught flow (P2-113): every mission fail skips the results screen. Catch animation, a 0.3 to 0.6 s fade, back at the last checkpoint with control within 2 s, a short toast naming the reason. Full results only at mission end, with a Times caught row; a catch counts as a detection for the grade.
6. Bugs go before features of the same priority (task.mjs next). P2-053 skipped; P2-084 and the pose work covered it.
7. Performance: verify and the reports give frame time in ms, CPU and GPU (EXT_disjoint_timer_query_webgl2 where available), p95 over 16.6 ms warns and over 22 ms fails; fps is a secondary column (P2-118). Den on High goes from 447 calls and 880k triangles to 350 and 700k or less (P2-119).
8. A 60 to 90 s Chapter 1 intro before M01, narrated by Tetsu, on the cutscene sequencer: script P2-120 (content-writer), build P2-121, after the wrapper and before the Chapter 1 gate. New Game plays intro, then the Chapter 1 card, then M01.
9. P7 at priority 4: photo mode (P7-085), pickup sound and particle juice (P7-086), the turn your phone sideways screen (P7-087). No difficulty options. No Whisker Sense or other rat sense ability: the guard vision cone on the floor already covers readability.
- 2026-10-10 P2-120 Intro lines live in CH1.json (dialogue ids CH1_intro_s1..s8, line ids CH1_intro_010..150, trigger event:intro_<shot>) because the loader maps an id to its prefix file. Shots may use place.image (delivered key art id) for painted stills; the end card reuses keyart_chapter1. Haru's only intro line is sleep talk, so M01_010 stays the first real Haru line.
