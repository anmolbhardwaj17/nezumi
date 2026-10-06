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
- **flashback (era: past)**: day light, sepia LUT, film grain, vignette, slight gate weave, softer bloom.

## Weather

- **rain**: instanced rain streaks near camera, splash particles on surfaces, wet material variant (roughness down, darker albedo), puddles with reflection (cheap: env map + planar for hero puddles on high preset).
- **heavy_rain / storm**: more streaks, wind sway on cloth/lanterns/laundry, lightning flash (optional off in accessibility), thunder SFX.
- **fog**: dense fog, short draw distance, light shafts from lamps.

## Scale and camera

- Player rat is about 0.2 m long (use real-world meters for the world: a door is 2 m tall, a stool seat 0.45 m, a step 0.18 m).
- Camera: third-person, distance 0.6 to 1.2 m, height 0.15 to 0.35 m, slight upward look so the human world towers. FOV 65 to 75.
- Humans are seen mostly from the knees down. Faces only in cutscenes from far below.

## Shapes and materials

- Low-poly with bevels on hero props; flat-shaded is fine for background. No smooth blobby shapes.
- Prefer texture variety over polygon count: grime, labels, wear on edges.
- **Detail density**: within 2 m of the rat, there should always be small things: bottle caps, cigarette butts, receipts, coins, stickers, rubber bands, chopstick wrappers, cables, rust streaks, water drips. This is the "small things matter" rule.
- **Japanese text** (signs, labels, posters, packaging): always rendered in code with real Japanese fonts (canvas textures), never baked into AI images. Use only correct Japanese from `src/data/signage` word lists.

## Characters

- Rats: low-poly, chunky head, big round ears, beady glossy eyes, long segmented tail with verlet physics, visible whiskers (line geometry). Fur by vertex color + a subtle fur-noise texture. Each named rat has a silhouette feature (Tetsu: torn ear + haori, Ginko: silver + earring, Gonzo: huge + gold tooth, Kobu: tiny + bandage).
- Shiro: white, bobbed tail, larger than everything, smooth graceful movement, eyes glow faintly in the dark (emissive, subtle).
- Humans: simple low-poly, mostly legs and feet (shoes are detailed: police shoes polished, cook's rubber clogs, exterminator boots with covers).
- Cosmetics are visible geometry on sockets: eyes (sunglasses), neck (chain, scarf), mouth (cigarette, toothpick), head (fedora, bandana), body (haori, vest).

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
5. Textures must say "seamless tileable texture, top-down orthographic view, flat even lighting, no shadows, no perspective". The ingest step still forces seamless tiling and builds a normal map, so the request does not have to be perfect.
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
