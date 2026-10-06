#!/usr/bin/env bash
# NEZUMI launcher. Run it to start the build, and run it again any time to continue
# (after closing the terminal, a weekly limit, or a restart). All progress lives in files.
#
#   harness/bin/start.sh            start or continue
#   harness/bin/start.sh --check    only check the setup, do not start Claude
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

say() { printf '\033[1;33m%s\033[0m\n' "$*"; }
need() { command -v "$1" >/dev/null 2>&1 || { echo "Missing: $1. $2"; exit 1; }; }

need node "Install Node 20 or newer (for example: brew install node)."
need npm "It comes with Node."
need git "Install it with: xcode-select --install"
need claude "Install Claude Code: https://code.claude.com/docs/en/quickstart"
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge 20 ] || { echo "Node 20 or newer is needed (you have $(node -v))."; exit 1; }

if [ ! -d .git ]; then
  say "Creating the git repository"
  git init -q
  git add -A
  git commit -qm "NEZUMI harness kit" 2>/dev/null || git -c user.name="NEZUMI" -c user.email="nezumi@localhost" commit -qm "NEZUMI harness kit"
fi

if [ ! -d node_modules/playwright ] || [ ! -d node_modules/sharp ]; then
  say "Installing tools (playwright, sharp)"
  npm install --no-audit --no-fund
fi
say "Making sure the test browser is installed"
npx playwright install chromium >/dev/null 2>&1 || echo "Could not install the Playwright browser now. Claude will retry."

chmod +x harness/bin/*.mjs .claude/hooks/*.mjs 2>/dev/null || true

if ! curl -s -o /dev/null --max-time 2 http://localhost:4477/api/ping; then
  say "Starting the dashboard on http://localhost:4477"
  nohup node harness/bin/dashboard.mjs > harness/reports/dashboard.log 2>&1 &
  sleep 1
fi

if [ "${1:-}" = "--check" ]; then
  node harness/bin/task.mjs status
  say "Setup looks good. Run harness/bin/start.sh to begin."
  exit 0
fi

(command -v open >/dev/null && open http://localhost:4477) >/dev/null 2>&1 || true

# Keep the Mac awake while Claude works (until this script exits). Keep the lid open or use power + external display.
if command -v caffeinate >/dev/null; then caffeinate -dimsu -w $$ & fi

GOAL="$(node -e 'const s=require("fs").readFileSync("harness/GOAL.md","utf8");const m=s.split("<!-- goal:start -->")[1].split("<!-- goal:end -->")[0];process.stdout.write(m.trim().replace(/\s+/g," "))')"
printf '/goal %s' "$GOAL" | pbcopy 2>/dev/null || true

say "Starting Claude Code in auto mode with the NEZUMI goal."
echo "If you do not see '/goal active' at the bottom within a minute, press Cmd+V and Enter (the /goal line is on your clipboard)."
echo "Talk to Claude any time by typing here, or use the Messages tab on the dashboard."
claude --permission-mode auto --name nezumi "/goal $GOAL"
