# NEZUMI

A browser 3D stealth game about a yakuza courier rat in a rain-soaked Japanese port city, built by Claude Code on its own. You mentor; Claude plans, builds, verifies in a real browser, commits, and keeps going.

## Start (one time)

1. Unzip this folder somewhere permanent, for example `~/code/nezumi`.
2. In Terminal: `cd ~/code/nezumi && harness/bin/start.sh`
3. The first time, Claude Code asks you to trust the folder. Say yes. That is the last thing it needs from you.

`start.sh` sets up git and the tools, opens the dashboard at http://localhost:4477, keeps your Mac awake, and starts Claude Code in auto mode with the NEZUMI `/goal`. Leave the terminal open and the laptop plugged in with the lid open.

## Continue after anything

Usage limit (5-hour window): nothing to do. Claude waits and continues by itself.
Weekly limit: when it shows the limit menu, pick "Wait here, then continue automatically", or close it and run `harness/bin/start.sh` again after the reset.
Closed the terminal, restarted the Mac, or the session ended: run `harness/bin/start.sh` again. All state is in files, so a fresh session picks up exactly where the last one stopped.

## Mentor

Type into the Claude Code terminal at any time. Claude picks your message up after its current step, records it, decides what it changes (new task, priority, design change, or an answer) and replies.
Or use the Messages tab on the dashboard. Same effect, and the reply shows up there.

## What only you can do

The dashboard's Needs you tab lists everything, ordered by what helps most right now:
- **Images**: copy a prompt into ChatGPT, download the PNG, press Upload on that card. Claude resizes it, makes textures tile, builds normal maps and uses it on the next build.
- **Voices**: create each character's voice once in ElevenLabs from the voice design text, then generate the lines as Claude writes each chapter and upload them.
- **Sound effects and music**: same flow with ElevenLabs.
- **Playtests**: when a phase finishes, a checklist appears. Play the build (Play latest build button) and send your notes.

None of this blocks Claude. Until a file arrives the game uses placeholders.

## Where things are

| | |
|---|---|
| Rules Claude follows | `CLAUDE.md`, `.claude/agents/`, `.claude/hooks/` |
| Game design, story, look, tech, testing | `harness/design/` |
| The 50 missions, the world, items | `harness/data/` |
| Backlog, journal, decisions | `harness/state/` (`npm run status` for a summary) |
| Your requests (prompts) | `harness/requests/` |
| Screenshots and test reports | `harness/reports/` |
| The game itself | `src/` (built into `dist/`) |

## Safety

Claude runs in auto mode: a safety classifier reviews risky actions, and a project hook blocks sudo, global installs, force pushes, `git reset --hard`, deleting outside the project and writing outside the project. Work is committed after every verified task and tagged at every phase, so anything can be rolled back with git.

## Deploying

At the end (phase P7) Claude prepares a Cloudflare Pages deploy script. You run `npx wrangler login` once, then the script.
