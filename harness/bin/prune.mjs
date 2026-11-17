#!/usr/bin/env node
// Report retention (P7-310): harness/reports regrew to 100 GB (flakecheck, shots, per-task folders). This prunes it.
// Usage: node harness/bin/prune.mjs [--dry] [--root <dir>] [--all] [--quiet]
//   --dry         print what would be deleted (kept and deleted sizes), delete nothing
//   --root <dir>  a checkout or worktree to prune (default: this checkout)
//   --all         this checkout plus every .worktrees/* folder
// Only <root>/harness/reports is touched (git-ignored). ALWAYS kept: gate/, history/, latest.json, every file directly in
// reports/ (timings.json, pid and log files), fixtures/, and anything git tracks. For the rest a file is kept when it is
// newer than 2 days, belongs to the newest 3 runs of its flakecheck scenario, is named by latest.json or the newest
// history report, is one of the dashboard's recent shots (80 by first appearance, 10 by write time), or is one of the
// newest 5 sweep summaries (the dashboard frame time panel reads them).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MAIN_ROOT = path.resolve(HERE, '..', '..');
const DAY = 86400000;
export const KEEP_MS = 2 * DAY;
export const KEEP_RUNS = 3;
const DASH_BIRTH = 80;
const DASH_LIVE = 10;
const KEEP_SWEEPS = 5;

/** Top-level names (or files directly in reports/) that are never pruned. */
export function isAlwaysKept(rel) {
  return !rel.includes('/') || rel.startsWith('gate/') || rel.startsWith('history/') || rel.startsWith('fixtures/') || rel.startsWith('elevenlabs/');
}

/** Pure: which flakecheck run a file belongs to, or null. A run is one scenario (or mission) and its repeat number k. */
export function flakeRun(rel) {
  let m = /^flakecheck\/solo_shots_(.+?)\/r(\d+)\//.exec(rel);
  if (m) return { scenario: `solo:${m[1]}`, run: Number(m[2]) };
  m = /^flakecheck\/solo_(.+)_(\d+)\.json$/.exec(rel);
  if (m) return { scenario: `solo:${m[1]}`, run: Number(m[2]) };
  m = /^flakecheck\/mission_shots_(\d+)\//.exec(rel);
  if (m) return { scenario: 'mission_shots', run: Number(m[1]) };
  m = /^flakecheck\/mission_(.+)_(\d+)\.json$/.exec(rel);
  if (m) return { scenario: `mission:${m[1]}`, run: Number(m[2]) };
  return null;
}

