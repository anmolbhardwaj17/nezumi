# Environment polish audit (P7-273, 2026-11-14)

Anmol: "in some environments some walls are so empty or have nothing in there that it feels, oh man, game is not polished yet. Same goes for the terrace part also ... maybe it's because of the texture, maybe it's because of the color grading and atmosphere." Then: "There are many other places also which can have some things here and there to give it more rich vibe."

This audit walked every built story region at the game camera (the real follow camera at rat height, HUD off, Medium), by day, dusk, night, fog, rain and storm where the region has them. It looked for blank walls, bare floors, noisy or stretched textures, odd light, test level spots, and, for every place the player passes, whether it feels lived in. The rooftops got an A/B of every look factor on the same poses. Every finding below was read by eye on the sheets.

Built at commit 43f99812 (a clean snapshot in `.worktrees/audit`, so the builders' half done pachinko and arcade changes are not in it).

## How it was made (rerun it any time)

- Look proof set: `node harness/bin/lookproof.mjs --set env_audit --no-build --ok-on-fail` (90 shots, 30 views).
- Walk set (137 shots, 23 views, every story region): `node harness/bin/shoot.mjs --script harness/verify/scripts/env_audit.js --quality medium --size 1280x720 --hud off` (filter with `?eaviews=roof_day,harbor`). Poses come from the regions' own view scripts (their player paths) plus two high looks over roof A and roof C.
- Rooftops A/B (90 shots): the same with `--url "index.html?debug=1&eamode=ab"`: each pose as is, grade off (`region('grade', {on: false})`), fog off (`fogScale` 0 on the base, time and weather layers through `region('regionLook')`), AO off, bake off, grade and fog off. Visual clock held at 12.4 s.
- Roof texture A/B without touching game code: `shoot.mjs --overlay <dir>` serves `<dir>/assets/textures/tex_roof_tar_gravel.webp` (and `tex_concrete_oily`) before `public/`. A flat file of each map's mean colour (normal map flat, alpha = roughness) gives the "flat" column (`&eatag=flat`); the tar with its contrast cut to 30% round its mean gives the proposed fix (`&eatag=soft&eaviews=day`).
- Sheets: `node harness/verify/scripts/env_audit_sheet.mjs --dir <shots> --out harness/reports/shots/env_audit_<name>.png --cols 4 --title "..." '<prefix>*'` (labelled tiles, 1600 px, under 2 MB).
- Numbers: floor noise is the mean neighbour luminance step over the bottom 30% of a 320 x 180 copy of the frame (the floor round the rat); "blank wall" is the share of 8 x 8 blocks in the wall band (15 to 55% of the height) with a luminance spread under 2.5.

Sheets (all read by eye): `harness/reports/shots/env_audit_*.png`:
- walk: `env_audit_den`, `_kitchen`, `_shotengai_night`, `_shotengai_day`, `_alley`, `_pachinko_gado`, `_rooftops_day`, `_rooftops_night`, `_koban_shrine_sento`, `_drains_kujo`, `_harbor_kurosawa`;
- look proof poses: `env_audit_lp_den`, `_lp_kitchen_alley`, `_lp_shotengai`, `_lp_rooftops`, `_lp_pachinko_gado`, `_lp_shrine_sento`, `_lp_koban_kujo`, `_lp_drains`;
- rooftops A/B: `env_audit_rtab_day_1`, `_rtab_day_2`, `_rtab_day_3`, `_rtab_dusk`, `_rtab_fog`, `_rtab_rain`, and the fix proof `env_audit_rtab_day_fix`.

Not built, so not audited: konbini (M13, M34), fish_market (M21, M47), subway (M32, M37).

## The rooftops: why they look bad

The rooftops are seen in 6 missions: M22 and M50 by day, M27 at dusk, M23 in night fog, M30 and M48 in night rain. The bad look is the day (the region's P7-177 dressing pass was also by day).

### A/B result (mean absolute change against the base frame, 0 to 255; floor noise as above)

| factor | day (6 poses) | dusk (3) | night fog (3) | night rain (3) |
|---|---|---|---|---|
| roof texture flat | 2.1 to 3.8, **floor noise 22.7 to 1.5-6** | 0.8 to 1.9 | 0.8 to 1.9 | 2.2 to 4.1 |
| grade off | 2.3 to 4.0 | 6.3 to 6.7 | 5.6 to 6.1 | 8.4 to 8.9 |
| fog off | 0.6 to 1.8 (6.0 on the high look) | 0.5 to 1.3 | **7.8 to 9.1** | 4.4 to 6.0 |
| AO off | 0.6 to 1.3 | 0.7 to 1.1 | 0.7 to 0.8 | 1.9 to 2.4 |
| bake off | 2.4 to 14.4 | 10.4 to 20.9 | 6.4 to 15.1 | 8.3 to 17.7 |

(The bake carries the contact shade and the lamps' bounce; it helps every frame and is not the problem.)

### What matters most

1. **By day, the roof texture.** `tex_roof_tar_gravel` has a spread of 30 on a mean of 54 (56% of its mean: the Kurosawa roof is 12%, the loading dock 8%). The day look lifts the tar x2.4 (`tarDayLift`), and the spread grows with it: the floor becomes a loud blue grey salt and pepper of white stones over 35 to 50% of every rat height frame. Its floor noise is 20 to 25, the highest of any region but the sento's mosaic (the arcade's tiles 11 to 15, the den 15 to 17, the Kurosawa roof 6). Grade and fog barely change the day frame (2 to 4 and under 2). Cutting the map's contrast to 30% round its mean (`env_audit_rtab_day_fix.png`, middle row) brings the floor noise down to 8 to 11, in line with the other regions, and the roof reads as a sun bleached tar roof with the rat, the crates and the props standing out on it.
2. **By day, the flat grey frame.** The day frames have the lowest colour of the game (saturation 0.10 to 0.15; harbor day 0.11; the arcade by day 0.35): white sky, beige walls, grey parapets, grey floor, no sun shadows under the high overcast. The tar fix helps most, but the frame still needs a few warm and coloured accents at rat height (pots, a blue tarp, coloured crates, signs on the stair hut) and a touch more key light direction.
3. **By day, the dressing.** The parapets are long, bare, clean bands of concrete at rat height on every roof; roof B and roof C are wide open floors with nothing between the rat and the far wall (`roof_day_roof_b`, `roof_day_roof_c`, `roof_day_cable`). Real roofs have scuppers with rust streaks, conduit and pipes along the parapet foot, tar patches, puddle rings, bird droppings, potted plants, buckets, a broom, a hose, old bricks holding down a tarp, a chair and an ashtray by the stair hut.
4. **In night fog, the fog.** Fog off changes the frame by 7.8 to 9.1, the most of any factor at night: the city and the far blocks go to flat blue cut outs and the cable and roof C views are 62 to 84% blank. The fog is the mood of M23's end, but it is too thick for the rat's own roof: thin it (`fogScale` 0.5 to about 0.3) and keep the far blocks' lit windows glowing through it.
5. **At dusk and in night rain, the grade** is the biggest factor (5.6 to 8.9; it cuts saturation by about a quarter), but those frames already read well (dusk is the best looking time of the rooftops). Leave them, or lift the rain grade's saturation 0.8 to 0.9.

### Proposed rooftops fix (one task, then a dressing task)

- Day tar: `softenMap(tarA, {mean: <tar map mean, linear>, strength: 0.3})` by day only (`src/render/mapSoften.ts`, P7-262; no texture memory, the tar already has its own material). Night keeps the map as is (the gravel reads as wet grit in the rain). Rebake day.
- Day look: a slightly warmer, more directional key (the high overcast sun at 50 to 60 degrees, soft shadows a bit stronger), saturation of `rooftops/day/clear` 0.8 to 0.9. Check `hue_all` and `preset_grade`.
- Night fog: `weathers.fog.fogScale` 0.5 to 0.3; keep lightcheck over 0.09 on the cable view.
- Dressing (render only along the parapet feet, nothing over 0.35 m out on the gap faces, no new solids on roof A without a `catNav.ts` hole): see the rooftops task list below.

## Ranked findings, all regions

Score = how bad (1 minor, 2 clear, 3 reads as unfinished) x how often it is seen (1 one or two missions off the main path, 2 two or three missions, 3 a few missions, 4 many missions on the main path, 5 most of the game), the prop audit's scale.

| # | region | finding | shots | bad | seen | score |
|---|---|---|---|---|---|---|
| 1 | rooftops | day tar is a loud salt and pepper speckle over half the frame | roof_day_*, rtab_day_* | 3 | 4 | 12 |
| 2 | rooftops | parapets bare at rat height on every roof; roof B and C open floors empty | roof_day_roof_b, _roof_c, _cable, _over_a | 3 | 4 | 12 |
| 3 | shotengai | dark brick piers and closed shutters between the shops bare at rat height; few goods, signs or bins on the street floor | sg_night_alley_mouth, sg_night_noren, sg_heavy_rain_drips, sg_dawn_tobacco_drop | 2 | 5 | 10 |
| 4 | back_alley | big dark blank walls: the kitchen back door is a flat pale slab; the walls by the denki vent and the stairs are plain with nothing at rat height (33 to 39% blank wall) | alley_*_kitchen_back_door, alley_*_denki_vent, alley_*_stairs | 2 | 4 | 8 |
| 5 | harbor | the warehouse is bare corrugated walls over an empty concrete floor with a few boxes: reads as a test level | harbor_*_floor_east, _warehouse_floor, _load_w, _facility_gate | 3 | 2 | 6 |
| 6 | harbor | the crane leg base is a flat tan slab with an inset panel and a ladder (no steel, bolts or paint wear) | harbor_*_crane_base | 3 | 2 | 6 |
| 7 | shotengai | the koban corner is a flat white tile wall with one poster | sg_night_koban_corner, sg_day_koban_corner | 2 | 3 | 6 |
| 8 | den | the hub floor between the nests and the bench is a wide empty grey; upper brick bare over the shelves | den_night_bench, den_day_bridge, den_m01_ladder | 1 | 5 | 5 |
| 9 | rooftops | the day frame is flat grey, no colour at rat height (saturation 0.10 to 0.15, the lowest of the game) | roof_day_* | 2 | 2 | 4 |
| 10 | gadoshita | the east and west arch floors are empty asphalt; the bricked arch is a blank wall | gado_east_arch, gado_west_arch, gadoshita_rain_east | 2 | 2 | 4 |
| 11 | ramen_kitchen | the back door gap is a dark empty door over a dark mat | kitchen_night_back_door_gap | 1 | 3 | 3 |
| 12 | storm_drains | reads well; the ledger corner wall is 46% blank | drains_ledger_corner | 1 | 3 | 3 |
| 13 | rooftops | night fog erases the city; the cable and roof C views are 62 to 84% blank | roof_fog_cable, roof_fog_roof_c, rtab_fog_* | 2 | 1 | 2 |
| 14 | harbor | the day is washed out (saturation 0.11), the floor near white | harbor_day_* | 2 | 1 | 2 |
| 15 | koban | hall, hall end, interrogation and camera room are bare (46 to 60% blank wall) | koban_hall, _hall_end, _interrogation, _camera_room, _office | 2 | 1 | 2 |
| 16 | pachinko | the staff corridor is a bare teal tube (60% blank); the service gap a plain purple wall | pachinko_staff_corridor, pachinko_service_gap | 2 | 1 | 2 |
| 17 | kujo_facility | the office and hall are bare cold panels with a few crates (41 to 46% blank) | kujo_office, kujo_hall | 2 | 1 | 2 |
| 18 | inari_shrine | the near cedar trunks behind the fox statue read as flat orange planks with jagged tops | shrine_fox_statue, inari_shrine_gate | 2 | 1 | 2 |
| 19 | kurosawa_hq | the roof is one plain red lit slab, no grit, puddle detail or edge debris (open by design for the boss) | kurosawa_* | 1 | 2 | 2 |
| 20 | sento | the changing room is dark and bare behind the bather; the entrance is one flat locker wall | sento_changing_room, sento_entrance | 1 | 1 | 1 |

The three worst regions after the rooftops, by total score: shotengai (16), back alley (8), harbor (14 over rows 5, 6, 14; the worst look per frame). They get priority 1 with the rooftops.

Good, keep as the bar: the den's chest and stove corners, the kitchen counters and shelves, the arcade's vending row and lantern street, the pachinko aisles and prize counter, the gadoshita grill and crate stacks, the shrine's torii tunnel and offering table, the sento bath, the drains, the Kujo cage room, the rooftops at dusk.

Not a finding: `harbor_storm_dock_edge` drops the rat into the water (the pose stands off the quay edge; my pose, not the region).

## Budget headroom per region (Medium, DPR 2; budget 250 draws, 600k triangles, 256 MB)

From the P6 gate's full run (`harness/reports/gate/P6-all.json`) with the later P7 changes noted.

| region | draws | triangles | textures MB | headroom for dressing |
|---|---|---|---|---|
| rooftops | 175 (east 160) | 262k | 216 (P7-266) | about +40 MB, +60 draws; no new solids on roof A without a catNav hole |
| harbor | 163 (dock 123) | 418k | 240.5 | about +80 draws, +150k triangles, about +10 MB (one 1024 map at most) |
| shotengai west | 241 | 304k | 251 (over 256 in CH1_end s7, s8: P7-270) | none: no new draw, no new texture; reuse surfaces and decals the half already loads |
| shotengai east | 163 | 236k | 251 | draws ok, textures none |
| back_alley | 151 | 213k | 203 | plenty |
| den | 155 | 375k | 206 (P7-265) | some (+50 draws, about +40 MB) |
| ramen_kitchen | 115 | 218k | 235 | some |
| gadoshita | 145 | 301k | 225 | some (+70 draws, about +25 MB) |
| koban | 231 | 412k | 199 (P7-265) | about +15 draws; textures ok |
| pachinko | 121 | 312k | 183 (P7-265) | plenty |
| kujo_facility | 193 | 469k | 238 | about +40 draws, +100k triangles, about +15 MB |
| inari_shrine | 109 | 398k | 214 | some; bake file 337.5 of 400 KB gzip (keep dressing out of the bake) |
| sento | 123 | 361k | 226 | some |
| storm_drains | 118 to 196 | up to 462k (fort) | 247 | textures nearly spent |
| kurosawa_hq | 111 to 116 | 343k (fight) | 202 | plenty |

Rules every fix follows (from `docs/prop_audit.md`): real meters; detail on the region's existing PropMat surfaces first (a new surface is a new draw per batch cell); repeats batched or instanced; decals through `DecalBatch` with ids the region already loads where the budget is tight; base look rule (warm only on lights); Japanese text only through the signage system and `words.json`; colliders, anchors, hide spots and objective spots unchanged; rebake the region's times after any static change.

## Richness pass: what would make each area feel lived in

Reusable now: library prefabs (`bucket`, `cable_coil`, `cable_run`, `pipe_wall`, `pipe_elbow`, `pipe_straight`, `trash_bin`, `trash_bag`, `crate_beer`, `crate_wood`, `cardboard_box`, `cardboard_flat`, `styro_crate`, `pallet`, `drum_steel`, `brick`, `brick_stack`, `bicycle`, `umbrella_open`, `stool_round`, `shelf_metal`, `can_drink`, `can_crushed`, `bottle_beer`, `bottle_cap`, `cigarette_butt`, `cigarette_box`, `paper_scrap`, `paper_ball`, `leaf_dry`, `led_beads`), the alley's exported `acUnit`, the rooftops' `dressFace`, the arcade's `shopFronts.ts`, and decals already delivered (`decal_rust_streak`, `decal_wall_water_stain`, `decal_grime_smudge`, `decal_soot_smear`, `decal_roof_tar_patch`, `decal_bird_dropping_roof`, `decal_roof_puddle_storm`, `decal_torn_flyer`, `decal_trampled_flyers`, `decal_graffiti_shapes`, `decal_sticker_cat`, `decal_gum_spots`, `decal_cigarette_butts`, `decal_receipt_crumpled`, `decal_oil_slick_dock`, `decal_container_scrape_paint`, `decal_puddle_oil`, `decal_wet_shoe_prints`, `decal_boot_prints_wet_heavy`, `decal_plaster_crumble_dust`, `decal_coffee_ring_papers`, `decal_hazard_arrow_floor`).

- **Rooftops** (most seen first: roof A start and laundry, roof B, roof C, the cable): scuppers in the parapet foot with `decal_rust_streak` below each; a conduit and a thin pipe along each parapet foot (`cable_run`, `pipe_wall`, `pipe_elbow`); tar patches and puddle rings (`decal_roof_tar_patch`, a dry `decal_water_ring`); bird droppings and feathers near the antenna and the tank (`decal_bird_dropping_roof`); by the stair hut a folding stool, a can ashtray with butts, a broom, a bucket; a blue tarp held down by bricks on roof C; a hose coil by the tank (`cable_coil`); two or three plastic pots with dead stems along roof B's parapet; on the hut a meter box and a faded sign. Colour accents: the blue tarp, a yellow bucket, green pots.
- **Shotengai** (all 14 missions pass the street): on the dark piers between shops, `decal_torn_flyer` and `decal_sticker_cat` layers (shared ids, no new texture), a small cable and conduit run at 1.2 to 2 m (`cable_run` on an existing surface), a meter box; at the shop fronts' feet a crate of goods, a folded cardboard stack, a potted plant, an umbrella stand, a trash bin and bag pair at the alley mouth (all already in the west half's batch); on closed shutters a painted shop name through the signage system and grime at the bottom. The koban corner: a notice board with flyers, a bicycle, a cone, a planter. West half: zero new draws, zero MB.
- **Back alley** (10 missions): the kitchen back door gets a kick plate, a handle, a small sign (signage), grime and a doormat; the walls by the denki vent and the stairs get downpipes, meter boxes, cable runs, a rusty shelf with bottles, a stacked crate pile, a drum, water stains and soot; at the stair foot a bicycle and trash bags. Plenty of budget.
- **Harbor** (M42, M44, M46): the warehouse needs aisles of goods: pallets with wrapped loads, drums, cardboard stacks, coiled rope, a forklift's pallet jack, hazard floor lines (`decal_hazard_arrow_floor`, yellow paint lines), oil stains (`decal_oil_slick_dock`), a desk and a clipboard by the door, fire extinguishers and signs on the walls (signage), strip lights; the crane leg base becomes painted steel (`tex_steel_girder` or `tex_container_steel` with a yellow tint) with bolt plates, a rust streak and a hazard stripe band (`tex_hazard_stripe_floor`); by day lower the exposure and add a cooler sky so the floor is not white.
- **Den** (15 missions): on the hub floor between the nests and the bench a few scattered scraps (seeds, a thimble, a bottle cap, paper), a woven mat or a cloth patch; on the upper brick walls a couple of tacked papers (flyers, a hand drawn map), a hanging string of beads, a nail with a cloth.
- **Gadoshita** (4 missions): on the arch floors a parked bicycle, a stack of beer crates, a trash bag pile, a puddle with an oil sheen, flattened cardboard where someone slept; on the bricked arch a shutter, a faded poster and a pipe run.
- **Koban** (2 missions): a notice board with flyers and wanted posters (`decal_wanted_poster_blank`), a wall clock, a coat rack with an umbrella, a water cooler, a filing cabinet, a mop and bucket in the hall; in the interrogation room a radiator stain, a cup and an ashtray; the camera room gets cables along the floor.
- **Pachinko** (2 missions): the staff corridor gets lockers, a cleaning cart, stacked ball crates, a fire extinguisher, a staff notice board and cables; the service gap gets cables, a ladder and boxes.
- **Kujo facility** (2 missions): the office gets desks with monitors and papers (`decal_coffee_ring_papers`), a whiteboard, a plant, a shredder; the hall gets hazard lines, pallets with sealed drums and a cart.
- **Inari shrine** (2 missions): the near cedar trunks get round sections with bark (`tex_bark_cedar` at a coarse tile) instead of flat cards; ema plaques and a broom near the priest house.
- **Kurosawa roof** (3 missions): grit and puddles over the slab (`decal_roof_puddle_storm`, `decal_storm_debris_scatter` near the edges only, away from the fight lanes), a cable run along the parapet, an old AC unit at the far corner.
- **Sento** (2 missions): a basket of towels and a fan in the changing room under a second warm lamp; a shoe rack and an umbrella stand at the entrance.
- **Kitchen** (7 missions): a doormat, a broom and a sack of rice by the back door.

## Fix tasks (ready `task.mjs add` lines, per region)

Priority 1: rooftops and the worst three (shotengai, back alley, harbor). Priority 2: the rest.

### Rooftops

```
node harness/bin/task.mjs add --phase P7 --priority 1 --kind polish --agent builder --title "Rooftops day: calm the tar speckle, warm the day frame, thin the night fog" --desc "P7-273 environment audit (docs/environment_audit.md, The rooftops): by day tex_roof_tar_gravel's spread (56% of its mean) lifted x2.4 reads as a loud salt and pepper over half of every frame (floor noise 20 to 25 against 11 to 17 elsewhere); grade and fog barely matter by day. Fix: softenMap(tarA, {mean: tar map mean linear, strength: 0.3}) by day only (src/render/mapSoften.ts, no texture memory); day key a little more directional and rooftops/day/clear saturation 0.8 to 0.9; night fog weathers.fog.fogScale 0.5 to about 0.3 so the far blocks read. Rebake day (and night if a light moves). Budget: rooftops 216 of 256 MB, no new texture." --accept "env_audit.js roof_day and rtab views before and after (shoot.mjs --script harness/verify/scripts/env_audit.js --url 'index.html?debug=1&eaviews=roof_day,roof_fog'): day floor noise under 13 on start, laundry, roof_c|sheet read by eye: the rat and props stand out on a calm tar|lightcheck ok on roof_fog_cable|hue_all, preset_grade, rooftops_look, rooftops_medium_dpr2 ok|M22 replay ok|quick passes"
node harness/bin/task.mjs add --phase P7 --priority 1 --kind polish --agent builder --title "Rooftops dressing: parapet feet, stair hut corner, roof B and C floors" --desc "P7-273 environment audit (Rooftops richness): parapets are bare bands at rat height and roofs B and C are empty floors. Add render only dressing along the parapet feet (scuppers with decal_rust_streak, cable_run and pipe_wall conduit, decal_roof_tar_patch, dry water rings, decal_bird_dropping_roof by the antenna and tank), a stair hut corner (stool_round, can ashtray with butts, broom, bucket, a meter box), a blue tarp held by bricks on roof C, cable_coil hose by the tank, plastic pots on roof B's parapet. Colour accents in blue, yellow, green. Nothing over 0.35 m out on the gap faces, none near the cable or the board; any solid on roof A needs a catNav.ts hole. Rebake day, dusk, night. Budget: about +40 MB and +60 draws free; reuse library prefabs and loaded decals first." --accept "env_audit.js roof_day, roof_dusk, roof_rain before and after read by eye: every route view has small things within 2 m and the parapet feet are dressed|rooftops_dress, rooftops_route_a to _d, rooftops_medium_dpr2 and rooftops_east_medium_dpr2 ok (draws under 250, under 256 MB)|bake fresh|M22 and M30 replay ok|quick passes"
```

### Shotengai

```
node harness/bin/task.mjs add --phase P7 --priority 1 --kind polish --agent builder --title "Shotengai: dress the bare piers, shutters and the koban corner at rat height" --desc "P7-273 environment audit (Shotengai): the dark brick piers and closed shutters between shops are bare at rat height (sg_night_alley_mouth, sg_night_noren, sg_heavy_rain_drips, sg_dawn_tobacco_drop) and the koban corner is a flat white wall. Add layered decal_torn_flyer and decal_sticker_cat, grime at shutter bottoms, a small cable and meter box run on the piers, goods at the shop feet (crate of goods, cardboard stack, potted plant, umbrella stand), a trash bin and bag pair at the alley mouth, a notice board, bicycle and planter at the koban corner. West half has no headroom: zero new draws and zero new texture MB there (existing surfaces and decal ids only); east half: draws ok, no new texture. Wait for P7-270 (CH1_end memory) first." --accept "env_audit.js sg_night and sg_day before and after read by eye: every view has dressing at rat height|shotengai_west_medium_dpr2 draws not above before, textures not above before|shotengai_look, hue_all ok|M04 and M09 replay ok|quick passes"
```

### Back alley

```
node harness/bin/task.mjs add --phase P7 --priority 1 --kind polish --agent builder --title "Back alley: dress the blank walls by the kitchen door, the denki vent and the stairs" --desc "P7-273 environment audit (Back alley): the kitchen back door is a flat pale slab and the walls by the denki vent and the stairs are plain with nothing at rat height (alley_*_kitchen_back_door, _denki_vent, _stairs, 33 to 39% blank wall). Give the door a kick plate, handle, small sign (signage words) and a doormat with grime; add downpipes, meter boxes, cable_run, a rusty shelf with bottles, a crate pile, a drum, decal_wall_water_stain and decal_soot_smear on the walls, a bicycle and trash bags at the stair foot. Keep routes, hooks and hide spots. Rebake night, dusk, day. Budget: plenty (151 draws, 203 MB)." --accept "env_audit.js alley_night, alley_dusk, alley_day before and after read by eye|back_alley_route, back_alley_route_hooks, back_alley_dusk_m16_views, back_alley_medium_dpr2 ok|bake fresh|M05 and M16 replay ok|quick passes"
```

### Harbor

```
node harness/bin/task.mjs add --phase P7 --priority 1 --kind polish --agent builder --title "Harbor: fill the warehouse and finish the crane leg" --desc "P7-273 environment audit (Harbor): the warehouse reads as a test level (bare corrugated walls, empty concrete floor, a few boxes) and the crane leg base is a flat tan slab with an inset panel. Add aisles of goods (pallets with wrapped loads, drums, cardboard stacks, coiled rope, a pallet jack), floor paint lines and decal_hazard_arrow_floor, decal_oil_slick_dock stains, a desk with a clipboard by the door, extinguishers and signs on the walls, more strip lights; make the crane base painted steel (tex_steel_girder or tex_container_steel, yellow tint) with bolt plates, a rust streak and a hazard stripe band. Keep routes A to D, the gusts' shelters and the stealth lanes. Budget: about +80 draws, +150k triangles, about +10 MB." --accept "env_audit.js harbor_storm and harbor_day before and after read by eye: no view reads empty|harbor_views, harbor_views_storm, harbor_route_a to _d, harbor_medium_dpr2 and harbor_dock_medium_dpr2 ok|bake fresh|M44 replay ok|quick passes"
node harness/bin/task.mjs add --phase P7 --priority 2 --kind polish --agent builder --title "Harbor day: stop the washed out white floor" --desc "P7-273 environment audit: harbor by day (M42) has saturation 0.11 and a near white floor (harbor_day_*). Lower the day exposure or the floor's tint, a cooler sky and a slightly warmer key; check against hue_all and preset_grade." --accept "env_audit.js harbor_day before and after read by eye|lightcheck ok|hue_all and preset_grade ok|quick passes"
```

### Den

```
node harness/bin/task.mjs add --phase P7 --priority 2 --kind polish --agent builder --title "Den: small life on the hub floor and the upper brick" --desc "P7-273 environment audit (Den): the hub floor between the nests and the bench is a wide empty grey (den_night_bench, den_day_bridge) and the upper brick over the shelves is bare. Scatter rat scale things on the hub floor (seeds, a thimble, bottle caps, paper scraps, a cloth patch), tack a few papers and a bead string on the upper walls. Keep the talk shots' framing clear. Budget: about +50 draws, +40 MB free." --accept "env_audit.js den_night and den_day before and after read by eye|den_night_views, den_medium_dpr2 ok|bake fresh|M01 replay ok|quick passes"
```

### Gadoshita

```
node harness/bin/task.mjs add --phase P7 --priority 2 --kind polish --agent builder --title "Gadoshita: dress the arch floors and the bricked arch" --desc "P7-273 environment audit (Gadoshita): the east and west arch floors are empty asphalt and the bricked arch is a blank wall (gado_east_arch, gado_west_arch, gadoshita_rain_east). Add a parked bicycle, crate stacks, a trash bag pile, an oily puddle, flattened cardboard where someone slept; a shutter, a faded poster and a pipe run on the bricked arch. Keep routes A and B. Budget: about +70 draws, +25 MB." --accept "env_audit.js gado before and after read by eye|gadoshita_views, gadoshita_route_a, _route_b, gadoshita_medium_dpr2 ok|bake fresh|M12 replay ok|quick passes"
```

### Koban

```
node harness/bin/task.mjs add --phase P7 --priority 2 --kind polish --agent builder --title "Koban: notice boards, clutter and cables in the bare rooms" --desc "P7-273 environment audit (Koban): the hall, hall end, interrogation and camera room are bare walls (46 to 60% blank). Add a notice board with flyers and decal_wanted_poster_blank, a wall clock, a coat rack with an umbrella, a water cooler, a mop and bucket in the hall; a radiator stain, cup and ashtray in the interrogation room; floor cables in the camera room. Keep camera cones, routes and the keypad. Budget: about +15 draws; put detail on existing koban surfaces." --accept "env_audit.js koban before and after read by eye|koban_views, koban_route_a to _c, koban_medium_dpr2 ok|bake fresh|M35 replay ok|quick passes"
```

### Pachinko

```
node harness/bin/task.mjs add --phase P7 --priority 2 --kind polish --agent builder --title "Pachinko: furnish the staff corridor and the service gap" --desc "P7-273 environment audit (Pachinko): the staff corridor is a bare teal tube (60% blank) and the service gap a plain purple wall. Add staff lockers, a cleaning cart, stacked ball crates, an extinguisher, a staff notice board and cables; cables, a ladder and boxes in the service gap. Keep routes A and B and the bagman's window. Budget: plenty (121 draws, 183 MB). Do it after the builder's current pachinko work lands." --accept "env_audit.js pachinko before and after read by eye|pachinko_views, pachinko_route_a, _route_b, pachinko_medium_dpr2 ok|bake fresh|M11 replay ok|quick passes"
```

### Kujo facility

```
node harness/bin/task.mjs add --phase P7 --priority 2 --kind polish --agent builder --title "Kujo facility: office and hall clutter" --desc "P7-273 environment audit (Kujo facility): the office and the hall are bare cold panels with a few crates (41 to 46% blank). Add desks with monitors and papers (decal_coffee_ring_papers), a whiteboard, a plant, a shredder in the office; hazard lines, pallets with sealed drums and a cart in the hall. Keep routes, cameras and the prisoners' line. Budget: about +40 draws, +100k triangles, +15 MB." --accept "env_audit.js kujo before and after read by eye|kujo_facility_views, kujo_facility_route_a, _route_b, kujo_facility_medium_dpr2 ok|bake fresh|M43 replay ok|quick passes"
```

### Inari shrine

```
node harness/bin/task.mjs add --phase P7 --priority 2 --kind polish --agent builder --title "Inari shrine: round the near cedar trunks" --desc "P7-273 environment audit (Inari shrine): behind the fox statue and the gate the near cedar trunks read as flat orange planks with jagged tops. Make the near row round sections with bark (tex_bark_cedar at a coarse tile, or vertex shaded cylinders), keep far rows as they are, keep them out of the bake (bake file 337.5 of 400 KB). Add ema plaques and a broom near the priest house." --accept "env_audit.js shrine before and after read by eye|inari_shrine_views, inari_shrine_dress, inari_shrine_medium_dpr2 ok (triangles under 600k)|quick passes"
```

### Kurosawa roof, sento, kitchen, storm drains

```
node harness/bin/task.mjs add --phase P7 --priority 2 --kind polish --agent builder --title "Small dressing: Kurosawa roof edges, sento changing room, kitchen back door" --desc "P7-273 environment audit, minor rows: the Kurosawa roof slab has no grit or debris (add decal_roof_puddle_storm and decal_storm_debris_scatter near the edges only, a cable run on the parapet, an old AC unit in the far corner, away from the fight lanes); the sento changing room is dark and bare (a towel basket, a fan, a second warm lamp; entrance shoe rack and umbrella stand); the kitchen back door gap (doormat, broom, rice sack). Budgets: Kurosawa plenty, sento some, kitchen some." --accept "env_audit.js kurosawa, sento, kitchen_night before and after read by eye|shiro_cam and kurosawa_views ok|sento_views, sento_medium_dpr2 ok|ramen_kitchen_night_views ok|bakes fresh|quick passes"
```

No art requests: every fix reuses delivered textures, decals and library props.
