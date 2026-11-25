# Mission intros (P7-353)

A short opening scene before each of the 30 core missions: why we are doing this job, who it is for, who stands in the way, and where we are going. Told only through the characters. No narrator. P7-354 stages and voices them.

How to read this sheet:

- **Follows** is what the player saw right before the intro (an outro, a chapter end and card, or the den hub). **Bridge** says how the intro picks up from it.
- Lines are in order. *Shown* is what is on screen. Shots with no line are short silent beats (a place, a face, a hint).
- Human lines are short Japanese barks; the meaning is in brackets.
- Files: `src/data/cutscenes/<Mxx>_intro.json`. Voice ids: `vo_<Mxx>_intro_010` and up, registered in `harness/requests/voice.json`.

## The story as one line

- CH1_intro (P7-395: about 20 s), then **M01 intro** (Rain on Tin, about 10 s): Tetsu wants to know if the loud new boy can move quietly. Ginko sets him a test without telling him.
- M01_outro, then **M02 intro** (Kitchen After Close): The pantry is bare, and the cook upstairs throws away a feast every night.
- M02_outro, then **M04 intro** (Paper in a Capsule): Old Kurosawa does not trust phones. His sealed message must reach the tobacco machine before dawn.
- M04_outro, then **M05 intro** (Grates and Gutters): Denki has not come home in four nights. Haru goes to find his hidden workshop.
- M05_outro, then **M07 intro** (The Night Cook's Trap): Kobu wanted to be a runner like Haru. He went up into the kitchen alone, where the cook has set traps.
- M07_home, then **M09 intro** (The Watcher): A capsule was never collected from the drop. Haru must fetch it back before someone curious does.
- M09 end talk, then **M10 intro** (Sakazuki): The watcher is getting closer, so the clan needs sworn runners. Tonight Haru earns the cup.
- CH1_end, the chapter cards, then **M11 intro** (Golden Dragon): Kurosawa now trusts the clan inside his money house: the Golden Dragon pachinko parlor.
- M11_outro, then **M16 intro** (White Vans): Kujo Pest Control is baiting the alley, and four pups sleep in a nest there.
- M16_flood, then **M17 intro** (Gutter Society): A routine run to the izakaya. Two strangers are waiting to follow the boy with the gold chain.
- M17_outro, then **M18 intro** (Denki's Toy): The streets are watched, so Denki is building a way across the sky.
- M18_outro, then **M20 intro** (The Ambush): The same drop, the same hour, the same route. Tetsu does not like it.
- CH2_end, the chapter cards, then **M22 intro** (A Crow Wants Shiny Things): The capsule is lost and Kurosawa will not forgive it. Only a crow who sees every roof can say where it went.
- M22_outro, then **M23 intro** (The Offering Table): The stolen capsule sits on the shrine's offering table. Something else watches that table.
- M23_outro, then **M24 intro** (Thirty Years of Rain): A white cat with a silent bell. Tetsu knows him, and finally starts to tell why.
- M24_broth, then **M26 intro** (Steam): Mori has twelve of the clan's capsules. Kurosawa and Tetsu both need to know what he has read.
- M26_outro, then **M27 intro** (The Inspector's Cat): Mori's notes keep naming someone called S. Whoever S is lives at Mori's home.
- M27_outro, then **M28 intro** (Flood Night): The cat is alive. Tetsu finally tells the night of the great flood.
- M28_flood, then **M30 intro** (White on the Rooftops): Karasu has news worth more than shiny things, and the white cat is out in the rain.
- CH3_end, the chapter cards, then **M31 intro** (Into the Drowned Quarter): Kurosawa wants his stolen message back. It is somewhere in Gonzo's flooded drains.
- M31_outro, then **M33 intro** (Gonzo's Ledger): Someone is paying the Dobu-kai. Gonzo writes every payment in a ledger.
- M33_outro, then **M35 intro** (Evidence): With the code from Mori's page, the clan goes after its lost capsules inside the police station.
- M35_outro, then **M38 intro** (Bathhouse Truce): Gonzo asks for a truce in the bathhouse boiler room. Nobody believes him. They go anyway.
- M38_trap and the end talk, then **M40 intro** (King of the Gutter): Gonzo calls Haru down to his flooded arena. If Haru does not go, Gonzo comes up.
- CH4_end, the chapter cards, then **M41 intro** (Sirens): Shiro wants Tetsu. Tonight, Mori and Kujo come for the whole den.
- M41_caught, then **M43 intro** (Kujo Facility): The vans all go to one place. Karasu has found it.
- M43_outro, then **M44 intro** (Cages): Clan rats and Dobu-kai rats share the same cages. Tetsu wants every one of them opened.
- M44_empty, then **M46 intro** (Typhoon Warning): Tetsu is on the Kujo boat. If it clears the breakwater, he is gone.
- M46_tetsu, then **M49 intro** (White Cat, Red Neon): Shiro waits on the highest light in Kurohama. Tetsu walks to him alone.
- M49_rescue, then **M50 intro** (Oath of the Gutter): The war is over. One easy run before the feast.

## Chapter 1: Gutter Born

### M01 Rain on Tin (about 10 s)

**Premise:** Tetsu wants to know if the loud new boy can move quietly. Ginko sets him a test without telling him.

**Follows:** CH1_intro (Tetsu introduces Kurohama and the clan; ends on Haru asleep), then the Chapter 1 card (Gutter Born).

**Bridge:** Same rainy hour as the end of CH1_intro, but we turn from the sleeping boy to the two who are watching him. His wake-up in M01 becomes a test he does not know about.

P7-362 cut the silent establishing shot under the hatch and Ginko's "He snores too, Oyabun. And he eats for three." (see "Opening cut, P7-362" below). P7-395 cut the close on Ginko and her "I will not tell him it is a test." (see "Opening cut again, P7-395" below): the scene is the two shots below.

- *Shown (den, hatch):* Two shot at the hatch, rain light from above: Tetsu, old and still, and Ginko beside him, both looking across the den toward the nests. Their faces half in shadow. Ginko glances at Tetsu with a half smile as he speaks.
  - **Tetsu:** That one. The boy who talks in his sleep.
- *Shown (den, spawn_nest):* Their view, long lens: Haru a small lump in the shredded receipt nest, nicked ear twitching. The lens holds on him for 3 s (P7-359: camera `hold`), then pans across the route he will run, ending on the bottle-cap shrine on its dais.
  - **Tetsu:** Wake him. See if his feet are quieter than his mouth.

P7-398: Tetsu's line started "So did I." It answered Ginko's "He snores too" (cut in P7-362) and was left hanging, so it is cut off the front of the same take (vo_M01_intro_031 is vo_M01_intro_030 trimmed; s3 is 4.8 s). Now "talks in his sleep" leads straight to "quieter than his mouth".

### M02 Kitchen After Close (about 23 s)

**Premise:** The pantry is bare, and the cook upstairs throws away a feast every night.

**Follows:** M01_outro (Ginko: "That was the stairs. Tetsu-sama will want to meet you." Haru turns to the hatch).

**Bridge:** A few minutes later: the meeting Ginko promised. Haru stands in front of Tetsu for the first time, and learns the clan is hungry.

- *Shown (den, tetsu_mat):* Low, from the floor in front of the mat: Tetsu on his sushi-mat tatami under the drip, tea bag haori, cloudy left eye, looking down at the boy; Ginko lies at his side, smug. (P7-359: the speaker on screen for each line, so s1 is Tetsu alone and s1b the reverse on Haru.)
  - **Tetsu:** So. Ginko says you are quiet. Ginko says nothing nice about anyone.
- *Shown (den, tetsu_mat, s1b):* Reverse from the mat's edge: Haru, stiff, looking up at the old boss; on "I think?" his eyes slide to Ginko.
  - **Haru:** Thank you, Oyabun. I think?
- *Shown (den, pantry):* Obaa Miso bustles into frame and swings the pantry shelf into view: one crumb, a button, a single dry noodle.
  - **Obaa Miso:** Quiet is nice. Full is nicer. My pantry has three crumbs and a button!
- *Shown (ramen_kitchen, mop_bucket):* Cut-away above, through the floor: the night cook mops the steel floor under the hood lamp after close. Stock pots, a trash bin piled with chashu ends. He flicks the mop at a shadow and grunts.
  - **Tetsu:** Up there, a man throws away a feast every night. Bring some home.
- *Shown (ramen_kitchen, floor_drain):* Rat height under the floor drain: light and steam through the bars, the wet mop slides across them and away.

### M04 Paper in a Capsule (about 25 s)

**Premise:** Old Kurosawa does not trust phones. His sealed message must reach the tobacco machine before dawn.

**Follows:** M02_outro (Miso: "Come see me at the stove. Eat first, then talk."), then the den hub.

**Bridge:** A later night, during one of Miso's suppers: the first real capsule comes down the kitchen pipe while Haru is still eating.

- *Shown (den, kitchen_pipe):* Close: a brass capsule rattles down the kitchen pipe and drops onto a rag, beads of rain on its seal. Ginko sits up and lifts it in her paws (P7-359: she sits first, so the hold leaves the floor).
  - **Ginko:** It came down the kitchen pipe. Kurosawa's seal. Still warm.
- *Shown (den, stove):* Haru at Miso's stove, a noodle hanging from his mouth, turning to look.
  - **Haru:** Warm? Who carries a message in their pocket?
- *Shown (den, tetsu_mat):* Tetsu turns the capsule in his paws; the seal catches the candle light.
  - **Tetsu:** Men who cannot trust a phone. Mori listens to every line in Kurohama.
- *Shown (shotengai, drop_tobacco_machine):* Establishing, rat height on the wet arcade: the tobacco vending machine glowing at the far end of the vending row, rain drumming on the glass roof, the coin return flap. Halfway through, a police officer cycles slowly across the frame from the koban corner, bike lamp sweeping the shutters, one ring of the bell.
  - **Ginko:** The tobacco machine. Coin return. Someone empties it before dawn.
- *Shown (den, stove):* Back at the stove: Miso points her ladle at the whole room.
  - **Obaa Miso:** And he comes home dry, or I scold all of you!

### M05 Grates and Gutters (about 22 s)

**Premise:** Denki has not come home in four nights. Haru goes to find his hidden workshop.

**Follows:** M04_outro (Ginko, Tetsu and Haru look out at the wet arcade: "I will not let you down, Tetsu-san.").

**Bridge:** The next night, heavier rain. The same arcade is now full of hoses, and the clan's mechanic has gone missing.

- *Shown (den, denki_bench):* Denki's bench, empty: cold solder, loose LED beads, a half chewed cable, dust on everything.
  - **Obaa Miso:** Four nights! Denki has not come home in four nights!
- *Shown (den, shop_stall):* Ginko at the wall map, not looking up.
  - **Ginko:** He does this. He finds a wire and forgets he has a stomach.
- *Shown (back_alley, denki_vent):* Cut-away, show before telling: the back alley in heavy rain, a broken vent low on the wall. Inside, a tiny LED blinks, then a spark and a puff of smoke.
  - **Denki:** Ow. Ow! Okay. That one was on purpose.
- *Shown (shotengai, alley_mouth):* Cut-away: a street sweeper hoses the arcade tiles under the sodium lamps; the spray pushes water and litter toward the drains.
- *Shown (back_alley, cat_crate):* The flooded alley floor; a fat cat asleep on a beer crate right on the dry route. Above it, a grey police junction box bolted to the wall, one little red light. (P7-359: the cat is staged with `stage: {sleeper}`; the lens sits level with the crate tops, since from the floor the crates hide it.)
  - **Ginko:** Find him. Tell him Obaa is cooking. That always works.

### M07 The Night Cook's Trap (about 18 s)

**Premise:** Kobu wanted to be a runner like Haru. He went up into the kitchen alone, where the cook has set traps.

**Follows:** M05_outro (Ginko: "Haru. Come home before dawn. And keep your whiskers dry.").

**Bridge:** Haru does come home before dawn, but while he was out at Denki's, little Kobu had his own idea.

- *Shown (den, kitchen_pipe):* Earlier, low and dark: Kobu, chubby, bandaged tail, big ears up, squeezes into the kitchen pipe while the den sleeps.
  - **Kobu:** Haru brings food home. I can bring food home too.
  - **Kobu:** Just one noodle. One big runner noodle.
- *Shown (ramen_kitchen, floor_drain):* Cut-away: the night cook kneels by the floor drain under the hood lamp, setting a glue tray and a little wire cage. A tired, pleased grin.
  - **night cook:** Kondo koso. (This time, for sure.)
- *Shown (den, hatch):* Grey pre-dawn: Haru drops in through the hatch, dripping, shaking out his whiskers.
  - **Haru:** Whiskers dry, as ordered. Mostly. Why is everyone awake?
- *Shown (den, spawn_nest):* Miso kneels by a small empty nest, a paw on the cold shredded paper.
  - **Obaa Miso:** Kobu? Kobu! Where is my little one?

### M09 The Watcher (about 21 s)

**Premise:** A capsule was never collected from the drop. Haru must fetch it back before someone curious does.

**Follows:** M07_home (Kobu home and hugged; Kobu: "I promise! Maybe!"), then the den hub.

**Bridge:** A few calm nights after the rescue. The first sign of trouble is something that does not happen: a pickup.

- *Shown (den, tetsu_mat):* Ginko kneels at Tetsu's mat with the night's board of runs; one is still unmarked.
  - **Ginko:** Last night's capsule is still in the coin return. Nobody came.
  - **Tetsu:** Kurosawa's men are never late. Not in thirty years.
- *Shown (den, spawn_nest):* Haru, with Kobu riding on his back, leans in to listen.
  - **Haru:** Maybe he overslept. I oversleep.
- *Shown (shotengai, drop_tobacco_machine):* Establishing, heavy rain: the tobacco machine glowing alone at the end of the row, nobody near it, the coin return flap a little open.
- *Shown (shotengai, koban_corner):* Cut-away, partial: a man's long shadow stretches over the wet tiles. A flashlight clicks on and its beam slides along the shutters toward the machine. We do not see him (M09 shows his shoes and face).
- *Shown (den, hatch):* Ginko at the hatch, rain light on her fur.
  - **Ginko:** Bring it back before someone curious finds it.

### M10 Sakazuki (about 24 s)

**Premise:** The watcher is getting closer, so the clan needs sworn runners. Tonight Haru earns the cup.

**Follows:** M09 end talk (Ginko: "Not yet. Rest. Tomorrow we find out how much he knows."). M09 has no outro scene.

**Bridge:** The next night, clear sky. Tetsu has thought about the man with the flashlight all day, and made a decision.

- *Shown (den, shrine):* Close: the bottle-cap shrine. Tetsu's paw sets the thimble cup straight on its tea tin lid; the candle beside it bends.
  - **Tetsu:** A man with a flashlight. And a runner he did not see.
- *Shown (den, tetsu_mat):* Ginko kneels beside Tetsu; low voices, the den asleep around them.
  - **Ginko:** He is close, Oyabun. Closer every week.
  - **Tetsu:** Then the clan needs sworn paws. Not borrowed ones.
- *Shown (ramen_kitchen, counter_edge):* Cut-away above: the night cook alone at the counter after close, his mop put away, a white sake flask held to his chest; the bottle catches the light and the pour is heard. (P7-359: `tokkuri` prop in his right hand, `bare` cook in the `cradle` act at `m10_intro_cook`.)
- *Shown (den, stove):* Miso spins round at her stove, flour flying.
  - **Obaa Miso:** A ceremony? Tonight? I have no rice ready!
  - **Obaa Miso:** I have rice ready. I always have rice ready.

## Chapter 2: Paper Lanterns

### M11 Golden Dragon (about 22 s)

**Premise:** Kurosawa now trusts the clan inside his money house: the Golden Dragon pachinko parlor.

**Follows:** CH1_end (the sakazuki and the gold chain; above, Mori finds a chewed capsule), the Chapter 1 complete card and results, then the Chapter 2 start card (Paper Lanterns).

**Bridge:** A new chapter, some weeks on. Haru is a courier now, chain and all, and Kurosawa's work is growing.

- *Shown (shotengai, pachinko_entrance):* Establishing: the Golden Dragon front blazing gold and red, the doors slide open and a roar of steel balls spills into the night street.
- *Shown (den, tetsu_mat):* Tetsu holds up a capsule with a gold band round it.
  - **Tetsu:** Kurosawa liked your runs. Now he trusts us with his money house.
- *Shown (pachinko, staff_desk):* Cut-away: the back staff room. The bagman under a desk lamp counts bills, lips moving; a cigarette box sits open on the desk.
  - **bagman:** Ichi, ni, san... (One, two, three...)
- *Shown (den, hatch):* Haru at the hatch, polishing his gold chain on his fur.
  - **Haru:** A courier with a chain. Do I get a bigger capsule?
  - **Ginko:** You get a louder building. Tuck the chain in. It shines.
- *Shown (shotengai, drain_grate_b):* Hint: as Haru heads out, in a drain grate behind him, two eyes and a chain of pull tabs glint, then slide back into the dark.

### M16 White Vans (about 24 s)

**Premise:** Kujo Pest Control is baiting the alley, and four pups sleep in a nest there.

**Follows:** M11_outro (Haru walks to the back exit: "Otsukare. Go wash."), then the den hub. M12 to M15 are held back side jobs.

**Bridge:** Weeks of quiet runs later. At dusk, earlier than any rat is awake, the vans come.

- *Shown (back_alley, street_end):* Establishing at dusk: a white van backs into the alley, reversing beeps, headlights flood the wet bricks. On its side a crest: a rat with a line through it.
- *Shown (back_alley, trash_bags):* Two Kujo men in masks and gloves step down with bait boxes and a sprayer tank.
  - **kujo staff:** Koko da. (This is the place.)
- *Shown (den, hatch):* Denki tumbles in through the hatch, singed and panting.
  - **Denki:** Vans! In the alley! With a picture of a rat with a line through it!
  - **Denki:** That is us! That is a picture of us!
- *Shown (back_alley, pup_nest_1):* Four pups asleep in a nest of rags behind a crate, while a pale gas cloud drifts in at the far end of the alley.
  - **Tetsu:** The pups' nest is in that alley. Four of them. Asleep.
- *Shown (den, stove):* Miso waves her ladle at everyone standing still.
  - **Obaa Miso:** Then why is everyone standing? Go! Go, go!

### M17 Gutter Society (about 19 s)

**Premise:** A routine run to the izakaya. Two strangers are waiting to follow the boy with the gold chain.

**Follows:** M16_flood (Tetsu counts the sleeping pups and almost tells Haru about a choice; Miso's onigiri).

**Bridge:** The next night. The clan has just counted its own; now we see that someone else has been counting them too.

- *Shown (gadoshita, track_pillar):* Establishing under the tracks: red lanterns, yakitori smoke, a train thunders overhead and everything shakes. On a steel girder above the stalls, two big brown rats with pull-tab chains look toward the arcade.
  - **dobu grunt:** That's him. The small one. Gold chain.
- *Shown (gadoshita, track_pillar):* Closer, half in lantern light: the bigger one chews a stolen skewer; a scar crosses his eye.
  - **dobu lieutenant:** Follow him. Don't touch. Gonzo wants to know where they eat.
- *Shown (shotengai, ramen_noren):* Haru slips under the ramen noren with a capsule; Miso calls after him from the gap.
  - **Haru:** Back before the soup gets cold, Obaa.
  - **Obaa Miso:** My soup is never cold. Your excuses are.
- *Shown (gadoshita, izakaya_counter):* Establishing the destination: the izakaya counter glowing under the tracks, a sake cup, the master's hands at the grill.

### M18 Denki's Toy (about 19 s)

**Premise:** The streets are watched, so Denki is building a way across the sky.

**Follows:** M17_outro (Ginko: "Then they have been watching us longer than we knew... Be careful at night.").

**Bridge:** Back home the same night. If the Dobu-kai own the street level, the clan will go over it.

- *Shown (den, tetsu_mat):* Ginko reports at Tetsu's mat, Haru behind her still damp.
  - **Ginko:** They watch the streets now, Oyabun.
  - **Tetsu:** Then we stop using the streets.
- *Shown (back_alley, denki_vent):* Denki's workshop behind the broken vent: sparks, a hook bent from a fork tied to sewing thread, drawings pinned everywhere.
  - **Denki:** Up! Over! A hook and a line! I have drawings!
  - **Haru:** Denki, these drawings are on a napkin.
  - **Denki:** A very technical napkin!
- *Shown (back_alley, laundry_line):* Establishing from above: the flooded alley, laundry swaying on its line, and beyond it the arcade roof walkway where a maintenance worker's torch moves along the lights.

### M20 The Ambush (about 19 s)

**Premise:** The same drop, the same hour, the same route. Tetsu does not like it.

**Follows:** M18_outro (on the rooftop in the rain, Denki hands Haru Obaa Miso's hachimaki). M19 is a held back side job.

**Bridge:** A stormy night soon after. Haru wears the hachimaki for the first time, on an old, safe route.

- *Shown (den, tetsu_mat):* Tetsu and Ginko at the mat, rain loud on the hatch.
  - **Tetsu:** The Golden Dragon again. Same hour. Same route.
  - **Ginko:** Kurosawa asked for it. He pays for habits.
  - **Tetsu:** Habits are the first thing a hunter learns.
- *Shown (pachinko, machine_row_a):* Cut-away under a row of machines, among spilled steel balls: a brown tail slides out of sight.
- *Shown (back_alley, drain_entrance):* Establishing: the storm drain mouth in heavy rain, black water rushing in. Deep inside, something big shifts, and a gold tooth catches one flash of lightning.
- *Shown (den, hatch):* Haru ties the red hachimaki round his head, grinning.
  - **Haru:** Obaa's hachimaki. For luck. I'm covered.

## Chapter 2 staged, P7-358

Anmol (2026-11-19): keep each new intro about 10 to 15 s. Chapter 2 is staged first to measure the cost. Each file keeps its cut lines under `cutLines` and its cut shots under `cutShots` (not played; the voice files stay). Kept lines carry `duration` = voice + 0.25 s. Lengths are as played (the cutscene clock in `intro_framing_ch2`, lines and gaps included); through the story start each is about 19 to 21 s of wall time with its first load.

| Intro | Order as played | Cut | Length |
|---|---|---|---|
| M11 | s2 den mat: Tetsu holds up the gold banded capsule (Haru with his chain, Ginko); s4 hatch: Haru and Ginko's chain lines; s3 pachinko staff room: the bagman seated under the lamp, counting | s1 the pachinko front (the mission opens on it), s5 the drain grate eyes | 18.3 s |
| M16 | s1 back alley at dusk: the Kujo van, two exterminators (one kneels with bait), "Koko da."; s2 hatch: Denki bursts in; s3 Tetsu names the nest; s4 the four pups asleep in their nest | Denki's "That is us!", Miso's "Go, go!" (s5) | 17.2 s |
| M17 | s3 the ramen noren in the rain: Haru with the capsule and chain, Miso's last word; s1 under the tracks: two Dobu-kai rats on a girder, "That's him"; s2 the lieutenant's order | s4 the izakaya counter (the mission ends there). Reordered so "That's him" follows the shot of Haru | 17.1 s |
| M18 | s1 den mat: Ginko reports, Tetsu decides; s2 the vent workshop in the heavy rain: Denki's idea, the napkin drawings; s2b Haru and Denki on the napkin | s3 the laundry line (the mission rides it) | 17.7 s |
| M20 | s1 den mat: Tetsu and Ginko, the same route; s4 hatch: Haru in the hachimaki; s2 under the pachinko machines: a Dobu-kai rat slips away, its tail last | Ginko's "He pays for habits", s3 the storm drain's gold tooth | 16.5 s |

New in the cast for these: `capsule` and `capsule_gold` props (the capsule kit with its paper band; M11's gold band), and a seated cutscene human (`do: 'human'` with `seat`, M11's bagman counting). Checked by `intro_framing_ch2` and `intro_framing_ch2_phone` (cut_framing.js `cutset=ch2intro`).

## Chapter 3 staged, P7-358

Same rules as Chapter 2: cut lines under `cutLines`, cut shots under `cutShots`, kept lines carry `duration` = voice + 0.25 s, one region cut per intro. Lengths are as played (the cutscene clock in `intro_framing_ch3`).

| Intro | Order as played | Cut | Length |
|---|---|---|---|
| M22 | s1 den mat at night: Tetsu, "Gonzo always loved a speech" (Haru and Ginko in front); s2 hatch: Ginko looks up, a bird on the roofs saw it; s3 rooftops at dawn: Karasu ruffles on his dish | Tetsu's "He said that?" and Haru's "Word for word", s4 Miso's paper hat | 15.6 s |
| M23 | s3 rooftops by the antenna in fog: Haru's "One what?", Ginko's reply; s2 the shrine: the region's priest at his house, "Kiri ga koi na"; s4 Shiro on the stone fox's plinth; s5 the capsule on the offering table | s1 the steps establishing shot (the mission opens there). Reordered so the roof comes first: one region cut | 16.3 s |
| M24 | s1 hatch: Haru, fog on him, the white cat; s2 Tetsu's mat: the bell, Haru's answer; s4 the kitchen back door in past sepia rain (the match cut) | s3 the kettle (Tetsu's "This one is long", Kobu's "scary ones") | 16.7 s |
| M26 | s1 koban: Mori (the region's own, seated) at his desk with three capsules; s2 mat: Ginko and Tetsu over the map, twelve capsules; s3 Ginko, Haru's bath joke, Ginko's reply | Tetsu's "So do I", s4 the bathhouse (the mission opens there) | 18.4 s |
| M27 | s1 mat: the torn page and a candle, Ginko reads the S; s3 Ginko and Haru, Tetsu silent; s4 koban door: Mori in his coat, "Osaki ni" to the door officer | s2 Denki's "S for sushi", s5 the window with the white tail (the mission ends there) | 17.3 s |
| M28 | s2 mat in the storm: Haru gives the name Shiro, Tetsu: he lived; s4 closer on Tetsu, "Sit close"; s5 the den shrine shelf, a slow push in | s1 the hatch establishing shot, s3 Miso's "another night", Kobu's "I'm asleep" | 16.7 s |
| M30 | s1 Haru's nest: Kobu asks if the white cat is bad or sad, Haru answers; s2 hatch: Ginko holds up Karasu's black feather with its red thread; s4 rooftops: Shiro still on the billboard catwalk in the neon and rain | Ginko's "Rooftops. Tonight.", s3 Karasu in his dish (the mission opens there) | 16.9 s |

New in the cast: the `feather` prop (Karasu's black feather tied with red thread, M30). Checked by `intro_framing_ch3` and `intro_framing_ch3_phone` (cut_framing.js `cutset=ch3intro`). M28's shrine shot stays in the present den: a shot's `variant` only applies on a region change, and the flashback mission opens in the past den itself.

## Chapter 4 staged, P7-358

Same rules as Chapters 2 and 3, aimed shorter (about 15 to 16 s). Lengths are as played (the cutscene clock in `intro_framing_ch4`).

| Intro | Order as played | Cut | Length |
|---|---|---|---|
| M31 | s1 mat: Haru, chain on, gives Shiro's message; Tetsu goes still and looks down (a silent beat); s2 Ginko at the mat's side: Kurosawa's lost message, Tetsu's order | Tetsu's "So do I. Every night it rains.", s3 the grate (the mission opens there), s4 Miso's two bowls | 15.9 s |
| M33 | s1 wide mat: Tetsu, someone pays Gonzo; s3 the reverse on Haru: can he even read?; s2 the ledger room: Gonzo (a cast rat, silver chain) sits over his ledger by the lighter, "Fish. Thursdays. Always fish." | Ginko's "Lamps, towers" and "Bring it home", s4 the junk gate. Reordered so Gonzo answers Haru | 15.2 s |
| M35 | s1 Haru at the mat with the ledger page; s1b Ginko cuts him off: the keypad code; s2 Denki at his bench: the magnet; s4 the evidence room's floor keypad | Tetsu's "Everything pays", s3 the station vent (the mission opens there), s5 Mori at his desk | 16.6 s |
| M38 | s1 the drain exit: a Dobu-kai envoy holds out a pull tab token to Ginko; s3 Tetsu turns the token in his paws; s4 the bathhouse boiler room, a market cat by the fire door | Miso's "trust a cat with my fish" (s2), Ginko's "We go. We listen." | 14.9 s |
| M40 | s1 the drains' first chamber: Gonzo risen in the black water (the CH2_end staging), "Come down to my water!"; s2 the kitchen pipe: Kobu by Haru asks, Haru answers | Tetsu's "If you do not go down", Miso's "Dry would be nice" (s4), s3; the arena (the mission opens there), so Gonzo calls from the first chamber | 15.4 s |

New in the cast: the `pull_tab` prop (the Dobu-kai token, M38), a cast `gonzo` rat (M33) and a staged cat with the `market` look (M38). Checked by `intro_framing_ch4` and `intro_framing_ch4_phone` (cut_framing.js `cutset=ch4intro`; negative control `cutneg=M31_intro`).

## Chapter 5 staged, P7-358

Same rules as Chapters 2 to 4, aimed at 15 s or under; the finale M50 runs longer. Lengths are as played (the cutscene clock in `intro_framing_ch5`). With this chapter all 30 intros are staged.

| Intro | Order as played | Cut | Length |
|---|---|---|---|
| M41 | s3 the arcade in heavy rain: Mori and a masked Kujo man across from Hotaru Ramen, "Shizuka ni."; s1 den mat in profile: Haru tells Tetsu the cat wants him, Tetsu holds his cup; s1b close on Tetsu's calm reply, then he looks up | Miso's "Nobody goes anywhere before supper" (s2), s4 the light through the grate. Reordered: the arcade first, one region cut, and the mission opens on the mat | 14.1 s |
| M43 | s1 under the back alley stairs in the rain: Miso feeds Kobu, Haru on the bottom step, Ginko close; s1b Kobu: "Haru promised"; s3 the Kujo cage room: Tetsu very still in his cage on the table | Ginko's "Karasu is back" and Haru's "out of shiny" (s4; Karasu briefs Haru when the mission opens), s2 the harbor gate. Reordered so the cage comes last: the mission opens in the facility | 13.7 s |
| M44 | s1 a Dobu-kai rat at the front of a low cage: "Open ours too"; s1b the reverse on Haru: "You ambushed me. Twice."; s1c the Dobu-kai rat's answer; s3 Tetsu at his bars, Haru outside them | s2 the Kujo worker with the clipboard, s4 the security office (the mission opens there) | 16.2 s |
| M46 | s2 the Kujo boat at the dock in the typhoon, a crewman in rain gear on deck: "Isoge!"; s3 behind a container: the Dobu-kai rat, Ginko and Haru | s1 the harbor establishing shot (the mission opens in the harbor) | 14.0 s |
| M49 | s1 Tetsu alone, walking up a wet back street at night toward the lens, then looking up: "The highest light in Kurohama"; s4 Ginko and Haru watching: "He wants to be seen"; s3 the roof: Shiro on the neon sign's frame in the red glow | Haru's "thread-line" line, s2 Kurosawa's lit window (the building's inside is not built). Only the roof of Kurosawa HQ exists, so the street is the back alley (in rain: its storm gusts push the rats); the roof comes last, so M49_climb picks up on the roof | 14.6 s |
| M50 | s1 dawn in the arcade, the sweeper far down the street: "Ii tenki da na"; s2 the den hatch by day: Miso scolds Tetsu and Haru, Tetsu answers; s3 close on the silent bell on Haru's neck; s4 Ginko: "One more run before you sleep" | Miso's "Careful! Ha! Sit. Soup at sundown." | 17.7 s |

M44 keeps all three lines of the cage exchange (each answers the one before) and runs 16.2 s. M50 is the finale and runs past 15 s on purpose: the first dawn of the game (s1), Miso's welcome home and the bell from M49 (s3) are the payoffs the story has built to. New in the cast: a staged white cat with `look: 'shiro'` on the neon sign (M49; the roof's live Shiro only exists while the mission runs) and the region's caged Tetsu hidden for a cast one (`stage.kujo.tetsu: false`, M43 and M44). Checked by `intro_framing_ch5` and `intro_framing_ch5_phone` (cut_framing.js `cutset=ch5intro`; negative control `cutneg=M41_intro`).

## Chapter 3: The White Cat

### M22 A Crow Wants Shiny Things (about 25 s)

**Premise:** The capsule is lost and Kurosawa will not forgive it. Only a crow who sees every roof can say where it went.

**Follows:** CH2_end (Gonzo rises: "Tell the old man the gutters belong to the Dobu-kai now." Ginko: "Come home. Tetsu must hear this tonight."), the Chapter 2 complete card, then the Chapter 3 start card (The White Cat).

**Bridge:** That same night at home Haru tells Tetsu; by grey dawn the clan has a plan.

- *Shown (den, tetsu_mat):* Night, candle low: Haru, still wet from the drains, in front of Tetsu.
  - **Tetsu:** The gutters belong to him now. He said that?
  - **Haru:** Word for word. Gold tooth and all.
  - **Tetsu:** Gonzo always loved a speech. Kurosawa will not love a lost capsule.
- *Shown (den, hatch):* Grey dawn light through the hatch; Ginko looks up at it.
  - **Ginko:** Someone saw where it went. A bird on the roofs sees everything.
- *Shown (rooftops, karasu_nest):* Cut-away at sunrise: crows circle the rooftops. In a broken satellite dish a big crow with a bottle-cap necklace turns a silver ring in his beak.
- *Shown (den, stove):* Miso pushes a paper hat at Haru.
  - **Obaa Miso:** Daylight? Up there? Take a hat! Rats burn!

### M23 The Offering Table (about 17 s)

**Premise:** The stolen capsule sits on the shrine's offering table. Something else watches that table.

**Follows:** M22_outro (Karasu: "Nobody searches the gods' table. Except one. Walk softly there." Haru: "One what?").

**Bridge:** Karasu never answered. The intro carries Haru's question to the shrine that night, into the fog.

- *Shown (inari_shrine, steps_bottom):* Establishing: night fog, the shrine steps climb into a tunnel of red torii, stone lanterns glow.
- *Shown (inari_shrine, priest_house):* The old priest sweeps the gravel under a lantern and squints into the fog.
  - **priest:** Kiri ga koi na. (The fog is thick tonight.)
- *Shown (rooftops, ladder_top):* Haru and Ginko on a roof edge above the shrine hill, fog below them.
  - **Haru:** "Except one." One what? He just flew off!
  - **Ginko:** Crows love leaving things unsaid. Walk softly.
- *Shown (inari_shrine, fox_statue_left):* A stone fox in its red bib, fog rolling past. For a heartbeat a white shape sits on top of it. The fog closes, and it is only stone.
- *Shown (inari_shrine, offering_table):* The destination: the offering table with inari sushi and sake, a brass capsule half under the cloth.

### M24 Thirty Years of Rain (about 23 s)

**Premise:** A white cat with a silent bell. Tetsu knows him, and finally starts to tell why.

**Follows:** M23_outro (Haru looks back into the fog: "He knew where I was going before I did." Denki: "Was the pellet good?").

**Bridge:** Haru gets home still shaking and describes the cat. Tetsu's flashback (M24 opens on his narration) starts straight out of this.

- *Shown (den, hatch):* Haru drops in, fog still on his fur, talking before he lands.
  - **Haru:** A white cat, Oyabun. Bobbed tail. He didn't chase. He waited.
- *Shown (den, tetsu_mat):* Tetsu goes very still. A long beat. The candle gutters.
  - **Tetsu:** A bell. Did he wear a bell?
  - **Haru:** A red collar. The bell was stuffed with paper. Silent.
- *Shown (den, stove):* Miso puts the kettle on without being asked; Kobu peeks out of his nest.
  - **Tetsu:** Miso. The kettle. This one is long.
  - **Kobu:** Is it a scary one? I like scary ones.
- *Shown (ramen_kitchen, back_door_gap):* Dissolve: the kitchen back door in soft sepia daylight rain, thirty years younger. Match cut into M24's opening.

### M26 Steam (about 26 s)

**Premise:** Mori has twelve of the clan's capsules. Kurosawa and Tetsu both need to know what he has read.

**Follows:** M24_broth (Miso's Inari Broth; Tetsu: "Go rest. The roof is still there tomorrow."). M25 is a held back side job.

**Bridge:** A few days on. The clan turns from the old story to the man in the present who is closing in.

- *Shown (koban, mori_desk):* Cut-away, show first: Mori at his desk late, writing in a small black notebook. Beside it, an evidence bag of brass capsules.
- *Shown (den, tetsu_mat):* Ginko and Tetsu over the wall map.
  - **Ginko:** Mori has twelve of our capsules. Twelve messages Kurosawa thinks are lost.
  - **Tetsu:** Kurosawa wants to know what Mori has read. So do I.
- *Shown (den, tetsu_mat):* Haru leans into the conversation.
  - **Ginko:** He writes everything down. The notebook never leaves him.
  - **Haru:** Never? Not even in the bath?
  - **Ginko:** That is what you will find out.
- *Shown (sento, entrance_shoes):* Establishing: the Matsu-no-yu bathhouse at night, chimney steaming, noren swaying. Mori walks in with a towel on his shoulder and a small paper parcel that smells of fish.

### M27 The Inspector's Cat (about 24 s)

**Premise:** Mori's notes keep naming someone called S. Whoever S is lives at Mori's home.

**Follows:** M26_outro (Haru in the sump with the page: "Rob the police? I love it.").

**Bridge:** Back at the den the page is read. Before any robbery, one letter keeps coming back.

- *Shown (den, tetsu_mat):* The torn notebook page flat under a candle, the letter S circled in pencil again and again.
  - **Ginko:** One letter, over and over. "S fed." "S at the window."
- *Shown (den, denki_bench):* Denki bouncing at his bench.
  - **Denki:** S for sushi! S for spaghetti! S for... scary?
- *Shown (den, tetsu_mat):* Ginko and Haru; Tetsu listens in the background, silent.
  - **Ginko:** Mori goes home at dusk. Whoever S is, they live there.
  - **Haru:** So I walk him home. Like a very quiet date.
- *Shown (koban, koban_door):* Cut-away at dusk: Mori steps out of the station, buttons his coat, a fish parcel under his arm, and nods back inside.
  - **Mori:** Osaki ni. (I am off. See you tomorrow.)
- *Shown (rooftops, mori_window):* Establishing: an apartment window above the alley, warm light. A white tail tip flicks across the sill, then is gone.

### M28 Flood Night (about 25 s)

**Premise:** The cat is alive. Tetsu finally tells the night of the great flood.

**Follows:** M27_outro (Haru: "He called him Shiro. Like a pet. Like family." Ginko: "Tetsu has to hear this. Come home.").

**Bridge:** That same night, a storm. Haru gives Tetsu the name, and the old rat tells the part he held back in M16 ("Another night, Haru").

- *Shown (den, hatch):* Establishing: storm. Rain pours through the hatch; water already runs in the trench.
- *Shown (den, tetsu_mat):* Haru kneels at the mat, out of breath. Tetsu does not move.
  - **Haru:** Mori held the cat like family, Oyabun. He called him Shiro.
  - **Tetsu:** Then he lived. All these years, he lived.
- *Shown (den, stove):* Miso sets down a cup of tea by Tetsu, gently.
  - **Obaa Miso:** You told the boy "another night." This is another night.
- *Shown (den, spawn_nest):* Tetsu looks toward the nests; Kobu's eyes are wide open in the dark.
  - **Tetsu:** It was a storm like this one. Sit close.
  - **Kobu:** I'm asleep. Keep going.
- *Shown (den, shrine):* The old shrine shelf high on the wall, where pups were once carried. Slow push in as the rain gets louder.

### M30 White on the Rooftops (about 22 s)

**Premise:** Karasu has news worth more than shiny things, and the white cat is out in the rain.

**Follows:** M28_flood (the dogcatcher takes the kitten; Tetsu: "I chose my own... I heard his bell. Then I did not."). M29 is a held back side job.

**Bridge:** The night after the story. The den is quiet and nobody sleeps well. Then a message comes down from the roofs.

- *Shown (den, spawn_nest):* Haru awake in his nest; Kobu creeps over.
  - **Kobu:** Haru... is the white cat bad? Or just sad?
  - **Haru:** I don't know yet, Kobu. Maybe both.
- *Shown (den, hatch):* Ginko at the hatch holding a black feather tied with red thread.
  - **Ginko:** Karasu left this at the hatch. A crow does not come down for nothing.
  - **Ginko:** Rooftops. Tonight. Bring your fastest feet.
- *Shown (rooftops, karasu_nest):* Establishing, heavy rain: Karasu hunched in his dish, watching the ladder.
- *Shown (rooftops, billboard_catwalk):* Across the gap, the giant neon sign. On its catwalk, a white cat sits perfectly still in the red glow, rain running off him.

## Chapter 4: Drowned Quarter

### M31 Into the Drowned Quarter (about 25 s)

**Premise:** Kurosawa wants his stolen message back. It is somewhere in Gonzo's flooded drains.

**Follows:** CH3_end (Shiro lets Haru go: "Tell Tetsu I remember the flood." Ginko: "Tetsu has to hear that message. All of it."), the Chapter 3 complete card, then the Chapter 4 start card (Drowned Quarter).

**Bridge:** Home that night. Haru gives Shiro's message at last; Tetsu takes it quietly and turns the clan toward the war below.

- *Shown (den, tetsu_mat):* Haru in front of Tetsu, the made-rat token new on his chain.
  - **Haru:** He said... tell Tetsu I remember the flood.
  - **Tetsu:** So do I. Every night it rains.
- *Shown (den, tetsu_mat):* Ginko steps in, all business.
  - **Ginko:** Kurosawa has asked twice for his lost message. A third time, he finds other rats.
  - **Tetsu:** Then fetch it. From under Gonzo's nose.
- *Shown (storm_drains, entrance_grate):* Establishing below the grate: black water slides down a long tunnel; far off, lighter lamps flicker on junk towers and a sentry's shape turns.
- *Shown (den, stove):* Miso fills two bowls at once.
  - **Obaa Miso:** In that black water? Eat first. Two bowls. No arguing.

### M33 Gonzo's Ledger (about 24 s)

**Premise:** Someone is paying the Dobu-kai. Gonzo writes every payment in a ledger.

**Follows:** M31_outro (at the grate: "They will be angrier tomorrow. Eat first."). M32 is a held back side job.

**Bridge:** After the meal, a new question: how do gutter rats pay for all of this?

- *Shown (den, tetsu_mat):* Ginko and Tetsu, empty bowls beside them.
  - **Ginko:** Lamps, towers, a hundred grunts. Gutter rats are not that rich.
  - **Tetsu:** Someone pays Gonzo. And Gonzo writes down everything he is paid.
- *Shown (storm_drains, ledger_room):* Cut-away: the pipe junction room in the junk fortress. A fat book on a crate under a lamp; a huge paw with a pull-tab chain turns a page. A gold tooth glints in shadow.
  - **Gonzo:** Fish. Thursdays. Always fish.
- *Shown (den, tetsu_mat):* Haru, arms folded.
  - **Haru:** A gutter boss with a book. Can he even read?
  - **Ginko:** Bring it home. We will read it for him.
- *Shown (storm_drains, junk_gate):* Establishing: the junk gate and the fortress towers beyond it, lamps swinging.

### M35 Evidence (about 25 s)

**Premise:** With the code from Mori's page, the clan goes after its lost capsules inside the police station.

**Follows:** M33_outro (Ginko: "S again. Remember it. Mori feeds him." Haru: "The cat is in the ledger?"). M34 is a held back side job.

**Bridge:** Picks up on Haru's question in the den. The answer is held back; the clan turns to what it can reach tonight.

- *Shown (den, tetsu_mat):* The ledger open on Tetsu's mat; Haru points at the circled line.
  - **Haru:** Why would Gonzo write down a cat? A cat doesn't pay.
  - **Tetsu:** Everything pays, Haru. Or is paid for.
- *Shown (den, denki_bench):* Ginko turns to Denki's bench, where something metal clicks onto his whiskers.
  - **Ginko:** That can wait. Mori's page gave us a keypad code.
  - **Denki:** And I built a magnet! It pulls metal! Mostly my whiskers!
- *Shown (koban, station_vent):* Establishing: Kurohama Police Station in the rain, lit windows, a vent low on the wall.
- *Shown (koban, evidence_room):* The evidence room: rows of lockers, a keypad glowing green, a camera's red light turning.
- *Shown (koban, mori_desk):* Mori at his desk, awake, coffee, a brand new notebook.

### M38 Bathhouse Truce (about 24 s)

**Premise:** Gonzo asks for a truce in the bathhouse boiler room. Nobody believes him. They go anyway.

**Follows:** M35_outro (Haru at the vent mouth with twelve capsules; Denki: "The magnet worked!"). M36 and M37 are held back side jobs.

**Bridge:** A few nights after the clan's big win. The Dobu-kai answer it not with teeth but with an offer.

- *Shown (den, drain_exit):* A Dobu-kai envoy half in shadow at the den's drain exit, a pull-tab token in his paw. Ginko faces him.
  - **dobu envoy:** Gonzo is tired of war. Boiler room. Tomorrow night. Bring the silver one.
- *Shown (den, stove):* Miso snorts over her pot.
  - **Obaa Miso:** A truce? From Gonzo? I would sooner trust a cat with my fish.
- *Shown (den, tetsu_mat):* Tetsu turns the pull-tab token in his paw.
  - **Tetsu:** When a winner asks for peace, ask what he is buying.
  - **Ginko:** We go. We listen. We eat nothing they offer.
- *Shown (sento, boiler_room):* Establishing: the bathhouse boiler room, fire glow, steam, pipes. In the far corner a big tabby yawns on a crate and closes its eyes.

### M40 King of the Gutter (about 25 s)

**Premise:** Gonzo calls Haru down to his flooded arena. If Haru does not go, Gonzo comes up.

**Follows:** M38_trap and the end talk (Haru: "Truce with Gonzo. Never again.") after the escape. M39 is a held back side job.

**Bridge:** Home after the trap. That same night, Gonzo's voice comes up the pipes.

- *Shown (storm_drains, arena):* Establishing: the round overflow arena, black water churning round the ring, valves on the walls. On the pole, a huge silhouette with a pull-tab chain.
  - **Gonzo:** Little courier! Come down to my water! Let's finish it!
- *Shown (den, kitchen_pipe):* The den's pipe hums with the echo; candles shiver. Kobu clings to Haru.
  - **Kobu:** Haru, is that him? He's so loud!
- *Shown (den, tetsu_mat):* Tetsu and Haru.
  - **Tetsu:** If you do not go down, he comes up. Through our floor.
  - **Haru:** Then I go down. Someone has to teach him an inside voice.
- *Shown (den, stove):* Miso, ladle up, voice cracking a little.
  - **Obaa Miso:** Come back in one piece. And dry. Dry would be nice.

## Chapter 5: Oath of the Gutter

### M41 Sirens (about 19 s)

**Premise:** Shiro wants Tetsu. Tonight, Mori and Kujo come for the whole den.

**Follows:** CH4_end (Gonzo: "The cat wants the old man." Ginko: "Yes. Come. We go home."), the Chapter 4 complete card, then the Chapter 5 start card (Oath of the Gutter).

**Bridge:** They get home to warn Tetsu. He takes it calmly, while above them the vans are already parking.

- *Shown (den, tetsu_mat):* Haru, soaked from the arena, in front of Tetsu, who pours tea as if nothing is wrong.
  - **Haru:** The cat wants you, Oyabun. Gonzo was paid to bring you.
  - **Tetsu:** Then the cat can wait one more night. He has had practice.
- *Shown (den, stove):* Miso at the pot, the whole clan around her.
  - **Obaa Miso:** Nobody goes anywhere before supper. Not cats, not bosses.
- *Shown (shotengai, ramen_noren):* Cut-away above: the arcade in heavy rain. Three white vans roll in with their lights off and stop outside Hotaru Ramen. Mori steps out beside a masked Kujo man and raises a hand.
  - **Mori:** Shizuka ni. (Quietly.)
- *Shown (den, hatch):* A thin white light slides across the den wall through the grate. Tetsu sets down his cup and looks up.

### M43 Kujo Facility (about 22 s)

**Premise:** The vans all go to one place. Karasu has found it.

**Follows:** M41_caught (Tetsu is caged; Kobu: "Is Tetsu-san coming home?" Haru: "Yes. I promise."). M42 is a held back side job.

**Bridge:** Three nights later. The clan has no home, only the space under the alley stairs. Kobu still asks.

- *Shown (back_alley, stairs):* The clan huddled under the external stairs in the rain, the oath scroll wrapped in plastic beside them.
  - **Obaa Miso:** Eat, little one. Tetsu would scold me if you got thin.
  - **Kobu:** It's three nights now. Haru promised. Haru doesn't break promises.
- *Shown (harbor, facility_gate):* Cut-away: a white van drives through the rain to a grey building by the harbor. Cold white light. The gate rolls shut.
- *Shown (kujo_facility, tetsu_cage):* Cut-away inside: rows of cages under hard light. In one, an old grey rat sits very still, his haori gone, his cloudy eye open.
- *Shown (back_alley, stairs):* A crow lands on the stair rail above them. Ginko looks up.
  - **Ginko:** Karasu is back. Look at him. He found something.
  - **Haru:** Something shiny, I hope. I'm out of shiny.

### M44 Cages (about 18 s)

**Premise:** Clan rats and Dobu-kai rats share the same cages. Tetsu wants every one of them opened.

**Follows:** M43_outro (Tetsu in his cage: "The third wire is the master. Go quietly, Haru.").

**Bridge:** The same moment: as Haru turns to go, the other cages speak up.

- *Shown (kujo_facility, cage_room):* Haru passes the cage rows; a scarred Dobu-kai rat presses to his bars.
  - **dobu grunt:** Courier. You're opening his cage. Open ours too.
  - **Haru:** You ambushed me. Twice.
  - **dobu grunt:** And Kujo won't ask which gang we're in.
- *Shown (kujo_facility, cage_room):* Cut-away: a Kujo worker walks the rows with a clipboard, ticking cages, never looking down.
- *Shown (kujo_facility, tetsu_cage):* Tetsu at his bars, quiet.
  - **Tetsu:** Every cage, Haru. The gutter is the gutter.
- *Shown (kujo_facility, security_office):* Establishing across the hall: the security office door, a cable bundle on the wall, a camera above it.

### M46 Typhoon Warning (about 16 s)

**Premise:** Tetsu is on the Kujo boat. If it clears the breakwater, he is gone.

**Follows:** M44_empty (Tetsu's cage is empty; Ginko: "The Dobu-kai are ours tonight. Do not forget what that means."). M45 is a held back side job.

**Bridge:** Straight on, the same storm: the freed rats lead Haru to the pier as the typhoon hits.

- *Shown (harbor, dock_edge):* Establishing: the harbor in the typhoon, waves slapping the dock, floodlights swinging. A crane lifts a cage high over the Kujo boat.
- *Shown (harbor, kujo_boat):* Kujo crew on the deck in rain gear, shouting over the wind.
  - **kujo staff:** Isoge! Shuppatsu da! (Hurry! We are leaving!)
- *Shown (harbor, container_maze):* Haru, Ginko and a soaked Dobu-kai rat pressed behind a container, wind howling past.
  - **dobu grunt:** Your old rat. Top cage. They loaded him first.
  - **Ginko:** When that boat clears the breakwater, he is gone.
  - **Haru:** Then it doesn't clear the breakwater.

### M49 White Cat, Red Neon (about 21 s)

**Premise:** Shiro waits on the highest light in Kurohama. Tetsu walks to him alone.

**Follows:** M46_tetsu (Tetsu leaves alone to face Shiro; Ginko: "He always was. Come. We follow."). M47 and M48 are held back side jobs. M49 already opens with M49_climb (the roof door); this intro plays before it.

**Bridge:** The walk Ginko promised: through the typhoon to Kurosawa HQ, Tetsu ahead, Haru and Ginko behind. It ends at the foot of the building, so M49_climb's open roof door picks up.

- *Shown (kurosawa_hq, genkan):* Establishing: the Kurosawa-gumi building in the typhoon, rain sideways, the huge red neon sign flickering on the roof. Tetsu, small and alone, walks up the flooded street to the genkan.
  - **Tetsu:** The highest light in Kurohama. Of course he chose it.
- *Shown (kurosawa_hq, office_tatami):* Cut-away, partial: a lit window on the second floor. A man's silhouette kneels at the kamidana and does not move. (Old Kurosawa. If the interior is not built, a painted still of the lit window from the street.)
- *Shown (kurosawa_hq, roof_sign):* On the neon sign's frame, a white cat sits in the red glow, rain running off him, his bell stuffed silent.
  - **Shiro:** Thirty years, old rat. I kept the bell quiet for you.
- *Shown (kurosawa_hq, genkan):* Haru and Ginko soaked behind a planter across the street.
  - **Ginko:** He is not hiding. He wants to be seen.
  - **Haru:** Denki packed my thread-line twice. I checked it three times.

### M50 Oath of the Gutter (about 21 s)

**Premise:** The war is over. One easy run before the feast.

**Follows:** M49_rescue (Shiro walks into the rain and leaves his bell; Tetsu: "Good. It means we are alive.").

**Bridge:** The morning after. The storm is gone and the city is washed clean. At home, Miso has been waiting all night.

- *Shown (shotengai, west_exit):* Establishing: dawn sun reaches into the arcade for the first time in the game. Puddles shine; a sweeper whistles as he works.
  - **sweeper:** Ii tenki da na. (Nice weather, isn't it.)
- *Shown (den, hatch):* Tetsu and Haru, soaked and bandaged, climb down the hatch. Miso waits with her hands on her hips.
  - **Obaa Miso:** All night on a roof! In a typhoon! Both of you!
  - **Tetsu:** We were very careful, Miso.
  - **Obaa Miso:** Careful! Ha! Sit. Soup at sundown. Everyone. That is an order.
- *Shown (den, spawn_nest):* Close: Haru's gold chain. Hanging from it now, a small brass bell stuffed with paper.
- *Shown (den, hatch):* Ginko, the first sunlight on her silver fur.
  - **Ginko:** Haru. One more run before you sleep.

## Opening cut, P7-362

Anmol (2026-11-19): the opening felt long. Before, New Game played CH1_intro (twelve shots, about 80 s with the voices), the Chapter 1 card, then M01_intro (four shots, about 23 s): Haru moved about 1.5 to 2 minutes after New Game. Now CH1_intro is seven shots, 40.4 s before the card (44.0 s with it), and M01_intro is three shots, 12.4 s. Measured in `opening_time` (real time, no skip): New Game to M01 control 62.4 s on a machine alone, of which 4.1 s is New Game's first load (the shotengai, cold) and 58.3 s runs from the opening's first frame.

Only the existing voice files are used. No line is cut mid audio: every kept line has a `duration` of its voice file plus 0.25 s, and a shot still holds while its voice plays. Rules for the cut: keep the strongest images (the s1 dolly onto Haru, the rules over the live rat, Tetsu naming the city and the clan), keep what later scenes need (the wiretaps and the rat couriers, the clan's name and home, the cup, Haru wanting it, the drip, Ginko's secret test), cut the asides.

CH1_intro, in order:

| Shot | Line | Kept or cut | Why |
|---|---|---|---|
| s1 (arcade dolly onto Haru, 黒浜 KUROHAMA) | Tetsu: Kurohama. A port city where the rain never really stops. | kept, as is | The strongest image; sets the city. P7-305 is blocked, so s1 is unchanged. |
| s2 (rule 1 Stay unseen, the officer's beam) | Tetsu: The police listen to every phone in this town. | kept, 4.4 s | The wiretap is the story's start (Mori, the capsules, M04 Kurosawa does not trust phones). |
| s2b (close on the capsule in his jaws) | Tetsu: So the bosses stopped calling. They started sending us. | kept, 5.6 s | Why rats carry messages. Rule 2 Carry the capsule now types on here. |
| s3 (Haru runs to the tobacco machine, rule 2) | Tetsu: A capsule in a rat's mouth is a message no one hears. | cut | Says again what s2b just said; rule 2 moved to s2b. |
| s4 (the Hotaru Ramen noren, 鼠組 The Nezumi-gumi) | Tetsu: Under Hotaru Ramen, behind the steam, lives the Nezumi-gumi. | kept, 6.1 s | The clan's name and home (M02 is the ramen kitchen). Rule 3 Bring it home now types on first, then the clan's name. |
| s6 (the dark kitchen, rule 3) | Tetsu: We carry what humans cannot. In return: food, shelter, and the right to exist. | cut | The longest line (8.2 s) and a third region load; rule 3 moved to s4. M02 shows the kitchen and the food deal. |
| s5 (Obaa Miso at her pot) | Tetsu: Obaa Miso feeds us, and scolds us for it. | cut | Miso introduces herself in M02 (P7-398: M01 no longer names her). |
| s5b (Ginko over her map, Denki at his bench) | Tetsu: Ginko plans every run. Denki chews wires and calls it science. | cut | Ginko is on screen and speaking in M01_intro right after; Denki in the den and M05. |
| s5c (Denki's spark) | Denki: It IS science! Mostly! Ow! | cut | Goes with the line above. |
| s5c | Miso: Denki! Not the stove wire! | cut | Goes with the line above. |
| s7 (the shrine, the cup, Kobu, rule 4 Earn the cup) | Tetsu: Every runner dreams of the cup. The sakazuki. | kept, 5.2 s | The chapter's goal (M10 Sakazuki). Kobu stays in the shot, silent. |
| s7 | Kobu: Is it real? Can I touch it? | cut | An aside; Kobu's own story starts in M07. |
| s8a (close on Haru asleep) | Tetsu: And tonight, a young one sleeps who wants it more than any. | kept, 5.8 s | Haru's want: it links the cup to him. |
| s8a | Haru: Mmh... dumplings... mine... | cut | An aside; M01 opens on his own wake line. |
| s8 (push in to the follow framing, HARU) | Tetsu: His name is Haru. His story begins with a drip. | kept, 6.8 s | His name and the hand over to M01 (the rain and the drip). |

M01_intro, in order:

| Shot | Line | Kept or cut | Why |
|---|---|---|---|
| s1 (silent, under the hatch) | none | cut | A 3.4 s establishing beat; the two shot opens the scene now. |
| s2 (Tetsu and Ginko at the hatch) | Tetsu: That one. The boy who talks in his sleep. | kept, 4.2 s | Tetsu picks Haru. |
| s2 | Ginko: He snores too, Oyabun. And he eats for three. | cut | A joke; "So did I" still answers "talks in his sleep". |
| s3 (their view of Haru, the pan to the shrine) | Tetsu: So did I. Wake him. See if his feet are quieter than his mouth. | kept, 5.4 s | The test. |
| s4 (close on Ginko) | Ginko: I will not tell him it is a test. | kept, 2.8 s | Sets up M01's end ("Was that the test?", "That was the stairs"). |

The cut lines and their voice files stay in `src/data/dialogue/CH1.json` (unused) in case a later scene wants them.

## Opening cut again, P7-395

Anmol (2026-11-21), with feedback from a few players: the clan's story and the game intro were still too long. P7-362 left CH1_intro at 40.4 s before the card and M01_intro at 12.4 s: New Game to Haru in control took about 60 s. Now CH1_intro is three shots, 19.5 s before the card, and M01_intro is two shots, 9.6 s (each shot runs to its line's end plus a 0.4 s tail). Measured in `opening_time` (real time, no skip, machine alone): New Game to M01 control 38.9 s, of which 4.1 s is New Game's cold first load; from the opening's first frame to control 34.8 s (CH1_intro 19.7 s, the card 3.6 s, the den load 1.5 s, M01_intro 9.6 s, 0.3 s to control). The opening keeps the mood and who Haru is; the rest is told in play, where it matters.

Rules for this cut: keep the city, the clan's name and home, and Haru's name and the drip. Move the courier premise and the cup into play. Keep a rule card only where it costs no time (over a kept shot). Every kept line still plays whole (its `duration` is the voice plus 0.25 s; the shot holds while it plays).

CH1_intro, kept shots:

| Shot | Line | Time | Shows |
|---|---|---|---|
| s1 (arcade dolly onto Haru on the grate, 黒浜 KUROHAMA) | Tetsu: Kurohama. A port city where the rain never really stops. | 6.6 s | The city. Unchanged (P7-305), with its prewarm; Haru carries the capsule. |
| s4 (the Hotaru Ramen noren, 鼠組 The Nezumi-gumi) | Tetsu: Under Hotaru Ramen, behind the steam, lives the Nezumi-gumi. | 6.1 s | The clan's name and home. The one rule card left types on first: "The clan's rule: What you carry, you bring home." (P7-398; was "Bring it home.") |
| s8 (push in to the follow framing, HARU) | Tetsu: His name is Haru. His story begins with a drip. | 6.82 s | His name and the hand over to M01. The cut into the den (a dip) is now s4 to s8. |

P7-398 fixed four seams this cut left:
- s4's rule card read "Bring it home." with no "it" yet (the capsule is first named in M04). It now reads "The clan's rule: What you carry, you bring home." (on screen only, no voice).
- s8's line names a drip that was not in frame. A leak in the vault over Haru's nest (den drip `den_nest_leak`, rain only) now drops on the floor by his nose, with its plink, in s8 and when M01 wakes him ("Is that rain?").
- M01's woken pup line, Ginko's "Baka. Obaa Miso will hear of this." (M01_200), named Miso before M02 introduces her. It is now "Baka." (vo_M01_041, the same take cut after the first word).
- M01_intro s3: Tetsu's "So did I." answered a cut line. It is cut off the front of the take (see M01 above).

CH1_intro, cut now:

| Shot | Line | Why | Told where now |
|---|---|---|---|
| s2 (rule 1 Stay unseen, the officer's beam) | Tetsu: The police listen to every phone in this town. | The wiretap: story set up, not mood. | The M04 intro (Paper in a Capsule): Haru "Warm? Who carries a message in their pocket?", Tetsu "Men who cannot trust a phone. Mori listens to every line in Kurohama." (vo_M04_intro_030, voiced), then M04's brief: "A capsule has a letter inside. The humans want it kept secret." That is the first courier job, so the premise lands where the player first carries a capsule. M29's wiretap lines follow from it. |
| s2b (close on the capsule, rule 2) | Tetsu: So the bosses stopped calling. They started sending us. | Goes with s2. | As above. |
| s7 (the shrine, the cup, Kobu, rule 4) | Tetsu: Every runner dreams of the cup. The sakazuki. | The cup is the chapter's goal, but it pays off in M10. | M01 at the shrine (event `reached_shrine`, dialogue M01_shrine): Haru "One day I drink from the cup. The sakazuki." (M01_082, vo_M01_039, new), Ginko "Every runner dreams of that cup. Run first." (M01_084, vo_M01_040, new). M10 then names it again ("Tonight is your sakazuki, Haru."). |
| s8a (close on Haru asleep) | Tetsu: And tonight, a young one sleeps who wants it more than any. | Haru wanting the cup. | Haru says it himself at the shrine in M01 (M01_082). CH5's "I came for a cup." still has its set up. |

M01_intro: s2 (Tetsu: That one. The boy who talks in his sleep., 4.2 s) and s3 (Tetsu: (P7-398: "So did I." cut) Wake him. See if his feet are quieter than his mouth., 5.4 s, holds on Haru 3 s, then pans to the shrine and fades into M01) are kept. s4 (close on Ginko, "I will not tell him it is a test.") is cut: Tetsu's line already sets the test, and M01's end ("Was that the test?", "That was the stairs") still reads. The cut line is under `cutLines` in M01_intro.json; the cut shots of both files are under `cutShots`.

Story check (P7-395): later dialogue was searched for the wiretap ("phone", "wiretap", "listens"), the capsule premise ("capsule", "courier", "message") and Haru wanting the cup ("cup", "sakazuki"). M04 intro, M04, M29 and the den's Runner line come after the M04 intro tells the premise; M10, CH3 and CH5's "I came for a cup" come after M01's shrine lines. Nothing refers to a cut shot.

## Notes for staging (P7-354)

- Every place and anchor is from `harness/data/regions.json`. Shots without lines are about 2.5 s; the others are timed from their lines.
- Humans with no 3D model yet (the izakaya master, old Kurosawa) are only hands or a silhouette in a lit window.
- M24 and M28 end on a shot in the past era, so the flashback opens on a match cut. M01 plays after CH1_intro and the Chapter 1 card; M49 plays before M49_climb.
