// Shared helpers for harness scripts. Node built-ins only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { execSync, execFileSync } from 'node:child_process';

// NEZUMI_ROOT points the whole harness at a scratch copy (tests of ingest run in one); it is never set in normal use.
export const ROOT = process.env.NEZUMI_ROOT ? path.resolve(process.env.NEZUMI_ROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const H = (...p) => path.join(ROOT, 'harness', ...p);
export const R = (...p) => path.join(ROOT, ...p);

export const PATHS = {
  backlog: H('state', 'backlog.json'),
  state: H('state', 'state.json'),
  journal: H('state', 'journal.md'),
  decisions: H('state', 'decisions.md'),
  knowledge: H('state', 'knowledge.md'),
  inbox: H('state', 'inbox.jsonl'),
  inboxAcks: H('state', 'inbox_acks.jsonl'),
  // P2B-106: dashboard notices (push failures and similar), managed with harness/bin/notice.mjs.
  notices: H('state', 'notices.jsonl'),
  missionStatus: H('state', 'missions_status.json'),
  missions: H('data', 'missions.json'),
  regions: H('data', 'regions.json'),
  items: H('data', 'items.json'),
  reqAssets: H('requests', 'assets.json'),
  reqSfx: H('requests', 'sfx.json'),
  reqMusic: H('requests', 'music.json'),
  reqVoice: H('requests', 'voice.json'),
  reportLatest: H('reports', 'latest.json'),
  reportHistory: H('reports', 'history'),
  shots: H('reports', 'shots'),
  inboxDir: R('assets_inbox'),
  publicAssets: R('public', 'assets'),
  manifest: R('public', 'assets', 'manifest.json'),
};

export function readJSON(file, fallback = undefined) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { if (fallback !== undefined) return fallback; throw new Error(`Cannot read ${path.relative(ROOT, file)}: ${e.message}`); }
}

export function writeJSON(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

export function readJSONL(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

export function appendJSONL(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(obj) + '\n');
}

export function nowISO() { return new Date().toISOString(); }
export function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function appendJournal(line) {
  fs.mkdirSync(path.dirname(PATHS.journal), { recursive: true });
  fs.appendFileSync(PATHS.journal, `- ${stamp()} ${line.replace(/\s+/g, ' ').trim()}\n`);
}

export function git(cmd) {
  try { return execSync(`git ${cmd}`, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); }
  catch { return ''; }
}

// Parse "--flag value" and "--flag=value" plus positionals.
export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > 0) { out[a.slice(2, eq)] = a.slice(eq + 1); continue; }
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[key] = true;
      else { out[key] = next; i++; }
    } else out._.push(a);
  }
  return out;
}

// ---- asset request status (derived from files, never stored) ----
export function manifest() { return readJSON(PATHS.manifest, { images: {}, audio: {}, models: {} }); }
// The delivered file of an id, whichever kind it is: image, audio or rigged model.
export function manifestEntry(man, id) { return man.images?.[id] || man.audio?.[id] || man.models?.[id]; }
export function inboxFile(id) {
  if (!fs.existsSync(PATHS.inboxDir)) return null;
  const f = fs.readdirSync(PATHS.inboxDir).find((n) => n.startsWith(id + '.') && fs.statSync(path.join(PATHS.inboxDir, n)).isFile());
  return f ? path.join(PATHS.inboxDir, f) : null;
}
// waiting: nothing uploaded | received: uploaded, not processed yet | ready: in the game | redo: Claude asked for a new version
export function statusOf(id, req, man = manifest()) {
  const inMan = manifestEntry(man, id);
  if (req?.redo && (!inMan || Date.parse(inMan.ingestedAt || 0) < Date.parse(req.redo.at))) return inboxFile(id) ? 'received' : 'redo';
  if (inMan) return 'ready';
  if (inboxFile(id)) return 'received';
  return 'waiting';
}

// Lists: ids are comma-separated; free-text lists (acceptance criteria) are '|' separated.
export function splitList(v, sep = /[|,]/) {
  if (!v || v === true) return [];
  return String(v).split(sep).map((s) => s.trim()).filter(Boolean);
}

// Tiny lock so parallel agents (and the dashboard's ingest) do not lose writes to harness/requests/*.json.
const LOCK = path.join(ROOT, 'harness', 'state', '.requests.lock');
export function withLock(fn) {
  const start = Date.now();
  for (;;) {
    try { fs.mkdirSync(path.dirname(LOCK), { recursive: true }); fs.mkdirSync(LOCK); break; }
    catch {
      try { if (Date.now() - fs.statSync(LOCK).mtimeMs > 30000) fs.rmdirSync(LOCK); } catch { /* raced */ }
      if (Date.now() - start > 20000) throw new Error('requests lock busy for 20 s');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
  try { return fn(); } finally { try { fs.rmdirSync(LOCK); } catch { /* ok */ } }
}

/**
 * Content hash of the working tree as git would commit it (tracked plus untracked, ignored files left out), without
 * harness/reports, harness/state and assets_inbox. A builder's uncommitted tree and the verify snapshot of the commit
 * made from it give the same hash, so the verifier can reuse the builder's quick run (Anmol, 2026-10-09 speed-up).
 */
export function treeHash(root = ROOT) {
  const idx = path.join(os.tmpdir(), `nezumi-tree-${process.pid}-${Date.now()}.idx`);
  try {
    const env = { ...process.env, GIT_INDEX_FILE: idx };
    execFileSync('git', ['read-tree', 'HEAD'], { cwd: root, env, stdio: 'ignore' });
    execFileSync('git', ['add', '-A', '--', '.', ':!harness/reports', ':!harness/state', ':!assets_inbox'], { cwd: root, env, stdio: 'ignore' });
    // The verify snapshot's node_modules is a symlink git does not ignore. Excluded paths that are tracked stay at their HEAD version in the temp index; drop them so state commits do not change the hash.
    execFileSync('git', ['rm', '-r', '--cached', '-q', '--ignore-unmatch', 'harness/state', 'node_modules'], { cwd: root, env, stdio: 'ignore' });
    return execFileSync('git', ['write-tree'], { cwd: root, env, encoding: 'utf8' }).trim();
  } catch { return null; } finally { try { fs.unlinkSync(idx); } catch { /* none */ } }
}

// Power source and battery percent (macOS `pmset -g batt`), so a battery run, which throttles the GPU, is visible in a perf
// report (verify.mjs, lookproof.mjs).
export function powerInfo() {
  try {
    const out = execSync('pmset -g batt', { encoding: 'utf8', timeout: 4000 });
    const source = /'(.+?)'/.exec(out)?.[1] || 'unknown';
    const pct = /(\d+)%/.exec(out)?.[1];
    return { source, batteryPct: pct === undefined ? null : Number(pct) };
  } catch { return { source: 'unknown', batteryPct: null }; }
}
