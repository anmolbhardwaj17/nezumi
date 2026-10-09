# NEZUMI experience audit

Date: 2026-10-10. Read-only audit for Anmol. No game code, tasks or commits were changed.
Sources: backlog.json, task.mjs status and next, inbox.jsonl and inbox_acks.jsonl, reports (latest.json, history, sweep), src/, dist/, assets.mjs stats.
Screenshots: everything cited is in `harness/reports/shots/` and was taken by verify runs on 2026-10-09 and 2026-10-10. No new shots were needed.

## 1. Game flow right now, step by step

| Step | Exists? | How I know | Screenshot |
|---|---|---|---|
| Page load | Yes | Boot to title in 558 ms on this Mac from a local server (latest.json `boot.ms`). No loading screen, the title just appears. | `boot.png` |
| Title screen | Yes | Key art, New Game, Continue (greyed "No save" until a save exists), Chapter Select (greyed "Soon"), Settings, Fullscreen, Credits. `src/ui/title.ts`. | `title_keyart_1920x1080.png`, `ui_title_continue.png` |
| New Game | Yes | Starts the first built mission, M01, straight away. Asks before erasing a save. `src/main.ts` `firstStory()`. | `M01_start.png` |
| Continue | Yes | Starts `lastMission` or the next unfinished mission. No den hub in between. | `ui_title_continue.png` |
| Intro or opening cutscene | No | No cutscene sequencer yet (P2-032). M01 opens with Haru waking in the nest and a subtitle line. | `m01_beat1_wake.png` |
| Den hub between missions | No | The den exists as a mission region only. Hub with Ginko, mission select, Miso, wardrobe spot is P2-026. | `den_night_spawn.png` |
| Mission briefing | No | No briefing screen. Objectives appear in the top left tracker. Briefing is part of P2-026. | `hud_mission_start.png` |
| Mission | Yes, 2 of 50 | M01 Rain on Tin (den, tutorial), M02 Kitchen After Close (den to ramen kitchen, first stealth). | `m01_beat5_pups.png`, `m02_beat2_cone.png` |
| Getting caught | Yes | Cook spots the rat, eye goes red, wind-up, stomp, mission fails with reason "caught". Log: alert 35.8 s, fail 36.5 s. | `m02_caught_eye.png` |
| Retry and checkpoints | Yes | Results screen says CAUGHT, Retry is focused. Retry puts the rat back at the last checkpoint with progress kept. Pause has Restart Checkpoint. A hard fall knock out skips the results and restarts at the checkpoint with a toast. | `m02_caught.png`, `ui_pause.png` |
| Results screen | Yes | Grade (S to D), time, times seen, hidden cheese x of 3, objectives, one optional goal, cheese earned, new best. Next, Play Again, Quit. | `M01_end.png`, `M02_end.png`, `ui_results.png` |
| Back to the den | No | Results go to the next mission or the title. No hub return. | `M02_end.png` |
| Between-region travel | Partial | M02 walks from the den pipe into the kitchen with a fade. The playable 3D connector pipe is P2-076. | `m02_beat1_pipe.png` |
| Chapter cards | No in game | Five chapter card images exist and are framed in the art bench only. The in-game card is P2-035. | `art_keyart_chapter1_card_night.png` |
| Credits | Stub | One page: "Art and portraits: Anmol. Full credits are coming." `src/ui/title.ts` line 67. | none |

What a first-time player gets today: title, then about 1 minute of M01 tutorial, then about 3 minutes of M02 stealth, then the results offer nothing new (M03 is not built, so there is no Next button on a real save).

## 2. Feature table

