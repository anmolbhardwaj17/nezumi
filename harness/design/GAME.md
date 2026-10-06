# NEZUMI: Game Design

Working title: **NEZUMI** (鼠, "rat"). Tagline: *The phones are tapped. The rats are not.*

A browser 3D third-person stealth-adventure. You are Haru, a young sewer rat in the Nezumi-gumi, a rat clan that secretly carries messages for the human yakuza of Kurohama, a rain-soaked Japanese port city where the police have tapped every phone. 50 linear story missions, 5 to 10 minutes each, across 5 chapters.

Read with: `STORY.md` (plot, cast), `STYLE_BIBLE.md` (look), `TECH.md` (how it is built), `VERIFY.md` (how it is proven), `../data/missions.json` (all 50 missions), `../data/regions.json` (the world), `../data/items.json` (dishes, gadgets, cosmetics).

## Pillars

1. **Small in a giant world.** Everything is human-scale; you are 20 cm long. A kitchen is a mountain range. A dropped chopstick is a bridge. Camera sits low, close to the floor. Small details matter because the player is close to them: stickers, cigarette butts, coins, cables, receipts, condensation.
2. **Kurohama noir.** Dark wet nights, neon in puddles, steam, rain. Day and dawn missions exist and feel exposed and quiet by contrast.
3. **Clever, not strong.** The rat wins by sneaking, squeezing, climbing, distracting and gnawing. Combat exists only against other rats and in two boss fights.
4. **Family.** The clan is a found family. Cooking for them, protecting pups, earning your place. The heart of the story is old Tetsu and the white cat Shiro.

## Scope guardrails (hard rules for the builders)

- Desktop browser first (keyboard + mouse, gamepad). Every input goes through an action layer so touch controls can be added later without refactors.
- Linear story. No open world. A **region** is a self-contained playable space; a mission loads 1 to 3 regions and streams between them. Regions are reused across missions with different time of day, weather, start/end points and enemy placements.
- No multiplayer, no accounts, no server. Saves are local.
- Characters are stylized low-poly built in code (no imported rigged models). AI-generated art is only 2D: textures, decals, UI, portraits, backdrops.
- Never block on art or audio. Every asset and sound has a procedural placeholder.

## Core loop

Den (hub between missions: talk, cook, shop, upgrade) -> mission briefing (Ginko) -> mission (sneak, carry, cook, escape, fight) -> results (time, detections, cheese earned, optional objectives) -> back to den. Mission select lets you replay any finished mission.

## Player verbs

| Verb | Detail |
|---|---|
| Move / sprint | Sprint drains stamina and is loud. |
| Sneak | Slow, quiet, smaller vision profile. |
| Jump | Short hop; can jump-grab ledges. |
| Climb | On tagged surfaces only: cloth, cables, pipes, rough wood, rope. Climbable surfaces read visually (fibrous/grippy). |
| Squeeze | Through tagged gaps under doors, between boxes, into pipes. Humans and cats cannot follow. Big rats cannot fit some gaps. |
| Carry | One item in the mouth (capsule, ingredient, coin). Carrying slows you and disables squeeze for bulky items. |
| Gnaw | Hold to chew rope, string, wire, bags, paper. Makes noise in pulses. |
| Push / knock | Push small objects; knock items off ledges to make noise (distraction). |
| Hide | In hide spots: under cloth, in bags, in shoe, behind cans. Hidden = not visible unless searched directly. |
| Squeak (lure) | Short noise you control to pull a guard's attention to a spot. Cooldown. |
| Interact | Pick up, drop, deliver, open drawer, pull lever, use gadget points. |
| Swim | Chapter 3+. Water slows you, currents push you, stamina drains. |
| Hitch | Chapter 5. Grab onto moving vehicles/carts/bicycle baskets at hitch points. |
| Combat | vs rats and bosses only: dodge-roll, bite (light), lunge (heavy, stamina), bash with bottlecap shield (gadget). |

## Stealth model

- **Perception** per AI: vision cone (angle, range), peripheral cone (shorter), light-level multiplier (player in shadow is much harder to see), movement multiplier (moving > still, sprint > walk > sneak), distance falloff, occlusion raycast.
- **Detection meter** per AI fills while perceived; thresholds: `unaware -> suspicious -> investigating -> alert`. Meter decays when you break line of sight.
- **Noise**: every footstep and action emits a noise event with a radius by surface material (tile and tin are loud, cloth and cardboard quiet). Ambient noise (pachinko, trains, rain) masks noise: effective radius is reduced while a loud ambient source is active nearby.
- **States**: idle, patrol (waypoints), suspicious (stop and look), investigate (walk to last known position), alert (chase or call others, humans try to stomp or trap, cats pounce), search (sweep nearby hide spots), return.
- **Being caught**: humans grab or stomp, cats pounce, rival rats fight. Default result is mission fail with fast restart from last checkpoint. Some missions allow escape from alert instead of fail.
- **Readability**: HUD eye indicator per nearby AI (direction + fill), noise ring around player, light gem (how lit you are). Guards bark short lines when their state changes.

## AI archetypes

