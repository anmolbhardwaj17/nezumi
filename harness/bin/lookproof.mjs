#!/usr/bin/env node
// P2B look proof (P2B-002): before and after shots from the SAME camera poses, plus fps per preset.
//   node harness/bin/lookproof.mjs --set before|after [--views a,b] [--no-build]
//       runs scenario look_proof (harness/look_proof/poses.json) into harness/look_proof/<set>/<view>_<pose>.png (960 px wide,
//       the set under 6 MB) and <set>/shots.json (the camera of every shot, light check mean and near black, mean RGB of the
//       full size shot), and prints the light check per shot. --views reshoots only those views (merged into the set).
//   node harness/bin/lookproof.mjs --sheet [--sheets den,shotengai] [--cols before,before_art,after] [--tag x]
//       one contact sheet per region in harness/reports/look/<region>[_<tag>].jpg: one column per set of --cols (default
//       before left, after right), a labelled empty cell where a set has no such shot, 1600 px wide, under 2 MB.
//   node harness/bin/lookproof.mjs --diff before <set or dir>
//       compares two sets: the cameras must match (1 mm, 0.002 in direction) and the mean of every channel within 1.0.
//   node harness/bin/lookproof.mjs --perf before|after [--views den,den_hub] [--presets low,medium] [--max-load 2] [--wait-load 900] [--no-build]
//       harness/look_proof/perf_<set>.json: each perf view at DPR 2 on each preset, a 5 s window per row (cpu and gpu p50/p95,
//       rAF p95, fps, draw calls, triangles, texture MB, power, battery, machine load), strict GPU gate. A row waits until
//       the 1 minute load is under --max-load (up to --wait-load s) and records the load either way.
//       P2B-102: each row also has `gpuCost` (harness/bin/gpucost.mjs: ms per frame drawn back to back between GPU syncs, so
//       at full clock), the number the gate and every before/after compare use, and `vsBase`: the change against the same row
//       of --base <set> (default before_v2, the phase-P2 baseline, when that file exists and is not the set being written).
//       P4-045: browser launch, page open, ready and staging have time limits (PERF_TIMEOUTS); a step past its limit or a
//       browser that went away (another agent's GPU run) gets one retry on a fresh browser, logged with the load and kept in
//       `retries`. A wait for the load or another run is printed; a lookproof that started later never holds up an older one.
//       NEZUMI_LOOKPROOF_PROBE=close closes the browser before the first page to show the retry path.
//   node harness/bin/lookproof.mjs --judge <set or dir>
//       the light check of every PNG there (as --set judges its shots), exit 1 when one is too dark or has a black block.
//   --set, --grades --shoot and --judge exit 1 when any shot fails the light check (P4-045); --ok-on-fail keeps exit 0.
//   node harness/bin/lookproof.mjs --check    validates poses.json (exit 1 on any problem)
//   node harness/bin/lookproof.mjs --grades [--shoot] [--set grade_on] [--base grade_base] [--no-build]
//       P2B-010: the colour grade table. --shoot first takes both sets in one sitting from one build: <base> with
//       `?grade=off` (no LUT: the post stack before P2B-010, exactly HEAD's) and <set> with the grades. Each look proof shot
//       records the grade key on screen; every grade of src/data/grades.json is checked on the poses where it is active:
//       near black within 5 points and mean luminance within 0.03 of the base shot (exit 1 above). A grade with no pose
//       is listed as such.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import sharp from 'sharp';
import { ROOT, H, readJSON, writeJSON, nowISO, parseArgs, git, powerInfo } from './lib.mjs';
import { measure } from './lightcheck.mjs';
import { loadPoses, validatePoses, shotName } from './lookposes.mjs';
import { npmRun, startServer, launch, openPage, waitReady, runStep, debugCall } from './browser.mjs';
import { frameTimeGate, FRAME_MS_WARN } from './perfgate.mjs';
import { costChange, measureGpuCost } from './gpucost.mjs';
import { withTimeout, retryOnce, loadNow, firstLine } from './pageretry.mjs';

export const LOOK_DIR = H('look_proof');
export const SHEET_DIR = H('reports', 'look');
export const SET_BUDGET_MB = 6;
export const SHOT_WIDTH = 960;
export const SHEET_WIDTH = 1600;
export const SHEET_BUDGET_MB = 2;
// PNG encodes, tried in order until the set fits: a light blur and a 256 colour palette (a full colour 960 px shot of a
// textured region is about 650 KB, 27 of them 18 MB). The numbers in shots.json come from the full size shot, never from
// these files, so the encode does not change the comparison.
export const ENCODES = [{ blur: 0.7, dither: 0.5 }, { blur: 0.9, dither: 0.5 }, { blur: 1.1, dither: 0.3 }];
// TECH.md "Performance budgets" per preset (low is judged against medium's numbers). `gpuCostMs` (P2B-034): the High
// per region budget, stable gpuCost.ms of a pinned perf view at DPR 2 (TECH "GPU ms per feature, per preset").
export const PERF_BUDGET = {
  low: { drawCalls: 250, triangles: 600_000, gpuMB: 256 },
  medium: { drawCalls: 250, triangles: 600_000, gpuMB: 256 },
  high: { drawCalls: 500, triangles: 1_000_000, gpuMB: 384, gpuCostMs: 10.5 },
};

const die = (msg) => { console.error(`lookproof: ${msg}`); process.exit(1); };
const rel = (f) => { const r = path.relative(ROOT, f); return r.startsWith('..') ? f : r; };
const r1 = (n) => (typeof n === 'number' ? Math.round(n * 10) / 10 : null);
const r2 = (n) => (typeof n === 'number' ? Math.round(n * 100) / 100 : null);

function setDir(set) {
  if (typeof set !== 'string' || !/^[a-z0-9_]+$/.test(set)) die(`a set is a plain name (before, after): ${set}`);
  return path.join(LOOK_DIR, set);
}

/** A set name (before) or a directory holding shots.json. */
function resolveSet(s) {
  const asDir = path.resolve(String(s));
  if (fs.existsSync(path.join(asDir, 'shots.json'))) return asDir;
  return setDir(String(s));
}

