#!/usr/bin/env node
// NEZUMI verification. Builds the game, runs it in Chromium, takes screenshots, plays missions with the autopilot.
//   node harness/bin/verify.mjs --quick            typecheck + tests + build + boot + scenarios (default)
//   node harness/bin/verify.mjs --mission M07      build + boot + that mission (comma list allowed, or TEST)
//   node harness/bin/verify.mjs --all              everything: checks, scenarios incl. perf, every mission with a solution script
//   node harness/bin/verify.mjs --only a,b*        typecheck + tests + build + boot + only the named scenarios (prefix* allowed); for iterating on one feature
//   --quick --dry [--changed a,b] prints the quick set and why each mapped scenario is in it, runs nothing (--changed pretends those files changed)
//   --all --dry (or --only a,b --dry) prints the run order (perf scenarios first and alone, the pool, the art bench, missions)
// Options: --no-build (reuse dist), --headed, --timescale 4, --jobs N (pages that run scenarios side by side, default 4; see VERIFY.md "Speed")
//   --repeat N (with --only: run each scenario N times and print pass counts; harness/bin/flakecheck.mjs drives it), --no-checks (skip typecheck and tests)
//   --query "move=balanced" (extra page URL params for the mission pages, e.g. another movement preset; P2-106;
//     pilotbudget=<ms> and pilotstallms=<ms> force a small autopilot budget and stall gap, P5-044)
//   --base-url http://localhost:4477/play/ (P5-036: run against a game another server serves, like the dashboard's /play/
//   copy, instead of dist/; no build, typecheck or tests; use with --only and --report <file> so latest.json stays the local run)
// Writes harness/reports/latest.json (+ history/) and screenshots in harness/reports/shots/. Exit code 1 if not ok.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { PATHS, ROOT, R, readJSON, writeJSON, nowISO, parseArgs, git, manifest, treeHash, TREE_RULE, powerInfo } from './lib.mjs';
import { checkShots, shotsFromReport, judge, why, kind } from './lightcheck.mjs';
import { execSync } from 'node:child_process';
import { npmRun, startServer, launch, openPage, waitReady, debugCall, budgetedCall, runStep } from './browser.mjs';
import { pickQuick, describePick, changedScenarioNames, useCommitFiles } from './quickset.mjs';
import { FRAME_MS_FAIL, FRAME_MS_WARN, LOAD_PER_CORE_MAX, frameTimeGate, loadText, perfSummary, perfTable, runOrder } from './perfgate.mjs';
import { gpuCostText, measureGpuCost } from './gpucost.mjs';
import { checkVerifyArgs, scenarioNames, missionIds, VERIFY_BOOLEANS } from './cliguard.mjs';
import { baseLimit, enter, runWithWatchdog, within } from './scenariowatch.mjs';
import { armJsStack, hangDiag, procsLine } from './hangdiag.mjs';

// --help or -h prints the usage above and exits without running anything (verifiers started real runs by asking for help).
if (process.argv.includes('--help') || process.argv.includes('-h')) {
  const head = (await import('node:fs')).readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 12).map((l) => l.replace(/^\/\/ ?/, '')).join('\n');
  console.log(head);
  process.exit(0);
}
const args = parseArgs(process.argv.slice(2), { booleans: VERIFY_BOOLEANS });
// P5-089: an unknown flag, a bare word (`--mission M01 M20`), a mission with no solution script or an --only name that
// matches no scenario stops here with close matches, exit 2, before any build (a check must never silently not run).
{
  const chk = checkVerifyArgs(args, { scenarios: scenarioNames(ROOT), missions: missionIds(ROOT) });
  if (chk.exit !== null) { console.log(chk.text); process.exit(chk.exit); }
}
const mode = args.all ? 'all' : args.mission ? 'mission' : args.only ? 'only' : 'quick';
// --only: scenario names, a trailing * matches a prefix (for example "test_street*,mission_test").
const onlyPats = args.only ? String(args.only).split(',').map((x) => x.trim()).filter(Boolean) : null;
const picked = (name) => !onlyPats || onlyPats.some((p) => p.endsWith('*') ? name.startsWith(p.slice(0, -1)) : name === p);
const timeScale = Number(args.timescale || 4);
// --repeat N (P2-093 flake check): every picked scenario runs N times in the pool; the report goes to harness/reports/flakecheck/
// (never latest.json, history or timings), shots to harness/reports/flakecheck/shots, and the run ends with a pass count table.
const REPEAT = Math.max(0, Number(args.repeat || 0) | 0);
const REPORT_OUT = args.report ? path.resolve(String(args.report)) : REPEAT ? path.join(ROOT, 'harness', 'reports', 'flakecheck', 'last.json') : PATHS.reportLatest;
const report = { mode, ok: false, startedAt: nowISO(), finishedAt: null, commit: git('rev-parse --short HEAD') || null, gl: null, checks: {}, boot: null, consoleErrors: [], warnings: [], failedRequests: [], scenarios: {}, missions: {}, failReason: null };
// The tree hash at the start lets a verifier on the snapshot of this exact tree reuse this run (freshreport.mjs --tree).
if (mode === 'quick' || mode === 'all') { report.tree = treeHash(); report.treeRule = TREE_RULE; }
const fail = (why) => { if (!report.failReason) report.failReason = why; };
const shotsDir = args.shots ? path.resolve(String(args.shots)) : REPEAT ? path.join(ROOT, 'harness', 'reports', 'flakecheck', 'shots') : PATHS.shots;

/** A scenario --quick may pick: any not allOnly, and an allOnly one marked `quickMapped` (P4-045: look_proof is allOnly, so
 * it never runs in the core or in --quick --full, but a changed render or region look file still pulls it in through
 * quick.json, so a black block in a look proof shot is caught before the gate). */
function quickCandidate(s) { return !s.allOnly || s.quickMapped === true; }

/** --quick: the core set plus at most 12 scenarios mapped to the changed files (harness/verify/quick.json, harness/bin/quickset.mjs);
 * --quick --full runs them all. --changed a,b replaces the git file list (for --dry and for timing a pretend change; such a
 * run is marked `quickSet.simulated` and freshreport.mjs never reuses it). */
function quickPick(all, list) {
  const q = readJSON(path.join(ROOT, 'harness', 'verify', 'quick.json'), { core: [], areas: [] });
  let changed = [];
  let changedScenarios = [];
  const simulated = typeof args.changed === 'string';
  if (simulated) changed = args.changed.split(',').map((x) => x.trim()).filter(Boolean);
  else {
    try { changed = execSync('git status --porcelain --untracked-files=all', { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean).map((l) => l.slice(3).replace(/^"|"$/g, '').split(' -> ').pop()); } catch { /* not a git tree */ }
  }
  // P5-042: nothing mappable changed (a verifier's snapshot of the builder's commit is a clean tree): map the last commit's
  // files, so the task's own scenarios run in the verifier's quick too (m02_markers and the hide scenarios were missed so).
  let base = 'HEAD';
  if (!simulated && useCommitFiles(changed)) {
    try {
      const files = execSync('git show --name-only --pretty=format: HEAD', { cwd: ROOT, encoding: 'utf8' }).split('\n').map((x) => x.trim()).filter(Boolean);
      if (files.some((f) => f.length > 0)) {
        console.log(`quick: no mappable change in the tree; mapping the last commit's ${files.length} files (${git('log -1 "--pretty=%h %s"').slice(0, 90)})`);
        changed = files;
        base = 'HEAD~1';
      }
    } catch { /* no git or no parent */ }
  }
  if (changed.includes('harness/verify/scenarios.json')) {
    try {
      const head = JSON.parse(execSync(`git show ${base}:harness/verify/scenarios.json`, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] })).scenarios || [];
      changedScenarios = changedScenarioNames(head, all);
    } catch { /* new file or no git */ }
  }
  const jobs = Math.max(1, Number(args.jobs || process.env.NEZUMI_JOBS || 4) | 0);
  const r = pickQuick({ quick: q, all, list, changed, changedScenarios, timings: readJSON(path.join(PATHS.reports || path.dirname(PATHS.reportLatest), 'timings.json'), {}), jobs });
  report.quickSet = { core: r.core.length, changedFiles: changed.length, mappedFiles: r.mappedFiles, picked: r.picked.length, of: list.length, cap: r.cap, extras: r.extras, capped: r.capped, estSec: r.estSec, ...(simulated ? { simulated: true, changed } : {}) };
  for (const l of describePick(r, { of: list.length, changedCount: changed.length, jobs })) console.log(l);
  return r.picked;
}
if (args.dry && mode === 'quick') {
  const all = readJSON(path.join(ROOT, 'harness', 'verify', 'scenarios.json'), { scenarios: [] }).scenarios || [];
  console.log(quickPick(all, all.filter(quickCandidate)).map((s) => s.name).join(' '));
  process.exit(0);
}

