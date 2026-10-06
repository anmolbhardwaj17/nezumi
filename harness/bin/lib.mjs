// Shared helpers for harness scripts. Node built-ins only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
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
export function manifest() { return readJSON(PATHS.manifest, { images: {}, audio: {} }); }
export function inboxFile(id) {
  if (!fs.existsSync(PATHS.inboxDir)) return null;
  const f = fs.readdirSync(PATHS.inboxDir).find((n) => n.startsWith(id + '.') && fs.statSync(path.join(PATHS.inboxDir, n)).isFile());
  return f ? path.join(PATHS.inboxDir, f) : null;
}
// waiting: nothing uploaded | received: uploaded, not processed yet | ready: in the game | redo: Claude asked for a new version
export function statusOf(id, req, man = manifest()) {
  const inMan = man.images?.[id] || man.audio?.[id];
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
