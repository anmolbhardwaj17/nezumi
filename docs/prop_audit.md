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

## Re-score of the look 3 props (P7-289, 2026-11-14)

Anmol, about the pachinko prize counter the audit had passed as 3: "wtf is this in casino, see i told u to check these, thats so bad". The first pass was too lenient. Every prop scored 3 (122) was shot again (`node harness/bin/propaudit.mjs --ids <the 122>`, set pieces in their own region at the game camera and at rat eye, prefabs in the studio) and judged again against one question: would it look fine in a screenshot a player posts? From now on **3 means it passes that bar** (plain but believable) and **2 means it fails it**. The new notes start with "P7-289 re-score" in `harness/verify/prop_audit_scores.json`.

- **Rebuilt in this task:** `pk_prize_counter` (3 to 4): the counter is a glass display case of real 3D prizes on two lit decks (cigarette cartons, snack boxes, boxed toys with a window, plush, watches on pillows, a lighter tray, price tags), a ball counting machine, a coin tray and a bell on its top, a prize wall of boxed goods, bottles and big plush under a lit 景品 sign, a plush case instead of the brick looking cabinet, printed boxes on the wooden stands. Before and after: `harness/reports/shots/p7_289_sheet.png`. Cost: 32k triangles in the audit box (the prizes are one 28.8k triangle mesh), 17 draws touched, the hall at Medium DPR 2 134 draws, 364k triangles, 185 MB.
- **Fail (27, now 2):** `sg_ramen_front`, `sg_awning_ramen`, `gd_yakitori_stall`, `kb_files_a`, `kb_mori_desk`, `kb_lockers`, `se_boiler`, `se_bandai`, `sh_kento`, `ba_crates`, `ba_crates_vent`, `sd_watch_post`, `ku_tank`, `den_shrine`, `den_shrine_set`, `den_stove`, `den_wardrobe`, `den_hatch`, `kit_counter_a`, `cardboard_box`, `styro_crate`, `bucket`, `ball_cup`, `lighter`, `umbrella_open`, `raft_crate_lid`, `raft_foam_block`. Each has its reason in the table below; the tasks that fix them are at the end of this file.
- **Up to 4 (19):** fixed since the audit by other tasks or better than first judged: `sg_pachinko_front`, `rt_hut`, `stool_round`, `cage_trap`, `bicycle`, `can_crushed`, `cigarette_box`, `candle_stub`, `cigarette_butt`, `led_beads`, `sushi_mat`, `rubber_band`, `den_lantern`, `kit_bowl_stack`, `ba_gas_meters`, `ba_meter_box`, `ba_bin_galv`, `ba_vent_louvre`, `pk_prize_counter`.
- **Pass, stay 3 (76):** the rest; plain, but nothing a player would post as broken.
- 14 records in `harness/reports/prop_audit.json` carry an old "Target crashed" error from an earlier run (none of them scored 3, so not part of this pass); their rows show "?" for cost until the next full audit.

## Ranked list (every prop)

Most urgent first. Generated by `node harness/bin/propaudit.mjs --table` from `harness/reports/prop_audit.json` and `harness/verify/prop_audit_scores.json`. 'where' lists the story regions that place a prefab (from the source) or the set piece's region, and how many missions use those regions.

