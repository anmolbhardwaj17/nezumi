# Core 30: the story missions we build now

Anmol, 2026-10-13: build 30 core missions now and hold 20 back as side jobs that can come back later with small changes. Do not cut the big story missions.

How we chose:
- Kept every chapter opener and finale, every character introduction, every reveal, both Tetsu flashbacks (the only play-as switches), the betrayal and truce beats, and both boss arcs (Gonzo and Shiro).
- Kept every mission that a later core mission depends on (a region, a gadget, a clue).
- Held back extra heists, errands, cooking side stories and mechanic variations where the story reads cleanly without them.
- When a held-back mission taught a mechanic or gave an unlock that the core still needs, that moved into a nearby core mission.

The data lives in `harness/data/missions.json`: `"core": true` or `false` on every mission, `"side_after"` on held-back ones, and `"moved_in"` on core missions that take something over. Nothing was deleted.

## Chapter 1: Gutter Born (7 core, 3 held back)

| Mission | Status | Why |
|---|---|---|
| M01 Rain on Tin | core | Built. Opener, teaches every basic verb. |
| M02 Kitchen After Close | core | Built. Stealth core and the night cook. |
| M03 Obaa Miso's Stove | held back | A cooking errand. Cooking is now first taught in M10, the ramen recipe unlocks after M02. |
| M04 Paper in a Capsule | core | Haru's first message: the premise of the game. Rank Runner. |
| M05 Grates and Gutters | core | Denki's introduction and the back alley. |
| M06 Fifty Yen Run | held back | Timed coin errand. The shop already lives in the den hub; its unlocks move to M04 and M05. |
| M07 The Night Cook's Trap | core | Kobu's introduction, gnaw and escort. |
| M08 Two Drops | held back | A second courier run. Squeak lure and knocking cans move to M09. |
| M09 The Watcher | core | Inspector Mori's first appearance. |
| M10 Sakazuki | core | Finale: the cup ceremony and the gold chain. |

## Chapter 2: Paper Lanterns (5 core, 5 held back)

| Mission | Status | Why |
|---|---|---|
| M11 Golden Dragon | core | Opener and the pachinko parlor, where the M20 ambush happens. |
| M12 Under the Tracks | held back | Extra courier run. The tracks first appear in M17. |
| M13 Night Shift | held back | Konbini scavenge. Cameras move to M11; the konbini waits for its side job. |
| M14 Banquet for Forty | held back | Cooking set piece. Tetsu's flood story moves to the end of M16. |
| M15 Box Number Four | held back | Koban retrieve. Its moves go to M26 and M35. |
| M16 White Vans | core | Kujo Pest Control arrives (they matter in Chapter 5). |
| M17 Gutter Society | core | The Dobu-kai appear. Now also the first fight. |
| M18 Denki's Toy | core | The thread-line, needed for the final rescue in M49. |
| M19 Red Lantern Night | held back | Festival courier run. The combat tutorial moves to M17. |
| M20 The Ambush | core | Finale: the capsule is stolen and Gonzo rises. |

## Chapter 3: The White Cat (7 core, 3 held back)

| Mission | Status | Why |
|---|---|---|
| M21 Dawn Market | held back | Travel to meet Karasu. Chapter 3 now opens on the rooftops in M22. |
| M22 A Crow Wants Shiny Things | core | Karasu's introduction; he points to the shrine. |
| M23 Shiro | core | Shiro's introduction and the pepper pellet. |
| M24 Thirty Years of Rain | core | Flashback 1 as young Tetsu: the kitten. |
| M25 The Fox's Offering | held back | Medicine errand. Haru now first hears the name Shiro from Mori in M27. |
| M26 Steam | core | Mori's notebook page: the "S" clue and the code for the M35 heist. |
| M27 The Inspector's Cat | core | The reveal: Shiro lives with Mori. |
| M28 Flood Night | core | Flashback 2: the choice that drives the whole story. |
| M29 Wires | held back | Sabotage errand. The firecracker now unlocks after M27. |
| M30 White on the Rooftops | core | Finale: Shiro lets Haru go with a message. Rank Made Rat. |