/** Mean of each channel (0 to 255) of a picture. */
export async function channelMeans(file) {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const m = [0, 0, 0];
  for (let i = 0; i < data.length; i += 3) { m[0] += data[i]; m[1] += data[i + 1]; m[2] += data[i + 2]; }
  const n = info.width * info.height;
  return m.map((v) => Math.round((v / n) * 1000) / 1000);
}

/** Compare two shots.json objects: problems and per shot rows. Exported for the test. */
export function diffSets(a, b, { maxMean = 1.0, maxCam = 0.002 } = {}) {
  const problems = [];
  const rows = [];
  for (const [name, x] of Object.entries(a.shots || {})) {
    const y = b.shots?.[name];
    if (!y) { problems.push(`${name}: missing in the second set`); continue; }
    const camD = x.cam && y.cam ? Math.max(...x.cam.map((v, i) => Math.abs(v - y.cam[i])), ...(x.dir && y.dir ? x.dir.map((v, i) => Math.abs(v - y.dir[i])) : [])) : Infinity;
    const rgbD = x.rgb && y.rgb ? Math.max(...x.rgb.map((v, i) => Math.abs(v - y.rgb[i]))) : Infinity;
    rows.push({ name, camD, rgbD });
    if (!(camD <= maxCam)) problems.push(`${name}: camera moved ${Number.isFinite(camD) ? camD.toFixed(4) : 'n/a'} (limit ${maxCam})`);
    if (!(rgbD <= maxMean)) problems.push(`${name}: mean channel differs ${Number.isFinite(rgbD) ? rgbD.toFixed(3) : 'n/a'} (limit ${maxMean})`);
  }
  for (const name of Object.keys(b.shots || {})) if (!a.shots?.[name]) problems.push(`${name}: missing in the first set`);
  return { problems, rows };
}

function validateOrDie(poses) {
  const errs = validatePoses(poses);
  if (errs.length) die(`poses.json is not valid:\n  ${errs.join('\n  ')}`);
}

function build() {
  if (args['no-build']) return;
  const b = npmRun('build');
  if (!b.ok) die(`build failed:\n${b.tail}`);
  console.log(`  build: ok (${Math.round(b.ms / 1000)} s)`);
}

async function encodeSet(items, out, enc) {
  let total = 0;
  for (const it of items) {
    const buf = await sharp(it.raw).resize({ width: SHOT_WIDTH, kernel: 'lanczos3' }).blur(enc.blur).png({ palette: true, colours: 256, dither: enc.dither, compressionLevel: 9, effort: 10 }).toBuffer();
    fs.writeFileSync(path.join(out, `${it.name}.png`), buf);
    it.bytes = buf.length;
    total += buf.length;
  }
  return total;
}

async function runSet(set) {
  const poses = loadPoses();
  validateOrDie(poses);
  const out = setDir(set);
  const views = args.views ? String(args.views).split(',').map((s) => s.trim()).filter(Boolean) : null;
  if (views) for (const v of views) if (!poses.views.some((x) => x.id === v)) die(`unknown view ${v}`);
  build();
  const raw = path.join(SHEET_DIR, `raw_${set}`);
  fs.rmSync(raw, { recursive: true, force: true });
  fs.mkdirSync(raw, { recursive: true });
  const reportFile = path.join(SHEET_DIR, `look_proof_${set}.json`);
  const env = { ...process.env };
  if (views) env.NEZUMI_QUERY = [env.NEZUMI_QUERY, `lookviews=${views.join(',')}`].filter(Boolean).join('&');
  console.log(`lookproof --set ${set}: scenario look_proof${views ? ` (views ${views.join(', ')})` : ''}`);
  const r = spawnSync(process.execPath, [path.join(ROOT, 'harness', 'bin', 'verify.mjs'), '--only', 'look_proof', '--no-build', '--no-checks', '--shots', raw, '--report', reportFile], { cwd: ROOT, env, encoding: 'utf8', timeout: 1200000 });
  const tail = `${r.stdout || ''}${r.stderr || ''}`.trim().split('\n').slice(-12).join('\n');
  const rep = readJSON(reportFile, null);
  const sc = rep?.scenarios?.look_proof;
  if (!sc || !sc.ok || !sc.summary?.shots) die(`scenario look_proof failed: ${sc?.errors?.join('; ') || rep?.failReason || 'no report'}\n${tail}`);
  const want = poses.views.filter((v) => !views || views.includes(v.id)).flatMap((v) => v.poses.map((p) => shotName(v, p)));
  const got = new Map(sc.summary.shots.map((s) => [s.name, s]));
  const lost = want.filter((n) => !got.has(n) || !fs.existsSync(path.join(raw, `look_${n}.png`)));
  if (lost.length) die(`shots missing: ${lost.join(', ')}`);

  fs.mkdirSync(out, { recursive: true });
  const prev = views ? readJSON(path.join(out, 'shots.json'), { shots: {} }) : { shots: {} };
  if (!views) for (const f of fs.readdirSync(out)) if (f.endsWith('.png')) fs.unlinkSync(path.join(out, f));
  const items = [];
  for (const name of want) {
    const file = path.join(raw, `look_${name}.png`);
    const lc = await measure(file);
    const s = got.get(name);
    items.push({ name, raw: file, block: lc.block, rec: { view: s.view, pose: s.pose, region: s.region, cam: s.cam, dir: s.dir, rat: s.rat, clear: s.clear, simT: s.t ?? null, grade: s.grade ?? null, mean: lc.mean, dark: lc.dark, verdict: lc.verdict, ...(lc.block ? { block: lc.block } : {}), rgb: await channelMeans(file) } });
  }
  // Every png of the set counts toward the budget (with --views the others stay as they are).
  const others = Object.keys(prev.shots).filter((n) => !want.includes(n)).reduce((a, n) => a + (fs.existsSync(path.join(out, `${n}.png`)) ? fs.statSync(path.join(out, `${n}.png`)).size : 0), 0);
  let enc = null;
  let total = 0;
  for (const e of ENCODES) {
    total = others + await encodeSet(items, out, e);
    enc = e;
    if (total < SET_BUDGET_MB * 1e6 * 0.97) break;
  }
  const shots = { ...prev.shots };
  for (const it of items) shots[it.name] = { ...it.rec, bytes: it.bytes };
  const doc = { set, commit: git('rev-parse --short HEAD') || null, dirty: !!git('status --porcelain'), madeAt: nowISO(), quality: poses.quality, dpr: poses.dpr, viewport: poses.viewport, width: SHOT_WIDTH, simStart: sc.summary.start ?? null, encode: enc, totalBytes: total, shots };
  writeJSON(path.join(out, 'shots.json'), doc);
  console.log(`\n  ${'shot'.padEnd(34)} ${'mean'.padStart(6)} ${'black'.padStart(6)}  verdict  rgb`);
  for (const it of items) console.log(`  ${it.name.padEnd(34)} ${it.rec.mean.toFixed(3).padStart(6)} ${`${Math.round(it.rec.dark * 100)}%`.padStart(6)}  ${it.rec.verdict.padEnd(7)}  ${it.rec.rgb.map((v) => v.toFixed(1)).join(' ')}`);
  const bad = items.filter((it) => shotFailed(it.rec));
  for (const it of items) if (it.block) console.log(`  FAIL black block: ${it.name} ${it.block.w}x${it.block.h} px at ${it.block.x},${it.block.y} (${Math.round(it.block.area * 100)}% of the frame)`);
  console.log(`\nLOOKPROOF ${set}: ${Object.keys(shots).length} shots in ${rel(out)}, ${(total / 1e6).toFixed(2)} MB (encode blur ${enc.blur}, dither ${enc.dither})${bad.length ? `, ${bad.length} too dark or black block: ${bad.map((b) => b.name + (b.block ? ' (black block)' : '')).join(', ')}` : ''}`);
  if (total >= SET_BUDGET_MB * 1e6) die(`the set is ${(total / 1e6).toFixed(2)} MB, over the ${SET_BUDGET_MB} MB budget even at the strongest encode`);
  return { bad: bad.map((b) => b.name) };
}

