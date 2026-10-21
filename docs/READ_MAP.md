# Read map

Which doc sections and source files to read for the area you touch. Heading text below is exact, so `grep -n "^#.*<heading>" <file>` finds it.

**Always read first:** `harness/state/knowledge.md` and `harness/state/decisions.md` (both short now), then the brief. After that read only the sections listed for your area, plus any doc the brief names. Do not read whole design docs. Grep the code before opening whole files. For the reason behind a rule, grep `harness/state/decisions_archive.md` (full decision history) or `harness/state/knowledge_archive.md` (older gotchas in more detail).

Docs: `docs/ARCHITECTURE.md` (ARCH), `harness/design/TECH.md` (TECH), `harness/design/GAME.md` (GAME), `harness/design/VERIFY.md` (VERIFY), `harness/design/STYLE_BIBLE.md` (STYLE). Every visual task also reads VERIFY "Visual review rubric (verifier agent)", since the verifier fails against it.

## Rat rig, anatomy and face
- ARCH: "Rat anatomy shape (P2-052)", "Pose clips over the procedural gait (P2-053)", "Ear seat (P2-082)", "Foot IK, trot and gallop (P2-054, P2-055)", "Verb poses on the spine and rear up (P2-056)", "Teleport snap (P2-087)"; the `src/actors/rat/` rows of "Source map".
- TECH: "Rat rig (mentor, 2026-10-08)", "Body weight", "Performance budgets (medium preset, 1080p, M1 MacBook Air class)".
- GAME: "Rat anatomy (mentor, 2026-10-08)".
- VERIFY: "Movement feel and rat anatomy (mentor, 2026-10-08)", "Visual review rubric (verifier agent)".
- STYLE: "Characters", "Shapes and materials".
- Source: `src/actors/rat/skeleton.ts`, `skinning.ts`, `ratShape.ts`, `sdf.ts`, `ratModel.ts`, `params.ts`, `animator.ts`, `locomotion.ts`, `footIk.ts`, `gait.ts`, `tail.ts`, `clips/library.ts`, `clips/player.ts`, `spine/` (surface following spine, P2-081), `face/faceRig.ts`, `face/faceShader.ts`, `face/expressions.json`, `lab/anatomyProbe.ts`, `src/world/regions/rat_lab.ts`; targets `harness/verify/anatomy_targets.json`; scripts `rat_gait.js`, `rat_clip_seq.js`, `rat_face.js`, `rat_tail_seq.js`.

