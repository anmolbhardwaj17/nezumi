# NEZUMI: Game Design

Working title: **NEZUMI** (鼠, "rat"). Tagline: *The phones are tapped. The rats are not.*

A browser 3D third-person stealth-adventure. You are Haru, a young sewer rat in the Nezumi-gumi, a rat clan that secretly carries messages for the human yakuza of Kurohama, a rain-soaked Japanese port city where the police have tapped every phone. 30 core story missions plus 20 optional side jobs (held back for now; docs/CORE_30.md), 5 to 10 minutes each, across 5 chapters.

Read with: `STORY.md` (plot, cast), `STYLE_BIBLE.md` (look), `TECH.md` (how it is built), `VERIFY.md` (how it is proven), `../data/missions.json` (all 50 missions: 30 core, 20 side jobs), `../data/regions.json` (the world), `../data/items.json` (dishes, gadgets, cosmetics).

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

**Game wrapper (Anmol, 2026-10-10).** The full flow a player sees: title -> New Game -> Chapter 1 intro cutscene (60 to 90 s, Tetsu narrates, skippable) -> Chapter 1 card -> M01 -> results -> den hub (Ginko briefing card with Start, mission select for replays, Miso, wardrobe, rank) -> next mission. Continue goes to the den hub. A chapter card shows the first time a chapter starts and when it ends. A loading screen with a tip from `src/data/tips.json` shows only when a load takes over 250 ms. The results Next button always points to the next unplayed built mission in story order, never back. The wrapper is built before the rest of Chapter 1 so every new mission lands inside it.

## Player verbs

**Build schedule for moves (Anmol, 2026-10-10):** each traversal move is built just before the first mission that needs it. Chapter 1 (P2): ledge grab and pull up, balance lines, poles and towels, stealth noise. Chapter 2 (P3): cord swing, wall kick and chimney. Chapter 3 (P4): slides and launchers. Region routes and mission solutions use only the moves built by their phase.

**Input rule (Anmol, 2026-10-08):** every action, new or old, works on keyboard, mouse and gamepad, and stays playable with touch later: one action per button, no combos that need several fingers or buttons at once, no long precise holds as the only way. A task that adds an action adds its binding for each device, its prompt glyphs, and keeps a single context button possible for touch.


| Verb | Detail |
|---|---|
| Move / sprint | Trot 1.1 m/s, sprint is a bounding gallop at 2.6 m/s with a speed effect. Sprint drains stamina and is loud. |
| Sneak | Slow, quiet, smaller vision profile. |
| Jump | Variable height: tap 0.20 m, hold 0.50 m. Double jump with a flip adds 0.25 m. Coyote time and jump buffer. Committed jumps with limited air control (Weighty default, 2026-10-09). |
| Ledge grab | Automatic when a ledge top is within reach in the air; pull up, shimmy, drop. |
| Wall kick | Kick off a plain wall in the air; chain up between two close walls. |
| Balance | Run along wires, ropes, chopsticks and pipes without falling while the stick points along the line. |
| Swing | Grab a hanging cord in the air, pump (the stick forward and back with the swing), release (jump) to fly across a gap. Sprint climbs up the cord, sneak down; sneak held at its bottom lets go. |
| Slide | Slide down pipes, gutters and rails; jump off with the speed. |
| Launch | Land on a springy object (spoon on edge, chopstick lever, sponge) to be thrown high. |
| Rear up | Stand on the hind legs to look over things, nose twitching. Quiet, but easier to see. |
| Climb | On tagged surfaces only: cloth, towels, cables, poles, broom handles, pipes, rough wood, rope. Circle around poles. Climbable surfaces read visually (fibrous/grippy). |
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
- **Caught flow (Anmol, 2026-10-10)**: a fail never opens the results screen. The catch animation plays, a quick fade (0.3 to 0.6 s), the rat is back at the last checkpoint with progress kept and control within 2 s of the catch, and a short toast names the reason (Caught, Seen with the capsule, Out of time, Knocked out). The full results screen shows only at mission end, with a Times caught row; each catch counts as a detection for the grade.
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

## Movement feel (mentor, 2026-10-08)