/** P4-045: a look proof shot fails when the light check says FAIL (too dark or a black block, P4-046) or cannot read it. */
export const shotFailed = (r) => r.verdict === 'FAIL' || r.verdict === 'ERROR' || !!r.block;

/** Exit code of a shooting run (--set, --grades --shoot, --judge): 1 when any shot failed, 0 with --ok-on-fail. */
export const exitCodeFor = (bad, okOnFail = false) => (bad.length && !okOnFail ? 1 : 0);

/**
 * P5-065: on-disk size of the git-TRACKED files under `dir` (the look proof size rule judges what gets committed).
 * Untracked generated files (aocheck output, perf json, a fresh set not yet turned into a sheet) are left out,
 * so a verify snapshot that ran aocheck does not fail the rule. `repo` is the git work tree to ask (default ROOT).
 * Returns { total, sizes: {<top folder>: bytes}, tracked: <file count> }, or null when git cannot list (not a repo).
 */
export function trackedSize(dir, repo = ROOT) {
  const res = spawnSync('git', ['ls-files', '-z', '--', path.relative(repo, dir) || '.'], { cwd: repo, encoding: 'buffer', maxBuffer: 64 * 1048576 });
  if (res.status !== 0) return null;
  const files = res.stdout.toString('utf8').split('\0').filter(Boolean);
  const sizes = {};
  let total = 0;
  for (const rel of files) {
    let n = 0;
    try { n = fs.statSync(path.join(repo, rel)).size; } catch { continue; } // tracked but deleted on disk
    const inner = path.relative(dir, path.join(repo, rel)).split(path.sep);
    const top = inner.length > 1 ? inner[0] : '.';
    sizes[top] = (sizes[top] ?? 0) + n;
    total += n;
  }
  return { total, sizes, tracked: files.length };
}

/** The light check of every PNG in a folder (or a set), as --set judges its shots. Exported for the test. */
export async function judgeDir(dir) {
  const rows = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.png')).sort()) {
    const r = await measure(path.join(dir, f));
    rows.push({ name: f.replace(/\.png$/, ''), mean: r.mean, dark: r.dark, verdict: r.verdict, block: r.block ?? null, failed: shotFailed(r) });
  }
  return rows;
}

/** --judge <set or dir>: light check every PNG there, print the table, exit 1 when one fails (P4-045). */
async function judgeRun() {
  const asDir = path.resolve(String(args.judge));
  const dir = fs.existsSync(asDir) && fs.statSync(asDir).isDirectory() ? asDir : setDir(String(args.judge));
  if (!fs.existsSync(dir)) die(`no such set or folder: ${args.judge}`);
  const rows = await judgeDir(dir);
  if (!rows.length) die(`no PNG shots in ${rel(dir)}`);
  for (const r of rows) console.log(`  ${r.name.padEnd(34)} ${typeof r.mean === 'number' ? r.mean.toFixed(3).padStart(6) : '     -'} ${typeof r.dark === 'number' ? `${Math.round(r.dark * 100)}%`.padStart(6) : '     -'}  ${r.verdict}${r.block ? ` black block ${r.block.w}x${r.block.h} px at ${r.block.x},${r.block.y}` : ''}`);
  const bad = rows.filter((r) => r.failed).map((r) => r.name);
  console.log(`\nLOOKPROOF JUDGE ${rel(dir)}: ${rows.length} shots, ${bad.length ? `FAIL (${bad.length} too dark, black block or unreadable: ${bad.join(', ')})` : 'OK'}`);
  return { bad };
}

/** Text label as an SVG strip. */
function labelSvg(text, w, h) {
  const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#111"/><text x="10" y="${Math.round(h * 0.72)}" font-family="Helvetica, Arial, sans-serif" font-size="${Math.round(h * 0.62)}" fill="#e8e2d0">${esc}</text></svg>`);
}

