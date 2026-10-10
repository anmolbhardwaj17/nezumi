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
