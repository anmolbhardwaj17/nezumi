# Critical path audit (P4-058)

Date: 2026-10-27. Source: Anmol's feedback that some last steps can be reached directly, that some missions end back at the start, and that steps and checkpoints are unclear.

## How this was done

This is a static read. Nothing was run. I read the mission defs (`src/missions/defs/*.ts`), the region layouts and anchors (anchor positions below come from the real layout code, dumped once with a throwaway test), the mission scripts' header comments, `regions.json` route notes and the travel gates. A builder is running and a sweep is running, so I did not start the game.

Where a skip is a judgement from numbers (a jump height against a ledge height), the builder task starts with a headless probe that proves or kills the claim before any fix.

Verdict words: OK, skippable, backtrack, checkpoint late, unclear text.

Positions are (x, y, z) in metres. The distance between two points ignores y.

## Findings that apply to every mission

1. Region skips are already closed. Every mission has a `travelGate`, so a player cannot reach a later region early. All the real risk is inside one region.
2. A checkpoint is saved when a list of objectives is done (`done: [...]`). To put a checkpoint inside a long step, the step must be split into two, or the checkpoint must use a `zone`. The fix tasks say so.
3. A reach step only counts while it is the active step (`after` chain). So a later reach target is skippable only when the earlier target does not force the hard move and the later target can be walked to. That is why only M01 shows a skip.
4. Several steps name a place in another region than the one the player is standing in (M02 `drop`, M04 `noren`, M07 `drain`, M24 `door`). The marker for those must lead to the link in the current region. This belongs to P4-057, so I added a note there and made no new task.

## M01 Rain on Tin (den)

Start spawn_nest (-2.10, 0, 1.01). End hatch (4.60, 0, -0.30), 6.9 m away. No backtrack.

| Step | Verdict | Reason |
|---|---|---|
| move (a_ladder -2.01, 0, -1.00) | OK | Short walk, text names the target. |
| climb (shrine y 0.70) | OK | 0.70 m needs the ladder or a double jump and grab. |
| squeeze (a_chest_east -0.60, 0, 1.29) | skippable (probable) | The chest top is 0.474 m. A full jump reaches 0.50 m and a ledge grab reaches 0.155 m more (TECH jump table). The arch above the chest is open up to 1.5 m (`PIER.archBottom`). So the rat can hop onto the 30 cm thick chest and drop on the east side, never touching the 9 cm slot. The den test "seal the arch" only casts rays at y 0.2, so it does not see this. The step completes on arrival at a floor point east of the chest, so the hop counts. |
| pipe (a_bridge_east 3.10, 0, -0.50) | OK | Dropping into the trench sends the rat back (`inTrench` then `fell()`). The pantry shelf run is the other real route. |
| pups (hatch) | OK | Ginko waits at the hatch. |

Checkpoints: cp_shrine (on the dais, before the drop), cp_drawer (pipe west foot, before the pipe), cp_pipe (pipe east foot, before the pups). All OK.

Fix: task added (M01).

## M02 Kitchen After Close (den, kitchen)

Start a_pipe_foot (0.00, 0, -0.95). End pantry (0.27, 0, -1.40), 0.5 m from the start.

| Step | Verdict | Reason |
|---|---|---|
| pipe (floor_drain -1.20, 0, 0.85) | OK | Forced by the link. |
| shadow (shade_a -1.15, 0, -1.15) | OK | Stealth walk, the cook's cone is the lesson. |
| scraps (count 2 of 3) | OK | The rind (-0.45, 0, 1.72) and noodle (0.35, 0, 1.10) are on the floor. The chashu (0.33, 1.27, -1.93) is on the back shelf. A player can deliver the two floor scraps first, but then the chashu is the last scrap, so the shelf climb is still forced by `last`. |
| lid, hide (scripted) | OK | State based, no place to stand. Text is covered by P4-057. |
| last (floor_drain) | OK | |
| drop (pantry) | OK, end near start has a reason | The drain link opens only after the last scrap and the den pipe closes. The scraps fall into Miso's pantry. It is forced, not a shortcut. |

Checkpoints: cp_shade, cp_scraps (after two scraps, before the lid), cp_hid. All OK.

## M04 Paper in a Capsule (den, kitchen, shotengai)

Start den.hatch. First goal is the kitchen. End ramen_noren (6.00, 0, -3.72).

| Step | Verdict | Reason |
|---|---|---|
| pipe, capsule, noren | OK | Links gated; the noren opens only with the capsule. |
| row (drop_tobacco_machine 9.34, 0, 3.21, radius 0.9) | OK | Routes A (lantern line) and B (bike rail) are real alternatives. |
| drop (same machine) | OK, note | Steps row and drop share one place, so step 4 and 5 complete back to back. Fine, but P4-057 numbers will show two steps for one spot. |
| back (ramen_noren) | backtrack, by design | 7.7 m back past the officer. Reason: the noren is the only way home to the kitchen, Ginko waits there, and missions.json beat 5 says "any route". Kept. |

Checkpoints: cp_kitchen, cp_arcade (before the vending row), cp_delivered (a step from the coin return, before the walk back). All OK.

