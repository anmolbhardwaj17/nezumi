# Voice run: making every voice line

This turns the 2372 lines in `harness/requests/voice.json` into game audio, using the final cast in `harness/data/voice_cast.json`. Nothing here is run for you. You start it.

## What it does

- Finds each speaker's voice. A speaker is either a cast voice itself (Haru, Ginko) or listed in a cast voice's `covers` list (the five officer types use `police_officer`). It stops if any speaker has no voice.
- One speaker is skipped on purpose: `kit_shiro` (6 lines, only "Mew"). It is listed in `harness/data/voice_skip.json` and is made as sound effects, not voice.
- Sends each line to ElevenLabs (model v3), at most 3 at a time.
- Applies the cast's toon or tempo with ffmpeg (Ginko, young Tetsu, Shiro, the thieves and the market cat get the light toon; Denki is slowed to 0.85).
- Normalises loudness to about -20 LUFS with a true peak under -1.5 dB, then runs the auto checks.
- A clip that fails the checks is made once more. If it fails again it is listed in the report.
- Saves each clip as `public/assets/audio/voice/<voice id>.mp3` (for example `vo_M01_001.mp3`) and adds it to `public/assets/manifest.json`. The game plays a line when its manifest entry exists. The un-processed download is kept in `assets_inbox/voice_raw/<voice id>.mp3`, so a normalise can be redone for free.

## Settings

In `.env` (never printed):

- `ELEVENLABS_API_KEY=...`
- `ELEVENLABS_KEY_CAP=70000` : the credit cap you set on the key in ElevenLabs. Default 9000 if the line is missing. `status` prints it.

## Before the first real run

1. See the plan and the cost (spends nothing):

   `node harness/bin/elevenlabs.mjs batch --dry`

   One chapter: `node harness/bin/elevenlabs.mjs batch --dry --chapter 1`

   The dry run lists every speaker with its voice, toon and line count, a table per chapter, and the credit estimate (low is 0.22 credits per character, the measured v3 rate; high is 1 per character).

2. A tiny live test, about 15 credits. It makes 3 lines of mission M01:

   `node harness/bin/elevenlabs.mjs batch --missions M01 --limit 3 --approved`

   Open the game, play M01, and listen. Then go on.

## The commands

Chapter by chapter (recommended):

```
node harness/bin/elevenlabs.mjs batch --chapter 1 --approved
node harness/bin/elevenlabs.mjs batch --chapter 2 --approved
node harness/bin/elevenlabs.mjs batch --chapter 3 --approved
node harness/bin/elevenlabs.mjs batch --chapter 4 --approved
node harness/bin/elevenlabs.mjs batch --chapter 5 --approved
node harness/bin/elevenlabs.mjs batch --chapter extra --approved
```

Everything in one go (about 1 hour 10 minutes; `caffeinate -i` keeps the Mac awake):

```
caffeinate -i node harness/bin/elevenlabs.mjs batch --approved
```

Some missions only: `--missions M01,M02`. The chapters come from `harness/data/missions.json`. Files named `CH1` to `CH5` (the chapter intros and cutscenes) belong to their chapter. `extra` is the 15 `HARU` lines.

Other options: `--max-credits N` (the run budget), `--concurrency 1` to `3` (3 is the highest it allows), `--limit N`, `--force` (make lines again even if a clip exists; this spends credits).

## The safety limits

The run stops cleanly, saves its work and prints a summary when any of these is reached:

- fewer than 1000 credits would be left in the account;
- the key cap (`ELEVENLABS_KEY_CAP`) would be passed;
- the run budget `--max-credits` would be passed (default: a bit over half again the measured cost of the lines you chose);
- ElevenLabs says the quota or key is used up or refused.

Before every request it reads your balance. A busy answer (HTTP 429) makes all workers wait: the delay grows each time, has some randomness, and follows the Retry-After header. Server errors and network errors are tried again up to 3 times. A line that still fails is listed, and the run goes on with the next line.

## Stop and resume

- Stop: press Ctrl-C once. It finishes the 3 lines in flight, saves, writes the report and exits. Press Ctrl-C twice to quit at once (a line in flight may be paid for but not saved; its raw file is kept if it arrived).
- Resume: run the same command again. A line whose clip already exists and passed the checks is skipped, so it costs nothing. A line with a download but no final clip is only processed again, also free.

## Where things land

- Progress: a line every 50 lines in `harness/reports/elevenlabs/voice_batch.log`.
- The report of each run: `harness/reports/elevenlabs/batch_<time>.json`, and the newest as `batch_latest.json` (counts made, skipped, failed with reasons, warnings, credits used, balance after).
- The per-line check results: `harness/reports/elevenlabs/voice_state.json`.
- Every credit spent: `harness/reports/elevenlabs/credits.jsonl`.
- Re-run the checks on a finished set with no credits: `node harness/bin/elevenlabs.mjs batch --dry` shows what is done; a normal run skips finished lines.

## After the run

Tell Claude it is done. The next step (P7-351) checks the report, lists lines that failed, and plays M01 and one later mission in the game to confirm the new voices play.