| Archetype | Notes |
|---|---|
| Human patrol (police, night cook, clerk, priest, exterminator, market worker) | Slow, big feet. Flashlights are moving light cones. Can't follow through gaps. Stomp attack telegraphed. |
| Sleeping human | Wake meter fed by noise nearby. Snores mask your noise. |
| Drunk human | Erratic paths, poor perception, random loud actions. |
| Camera (CCTV) | Rotating vision cone, no movement. Can be disabled by gnawing its cable. |
| Generic cat | Fast, sharp hearing, good night vision, short attention span. Can be distracted by bonito flakes dish buff or thrown food. |
| Shiro (white cat) | Hunter AI: predicts your path, cuts off routes, waits at exits, learns your favorite hide spots within a mission. Used in scripted chases and 2 boss encounters. |
| Rival rat (Dobu-kai) | Same verbs as you, faster on straights, too big for some gaps. Fights in groups of 1 to 3. |
| Crow | Rooftops only. Dive at you in open areas; shadows on the ground telegraph. |
| Boss: Gonzo | Huge brown rat. Charge, slam, junk throw, roar (summon). Arena with environmental kills. |
| Boss: Shiro | Rooftop in a typhoon. Pounce, swipe, ambush from cover, uses wind. Final phase is a rescue, not a kill. |

## Cooking (minigame)

A 30 to 60 second stovetop minigame played on a bottle-cap stove in the den kitchen (and once in the human kitchen).

- A **recipe** is 3 to 5 steps. Step types: **chop** (rhythm: press on the beat markers), **stir** (keep a needle inside a moving green zone), **heat** (hold to raise heat, keep the pot in the sweet band, avoid burn), **season** (timed single press when the meter passes the mark), **plate** (arrange 2 to 3 pieces by clicking the target slots in order).
- Score per step -> overall grade (C/B/A/S). Grade sets buff strength and cheese reward.
- **Ingredients** are collected in missions (carry items). Each dish needs specific ingredients.
- **Dishes** give a buff for the next mission (one active buff at a time). See `items.json`.
- Obaa Miso teaches each new step type the first time it appears (one-line tips, no long tutorials).

## Progression and economy

- **Cheese** is currency. Earned from mission rewards, optional objectives, hidden cheese pickups (3 per mission), cooking grades.
- **Shop** (Obaa Miso's stall in the den) sells cosmetics and some ingredients. **Denki's workshop** builds gadgets (unlocked by story) and gadget upgrades (bought with cheese + parts found in missions).
- **Cosmetics** are visible on the rat in gameplay and cutscenes: sunglasses, gold chain, cigarette (unlit, flavor only), fedora, bandana, haori jacket, eye patch, scarf, and more. Slots: eyes, neck, mouth, head, body. See `items.json`.
- **Rank**: story rank title shown in the den (Pup -> Runner -> Courier -> Made Rat -> Wakagashira).

## Missions

50 missions, linear, defined in `harness/data/missions.json`. Each has: chapter, title, type(s), time of day, weather, regions, start and end anchors, objectives (beats), mechanics introduced, enemies, rewards, target length. The data file is the contract; builders turn each entry into a playable mission with a matching autopilot solution.

Mission types used: tutorial, scavenge, cook, courier (carry a message capsule from A to B unseen), stealth, escape/chase, escort, sabotage, heist, tail (follow someone without being seen), timed run, fight, boss, story (mostly cutscene + light play).

Every mission has: 1 to 3 checkpoints, 3 hidden cheese pickups, 1 optional objective (for example "never detected", "under 6:00", "no gnaw noise"), results screen.

## HUD

- Objective tracker (top-left): current objective text + small step counter. World-space objective marker (subtle, can be toggled off in settings).
- Detection eyes (around screen center) for nearby AIs; noise ring at the player's feet; light gem (bottom-left).
- Stamina arc near the player when not full.
- Carried item icon; capsule icon when carrying a message.
- Active dish buff icon with timer if timed.
- Cheese counter on pickup (fades).
- Interact prompts in world space ("[E] Gnaw").
- Dialogue: bottom subtitle box with speaker name and portrait; voice plays if file exists.
- Minimap: off by default, optional simple top-down outline for large regions.
- Pause menu: resume, restart from checkpoint, settings, quit to den.

## Menus

Title screen (key art, "Continue", "New Game", "Chapter Select", "Settings", "Credits"), Den hub menu (Ginko: next mission, Obaa Miso: shop/cook, Denki: gadgets, Wardrobe: cosmetics), mission results, chapter cards, loading screen with tips, settings (graphics preset low/medium/high, resolution scale, motion blur off/on, volume master/music/sfx/voice, subtitles on/off/size, mouse sensitivity, invert Y, key rebinding, colorblind-safe detection colors).

## Day/night and weather

Each mission sets `time` (night, dusk, dawn, day) and `weather` (clear, rain, heavy_rain, storm, fog). Regions build with a lighting preset per time and add weather layers (rain particles, wet materials, puddle reflections, wind sway, lightning flashes in storms). Flashback missions use `era: "past"` variants with a sepia grade, film grain and different props.

## Audio

Music: ambient lo-fi/jazz-noir loops per chapter, a tension layer that rises with detection, chase and boss tracks. SFX by id from `harness/requests/sfx.json`. Voice lines by id from `harness/requests/voice.json`. Positional audio for AI barks and environment loops. If a file is missing, the game plays a short synthesized placeholder blip (or nothing for voice, with subtitles always shown).

## Accessibility

Subtitles on by default, scalable UI text, colorblind-safe detection indicator option, toggle vs hold for sneak, adjustable camera sensitivity, reduced camera shake, no flashing lightning option.
