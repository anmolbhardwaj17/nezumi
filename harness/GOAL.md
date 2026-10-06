# The /goal condition

`harness/bin/start.sh` sends the text between the markers to Claude Code as `/goal <text>`. Keep it under 4,000 characters. If you change it, restart with `start.sh`.

<!-- goal:start -->
NEZUMI is complete only when the last command of this turn was `node harness/bin/task.mjs gate --final` and it printed exactly `ALL GATES PASSED`. Until then keep working through the loop in CLAUDE.md: record and handle Anmol's mentor messages first, then take `node harness/bin/task.mjs next`, delegate each task to the right subagent, have the verifier check it, commit, and record the result with task.mjs. Never wait for Anmol, never ask him to approve a step, and never stop because art, audio or voice files are missing (placeholders are the rule). If a task is blocked after 3 attempts, add a follow-up task with a different approach and continue. Claims of completion do not count; only that printed line does.
<!-- goal:end -->