## M05 Grates and Gutters

Skipped. P4-056 covers it.

## M07 The Night Cook's Trap (den, kitchen)

Start a_pipe_foot (0, 0, -0.95). End spawn_nest (-2.10, 0, 1.01), 3.2 m away.

All steps OK. The drain opens only when the cage is disarmed and Kobu is free and close (`travelGate`). The den end is Kobu's home, so the short distance has a story reason. Checkpoints cp_kitchen, cp_freed (before the cage), cp_den are fine.

## M09 The Watcher (shotengai)

Start m09_start (18.05, 0, 3.55). End ramen_noren (6.00, 0, -3.72), 12 m west. No backtrack.

All steps OK. Lure must happen before the capsule step, so Mori cannot be walked past. Checkpoints: cp_cover (after the wrapper cutscene), cp_hidden (pawn shop gap, with the capsule). A `capsule_seen` fail restarts at cp_cover and repeats the lure, which is short. Fine.

Text: the hide step has no marker and names the umbrella stand and the shutter gap only in words. P4-057 covers it.

## M10 Sakazuki (den, kitchen)

Start tetsu_mat (3.60, 0.08, 1.30). End tetsu_mat. Same place, with a story reason: the ceremony is at his mat and the finale cutscene plays there.

| Step | Verdict | Reason |
|---|---|---|
| pipe, candle (0.76, 0, 1.48) | OK | Candle is a floor pickup, short. |
| salt (-0.68, 1.20, -1.94) | OK | Spice shelf needs the cord. |
| sake (1.15, 0.90, -1.50) | OK | Needs the stool jump and grab. The drain stays shut until the sake is taken. |
| home (floor_drain) | checkpoint late | After the sake there is no checkpoint. The last one is cp_salt (-1.15, 0, -1.15). A catch on the way to the drain repeats the stool climb and the sake. |
| cook, mat | OK | |

Fix: task added (M10).

## M11 Golden Dragon (pachinko)

Start pachinko.entrance (3.80, 0, 0.35). End back_exit (14.90, 0, 11.55). No backtrack.

| Step | Verdict | Reason |
|---|---|---|
| doors | OK | |
| rows (b_top 10.85, 1.60, 8.05) | unclear text | The text says "Cross the machine rows and jump up island B's service gap". The goal is the steel top of island B, 1.6 m up, after the wall kick chimney. The text never says "get on top". A player can stand in the gap and not know what is wanted. |
| duct (2.65 m), box (staff_desk 18.30, 0.72, 9.02), exit | OK | High targets force the climbs. Camera and bagman are real obstacles. |

