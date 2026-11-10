# Harness kit

This kit lets Claude Code build and polish an existing browser game on its own, the way it built the game this kit came from. You mentor. Claude plans, builds, checks every task in a real browser, commits and keeps going. It asks you questions only in Phase 0, about the look of the game. After you sign off a style, it never waits for you.

## What is in the kit

| Path | What it is |
|---|---|
| `CLAUDE.md` | The loop and every rule Claude follows. Phase 0 is at the top. |
| `GOAL_PROMPT.md` | The `/goal` text you paste into Claude Code. |
| `.claude/agents/` | The six helpers: planner, builder, verifier, content-writer, art-director, art-reviewer. |
| `.claude/settings.json`, `.claude/hooks/` | No Claude lines in commits, a guard against risky commands, and a start-of-session status (it also starts the dashboard). |
| `.githooks/commit-msg` | Strips Claude attribution lines from commit messages. |
| `harness/bin/` | The tools: `task.mjs` (backlog, gates), `verify.mjs`, `shoot.mjs`, `lookproof.mjs`, `dashboard.mjs`, `assets.mjs`, `ingest.mjs` and the rest. |
| `harness/verify/` | Scenarios, the quick set, shared paths, perf budgets, look rules, page scripts, milestone play scripts. |
| `harness/design/` | Templates for GAME, STORY, STYLE_BIBLE, TECH, VERIFY, and `templates/` for Phase 0 (interview script, style comparison, reference board, style test task, sign-off checklist, quality audit, city brief, relocation phase). |
| `harness/state/` | Empty starters: backlog with Phase 0, journal, decisions, knowledge, inbox. |
| `harness/requests/` | Empty asset request lists (images, sound effects, music, voice). |
| `harness/dashboard/index.html` | The dashboard page. |
| `docs/GAME_HOOKS.md` | What your game must expose (`window.__game`) so the tools can drive it. |
| `docs/READ_MAP.md`, `docs/ARCHITECTURE.md` | Templates Claude fills in Phase 0. |
| `install.mjs` | Copies the kit into your repo without overwriting anything. |

## Install

1. Copy the kit into your game repo. It never overwrites a file you already have; it lists conflicts instead.
   ```
   node /path/to/harness-kit/install.mjs /path/to/your-game --game "Your Game" --owner "Your Name" --milestone-word level --remote https://github.com/you/your-game.git --branch main
   ```
   Add `--dry` first to see what it would copy. `--milestone-word` is what your game calls its playable units: level, mission, stage, track, race.
2. Install the test tools as dev dependencies and the test browser:
   ```
   cd /path/to/your-game
   npm install -D playwright sharp vitest
   npx playwright install chromium
   ```
3. Turn on the commit hook and fill what the installer could not:
   ```
   git config core.hooksPath .githooks
   grep -rl "{{" CLAUDE.md GOAL_PROMPT.md harness .claude docs
   ```
   Fill any `{{GAME}}`, `{{OWNER}}`, `{{MILESTONE_WORD}}`, `{{REMOTE_URL}}`, `{{BRANCH}}` left in those files. `harness/kit.config.json` holds the settings (build folder, public folder, dashboard port, page params).
4. Merge conflicts by hand. If you already had a `CLAUDE.md`, put its project notes under a heading in the kit's `CLAUDE.md`. If you had `.claude/settings.json`, add the kit's `hooks` and `attribution` blocks to yours.
5. Check `package.json` has a `build` script that writes `dist/index.html` (or set `buildDir` in `harness/kit.config.json`). `typecheck` and `test` scripts are used when they exist.
6. Commit the kit: `git add -A && git commit -m "Add harness kit"`.
7. Check the setup: `node harness/bin/task.mjs status`. It should say `next: PHASE_NEEDS_PLANNING P0`.
8. Start: `harness/bin/start.sh` (it checks the setup, starts the dashboard and starts Claude Code with the goal). Or start Claude Code yourself with `claude` in the repo and paste the text between the markers in `GOAL_PROMPT.md` as `/goal <text>`.

To continue after a stop (a usage limit, a closed terminal, a restart), run `harness/bin/start.sh` again or paste the goal again. All progress lives in files.

## What happens in Phase 0

Phase 0 is called ADOPT and STYLE DISCOVERY. It is the only phase that waits for you.

1. **Adopt.** Claude reads your repo: engine, render setup, current look, what works and what is broken. It writes what it found into the design docs.
2. **Hooks.** A builder adds `window.__game` to your game, only when the page has `?debug=1`. This is how the tools load a level, drive, move the camera, hold time and measure frame time. See `docs/GAME_HOOKS.md`. Your game plays the same without `?debug=1`.
3. **Baseline.** Scenarios and play scripts for what exists, and a measured perf baseline on your machine (frame time, draw calls, load time).
4. **Quality audit.** `harness/design/QUALITY_AUDIT.md`, "why it feels thin": an honest score of visuals, feel, audio, effects, life, UI and performance against a polish bar, with evidence.
5. **Interview.** Claude asks you about references, mood, palette, light, camera and art style, in rounds (`harness/design/templates/STYLE_INTERVIEW.md`). Answer in your own words.
6. **Side by side.** It writes `harness/design/STYLE_OPTIONS.md`: 3 to 5 candidate styles compared on look, feel, measured performance, asset pipeline, AI art prompt fit, tooling, risk, scope and time. Builders render each candidate in your real game behind `?style=<name>`, and you get one image with all of them side by side (`harness/reports/look/style_options.jpg`) with measured frame times.
7. **Sign-off.** It loops until you say yes to one style in your own words. It records your words (`task.mjs signoff`), then writes the style bible, the look rules, the signed perf budgets and the approved reference shots.
8. **Plan.** Only then does it plan the next phases from the game's current state. From here on it never waits for you.

## The dashboard

The dashboard is your window into the build: http://localhost:4477 (change the port with `dashboardPort` in `harness/kit.config.json`).

- It starts with Claude: the session hook starts it when Claude Code starts, and `harness/bin/start.sh` starts it too. You can also run `node harness/bin/dashboard.mjs` yourself.
- **Overview:** the last verification, live shots from the builder and the verifier, recent work and commits.
- **Needs you:** notices (for example a failed push), playtest checklists at the end of each phase, and every asset Claude needs from you. Each card shows the ready-to-paste AI prompt, the size and format to generate, the size it becomes in the game, where it is used, and its status. Press Upload file on the card (or drop the file as `assets_inbox/<id>.png` and run `node harness/bin/ingest.mjs`). Claude reviews uploads and asks for a redo on the same card when one does not work in the game.
- **Levels** (your milestone word): each playable unit with start and end shots and its last result.
- **Tasks:** every phase and task with its acceptance criteria and result.
- **Performance:** frame time per perf scene against your budgets.
- **Messages:** type to Claude here. It reads messages before its next task and replies on the page. You can also type in the Claude Code terminal.
- **Journal**, and in the side bar: progress, time estimates, phases and a "Play latest build" link to a stable copy of the newest verified build.

Assets always go through this board (`assets.mjs` writes `harness/requests/`), never only in chat. Nothing waits for your files: the game uses placeholders until they arrive.

## Using this for a city relocation (example: Barcelona to Delhi)

For a game that moves to a new place, say a driving game from Barcelona to Delhi with all new Delhi assets:
- Phase 0 adds the place to the interview (round 2b: districts, landmarks, roads and traffic, signs and script, light and weather) and fills `harness/design/CITY_BRIEF.md`.
- The style comparison adds fidelity options for a city: stylised low-poly city, stylised realistic, realistic PBR with baked lighting, photo-textured. Each comes with an honest cost for performance at driving speed (draw distance, LOD, instancing, streaming) and for asset volume.
- The quality audit names why the Barcelona build feels thin today (lighting, materials, density, props, sky, handling, speed sense, camera, engine and city sound, dust and skid marks, traffic and life, HUD, frame time while driving).
- After your sign-off, the first phase is a relocation phase (`harness/design/templates/RELOCATE_PHASE.md`): an inventory of every Barcelona-specific asset marked replace, reuse or remove; Delhi art requests in batches on the dashboard; and procedural placeholders first (roads, building massing, signs in the right script, a vehicle kit, street life, sky), so the build never waits for art.
- Builder and verifier briefs carry vehicle examples: speed sense, handling probes, camera at speed, frame time while driving, pop-in at draw distance, collision fairness.

## Switching modes

Tell Claude in the terminal or on the dashboard. `CLAUDE.md` "Modes" lists them: one agent at a time (on), low usage mode (on), lane 2 (off), mid-phase sweep (off).

## Self-test

The kit was tested on a small Vite and three.js driving sample (a box car on a road with the hook contract). From a fresh install: `task.mjs status` and `next` print Phase 0 planning, `verify.mjs --quick` passes the three sample scenarios with frame time numbers, a sample play script passes `--milestone L01`, `lookproof.mjs` shoots, compares and draws a side by side sheet, `verify --all` passes and `task.mjs gate --final` prints `ALL GATES PASSED` after a sign-off, and the dashboard serves its page and a sample texture card with its prompt.

## Inventory

Every file of the original harness and every rule of its CLAUDE.md, with what happened to it: **in kit as is**, **made generic**, or **left out** (with the reason). Game-specific names of the original appear only in this section.

### CLAUDE.md rules

| Rule (original) | Status | Where in the kit |
|---|---|---|
| Where everything is (table) | made generic | `CLAUDE.md` table, plus style discovery, hooks, budgets, relocation rows |
| 1 Never wait for the owner | made generic | rule 1, with the Phase 0 exception and the reason |
| 2 Never block on art or audio | in kit as is | rule 2 |
| 3 Evidence or it did not happen | in kit as is | rule 3 |
| 4 Stay in the repo | in kit as is | rule 4 |
| 5 Writing style, no em dashes | in kit as is | rule 5 |
| 6 Keep learning in files | in kit as is | rule 6 |
| 7 No Claude attribution in git | made generic | rule 7 |
| 8 GitHub remote and push after every verified commit, notices on failure | made generic | rule 8 with `{{REMOTE_URL}}` and `{{BRANCH}}` |
| The loop: orchestrator delegates, reads summaries only | in kit as is | "The loop" |
| Step 1 Status | in kit as is | step 1 |
| Step 2 Mentor first (direction, bug, question, ack) | made generic | step 2, plus mode switches |
| Step 3 Art pass and art review, FIT RECHECK at gates | made generic | step 3, no prompts before sign-off |
| Step 4 Next: TASK, RESUME, PHASE_NEEDS_PLANNING, PHASE_GATE, STUCK, ALL_PHASES_DONE | made generic | step 4, plus `orchestrator` tasks for Phase 0 interviews |
| Gate retry with shared_paths (P4-101) | made generic | step 4 "Gate retry" |
| Step 5 Verify by tier (verifier tier, self-check tier) | in kit as is | step 5 |
| Models and usage, downscale shots to 1600 px | made generic | step 5 "Models and usage" |
| Session log over 15 MB: fresh session | made generic | step 5 "Session log size" (limit in kit.config.json) |
| Commit, done, milestone playable, fail, 3 failures then new approach | made generic | step 5 |
| Play copy after each verified push | in kit as is | step 5 "Play copy" |
| verify --all only at phase gates | in kit as is | step 5 |
| Camera and framing acceptance | made generic | step 5 and VERIFY.md "Writing acceptance criteria" |
| Batching | in kit as is | step 5 |
| Parallel, Run ahead | made generic | step 5, active only with ONE AGENT AT A TIME off |
| Verify on a snapshot | in kit as is | step 5 |
| Polish items from verifiers | made generic | step 5, filed into the last phase |
| Speed rules | made generic | step 5 |
| ONE AGENT AT A TIME | made generic | "Modes", switchable, on by default |
| LOW USAGE MODE (and its cat rework groups) | made generic | "Modes", switchable, on by default; the game's own task groups left out |
| Movement rework block (P2-053 to P2-069) | left out | a NEZUMI task block; its batching idea is in "Batching" |
| Lane 2 | made generic | step 5, off by default |
| Regression sweep only at phase ends, targeted replay, flakecheck run counts, fallback | made generic | step 5 |
| Regression sweep (paused rule, background only, 5400 s) | made generic | step 5, when MID-PHASE SWEEP is on |
| Step 6 End of turn with gate --final | in kit as is | step 6 |
| Brief template | made generic | brief template, plus mode line and downscale note |
| When something goes wrong | made generic | same list, plus push failure and broken hook contract |
| Memory: sweep only as a background command | made generic | sweep rule says its own background command |
| Memory: time-box tuning loops, check builders past 3 h | made generic | step 5 "Time-box tuning" and builder "Time box" |
| Memory: no attribution, push after every verified commit | made generic | rules 7 and 8 |
| Memory: low usage mode | made generic | "Modes" |
| Memory: copy cat sheets to Downloads | left out | personal workflow for one game feature |
| New: Phase 0 ADOPT and STYLE DISCOVERY | new | `CLAUDE.md` "Phase 0", planner ADOPT and STYLE_DISCOVERY, templates |

### Other folders

| Path | Status | Note |
|---|---|---|
| `harness/dashboard/index.html` | made generic | same page and look; labels, name and milestone word from the config; card text says where to drop files |
| `harness/data/missions.json`, `regions.json`, `items.json` | made generic | replaced by `harness/data/milestones.json` (empty); places and items belong in the game's own data |
| `harness/requests/*.json` | made generic | empty lists; `parked_models.json` left out (a game decision) |
| `harness/GOAL.md`, `harness/state/RESUME_PROMPT.md` | made generic | `GOAL_PROMPT.md` |
| `harness/look_proof/` | made generic | `poses.json` starter; sets are written by `lookproof.mjs` |
| `docs/READ_MAP.md`, `docs/ARCHITECTURE.md` | made generic | templates with the tooling rows filled |
| `docs/CORE_30.md`, `EXPERIENCE_AUDIT.md`, `critical_path_audit.md`, `speaker_audit.md`, `screenshots/` | left out | game documents; the audit idea is `QUALITY_AUDIT.template.md` |
| New files | new | `docs/GAME_HOOKS.md`, `harness/kit.config.json`, `harness/bin/milestoneset.mjs`, `perfbudget.mjs` (+ test), `harness/verify/perf_budgets.json`, `look_rules.json`, `scripts/hooks_contract.js`, `milestones/_TEMPLATE.js.txt`, `harness/design/templates/*`, `install.mjs` |