async function sheets() {
  const poses = loadPoses();
  validateOrDie(poses);
  // --cols before,before_art,after (P2B-034): one column per set, left to right; a shot a set lacks (a view added
  // after that set was taken, like den_east) is drawn as a labelled empty cell instead of stopping the sheet.
  const cols = String(args.cols || 'before,after').split(',').map((c) => c.trim()).filter(Boolean);
  const sets = cols.map((c) => ({ name: path.basename(c), dir: resolveSet(c), doc: readJSON(path.join(resolveSet(c), 'shots.json'), null) }));
  if (!sets[0].doc) die(`no ${cols[0]} set yet: run lookproof.mjs --set ${cols[0]}`);
  const plain = cols.join(',') === 'before,after';
  const pick = args.sheets ? String(args.sheets).split(',') : null;
  const groups = new Map();
  for (const v of poses.views) { if (!groups.has(v.sheet)) groups.set(v.sheet, []); groups.get(v.sheet).push(v); }
  fs.mkdirSync(SHEET_DIR, { recursive: true });
  const cellW = Math.floor(SHEET_WIDTH / cols.length);
  const cellH = Math.round((cellW * poses.viewport[1]) / poses.viewport[0]);
  const labelH = 26;
  const headH = 34;
  const empty = (text) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${cellW}" height="${cellH}"><rect width="100%" height="100%" fill="#111"/><text x="50%" y="50%" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="22" fill="#8a8578">${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text></svg>`);
  for (const [sheet, views] of groups) {
    if (pick && !pick.includes(sheet)) continue;
    const rows = views.flatMap((v) => v.poses.map((p) => ({ v, p, name: shotName(v, p) })));
    const H_ = headH + rows.length * (labelH + cellH);
    const head = plain ? `${sheet}: before (left) | after (right)` : `${sheet}: ${cols.join(' | ')} (left to right)`;
    const parts = [{ input: labelSvg(head, SHEET_WIDTH, headH), left: 0, top: 0 }];
    let y = headH;
    for (const r of rows) {
      const variant = `${r.v.variant.time} ${r.v.variant.weather.replace('_', ' ')}`;
      const means = sets.map((s) => `${s.name} ${s.doc?.shots?.[r.name]?.mean ?? '-'}`).join('   ');
      parts.push({ input: labelSvg(`${r.v.id} / ${r.p.id}  (${r.v.region}, ${variant})   mean: ${means}`, SHEET_WIDTH, labelH), left: 0, top: y });
      y += labelH;
      for (let i = 0; i < sets.length; i++) {
        const f = path.join(sets[i].dir, `${r.name}.png`);
        const input = fs.existsSync(f) ? await sharp(f).resize(cellW, cellH).toBuffer() : empty(`no ${sets[i].name} shot`);
        parts.push({ input, left: i * cellW, top: y });
      }
      y += cellH;
    }
    const base = sharp({ create: { width: SHEET_WIDTH, height: H_, channels: 3, background: '#000' } }).composite(parts);
    const flat = await base.png().toBuffer();
    let buf = null;
    for (const q of [86, 80, 72, 64, 56, 48]) {
      buf = await sharp(flat).jpeg({ quality: q, mozjpeg: true }).toBuffer();
      if (buf.length < SHEET_BUDGET_MB * 1e6) break;
    }
    const file = path.join(SHEET_DIR, `${sheet}${args.tag ? `_${args.tag}` : ''}.jpg`);
    fs.writeFileSync(file, buf);
    console.log(`  sheet ${rel(file)}: ${rows.length} rows, ${SHEET_WIDTH}x${H_}, ${(buf.length / 1e6).toFixed(2)} MB`);
  }
}

function diff() {
  const a = readJSON(path.join(resolveSet(args.diff), 'shots.json'));
  const bName = args._[0];
  if (!bName) die('--diff <set> <set or dir>');
  const b = readJSON(path.join(resolveSet(bName), 'shots.json'));
  const { problems, rows } = diffSets(a, b);
  console.log(`  ${'shot'.padEnd(34)} ${'camera'.padStart(8)} ${'max rgb'.padStart(8)}`);
  for (const r of rows) console.log(`  ${r.name.padEnd(34)} ${r.camD.toFixed(4).padStart(8)} ${r.rgbD.toFixed(3).padStart(8)}`);
  const worst = rows.reduce((m, r) => Math.max(m, r.rgbD), 0);
  console.log(`\nLOOKPROOF DIFF ${args.diff} vs ${bName}: ${problems.length ? 'FAIL' : 'OK'} (${rows.length} shots, worst mean channel difference ${worst.toFixed(3)})`);
  for (const p of problems) console.log(`  ${p}`);
  process.exit(problems.length ? 1 : 0);
}

/** P2B-102: other harness runs that open browser pages (a verifier, a sweep, a shoot), not this process. */
export function otherHarnessRuns() {
  const r = spawnSync('pgrep', ['-fl', 'harness/bin/(verify|shoot|sweep|flakecheck|lookproof|screencast)\\.mjs'], { encoding: 'utf8' });
  // Only node processes count (the shell that started a run, this one included, has the script in its command line too).
  return String(r.stdout || '').split('\n').map((l) => l.trim()).filter(Boolean).filter((l) => {
    const [pid, exe] = l.split(/\s+/);
    return Number(pid) !== process.pid && /(^|\/)node$/.test(exe || '');
  });
}

/** Start time (ms, 1 s resolution) of each pid, from ps. */
function procStarts(pids) {
  const out = new Map();
  if (!pids.length) return out;
  const r = spawnSync('ps', ['-o', 'pid=,lstart=', '-p', pids.join(',')], { encoding: 'utf8' });
  for (const l of String(r.stdout || '').split('\n')) {
    const m = /^\s*(\d+)\s+(.+?)\s*$/.exec(l);
    if (m) { const t = Date.parse(m[2]); if (Number.isFinite(t)) out.set(Number(m[1]), t); }
  }
  return out;
}

