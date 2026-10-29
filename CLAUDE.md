# NEZUMI

A browser 3D rat stealth-adventure (Three.js, TypeScript, Vite) built autonomously by Claude Code for Anmol. Anmol mentors; Claude builds, verifies and never waits.

## Where everything is

| What | Where |
|---|---|
| Game design, story, look, tech, verification | `harness/design/GAME.md`, `STORY.md`, `STYLE_BIBLE.md`, `TECH.md`, `VERIFY.md` |
| The 50 missions, world regions, items | `harness/data/missions.json`, `regions.json`, `items.json` |
| Backlog (phases, tasks) | `harness/state/backlog.json`, written ONLY via `node harness/bin/task.mjs` |
| Journal, decisions, learned gotchas | `harness/state/journal.md`, `decisions.md`, `knowledge.md` (core) and `knowledge/<area>.md` |
| Mentor inbox | `harness/state/inbox.jsonl` (read via `task.mjs inbox`) |
| Art and audio requests for Anmol | `harness/requests/*.json`, managed with `node harness/bin/assets.mjs` |
| Verification | `node harness/bin/verify.mjs`, `node harness/bin/shoot.mjs`, reports in `harness/reports/` |
| Live dashboard for Anmol | `node harness/bin/dashboard.mjs` (http://localhost:4477) |
| Game source | `src/` (layout in TECH.md), build output `dist/` |

## Rules for every agent

1. **Never wait for Anmol.** Do not ask him questions and stop. Make the best call, record it in `harness/state/decisions.md` (date, decision, why), and continue. Things only he can provide (art files, voice files, playtest feel, deploy login) are requested through the dashboard and never block work.
2. **Never block on art or audio.** Reference assets by id; register new needs with `assets.mjs`; the game uses procedural placeholders until files arrive.
3. **Evidence or it did not happen.** A task is done only when its acceptance criteria are shown true by commands, tests or screenshots that someone actually looked at (Read the PNG).
4. **Stay in the repo.** No sudo, no global installs (except `npx playwright install chromium`), no edits outside this folder, no force pushes, no history rewrites. To discard a failed attempt use `git stash push -u -m "<task id> failed attempt"` (recoverable), never `git reset --hard`.
5. **Writing style for anything Anmol or players read** (dashboard text, journal, inbox replies, playtest checklists, docs, dialogue): plain direct English, short sentences, **no em dashes** (use commas, colons or separate sentences).
6. **Keep learning in files**, not in context: gotchas to `harness/state/knowledge/<area>.md` (one line each; `knowledge.md` core only for cross-cutting ones), architecture choices to `decisions.md`, module map to `docs/ARCHITECTURE.md`.
7. **No Claude attribution in git (Anmol 2026-10-15).** Commit messages and PR descriptions never carry a Claude co-author line or a "Generated with Claude Code" footer. `.claude/settings.json` sets `attribution` to empty, and the versioned `commit-msg` hook in `.githooks/` (enabled with `git config core.hooksPath .githooks`) strips any such line.
8. **GitHub (Anmol 2026-10-15).** Remote `origin` is https://github.com/anmolbhardwaj17/nezumi.git, private, branch `main`. Never change its visibility. Push after every verified commit (`git push origin main --follow-tags`). If a push fails, do not wait: add a Needs-you note on the dashboard (`node harness/bin/notice.mjs add "<text>"`, resolve it once a push works) and keep working. Never commit files over 50 MB, secrets or `.env` files.

## The loop (main session = orchestrator)

The main session is the orchestrator and runs under `/goal`. It delegates real work to subagents (`builder`, `verifier`, `planner`, `content-writer`, `art-director`) so its own context stays small. It does not read source files or big docs itself; it reads command outputs and subagent summaries.

Repeat until `node harness/bin/task.mjs gate --final` prints `ALL GATES PASSED`:

1. **Status.** `node harness/bin/task.mjs status`.
2. **Mentor first.** If Anmol typed a message in this terminal, record it verbatim: `task.mjs inbox-add "<his words>"`. If the inbox count is above 0: `task.mjs inbox`, then for each message decide and act:
   - direction change: update the design docs or data files, add a `decisions.md` entry, add or reprioritize tasks (`task.mjs add --priority 1 --kind mentor ...`), and spawn the planner in REPLAN mode if the active phase plan no longer fits;
   - bug or feel feedback: add a task (`--kind bug`, priority 1 or 2);
   - question: answer it in the reply.
   Then `task.mjs inbox-ack <id> --reply "<one or two lines>" --tasks <ids>`. Finish or cleanly stop the in-flight task before acting on a direction change.
3. **Art pass.** If status says `art pass due: YES`, spawn `art-director` (it only touches `harness/requests/`, so it may run while a builder works).
   **Art review.** If status says `art review due: YES`, spawn `art-reviewer` (one at a time). It checks every new upload, keeps what works, and for real problems rewrites the prompt and puts the card back as a redo (removing unusable files from the game). It never blocks tasks and may run while a builder works. It also checks game fit: does the art work on the 3D model and where the game uses it (shop icon vs the cosmetic the rat wears, portrait vs the character's 3D variant, texture at rat scale in a region). It adds builder tasks when the code should change to match good art. When it returns, commit `harness/requests/` and `public/assets/` only. At every phase gate, also spawn it with `FIT RECHECK` so images whose game feature was not built yet get checked once it exists.
4. **Next.** `task.mjs next` and act on what it prints:
   - a TASK: `task.mjs start <id>`, then spawn the agent named in the task with the brief below and wait for its result.
   - `RESUME <id>`: look at `git status --short`; spawn the builder with "continue this task from the current working tree" plus the task text.
   - `PHASE_NEEDS_PLANNING <P>`: spawn `planner` with `PLAN_PHASE <P>`.
   - `PHASE_GATE <P>`: spawn `verifier` with `GATE <P>` (runs `verify.mjs --all`), then `task.mjs gate <P>`. If it passes: spawn `planner` with `PLAYTEST <P>` (writes the checklist via `task.mjs playtest`), run `task.mjs phase-done <P>`, `git tag phase-<P>`, and `git push --follow-tags` if a remote exists. If it fails: add fix tasks from the printed reasons.
   - **Gate retry (P4-101, Anmol 2026-10-29):** after the fix tasks of a failed gate are done, the gate does not always need a new `verify --all`. `task.mjs gate <P>` keeps the phase's full run safe in `harness/reports/gate/<P>-all.json` and checks which path applies. If the files changed since that full run touch no shared-system path (listed in `harness/verify/shared_paths.json`: main.ts, core, player movement and camera, physics, AI brains, save, loading, audio, HUD core, mission runtime, autopilot, the verify harness), run `node harness/bin/gateretry.mjs <P>` (add `--flaky <names>` for items that failed only by chance; those get a flakecheck of 10 runs). It reruns each failed item, `verify --quick` and every playable mission once (about 30 minutes) and writes a retry report. Then run `task.mjs gate <P>` again: it passes on the retry when every failed item passes, quick is ok and every mission is ok. If the fix touches shared code, the gate says so and lists the files: spawn the verifier with `GATE <P>` for a full `verify --all` as before. `gateretry.mjs <P> --dry` shows the plan and which path applies without running anything.
   - `STUCK <P>`: spawn `planner` with `REPLAN` and the stuck list.
   - `ALL_PHASES_DONE`: spawn `verifier` with `GATE FINAL`, then `task.mjs gate --final`.
5. **Verify by tier.**
   - **Verifier tier:** tasks that change visuals, gameplay, regions or missions. Spawn `verifier` with the task id and its acceptance criteria (it runs `verify.mjs --quick`, plus `--mission` or targeted `--only` runs, never `--all`).
   - **Models and usage (Anmol 2026-10-13):** builders run on Opus; verifier, art-director and content-writer run on Sonnet. Spawn the verifier with `model: "opus"` for phase gates (`GATE <P>`, `GATE FINAL`) and for a task's third attempt. Tell every agent to downscale shots and sheets to about 1600 px (under 2 MB) before reading them. When `task.mjs status` prints a `session log` line (over 15 MB), finish the in-flight task and tell Anmol a fresh session is due.
   - **Self-check tier:** tooling, data, content, docs and pure-logic tasks. Verify it yourself: `npm run typecheck && npm test && node harness/bin/verify.mjs --quick`, and read the summary (and check the acceptance criteria with a command where one applies).
   - On PASS or green: commit (`git add -A && git commit -m "[<id>] <title>"`), then `task.mjs done <id> --summary "<what changed; how verified>"`, and `task.mjs mission <Mxx> playable` when a mission passed. On FAIL: `task.mjs fail <id> --reason "<top problems>"` and go back to step 4 (the same task comes back with the notes; pass the report to the builder). After 3 failures the task is blocked: add a follow-up task with a different approach (smaller scope or another technique) and move on.
   - **Play copy (P4-073):** after marking tasks done and pushing, run `node harness/bin/playcopy.mjs --verified` so the dashboard /play/ serves the newest verified build.
   - `verify.mjs --all` runs only at phase gates (`GATE <P>`, `GATE FINAL`).
   - **Camera and framing tasks (Anmol 2026-10-29):** write acceptance that covers every actor in the scene, the whole duration, and actors that move. The builder runs a 5-run flakecheck itself before reporting. If a camera task fails its second attempt, the third attempt cuts scope to the simplest reliable fix (for example hold other actors still) rather than adding more scoring.
   - **Batching:** when the next 2 or 3 tasks in a phase are small, related, and their deps are done, give them to one builder run. Run `task.mjs start` for each, and mark each done separately with its own summary.
   - **Parallel:** content-writer and art-director (and art-reviewer) tasks run in parallel with the builder, since they never touch src code. Still at most one builder at a time.
   - **Run ahead:** while a builder works and no content-writer or art-director is running, keep the cheap tracks ahead: content-writer drafts dialogue for upcoming missions in this phase and the next that have no `src/data/dialogue/<Mxx>.json` yet, and art-director writes prompts for the next chapter's assets (regions, props, characters) into `harness/requests/` as batches Anmol can make in one sitting. Check their files parse, then commit only those files (`git add <their files>`), never the builder's working tree.
   - **Verify on a snapshot (option 1, Anmol 2026-10-09):** when a builder reports, commit its work at once as `[<id>] <title> (verifying)`, run `node harness/bin/snapshot.mjs` (puts `.worktrees/verify` at that commit), and spawn the verifier with "work in .worktrees/verify: run verify.mjs and shoot.mjs from there and read shots from .worktrees/verify/harness/reports". While it checks, start the next builder in the main checkout, but only if the next task touches different files and systems than the one being verified (for example UI or tooling while a rat task is verified); if they overlap, wait as before. Still one builder at a time. On PASS: `task.mjs done`. On FAIL: `task.mjs fail`; the fix goes on top as the next builder run (a revert commit if the work must come out); never rewrite history. Phase gates and the sweep still check main.
   - **Movement rework block (P2-053 to P2-069 and P2-081, Anmol 2026-10-09):** batch related tasks into one builder run (gait and gallop P2-054 + P2-055; jump feel and landings P2-057 + P2-058; ledges, balance lines and poles P2-060 + P2-061 + P2-062; swing, slides and launchers P2-063 + P2-064; stealth noise with the next ready task), each marked done separately. Verifier tier only when a criterion needs reading screenshots (new poses, looks, camera framing); when every criterion is a number, a probe or a test (move_feel enforced rows, unit tests, scenario asserts), self-check with typecheck, tests, `verify --quick` and the named `--only` scenarios, and read the probe numbers. P2-069 (movement feel audit) gets a full verifier pass over every frame sequence of the block.
   - **Polish items from verifiers:** a verifier report may end with a POLISH list (cosmetic, close-up only; VERIFY.md "Severity rule"). They never fail a task. Collect them into one P7 polish task per area (`task.mjs add --phase P7 ...` or a note on an existing P7 polish task).
   - **Speed rules (Anmol 2026-10-09):** `verify --quick` is the core set (about 30 scenarios) plus the scenarios mapped to the changed files (`harness/verify/quick.json`); the full 118 run only in the sweep and at phase gates. Builders run `--quick` once, at the very end. The verifier runs `freshreport.mjs --tree /Users/apple/code/nezumi-game` in the snapshot and reuses the builder's quick run when the tree hash matches, then does only its own targeted runs, missions and shots. Any new flake (fails, then passes with no code change) is a priority 1 bug task. Builders read `docs/READ_MAP.md` sections for their area, not every doc.
   - **Lane 2 is PAUSED (Anmol 2026-10-10, usage limit): one builder only, in the main checkout, until Anmol asks for two again. Finish and merge what is already in lane 2, then stop using it.**
   - **Lane 2 (Anmol 2026-10-10, paused):** a second builder may run in `.worktrees/lane2` (branch lane2, `node harness/bin/lane.mjs sync`) on tasks noted "Lane 2 task" (UI, menus, data, tooling, mission flow), never touching `src/actors/**`, `src/physics/**` or movement and camera tuning. The lane builder does not run task.mjs or edit harness/state (it returns knowledge and decision lines in its summary; the orchestrator adds them). When it reports: commit inside the worktree as `[<id>] <title> (verifying)`, snapshot that commit with `snapshot.mjs <sha> --name verify2`, and spawn a verifier there. On PASS run `lane.mjs merge` (a normal merge into main; resolve small conflicts in shared files by hand), then `task.mjs done`, then `lane.mjs sync` before the next lane task. At most two builders: one main, one lane 2.
   - **Regression sweep only at chapter ends (Anmol 2026-10-27):** no sweep mid-phase. The full `verify.mjs --all` runs at the phase gate (`GATE <P>`) only, so it never shares the machine with builders during a chapter. To make up for it, when a task changes a shared system (autopilot, movement, camera, AI brains, save, loading, audio, HUD), its verifier also runs every playable mission that uses that system once (`--mission`), plus the related `--only` scenarios. **Who replays missions (Anmol 2026-10-28):** the full mission replay is the verifier's job only. Builders run `--mission` only for the missions their task directly changes, never all of them; never write "run all missions" in a builder brief. Looks-only changes (gait poses, tail, face, effects, HUD art) with no change to speed, jump, collision, camera or mission flow get close-ups plus 2 or 3 related missions from the verifier, not the full replay. Fallback (Anmol 2026-10-27, ONLY if there is a problem): if a phase gate's full run turns up 3 or more regressions in older missions or scenarios that per-task checks missed, add ONE mid-chapter sweep per phase from the next phase on (run it about halfway through the phase's tasks), record it in decisions.md and tell Anmol. Otherwise never run mid-chapter sweeps. The rule below is kept for reference and applies only if Anmol turns mid-phase sweeps back on.
   - **Regression sweep (paused 2026-10-27):** after every 10 tasks marked done (Anmol 2026-10-13, about once a day), run `node harness/bin/sweep.mjs --due` as a background shell command with a timeout of 5400 s. Builders keep working while it runs (Anmol 2026-10-13). It runs `verify.mjs --all` on the latest commit in the worktree `.worktrees/sweep`, never in the main checkout, and writes `harness/reports/sweep/<sha>.json`. On `SWEEP FAIL`, add one priority 1 bug task per distinct failure (`--kind bug`, the scenario or mission and its reason). A failure only in a perf or fps scenario while a builder was running verify gets one re-run of that scenario alone (`--only`, in the worktree) before it becomes a bug, since both share the GPU. A sweep never touches `harness/reports/latest.json` and does not count for phase gates.
6. **End of turn.** A turn may contain several tasks. Whenever you end a turn, the last command you ran must be `node harness/bin/task.mjs gate --final` so the `/goal` evaluator sees where things stand.

Subagents run in the background. After spawning one, do other independent work or end the turn; its result arrives as a new turn. Spawn at most one builder per checkout: one in the main checkout and, for Lane 2 tasks, one in `.worktrees/lane2`.

### Brief template for builder and content-writer

```
TASK <id>
<paste the full output of `task.mjs next` or `task.mjs show <id>`>

Read first: harness/state/knowledge.md (core) plus harness/state/knowledge/<area>.md for the task's area, harness/state/decisions.md (short), then docs/READ_MAP.md for <area>: only those sections, plus: <the specific docs or data entries this task needs, e.g. missions.json M07, regions.json ramen_kitchen>.
Previous verifier report (if any): <paste>
Return your summary in the format from your agent instructions.
```

### When something goes wrong

- Usage limit: Claude Code waits and continues automatically. After any resume, start at step 1.
- Tool or network failure (npm, Playwright download): retry up to 3 times with a short wait; if still failing, note it on the task (`task.mjs note`) and take another task. If the environment is broken for everything, add a priority-1 task "Fix environment: <problem>".
- A verifier keeps failing for the same reason across tasks: add a task to fix the root cause (tooling, test, shared system) before continuing feature work.
- Context getting heavy: you lose nothing by compacting; all state lives in files. After compaction run step 1.