### Files, one row each

### harness/bin

| File | Status | Note |
|---|---|---|
| `harness/bin/aocheck.mjs` | left out | NEZUMI SSAO cost check for its render stack; a game adds its own feature cost checks (perfbudget.mjs and lookproof --perf cover the generic part) |
| `harness/bin/artcheck.mjs` | left out | image metrics and contact sheets tuned to NEZUMI asset kinds; the art-reviewer agent builds sheets with sharp instead |
| `harness/bin/assets.mjs` | made generic | asset request CLI: wiring checks removed, model ids generic (model_), milestone instead of mission |
| `harness/bin/assetwiring.mjs` | left out | checks NEZUMI materials.json and art bench plan entries (game specific) |
| `harness/bin/assetwiring.test.mjs` | left out | tests assetwiring.mjs |
| `harness/bin/atmoscheck.mjs` | left out | NEZUMI atmosphere effect cost check (game specific) |
| `harness/bin/bakecheck.mjs` | left out | NEZUMI vertex light bake cost check (game specific) |
| `harness/bin/bakejudge.mjs` | left out | judges NEZUMI bake checks (game specific) |
| `harness/bin/bakejudge.test.mjs` | left out | tests bakejudge.mjs |
| `harness/bin/bakelight.mjs` | left out | NEZUMI vertex light baker (game specific) |
| `harness/bin/browser.mjs` | made generic | server, Chromium launch, step runner; NEZUMI shot rules (subtitle over the hero, hide and talk stills) and station frame sequences replaced by the generic debug.shotProblems hook; serves kit.config publicDir and buildDir |
| `harness/bin/budgetwait.mjs` | in kit as is | load safe budget wait (renamed env and global only) |
| `harness/bin/budgetwait.test.mjs` | in kit as is | tests budgetwait.mjs |
| `harness/bin/catchlint.mjs` | left out | lints NEZUMI caught-flow stills (game specific) |
| `harness/bin/catchlint.test.mjs` | left out | tests catchlint.mjs |
| `harness/bin/catmatch.mjs` | left out | NEZUMI cat art match sheets (game specific) |
| `harness/bin/cliargs.test.mjs` | made generic | flag check tests; the left-out tools replaced by verify, gateretry, flakecheck |
| `harness/bin/cliguard.mjs` | made generic | name checks before any run; ids read from milestone play scripts |
| `harness/bin/cliguard.test.mjs` | made generic | tests cliguard.mjs with generic names |
| `harness/bin/controlback.test.mjs` | left out | tests the NEZUMI caught flow control rule in its sim.js (game specific) |
| `harness/bin/dashboard.mjs` | made generic | same server and panels; milestones from milestones.json, phase weights generic, port from kit.config.json |
| `harness/bin/docpaths.mjs` | made generic | doc path check; MAPPED_DIRS empty until ADOPT fills it |
| `harness/bin/docpaths.test.mjs` | made generic | tests docpaths.mjs; the real path check skips while docs are templates |
| `harness/bin/facesheet.mjs` | left out | NEZUMI face sheets (game specific) |
| `harness/bin/fixtures/lightcheck/natural_dark_band.png` | left out | lightcheck fixture (lightcheck left out) |
| `harness/bin/fixtures/lightcheck/natural_dark_wall.png` | left out | lightcheck fixture |
| `harness/bin/fixtures/lightcheck/overcast_sky_crow.png` | left out | lightcheck fixture |
| `harness/bin/fixtures/lightcheck/p4023_gate_lookproof.png` | left out | lightcheck fixture |
| `harness/bin/fixtures/lightcheck/p4023_gate_shoot.png` | left out | lightcheck fixture |
| `harness/bin/fixtures/lightcheck/pale_honest_course.png` | left out | lightcheck fixture |
| `harness/bin/fixtures/lightcheck/staged_bright_kitchen.png` | left out | lightcheck fixture |
| `harness/bin/fixtures/lightcheck/staged_whiteout_kitchen.png` | left out | lightcheck fixture |
| `harness/bin/flakecheck.mjs` | made generic | repeat runs with pass table; default load set from scenarios marked load: true |
| `harness/bin/frameseq.mjs` | in kit as is | frame sequence judge from screencasts (comment wording only) |
| `harness/bin/frameseq.test.mjs` | in kit as is | tests frameseq.mjs |
| `harness/bin/freshreport.mjs` | in kit as is | reuse a quick run on the identical tree |
| `harness/bin/gallery.mjs` | left out | copies shots to the owner Downloads folder for NEZUMI history (personal workflow) |
| `harness/bin/gatecheck.mjs` | made generic | gate paths; mission items renamed milestone items |
| `harness/bin/gatecheck.test.mjs` | made generic | tests gatecheck.mjs; the real shared_paths test checks the kit list |
| `harness/bin/gateretry.mjs` | made generic | gate retry; playable milestones from play scripts |
| `harness/bin/glarecheck.mjs` | left out | NEZUMI glare cost check (game specific) |
| `harness/bin/glb.mjs` | left out | GLB validation and decimation with the NEZUMI humanoid bone map; generic ingest only checks the glTF header |
| `harness/bin/gpucost.mjs` | made generic | stable GPU cost; calls the optional debug.gpuBench hook |
| `harness/bin/gpucost.test.mjs` | made generic | tests gpucost.mjs with the new hook name |
| `harness/bin/gradecheck.mjs` | left out | NEZUMI colour grade cost check (game specific) |
| `harness/bin/hazardcheck.mjs` | left out | NEZUMI hazard volume cost check (game specific) |
| `harness/bin/headcheck.mjs` | left out | checks the NEZUMI page head and share card (game specific) |
| `harness/bin/humansheet.mjs` | left out | NEZUMI human model sheets (game specific) |
| `harness/bin/ingest.mjs` | made generic | rewritten: resize and encode images with sharp, ffmpeg audio, glb header check; NEZUMI normal and roughness maps and decimation left out |
| `harness/bin/lane.mjs` | in kit as is | lane 2 worktree |
| `harness/bin/lib.mjs` | made generic | adds kit.config.json, milestone paths, configurable tree hash paths |
| `harness/bin/lightcheck.mjs` | left out | dark and washed-out shot judge tuned on NEZUMI night scenes; readability stays a rubric item and the style bible readability floor |
| `harness/bin/lightcheck.test.mjs` | left out | tests lightcheck.mjs |
| `harness/bin/lightspike.mjs` | left out | one-off NEZUMI lighting spike |
| `harness/bin/lookposes.mjs` | left out | validates poses against NEZUMI regions; lookproof.mjs --check validates generic poses |
| `harness/bin/lookproof.mjs` | made generic | rewritten: sets, perf per view, compare against approved reference, side by side sheets, approve |
| `harness/bin/lookproof.test.mjs` | left out | tests NEZUMI lookproof grade and region logic |
| `harness/bin/missionset.mjs` | made generic | replaced by milestoneset.mjs (required and optional milestones, cumulative gates) |
| `harness/bin/missionset.test.mjs` | made generic | replaced by milestoneset.mjs --selftest |
| `harness/bin/modelfixture.mjs` | left out | scratch rigged model overlay for NEZUMI humans |
| `harness/bin/notice.mjs` | in kit as is | dashboard notices |
| `harness/bin/notice.test.mjs` | in kit as is | tests notice.mjs |
| `harness/bin/pageretry.mjs` | in kit as is | timeouts and one retry for browser work |
| `harness/bin/pageretry.test.mjs` | in kit as is | tests pageretry.mjs (one example string reworded) |
| `harness/bin/perfgate.mjs` | in kit as is | frame time gate; thresholds now passed from perf_budgets.json by perfbudget.mjs |
| `harness/bin/perfgate.test.mjs` | in kit as is | tests perfgate.mjs |
| `harness/bin/playcopy.mjs` | in kit as is | stable /play/ copy (expects vite in node_modules) |
| `harness/bin/playcopy.test.mjs` | in kit as is | tests playcopy.mjs |
| `harness/bin/probecheck.mjs` | left out | NEZUMI light probe check (game specific) |
| `harness/bin/quickset.mjs` | in kit as is | quick set picker |
| `harness/bin/quickset.test.mjs` | made generic | synthetic rule tests kept; NEZUMI quick.json acceptance cases replaced by generic quick.json checks |
| `harness/bin/reflectcheck.mjs` | left out | NEZUMI reflection cost check (game specific) |
| `harness/bin/roughcheck.mjs` | left out | NEZUMI roughness patch cost check (game specific) |
| `harness/bin/screencast.mjs` | in kit as is | screen recording for transition checks |
| `harness/bin/scriptprogress.test.mjs` | left out | checks every NEZUMI long script step marks progress (depends on its scenarios and sim.js) |
| `harness/bin/seatsheet.mjs` | left out | NEZUMI seated human sheets |
| `harness/bin/seqsheet.mjs` | in kit as is | frame sequence contact sheets |
| `harness/bin/sharecard.mjs` | left out | NEZUMI link share image |
| `harness/bin/shoot.mjs` | made generic | rewritten options: --load, --teleport, --camera through the hook contract |
| `harness/bin/shotdiff.mjs` | in kit as is | pixel diff of two shot folders |
| `harness/bin/shotretry.mjs` | in kit as is | screenshot retry under load |
| `harness/bin/shotretry.test.mjs` | in kit as is | tests shotretry.mjs |
| `harness/bin/snapshot.mjs` | in kit as is | verify snapshot worktree |
| `harness/bin/speakeraudit.mjs` | left out | NEZUMI dialogue speaker audit |
| `harness/bin/start.sh` | made generic | launcher: checks placeholders, installs dev deps, starts dashboard, starts Claude with GOAL_PROMPT.md |
| `harness/bin/sweep.mjs` | in kit as is | regression sweep in a worktree |
| `harness/bin/sync-ids.mjs` | left out | regenerates NEZUMI typed asset ids |
| `harness/bin/task.mjs` | made generic | milestones instead of missions, signoff command, P0 sign-off gate, config-driven art pass and session log limit |
| `harness/bin/tmpclean.mjs` | in kit as is | temp screenshot cleanup |
| `harness/bin/tmpclean.test.mjs` | in kit as is | tests tmpclean.mjs |
| `harness/bin/treehash.test.mjs` | in kit as is | tests treeHash |
| `harness/bin/triggers.mjs` | left out | NEZUMI mission trigger audit |
| `harness/bin/verify.mjs` | made generic | rewritten: same modes, report, quick set, repeat and perf ordering; milestones by play script; budgets from perf_budgets.json; NEZUMI autopilot, light pass, art bench, cover waits and epilogues left out |
| `harness/bin/volumecheck.mjs` | left out | NEZUMI light shaft cost check |
| `harness/bin/waitpredicate.mjs` | in kit as is | load safe waitFor |
| `harness/bin/waitpredicate.test.mjs` | in kit as is | tests waitpredicate.mjs |
| `harness/bin/webpalpha.mjs` | left out | packs roughness into WebP alpha for NEZUMI normal maps |

### .claude

| File | Status | Note |
|---|---|---|
| `.claude/agents/art-director.md` | made generic | steps kept, tools named by role, no prompts before sign-off |
| `.claude/agents/art-reviewer.md` | made generic | all sections kept; art bench and human model checks made generic |
| `.claude/agents/builder.md` | made generic | all sections kept; adds time box, look proof step, vehicle game acceptance examples |
| `.claude/agents/content-writer.md` | made generic | format and rules kept, cast and language generic |
| `.claude/agents/planner.md` | made generic | all modes kept; adds ADOPT (P0), STYLE_DISCOVERY, style test task, quality audit, relocation |
| `.claude/agents/verifier.md` | made generic | all sections kept; adds STYLE TEST mode, snapshot, targeted replay, budgets, low usage limits, vehicle examples |
| `.claude/hooks/guard.mjs` | in kit as is | blocks writes outside the repo, root commands, force push, reset --hard, global installs (name in message changed) |
| `.claude/hooks/session-context.mjs` | made generic | prints status and journal at session start; also starts the dashboard if it is not running |
| `.claude/settings.json` | in kit as is | attribution empty, deny root commands and force push, hooks |

### harness/design

| File | Status | Note |
|---|---|---|
| `harness/design/FEEL_AUDIT.md` | made generic | NEZUMI-specific audit; its role is taken by templates/QUALITY_AUDIT.template.md |
| `harness/design/GAME.md` | made generic | template with the same kind of sections plus "As found" |
| `harness/design/STORY.md` | made generic | template |
| `harness/design/STYLE_BIBLE.md` | made generic | template written after sign-off |
| `harness/design/TECH.md` | made generic | template |
| `harness/design/VERIFY.md` | made generic | levels, scenario options, speed, quick set, play script rules, acceptance writing, rubric, severity rule, shot rules, perf, look proof, final gate |

### harness/state