Traversal is a classic 3D platformer rat (reference: Ratatouille, 2007): acrobatic and forgiving, jumping around on the things in the world. Since 2026-10-09 (Anmol) it is also weighty, grounded and cinematic like good third person games (Uncharted, Assassin's Creed, GTA): momentum builds and bleeds off, turns are arcs, the body leans and gathers, jumps are committed. Three presets as data, chosen in Controls, "Movement feel": Weighty (default), Balanced, Snappy (the 2026-10-08 tuning). Stealth stays the core: every high or fast move costs noise or sight. TECH.md "Movement feel" and "Movement presets" are the full contract with every number and how a script measures it; this is the design summary with the same numbers. One body length (BL) is 0.2 m.

| Feel | Target |
|---|---|
| Heroic jump | tap 0.20 m (1 BL), hold 0.50 m (2.5 BL), double jump with a flip +0.25 m, highest reach from the floor 0.86 m with a ledge grab (a 0.9 m counter is not reachable without help) |
| Forgiving input | coyote time 120 ms and jump buffer 150 ms in every preset (invisible forgiveness, not snappiness); the rat visibly reacts to input on the next frame (lean, turn start, weight shift) even though full speed takes time |
| Momentum (Weighty) | trot 1.1 m/s reached (90%) in 0.35 s, gallop 2.6 m/s in about 0.6 s; stops over a short skid (0.22 s from a walk, 0.35 s and 0.3 to 0.5 m from a gallop); sneak stays precise (stops within 3 cm) |
| Turning (Weighty) | arcs: 330 deg/s standing (small steps in place), 300 at a trot, 180 at a gallop (about 0.8 m radius); a reversal at speed is a skid-turn (0.5 to 0.65 s to half speed the new way) or a quick pivot at a trot, never an instant flip |
| Weight in the body | bank into turns (up to about 20 degrees at a gallop), lean on speed changes, a short gather before running and jumping (a jump leaves at most 50 ms after the press), landing impact and a brief recovery scaled by fall height, tail and ears follow through, the spine chain carries it |
| Air (Weighty) | committed jumps: air control 25 to 35% of the ground, a full reverse takes 0.4 to 0.55 s from a trot; heights and long jump ranges unchanged |
| Long jump | 1.0 to 1.3 m at a sprint, 1.5 to 1.9 m with the double jump, never 2.2 m |
| Falls | squash under 0.6 m, roll up to 2.5 m when moving, hard landing (0.7 s stun) up to 6 m, knocked out above 6 m (restart at checkpoint) |
| Traversal | balance lines 0.8 m/s (1.4 sprint), poles and towels up 0.55 m/s, cord swing to a 65 degree arc in 3 s, slides 2.5 m/s, launchers throw 1.1 m up, ledge pull up 0.35 s, wall kick gains 0.15 to 0.30 m |
| Camera | slight lag on speed and direction changes (never on look input), FOV widening 62 to 68 degrees at speed (68 is the cap), small rotation shake on hard landings and impacts (off with the Camera shake setting); lookahead 0.12 to 0.30 m, auto follow behind after 1.5 s with no look input (Off, Gentle, Strong; default Strong), look input always wins, no vertical bob for jumps under 0.6 m, pulls back 0.7 to 0.95 m at a sprint; lens 62 degrees (about 58 in tight spaces, at most 68 sprinting); never closer than 0.3 m to the rat, walls in the way are dithered (P2-071) |
| Stealth cost | landing noise 0.1 + 2.0 x sqrt(fall height) m on tile times the surface (cloth 0.25, metal 1.4), roll x0.7, soft (sneak) x0.6, hard x1.5; gallop steps 3.0 m; launcher 2.0 m; humans see only up to 20 degrees above eye level until they hear something 1 m or more above their feet, then they look up for 4 s |

## Rat anatomy (mentor, 2026-10-08)

Every rat is a skinned mesh on a real bone rig generated in code, with the smooth fur look of P1-026 kept. One rig serves Haru, Tetsu, Ginko, Kobu, the pups, Gonzo and the Dobu-kai, each with its own proportions from `RatParams`.

| Part | Target (Haru, scale 1) |
|---|---|
| Bones | skull, jaw, 2 neck, 6 spine (5 is the floor), 2 shoulders, hips, front legs 3 bones each (upper arm, forearm, hand-like paw), hind legs 4 bones each (thigh, shin, long foot, toes), tail 12 bones (10 is the floor) as the spine's continuation, ears; 64 bones at most |
| Skin | 4 influences at most per vertex, weights sum to 1; a 30 degree bend of any spine bone stretches no triangle edge to more than 2x its rest length |
| Shape | low slung pear body: back height 0.06 to 0.075 m, belly 0.02 m or less off the ground at a walk; hips at least 1.4x as wide as the shoulders; pointed snout; big round ears 0.022 to 0.03 m tall; big round very dark glossy eyes with white catch lights (Anmol 2026-10-09: cute and happy, never red); 8 or more whiskers per side, 0.035 to 0.05 m long; no blob shapes, no cone legs |
| Paws and feet | front paws hand-like (4 fingers and a thumb nub); hind foot at least 1.6x the front paw length and planted flat in stance |
| Tail | one smooth tapered tube, 0.9 to 1.1 BL long, tip radius 20% of the base or less, pinkish with a fine ring texture, no beads, driven by the verlet sim through the 12 tail bones |
| Budget | 60k triangles and 3 draw calls per rat at most |
| Trot walk | diagonal pairs (left front with right hind) move together, within 10% of the cycle |
| Gallop | bounding: the back flexes and extends every stride, summed spine pitch from 35 degrees or more arched to 10 degrees or more extended (range 45 degrees or more) |
| Feet | foot IK: a planted foot slides 0.5 cm or less per step at walk and trot (1.0 cm in the gallop), on flat ground, a 20 degree ramp and a field of 2 cm steps |
| Spine in turns | at a 3 rad/s turn while running the spine yaws 25 degrees or more in total toward the inside, each of the middle 4 spine bones 3 degrees or more; walking at 2 rad/s, 12 degrees or more |
| Spine in moves | bunches (flex 20 degrees or more) before a jump without delaying it and on landing, arches when sniffing and jumping, stretches when running and reaching, curls and flattens in a squeeze (body about 0.06 m tall or less, never by squashing the mesh; decisions.md P2-056), follows the surface on walls, pipes, poles and wires |
| Head | head and neck turn on their own toward sounds and points of interest within 2.5 m: up to 75 degrees yaw and 40 degrees pitch, 90% of the way within 0.3 s, while the body keeps its course |
| Tail balance | swings to the outside of turns (15 degrees or more at 3 rad/s), lifts 15 degrees or more at a jump apex, counters a lean on a balance line (opposite sign, 10 degrees or more for a 5 degree lean) |
| Rear up (new verb) | hold `rear`: on the hind legs, eye height from about 0.055 m to 0.15 m or more within 0.35 s, nose twitch 6 to 10 Hz, the camera rises to see over a 0.12 m obstacle; no noise; a guard sees a reared rat 1.3x as easily; any move input drops out of it within 0.2 s |
| No interpenetration | in every gait phase and clip frame, limb points stay outside the torso field (no deeper than 3 mm) and paws stay above the ground (no deeper than 2 mm); the tail lies on the ground and never sinks into it (no deeper than 1 mm), on flat floor, ramps and steps |

Verification: frame sequence shots (6 frames, side and three quarter) of walk, run, jump, land, climb, wire balance, squeeze and rear up; foot slide and spine angles measured by script in `rat_lab` and `move_course`.

## Traversal routes in every region (mentor, 2026-10-08)

Every region gets traversal routes that give alternative stealth paths: shelf runs, balance lines (wires, cables, ropes, chopsticks, pipes), poles and towels to climb, cords to swing on, gutters and rails to slide, and launch points. Rules for region builders and planners:

- Each region has at least 2 routes off the floor that connect its main anchors, each using at least 2 different traversal moves, and each a real choice: quieter or out of sight but slower, or faster but louder.
- Use the reach rule: from a flat floor the rat reaches 0.86 m at most, so counter height (0.9 m) needs a climb, a prop step, a launcher or a balance line. Gaps over 2.1 m force a route.
- High routes are safe from a guard's eyes until the rat makes noise above him (guards look up). Put loud surfaces (tin, steel) on some high routes so landing choices matter.
- Every route is drawn in the region's notes (anchor names, which moves), has at least one shot from rat height, and is used by at least one autopilot solution or route scenario so it is proven traversable.

## Chapter 2 systems (planner, 2026-10-20)

The design contract for the systems Chapter 2 adds. Numbers are starting values: a builder may tune them, records the change in decisions.md and keeps this table in step.

| System | Contract |
|---|---|
| Health | Haru has 3 pips (Onigiri Bite gives +1 for the next mission). Bites, lunges, gas and grill heat take 1 pip each. One pip comes back after 10 s with no damage. At 0 the rat is knocked out: the caught flow with the toast "Knocked out", back at the last checkpoint with full pips. HUD: pips next to the stamina arc, shown only while not full or in a fight. |
| Dodge | `dodge`: a 0.35 s roll about 0.6 m along the stick (backwards with no stick), no damage for its first 0.25 s, 15 stamina, noise 0.8 m times the surface. |
| Bite | `attack` tap: a quick bite 0.12 m ahead, 1 damage, staggers a rat for 0.4 s. |
| Lunge | `attack` pressed within 0.3 s after a dodge ends, or while galloping: a 0.7 m dash bite, 2 damage and a knockback, 30 stamina, 0.5 s recovery on a miss. Both ways are one button at a time (input rule), so touch needs no combo. |
| Dobu-kai rats | Same rig, bigger (`dobu` variant). Walk 1.0 and run 2.8 m/s (faster than Haru on straights), hop up 0.25 m, drop up to 1 m. They never squeeze (too big), never walk balance lines, never climb poles, towels or cords, never swing. Fight: circle at 0.35 to 0.5 m, telegraphed bite (0.35 s rear back and a squeal) and lunge (0.6 s crouch), only one of a group attacks at a time, 3 health (the thief 2), a beaten rat runs off. |
| Tail and lose | A tailing rat keeps 3 to 5 m behind on Haru's trail. It loses Haru when it has not seen him for 5 s and has no path to his last seen spot (a squeeze gap, a high route, a bicycle line). |
| Pups (group escort) | 4 pups follow in a line on Haru's trail. A squeak calls every pup within 6 m. Sneaking or standing still for 1.5 s makes them sit and wait. Pups walk, squeeze and hop 0.15 m only. A pup in gas runs back to its nest (gather it again); a pup grabbed by an exterminator is lost to the van. The mission fails only when all four are lost. |
| Gas clouds | Drifting volumes (radius 0.6 to 1.2 m, 0.1 to 0.3 m/s, 12 to 20 s). Inside, Haru holds his breath: stamina drains 25 per s and does not refill. At 0 he coughs (noise 2.0 m) and loses 1 pip every 1.5 s. |
| Heat zones | Grill fronts and charcoal boxes: 1 pip after 0.6 s inside, then every 1.2 s, with a shimmer and glow cue so they read before you touch them. |
| Smoke cover | Grill smoke volumes: sight through smoke counts x0.25 for every AI. Hearing is unchanged. |

As built (P3-007): gas drains 0.25 of a full stamina bar a second (25 of 100), so a full bar lasts 4 s; the first cough and pip come the moment it is empty, then one every 1.5 s while Haru stays in; out of the cloud the bar refills as usual. A sprayed cloud is clamped to the ranges above; a region's standing leak may keep its own size and never end. Heat counts from the step the feet go in. Smoke counts for the guards, CCTV cameras and cats (any ray through a smoke volume); gas clouds do not block sight. Pups in a cloud get `gas:contact`.
| Noise windows | A masking zone can follow a schedule. Gadoshita trains pass every 45 s (+-5) with a 2 s warning (rumble build and a light band) and a 6 s window at masking 0.2. Loose things near a pillar can fall in the shake. The noise ring shows the masked radius in its own tint. |
| Steel balls | Pachinko balls are a seeded sim like the clutter. A knocked ball box spills about 40 balls (noise 3 m, and staff go to sweep it up for about 8 s, seen or heard, masking ignored). Running over 3 or more balls slips the rat (0.5 s, noise 1.2 m); sneaking over them is safe. |
| CCTV camera | A fixed camera sweeps +-45 degrees every 8 s: 30 degree cone, 4 m range, light and occlusion like a human, its own HUD eye and floor cone. Alert calls the nearest staff to the spot. Gnawing its cable (2.5 s) turns it off for the mission. |
| Thread-Line | `gadget` once owned (M18). Hook points (`hooks` in a region) show a prompt within 3 m and in front with a clear line: the line fires in 0.15 s and Haru swings from the hook as on a cord (length 0.4 to 2.0 m, the cord swing rules), jump releases. Zip lines (`zipLines`, a sloped laundry line or cable, at least 5 degrees): `gadget` under or on the high end hangs Haru under it and he slides down at up to 2.5 m/s; jump or `gadget` drops off. Zip whirr noise 0.6 m. |

As built (P3-013, combat verbs): numbers above, in `MOVE.combat` and TECH.md "Combat". Ground only. The dodge keeps Haru's heading (a barrel roll over to the side the stick leans) and dodges hits only, not gas or heat. Attack during the roll is kept and lunges the moment the roll ends. A lunge needs 30 stamina (with less it is a bite) and turns onto a rat target within 1.0 m and about 35 degrees of the facing. A missed lunge leaves a 0.5 s opening with no dodge. Attack does nothing while a human or a cat is within 1.2 m and nearer than any rat. Bindings: dodge X, Mouse 4, RB; attack left mouse, B, RT. Noise: dodge 0.8 m, bite 0.3 m, lunge 0.8 m, times the surface (kind `scuffle`). The debug sparring sack on `move_course` takes hits until the Dobu-kai rats (P3-014) do.

As built (P3-014, Dobu-kai rats; numbers in `src/actors/dobu/tuning.ts`): a rat circles in the band and asks its group for the attack token once its own seeded cooldown (1.1 to 1.8 s) is out; the next rat may take it 0.8 s after a strike ends. The bite snaps 0.2 m in 0.15 s, the lunge dashes 0.5 m in 0.3 s; both go straight along the heading the telegraph ended on (a dodge takes Haru out of the line) and stop the moment the snout meets him. A rival bite or lunge costs Haru 1 pip. A bite stuns a rival 0.4 s, a lunge 0.6 s with a knockback; a hit cuts its telegraph and gives the token back. A beaten rat runs off for 4 s and is gone. Rivals see 6 m in a wide cone (all round within 1 m) with a clear line; one that sees Haru crawl into a squeeze gap, or whose only way to him is one, waits at its mouth (`too_big`) and loses him after 5 s unseen (the lost bark), then walks home. The grunt's barks are the CH2 `dobu_grunt` lines (alert, fight, hurt, lost, back to work). Debug region `combat_lab` and mission `FIGHTLAB`.

As built (P3-015, tail, lose and the thief chase; numbers in `src/actors/dobu/tuning.ts` `tail` and `thief`, rules in `chase.ts`): a tailing rat walks Haru's own trail and keeps its gap along it (seeded 3.8 to 4.5 m, so the straight distance stays over 3 m round a corner), at his speed plus a pull to its gap; it stops when he stops, never attacks, and watches him. Out of sight for 1.5 s it closes in along the trail at a walk. It never follows a squeeze (too big), a balance line, a climb or a jump over 0.25 m: it waits 0.3 m short of it. The spot it knows he went to is his trail's end, so "no path to his last seen spot" means the trail on from it goes through something it cannot do (or it got there and he is gone): 5 s unseen then, it gives him up (`rival:lost`), taunts and walks home for good. The thief runs an authored route (runs, hops and drops, the capsule in his mouth): a full run while Haru is within 2.5 m along the route, slowing to 0.8 m/s by 5.5 m behind; more than 8 m behind for 6 s is `thief:lost` (he runs on flat out); the route's end is `thief:goal` and he is gone. Lab: combat_lab's pole course and pallet, scenarios `rival_tail` and `thief_chase`.

## Chapter 3 systems (planner, 2026-10-21)

The design contract for the systems Chapter 3 (P4) adds for the core missions M22, M23, M24, M26, M27, M28 and M30. Numbers are starting values: a builder may tune them, records the change in decisions.md and keeps this table in step.

| System | Contract |
|---|---|
| Slides and launchers | P2-064, TECH.md "Traversal" rows. First uses: rooftop gutters (M22) and the sento drain channel (M26). As built: gutters and rails ride down (2.5 m/s within half a second, cap 3.2, sneak brakes to 1.0, the stick leans across a gutter, jump off with the speed, a run out at the bottom); the spoon launcher is a serving spoon on the edge of a block under an iron weight: land in its bowl from a jump, or jump standing in it, and it flicks Haru 1.1 m up and its throw on (0.8 m for the course spoon). Region builders place one with `spoonLauncherAt` and list it in `launchers`. |
| Wet tiles (slippery floor) | A floor collider flag `wet`. Grip x0.35: a walk stops over 0.3 to 0.5 m, a gallop over 0.9 to 1.3 m. A gallop stop or a turn over 90 degrees at 1.6 m/s or more slips: 0.5 s slide, splash noise 1.2 m. A landing from over 0.3 m slides 0.3 m on. Sneak is always safe (stops within 0.08 m). Steps on wet tile sound like water (x1.1 of tile). As built (P4-004, `wetTiles.ts`): the side grip is x0.35 and the stop brake x0.27 (x0.35 gave a 0.27 m walk stop, under the 0.3 floor); the slip is a 0.5 s stun whose slide slows at 3.6 m/s2 (clip `slip_wet`, a 1.2 m splash), no new one for 0.3 s after. Measured on the move_course wet lane (Weighty): walk stop 0.38 m, gallop stop 1.03 m, sneak stop 0.01 m, slip 0.5 s, landing slide 0.27 m, steps x1.10. |
| Steam cover | Steam volumes use the smoke cover rule: sight through steam x0.3 for every AI, hearing unchanged. Bath steam swells and thins on a 10 to 16 s cycle so cover comes and goes. As built (P4-004): a smoke volume with a `steam` cycle (`SmokeVolume.steam`); the wave is full cover over 44% of each cycle and none over 30%, the sight factor eases from x1 to x0.3 with it and the volume shrinks to 0.75 of its radii as it thins. Measured (steam_lab, the move_course steam booth): a guard 2.55 m off sees a walking rat at 0.127 a second in clear air (suspicious at 2.7 s) and at 0.038 through the thick steam (his meter 0.13 after 4 s). |
| Slow gnaw | A `delicate` gnawable (Mori's page). Gnawing fills progress at 0.25 per s and a tear meter at 0.5 per s; with gnaw released the tear meter cools at 0.6 per s. Taps and short holds both work (input rule). A full tear meter tears the page: the page still counts, the optional fails. Gnaw noise x0.5. A two bar meter shows at the prompt. As built (P4-004): `Gnawable.delicate` ignores its `time` (4 s of teeth); a full tear meter emits `gnaw:torn` and finishes it on that step (`gnaw:done {torn: true}`, `onDone({torn})`): the page comes free torn. The two bars sit on top of the Gnaw prompt. Taps of 0.3 s with 0.4 s rests get it out whole in about 9 s; a hold tears it at 2.0 s. |
| Sleeping humans | Bathers dozing in the bath or on the changing room bench use the WakeMeter with a human tuning: a walk at 0.6 m stirs, a sprint within 2 m or a knock within 3 m wakes. A woken sleeper sits up and looks round for 6 s with a 4 m seated cone; seeing Haru he shouts (noise 4 m) and the attendant comes to the spot. Then he dozes again. A snoring sleeper masks noise to 0.6 within 1 m. As built (P4-015, `src/actors/ai/sleeper.ts`): a sleeper is a guard spawned with `sleep` (his seat): stir 0.45, wake 1, drain 0.1 a second; a heard noise adds `WAKE_GAIN` x proximity x 2 x its loudness (radius / 1.4), so a gallop step counts about twice a walk step; a knock heard within 3 m wakes at once; the masking is at the noise source: a noise made within 1 m (on the floor plane) of a snoring sleeper carries 0.6 of its radius to every human, the sleeper too; asleep and stirred he snores, awake he does not. Awake: the seated cone (60 degrees, 4 m, eyes 0.74 m over the seat, a quick startled fill 3.2), he looks round; his sight meter at 0.3 is the shout (his alert bark, a 4 m `shout` noise from `human:<id>`, `detected`), and the nearest awake human who does chores (an attendant first) is sent to the spot; after the 6 s look he dozes off. Measured (sleeper_lab): a walk passing 0.6 m stirs him to 0.53 (no wake); a sprint passing 1.8 m wakes him (the step 2.07 m off). |
| Crows (day only) | Circle 6 to 10 m over open roof. A crow sees Haru in the open (no cover within 0.6 m overhead) within 8 m across; it locks on for 1.2 s, then dives. Its shadow on the roof grows for 1.0 s before the hit (the telegraph). The hit lands on a 0.35 m circle at the spot locked 0.4 s before impact: 1 pip and a 0.5 m knockback, the carried item dropped. Cover or a dodge breaks it. 4 s cooldown per crow. At night crows roost; M30 uses a scripted swoop only. As built (P4-006, `src/actors/crow`): the numbers above in `CROW`; the circle is 4 m wide at 7.6 m (a 0.5 m bob); the lock drifts the circle over the rat and drops it to 6.6 m; the dive is a stoop that closes over the spot early and drops late; a dodge counts any time in the dive (the spot keeps following until the aim, so the roll alone may not leave the circle); the pip goes through the damage API (a dodge's invulnerable window still blocks it); the knockback runs along the dive on the floor and stops at walls; the shadow is a crow silhouette (faint under a circling crow; in the dive it grows, darkens and sharpens on the spot, the 0.35 m ring dark from the aim). Roost means time `night` (dusk and dawn crows fly). |
| Wind gusts | Gust zones at roof gaps and on cable bridges: a gust every 6 to 9 s (seeded), a 1.0 s warning (laundry snaps, a whistle, dust streaks), 2.0 s of push at 0.6 m/s along the zone's direction on the ground and a lean on a balance line that the stick must counter. Galloping on a line in a gust throws Haru off; sneaking or standing still holds. A gust masks noise to 0.5. As built (P4-005, `src/systems/gusts.ts`): zones are boxes (`BuiltRegion.gusts`) on the region clock; the push eases in and out over 0.12 s; a sneaking rat on the ground braces (no push) and the push alone never carries the feet over an edge (the claws hold at the rim); on a line the gust leans the body up to 0.32 rad downwind and fills a tip meter: a gallop is thrown off downwind in about 0.3 s, a walk that does not lean into the wind (the stick 30 to 70 degrees off the line, upwind) after about 1.5 s, sneaking or still never. The cloth near a zone snaps through the warning and leans in the push; dust streaks run along the wind; the whistle is `sfx_gust_whistle` (placeholder). |
| Throwables | One `throw` button (bound on keyboard, mouse and gamepad, one press, no hold). It lobs the ready throwable along the camera forward to the floor under the screen centre, clamped 1 to 4 m; a faint landing marker shows while one is ready. The ready one is set in Denki's workshop (a pouch slot apart from the gadget slot) or by the mission. Pepper pellet: 2 per mission, a 0.6 m puff for 3 s; any human or cat in it, or entering it, sneezes and is blind for 3 s (Shiro too: he loses his lock and searches). Blind means no sight and no close senses: the detection meter gains nothing from seeing the rat, even at his feet. Hearing stays on (P4-039): a walking rat still fills the meter, so sneak past. Throw noise 0.3 m, puff 1.0 m. Firecracker: 1 per mission, 2.5 s fuse, bang noise 8 m that ignores masking; every human and cat that hears it goes to look at the spot, sleepers wake. As built (P4-007): `throw` is T, the middle mouse button and the pad's D-pad up (rebindable); the aim is the follow camera's centre ray, so tipping the camera down throws nearer; the marker is a soft pale spot with a ring (and the pellet's 0.6 m ring). The pouch is save v7 `gadgets.pouch`, set in Denki's workshop under Pouch (an empty pouch takes the first throwable owned, so it is never empty once one is); `MissionDef.throwable` lends one for a job. Throws left are per job: full at a mission start and at every checkpoint restart; Denki's Third pellet makes it 3. No throws in the den hub, while carrying, hiding, climbing or swimming. A blind human stands where he is (he still hears); a blind cat loses the rat. The bang sends a man on a 4 s look 0.6 m short of the spot (not while he chases or searches). Measured (throw_lab): the cook blind 3.0 s with sight rate 0 while the rat walked into the light 0.9 m in front of him; two guards 4.9 to 5.0 m off walked to the spot; the cat 1.8 m off woke. |
| Shiro (hunter) | White bobtail cat on the cat rig. Walk 1.0, run 3.2 m/s (faster than Haru's 2.6 gallop, so escapes need routes). Jumps up 1.0 m, leaps gaps up to 1.8 m, drops 3 m, walks ledges 0.06 m wide or more. Never squeezes (under 0.07 m), never climbs poles, towels or cords, never swings, never walks wires, cables or ropes: those are Haru's escapes. Sees 8 m in a 120 degree cone, light floor 0.15 (good night vision), hears 1.5x. States: stalk (shadows Haru at 4 to 6 m out of his view, silent), ambush (waits crouched at the region ambush spot that watches the next exit on Haru's predicted route, when he can reach it 1 s or more before Haru), chase, pounce (0.45 s crouch and wiggle tell, a leap up to 1.4 m, a catch within 0.12 m; 0.8 s recovery on a miss), search (the last seen spot, then hide spots ordered by how often Haru used them this mission), lose (no sight for 6 s and no path he can follow to Haru within 4 m). His tell: a white tail flick and the faint tick of his stuffed bell within 2 m. A pounce that lands is a catch (the caught flow). As built (P4-008): the body, the gaits and the moves (walk 1.0, run 3.2, stalk 0.45 m/s, jump up 1.0, leap 1.8 shrinking to 0.3 m of climb at 1.8, drop 3.0, ledges from 0.06 m) on the cat nav (`catNav.ts`); the senses and states are P4-009. |
| Tail a human | A tail meter for M27. Green while Haru is 4 to 12 m from Mori and has seen him within 3 s. Amber when farther than 12 m, unseen 3 to 6 s, or closer than 4 m. Red when farther than 16 m, unseen over 6 s, or within 3 m in his view. Red for 5 s is the fail "Lost him"; Mori's own detection meter reaching alert is the fail "Seen". Every 15 to 25 s Mori stops and looks back (a 1 s tell: he slows and turns his head first). As built (P4-013, `src/systems/tail.ts`, `src/actors/ai/tailWalk.ts`, `src/actors/ai/tailTracker.ts`): a tailed man is a guard spawned with `tail` (`HumanSpawn.tail`): he walks his route once at his pace; the seeded schedule (15 to 25 s of walking, the tell its last second: down to 0.45 of his pace, the head 0.95 rad over a shoulder) stops him for 3.6 s: he turns round and looks back along the street, then walks on; noticing the rat (meter 0.3) he stops and faces the spot until he calms (under 0.2), and the schedule waits; he never chases. "Has seen him" is a clear line from the rat's eyes to his chest within 30 m; "in his view" is inside his central cone (40 degrees for Mori) with a clear line from his eyes. The meter is the HUD's eye with three bands under the objective tracker (the word under it, and the seconds left while red). A hand over: at his last point `tail:end` carries `handover`, the meter pauses and survives the region change until he is spawned again. Fails go out as `mission:event` `tail_fail` (`why` lost or seen); a mission fails with `tail_lost` ("Lost him") or `tail_seen` ("Seen"). Measured (tail_lab, test_street_long at dusk): following 7 to 9 m back for 30 m stays green through a look back (the bot standing still at 7.9 m); standing still, amber at 12.01 m, red at 16.01 m, the fail 5 s later; walking about in front of him, red in_view at 2.95 m and alert (fail seen) within a second. |
| Crowds | Pedestrians walk sidewalk lanes both ways at 1.2 to 1.5 m/s, 4 to 8 at a time. Low attention (perception x0.5, notice only within 1.5 m, rarely look down). A rat in a walker's footpath is kicked aside 0.4 m (noise, no catch) unless it moves. A pedestrian who notices Haru shrieks (bark and noise 4 m), which a nearby guard or Mori hears. They never chase. As built (P4-013, `src/systems/crowd.ts`, `src/actors/crowd/crowd.ts`): a region lists sidewalk lanes (`BuiltRegion.crowd`, ends in a doorway or round a corner, out of sight); walkers are dealt round the lanes in turn (both ways), spread at least 2.2 m apart, seeded speeds 1.2 to 1.5 m/s, the looks customer, shopkeeper and the waiter (staff, bare hands); at a lane's end a walker waits 0.6 to 3.2 s out of sight and comes back at its start. The `pedestrian` senses: x0.5 of an officer's fill, nothing past 1.5 m (`noticeRange`), a light floor of 0.3 within that (a moving rat at arm's length is not lost in the dusk), the human gaze band (blind round his shoes). The kick: a rat within 0.45 m ahead of his feet and 0.2 m of his line, on the floor and in the open, goes 0.4 m to the side away from his line over 0.2 s (a 1.2 m scuffle noise, never a catch), unless it moves out of the path at 0.3 m/s or more. The shriek: his meter at 0.3: his alert bark (`CH3_bark_pedestrian_alert`), a 4 m lure noise at the rat's spot (guards and a tailed man hear it, other humans' steps they still ignore), he stops 1.4 s staring, then walks on; not again for 10 s. Walkers cast no shadow map shadow: a soft contact shadow each (one instanced draw). Measured (crowd_lab, crowd_perf): the kick moved the rat 0.40 m; a walker catching up on a rat walking 0.4 m off his lane under a dusk lamp (light 0.33) shrieked about 2 s in, and an officer 3.3 m off walked to the spot; eight walkers and an officer on test_street at Medium, DPR 2: 225 draw calls, 429k triangles, 60 fps. |
| Young Tetsu (flashbacks) | `play_as: young_tetsu` swaps the player rat for the `young_tetsu` variant (sleek dark grey, both ears whole) with the same moves and numbers. No gadgets, no throwables, no cosmetics, the save's loadout untouched. Era `past` regions, the sepia grade with film grain, a "Thirty years ago" card at the start, the flashback music state, old Tetsu narrating. As built (P4-010): the player is built as the mission's rat at each of its loads (`MissionDef.playAs` or `play_as`), and Haru is back on the first load after it (the save is never written); the card (三十年前, chapter card style in sepia) shows after a fresh start's load, before the objectives start, never on a restart; subtitles name him "Young Tetsu". |
| Kitten follower | Young Shiro (`kit_shiro`, a tiny white kitten with a bell on a red string) follows young Tetsu on his trail 0.35 to 0.8 m behind at up to 1.1 m/s, walks and hops 0.15 m only. Its bell jingles on every step (noise 0.6 m times the surface; the old cook hears it). Standing still 1.0 s makes it sit (quiet). If Tetsu gets more than 3 m ahead it mews (noise 1.5 m) and sits. In a hide spot with Tetsu within 1 m it hides too. An adult who sees the kitten walks over to look and the kitten bolts back to its basket (fetch it again); an adult who sees Tetsu is a normal catch. As built (P4-011): it never climbs, squeezes, balances or swings and hops at most 0.6 m on; its top speed is Tetsu's walk, so it falls behind a sprint and waits at a hop's take off while he stands where it lands; the bell rings every 0.12 m it walks (0.42 m on wood, 0.15 m on cloth); left behind it mews again every 4 s and comes when Tetsu is back within 1 m; the adult walks to 0.55 m short of where it sat and looks 3 s; Tetsu within 0.45 m of the basket fetches it out. |
| Swimming (basic) | Water deeper than 0.08 m floats the rat: swim 0.55 m/s, sprint 0.8 m/s for 15 stamina per s, and stamina drains 6 per s while swimming. At 0 stamina he slows to 0.3 m/s and loses 1 pip every 2 s. No jumps while swimming: he climbs out onto an edge up to 0.12 m over the water or onto a climbable. Flow zones push him. Stroke noise 0.6 m (water). Carrying a pup: swim x0.8. As built (P4-012): the feet ride 5 cm under the surface (the back at the waterline, the head up) and he stands again where the floor comes within 6.5 cm of the surface; sprinting costs 15 a second instead of the 6, not on top; the stamina never refills in the water; strokes come about every 0.42 s and only a moving stroke (over 0.12 m/s) makes noise; a jump does nothing; the climb out is the ledge pull up onto the edge, only pushed into square on. A pup is carried by the scruff with the carry verb (a bulky item: no squeeze, a roomy hide only), never dropped in the water, and Haru holds his head up while he carries one. Measured on the move_course swim pool (move_feel rows `swim_*`). |
| Rising water | M28's den floods on the mission timer: the level rises from the floor to 0.45 m over 4:30, drowning the floor islands in order, with a water line mark on the wall that the player can read. The shrine dais is above it. The timer reaching 0 with pups left is the fail "The water took them". As built (P4-012): a `WaterLevel` the region lists (`BuiltRegion.risingWater`) and a mission drives on the bus (`water:rise` with its timer's time); the islands are Tetsu's tatami, the stove step, the stall, the stove and the bench (the past's crate bench is 0.30 m), each going under (`water:island`) when the level is 5 mm over its top; the chest (0.47), the pantry (0.53) and the dais (0.70) stay dry. The mark the player reads is a pale scum line with a wet band on the walls at the water. Debug `region('water', {level})`. |
| Gravel | The loudest surface: step noise x1.8 (metal is x1.4). Stone paths x0.8 and torii bases (wood) give quiet ways round it. As built (P4-014): `SURFACE_INFO.gravel.loud` 1.8; the shrine priest hears x1.25, so a walking rat on gravel is heard 3.15 m off (on stone 1.4 m); measured in priest_sweep: a gravel step 3.02 m away turns him, tile steps 3 m away never do. |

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
  As built (P3-018): a Workshop spot at Denki's bench in the den hub (once a gadget is owned or a part found) opens a page with the cheese, the parts held, Denki's line, the owned gadgets (icon and help) and, per gadget, its numbers, its upgrades and the gadget slot. The Thread-Line's Long line (hook range 3 m to 4 m) costs 30 cheese plus M18's spring, LED bead and wire coil (missions.json `reward.parts`).