| # | prop | kind | look | seen | priority | tris | draws (shadow) | mats | tex MB | where | group | note |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | sg_crates | shotengai | 1 | 4 | 16 | 2388 | 2 (2) | 2 | 0 | shotengai; 14 missions | - | a red and a yellow solid block: placeholder |
| 2 | sg_vending_row | set | 2 | 5 | 16 (heavy) | 18870 | 16 (9) | 16 | 12.19 | shotengai; 14 missions | vending | plain boxes, flat 64 x 96 bottle picture, tiny buttons, no slot, no branding |
| 3 | den_shrine_set | set | 2 | 5 | 16 (heavy) | 8335 | 16 (9) | 14 | 37.31 | den; 15 missions | den_shrine | P7-289 re-score: fails: the shrine on the dais is small and dark, the dais a brick block |
| 4 | den_shrine | den | 2 | 5 | 16 (heavy) | 7414 | 9 (9) | 9 | 31.98 | den; 15 missions | den_shrine | P7-289 re-score: fails: a dark brick block, the shrine on top tiny |
| 5 | sg_vending | shotengai | 2 | 5 | 16 (heavy) | 5676 | 11 (9) | 11 | 0.74 | debug only; 0 missions | vending | plain box, the front is a flat 64 x 96 picture (see the in situ row) |
| 6 | sg_ramen_front | set | 2 | 5 | 15 | 4876 | 19 (5) | 19 | 35.28 | shotengai; 14 missions | - | P7-289 re-score: fails: the door is a pale blank plane and the walls flat dark brick at rat eye |
| 7 | sg_vending_one | set | 2 | 5 | 15 | 4845 | 13 (9) | 13 | 12.15 | shotengai; 14 missions | vending | as the row: the koban street machine Anmol flagged |
| 8 | den_stove | den | 2 | 5 | 15 | 1836 | 8 (8) | 8 | 31.98 | den; 15 missions | - | P7-289 re-score: fails: a black box with a long pipe, no burner, kettle or glow |
| 9 | sg_tobacco_drop | set | 2 | 5 | 15 | 1396 | 12 (6) | 12 | 22.81 | shotengai; 14 missions | vending | plain teal box, flat pack rows, no frame depth |
| 10 | sg_tobacco | shotengai | 2 | 5 | 15 | 1334 | 8 (6) | 8 | 0.74 | shotengai; 14 missions | vending | plain teal box, flat pack window (see the in situ row) |
| 11 | den_wardrobe | den | 2 | 5 | 15 | 740 | 5 (0) | 5 | 21.32 | den; 15 missions | - | P7-289 re-score: fails: the clothes are flat coloured cards on a rail |
| 12 | can_drink | library | 2 | 5 | 15 | 406 | 2 (1) | 2 | 0.33 | back_alley, connectors, den, gadoshita, pachinko, rooftops, shotengai, storm_drains; 39 missions | labels | grey can with one white band: no label art, no rim, no tab |
| 13 | sg_koban_booth | set | 2 | 4 | 13 (heavy) | 5868 | 27 (12) | 23 | 38.57 | shotengai; 14 missions | - | dark wall, two pale panes and a door: reads unfinished |
| 14 | ba_crates_vent | set | 2 | 4 | 13 (heavy) | 5868 | 19 (10) | 15 | 43.38 | back_alley; 10 missions | - | P7-289 re-score: fails: solid red, yellow and pink blocks with painted holes, not moulded crates |
| 15 | ba_crates | back_alley | 2 | 4 | 13 (heavy) | 5222 | 7 (6) | 7 | 10.74 | back_alley; 10 missions | - | P7-289 re-score: fails: solid red and yellow blocks with painted holes, not moulded crates |
| 16 | den_chest_stock | den | 2 | 4 | 13 (heavy) | 836 | 9 (8) | 9 | 32.31 | den; 15 missions | - | plain blue box with a diamond |
| 17 | kit_dish_rack | ramen_kitchen | 1 | 3 | 12 | 1464 | 3 (3) | 3 | 10.66 | ramen_kitchen; 7 missions | - | a white box with two blue stripes: reads as a placeholder |
| 18 | crate_beer | library | 2 | 4 | 12 | 1466 | 2 (2) | 2 | 0 | gadoshita, harbor, kurosawa_hq, rooftops, shotengai, storm_drains; 31 missions | crates | solid red block: no handle holes, no grid, bottles stand on air |
| 19 | trash_bin | library | 2 | 4 | 12 | 872 | 2 (2) | 2 | 0 | back_alley, gadoshita, koban, ramen_kitchen, rooftops, shotengai; 31 missions | - | plain cylinder, flat lid, a hot spot; no ribs or handles |
| 20 | bucket | library | 2 | 4 | 12 | 688 | 2 (2) | 2 | 0 | back_alley, gadoshita, harbor, inari_shrine, koban, kujo_facility, kurosawa_hq, ramen_kitchen, rooftops, sento, shotengai, storm_drains; 44 missions | - | P7-289 re-score: fails: a plain yellow cylinder, no rim lip, ribs or handle lugs |
| 21 | sg_recycle_bin | shotengai | 2 | 4 | 12 | 558 | 6 (4) | 6 | 11.73 | shotengai; 14 missions | - | plain blue box with a pale label strip |
| 22 | trash_bag | library | 2 | 4 | 12 | 528 | 1 (1) | 1 | 0 | back_alley, den, gadoshita, harbor, rooftops, shotengai, storm_drains; 41 missions | - | shiny faceted blue blob with hot spots; no knot, no folds |
| 23 | sg_awning_ramen | shotengai | 2 | 4 | 12 | 320 | 2 (2) | 2 | 10.66 | shotengai; 14 missions | awnings | P7-289 re-score: fails: a black slab, no cloth, valance or print |
| 24 | cardboard_box | library | 2 | 4 | 12 | 96 | 2 (2) | 2 | 10.66 | shotengai, storm_drains; 21 missions | cardboard | P7-289 re-score: fails: the cardboard map reads as brick weave, the flaps are paper thin and one floats |
| 25 | brick | library | 2 | 4 | 12 | 44 | 1 (0) | 1 | 0.66 | connectors, den, kurosawa_hq, rooftops, shotengai, storm_drains; 38 missions | bricks | flat red box: no texture, no chips |
| 26 | den_hatch | den | 2 | 4 | 12 | 36 | 1 (0) | 1 | 10.66 | den; 15 missions | - | P7-289 re-score: fails: a flat red slab, no hinges, ring or edge |
| 27 | pk_machine_one | set | 2 | 4 | 12 | ? | ? (?) | ? | ? | pachinko; 2 missions | pachinko | 468 triangles: flat 64 x 128 playfield, no glass depth, no handle, no tray, cabinet reads as brick |
| 28 | pk_machine_row | set | 2 | 4 | 12 | ? | ? (?) | ? | ? | pachinko; 2 missions | pachinko | sixteen copies of the same flat face |
| 29 | den_chest | den | 3 | 5 | 11 (heavy) | 5984 | 5 (5) | 5 | 21.32 | den; 15 missions | - | P7-289 re-score: passes: drawer wall with labels |
| 30 | gd_yakitori_stall | set | 2 | 3 | 10 (heavy) | 5450 | 17 (10) | 13 | 53.6 | gadoshita; 4 missions | - | P7-289 re-score: fails: a dark red slab with a beer sticker at rat eye, the grill counter plain |
| 31 | den_stall | den | 3 | 5 | 10 | 2810 | 7 (7) | 7 | 31.98 | den; 15 missions | - | P7-289 re-score: passes: awning; table plain |
| 32 | den_pantry | den | 3 | 5 | 10 | 1932 | 8 (8) | 8 | 31.98 | den; 15 missions | - | P7-289 re-score: passes: shelves, jars, gourds |
| 33 | den_bench | den | 3 | 5 | 10 | 1538 | 8 (8) | 8 | 31.98 | den; 15 missions | - | P7-289 re-score: passes: lamp, tools |
| 34 | bottle_cap | library | 3 | 5 | 10 | 168 | 1 (0) | 1 | 0 | back_alley, connectors, gadoshita, harbor, inari_shrine, koban, kurosawa_hq, pachinko, ramen_kitchen, rooftops, sento, shotengai, storm_drains; 43 missions | small | P7-289 re-score: passes at its size |
| 35 | coin | library | 3 | 5 | 10 | 128 | 1 (0) | 1 | 0 | back_alley, connectors, den, gadoshita, inari_shrine, koban, pachinko, rooftops, sento, shotengai, storm_drains; 41 missions | small | P7-289 re-score: passes at its size |
| 36 | kb_lockers | set | 2 | 3 | 9 | 2751 | 22 (7) | 10 | 11.32 | koban; 2 missions | - | P7-289 re-score: fails: flat grey doors in the dark, no vents, handles or name cards |
| 37 | kb_mori_desk | set | 2 | 3 | 9 | 1597 | 22 (7) | 16 | 14.3 | koban; 2 missions | - | P7-289 re-score: fails: a mottled green slab at rat eye, the desk front blank |
| 38 | kit_counter_a | ramen_kitchen | 2 | 3 | 9 | 1132 | 7 (7) | 7 | 21.98 | ramen_kitchen; 7 missions | kit_counters | P7-289 re-score: fails: grey door slabs with a hot spot, no handles, kick plate or top edge |
| 39 | kit_spice_shelf | ramen_kitchen | 2 | 3 | 9 | 976 | 6 (5) | 6 | 10.99 | ramen_kitchen; 7 missions | - | two black planks |
| 40 | kb_files_a | set | 2 | 3 | 9 | 832 | 8 (7) | 8 | 11.65 | koban; 2 missions | - | P7-289 re-score: fails: blotchy green slabs, drawer lines only, no pulls or labels |
| 41 | ba_crate_side | back_alley | 2 | 3 | 9 | 596 | 2 (2) | 2 | 0 | back_alley; 10 missions | - | a yellow box section |
| 42 | kit_island | ramen_kitchen | 2 | 3 | 9 | 544 | 4 (4) | 4 | 11.32 | ramen_kitchen; 7 missions | kit_counters | dark slab with two lines |
| 43 | kit_counter_b | ramen_kitchen | 2 | 3 | 9 | 532 | 4 (4) | 4 | 11.32 | ramen_kitchen; 7 missions | kit_counters | dark slab with two lines |
| 44 | brick_stack | library | 2 | 3 | 9 | 528 | 1 (1) | 1 | 0.66 | kurosawa_hq, rooftops, storm_drains; 15 missions | bricks | flat red boxes |
| 45 | sd_watch_post | set | 2 | 3 | 9 | 523 | 9 (7) | 8 | 21.32 | storm_drains; 7 missions | - | P7-289 re-score: fails: a floating dark board over a red slat box, reads unfinished |
| 46 | ba_arcade_door | back_alley | 2 | 3 | 9 | 400 | 6 (0) | 6 | 11.32 | back_alley; 10 missions | - | a flat blue slab |
| 47 | kit_jar_chili | ramen_kitchen | 2 | 3 | 9 | 212 | 3 (0) | 3 | 0.33 | ramen_kitchen; 7 missions | labels | plain white cylinder, identical to the other two jars |
| 48 | kit_jar_sesame | ramen_kitchen | 2 | 3 | 9 | 204 | 3 (0) | 3 | 0.33 | ramen_kitchen; 7 missions | labels | identical to kit_jar_chili |
| 49 | kit_jar_pepper | ramen_kitchen | 2 | 3 | 9 | 164 | 3 (0) | 3 | 0.33 | ramen_kitchen; 7 missions | labels | identical to kit_jar_chili |
| 50 | lighter | library | 2 | 3 | 9 | 92 | 4 (0) | 4 | 10.66 | back_alley, gadoshita, pachinko, storm_drains; 21 missions | small | P7-289 re-score: fails: a white brick with a black cap, no wheel, flint or print |
| 51 | kb_desk_pair | set | 2 | 3 | 9 | ? | ? (?) | ? | ? | koban; 2 missions | - | bare desks, no clutter, floating lamp |
| 52 | kb_front_counter | set | 2 | 3 | 9 | ? | ? (?) | ? | ? | koban; 2 missions | - | a plain pale slab |
| 53 | rt_ac_step | set | 2 | 3 | 9 | ? | ? (?) | ? | ? | rooftops; 6 missions | - | a flat block; the fan face only shows from one side |
| 54 | rt_shed | set | 2 | 3 | 9 | ? | ? (?) | ? | ? | rooftops; 6 missions | - | a black box opening |
| 55 | sh_offering_basin | set | 1 | 2 | 8 | ? | ? (?) | ? | ? | inari_shrine; 2 missions | - | the offering box is a blank cream plane |
| 56 | ba_stairs | set | 3 | 4 | 8 | 3042 | 13 (6) | 13 | 26.65 | back_alley; 10 missions | - | P7-289 re-score: passes: stairs and the bicycle read |
| 57 | sg_umbrella_stand | shotengai | 3 | 4 | 8 | 1754 | 5 (4) | 5 | 10.74 | shotengai; 14 missions | - | P7-289 re-score: passes |
| 58 | sg_bike_rack | shotengai | 3 | 4 | 8 | 1572 | 3 (3) | 3 | 10.66 | shotengai; 14 missions | - | P7-289 re-score: passes |
| 59 | den_led_garland | den | 3 | 4 | 8 | 1300 | 3 (0) | 3 | 0 | den; 15 missions | - | P7-289 re-score: passes |
| 60 | den_tetsu_mat | den | 3 | 4 | 8 | 864 | 6 (6) | 6 | 42.64 | den; 15 missions | - | P7-289 re-score: passes |
| 61 | bottle_beer | library | 3 | 4 | 8 | 496 | 3 (3) | 3 | 0 | back_alley, connectors, gadoshita, ramen_kitchen, storm_drains; 26 missions | - | P7-289 re-score: passes: banded label |
| 62 | sg_awning_pachinko | shotengai | 3 | 4 | 8 | 476 | 2 (2) | 2 | 10.66 | shotengai; 14 missions | awnings | P7-289 re-score: passes: striped cloth, gold trim |
| 63 | sg_awning_tobacco | shotengai | 3 | 4 | 8 | 428 | 2 (2) | 2 | 10.66 | shotengai; 14 missions | awnings | P7-289 re-score: passes: striped cloth |
| 64 | sg_ashtray | shotengai | 3 | 4 | 8 | 368 | 3 (3) | 3 | 10.66 | shotengai; 14 missions | - | P7-289 re-score: passes |
| 65 | sg_sodium_lamp | shotengai | 3 | 4 | 8 | 276 | 3 (0) | 3 | 0.66 | shotengai; 14 missions | - | P7-289 re-score: passes |
| 66 | paper_ball | library | 3 | 4 | 8 | 192 | 2 (0) | 2 | 0 | back_alley, koban, kujo_facility, pachinko, shotengai, storm_drains; 30 missions | small | P7-289 re-score: passes |
| 67 | pull_tab | library | 3 | 4 | 8 | 188 | 2 (0) | 2 | 0 | back_alley, connectors, gadoshita, harbor, kurosawa_hq, pachinko, rooftops, sento, shotengai, storm_drains; 37 missions | small | P7-289 re-score: passes |
| 68 | paper_scrap | library | 3 | 4 | 8 | 156 | 2 (0) | 2 | 0 | back_alley, connectors, gadoshita, harbor, inari_shrine, koban, kujo_facility, kurosawa_hq, pachinko, rooftops, sento, shotengai, storm_drains; 40 missions | small | P7-289 re-score: passes |
| 69 | chopsticks | library | 3 | 4 | 8 | 56 | 3 (0) | 3 | 10.66 | connectors, den, gadoshita, ramen_kitchen, shotengai, storm_drains; 34 missions | small | P7-289 re-score: passes |
| 70 | cardboard_flat | library | 3 | 4 | 8 | 36 | 1 (0) | 1 | 10.66 | back_alley, rooftops, shotengai, storm_drains; 30 missions | cardboard | P7-289 re-score: passes as floor cover |
| 71 | se_boiler | set | 2 | 2 | 7 (heavy) | 5880 | 8 (7) | 8 | 43.3 | sento; 2 missions | - | P7-289 re-score: fails: a plank box with a black dotted panel, does not read as a boiler |
| 72 | gd_izakaya | set | 3 | 3 | 7 (heavy) | 7076 | 24 (13) | 17 | 53.76 | gadoshita; 4 missions | - | P7-289 re-score: passes: stools read; counter plain |
| 73 | kit_fridge | ramen_kitchen | 3 | 3 | 7 (heavy) | 6406 | 10 (8) | 10 | 11.4 | ramen_kitchen; 7 missions | fridges | P7-289 re-score: passes |
| 74 | ku_tank | set | 2 | 2 | 6 | 2164 | 5 (5) | 5 | 10.66 | kurosawa_hq; 3 missions | - | P7-289 re-score: fails: a flat saturated red cylinder, no seams, rivets, rust or hoops |
| 75 | umbrella_open | library | 2 | 2 | 6 | 1304 | 3 (3) | 3 | 21.32 | storm_drains; 7 missions | - | P7-289 re-score: fails: a flat dark bowl, no ribs or panels |
| 76 | den_bench_past | den | 2 | 2 | 6 | 738 | 3 (3) | 3 | 21.32 | den; 15 missions | den_bench | plain box and a stick |
| 77 | kit_clog | ramen_kitchen | 2 | 2 | 6 | 724 | 2 (2) | 2 | 0 | ramen_kitchen; 7 missions | - | a white capsule, not a shoe |
| 78 | se_bandai | set | 2 | 2 | 6 | 658 | 6 (4) | 6 | 21.98 | sento; 2 missions | - | P7-289 re-score: fails: a plain plank box, no counter, curtain or attendant clutter |
| 79 | styro_crate | library | 2 | 2 | 6 | 562 | 2 (2) | 2 | 10.66 | storm_drains; 7 missions | - | P7-289 re-score: fails: reads as a rusty concrete block, not white foam; the lid is a plain slab |
| 80 | ball_cup | library | 2 | 2 | 6 | 544 | 2 (2) | 2 | 0 | pachinko; 2 missions | - | P7-289 re-score: fails: a plain yellow cup, no rim, handle or ball inside |
| 81 | stool_bath | library | 2 | 2 | 6 | 400 | 1 (1) | 1 | 0 | sento; 2 missions | - | flat yellow boxes; a bath stool is moulded plastic |
| 82 | sh_kento | set | 2 | 2 | 6 | 380 | 7 (2) | 6 | 42.64 | inari_shrine; 2 missions | - | P7-289 re-score: fails: the lantern is a flat red glowing square on a post |
| 83 | raft_crate_lid | library | 2 | 2 | 6 | 336 | 1 (0) | 1 | 0 | debug only; 0 missions | rafts | P7-289 re-score: fails: a plain blue slab with holes (flow rafts only) |
| 84 | drain_grate | library | 2 | 2 | 6 | 288 | 3 (0) | 3 | 21.32 | kurosawa_hq, sento; 5 missions | - | flat black slats, no frame bevel or grime |
| 85 | kit_menma_jar | ramen_kitchen | 2 | 2 | 6 | 272 | 3 (0) | 3 | 0.33 | ramen_kitchen; 7 missions | labels | plain white cylinder, no label |
| 86 | raft_foam_block | library | 2 | 2 | 6 | 144 | 1 (0) | 1 | 10.66 | debug only; 0 missions | rafts | P7-289 re-score: fails: reads as a concrete block with a strap (flow rafts only) |
| 87 | se_cooler | set | 2 | 2 | 6 | ? | ? (?) | ? | ? | sento; 2 missions | vending | flat white bottles on a pale card |
| 88 | sh_fox_left | set | 2 | 2 | 6 | ? | ? (?) | ? | ? | inari_shrine; 2 missions | - | tiny low detail fox on a big plinth |
| 89 | sh_ema_rack | set | 2 | 2 | 6 | ? | ? (?) | ? | ? | inari_shrine; 2 missions | - | flat boards in a row |
| 90 | sg_cables_east | shotengai | 3 | 3 | 6 | 3200 | 1 (0) | 1 | 0 | shotengai; 14 missions | cables | P7-289 re-score: passes overhead |
| 91 | sg_cables_west | shotengai | 3 | 3 | 6 | 3144 | 1 (0) | 1 | 0 | shotengai; 14 missions | cables | P7-289 re-score: passes overhead |
| 92 | kit_range | ramen_kitchen | 3 | 3 | 6 | 2424 | 4 (4) | 4 | 10.66 | ramen_kitchen; 7 missions | - | P7-289 re-score: passes: oven window and knobs |
| 93 | ba_roof_ladder | back_alley | 3 | 3 | 6 | 2224 | 1 (0) | 1 | 10.66 | back_alley; 10 missions | - | P7-289 re-score: passes |
| 94 | rt_water_tank | set | 3 | 3 | 6 | 1978 | 10 (8) | 8 | 4.65 | rooftops; 6 missions | - | P7-289 re-score: passes: plain tank on its frame |
| 95 | kit_back_door | ramen_kitchen | 3 | 3 | 6 | 1764 | 8 (0) | 8 | 32.72 | ramen_kitchen; 7 missions | - | P7-289 re-score: passes; plain |
| 96 | kit_sacks | ramen_kitchen | 3 | 3 | 6 | 1104 | 3 (3) | 3 | 21.32 | ramen_kitchen; 7 missions | - | P7-289 re-score: passes |
| 97 | kb_monitor_desk | set | 3 | 3 | 6 | 1083 | 17 (7) | 10 | 21.99 | koban; 2 missions | - | P7-289 re-score: passes: monitors and chair read; desk plain |
| 98 | kit_pot_lid | ramen_kitchen | 3 | 3 | 6 | 1040 | 1 (1) | 1 | 0 | ramen_kitchen; 7 missions | kit_pots | P7-289 re-score: passes |
| 99 | kit_pot_open | ramen_kitchen | 3 | 3 | 6 | 1024 | 3 (3) | 3 | 0 | ramen_kitchen; 7 missions | kit_pots | P7-289 re-score: passes |
| 100 | ba_laundry | back_alley | 3 | 3 | 6 | 960 | 2 (2) | 2 | 0 | back_alley; 10 missions | - | P7-289 re-score: passes |
| 101 | kit_hood | ramen_kitchen | 3 | 3 | 6 | 916 | 4 (0) | 4 | 11.32 | ramen_kitchen; 7 missions | - | P7-289 re-score: passes |
| 102 | cable_coil | library | 3 | 3 | 6 | 780 | 1 (0) | 1 | 0 | den, harbor, koban, kujo_facility, kurosawa_hq, rooftops; 28 missions | - | P7-289 re-score: passes: reads as a coil |
| 103 | bowl_ramen | library | 3 | 3 | 6 | 736 | 3 (0) | 3 | 10.66 | den, ramen_kitchen; 16 missions | - | P7-289 re-score: passes: broth reads |
| 104 | ba_downpipe | back_alley | 3 | 3 | 6 | 544 | 2 (0) | 2 | 10.66 | back_alley; 10 missions | - | P7-289 re-score: passes |
| 105 | kit_rice_cooker | ramen_kitchen | 3 | 3 | 6 | 532 | 3 (3) | 3 | 0 | ramen_kitchen; 7 missions | - | P7-289 re-score: passes |
| 106 | kit_kitten_basket | ramen_kitchen | 3 | 3 | 6 | 520 | 2 (2) | 2 | 10.66 | back_alley, ramen_kitchen; 16 missions | - | P7-289 re-score: passes |
| 107 | ba_junction_box | back_alley | 3 | 3 | 6 | 410 | 6 (0) | 6 | 0.74 | back_alley; 10 missions | - | P7-289 re-score: passes |
| 108 | matchbox | library | 3 | 3 | 6 | 396 | 3 (0) | 3 | 21.32 | connectors, den, inari_shrine, storm_drains; 23 missions | small | P7-289 re-score: passes |
| 109 | coin_stack | library | 3 | 3 | 6 | 392 | 1 (0) | 1 | 0 | den, pachinko, sento; 19 missions | small | P7-289 re-score: passes |
| 110 | gd_drunk_bench | set | 3 | 3 | 6 | 328 | 3 (2) | 3 | 21.32 | gadoshita; 4 missions | - | P7-289 re-score: passes: the bench is a plank, the drunks carry it |
| 111 | kit_mop | ramen_kitchen | 3 | 3 | 6 | 324 | 3 (3) | 3 | 10.66 | ramen_kitchen; 7 missions | - | P7-289 re-score: passes |
| 112 | sg_can_crate | shotengai | 3 | 3 | 6 | 324 | 2 (2) | 2 | 10.66 | shotengai; 14 missions | - | P7-289 re-score: passes |
| 113 | ba_kitchen_door | back_alley | 3 | 3 | 6 | 298 | 6 (0) | 6 | 11.4 | back_alley; 10 missions | - | P7-289 re-score: passes |
| 114 | kit_step_board | ramen_kitchen | 3 | 3 | 6 | 228 | 2 (2) | 2 | 21.32 | ramen_kitchen; 7 missions | - | P7-289 re-score: passes |
| 115 | kit_ladle | ramen_kitchen | 3 | 3 | 6 | 224 | 1 (0) | 1 | 0 | ramen_kitchen; 7 missions | - | P7-289 re-score: passes |
| 116 | sg_steel_cabinet | set | 3 | 3 | 6 | 210 | 5 (4) | 5 | 0.66 | shotengai; 14 missions | - | P7-289 re-score: passes: plain utility cabinet, louvres and a sticker |
| 117 | sg_cabinet | shotengai | 3 | 3 | 6 | 204 | 4 (4) | 4 | 0.66 | shotengai; 14 missions | - | P7-289 re-score: passes |
| 118 | pallet | library | 3 | 3 | 6 | 156 | 1 (1) | 1 | 10.66 | back_alley, storm_drains; 16 missions | - | P7-289 re-score: passes: slats read; dark |
| 119 | sg_truss | shotengai | 3 | 3 | 6 | 120 | 1 (1) | 1 | 0.66 | shotengai; 14 missions | - | P7-289 re-score: passes overhead |
| 120 | steel_ball | library | 3 | 3 | 6 | 80 | 1 (0) | 1 | 0 | connectors, pachinko, shotengai; 15 missions | small | P7-289 re-score: passes |
| 121 | sg_pachinko_front | set | 4 | 5 | 6 (heavy) | 6104 | 24 (8) | 21 | 26.6 | shotengai; 14 missions | - | P7-289 re-score: passes: lit face atlas, glass doors with the hall behind (P7-256, P7-272) |
| 122 | kit_fridge_old | ramen_kitchen | 3 | 2 | 5 (heavy) | 6406 | 10 (8) | 10 | 11.4 | ramen_kitchen; 7 missions | fridges | P7-289 re-score: passes |
| 123 | se_lockers | set | 3 | 2 | 5 (heavy) | 5626 | 15 (7) | 15 | 43.99 | sento; 2 missions | - | P7-289 re-score: passes: wood lockers with number plates |
| 124 | ba_ac_floor | back_alley | 4 | 4 | 5 (heavy) | 1718 | 9 (8) | 9 | 22.06 | back_alley; 10 missions | ac_units | good fan grille and panel |
| 125 | cigarette_butt | library | 4 | 5 | 5 | 128 | 1 (0) | 1 | 0 | back_alley, connectors, gadoshita, harbor, inari_shrine, koban, kurosawa_hq, pachinko, rooftops, sento, shotengai, storm_drains; 39 missions | small | P7-289 re-score: passes |
| 126 | se_wash_island | set | 3 | 2 | 4 | 4355 | 7 (6) | 6 | 21.32 | sento; 2 missions | - | P7-289 re-score: passes: mosaic, taps and mirrors; the stools are stool_bath |
| 127 | kj_lab_bench | set | 3 | 2 | 4 | 4086 | 14 (7) | 11 | 32.64 | kujo_facility; 2 missions | - | P7-289 re-score: passes: clean lab cabinets and glassware |
| 128 | se_bath | set | 3 | 2 | 4 | 3110 | 8 (5) | 7 | 11.32 | sento; 2 missions | - | P7-289 re-score: passes: mosaic tub wall, steam |
| 129 | kj_cage_rack | set | 3 | 2 | 4 | 2008 | 8 (4) | 8 | 13.35 | kujo_facility; 2 missions | - | P7-289 re-score: passes: mesh cages read |
| 130 | raft_bottle_bundle | library | 3 | 2 | 4 | 1344 | 2 (0) | 2 | 10.66 | debug only; 0 missions | rafts | P7-289 re-score: passes: bottles under a board |
| 131 | kit_door_mat_wear | ramen_kitchen | 3 | 2 | 4 | 1160 | 3 (0) | 3 | 10.74 | ramen_kitchen; 7 missions | - | P7-289 re-score: passes |
| 132 | rt_mast | set | 3 | 2 | 4 | 1122 | 4 (3) | 4 | 1.99 | rooftops; 6 missions | - | P7-289 re-score: passes: lattice mast |
| 133 | cable_run | library | 3 | 2 | 4 | 1032 | 3 (0) | 3 | 0 | koban; 2 missions | - | P7-289 re-score: passes: thin cable |
| 134 | spoon_launcher | library | 3 | 2 | 4 | 808 | 2 (0) | 2 | 10.66 | debug only; 0 missions | - | P7-289 re-score: passes |
| 135 | thimble | library | 3 | 2 | 4 | 664 | 1 (0) | 1 | 0 | den; 15 missions | small | P7-289 re-score: passes |
| 136 | kit_chashu_tray | ramen_kitchen | 3 | 2 | 4 | 620 | 2 (0) | 2 | 10.66 | ramen_kitchen; 7 missions | - | P7-289 re-score: passes |
| 137 | kit_scallion | ramen_kitchen | 3 | 2 | 4 | 360 | 1 (0) | 1 | 0 | ramen_kitchen; 7 missions | - | P7-289 re-score: passes |
| 138 | pipe_straight | library | 3 | 2 | 4 | 320 | 2 (2) | 2 | 21.32 | storm_drains; 7 missions | - | P7-289 re-score: passes: rust and flanges |
| 139 | leaf_dry | library | 3 | 2 | 4 | 280 | 2 (0) | 2 | 10.66 | inari_shrine, rooftops; 7 missions | small | P7-289 re-score: passes |
| 140 | glue_trap | library | 3 | 2 | 4 | 260 | 4 (0) | 4 | 10.66 | ramen_kitchen; 7 missions | - | P7-289 re-score: passes |
| 141 | shelf_metal | library | 3 | 2 | 4 | 252 | 1 (1) | 1 | 10.66 | ramen_kitchen; 7 missions | - | P7-289 re-score: passes: posts and shelves read |
| 142 | yakitori_skewer | library | 3 | 2 | 4 | 52 | 1 (0) | 1 | 10.66 | gadoshita, storm_drains; 11 missions | small | P7-289 re-score: passes |
| 143 | pk_prize_counter | set | 4 | 3 | 4 (heavy) | 32050 | 17 (11) | 15 | 34.15 | pachinko; 2 missions | - | P7-289 re-score: passes (P7-289): glass cases of 3D prizes, prize wall, plush case, counter top kit |
| 144 | ba_bin_galv | back_alley | 4 | 4 | 4 | 1836 | 2 (2) | 2 | 11.32 | back_alley; 10 missions | - | P7-289 re-score: passes: ribs, lid |
| 145 | ba_ac_wall_w | back_alley | 4 | 4 | 4 | 1694 | 8 (7) | 8 | 11.4 | back_alley; 10 missions | ac_units | good |
| 146 | ba_ac_wall_e | back_alley | 4 | 4 | 4 | 1694 | 8 (7) | 8 | 11.4 | back_alley; 10 missions | ac_units | good |
| 147 | bicycle | library | 4 | 4 | 4 | 1496 | 5 (5) | 5 | 0 | back_alley, rooftops, shotengai; 24 missions | - | P7-289 re-score: passes: basket, lamp, spokes |
| 148 | den_lantern | den | 4 | 4 | 4 | 752 | 3 (0) | 3 | 10.66 | den; 15 missions | - | P7-289 re-score: passes: ribs and caps |
| 149 | rubber_band | library | 4 | 4 | 4 | 360 | 1 (0) | 1 | 0 | back_alley, connectors, den, gadoshita, harbor, koban, kujo_facility, kurosawa_hq, pachinko, ramen_kitchen, sento, shotengai; 38 missions | small | P7-289 re-score: passes |
| 150 | crate_wood | library | 4 | 4 | 4 | 252 | 1 (1) | 1 | 10.66 | back_alley, gadoshita, harbor, sento, storm_drains; 24 missions | crates | good slats and wood grain |
| 151 | can_crushed | library | 4 | 4 | 4 | 224 | 2 (0) | 2 | 0.33 | back_alley, connectors, gadoshita, koban, rooftops, shotengai, storm_drains; 33 missions | labels | P7-289 re-score: passes: printed wrap (P7-241) |
| 152 | ba_vent_louvre | back_alley | 4 | 4 | 4 | 216 | 4 (0) | 4 | 21.98 | back_alley; 10 missions | - | P7-289 re-score: passes |
| 153 | ba_ac_stack | set | 4 | 4 | 4 | ? | ? (?) | ? | ? | back_alley; 10 missions | ac_units | good |
| 154 | kit_bowl_stack | ramen_kitchen | 4 | 3 | 3 | 2000 | 1 (0) | 1 | 0 | ramen_kitchen; 7 missions | - | P7-289 re-score: passes |
| 155 | rt_hut | set | 4 | 3 | 3 | 1417 | 20 (8) | 16 | 15.31 | rooftops; 6 missions | - | P7-289 re-score: passes: concrete hut, door, stool, clutter |
| 156 | den_nest | den | 4 | 3 | 3 | 1016 | 1 (0) | 1 | 0.66 | back_alley, den; 22 missions | - | good |
| 157 | stool_round | library | 4 | 3 | 3 | 712 | 2 (2) | 2 | 10.66 | gadoshita, pachinko, ramen_kitchen, rooftops, storm_drains; 25 missions | - | P7-289 re-score: passes: red seat, ring, legs |
| 158 | drum_steel | library | 4 | 3 | 3 | 560 | 2 (2) | 2 | 21.32 | back_alley, harbor, kurosawa_hq, rooftops, storm_drains; 26 missions | - | ribs and rust read |
| 159 | ba_gas_meters | back_alley | 4 | 3 | 3 | 474 | 6 (0) | 6 | 11.4 | back_alley; 10 missions | - | P7-289 re-score: passes |
| 160 | candle_stub | library | 4 | 3 | 3 | 410 | 3 (0) | 3 | 0 | den, inari_shrine; 16 missions | small | P7-289 re-score: passes: flame and wax |
| 161 | ba_meter_box | back_alley | 4 | 3 | 3 | 228 | 4 (4) | 4 | 11.32 | back_alley; 10 missions | - | P7-289 re-score: passes |
| 162 | pipe_elbow | library | 3 | 1 | 2 | 508 | 2 (2) | 2 | 21.32 | debug only; 0 missions | pipes | P7-289 re-score: passes: same kit |
| 163 | pipe_wall | library | 3 | 1 | 2 | 420 | 2 (2) | 2 | 21.32 | debug only; 0 missions | pipes | P7-289 re-score: passes: same kit |
| 164 | snap_trap | library | 3 | 1 | 2 | 256 | 3 (0) | 3 | 10.66 | debug only; 0 missions | - | P7-289 re-score: passes |
| 165 | led_beads | library | 4 | 2 | 2 | 896 | 3 (0) | 3 | 0 | den; 15 missions | small | P7-289 re-score: passes |
| 166 | cage_trap | library | 4 | 2 | 2 | 756 | 2 (2) | 2 | 10.66 | ramen_kitchen; 7 missions | - | P7-289 re-score: passes: wire cage |
| 167 | cigarette_box | library | 4 | 2 | 2 | 144 | 3 (2) | 3 | 0.33 | gadoshita, pachinko; 6 missions | labels | P7-289 re-score: passes: printed pack (P7-241) |
| 168 | sh_gate_torii | set | 4 | 2 | 2 | ? | ? (?) | ? | ? | inari_shrine; 2 missions | - | good |
| 169 | sh_main_hall | set | 4 | 2 | 2 | ? | ? (?) | ? | ? | inari_shrine; 2 missions | - | good |
| 170 | ku_sign_kuro | set | 4 | 2 | 2 | ? | ? (?) | ? | ? | kurosawa_hq; 3 missions | - | good |
| 171 | sushi_mat | library | 4 | 1 | 1 | 324 | 2 (0) | 2 | 10.66 | debug only; 0 missions | small | P7-289 re-score: passes |
| 172 | sg_koban_booth_day | set | 0 | 0 | 0 | 4371 | 28 (12) | 24 | 39.07 | shotengai; 14 missions | - | not scored |
| 173 | sg_koban_board | shotengai | 0 | 0 | 0 | 660 | 5 (0) | 5 | 10.66 | shotengai; 14 missions | - | not scored |
| 174 | sg_junction_box | shotengai | 0 | 0 | 0 | 12 | 1 (0) | 1 | 0.66 | shotengai; 14 missions | - | not scored |