| File | Status | Note |
|---|---|---|
| `harness/state/.dash_token` | left out | local secret or lock file |
| `harness/state/RESUME_PROMPT.md` | made generic | covered by GOAL_PROMPT.md (resume lines included) |
| `harness/state/backlog.json` | made generic | starter with the P0 phase only |
| `harness/state/decisions.md` | made generic | empty starter |
| `harness/state/decisions_archive.md` | made generic | empty starter |
| `harness/state/inbox.jsonl` | made generic | empty starter |
| `harness/state/inbox_acks.jsonl` | made generic | empty starter |
| `harness/state/journal.md` | made generic | empty starter |
| `harness/state/knowledge.md` | made generic | empty starter |
| `harness/state/knowledge/ai-and-stealth.md` | left out | NEZUMI area notes; kit ships 4 empty starter areas plus README |
| `harness/state/knowledge/assets-and-ingest.md` | left out | NEZUMI area notes; kit ships 4 empty starter areas plus README |
| `harness/state/knowledge/autopilot-and-solutions.md` | left out | NEZUMI area notes; kit ships 4 empty starter areas plus README |
| `harness/state/knowledge/combat-and-takedown.md` | left out | NEZUMI area notes; kit ships 4 empty starter areas plus README |
| `harness/state/knowledge/den-save-and-shop.md` | left out | NEZUMI area notes; kit ships 4 empty starter areas plus README |
| `harness/state/knowledge/humans.md` | left out | NEZUMI area notes; kit ships 4 empty starter areas plus README |
| `harness/state/knowledge/koban-and-heist.md` | left out | NEZUMI area notes; kit ships 4 empty starter areas plus README |
| `harness/state/knowledge/look-and-life.md` | left out | NEZUMI area notes; kit ships 4 empty starter areas plus README |
| `harness/state/knowledge/missions-dialogue-and-autopilot.md` | left out | NEZUMI area notes; kit ships 4 empty starter areas plus README |
| `harness/state/knowledge/physics-and-squeeze.md` | left out | NEZUMI area notes; kit ships 4 empty starter areas plus README |
| `harness/state/knowledge/player-movement-and-camera.md` | left out | NEZUMI area notes; kit ships 4 empty starter areas plus README |
| `harness/state/knowledge/rat-rig-anatomy-face.md` | left out | NEZUMI area notes; kit ships 4 empty starter areas plus README |
| `harness/state/knowledge/regions-and-prefabs.md` | left out | NEZUMI area notes; kit ships 4 empty starter areas plus README |
| `harness/state/knowledge/rendering-and-lighting.md` | left out | NEZUMI area notes; kit ships 4 empty starter areas plus README |
| `harness/state/knowledge/storm-drains-and-rafts.md` | left out | NEZUMI area notes; kit ships 4 empty starter areas plus README |
| `harness/state/knowledge/traversal-gadgets-and-zones.md` | left out | NEZUMI area notes; kit ships 4 empty starter areas plus README |
| `harness/state/knowledge/ui-menus-and-input.md` | left out | NEZUMI area notes; kit ships 4 empty starter areas plus README |
| `harness/state/knowledge/verify-scripts-and-harness-tooling.md` | left out | NEZUMI area notes; kit ships 4 empty starter areas plus README |
| `harness/state/knowledge/verify-stills-and-frame-checks.md` | left out | NEZUMI area notes; kit ships 4 empty starter areas plus README |
| `harness/state/knowledge_archive.md` | left out | NEZUMI history |
| `harness/state/missions_status.json` | made generic | milestones_status.json starter |
| `harness/state/next_phase_notes.md` | made generic | empty starter |
| `harness/state/notices.jsonl` | made generic | empty starter |
| `harness/state/plan_P2.json` | left out | NEZUMI phase plan (data, not tooling) |
| `harness/state/plan_P2B.json` | left out | NEZUMI phase plan (data, not tooling) |
| `harness/state/plan_P2_movement.json` | left out | NEZUMI phase plan (data, not tooling) |
| `harness/state/plan_P2_weighty.json` | left out | NEZUMI phase plan (data, not tooling) |
| `harness/state/plan_P3.json` | left out | NEZUMI phase plan (data, not tooling) |
| `harness/state/plan_P4.json` | left out | NEZUMI phase plan (data, not tooling) |
| `harness/state/plan_P5.json` | left out | NEZUMI phase plan (data, not tooling) |
| `harness/state/plan_P6.json` | left out | NEZUMI phase plan (data, not tooling) |
| `harness/state/plan_P6_cats.json` | left out | NEZUMI phase plan (data, not tooling) |
| `harness/state/plan_audit_2026-10-10.json` | left out | NEZUMI phase plan (data, not tooling) |
| `harness/state/plan_core30.json` | left out | NEZUMI phase plan (data, not tooling) |
| `harness/state/state.json` | made generic | empty starter |
| `harness/state/sweep.json` | made generic | empty starter |

### harness/verify (config and helpers)

| File | Status | Note |
|---|---|---|
| `harness/verify/anatomy_targets.json` | left out | NEZUMI hero anatomy targets |
| `harness/verify/cat_anatomy_targets.json` | left out | NEZUMI cat anatomy targets |
| `harness/verify/move_targets.json` | left out | NEZUMI movement feel targets (a game writes its own; see the vehicle examples) |
| `harness/verify/quick.json` | made generic | core and areas for the samples |
| `harness/verify/scenarios.json` | made generic | NEZUMI scenarios replaced by 3 samples (boot_title, hooks_contract, perf_baseline) |
| `harness/verify/scripts/lib/sim.js` | made generic | rewritten generic sim helpers on window.__game |
| `harness/verify/shared_paths.json` | made generic | generic list; ADOPT fills it |

### harness/verify/scripts (434 page-side scenario scripts)

All left out: each drives a NEZUMI region, character or mission through its own debug global. The pattern is kept by `harness/verify/scripts/hooks_contract.js`, the play script template `harness/verify/milestones/_TEMPLATE.js.txt`, the generic `scripts/lib/sim.js` and VERIFY.md "Play scripts". The note is the first comment line of each file.

