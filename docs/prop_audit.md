# Prop audit (P7-234, 2026-11-14)

Anmol: "the assets in the game should be improved ... vending machine doesn't look good ... the casino machines look bad ... check what can be improved without hanging the game."

This audit shot every prop the game builds, measured what each one costs the browser, scored how it looks and how often the player sees it, and gives a fix plan with a budget for the worst ones. The vending machines and the pachinko machines have full plans (P7-235 and P7-236 build them).

## How it was made (rerun it any time)

- `node harness/bin/propaudit.mjs [--build] [--only studio|insitu] [--ids a,b] [--sheets-only] [--table]`
  - **Prefabs** (126, every registry: the shared library and the den, kitchen, arcade and alley sets) are shown one at a time in the debug region `prop_studio`: a grey floor and dome, a soft white sky light and a key, the rat beside the prop for scale.
  - **Set pieces** built inline in a region (45, listed with their world box in `harness/verify/prop_audit.json`) are shot in their own region and time with `region('propIsolate', {min, max})`: six clipping planes cut the merged region meshes at the box, everything else is hidden, the background goes grey. The region's own lights stay on, so the tile shows the piece as the player sees it.
  - Two views each: **game** (the follow camera's height and FOV 62, the whole piece in frame, three quarters from the front) and **rat eye** (camera 7 cm off the floor, close).
  - Cost comes from `src/debug/propCost.ts` (`region('propCost', {min, max})`): triangles whose centre lies in the box, the draws carrying them (one per mesh and material, shadow draws for casters), distinct materials, and the textures those materials sample (MB at RGBA8 with mips).
  - Scores (look 1 to 5, seen 1 to 5, note, near-identical group) are in `harness/verify/prop_audit_scores.json`, judged by eye from the sheets. `--table` prints the ranked table below from the JSON report and the scores.
- Output: `harness/reports/prop_audit.json` (every record), tiles in `harness/reports/prop_audit/`, sheets `harness/reports/shots/prop_gallery_set_01..04.png` (set pieces in their regions) and `prop_gallery_prefab_01..11.png` (prefabs in the studio). Each tile pair is labelled with the name, triangles, draws, materials and texture MB.

### How to read the numbers

- **Prefab draws** are its surfaces when drawn alone. In a region every prefab goes through `PropBatch`, which merges each surface with the same surface of every other prop in the cell, or instances repeats. So a prefab's real extra cost in a region is a new surface (material) it brings, not its draw count. Triangles do add up per copy.
- **Set piece draws** are the merged region meshes the box touches. They are drawn anyway; the number says how many batches the piece rides in. A piece only adds draws if it adds a surface.
- **Texture MB** counts every texture the piece's materials sample, most of them shared with the whole region (`tex_wood_old`, `tex_cardboard`, the tile). It is not the piece's own memory. A piece with 0 MB is drawn with vertex colours only.
- **where** comes from a scan of the region and mission sources for the quoted id, so a prop placed by a shared system (the rafts, the spoon launcher) shows as debug only.
- **look**: 1 reads as a placeholder, 2 recognisable but flat (no bevels, no detail, plain colour), 3 fine at game distance and weak close, 4 good, 5 hero. **seen**: 1 rare or debug only, 5 many missions and on the rat's path. **priority** = (5 - look) x seen, plus 1 when heavy (over 5k triangles, or a prefab with more than 8 surfaces).

## What the audit found

1. **The worst offenders are the big machines on the main street.** The arcade's vending row and the tobacco machine (the drop in M04, M08, M09, and the coins under the row in M06) are plain boxes. The drink window is a single 64 x 96 pixel picture with no depth, the 8 buttons are 3 cm dashes, the coin slot and change cup do not read at camera distance, there is no header band, no bevel, and the four machines are one shape in four flat tints. This matches Anmol's screenshot.
2. **The pachinko machines are 468 triangles each**: a flat box, a flat 64 x 128 playfield shared by all 64 machines, no glass depth, no ball tray or handle that reads, and the counter cabinet under them reads as dark brick (the `tex_pachinko_cabinet` laminate at its tile size). The hall is all machines, so this is the whole region.
3. **Common street containers look like placeholders**: the beer crate is a solid red block with bottles standing on top of it (no grid, no handle slots), the arcade's stacked crates are two flat coloured blocks, the trash bin is a plain cylinder with a hot spot, the trash bag a shiny faceted blob, the cans bin a plain blue box. These are in 30 to 40 missions.
4. **Packaging has no labels**: the drink can is a grey cylinder with one white band; the kitchen jars are three identical white cylinders. A single shared label atlas fixes all of them.
5. **Most small things are fine** at their size (caps, coins, butts, bands, tabs, chopsticks, receipts). The back alley AC units, the shrine gate and main hall, the Kurosawa sign, the wood crate and the steel drum are the quality bar the rest should meet.
6. **Browser cost is mostly healthy, but two regions have no headroom**: the arcade's west half is 241 of 250 draw calls and 251 of 256 MB textures at Medium DPR 2, and the rooftops are 244 to 248 MB. Every arcade fix must add **no draw calls and at most a few MB**. The pachinko hall has room (121 draws, 312k triangles, 203 MB).
7. **A few pieces are heavy for what they show**: the arcade's west cable bundle (10.5k triangles overhead), the den's matchbox chest (12.6k), the pachinko front (33 draws touched, mostly 2 per sign) and the ramen front (24).

Region budgets at Medium DPR 2 (from the P6 gate's full run; budget 250 draws, 600k triangles, 256 MB):

| region view | draws | triangles | textures MB | headroom for props |
|---|---|---|---|---|
| shotengai_west | 241 | 304k | 251 | none: +0 draws, a few MB |
| shotengai_east | 163 | 236k | 251 | textures none |
| koban | 231 | 412k | 231 | about +10 draws |
| pachinko | 121 | 312k | 203 | plenty |
| den | 155 | 375k | 229 | some |
| ramen_kitchen | 115 | 218k | 235 | some |
| back_alley | 151 | 213k | 203 | plenty |
| rooftops | 175 | 262k | 244 (248 noted) | textures none |
| inari_shrine | 109 | 398k | 214 | some |
| sento | 123 | 361k | 226 | some |
| gadoshita | 145 | 301k | 225 | some |

Rules every fix below follows: real meters; detail as merged geometry on the region's existing surfaces first (no new material, so no new draw); repeats instanced or batched; one shared canvas atlas per family for fronts and labels, drawn once at build (under 5 ms, no hitch), with no mips where the piece is never far; emissive panels under the bloom threshold and cool or neutral (base look rule: warm only on lights); Japanese text only through `src/world/signage/draw.ts` and `words.json`; colliders, anchors, hide spots and objective spots unchanged; rebake the region after any change to its static geometry (`bakelight.mjs <region> --time <t>`).

**Shared helper first.** Almost every plan needs bevelled edges and there is no helper for them: P7-235 adds `PartBuilder.bevelBox(mat, color, size, bevel, xf)` (a chamfered box, 44 triangles, 1 to 2 cm chamfer) and `roundedTop` (a quarter round edge strip) to `src/world/prefabs/parts.ts`, and the later fix tasks reuse them.

## Full plan 1: the vending machines (P7-235)

Covers: the arcade's drink vending row (`sg_vending`, four machines at `VENDING.xs`, in situ `sg_vending_row`, `sg_vending_one`; the "koban vending machine" in Anmol's screenshot is this machine: it is the only drink vending machine in the game), the tobacco machine drop (`sg_tobacco`, in situ `sg_tobacco_drop`: "the vending machine in the first missions where I get the capsule", M04 deliver, M08, M09 take), and the sento's drinks cooler (`se_cooler`, same flat bottle card) if time allows.

Now: vending 4,372 triangles a machine (prefab) plus the region's display plane, 10 surfaces, row 15.7k triangles; display a 64 x 96 DataTexture (`vendingPixels`) with no mips; tobacco 1,022 triangles, its pack window built from flat coloured boxes.

### Drink vending machine (per machine)

1. **Shell.** `bevelBox` body with 1.5 cm chamfers on the four vertical edges and a quarter round top front edge; the door (the whole front on a real machine) a 2 cm proud frame with a hinge strip on the left and a lock cylinder low on the right; side panels with an inset seam 4 cm from each edge; louvred vent slots at the back of each side (6 pressed slats). Keep the four body tints from `SHOTENGAI_LOOK.vending.tints` but add a two tone split: the tint on the door, a darker band on the sides and cap.
2. **Header band** (top 16 cm of the door): a lit strip in the display atlas: an invented brand mark of colour shapes (no letters) on the left, and the 冷たい / 温かい tabs drawn with `src/world/signage/draw.ts` into the same atlas canvas (both are in `words.json`; no extra sign meshes, so no extra draws).
3. **Display, three layers in 4 cm:** back, the product picture in the atlas (256 x 384 px a machine, four variants so the row is not four copies), emissive as now; middle, four real shelf lips (thin `paint` boxes with a pale price tag strip) and under each product a small 3D push button (6 a shelf, 24 a machine, `glow` surface, red for hot and blue for cold); front, the smoked glass on `glass` with a vertical highlight streak (vertex colour) and 1 cm of depth so the rows read behind it at an angle.
4. **Control column** (13 cm, right of the window): a bill feeder (chrome bezel, a dark mouth, a green LED), a coin slot in a chrome bezel, a 4 digit red price display (atlas), a coin return lever, a change cup (a hollow scoop from 5 thin boxes), and a small card reader square.
5. **Dispenser:** the pocket 6 cm deep, a push flap with a visible hinge line and an arrow icon in the atlas (no text), one can lying inside on its side.
6. **Grime and stickers:** two or three stickers and a scuffed band low on the door (atlas), the existing wear film, rust at the kickplate corners.
7. **Unchanged on purpose:** the kickplate, the 9 cm slot, the 13 cm pocket and every collider (`vendingColliders`, M06 coins, the squeeze and hide spot), `VENDING_PANEL` (the reflection cards and the failing display flicker `VENDING_FAILING` follow it), the row's positions.
8. **Light:** the display's emissive stays at the look pass numbers (`panel` 0.3 at night, under the bloom threshold); the header strip is dimmer than the display; the reflection cards stay as they are.

### Tobacco machine (the drop)

1. **Shape:** an older, rounder machine: `bevelBox` with a 3 cm radius top, a two tone body (pale cream upper, the teal lower as now) split by a chrome trim strip.
2. **Pack window:** the three rows of 3D packs stay (they read at the window's depth), each pack face and the backlight move into the shared atlas (`decal_tobacco_packs` when it arrives, a canvas pack picture until then) on the region's display plane, so the packs get printed designs without a new material. Thin rails and price tags under each row; 8 square selection buttons with chrome rings under the columns.
3. **Controls:** a small age check card panel with a green LED, the coin slot and return lever, the product chute with a hinged flap 4 cm deep.
4. **The objective must keep reading:** the teal top strip, the teal ringed coin return cup and the teal pool stay exactly where they are (`TOBACCO`, `TOBACCO_DROP`, `CUP_CAPSULE`, M09's three search spots, the south row `sx = -1` mirroring).

### Budget (hard caps for P7-235)

| piece | triangles | draws | textures |
|---|---|---|---|
| drink vending machine | at most 6,000 each (row at most 24k; now 15.7k) | +0: every new part on the arcade batch's existing surfaces (enamel, paint, metal, glass, glow); the display atlas replaces the 64 x 96 texture on the same display mesh | one 512 x 1024 canvas atlas, no mips (2 MB), shared by the four displays, the header strips and the tobacco window; replaces the 64 x 96 one |
| tobacco machine | at most 2,500 | +0 | in the same atlas |
| sento cooler (optional) | at most 2,500 | +0 in the sento's builders | its own 256 x 512 canvas, no mips (0.5 MB) |
| region check | shotengai_west_medium_dpr2 stays at or under 250 draws and 256 MB; `region('gpuTextures')` before and after | | |

The atlas needs a DOM canvas: keep `vendingPixels` as the Node test fallback (the region builds in vitest). Draw it once per build (well under 5 ms). When Anmol's `decal_vending_drinks` and `decal_tobacco_packs` arrive, the atlas draws them into the product slots instead of the canvas bottles (same texture, same memory).

Acceptance shots: `sg_vending_row`, `sg_vending_one`, `sg_tobacco_drop` from `propaudit.mjs --only insitu --ids ...` before and after, plus the M04 drop and M09 take views and the `shotengai_look` poses.

## Full plan 2: the pachinko machines (P7-236)

Covers: the 64 machines of the Golden Dragon hall (two islands, four rows of 16, built in `src/world/regions/pachinko/index.ts` "The machine islands"), in situ `pk_machine_one`, `pk_machine_row`; and the counter cabinet under them. The parlour's front on the arcade (`sg_pachinko_front`) shows the hall through its display windows as flat cards: those cards get the new playfield art too.

Now: 468 triangles a machine (frame box, inner bezel, upper tray box, handle cylinder, playfield quad, screen quad, two side lamp strips, crown strip, data lamp box); all machines share one 64 x 128 playfield picture tinted by vertex colour; the cabinet laminate texture at its tile size reads as brick from the aisle.

### Per machine

1. **Frame:** a bevelled frame (1 cm chamfer) with a rounded crown on top (an extruded arch, 8 segments) holding the crown lamp; two speaker grilles in the top corners (dark perforated panels, 3 slats); a chrome trim ring round the glass (an arched top, 16 segments); the frame colours stay per machine (`FRAMES`).
2. **Playfield:** recessed 3 cm behind the glass. One 1024 x 512 canvas atlas with four board designs (256 x 512 each: dragon, koi, tiger, lucky cat; painted colour shapes, no letters) drawn once: arcs of brass nail pins as dots, the brass rail ring, two tulip pockets, the start pocket, a dark window for the screen. Machines pick a design and a hue shift by index, so neighbours differ. When Anmol's `decal_pachinko_playfield` arrives it fills one of the four slots.
3. **Glass:** one thin sheet per machine on a shared, low roughness, transparent material (all 64 in one `QuadSet`: 1 draw) so the downlights leave a streak across it.
4. **The screen:** the existing screen quad, its colours from the atlas, a slow UV scroll on the screens' material (one uniform, no new draw).
5. **Lower front (what the rat sees first):** the upper ball tray as a chrome trough (a half cylinder, 12 segments, with a lip) with 4 to 8 balls in it on about half the machines (instanced in the existing `BallSet` draw); a lower tray under it; the firing handle as a lathe knob (16 segments) with a chrome ring and a small red stop button; a ball lending card unit between every second pair (a 6 cm column with a lit card slot, a bill slot and a 3 digit display in the atlas).
6. **Counter cabinet under the row:** fix the brick read: the cabinet laminate at a finer tile and a darker lacquer tint, a chrome kick rail 8 cm up, a gold trim line under the ledge; or, if it still reads as brick, an art review card for `tex_pachinko_cabinet` (fit: mismatch, redo prompt).
7. **Data lamp on top:** a 3 digit count in the atlas instead of a plain red strip.
8. **Lamps:** keep the four flicker groups (`LAMP_GROUPS`, under 3 Hz, held steady with no flashing) and the glare at the row ends; split the crown into 5 bulbs so it reads as lamps, not a bar.

### Budget (hard caps for P7-236)

| piece | triangles | draws | textures |
|---|---|---|---|
| one machine | at most 1,500 (64 machines at most 96k; now about 30k) | +0 for the frame, trays, handle, card units (existing `plastic`, `metal`, `steel`, `glow` surfaces and lamp groups) | |
| all machines together | | at most +2: the glass sheets (1) and, if needed, the atlas on the screens (shares the playfield material otherwise) | one 1024 x 512 canvas atlas with mips (2.8 MB) replaces the 64 x 128 playfield |
| hall check | pachinko_medium_dpr2 at most 450k triangles (now 312k), at most 130 draws (now 121), under 215 MB (now 203) | | |

New small parts (balls, handles, card units) go in their own PartBuilder kept out of the bake (`PACHINKO_BAKE_BUDGET`, the 20k tessellation cap) and the region is rebaked at night after the change (`node harness/bin/bakelight.mjs pachinko --time night`). The machines' colliders (the row body, the ledge, the data lamps) stay as they are, so routes A and B and the M11 and M20 scripts are untouched.

Acceptance shots: `pk_machine_one`, `pk_machine_row` before and after from `propaudit.mjs --only insitu --ids ...`, the `pachinko_look` poses, `sg_pachinko_front`.

## Fix plans for the other worst props

Each line: what is wrong, the fix, the budget. "Surfaces" means PropMat surfaces; a fix that keeps to the region's existing surfaces adds no draw call.

| # | prop (where) | now | fix | budget |
|---|---|---|---|---|
| 1 | `crate_beer` (library: gadoshita, rooftops, storm drains, arcade; 31 missions) and `sg_crates` (the arcade's stacked pair) | a solid red block with bottle necks on top; the arcade pair are two flat coloured blocks | a moulded plastic crate: four walls framing two rows of handle slots (built as frames, not solid), corner ribs, a rim lip, a 4 x 5 grid of dividers inside, bottles or empty cells; `sg_crates` becomes two of these, stacked and offset | at most 1,600 triangles, 2 surfaces (plastic, glass), no texture; batch tint for red, yellow, green, blue |
| 2 | `trash_bin` (31 missions) | a plain cylinder with a hot spot, a flat lid | a lathe body with three ribs, two side handles, a rimmed lid with a handle, a dent; roughness 0.6 | at most 900 triangles, 2 surfaces |
| 3 | `trash_bag` (41 missions) | a shiny faceted blob | three or four bulges (displaced sphere), a twisted knot on top, a fold or two; roughness 0.35 instead of a mirror | at most 600 triangles, 1 surface |
| 4 | `sg_recycle_bin` (the arcade, beside route B) | a plain blue box with a pale strip | a Japanese can recycling box: two round can holes in the top front, bevelled corners, a lid lip, a sticker panel (atlas from P7-235), two cans on top | at most 900 triangles, +0 draws (arcade surfaces only) |
| 5 | `can_drink`, `can_crushed` (39 and 33 missions, on the rat's path and carried) | a grey can with one white band | a shared 256 x 256 label atlas of 8 invented can designs (colour bands and shapes, no letters), a rolled top rim and a pull tab, a domed base | at most 450 triangles; 1 shared `label` surface for the whole label family (+1 draw per region batch at most, 0.35 MB) |
| 6 | `kit_jar_chili`, `kit_jar_sesame`, `kit_jar_pepper`, `kit_menma_jar`, `cigarette_box` | identical plain white cylinders | the same label atlas: each jar its own label and cap colour and shape (red cap, sesame cream, pepper black, menma a wide jar) | at most 300 triangles each, the `label` surface |
| 7 | `kit_dish_rack` (the ramen kitchen) | a white box with two blue stripes | a wire rack: frame rails, 8 plates standing in slots, a drip tray, a towel draped over one end | at most 1,500 triangles, 2 surfaces (steel, ceramic) |
| 8 | `kit_spice_shelf`, `kit_counter_b`, `kit_island` | black planks and dark slabs with two lines | the shelf on two brackets with a front lip; counters with recessed door panels, handles, a steel top lip and a kick plate | at most 600 triangles each, kitchen surfaces only |
| 9 | `sg_koban_booth` (the arcade's east end, M15, M35 approach) | a dark wall, two pale panes and a door | an aluminium framed frosted door with a push bar, a stone base step, a notice board with posters (existing decals), the 交番 lamp sign already exists, a parked bicycle, a downpipe | at most 3,500 triangles, +0 draws (arcade surfaces) |
| 10 | `kb_front_counter`, `kb_desk_pair` (the koban, M15, M35) | a plain pale slab; bare desks | counter: a laminate top with an edge, a glass screen slot, a bell, a forms tray; desks: an in tray, files, a mug, a phone, a keyboard, a monitor on two of six | at most 2,000 triangles each; koban is 231 of 250 draws, so +0 draws |
| 11 | `den_chest_stock` (the den hub, 15 missions) | a plain blue box with a diamond | Obaa Miso's stock as 4 or 5 real boxes and jars: cardboard boxes with twine, a tin, a sack, one lid ajar | at most 900 triangles, den surfaces |
| 12 | `den_lantern`, `den_bench_past`, top of `den_shrine` | a flat orange ball close to blowing out; a box and a stick; the shrine on its dais is small and dark | lantern: ribs as thin rings, a top and bottom cap, emissive 20 percent lower; past bench: a plank bench on two crates; shrine: a candle pair and the cap offerings lit so the shrine reads from the hub's camera | at most 800 triangles each |
| 13 | `brick`, `brick_stack` (38 and 15 missions) | flat red boxes | a chamfered brick on the existing `clayBrick` procedural surface (chips and pores), size and tint jitter in the stack | at most 60 triangles a brick, instanced |
| 14 | `ba_arcade_door`, `ba_crate_side` (the back alley) | a flat blue slab; a yellow box section | a steel door in a frame with a kick plate, a pull handle, a sticker and rust; the crate side as a real crate (from plan 1) lying on its side | at most 400 and 1,600 triangles |
| 15 | `rt_ac_step`, `rt_shed` (the rooftops) | a flat block whose fan face shows from one side only; the shed is a black box opening | reuse the back alley AC build (`ba_ac_floor`: the good fan grille and panel) on its rails; the shed gets a plank door ajar, junk inside (a bucket, a crate) | at most 1,800 and 1,500 triangles; rooftops texture budget: no new texture |
| 16 | `sh_offering_basin` (the shrine) | the offering box is a blank cream plane | a wooden saisen box with a slatted top (8 slats), a bell rope above, coins in the slats | at most 1,500 triangles |
| 17 | `sh_ema_rack`, `sh_fox_left` | flat boards in a row; a tiny low detail fox on a big plinth | ema plaques as pentagon boards on strings at slight angles; the fox with ears, a curled tail and the red bib, scaled up 30 percent | at most 2,500 triangles each |
| 18 | `stool_bath` (sento), `kit_clog` (kitchen) | flat yellow boxes; a white capsule | a moulded bath stool (a lathe with a hand hole); a geta clog (a plank on two teeth, a strap) | at most 400 triangles each |
| 19 | `drain_grate` (storm drains, sento, the roof) | flat black slats, no frame | a bevelled frame, bars with a rust tint, grime at the edges | at most 300 triangles |
| 20 | cost trims: `sg_cables_west` 10.5k triangles, `den_chest` 12.6k, `sg_pachinko_front` 33 draws touched, `sg_ramen_front` 24 | heavy for what they show | cables: 4 radial segments and segments by length, hide the far half by camera distance (`FAR_DETAIL`); chest: drawer pulls and labels as one atlas strip instead of separate parts; the arcade fronts: merge their own parts by surface, signs on one shared sign atlas where `PlacedSign.faceOf` allows | cables at most 4k, chest at most 6k, fronts down by a third in draws |

Props the audit kept as they are (look 4): `crate_wood`, `drum_steel`, `den_nest`, the back alley AC units, `sh_gate_torii`, `sh_main_hall`, `ku_sign_kuro`. The small things (caps, coins, butts, bands, tabs, chopsticks, receipts, leaves) are fine at their size and stay.

## Images that really need Anmol (registered)

Procedural canvas art is enough for buttons, price digits, stickers, rails, pins and labels. Painted art is worth asking for only where a big lit face is the whole point of the prop:

| id | what | used by | aspect |
|---|---|---|---|
| `decal_pachinko_playfield` | the painted playfield board of a pachinko machine (a golden dragon, brass rails and pins, tulip pockets, a dark screen window) | pachinko, M11, M20 (P7-236) | portrait, 512 x 768 in game |
| `decal_vending_drinks` | the lit product window of a drink vending machine (four shelves of invented cans and bottles) | shotengai, sento, M04, M05, M09 (P7-235) | portrait, 512 x 768 |
| `decal_tobacco_packs` | the window of an old cigarette machine (three rows of invented packs) | shotengai, M04, M09 (P7-235) | landscape, 768 x 512 |
| `decal_vending_side_ad` | the printed side panel of a drink machine (a painted cold can with ice) | shotengai, M04 (P7-235) | portrait, 512 x 768 |

All four have a prompt that follows the style bible (decal anchor, no text, no letters, no logos) and a row in `src/data/materials.json`; the art director can refine the prompts in the next art pass. Until they arrive the canvas atlas draws its own versions, so nothing waits on them.

## Follow-up tasks (for the orchestrator to add)

P7-235 (vending) and P7-236 (pachinko) already exist and take the two full plans above. The other groups, about 3 to 5 props each:

```
node harness/bin/task.mjs add --phase P7 --priority 2 --kind polish --agent builder --deps P7-235 --title "Street containers rebuild: beer crates, bins, bags" --desc "P7-234 audit plan rows 1 to 4: crate_beer and sg_crates as moulded crates with handle slots and a divider grid, trash_bin with ribs and handles, trash_bag with bulges and a knot, sg_recycle_bin as a can recycling box. Budgets in docs/prop_audit.md. Uses bevelBox from P7-235." --accept "propaudit.mjs --ids crate_beer,sg_crates,trash_bin,trash_bag,sg_recycle_bin before and after sheets read by eye|each prop within its triangle budget, no new surfaces, shotengai_west_medium_dpr2 at or under 250 draws and 256 MB|quick passes"
node harness/bin/task.mjs add --phase P7 --priority 2 --kind polish --agent builder --deps P7-235 --title "Label atlas for cans, jars and packs" --desc "P7-234 audit plan rows 5 and 6: one shared 256 x 256 canvas label atlas (invented designs, no letters) for can_drink, can_crushed, kit_jar_chili, kit_jar_sesame, kit_jar_pepper, kit_menma_jar, cigarette_box; rolled rim and pull tab on the can; distinct jar caps." --accept "propaudit.mjs --ids <the seven ids> sheets read by eye: every jar and can different|one shared label surface, at most 0.35 MB, at most +1 draw per region|den, kitchen and arcade medium_dpr2 perf ok|quick passes"
node harness/bin/task.mjs add --phase P7 --priority 2 --kind polish --agent builder --deps P7-235 --title "Kitchen racks, shelves and counters" --desc "P7-234 audit plan rows 7, 8 and 18: kit_dish_rack as a wire rack with plates and a towel, kit_spice_shelf on brackets, kit_counter_b and kit_island with door panels and handles, kit_clog as a geta. Kitchen surfaces only." --accept "propaudit.mjs --ids kit_dish_rack,kit_spice_shelf,kit_counter_b,kit_island,kit_clog sheets read by eye|budgets met, ramen_kitchen_medium_dpr2 ok, kitchen rebaked|M02 and M04 replay ok|quick passes"
node harness/bin/task.mjs add --phase P7 --priority 2 --kind polish --agent builder --deps P7-235 --title "Koban booth and koban office fronts" --desc "P7-234 audit plan rows 9 and 10: sg_koban_booth with a framed frosted door, base step, notice board, bicycle; kb_front_counter and kb_desk_pair with desk clutter. No new draws in either region (shotengai west 241 of 250, koban 231 of 250)." --accept "propaudit.mjs --ids sg_koban_booth,kb_front_counter,kb_desk_pair sheets read by eye|draws unchanged in shotengai_east_medium_dpr2 and koban_medium_dpr2|koban routes and M35 replay ok|quick passes"
node harness/bin/task.mjs add --phase P7 --priority 3 --kind polish --agent builder --deps P7-235 --title "Den stock, lantern and shrine read" --desc "P7-234 audit plan rows 11 and 12: den_chest_stock as real boxes and jars, den_lantern with ribs and caps (emissive 20 percent lower), den_bench_past as a plank bench, the den shrine's top lit so it reads from the hub camera." --accept "propaudit.mjs --ids den_chest_stock,den_lantern,den_bench_past,den_shrine_set sheets read by eye|den_medium_dpr2 ok, den rebaked day and night|M01 and the hub views ok|quick passes"
node harness/bin/task.mjs add --phase P7 --priority 3 --kind polish --agent builder --deps P7-235 --title "Alley and rooftop blocks: bricks, doors, AC, shed" --desc "P7-234 audit plan rows 13 to 15: brick and brick_stack on the clayBrick surface with chamfers, ba_arcade_door as a framed steel door, ba_crate_side as a real crate, rt_ac_step reusing the alley AC build, rt_shed with a door and junk. No new texture on the rooftops (244 to 248 of 256 MB)." --accept "propaudit.mjs --ids brick,brick_stack,ba_arcade_door,ba_crate_side,rt_ac_step,rt_shed sheets read by eye|budgets met, rooftops and back_alley medium_dpr2 ok, rebaked|rooftops route B and alley routes ok|quick passes"
node harness/bin/task.mjs add --phase P7 --priority 3 --kind polish --agent builder --deps P7-235 --title "Shrine and sento small set pieces" --desc "P7-234 audit plan rows 16 to 19: sh_offering_basin as a slatted saisen box with a bell rope, sh_ema_rack with hanging plaques, sh_fox_left with ears, tail and bib, stool_bath as a moulded stool, drain_grate with a frame; se_cooler if P7-235 did not take it." --accept "propaudit.mjs --ids sh_offering_basin,sh_ema_rack,sh_fox_left,stool_bath,drain_grate sheets read by eye|inari_shrine and sento medium_dpr2 ok, rebaked|shrine routes ok|quick passes"
node harness/bin/task.mjs add --phase P7 --priority 3 --kind polish --agent builder --title "Prop cost trims: cables, matchbox chest, arcade fronts" --desc "P7-234 audit plan row 20: sg_cables_west at most 4k triangles and far half hidden by FAR_DETAIL, den_chest at most 6k, the pachinko and ramen fronts merged by surface (draws down by a third). Looks unchanged." --accept "propaudit.mjs numbers before and after for the four pieces|shotengai and den medium_dpr2 draws and triangles lower, nothing new over budget|look shots unchanged by eye|quick passes"
```

## Near-identical groups

Props that share a build or a fix, so one change covers the group (triangles of each in brackets).

- **pipes**: pipe_elbow (508), pipe_wall (420)
- **crates**: crate_wood (252), crate_beer (1080)
- **cardboard**: cardboard_box (96), cardboard_flat (36)
- **bricks**: brick (24), brick_stack (144)
- **raft pieces**: raft_crate_lid (336), raft_foam_block (144), raft_bottle_bundle (1344)
- **small things (one plan: keep)**: bottle_cap (168), chopsticks (56), yakitori_skewer (52), matchbox (396), candle_stub (410), paper_ball (192), paper_scrap (156), coin (128), coin_stack (392), cigarette_butt (128), leaf_dry (280), thimble (664), led_beads (896), sushi_mat (324), rubber_band (360), pull_tab (188), lighter (92), steel_ball (80)
- **labelled packaging (one label atlas)**: can_drink (388), can_crushed (160), cigarette_box (168), kit_menma_jar (320), kit_jar_chili (160), kit_jar_sesame (160), kit_jar_pepper (160)
- **den shrine**: den_shrine (6894), den_shrine_set (7814)
- **den benches**: den_bench_past (258)
- **kitchen counters**: kit_counter_a (1028), kit_counter_b (240), kit_island (372)
- **kitchen pots**: kit_pot_open (1024), kit_pot_lid (1040)
- **fridges (same geometry)**: kit_fridge (6406), kit_fridge_old (6406)
- **vending machines (P7-235)**: sg_vending (4372), sg_tobacco (1022), sg_vending_row (15666), sg_vending_one (3912), sg_tobacco_drop (1026), se_cooler (1873)
- **awnings (same build, three cloths)**: sg_awning_ramen (320), sg_awning_tobacco (428), sg_awning_pachinko (476)
- **cable bundles**: sg_cables_west (10532), sg_cables_east (3200)
- **AC units (the good reference)**: ba_ac_floor (1718), ba_ac_wall_w (1694), ba_ac_wall_e (1694), ba_ac_stack (4680)
- **pachinko machines (P7-236)**: pk_machine_one (468), pk_machine_row (1247)

## Ranked list (every prop)

Most urgent first. Generated by `node harness/bin/propaudit.mjs --table` from `harness/reports/prop_audit.json` and `harness/verify/prop_audit_scores.json`. 'where' lists the story regions that place a prefab (from the source) or the set piece's region, and how many missions use those regions.

| # | prop | kind | look | seen | priority | tris | draws (shadow) | mats | tex MB | where | group | note |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | sg_crates | shotengai | 1 | 4 | 16 | 760 | 2 (2) | 2 | 0 | shotengai; 14 missions | - | a red and a yellow solid block: placeholder |
| 2 | sg_vending_row | set | 2 | 5 | 16 (heavy) | 15666 | 15 (7) | 13 | 11.46 | shotengai; 14 missions | vending | plain boxes, flat 64 x 96 bottle picture, tiny buttons, no slot, no branding |
| 3 | sg_vending | shotengai | 2 | 5 | 16 (heavy) | 4372 | 10 (8) | 10 | 0.74 | shotengai; 14 missions | vending | plain box, the front is a flat 64 x 96 picture (see the in situ row) |
| 4 | sg_vending_one | set | 2 | 5 | 15 | 3912 | 10 (7) | 10 | 11.42 | shotengai; 14 missions | vending | as the row: the koban street machine Anmol flagged |
| 5 | sg_tobacco_drop | set | 2 | 5 | 15 | 1026 | 9 (5) | 9 | 22.06 | shotengai; 14 missions | vending | plain teal box, flat pack rows, no frame depth |
| 6 | sg_tobacco | shotengai | 2 | 5 | 15 | 1022 | 6 (5) | 6 | 0.74 | shotengai; 14 missions | vending | plain teal box, flat pack window (see the in situ row) |
| 7 | can_drink | library | 2 | 5 | 15 | 388 | 2 (2) | 2 | 0 | back_alley, connectors, den, gadoshita, pachinko, rooftops, shotengai, storm_drains; 39 missions | labels | grey can with one white band: no label art, no rim, no tab |
| 8 | kit_dish_rack | ramen_kitchen | 1 | 3 | 12 | 496 | 3 (3) | 3 | 10.66 | ramen_kitchen; 7 missions | - | a white box with two blue stripes: reads as a placeholder |
| 9 | sg_koban_booth | set | 2 | 4 | 12 | 2386 | 15 (3) | 15 | 37.91 | shotengai; 14 missions | - | dark wall, two pale panes and a door: reads unfinished |
| 10 | pk_machine_row | set | 2 | 4 | 12 | 1247 | 11 (4) | 11 | 22.02 | pachinko; 2 missions | pachinko | sixteen copies of the same flat face |
| 11 | crate_beer | library | 2 | 4 | 12 | 1080 | 3 (3) | 3 | 0 | gadoshita, harbor, kurosawa_hq, rooftops, shotengai, storm_drains; 31 missions | crates | solid red block: no handle holes, no grid, bottles stand on air |
| 12 | den_chest_stock | den | 2 | 4 | 12 | 624 | 5 (5) | 5 | 21.32 | den; 15 missions | - | plain blue box with a diamond |
| 13 | trash_bin | library | 2 | 4 | 12 | 500 | 2 (2) | 2 | 0 | back_alley, gadoshita, koban, ramen_kitchen, rooftops, shotengai; 31 missions | - | plain cylinder, flat lid, a hot spot; no ribs or handles |
| 14 | pk_machine_one | set | 2 | 4 | 12 | 468 | 9 (4) | 9 | 22.02 | pachinko; 2 missions | pachinko | 468 triangles: flat 64 x 128 playfield, no glass depth, no handle, no tray, cabinet reads as brick |
| 15 | sg_recycle_bin | shotengai | 2 | 4 | 12 | 426 | 5 (4) | 5 | 11.4 | shotengai; 14 missions | - | plain blue box with a pale label strip |
| 16 | trash_bag | library | 2 | 4 | 12 | 248 | 1 (1) | 1 | 0 | back_alley, den, gadoshita, harbor, rooftops, shotengai, storm_drains; 41 missions | - | shiny faceted blue blob with hot spots; no knot, no folds |
| 17 | brick | library | 2 | 4 | 12 | 24 | 1 (0) | 1 | 0 | connectors, den, kurosawa_hq, rooftops, shotengai, storm_drains; 38 missions | bricks | flat red box: no texture, no chips |
| 18 | den_chest | den | 3 | 5 | 11 (heavy) | 12592 | 5 (5) | 5 | 21.32 | den; 15 missions | - | drawer wall reads; 12.6k triangles for one prop |
| 19 | sg_pachinko_front | set | 3 | 5 | 11 (heavy) | 9089 | 33 (8) | 28 | 24.75 | shotengai; 14 missions | - | reads; display windows flat, 33 draws touched |
| 20 | den_shrine_set | set | 3 | 5 | 11 (heavy) | 7814 | 14 (7) | 12 | 31.98 | den; 15 missions | den_shrine | as den_shrine, in the den's candle light |
| 21 | den_shrine | den | 3 | 5 | 11 (heavy) | 6894 | 7 (7) | 7 | 31.98 | den; 15 missions | den_shrine | in the den the brick dais and bead ladder read; the shrine on top is small and dark |
| 22 | sg_ramen_front | set | 3 | 5 | 11 (heavy) | 5542 | 24 (8) | 22 | 35.09 | shotengai; 14 missions | - | reads; door is a pale blank plane at rat eye |
| 23 | den_stall | den | 3 | 5 | 10 | 2810 | 7 (7) | 7 | 31.98 | den; 15 missions | - | awning reads; table plain |
| 24 | den_pantry | den | 3 | 5 | 10 | 1932 | 8 (8) | 8 | 31.98 | den; 15 missions | - | shelves and jars read |
| 25 | den_stove | den | 3 | 5 | 10 | 1836 | 8 (8) | 8 | 31.98 | den; 15 missions | - | reads; small |
| 26 | den_bench | den | 3 | 5 | 10 | 1538 | 8 (8) | 8 | 31.98 | den; 15 missions | - | reads; lamp nice |
| 27 | den_wardrobe | den | 3 | 5 | 10 | 740 | 5 (0) | 5 | 21.32 | den; 15 missions | - | reads; clothes are flat cards |
| 28 | bottle_cap | library | 3 | 5 | 10 | 168 | 1 (0) | 1 | 0 | back_alley, connectors, gadoshita, harbor, inari_shrine, koban, kurosawa_hq, pachinko, ramen_kitchen, rooftops, sento, shotengai, storm_drains; 43 missions | small | fine at its size |
| 29 | coin | library | 3 | 5 | 10 | 128 | 1 (0) | 1 | 0 | back_alley, connectors, den, gadoshita, inari_shrine, koban, pachinko, rooftops, sento, shotengai, storm_drains; 41 missions | small | fine at its size |
| 30 | cigarette_butt | library | 3 | 5 | 10 | 128 | 1 (0) | 1 | 0 | back_alley, connectors, gadoshita, harbor, inari_shrine, koban, kurosawa_hq, pachinko, rooftops, sento, shotengai, storm_drains; 39 missions | small | fine at its size |
| 31 | sh_offering_basin | set | 1 | 2 | 9 (heavy) | 5404 | 16 (9) | 14 | 53.96 | inari_shrine; 2 missions | - | the offering box is a blank cream plane |
| 32 | kit_spice_shelf | ramen_kitchen | 2 | 3 | 9 | 1064 | 6 (6) | 6 | 21.32 | ramen_kitchen; 7 missions | - | two black planks |
| 33 | kb_front_counter | set | 2 | 3 | 9 | 1012 | 13 (6) | 13 | 21.98 | koban; 2 missions | - | a plain pale slab |
| 34 | rt_ac_step | set | 2 | 3 | 9 | 880 | 9 (7) | 8 | 13.31 | rooftops; 6 missions | - | a flat block; the fan face only shows from one side |
| 35 | kb_desk_pair | set | 2 | 3 | 9 | 755 | 10 (7) | 8 | 11.32 | koban; 2 missions | - | bare desks, no clutter, floating lamp |
| 36 | rt_shed | set | 2 | 3 | 9 | 628 | 10 (6) | 10 | 25.97 | rooftops; 6 missions | - | a black box opening |
| 37 | kit_island | ramen_kitchen | 2 | 3 | 9 | 372 | 3 (3) | 3 | 10.66 | ramen_kitchen; 7 missions | kit_counters | dark slab with two lines |
| 38 | kit_counter_b | ramen_kitchen | 2 | 3 | 9 | 240 | 3 (3) | 3 | 10.66 | ramen_kitchen; 7 missions | kit_counters | dark slab with two lines |
| 39 | ba_crate_side | back_alley | 2 | 3 | 9 | 180 | 2 (2) | 2 | 0 | back_alley; 10 missions | - | a yellow box section |
| 40 | kit_jar_chili | ramen_kitchen | 2 | 3 | 9 | 160 | 3 (0) | 3 | 0 | ramen_kitchen; 7 missions | labels | plain white cylinder, identical to the other two jars |
| 41 | kit_jar_sesame | ramen_kitchen | 2 | 3 | 9 | 160 | 3 (0) | 3 | 0 | ramen_kitchen; 7 missions | labels | identical to kit_jar_chili |
| 42 | kit_jar_pepper | ramen_kitchen | 2 | 3 | 9 | 160 | 3 (0) | 3 | 0 | ramen_kitchen; 7 missions | labels | identical to kit_jar_chili |
| 43 | brick_stack | library | 2 | 3 | 9 | 144 | 1 (1) | 1 | 0 | kurosawa_hq, rooftops, storm_drains; 15 missions | bricks | flat red boxes |
| 44 | ba_arcade_door | back_alley | 2 | 3 | 9 | 72 | 4 (0) | 4 | 0.66 | back_alley; 10 missions | - | a flat blue slab |
| 45 | ba_crates_vent | set | 3 | 4 | 9 (heavy) | 5868 | 19 (10) | 15 | 43.38 | back_alley; 10 missions | - | reads |
| 46 | ba_crates | back_alley | 3 | 4 | 9 (heavy) | 5222 | 7 (6) | 7 | 10.74 | back_alley; 10 missions | - | flat red and yellow crates; 5.2k triangles |
| 47 | ba_stairs | set | 3 | 4 | 8 | 3042 | 13 (6) | 13 | 26.65 | back_alley; 10 missions | - | reads |
| 48 | ba_bin_galv | back_alley | 3 | 4 | 8 | 1836 | 2 (2) | 2 | 11.32 | back_alley; 10 missions | - | reads; ribs |
| 49 | sg_umbrella_stand | shotengai | 3 | 4 | 8 | 1754 | 5 (4) | 5 | 10.74 | shotengai; 14 missions | - | reads |
| 50 | sg_bike_rack | shotengai | 3 | 4 | 8 | 1572 | 3 (3) | 3 | 10.66 | shotengai; 14 missions | - | thin, reads |
| 51 | bicycle | library | 3 | 4 | 8 | 1496 | 5 (5) | 5 | 0 | back_alley, rooftops, shotengai; 24 missions | - | reads; 12 sided wheels, thin spokes |
| 52 | den_led_garland | den | 3 | 4 | 8 | 1300 | 3 (0) | 3 | 0 | den; 15 missions | - | fine |
| 53 | den_tetsu_mat | den | 3 | 4 | 8 | 864 | 6 (6) | 6 | 42.64 | den; 15 missions | - | reads |
| 54 | bucket | library | 3 | 4 | 8 | 688 | 2 (2) | 2 | 0 | back_alley, gadoshita, harbor, inari_shrine, koban, kujo_facility, kurosawa_hq, ramen_kitchen, rooftops, sento, shotengai, storm_drains; 44 missions | - | plain yellow cylinder, thin handle; no rim lip |
| 55 | den_lantern | den | 3 | 4 | 8 | 560 | 2 (0) | 2 | 10.66 | den; 15 missions | - | flat orange ball, emissive close to blowing out |
| 56 | bottle_beer | library | 3 | 4 | 8 | 496 | 3 (3) | 3 | 0 | back_alley, connectors, gadoshita, ramen_kitchen, storm_drains; 26 missions | - | reads; plain label |
| 57 | sg_awning_pachinko | shotengai | 3 | 4 | 8 | 476 | 2 (2) | 2 | 10.66 | shotengai; 14 missions | awnings | reads |
| 58 | sg_awning_tobacco | shotengai | 3 | 4 | 8 | 428 | 2 (2) | 2 | 10.66 | shotengai; 14 missions | awnings | reads |
| 59 | sg_ashtray | shotengai | 3 | 4 | 8 | 368 | 3 (3) | 3 | 10.66 | shotengai; 14 missions | - | reads |
| 60 | rubber_band | library | 3 | 4 | 8 | 360 | 1 (0) | 1 | 0 | back_alley, connectors, den, gadoshita, harbor, koban, kujo_facility, kurosawa_hq, pachinko, ramen_kitchen, sento, shotengai; 38 missions | small | fine |
| 61 | sg_awning_ramen | shotengai | 3 | 4 | 8 | 320 | 2 (2) | 2 | 10.66 | shotengai; 14 missions | awnings | reads from below |
| 62 | sg_sodium_lamp | shotengai | 3 | 4 | 8 | 276 | 3 (0) | 3 | 0.66 | shotengai; 14 missions | - | reads |
| 63 | ba_vent_louvre | back_alley | 3 | 4 | 8 | 216 | 4 (0) | 4 | 21.98 | back_alley; 10 missions | - | reads |
| 64 | paper_ball | library | 3 | 4 | 8 | 192 | 2 (0) | 2 | 0 | back_alley, koban, kujo_facility, pachinko, shotengai, storm_drains; 30 missions | small | reads |
| 65 | pull_tab | library | 3 | 4 | 8 | 188 | 2 (0) | 2 | 0 | back_alley, connectors, gadoshita, harbor, kurosawa_hq, pachinko, rooftops, sento, shotengai, storm_drains; 37 missions | small | fine |
| 66 | can_crushed | library | 3 | 4 | 8 | 160 | 2 (0) | 2 | 0 | back_alley, connectors, gadoshita, koban, rooftops, shotengai, storm_drains; 33 missions | labels | reads; one red band |
| 67 | paper_scrap | library | 3 | 4 | 8 | 156 | 2 (0) | 2 | 0 | back_alley, connectors, gadoshita, harbor, inari_shrine, koban, kujo_facility, kurosawa_hq, pachinko, rooftops, sento, shotengai, storm_drains; 40 missions | small | reads |
| 68 | cardboard_box | library | 3 | 4 | 8 | 96 | 2 (2) | 2 | 10.66 | shotengai, storm_drains; 21 missions | cardboard | flaps and label read; sharp edges |
| 69 | chopsticks | library | 3 | 4 | 8 | 56 | 3 (0) | 3 | 10.66 | connectors, den, gadoshita, ramen_kitchen, shotengai, storm_drains; 34 missions | small | fine |
| 70 | cardboard_flat | library | 3 | 4 | 8 | 36 | 1 (0) | 1 | 10.66 | back_alley, rooftops, shotengai, storm_drains; 30 missions | cardboard | fine as floor cover |
| 71 | den_hatch | den | 3 | 4 | 8 | 36 | 1 (0) | 1 | 10.66 | den; 15 missions | - | a flat red slab |
| 72 | sg_cables_west | shotengai | 3 | 3 | 7 (heavy) | 10532 | 3 (0) | 3 | 0.66 | shotengai; 14 missions | cables | fine overhead; 10.5k triangles |
| 73 | gd_izakaya | set | 3 | 3 | 7 (heavy) | 7082 | 23 (13) | 16 | 53.43 | gadoshita; 4 missions | - | reads |
| 74 | kit_fridge | ramen_kitchen | 3 | 3 | 7 (heavy) | 6406 | 10 (8) | 10 | 11.4 | ramen_kitchen; 7 missions | fridges | reads; 6.4k triangles, 10 surfaces |
| 75 | gd_yakitori_stall | set | 3 | 3 | 7 (heavy) | 5450 | 17 (10) | 13 | 53.6 | gadoshita; 4 missions | - | reads; counter plain |
| 76 | sh_ema_rack | set | 2 | 2 | 6 | 4381 | 19 (7) | 14 | 63.96 | inari_shrine; 2 missions | - | flat boards in a row |
| 77 | sh_fox_left | set | 2 | 2 | 6 | 2888 | 10 (4) | 10 | 32.31 | inari_shrine; 2 missions | - | tiny low detail fox on a big plinth |
| 78 | se_cooler | set | 2 | 2 | 6 | 1873 | 6 (4) | 5 | 11.32 | sento; 2 missions | vending | flat white bottles on a pale card |
| 79 | kit_clog | ramen_kitchen | 2 | 2 | 6 | 752 | 1 (1) | 1 | 0 | ramen_kitchen; 7 missions | - | a white capsule, not a shoe |
| 80 | kit_menma_jar | ramen_kitchen | 2 | 2 | 6 | 320 | 3 (0) | 3 | 0 | ramen_kitchen; 7 missions | labels | plain white cylinder, no label |
| 81 | den_bench_past | den | 2 | 2 | 6 | 258 | 3 (3) | 3 | 21.32 | den; 15 missions | den_bench | plain box and a stick |
| 82 | drain_grate | library | 2 | 2 | 6 | 192 | 3 (0) | 3 | 21.32 | kurosawa_hq, sento; 5 missions | - | flat black slats, no frame bevel or grime |
| 83 | stool_bath | library | 2 | 2 | 6 | 96 | 2 (2) | 2 | 0 | sento; 2 missions | - | flat yellow boxes; a bath stool is moulded plastic |
| 84 | pk_prize_counter | set | 3 | 3 | 6 | 3354 | 13 (11) | 11 | 42.64 | pachinko; 2 missions | - | reads; prizes are flat cards |
| 85 | sg_cables_east | shotengai | 3 | 3 | 6 | 3200 | 1 (0) | 1 | 0 | shotengai; 14 missions | cables | fine overhead |
| 86 | kb_lockers | set | 3 | 3 | 6 | 2751 | 22 (7) | 10 | 11.32 | koban; 2 missions | - | reads |
| 87 | kit_range | ramen_kitchen | 3 | 3 | 6 | 2424 | 4 (4) | 4 | 10.66 | ramen_kitchen; 7 missions | - | reads; knobs small |
| 88 | ba_roof_ladder | back_alley | 3 | 3 | 6 | 2224 | 1 (0) | 1 | 10.66 | back_alley; 10 missions | - | reads; 2.2k triangles |
| 89 | rt_water_tank | set | 3 | 3 | 6 | 2008 | 9 (8) | 7 | 3.32 | rooftops; 6 missions | - | reads |
| 90 | kit_bowl_stack | ramen_kitchen | 3 | 3 | 6 | 2000 | 1 (0) | 1 | 0 | ramen_kitchen; 7 missions | - | reads; 2k triangles |
| 91 | kit_back_door | ramen_kitchen | 3 | 3 | 6 | 1764 | 8 (0) | 8 | 32.72 | ramen_kitchen; 7 missions | - | reads; plain |
| 92 | kb_mori_desk | set | 3 | 3 | 6 | 1597 | 22 (7) | 16 | 12.65 | koban; 2 missions | - | reads; 22 draws touched |
| 93 | kit_sacks | ramen_kitchen | 3 | 3 | 6 | 1104 | 3 (3) | 3 | 21.32 | ramen_kitchen; 7 missions | - | sacks read |
| 94 | kb_monitor_desk | set | 3 | 3 | 6 | 1083 | 17 (7) | 10 | 21.99 | koban; 2 missions | - | reads |
| 95 | kit_pot_lid | ramen_kitchen | 3 | 3 | 6 | 1040 | 1 (1) | 1 | 0 | ramen_kitchen; 7 missions | kit_pots | reads |
| 96 | kit_counter_a | ramen_kitchen | 3 | 3 | 6 | 1028 | 6 (6) | 6 | 21.32 | ramen_kitchen; 7 missions | kit_counters | dark slabs, door lines only |
| 97 | kit_pot_open | ramen_kitchen | 3 | 3 | 6 | 1024 | 3 (3) | 3 | 0 | ramen_kitchen; 7 missions | kit_pots | reads |
| 98 | ba_laundry | back_alley | 3 | 3 | 6 | 960 | 2 (2) | 2 | 0 | back_alley; 10 missions | - | fine |
| 99 | kit_hood | ramen_kitchen | 3 | 3 | 6 | 916 | 4 (0) | 4 | 11.32 | ramen_kitchen; 7 missions | - | reads |
| 100 | kb_files_a | set | 3 | 3 | 6 | 830 | 7 (7) | 7 | 11.32 | koban; 2 missions | - | reads; flat |
| 101 | cable_coil | library | 3 | 3 | 6 | 780 | 1 (0) | 1 | 0 | den, harbor, koban, kujo_facility, kurosawa_hq, rooftops; 28 missions | - | reads as a coil; flat black |
| 102 | bowl_ramen | library | 3 | 3 | 6 | 736 | 3 (0) | 3 | 10.66 | den, ramen_kitchen; 16 missions | - | bowl reads; dark red |
| 103 | stool_round | library | 3 | 3 | 6 | 712 | 2 (2) | 2 | 10.66 | gadoshita, pachinko, ramen_kitchen, storm_drains; 19 missions | - | reads; seat plain |
| 104 | rt_hut | set | 3 | 3 | 6 | 658 | 14 (6) | 11 | 3.32 | rooftops; 6 missions | - | reads |
| 105 | ba_downpipe | back_alley | 3 | 3 | 6 | 544 | 2 (0) | 2 | 10.66 | back_alley; 10 missions | - | fine |
| 106 | kit_rice_cooker | ramen_kitchen | 3 | 3 | 6 | 532 | 3 (3) | 3 | 0 | ramen_kitchen; 7 missions | - | reads |
| 107 | sd_watch_post | set | 3 | 3 | 6 | 523 | 9 (7) | 8 | 21.32 | storm_drains; 7 missions | - | reads |
| 108 | kit_kitten_basket | ramen_kitchen | 3 | 3 | 6 | 520 | 2 (2) | 2 | 10.66 | back_alley, ramen_kitchen; 16 missions | - | reads |
| 109 | ba_gas_meters | back_alley | 3 | 3 | 6 | 474 | 6 (0) | 6 | 11.4 | back_alley; 10 missions | - | reads |
| 110 | candle_stub | library | 3 | 3 | 6 | 410 | 3 (0) | 3 | 0 | den, inari_shrine; 16 missions | small | reads, flame ok |
| 111 | ba_junction_box | back_alley | 3 | 3 | 6 | 410 | 6 (0) | 6 | 0.74 | back_alley; 10 missions | - | reads |
| 112 | matchbox | library | 3 | 3 | 6 | 396 | 3 (0) | 3 | 21.32 | connectors, den, inari_shrine, storm_drains; 23 missions | small | reads |
| 113 | coin_stack | library | 3 | 3 | 6 | 392 | 1 (0) | 1 | 0 | den, pachinko, sento; 19 missions | small | fine |
| 114 | gd_drunk_bench | set | 3 | 3 | 6 | 328 | 3 (2) | 3 | 21.32 | gadoshita; 4 missions | - | reads |
| 115 | kit_mop | ramen_kitchen | 3 | 3 | 6 | 324 | 3 (3) | 3 | 10.66 | ramen_kitchen; 7 missions | - | reads |
| 116 | sg_can_crate | shotengai | 3 | 3 | 6 | 324 | 2 (2) | 2 | 10.66 | shotengai; 14 missions | - | reads |
| 117 | ba_kitchen_door | back_alley | 3 | 3 | 6 | 298 | 6 (0) | 6 | 11.4 | back_alley; 10 missions | - | reads |
| 118 | kit_step_board | ramen_kitchen | 3 | 3 | 6 | 228 | 2 (2) | 2 | 21.32 | ramen_kitchen; 7 missions | - | reads |
| 119 | ba_meter_box | back_alley | 3 | 3 | 6 | 228 | 4 (4) | 4 | 11.32 | back_alley; 10 missions | - | reads |
| 120 | kit_ladle | ramen_kitchen | 3 | 3 | 6 | 224 | 1 (0) | 1 | 0 | ramen_kitchen; 7 missions | - | reads |
| 121 | sg_steel_cabinet | set | 3 | 3 | 6 | 210 | 5 (4) | 5 | 0.66 | shotengai; 14 missions | - | reads |
| 122 | sg_cabinet | shotengai | 3 | 3 | 6 | 204 | 4 (4) | 4 | 0.66 | shotengai; 14 missions | - | reads |
| 123 | pallet | library | 3 | 3 | 6 | 156 | 1 (1) | 1 | 10.66 | back_alley, storm_drains; 16 missions | - | slats read; dark |
| 124 | sg_truss | shotengai | 3 | 3 | 6 | 120 | 1 (1) | 1 | 0.66 | shotengai; 14 missions | - | fine overhead |
| 125 | lighter | library | 3 | 3 | 6 | 92 | 4 (0) | 4 | 10.66 | back_alley, gadoshita, pachinko, storm_drains; 21 missions | small | plain white box with a black cap |
| 126 | steel_ball | library | 3 | 3 | 6 | 80 | 1 (0) | 1 | 0 | connectors, pachinko, shotengai; 15 missions | small | fine |
| 127 | kit_fridge_old | ramen_kitchen | 3 | 2 | 5 (heavy) | 6406 | 10 (8) | 10 | 11.4 | ramen_kitchen; 7 missions | fridges | same geometry as kit_fridge |
| 128 | se_boiler | set | 3 | 2 | 5 (heavy) | 5880 | 8 (7) | 8 | 43.3 | sento; 2 missions | - | reads |
| 129 | se_lockers | set | 3 | 2 | 5 (heavy) | 5627 | 15 (7) | 15 | 43.99 | sento; 2 missions | - | reads |
| 130 | ba_ac_floor | back_alley | 4 | 4 | 5 (heavy) | 1718 | 9 (8) | 9 | 22.06 | back_alley; 10 missions | ac_units | good fan grille and panel |
| 131 | se_wash_island | set | 3 | 2 | 4 | 4365 | 7 (6) | 6 | 21.32 | sento; 2 missions | - | reads |
| 132 | kj_lab_bench | set | 3 | 2 | 4 | 4086 | 14 (7) | 11 | 21.98 | kujo_facility; 2 missions | - | reads; clean |
| 133 | se_bath | set | 3 | 2 | 4 | 3108 | 8 (5) | 7 | 11.32 | sento; 2 missions | - | reads |
| 134 | ku_tank | set | 3 | 2 | 4 | 2164 | 5 (5) | 5 | 10.66 | kurosawa_hq; 3 missions | - | reads |
| 135 | kj_cage_rack | set | 3 | 2 | 4 | 2008 | 8 (4) | 8 | 12.69 | kujo_facility; 2 missions | - | reads |
| 136 | raft_bottle_bundle | library | 3 | 2 | 4 | 1344 | 2 (0) | 2 | 10.66 | debug only; 0 missions | rafts | reads; bottles plain |
| 137 | umbrella_open | library | 3 | 2 | 4 | 1304 | 3 (3) | 3 | 21.32 | storm_drains; 7 missions | - | reads; canopy flat dark |
| 138 | kit_door_mat_wear | ramen_kitchen | 3 | 2 | 4 | 1160 | 3 (0) | 3 | 10.74 | ramen_kitchen; 7 missions | - | fine |
| 139 | rt_mast | set | 3 | 2 | 4 | 1122 | 3 (3) | 3 | 0.66 | rooftops; 6 missions | - | reads |
| 140 | cable_run | library | 3 | 2 | 4 | 1032 | 3 (0) | 3 | 0 | koban; 2 missions | - | thin, fine at distance |
| 141 | led_beads | library | 3 | 2 | 4 | 896 | 3 (0) | 3 | 0 | den; 15 missions | small | fine |
| 142 | spoon_launcher | library | 3 | 2 | 4 | 808 | 2 (0) | 2 | 10.66 | debug only; 0 missions | - | reads |
| 143 | cage_trap | library | 3 | 2 | 4 | 756 | 2 (2) | 2 | 10.66 | ramen_kitchen; 7 missions | - | wire cage reads |
| 144 | thimble | library | 3 | 2 | 4 | 664 | 1 (0) | 1 | 0 | den; 15 missions | small | fine |
| 145 | se_bandai | set | 3 | 2 | 4 | 661 | 6 (4) | 6 | 21.98 | sento; 2 missions | - | reads |
| 146 | kit_chashu_tray | ramen_kitchen | 3 | 2 | 4 | 620 | 2 (0) | 2 | 10.66 | ramen_kitchen; 7 missions | - | reads |
| 147 | styro_crate | library | 3 | 2 | 4 | 562 | 2 (2) | 2 | 10.66 | storm_drains; 7 missions | - | reads; lid edge plain |
| 148 | ball_cup | library | 3 | 2 | 4 | 544 | 2 (2) | 2 | 0 | pachinko; 2 missions | - | plain yellow cup |
| 149 | sh_kento | set | 3 | 2 | 4 | 380 | 7 (2) | 6 | 42.64 | inari_shrine; 2 missions | - | reads |
| 150 | kit_scallion | ramen_kitchen | 3 | 2 | 4 | 360 | 1 (0) | 1 | 0 | ramen_kitchen; 7 missions | - | fine |
| 151 | raft_crate_lid | library | 3 | 2 | 4 | 336 | 1 (0) | 1 | 0 | debug only; 0 missions | rafts | plain blue slab, holes ok |
| 152 | pipe_straight | library | 3 | 2 | 4 | 320 | 2 (2) | 2 | 21.32 | storm_drains; 7 missions | - | rust and flanges read; plain at rat eye |
| 153 | leaf_dry | library | 3 | 2 | 4 | 280 | 2 (0) | 2 | 10.66 | inari_shrine, rooftops; 7 missions | small | fine |
| 154 | glue_trap | library | 3 | 2 | 4 | 260 | 4 (0) | 4 | 10.66 | ramen_kitchen; 7 missions | - | reads at rat eye |
| 155 | shelf_metal | library | 3 | 2 | 4 | 252 | 1 (1) | 1 | 10.66 | ramen_kitchen; 7 missions | - | thin posts read; shelves flat |
| 156 | cigarette_box | library | 3 | 2 | 4 | 168 | 2 (2) | 2 | 0 | gadoshita, pachinko; 6 missions | labels | reads; flat label |
| 157 | raft_foam_block | library | 3 | 2 | 4 | 144 | 1 (0) | 1 | 10.66 | debug only; 0 missions | rafts | foam texture reads |
| 158 | yakitori_skewer | library | 3 | 2 | 4 | 52 | 1 (0) | 1 | 10.66 | gadoshita, storm_drains; 11 missions | small | fine |
| 159 | ba_ac_stack | set | 4 | 4 | 4 | 4680 | 19 (10) | 18 | 34.05 | back_alley; 10 missions | ac_units | good |
| 160 | ba_ac_wall_w | back_alley | 4 | 4 | 4 | 1694 | 8 (7) | 8 | 11.4 | back_alley; 10 missions | ac_units | good |
| 161 | ba_ac_wall_e | back_alley | 4 | 4 | 4 | 1694 | 8 (7) | 8 | 11.4 | back_alley; 10 missions | ac_units | good |
| 162 | crate_wood | library | 4 | 4 | 4 | 252 | 1 (1) | 1 | 10.66 | back_alley, gadoshita, harbor, sento, storm_drains; 24 missions | crates | good slats and wood grain |
| 163 | sh_main_hall | set | 4 | 2 | 3 (heavy) | 18344 | 23 (13) | 19 | 75.28 | inari_shrine; 2 missions | - | good |
| 164 | den_nest | den | 4 | 3 | 3 | 1016 | 1 (0) | 1 | 0.66 | back_alley, den; 22 missions | - | good |
| 165 | drum_steel | library | 4 | 3 | 3 | 560 | 2 (2) | 2 | 21.32 | back_alley, harbor, kurosawa_hq, rooftops, storm_drains; 26 missions | - | ribs and rust read |
| 166 | pipe_elbow | library | 3 | 1 | 2 | 508 | 2 (2) | 2 | 21.32 | debug only; 0 missions | pipes | same kit as the straight pipe |
| 167 | pipe_wall | library | 3 | 1 | 2 | 420 | 2 (2) | 2 | 21.32 | debug only; 0 missions | pipes | same kit as the straight pipe |
| 168 | sushi_mat | library | 3 | 1 | 2 | 324 | 2 (0) | 2 | 10.66 | debug only; 0 missions | small | reads |
| 169 | snap_trap | library | 3 | 1 | 2 | 256 | 3 (0) | 3 | 10.66 | debug only; 0 missions | - | reads, small |
| 170 | ku_sign_kuro | set | 4 | 2 | 2 | 2563 | 9 (5) | 7 | 21.98 | kurosawa_hq; 3 missions | - | good |
| 171 | sh_gate_torii | set | 4 | 2 | 2 | 2324 | 13 (5) | 12 | 33.04 | inari_shrine; 2 missions | - | good |