- **Cosmetics** are visible on the rat in gameplay and cutscenes: sunglasses, gold chain, cigarette (unlit, flavor only), fedora, bandana, haori jacket, eye patch, scarf, and more. Slots: eyes, neck, mouth, head, body. See `items.json`.
- **Rank**: story rank title shown in the den (Pup -> Runner -> Courier -> Made Rat -> Wakagashira).

## Missions

50 missions defined in `harness/data/missions.json`: 30 core missions form the linear story (`core: true`); 20 are side jobs held back for now (`core: false`, `side_after` names the core mission after which they unlock on Ginko's board once built and marked `side_ready`). Each has: chapter, title, type(s), time of day, weather, regions, start and end anchors, objectives (beats), mechanics introduced, enemies, rewards, target length. The data file is the contract; builders turn each entry into a playable mission with a matching autopilot solution.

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

Every region also gets the look and life layer (baked light, AO, a colour grade, light shafts, drips and steam, flicker, wind, small creatures, loose clutter, glare) and its sound (ambience, reverb, occlusion, claw foley): STYLE_BIBLE.md "Look and life standard (P2B)" and the one pass checklist in TECH.md "New region checklist: look and sound". None of it changes stealth.

## Audio

Music: ambient lo-fi/jazz-noir loops per chapter, a tension layer that rises with detection, chase and boss tracks. SFX by id from `harness/requests/sfx.json`. Voice lines by id from `harness/requests/voice.json`. Positional audio for AI barks and environment loops. If a file is missing, the game plays a short synthesized placeholder blip (or nothing for voice, with subtitles always shown); ambience, claw foley and music have procedural placeholders. The mix, reverb spaces, occlusion, foley surfaces and music states: TECH.md "Audio standard".

## Accessibility

Subtitles on by default, scalable UI text, colorblind-safe detection indicator option, toggle vs hold for sneak, adjustable camera sensitivity, reduced camera shake, no flashing lightning option.

No difficulty options and no rat sense ability such as Whisker Sense (Anmol, 2026-10-10): the guard vision cone on the floor, the HUD eyes, the noise ring and the light gem carry readability. Fairness comes from tuning, checkpoints and the fast caught flow.
