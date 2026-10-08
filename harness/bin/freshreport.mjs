#!/usr/bin/env node
// Is harness/reports/latest.json a passing --all (default) or --quick run (--mode quick) of exactly the current working tree?
// Prints FRESH (exit 0) or STALE with the reason (exit 1). Verifiers use it to skip re-running the whole suite
// when the builder's final --all already covers the tree they are judging.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { PATHS, ROOT, readJSON } from './lib.mjs';

const want = process.argv.includes('--mode') ? process.argv[process.argv.indexOf('--mode') + 1] : 'all';
// For quick mode, the builder's last quick run is often followed by --mission or --only runs, which overwrite
// latest.json, so take the newest quick (or all) report from the history folder instead.
let rep = readJSON(PATHS.reportLatest, null);
if (want === 'quick' && rep && rep.mode !== 'quick' && rep.mode !== 'all') {
  const hist = path.join(PATHS.reports || path.join(ROOT, 'harness', 'reports'), 'history');
  const files = fs.existsSync(hist) ? fs.readdirSync(hist).filter((f) => /-(quick|all)\.json$/.test(f)).sort() : [];
  rep = files.length ? readJSON(path.join(hist, files[files.length - 1]), null) : null;
}
const stale = (why) => { console.log(`STALE: ${why}`); process.exit(1); };
if (!rep) stale('no report');
if (rep.mode !== want && !(want === 'quick' && rep.mode === 'all')) stale(`latest report is mode "${rep.mode}", not ${want}`);
if (!rep.ok) stale(`latest --${rep.mode} failed: ${rep.failReason || 'see report'}`);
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
console.log(`FRESH: --${rep.mode} OK at ${rep.finishedAt} (commit ${rep.commit || '?'}) covers the current tree (${changed.length} changed files, all older than the run)`);