Checkpoints: cp_hall, cp_duct, cp_drop (desk's lee). All OK.

Fix: task added (M11, text only).

## M16 White Vans (back alley, den)

Start street_end (24.55, -0.12, 0.10). Nests (14.95, 0, -0.35). Drain (12.50, 0, -1.08). End den nest. No backtrack.

| Step | Verdict | Reason |
|---|---|---|
| alley (m16_nests) | OK | Bait and gas are the lesson; shelf routes exist. |
| gather | OK | Four nests from x 3.4 to x 14.35. |
| drain | checkpoint late | The last checkpoint before the sprayer is cp_nests at (14.95, 0, -0.35), taken before any pup is gathered. Pup 4 sleeps at x 3.4, nine metres past the drain. If the sprayer catches the line after the gather, the player repeats the gather of all four pups. The hard part is the walk back to the drain with four pups. |
| den, home | OK | Drain opens only when the line is together. |

Fix: task added (M16).

## M17 Gutter Society (shotengai, gadoshita)

Start ramen_noren (6.00, 0, -3.72). End izakaya_counter (15.80, 0.95, 5.10) in another region.

| Step | Verdict | Reason |
|---|---|---|
| notice (vending_row 6.13, 0, 2.55) | OK | |
| lose (marker a_drainpipe 4.42, 0, -3.62) | unclear text | The marker is 1.6 m from the start, back behind the player, while the vending row they just walked to is 6 m south. The hiding choices are a vending machine slot, the drainpipe and lantern line, the bike rail and the pawn shop gap. One marker on the start corner sends the player back for no reason. |
| exit (west_arch), lane, fight, deliver | OK | Counter is 0.95 m, so the crate stair or the pillar routes are forced. |

Checkpoints: cp_tracks, cp_fight. OK. After the loss the grunts are gone, so no checkpoint is needed in the arcade.

Fix: task added (M17).

## M18 Denki's Toy

Skipped. P4-056 covers it.

## M20 The Ambush (pachinko, back alley, storm drains)

Start pachinko.entrance. End storm_drains.entrance_grate (0.16, 0.14, 1.02). No backtrack.

All steps OK. Gates: back exit after the chase, the drain only after the alley. Checkpoints cp_ambush, cp_chase (corridor), cp_alley (arcade_back 0.62, 0.20, 0.05, 12 m before the drain) are well placed.

Nit, no task: the first step reads "Head for the staff room, as usual". It has a marker (staff_door 13.55, 0, 5.45), but "as usual" names no action. P4-057's lint will catch it.

## M22 A Crow Wants Shiny Things (rooftops)

Start ladder_top (2.00, 0, 0.75). Nest (14.25, 0.90, 10.75). Roof C ball (18.77, 0, 10.62).

| Step | Verdict | Reason |
|---|---|---|
| shade (laundry_roof 3.00, 0, 9.60) | OK | Crows are the pressure. |
| ring, cap | OK | Nest is up route A or B. |
| bridge (gutter_ball) | OK | Roof C is reached only by the cable bridge. |
| ball (back to nest) | checkpoint late | The ball is fetched on roof C and carried back over the same cable bridge in the gusts. There is no checkpoint on roof C. A fall on the way back restarts at cp_bridge (15.20, 0.90, 10.00) on the west side, the ball is back in its gutter, and the player crosses the cable twice again. The return trip is the hard part and costs the outbound trip every time. |

The round trip itself is the story (Karasu wants the ball at his nest), so no backtrack finding.

Fix: task added (M22).

## M23 The Offering Table (shrine, rooftops)

Start steps_bottom. End rooftops.antenna (20.80, 0, 10.00). No end-at-start.

| Step | Verdict | Reason |
|---|---|---|
| gate, tunnel | OK | The north strip is open gravel beside the tunnel. It counts as past the tunnel but it is the loud, exposed route, so it is a fair alternative, not a cheat. |
| capsule (offering table) | checkpoint late | cp_tunnel is at the tunnel mouth, before the 43 torii. Being caught by the priest at the table repeats the whole tunnel. No checkpoint exists past the tunnel until the chase. |
| home (back to the tunnel mouth) | backtrack, by design | The cat ambushes at the mouth, then the player runs back up to the eave. This is the mission's story (the way out is blocked), not an accident. Kept. |
| escape, eaves, cable | OK | The cable link opens only after the escape. |

Fix: task added (M23).

## M24 Thirty Years of Rain (kitchen, back alley, past era)

Start kitchen floor_drain (-1.20, 0, 0.85). Door (5.05, 0.18, -1.22). Stairs about (12.25, 0, 0.42).

All steps OK. The back door gap opens only with the fish cake in the mouth. The final step returns to the back door, which is the kitten's home, so it has a story reason. Nit, no task: no checkpoint after the cord climb, so a catch on the counter repeats a 10 second climb. Not worth a task.

## M26 Steam (sento)

Start entrance_shoes (1.00, 0, 2.40). End drain_channel (12.85, -1.10, 10.60). All steps OK. Wet tiles and the slide make the drain a real route. cp_lockers and cp_page are well placed (page in the teeth, before the escape).

## M27 The Inspector's Cat (back alley, rooftops)

Start street_end (24.55, -0.12, 0.10). Mori walks west to the arcade back door near x 0.6. The roof ladder is at alley x 21.5 (`ROOF_LADDER`), 3 m from the start.

| Step | Verdict | Reason |
|---|---|---|
| alley (tail) | backtrack | The tail ends about 21 m west of the ladder, then the link to the rooftops lets the player climb at the east end again. The player walks back past where they started, for no story reason. |
| ladder, roofs (c_plank_w 23.25, 0.02, 12.80) | OK | The cable bridge is forced. |
| canyon, tail | OK | |
| window (mori_window 38.12, 1.12, 13.02) | checkpoint late | The hardest jump is sprint, jump and double jump from the window unit over the slot onto the sill. The checkpoint before it is cp_canyon at the crossing board (c_plank_w), which also repeats the board, the coping, the outdoor unit and the whole timed tail of Mori. A fall off the unit costs all of that. |
| reveal, leave, vent, denki | OK | The vent is 1.7 m from the window, so there is no long walk. |

Fix: task added (M27).

## M28 Flood Night (den)

Start spawn_nest. Shrine is 2.7 m away, by story. All steps OK. Checkpoints cp_pups and cp_drain carry a clock so the water is fair. Travel is shut, so there is no region skip.

## M30 White on the Rooftops

Not audited. It is still being built (uncommitted files in the working tree, P4-034). From its def: start karasu_nest, end at the sign, no backtrack, checkpoints cp_tanks, cp_maze, cp_sign sit before each hard part. Re-run this audit for M30 after P4-034 is verified.

## Tasks added

| Id | Mission | Fix |
|---|---|---|
| P4-059 | M01 | Close the hop over the chest, finish the step on the real squeeze. |
| P4-060 | M10 | Checkpoint after the sake. |
| P4-061 | M11 | Reword the rows step to say "top of island B". |
| P4-062 | M16 | Checkpoint after the pups are gathered. |
| P4-063 | M17 | Lose-them marker and text no longer point back at the start (after P4-057). |
| P4-064 | M22 | Checkpoint on roof C with the ball. |
| P4-065 | M23 | Checkpoint at the end of the torii tunnel. |
| P4-066 | M27 | No 21 m walk back to the ladder, and a checkpoint before the window jump. |

A note on P4-057 covers the cross-region markers, the M16 gather marker, the M09 hide marker and the M20 "as usual" text.
