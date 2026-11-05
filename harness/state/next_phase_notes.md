# Notes for the next phase plan (from the P1 gate, 2026-10-07)

Give these to the planner with PLAN_PHASE P2 as early P2 tasks (do not add tasks to P2 before it is planned):
1. Perf: DPR 2 den scenes measured 27 to 30 fps at the P1 gate (60 fps earlier on the same tree; the machine was on battery at 15 percent). Re-measure on an idle, plugged-in machine, and add an fps floor to verify for perf scenes (TECH.md says never below 45 fps).
2. HUD: in m01_beat2_ladder.png the 3D world marker ("0.7 m" plus lantern icon) overlaps the objective panel text ("Climb" reads "C.imb"). Keep markers away from HUD panels or fade them there.
3. Budget: den_high_dpr2 uses 452 draw calls and 860k triangles (budget 250 and 600k is for medium). Either set an explicit high-preset budget in TECH.md or reduce it.
4. Spawn camera: at den spawn the low camera hides most of the rat behind the nest rim (den_night_spawn.png). Slightly higher or farther spawn framing.

Status 2026-10-07: all four items are planned as P2-002. Do not add them again.

## P3 notes from the Chapter 2 run ahead (2026-10-08)
- barkId() in src/narrative/barks.ts hardcodes CH1_; Chapter 2 archetype barks live in CH2.json as CH2_bark_<archetype>_<state>. Make barkId try the current chapter first, then CH1.
- Dialogue event triggers in M11 to M20 are invented names (event:train_warning, event:camera_seen, event:cornered, event:thief_dive and others); rename to the real events when each mission is built.
- Chapter 2 materials.json entries were added from the art requests suggested sizes; tune tile, roughness and normalScale when each region is built.
- Dobu-kai portraits map to null in artBench PORTRAIT_VARIANT until their rat variants exist.
- Native check wanted for the longer Japanese bark phrases (content-writer flagged them).

## Standing rule for every PLAN_PHASE from P3 on (mentor, 2026-10-08): traversal routes and the new movement
Applies to P3, P4, P5, P6 and any later phase. Read GAME.md "Movement feel", "Rat anatomy" and "Traversal routes in every region", and TECH.md "Movement feel".
1. Every region task includes traversal routes as alternative stealth paths: at least 2 routes off the floor connecting the main anchors (shelf runs, balance lines on wires, cables, ropes, chopsticks or pipes, poles and towels, cords to swing on, gutters and rails to slide, launch points), each using 2 or more different moves, each a real choice (quiet or hidden but slower, or fast but loud). Acceptance: the routes are listed with anchor names in the region notes, each has a rat height shot, and each is driven end to end by a route scenario or an autopilot solution.
2. Region layouts obey the reach rule (0.86 m highest reach from a flat floor, a 0.9 m counter needs help, gaps over 2.1 m are never jumpable) and put some loud surfaces on high routes, because guards look up at noise 1 m or more above their feet.
3. Every mission task's solution uses at least one traversal route where the mission has one, and its acceptance criteria name the route.
4. New rat characters (Dobu-kai, Gonzo variants, any new rat) use the shared rat rig with their own proportions; no separate meshes.
5. Escort, tail and chase AI that follow the player's path (Kobu, Shiro, rival rats) must be told which traversal moves they can follow; a mission must not need a follower to do a move it cannot.
- Connectors (2026-10-08): every region link through a pipe, gutter, drain or gap uses the connector kit from P2-076 (10 to 20 s, one clear way, no guards, background load, short or skippable on repeat). Plan a connector task for each new link.
- Chapter 3 dialogue drafted (M21 to M30, CH3, 2026-10-09): event triggers are invented names, rename to real events when building each mission; CH3 archetype barks need barkId to try CH3_; native check wanted for "Denki ga kieta?" (M29) and "Isoge, isoge!" (M25); the kitten mews are voice requests in SFX style.
- Chapter 4 dialogue drafted (M31 to M40, CH4, 2026-10-09): many invented event triggers to wire (current_first, third_rail, timer_60, keypad_wrong, flood_memory, cutscene_gonzo_reveal and others); CH4 archetype barks need barkId to try CH4_; M35 keypad digits come from Mori page in M26 (builder owns the code).