function missionList() {
  if (mode === 'mission') return String(args.mission).split(',').map((s) => s.trim()).filter(Boolean);
  if (mode !== 'all') return [];
  const dir = R('src', 'missions', 'solutions');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).map((f) => (f.match(/^(TEST|M\d{2})\.solution\.ts$/) || [])[1]).filter(Boolean).sort();
}

/** The first mission of the story (missions.json chapter 1's first): New Game plays the intro before it. */
function firstStoryMission() {
  return readJSON(PATHS.missions, { chapters: [] }).chapters?.[0]?.missions?.[0] ?? null;
}

function missionTimeout(id) {
  const m = readJSON(PATHS.missions, { missions: [] }).missions.find((x) => x.id === id);
  const maxMin = m?.length_min?.[1] || 6;
  return Math.round((maxMin * 60000 * 2) / timeScale) + 60000;
}

// `verify=1` hides the debug input box (VERIFY.md rubric 12); a scenario with `showInput: true` gets `input=1` and shows it.
// `lockstep: true` (P2-093) gives `lockstep=1`: every render frame runs a fixed slice of sim, so a loaded page runs slower
// instead of catching up in bursts of steps (debug.lockstep in src/debug/api.ts).
// `query` (P2-101): extra URL params for the page, for example "move=balanced" (a movement preset from the first frame).
async function freshPage(browser, base, quality, dpr = 1, { showInput = false, lockstep = false, query = '', touch = false } = {}) {
  const extra = query ? `&${String(query).replace(/^[?&]+/, '')}` : '';
  const { page, log } = await openPage(browser, `${base}index.html?debug=1&verify=1${quality ? `&quality=${encodeURIComponent(quality)}` : ''}${showInput ? '&input=1' : ''}${lockstep ? '&lockstep=1' : ''}${extra}`, { dpr, touch });
  const ready = await waitReady(page);
  return { page, log, ready };
}

function absorb(log) {
  report.consoleErrors.push(...log.errors);
  report.warnings.push(...log.warnings.slice(0, 20));
  report.failedRequests.push(...log.failedRequests.slice(0, 20));
}

// Art bench (P1-018): every delivered image id (the ones `assets.mjs stats` counts as ready) must have every shot the
// bench planned for it: the exact file art_<id>_<view>.png per view, never a name prefix (art_backdrop_city_dawn_ would also
// match art_backdrop_city_dawn_sky_...). The script reports its planned shot names per id in `byId`. Skipped when the scenario
// was filtered out.
function artBenchCheck(res, ms) {
  const reqs = readJSON(PATHS.reqAssets, { requests: [] }).requests || [];
  const man = manifest().images || {};
  const ready = reqs.filter((r) => man[r.id]).map((r) => r.id);
  const files = new Set((res.shots || []).map((f) => path.basename(f)));
  const byId = res.script?.byId || {};
  const fileOf = (shot) => `${String(shot).replace(/[^a-zA-Z0-9_.-]/g, '_')}.png`;
  const missing = [];
  for (const id of ready) {
    const planned = byId[id] || [];
    const lost = planned.filter((s) => !files.has(fileOf(s)));
    if (!planned.length) missing.push(`${id} (no view planned)`);
    else if (lost.length) missing.push(`${id} (${lost.length} of ${planned.length} views, first ${lost[0]})`);
  }
  report.artBench = { ready: ready.length, ids: ready.length - missing.length, shots: files.size, missing, ms };
  console.log(`  art bench: ${files.size} shots for ${ready.length - missing.length} of ${ready.length} ready ids in ${Math.round(ms / 1000)} s${missing.length ? ` (missing: ${missing.slice(0, 5).join(', ')})` : ''}`);
  if (missing.length) { res.ok = false; res.errors.push(`art bench is missing shots for ${missing.length} ready id(s), first: ${missing[0]}`); }
}

// TECH.md: textures resident < 256 MB (medium preset) and < 384 MB (high), judged at devicePixelRatio 2 (scenarios with
// `dpr: 2` and `budgetMB`): over budget there is a FAILURE. Other perf scenarios (DPR 1) only warn above 256 MB.
const TEXTURE_BUDGET_MB = 256;

// TECH.md "Performance budgets" (P2-118): the p95 frame time in ms (the larger of CPU and GPU, perfgate.mjs) warns over
// 16.6 ms and FAILS over 22 ms (the old 45 fps floor), judged only on a real GPU, not software GL. fps is a secondary column
// (the display caps it at 60, so it says nothing about headroom). Also the per preset draw call and triangle budgets.
// High is a FAILURE (its planar puddle pass draws the scene twice, so it gets a looser budget than medium); medium only
// warns here because the medium budget is judged by eye on the scene tasks.
// Negative control: NEZUMI_SLOW_FRAME_MS=25 loads every perf scenario with `slowframe=25` (a 25 ms busy loop inside each
// frame's update), so the gate must fail and say the control was on.
const SLOW_FRAME_MS = Math.max(0, Number(process.env.NEZUMI_SLOW_FRAME_MS) || 0);
// Negative controls for scenario checks (P2-139): NEZUMI_QUERY='retryfade=900' adds those URL params to every scenario page
// (a 900 ms caught flow fade, so m02_caught_flow and caught_flow_reasons must fail). Printed at the start when set.
// P2B-011: NEZUMI_MUTE=1 adds `mute=1` (the master bus gain is 0), so audio_probe's meter checks must fail.
const EXTRA_QUERY = [String(process.env.NEZUMI_QUERY || '').replace(/^[?&]+/, ''), process.env.NEZUMI_MUTE === '1' ? 'mute=1' : ''].filter(Boolean).join('&');
if (EXTRA_QUERY) console.log(`verify: negative control on (NEZUMI_QUERY / NEZUMI_MUTE): every scenario page gets ?${EXTRA_QUERY}`);
// P7-340 negative control: NEZUMI_HANG=<scenario>[@<step index, default 0>] freezes that scenario's page at that step (its
// main thread spins), so nothing on it answers again. The scenario must fail on the wall clock watchdog and the run go on.
const HANG_AT = (() => {
  const m = /^([^@\s]+)(?:@(\d+))?$/.exec(String(process.env.NEZUMI_HANG || '').trim());
  return m ? { name: m[1], step: Number(m[2] || 0) } : null;
})();
const JS_STACK = process.env.NEZUMI_JSSTACK === '1';
if (HANG_AT) console.log(`verify: negative control on (NEZUMI_HANG): ${HANG_AT.name} freezes at step ${HANG_AT.step + 1}`);
// NEZUMI_PERF_STRICT=1: the GPU timer p95 over 22 ms fails on its own (default: only when frames really drop, see perfgate.mjs).
const PERF_STRICT = process.env.NEZUMI_PERF_STRICT === '1';
// P2B-102: after the raw window every perf block gets the stable GPU cost (`perf.gpuCost`, harness/bin/gpucost.mjs: the
// frame drawn back to back between two GPU syncs, so the GPU is at full clock; the slope of the median times at 8 and 40
// draws), which the gate judges in place of the raw GPU p95. NEZUMI_GPU_COST=0 skips it (the gate then uses the raw p95).
const GPU_COST = process.env.NEZUMI_GPU_COST !== '0';
/** One perf window with the machine load around it: the larger 1 minute load average of before and after, and the cores. */
async function measurePerf(ctx) {
  const before = os.loadavg()[0];
  const r = await runStep(ctx, { perf: 5000 });
  if (r.ok && ctx.perf) {
    const raw = ctx.perf;
    if (GPU_COST && raw.gpuMs && !report.gl.software) raw.gpuCost = await measureGpuCost((name, args) => debugCall(ctx.page, name, args, 40000));
    ctx.perf = raw;
    const after = os.loadavg()[0];
    ctx.perf.load = { avg1: Math.round(Math.max(before, after) * 100) / 100, cores: os.cpus().length, before: Math.round(before * 100) / 100, after: Math.round(after * 100) / 100 };
    ctx.perf.strict = PERF_STRICT;
  }
  return r;
}
const PRESET_BUDGET = {
  high: { drawCalls: 500, triangles: 1_000_000, fail: true },
  medium: { drawCalls: 250, triangles: 600_000, fail: false },
};


// Parallel scenarios (P2-044). Scenarios that do not measure fps or memory run in a small pool of pages of the same browser
// (each page is its own context, so localStorage and the game state are isolated). A scenario runs ALONE when it measures
// perf (fps and memory budgets): those run FIRST, right after boot, on a GPU no other page has used yet (P2-182, `runOrder`
// in perfgate.mjs); the art bench (317 shots, one long page) runs alone after the pool. --jobs N or NEZUMI_JOBS sets the
// pool size (default 4, 1 = fully serial).
const JOBS = Math.max(1, Number(args.jobs || process.env.NEZUMI_JOBS || 4) | 0);
const REPORTS_DIR = PATHS.reports || path.dirname(PATHS.reportLatest);
const TIMINGS_FILE = path.join(REPORTS_DIR, 'timings.json');

