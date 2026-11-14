# Surface quality sweep (P7-253)

Anmol, 2026-11-13: "please check something like this in other places too, i dont want such low quality but also keep in mind, not make system or browser heavy with this as people need to play this game".

This sweep is about surfaces: walls, floors, ceilings, trims, decals, signs and the den cutscene shots. Props are P7-234, backdrops P7-252 and P7-261.

## How it was measured

Tool: `node harness/bin/surfacecheck.mjs` (debug hook `region('surfaceQuality')`, `src/debug/surfaceQuality.ts`, maths in `src/debug/surfaceMetrics.ts`).

- Views: every look proof pose (`harness/look_proof/poses.json`, 29 views, 87 poses) and every hue_all spawn view (harbor, Kurosawa, the connectors, the variants no pose shows), each at the game camera and at the rat's eye (11 cm in front of the head, 3 cm up). 198 shots on Medium.
- Per shot, 64 x 36 rays from the camera. For each first hit:
  - **texels per screen pixel** (`tpp`) along the surface's least detailed direction, judged at a 1080 px buffer (Medium on a Retina Mac: 720 css px x 1.5). Under 0.5 is **blurry** (a texel covers 2 or more pixels), 0.5 to 1 is **soft**.
  - **stretched**: texel aspect over 3:1.
  - **pixelated**: nearest sampling while magnified.
  - **shimmer**: minified (over 1.5 texels a pixel) with no mipmaps.
  - **smeared**: seen at over 72 degrees off the normal with anisotropy under 8.
  - **flat**: no map and no vertex colour (lamps and screens excluded).
  - **faceted**: vertex normals spread over 25 degrees on a triangle over 28 px wide.
  - **blurry decal**: a decal under 0.5 tpp.
- A finding's score is its screen share times a weight (blurry and pixelated 3, blurry decal 2.5, flat and stretched 2, shimmer and faceted 1.5, smeared 1, soft 0.5), summed over the shots that show it.

Raw data: `harness/reports/quality_sweep/before.json` and `after.json`, with shots beside them.

## What it found

