# Speaker audit (P4-074)

Every line said in the world needs its speaker there when it plays. A line is either the player's, said in person (the speaker
stands near: `MissionRuntime.onSpeaker` checks every played line in `verify --mission`; 8 m for a rat, 12 m for a human, cat
or crow), or off screen by design (`offscreen` on the line: `handler` Ginko guiding on the job, `radio` Denki's radio,
`narrator` old Tetsu telling a flashback, `unseen` heard behind a wall, door or grate; STORY.md "Who is there when a line
is said").

Made by `node harness/bin/speakeraudit.mjs` from the dialogue files and the runs: harness/reports/p4074_run2.json, harness/reports/p4074_run3.json, harness/reports/p4074_run4.json, harness/reports/p4074_run5.json, harness/reports/p4074_run6.json, harness/reports/p4074_run7.json, harness/reports/p4074_run8.json.
The static half is enforced by `src/missions/audit/speakerAudit.test.ts`.

## Gaps found and how they were fixed (2026-10-28)

| Mission | Gap | Fix |
|---|---|---|
| M07 | Ginko's brief in the den, and the end talk (Miso, Ginko, Kobu) at the nest with Miso and Ginko absent | Ginko by the kitchen pipe for the brief; Miso and Ginko wait at Haru's nest (`MissionDef.cast`); the end is now the homecoming scene `M07_home` (Miso hugs Kobu, Ginko has the last word) |
| M01 | Ginko's end talk ("Finally. You are slow, but you are quiet.") with no Ginko | Ginko waits by the hatch for the last beat and the end talk (cast) |
| M02 | Ginko's brief in the den, Obaa Miso's end talk at the pantry with no Miso | Ginko by the pipe for the brief, Miso by her pantry for the end (cast) |
| M04 | Ginko's "Sit. Listen." brief, and Ginko and Tetsu's end talk at the noren, with neither there | Ginko by the hatch for the brief; Ginko and Tetsu wait at the ramen noren (cast) |
| M16 | Kobu's "Are they safe?" and Ginko's "Otsukare" at the nest with neither there | Kobu and Ginko wait at Haru's nest (cast) |
| M18 | Denki's hand over at his vent and his calls on the alley course with no Denki in the alley | Denki on the vent's sill for the alley part (cast); his fall, retry and idle lines are skipped on the roof before he is at the hatch |
| M27 | Denki's firecracker hand over at the vent with no Denki | Denki at the vent behind the window unit (cast); Ginko's lines there are on his radio |
| M23 | Denki's lines with no Denki | Marked `radio` (M23 is the radio check) |
| M24, M28 | Old Tetsu speaking over the flashback with no Tetsu | Marked `narrator` (the broth scene still casts him) |
| M17, M28, M01, M22 | The izakaya cook and the drinker, the kitten under the grate, Miso's sleep talk, Karasu's caw over the roofs | Marked `unseen` |
| All | Ginko's guiding lines on the job | Marked `handler` |
| M07, M16 (P4-084 review of the `handler` lines) | "Listen for his squeaks" (M07_040) marked handler while Ginko stands at the den pipe; "All four" (M16_190) marked handler in the end talk with Ginko at the nest | Both in person. M07_040 plays only while Haru is still in the den; up the pipe first, the find step starts with the same words over the whisker line (M07_045, handler). The other handler lines were read again: each is said on the job, away from the den, and stays handler. |

## Every speaker, every mission

| Mission | Speaker | In person | Off screen by design | How they are there | Runtime evidence | Present |
|---|---|---|---|---|---|---|
| M01 | ginko | 3 | handler 21 | waits beside the hatch for the last beats (MissionDef.cast, during m01_pups and m01_end) | 3 near (farthest 0.8 m) | yes |
| M01 | miso | 0 | unseen 1 | - | no in-person line played | n/a (off screen only) |
| M01 | pup | 4 | - | the sleeping pups in their nests (their barks) | 2 near (farthest 0.6 m) | yes |
| M02 | ginko | 2 | handler 17 | beside the kitchen pipe for the brief (MissionDef.cast, during m02_pipe) | 2 near (farthest 0.5 m) | yes |
| M02 | miso | 2 | - | by her pantry for the end talk (MissionDef.cast, during m02_drop and m02_end) | 2 near (farthest 0.8 m) | yes |
| M04 | ginko | 6 | handler 13 | by the hatch for the brief, at the ramen noren for the end (MissionDef.cast) | 6 near (farthest 4.8 m) | yes |
| M04 | tetsu | 1 | - | at the ramen noren for the end talk (MissionDef.cast, during m04_back and m04_end) | 1 near (farthest 0.5 m) | yes |
| M05 | denki | 9 | - | at his vent in the alley (the script's DenkiActor) | 7 near (farthest 0.3 m) | yes |
| M05 | ginko | 0 | handler 12 | - | no in-person line played | n/a (off screen only) |
| M07 | ginko | 4 | handler 10 | beside the kitchen pipe for the brief, at Haru's nest for the end (MissionDef.cast; cutscene M07_home) | 3 near (farthest 0.6 m) | yes |
| M07 | kobu | 14 | - | the escort (spawned by the script; cutscene M07_home) | 12 near (farthest 2.8 m) | yes |
| M07 | miso | 2 | - | at Haru's nest for the walk home and the end (MissionDef.cast; cutscene M07_home) | 2 near (farthest 0.5 m) | yes |
| M09 | ginko | 0 | handler 13 | - | no in-person line played | n/a (off screen only) |
| M09 | mori | 8 | - | Inspector Mori, a guard on the street; the wrapper cutscene stages him | 2 near (farthest 1.6 m) | yes |
| M10 | ginko | 6 | handler 4 | the clan in the den (the script's addClan) | 6 near (farthest 4.8 m) | yes |
| M10 | miso | 7 | - | the clan in the den, at her stove (addClan) | 7 near (farthest 3.4 m) | yes |
| M10 | mori | 1 | - | the CH1_end cutscene stages him | 1 near (farthest 1.1 m) | yes |
| M10 | tetsu | 6 | - | on his mat (addClan), the finale cutscene CH1_end | 6 near (farthest 1.0 m) | yes |
| M11 | bagman | 3 | - | the bagman, a guard | 1 near (farthest 2.2 m) | yes |
| M11 | ginko | 0 | handler 23 | - | no in-person line played | n/a (off screen only) |
| M11 | staff | 3 | - | parlour staff, a guard | 1 near (farthest 4.5 m) | yes |
| M16 | exterminator | 3 | - | the Kujo exterminators, guards | 1 near (farthest 3.2 m) | yes |
| M16 | ginko | 2 | handler 12 | in the den for the end talk (MissionDef.cast) | 1 near (farthest 0.6 m) | yes |
| M16 | kobu | 1 | - | in the den for the end talk (MissionDef.cast) | 1 near (farthest 0.5 m) | yes |
| M16 | miso | 2 | - | the M16_flood cutscene | 2 near (farthest 0.4 m) | yes |
| M16 | pup | 3 | - | the four escorted pups | no in-person line played | yes |
| M16 | tetsu | 8 | - | the M16_flood cutscene | 7 near (farthest 1.0 m) | yes |
| M17 | dobu_grunt | 10 | - | the Dobu-kai rival rats (spawned by the script) | 5 near (farthest 5.6 m) | yes |
| M17 | drunk | 0 | unseen 1 | - | no in-person line played | n/a (off screen only) |
| M17 | ginko | 0 | handler 28 | - | no in-person line played | n/a (off screen only) |
| M17 | izakaya_cook | 0 | unseen 1 | - | no in-person line played | n/a (off screen only) |
| M18 | denki | 16 | - | at his vent in the alley (MissionDef.cast), at the roof hatch from the way back (the script's DenkiActor) | 13 near (farthest 7.3 m) | yes |
| M18 | ginko | 0 | handler 7 | - | no in-person line played | n/a (off screen only) |
| M18 | maintenance_worker | 2 | - | the roof worker, a guard | 1 near (farthest 3.8 m) | yes |
| M20 | dobu_grunt | 4 | - | the ambush rats (rivals) | 4 near (farthest 2.4 m) | yes |
| M20 | dobu_thief | 2 | - | the thief (a rival, then the CH2_end staging) | 1 near (farthest 4.5 m) | yes |
| M20 | ginko | 0 | handler 13 | - | no in-person line played | n/a (off screen only) |
| M20 | gonzo | 3 | - | Gonzo in the CH2_end staging | 3 near (farthest 0.7 m) | yes |
| M22 | crow | 1 | - | the crows | no in-person line played | yes |
| M22 | ginko | 0 | handler 17 | - | no in-person line played | n/a (off screen only) |
| M22 | karasu | 6 | unseen 1 | Karasu at her nest | 4 near (farthest 2.0 m) | yes |
| M23 | denki | 0 | radio 5 | - | no in-person line played | n/a (off screen only) |
| M23 | ginko | 0 | handler 12, radio 2 | - | no in-person line played | n/a (off screen only) |
| M23 | priest | 2 | - | the priest, a guard | no in-person line played | yes |
| M23 | white_cat | 7 | - | Shiro (the hunting cat) | 2 near (farthest 3.1 m) | yes |
| M24 | kit_shiro | 3 | - | the kitten follower | 2 near (farthest 0.7 m) | yes |
| M24 | miso | 4 | - | the M24_broth cutscene | 4 near (farthest 1.1 m) | yes |
| M24 | old_cook | 3 | - | the old cook, a guard | 1 near (farthest 1.6 m) | yes |
| M24 | tetsu | 4 | narrator 7 | in the present den for the M24_broth cutscene | 4 near (farthest 0.5 m) | yes |
| M26 | attendant | 1 | - | the attendant, a guard | 1 near (farthest 5.0 m) | yes |
| M26 | bather | 4 | - | the sleeping bathers | 2 near (farthest 0.4 m) | yes |
| M26 | ginko | 0 | handler 16 | - | no in-person line played | n/a (off screen only) |
| M26 | mori | 3 | - | Mori in the bath, a guard | no in-person line played | yes |
| M27 | denki | 6 | - | at the vent behind the window unit (MissionDef.cast) | 6 near (farthest 0.4 m) | yes |
| M27 | ginko | 0 | handler 16, radio 5 | - | no in-person line played | n/a (off screen only) |
| M27 | mori | 7 | - | Mori, the tailed man and the man at home (guards) | 3 near (farthest 7.1 m) | yes |
| M28 | dogcatcher | 2 | - | the dogcatcher at the van and in the M28_flood cutscene | 1 near (farthest 0.8 m) | yes |
| M28 | kit_shiro | 2 | unseen 1 | the kitten in the M28_flood cutscene staging | 1 near (farthest 0.9 m) | yes |
| M28 | pup | 4 | - | the pups young Tetsu carries | 5 near (farthest 0.2 m) | yes |
| M28 | tetsu | 0 | narrator 13 | - | no in-person line played | n/a (off screen only) |
| M30 | crow | 1 | - | the crows | no in-person line played | yes |
| M30 | ginko | 0 | handler 14 | - | no in-person line played | n/a (off screen only) |
| M30 | karasu | 10 | - | Karasu over the roofs | 9 near (farthest 9.7 m) | yes |
| M30 | shiro | 11 | - | Shiro (the boss chase) | 9 near (farthest 8.3 m) | yes |
