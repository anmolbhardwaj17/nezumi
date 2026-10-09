#!/usr/bin/env node
// Flake check (P2-093): runs a list of scenarios N times each and prints how often each one passed.
//   node harness/bin/flakecheck.mjs test_course_run,camera_settings --runs 10 --jobs 2 --load 2
// Options: --runs N (default 10), --jobs N (pages side by side, default 2), --load N (a second verify with N pages runs
// heavy scenarios over and over in another browser while the check runs, so the GPU and CPU are shared; default 0),
// --load-set a,b (scenarios for the load run), --no-build (reuse dist; the default builds once first).
// It never runs typecheck or the unit tests (use npm test), never writes harness/reports/latest.json: the report is
// harness/reports/flakecheck/last.json (the load run is stopped at the end and keeps no report). Exit 1 if any run failed.
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { ROOT, readJSON, parseArgs } from './lib.mjs';

const args = parseArgs(process.argv.slice(2));
if (args.help || args.h || !args._.length) {
  console.log(String((await import('node:fs')).readFileSync(new URL(import.meta.url), 'utf8')).split('\n').slice(1, 8).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
  process.exit(args._.length ? 0 : 1);
}
const list = args._.join(',');
const runs = Math.max(1, Number(args.runs || 10) | 0);
const jobs = Math.max(1, Number(args.jobs || 2) | 0);
const load = Math.max(0, Number(args.load || 0) | 0);
const loadSet = String(args['load-set'] || 'rat_face,human_lab,region_openings,stealth_lab_shots,den_night_rain,ramen_kitchen_route,move_seq_sprint,tight_spaces');
const verify = path.join(ROOT, 'harness', 'bin', 'verify.mjs');
const fcDir = path.join(ROOT, 'harness', 'reports', 'flakecheck');

if (!args['no-build']) {
  console.log('flakecheck: building once');
  const b = spawnSync('npm', ['run', '-s', 'build'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (b.status !== 0) { console.log(`${b.stdout || ''}${b.stderr || ''}`.split('\n').slice(-30).join('\n')); console.log('flakecheck: build failed'); process.exit(1); }
}

// The load run: its own browser, its own report and shots folder, repeated far more often than needed; stopped at the end.
let loader = null;
if (load) {
  console.log(`flakecheck: load run of ${loadSet} on ${load} page(s)`);
  loader = spawn(process.execPath, [verify, '--only', loadSet, '--repeat', '500', '--jobs', String(load), '--no-build', '--no-checks', '--report', path.join(fcDir, 'load.json'), '--shots', path.join(fcDir, 'load_shots')], { cwd: ROOT, stdio: 'ignore', env: { ...process.env, NEZUMI_NO_GALLERY: '1' } });
}

const t0 = Date.now();
const main = spawnSync(process.execPath, [verify, '--only', list, '--repeat', String(runs), '--jobs', String(jobs), '--no-build', '--no-checks'], { cwd: ROOT, stdio: 'inherit', env: { ...process.env, NEZUMI_NO_GALLERY: '1' } });
if (loader) { loader.kill('SIGTERM'); }
const rep = readJSON(path.join(fcDir, 'last.json'), null);
const table = rep?.repeat?.table || {};
let bad = 0;
for (const r of Object.values(table)) if (r.pass < r.runs) bad++;
console.log(`\nFLAKECHECK ${bad || main.status ? 'FAIL' : 'OK'}: ${Object.keys(table).length} scenarios x ${runs} runs, --jobs ${jobs}${load ? `, load ${load} page(s) running ${loadSet}` : ''}, ${Math.round((Date.now() - t0) / 1000)} s`);
process.exit(bad || main.status ? 1 : 0);
