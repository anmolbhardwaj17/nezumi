# NEZUMI: Style Bible ("Kurohama Noir")

The art direction every builder, verifier and the art-director agent follows. If a screenshot breaks these rules, it is a bug.

## One-line look

Stylized low-poly 3D seen from 5 cm off the ground, lit like a neon noir film: deep blue-black shadows, wet surfaces that mirror cyan and magenta signs, warm sodium-orange pools of light, steam and rain. Chunky readable shapes, crisp silhouettes, painterly gritty textures. Day scenes are pale, overcast and exposed.

## Palette

| Token | Hex | Use |
|---|---|---|
| ink | #0B0E14 | Deepest shadow, UI background |
| night | #141A26 | Ambient night fill |
| wet_asphalt | #1F2533 | Ground base |
| neon_cyan | #2EE6D6 | Signs, UI accent, interactables |
| neon_magenta | #FF3D8B | Signs, danger accents |
| sodium | #FF9E3D | Streetlights, warm interiors, lanterns |
| lantern_red | #E2382B | Paper lanterns, torii, clan color |
| bone | #E8E0D0 | UI text, paper |
| moss | #5E7A4C | Rare natural accents |
| sepia_dark / sepia_light | #3B2A1E / #D9B98A | Flashback grade |
| day_sky | #B9C3CC | Overcast day |