/** Pure: `harness/reports/<rel>` paths named inside a report's JSON text. */
export function referencedPaths(text) {
  const out = new Set();
  for (const m of String(text).matchAll(/harness\/reports\/([^"\\\s,)]+)/g)) out.add(m[1].replace(/\/+$/, ''));
  return out;
}

/**
 * Pure keep rules. entries: [{ rel, size, mtimeMs, birthMs }] (rel is relative to harness/reports, forward slashes).
 * Returns { keep: entry[], del: entry[] }.
 */
export function planPrune(entries, { now = Date.now(), refs = new Set(), tracked = new Set(), keepMs = KEEP_MS, keepRuns = KEEP_RUNS } = {}) {
  const keepRel = new Set();
  // Dashboard lists: shotsList() (80 by first appearance) and liveShots() (10 by write time), art_ shots excluded.
  const shots = entries.filter((e) => /^shots\/[^/]+\.png$/.test(e.rel) && !e.rel.startsWith('shots/art_'));
  for (const e of [...shots].sort((a, b) => (b.birthMs || b.mtimeMs) - (a.birthMs || a.mtimeMs)).slice(0, DASH_BIRTH)) keepRel.add(e.rel);
  for (const e of [...shots].sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, DASH_LIVE)) keepRel.add(e.rel);
  // The dashboard perf panel reads the newest sweep summaries.
  const sweeps = entries.filter((e) => /^sweep\/[^/]+\.json$/.test(e.rel));
  for (const e of [...sweeps].sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, KEEP_SWEEPS)) keepRel.add(e.rel);
  // Newest N runs per flakecheck scenario, by the newest file of the run.
  const runs = new Map();
  for (const e of entries) {
    const r = flakeRun(e.rel);
    if (!r) continue;
    const key = `${r.scenario}#${r.run}`;
    const cur = runs.get(key) || { scenario: r.scenario, t: 0, files: [] };
    cur.t = Math.max(cur.t, e.mtimeMs);
    cur.files.push(e.rel);
    runs.set(key, cur);
  }
  const byScenario = new Map();
  for (const run of runs.values()) byScenario.set(run.scenario, [...(byScenario.get(run.scenario) || []), run]);
  for (const list of byScenario.values()) for (const run of list.sort((a, b) => b.t - a.t).slice(0, keepRuns)) for (const f of run.files) keepRel.add(f);
  const refList = [...refs];
  const keep = [];
  const del = [];
  for (const e of entries) {
    const kept = isAlwaysKept(e.rel) || tracked.has(e.rel) || now - e.mtimeMs < keepMs || keepRel.has(e.rel)
      || refList.some((r) => e.rel === r || e.rel.startsWith(`${r}/`));
    (kept ? keep : del).push(e);
  }
  return { keep, del };
}

function walk(dir, base, out) {
  let names;
  try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const d of names) {
    const full = path.join(dir, d.name);
    const rel = base ? `${base}/${d.name}` : d.name;
    if (d.isSymbolicLink()) continue;
    if (d.isDirectory()) walk(full, rel, out);
    else if (d.isFile()) {
      try { const st = fs.statSync(full); out.push({ rel, size: st.size, mtimeMs: st.mtimeMs, birthMs: st.birthtimeMs || st.mtimeMs }); } catch { /* vanished */ }
    }
  }
}

function newestHistory(reports) {
  try {
    const dir = path.join(reports, 'history');
    const f = fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort().pop();
    return f ? path.join(dir, f) : null;
  } catch { return null; }
}

function gitTracked(root) {
  try {
    const out = execFileSync('git', ['ls-files', '-z', '--', 'harness/reports'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return new Set(out.split('\0').filter(Boolean).map((p) => p.replace(/^harness\/reports\//, '')));
  } catch { return new Set(); }
}

function removeEmptyDirs(dir, isRoot = true) {
  let names;
  try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const d of names) if (d.isDirectory() && !d.isSymbolicLink()) removeEmptyDirs(path.join(dir, d.name), false);
  if (!isRoot) { try { fs.rmdirSync(dir); } catch { /* not empty */ } }
}

/** Prune one checkout. Returns { freedBytes, deleted, kept, keptBytes, delEntries }. */
export function pruneRoot(root, { dry = false, now = Date.now() } = {}) {
  const reports = path.join(root, 'harness', 'reports');
  const res = { root, freedBytes: 0, deleted: 0, kept: 0, keptBytes: 0, delEntries: [] };
  if (!fs.existsSync(reports)) return res;
  const entries = [];
  walk(reports, '', entries);
  const refs = new Set();
  for (const f of [path.join(reports, 'latest.json'), newestHistory(reports)]) {
    if (f) try { for (const r of referencedPaths(fs.readFileSync(f, 'utf8'))) refs.add(r); } catch { /* missing */ }
  }
  const { keep, del } = planPrune(entries, { now, refs, tracked: gitTracked(root) });
  res.kept = keep.length;
  res.keptBytes = keep.reduce((n, e) => n + e.size, 0);
  res.delEntries = del;
  for (const e of del) {
    if (!dry) { try { fs.unlinkSync(path.join(reports, e.rel)); } catch { continue; } }
    res.deleted++;
    res.freedBytes += e.size;
  }
  if (!dry && del.length) removeEmptyDirs(reports);
  return res;
}

/** Roots for --all: this checkout plus every .worktrees/* folder. */
export function allRoots(main = MAIN_ROOT) {
  const out = [main];
  try {
    for (const d of fs.readdirSync(path.join(main, '.worktrees'), { withFileTypes: true })) if (d.isDirectory()) out.push(path.join(main, '.worktrees', d.name));
  } catch { /* none */ }
  return out;
}

const mb = (n) => (n / 1048576).toFixed(n >= 1048576 * 10 ? 0 : 1);

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const dry = argv.includes('--dry');
  const quiet = argv.includes('--quiet');
  const ri = argv.indexOf('--root');
  const roots = argv.includes('--all') ? allRoots() : [ri >= 0 ? path.resolve(argv[ri + 1]) : MAIN_ROOT];
  let freed = 0;
  for (const root of roots) {
    const r = pruneRoot(root, { dry });
    freed += r.freedBytes;
    if (!quiet) console.log(`${path.relative(MAIN_ROOT, root) || '.'}: ${dry ? 'would delete' : 'deleted'} ${r.deleted} files (${mb(r.freedBytes)} MB), kept ${r.kept} files (${mb(r.keptBytes)} MB)`);
    if (dry && !quiet) {
      const per = new Map();
      for (const e of r.delEntries) { const top = e.rel.split('/')[0]; per.set(top, (per.get(top) || 0) + e.size); }
      for (const [k, v] of [...per].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`  delete ${k}  ${mb(v)} MB`);
    }
  }
  console.log(`prune: ${dry ? 'would free' : 'freed'} ${mb(freed)} MB`);
}