## Player movement and camera
- ARCH: "Player verbs (P1-004)", "Balance lines (P2-061)", "Run, jump and landing feel (P2-057, P2-058)", "P2-059 (platformer follow camera)", "Tight spaces: camera, see-through occluders, crawl pose (P2-071, P2-072)", "Subtitle framing (P1-023)", "Movement test course, metrics probe and frame sequences (P2-049)", "Teleport snap (P2-087)"; the camera table in "Source map".
- TECH: "Movement feel (mentor, 2026-10-08)" with "How it is measured", "Run and momentum", "Jump", "Landings and falls", "Traversal", "Camera (platformer follow)", "Stealth balance", "Level design rules that follow"; "Movement presets (mentor, 2026-10-09)" with "Momentum and stopping", "Turning", "Body weight", "Air", "Camera weight"; "Input".
- GAME: "Player verbs", "Movement feel (mentor, 2026-10-08)".
- VERIFY: "Movement feel and rat anatomy (mentor, 2026-10-08)", "Debug API contract (`window.__nezumi`)".
- STYLE: "Scale and camera".
- Health, damage and the knocked out flow (P3-006): ARCH "Player health and the knocked out flow (P3-006)"; GAME "Chapter 2 systems"; source `src/systems/health.ts`, the damage API in `src/world/regionRuntime.ts` (`damagePlayer`, bus `player:damage`), HUD pips in `src/ui/hud/hud.ts`; scenario `health_knockout`.
- Dobu-kai rivals and the fight AI (P3-014): ARCH "Dobu-kai rivals: actor, fight brain, rat nav grid, combat lab (P3-014)"; GAME "Chapter 2 systems" (Dobu-kai rats, As built P3-014); TECH "Combat (P3-013)" (As built P3-014); source `src/actors/dobu/tuning.ts`, `fightBrain.ts`, `rival.ts`, `rivals.ts`, `chase.ts` (P3-015 tail, lose and the thief run; ARCH "Dobu-kai tail, lose and the thief chase (P3-015)"), `src/world/nav/ratGrid.ts`, `src/world/regions/combat_lab.ts`, `src/debug/autopilot/fightBot.ts`; scenarios `combat_lab_1v1`, `combat_lab_1v3`, `combat_lab_still`, `combat_lab_gap`, `combat_seq_bite`, `combat_seq_lunge`, `rat_gait_dobu`, `audio_music_combat_lab`, `combat_lab_leak`, `region_leak_combat_lab`, `rival_tail`, `thief_chase` (script `rival_chase.js`).
- Combat verbs (P3-013: dodge, bite, lunge): ARCH "Combat verbs: dodge, bite and lunge (P3-013)"; TECH "Combat (P3-013)"; GAME "Chapter 2 systems" (Dodge, Bite, Lunge and the As built note); source `src/actors/player/combat.ts`, `src/systems/fight.ts`, `combatStep` in `player.ts`, move_course `SPAR`; scenarios `move_feel` (combat rows), `move_seq_dodge`, `move_seq_bite`, `move_seq_lunge`.
- Cord swing (P2-063): ARCH "Cord swing (P2-063)"; TECH "Traversal" (Cord swing, As built P2-063); source `src/actors/player/swing.ts`, `src/systems/swing.ts`, `src/world/swingCordView.ts`; scenarios `move_feel` (cord rows), `move_seq_swing`.
- Slides and spring launchers (P2-064): ARCH "Slides and spring launchers (P2-064)"; TECH "Traversal" (Slide, Spring launcher, As built P2-064); source `src/systems/slide.ts`, `src/actors/player/slide.ts`, `src/systems/launcher.ts`, `src/world/launcherView.ts`, `src/world/prefabs/spoonLauncher.ts` (place one with `spoonLauncherAt`); scenarios `move_feel` (slide and launcher rows), `move_seq_slide`, `move_seq_slide_close`, `move_seq_slide_rail`, `move_seq_launch`, `move_seq_launch_close`.
- Wet tiles, steam cover and slow gnaw (P4-004): ARCH "Chapter 3 sento systems: wet tiles, steam cover, slow gnaw (P4-004)"; GAME "Chapter 3 systems" (Wet tiles, Steam cover, Slow gnaw); TECH "Traversal" (Wet tiles); source `src/actors/player/wetTiles.ts`, `src/systems/hazards.ts` (steam), `src/systems/gnaw.ts` (delicate), move_course `WET_LANE`, `STEAM_BOOTH`, `GNAW_STATION`; scenarios `move_feel` (wet rows), `move_seq_wet_slip`, `steam_lab`, `slow_gnaw_lab`.
- Wind gusts (P4-005): ARCH "Wind gusts on roof gaps and cable bridges (P4-005)"; GAME "Chapter 3 systems" (Wind gusts); source `src/systems/gusts.ts`, `src/world/gustView.ts`, the gust parts of `src/actors/player/balance.ts` and `player.ts` (`gustPush`), `windGustSync` in `src/render/wind.ts`, move_course `GUST_STATION`; scenarios `gust_lab`, `move_seq_gust_lean`.
- Thread-Line gadget (P3-017): ARCH "Thread-Line: hook points and zip lines (P3-017)"; TECH "Traversal" (Thread-Line, As built P3-017); GAME "Chapter 2 systems"; source `src/actors/player/threadLine.ts`, `src/systems/threadLine.ts`, `src/world/threadLineView.ts`; scenarios `move_feel` (thread rows), `move_seq_hook`, `move_seq_zip`.
- Source: `src/actors/player/moveTuning.ts`, `motion.ts`, `player.ts`, `verbs.ts`, `playerMode.ts`, `ledge.ts`, `balance.ts` (and `src/systems/balance.ts`, P2-061), `rear.ts`, `cameraRig.ts`, `cameraFollow.ts`, `src/render/occluderDither.ts`, `src/debug/moveMetrics.ts`, `src/world/regions/move_course/layout.ts`; targets `harness/verify/move_targets.json`; scripts `move_feel.js`, `camera_walls.js`, `camera_walkoff.js`, `camera_chest.js`, `teleport_pose.js`, `tight_spaces.js`.