Clan color is lantern red. Dobu-kai color is murky olive (#5B5A2E). Police color is navy (#1E2A55) with white.

## Lighting presets (per time of day)

- **night**: hemisphere light very low (night/ink), 2 to 6 practical lights per area (sodium lamps, neon signs as emissive + small point lights), exponential fog tinted navy, bloom on emissives only, ACES tone mapping, exposure slightly low. Shadows from the key light only.
- **dusk**: low sun from the side, magenta-orange sky gradient, neon just switching on.
- **dawn**: cold blue fill, one warm low sun, mist, wet everything (fish market).
- **day**: overcast sky, soft shadows, desaturated, neon off, high exposure. Feels exposed and dangerous for a rat.
- **flashback (era: past)**: sepia LUT, film grain, vignette, slight gate weave, softer bloom, under the mission's own time of day (P4-026): a day flashback (M24) has the day light with the lamps off, a night flashback (M28, the flood night) the night's lamps and candles. Both keep a soft warm fill and a pale rim on the rat (`FLASHBACK_LIGHTS`), since the sepia flattens the frame.

### Light shafts and dust motes (P2B-024)

Soft shafts where a real light would show its beam in damp air: the den grate's cyan moonlight and the hatch lamp, the kitchen window's cold street light and the fridge slot's amber fan, the arcade's sodium pendants at night and the low sun through the roof glass at dawn, the alley's door lamp, the bike's headlight while it rolls. Never a hard edge, never through a wall (a shaft stops at what it hits), dust motes glinting in them near the camera (P4-049: few, soft round specks of varied size and low brightness, drifting slowly, only where the beam's glow is, thinning with the distance from the light, and fading out right in front of a wall or the floor: never a hard white pixel on an unlit surface), and no frame brighter by more than 0.03 mean for them (a camera standing in a shaft sees them thin out). Render only: they never change the light gem.

### Puddles and wet patches (P4-049)

Water on a floor is a wet film, never a painted sheet. A puddle darkens the tile or asphalt under it (the grout and the grain still show), is glossier than the dry floor, and carries a soft, blurred reflection of the nearby lamps, signs and windows (stronger at a low, grazing look). Its rim is a thin soft line. Water decals (mop arcs, a wet sheen, wet prints: `wet` in `materials.json`) use their art only as a shape: the patch is darker glossy floor, the painted white streaks are never drawn. No water lies over an open drain or a hole.

### Living world light motion (P2B-026)

Lights move only where something real moves them. The arcade's izakaya and pachinko neon buzz with small irregular drops and now and then drop out for a moment; the third vending display's tube stutters a few times a minute; the alley TV changes colour and brightness like a picture (deep blue to pale cyan, a cut every few seconds); the kitchen's second tube stutters (two dips, never a strobe); the den candles flutter. Now and then a car passes: its headlights fall through the den grate's bars and cross the vault, or sweep into the alley mouth from the street. The distant train throws a band of pale window light along the arcade's roof glass as its rumble peaks. All of it is soft (no hard edges, nothing large blooms), never a strobe (no swing of 0.15 or more faster than 3 Hz) and never part of stealth (the light gem reads the same). With "Lightning flashes" off or reduced motion, flicker holds steady and a sweep only fades in place.

### Small creatures (P2B-028)

Moths circle the arcade's sodium pendants, the alley's door lamp and Denki's bench lamp by night and dusk: dusty wings that catch the lamp's colour close to the bulb and fall to dim silhouettes away from it, never a white glow. Cockroaches live on the kitchen tile and the alley floor (in a flood on the dry stoop and landing): glossy red brown, about 3 cm, resting along walls and under counters, scattering from the rat in a short burst and creeping back. They never climb, never block the rat and never touch stealth. With reduced motion they move slower and never burst.

### Readability floor (every night, dusk and dawn scene)

Night is moody, never unplayable. The rat, the floor around it and the next objective must always be visible. Numbers are measured by `harness/bin/lightcheck.mjs` on every verify screenshot (mean luminance of a 320x180 downscale, near-black means luminance under 0.05):

- **FAIL**: mean below 0.06, or more than 70% near-black pixels. verify.mjs fails the run. A scenario that is dark on purpose (a blackout beat) sets `darkOk: "<reason>"` in `scenarios.json`.
- **WARN**: mean below 0.09, or more than 55% near-black. Printed, not failed. Aim to fix it.
- Reference: the night rain street reads well at mean 0.12 with 48% near-black. Good night shots sit between 0.10 and 0.25.
- **Ambient floor (look level)**: `LIGHTING_PRESETS.night` hemisphere is cool blue at intensity 1.0 with a lifted ground colour, key moon 0.9, sky dome lifted so the top of the frame is deep navy, not black. Hiding shadows stay darker than lit areas but must not clip to black.
- **Follow readability lights (render level, no visible source)**: `LightingRig.fill` (warm point light 0.35 m toward the camera and 0.45 m above the rat) and `LightingRig.rim` (cool point light behind the rat). No shadows. Intensities come from the preset (`fillIntensity`, `rimIntensity`; day is 0, the flashback has its own pair, P4-026). Every region inherits them, so a new story region needs nothing extra.
- **Motivated practicals**: a region must still carry its own sources that explain the light: wall lamps (`prefabs/lamp.ts wallSconce`), signs, vending glow, lanterns. Put at least one near the start and one near each objective. The finish or goal gets a distinct colour (teal) so it reads from far away.
- Keep the light count low (non-shadow point lights only, about 8 live at once) and draw calls under 250.

## Look and life standard (P2B)

What the P2B phase built for Chapter 1 (den and hub, ramen kitchen, shotengai arcade, back alley, the den kitchen pipe) is the standard for every later region. A region gets all of it from a few lines of data; the systems are shared. Code, numbers and costs: TECH.md "Lighting standard (P2B)", "Audio standard" and "New region checklist: look and sound". Checks: VERIFY.md rubric items 18 to 21 and "Look proof workflow (`lookproof.mjs`)".

Three rules hold for all of it:

- **Render only.** Nothing here feeds the light gem, perception or noise. A look pass changes light colours and render numbers (bake, bake fills, AO, environment, fog, follow fill reach, exposure, grade), never the intensity, reach or place of a light the gem reads. Flickers on a gem light keep feeding the gem their old numbers (`setStealthIntensity`). Creatures and clutter never block a route; clutter makes only its own tiny `clutter` noise.
- **Photosensitive safe.** No brightness swing of 0.15 or more of the exposure faster than 3 Hz (two swings the same way at least 1/3 s apart; `flashStats` in `src/render/flicker.ts` checks every generator). The vending stutter sits at 2.5 Hz (dips 0.4 s apart, a guard test keeps it there). "Lightning flashes" off and reduced motion hold every flicker steady, freeze sweeps in place, slow the glare's ease, calm the creatures and turn off camera raindrops.
- **Readable.** Every look keeps the readability floor above (lightcheck 0.06 FAIL, 0.09 WARN; good night shots 0.10 to 0.25). Nothing large blooms (rubric 11), shafts and glare never wash the frame (rubric 20).

### Per preset features

**Presets add detail, never colour (P7-182, Anmol 2026-11-10).** Low, Medium and High show the same hue, saturation, contrast and exposure: the grade, the bake, the probes, the reflection cards, the light shafts and the key light's world shadows are on every preset. A preset only changes resolution, shadow map size, AO, SSR, bloom, glare, motes, particles and anti aliasing. Scenario `preset_grade` (5 views x 3 presets, mean RGB, luma and chroma within the limits of `harness/verify/preset_grade.json`), sheet `node harness/bin/presetgrade.mjs`.

| Feature | Low | Medium | High |
|---|---|---|---|
| Screen space AO (N8AO, radius 0.15 m) | off | half resolution | half resolution |
| Vertex bake (AO plus one bounce, bake fills) | on (P7-182) | on | on |
| Light probes for characters (rat, humans) | on (P7-182) | on | on |
| Packed roughness and wet patches | on | on | on |
| Wet reflections | reflection cards (P7-182) | reflection cards | half resolution SSR, cards under it at 0.6, planar hero puddles |
| Colour grade (3D LUT), vignette, flashback sepia | on (P7-182: a lean pass with the tone map, no bloom or SMAA) | on | on |
| Light shafts and dust motes | shafts, no motes (P7-182) | on, 48 motes | on, 120 motes |
| Drips and steam | 12 drip instances, 24 puffs | 32, 64 | 48, 96 |
| Camera raindrops (heavy rain, outdoors) | none | 6 | 8 |
| Glare on bright lamps and the low sun | none | soft: core and halo at 0.7, at most 2 sources | full: core, halo, streak, 3 lens ghosts, at most 3 sources |
| Flicker and light sweeps | on | on | on |
| Wind on cloth and paper | on, stepped at 30 Hz | on | on |
| Moths and cockroaches | 20 percent (at least one) | 60 percent | all |
| Reactive clutter | on | on | on |
| Ambience loops | at most 6 live, `low: false` sources off | at most 12 | at most 12 |
| Reverb | one shared short IR, no cross-fade | one IR per space, cross-fades | same as Medium |
| Occlusion | loops re-tested every 0.5 s | every 0.25 s, at most 8 rays a frame | same as Medium |
| Foley, music, ducking, limiter | on | on | on |

### A new region in a few lines of data

Every field below is on `BuiltRegion` (`src/world/region.ts`) unless named otherwise; each is optional and off when left out. The checklist in TECH.md walks through it in order.

- **AO:** on by default; `aoScale` sets its strength (Chapter 1: x1.5 to x1.6).
- **Bake:** merge the hand built statics with `mergeStaticMeshes` (they become bake targets; prop batches only occlude), add `addBakeFill` markers where a dark corner needs a motivated spill, set `userData.bakeTess` on big surfaces of a large region, then run `node harness/bin/bakelight.mjs <region> --time night` (and each other time it plays). `bakeLook` tunes the bounce and AO curve.
- **Probes:** come with the bake run (`--probes-only` after moving colliders or lights). A room the rat explores closely or a narrow space adds its grid to `PROBE_SPACING` (`src/render/probeData.ts`; default 1 m across, 0.5 m up).
- **Reflection cards:** automatic for every emissive practical; `reflectionCards` adds a bulb lit only by a light; `wetFloor` says the floor gets wet with the weather.
- **Look and grade:** `look` (`RegionLook`: environment, hemisphere ground, fog, bloom, fill, fill reach, vignette, key direction, exposure scale, with `times` and `weathers` layers), `exposureBoost`, and one `grades.json` entry per `region/time/weather` (table below).
- **Volumes:** `volumes`, a cone or box per lamp, grate or window that would show its beam in damp air.
- **Drips and steam:** `drips` (a leak, a broken pane, a gutter), `steam` (a pot, a vent, a hood).
- **Glare:** `glare`, the lamps and the low sun a rat height camera may look into.
- **Light motion:** `lightMotion`, flickers (neon, a display, a TV, a failing tube, candles) and sweeps (headlights, a train band).
- **Wind:** `wind`, the cloth and paper that sway (noren, laundry, lanterns, flyers), merged into one mesh.
- **Creatures:** `creatures`, moth swarms at lamps and cockroach floor zones.
- **Clutter:** `clutter`, the reacting share of the region's scatter (caps, coins, receipts, butts).
- **Sound:** `reverb` (the space type, also in regions.json), the region's beds, spots and one-shots in `src/data/ambience.json`, `foleySpots` for puddles and grates, `soundOccluders` for solid mass without a collider.

### Base look rule (P7-229, every night scene)

Warm colour lives on the light sources and their pools (candles, lamps, lanterns, signs, fire). The base of the frame (walls, floor, the rat, the dark between the pools) stays near neutral or slightly cool, so the lights glow against it and the rat, wood, brick and floor read as different things. One hue never floods the frame. The shared numbers are in `src/render/baseLook.ts`:
- `BASE_LOOK`: the calm fog, the near white follow fill and the pale warm rim a region spreads into its look (`...BASE_LOOK.indoor`).
- Grades: a warm shadow tint at most 0.03, saturation at most 1.1. "Warm" here is magenta and red through orange to yellow (P7-230: the shotengai's magenta shadow tint washed every wall pink red). Warm highlight tints are fine (they sit on the lights). Cool and violet shadow tints (navy, slate, teal, violet) are the palette.
- Warm fog, fill and rim colours have chroma caps (`BASE_COLOUR_LIMIT`); cool ones are free.
- The frame hue limit (`BASE_HUE_LIMIT`, measured by `harness/bin/huecheck.mjs`, gated on screen by scenario `hue_all` since P7-230): over all but the brightest 12% of the frame, the mean colour's Oklab chroma at most 0.04 (a cool cast, hue 110 to 300 degrees, at most 0.07: the night's navy and the drains' teal are the palette) and at most 40% clearly warm pixels. A view framed on a lamp's own pool may pass it by design: `harness/verify/hue_all.json` names it with the reason.
- The follow fill (the invisible light on the rat) is near white by night in every region (P7-230: the night preset's fill was peach).
- Warm materials (red carpet, brick, wood) stay their colour through their textures; their tints stay near neutral so a warm light does not double them.

### Chapter 1 grades (starting points)

Grades live in `src/data/grades.json` (P2B-010). Tints keep luminance: only their hue and amount count, and an amount caps at 0.25. Every grade keeps near black within 5 points and the mean within 0.03 of the no grade shots (`lookproof.mjs --grades`). A later region starts from the Chapter 1 grade whose mood it shares, then tunes it on its own look proof poses.

| Key | Mood | Saturation | Contrast | Shoulder | Shadow tint (amount) | Highlight tint (amount) | Start point for |
|---|---|---|---|---|---|---|---|
| `den/night/*` | warm lived in home, cold accents (P7-229: calm base, warm on the candles) | 0.90 | 1.08 | -0.12 | slate #34485e (0.08) | teal #2ee6d6 (0.20, grey 0.15) | warm, lamp lit interiors (`kurosawa_hq` tatami office) |
| `ramen_kitchen/night/*` | cold steel canyon | 1.06 | 1.05 | -0.10 | green #2f9a64 (0.10) | amber #ff9a3c (0.14) | tiled and steel interiors under tubes (`konbini`, `sento`, `kujo_facility`) |
| `shotengai/night/*` | neon noir street | 1.10 | 1.06 | 0 | magenta #c040d0 (0.11) | cyan #2ee6d6 (0.10) | lit streets and halls at night (`pachinko`, `gadoshita`, `koban`) |
| `shotengai/dawn/*` | cold dawn, warm low sun | 0.85 | 1.04 | 0 | blue #4d7fd0 (0.16) | warm #ffb565 (0.12) | dawn exteriors (`fish_market` at dawn) |
| `back_alley/night/heavy_rain` | washed out storm, one sodium lamp | 0.50 | 1.05 | 0 | slate #3a5670 (0.10) | sodium #ff9e3d (0.05) | storm and heavy rain exteriors (`harbor`, `rooftops`) |

Also in Chapter 1: `shotengai/night/heavy_rain` (saturation 0.72, navy #3a4a78 0.08, pale cyan #9fd8e0 0.05), `back_alley/night/*` (0.68, slate 0.09, sodium 0.05), `back_alley/dusk/*` (0.88, #4a5a88 0.08) and `conn_den_kitchen/night/*` (dark teal tunnel: 0.96, contrast 1.06, shoulder -0.08, teal #2a8aa8 0.11, pale cyan #9fe0ea 0.08; the start point for `storm_drains` and the `subway` tunnels). Time defaults (`times`) carry the old per time saturation: night 1.05, dusk 1.05, dawn 0.9, day 0.72. The flashback stays neutral (the sepia does that look).

## Weather

- **rain**: instanced rain streaks near camera, splash particles on surfaces, wet material variant (roughness down, darker albedo), puddles with reflection (cheap: env map + planar for hero puddles on high preset).
- **heavy_rain / storm**: more streaks, wind sway on cloth/lanterns/laundry, lightning flash (optional off in accessibility), thunder SFX.
- **fog**: dense fog, short draw distance, light shafts from lamps.

## Scale and camera

- Player rat is about 0.2 m long (use real-world meters for the world: a door is 2 m tall, a stool seat 0.45 m, a step 0.18 m).
- Camera: third-person, distance 0.6 to 1.2 m (never under 0.3 m, even in tunnels), height 0.15 to 0.35 m, slight upward look so the human world towers. FOV 62 (58 to 68; no wide-angle look, decided 2026-10-08).
- Humans are seen mostly from the knees down. Faces only in cutscenes from far below.

## Shapes and materials

- Low-poly with bevels on hero props; flat-shaded is fine for background. No smooth blobby shapes.
- Prefer texture variety over polygon count: grime, labels, wear on edges.
- **Detail density**: within 2 m of the rat, there should always be small things: bottle caps, cigarette butts, receipts, coins, stickers, rubber bands, chopstick wrappers, cables, rust streaks, water drips. This is the "small things matter" rule.
- **Japanese text** (signs, labels, posters, packaging): always rendered in code with real Japanese fonts (canvas textures), never baked into AI images. Use only correct Japanese from `src/data/signage` word lists.

## Characters

- Rats (updated 2026-10-07, Anmol: the rat felt too geometric): soft, rounded, organic forms with smooth shading, never faceted. Enough geometry for smooth curves (no visible polygon edges on the body, head, ears or tail at the play camera), smooth normals, gentle fur shading. Stylized, not realistic: low slung pear shaped body (narrow shoulders, wide hips), pointed snout, big round ears, big round very dark glossy eyes with white catchlights (cute and friendly; never red, orange or amber irises, Anmol 2026-10-09), hand-like front paws, long flat hind feet, one smooth tapered tail tube (thin tip, pinkish, fine rings, no beads) with verlet physics, visible whiskers (line geometry). Bone rig and proportions: GAME.md "Rat anatomy" (2026-10-08). Fur by vertex color + a subtle fur-noise texture. Each named rat has a silhouette feature (Tetsu: torn ear + haori, Ginko: silver + earring, Gonzo: huge + gold tooth, Kobu: tiny + bandage).
- Shiro: white, bobbed tail, larger than everything, smooth graceful movement, eyes glow faintly in the dark (emissive, subtle). Every cat (Anmol 2026-11-08): a spine and a neck you can read in the silhouette, shoulder blades at the withers, a deep chest and a tucked waist, movement that flexes through the back and neck, almond eyes where the iris fills the opening (no cartoon whites) with a dark liner. Numbers: GAME.md "Cat anatomy".
- Humans (updated 2026-10-07, Anmol: too low-poly, make them smooth like the rat): smooth, rounded forms with smooth shading, no visible facets at the play camera, still stylized and simple. Shoes, hems and the held item stay the most detailed parts and the readable identity (police shoes polished, cook's rubber clogs, exterminator boots with covers). There are only a few humans on screen, so they get a bigger budget than props.
- Cosmetics are visible geometry on sockets: eyes (sunglasses), neck (chain, scarf), mouth (cigarette, toothpick), head (fedora, bandana), body (haori, vest).

## Chapter 1 look sheet (decided 2026-10-07, before building, so polish is not redone)

Every Chapter 1 region, actor and mission task builds to this. Change it here first, then build.

### Humans (seen from rat height)

- Height 1.70 m (Mori 1.78 m). Detail goes below the knee: shoe length about 27 cm, so a shoe is longer than the rat. Above the knee: smooth rounded shapes (no facets, like the rats) with character (P2-037, Anmol: "humans feel rounded, no features"): a sculpted body per archetype (belly, shoulders, taper), hands with fingers, a face (brow, nose, lips, chin, ears; eyes with lids, brows, mouth lines, age lines and stubble painted in the shader), real hair, collars, buttons, pockets, belts, rolled cuffs, soft creases at elbows and knees and a cloth weave with stains. Match the six character sheets `portrait_human_*` (public/assets/portraits); where they differ from this look sheet the look sheet wins (cook apron to mid shin, Mori coat to mid calf). Mori and the sweeper have no hat in the sheets (hair, and a hood bunched at the neck), so the fedora and the rain hat were dropped.
- Budget per human: at most 3 draw calls and 25k triangles (raised 2026-10-07 for smooth humans). Walk is heavy and slow (1.1 m/s patrol, 2.2 m/s chase), every step lands with a visible foot plant and a `sfx_human_step_*` noise.
- Night cook: white rubber clogs with a toe vent, black trousers rolled once, white apron hem to mid shin, a towel tucked at the waist, mop with a grey string head.
- Patrol officer: navy (#1E2A55) trousers with a thin light stripe, polished black shoes with a bright specular, white bicycle with a front basket and a warm white headlight.
- Inspector Mori: long grey brown coat hem to mid calf (sways when he turns), polished brown shoes, a flashlight with a cold white cone, notebook in the other hand in cutscenes.
- Sweeper: green rubber boots, yellow rain trousers, green hose. Shopkeeper: wooden sandals, dark work trousers. Jogger: white sneakers with reflective strips that catch the light, black tights.
- Alley cat: smooth rounded forms like the rats (no facets), grey tabby, 45 cm body, curled sleeping pose, eyes glow faintly when open.

### Detection colors

- HUD eye per AI: unaware hidden, suspicious yellow (#F2C14E), investigating orange (#FF9E3D), alert red (#E2382B). Colorblind option: blue (#4D9DE0) to orange with a shape change (open eye, half eye, eye with a bar, eye with a burst), so state never depends on hue alone. For planks, tiles and bricks also add "every plank (tile, brick) different, knots and marks scattered irregularly, never in a row or column" (fixed tex_dock_planks_wet, 2026-10-07).
- Light gem: dark navy when hidden in shadow, bone white when fully lit, four readable steps.

### Den and hub (night; lighting, P2B-019)

- Mood: a warm, lived-in home under the street. Candle and lantern pools are the brightest things in the room and the brick between them falls off into warm dark. Cold light comes in only at a few places and reads teal or cyan against the warm room: the grate over Tetsu's mat (a cyan shaft and a tight cyan pool at its foot; its light on the rest of the room is a pale grey blue), the hatch lamp (a teal bulb and cone, and a teal rim on the brick round the hatch; its light on the room is a pale near white) and the culvert leak. Denki's bench lamp is a warm white work light (P7-324). The east room's floor reads a neutral grey brown at night, never blue teal: its slab is a warmer grey than the west room's, since the grade's teal slate shadow (which holds the west room's red brick down) would turn a neutral floor blue. In M01 the drain bulb turns teal as the water rises and is the brightest cold thing in the den, so the flood reads from across the room.
- How it is lit: the same 9 point lights as before (never more; the follow rim is tinted, never added). Those lights changed only their colours, never their intensity, reach or place, so the light gem is the same at every spot. What did change are render only numbers the gem never reads: the bake fill intensities, the follow fill's reach, the exposure boost, the bake look, the AO strength and the grade (attempt 2). The candles reach far, so the falloff comes from the surfaces and the render aids: soot dark wall brick (a brown tint, about 0.62 of the texture, a little less red; the pier and the vault 0.68), deeper brick relief, half the flat environment light and a follow fill that reaches 2 m (the rat and the floor round it, not the far walls). A higher exposure then lifts the candle and lantern pools above where they were, so the room reads as bright pools and dark brick, not as a darker room. The pools also come from the baked bounce kept close to each light (`DEN_LOOK.bake`), the grounding from AO and the baked AO, and the openings, the ladder, the grate pool and the hatch rim get bake only fills (no runtime cost, no gem change).
- Cold accents: the hatch lamp throws a tight teal rim on the hatch's jambs and sill, and the grate's moonlight makes a small cyan pool at the shaft's foot in front of Tetsu's mat (P7-324: tight, so the floor round Haru in the talk two-shot stays grey). Look proof view `den_east` frames both.
- Grade (P7-229, the base look rule below): cool slate shadows (0.08), saturation 0.9, teal on the brightest highs (0.20), contrast 1.08 and a small lift on the very top so the pools glow. The far vault fades into a near black slate haze (`BASE_LOOK.indoor`, was a warm brown), the follow fill is near white and the rim a pale warm, so the warm lives on the candles, lanterns and the sign and Haru stands out from the brick and the wood. The vignette is a little closer than the street's.
- Clan lanterns and LED beads stay small emissives that bloom; nothing large blooms (rubric 11). Hub talk two-shots stay readable: the speaker's face is lit by the candle on the mat or the probe fill, never in silhouette. Tetsu's tatami is an older, darker straw so the two-shot stays under 0.25 mean.
- Readability: every den and hub look proof pose sits between 0.10 and 0.25 mean. The den is a night scene and its far corners may be deep, but never under the floors: lightcheck 0.06, region_openings den close ups 0.07 or more (the culvert and the pier arch sit at about 0.072).

### Ramen kitchen (night, rain)

- A steel canyon. Counters 0.90 m, gas range with stock pots, a spice shelf at 1.2 to 1.6 m, fridge with a 6 cm warm gap under it.
- Light: two cool fluorescent tubes (one flickers), the warm blue pilot glow of the range, a warm amber glow leaking from under the fridge, a red exit sign by the back door. Under the counters is shadow (light gem low) but never black: lightcheck applies.
- Materials: `tex_steel_brushed` counters and fridge, `tex_tile_kitchen_grimy` floor and walls, `tex_wood_old` shelves. Wet floor near the mop bucket with puddles.
- Small details: scallion offcuts, broth spills, chopstick wrappers, bottle caps, rubber bands, a dropped ticket, rubber clog prints.
- Lighting (P2B-020): a cold steel canyon. The two tubes are a cool, faintly green fluorescent; the second one stutters (the healthy tube never flickers with it). Warm and coloured light comes only from the practicals and stays local: the deep blue pilot on the tile behind the range, the amber leak in front of the fridge slot, the red exit sign washing the wall and frame round the back door, and the warm dining room seen through the noren doorway. The night cook standing in that doorway reads as a dark shape on the lit alcove.
- How it is lit: the same 8 lights as before (colours only, never intensity, reach or place, so the light gem is the same at every station). The walls, floor and ceiling carry a vertex bake (strong baked AO, a small bounce kept near each light: `KITCHEN_LOOK.bake`), the screen space AO is stronger (x1.6), the flat environment light is lower (x0.6) so the tube pools and the falloff into the corners read, and bake only fills carry the pilot, fridge, exit and alcove spill. Steel is more metal and smoother (0.7 metal, 0.28 roughness, the brushed field still varies it) so it catches the tubes as streaks; the mop's wet trail and the puddles are dark smooth water that mirrors the tubes.
- Grade: cool green shadows under the steel, amber on the highs, a small top lift. The fog is a dark green grey: no warm haze ever washes the far wall. The tubes never light the hood's underside (P2-175 filters stay).
- Readability: every kitchen look proof pose sits between 0.10 and 0.25 mean; under the counters is green shadow, never black (the darkest kitchen close up, the fridge pocket, reads about 0.09).

### Shotengai arcade (night, rain, heavy rain, dawn; lighting P2B-021)

- 40 m long, 8 m wide, glass roof at 8 m with rain drumming on it and drips falling through two broken panes. Painted shutters (`tex_shutter_painted`) on both sides, floor of wet tiles (loud) with flattened cardboard and cloth mats in front of shops (quiet), so surface noise is visible in the layout.
- Light: vending machines (cool white and cyan), paper lanterns (lantern red), the Hotaru Ramen noren lit warm from inside, one sodium lamp per 10 m. The tobacco machine drop has its own distinct teal accent so the objective reads from far away.
- Signs only from `words.json` (ラーメン, 商店街 and others); the noren reads ほたる if it is added to the word list with its glyph test passing.
- Small details: coins, cigarette butts, flyers, receipts, cable bundles overhead, bicycle locks, umbrella stand, puddles mirroring the vending glow.
- Lighting (P2B-021), the same lights in all four Chapter 1 variants (colours and render numbers only, never intensity, reach or place, so the light gem is the same at every stealth spot):
  - Night rain (M04, M08): neon noir. The sodium pendants make warm pools on the tile, one per 10 m, and their spill washes the shop fronts and the upper walls round each lamp (bake fills), so the facades read as dark brick and slats between pools, never as black. The painted shutters are dry paint under the roof (not metal), lifted so their blue slats read at night. The wet tile is a cooler grey and a smoother mirror: the lanterns, the izakaya neon and the vending row lie in it as soft streaks, toned down so no white column or white smear burns the floor. The vending displays and bodies glow, but stay under the frame's brightest highs. Grade: magenta in the shadows, cyan on the highs, a little more contrast.
  - Heavy rain (M09): the same lamps through a denser cold grey haze, colour washed out (saturation about 0.7), cold navy shadows. The two broken panes drip and trickle; the bike patrol's headlight cone and the officer still read against the wet floor.
  - Dawn (M06): cold blue light everywhere, and one warm low sun slanting in through the south slope of the roof glass onto the north row's shutters. The neon and the sodium lamps are fading (a quarter on), the vending displays dim. Low mist banks lie on the tile (`groundMist.ts`), and the far end of the arcade and the street beyond sink into a pale blue haze. Grade: cold blue shadows, a warm top.
  - Clear night (M10): the night rain look on a damp, not wet, floor (no mirrors), so the lamp pools, the lanterns and the noren carry the frame.
  - Always: the Hotaru noren is lit warm from inside, the lantern line glows red over the lane, and the tobacco machine's teal (its top strip, the coin cup, a teal pool on the tile and the shutter round it, and its streak in the wet floor) reads from 20 m down the arcade together with the objective marker.
  - Readability: every shotengai look proof pose sits between 0.10 and 0.25 mean at night and 0.18 to 0.35 at dawn; the shutters never fall under 0.06; the view from the lantern line across to the north row (m04_beat3_line) reads at 0.09 or more.
- East half at night (P3-023): the Golden Dragon is the loudest thing in the arcade, a deep gold and red front with a chasing bulb marquee, the 金龍 and パチンコ neon and its hall glowing through the glass (bright, busy pixel machines); the koban is its cool counterpart (pale concrete, frosted glass lit cold, one small red lamp that reads red, never orange); the east lantern line repeats the west one's red over the lane; the roof walkway is the dark place (hidden, lit only by the pendants and small caged work lamps); past the east exit the railway's arches glow warm and low behind a black girder. The far half's tiny things are culled by distance (render only).

### Back alley (night, heavy rain, rain, clear, dusk; lighting P2B-022)

- 25 m long, 3 m wide, tall and vertical: AC units stacked on brackets, a laundry line across at 1.4 m with clothes hanging, external metal stairs, gas meters, beer crates (yellow and red plastic), trash bags, the police junction box with a blue tag.
- Light: one sodium lamp over the kitchen back door, green LEDs on the AC units, a warm window high up, a cold blue TV flicker from a second floor window.
- Heavy rain floods the floor: dark moving water with foam streaks (reuse the den flood overlay approach), the route goes up and over it.
- Materials: `tex_concrete_wet`, `tex_asphalt_wet`, `tex_corrugated_metal`, `tex_metal_rust`.
- Lighting (P2B-022): a cold, washed out canyon with one warm thing in it. By night the concrete, the soot walls, the cladding and the stair rust are cold greys, and the grade takes most of the colour out (heavy rain saturation 0.5, slate blue shadows); the sodium lamp over the kitchen back door is the warm accent: an amber pool on the stoop, the door and the wall round it, and its long streak in the wet floor. The far street lamp and the stair bulkhead are cold LED and fluorescent white, so the east end reads cold. Small coloured lights stay distinct: the AC units' green status LEDs (a green glint on their brackets and in the water), the warm window high over the vent (deep amber glass and a spill down the wall) and the TV window over the stairs (a cold blue square and a blue spill under it; its flicker is the living world's). The police junction box carries a saturated blue tag.
- How it is lit: the same 8 lights in the same places at the same intensities (colours only, so the light gem is the same at every station: scenario `back_alley_look`). A vertex bake (night and dusk) gives contact shade and a bounce kept near each lamp, bake only fills carry the sodium spill, the LED glints, the window and TV spills and a faint cold rim of city glow along both roof lines, so the upper floors fade into the dark but never to black. Less flat environment light, a 2.2 m follow fill and a cold dark fog let the walls fall off between the lamps.
- Wet floor: in rain the concrete is a crisper mirror in wider patches; in heavy rain and storm the flood itself is the mirror (the whole sheet on High's SSR, and the reflection cards treat it as always wet), with its moving dark water and foam on top. The sodium lamp, the LEDs, the windows and the cold lamps lie in it as soft streaks; the cold lamps' cards are toned down so no white column stands round the rat.
- Readability: every alley look proof pose sits between 0.10 and 0.25 mean (heavy rain 0.18 to 0.24); the darkest corner, the east end under the TV window, reads about 0.065.
- Chapter 2 (P3-029): AC5 hangs across from AC4 by the kitchen stoop; its insulated pipe pair climbs the arcade wall and crosses the alley at 2.8 m on a galvanised steel angle carrying Denki's two screw eyes with red tags (the Thread-Line hooks). A second laundry line, thin pale nylon with a few plastic pegs at its ends, runs steeply from over AC5 down to the apartment wall over the beer crates (M18's zip line). At dusk (M16) a white Kujo Pest Control van idles nose in past the street end, a red stripe and the Kujo logo on its doors, a roof rack with a ladder and a yellow spray tank; now and then it noses round and its headlights sweep the east half of the alley (a warm white beam on the floor and walls). Pup nests of shredded receipts sit under the stairs, by the trash bags, inside a yellow beer crate on its side and under the gas meters; black bait boxes with a yellow label lie at two bait spots. At dusk the canyon floor between the lamps is dark for the gem (about 0.22) and the frame is lifted by exposure.

### Storm drains entrance chamber (night, clear, rain, storm; P3-028)

- A round brick well 4.8 m across under the alley drain, half full of black water. A brick landing under the entrance grate, a 24 cm ledge round the wall, the alley's culvert behind the landing, a Dobu-kai junk wall (pallet, drum, crates, bags, barricade boards, pull-tab chains) across the north outflow.
- Light only from above and from the Dobu-kai: the entrance grate's cold street light on the landing, a second grate's shaft slanting onto the water where Gonzo rises (it catches his face and the gold tooth), and one lighter burning in a wire cage on the junk wall, the only warm thing. Teal grade from the den kitchen pipe's (`storm_drains/night/*`); the black water mirrors the lamps softly and shows ripples only where light falls on it.
- Readability: the five `storm_drains_entrance_views` shots read 0.10 to 0.16 mean (22 to 47 percent near black) at night in rain.

### The storm drains, night clear (M31, M33, M39; look and sound P5-008)

- The chamber and the first reach on a clear night: cold blue black. The vault, the brick and the black water sit in navy shadow (grade `storm_drains/night/clear`: saturation 0.95, contrast 1.06, a soft shoulder, navy shadows #22457f 0.10, a faint warm lift on the highs #ffb070 0.05), a blue black fog down the reach. The grates' street light falls as teal shafts (never pale white), the Dobu-kai lighters are the only warm things: amber pools on the junk, the parapet and the stash. Rain and storm keep the P3-028 look (CH2_end is shot in rain).
- Wet brick whatever the weather: the brick, the quays and the bank stay wet (the region look's clear layer sets the wet materials to 0.9), so the floors catch the lamps' sheen. The black canal mirrors the lighters' amber and the grates' teal as soft streaks (reflection cards on the water, Medium and High), and the chamber's water mirrors the junk wall's lighter.
- The stash's tin awning is rusty corrugated tin (rough), so the stash lighter under it warms it without burning a white spot.
- Life: drips off each grate, a ceiling leak over the canal, condensation off the high pipe's joints, the shelf pipe and the awning's lip, rings where they land on the water; motes in the shafts.
- Sound: a pipe space (the pipe reverb). The drains' far water as a bed through both; the inflow pouring in under the north quay, the canal lapping, drips echoing down the west wall, more Dobu-kai chattering past the north barricade (muffled), water seeping through the junk wall into the tunnel, the currents' own hum; now and then a pipe drip and the awning's tin ticking. The junk wall and the brick muffle the chamber and the reach from each other. Claws: damp brick (the wet concrete takes) on every brick floor, metal on the pipes, the junction box and the awning, cardboard on the shelf, splashes in the water. Music: the Dobu-kai camp's stealth bed (`mus_stealth_ch4_camp`) from Chapter 4 on, with the usual tension, chase and fight layers.
- Readability: the `storm_drains` and `storm_drains_reach` look proof poses read 0.10 to 0.13 mean, the tunnel behind the junk the darkest (0.079).


### The storm drains, night storm (M36, M40; look and sound P5-030)

- The same cold blue black as the clear and rain nights (no new grade: the storm keeps the base look), with the storm coming down through the street grates: heavy rain falls through the arena's roof opening and the fortress's grate as a column of thin pale streaks (fading out near the lens), drips and rings where it lands.
- Lightning: a cold white flash through every grate about every 8 to 14 s, one 0.2 s pulse (never a double strobe). The arena's grate key, its high cold fills and the street panels flare; the frame's display luma rises about 0.135 at the dry ring and 0.12 at the low flood (P5-108's brighter fills) (relative luminance 0.05; the limit is 0.15), nothing near white. The no flashing setting holds the light; the thunder still rolls 0.8 to 2.6 s after each flash.
- The flood: the low ring's water clouds over as it rises (half see through at the dry sheet, a wading rat still reads at 0.06, near opaque at the 0.3 flood) and gets a slow ripple sheen from the wade on, so the lamps, the grate's pool and the lightning glint across it in broken streaks; the current's cue streaks and the foam line on top.
- Gonzo carries a faint warm lantern rim along his outline (`GONZO_RIM`), so his dark brown coat reads against the dark flood from the boss camera at 6 m; Haru keeps the follow rim.
- Sound: the storm drumming on the arena's and the fortress's iron grates, the thunder from the grate nearest the camera, the flood rushing to the outflow while the current runs, the valve's creak and the junk's crash (P5-027, P5-025), and Gonzo's boss music: a loop per phase (`mus_boss_gonzo_p1` to `_p3`).
- Readability: the `storm_drains_storm_*` look proof poses read 0.10 to 0.18 mean (0.29 on the pinned flash frame). P5-108 lifted the arena's four high cold fills (render only) so the boss camera's views of the walls and the walkway's inner face read 0.10 or more; the grate's pool stays the brightest spot on the low ring and the walls stay blue black brick.
### Golden Dragon pachinko parlour (night, clear; look and sound P3-025)

- A gold and red hall in cigarette smoke under a low warm ceiling: two islands of bright pixel machines (each a lit playfield, a screen, side strips and a crown lamp that flash on the machine flicker, under 3 Hz), red stools, a swirled red carpet, glitter walls with a chrome band. The downlights over the aisles stand as soft cones in the smoke (volumes), the row ends' crown lamps glare a little into a camera looking along a row, thin smoke curls off the ashtrays on the ball tray ledges. Small things everywhere at rat height: lost balls, amber ball cups heaped with balls (one knocked over), coins, butts, receipts, gum in the carpet; the carpet's loose ones move when the rat brushes them.
- Dark against lit: the aisles under the downlights are the lit lanes (gem over 0.35); the service gaps, under the stools between the lamps, behind the counter, the corridor, the staff room's floor and the duct are dark (under 0.15). The hall's ambient is lower than an indoor room's (`ambientScale` 0.6) so the contrast reads in the gem; the frame is lifted by render numbers only (exposure, bake fills on the ceiling, the island tops and the gaps).
- The red end caps are deep oxblood lacquer (a dark tint over the red lacquer), never a saturated red sheet. The service gap reads as steel backs in a dim pink spill from the machines' seams.
- Back of house is cold and plain: the corridor's cold tube, a scuffed green grey wainscot under a wood rail, a cork notice board, the electrical panel, the time card rack, a fire bell, the water pipe; the bagman's office is the one warm pool (the green desk lamp), a wall air conditioner over the safe. Moths circle the green exit sign over the propped back door.
- Grade `pachinko/night/*`: saturation 1.06, contrast 1.1, a light magenta shadow (0.035: more lifts the service gap's near black past the rule), a warm gold top.
- Sound: the roar fills the hall exactly where it masks (a box bed), the jingles sit along the aisles at the machine faces and the walls muffle them; payouts clatter, a jackpot bell now and then, tokens clink at the counter. Through the staff door the corridor still hears the roar; the office has its own quiet room tone, the AC and the duct's draught.
- Readability: the ten `pachinko_look` shots read 0.08 to 0.25 mean; route B's chimney shots are the darkest (about 0.09 to 0.13, about 60 percent near black).

### Under the tracks: gadoshita (night, clear, rain; look and sound P3-027)

- A lane of wet black asphalt between two soot brick viaducts, each a row of segmental arches; the stalls live in the north arches, the south ones are painted roll-up shutters. Over it the riveted steel deck on plate girders and cross girders, a narrow gap between the two track decks where the night shows and, in rain, water drips through onto the lane in a line of drops, each landing in its puddle.
- Light is warm and low: the yakitori stall's bare bulb over its counter, the grill's coals glowing through the vents along the trough's front, red paper lanterns under the girder and along the wire, two warm lamps in the izakaya's kitchen behind the indigo noren, three shaded bulbs hanging from the south girder over the lane (the west one, the bench's, a cold one at the east end), the street's sodium light past the west arch. The lanterns' paper buzzes now and then (the neon flicker, drawn only); the shaded bulbs stand as soft cones in the damp air and the girder lanterns as faint red cones through the grill smoke (volumes); the bulbs and the low lanterns glare a little into a rat height camera; moths circle the stall bulb, the bench bulb and an izakaya lantern.
- Dark against lit: the lanes under the bulbs, the yakitori front and the izakaya's counter are the lit stretches (gem over 0.35); the shuttered recesses, under the bench, under the stools and the counter, the lane's south stretch between the bench bulb and the east bulb, the east end's bags and the first pillar's foot by the charcoal box are dark (under 0.15). The lane's ambient is lower than an indoor room's (`ambientScale` 0.6); the frame is lifted by render numbers only (exposure, bake fills on the deck's underside, the arch soffits and the gap).
- The grill's smoke is a few thin bluish grey wisps curling off the coals and the charcoal box, never a white puff or a pale box; the smoke cover the AI reads is drawn as a thin grey haze kept under the steel girder. The noren is split indigo cotton with a white band over the hem, soft folds, the kitchen's light through the dye, swaying in the draught down the lane with the lanterns.
- Small things at rat height: dropped yakitori skewers with charred tips, butts, bottle caps, coins, scraps, a pull tab; the lane floor's loose ones move when the rat brushes them. Cockroaches by the stalls and the east bags.
- Grade `gadoshita/night/clear`: saturation 1.08, contrast 1.08, a cool violet in the shadows (0.05), a warm lantern orange on the highs (0.07). `gadoshita/night/rain`: a little less colour (0.98), cooler blue shadows (0.06), the same warm top (0.05), and a denser cold haze at both arches.
- Sound: a low bed of the stalls' murmur and the city past both arches; the grill sizzles at the yakitori stall, the izakaya's customers chatter at its counter, a couple talks quietly at the yakitori counter, the drinks fridge hums; every 45 seconds or so the train builds through its warning into a thunder overhead while the bottles, lanterns and shutters rattle, and the lane is masked in that window. In rain the deck drums overhead and water pours through the gap onto the sleepers.
- Readability: the nine `gadoshita_look` shots and the six look proof poses read 0.10 to 0.16 mean (23 to 51 percent near black); the darkest are the views of the izakaya front under the noren (about 0.10).

### The rooftops (day clear, dusk clear, night fog, night heavy rain; look and sound P4-020, P4-021)

- Day (M22): exposed, flat overcast light over pale tar and coated concrete, the city spread out under a white sky. The haze is thin enough that the far blocks keep their colour and window rows at 30 to 50 m. Sun shadows are soft and short (a high sun): the tank stand's legs and braces, the canopy, the units and the crows' dive telegraph lie on the tar. Shade is where a rat lives: under the laundry canopy, in the pocket under each outdoor unit, under the tank stands; the gem reads Dark there (the region's sky shade) and Lit to Bright on the open roofs. The bake's contact shade darkens the pockets under the units and the stands.
- Dusk (M27): the last orange sun low in the west lights the west faces of the parapets, the hut and the tanks warm; everything facing away falls to violet. The wall lamps over the hut's door, the machine room's door and the sodium lamp over the tank stand, the canopy's bare bulb and the maze's bulb light the stealth lanes (gem over 0.35) and glare a little into a rat height camera; moths circle them. The canyon's floor 7.6 m down catches the shop fronts' warm spill (bake fills) so Mori reads walking home. Lit windows on the far blocks differ (a warm lamp, a paler tube, a cold TV room, a curtain half drawn, a sash bar).
- Materials: black tar with fine gravel on roofs A and C, pale coated concrete on roofs B and D, parapets and walls in the oily concrete at half its floor scale (a fine weathered grain, never coarse speckle), the FRP tank's pale panels, galvanised steel, a loose corrugated tin sheet on roof C held by a brick.
- Small things at rat height: bottle caps, butts, pull tabs, coins, scraps and dry leaves blown into the corners and along the parapets' feet; the loose ones move when the rat brushes them. Laundry on both blocks sways in the wind and snaps in the gusts over the cable gap. Steam curls off the ramen shop's kitchen vent on roof C.
- Grade `rooftops/day/clear`: saturation 0.8, contrast 1.03, cool slate shadows (0.06), a faint warm paper top (0.04). `rooftops/dusk/clear`: saturation 1.0, contrast 1.04, violet shadows (0.08), the sun's orange on the highs (0.07).
- Sound: open air (the `rooftop` reverb, the driest space): the wind and the city's far traffic, a gust that swells over the roofs with each push over the cable gap, pigeons and sparrows by day, the outdoor units humming, the kitchen vent's fan, the canyon's street far below, the neon's buzz at dusk; now and then the tin sheet rattles, a train passes a few blocks off, a bicycle bell rings in the canyon at dusk.
- Night fog (M23's end, P4-021): a dense blue grey haze (the far blocks gone at 10 m), the city's glow in it; every lamp throws a soft cone of lit haze (the hut's door, the machine room's door, the sodium lamp, the canopy bulb, the maze bulb, the mast's flood, the canyon lamp, Mori's window lamp, the board's flood) and the neon's face a box of pink haze out over the catwalk's bay; moths at the lamps; the tank's lid sweats a slow drip onto its stand. Tanks, units and the mast stand dark against the lit haze.
- Night heavy rain (M30, P4-021): rain layers near the camera, splashes, lens drops; the roofs wet (`wet` materials) and puddled (one puddle set a floor, the biggest under the neon), mirroring the city's warm glow under the clouds and the neon's pink (the `city` reflection environment, not the neon kind's cyan strip); the shed's downpipe and the canopy's gutter spout in a steady stream, drops off the hut's hood, the tank stand's deck, the board's foot and the catwalk's edge; the laundry swings and snaps in the gusts; no moths. No lightning or thunder (no storm here). The night backdrop's orange underlit clouds stay as the city glow behind the tank and unit silhouettes.
- Stealth at night (both weathers): the catwalk by the neon sign and the end of route C in Mori's window lamp (the coping's corner, the window unit, the sill) read Lit (over 0.35); the tank stand's shadow and beside the tank on roof B, and the laundry maze (under and between its tanks, away from its bulb) read Dark (under 0.15). The neon's light hangs over the deck inside the rail (the rail's collider is solid for the gem's ray); Mori's window lamp is a spot aimed down at the slot so the room behind the glass is not lit white.
- Grade `rooftops/night/fog`: saturation 0.86, contrast 1.01, slate blue shadows (0.06), the lamps' warm on the highs (0.04). `rooftops/night/heavy_rain`: saturation 0.8, contrast 1.05, cold navy shadows (0.07), the city glow's amber on the highs (0.05).
- Sound at night: fog: the city muffled (the fog tone) over the wind and the far traffic, a condensation drop now and then; heavy rain: the rain over the roofs (it swells with the gusts), rain drumming on the canopy's corrugated sheet, on the roof B tank and on the maze's tanks and the catwalk, the canyon's street silent, the neon's buzz under it all.
- Buildings and roofs by day (P7-177): the neighbours are real blocks in their own walls (cream and white small tiles, peach and pale blue grey render, stained concrete), every face with framed windows and sills, sky in the panes, lace or a curtain behind some, outdoor units on brackets with their pipe covers, downpipes and rain stains; the flats north of the street have balconies with laundry, futons over the rail and pots; the office has a stacked sign; the roofs over them carry FRP panel tanks, stair huts and TV antennas, a roof garden behind a rail on the party wall over roof A. The play roofs' parapets, hut and machine room are pale concrete under a paler coping (darker at night); the tar is lifted pale by day and patched, roof B's coat has sealed joints, a paver walkway runs from the ladder to the hut's door, a pot garden fills roof A's north west corner.
- Readability: the `rooftops_look` shots read 0.30 to 0.50 mean by day, 0.15 to 0.38 at dusk (the coping over the canyon the darkest), 0.19 to 0.41 in night fog and 0.13 to 0.38 in night heavy rain.

### The Inari shrine (night fog; look and sound P4-023)

- Night fog (M23): a blue grey haze over the hilltop precinct, lit warm by its lanterns: the cedars past the fences fall to dark drooping silhouettes against the navy sky, the far end of the torii tunnel is a glow in the haze, low mist banks lie on the gravel. Every lantern throws a soft cone or box of lit haze (the hall's two big lanterns, the festival string, the kento's window across the break, the stone lanterns' fireboxes, the street lamp at the foot of the steps, the priest house's shoji); cold moonlight falls through the gap in the torii roof at the break.
- The torii tunnel: close vermilion posts in damp lacquer (glossier than paint: the lanterns' highlights run down them) over dark gravel and stone slabs. It reads Dark (the gem under 0.15: the sky shade under the kasagi tops) except in the break, where the kento's candle pools warm on the slabs and the crossbeams (over 0.35).
- Lantern pools read Lit (over 0.35): the kento's in the break, under the festival lanterns on the north strip, the hall's two lanterns on the podium; the offering table is lit by its own candle (the cloth a warm off white, never a white sheet). The stone lanterns are candles: a soft glow round their fireboxes, their own stone shading their foot.
- The priest house: the shoji glows warm along the veranda; the glazed door is frosted glass lit from the entrance hall, the open gap a dim lit genkan, never a black slab. An iron furin hangs from the front eave with a red paper strip.
- Small things at rat height: ginkgo leaf drifts against the fences and the podium, dry leaves, coins, candle stubs on the plinths, omikuji slips knotted on a straw rope along the south fence, paper shide on the shimenawa; the lanterns, the shide, the omikuji and the furin's strip stir in the still air; moths at the lanterns and the street lamp. The leaves, coins and scraps on the floors move when the rat brushes them.
- Grade `inari_shrine/night/fog`: saturation 0.94 (the vermilion kept), contrast 1.03, slate blue shadows (0.07), the lanterns' amber on the highs (0.06).
- Sound: open air in a walled precinct (the alley reverb): the shrine's night (crickets, a wind chime, leaves) and the fog's hush, crickets close by the south fence and behind the hall, the candles' flutter up close, the side street's far city at the foot of the steps; now and then the priest house's wind chime and a temple bell far off across the city. Gravel crunches loud, stone is quiet, the ginkgo drifts crunch, the street's grate rings.
- Readability: the `inari_shrine_look` shots read 0.11 to 0.35 mean (the tunnel and the eaves the darkest).
- Dressing (P7-176): the precinct sits in a cedar forest. Trunks in bark and drooping crowns stand dark against the fog's lit horizon, a forest ring fades into the haze behind them (never pale flat blocks). Beyond the bamboo fence: small side shrines with kitsune pairs in red bibs, votive torii, candles and a lit stone lantern each, bushes and ferns; over the north fence camellias and a bamboo clump. Two sacred cedars with shimenawa stand by the steps, their roots gripping the cheek walls. Small lit stone lanterns pool warm light along both side fences. The gate wears a shimenawa with shide. The hall's veranda holds a candle rack, an incense burner smoking, an offering stand (sake, rice, fried tofu, coins, sakaki) and stacked sake barrels. A temizuya with ladles and a paper lantern fills the courtyard's south corner. Moss in the stone joints, needles and leaves in the corners, grass at the kerbs; fireflies drift in the side grounds.

### The sento (night; look and sound P4-025)

- Night (M26, M38): an old bathhouse after hours under warm tungsten. The changing room is lit by two green enamel shaded pendants over its middle: the lanes, the bench and the lockers' doors in their warm pools, the ceiling and the locker tops in shadow (route A along the tops reads Dark). The bath hall is lit by four reflector lamps hung from the high boarded ceiling, their cones soft in the steam; the Fuji mural over the bath washed warm (never a dark wall); the far tiled walls by the drain stay dim blue.
- Wet tiles: the hall's floor tiles are glossy whatever the weather (the bath splashes them): the reflector bulbs streak in them and the room's env shows in patches; the rims and the wall tiles stay satin. The duckboard and the changing room's boards are dry.
- Steam: soft grey haze rises off both baths and the spout into the lamps (lit warm, never white puffs); the stealth steam over the aisles is a faint grey swell. Condensation drips from the ceiling into the baths (rings on the water) and onto the tiles.
- Light reads with the gem: the attendant's path (by the lockers, the bench end, the door, the glass door's lane, the hall's east aisle) and the bath's front aisle and rims Lit (over 0.35); the locker tops, the towel corner, inside locker 12, under the bench and the steam pocket by the drain Dark (under 0.15).
- The front door's frosted glass glows faintly cool from the street (never a black slab); the boiler room is lit orange by the firebox flickering through its door ajar and a bare bulb; the sump by its caged bulb.
- Small things at rat height: coins, caps, hair ties, scraps and butts on the floors (they move when the rat brushes them), rubber ducks on the west rim and bobbing in the east bath, a dropped soap bar by the island, soap and shampoo on every station's shelf, a soap dish on the divider; cockroaches in the boiler room's warm corners. Colours: aged plaster (not white), the lockers' wood a warm brown (not red), the buckets a deep yellow, the rim coping grey.
- Grade `sento/night/*`: saturation 1.0, contrast 1.04, a soft shoulder (-0.06), blue green tile shadows (0.07), warm tungsten highs (0.08).
- Sound: a tiled hall (the bath reverb, RT60 1.5 s, bright): the bathhouse's room tone everywhere, bathers talking low over the partition in the hall, the spout pouring into the bath, the drips plopping into the water, the boiler's roar in the back (muffled through the wall) and its fire crackling up close, the sump gurgling, the cooler's hum, the street outside the front door; now and then a bucket set down across the hall and the hot water pipes knocking. Wet tile steps sound wet, the boards and the duckboard knock dry, the mat and the towels are soft, the spilled water at the stations splashes.
- Readability: the `sento_look` shots read 0.11 to 0.49 mean (the lockers' face and the locker tops the darkest).

### The Kujo facility (night clear, night storm; look and sound P6-016)

- The least noir place in the game: cold, clinical and bright, but never flat. Blue white tubes light down through wide soft cones (the open floors Lit, the gaps by the racks and Tetsu's table Dim, under the tables and on the duct Dark). A cold key comes in slanted from the skylights, so the racks and the bench lay their shadows across the floors. The vertex bake gives the contact shade and the bounce off the pale floors.
- Accents stay small: the gas chambers' red lamps (render only, they pulse, never in the bake or the gem), the cage room's monitor bank (three screens of pale readouts and a green trace, its cold green glow on the tile over the feed sacks), the console's screens. No text on the monitors.
- Wet: only the cage room's floor, hosed down and glossy in any weather (it is where the sprinklers run in M44; the conveyor hall and the security office take a duller wet floor of the same concrete in part 2). The lab tile and the corridor's concrete stay dry, in the storm too: the rain stays outside the glass.
- Skylights: four wired glass panes between the roof beams, a dark night blue. In the storm the lightning shows in them and on the fills under them, about every 11 s (render only, photosensitive safe). The thunder rolls after each flash from the loading dock's door.
- Colours: cool paints, no warm whites. The wire tops are a pale procedural wire (the art's mean is near black, it read as black slabs); cabinets and the console a mid cold grey so the tubes do not burn them white.
- Grade `kujo_facility/night/*` (from the cold steel canyon): saturation 0.98, contrast 1.05, shoulder -0.10, a blue steel shadow #3a6f9a (0.07), a pale ice highlight #d4e8ff (0.06) in place of the kitchen's amber.
- Sound: the vault reverb. The ventilation's cold hum through the building, the caged rats through the cage room and not past its door, the fan box, the air in the duct on the trunk, the fume hood, the corridor's tube, the conveyor's machinery through the north wall; in the storm the rain on the steel roof and on the skylights. Music: `mus_stealth_kujo_facility`, and `mus_facility_gas_tension_layer` on the tension layer, lifted while a chamber within 6 m is warning, filling or full.
- Part 2 (P6-020) on the same rig: the office and the conveyor hall take a duller wet floor of the same concrete, with no tube cards on it (at the cage room's gloss the interior env lay on them as a cream oval); the service corridor, the dock and the vestibule are dry concrete. The office's wall of screens shows a cold grey green feed of the cage room's aisle, no text; it goes to snow when the sprinklers fog the cameras. The hall's stacks are painted cold grey blue on worn pallets, no warm cardboard. Through the roll door: a dark storm sky paler at the horizon, flat far containers and a fence, rain past the door in the storm, the folded steel leveller with its hazard band in front of it all. The dock's yellow line is the one strong floor colour.

### The koban (night rain; look and sound P5-020)

- Night rain (M35): a police station after midnight under cold green white fluorescent tubes. The office's troffers light the desk island and the aisles below them (the floor Dim), the floor under the desks, the file aisle and the space under the lobby bench in shadow (Dark); the hall is the brightest lane (Lit) and the stairs with it. Amber desk lamps warm Mori's corner and the island's west end (the one warm accent). The evidence room's bare bulb burns a harsh blue white.
- The tube over the file aisle is failing: it stutters now and then (photosensitive safe) and buzzes. The office's ceiling fan turns slowly over the aisle.
- Rain: drops slide on the two office windows and the glass front door; a brown water stain in the ceiling tiles by the windows drips into a small wet pool. The only wet floors are that pool and the wet sheen off the front door's mat (rain walked in); the hall's and the corridor's prints are dry.
- Colours: pale grey green steel desks and cabinets (never dark blue slabs), a paler green grey in the hall, a worn dark carpet square in Mori's corner; the lockers' tops dusty with a crown lip; chair casters are twin wheels.
- Grade `koban/night/*`: saturation 0.9, contrast 1.06, a soft shoulder (-0.06), cold blue green shadows (0.10), a faint cold green on the highs (0.05).
- Sound: a hard room (the kitchen reverb): the tubes' hum through the station, an officer typing slowly at the island beside the base radio's chatter, the handheld radios on the counter, the fan's whir and the failing tube in the file aisle, rain on the windows and the front door's glass, the street beyond it, the evidence room's harsher hum, rain on the nook's tin canopy outside; now and then a filing drawer shut upstairs. Claws click on the vinyl (the tile takes) and go soft on Mori's carpet and the door mat. From Chapter 4 the koban has its own heist bed (`mus_heist_koban`).
- Readability: the `koban_look` shots read 0.13 to 0.50 mean (the alley nook the darkest, the hall the brightest).

### Kurohama Harbor (night storm; look and sound P6-025)

- The washed out storm: slate, wet concrete and rust under a low torn sky, and the warm thing is the lamps. Sodium floods on the poles at the door and the dock's east end, one cold flood on the crane, the boat's work lamp on its mast. The grade `harbor/night/storm` starts from the storm exteriors' row: saturation 0.6, contrast 1.06, a grey slate shadow #46545c (0.04, the usual slate at 0.10 turned the black night navy), sodium highlight #ff9e3d (0.06). A clear or plain rain night (`harbor/night/*`) keeps 0.72.
- The sky: a dome of torn cloud lit from under by the port, warmer to the south, near black high up (procedural, `stormFx.ts`). `backdrop_harbor_night_storm` has no place in the build yet: when it comes it stands on a band in front of this dome, about 7 MB, inside the 256 MB but over the 240 we hold (a task then).
- The shed stands apart: warm lamps, warm walls, a nearly dry floor (only the leaks' puddles shine), seen against the blue black storm through the door. The docks are soaked: the concrete and the deck take the floods as long wet streaks (Medium's cards, High's SSR). The fog is half the storm's, so the dock's lamps read the way on from the door.
- Rain: the typhoon's slant, its box keeps round the camera's height (the deck and the tops are as wet as the floor) and falls on to the sea. Shafts of it in the five outdoor floods; drips off the door's lintel and through the shed's roof.
- Spray: a wave breaks on the lip every 2 to 9 s, a burst of soft sprites thrown up the quay's face and blown out to sea, at a hashed place and strength; the same schedule plays `sfx_wave_slam_dock`, so what you see is what you hear.
- Lightning: the P5-030 method, every 8 to 14 s. No light is added: the floods, the render fills, the shed's panes and the sky dome flare. Display luma step 0.058 to 0.132 over the 8 poses (limit 0.15), nothing near white. The no flashing setting holds it; the thunder still rolls.
- Sound: the typhoon's wind and rain as box beds (full on the docks, thin in the shed), a gust's swell on the zones' clock, the howl 1.2 s before each push, chains on the stacks at each push, a container's door now and then, the rain on the shed's roof and the boat's deck, the swell on the quay, the boat's engine, the ropes groaning, a far ship's horn. The `alley` reverb. Music: `mus_ch5_typhoon_chase` in the storm only (M44's end, M46); M42's plain rain keeps the chapter's bed.
- Readability: every pose reads 0.15 to 0.31 mean, gem values as P6-024 set them.

### The Kurosawa roof (night storm; look and sound P6-032)

- The typhoon under red neon. The sign 黒沢 is the key: its red lies on the wet roof, in the puddles and on wet fur. Its two lights are gem read; the cold fills over the west and middle of the roof and the red fills behind the sign and in Shiro's pocket are render only and lay no specular, so the only hot things on the wet floor are the neon's own. The door's lamp is the one warm thing; the tank's work lamp is cold.
- The grade `kurosawa_hq/night/storm`: saturation 0.94 (the storm's 0.6 kills the red), contrast 1.06, grey slate shadows #46505c (0.04), a touch of the red in the highs #ff5a44 (0.03).
- The floor's mirror of a letter has soft sides, wider than the letter (`KUROSAWA_LOOK.card`): one letter's card alone must not end in a line on the roof.
- With 黒 down the roof must still read. The pocket fill doubles and the over fill lights the fallen panel's back; both follow the letter's light down as it fades. The north half stays red, the south goes dusky.
- The city: blocks with their tops under the roof's edge, small windows, one in seven lit, the street 14 m down with lamp pools and tail lights. Past them `backdrop_city_storm` on a ring, the band from the shore up, fading into the sky dome under its painted bolts, held to 46% so it never outshines the sign. The region's fog does not touch any of it (it closes at about 30 m and left the blocks black).
- Rain: the typhoon's slant, no rings past the roof's edge. Spray: low soft puffs torn off the parapets' coping on the wind, near the camera only, one instanced draw.
- The storm dome stands at 1.5 times the harbor's: at rat height a roof is mostly sky. The parapets and the skylight's kerb keep a low lift of their own under the rain (`concreteLift`), the kerb a lead apron and weep stains, the pane wired glass; the door's rust runs from the pane's frame and the hinges, no two alike.
- Lightning: the P5-030 method, every 8 to 14 s. No light is added: the cold fills, the lamps, the dome and the skyline flare; the neon lights keep their red (`keepColor`), since washing a red light pale stepped the display luma 0.18 at these gains. Display luma step 0.021 to 0.083 over the 8 poses with Shiro in frame (limit 0.15), nothing near white, the gem still. The no flashing setting holds it; the thunder still rolls.
- Sound: the typhoon's wind and rain as box beds over the roof, the gust's swell on the zone's clock, the sign's buzz (loud on the catwalk, gone at the door), rain on the tank, the city under the gap, the antenna's hardware. The `kitchen` reverb stays from P6-027. Music: `mus_boss_shiro_p1` in phase 1, `mus_boss_shiro_p2_layer` over it in phase 2, `mus_boss_shiro_p3_rescue` in phase 3, on `boss:phase` (`bossMix`).

- Readability: the 8 poses at rat height and at the boss arm, 黒 up and down, read 0.108 to 0.206 mean, no WARN. Medium at DPR 2 with Shiro and Tetsu in: 205 MB of 256.

### Flashback era variants (thirty years ago; P4-026)

- Under the sepia every tone sits on the sepia_dark to sepia_light ramp, so darkness never goes black but dark things melt into one brown and pale things into one cream. Keep shapes in the middle of the ramp: pale walls (less soot thirty years ago), plain duller steel, black bags, a dark rat over pale tile.
- Ramen kitchen, past day rain (M24): a high key old kitchen: cream tile, plain scrubbed steel (no brushed streaks: they read as dark wood grain), rain on the window, grey daylight under the back door, the kitten's wicker basket by it, the cook's low step at the sink. A little less exposure than the present day (`past.day` 0.78) keeps the tile and steel off the ramp's top end.
- Back alley, past (M24 day rain, M28 night storm): no junction box, no Denki vent (a whole louvred vent over the old AC pad), no Thread-Line course; older signs (a wooden staff plate, faded tin plates, a rusting enamel sake advert where the junction box will be), an old galvanised dustbin, the kitten basket on the kitchen's stoop east of the door, muddy tyre tracks where the dogcatcher's van stops on the street. By a rainy day the canyon is lifted (`past.day` exposure 1.45) and the walls are paler; by the flood night it is lit by its lamps (sodium door lamp, bulkhead, windows, street lamp) and flooded.
- Den, past night storm (M28): lit by the night's candles and lamps; the fresh flood line is a dull khaki stain (never a pale zigzag). The rising water reads by slow ripples, glints and a pale foam rim along the walls over its dark glossy sheet; the follow fill is halved there so young Tetsu's charcoal fur stays dark in the water.
- Readability: the `flashback_views` shots read 0.16 to 0.55 mean.

## UI

- Dark ink panels with thin neon-cyan borders, slight scanline texture, bone-colored text.
- Typography: Latin "Rajdhani" or "Barlow Condensed" for UI, "Noto Sans JP" for Japanese. Bundle fonts locally (npm @fontsource), no runtime CDN.
- Japanese chapter titles shown large with English subtitle.
- Icons: thick ink outline, flat cel color, consistent 3/4 angle.
- Portraits: ink-and-neon illustrated busts, transparent background, consistent framing (head and shoulders, facing slightly right).

## AI image prompts (for Anmol to run in ChatGPT)

Anmol pastes prompts into ChatGPT image generation and uploads results through the dashboard. Rules for every prompt the art-director writes:

1. Start every prompt with the matching **style anchor** below, then the subject, then the technical tail.
2. Never ask for text, letters, logos or Japanese characters in the image. Add "no text, no letters, no watermark".
3. State the aspect ratio ChatGPT supports: square (1024x1024), landscape (1536x1024) or portrait (1024x1536).
4. For anything that needs transparency, say "transparent background PNG, isolated subject, no shadow on background".
5. Textures must say "seamless tileable texture, top-down orthographic view, flat even lighting, no shadows, no perspective". The ingest step still forces seamless tiling and builds a normal map, so the request does not have to be perfect. Also always add "even detail spread across the whole surface, no single standout feature (no one big stain, crack, rope or patch), uniform brightness edge to edge"; for metals add "no reflections, no highlight bands, matte". A single standout feature or baked-in lighting turns into a visible grid once tiled at 1 m or more (seen on the art bench, 2026-10-07).
6. One subject per image. No grids or sheets (ChatGPT sheets come out inconsistent).
7. Characters: describe the silhouette features from STORY.md every time so portraits stay consistent.

### Style anchors

- **TEXTURE**: "Stylized hand-painted game texture, gritty Japanese urban noir, painterly but grounded, subtle grime and wear, muted colors with deep blue-black shadows,"
- **DECAL**: "Stylized hand-painted game decal, gritty Japanese urban noir, isolated element,"
- **ICON**: "Game UI icon, thick dark ink outline, flat cel shading with one highlight, limited palette (ink black, bone white, neon cyan #2EE6D6, lantern red #E2382B, sodium orange #FF9E3D), slight 3/4 angle, centered with padding,"
- **PORTRAIT**: "Character portrait, head and shoulders bust facing slightly right, anthropomorphic animal from a Japanese neon-noir yakuza story, bold ink linework, ukiyo-e influence mixed with modern neon noir illustration, rim light in neon cyan and magenta, deep shadows,"
- **KEYART**: "Cinematic key art illustration, Japanese neon noir, rain-soaked port city at night seen from rat height, bold ink linework, painterly color, neon reflections in puddles,"
- **BACKDROP**: "Distant city backdrop painting for a game skybox card, Japanese port city, layered silhouettes, painterly, no foreground,"

### Technical tails

- TEXTURE: "seamless tileable texture, top-down orthographic view, flat even lighting, no shadows, no perspective, no text, no letters, no watermark, square 1024x1024."
- DECAL / ICON / PORTRAIT: "transparent background PNG, isolated subject, no shadow on background, no text, no letters, no watermark, square 1024x1024." (portraits may use portrait 1024x1536)
- KEYART / BACKDROP: "no text, no letters, no watermark, landscape 1536x1024."

### ChatGPT workflow (written into the dashboard for Anmol)

Use one ChatGPT conversation per category (textures, icons, portraits) so it keeps the style consistent. Paste the prompt exactly. Download the PNG. On the dashboard click Upload next to that prompt. Done. If a result looks wrong, upload anyway and type a note in the dashboard inbox; Claude will rewrite the prompt.