| File | Status | What it checked |
|---|---|---|
| `harness/verify/scripts/ally_lab.js` | left out | P5-023 Ginko's commands (GAME.md "Chapter 4 systems": Ally escort commands), debug mission ALLYLAB in ally_lab at night. |
| `harness/verify/scripts/arena_hazards.js` | left out | P5-027: Gonzo's arena hazards, the world side (src/world/regions/storm_drains/arenaHazards.ts). Page side (async function body), |
| `harness/verify/scripts/art_bench.js` | left out | Art bench (P1-018): shoots every delivered image the way the game uses it, under the game's own lighting looks. |
| `harness/verify/scripts/atmosphere.js` | left out | P2B-025 atmosphere: drips and splashes, steam, raindrops on the camera lens. Page-side script (the body of an async |
| `harness/verify/scripts/audio_chatter.js` | left out | P6-001 audio_chatter: the procedural chatter in the stealth lab (mission LAB), through the real dialogue path (ui('say')). |
| `harness/verify/scripts/audio_foley.js` | left out | P2B-015 audio_foley: the rat's claw foley, read from the audio probe (debug.audio('log')) and the foley probe |
| `harness/verify/scripts/audio_mix.js` | left out | P2B-012 audio_mix: the ambience mixer in ramen_kitchen (night, rain). Page-side script (an async function body). |
| `harness/verify/scripts/audio_music.js` | left out | P2B-016 / P2B-017 audio_music: the music director in the stealth lab (mission LAB, chapter 1 bed). Page-side script. |
| `harness/verify/scripts/audio_music_audible.js` | left out | P2B-017 audio_music_audible: the placeholder stems are heard, and cheap. Page-side script. |
| `harness/verify/scripts/audio_music_ch2.js` | left out | P3-022 audio_music_ch2: the fight and rival chase music states (page-side script, mission LAB in the stealth lab). |
| `harness/verify/scripts/audio_music_scenes.js` | left out | P2B-016 audio_music_scenes: the music director picks the track per scene. Page-side script. |
| `harness/verify/scripts/audio_occlusion.js` | left out | P2B-014 audio_occlusion: sound behind walls is muffled and quieter (only what the player hears). Page-side script. |
| `harness/verify/scripts/audio_probe.js` | left out | P2B-011 audio_probe, part 2 (after a real key press): the probe's contract in four regions, footsteps and a pickup in |
| `harness/verify/scripts/audio_probe_pre.js` | left out | P2B-011 audio_probe, part 1: the game made no AudioContext before the page's first user gesture (audioBus.ts |
| `harness/verify/scripts/audio_regions.js` | left out | P2B-018 audio_regions: the ambience of every Chapter 1 region in its mission variants. Page-side (an async function body). |
| `harness/verify/scripts/audio_reverb.js` | left out | P2B-013 audio_reverb (Medium) and audio_reverb_low (Low): the reverb per space. Page-side (an async function body). |
| `harness/verify/scripts/back_alley_look.js` | left out | P2B-022 back alley look pass checks. Page-side script (the body of an async function), run on Medium (scenario |
| `harness/verify/scripts/back_alley_m16_views.js` | left out | P3-029: the back alley at dusk for M16 "White Vans". Page-side script (async function body), lockstep, dusk clear. |
| `harness/verify/scripts/back_alley_route_hooks.js` | left out | P3-029 route C: M18's Thread-Line test course in the back alley, driven end to end with real input only (GAME.md |
| `harness/verify/scripts/back_alley_routes.js` | left out | The two back alley routes off the flooded floor, driven end to end with real input only (P2-022, GAME.md "Traversal |
| `harness/verify/scripts/back_alley_shots.js` | left out | Back alley stills (P2-022). Page-side script (async function body). Puts the rat at each view with `cameraPlace` (the |
| `harness/verify/scripts/back_alley_water.js` | left out | Back alley flood (P2-022): the heavy rain floor is a water flow zone. Page-side: the body of an async function; lockstep. |
| `harness/verify/scripts/balance_verbs.js` | left out | Squeak and interact on a balance line (P2-158). Page side: the body of an async function, run in move_course. |
| `harness/verify/scripts/ball_lab.js` | left out | Steel balls lab (P3-009). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY |
| `harness/verify/scripts/beat_overlap.js` | left out | P2-138 forced beat overlap: every beat change of M01 and M02 happens while a line of the beat before is still on screen, |
| `harness/verify/scripts/bulky_squeeze.js` | left out | P2-091: a bulky carry is physically unable to enter a squeeze gap. Page-side: the body of an async function. |
| `harness/verify/scripts/camera_actors.js` | left out | camera_actors (P2-159): a guard or a cat between the follow camera and the rat never hides it. The P2-023 verifier saw the |
| `harness/verify/scripts/camera_channel.js` | left out | camera_channel (P2-142): the follow camera keeps the rat in view in the den drain trench (10 cm deep, 40 cm wide, 4 cm |
| `harness/verify/scripts/camera_chest.js` | left out | camera_chest (P2-157): the follow camera at the den drawer chest squeeze, entered with the camera turned off the heading. |
| `harness/verify/scripts/camera_den.js` | left out | camera_den (P2-108): the den follow camera never loses the rat. Two cases from the P2-081 and P2-115 verifiers: |
| `harness/verify/scripts/camera_ledge_overlook.js` | left out | camera_ledge_overlook (P2-163): the follow camera on the M02 spice shelf (a 14 cm board in front of the north wall, |
| `harness/verify/scripts/camera_m01_jump.js` | left out | camera_m01_jump (P2-136): the follow camera at a full jump's apex beside Haru's nest at the M01 start. |
| `harness/verify/scripts/camera_settings.js` | left out | Camera settings (P2-078, P2-093). Page-side: the body of an async function. |
| `harness/verify/scripts/camera_tight.js` | left out | camera_tight (P4-055, Anmol 2026-10-27: "camera movement is trashy in small places ... when i hide behind umbrella i see |
| `harness/verify/scripts/camera_tube_look.js` | left out | P2-076 attempt 3: the tube camera while the player moves AND looks inside the den to kitchen pipe (input only). |
| `harness/verify/scripts/camera_walkoff.js` | left out | P2-092: the follow camera on a ledge walk off. Page-side: the body of an async function. |
| `harness/verify/scripts/camera_wall_back.js` | left out | camera_wall_back (P2-168): a rat standing still with its back to a wall on flat floor gets no straight-down view. Before |
| `harness/verify/scripts/camera_walls.js` | left out | camera_walls (P2-059): the platformer follow camera (lookahead, pull back, auto follow, deadzone) stays clear of geometry |
| `harness/verify/scripts/camp_lab.js` | left out | P5-006 Dobu-kai camp stealth in camp_lab (GAME.md "Chapter 4 systems", Dobu-kai camp stealth). Page side: the body of an |
| `harness/verify/scripts/cat_anatomy.js` | left out | cat_anatomy (P6-062; GAME.md "Cat anatomy (mentor, 2026-11-08)"). Page side: the body of an async function, run in |
| `harness/verify/scripts/cat_lure_lab.js` | left out | P5-022 the food lure and the hired market cat (GAME.md "Chapter 4 systems": Food lure), mission CATLURELAB in shiro_lab at |
| `harness/verify/scripts/cat_lure_shots.js` | left out | P5-022 review stills of the food lure and the hired market cat, shiro_lab at night. SHOT script: staging with |
| `harness/verify/scripts/cat_match.js` | left out | P4-054 cat art match stills, in shiro_lab. SHOT script: each 3D cat staged the way its delivered art shows it, for the |
| `harness/verify/scripts/cat_seq.js` | left out | P4-008 moving cat frame sequences (Shiro on the standing rig). Page side: the body of an async function, run in |
| `harness/verify/scripts/cat_shots.js` | left out | The sleeping alley cat, review stills (P2-023). Page-side: the body of an async function. SHOT SCRIPT: it holds the cat in a |
| `harness/verify/scripts/catch_cam_camera.js` | left out | P5-054 catch cam, a CCTV camera (M11 from cp_drop). Page-side: the body of an async function. The rat is driven ONLY |
| `harness/verify/scripts/catch_cam_cat.js` | left out | P5-054 catch cam, a cat (M05 from cp_line: the rat on AC4's top, the alley cat asleep on the crates beside it). Page-side: |
| `harness/verify/scripts/catch_cam_reduced.js` | left out | P5-054 catch cam with reduced motion (the scenario emulates prefers-reduced-motion first). Page-side: the body of an |
| `harness/verify/scripts/caught_flow_reasons.js` | left out | Caught flow reasons (P2-113). Page-side: the body of an async function. The debug mission CAPSULE (stealth lab, started at |
| `harness/verify/scripts/cctv_lab.js` | left out | CCTV camera lab (P3-010). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY |
| `harness/verify/scripts/ch1_intro.js` | left out | P2-121: the Chapter 1 intro (CH1_intro) on New Game. Page-side script (async function body). Input only for the flow. |
| `harness/verify/scripts/chapter_card.js` | left out | P2-111: New Game on a fresh save shows the Chapter 1 card before M01 control starts (P2-121: after the intro, skipped here); confirm skips i |
| `harness/verify/scripts/chapter_card_shots.js` | left out | P2-111 shots: a chapter card per viewport (debug ui('chapterCard')), waits for its hold, checks the caption stays on screen. |
| `harness/verify/scripts/checkpoint_facing.js` | left out | Checkpoint facing (P2-133). Page-side: the body of an async function. For every M01 and M02 checkpoint: start the |
| `harness/verify/scripts/cheese_glint.js` | left out | P6-006 the hidden cheese glint. LAB (stealth_lab): the rat walks in on cheese_2 along a clear line from 4 m (no glint: the |
| `harness/verify/scripts/chimney_kick_hint.js` | left out | P5-078: a player who only hops on the floor of a chimney (no second press in the air) gets a one-time hint after about |
| `harness/verify/scripts/clutter_react.js` | left out | P2B-029 loose clutter reacts to the rat (tiny noise). Page-side script (the body of an async function). Parts by |
| `harness/verify/scripts/combat_lab.js` | left out | P3-014 Dobu-kai rivals in combat_lab (GAME.md "Chapter 2 systems", Dobu-kai rats). Page side: the body of an async |
| `harness/verify/scripts/connector_exit_approach.js` | left out | P2-171: the den to kitchen connector's way up as Anmol plays it (M04, a repeat trip from the foot of the vent stack), with |
| `harness/verify/scripts/connector_kitchen_pipe.js` | left out | P2-076: the den to kitchen connector, both ways, input only. Page-side: the body of an async function. |
| `harness/verify/scripts/cook_ch3.js` | left out | P4-017 the Chapter 3 dishes at Obaa Miso's stove, end to end. A debug save knows Dancing Bonito and Inari Broth and has |
| `harness/verify/scripts/cook_ch4.js` | left out | P5-009 the Chapter 4 dish at Obaa Miso's stove, end to end. A debug save knows the Eel Skewer and has its three |
| `harness/verify/scripts/cooking_bot.js` | left out | P2-016 cooking bot: the autopilot's cook({grade}) (src/debug/autopilot/cook.ts, action layer input only) gets A or S |
| `harness/verify/scripts/cooking_keyboard.js` | left out | P2-016 cooking by keyboard: real KeyboardEvents (never debug.input) finish Cheese Rind Ramen at B or better. The script |
| `harness/verify/scripts/cooking_phone.js` | left out | P2-016 at phone width (390 x 800, the scenario sets the viewport): the cooking panel fits with no horizontal overflow |
| `harness/verify/scripts/cooking_shots.js` | left out | P2-016 shots of the cooking minigame at 1280 x 720 over the den at night: all five step types from one Oath Feast run |
| `harness/verify/scripts/core_next.js` | left out | P2-160 Core 30: the story skips held back side jobs. Debug only to get there (reset the save, start M02, force its |
| `harness/verify/scripts/creatures.js` | left out | P2B-028 small creatures: moths at the lamps, scattering cockroaches. Page-side script (the body of an async function). |
| `harness/verify/scripts/critical_paths.js` | left out | P4-059 to P4-066 (the P4-058 critical path audit): the new checkpoints, where a catch or a fall restarts, and the moved |
| `harness/verify/scripts/crow_lab.js` | left out | Crow lab (P4-006). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is moved ONLY through |
| `harness/verify/scripts/crow_shots.js` | left out | Crow review stills and the crow perf budget (P4-006), in crow_lab by day. SHOT script: the crows are staged with |
| `harness/verify/scripts/crowd_lab.js` | left out | Pedestrian crowds (P4-013, GAME.md "Chapter 3 systems": Crowds). Page-side: the body of an async function. Rules (VERIFY.md |
| `harness/verify/scripts/crowd_perf.js` | left out | crowd_perf (P4-013): eight pedestrians plus one guard on test_street at medium, devicePixelRatio 2: draw calls under 250 |
| `harness/verify/scripts/cutscene_test.js` | left out | Cutscene sequencer (P2-032). Page-side script (async function body). |
| `harness/verify/scripts/den_bake_light.js` | left out | P2B-006: the baked light never feeds the stealth light. At 8 fixed den positions (the den_light_gem pair plus the nest, |
| `harness/verify/scripts/den_cheese_prizes.js` | left out | P6-006 the hidden cheese prizes in the den, keyboard. A debug save with Chapters 1 and 2 done, Chapter 1 one cheese short of |
| `harness/verify/scripts/den_cook.js` | left out | P2-017 den cooking, end to end. A debug save between missions knows Cheese Rind Ramen and has its three ingredients |
| `harness/verify/scripts/den_cook_ch2.js` | left out | P3-020 the Chapter 2 dishes at Obaa Miso's stove, end to end. A debug save knows Onigiri Bite and the Tsukune Skewer |
| `harness/verify/scripts/den_denki_workshop.js` | left out | P3-018 Denki's workshop, keyboard. A debug save after M18: 40 cheese, the Thread-Line owned and in the slot, the three M18 |
| `harness/verify/scripts/den_denki_workshop_reload.js` | left out | P3-018, after den_denki_workshop.js and a page reload: the save kept the Long line (upgrade built, parts used, 10 cheese) |
| `harness/verify/scripts/den_flood_rise.js` | left out | Rising water in the den (P4-012, GAME.md "Chapter 3 systems": Rising water; M28 "the den floods"). Page-side: the body of |
| `harness/verify/scripts/den_hub_ch2.js` | left out | P3-021 Chapter 2 in the den hub. Debug only to get there (reset the save, a debug save with Chapter 1 done, the hub |
| `harness/verify/scripts/den_hub_ch3.js` | left out | P4-017 Chapter 3 in the den hub. Debug only to get there (reset the save, a debug save, the hub entry, Haru put at |
| `harness/verify/scripts/den_hub_ch4.js` | left out | P5-009 Chapter 4 in the den hub. Debug only to get there (reset the save, a debug save, the hub entry, Haru put at a |
| `harness/verify/scripts/den_hub_ch5.js` | left out | P6-010 Chapter 5 in the den hub. Debug only to get there (reset the save, a debug save, the hub entry, Haru put at a |
| `harness/verify/scripts/den_hub_continue.js` | left out | P2-026 part 2, after a page reload (den_hub_flow.js finished M01 and went to the den). Input only for every proof: |
| `harness/verify/scripts/den_hub_flow.js` | left out | P2-026 part 1: debug complete M01 on a fresh save, then input only from the results screen: "Back to den" is offered |
| `harness/verify/scripts/den_hub_perf.js` | left out | P2-026 attempt 2: the den hub on the High preset at DPR 2 stays under the High budget (500 draw calls, 1.0 M triangles, |
| `harness/verify/scripts/den_hub_phone.js` | left out | P2-026 at phone width (390 x 800, the scenario sets the viewport): the den corner and Ginko's briefing card fit the |
| `harness/verify/scripts/den_hub_shots.js` | left out | P2-026 shots of the den hub at 1280 x 720 (staging by debug: the save, the hub entry, Haru put a step in front of each |
| `harness/verify/scripts/den_keepsake_shelf.js` | left out | P6-005 Haru's keepsake shelf and the rank steps. Debug only to get there (the save, the hub entry, Haru put at the shelf's |
| `harness/verify/scripts/den_light.js` | left out | Light sampling and the light gem in the den at night (P2-007). Page-side script, debug API only. |
| `harness/verify/scripts/den_probes.js` | left out | P2B-007: the character light probes in the den at night. Checks: the den's probe grid is applied (fresh hash), Haru and |
| `harness/verify/scripts/den_routes.js` | left out | The den's two traversal routes (P2-066, GAME.md "Traversal routes in every region"; layout.ts SHELVES, LED_STRING; |
| `harness/verify/scripts/den_shop_gamepad.js` | left out | P2-027 with a fake Xbox pad (a getGamepads stub, so the real GamepadDevice -> bindings -> action path runs). A debug save |
| `harness/verify/scripts/den_shop_phone.js` | left out | P2-027 at phone width (390 x 800, the scenario sets the viewport): Obaa Miso's shop fits the screen with no horizontal |
| `harness/verify/scripts/den_shop_reload.js` | left out | P2-027, after den_shop_wardrobe.js and a page reload: the save kept the purchase and what Haru wears (10 cheese, the |
| `harness/verify/scripts/den_shop_wardrobe.js` | left out | P2-027 Obaa Miso's shop and the wardrobe, keyboard. A debug save between missions: 40 cheese, M01 to M05 core missions done (M04 unlocks |
| `harness/verify/scripts/den_shots.js` | left out | Den stills (P1-007). Page-side script (async function body). Puts the rat at each view with `cameraPlace` (the real follow |
| `harness/verify/scripts/den_verbs.js` | left out | The den's verbs with real input only (P1-007; M01 teaches exactly these). Page-side: the body of an async function. |
| `harness/verify/scripts/den_wardrobe_ch2.js` | left out | P3-019 the Chapter 2 cosmetics in the wardrobe, keyboard. A debug save between missions owns the cigarette, the knit |
| `harness/verify/scripts/den_wardrobe_ch3.js` | left out | P4-016 the Chapter 3 cosmetics in the wardrobe, keyboard. A debug save between missions owns the eye patch, the leather |
| `harness/verify/scripts/den_wardrobe_ch4.js` | left out | P5-032 Gonzo's foil tooth in the wardrobe, keyboard. A debug save between missions owns the foil tooth (M40's reward) |
| `harness/verify/scripts/den_wardrobe_ch5.js` | left out | P6-010 the Chapter 5 cosmetics in the shop and the wardrobe, keyboard. A debug save with M41 done and cheese: Obaa |
| `harness/verify/scripts/den_wardrobe_hint.js` | left out | P2-153 the den hub's hint toward the wardrobe once a cosmetic is owned. A debug save between missions: 40 cheese, M01 to |
| `harness/verify/scripts/dialogue_pace.js` | left out | P2-116 human pace check: the bot plays M01 and M02 after a 4 s pause at the start (a player looking around first). Every |
| `harness/verify/scripts/drain_link.js` | left out | P5-013: the sento's drain_channel and the storm drains' sento_outflow, linked both ways through the connector |
| `harness/verify/scripts/ending_credits.js` | left out | P6-040 the ending: M50's den ceremony CH5_end, the results, the Chapter 5 complete card, the credits roll, the closing card and the den in t |
| `harness/verify/scripts/escort_den.js` | left out | P2-029 escort in the den: Kobu follows Haru home. Page-side: the body of an async function. |
| `harness/verify/scripts/escort_freeze.js` | left out | P2-029 escort in the stealth lab: Kobu freezes when Haru sneaks, squeaks when left behind, and the cook sees him. |
| `harness/verify/scripts/exterminator_spray.js` | left out | Exterminator lab (P3-012). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY |
| `harness/verify/scripts/facility_harbor_connector.js` | left out | P6-021: kujo_facility.loading_dock and harbor.facility_gate, linked both ways through the connector conn_facility_harbor (M44's way out, M46 |
| `harness/verify/scripts/facility_systems_lab.js` | left out | Facility systems lab (P6-018, GAME.md "Chapter 5 systems": Sprinklers and the master switch, Conveyor). Page-side: the body of an |
| `harness/verify/scripts/fight_feel.js` | left out | P4-067 rat fights that read and feel good (GAME.md "Chapter 2 systems", Combat feel; TECH.md "Combat"). Page side: the body |
| `harness/verify/scripts/flashback_present.js` | left out | P4-010: the flashback presentation on the FLASHBACK debug mission (play_as young_tetsu, the den in the past era). |
| `harness/verify/scripts/flashback_travel.js` | left out | P4-026: the region links in the past era (M24's way out, M28's way to the alley), as young Tetsu. Page-side script (async |
| `harness/verify/scripts/flashback_views.js` | left out | P4-026 flashback era variants. Page-side script (async function body), lockstep. As young Tetsu (region('playAs')), the |
| `harness/verify/scripts/flashlight_lab.js` | left out | Flashlight lab (P2-020). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY |
| `harness/verify/scripts/floor_shots.js` | left out | Floor surface stills (P2-072, VERIFY.md rubric 16). Page-side: the body of an async function. For the loaded region it takes |
| `harness/verify/scripts/flow_lab.js` | left out | Currents and floating rafts (P5-005, GAME.md "Chapter 4 systems": Currents, Floating platforms). Page-side: the body of an |
| `harness/verify/scripts/gadoshita_look.js` | left out | P3-027 gadoshita look and sound pass checks. Page-side script (the body of an async function), Medium, night clear (M19) |
| `harness/verify/scripts/gadoshita_routes.js` | left out | P3-026: the gadoshita lane's routes off the floor (regions.json gadoshita notes, layout.ts ROUTES A and B), one per |
| `harness/verify/scripts/gadoshita_views.js` | left out | Under the tracks stills (P3-026). Page-side script (async function body). Eight rat height views with the real follow |
| `harness/verify/scripts/gameplay_fx.js` | left out | P5-055 the gameplay VFX kit (feel audit 2026-10-30 item 4; P7-086 pickup juice folded in). Page side: the body of an async |
| `harness/verify/scripts/gas_cycle_lab.js` | left out | Gas cycle chambers lab (P6-014, GAME.md "Chapter 5 systems": Gas cycle). Page-side: the body of an async function. Rules |
| `harness/verify/scripts/glare.js` | left out | P2B-032 glare on bright lamps and the dawn sun. Page-side script (the body of an async function), scenarios `glare` |
| `harness/verify/scripts/gnaw_lab.js` | left out | P6-051: the chew sets and the rescue beat in gnaw_lab, input only (the staging is the respawn at each station and Kobu's |
| `harness/verify/scripts/gonzo_attack.js` | left out | P5-101 Gonzo always closes and attacks (GAME.md "Chapter 4 systems", Boss: Gonzo). Page side: the body of an async function. |
| `harness/verify/scripts/gonzo_cam.js` | left out | P5-029 the boss camera (src/actors/player/bossCam.ts): Haru, Gonzo and the grunts share the frame through the whole fight. |
| `harness/verify/scripts/gonzo_fairness.js` | left out | P5-031 the boss fight's fairness proof (GAME.md Boss: Gonzo "a bot in 5 of 5 seeds"; VERIFY.md autopilot rules). Page |
| `harness/verify/scripts/gonzo_fight.js` | left out | P5-028 Gonzo's fight in the storm drains arena (GAME.md "Chapter 4 systems", Boss: Gonzo). Page side: the body of an |
| `harness/verify/scripts/gonzo_lab.js` | left out | P5-025 Gonzo the boss in combat_lab (GAME.md "Chapter 4 systems", Boss: Gonzo). Page side: the body of an async function. |
| `harness/verify/scripts/gonzo_replay.js` | left out | P5-100 the boss fight replays: the skilled bot plays the same seed's phase 2 twice in one page, the second start shifted by |
| `harness/verify/scripts/grade.js` | left out | P2B-010 colour grade. Page-side: the body of an async function. |
| `harness/verify/scripts/grade_all.js` | left out | P2B-034 grade_all (allOnly gate): every grade of src/data/grades.json keeps the P2B-010 rule on screen, so the standard |
| `harness/verify/scripts/gust_lab.js` | left out | Wind gust lab (P4-005, GAME.md "Chapter 3 systems": Wind gusts). Page-side: the body of an async function. Rules (VERIFY.md |
| `harness/verify/scripts/harbor_look.js` | left out | P6-025: the harbor's typhoon night (M44's end, M46). Page side (async function body), lockstep, the region loaded at night in the storm. |
| `harness/verify/scripts/harbor_rope.js` | left out | P6-024: the mooring ropes, the stern jump, the sea and the boat's departure. Page side: the body of an async function, in lockstep. Staging |
| `harness/verify/scripts/harbor_routes.js` | left out | P6-021: the harbor warehouse's two routes (regions.json harbor notes, layout.ts ROUTES), one per scenario (window.__harborRoute = 'A' / 'B') |
| `harness/verify/scripts/harbor_views.js` | left out | Harbor stills (P6-021 part 1, P6-024 part 2). Page-side script (async function body). Rat height views with the real follow camera |
| `harness/verify/scripts/haru_bark_face.js` | left out | A reaction bark in a mission (P6-003). Page-side. Waits for the story lines to clear, sends the near miss event, and checks |
| `harness/verify/scripts/hazard_lab.js` | left out | Hazard volumes lab (P3-007). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY |
| `harness/verify/scripts/hazmat_lab.js` | left out | Kujo hazmat staff senses (P6-013, GAME.md "Chapter 5 systems": Hazmat staff). Page-side: the body of an async function. Rules |
| `harness/verify/scripts/health_knockout.js` | left out | Health and the knocked out flow (P3-006, GAME.md "Chapter 2 systems" Health). Page-side: the body of an async function. |
| `harness/verify/scripts/heist_lab.js` | left out | P5-015 heist toolkit in heist_lab (GAME.md "Chapter 4 systems", Heist toolkit), the debug mission HEISTLAB. Page side: the |
| `harness/verify/scripts/hud_eyes.js` | left out | HUD detection eyes (P2-012): one eye per AI within 12 m on an ellipse around the screen centre, fill = detection meter. |
| `harness/verify/scripts/hud_label_centering.js` | left out | P4-085 (Anmol 2026-10-28, the FISH CAKE label): every boxed HUD label shows what it holds in the middle of its box. Page-side |
| `harness/verify/scripts/hud_lent_gadget.js` | left out | P5-067: the HUD gadget chip shows the gadget in the player's slot, not only the save's. The save owns the Thread-Line |
| `harness/verify/scripts/hud_off_rat.js` | left out | HUD off the rat (P2-115). For 120 frames in each of four situations no HUD element (stamina gauge and icon, chips, prompt, |
| `harness/verify/scripts/human_char_dev.js` | left out | Dev helper (P2-041): character shots for the six humans, not part of verify. usage: |
| `harness/verify/scripts/human_idles.js` | left out | P2B-031 frame sequences of the human idle layers (arms only): the cook wiping a counter with his towel and scratching his |
| `harness/verify/scripts/human_lab.js` | left out | human_lab (P2-010): the human actor kit. Page-side script (async function body). Uses window.__nezumi.debug only. |
| `harness/verify/scripts/human_lab_ch2.js` | left out | human_lab_ch2 (P3-011): the Chapter 2 humans of the Golden Dragon on the human lab floor. Page-side script (async function |
| `harness/verify/scripts/human_lab_ch3.js` | left out | human_lab_ch3 (P4-014, P4-015): the Chapter 3 humans on the human lab floor. Page-side script (async function body), |
| `harness/verify/scripts/human_lab_ch5.js` | left out | human_lab_ch5 (P6-013): the Chapter 5 humans on the human lab floor. Page-side script (async function body), |
| `harness/verify/scripts/human_lab_perf.js` | left out | human_lab_perf (P2-036): six smooth humans walking at devicePixelRatio 2, medium quality. Budget per human (draw calls, |
| `harness/verify/scripts/human_lab_pest.js` | left out | human_lab_pest (P3-012): the Chapter 2 exterminator (Kujo Pest Control, M16) and the arcade roof maintenance worker (M18) on |
| `harness/verify/scripts/human_seated.js` | left out | human_seated (P4-044): every human that sits or dozes, seen from the back, the side, the back three quarter and rat height |
| `harness/verify/scripts/human_staff_patrol.js` | left out | human_staff_patrol (P3-011). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY |
| `harness/verify/scripts/inari_shrine_look.js` | left out | P4-023 Inari shrine look and sound pass checks, night fog (M23). Page-side script (the body of an async function), Medium. |
| `harness/verify/scripts/inari_shrine_noise.js` | left out | P4-022 noise probe: the rat walks (full stick, no sneak, no sprint) along the open gravel, the sando's stone and the |
| `harness/verify/scripts/inari_shrine_routes.js` | left out | P4-022: the Inari shrine's routes (regions.json inari_shrine notes, layout.ts ROUTES A and B), one per scenario |
| `harness/verify/scripts/inari_shrine_travel.js` | left out | P4-022: inari_shrine.roof_eaves to rooftops.antenna and back. Page-side script (async function body), lockstep. Uses the |
| `harness/verify/scripts/inari_shrine_views.js` | left out | Inari shrine stills (P4-022). Page-side script (async function body). Eight rat height views in night fog with the real |
| `harness/verify/scripts/kitchen_cord_climb.js` | left out | P2-117: the kitchen power strip cord (cord_counter) climbed up and back down with real input only. Page-side: the body of |
| `harness/verify/scripts/kitten_follow.js` | left out | P4-011 young Shiro, the kitten follower, in the past kitchen (ramen_kitchen, day, era past) with young Tetsu as the |
| `harness/verify/scripts/koban_alarm_cam.js` | left out | P5-083: the koban keypad camera keeps the alarm officer's torso in frame (scenario koban_alarm_cam). Page side: the body of an |
| `harness/verify/scripts/koban_evidence.js` | left out | P5-018: the koban's evidence wing routes (layout.ts EVIDENCE_ROUTES, regions.json koban notes), one per scenario |
| `harness/verify/scripts/koban_link.js` | left out | P5-018: the koban's exit_vent and the back alley's koban_vent, linked both ways through the connector conn_koban_alley |
| `harness/verify/scripts/koban_look.js` | left out | P5-020 koban look and sound pass checks, night rain (M35). Page-side script (the body of an async function), Medium. |
| `harness/verify/scripts/koban_routes.js` | left out | P5-017: the koban's three routes (regions.json koban notes, layout.ts ROUTES), one per scenario (window.__kobanRoute = 'A' / |
| `harness/verify/scripts/koban_staff.js` | left out | P5-019: the koban's staff react to a blind (scenario koban_staff, and its negative koban_staff_open with window.__kobanStaffOpen |
| `harness/verify/scripts/koban_views.js` | left out | Koban stills (P5-017). Page-side script (async function body). Rat height views at night in the rain with the real follow |
| `harness/verify/scripts/kujo_facility_routes.js` | left out | P6-015: the Kujo facility's two routes (regions.json kujo_facility notes, layout.ts ROUTES), one per scenario |
| `harness/verify/scripts/kujo_facility_views.js` | left out | Kujo facility stills (P6-015, part 1). Page-side script (async function body). Rat height views at night with the real |
| `harness/verify/scripts/kujo_look.js` | left out | P6-016 Kujo facility look and sound pass, part 1 (M43 night clear, M44 night storm). Page side (an async function body), |
| `harness/verify/scripts/kujo_part2_restart.js` | left out | P6-020 FacilitySet.stage as a mission's restart would use it (page side, async function body). A storm load staged past the switch |
| `harness/verify/scripts/kujo_part2_views.js` | left out | Kujo facility part 2 (P6-020). Page-side script (async function body). Night storm, Medium (window.__kujoPart2 = 'high': High, the |
| `harness/verify/scripts/kurosawa_edge.js` | left out | P6-027: the wind at the roof's gap and on the guy wire, real input only after staging. Page side (async function body), lockstep, night stor |
| `harness/verify/scripts/kurosawa_hazards.js` | left out | P6-029 the Kurosawa roof's hazards (GAME.md "Chapter 5 systems", Boss: Shiro). Page side, lockstep, night storm, real input for the teeth. w |
| `harness/verify/scripts/kurosawa_look.js` | left out | P6-032: the Kurosawa roof's typhoon night under the red neon (M49). Page side (async function body), lockstep, the region loaded at night in |
| `harness/verify/scripts/kurosawa_routes.js` | left out | P6-027: the Kurosawa roof's two routes (regions.json kurosawa_hq notes, layout.ts ROUTES), one per scenario (window.__kurosawaRoute = 'A' /  |
| `harness/verify/scripts/kurosawa_views.js` | left out | Kurosawa roof stills (P6-027). Page-side script (async function body), lockstep, night storm. Rat height views with the real follow camera |
| `harness/verify/scripts/ledge_pull_up.js` | left out | ledge_pull_up (P2-109 attempt 2, P2-151). Page side: the body of an async function; scenario `lockstep: true`. |
| `harness/verify/scripts/light_motion.js` | left out | P2B-026 living world: motivated flicker, the alley TV and passing light sweeps. Page-side script (the body of an async |
| `harness/verify/scripts/load_watchdog.js` | left out | P4-070: a load stage that never ends shows the stuck panel with Retry, never a dead screen. Page-side: the body of an |
| `harness/verify/scripts/load_watchdog_after.js` | left out | P4-070, after load_watchdog.js pressed Retry: the page reloaded and went straight back where it was going (M02, from the |
| `harness/verify/scripts/loading_fast.js` | left out | P2-112: a load predicted under 250 ms shows no loading screen, and the screen never adds more than 0.6 s to a load. Warm |
| `harness/verify/scripts/loading_m01_m02.js` | left out | P2-112: the M01 to M02 change (results Next) never shows more than 0.2 s of plain black screen. Page-side script. |
| `harness/verify/scripts/loading_screen.js` | left out | P2-112: starting M02 from the title (Continue, after a page reload: "retry after a reload") shows the loading screen with |
| `harness/verify/scripts/loading_shots.js` | left out | P2-112 shots: the loading screen as a still (debug loadingDemo, a real tip from tips.json) with a tip that has an |
| `harness/verify/scripts/look_proof.js` | left out | P2B look proof (P2B-002): the same camera poses before and after the look and life phase. Page-side script (the body of |
| `harness/verify/scripts/look_up_shots.js` | left out | Guards look up (P2-065, TECH.md "Stealth balance"). Page-side: the body of an async function. Region move_course. |
| `harness/verify/scripts/m01_flood.js` | left out | M01 beat 4: the drip floods the wet pipe on a cycle, the pipe cannot be used while flooded, a fall sends the rat back to the |
| `harness/verify/scripts/m01_pups.js` | left out | M01 pups and the optional objective (P1-012). Page-side script (async function body). Uses debug placement only to set up |
| `harness/verify/scripts/m01_subtitles.js` | left out | The subtitle box must never cover the rat (and P2-114: the opening framing probe below). Starts M01 (Haru wakes and talks at the spawn), wai |
| `harness/verify/scripts/m02_caught.js` | left out | M02 "Kitchen After Close", caught (P2-015). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is |
| `harness/verify/scripts/m02_caught_flow.js` | left out | M02 caught flow (P2-113, GAME.md "Being caught"). Page-side: the body of an async function. Rules (VERIFY.md autopilot): |
| `harness/verify/scripts/m02_hide_fridge.js` | left out | M02 hide beat under the fridge (P5-037: the suggested spot still works). Rules (VERIFY.md autopilot): the rat is driven ONLY |
| `harness/verify/scripts/m02_hide_unseen.js` | left out | M02 hide beat without the fridge (P5-037, Anmol 2026-10-29: "if i dont get caught i dont have to hide as well right but game |
| `harness/verify/scripts/m02_lid.js` | left out | M02, the lid (P2-015). SHOT script (the camera is placed with cameraPlace like the kitchen views): the mission starts at its |
| `harness/verify/scripts/m02_markers.js` | left out | M02 scrap markers (P5-037, Anmol 2026-10-29: "in kitchen top we have to pick something from there, that marker is wrong"). |
| `harness/verify/scripts/m04_capsule_seen.js` | left out | M04 "Paper in a Capsule", the capsule rule (P2-021). Page-side: the body of an async function. The scenario starts M04 at |
| `harness/verify/scripts/m04_capsule_tight.js` | left out | M04 "Paper in a Capsule", rule two (P2-021): the capsule is wider than Haru, so no squeeze gap takes her while she carries |
| `harness/verify/scripts/m05_cat_wakes.js` | left out | M05 "Grates and Gutters" (P2-025): the cat on the beer crates wakes to a sprint and its pounce is a catch. Page-side: the |
| `harness/verify/scripts/m05_denki.js` | left out | M05 "Grates and Gutters" (P2-025): Denki, the clan's mouse tinkerer, meets Haru at the broken vent. Page-side: the body of |
| `harness/verify/scripts/m05_hose.js` | left out | M05 "Grates and Gutters" (P2-025): the street sweeper's hose is a moving water flow zone. Page-side: the body of an async |
| `harness/verify/scripts/m07_cage.js` | left out | M07 "The Night Cook's Trap" (P2-030): walking into the armed cage over the floor drain snaps its door: caught. Page-side: |
| `harness/verify/scripts/m07_gnaw_noise.js` | left out | M07 "The Night Cook's Trap" (P2-030): gnawing the glue trap's paper is heard by the night cook when he faces the trap from |
| `harness/verify/scripts/m07_home_scene.js` | left out | M07 "The Night Cook's Trap" ending (P4-074): Obaa Miso and Ginko are at Haru's nest for the walk home, and the homecoming |
| `harness/verify/scripts/m07_kobu_rescue.js` | left out | P6-051: M07's Kobu rescue, the reference case for the gnaw rework. Page side, lockstep, M07 from cp_kitchen, input only. |
| `harness/verify/scripts/m09_found.js` | left out | M09 "The Watcher" (P2-033): staying in the open during Mori's search gets the rat found and caught. Page-side: the body of |
| `harness/verify/scripts/m09_lure.js` | left out | M09 "The Watcher" (P2-033, the lure beat moved in from M08 and M03): a squeak or a knocked can pulls Inspector Mori at least |
| `harness/verify/scripts/m09_playability.js` | left out | P2-172: three M09 fixes from the P2-033 verifier, as a player meets them. Page-side: the body of an async function; lockstep. |
| `harness/verify/scripts/m10_cup.js` | left out | M10 "Sakazuki" (P2-034): climbing to the cook's cup while he faces it gets the rat seen. Page-side: the body of an async |
| `harness/verify/scripts/m10_stool.js` | left out | M10 "Sakazuki" (P2-175): the jump onto the empty stool with plain inputs, and the spice shelf look up. Page-side: the body |
| `harness/verify/scripts/m11_box_seen.js` | left out | M11 "Golden Dragon" (P3-030), the drop into the bagman's cigarette box. Page-side: the body of an async function. The |
| `harness/verify/scripts/m11_camera_seen.js` | left out | M11 "Golden Dragon" (P3-030), the corridor camera. Page-side: the body of an async function. The scenario starts M11 at |
| `harness/verify/scripts/m11_plant_window.js` | left out | M11 "Golden Dragon" (P5-074), the bagman's counting window. Page-side: the body of an async function. The scenario starts |
| `harness/verify/scripts/m16_all_lost.js` | left out | M16 "White Vans" (P3-031): the mission fails only when all four pups are lost. Page-side: the body of an async function. |
| `harness/verify/scripts/m16_flood_skip.js` | left out | M16 "White Vans" ending (P3-032): skipping the den scene still awards. Page-side: the body of an async function. |
| `harness/verify/scripts/m16_gas_pup.js` | left out | M16 "White Vans" (P3-031): a pup led into gas runs back to its nest. Page-side: the body of an async function. The scenario |
| `harness/verify/scripts/m17_tail.js` | left out | M17 "Gutter Society" (P3-033) checks. Page-side: the body of an async function; the case comes from window.__m17.case (a |
| `harness/verify/scripts/m18_worker.js` | left out | M18 "Denki's Toy" (P3-034): the maintenance worker's headlamp on the roof walkway. Page-side: the body of an async |
| `harness/verify/scripts/m20_chase.js` | left out | M20 "The Ambush" (P3-035) checks. Page-side: the body of an async function; the case comes from window.__m20.case (a |
| `harness/verify/scripts/m20_finale_skip.js` | left out | M20 "The Ambush" ending (P3-036, P4-094): skipping the Chapter 2 finale still awards, and its chapter cards come after the |
| `harness/verify/scripts/m22_card.js` | left out | P4-027: the Chapter 3 card shows the first time M22 starts. A debug save with Chapters 1 and 2 done (the Chapter 3 intro |
| `harness/verify/scripts/m22_crow_hit.js` | left out | P4-027 M22: a rat standing in the open is dived and loses a pip; the shiny thing it carries drops and can be picked up |
| `harness/verify/scripts/m22_gust.js` | left out | P4-027 M22: a galloping rat on the cable bridge in a gust falls and restarts at the checkpoint. Page-side: the body of an |
| `harness/verify/scripts/m23_hunt.js` | left out | P4-028 M23 "The Offering Table": the white cat's chase from the chase checkpoint (cp_chase: out of the torii tunnel's mouth |
| `harness/verify/scripts/m24_kitten_seen.js` | left out | P4-029 M24 "Thirty Years of Rain": the old cook sees the kitten, and the den scene's skip still teaches Inari Broth. |
| `harness/verify/scripts/m26_sleeper.js` | left out | P4-030 M26 "Steam": a sprint past the bather dozing on the changing room bench wakes him; he sits up, sees the rat in the |
| `harness/verify/scripts/m26_torn.js` | left out | P4-030 M26 "Steam": the page torn by a held gnaw, the optional lost, the mission still completes; and the evidence room |
| `harness/verify/scripts/m27_tail.js` | left out | P4-031 M27 "The Inspector's Cat": the tail meter's two fails in the back alley. Page-side: the body of an async function; the |
| `harness/verify/scripts/m28_current.js` | left out | P4-032 M28 "Flood Night", beat 3: the drain's current. Page-side: the body of an async function; the scenario runs in |
| `harness/verify/scripts/m28_flood_skip.js` | left out | M28 "Flood Night" ending (P4-033): skipping the flood scene still awards. Page-side: the body of an async function. |
| `harness/verify/scripts/m28_timer_fail.js` | left out | P4-032 M28 "Flood Night": the flood clock running out (the first mission timer, moved in from M06). Page-side: the body of an |
| `harness/verify/scripts/m30_boss.js` | left out | P4-034 M30 "White on the Rooftops": the white cat's boss chase from its checkpoints. Page-side: the body of an async function |
| `harness/verify/scripts/m30_finale_skip.js` | left out | M30 "White on the Rooftops" ending (P4-035): skipping the Chapter 3 finale still awards, and its chapter cards come after |
| `harness/verify/scripts/m31_card.js` | left out | P5-010 (from P4-027's m22_card): the Chapter 4 card shows the first time M31 starts. A debug save with Chapters 1 to 3 done |
| `harness/verify/scripts/m31_current.js` | left out | P5-010 M31 "Into the Drowned Quarter", beat 1: swimming against the canal's head current. Page-side: the body of an async |
| `harness/verify/scripts/m31_framing.js` | left out | P5-010 M31 framing (the camera rule, Anmol 2026-10-29: every actor, the whole duration, actors that move). Page-side: the body |
| `harness/verify/scripts/m31_gate_cue.js` | left out | P5-048 M31: the junk gate's cue. The squeeze under the junk wall's east end is hidden from the chamber (CH2_end's look |
| `harness/verify/scripts/m31_lamp.js` | left out | P5-010 M31 "Into the Drowned Quarter", beat 2: the sentries' lighter lamps in the mission. Page-side: the body of an async |
| `harness/verify/scripts/m33_bulky.js` | left out | P5-014 M33 "Gonzo's Ledger", beats 4 and 5: the bulky carry. Page side: the body of an async function; the scenario runs in |
| `harness/verify/scripts/m33_fight_pair.js` | left out | P5-014 M33 "Gonzo's Ledger": fighting is not required but possible with Denki's shield. Page side: the body of an async |
| `harness/verify/scripts/m33_gate_cue.js` | left out | P5-102 M33: the junk gate's cue on the tunnel step (the shared `junkGateMarker`, M31's P5-048 cue). The squeeze under the |
| `harness/verify/scripts/m33_takedown.js` | left out | P5-014 M33 "Gonzo's Ledger", beat 3: the sneak takedown lesson in the mission. Page side: the body of an async function; |
| `harness/verify/scripts/m35_anyof.js` | left out | P5-021 M35's either-order pair (scenario m35_anyof): the cameras step and Mori's drawer finish the step group in both orders. |
| `harness/verify/scripts/m35_entry.js` | left out | P5-021 M35 "Evidence" from one entry (scenarios m35_entry_a and m35_entry_b: window.__m35Entry = 'A' / 'B'), the whole |
| `harness/verify/scripts/m35_keypad.js` | left out | P5-021 M35's keypad in the mission (scenario m35_keypad), with the save's own code. Page side: the body of an async function; |
| `harness/verify/scripts/m38_cat.js` | left out | P5-024 M38 "Bathhouse Truce": the hired market cat in the trap (missions.json M38 moved in from M21: a fish scrap turns it). |
| `harness/verify/scripts/m38_stealth.js` | left out | P5-024 M38 "Bathhouse Truce": the two stealth lines into the boiler room with Ginko, by the autopilot with input only |
| `harness/verify/scripts/m38_trap.js` | left out | P5-024 M38 "Bathhouse Truce": the meeting, the trap, the cat, the shield fight and the escape to the sump, from cp_door (the |
| `harness/verify/scripts/m40_boss.js` | left out | P5-033 M40 "King of the Gutter" by the boss bot (scenarios m40_skilled and m40_novice: window.__m40Profile = 'skilled' / |
| `harness/verify/scripts/m40_finale.js` | left out | P5-034 M40 "King of the Gutter" ending: the Chapter 4 finale CH4_end. Page side: the body of an async function; lockstep. |
| `harness/verify/scripts/m41_counter_wait.js` | left out | P6-047 M41 counter A (page side: the body of an async function; lockstep). The scenario starts M41 at cp_kitchen (the |
| `harness/verify/scripts/m41_cut.js` | left out | P6-012 M41 "Sirens" caught scene framing (page side: the body of an async function; lockstep). The scenario starts M41 at |
| `harness/verify/scripts/m41_from.js` | left out | P6-012 M41 "Sirens" from a checkpoint (page side: the body of an async function; lockstep). The scenario starts M41 at the |
| `harness/verify/scripts/m41_lab.js` | left out | P6-012 M41 "Sirens" checks (page side: the body of an async function; lockstep). The scenario starts M41 at cp_kitchen (the |
| `harness/verify/scripts/m43_close.js` | left out | P6-017 M43 close-ups at rat height for the art reviewer (page side: the body of an async function; lockstep): frosted glass, brushed |
| `harness/verify/scripts/m43_framing.js` | left out | P6-017 M43 "Kujo Facility" framing (page side: the body of an async function). The real bot (M43.solution.ts, input only) plays |
| `harness/verify/scripts/m43_lab.js` | left out | P6-017 M43 "Kujo Facility" labs (page side: the body of an async function; lockstep). `window.__m43Lab` picks one: |
| `harness/verify/scripts/m44_framing.js` | left out | P6-022 M44 "Cages" framing (page side: the body of an async function). The real bot (M44.solution.ts, input only) plays the whole run; |
| `harness/verify/scripts/m44_from.js` | left out | P6-022 M44 "Cages" from a checkpoint (page side: the body of an async function; lockstep). The scenario starts M44 at the checkpoint in |
| `harness/verify/scripts/m44_grab.js` | left out | P6-022 M44 "Cages": the line's count and its fail, the optional (page side: the body of an async function; lockstep). |
| `harness/verify/scripts/m44_stand_pole.js` | left out | P6-054 the monitor stand's post under its shelf, step by step (page side: the body of an async function; lockstep). |
| `harness/verify/scripts/m46_blown.js` | left out | P6-026 M46: a walk along a container top in a gust throws Haru off and the optional fails. From cp_docks; staging: the rat on row 1's top |
| `harness/verify/scripts/m46_framing.js` | left out | P6-026 M46 "Typhoon Warning" framing (page side). The real bot (M46.solution.ts, input only) plays the whole run; this only reads. Every 0.2 |
| `harness/verify/scripts/m46_timer.js` | left out | P6-026 M46: waiting out the 75 s clock on the boat. From cp_cage: a real chew of Tetsu's string (input), the clock starts, the gangway lifts |
| `harness/verify/scripts/m49_boss.js` | left out | P6-036 M49 "White Cat, Red Neon" by the Shiro boss bot (scenarios m49_skilled, m49_novice and m49_pinned), the whole mission by the autopilo |
| `harness/verify/scripts/m49_cut.js` | left out | P6-037 M49's cutscenes M49_climb and M49_rescue (page side: the body of an async function; lockstep). window.__m49Cut picks the mode: |
| `harness/verify/scripts/m49_retry.js` | left out | P6-036 M49: a knock out returns to the phase start with Shiro reset (scenario m49_retry). Page side: the body of an async function; lockstep |
| `harness/verify/scripts/m50_framing.js` | left out | P6-039 M50 "Oath of the Gutter" framing (page side: the body of an async function). The real bot (M50.solution.ts, input only) plays |
| `harness/verify/scripts/m50_two_cheese.js` | left out | P6-039 M50's optional with two wedges: the bot skips the futon's wedge (`window.__m50Cheese = 2`), everything else is the normal run. Passes |
| `harness/verify/scripts/magnet_lab.js` | left out | P5-016 the magnet charm in magnet_lab (GAME.md "Chapter 4 systems", Magnet charm). Page side: the body of an async function; |
| `harness/verify/scripts/magnet_workshop.js` | left out | P5-016 the magnet charm in Denki's workshop, keyboard. A debug save with the shield in the gadget slot and the Thread-Line, the |
| `harness/verify/scripts/mission_chain.js` | left out | P4-070: finish a mission, then continue into the next place, over and over, with no hang. Page-side: the body of an async |
| `harness/verify/scripts/mission_test.js` | left out | Mission runtime on the TEST mission (P1-009). Page-side async function body, window.__nezumi only. |
| `harness/verify/scripts/morning_crews.js` | left out | Morning crews (P6-038). Page-side, async body. The rat is driven only by input (move, sprint); staging: `cameraPlace` puts the |
| `harness/verify/scripts/morning_views.js` | left out | Morning views (P6-038). Page-side, async body. Stills from rat height: shotengai day clear (the morning is on by itself) from |
| `harness/verify/scripts/mouse_look_real.js` | left out | P5-036 (Anmol 2026-10-29: "in game i cant look around"): mouse look with REAL mouse input, the way a player does it. |
| `harness/verify/scripts/move_course_shots.js` | left out | move_course_views (P2-049): rat height stills of move_course stations with the rat standing on each station and the |
| `harness/verify/scripts/move_feel.js` | left out | move_feel (TECH.md "Movement feel", "How it is measured"). Page side: the body of an async function. |
| `harness/verify/scripts/move_feel_same.js` | left out | move_feel_same (P2-151). Page side: the body of an async function, after two move_feel steps in the same page |
| `harness/verify/scripts/move_presets.js` | left out | move_presets (P2-101, TECH.md "Movement presets"). Page side. The scenario opens the page with `move=balanced` (option |
| `harness/verify/scripts/move_proof.js` | left out | Movement feel proof for Anmol (P2-107; TECH.md "Movement presets", "How it is measured"). Input only (debug.input, the |
| `harness/verify/scripts/move_snag.js` | left out | P2-089: the rat runs head on into thin obstacles and slides round them. Page-side: the body of an async function. |
| `harness/verify/scripts/nav_test_room.js` | left out | Human navmesh in test_room (P2-009). Page-side script, debug API only (read only region commands). |
| `harness/verify/scripts/neon_sign_tilt.js` | left out | P4-019 (M30 phase 3): the rooftops' giant neon sign. Page-side script (async function body), rooftops at night in heavy rain. |
| `harness/verify/scripts/noise_window_lab.js` | left out | Noise windows (P3-008). Page-side: the body of an async function. Region stealth_lab_noise: a train runs over the room (one |
| `harness/verify/scripts/nose_walls.js` | left out | nose_walls (P2-150): the rat walks and sprints head on into walls and its drawn snout stops at the wall, never in it. |
| `harness/verify/scripts/openings_gallery.js` | left out | Opening prefabs in the gallery (P2-048, VERIFY.md rubric 9): every opening prefab on its own cut wall or floor, at rat |
| `harness/verify/scripts/openings_shots.js` | left out | Openings at rat height (P2-048, VERIFY.md rubric 9): every hole, gap, slot, grate and doorway in the den, test_street, |
| `harness/verify/scripts/optional_brief.js` | left out | P5-053 the optional goal and the records before play, in the den hub. Debug only to get there (reset the save, a debug |
| `harness/verify/scripts/optional_row.js` | left out | P5-053 the optional goal before and during play: the HUD row and the pause footnote (M05 from cp_line, its optional "The |
| `harness/verify/scripts/p2b023_cuts.js` | left out | P2B-023 cutscene lighting shots (page-side script, async function body). Shoots, on held sim steps: |
| `harness/verify/scripts/pachinko_look.js` | left out | P3-025 pachinko look and sound pass checks. Page-side script (the body of an async function), Medium, night clear (the |
| `harness/verify/scripts/pachinko_routes.js` | left out | P3-024: the pachinko parlour's routes off the floor (regions.json pachinko notes, layout.ts ROUTES A and B), one per |
| `harness/verify/scripts/pachinko_views.js` | left out | Golden Dragon pachinko parlour stills (P3-024). Page-side script (async function body). Eight rat height views with the |
| `harness/verify/scripts/player_rat_gait.js` | left out | The player rat's gait states in test_room (walk, run, sneak, gnaw), one shot each. Page side: the body of an async |
| `harness/verify/scripts/portrait_first_bark.js` | left out | Portraits on the first line of a session (P2-134). Page-side: the body of an async function. The scenario starts on a fresh |
| `harness/verify/scripts/prefab_gallery.js` | left out | prefab_gallery (P1-005): every prefab at real scale, rat for scale, draw call budget, scatter. Page-side script |
| `harness/verify/scripts/priest_sweep.js` | left out | Shrine priest on the gravel (P4-014). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven |
| `harness/verify/scripts/prisoner_lens_hide.js` | left out | P6-054 a line rat against the lens is not drawn (`LENS_HIDE`; page side: the body of an async function, lockstep). Eight rats are spawned |
| `harness/verify/scripts/prisoner_line_lab.js` | left out | P6-019 mass escort on prisoner_lab: Haru leads eight prisoners through a squeeze, a 0.25 m hop and a conveyor ride. Page-side: the |
| `harness/verify/scripts/prisoner_line_perf.js` | left out | P6-019 perf of the mass escort on Medium: drawStats with Haru alone, then with eight prisoners on their spots and Haru in view, |
| `harness/verify/scripts/pup_carry_swim.js` | left out | Carrying a pup by the scruff (P4-012, GAME.md "Chapter 3 systems": Swimming; M28's flood). Page-side: the body of an async |
| `harness/verify/scripts/pup_group.js` | left out | P3-016 group escort on test_street_pups: four pups follow Haru's squeak in a line. Page-side: the body of an async |
| `harness/verify/scripts/raft_edge_cam.js` | left out | P5-060 raft edge camera (the camera rule, Anmol 2026-10-29: every actor, the whole duration, actors that move). Page-side: |
| `harness/verify/scripts/raid_lab.js` | left out | Raid lab (P6-011). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY through |
| `harness/verify/scripts/raid_shots.js` | left out | Raid stills (P6-011). Page-side: the body of an async function. The script reads state, events, region('raid'), region('bake'), |
| `harness/verify/scripts/ramen_kitchen_look.js` | left out | P2B-020 ramen kitchen look pass checks. Page-side script (the body of an async function). Region ramen_kitchen, night, rain. |
| `harness/verify/scripts/ramen_kitchen_lookup.js` | left out | P2-067: a loud landing on kitchen route 1's steel makes the night cook look up (TECH.md "Stealth balance": a heard noise |
| `harness/verify/scripts/ramen_kitchen_nav.js` | left out | Ramen kitchen human navmesh (P2-014). Page-side async function body, read only. A human walking from the range to the back |
| `harness/verify/scripts/ramen_kitchen_route.js` | left out | The kitchen route with real input only (P2-014). Page-side: the body of an async function. |
| `harness/verify/scripts/ramen_kitchen_routes.js` | left out | The ramen kitchen's two traversal routes (P2-067, GAME.md "Traversal routes in every region"; layout.ts ROUTE_STOVE, |
| `harness/verify/scripts/ramen_kitchen_shots.js` | left out | Ramen kitchen stills (P2-014). Page-side script (async function body). Puts the rat at each view with `cameraPlace` (the |
| `harness/verify/scripts/rat_anatomy_shots.js` | left out | Rat anatomy (P2-051, P2-052). Page-side: the body of an async function, run in rat_lab. For every variant it reads |
| `harness/verify/scripts/rat_clip_look.js` | left out | Masked layers (P2-053): rear_up owns the body and tail and only levels the nose; the gait and the head look at turn the |
| `harness/verify/scripts/rat_clip_seq.js` | left out | Pose clip frame sequences (P2-053). Page-side: the body of an async function, run in rat_lab. Config |
| `harness/verify/scripts/rat_corner_seq.js` | left out | Surface transition sequences (P2-081, VERIFY.md rubric 17). Page side: the body of an async function, run in rat_lab. |
| `harness/verify/scripts/rat_ear_seat.js` | left out | Ear seat close-ups (P2-082). Page-side, run in rat_lab: Haru, Ginko, Kobu and Gonzo standing still, the ear base from |
| `harness/verify/scripts/rat_face.js` | left out | Rat face rig (P2-073). Page-side, run in rat_lab. Shoots every expression preset for Haru, Tetsu, Ginko, Kobu and Gonzo |
| `harness/verify/scripts/rat_gait.js` | left out | rat_gait (P2-054, P2-055; GAME.md "Rat anatomy"). Page side: the body of an async function, run in rat_lab with the |
| `harness/verify/scripts/rat_gait_seq.js` | left out | Gait frame sequences (P2-054, P2-055). Page side: the body of an async function, run in rat_lab. Config |
| `harness/verify/scripts/rat_idle_life.js` | left out | Haru's idles in the running game (P6-003), stealth lab, no mission. Page-side: the body of an async function. The rat is driven |
| `harness/verify/scripts/rat_lab_perf.js` | left out | rat_lab perf (P2-051): the lineup (5 rats idle) and Haru running, 5 s each with debug.perf. Returns the numbers. |
| `harness/verify/scripts/rat_sockets_ch2.js` | left out | Chapter 2 cosmetics on Haru (P3-019). Page-side, run in rat_lab: each of the cigarette, knit scarf, red bandana, |
| `harness/verify/scripts/rat_sockets_ch3.js` | left out | Chapter 3 cosmetics on Haru (P4-016). Page-side, run in rat_lab: each of the eye patch, the leather vest and the mini |
| `harness/verify/scripts/rat_sockets_ch4.js` | left out | Gonzo's foil tooth on Haru (P5-032). Page-side, run in rat_lab: the tooth alone on Haru standing still from the front, |
| `harness/verify/scripts/rat_sockets_ch5.js` | left out | Chapter 5 cosmetics (P6-010). Page-side, run in rat_lab: the gold aviators and the silent bell collar alone on Haru |
| `harness/verify/scripts/rat_sockets_cheese.js` | left out | The hidden cheese prizes on Haru (P6-006). Page-side, run in rat_lab: the Cheese Rind Hat on Haru standing still (front, |
| `harness/verify/scripts/rat_tail_seq.js` | left out | Tail frame sequences (P2-051). Page-side: the body of an async function, run in rat_lab. Haru runs straight (a 4 m |
| `harness/verify/scripts/rear_crate.js` | left out | Rear up over a 0.12 m crate (P2-056, GAME.md "Rat anatomy" rear up row). Page side: the body of an async function, run |
| `harness/verify/scripts/reflections.js` | left out | P2B-009 wet surface reflections. Page-side script (the body of an async function), run once per preset (scenarios |
| `harness/verify/scripts/region_anchors.js` | left out | In the browser: every region that exists must define every anchor listed for it in harness/data/regions.json |
| `harness/verify/scripts/region_leak.js` | left out | Region streaming leak check (P1-006). Page-side: the body of an async function. Uses window.__nezumi only. |
| `harness/verify/scripts/region_travel.js` | left out | Region links, preloading and streaming through links (P1-006). Page-side async function body, window.__nezumi only. |
| `harness/verify/scripts/reload_after_complete.js` | left out | P4-070: a finished mission survives a reload at any point after it is won. Page-side: the body of an async function. |
| `harness/verify/scripts/results_celebrate.js` | left out | P6-004: the results reveal. Debug only to get to each results screen (real rewards from a real mission end); the reveal |
| `harness/verify/scripts/results_celebrate_phone.js` | left out | P6-004: the results with every card at a phone's 844x390 (M10: rank up, chain, dish). Page-side: the body of an async function. |
| `harness/verify/scripts/results_next.js` | left out | P2-110: the results Next button after M02 on a fresh save. Page-side: the body of an async function. |
| `harness/verify/scripts/results_next_m01.js` | left out | P2-110: the results Next button after M01 on a fresh save. Page-side: the body of an async function. |
| `harness/verify/scripts/ring_steps.js` | left out | P7-173 and P6-080: a step's marker ring is where the step is done, and M27's way back from the sill is a plain walk. |
| `harness/verify/scripts/rival_chase.js` | left out | P3-015 Dobu-kai tail, lose and thief chase in combat_lab (GAME.md "Chapter 2 systems", Tail and lose). Page side: the |
| `harness/verify/scripts/rival_replay.js` | left out | P5-106 a rival fight replays the same at two start times: the input only fight bot (`debug.fightBot`) fights the same |
| `harness/verify/scripts/rooftops_east_views.js` | left out | Rooftops east block stills (P4-019). Page-side script (async function body). Nine rat height views with the real follow |
| `harness/verify/scripts/rooftops_fall.js` | left out | P4-018: a walk off a roof edge is knocked out and restarts. Page-side script (async function body), lockstep. Setup: the |
| `harness/verify/scripts/rooftops_ladder_climb.js` | left out | P4-019: the back alley's roof ladder is climbed (decisions.md 2026-10-22 P4-019). Page-side script (async function body), |
| `harness/verify/scripts/rooftops_look.js` | left out | P4-020 rooftops look and sound pass checks. Page-side script (the body of an async function), Medium, day clear (M22) |
| `harness/verify/scripts/rooftops_routes.js` | left out | P4-018: the rooftops' routes (regions.json rooftops notes, layout.ts ROUTES A and B), one per scenario |
| `harness/verify/scripts/rooftops_street_lane.js` | left out | P4-019 (M27): the rooftops' street canyon. Page-side script (async function body), rooftops at dusk clear. The rat stands |
| `harness/verify/scripts/rooftops_travel.js` | left out | P4-018: back_alley.roof_ladder to rooftops.ladder_top and back (P4-019: the alley's roof ladder is climbed, its link |
| `harness/verify/scripts/rooftops_views.js` | left out | Rooftops stills (P4-018). Page-side script (async function body). Eight rat height views by day (clear) with the real |
| `harness/verify/scripts/sento_locker.js` | left out | P4-024: locker 12 and the wet flag. Page-side: the body of an async function; the scenario runs in lockstep. Rules |
| `harness/verify/scripts/sento_look.js` | left out | P4-025 sento look and sound pass checks, night clear (M26, M38). Page-side script (the body of an async function), Medium. |
| `harness/verify/scripts/sento_routes.js` | left out | P4-024: the sento's routes (regions.json sento notes, layout.ts ROUTES A and B), one per scenario (window.__sentoRoute = |
| `harness/verify/scripts/sento_views.js` | left out | Sento stills (P4-024). Page-side script (async function body). Eight rat height views at night with the real follow camera |
| `harness/verify/scripts/shield_lab.js` | left out | P5-012 the bottle-cap shield (GAME.md "Chapter 4 systems": Bottle-cap shield) in combat_lab on Weighty. Page side: the body |
| `harness/verify/scripts/shield_warm.js` | left out | P5-070: the shield's floor arc is compiled with a plain region load, not on the first guard-up. Page side, run right |
| `harness/verify/scripts/shield_workshop.js` | left out | P5-012 the bottle-cap shield in Denki's workshop, keyboard. A debug save with the Thread-Line in the gadget slot and the |
| `harness/verify/scripts/shiro_boss_lab.js` | left out | P6-028 Shiro the boss on the Kurosawa roof (GAME.md "Chapter 5 systems", Boss: Shiro). Page side: the body of an async function. The case |
| `harness/verify/scripts/shiro_fairness.js` | left out | P6-035 Shiro's fight fairness proof (the model is gonzo_fairness.js, P5-031). Page side: the body of an async function. |
| `harness/verify/scripts/shiro_fight.js` | left out | P6-031 Shiro's fight, driven with real input only (the script reads state, it stages nothing once a fight runs). window.__shiroFight.case: |
| `harness/verify/scripts/shiro_hunt.js` | left out | P4-009 Shiro the hunter in shiro_lab, mission SHIROLAB (Haru starts on the lane at rat_s, the objective is goal_n in the |
| `harness/verify/scripts/shiro_moves.js` | left out | P4-008 Shiro's moves on the cat nav, in shiro_lab. Page side: the body of an async function. Orders go through |
| `harness/verify/scripts/shiro_push.js` | left out | P6-060 Shiro's body is solid to Haru (he has no collider), on the roof of the fight. Haru walks into him on real input from four sides, and  |
| `harness/verify/scripts/shiro_shots.js` | left out | P4-008 Shiro review stills, in shiro_lab (night or day). SHOT script: staging with region('catPlace' / 'catStage' / |
| `harness/verify/scripts/shotengai_bike_patrol.js` | left out | The bicycle patrol in the arcade (P2-020, M04's officer). Page-side: the body of an async function, lockstep. |
| `harness/verify/scripts/shotengai_east_routes.js` | left out | P3-023: the arcade's east routes off the floor (regions.json shotengai notes, layout.ts ROUTES C, D, E), one per scenario |
| `harness/verify/scripts/shotengai_look.js` | left out | P2B-021 shotengai look pass checks. Page-side script (the body of an async function). Timing (P2-122): sim holds at fixed |
| `harness/verify/scripts/shotengai_noise.js` | left out | Shotengai floor noise (P2-019): a rat walking on the wet tile is heard at least twice as far as on the flattened cardboard |
| `harness/verify/scripts/shotengai_pachinko_doors.js` | left out | P3-023: the Golden Dragon's automatic glass doors (the pachinko_entrance link). Page-side: the body of an async function; |
| `harness/verify/scripts/shotengai_routes.js` | left out | The two shotengai routes off the floor, driven end to end with real input only (P2-019, GAME.md "Traversal routes in |
| `harness/verify/scripts/shotengai_shots.js` | left out | Shotengai stills (P2-019 west half, P3-023 east half). Page-side script (async function body). Puts the rat at each view |
| `harness/verify/scripts/sleeper_lab.js` | left out | Sleeping bathers (P4-015, GAME.md "Chapter 3 systems": Sleeping humans). Page-side: the body of an async function. Rules |
| `harness/verify/scripts/slow_gnaw_lab.js` | left out | Slow gnaw lab (P4-004, GAME.md "Chapter 3 systems": Slow gnaw). Page-side: the body of an async function. Rules |
| `harness/verify/scripts/spawn_hitch.js` | left out | P4-050: the frame time at a run time actor spawn (MissionDef.runtimeActors: the bodies are meshed in workers from the run's |
| `harness/verify/scripts/sprint_gait_everywhere.js` | left out | P4-072: sprint is always the bounding gallop. Holds sprint about 3 s of sim in every main region (den, ramen_kitchen, |
| `harness/verify/scripts/stealth_lab_alert.js` | left out | Stealth lab, alert (P2-012). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY |
| `harness/verify/scripts/stealth_lab_cat.js` | left out | Stealth lab with the sleeping alley cat (P2-023). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat |
| `harness/verify/scripts/stealth_lab_dark_stomp.js` | left out | Stealth lab, stomp in the dark (P2-012). Page-side: the body of an async function. SHOT SCRIPT: it stages the alert with the |
| `harness/verify/scripts/stealth_lab_escape.js` | left out | Stealth lab, escape (P2-012). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY |
| `harness/verify/scripts/stealth_lab_found.js` | left out | Stealth lab, found (P2-013). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY |
| `harness/verify/scripts/stealth_lab_hide.js` | left out | Stealth lab, hide verb (P2-013). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY |
| `harness/verify/scripts/stealth_lab_lure.js` | left out | Stealth lab, lure (P2-011). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY |
| `harness/verify/scripts/stealth_lab_shots.js` | left out | Stealth lab, review shots (P2-012). Page-side: the body of an async function. SHOT SCRIPT: it places the camera with |
| `harness/verify/scripts/stealth_lab_sight.js` | left out | Stealth lab, sight (P2-011). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY |
| `harness/verify/scripts/steam_lab.js` | left out | Steam cover lab (P4-004, GAME.md "Chapter 3 systems": Steam cover). Page-side: the body of an async function. Rules |
| `harness/verify/scripts/step_clarity.js` | left out | P4-057 clear steps (Anmol 2026-10-27: "where does a step start and end, what position do I need, was a checkpoint saved?"). |
| `harness/verify/scripts/step_hints.js` | left out | P6-002 less text on screen, on real missions. Page-side script (lockstep). Sim clock only; the hint's fade is wall clock |
| `harness/verify/scripts/storm_drains_arena.js` | left out | P5-026: Gonzo's arena in the storm drains (arenaLayout.ts), its three routes from the arena start (the tunnel's mouth on the |
| `harness/verify/scripts/storm_drains_arena_cam.js` | left out | P5-026: the follow camera at tight spots of Gonzo's arena (arenaLayout.ts), near its walls. Page side (async function body), |
| `harness/verify/scripts/storm_drains_arena_views.js` | left out | P5-026: Gonzo's arena in the storm drains (arenaLayout.ts), stills and probes. Page side (async function body), lockstep. |
| `harness/verify/scripts/storm_drains_ch2_hold.js` | left out | Storm drains: the CH2_end chamber stills held stable (P5-007). Page-side script (async function body). The scenario loads |
| `harness/verify/scripts/storm_drains_fort.js` | left out | P5-013: the storm drains' junk fortress, its three routes to Gonzo's ledger (regions.json storm_drains notes, fortLayout.ts), |
| `harness/verify/scripts/storm_drains_fort_views.js` | left out | P5-013: the storm drains' junk fortress, the ledger room, the current channel and the sento's outflow at night (M33, M38), |
| `harness/verify/scripts/storm_drains_look.js` | left out | P5-008 storm drains look and sound pass checks, night clear (M31, M33, M39). Page-side script (the body of an async |
| `harness/verify/scripts/storm_drains_reach_cull.js` | left out | P5-049: the storm drains' reach draw cull at the junk gate, walked with real input. The reach's drawables are hidden while |
| `harness/verify/scripts/storm_drains_reach_views.js` | left out | P5-007: the storm drains' first reach at night (M31), stills and checks. Page side (async function body), lockstep. Staging: |
| `harness/verify/scripts/storm_drains_routes.js` | left out | P5-007: the storm drains' first reach, its three routes (regions.json storm_drains notes, reachLayout.ts), one per scenario |
| `harness/verify/scripts/storm_drains_shots.js` | left out | Storm drains entrance chamber stills (P3-028). Page-side script (async function body). Five views: from the entrance |
| `harness/verify/scripts/storm_drains_storm.js` | left out | P5-030: the storm drains' night storm (M36, M40; src/world/regions/storm_drains/storm.ts). Page side (async function body), |
| `harness/verify/scripts/swing_gates.js` | left out | P4-056 (Anmol 2026-10-27): M18 and M05 can no longer be walked along the floor, and a fall off a swing or a ride costs |
| `harness/verify/scripts/tail_hold_lab.js` | left out | P6-030 the tail hold on the Kurosawa roof (GAME.md "Chapter 5 systems", Boss: Shiro, phase 3). Page side, lockstep, night storm. Debug stagi |
| `harness/verify/scripts/tail_lab.js` | left out | Tail a human (P4-013, GAME.md "Chapter 3 systems": Tail a human). Page-side: the body of an async function. Rules (VERIFY.md |
| `harness/verify/scripts/takedown_lab.js` | left out | P5-011 sneak takedown in camp_lab (GAME.md "Chapter 4 systems": Sneak takedown). Page side: the body of an async function. |
| `harness/verify/scripts/teleport_pose.js` | left out | Teleport pose (P2-087). Page side: the body of an async function. |
| `harness/verify/scripts/test_course.js` | left out | Scripted run of the test_course region (P1-004). Page-side: the body of an async function. |
| `harness/verify/scripts/test_course_shots.js` | left out | Screenshots of each verb from readable angles (P1-004). Uses respawn and camera aim, so it is NOT the autopilot proof |
| `harness/verify/scripts/throw_lab.js` | left out | Throwables (P4-007, GAME.md "Chapter 3 systems": Throwables). Page-side: the body of an async function. Rules (VERIFY.md |
| `harness/verify/scripts/throw_workshop.js` | left out | P4-007 the pouch slot in Denki's workshop, keyboard. A debug save after M18 with both throwables owned: the Thread-Line in the |
| `harness/verify/scripts/tight_spaces.js` | left out | Tight spaces proof (P2-071, VERIFY.md rubric 13 to 15). Page-side: the body of an async function. |
| `harness/verify/scripts/transitions.js` | left out | P4-071: frame sequences (one frame every 150 ms, screencast.mjs + frameseq.mjs) of the transitions at the last step: |
| `harness/verify/scripts/trigger_spots.js` | left out | P2-172 trigger spots: a rat height still at the edge of every zone a mission reacts to with no prompt (reach objectives, |
| `harness/verify/scripts/tuning_panel.js` | left out | tuning_panel (P2-101, TECH.md "Movement presets"). Page side, after the scenario pressed F8 (a real key press). The ?debug=1 |
| `harness/verify/scripts/typhoon_gust_seq.js` | left out | Frame sequence typhoon_gust_seq (P6-023): six frames from the warning to the end of one typhoon gust, HUD on, a fixed low view across the |
| `harness/verify/scripts/typhoon_lab.js` | left out | Typhoon gusts and flying debris (P6-023, GAME.md "Chapter 5 systems"). Page-side: the body of an async function. The rat is driven |
| `harness/verify/scripts/ui_bindings_migrate.js` | left out | P5-068: an old (version 1) key bindings file is upgraded at boot. The scenario stored, before a reload, the file the |
| `harness/verify/scripts/ui_fullscreen.js` | left out | Fullscreen (P2-075). Page-side script, run once per phase (window.__fsPhase, set by an eval step before it). The scenario's |
| `harness/verify/scripts/ui_gamepad.js` | left out | Gamepad navigation (P1-008). Page-side script. Replaces navigator.getGamepads with a fake standard pad, so the real |
| `harness/verify/scripts/ui_hud_den.js` | left out | HUD in the den at night (P1-008). Page-side script. Loads the den, shows a demo objective (the den has no story |
| `harness/verify/scripts/ui_hud_mission.js` | left out | HUD with a real mission, results screen and the title flow (P1-008). Page-side script, TEST mission. |
| `harness/verify/scripts/ui_menus.js` | left out | Pause menu and settings pages (P1-008). Page-side script. Drives the menus with real keyboard events (Escape, arrows, |
| `harness/verify/scripts/ui_mobile.js` | left out | Menus at phone width, 390 x 800 (P1-008). Page-side script; the scenario sets the viewport first. |
| `harness/verify/scripts/ui_prompts.js` | left out | Device aware prompts (P2-075). Page-side script, run twice by the scenario: at 1920x1080, then at 1280x720 (it names its shots |
| `harness/verify/scripts/ui_quality_switch.js` | left out | Quality preset switching at runtime (P1-008). Page-side script. Cycles low, high, medium through the settings store and |
| `harness/verify/scripts/ui_settings_check.js` | left out | Settings persistence, part 2 (P1-008): runs after a page reload. Reads back what ui_settings_set.js stored. |
| `harness/verify/scripts/ui_settings_set.js` | left out | Settings persistence, part 1 (P1-008): changes one setting in every group through the real menu (keyboard events), |
| `harness/verify/scripts/valve_turn_seq.js` | left out | P5-096: Haru turning valve A's wheel (the `wheel_turn` clip, played while the 3 s hold runs). Page side (async function |
| `harness/verify/scripts/volumes.js` | left out | P2B-024 light shafts and dust motes. Page-side script (the body of an async function), scenarios `volumes` (Medium), |
| `harness/verify/scripts/web_head.js` | left out | Web page head (P2B-001). Page-side script on the built page: the head carries the favicon links, theme colour, |
| `harness/verify/scripts/wind.js` | left out | P2B-027 wind on cloth and paper. Page-side script (the body of an async function), Medium. Parts by `?windpart=` |
