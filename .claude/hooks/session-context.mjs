#!/usr/bin/env node
// SessionStart hook (startup | resume | clear | compact).
// Prints plain text, which Claude Code adds to the main session's context.
// Written as factual project state, not as instructions.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

let input = {};
try { input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch { /* no stdin */ }
const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
const run = (args) => {
  try { return execFileSync('node', [path.join(root, 'harness/bin/task.mjs'), ...args], { cwd: root, encoding: 'utf8', timeout: 15000 }).trim(); }
  catch (e) { return `(task.mjs ${args.join(' ')} failed: ${String(e.message).split('\n')[0]})`; }
};
let tail = '';
try { tail = fs.readFileSync(path.join(root, 'harness/state/journal.md'), 'utf8').trim().split('\n').filter((l) => l.startsWith('- ')).slice(-8).join('\n'); } catch { /* none */ }

const out = [
  `NEZUMI project state at session ${input.source || 'start'} (from harness/bin/task.mjs status):`,
  run(['status']),
  '',
  'Recent journal lines:',
  tail || '(empty)',
  '',
  'The orchestrator loop for this project is defined in CLAUDE.md under "The loop". Project state lives in harness/state/, so nothing is lost when context is compacted.',
].join('\n');
process.stdout.write(out + '\n');