// --only measures every picked perf scenario (P2-118: frame time checks need it), --quick never does.
function measuresPerf(sc) { return !!(sc.perf && (mode === 'all' || mode === 'only')); }
// P7-346: `solo: true` (the hitch traces judge real time frame times) runs alone after the pool, like the art bench.
function runsAlone(sc) { return measuresPerf(sc) || sc.name === 'art_bench' || sc.solo === true; }
const orderOf = (list) => runOrder(list, { measures: measuresPerf, solo: runsAlone });

/** The scenarios this mode picks, in scenarios.json order (before the run order is applied). */
function pickScenarios() {
  const file = path.join(ROOT, 'harness', 'verify', 'scenarios.json');
  const all = (readJSON(file, { scenarios: [] }).scenarios || []);
  const mapped = mode === 'quick' && !args.full;
  let list = all.filter((s) => (mode === 'all' || mode === 'only' || (mapped ? quickCandidate(s) : !s.allOnly)) && picked(s.name));
  if (mapped) list = quickPick(all, list);
  return list;
}

// --all --dry / --only ... --dry (P2-182): the run order without running anything.
if (args.dry && (mode === 'all' || mode === 'only')) {
  const o = orderOf(pickScenarios());
  console.log(`verify ${mode} --dry: run order`);
  console.log(`  1. perf, alone and first, on an idle GPU (${o.perf.length}): ${o.perf.map((s) => s.name).join(' ') || '-'}`);
  console.log(`  2. pool, ${JOBS} page(s) side by side (${o.pool.length}): ${o.pool.map((s) => s.name).join(' ') || '-'}`);
  console.log(`  3. alone after the pool (${o.after.length}): ${o.after.map((s) => s.name).join(' ') || '-'}`);
  const ms = missionList();
  if (ms.length) console.log(`  4. missions, one at a time (${ms.length}): ${ms.join(' ')}`);
  process.exit(0);
}

async function runScenario(browser, base, sc, solo, watch = null) {
  const scT0 = Date.now();
  // A scenario may serve a scratch overlay first (a rigged model ingested in a scratch copy, see modelfixture.mjs): `prepare` builds it.
  if (sc.prepare) {
    enter(watch, 'prepare');
    const pr = spawnSync(sc.prepare, { shell: true, cwd: ROOT, encoding: 'utf8', timeout: 240000 });
    if (pr.status !== 0) fail(`scenario ${sc.name}: prepare failed: ${(pr.stdout || '') + (pr.stderr || '')}`.slice(0, 600));
  }
  // A scenario with an overlay gets a static server of its own, so it can run next to the others.
  const ovServer = sc.overlay ? await startServer({ overlay: path.join(ROOT, sc.overlay) }) : null;
  if (watch) watch.ovServer = ovServer;
  enter(watch, 'open');
  const { page, log, ready } = await freshPage(browser, ovServer ? ovServer.url : base, sc.quality, sc.dpr || 1, { showInput: sc.showInput === true, lockstep: sc.lockstep === true, touch: sc.touch === true, query: [typeof sc.query === 'string' ? sc.query : '', SLOW_FRAME_MS && measuresPerf(sc) ? `slowframe=${SLOW_FRAME_MS}` : '', EXTRA_QUERY].filter(Boolean).join('&') });
  // P2B-105: a repeat run keeps its shots in its own folder (r<k>), so every run's shots can be measured, not only the last.
  if (watch) { watch.page = page; watch.log = log; }
  // P7-340: NEZUMI_JSSTACK=1 arms the page's debugger, so a hang can be paused for its JS stack (hangdiag.mjs).
  const armed = JS_STACK && ready.ok ? await armJsStack(page) : null;
  if (watch) watch.armed = armed;
  const ctx = { page, shotsDir: sc.baseName ? path.join(shotsDir, `r${sc.name.split('#').pop()}`) : shotsDir, shots: [], perf: null };
  const res = { ok: true, shots: ctx.shots, errors: [] };
  const extra = []; // lines printed once the scenario is done
  if (!ready.ok) { res.ok = false; res.errors.push(ready.reason); }
  else {
    for (const [index, step] of (sc.steps || []).entries()) {
      enter(watch, { step, index });
      // P7-340: a forced hang (negative control NEZUMI_HANG=<scenario>): the page's main thread spins at this step, so no
      // evaluate is ever answered again, as when harbor_route_d's renderer froze. The wall clock watchdog must end it.
      if (HANG_AT && HANG_AT.name === sc.name && HANG_AT.step === index) page.evaluate(() => { for (;;) { /* the frozen renderer */ } }).catch(() => {});
      const r = await runStep(ctx, step);
      if (!r.ok) {
        res.ok = false; res.errors.push(r.error);
        // P7-340: a page that stopped answering: what its processes were doing (hangdiag.mjs), before anything closes it.
        if (/never answered|did not answer|does not answer/.test(String(r.error))) {
          res.hang = await hangDiag(browser, REPORTS_DIR, sc.name, page, armed);
          extra.push(`  ${sc.name}: the page stopped answering; processes: ${procsLine(res.hang)}${res.hang.samples?.length ? ` (stack samples in ${path.relative(ROOT, res.hang.dir)})` : ''}`);
        }
        break;
      }
    }
    enter(watch, 'checks');
    // Rubric 12 (P2-045): the debug input box is in a scenario's shots only when the scenario asks for it (showInput: true).
    // P7-340: bounded, a page that stopped answering (a script that timed out on it) must not hang the run here.
    const inputBox = await within(10000, () => page.evaluate(() => !!document.getElementById('debug-input-overlay')), null);
    if (inputBox === true && sc.showInput !== true) { res.ok = false; res.errors.push('debug input box is on screen but the scenario did not ask for it (showInput)'); }
    if (inputBox === false && sc.showInput === true) { res.ok = false; res.errors.push('showInput is set but the debug input box is missing'); }
    if (ctx.scriptResult) res.script = { ok: ctx.scriptResult.ok, reason: ctx.scriptResult.reason || null, checkpoints: ctx.scriptResult.checkpoints || null, log: ctx.scriptResult.log || null, byId: ctx.scriptResult.byId || null };
    // Measuring scripts (move_feel) report numbers: `metrics` (id -> measured value, range, ok), `pending` (rows not measurable yet).
    if (ctx.scriptResult && ctx.scriptResult.metrics) { res.metrics = ctx.scriptResult.metrics; res.pending = ctx.scriptResult.pending || []; }
    // A script's `summary` is kept with or without metrics (P2B-002: look_proof returns the camera of every shot).
    if (ctx.scriptResult && ctx.scriptResult.summary) res.summary = ctx.scriptResult.summary;
    if (measuresPerf(sc)) {
      enter(watch, 'perf');
      const power = powerInfo();
      const r = await measurePerf(ctx);
      if (r.ok) {
        res.perf = ctx.perf;
        // A frame time fail is measured once more before it counts (a stray background job can spike one 5 s window).
        if (!report.gl.software && frameTimeGate(res.perf).level === 'fail') {
          const first = frameTimeGate(res.perf).p95;
          const again = await measurePerf(ctx);
          if (again.ok) { res.perf = ctx.perf; res.perf.firstP95Ms = first; }
        }
        res.perf.power = power;
      } else res.errors.push(`perf: ${r.error}`);
    }
  }
  if (ctx.problems && ctx.problems.length) { res.ok = false; res.errors.push(...ctx.problems.slice(0, 3)); }
  if (log.errors.length) { res.ok = false; res.errors.push(`${log.errors.length} console error(s)`); }
  enter(watch, 'light');
  if (REPEAT && ctx.shots.length) await repeatLight(sc, res);
  if (sc.name === 'art_bench' && ready.ok && res.ok) artBenchCheck(res, Date.now() - scT0);
  // The budget is GPU memory: textures plus renderbuffers (depth and multisample buffers count too).
  const gpuMB = res.perf ? Math.round(((res.perf.textureMB || 0) + (res.perf.renderbufferMB || 0)) * 10) / 10 : 0;
  if (res.perf) res.perf.gpuMB = gpuMB;
  if (res.perf && sc.budgetMB && gpuMB > sc.budgetMB) {
    const msg = `GPU memory ${gpuMB} MB (textures ${res.perf.textureMB} + renderbuffers ${res.perf.renderbufferMB || 0}) in ${sc.name} is over the ${sc.budgetMB} MB budget at devicePixelRatio ${sc.dpr || 1} (top: ${(res.perf.textureTop || []).join(', ')})`;
    res.ok = false;
    res.errors.push(msg);
  }
  if (res.perf) {
    const pw = res.perf.power;
    res.perf.judged = !report.gl.software;
    const gate = frameTimeGate(res.perf);
    res.perf.frameGate = gate.level;
    res.perf.frameP95Ms = gate.p95;
    res.perf.frameBound = gate.bound;
    res.perf.frameReason = gate.reason;
    const powerNote = `, power ${pw?.source}${pw?.batteryPct != null ? ` ${pw.batteryPct}%` : ''}${pw && /battery/i.test(pw.source) ? ' (on battery: the GPU is throttled, plug in and rerun)' : ''}`;
    if (res.perf.judged && gate.level === 'fail') {
      res.ok = false;
      res.errors.push(`frame time in ${sc.name}: ${gate.message}${res.perf.firstP95Ms != null ? ` (first measure ${res.perf.firstP95Ms.toFixed(1)} ms)` : ''}${powerNote}, ${loadText(res.perf)}`);
    } else if (res.perf.judged && gate.level === 'warn') {
      const msg = `frame time in ${sc.name}: ${gate.message}`;
      report.warnings.push(msg);
      extra.push(`  WARN ${msg}`);
    }
    const pb = PRESET_BUDGET[sc.quality];
    if (pb && (res.perf.drawCalls >= pb.drawCalls || res.perf.triangles >= pb.triangles)) {
      const msg = `${sc.quality} preset budget in ${sc.name}: ${res.perf.drawCalls} draw calls (limit ${pb.drawCalls}), ${Math.round(res.perf.triangles / 1000)}k triangles (limit ${Math.round(pb.triangles / 1000)}k)`;
      if (pb.fail) { res.ok = false; res.errors.push(msg); } else { report.warnings.push(msg); extra.push(`  WARN ${msg}`); }
    }
  }
  if (watch?.abandoned) return { res, log }; // the watchdog already failed it and recycled the page (P7-340)
  if (!res.ok) fail(`scenario ${sc.name}: ${res.errors[0]}`);
  if (res.perf && !sc.budgetMB && res.perf.textureMB > TEXTURE_BUDGET_MB) {
    const msg = `texture memory ${res.perf.textureMB} MB in ${sc.name} is over the ${TEXTURE_BUDGET_MB} MB budget (top: ${(res.perf.textureTop || []).join(', ')})`;
    report.warnings.push(msg);
    extra.push(`  WARN ${msg}`);
  }
  const texNote = res.perf && res.perf.textureMB >= 0 ? `, ${res.perf.textureMB} MB tex` : '';
  enter(watch, 'close');
  await page.close();
  if (ovServer) await ovServer.close();
  res.ms = Date.now() - scT0;
  res.parallel = !solo;
  console.log(`  scenario ${sc.name}: ${res.ok ? 'ok' : 'FAIL ' + res.errors.join('; ')}${res.perf ? ` (cpu p95 ${res.perf.cpuMs ? res.perf.cpuMs.p95.toFixed(1) : '-'} ms, gpu p95 ${res.perf.gpuMs ? `${res.perf.gpuMs.p95.toFixed(1)} ms` : 'unavailable'}, ${gpuCostText(res.perf)}, rAF p95 ${typeof res.perf.p95FrameMs === 'number' ? res.perf.p95FrameMs.toFixed(1) : '-'} ms, ${res.perf.avgFps.toFixed(1)} fps, ${res.perf.drawCalls} calls, ${Math.round(res.perf.triangles / 1000)}k tris${texNote}, power ${res.perf.power?.source ?? '?'}${res.perf.power?.batteryPct != null ? ` ${res.perf.power.batteryPct}%` : ''}, ${loadText(res.perf)}${res.perf.judged === false ? ', frame time not judged (software GL)' : ''})` : ''}`);
  for (const l of extra) console.log(l);
  return { res, log };
}