## Chapter 4: Drowned Quarter (5 core, 5 held back)

| Mission | Status | Why |
|---|---|---|
| M31 Into the Drowned Quarter | core | Opener and Dobu-kai territory (swimming, currents). |
| M32 Third Rail | held back | Subway courier run. The subway waits for its side job. |
| M33 Gonzo's Ledger | core | The ledger clue and the bottle-cap shield for the boss. |
| M34 Cheese Wars | held back | Timed cooking errand. The antidote stew stays its reward. |
| M35 Evidence | core | The police evidence room heist, paying off M26. |
| M36 Undertow | held back | Raft escape set piece. |
| M37 Last Train | held back | Chase and fight on a train. Shield fighting moves to M38. |
| M38 Bathhouse Truce | core | The false truce: a trap. |
| M39 Burn the Bridge | held back | Timed sabotage. The Dobu-kai muster is told in the M40 briefing. |
| M40 King of the Gutter | core | Finale: Gonzo boss, "The cat wants the old man." |

## Chapter 5: Oath of the Gutter (6 core, 4 held back)

| Mission | Status | Why |
|---|---|---|
| M41 Sirens | core | Opener: the raid, Tetsu is caught. |
| M42 Where the Vans Go | held back | Tail and hitching set piece. Karasu tells Haru where the vans went in M43. |
| M43 Kujo Facility | core | Inside the facility, find Tetsu's cage. |
| M44 Cages | core | Free everyone, clan and Dobu-kai alike. |
| M45 Old Debts | held back | Ledger delivery subplot. One line in M50 closes it. |
| M46 Typhoon Warning | core | Free Tetsu from the boat; he leaves to face Shiro alone. |
| M47 Obaa Miso's Last Recipe | held back | The feast before the last night. The Oath Feast moves to the M50 morning. |
| M48 Tetsu's Walk | held back | Unseen escort. M49 opens with Tetsu's walk as a cutscene. |
| M49 White Cat, Red Neon | core | Final boss and the rescue: a rat saves a cat. |
| M50 Oath of the Gutter | core | Epilogue: Ginko becomes oyabun, credits. |

Totals: 30 core (7, 5, 7, 5, 6) and 20 held back (3, 5, 3, 5, 4). Every rank, every gadget and both play-as-Tetsu flashbacks stay in the core.

## What moved

Unlocks (the held-back mission keeps its own reward too; getting it twice does nothing):

