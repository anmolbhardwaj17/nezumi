#!/usr/bin/env node
// Is harness/reports/latest.json a full, passing --all run of exactly the current working tree?
// Prints FRESH (exit 0) or STALE with the reason (exit 1). Verifiers use it to skip re-running the whole suite
// when the builder's final --all already covers the tree they are judging.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { PATHS, ROOT, readJSON } from './lib.mjs';

const rep = readJSON(PATHS.reportLatest, null);
const stale = (why) => { console.log(`STALE: ${why}`); process.exit(1); };
if (!rep) stale('no report');
if (rep.mode !== 'all') stale(`latest report is mode "${rep.mode}", not all`);
if (!rep.ok) stale(`latest --all failed: ${rep.failReason || 'see report'}`);
const finished = Date.parse(rep.finishedAt || 0);
const started = Date.parse(rep.startedAt || 0);
// Every changed or new file that can affect the game or the checks must be older than the start of the run.
const changed = execSync('git status --porcelain --untracked-files=all', { cwd: ROOT, encoding: 'utf8' })
  .split('\n').filter(Boolean).map((l) => l.slice(3).replace(/^"|"$/g, ''))
  .filter((f) => !/^harness\/(reports|state)\//.test(f) && !f.startsWith('assets_inbox/'));
let newest = 0, newestFile = '';
for (const f of changed) { try { const m = fs.statSync(path.join(ROOT, f)).mtimeMs; if (m > newest) { newest = m; newestFile = f; } } catch { /* deleted */ } }
const head = Date.parse(execSync('git log -1 --format=%cI', { cwd: ROOT, encoding: 'utf8' }).trim());
if (newest > started) stale(`${newestFile} changed after the run started`);
if (head > started) stale('a commit landed after the run started');
console.log(`FRESH: --all OK at ${rep.finishedAt} covers the current tree (${changed.length} changed files, all older than the run)`);
