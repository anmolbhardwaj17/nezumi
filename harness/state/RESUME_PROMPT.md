# Resume after a stop (updated 2026-11-06)

1. Dashboard: `cd ~/code/nezumi-game && node harness/bin/dashboard.mjs` (http://localhost:4477)
2. Claude Code: `cd ~/code/nezumi-game && claude`
3. Paste:

/goal NEZUMI is complete only when the last command of this turn was `node harness/bin/task.mjs gate --final` and it printed exactly `ALL GATES PASSED`. Until then keep working through the loop in CLAUDE.md: record and handle Anmol's mentor messages first, then take `node harness/bin/task.mjs next`, delegate each task to the right subagent, have the verifier check it, commit, and record the result with task.mjs. Never wait for Anmol, never ask him to approve a step, and never stop because art, audio or voice files are missing (placeholders are the rule). If a task is blocked after 3 attempts, add a follow-up task with a different approach and continue. Claims of completion do not count; only that printed line does. Start with `node harness/bin/task.mjs status` and `git status --short`. If it says RESUME <id>, read `task.mjs show <id>` and `git status --short`, then spawn a fresh builder to continue that task from the current working tree, or commit and verify if the work is already finished. Then keep going in task.mjs order through Chapter 5 (P6), then P7. One builder at a time, lane 2 stays paused.