// P7-340: the browser the scenarios open pages in. A scenario the watchdog ended whose page will not close leaves the browser
// suspect: the next scenario opens in a fresh one (the old one is closed in the background, bounded).
const browsers = { current: null, all: [], stale: false, relaunch: null, recycled: 0 };
async function liveBrowser() {
  if (browsers.stale && !browsers.relaunch) {
    const old = browsers.current;
    browsers.relaunch = launch({ headed: !!args.headed }).then((l) => {
      browsers.current = l.browser; browsers.all.push(l.browser); browsers.stale = false; browsers.recycled++;
      console.log('  browser: relaunched after a scenario that would not close (P7-340)');
      within(30000, () => old.close());
    }).finally(() => { browsers.relaunch = null; });
  }
  if (browsers.relaunch) await browsers.relaunch;
  return browsers.current;
}

/**
 * P7-340: one scenario under the wall clock watchdog (scenariowatch.mjs). A stuck scenario fails with the step it was in and
 * the last mark or log line its page gave; its page is closed (bounded) so the run goes on, and when even that fails the
 * browser is replaced for the scenarios after it.
 */
async function runWatched(base, sc, solo, hints) {
  const hint = REPEAT ? 0 : (hints[sc.baseName || sc.name] || 0);
  const lim = baseLimit(sc, hint);
  const browser = await liveBrowser();
  const w = await runWithWatchdog((watch) => runScenario(browser, base, sc, solo, watch), { name: sc.name, baseMs: lim.ms, baseWhy: lim.why });
  if (!w.timedOut) {
    if (w.error) throw w.error;
    return w.value;
  }
  const { watch } = w;
  const page = watch.page;
  // What the page last said: its progress mark and log tail, if it still answers (3 s).
  const said = page ? await within(3000, () => page.evaluate(() => ({ mark: window.__scriptProgress || null, log: Array.isArray(window.__scriptLog) ? window.__scriptLog.slice(-3) : null })), null) : null;
  const where = said ? [said.mark ? `last mark ${said.mark.n} ${said.mark.label}` : 'no progress mark', said.log && said.log.length ? `last log: ${said.log.map((x) => String(x).slice(0, 200)).join(' || ')}` : ''].filter(Boolean).join('; ') : 'the page does not answer';
  const reason = `${w.why}; ${where}`;
  const diag = await hangDiag(browser, REPORTS_DIR, sc.name, page, watch.armed || null);
  let closed = !page;
  if (page) closed = (await within(15000, () => page.close({ runBeforeUnload: false }).then(() => true), false)) || (await within(15000, () => page.context().close().then(() => true), false));
  if (watch.ovServer) within(5000, () => watch.ovServer.close());
  if (!closed) browsers.stale = true;
  const log = watch.log || { errors: [], warnings: [], failedRequests: [] };
  const res = { ok: false, shots: [], errors: [reason], ms: w.ms, parallel: !solo, timedOut: { limitMs: w.limitMs, step: watch.label, closed }, hang: diag };
  fail(`scenario ${sc.name}: ${reason}`);
  console.log(`  scenario ${sc.name}: FAIL ${reason}${closed ? '' : ' (its page would not close: the browser is replaced)'}`);
  console.log(`  ${sc.name}: processes at the timeout: ${procsLine(diag)}${diag.samples?.length ? ` (stack samples in ${path.relative(ROOT, diag.dir)})` : ''}`);
  return { res, log };
}

async function runScenarios(base) {
  let list = pickScenarios();

  if (onlyPats && !list.length) fail(`--only matched no scenario: ${onlyPats.join(',')}`);
  if (REPEAT) list = list.flatMap((s) => runsAlone(s) ? [s] : Array.from({ length: REPEAT }, (_, k) => ({ ...s, name: `${s.name}#${k + 1}`, baseName: s.name })));
  const hints = readJSON(TIMINGS_FILE, {});
  const { perf, pool, after } = orderOf(list);
  const done = new Map();
  // P2-182: perf scenarios first, one at a time, before any other page has used the GPU (after the pool and the art bench
  // three DPR 2 scenarios read 3 to 4 times the GPU time they read alone).
  if (perf.length) console.log(`  perf first, alone (${perf.length}): ${perf.map((s) => s.name).join(' ')}`);
  const perfT0 = Date.now();
  for (const sc of perf) done.set(sc.name, await runWatched(base, sc, true, hints));
  report.perfFirstMs = Date.now() - perfT0;
  report.runOrder = { perf: perf.map((s) => s.name), pool: pool.length, after: after.map((s) => s.name) };
  // Longest first (times of the last runs) so the pool ends together instead of one worker running a 40 s scenario last.
  // Repeats run round by round (every scenario once, then again), so load from the other pages is spread over all of them.
  const hint = (s) => hints[s.baseName || s.name] || 0;
  const round = (s) => (s.baseName ? Number(s.name.split('#').pop()) : 0);
  const queue = pool.map((s, i) => ({ s, i })).sort((a, b) => round(a.s) - round(b.s) || hint(b.s) - hint(a.s) || a.i - b.i);
  const jobs = Math.min(JOBS, queue.length);
  const poolT0 = Date.now();
  const worker = async () => {
    while (queue.length) {
      const { s } = queue.shift();
      done.set(s.name, await runWatched(base, s, jobs <= 1, hints));
    }
  };
  await Promise.all(Array.from({ length: jobs }, worker));
  report.poolMs = Date.now() - poolT0; report.jobs = jobs;
  // The art bench: alone, after the pool (it measures nothing, it is just one long page).
  for (const sc of after) done.set(sc.name, await runWatched(base, sc, true, hints));
  // Fold results into the report in scenarios.json order, so the report does not depend on which page finished first.
  for (const sc of list) {
    const d = done.get(sc.name);
    if (!d) continue;
    absorb(d.log);
    report.scenarios[sc.name] = d.res;
  }
  if (!REPEAT) try {
    const t = { ...hints };
    // P7-340: a run the watchdog ended is not a usual time (it would triple the next limit).
    for (const [n, d] of done) if (!d.res.timedOut) t[n] = d.res.ms;
    writeJSON(TIMINGS_FILE, t);
  } catch { /* hints are optional */ }
}