| Feature | Status | Evidence |
|---|---|---|
| Movement, current feel | Built and verified (snappy preset) | One table in `src/actors/player/moveTuning.ts` from P2-057 and P2-058: walk 1.1, sprint 2.6 m/s, fast accel (tau 0.05 s), air control 0.65, coyote, buffer, double jump flip, roll. Weighty default is Planned: P2-101 to P2-107. |
| Camera follow | Built and verified | P2-059: auto follow after 1.5 s, Strong, Gentle, Off setting, lookahead, no zigzag. P2-092 fixed ledge walk-offs. `move_seq_camera_follow` frames. |
| Tight-space camera | Built and verified | P2-071, P2-072: 1.5 body lengths, wall fade, tunnel framing, FOV 62. `before_tight_den_drawers_inside.png` vs current den shots. |
| Rat skeleton and spine | Partial | Bone rig, anatomy, foot IK, gallop, verb poses done (P2-051, 052, 054, 055, 056). Surface-following spine P2-081 is verifying now (`rat_seq_corner_floor_wall_side_5.png` shows the body curving up a wall). P2-053 pose clips is blocked after 3 fails. |
| Facial expressions | Partial | Face rig, ten presets, blinks, glances, no red eyes: P2-073 done (`rat_face_ginko_curious_face_three_quarter.png`). Driving them from dialogue and stealth: P2-074, moved to P7. |
| Idle behaviours | Planned (P2-077, P7, priority 4) | Not in code. |
| Stealth: HUD eyes | Built and verified | Eye over each human, fills and changes colour and shape. `hud_eyes_alert.png`, `hud_eyes_all_colorblind.png`. |
| Stealth: noise ring | Built and verified | Ring on the floor around the rat. `m01_beat5_pups.png`. |
| Stealth: light gem | Built and verified | Bottom left chip: Hidden, Dim, Lit. `den_light_gem_dark.png`, `den_light_gem_lit.png`. |
| Stealth: see guard vision | Built (M02) | Pale floor cone, taught by Ginko. `m02_beat2_cone.png`. |
| Guidance: objective marker | Built and verified | Lantern icon with distance, edge arrow off screen, setting to hide it. `M01_start.png`. |
| Guidance: head glances | Built | Head glances at the objective within 2.5 m (`src/actors/rat/lookTargets.ts`, P2-057). |
| Guidance: rat sense ability | Not planned | No code, no task, not in GAME.md. |
| Caught to back in control | Built | About 0.7 s from full alert to the stomp, then the results screen waits for one press of Retry, then about 1 s to reload at the checkpoint (m02_caught log: fail 36.5 s, back on the ground by 38.1 s including 0.95 s of test waits). Total is about 2 s plus one button press. |
| Checkpoint frequency | Built | M01: 3 checkpoints over 6 steps (bot run 54 s). M02: 3 over 8 steps (bot run 174 s). Roughly one per 1 to 2 minutes of human play. `src/missions/defs/M01.ts`, `M02.ts`. |
| Difficulty options | Not planned | No setting, no task, not in GAME.md. |
| Cooking minigame | Planned (P2-016, P2-017, M03 P2-018) | 12 ingredient icons delivered. No code. |
| Shop | Planned (P2-027) | No code. Save has a cheese count. |
| Wardrobe and visible cosmetics | Partial | Rat sockets and placeholder primitive cosmetics (`src/actors/rat/cosmetics.ts`), a den wardrobe spot. No UI (P2-027). Matching to delivered icons: P7-002. |
| Gadgets | Not started | `gadget` input action and save field exist. No gadget, no task yet (Denki's workshop is in GAME.md). |
| Dialogue, voice, subtitles | Partial | Subtitles with portraits work and never hide the rat (P1-023). Dialogue JSON written for M01 to M40. Voice: 0 of 1461 lines delivered. |
| Music and sound | Placeholder only | 0 real audio files in `public/`. 101 sfx and 14 music requests waiting. Missing sfx play a soft synthesized blip (`src/audio/blip.ts`). No music. Sound is in phase P2B. |
| Cutscenes | Planned (P2-032, P2-035) | One script written, `src/data/cutscenes/CH1_end.json`. No sequencer. |
| Loading screens and tips | Not planned as a task | `src/data/tips.json` is written but nothing in src reads it. GAME.md lists a loading screen with tips. |
| Pause | Built and verified | Resume, Restart Checkpoint, Settings, Fullscreen, Quit to Title. `ui_pause.png`. |
| Settings, every one | Built and verified | Audio: master, music, sfx, voice. Graphics: quality low, medium, high. Controls: look sensitivity, invert X, invert Y, camera follow, toggle sneak, controller rumble, rumble strength, key bindings, reset to defaults. Accessibility: subtitles, subtitle size, objective marker, lightning flashes, colorblind detection icons, camera shake. Plus Fullscreen and Reset settings. `ui_settings.png`, `ui_settings_access.png`. Missing vs GAME.md: resolution scale, motion blur, movement feel (P2-101). |
| Accessibility | Partial | The six options above plus reduced-motion support on the title (`title_reduced_motion.png`). No difficulty or assist options. |
| Keyboard, controller, device prompts | Built and verified | P2-075: Xbox, PlayStation and keyboard glyphs drawn in code, chosen by last input; rumble. `hud_prompt_pad.png`, `ui_bindings_pad.png`. |
| Touch | Planned (P7-007) | Layout scales to a phone (`hud_den_mobile.png`) but there are no touch controls. No "turn your device sideways" screen found in src. |
| Save and continue | Built and verified | localStorage save: missions, best times, grades, cheese, cosmetics. `ui_after_reload.png`, `src/meta/save.ts`. |
| Photo mode | Not planned | No code, no task. |
| Reward feedback | Partial | Cheese chip shows "2 / 3" for 3.2 s on pickup (`m01_beat5_pups.png`), objective complete beats, results grade and "+16 cheese". No pickup sound, particles or fanfare. |
| Weather and atmosphere | Partial | Rain, storm lightning, wet puddles, day, night, flashback looks (`test_street_night_rain`, `den_storm.png`). Glare, god rays, dust, drips: P2-083, moved to P7. Lighting pass: P2B. |
| Art assets | Partial | Images: 164 ready, 102 waiting of 266 requests (201 webp files in `public/assets`, 48 MB). Audio: 0 of 1576. 3D models: procedural; GLB humans parked (P7-005). |

## 3. Missions

| Mission | Status | Notes |
|---|---|---|
| M01 Rain on Tin | Playable end to end | `missions_status.json` playable; sweep 59b8855 OK; bot gets S, 3 of 3 cheese. |
| M02 Kitchen After Close | Playable end to end | Playable; caught and retry path tested in `m02_caught`. |
| M03 Obaa Miso's Stove | Planned P2-018 | Needs cooking P2-016, P2-017 and the movement audit P2-069. |
| M04 Paper in a Capsule | Planned P2-021 | Needs shotengai P2-019 and flashlights P2-020. |
| M05 Grates and Gutters | Planned P2-025 | Needs back_alley P2-022, cat P2-023, shotengai east P2-024. |
| M06 Fifty Yen Run | Planned P2-028 | Needs shop and wardrobe P2-027. |
| M07 The Night Cook's Trap | Planned P2-030 | Needs escort P2-029. |
| M08 Two Drops | Planned P2-031 | |
| M09 The Watcher | Planned P2-033 | Needs cutscenes P2-032. |
| M10 Sakazuki | Planned P2-034, finale P2-035 | |
| M11 to M50 | Design only | In missions.json. Dialogue drafted for M11 to M40. Phases P3 to P6 not planned yet. |

A player can finish only M01 and M02 today, about 4 to 5 minutes of play.

## 4. Numbers

**FPS on this Mac.** GPU: Apple M2 Pro (ANGLE Metal), on AC power. Last full run: sweep `59b8855`, 2026-10-09 17:59 UTC, all 128 scenarios OK.

| Scene | FPS | Draw calls | Triangles | Texture MB |
|---|---|---|---|---|
| test_street night rain | 60.0 | 198 | 195k | 155 |
| den night | 60.0 | 161 | 358k | 190 |
| ramen kitchen night | 60.0 | 127 | 190k | 197 |
| den medium, DPR 2 | 60.0 | 179 | 358k | 222 |
| ramen kitchen medium, DPR 2 | 60.0 | 117 | 189k | 229 |
| den high, DPR 2 | 60.0 | 447 | 880k | 306 |
| street high, DPR 2 | 60.0 | 295 | 272k | 269 |
| human lab, DPR 2 | 60.0 | 55 | 407k | 123 |

Every scene hits 60.0, which is the display cap, so this says nothing about headroom. The target machine in TECH.md is an M1 MacBook Air class. Nothing has been measured on one. Den high uses 447 calls and 880k triangles, well over the medium budget (250, 600k).

**First load.** Boot to title: 558 ms locally (latest.json, 2026-10-09). First den load: about 1.9 s, up from 1.25 s since the bone rig (P7-008 note). Download for the title: main JS 5.5 MB (2.05 MB gzip), navmesh 0.73 MB (0.22 MB gzip), three.js 0.26 MB (0.07 MB gzip), Japanese fonts about 2 MB woff2. So about 4.4 MB over the wire before the title, more on a real network. Whole `dist/`: 64 MB, of which textures 32 MB (loaded per region).

**Known bugs and risks.**
- Open bug tasks: P2-089 rat snags head-on on thin posts and legs (p2), P2-093 flaky checks at the root (p1, building), P3-001 barkId hardcodes CH1_ (p2).
- Blocked: P2-053 pose clip system, failed 3 times (last: the swing cord passes through the snout). Its follow-up P2-084 is done, but P2-053 still shows as blocked and will stop the P2 gate until it is closed or skipped.
- POLISH tasks (P7): P7-003 scene and UI, P7-004 and P7-011 ramen kitchen, P7-009 rat close-ups, P7-010 openings, P7-012 roll and flip, P7-013 UI (key-hint footer wraps at 720p, small stick labels, HUD scale).
- Flakes seen on 2026-10-09: `camera_walkoff` failed in the 18:33 quick run then passed alone; `test_course_run` and `bulky_squeeze` failed in 16:17 runs; `move_feel` and `teleport_pose` failed in earlier --only runs. Light check: 10 borderline dim shots, 0 failing.

## 5. Every mentor message (124)

Status key: done, in progress, queued (task ids), dropped, answered. Number = order in inbox.jsonl.

1. Uploads seemed to vanish from Needs: done, nothing lost, sort fixed.
2, 6, 12, 14, 16, 19, 26, 57, 115. "Keep working" and "will it run on its own": answered.
3. Validate every upload, auto redo bad ones, not too harsh: done (art-reviewer).
4. Needs badge count stale: done.
5. Check art fits the model and game, not just the image: done (61 images still wait for in-game fit).
7, 20, 21, 37. New batches and redos uploaded, please review: done.
8. How to make voices: answered.
9. ElevenLabs API cost: answered (about 350k credits). No key given, 0 voice files so far.
10. Check textures in the real scene, tiling: done (P1-018).
11, 13. Are repeated full test runs wasteful: done (fixed), answered.
15. Scenes too dark: done (P1-019 light check).
17, 18, 23, 28, 38, 39, 43, 44, 46, 52, 53, 54, 63, 72, 88, 93, 95, 108, 109, 114, 118. Status and time questions: answered. Overlap: the same "why so slow" question came up about 10 times.
22. Why 17 monitors: answered, fixed.
24, 25. Progress percent in the dashboard: done. Duplicate pair.
27. Rat too geometric: done (P1-026).
29. Speed up the loop: done. 30. Keep verifier at effort high: done (reverts point 2 of 29).
31, 32, 33. Save unique shots to ~/Downloads/ratgame, not too many: done.
34. New items on Needs: answered.
35. Humans too low-poly: done (P2-036). 36. Humans need features: replaced by P2-041 and P2-042, done (P2-037 skipped). 40, 41, 42. Shoulders and busts: done (P2-041). Overlapping chain of four messages.
45. How many missions: answered (50).
47 to 51. How to make GLB models; "you ask too much": dropped, cards parked, P7-005 offers them later.
55. Pause for 4 days: done, then superseded by 56.
56. Max 20x, builder on opus: done.
58. Safe parallel run-ahead work: done.
59. Movement rework like a classic 3D platformer: in progress. P2-049 to P2-059 done; P2-060 to P2-069 queued. Partly overridden by 119.
60. Art fixes (openings, tail, bloom, debug box): done (P2-045, P2-047, P2-048, P2-086; tail task P2-046 skipped, covered by P2-051).
61. Rat anatomy and bone rig: mostly done (P2-051, 052, 054, 055, 056); P2-053 blocked.
62. A B15 texture landed on the wrong card: done.
64, 65. Tight spaces squished: done (P2-071, P2-072).
66. Facial expressions: P2-073 done; P2-074 moved to P7 by 121.
67. Device-aware prompts and rumble: done (P2-075). Touch: queued P7-007.
68. Mobile is landscape only: partial. Fullscreen and orientation lock done; no rotate screen found in code; touch queued P7-007.
69, 70. Playable 3D gutter between den and kitchen: queued P2-076.
71. Six idle behaviours: moved to P7 (P2-077, priority 4) by 121.
73. Can the builder run beside other work: answered.
74, 75. Use Opus 5.5, also on the verifier: done.
76, 77, 80. Title and key art look too AI: done (P2-080 upscale and encoding); all 8 key art cards set to redo, waiting on Anmol's new images. 77 briefly narrowed the scope, 80 widened it again.
78. Needs shows 1242 items: answered (mostly audio, optional).
79. Can assets be reused across chapters: answered.
81, 82, 83. Pick a poster style: done, style B (painted cover art) locked.
84. Spine like a rigid brick at corners: in progress (P2-081, verifying).
85. Screenshot zoom with arrow keys: done.
86. What is the red brick: answered (matchbox size reference).
87. Camera auto-follow rules: done (P2-059). Overlaps 59.
89. Apply batching and self-check tiers: done.
90. Ears float: done (P2-082).
91. Why only one builder: answered.
92. Safe to delete ChatGPT downloads: answered (yes).
94. Atmosphere polish: moved to P7 (P2-083, priority 4) by 121.
96, 97, 98, 99. Use more parallelism, pick option 1: done (snapshot verify).
100. Are we more efficient now: answered.
101 to 105, 107. Storybook style experiment: dropped (107).
104. Clarify "the set": answered, in-game look stays.
106. Dashboard URL: answered in the terminal.
110. Fail only what a player notices: done (severity rule, POLISH lists).
111. Whole-game estimate in sidebar: done.
112, 113. Live builder and verifier shots on Overview: done.
116. Is the camera work done: answered.
117. No red eyes, cute happy rat: done (in P2-073).
119. Weighty cinematic movement: queued P2-101 to P2-107. Overrides the snappy parts of 59, so P2-057 tuning gets redone.
120. Add phase P2B Look and life: done, planned when P2 closes.
121. Scope control: done (idles, expression driving, atmosphere moved to P7; P2B is lighting and sound only).
122. Why each task takes an hour: answered in the terminal.
123. Apply speed-up a to e: done; P2-093 in progress.
124. This audit: in progress, no ack yet (the 1 unacknowledged message in status).

## 6. Open tasks

60 open: 57 todo, 2 doing, 1 blocked. By priority: p1 22, p2 26, p3 8, p4 4. By phase: P2 42, P3 1, P7 17. (P2-074, P2-077, P2-083 keep their P2 ids but sit in P7.)

Next 10, simulated from backlog.json with the same sort as `task.mjs next` (phase, priority, id, deps done):
1. P2-081 Surface-following spine (doing, verifying)
2. P2-093 Fix flaky checks at the root (doing, building)
3. P2-101 Movement presets as data and the Movement feel setting
4. P2-102 Weighty ground movement
5. P2-103 Weight in the body
6. P2-104 Committed jumps
7. P2-105 Camera weight
8. P2-106 Weighty becomes the default, re-verify missions
9. P2-107 Movement feel proof for Anmol
10. P2-060 Ledge grab, pull up, shimmy, wall kick

Then P2-061 to P2-066, P2-068, P2-076, P2-067, P2-069, then P2-016 onward through P2-035, then P2-089 and P3-001. This matches the order the orchestrator gave. One catch: P2-089 (a p2 bug) lands after all of Chapter 1's p2 feature tasks because it sorts by id. And P2-053 (blocked) must be resolved before the P2 gate.

## 7. Vibe check as a first-time player

**Top 5 that feel good**
1. The title screen. Painted key art of a wet rat in a lantern alley, a clean teal menu, readable hints (`title_keyart_1920x1080.png`). It looks like a real game.
2. M02's teaching moment. A pale cone on the tiles shows where the cook looks, and Ginko says so in one line (`m02_beat2_cone.png`). Stealth is easy to read at a glance.
3. The rat itself. Big glossy eyes with catchlights, a soft body, real whiskers (`rat_face_ginko_curious_face_three_quarter.png`), and the body now curves up a wall instead of tilting like a brick (`rat_seq_corner_floor_wall_side_5.png`).
4. Menus and results are consistent and complete. Grade, time, seen count, cheese, optional goal, new best (`M01_end.png`). Settings have real accessibility options like colorblind eye icons and no lightning flashes (`ui_settings_access.png`).
5. The den has mood. Green neon 本部 sign, graffiti, sleeping pups, cheese chip popping in the corner (`m01_beat5_pups.png`).

**Top 5 that feel cheap, confusing or missing**
1. The first thing you see in game is a faceted low-poly nest that fills the screen (`M01_start.png`, `den_night_spawn.png`). It clashes hard with the painted title. The rat is half hidden in it.
2. The game is silent. Zero real sound or music files, only soft synthesized blips, and no voices. This hurts more than any visual issue.
3. No wrapper around the missions. New Game drops you into M01 with no intro, no den hub, no briefing, no chapter card. After M02 there is nothing to do next: Chapter Select says "Soon", credits are one line. On a fresh save the M02 results even offer "Next: Rain on Tin", going back to M01 (`M02_end.png`).
4. HUD clutter on the rat and mixed messages. The stamina ring, noise ring and a heart chip sit on top of the rat (`m01_beat5_pups.png`, `hud_eyes_alert.png`). In the same shot the objective says "sneak past the pups" while Ginko says "Sprint across before the drip floods it". The night cook has a plain "N" letter as a portrait (`hud_eyes_alert.png`). The results row reads "NEVER FULLY DETECTED." with a stray period (`M02_end.png`).
5. Odd moments a player could hit. The perf view of the kitchen shows the rat hanging upside down from a cord like a dead rat (`ramen_kitchen_medium_dpr2.png`). On a phone held upright the game just runs squeezed, with no "turn sideways" screen and no touch controls (`hud_den_mobile.png`). Humans read as legs and an apron from rat height, which is fine, but their simple box shapes show when the camera tilts up (`m02_caught.png` background).
