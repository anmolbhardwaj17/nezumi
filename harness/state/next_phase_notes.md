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