## Physics and squeeze
- ARCH: the `src/physics/` rows and "Physics wiring" paragraph of "Source map", "Player verbs (P1-004)", "Tight spaces: camera, see-through occluders, crawl pose (P2-071, P2-072)".
- TECH: "RegionModule", "Traversal", "Level design rules that follow".
- GAME: "Player verbs".
- VERIFY: "Debug API contract (`window.__nezumi`)".
- Source: `src/physics/ratController.ts`, `world.ts`, `groups.ts`, `colliders.ts`, `rapier.ts`, `src/actors/player/ratGround.ts`, `tailCollide.ts`, `src/systems/squeeze.ts`, `climb.ts`, `src/world/regions/test_room.ts`, `test_course.ts`; tests `src/physics/ratController.test.ts`, `src/actors/player/player.movement.test.ts`; scripts `test_course.js`, `bulky_squeeze.js`.

## AI and stealth
- ARCH: "Stealth core: light, senses, human navmesh (P2-007 to P2-009)", "Human AI: brain, guards and the stealth lab (P2-011)", "Human AI: alert, chase, catch, search; HUD eyes and barks (P2-012)", "The ramen kitchen (P2-014) and the hide prompt rules (P2-043)", "Stealth balance for the moves (P2-065)", "Steel balls and ball boxes (P3-009)" (spills, the sweep chore, the slip).
- TECH: "Stealth balance".
- GAME: "Stealth model", "AI archetypes".
- VERIFY: "Autopilot rules (anti-cheat for our own bot)".
- STYLE: "Detection colors".
- Escort and group escort (P2-029, P3-016): ARCH "Escort follower: Kobu follows Haru's trail (P2-029)", "Group escort: four pups follow the squeak (P3-016)"; GAME "Chapter 2 systems" (Pups); source `src/actors/ai/follower.ts`, `escort.ts`, `src/actors/pup/pupLine.ts`, `pupEscort.ts`, `src/world/regions/test_street_pups.ts`; scenarios `escort_den`, `escort_freeze`, `pup_group`; in a mission: ARCH "M16 \"White Vans\" (P3-031)", scenarios `m16_gas_pup`, `m16_all_lost`.
- Steel balls (P3-009): `src/world/balls/balls.ts`, `ballSet.ts` (ARCH "Steel balls and ball boxes (P3-009)"); scenario `ball_lab`.
- Hazard volumes (P3-007: gas clouds, heat zones, smoke cover): ARCH "Hazard volumes: gas clouds, heat zones, smoke cover (P3-007)"; GAME "Chapter 2 systems"; TECH "GPU ms per feature, per preset" (Hazard volumes row); source `src/systems/hazards.ts`, `src/world/hazards/hazardSystem.ts`, `hazardView.ts`; scenario `hazard_lab`; tool `harness/bin/hazardcheck.mjs`.
- Cats: the sleeping alley cat ARCH "Sleeping alley cat (P2-023)"; Shiro and moving cats ARCH "Shiro: the standing cat rig, moving cats and the cat nav (P4-008)", GAME "Chapter 3 systems" (Shiro), STYLE "Characters"; source `src/actors/cat/` (`catLook.ts`, `catGait.ts`, `catMover.ts`, `catWalker.ts`, `catDebug.ts`), `src/world/nav/catNav.ts`, `src/world/regions/shiro_lab.ts`; scenarios `shiro_moves`, `cat_seq_*`, `shiro_shots*`.
- Crows and Karasu (P4-006): ARCH "Crows and Karasu (P4-006)"; GAME "Chapter 3 systems" (Crows), "AI archetypes"; source `src/actors/crow/` (`tuning.ts`, `crowBrain.ts`, `crowShape.ts`, `crowModel.ts`, `crowPose.ts`, `crowShadow.ts`, `crows.ts`, `crowDebug.ts`), `src/world/regions/crow_lab.ts`; scenarios `crow_lab`, `crow_shots`, `region_leak_crow_lab`.
- Source: `src/actors/ai/brain.ts`, `guard.ts`, `guards.ts`, `perception.ts`, `lookUp.ts`, `detection.ts`, `hearing.ts`, `tuning.ts`, `combat.ts`, `search.ts`, `follow.ts`, `coneView.ts`, `cctv.ts`, `cctvCamera.ts`, `cctvModel.ts` (P3-010 CCTV camera, ARCH "CCTV camera (P3-010)"), `src/systems/light.ts`, `lightSources.ts`, `noise.ts`, `noiseWindows.ts` (P3-008 scheduled masking), `hide.ts`, `impact.ts`, `wake.ts`, `src/world/nav/navmesh.ts`, `src/world/regions/stealth_lab.ts`, `src/narrative/barks.ts`; scripts `stealth_lab_*.js`, `hud_eyes.js`.