## P2B Look and life (Anmol, 2026-10-09; trimmed the same day by his scope control message): plan ONLY lighting and sound
Plan it when it becomes active. Scope after the trim:
1. Lighting: precomputed global illumination for static region geometry (lightmaps or irradiance probes generated at build time; pick the approach that fits Three.js and record why), ambient occlusion, reflections on wet surfaces (screen-space, plus planar for hero puddles), light probes for moving characters, PBR materials with roughness variation (generate roughness maps in ingest.mjs), filmic tone mapping and a colour grade per region.
2. Sound: layered 3D ambience per region, reverb per space, occlusion behind walls, music layers that react to stealth state, rat claw foley per surface (placeholders until Anmol's audio arrives).
3. Performance for the lighting: keep the TECH.md budgets on Medium, an Ultra preset may exceed them, Low scales down; fps per preset on the real GPU.
4. Proof: before and after screenshots from the same camera poses in den, ramen_kitchen, shotengai and back_alley, plus fps per preset.
NOT in P2B (moved to P7 as low priority): atmosphere effects (glare, flare, dust, drips, camera raindrops, mid-mission weather: P2-083), cinematic presentation (DOF, motion blur, letterbox, composed shots), living world creatures, human idle routines and physics-reactive props, wind on cloth and paper, flicker, distant trains and traffic sweeps.
Write the lighting and sound results into STYLE_BIBLE and TECH as the standard for later regions. Keep VERIFY.md rubric 11, the light check, light gem fairness and the P2-047 follow-light rules.

## Moves moved out of Chapter 1 (Anmol's just-in-time rule, 2026-10-10)
Build each move just before the first mission that needs it, and tie it to that mission's task with a dep. Region routes and solutions in a phase use only moves built by then.
- P3 (Chapter 2): P2-063 cord swing (first use M18 Denki's Toy: grapple to AC hook points, laundry line). P3-002 wall kick and chimney (no mission needs it yet; candidates are the M11 pachinko rows and ceiling duct; if no Chapter 2 route uses it, move it on). Both keep their move_feel rows, sfx ids and noise rows from TECH.md.
- P4 (Chapter 3): P2-064 slides down pipes, gutters and rails, and spring launchers (first uses M21 wet market floors, M22 rooftop gutters, M26 wet tiles).
- P7: P2-068 test_street routes at priority 5 (no mission uses test_street; its launch point needs P2-064 first).
- When each move lands, wire its noise radius (wall kick, cord creak, slide pulses, launcher) into src/systems/noise.ts per the TECH.md stealth table and set its move_feel rows to enforced; P2-065 and P2-069 in Chapter 1 left them enforced false.
- Planner warning: P3 already holds carry-over tasks (P3-001, P3-002, P2-063), so `task.mjs next` will not print PHASE_NEEDS_PLANNING P3 when P3 becomes active (it only checks for an empty phase). The orchestrator must spawn PLAN_PHASE P3 by hand at that point; the same holds for P4 (P2-064) and P7.

## P2B note from P2-119 (2026-10-10)
GPU headroom on den High is small (gpu p95 about 18.6 ms at load 6.8, warn). The planar reflection pass is still a full scene render (about 85 calls on High): restrict it with layers or culling to props near the puddles before adding lighting cost. Measure den_high_dpr2 on a calm machine (load under 2) with NEZUMI_PERF_STRICT=1 first.

P2B note from P2-026 (2026-10-10): the den hub on High DPR 2 sits in the GPU warning band (p95 17.4 to 20.9 ms vs 13.7 ms outside the hub). Before adding lighting cost, cut the hub reflection resolution, use lower-poly or shadowless far clan members, or lower the High render scale in the hub.

## Core 30 (Anmol, 2026-10-13): plan only core missions from P3 on
Read docs/CORE_30.md first. missions.json marks each mission "core": true or false; held-back ones have "side_after"; core ones may have "moved_in" (from, introduces, unlocks, beats, notes) that the mission task must build on top of its own entry. Plan a task only for core missions and for what moved in. Held-back missions get no task until P7-088 (Ginko's side-job board) splits them out. Phase goal texts in the backlog still name some side-only systems; ignore those. Gates count core missions once P2-161 lands.
- P3 (Chapter 2) core: M11, M16, M17, M18, M20. Held back: M12, M13, M14, M15, M19.
  Moved in: M11 one CCTV camera on the staff-room corridor (the camera archetype is built in P3 for it; gnawing its cable is optional). M16 ends with Tetsu's flood story in the den (foreshadowing), unlocks onigiri_bite. M17 is the first gadoshita visit (train noise windows, grill smoke, heat zones), the combat tutorial (one Dobu-kai rat corners Haru by the izakaya), optional chicken scrap, tare drop and charcoal bit pickups, unlocks bandana_red and yakitori_tsukune. M18 unlocks hachimaki. M20 unlocks fedora.
  Regions: pachinko, gadoshita (west arch to the izakaya; the east arch to the konbini is side only), shotengai east half (P2-024, moved here). Not needed for core: konbini, the koban box, drunk AI, festival crowds, cold zones, timed doors, multi-dish cooking.
  Dialogue to rewrite with the P3 content task: CH2_080 (Miso's "Banquet leftovers", M14 is held back); new lines in M17 (combat tutorial, trains, smoke, pickups), M16 (Tetsu's flood story), M11 (the camera). M12 to M15 and M19 files stay as they are for the side jobs.
- P4 (Chapter 3) core: M22, M23, M24, M26, M27, M28, M30. Held back: M21, M25, M29. The Chapter 3 card shows at M22.
  Moved in: M22 unlocks bonito_flakes (Karasu pays in bonito flakes). M24 unlocks inari_broth (Miso brews it for a shaken Tetsu). M26 first sleeping humans (bathers, wake meter) and first slippery floor (wet tiles). M27 first human crowd (pedestrians) and the firecracker unlock (Denki hands it over). M28 is the first mission timer (rising water).
  Regions: rooftops, inari_shrine, sento, past-era den, kitchen and alley. Not needed for core: fish_market, dawn lighting, forklifts, electric hazards. P2-064 slides: first core uses are M22 gutters and M26 wet tiles.
  Dialogue: M22 add Karasu's bonito payment line; M27 add Denki's firecracker line. Haru first hears the name Shiro from Mori in M27 (M25 is held back), so no name line is needed elsewhere.
- P5 (Chapter 4) core: M31, M33, M35, M38, M40. Held back: M32, M34, M36, M37, M39.
  Moved in: M35 drawer interact and an order choice; build only the police station interior of koban. M38 throws a fish scrap to turn the hired market cat, and breaks out of the trap with a short shield fight against two grunts. M40's briefing tells of the Dobu-kai muster.
  Regions: storm_drains, koban station interior, sento (from P4). Not needed for core: subway, konbini, raft, trains, third rail, dobu_swimmer, dobu_lieutenant, chained fetch timer.
  Dialogue to rewrite: M40_050 (Gonzo: "You cut my bridge", M39 is held back), CH4_090 (antidote stew, M34), CH4_130 (Kobu and the raft, M36); add M38 lines for the cat scrap and the shield fight. Also check an older mismatch: M23 already recovers the stolen capsule and M31 recovers it again; make M31 recover something else or make M23 recover a decoy.
- P6 (Chapter 5) core: M41, M43, M44, M46, M49, M50. Held back: M42, M45, M47, M48.
  Moved in: M43 briefing, Karasu tells Haru where the Kujo vans went. M44 is the first harbor visit (loading dock). M46 ends with Tetsu slipping away to face Shiro alone. M49 opens with a cutscene of Tetsu climbing to the Kurosawa roof; build only the kurosawa_hq rooftop. M50: the clan shares Miso's Oath Feast (oath_feast unlocks), Ginko says the ledger reached old Kurosawa; miso_dab goes on Miso's Chapter 5 shop list.
  Not needed for core: hitching, the container maze, shoe maze, koi, inverted escort. Dialogue for M41 to M50 is not written yet: write the core six only.
- P7: P7-088 builds Ginko's side-job board and splits the 20 held-back missions into tasks. antidote_stew stays a side-job reward (M34).

## Cosmetic makers still missing (P2-153, 2026-10-14)
The wardrobe lists an owned cosmetic with no 3D model as "Not ready yet" (`WEARABLE` in src/meta/shop.ts maps items.json ids to rat cosmetic ids in `COSMETIC_MAKERS`, src/actors/rat/cosmetics.ts). Chapter 1 is complete (sunglasses, toothpick, gold chain). Each phase plan below needs one task that builds its chapter's makers before the unlocking mission: a maker in `COSMETIC_MAKERS`, the id in save.ts `COSMETIC_IDS`, the `WEARABLE` row, a rat_sockets shot and a den_shop_wardrobe style wardrobe shot. Every unlocking mission is core.
- P3 (Chapter 2): cigarette (mouth, M11, unlit; a stub like the toothpick), scarf_knit (neck, M16), bandana_red (head, M17; `makeBandana` already defaults to red, only the `bandana` entry is the olive Dobu-kai one, so add a `bandanaRed` entry), hachimaki (head, M18, a white headband knotted at the back), fedora (head, M20, must clear the ears).
- P4 (Chapter 3): eye_patch (eyes, M23), leather_vest (body, M27; cloth on the body field like the haori), haori_mini (body, M30; start from Tetsu's `makeHaori`, cut shorter for Haru).
- P5 (Chapter 4): foil_tooth (mouth, M40, reward only).
- P6 (Chapter 5): aviators_gold (eyes, M41; reuse the sunglasses wrap shades with gold rims and flat lenses), silent_bell (neck, M49, reward only, a collar with a stuffed bell).
- Each item also needs its shop icon (`icon_<id>`) checked against the model once it exists (art-reviewer FIT RECHECK).

Status 2026-10-14: P2B is planned (plan file harness/state/plan_P2B.json, tasks P2B-002 to P2B-034, P7-097 and P7-098 moved in). Do not add these again. See decisions.md "P2B plan: Look and life".

Status 2026-10-20: P3 is planned (plan file harness/state/plan_P3.json, tasks P3-003 to P3-036, with P3-001, P3-002 and P2-063 folded in; P2-024 split into P3-023 and P7-101). GAME.md "Chapter 2 systems" is the contract for the new systems. Do not add these again.

Status 2026-10-21: P4 is planned (plan file harness/state/plan_P4.json, 35 new tasks, with P2-064 folded in). GAME.md "Chapter 3 systems" is the contract for the new systems. Do not add these again. See decisions.md "2026-10-21 Chapter 3 plan (P4)".

## P5 note from the P4 plan (2026-10-21)
- M23 now recovers an empty capsule (the Dobu-kai took the message out). M31 must recover the message itself, not the capsule: rewrite M31's beat and its dialogue in the P5 content task.
- M26 stores a four digit evidence room code in the save (seeded per save); M35's keypad reads it from there.

Status 2026-10-29: P5 is planned (plan file harness/state/plan_P5.json, tasks P5-001 to P5-035). GAME.md "Chapter 4 systems" is the contract. Do not add these again. See decisions.md "2026-10-29 Chapter 4 plan (P5)".

Status 2026-11-05: P6 is planned (plan file harness/state/plan_P6.json, 35 new tasks, with P6-001 to P6-006 folded in). GAME.md "Chapter 5 systems" is the contract. Do not add these again. See decisions.md "2026-11-05 Chapter 5 plan (P6)".