// Wall time per scenario (additive `ms` in each scenario entry) and the 10 slowest, so a slow scenario is easy to find.
function printSlowest() {
  const rows = Object.entries(report.scenarios).filter(([, r]) => r.ms != null).sort((a, b) => b[1].ms - a[1].ms);
  if (!rows.length) return;
  const total = rows.reduce((t, [, r]) => t + r.ms, 0);
  console.log(`  slowest scenarios (sum ${Math.round(total / 1000)} s over ${rows.length}):`);
  for (const [n, r] of rows.slice(0, 10)) console.log(`    ${String(Math.round(r.ms / 100) / 10).padStart(6)} s  ${n}`);
}

// A shot taken in the middle of a region transition or a cutscene's fade is a black frame, not a lighting problem: wait it out.
// A timeout is not swallowed: it is recorded as a warning in the report (the shot that follows may be a black frame).
// P3-049: and the loading screen is gone (hidden, or faded to opacity 0): a region switch mid mission shows it for seconds,
// and a shot in its crossfade is the dimmed card over the scene (M20_08 failed lightcheck that way). It waits up to 20 s.
const coverUp = () => {
  const l = document.getElementById('loading-screen');
  if (l && !l.hidden && parseFloat(getComputedStyle(l).opacity) > 0.01) return 'loading screen';
  const f = document.getElementById('fade-overlay');
  if (f && parseFloat(getComputedStyle(f).opacity) >= 0.04) return 'fade overlay';
  // P2-182: and the held last frame of a quick region swap (#freeze-frame) has dissolved.
  const z = document.getElementById('freeze-frame');
  if (z && z.style.display !== 'none') return 'freeze frame';
  // P4-079: a cutscene's own black (its fade in from black, its fade out, the dip over a region load inside it): an
  // objective still polled 2 s after the event caught M28's flood scene opening on black under load.
  const c = document.querySelector('#ui-root > .cutscene');
  const cf = c && !c.hidden ? c.querySelector('.cut-fade') : null;
  if (cf && parseFloat(getComputedStyle(cf).opacity) >= 0.04) return 'cutscene fade';
  // P6-037: and its opening, on the cutscene's own clock: its fade in (0.5 s) starts the instant the last objective's event is
  // logged (M49 m49_end), and a shot taken that early is the black frame. A cutscene that is up gets 0.8 s on its clock first.
  if (cf) {
    const cs = window.__nezumi?.debug?.state?.()?.cutscene;
    if (cs && Number(cs.t) < 0.8) return 'cutscene opening';
  }
  // P3-049: the HUD is off under the loading screen and fades back in (160 ms) once it is gone: a shot waits for that too.
  const h = document.querySelector('#hud-root > .hud');
  if (h && !h.classList.contains('hud-off') && parseFloat(getComputedStyle(h).opacity) < 0.98) return 'HUD fading in';
  return null;
};
const COVER_JS = `(${coverUp.toString()})()`;
/**
 * `waits` (optional): each wait that found a cover up gets a line (`res.shotWaits` of a mission run, the evidence it waited).
 * After a cover goes it waits two drawn frames and looks again: the HUD comes back on the frame after the loading screen hides
 * (its fade in starts there), and a cover that just came up is caught too.
 */
async function settleFade(page, what = 'shot', waits = null) {
  const t0 = Date.now();
  const seen = [];
  try {
    for (let round = 0; round < 6; round++) {
      const up = await page.evaluate(COVER_JS).catch(() => null);
      if (!up) {
        if (round > 0 || seen.length === 0) break;
      } else if (!seen.includes(up)) seen.push(up);
      if (up) await page.waitForFunction(`${COVER_JS} === null`, null, { timeout: Math.max(1000, 20000 - (Date.now() - t0)), polling: 50 });
      if (seen.length === 0) break;
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))).catch(() => null);
      if (!(await page.evaluate(COVER_JS).catch(() => null))) break;
    }
    if (waits && seen.length) waits.push(`${what}: waited ${Date.now() - t0} ms for the ${seen.join(', then the ')}`);
  } catch {
    const up = await page.evaluate(COVER_JS).catch(() => null);
    const msg = `settleFade: ${up ?? 'fade overlay'} still visible after 20 s before ${what}`;
    report.warnings.push(msg);
    console.log(`  WARN ${msg}`);
  }
}
/** P3-049: the cover up now (loading screen, fade, held frame, HUD fade in) or null: the shot just taken may show it (retaken). */
const shotCovered = (page) => page.evaluate(COVER_JS).catch(() => null);

/**
 * P3-034: the Thread-Line in a mission run (`res.gadget`): each throw (player:gadget, its hook or zip line) and each catch or
 * let go (player:mode), taken by the wall stamp like the dialogue lines (the event log is a ring of 600).
 */
const GADGET_REASONS = ['hook_grab', 'zip_grab', 'hook_release', 'swing_jump', 'zip_end', 'zip_jump', 'zip_drop'];
function gadgetUses(events, seenW, res) {
  for (const e of events) {
    if (Number(e.w) <= seenW || !(e.type === 'player:gadget' || (e.type === 'player:mode' && GADGET_REASONS.includes(e.data?.reason)))) continue;
    (res.gadget ??= []).push(`${Number(e.t).toFixed(1)} ${e.type} ${e.type === 'player:gadget' ? `${e.data?.kind} ${e.data?.target}` : `${e.data?.from}>${e.data?.to} ${e.data?.reason}`}`);
  }
}

/** P6-040: the page scripts that play a mission's story past its results (the ending after M50), run by `runMission`. */
const MISSION_EPILOGUE = {
  M50: { eval: "(() => { window.__ending = {mode: 'mission'}; return true; })()", script: 'harness/verify/scripts/ending_credits.js', timeout: 400000 },
};