/**
 * P4-045 (pure, for the test): the other runs a measurement waits for. Every run counts except a lookproof that started
 * after this one (same second: the higher pid is the younger), so two lookproof --perf runs started together take turns
 * (the older measures first) instead of each waiting the whole --wait-load at every row for the other.
 * `runs`: [{pid, line, start}], `self`: {pid, start} (start in ms; a run with no start counts).
 */
export function blockingRuns(runs, self) {
  return runs.filter((r) => {
    if (!/lookproof\.mjs/.test(r.line) || !Number.isFinite(r.start)) return true;
    const younger = r.start > self.start || (r.start === self.start && r.pid > self.pid);
    return !younger;
  });
}

const SELF_START = Math.floor((Date.now() - process.uptime() * 1000) / 1000) * 1000;

/** The other harness runs this measurement waits for (see blockingRuns). */
function blockers() {
  const lines = otherHarnessRuns();
  const pids = lines.map((l) => Number(l.split(/\s+/)[0]));
  const starts = procStarts(pids);
  return blockingRuns(lines.map((line, i) => ({ pid: pids[i], line, start: starts.get(pids[i]) })), { pid: process.pid, start: SELF_START }).map((r) => r.line);
}

const runName = (l) => l.split(/\s+/).slice(2).join(' ').replace(/^.*?harness\/bin\//, '').slice(0, 60);

/** The 1 minute load, waiting (polling every 15 s) up to `waitSec` for it to drop under `max` with no other harness run going. */
async function waitLoad(max, waitSec) {
  const t0 = Date.now();
  let l = os.loadavg()[0];
  let others = blockers();
  // P4-045: a wait is logged (it looked like a hang at browser open), with a line a minute while it lasts.
  if ((l >= max || others.length > 0) && waitSec > 0) console.log(`  waiting up to ${waitSec} s for load under ${max} (now ${r2(l)}) and no other harness run (${others.length}${others.length ? `: ${others.map(runName).join('; ')}` : ''})`);
  let said = t0;
  while ((l >= max || others.length > 0) && Date.now() - t0 < waitSec * 1000) {
    await new Promise((r) => setTimeout(r, Math.min(15000, Math.max(1000, waitSec * 1000 - (Date.now() - t0)))));
    l = os.loadavg()[0];
    others = blockers();
    if (Date.now() - said >= 60000) { said = Date.now(); console.log(`  still waiting (${Math.round((Date.now() - t0) / 1000)} s): load ${r2(l)}, ${others.length} other run(s)`); }
  }
  return { avg1: r2(l), waitedSec: Math.round((Date.now() - t0) / 1000), under: l < max, others: others.length };
}

/** Over budget notes for one perf row (TECH.md "Performance budgets"). */
export function overBudget(row) {
  const b = PERF_BUDGET[row.preset];
  const out = [];
  if (row.gate === 'fail') out.push(`frame time fail (${row.gateReason})`);
  else if (typeof row.frameP95 === 'number' && row.frameP95 > FRAME_MS_WARN) out.push(`p95 frame ${row.frameP95.toFixed(1)} ms over ${FRAME_MS_WARN} (${row.bound})`);
  if (b && row.drawCalls >= b.drawCalls) out.push(`${row.drawCalls} draw calls (limit ${b.drawCalls})`);
  if (b && row.triangles >= b.triangles) out.push(`${Math.round(row.triangles / 1000)}k triangles (limit ${Math.round(b.triangles / 1000)}k)`);
  if (b && row.gpuMB > b.gpuMB) out.push(`${row.gpuMB} MB GPU memory (limit ${b.gpuMB})`);
  const cost = row.gpuCost?.ms;
  if (b?.gpuCostMs && typeof cost === 'number' && cost > b.gpuCostMs) out.push(`gpuCost ${cost.toFixed(2)} ms (limit ${b.gpuCostMs})`);
  return out;
}

// P4-045: time limits for the browser steps of a perf row. Under another agent's GPU run Chromium has died at newPage and
// hung at launch; a step past its limit (or a browser that went away) gets one retry on a fresh browser.
export const PERF_TIMEOUTS = { launchMs: 120000, openMs: 90000, readyMs: 60000, stageMs: 120000, closeMs: 10000 };

/** NEZUMI_LOOKPROOF_PROBE=close (P4-045 probe): close the browser right before the first page opens, to show the retry path. */
const PROBE = String(process.env.NEZUMI_LOOKPROOF_PROBE || '');

async function perfRun(set) {
  const poses = loadPoses();
  validateOrDie(poses);
  const P = poses.perf;
  const want = args.views ? String(args.views).split(',') : null;
  const presets = args.presets ? String(args.presets).split(',') : P.presets;
  const maxLoad = Number(args['max-load'] ?? P.maxLoad ?? 2);
  const waitSec = Number(args['wait-load'] ?? 900);
  const outFile = path.join(LOOK_DIR, `perf_${set.replace(/[^a-z0-9_]/g, '')}.json`);
  const prev = want || args.presets ? readJSON(outFile, { rows: [] }) : { rows: [] };
  // P2B-102: the baseline set whose stable GPU cost each row is compared against.
  const baseName = args.base ? String(args.base).replace(/[^a-z0-9_]/g, '') : 'before_v2';
  const baseFile = path.join(LOOK_DIR, `perf_${baseName}.json`);
  const base = baseFile !== outFile && fs.existsSync(baseFile) ? readJSON(baseFile, { rows: [] }) : { rows: [] };
  if (args.base && !base.rows.length) die(`--base ${baseName}: ${rel(baseFile)} has no rows`);
  build();
  const server = await startServer();
  const T = PERF_TIMEOUTS;
  /** Every retry of this run (launch or row), with the load at the time: it goes into the report. */
  const retries = [];
  const loadLine = (l, others) => `load ${l.avg1} (5 min ${l.avg5}, ${l.cores} cores), ${others.length} other harness run(s)${others.length ? `: ${others.map(runName).join('; ')}` : ''}`;
  const noteRetry = (what) => (e, n) => {
    const l = loadNow();
    const others = otherHarnessRuns();
    retries.push({ what, attempt: n, error: firstLine(e), load: l, otherRuns: others.length, at: nowISO() });
    console.log(`  RETRY ${what} (${n} of 1): ${firstLine(e)}; ${loadLine(l, others)}; relaunching the browser`);
  };
  const session = { browser: null, gl: null };
  const closeBrowser = async () => {
    const b = session.browser;
    session.browser = null;
    if (b) await withTimeout(b.close(), T.closeMs, 'browser close').catch(() => {});
  };
  const launchOnce = () => withTimeout(launch(), T.launchMs, 'browser launch', { onLate: (x) => x.browser.close() });
  const relaunch = async () => {
    await closeBrowser();
    const r = await retryOnce(launchOnce, { onRetry: noteRetry('browser launch') });
    session.browser = r.browser;
    session.gl = r.gl;
  };
  try {
    await relaunch();
  } catch (e) {
    await server.close();
    die(`could not start the browser: ${firstLine(e)}; ${loadLine(loadNow(), otherHarnessRuns())}`);
  }
  const gl = session.gl;
  const l0 = loadNow();
  console.log(`lookproof --perf ${set}: ${gl.renderer}${gl.software ? ' (software GL: numbers not judged)' : ''}, DPR ${P.dpr}, ${presets.join('/')}, strict GPU gate, measure under load ${maxLoad}; ${loadLine(l0, otherHarnessRuns())}`);
  const baseRow = (region, preset) => base.rows.find((r) => r.region === region && r.preset === preset && r.gpuCost && typeof r.gpuCost.ms === 'number') || null;
  let probed = false;

  // P7-417: NEZUMI_QUERY adds to every perf page's query (an A/B in one build, e.g. actorlod=0), as verify.mjs does.
  const PERF_QUERY = process.env.NEZUMI_QUERY ? `&${String(process.env.NEZUMI_QUERY).replace(/^[?&]+/, '')}` : '';
  if (PERF_QUERY) console.log(`  NEZUMI_QUERY: every perf page gets ${PERF_QUERY}`);
  /** One perf row on the current browser. Throws on any problem; retryable() decides whether a fresh browser gets a go. */
  const measureRow = async (v, preset, lw) => {
    const browser = session.browser;
    if (PROBE === 'close' && !probed) {
      probed = true;
      console.log('  PROBE close: closing the browser before the first page opens');
      await browser.close();
    }
    const opened = await withTimeout(openPage(browser, `${server.url}index.html?debug=1&verify=1&quality=${preset}${PERF_QUERY}`, { width: P.viewport[0], height: P.viewport[1], dpr: P.dpr }), T.openMs, 'page open', { onLate: (x) => x.page.close() });
    const { page, log } = opened;
    try {
      const ready = await waitReady(page, T.readyMs);
      if (!ready.ok) throw Object.assign(new Error(`${v.id} ${preset}: ${ready.reason}`), { timeout: true });
      const staged = await withTimeout(page.evaluate(async (v) => {
        const D = window.__nezumi.debug;
        const until = async (fn, ms) => { const t0 = performance.now(); while (!fn()) { if (performance.now() - t0 > ms) return false; await D.frames(1); } return true; };
        if (v.hub) {
          D.mission('resetSave');
          await D.ui('den', { enter: true });
          if (!(await until(() => D.ui('den').active && D.ui('state').screen === 'play' && !D.ui('state').loading.visible, 60000))) return 'the den hub never opened';
        } else await D.loadRegion(v.region, v.variant);
        if (!(await until(() => D.state().region === v.region && D.state().player && D.state().player.grounded, 20000))) return `region ${v.region} or the rat on the ground never came`;
        // P7-193: `setup` stages the view's actors (the Gonzo arena's fight); `anchor` places on a named anchor or the rat's spawn.
        if (v.setup) {
          const err = await new Function('D', 'until', `return (async () => { ${v.setup}\n })();`)(D, until);
          if (err) return `setup: ${err}`;
        }
        let feet = v.feet;
        let yaw = v.yaw;
        if (v.anchor === 'spawn') {
          const p = D.state().player;
          feet = [p.pos[0], p.pos[1], p.pos[2]];
          if (typeof yaw !== 'number') yaw = p.yaw;
        } else if (typeof v.anchor === 'string') {
          feet = D.region('anchorPos', { name: v.anchor });
          if (!feet) return `no anchor ${v.anchor} in ${v.region}`;
        }
        if (!D.region('cameraPlace', { feet, yaw, pitch: v.pitch })) return 'cameraPlace failed';
        D.hud(false);
        return window.devicePixelRatio === 2 ? null : `devicePixelRatio ${window.devicePixelRatio}`;
      }, v).catch((e) => firstLine(e)), T.stageMs, 'staging');
      if (staged) throw new Error(`${v.id} ${preset}: ${staged}`);
      const ctx = { page, shotsDir: path.join(SHEET_DIR, 'perf'), shots: [], perf: null };
      const st = await runStep(ctx, { settle: P.settle });
      if (!st.ok) throw new Error(`${v.id} ${preset}: settle: ${st.error}`);
      const one = async () => {
        const before = os.loadavg()[0];
        const r = await runStep(ctx, { perf: P.windowMs });
        if (!r.ok) throw new Error(`${v.id} ${preset}: perf failed: ${r.error}`);
        const raw = ctx.perf;
        if (!gl.software) raw.gpuCost = await measureGpuCost((name, a) => debugCall(page, name, a, 40000));
        const after = os.loadavg()[0];
        return { ...raw, load: { avg1: r2(Math.max(before, after)), cores: os.cpus().length, before: r2(before), after: r2(after) }, strict: true };
      };
      const power = powerInfo();
      let perf = await one();
      let firstP95 = null;
      // As verify does: a frame time fail is measured once more before it counts.
      if (!gl.software && frameTimeGate(perf, { strict: true }).level === 'fail') { firstP95 = frameTimeGate(perf, { strict: true }).p95; perf = await one(); }
      await runStep(ctx, { shot: `perf_${v.id}_${preset}` });
      const g = frameTimeGate(perf, { strict: true });
      const gpuMB = r1((perf.textureMB || 0) + (perf.renderbufferMB || 0));
      return {
        region: v.id, preset, dpr: P.dpr,
        cpuMs: perf.cpuMs ? { p50: r2(perf.cpuMs.p50), p95: r2(perf.cpuMs.p95) } : null,
        gpuMs: perf.gpuMs ? { p50: r2(perf.gpuMs.p50), p95: r2(perf.gpuMs.p95) } : null,
        gpuNote: perf.gpuNote || null,
        gpuCost: perf.gpuCost || null,
        rafP95: r2(perf.p95FrameMs), fps: r1(perf.avgFps),
        drawCalls: perf.drawCalls, triangles: perf.triangles, textureMB: r1(perf.textureMB), renderbufferMB: r1(perf.renderbufferMB), gpuMB,
        power: { source: power.source, batteryPct: power.batteryPct },
        // `atStart` is the 1 minute load when the row began (the gate: under `max`); avg1 is the larger of the window's ends, which
        // includes the browser's own work.
        load: { ...perf.load, atStart: lw.avg1, waitedSec: lw.waitedSec, underMax: lw.under, max: maxLoad, otherRuns: lw.others },
        gate: g.level, gateReason: g.reason, frameP95: r2(g.p95), bound: g.bound, firstP95: r2(firstP95), judged: !gl.software,
        consoleErrors: log.errors.length,
      };
    } finally {
      await withTimeout(page.close(), T.closeMs, 'page close').catch(() => {});
    }
  };

  const rows = [];
  let failure = null;
  try {
    views: for (const v of P.views) {
      if (want && !want.includes(v.id)) continue;
      for (const preset of presets) {
        const lw = await waitLoad(maxLoad, waitSec);
        const before = retries.length;
        let row;
        try {
          row = await retryOnce(async (attempt) => {
            if (attempt > 0 || !session.browser || !session.browser.isConnected()) await relaunch();
            return measureRow(v, preset, lw);
          }, { onRetry: noteRetry(`${v.id} ${preset}`) });
        } catch (e) {
          failure = `${firstLine(e)}${retries.length > before ? ' (after a retry on a fresh browser)' : ''}; ${loadLine(loadNow(), otherHarnessRuns())}`;
          break views;
        }
        if (retries.length > before) row.retries = retries.slice(before);
        row.over = overBudget(row);
        const br = baseRow(v.id, preset);
        if (br && typeof row.gpuCost?.ms === 'number') row.vsBase = { set: baseName, ms: br.gpuCost.ms, change: costChange(row.gpuCost.ms, br.gpuCost.ms) };
        rows.push(row);
        console.log(`  ${v.id.padEnd(15)} ${preset.padEnd(6)} cpu ${row.cpuMs?.p50 ?? '-'}/${row.cpuMs?.p95 ?? '-'} gpu ${row.gpuMs?.p50 ?? '-'}/${row.gpuMs?.p95 ?? '-'} cost ${row.gpuCost?.ms ?? row.gpuCost?.error ?? '-'} (spread ${row.gpuCost?.spread ?? '-'})${row.vsBase ? ` ${row.vsBase.change >= 0 ? '+' : ''}${Math.round(row.vsBase.change * 100)}% vs ${baseName}` : ''} rAF95 ${row.rafP95} ${row.fps} fps ${row.drawCalls} calls ${Math.round(row.triangles / 1000)}k tris ${row.textureMB} MB tex, ${row.power.source} ${row.power.batteryPct ?? '-'}%, load ${row.load.atStart} at start, ${row.load.avg1} in the window${row.load.underMax ? '' : ' (start OVER the max)'}${row.retries ? `, ${row.retries.length} retry` : ''} ${row.over.length ? `OVER: ${row.over.join('; ')}` : 'within budget'}`);
      }
    }
  } finally {
    await closeBrowser();
    await server.close();
  }
  if (failure) die(failure);
  const keep = prev.rows.filter((r) => !rows.some((x) => x.region === r.region && x.preset === r.preset));
  const order = (r) => P.views.findIndex((v) => v.id === r.region) * 10 + ['low', 'medium', 'high'].indexOf(r.preset);
  const all = [...keep, ...rows].sort((a, b) => order(a) - order(b));
  const doc = {
    set, commit: git('rev-parse --short HEAD') || null, dirty: !!git('status --porcelain'), measuredAt: nowISO(), gl: gl.renderer, software: gl.software,
    dpr: P.dpr, viewport: P.viewport, windowMs: P.windowMs, strict: true, maxLoad, cores: os.cpus().length,
    metric: 'gpuCost.ms: ms per frame at full clock (the frame drawn back to back between GPU syncs, slope of the median times at 8 and 40 draws, harness/bin/gpucost.mjs); gpuMs is the raw GPU timer at whatever clock the GPU chose',
    note: all.some((r) => !r.load.underMax) ? `some rows were measured over load ${maxLoad} (see load.atStart): the machine never got under it in ${waitSec} s` : `every row started under load ${maxLoad} (load.atStart; load.avg1 is the window and includes the browser itself)`,
    ...(retries.length ? { retries } : {}),
    budgets: PERF_BUDGET, rows: all,
  };
  writeJSON(outFile, doc);
  const over = all.filter((r) => r.over.length);
  console.log(`\nLOOKPROOF PERF ${set}: ${all.length} rows in ${rel(outFile)}; ${over.length} over a TECH budget${over.length ? ':' : ''}${retries.length ? `; ${retries.length} retry (see retries)` : ''}`);
  for (const r of over) console.log(`  ${r.region} ${r.preset}: ${r.over.join('; ')}`);
}

/** P2B-010 limits of a grade against the same shot without it: near black fraction (points) and mean luminance. */
export const GRADE_LIMITS = { dark: 0.05, mean: 0.03 };

/** Every grade key of a grades.json document: `time:<t>` for each default, then each override key. */
export function gradeKeys(doc) {
  return [...Object.keys(doc.times || {}).map((t) => `time:${t}`), ...Object.keys(doc.overrides || {}).filter((k) => !k.startsWith('_'))];
}

/**
 * The grade table (pure, for the test): for each grade key the shots of `graded` where it was on screen, each against the
 * same shot of `base` (no grade). Returns rows and the problems over `limits`.
 */
export function gradeTable(doc, base, graded, limits = GRADE_LIMITS) {
  const problems = [];
  const rows = [];
  for (const key of gradeKeys(doc)) {
    const shots = [];
    for (const [name, g] of Object.entries(graded.shots || {})) {
      if (g.grade !== key) continue;
      const b = base.shots?.[name];
      if (!b) {
        problems.push(`${key}: ${name} has no base shot`);
        continue;
      }
      const dDark = g.dark - b.dark;
      const dMean = g.mean - b.mean;
      const ok = Math.abs(dDark) <= limits.dark + 1e-9 && Math.abs(dMean) <= limits.mean + 1e-9;
      if (!ok) problems.push(`${key}: ${name} near black ${(b.dark * 100).toFixed(1)}% to ${(g.dark * 100).toFixed(1)}%, mean ${b.mean.toFixed(3)} to ${g.mean.toFixed(3)}`);
      shots.push({ name, baseMean: b.mean, mean: g.mean, dMean, baseDark: b.dark, dark: g.dark, dDark, ok });
    }
    const worst = (k) => shots.reduce((m, x) => (Math.abs(x[k]) > Math.abs(m) ? x[k] : m), 0);
    rows.push({ key, shots, worstDark: worst('dDark'), worstMean: worst('dMean'), ok: shots.every((x) => x.ok) });
  }
  const unknown = [...new Set(Object.values(graded.shots || {}).map((g) => g.grade).filter((k) => k && !gradeKeys(doc).includes(k)))];
  for (const k of unknown) problems.push(`shots with grade ${k}, which is not in grades.json`);
  return { rows, problems };
}

async function gradesRun() {
  const setName = String(args.set || 'grade_on');
  const baseName = String(args.base || 'grade_base');
  const shotBad = [];
  if (args.shoot) {
    const q = process.env.NEZUMI_QUERY;
    process.env.NEZUMI_QUERY = [q, 'grade=off'].filter(Boolean).join('&');
    shotBad.push(...(await runSet(baseName)).bad.map((n) => `${baseName}/${n}`));
    if (q === undefined) delete process.env.NEZUMI_QUERY;
    else process.env.NEZUMI_QUERY = q;
    args['no-build'] = true; // the same build for both sets
    shotBad.push(...(await runSet(setName)).bad.map((n) => `${setName}/${n}`));
  }
  const doc = readJSON(path.join(ROOT, 'src', 'data', 'grades.json'));
  const base = readJSON(path.join(resolveSet(baseName), 'shots.json'), null);
  const graded = readJSON(path.join(resolveSet(setName), 'shots.json'), null);
  if (!base || !graded) die(`--grades needs both sets (${baseName}, ${setName}): run with --shoot`);
  if (Object.values(base.shots).some((x) => x.grade)) die(`${baseName} was shot with a grade on (it must be the ?grade=off set)`);
  const { rows, problems } = gradeTable(doc, base, graded);
  console.log(`\nGRADES ${setName} vs ${baseName} (no grade, commit ${base.commit}${base.dirty ? ' dirty' : ''}, ${base.madeAt}); limits: near black ${GRADE_LIMITS.dark * 100} points, mean ${GRADE_LIMITS.mean}`);
  console.log(`  ${'grade'.padEnd(30)} ${'shot'.padEnd(30)} ${'mean'.padStart(14)} ${'d'.padStart(7)} ${'near black'.padStart(13)} ${'d'.padStart(7)}`);
  for (const r of rows) {
    if (!r.shots.length) {
      console.log(`  ${r.key.padEnd(30)} (no look_proof pose)`);
      continue;
    }
    for (const x of r.shots) console.log(`  ${r.key.padEnd(30)} ${x.name.padEnd(30)} ${`${x.baseMean.toFixed(3)} > ${x.mean.toFixed(3)}`.padStart(14)} ${(x.dMean >= 0 ? '+' : '') + x.dMean.toFixed(3)} ${`${(x.baseDark * 100).toFixed(1)} > ${(x.dark * 100).toFixed(1)}%`.padStart(13)} ${((x.dDark >= 0 ? '+' : '') + (x.dDark * 100).toFixed(1)).padStart(7)}${x.ok ? '' : '  OVER'}`);
  }
  console.log(`\nLOOKPROOF GRADES: ${problems.length ? `FAIL (${problems.length})\n  ${problems.join('\n  ')}` : 'OK'}`);
  if (shotBad.length) console.log(`  shots that failed the light check: ${shotBad.join(', ')}${args['ok-on-fail'] ? ' (--ok-on-fail: exit 0 for them)' : ''}`);
  if (problems.length) process.exit(1);
  return { bad: shotBad };
}

const args = parseArgs(process.argv.slice(2));
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (args.check) {
    const errs = validatePoses(loadPoses());
    console.log(errs.length ? `poses.json: ${errs.length} problem(s)\n  ${errs.join('\n  ')}` : 'poses.json: ok');
    process.exit(errs.length ? 1 : 0);
  }
  // P4-045: a shooting run exits 1 when a shot failed the light check (too dark, black block, unreadable); --ok-on-fail keeps 0.
  const shooting = args.grades ? gradesRun : args.set ? () => runSet(String(args.set)) : args.judge ? judgeRun : null;
  if (shooting) {
    const { bad } = await shooting();
    const code = exitCodeFor(bad, !!args['ok-on-fail']);
    if (code) console.log(`lookproof: exit 1, ${bad.length} shot(s) failed the light check (--ok-on-fail to exit 0)`);
    process.exit(code);
  } else if (args.sheet) await sheets();
  else if (args.diff) diff();
  else if (args.perf) await perfRun(String(args.perf));
  else {
    const lines = fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n');
    console.log(lines.slice(1, lines.findIndex((l, i) => i > 0 && !l.startsWith('//'))).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
  }
}