## Humans
- ARCH: "Human actor kit (P2-010)", "Rigged GLB humans (P2-042)" (parked, read only if the task touches models).
- TECH: "Performance budgets (medium preset, 1080p, M1 MacBook Air class)".
- GAME: "AI archetypes".
- STYLE: "Characters", "Humans (seen from rat height)".
- Chapter 2 humans (P3-011): ARCH "Chapter 2 humans: pachinko staff, the bagman, a customer (P3-011)"; source `src/actors/ai/glance.ts` (the bagman's counting rhythm), `src/actors/human/outfits.ts` (`staff`, `bagman`, `customer`); scenarios `human_lab_ch2`, `human_staff_patrol` (region `stealth_lab_staff`).
- Chapter 2 humans part 2 (P3-012): ARCH "Chapter 2 humans part 2: the exterminator and the maintenance worker (P3-012)"; source `src/actors/ai/humanWork.ts` (work at route points, the spray at a rat), `src/actors/ai/baitBox.ts`, `HumanVariant.lamp` and `lampMount` (worn lamps), the `spray`/`kneel`/`lamp` poses in `gait.ts`; scenarios `human_lab_pest`, `exterminator_spray` (region `stealth_lab_pest`).
- Source: `src/actors/human/humanModel.ts`, `body.ts`, `outfits.ts`, `parts.ts`, `params.ts`, `gait.ts`, `animator.ts`, `skeleton.ts`, `face.ts`, `items.ts`, `actor.ts`, `bikeRig.ts`, `glbRig.ts`, `idleLayer.ts`, `poseFk.ts`, `idleProps.ts` (P2B-031 arm idles, ARCH "Human idle layers (P2B-031)"), `src/world/regions/human_lab.ts`; scripts `human_lab.js`, `human_char_dev.js`, `human_idles.js`; tool `harness/bin/humansheet.mjs`.

## Regions and prefabs
- Shared for every region task: TECH "New region checklist: look and sound" (do it in the same pass) and the "Look and life" area below; ARCH "Region streaming (P1-006)", "Prefab library and small-detail scatter (P1-005)", "Openings: gnawed holes, gaps, pits (P2-048)"; TECH "RegionModule", "Region streaming", "Level design rules that follow", "Performance budgets (medium preset, 1080p, M1 MacBook Air class)"; GAME "Traversal routes in every region (mentor, 2026-10-08)", "Day/night and weather"; VERIFY "Visual review rubric (verifier agent)", "Light check (automatic)", "Perf probes"; STYLE "Palette", "Lighting presets (per time of day)", "Readability floor (every night, dusk and dawn scene)", "Weather", "Shapes and materials", "Scale and camera".
- Shared source: `src/world/region.ts`, `regionManager.ts`, `regionRuntime.ts`, `regions/index.ts`, `prefabs/parts.ts`, `prefabs/batch.ts`, `prefabs/propKit.ts`, `prefabs/propMats.ts`, `prefabs/scatter.ts`, `prefabs/decals.ts`, `prefabs/lamp.ts`, `prefabs/geom.ts`, `prefabs/openings/kit.ts`, `prefabs/openings/cut.ts`, `prefabs/library/`, `src/data/materials.json`, `harness/data/regions.json` (the region's entry); scripts `region_leak.js`, `region_travel.js`, `region_anchors.js`, `prefab_gallery.js`, `openings_gallery.js`.
- Unbuilt region: also read its `regions.json` entry, the `missions.json` entries that list it and the chapter in `harness/design/STORY.md` "Chapters"; every link uses a connector (decisions.md "Playable connectors").
- den (built): ARCH "The den (P1-007)", "M01 \"Rain on Tin\" (P1-012)"; source `src/world/regions/den/index.ts`, `layout.ts`, `props.ts`, `floodFx.ts`; scripts `den_light.js`, `den_shots.js`, `den_verbs.js`.
- ramen_kitchen (built): ARCH "The ramen kitchen (P2-014) and the hide prompt rules (P2-043)", "M02 \"Kitchen After Close\" (P2-015)"; STYLE "Ramen kitchen (night, rain)"; source `src/world/regions/ramen_kitchen/index.ts`, `layout.ts`, `props.ts`; scripts `ramen_kitchen_*.js`.
- shotengai (built): STYLE "Shotengai arcade (night, rain, heavy rain, dawn; lighting P2B-021)"; ARCH "Shotengai east half at night, its routes and the automatic doors (P3-023)"; source `src/world/regions/shotengai/index.ts` (`SHOTENGAI_LOOK`: the look pass numbers), `east.ts` (the east half), `layout.ts`, `props.ts`, `src/world/prefabs/autoDoor.ts`; scenarios `shotengai_look`, `shotengai_route_c`/`_d`/`_e`, `shotengai_pachinko_doors`; signage: ARCH "Source map" signage rows, `src/world/signage/draw.ts`, `src/data/signage/words.json`, `src/world/regions/test_street.ts` as the lit street reference.
- back_alley (built in P2-022, Chapter 2 additions P3-029): ARCH "The back alley and water flow zones (P2-022)" and its "Chapter 2 additions" table (the Thread-Line course, the M16 van, nests, bait spots, lanes); STYLE "Back alley (night, heavy rain, rain, clear, dusk; lighting P2B-022)"; source `src/world/regions/back_alley/index.ts` (`BACK_ALLEY_LOOK`), `layout.ts` (`ROUTES`), `props.ts`, `pestVan.ts`; scenarios `back_alley_route`, `back_alley_route_hooks`, `back_alley_dusk_m16_views`, `back_alley_look`, `region_leak_back_alley`, `region_leak_back_alley_dusk`.
- pachinko (built in P3-024, look and sound pass P3-025): ARCH "Golden Dragon pachinko parlour (P3-024)"; STYLE "Golden Dragon pachinko parlour (night, clear; look and sound P3-025)"; regions.json entry (its note has the routes); source `src/world/regions/pachinko/index.ts` (`PACHINKO_LOOK`, `PACHINKO_VOLUMES`, `PACHINKO_GLARE`), `layout.ts` (`ROUTES`), `src/world/balls/ballSet.ts` for the ball boxes; scenarios `pachinko_route_a`, `pachinko_route_b`, `pachinko_views`, `pachinko_look`, `pachinko_medium_dpr2`, `pachinko_high_dpr2`, `region_leak_pachinko`.
- gadoshita (west part built in P3-026, look and sound P3-027): ARCH "Under the tracks: gadoshita, west part (P3-026)"; STYLE "Under the tracks: gadoshita (night, clear, rain; look and sound P3-027)"; regions.json entry (its note has the routes); source `src/world/regions/gadoshita/index.ts` (`GADOSHITA_LOOK`, `GADOSHITA_VOLUMES`, `GADOSHITA_GLARE`), `layout.ts` (`ROUTES`); scenarios `gadoshita_route_a`, `gadoshita_route_b`, `gadoshita_views`, `gadoshita_look`, `gadoshita_medium_dpr2`, `gadoshita_high_dpr2`, `region_leak_gadoshita`.
- konbini, koban (first used in Chapter 2, not built): regions.json entry, STORY.md "Chapters", `src/data/dialogue/CH2.json`.
- storm_drains (entrance chamber built in P3-028; the rest is P5): ARCH "Storm drains entrance chamber (P3-028)"; regions.json entry (its note lists the stub anchors), STORY.md "Chapters", `src/data/dialogue/CH2.json` and `CH4.json`, `src/data/cutscenes/CH2_end.json`; source `src/world/regions/storm_drains/index.ts`, `layout.ts`, `water.ts`, `gonzo.ts`, `staging.ts` (P3-036: the CH2_end staging, `do: 'stage'`); scenarios `storm_drains_entrance_views`, `region_leak_storm_drains`, `m20_finale_skip`.
- fish_market, inari_shrine, rooftops, sento (first used in Chapter 3, M21 to M26, not built): regions.json entry, STORY.md "Chapters", `src/data/dialogue/CH3.json`.
- subway (Chapter 4, M32 to M37, not built): regions.json entry, STORY.md "Chapters", `src/data/dialogue/CH4.json`.
- harbor, kujo_facility, kurosawa_hq (Chapter 5, M42 to M49, not built): regions.json entry, STORY.md "Chapters" and "Story beats by chapter end (cutscenes)".
- Debug regions: move_course (`move_course/layout.ts`), rat_lab, stealth_lab, human_lab, test_course, test_room, test_street, prefab_gallery, art_bench (`src/world/regions/<id>.ts`); never used by missions.

## Rendering and lighting
- ARCH: the `src/render/` rows of "Source map".
- TECH: "Performance budgets (medium preset, 1080p, M1 MacBook Air class)", "Conventions".
- GAME: "Day/night and weather".
- VERIFY: "Light check (automatic)", "Perf probes", "High quality street", "Visual review rubric (verifier agent)".
- STYLE: "Palette", "Lighting presets (per time of day)", "Readability floor (every night, dusk and dawn scene)", "Weather".
- Source: `src/render/renderSystem.ts`, `lightingRig.ts`, `look.ts`, `post.ts`, `environment.ts`, `materials.ts`, `quality.ts`, `occluderDither.ts`, `puddle.ts`, `weather.ts`, `src/systems/lightSources.ts`; tool `harness/bin/lightcheck.mjs`.
- Precompile and camera occluder plumbing: `src/render/gpuFence.ts`, `materialPrograms.ts`, `unlitPrograms.ts`, `screenTarget.ts`, `shadowPrograms.ts`, `uploadBudget.ts`, `actorOccluders.ts`, `drawnOccluders.ts` (ARCH "Look and life module map (P2B)" and "Source map").
- Lighting, atmosphere, living world or sound: the "Look and life" area below.

## Look and life

The P2B lighting, atmosphere, living world and sound standard: AO, bake, probes, reflections, grade, shafts, drips and steam, glare, flicker and light sweeps, wind, creatures, clutter, ambience, reverb, occlusion, foley and music. Read this for any region look pass, a new region's look and sound, or a change to one of these systems.

- ARCH: "Look and life module map (P2B)" (the index), then the matching rows of "Source map" and "Mission runtime, save, dialogue, audio (P1-009)".
- TECH: "Lighting standard (P2B)", "Audio standard", "New region checklist: look and sound", "GPU ms per feature, per preset (P2B, updated 2026-10-16)", "RegionModule".
- STYLE: "Look and life standard (P2B)" (per preset table, region data, grade table), the region's own look sheet ("Den and hub (night; lighting, P2B-019)", "Ramen kitchen (night, rain)", "Shotengai arcade (night, rain, heavy rain, dawn; lighting P2B-021)", "Back alley (night, heavy rain, rain, clear, dusk; lighting P2B-022)", "Golden Dragon pachinko parlour (night, clear; look and sound P3-025)", "Under the tracks: gadoshita (night, clear, rain; look and sound P3-027)"), "Light shafts and dust motes (P2B-024)", "Living world light motion (P2B-026)", "Small creatures (P2B-028)", "Readability floor (every night, dusk and dawn scene)".
- VERIFY: "Visual review rubric (verifier agent)" items 11 and 18 to 21, "Look proof workflow (`lookproof.mjs`)", "Audio probe (`debug.audio`, P2B-011)", "Light check (automatic)", "Perf probes".
- knowledge.md: the P2B lines under "Rendering and lights".
- Lighting source: `src/render/grade.ts`, `gradePass.ts`, `ao.ts`, `bake.ts`, `bakeData.ts`, `bakeTrace.ts`, `tessellate.ts`, `probes.ts`, `probeData.ts`, `roughness.ts`, `ssr.ts`, `ssrMarker.ts`, `reflectionCards.ts`, `lightSpike.ts` (debug only), `n8ao.d.ts`; data `src/data/grades.json`, `src/data/bake/<region>.<time>.bin`, `src/data/probes/<region>.<time>.bin`.
- Atmosphere and living world source: `src/render/volumes.ts`, `atmosphere.ts`, `drips.ts`, `lensDrops.ts`, `glare.ts`, `flicker.ts`, `lightMotion.ts`, `wind.ts`; `src/world/prefabs/windCloth.ts`, `groundMist.ts`, `steam.ts`; `src/world/creatures/creatures.ts`, `creatureSet.ts`; `src/world/clutter/clutter.ts`, `clutterSet.ts`.
- Sound source: `src/audio/audioBus.ts`, `blip.ts`, `probe.ts`, `ambience.ts`, `ambienceData.ts`, `oneShots.ts`, `oneShotSynth.ts`, `reverb.ts`, `occlusion.ts`, `placeholders.ts`, `foley.ts`, `musicPlayer.ts`, `music.ts`, `placeholderMusic.ts`; `src/actors/player/foley.ts`; data `src/data/ambience.json`.
- Tools: `harness/bin/lookproof.mjs`, `bakelight.mjs`, `aocheck.mjs`, `bakecheck.mjs`, `probecheck.mjs`, `roughcheck.mjs`, `reflectcheck.mjs`, `gradecheck.mjs`, `volumecheck.mjs`, `atmoscheck.mjs`, `glarecheck.mjs`, `gpucost.mjs`, `lightcheck.mjs`, `docpaths.mjs`; poses `harness/look_proof/poses.json`; scenarios `look_proof`, `<region>_look`, `region_openings`, `den_bake_light`, `den_probes`, `reflections_*`, `grade_*`, `volumes*`, `atmosphere*`, `light_motion*`, `wind*`, `creatures*`, `clutter_react`, `glare*`, `audio_*`.

## UI, menus and input
- ARCH: "HUD, menus and settings (P1-008)", "Device aware prompts, rumble and fullscreen (P2-075)", "Key art presentation and full screen art ingest (P2-080)", "Subtitle framing (P1-023)"; the `src/core/input/` row of "Source map".
- TECH: "Input", "Save".
- GAME: "HUD", "Menus", "Accessibility", "Player verbs" (the input rule).
- VERIFY: "Debug API contract (`window.__nezumi`)", "Scenario options".
- STYLE: "UI", "Detection colors".
- Source: `src/core/input/manager.ts`, `actions.ts`, `bindings.ts`, `padFamily.ts`, `rumble.ts`, `src/core/settings.ts`, `src/ui/menu/model.ts`, `shell.ts`, `settingsPages.ts`, `gameMenus.ts`, `src/ui/settingsApply.ts`, `src/ui/hud/hud.ts`, `layout.ts`, `eyes.ts`, `src/ui/glyphs/`, `src/ui/dialogue/subtitles.ts`, `src/ui/title.ts`, `keyart.ts`, `keyartFit.ts`, `fullscreen.ts`, `styles.css`; scripts `ui_*.js`.

## Missions, dialogue and autopilot
- ARCH: "Mission runtime, save, dialogue, audio (P1-009)", "M01 \"Rain on Tin\" (P1-012)", "M02 \"Kitchen After Close\" (P2-015)", "M04 \"Paper in a Capsule\" (P2-021)" (carry across regions, capsule rule), "P2-090 (script and autopilot timing)"; Chapter 2 pattern: "M11 \"Golden Dragon\" (P3-030)" (a carry across a region link, Chapter 2 humans and the CCTV in a mission, the autopilot's `wallKick` step and `World.camera`); "M16 \"White Vans\" (P3-031)" (the group escort in a mission: pups carried over a region link, the travel gate on `now.pups`, the exterminators' loops, the autopilot's `World.pups`); "M17 \"Gutter Society\" (P3-033)" (rival rats in a mission: a tail to lose, an ambush fight with `RivalSpec.hold`, the autopilot's `fight` step and `World.rivals`); "M18 \"Denki's Toy\" (P3-034)" (a lent gadget, the Thread-Line in a mission, a guard on a catwalk lane, the autopilot's `hookSwing` and `zipRide` steps); "M20 \"The Ambush\" (P3-035)" (a fight in a cramped room, the thief's scripted chase across a region link, a link chosen by its target region, the autopilot's `chase` step; P3-036 the Chapter 2 finale `CH2_end` with region staging, `do: 'stage'`).
- TECH: "Missions", "Audio", "Save".
- GAME: "Core loop", "Missions", "Cooking (minigame)", "Progression and economy".
- VERIFY: "Autopilot rules (anti-cheat for our own bot)", "Levels", "Final gate".
- Also: the mission's entry in `harness/data/missions.json` (beat by beat), `harness/design/STORY.md` "Chapters" and "Cast", its dialogue file `src/data/dialogue/Mxx.json` plus the chapter file `CHn.json`.
- Source: `src/missions/runtime/mission.ts`, `graph.ts`, `def.ts`, `triggers.ts`, `checkpoints.ts`, `results.ts`, `testHost.ts`, `src/missions/defs/` (one file per mission), `src/missions/m01/`, `src/missions/m02/`, `src/missions/m04/`, `src/missions/m11/` (script examples), `src/missions/solutions/`, `src/debug/autopilot/index.ts`, `runner.ts`, `steps.ts`, `src/narrative/queue.ts`, `dialogueSystem.ts`, `dialogueData.ts`, `barks.ts`, `src/meta/save.ts`, `progress.ts`; scripts `mission_test.js`, `m01_*.js`, `m02_*.js`.

## Verify scripts and harness tooling
- ARCH: "Tooling (outside `src/`)", "Movement test course, metrics probe and frame sequences (P2-049)".
- TECH: "npm scripts (must exist after P0)", "Conventions".
- VERIFY: "Levels", "shoot.mjs behaviour", "Scenario options", "Speed (P2-044)", "Debug API contract (`window.__nezumi`)", "Autopilot rules (anti-cheat for our own bot)", "Perf probes", "Light check (automatic)", "Final gate".
- Also: `CLAUDE.md` (the loop), `.claude/agents/verifier.md` when changing what the verifier runs.
- Source: `harness/bin/verify.mjs`, `browser.mjs`, `shoot.mjs`, `lib.mjs`, `task.mjs`, `freshreport.mjs`, `sweep.mjs`, `snapshot.mjs`, `lightcheck.mjs`, `gallery.mjs`, `dashboard.mjs`; `harness/verify/scenarios.json`, `quick.json`, `scripts/`; `src/debug/api.ts`.

## Assets and ingest
- ARCH: "Key art presentation and full screen art ingest (P2-080)", "Rigged GLB humans (P2-042)" (models only); the `src/assets/` rows of "Source map".
- TECH: "Assets".
- VERIFY: "Art bench (every delivered image in a real scene)".
- STYLE: "AI image prompts (for Anmol to run in ChatGPT)", "Style anchors", "Technical tails", "ChatGPT workflow (written into the dashboard for Anmol)".
- Source: `harness/bin/assets.mjs`, `ingest.mjs`, `sync-ids.mjs`, `artcheck.mjs`, `glb.mjs`, `modelfixture.mjs`, `src/assets/registry.ts`, `placeholders.ts`, `ids.generated.ts` (generated, never edit), `src/world/artBench/plan.ts`, `src/world/regions/art_bench.ts`, `src/data/materials.json`, `public/assets/manifest.json`, `harness/requests/*.json`.