async function runMission(browser, base, id) {
  const t0 = Date.now();
  // --query (P2-106): extra URL params for the mission page, for example move=snappy (the autopilot reads the active preset).
  const { page, log, ready } = await freshPage(browser, base, undefined, 1, { query: typeof args.query === 'string' ? args.query : '' });
  // P3-049: every mission shot (start, objective, checkpoint, end, and the solution's beat shots through __shot) waits for the
  // loading screen, the fade and the held frame to clear (browser.mjs runStep calls ctx.settleShot), and is retaken when a
  // cover came up while it was taken.
  const res = { ok: false, ms: 0, reason: null, detections: null, shots: [], consoleErrors: 0, shotWaits: [] };
  const ctx = { page, shotsDir, shots: res.shots, perf: null, settleShot: (name) => settleFade(page, name, res.shotWaits), shotCovered: async (name) => { const c = await shotCovered(page); if (c) res.shotWaits.push(`${name}: retaken, the ${c} came up while it was taken`); return !!c; } };
  try {
    if (!ready.ok) throw new Error(ready.reason);
    // Solution scripts may ask for a screenshot at a beat (`shot('name')` in src/debug/autopilot/steps.ts).
    await page.exposeFunction('__shot', async (name) => { await runStep(ctx, { shot: String(name) }); return true; });
    ctx.shotExposed = true;
    // P2-121: the game's first mission starts the New Game way (a fresh save, the Chapter 1 intro its bot skips through input).
    const newGame = id === firstStoryMission();
    const st = await debugCall(page, 'startMission', newGame ? [id, { newGame: true }] : [id], 90000);
    if (!st.ok) throw new Error(`startMission: ${st.error}`);
    const pre = await debugCall(page, 'state', [], 5000);
    res.movePreset = pre.ok ? pre.value?.player?.movePreset ?? null : null;
    await page.waitForTimeout(1200);
    await runStep(ctx, { shot: `${id}_start` });
    // P5-044 attempt 2 (proof of the budget): `--query pilotbudget=<ms>` forces a small autopilot budget and
    // `pilotstallms=<ms>` a short stall gap, on the page's guard and this one. With pilotstall=<step> too, a stuck bot must
    // still fail; without it, a slow but progressing run must still pass (marked overBudget).
    const forced = new URLSearchParams(String(typeof args.query === 'string' ? args.query : '').replace(/^[?&]+/, ''));
    const timeoutMs = Number(forced.get('pilotbudget')) || missionTimeout(id);
    const stallMs = Number(forced.get('pilotstallms')) || undefined;
    if (forced.get('pilotbudget') || stallMs) res.forcedBudget = { timeoutMs, stallMs: stallMs ?? null };
    let done = false; let seen = 0; let seenW = -Infinity; let shotW = -Infinity; let shotsTaken = 0;
    const poller = (async () => {
      while (!done) {
        await page.waitForTimeout(2000);
        if (done) break;
        // A rolling trace of where the rat, the guards and the bot were (read when the run fails).
        try {
          const t = await page.evaluate(() => { const d = window.__nezumi?.debug; const st = d?.state(); const g = d?.region('aiState'); const m = d?.mission('state'); return st?.player ? `${m.elapsed.toFixed(1)} rat ${st.player.pos.map((n) => n.toFixed(2)).join(',')} ${st.player.mode}${st.player.hidden ? ' HID' : ''} ${st.player.carrying ?? ''} | ${(Array.isArray(g) ? g : []).map((x) => `${x.id} ${x.state} m${x.meter} ${x.pos[0].toFixed(2)},${x.pos[2].toFixed(2)} ${x.legs}`).join('; ')} | ${globalThis.__pilotStep ?? ''} ${m.objective?.id ?? ''}${(() => { const pl = d.region('pupLine'); return pl ? ` | pups ${pl.pups.map((q) => `${q.id} ${q.state}/${q.follower} ${q.pos[0].toFixed(2)},${q.pos[2].toFixed(2)}`).join('; ')} spread ${pl.counts.spread}` : ''; })()}` : null; });
          if (t) { (ctx.trace ??= []).push(t); if (ctx.trace.length > (args.trace ? 400 : 60)) ctx.trace.shift(); }
        } catch { /* the page may be mid navigation */ }
        const ev = await debugCall(page, 'events', [], 5000);
        if (ev.ok && Array.isArray(ev.value)) {
          // P3-031: new events by the wall stamp `w` too (the ring of 600 stops growing once full, so an index finds none).
          const fresh = ev.value.filter((e) => Number(e.w) > shotW); seen = ev.value.length;
          for (const e of ev.value) shotW = Math.max(shotW, Number(e.w) || 0);
          // P3-030: every dialogue line shown in the run (its line id), the evidence that the mission's lines play at their beats.
          // The log is a ring of 600: these are taken by the wall stamp `w` (an index stops growing once the ring is full).
          for (const e of ev.value) if (Number(e.w) > seenW && e.type === 'dialogue:line') (res.dialogueLines ??= []).push(`${Number(e.t).toFixed(1)} ${e.data?.line ?? e.data?.dialogue ?? '?'}`);
          gadgetUses(ev.value, seenW, res);
          for (const e of ev.value) seenW = Math.max(seenW, Number(e.w) || 0);
          for (const e of fresh) {
            if (['checkpoint', 'objective_complete'].includes(e.type) && shotsTaken < 8) {
              shotsTaken++; await runStep(ctx, { shot: `${id}_${String(shotsTaken).padStart(2, '0')}_${e.type}` }).catch(() => {});
            }
          }
        }
      }
    })();
    // P5-044: the budget is load safe: past `timeoutMs` the bot goes on while it makes progress (a new step, objective, line,
    // shot or region within 150 s), up to 3 x the budget; the page's own guard says where a stuck bot stood.
    const ap = await budgetedCall(page, 'autopilot', [id, { timeScale, timeoutMs, ...(stallMs ? { stallMs } : {}) }], { budgetMs: timeoutMs, ...(stallMs ? { stallMs } : {}) });
    if (ap.ok && ap.value?.ok && ap.wallMs > timeoutMs) res.overBudget = `the bot ran ${Math.round(ap.wallMs / 1000)} s, past its ${Math.round(timeoutMs / 1000)} s budget while making progress: a loaded machine`;
    done = true; await poller.catch(() => {});
    if (!ap.ok) throw new Error(`autopilot: ${ap.error}`);
    const v = ap.value || {};
    res.ok = !!v.ok; res.reason = v.reason || null; res.detections = v.detections ?? null; res.gameMs = v.ms ?? null; res.steps = v.steps;
    {
      // P2-116: no line that tells the player what to do may show outside its objective (MissionDef.lines).
      const lc = await debugCall(page, 'mission', ['lines'], 5000);
      if (lc.ok && lc.value) {
        res.linesChecked = lc.value.shown ?? 0;
        // P2-129: when each objective got its first instruction line (the runtime's pace table; its misses are violations).
        if (Array.isArray(lc.value.paceTable)) res.pace = lc.value.paceTable;
        // P4-074: every played line's speaker check (player, off screen reason, bark, still, near or absent with the distance).
        if (Array.isArray(lc.value.speakers)) res.speakers = lc.value.speakers;
        const bad = lc.value.violations ?? [];
        if (bad.length) { res.lineViolations = bad; if (res.ok) { res.ok = false; res.reason = `line outside its objective: ${bad[0]}`; } }
      }
    }
    {
      // P7-351: the voice files really played in the run (files loaded, missing ids, failed loads).
      const au = await debugCall(page, 'audio', ['state'], 5000);
      const ch = au.ok ? au.value?.chatter : null;
      if (ch) res.voice = { files: ch.files, missing: ch.missing, failed: ch.failed ?? null };
    }
    {
      // When each objective and checkpoint was reached (mission clock), for the pacing of a run.
      const ev = await debugCall(page, 'events', [], 5000);
      if (ev.ok && Array.isArray(ev.value)) res.timeline = ev.value.filter((e) => ['objective_complete', 'checkpoint'].includes(e.type)).map((e) => `${Number(e.t).toFixed(0)} ${e.type} ${e.data?.id ?? ''}`);
      if (ev.ok && Array.isArray(ev.value)) res.aiChanges = ev.value.filter((e) => e.type === 'ai:state').length;
      // P6-055: who changed state and when: a run's detections are read from this, not only counted.
      if (ev.ok && Array.isArray(ev.value)) res.aiLog = ev.value.filter((e) => e.type === 'ai:state' || e.type === 'ai:camera').slice(0, 24).map((e) => `${Number(e.t).toFixed(1)} ${e.type} ${JSON.stringify(e.data)}`);
      if (ev.ok && Array.isArray(ev.value)) for (const e of ev.value) if (Number(e.w) > seenW && e.type === 'dialogue:line') (res.dialogueLines ??= []).push(`${Number(e.t).toFixed(1)} ${e.data?.line ?? e.data?.dialogue ?? '?'}`);
      if (ev.ok && Array.isArray(ev.value)) gadgetUses(ev.value, seenW, res);
    }
    // P3-034: what the run left in the save (the rewards a mission applies: cheese, gadgets, parts, cosmetics, dishes; P4-027
    // the pantry's ingredients; P4-030 the save's secret codes).
    try {
      res.save = await page.evaluate((mid) => {
        const s = JSON.parse(localStorage.getItem('nezumi.save.v1') || 'null');
        if (!s) return null;
        return { cheese: s.cheese, mission: s.missions?.[mid] ?? null, rewardsApplied: (s.rewardsApplied ?? []).includes(mid), gadgets: s.gadgets ?? null, parts: s.parts ?? null, cosmetics: s.cosmetics?.owned ?? null, dishes: s.dishes ?? null, ingredients: s.ingredients ?? null, codes: s.codes ?? null };
      }, id);
    } catch { /* the page may be mid navigation */ }
    if (args.trace) res.trace = ctx.trace ?? [];
    if (process.env.NEZUMI_AI_TRACE) {
      // P2B-031: with the page param aitrace=1 (--query aitrace=1), the guards' inputs of every region with a guard, saved gzipped
      // to $NEZUMI_AI_TRACE/aitrace_<id>.json.gz (the fixtures of src/actors/ai/idlePerception.test.ts).
      const tr = await debugCall(page, 'region', ['aiTrace'], 30000);
      if (tr.ok && Array.isArray(tr.value)) {
        const runs = tr.value.filter((r) => r.steps.some((st) => st.s && st.s.length));
        const dir = process.env.NEZUMI_AI_TRACE;
        fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, `aitrace_${id}.json.gz`);
        fs.writeFileSync(file, zlib.gzipSync(JSON.stringify({ mission: id, ok: res.ok, runs })));
        res.aiTrace = file;
        console.log(`  ai trace ${id}: ${runs.map((r) => `${r.region} ${r.steps.length} steps`).join(', ')} -> ${file}`);
      }
    }
    if (!res.ok) {
      // What the AI and the mission did last (a failed run is easier to read with the guards' state changes next to it).
      res.trace = ctx.trace ?? [];
      const ev = await debugCall(page, 'events', [], 5000);
      if (ev.ok && Array.isArray(ev.value)) res.lastEvents = ev.value.filter((e) => e.type === 'ai:state' || e.type === 'mission:event' || (e.type === 'ai:shiro' && e.data?.type !== 'tick')).slice(-24).map((e) => `${Number(e.t).toFixed(1)} ${e.type} ${JSON.stringify(e.data ?? {}).slice(0, 140)}`);
    }
    // P4-093: a won mission's end beat (about 2.4 s wall, P4-071) hands over to the results card by a cross-fade; a fixed
    // wait caught the shot anywhere in it (M10_end showed the title and a half faded card). Wait for the beat to end
    // (6 s cap), then the card's fade in, so the end shot is always the settled results card.
    await page.waitForFunction(() => {
      const s = window.__nezumi && window.__nezumi.debug ? window.__nezumi.debug.ui('state') : null;
      return !s || !(s.endBeat && s.endBeat.active);
    }, null, { timeout: 6000, polling: 100 }).catch(() => {});
    await page.waitForTimeout(800);
    await runStep(ctx, { shot: `${id}_end` });
    // P6-040: a mission whose story goes on past its results (M50: the Chapter 5 card, the credits, the closing card, the post
    // game den) plays that on the same page as a player watches it (`MISSION_EPILOGUE`); the run passes only when it does.
    const epi = res.ok ? MISSION_EPILOGUE[id] : null;
    if (epi) {
      // The epilogue's screens (cards, the credits over the black) are what it shoots: no cover wait or retake for them.
      ctx.settleShot = null;
      ctx.shotCovered = null;
      await runStep(ctx, { eval: epi.eval });
      const er = await runStep(ctx, { script: epi.script, timeout: epi.timeout });
      const ev = er.value || {};
      res.epilogue = { ok: er.ok, reason: er.ok ? null : er.error, summary: ev.summary ?? null, log: Array.isArray(ev.log) ? ev.log.slice(-30) : null };
      if (!er.ok) { res.ok = false; res.reason = `epilogue: ${er.error}`; }
    }
  } catch (e) {
    res.ok = false; res.reason = String(e.message || e);
    try { await runStep(ctx, { shot: `${id}_error` }); } catch { /* ignore */ }
  }
  res.consoleErrors = log.errors.length;
  if (ctx.problems && ctx.problems.length) { res.ok = false; res.reason = res.reason || ctx.problems[0]; }
  if (log.errors.length) { res.ok = false; res.reason = res.reason || `${log.errors.length} console error(s)`; }
  absorb(log);
  res.ms = Date.now() - t0;
  report.missions[id] = res;
  if (!res.ok) fail(`mission ${id}: ${res.reason}`);
  console.log(`  mission ${id}: ${res.ok ? 'ok' : 'FAIL ' + res.reason} (${res.movePreset ?? '?'}, ${Math.round(res.ms / 1000)} s, mission clock ${res.gameMs != null ? Math.round(res.gameMs / 1000) : '-'} s, detections ${res.detections ?? '-'}, cook state changes ${res.aiChanges ?? '-'}, objective lines ${res.linesChecked ?? '-'}${res.voice ? `, voice files ${res.voice.files} missing ${res.voice.missing} failed ${res.voice.failed ?? '-'}` : ''})`);
  await page.close();
}