## Fix tasks from the P7-289 re-score (for the orchestrator to add)

Three to five failing props each. Rules as in "Fix plans" above: detail on the region's existing surfaces first, rebake the region, colliders and routes unchanged.

```
node harness/bin/task.mjs add --phase P7 --priority 2 --kind polish --agent builder --title "Koban office furniture: filing cabinets, Mori's desk, lockers" --desc "P7-289 re-score fails: kb_files_a (blotchy green slabs, drawer lines only), kb_mori_desk (a blank mottled slab at rat eye), kb_lockers (flat grey doors, no vents or handles). Give the cabinets bevelled drawer fronts with pulls and label cards, the desk a modesty panel, drawers, handles and a top edge, the lockers vents, handles and name cards; replace the blotchy map with a plain painted steel (tex_steel_brushed or paint). Koban is 231 of 250 draws: no new surface." --accept "propaudit.mjs --ids kb_files_a,kb_mori_desk,kb_lockers before and after sheets read by eye: each would look fine in a posted screenshot|koban_medium_dpr2 draws not up, koban rebaked|M35 replay ok|quick passes"
node harness/bin/task.mjs add --phase P7 --priority 2 --kind polish --agent builder --title "Sento boiler and bandai, shrine kento lantern" --desc "P7-289 re-score fails: se_boiler (a plank box with a black dotted panel), se_bandai (a plain plank box), sh_kento (a flat red glowing square on a post). Boiler: a riveted steel drum or firebox with a door, gauges, pipes and a stack; bandai: a raised attendant's booth with a counter, a ledge, a curtain and clutter (a tray, a bell, tickets); kento: a stone or wood lantern with a paper window frame, its glow dimmer and inside a box." --accept "propaudit.mjs --ids se_boiler,se_bandai,sh_kento sheets read by eye|sento and inari_shrine medium_dpr2 ok, both rebaked|sento and shrine routes ok|quick passes"
node harness/bin/task.mjs add --phase P7 --priority 2 --kind polish --agent builder --title "Crate stacks, the drain watch post and the Kurosawa tank" --desc "P7-289 re-score fails: ba_crates and ba_crates_vent (solid blocks with painted holes: reuse the moulded beerCrate from library/containers.ts), sd_watch_post (a floating dark board over a red slat box), ku_tank (a flat saturated red cylinder: seams, hoops, rivets, rust streaks, a less saturated red)." --accept "propaudit.mjs --ids ba_crates,ba_crates_vent,sd_watch_post,ku_tank sheets read by eye|back_alley, storm_drains and kurosawa_hq medium_dpr2 ok, rebaked|back alley routes and M31 ok|quick passes"
node harness/bin/task.mjs add --phase P7 --priority 2 --kind polish --agent builder --title "Arcade ramen front and awning, the yakitori stall" --desc "P7-289 re-score fails: sg_ramen_front (the door a pale blank plane, the walls flat dark brick at rat eye), sg_awning_ramen (a black slab: cloth with a valance and a print), gd_yakitori_stall (a dark red slab at rat eye: a grill counter with a hood, skewers, a menu board, a lantern). The arcade's west half has no draw or texture headroom: +0 draws there." --accept "propaudit.mjs --ids sg_ramen_front,sg_awning_ramen,gd_yakitori_stall sheets read by eye|shotengai_west_medium_dpr2 at or under 250 draws and 256 MB, gadoshita medium_dpr2 ok, both rebaked|M04 and the gadoshita routes ok|quick passes"
node harness/bin/task.mjs add --phase P7 --priority 2 --kind polish --agent builder --title "Small containers: cardboard box, styro crate, bucket, ball cup, lighter" --desc "P7-289 re-score fails (library props in many missions): cardboard_box (the cardboard map reads as brick weave, paper thin flaps, one floats), styro_crate (reads as rusty concrete: white foam with soft edges), bucket (no rim lip, ribs or handle lugs), ball_cup (plain cup: rim, a grip, balls inside), lighter (a white brick: a wheel, a hood, a printed body on the label atlas)." --accept "propaudit.mjs --ids cardboard_box,styro_crate,bucket,ball_cup,lighter sheets read by eye|no new surface per region batch except label|every region that places them rebaked where its bake hash changed|quick passes"
node harness/bin/task.mjs add --phase P7 --priority 2 --kind polish --agent builder --title "Den: shrine top, stove, wardrobe clothes, hatch" --desc "P7-289 re-score fails in the hub (15 missions): den_shrine and den_shrine_set (the shrine on the dais is small and dark: larger, lit by its candles, offerings on a cloth), den_stove (a black box and a pipe: a burner, a kettle, a glow), den_wardrobe (clothes are flat cards: hanging cloth with folds and hangers), den_hatch (a flat red slab: a framed hatch with hinges and a ring)." --accept "propaudit.mjs --ids den_shrine,den_shrine_set,den_stove,den_wardrobe,den_hatch sheets read by eye|den_medium_dpr2 ok, den rebaked day and night|M01 and the hub views ok|quick passes"
node harness/bin/task.mjs add --phase P7 --priority 3 --kind polish --agent builder --title "Open umbrella, raft floats, kitchen counter doors" --desc "P7-289 re-score fails: umbrella_open (a flat dark bowl: ribs, panels, a tip), raft_crate_lid and raft_foam_block (a plain blue slab; a concrete looking block: moulded lid with ribs, white foam), kit_counter_a (grey door slabs with a hot spot: handles, a kick plate, a steel top edge, roughness up)." --accept "propaudit.mjs --ids umbrella_open,raft_crate_lid,raft_foam_block,kit_counter_a sheets read by eye|storm_drains and ramen_kitchen medium_dpr2 ok, rebaked|flow_lab and M02 ok|quick passes"
```
