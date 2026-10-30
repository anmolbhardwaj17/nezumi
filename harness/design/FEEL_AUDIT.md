# NEZUMI feel audit, 2026-10-30

What would make the game feel better to play, beyond graphics. Read only: design docs, data, backlog, src greps and about 24 player view shots (contact sheets of M01, M02, M10, M17, M20, M22, M27, M28, M30, the den hub, shop, cooking, results, fights, and Anmol's two shots). No builds or verify runs.

State at the time: P5 active, 19 core missions playable (M01 to M30), 76 todo tasks, P6 not planned yet.

The short version: the systems are deep and well tuned. Movement, stealth reading and fights all have real contracts. What is missing is the layer a player feels in the first ten minutes. That means sound, small visual reactions, a rat that feels alive, and reasons to come back. Most of it is cheap, and every later mission gets it for free if it lands now and not in P7.

---

## 1. Top 10 changes, most feel per effort first

### 1. Real placeholder sound for gameplay events (not hashed blips)
- **What is missing.** No audio file has been delivered: `public/assets/manifest.json` has 317 images, 0 audio and 0 models. That leaves 364 sfx, 29 music and 2,173 voice requests open. Ambience, claw foley and music have good procedural stand ins (`src/audio/oneShotSynth.ts`, `placeholderMusic.ts`). Every gameplay sfx without a file plays a soft sine blip pitched from a hash of its id (`src/audio/blip.ts`, `audioBus.ts` line 787). That covers bites, finishers, hit heavy, cheese pickup, gnaw, squeak, drawer, keypad and the throw. So the hit stop in a fight lands on a beep.
- **Why a player notices.** Sound is half of game feel. A bite that freezes the world for 0.08 s with a blip feels like a menu click. Stealth also leans on sound: the squeak lure, the firecracker and the CCTV sweep all play as beeps.
- **Proposal.** Give gameplay sfx the same class synth that ambience one-shots have. Add about 10 classes: thud (landings, knockback), chomp (bite, gnaw pulse), crack (finisher, guard break), squeak (lure, hurt, pup), whoosh (dodge, lunge, throw, swing release), clink (coin, magnet, keypad digit), pop chime (cheese, objective, unlock), splash (water entry, stroke), rattle (drawer, grate) and buzz (wrong key, alarm). Map every registered sfx id to a class by its id prefix, with a table and a test, so no gameplay id falls back to the blip. Then have the art-director move a "starter 25" ElevenLabs batch (combat, pickup, squeak, stingers, landing) to the top of Anmol's dashboard.
- **Size.** M (builder) plus S (art-director).
- **Phase.** Now, in P5. Every P5 system (shield clang, takedown, keypad, Gonzo) gets its sound from day one.

### 2. Character chatter under subtitles
- **What is missing.** All dialogue is silent. 2,173 voice lines are requested and none are delivered. `AudioBus` counts `voiceMissing` and plays nothing.
- **Why a player notices.** Talk scenes and Ginko's handler lines are the warm heart of the game (STORY.md "Family"). In silence they read like a text adventure, and the den feels empty.
- **Proposal.** Add a procedural "rat chatter" voice per speaker. Short squeak syllables, one per 2 or 3 letters of the line, stop at the subtitle's end. Each speaker gets a pitch and timbre: Tetsu low and slow, Ginko clipped, Miso raspy, Denki fast and high, Kobu squeaky, Gonzo deep. Humans get a muffled low murmur. The emotion field on each line nudges pitch and speed. It plays only when the voice file is missing, and it gets its own volume slider ("Chatter", default on). This is the genre's standard answer for big animal casts. It can stay as the final voice for most lines (see section 4).
- **Size.** M.
- **Phase.** P5 now. It is a shared system, so the verifier should replay 2 or 3 talk-heavy missions.

### 3. Show the optional objective and per-mission records before and during play
- **What is missing.** The optional objective ("Lose them in under 60 seconds", "Do not wake any pups", "Parry 5 times") is shown only on the results screen (`src/ui/menu/gameMenus.ts` line 118). The briefing card shows summary, first objective and Ginko's line (`src/ui/den/briefingCard.ts`). Mission select shows only `Best <grade>` (line 75). The pause menu footnote shows only the current objective.
- **Why a player notices.** You cannot aim for a goal you never saw. The S grade needs the optional, so S is luck on a first play. Replays have no visible target.
- **Proposal.** (a) The briefing card gets an "Extra" line with the optional objective. (b) The pause menu footnote adds it. (c) The HUD tracker gets a small second row that ticks green when the goal is done, or greys out with a soft sound when it breaks. Break and keep are already decided by `evaluateOptional` and `markOptional`. (d) Mission select rows show best grade, best time, cheese found x of 3 and an optional tick.
- **Size.** S.
- **Phase.** P5 now (UI and data only, a Lane 2 style task).

### 4. A small gameplay VFX kit
- **What is missing.** No gameplay particles exist. Particle code lives only in `render/atmosphere.ts` (motes, rain) and `world/regions/den/floodFx.ts`. The splash on water entry, the slip on wet tile, swim strokes and the skid scuff are noise events only (`actors/player/player.ts` lines 1636, 1661, 2031, 4182). There is no landing dust, no gnaw chips, no bite impact spark and no splash ring. Pickup sparkle is planned as P7-086, cheese only.
- **Why a player notices.** Rumble and camera shake are there, but the eye gets nothing at the feet. Landings, dives into water and gnawing through a cable feel weightless and unconfirmed. The pillar is "small in a giant world", where dust and droplets at rat scale sell the scale.
- **Proposal.** One pooled, instanced puff emitter (1 draw call, at most about 64 live particles, scaled down on Low) driven by bus events: landing dust by fall height and surface (dust, wet droplets, none on cloth), water entry splash ring plus a faint swim wake, gnaw chips in the gnawed material's colour, bite or hit spark (a white star flash at the contact, bigger for a finisher), skid scuff, and cheese and item sparkle (folds in P7-086). It stays off the stealth model: purely visual. Reduced motion keeps sound and drops the burst.
- **Size.** M.
- **Phase.** P5 now (before the Gonzo fight and the swim heavy missions). Fold P7-086 into it.

### 5. Show who caught you, then retry fast
- **What is missing.** The catch fades and puts the rat back with a toast ("Caught"), and that flow is good. But the moment of failure does not show the captor: in `m02_caught.png` the cook is not in frame, only the toast. `M02_retry_card.png` is a plain black card. `failToast('caught')` is the word "Caught" for every captor. Same-region retries rebuild the region (P7-108, priority 3, in P7).
- **Why a player notices.** "Why did I fail?" is the most important question in stealth. Seeing the face or shoe that spotted you teaches the cone. A slow retry turns a lesson into a chore.
- **Proposal.** (a) A 0.5 to 0.8 s catch cam: the camera snaps to frame the actor whose meter hit alert (guard face, cat paw, CCTV lens) with a red tint and the detected sting, then the fade. (b) The toast names the captor and cause ("The cook saw you", "Shiro pounced", "The camera saw you", "Too loud: tile"). (c) Move P7-108 (reuse the built region on a same-region retry) into P5 or early P6.
- **Size.** S for the toast, M for the catch cam, M for P7-108.
- **Phase.** P5 for (a) and (b). (c) P5 or P6.

### 6. Less text on screen, goal first and method on demand, plus struggle hints
- **What is missing.** Often three text panels show at once: the objective with its hint line top left, the subtitle box at the bottom, and the fight control strip bottom right (`m17_lesson_2.png`, `m27_beat1_follow.png`, `m30_beat2_white_cat.png`, `m10_beat2_cup.png`). The objective is often two sentences plus a two line method hint, for example "Jump at the empty stool and hold forward to grab its edge, then onto the counter". Ginko's handler lines then say the method again.
- **Why a player notices.** The eye leaves the world for the corner. Prescriptive hints also undo the work of the "2 routes per region" rule: the player follows the text, not the room.
- **Proposal.** From Chapter 2 on, the objective line is the goal only, one line. The method hint shows when the step first starts (first time only), and comes back after 20 s with no progress or after a catch at that step. A hint line fades once its action is done (the control strip already does this for fights). Then add "struggle hints": after 2 catches at the same step, Ginko says a specific tip line from a per-step tip field in the mission data. The no difficulty rule stays, because this is help, not easier tuning. Add a setting "Hints: Full, Smart (default), Off".
- **Size.** M (runtime rule plus a content-writer pass for tip lines per step).
- **Phase.** P5 runtime. Content for Chapters 1 to 4 can run ahead in parallel.

### 7. Haru and the clan alive: idles, faces and reaction barks
- **What is missing.** The player rat's only idle is a sniff and a tail sway (`actors/rat/animator.ts` lines 202 to 206, 567). P2-077 (the six idles: groom, rear and look, shake off water, fiddle with cosmetics, tense idle) and P2-074 (expressions from dialogue, stealth and events) have been todo at priority 4 since 2026-10-08. Haru has a voice in the script ("Easy. I am a shadow with a tail.") but no body reactions. `m17_beat5_won.png` shows a won fight as a rat standing still.
- **Why a player notices.** A character you control for 5 hours needs to feel like someone. Grooming after a swim, a flinch at a near miss and a wiggle when wearing sunglasses are the moments players screenshot and remember.
- **Proposal.** Raise and slice P2-077. Slice 1: groom, shake off water (set by swim, puddles and rain) and the tense idle near threats. Slice 2: cosmetic fiddles. Add Haru reaction barks from a small data table, at most one every 20 s: near miss (a guard meter falls from investigating back to calm), long fall, cold water, a won fight, a perfect dodge. Pair this with the emotion field already on dialogue lines (P2-074 part 1 only: the speaker's face, no camera work).
- **Size.** M per slice.
- **Phase.** P6 early, priority 2.

### 8. Results and unlocks that celebrate
- **What is missing.** The results screen is a static panel (`createResultsScreen`, `core_next_results.png`, `M17_end.png`). The grade box, rows and "Unlocked: Red bandana, Tsukune skewer" all appear at once as text. Nothing says why the grade was A and not S. Rank ups are a single row.
- **Why a player notices.** The results screen is the payoff of every mission, seen 30 times. A count-up and a stamp make an S feel earned. Seeing the bandana on Haru makes the shop matter.
- **Proposal.** Rows tick in one by one (0.12 s each, a click per row). Cheese counts up. The grade stamps in with a sting and a small shake. Add one "For S: never be seen" or "For S: do the extra goal" line when the grade is under S. An unlock card shows the cosmetic on a turning Haru (the wardrobe renderer exists) or the dish icon with its buff. Rank up gets its own card with Tetsu's line. Reduced motion skips the animation.
- **Size.** S to M.
- **Phase.** P6 (cheap enough to land before the final chapter), or early P7.

### 9. A den that remembers: a keepsake shelf and more rank steps
- **What is missing.** Ranks are Pup (M01), Runner (M04), Courier (M10), Made Rat (M30) and Wakagashira (M50) (`items.json` ranks). Twenty missions (M10 to M30) pass with no rank change. Cheese buys cosmetics (30 to 150) and 4 gadget upgrades, and nothing else. The den shot `den_hub_ch4_ginko.png` shows 60 cheese in Chapter 4. Grep finds no keepsake, trophy or collection log in `src`.
- **Why a player notices.** Progress you can see in the hub is what makes "one more mission" pull. Right now the den looks about the same in Chapter 4 as in Chapter 1, apart from talk lines.
- **Proposal.** (a) A keepsake shelf in Haru's nest corner. Each finished core mission adds one small 3D keepsake from that mission: the empty capsule (M23), a crow's shiny (M22), a corner of Mori's page (M26), the kitten's bell string (M28), Gonzo's foil (M40). Walking up shows its name and the mission's best grade. It doubles as the mission select point. (b) Rank steps inside each rank (Courier I, II, III, one per chapter's halfway point) with a line from Tetsu. (c) One cheese sink in the den: small nest decor (a lantern, a bottle cap rug, a stamp poster) that shows in the nest.
- **Size.** M for (a), S for (b), M for (c).
- **Phase.** P6 for (a) and (b). (c) P7.

### 10. Make hidden cheese worth finding
- **What is missing.** Every results shot on disk shows "Hidden cheese 0 of 3" (bot runs, but still). A cheese pays 5 (`pickupValue`). Nothing rewards a full set, and nothing hints that a cheese is near. The HUD chip shows x of 3 only for a moment after a pickup.
- **Why a player notices.** Collectibles are the main replay hook while the 20 side jobs are held back. If they are worth 5 cheese and invisible, players skip them.
- **Proposal.** (a) Each cheese gets a faint glint that only shows within 3 m and in a clear line. Anmol's no Whisker Sense rule is about stealth reading, not collectibles, but check with him and record it in decisions.md. (b) Finding all 3 in every core mission of a chapter unlocks a chapter cosmetic (for example a cheese rind hat), shown in the shop as "Find all cheese in Chapter 2". (c) The mission select tally from item 3. (d) Cheese value goes to 10, so the shop prices fit.
- **Size.** S.
- **Phase.** P6 (needs no new systems).

---

## 2. Further gaps by area (one line each)

**Feel and juice**
- No visual or audio "near miss" moment when a guard's meter drops back without catching you; one soft exhale sound would reward good sneaking.
- A won fight has no beat: add a short Haru pose and bark, and the rival's flee taunt framed before control returns.
- Camera in tight spaces still crowds the rat (`anmol_tight_space_drawers.png`); P4-055 is marked skipped, so check that its later attempts fully cover the drawers case.
- The M30 swoop shot puts Shiro's face into the camera (`m30_beat2_swoop.png`); catches and pounces want a pull back.
- No footprint or wet trail after the rat leaves water or a puddle on dry tile (cheap decal, also a stealth hint).
- Gnaw has no visible progress on the object itself (fraying rope, a notch in the cable), only the HUD meter.

**Progression**
- The cheese economy is not modelled anywhere; write a one page table (earned per mission against prices) and tune before P6.
- Dish buffs are invisible in play (for example noise -0.3 or detection -15%); the noise ring could take a tint while a noise buff is on, so the dish feels real.
- Gadget upgrades are only 4, all bought in P5 or later; Chapters 1 and 2 have nothing to spend on but cosmetics.

**Readability**
- The fail toast reason is one word for every catch (see item 5).
- The grade rule is hidden: the results screen never says what S needs.
- Pups are small and dim from the behind camera (P7-013 note); in escort missions, count readability matters more than polish.
- The control strip, subtitles and objective panel compete at 720p; one HUD density pass per chapter would help.

**World life**
- Living world for Chapters 2 to 4 (pigeons, crowds idling, cats grooming, steam from manholes) sits in P7-084 at priority 4; only the Chapter 1 slices landed in P2B.
- Humans never react to small surprises the rat makes outside stealth (a dropped chopstick makes the cook mutter); cheap barks on knocked props would add humour.
- No small gags or secrets per region (a sleeping cat you can sit beside, a pachinko ball you can ride, a TV in the koban showing a rat cartoon).

**Audio**
- See items 1 and 2. Also: 29 music cues are designed with layers by AI state, but all play as procedural placeholders; ask Anmol for the 4 most heard (den theme, Chapter 1 stealth bed, tension layer, fight loop) first.
- No sound confirms an objective step done (the card shows, but check its sound is a real cue and not a blip).

**Accessibility and settings**
- No field of view slider (the camera FOV is fixed at 62 to 68).
- No HUD or UI scale (P7-013 notes: "HUD tracker and glyphs do not scale up at 1920x1080").
- P7-111 only turns off hit stop and slow motion; make it one "Reduce motion" master (hit stop, slow motion, shake, FOV kick at speed, camera raindrops, results animations).
- Holds that are the only way: gnaw, rear up and shield block. Toggle versions for each, like toggle sneak.
- Colourblind covers detection colours only; the fight telegraph (red flash and ring) and the tail meter bands need the same option.
- No subtitle background opacity setting or speaker name colours.
- No "Hints: Full, Smart, Off" (item 6).

**Replay**
- No per-mission record view beyond best grade (item 3).
- No achievements or ranks across the run; even a simple "clan ledger" page (S grades, cheese found, catches) gives completionists a target.
- Chapter Select on the title is disabled "Soon" (`src/ui/title.ts` line 80); mission select in the den covers it, so either wire it to the same list or hide the row.
- Side jobs are all held back until P7-088, so replay rests on grade, cheese and the optional goal. That is why items 3, 8 and 10 matter.

---

## 3. Already good: protect these

- **The caught flow.** Back at the checkpoint with progress kept and control within 2 s, a toast with the reason, and the retry card naming the place. Keep it fast as missions get heavier (P5-040 to P5-046 show load pressure).
- **The stealth reading kit.** HUD eyes with fill, the noise ring with the masked tint, the light gem, guard vision cones on the floor, guards looking up at noise above them. The no Whisker Sense decision keeps the world as the readout. Good.
- **Combat feel.** Taught lesson, telegraph flash and ring, soft lock, chain into the finisher, guard break, hit stop by weight, perfect dodge slow motion and counter, fight camera that frames the rival. This is a real contract with numbers. Do not water it down when Gonzo lands.
- **The movement contract.** Weighty default with presets, coyote time and buffer, landing scales, rear up, spine and tail follow through. Keep the presets as a setting.
- **The music director design.** Bed, tension, chase and fight layers by the worst AI state, bar aligned layer entry, ducking under dialogue. It only needs real stems.
- **Input rule and rumble.** One action per button on every device, rebinding, toggle sneak, rumble by fall height and stomp distance.
- **Systems with heart.** The kitten follower in the flashbacks, the rising water timer in M28, the tail meter in M27, the cooking minigame teaching one step at a time, Ginko as an off screen handler and the "speakers on stage" rule.
- **Settings breadth already built.** Subtitles on by default with sizes, colourblind detection, lightning off, shake off, objective marker off, camera raindrops off, rumble strength, invert X and Y, auto follow strength.

---

## 4. Things in the plan that may feel bad

1. **One grade rule for every mission type.** `gradeRun` grades on detections only: S is 0 detections plus the optional (`src/missions/runtime/results.ts`). For a boss (M40), a fight and chase (M20), a chase (M17) or a tail (M27), "Seen: Never" means little, and a fight can S without skill. Proposal: grade by mission type. Fight and boss: hits taken. Chase: time. Tail: seconds in red. Stealth stays on detections. Small data change, big fairness gain.
2. **Feel work parked in the last phase.** Idles (P2-077), expressions (P2-074), pickup juice (P7-086), living world (P7-084), reduce motion (P7-111) and fast retry (P7-108) all sit at priority 3 or 4 at the end of the plan. Polish phases get squeezed, and every mission built before these lands is tuned and verified without them. Move the shared ones (items 1, 2, 4 and 5 above) into P5 now. They are systems, not per-mission polish.
3. **"Never block on audio" has turned into "no audio".** Five phases in, zero audio files exist. The rule was right for not stalling builders. But the game is now verified and tuned against beeps, and 2,173 voice lines is not a realistic ask for one person. Proposal: voice only the key story beats (chapter ends, Tetsu's flood story, the sakazuki, the M30 and M50 endings: about 100 to 150 lines) and use the chatter (item 2) for the rest. Record the cut in decisions.md and trim `voice.json` so the dashboard shows a finishable list.
4. **No difficulty options, with no other safety net.** Respect Anmol's call, but boss fights, timers (M28) and tails are where players quit. Struggle hints (item 6) and a faster retry (item 5) keep the rule and still catch the player who is stuck. Also add one check to the M40 playtest: a novice who does not use the shield.
5. **The hints teach one route.** The region rule asks for 2 or more real routes, but objective hints and Ginko's lines usually name one ("Slip under the sheets", "Jump at the empty stool"). Players will think there is one solution. Goal first hints (item 6) fix this without new content.
6. **The rank ladder has a 20 mission gap** (Courier from M10 to M30). Add steps (item 9) or move Made Rat to M20.
7. **Reduce motion as a single toggle for hit stop only (P7-111)** will miss the players who need it most. Make it the master switch.
8. **Grade S needs an optional the player never saw** (item 3). Until the optional is shown, an S looks random and players stop chasing it.