async function main() {
  fs.mkdirSync(shotsDir, { recursive: true });
  console.log(`verify ${mode}${mode === 'mission' ? ' ' + args.mission : ''}${mode === 'only' ? ' ' + onlyPats.join(',') : ''}`);

  // 1. Static checks and build
  const BASE_URL = typeof args['base-url'] === 'string' ? String(args['base-url']).replace(/\/?$/, '/') : null;
  const steps = BASE_URL ? [] : mode === 'mission' || args['no-checks'] ? ['build'] : ['typecheck', 'test', 'build'];
  if (args['no-build'] && steps.includes('build')) steps.splice(steps.indexOf('build'), 1);
  if (BASE_URL) { report.baseUrl = BASE_URL; console.log(`  base url: ${BASE_URL} (no build, no local server)`); }
  if (REPEAT) console.log(`  repeat: each scenario ${REPEAT} times, ${JOBS} page(s) at a time`);
  for (const s of steps) {
    // P6-056: over the 900 s wall timeout of a unit test (vite.config.ts), so a stalled test reports its own reason.
    const r = npmRun(s, s === 'test' ? { timeoutMs: 1200000 } : {});
    report.checks[s] = r;
    console.log(`  ${s}: ${!r.ran ? 'skipped (' + r.tail + ')' : r.ok ? `ok (${Math.round(r.ms / 1000)} s)` : 'FAIL'}`);
    if (!r.ran && s === 'build') { fail('package.json has no "build" script yet (P0-001 not done)'); }
    if (r.ran && !r.ok) { fail(`${s} failed:\n${r.tail}`); }
  }
  if (!BASE_URL && !report.failReason && !fs.existsSync(R('dist', 'index.html'))) fail('dist/index.html does not exist after the build');
  if (report.failReason) return;

  // 2. Browser
  const server = BASE_URL ? { url: BASE_URL, close: async () => undefined } : await startServer();
  let browser;
  try {
    const l = await launch({ headed: !!args.headed });
    browser = l.browser; report.gl = l.gl; report.perfJudged = !l.gl.software;
    browsers.current = browser; browsers.all.push(browser);
    console.log(`  webgl: ${l.gl.renderer}${l.gl.software ? ' (software: perf not judged)' : ''}`);

    // 3. Boot
    const t0 = Date.now();
    const { page, log, ready } = await freshPage(browser, server.url);
    report.boot = { ok: ready.ok, ms: Date.now() - t0, reason: ready.reason || null };
    const ctx = { page, shotsDir, shots: [], perf: null };
    await runStep(ctx, { shot: 'boot' });
    report.boot.shots = ctx.shots;
    if (ready.ok) {
      const st = await debugCall(page, 'state', [], 10000);
      report.boot.state = st.ok ? st.value : st.error;
      report.version = await page.evaluate(() => window.__nezumi && window.__nezumi.version).catch(() => null);
    }
    absorb(log);
    console.log(`  boot: ${ready.ok ? 'ok' : 'FAIL ' + ready.reason} (${report.boot.ms} ms)`);
    await page.close();
    if (!ready.ok) { fail(`boot: ${ready.reason}`); return; }

    // 4. Scenarios (quick and all)
    if (mode !== 'mission') await runScenarios(server.url);
    if (browsers.recycled) report.browserRecycled = browsers.recycled;

    // 5. Missions
    const missions = missionList();
    if (mode === 'all') report.missionsExpected = missions;
    for (const id of missions) await runMission(await liveBrowser(), server.url, id);
  } catch (e) {
    fail(String(e.message || e));
  } finally {
    for (const b of browsers.all.length ? browsers.all : [browser]) await within(30000, () => b?.close());
    await server.close();
  }
}

// Readability: measure every shot, store visibility per shot (additive), fail on FAIL unless the scenario has darkOk.
// A black block (P4-046, lightcheck.mjs) fails even under darkOk and is stored as visibility[shot].block. A whiteout
// (P5-080: the darkest 5% of the frame is light) fails unless the shot is in the scenario's brightOkShots.
async function lightPass() {
  const list = shotsFromReport(report);
  if (!list.length) return;
  const rows = await checkShots(list.map((x) => x.f));
  report.visibility = {};
  const fails = [];
  rows.forEach((r, i) => {
    const x = list[i];
    const verdict = judge(r, x.darkOk, x.brightOk);
    report.visibility[x.f] = { mean: r.mean ?? null, dark: r.dark ?? null, p05: r.p05 ?? null, white: r.white ?? null, verdict, from: x.from, ...(r.block ? { block: r.block } : {}) };
    const k = kind(r);
    if (verdict === 'WARN') console.log(`  WARN ${k === 'bright' ? 'washed out' : 'too dim'}: ${x.f} (${x.from}) ${why(r)}`);
    if (verdict === 'ERROR') { console.log(`  FAIL unreadable shot: ${x.f} (${x.from}) ${r.error || ''}`); fails.push(`${x.f} (${x.from}) unreadable`); }
    if (verdict === 'FAIL') { console.log(`  FAIL ${k === 'block' ? 'black block' : k === 'bright' ? 'whiteout' : 'too dark'}: ${x.f} (${x.from}) ${why(r)}`); fails.push(`${x.f} (${x.from})${k === 'block' ? ' black block' : k === 'bright' ? ' whiteout' : ''}`); }
  });
  const n = (v) => rows.filter((r, i) => judge(r, list[i].darkOk, list[i].brightOk) === v).length;
  console.log(`  lightcheck: ${fails.length ? 'FAIL' : 'OK'} (${rows.length} shots, ${fails.length} too dark, whiteout, black block or unreadable, ${n('WARN')} borderline)`);
  if (fails.length) fail(`${fails.length} screenshot(s) too dark to play, washed out white, with a black block or unreadable (lightcheck), first: ${fails[0]}`);
}