| Unlock | Was | Now |
|---|---|---|
| Cheese Rind Ramen (dish) | M03 | M02 (Haru brings the rind) |
| Sunglasses, Toothpick | M06 | M04 (first wages as a runner) |
| Menma Crunch (dish) | M06 | M05 (Denki's snack) |
| Onigiri Bite (dish) | M13 | M16 |
| Red Bandana, Tsukune Skewer (dish) | M12, M14 | M17 |
| Hachimaki | M14 | M18 |
| Fedora | M19 | M20 |
| Dancing Bonito (dish) | M21 | M22 (Karasu pays in bonito flakes) |
| Inari Broth (dish) | M25 | M24 |
| Firecracker (gadget) | M29 | M27 |
| Oath Feast (dish) | M47 | M50 |
| Antidote Stew (dish) | M34 | stays with the M34 side job |

Ingredients that came only from held-back missions go on Miso's shop list in their chapter: scallion and menma (Ch1), rice, nori and umeboshi (Ch2), inari skin, dashi and ginger (Ch3), miso (Ch5). Chicken scrap, tare and charcoal become optional pickups in M17.

Mechanics and first appearances:

| What | Was | Now |
|---|---|---|
| Cooking and dish buffs | M03 | M10 |
| Squeak lure, knocking cans, distractions | M08, M03 | M09 (pull Mori away) |
| CCTV cameras | M13 | M11 (one camera on the staff corridor) |
| Under the tracks: train noise, smoke, heat | M12 | M17 |
| Combat basics | M19 | M17 |
| Tetsu's flood story (foreshadowing) | M14 | end of M16 |
| Sleeping humans (wake meter) | M15 | M26 (bathers) |
| Slippery floors | M21 | M26 (wet tiles) |
| Crowds | M19 | M27 (pedestrians) |
| Mission timer | M06 | M28 (rising water) |
| Drawer interact, order choice | M15, M08 | M35 |
| Throwing food at a cat | M21 | M38 (the hired cat) |
| Shield fighting | M37 | M38 (break out of the trap) |
| Where the vans went | M42 | M43 briefing (Karasu) |
| Tetsu's walk to the roof | M48 | M49 opening cutscene |

Things only side jobs use wait for them: the konbini, fish market and subway regions, the koban box, the harbor container maze, the Kurosawa genkan, office and koi pond, drunk AI, cold zones, forklifts, electric hazards, trains and the third rail, the raft, hitching, koi and the inverted escort. That is three fewer regions to build now.

## Dialogue that needs a small rewrite

- Chapter 1 (task P2-162): M09 gets Ginko teaching the squeak lure and knocking cans; M10 gets Miso's line for Haru's first time at a stove; CH1 gets Miso inviting the new runner to her stall after M04; M05 gets an optional Denki line for the menma crunch recipe. Nothing else in Chapter 1 refers to M03, M06 or M08.
- Later chapters (noted for the P3 to P6 planners): CH2_080 "Banquet leftovers" (M14); M40_050 "You cut my bridge" (M39); CH4_090 antidote stew (M34); CH4_130 Kobu and the raft (M36); new lines in M11 (camera), M16 (flood story), M17 (fight, tracks, pickups), M22 (bonito payment), M27 (firecracker), M38 (cat scrap, shield fight). Dialogue for M41 to M50 is not written yet, so it is written for the core from the start.

## Story check

- Chapter 1 still reads as a full arc: Haru wakes, raids the kitchen, carries his first message, meets Denki and Kobu, crosses Mori, and earns the cup. Miso is in the den from M02 on.
- Chapter 2: the first big job (Golden Dragon), Kujo's vans, the Dobu-kai tail Haru and then fight him, Denki's thread-line, and the ambush with Gonzo. Shorter, but every beat in the chapter summary that drives the plot is there.
- Chapter 3 is the heart and stays almost whole: Karasu, Shiro, both flashbacks, Mori's notes, the reveal at Mori's window and the rooftop chase. Starting on the rooftops loses only the walk through the market.
- Chapter 4: into the drains, the ledger, the police heist, the truce trap, and Gonzo. The war reads as one push toward Gonzo instead of a long campaign.
- Chapter 5: the raid, the facility, freeing everyone, the typhoon boat, the final fight on the roof, and the morning after. The feast and Tetsu's walk become short scenes inside M46, M49 and M50.

## Adding them back

- Each held-back mission becomes a side job on Ginko's board in the den hub. It shows up after its `side_after` core mission is done (for example M03 after M02, M21 after M20) and stays there. Side jobs are optional, replayable and never block the story or the Next button.
- To add one back: build its mission def and solution like any mission, then set `"side_ready": true` in missions.json. The board lists it from then on. Its briefing may need a line or two where the story has moved on.
- To put one back into the main story instead, set `"core": true` and remove what it gave away from the `moved_in` of the core mission that took it over.
- The board and the 20 side jobs are task P7-088 (priority 4). It will be split into one task per side job when it comes up. Suggested order by story value: M21, M25, M19, M14, M47, M48, M03, M08, M06, M12, M13, M15, M29, M34, M36, M39, M37, M32, M42, M45.

## Tasks

- P2-160 builder: the game follows the core flag (Next, mission select, chapter progress and cards, results) and applies the moved unlocks.
- P2-161 builder (tooling only): phase gates and the dashboard count the 30 core missions.
- P2-162 content-writer: the Chapter 1 dialogue lines above.
- P7-088 planner: the side-job board and the 20 held-back missions.
- Skipped: P2-018 (M03), P2-028 (M06), P2-031 (M08). P2-024 (the arcade's east half, dawn and day) moved to P3, where M11 and M18 need it.