1. **Every texture is already a delivered file** (113 textures, 106 decals; 1024 px for surfaces). Nothing is a 128 px placeholder.
2. **No sampling bugs.** No nearest filtering on a surface. No surface texture without mipmaps where it is minified (0.1% of the frame: the vending display, which the audit kept without mips on purpose). Stretched UVs: 0.2% of the frame.
3. **Grazing smear was everywhere.** Every surface texture used anisotropy 4. Floors and walls seen at a grazing angle smeared: 19.5% of the average frame, 25 to 34% in the arcade, rooftops, harbor and Kurosawa.
4. **Floors are blurry close up.** A 1024 px texture over 1 to 1.5 m gives 700 to 1000 texels a metre. That is crisp 1.5 m from the camera. But on the floor round the rat, and everywhere at the rat's eye, one texel covers 2 to 5 pixels: 24% of the average frame was blurry, 42 to 62% of the rat's eye shots.
5. **Some walls and floors are flat colour**: no texture at all (11.7% of the average frame). Some of it is water by design (the drains, the alley flood). The real ones are listed in the ranking.
6. **Few low segment curves.** The torii paint on the shrine gate reads faceted from close up (25% of the shrine's game shots). Nothing else is over 5%.

## Ranked findings

Score = severity x share of the frame, summed over the 198 shots. "Before" is the score before this task; "after" is after the fixes below.

| # | finding | where (shots) | before | after | status |
|---|---|---|---|---|---|
| 1 | blurry: arcade floor tiles `tex_tile_arcade_wet`, tpp 0.43 | shotengai, 23 shots | 17.4 | 6.7 | fixed (grain detail, anisotropy); still soft at the rat's eye |
| 2 | blurry: concrete `tex_concrete_wet` (den floor, connector walls), tpp 0.47 | den, connectors, 26 shots | 18.8 | 0 | fixed (own map detail) |
| 3 | flat: arena water | storm drains boss arena, 10 shots | 11.9 | 11.9 | by design: a dark water sheet (its look comes from reflections and wakes, not a texture) |
| 4 | blurry: asphalt `tex_asphalt_wet`, tpp 0.35 | gadoshita, arcade street, 12 shots | 9.9 | 0 | fixed |
| 5 | blurry: roof tar `tex_roof_tar_gravel`, tpp 0.48 | rooftops, 10 shots | 7.2 | 0 | fixed |
| 6 | blurry: pipes `tex_metal_rust`, tpp 0.28 | connectors, arcade drain, 12 shots | 8.2 | 3.5 | improved (grain detail) |
| 7 | blurry: facility floor `tex_concrete_facility_floor`, tpp 0.51 | Kujo, 12 shots | 6.7 | 0 | fixed |
| 8 | blurry: oily concrete `tex_concrete_oily`, tpp 0.42 | rooftops, 8 shots | 6.6 | 0 | fixed |
| 9 | blurry: kitchen enamel (procedural `painted_metal`), tpp 0.55 | kitchen, alley, pachinko, 7 shots | 6.4 | 6.4 | follow-up A (low contrast, reads soft only at the rat's eye) |
| 10 | blurry: sewer brick `tex_sewer_brick_wet` | den, drains, connectors, 13 shots | 13.2 | 6.9 | improved (grain detail) |
| 11 | flat: den dark static `#23201c` | den, 12 shots | 5.2 | 5.0 | fixed in P7-265 (the flood band takes the den's wet concrete map, softened, patching its alpha) |
| 12 | blurry: canvas signs, the rooftop beer billboard (ppm 180), tpp 0.18 to 0.32 | rooftops catwalk, kitchen, 12 shots | 5.1 | 5.1 | follow-up C (rooftops has no texture headroom) |
| 13 | blurry: shrine paving `tex_stone_shrine`, tpp 0.28 | shrine, 5 shots | 4.8 | 1.3 | improved (grain detail) |
| 14 | blurry: Kurosawa roof `tex_roof_concrete_storm`, tpp 0.34 | Kurosawa, 4 shots | 4.4 | 0.6 | fixed |
| 15 | flat: Kujo machine panels and cage fronts (`kujo_static_props_6`, `kujo_cage_fronts`, ceiling) | Kujo, 10 shots | 7.5 | 7.5 | follow-up D |
| 16 | blurry: billboard catwalk grating | rooftops, 4 shots | 3.1 | 3.1 | follow-up C |
| 17 | blurry: cardboard | alley, drains, 4 shots | 3.0 | 2.1 | improved |
| 18 | blurry: loading dock concrete | harbor, 4 shots | 3.0 | 0 | fixed |
| 19 | blurry: carpet `tex_carpet_pachinko`, tpp 0.48 | pachinko, 4 shots | 2.7 | 1.3 | improved |
| 20 | blurry: old wood `tex_wood_old` (props, coping) | den, kitchen, rooftops, 13 shots | 4.8 | 4.8 | follow-up A (boards: no grain on a board pattern) |
| 21 | flat: pachinko back office walls `#a49a88` | pachinko desk, 2 shots | 1.9 | 1.9 | fixed in P7-265 (wet concrete map softened under the cream; office floor and lino take the shared grain) |
| 22 | flat: koban carpet and Mori's desk drawers | koban, 2 shots | 2.2 | 2.2 | fixed in P7-265 (the shared grain as their map, `grainMap`) |
| 23 | blurry decal: Kujo hazard arrow, tpp 0.20 | Kujo cage room eye, 2 shots | 1.8 | 1.8 | follow-up E (rat's eye only) |
| 24 | faceted: shrine torii paint | shrine, 4 shots | 1.6 | 1.6 | follow-up E |
| all | smeared at grazing angles (every textured floor and wall) | 198 shots | 19.5% of the frame | 0% | fixed (anisotropy 8 on Medium, 16 on High) |

## Before and after, by region

Mean share of the frame, percent, before to after. Flat and faceted did not change (no fix touched them).

Game camera:

| region | shots | blurry | soft | smeared | flat | faceted |
|---|---|---|---|---|---|---|
| den | 7 | 3 to 0 | 20 to 3 | 12 to 0 | 15 | 0 |
| ramen_kitchen | 4 | 6 to 4 | 24 to 7 | 19 to 0 | 0 | 0 |
| shotengai | 13 | 8 to 0 | 17 to 4 | 25 to 0 | 6 | 2 |
| back_alley | 6 | 28 to 24 | 30 to 9 | 13 to 0 | 4 | 1 |
| connectors | 6 | 52 to 12 | 17 to 18 | 12 to 0 | 0 | 4 |
| pachinko | 3 | 19 to 17 | 18 to 12 | 22 to 0 | 23 | 1 |
| gadoshita | 6 | 11 to 1 | 7 to 1 | 25 to 0 | 0 | 1 |
| rooftops | 12 | 11 to 6 | 16 to 6 | 28 to 0 | 5 | 4 |
| inari_shrine | 4 | 8 to 0 | 17 to 1 | 17 to 0 | 2 | 25 |
| sento | 3 | 2 to 2 | 12 to 12 | 17 to 0 | 13 | 0 |
| storm_drains | 15 | 3 to 2 | 10 to 3 | 15 to 0 | 29 | 1 |
| koban | 6 | 3 to 2 | 21 to 13 | 14 to 0 | 15 | 1 |
| kujo_facility | 12 | 5 to 2 | 14 to 6 | 19 to 0 | 20 | 1 |
| harbor | 2 | 6 to 0 | 17 to 0 | 31 to 0 | 17 | 2 |
| kurosawa_hq | 2 | 17 to 0 | 20 to 8 | 34 to 0 | 14 | 2 |

Rat's eye:

| region | shots | blurry | soft | smeared | flat | faceted |
|---|---|---|---|---|---|---|
| den | 7 | 54 to 7 | 4 to 34 | 14 to 0 | 27 | 2 |
| ramen_kitchen | 4 | 29 to 12 | 13 to 21 | 21 to 0 | 0 | 1 |
| shotengai | 13 | 42 to 20 | 8 to 19 | 24 to 0 | 3 | 3 |
| back_alley | 6 | 32 to 2 | 3 to 16 | 18 to 0 | 13 | 2 |
| connectors | 6 | 62 to 26 | 17 to 23 | 9 to 0 | 0 | 2 |
| pachinko | 3 | 50 to 30 | 10 to 19 | 23 to 0 | 16 | 2 |
| gadoshita | 6 | 45 to 0 | 10 to 29 | 30 to 0 | 0 | 2 |
| rooftops | 12 | 44 to 15 | 12 to 24 | 27 to 0 | 2 | 2 |
| inari_shrine | 4 | 48 to 13 | 3 to 16 | 17 to 0 | 3 | 19 |
| sento | 3 | 21 to 21 | 5 to 5 | 17 to 0 | 3 | 0 |
| storm_drains | 11 | 23 to 16 | 11 to 12 | 15 to 0 | 25 | 1 |
| koban | 6 | 19 to 9 | 20 to 18 | 12 to 0 | 32 | 1 |
| kujo_facility | 12 | 30 to 12 | 3 to 12 | 17 to 0 | 20 | 0 |
| harbor | 2 | 45 to 0 | 13 to 31 | 27 to 0 | 0 | 5 |
| kurosawa_hq | 2 | 56 to 11 | 14 to 39 | 32 to 0 | 0 | 2 |

All 198 shots: blurry 24.3% to 8.8%, smeared 19.5% to 0%, soft 12.9% to 12.9% (blurry surfaces moved up into soft).

Read these numbers honestly: near detail does not add resolution to the base map. It adds finer texels of grain on top of it, so the eye reads a crisp surface instead of a smear. The tool counts the detail's texels inside its fade distance. "Smeared" is defined as anisotropy under 8, so it drops to 0 by definition. The visible change is in the sheets.

Sheets (before left, after right): `harness/reports/shots/p7_253_sheet_a.png` (den floor at the rat's eye, gadoshita asphalt, rooftops), `p7_253_sheet_b.png` (Kujo floor, facility to harbor culvert, shrine gate), `p7_253_sheet_c_crops.png` and `p7_253_sheet_d_grain.png` (full size crops of the floors; the grain on the arcade tiles and the pachinko carpet), `p7_253_sheet_cutscenes.png` (den outro shots).

## The fixes (all cheap, no texture memory)

1. **Anisotropic filtering per preset** (`src/render/textureQuality.ts`): Low 4 (as before), Medium 8, High 16, clamped to the GPU's maximum (16 on Apple M class). It is a sampler setting, so it costs no memory. Every texture maker reads it (the registry, signage, label atlas, overlays and the region canvases). A preset change refreshes the registry's live textures.
2. **Near detail on floors and walls** (`src/render/detailTex.ts`). The surface samples a second, finer layer and multiplies the base colour by its brightness over the mean, faded out between 1.2 and 3.4 m from the camera:
   - stochastic textures (concrete, asphalt, tar gravel, silt, gravel) sample their own map again at 4.7 x;
   - patterned ones (arcade tiles, brick, slabs, carpet, rust plates, cardboard) sample one shared 256 px grain at 4.7 x their texel density (85 KB for the whole game);
   - smooth floors (kitchen tiles, koban vinyl, konbini linoleum) take half strength; glazed clinical tile takes none (it read as marble).

   The mean is 1, so the frame's colour does not move (preset_grade ok). Medium and High only: Low keeps its exact old programs. It is flagged per texture in `src/data/materials.json` (`detail`).
3. `?texq=old` builds every preset as before, for A/B checks.

Why not bigger textures: a 2048 px colour map costs about 22 MB with mips. The arcade and the rooftops have under 10 MB of texture headroom at Medium DPR 2.

## Cost (Medium, DPR 2, same build, `?texq=old` vs new)

Draws and triangles are unchanged. Texture memory is +0.1 MB (the grain). Every region holds 60 fps.

The first ten rows ran back to back in both runs, and their GPU cost matches within 0.1 ms. The later rows of the old run ran under heavier machine load, so their old GPU cost reads high: that difference is noise, not a saving.

| scenario | gpu cost ms (old to new) | fps (old to new) | rAF p95 ms (old to new) | draws | triangles | textures MB (old to new) |
|---|---|---|---|---|---|---|
| den | 3.78 to 3.78 | 60 to 60 | 18.5 to 18.3 | 156 | 375k | 206.3 to 206.4 |
| ramen_kitchen | 3.48 to 3.50 | 60 to 60 | 18.4 to 17.8 | 116 | 220k | 217.8 to 217.9 |
| shotengai_west | 4.37 to 4.35 | 60 to 60 | 18.3 to 18.2 | 231 | 375k | 225.1 to 225.2 |
| shotengai_east | 4.04 to 4.08 | 60 to 60 | 18.3 to 18.4 | 166 | 310k | 225.1 to 225.2 |
| back_alley | 3.53 to 3.52 | 60 to 60 | 18.3 to 18.2 | 152 | 216k | 185.9 to 186.0 |
| storm_drains | 6.28 to 6.18 | 60 to 60 | 18.5 to 17.8 | 119 | 173k | 226.5 to 226.5 |
| storm_drains_reach | 6.21 to 6.15 | 60 to 60 | 18.5 to 18.3 | 197 | 419k | 226.5 to 226.6 |
| pachinko | 3.98 to 3.92 | 60 to 60 | 16.8 to 18.4 | 129 | 336k | 172.5 to 172.6 |
| gadoshita | 3.83 to 3.72 | 60 to 60 | 18.3 to 18.2 | 147 | 308k | 199.4 to 199.5 |
| rooftops | 2.92 to 2.81 | 60 to 60 | 17.3 to 18.1 | 199 | 328k | 198.0 to 198.1 |
| rooftops_east | 4.38 to 3.11 | 60 to 60 | 17.3 to 18.5 | 166 | 333k | 198.0 to 198.1 |
| inari_shrine | 4.47 to 3.32 | 60 to 60 | 18.5 to 18.0 | 137 | 523k | 187.0 to 187.1 |
| sento | 5.62 to 4.20 | 60 to 60 | 17.3 to 18.2 | 121 | 369k | 193.2 to 193.3 |
| koban | 5.50 to 4.64 | 60 to 60 | 16.9 to 18.3 | 231 | 415k | 198.9 to 199.0 |
| kujo_facility | 6.73 to 5.17 | 60 to 60 | 17.9 to 18.1 | 193 | 469k | 198.8 to 198.8 |
| harbor | 5.70 to 4.24 | 60 to 60 | 18.1 to 16.8 | 172 | 420k | 226.9 to 227.0 |
| kurosawa | 4.37 to 3.14 | 60 to 60 | 16.8 to 17.9 | 110 | 160k | 174.2 to 174.3 |

Budgets (TECH.md): 250 draws, 600k triangles, 256 MB. Every region is inside them.

**Low** is unchanged by construction: the same anisotropy (4) and no detail patch, so the same programs and the same samplers as before. Measured on Low at DPR 2 (`lookproof.mjs --perf p7253 --presets low`, machine load about 5): den 60 fps, 137 draws, 375k triangles, 148 MB, gpu cost 1.27 ms; shotengai_west 60 fps, 212 draws, 375k triangles, 167 MB, gpu cost 1.47 ms. Both within budget.

## Den cutscene shots (note from P7-254)

Script `harness/verify/scripts/p7_253_cuts.js` shot every den cutscene shot (M01_outro, M02_outro, M07_home, M24_broth, CH1_end; 22 shots). `huecheck.mjs --glob p7253cut` measured all of them inside the base look rule:

- cast at most 0.034 (limit 0.04);
- warm share at most 31% (limit 40%);
- white clip under 0.4% of the frame.

The warmest are M02_outro s1 and s2 (cast 0.03, warm 28 to 31%, the stove pool). The washed look there comes from white fur (Ginko, Obaa Miso) under the shot's key light and the stove pool, not from the grade. Two trials (a per shot grade gain, then exposure 1.1 to 0.95) changed the frames by almost nothing, so both were reverted. Follow-up F softens the key on those shots if a later look pass wants it.

Note: the CH1_end stills from this script show the den without its cast (that cutscene needs its mission state). They were judged, but they are not the real CH1_end frames.

## Follow-up tasks

```
node harness/bin/task.mjs add --phase P7 --priority 3 --kind polish --agent builder --title "Close-up detail for wood boards and procedural enamel" --desc "P7-253 quality sweep (docs/quality_sweep.md rows 9 and 20): tex_wood_old and the procedural painted_metal (prop_enamel) read soft at the rat's eye (tpp 0.3 to 0.55). Wood needs a directional fine grain (stretched along the boards) in detailTex.ts; painted_metal can go to 512 px or take the shared grain at low strength. No new texture over 1 MB." --accept "surfacecheck.mjs --views den_m01,kitchen,rooftops_rain before and after: wood and enamel blurry share down|sheets read by eye|preset_grade and medium_dpr2 for den, ramen_kitchen, rooftops ok|quick passes"
node harness/bin/task.mjs add --phase P7 --priority 2 --kind polish --agent builder --title "Texture the flat walls and floors: pachinko back office, koban carpet, den dark static" --desc "P7-253 quality sweep rows 11, 21, 22: pachinko back office walls (#a49a88, pachinko_static), koban carpet (#2c3036) and Mori's desk drawers, and the den's dark #23201c static surfaces are flat colour with no texture. Give them an existing texture that the region already loads (plaster or concrete with a tint, a carpet weave through the shared grain) and tiled UVs. Pachinko has texture headroom (173 MB). Koban: no new 1024 texture. Rebake each region after the change." --accept "surfacecheck.mjs flat share of pachinko_desk, koban_mori_desk, den_m01 down|sheets read by eye|pachinko, koban, den medium_dpr2 within budget, rebaked, bakeFiles test fresh|quick passes"
node harness/bin/task.mjs add --phase P7 --priority 3 --kind polish --agent builder --title "Rooftop billboard and catwalk grating close up" --desc "P7-253 quality sweep rows 12 and 16: the rooftop beer billboard canvas (ppm 180) reads at 0.18 texels a pixel from the catwalk; the catwalk grating at 0.42. Rooftops has no texture headroom: first free memory (P7-177 notes) or draw the poster text at higher ppm in a smaller atlas region only where the catwalk sees it." --accept "surfacecheck.mjs --views rooftops_dusk,rooftops_fog: catwalk shots blurry share down|rooftops_medium_dpr2 under 256 MB|sheet read by eye|quick passes"
node harness/bin/task.mjs add --phase P7 --priority 3 --kind polish --agent builder --title "Kujo flat panels and cage fronts" --desc "P7-253 quality sweep row 15: kujo_static_props_6 (machine panels #7c868c), kujo_cage_fronts (#c4ccd2) and the ceiling (#8c949a) are flat colour across 10 shots (20% of the Kujo frames). Reuse tex_steel_locker_grey or tex_wall_panel_cold_blue (both in the facility already) with tiled UVs, or add brushed or painted detail with the shared grain." --accept "surfacecheck.mjs --views kujo_facility,kujo_facility_b flat share down|sheets read by eye|kujo_facility_medium_dpr2 ok, rebaked|M43 replay ok|quick passes"
node harness/bin/task.mjs add --phase P7 --priority 3 --kind polish --agent builder --title "Shrine torii segments and Kujo floor arrow decal" --desc "P7-253 quality sweep rows 23 and 24: the shrine torii paint reads faceted from the game camera (vertex normals 25+ degrees apart on wide triangles: more radial segments on the near torii posts, keep the far ones); decal_hazard_arrow_floor is 0.2 texels a pixel at the rat's eye (use a 1024 px file or a sharper vector-like edge)." --accept "surfacecheck.mjs --views inari_shrine,kujo_facility: faceted and blurryDecal shares down|inari_shrine_medium_dpr2 triangles under 600k|quick passes"
node harness/bin/task.mjs add --phase P7 --priority 3 --kind polish --agent builder --title "Den outro key light on white fur" --desc "P7-253 den cutscene check: M01_outro s2 and M02_outro s1 and s2 are inside the hue limit (cast 0.03, warm 28 to 31%), but Ginko's and Obaa Miso's white fur reads flat white under the shot key and the stove pool. Lower the shot key scale or move it off axis so the fur keeps shading; exposure and a grade gain alone did not change it." --accept "p7_253_cuts.js shots before and after read by eye|huecheck.mjs --glob p7253cut all ok|outro_framing ok for M01 and M02"
```

No art requests: every surface already has a delivered file, and the fixes need no new image.

## P7-265 follow-up B (flat walls and floors)

`surfacecheck.mjs --set p265_before|p265_after --views pachinko_desk,koban_mori_desk,den_m01 --no-spawns`, flat share of the frame, before to after: pachinko_desk 51 to 0, pachinko_desk_eye 44 to 0, koban_mori_desk 43 to 0, koban_mori_desk_eye 98 to 0, den_m01_ladder 19 to 7 (the rest is `den_damp`, not in scope), den_m01_spawn_nest_eye 47 to 0; mean of the 10 shots 31 to 1. Sheet: `harness/reports/shots/p7_265_sheet.png`. Cost (Medium, DPR 2): pachinko 172.6 to 183.3 MB (the wet concrete map), koban 199.1 MB, den 206.4 MB, draws unchanged (129, 231, 156). The koban eye shot (a camera pressed to the drawer) reads 28% blurry now instead of 98% flat: the 256 px grain with its near detail.