// --repeat (P2B-105): every run's shots are measured as lightcheck would (the full pass is skipped in a repeat). A FAIL
// verdict fails the run unless the scenario allows it (darkOk, darkOkShots); --min-mean N also fails a run whose darkest
// shot reads under N. The darkest shot of each run is kept as res.light for the table.
const MIN_MEAN = args['min-mean'] != null ? Number(args['min-mean']) : null;
async function repeatLight(sc, res) {
  const rows = await checkShots(res.shots);
  let dark = null;
  res.lightShots = Object.fromEntries(rows.map((r) => [path.basename(r.file), r.mean ?? null]));
  for (const r of rows) {
    const ok = sc.darkOk || sc.darkOkShots?.[path.basename(r.file)];
    if (r.verdict === 'ERROR') { res.ok = false; res.errors.push(`unreadable shot ${path.basename(r.file)}`); continue; }
    if (r.block) { res.ok = false; res.errors.push(`black block (lightcheck): ${path.basename(r.file)} ${why(r)}`); continue; }
    if (r.brightVerdict === 'FAIL' && !sc.brightOk && !sc.brightOkShots?.[path.basename(r.file)]) { res.ok = false; res.errors.push(`whiteout (lightcheck): ${path.basename(r.file)} ${why(r)}`); continue; }
    if (ok) continue;
    if (!dark || r.mean < dark.mean) dark = { mean: r.mean, file: path.basename(r.file) };
    if ((r.darkVerdict ?? r.verdict) === 'FAIL') { res.ok = false; res.errors.push(`too dark (lightcheck): ${path.basename(r.file)} mean ${r.mean} dark ${Math.round(r.dark * 100)}%`); }
  }
  if (dark) res.light = dark;
  if (dark && MIN_MEAN != null && dark.mean < MIN_MEAN) { res.ok = false; res.errors.push(`darkest shot ${dark.file} mean ${dark.mean} is under --min-mean ${MIN_MEAN}`); }
}

// --repeat: pass counts per scenario and the distinct failure reasons, the proof table of a flake check.
function printRepeat() {
  const by = new Map();
  for (const [n, r] of Object.entries(report.scenarios)) {
    const base = n.split('#')[0];
    const row = by.get(base) || { runs: 0, pass: 0, reasons: new Map(), ms: [], dark: null };
    if (r.light && (!row.dark || r.light.mean < row.dark.mean)) row.dark = { ...r.light, run: n.split('#')[1] ?? '1' };
    row.runs++; if (r.ok) row.pass++; else { const k = String(r.errors?.[0] ?? 'failed').slice(0, 160); row.reasons.set(k, (row.reasons.get(k) || 0) + 1); }
    row.ms.push(r.ms || 0);
    by.set(base, row);
  }
  report.repeat = { runs: REPEAT, jobs: JOBS, table: Object.fromEntries([...by].map(([n, r]) => [n, { pass: r.pass, runs: r.runs, reasons: Object.fromEntries(r.reasons), msMax: Math.max(...r.ms), darkest: r.dark }])) };
  console.log(`\n  FLAKECHECK (${REPEAT} runs each, --jobs ${JOBS})`);
  console.log(`    ${'scenario'.padEnd(26)} pass   slowest`);
  for (const [n, r] of by) {
    console.log(`    ${n.padEnd(26)} ${`${r.pass}/${r.runs}`.padEnd(6)} ${(Math.max(...r.ms) / 1000).toFixed(1)} s${r.dark ? `  darkest ${r.dark.mean} ${r.dark.file} (run ${r.dark.run})` : ''}${r.pass < r.runs ? '  FLAKY' : ''}`);
    for (const [why, c] of r.reasons) console.log(`      ${c}x ${why}`);
  }
}

// Frame time table (P2-118) of every scenario that measured perf: CPU and GPU ms (p50, p95, max), fps second.
function printPerf() {
  const rows = Object.entries(report.scenarios || {}).filter(([, r]) => r && r.perf).map(([name, r]) => ({ name, perf: r.perf }));
  if (!rows.length) return;
  report.perfSummary = Object.fromEntries(rows.map(({ name, perf }) => [name, perfSummary(perf)]));
  console.log(`\n  FRAME TIME (ms; p95 over ${FRAME_MS_WARN} warns, over ${FRAME_MS_FAIL} fails; fps is the display capped rate; a GPU fail needs dropped frames${PERF_STRICT ? ' unless strict' : ''}; over ${LOAD_PER_CORE_MAX} load per core a fail is not judged)${PERF_STRICT ? '  [NEZUMI_PERF_STRICT=1]' : ''}${SLOW_FRAME_MS ? `  [slow frame control: ${SLOW_FRAME_MS} ms busy loop]` : ''}`);
  for (const l of perfTable(rows)) console.log(l);
}

async function finish() {
  printSlowest();
  printPerf();
  if (REPEAT) printRepeat();
  const lt0 = Date.now();
  // A flake check judges pass counts only (the shots of N copies overwrite each other); normal runs check every shot.
  if (!REPEAT) try { await lightPass(); } catch (e) { report.warnings.push(`lightcheck error: ${e.message || e}`); }
  if (report.consoleErrors.length) fail(`${report.consoleErrors.length} console error(s), first: ${report.consoleErrors[0].text}`);
  report.lightMs = Date.now() - lt0;
  report.ok = !report.failReason;
  report.finishedAt = nowISO();
  report.durationMs = Date.parse(report.finishedAt) - Date.parse(report.startedAt);
  report.consoleErrors = report.consoleErrors.slice(0, 50);
  report.failedRequests = [...new Set(report.failedRequests)].slice(0, 30);
  writeJSON(REPORT_OUT, report);
  if (REPORT_OUT !== PATHS.reportLatest) { console.log(`\nVERIFY ${mode.toUpperCase()}${REPEAT ? ` x${REPEAT}` : ''}: ${report.ok ? 'OK' : 'FAIL'}\nreport: ${path.relative(ROOT, REPORT_OUT)}`); if (!report.ok) console.log(`reason: ${report.failReason}`); process.exitCode = report.ok ? 0 : 1; return; }
  // Game history for Anmol: a few new, visually distinct shots go to ~/Downloads/ratgame (never fails the run).
  if (!process.env.NEZUMI_NO_GALLERY && mode !== 'only') { try { const g = spawnSync(process.execPath, [path.join(ROOT, 'harness', 'bin', 'gallery.mjs'), '--max', '3'], { encoding: 'utf8', timeout: 60000 }); if (g.stdout) console.log(g.stdout.trim()); } catch { /* history is optional */ } }
  fs.mkdirSync(PATHS.reportHistory, { recursive: true });
  writeJSON(path.join(PATHS.reportHistory, `${report.finishedAt.replace(/[:.]/g, '-')}-${mode}.json`), report);
  const hist = fs.readdirSync(PATHS.reportHistory).sort();
  for (const f of hist.slice(0, Math.max(0, hist.length - 40))) fs.unlinkSync(path.join(PATHS.reportHistory, f));
  // P7-310: report retention. Never fails the run; one line. Child runs (--report, --repeat) skip it, flakecheck prunes at its end.
  try { const { pruneRoot } = await import('./prune.mjs'); console.log(`prune: freed ${(pruneRoot(ROOT).freedBytes / 1048576).toFixed(1)} MB`); } catch (e) { console.log(`prune: skipped (${String(e.message || e).slice(0, 80)})`); }
  const nMissions = Object.keys(report.missions).length;
  const okMissions = Object.values(report.missions).filter((m) => m.ok).length;
  console.log(`\nVERIFY ${mode.toUpperCase()}: ${report.ok ? 'OK' : 'FAIL'}${nMissions ? `  missions ${okMissions}/${nMissions}` : ''}  console errors ${report.consoleErrors.length}`);
  if (!report.ok) console.log(`reason: ${report.failReason}`);
  console.log(`report: harness/reports/latest.json   screenshots: harness/reports/shots/`);
  process.exitCode = report.ok ? 0 : 1;
}

main().then(finish, (e) => { fail(String(e.stack || e)); return finish(); });
