// ElevenLabs Voice Design (P7-345): text-to-voice design (previews), create (save a preview as a voice), delete, and the toon post process.
// Used by `elevenlabs.mjs design` and by the dashboard (listening.mjs). The key comes from .env only and every message is redacted.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { R, H, readJSON, writeJSON, appendJSONL, nowISO } from './lib.mjs';
import { analyzeFile } from './audiocheck.mjs';
import { parseEnv, redact, creditsRemaining, guardCall, isQuotaError, isBusyError, parseKeyCap, setKeyCap, buildDesignCall, previewFilePath, toonFilter, resolveToon, DEFAULT_TOON } from './elevenlabsLib.mjs';

const API = 'https://api.elevenlabs.io';
export const DESIGN_FILE = H('data', 'voice_design.json');
export const CAST_FILE = H('data', 'voice_cast.json');
export const CREDIT_LOG = H('reports', 'elevenlabs', 'credits.jsonl');
const CHECKS_FILE = R('assets_inbox', 'audio_pilot', 'voices', 'checks.json');
const PILOT_DIR = R('assets_inbox', 'audio_pilot', 'voices');

export function loadKey() {
  const env = parseEnv(fs.existsSync(R('.env')) ? fs.readFileSync(R('.env'), 'utf8') : '');
  setKeyCap(parseKeyCap(env));
  return env.ELEVENLABS_API_KEY || '';
}

export function makeClient(key = loadKey()) {
  if (!key) throw new Error('No ELEVENLABS_API_KEY in .env.');
  const clean = (s) => redact(s, key);
  async function api(method, p, { body, query } = {}) {
    const res = await fetch(API + p + (query ? `?${new URLSearchParams(query)}` : ''), { method, headers: { 'xi-api-key': key, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, ok: res.ok, json, headers: res.headers };
  }
  const subscription = async () => { const r = await api('GET', '/v1/user/subscription'); if (!r.ok) throw new Error(`Cannot read the subscription (HTTP ${r.status}).`); return r.json; };
  /** The raw Response (no JSON parse), for audio bodies and headers. */
  const fetchRaw = (method, p, body) => fetch(API + p, { method, headers: { 'xi-api-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { api, subscription, clean, fetchRaw };
}

/** Credits this tool logged (tts and design). The subscription count can lag, so the larger of the two counts. */
export function ledgerTotal() {
  try { return fs.readFileSync(CREDIT_LOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => (r.kind === 'tts' || r.kind === 'design') && r.ok).reduce((a, r) => a + (r.credits || 0), 0); } catch { return 0; }
}
export const withLedger = (sub) => ({ ...sub, character_count: Math.max(Number(sub.character_count) || 0, ledgerTotal()) });
export const logCredit = (row) => appendJSONL(CREDIT_LOG, { ts: nowISO(), ...row });

/** Run ffmpeg to make a toon copy. Throws when ffmpeg fails. */
export function applyToon(inFile, outFile, settings) {
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const r = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', inFile, '-af', toonFilter(settings), '-b:a', '128k', outFile], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg toon failed: ${String(r.stderr).slice(0, 200)}`);
}

/**
 * Design previews for one character. Returns { previews:[{id,n,seed,duration,files}], credits, text } or throws.
 * Saves raw, light and strong files per preview, records them in voice_design.json under outputs.<character>.
 */
export async function designCharacter(client, design, character, { maxCredits = 1500, usedThisRun = 0, say = console.log, replace = true } = {}) {
  const call = buildDesignCall(design, character);
  const sub = await client.subscription(); // before EVERY call
  const g = guardCall(withLedger(sub), call.credits, { usedThisRun, maxCredits });
  if (!g.ok) throw Object.assign(new Error(`guard: ${g.reason}`), { guard: true });
  let res;
  for (let attempt = 0; attempt < 3; attempt++) {
    res = await client.api('POST', '/v1/text-to-voice/design', { body: call.body, query: { output_format: 'mp3_44100_128' } });
    if (res.ok) break;
    if ((res.status === 409 || isBusyError(res.status, res.json)) && attempt < 2) { await new Promise((r) => setTimeout(r, 4000)); continue; }
    break;
  }
  if (!res.ok) {
    logCredit({ kind: 'design', character, credits: 0, ok: false, status: res.status, error: client.clean(JSON.stringify(res.json).slice(0, 300)) });
    const e = new Error(`design failed for ${character}: HTTP ${res.status} ${client.clean(JSON.stringify(res.json).slice(0, 300))}`);
    e.quota = isQuotaError(res.status, res.json);
    const st = res.json && res.json.detail && res.json.detail.status;
    if (res.status === 401 && st === 'missing_permissions') { e.permission = true; e.message = `The API key is missing a permission: ${client.clean(String(res.json.detail.message || ''))} Turn it on for the key at elevenlabs.io (Developers, API keys), then rerun. No credits were used.`; }
    throw e;
  }
  const previews = (res.json && res.json.previews) || [];
  const cost = Number(res.headers.get('character-cost'));
  const tool = design.toon || DEFAULT_TOON;
  design.outputs = design.outputs || {};
  const prior = replace ? [] : design.outputs[character] || [];
  const start = prior.length;
  const rows = [];
  previews.forEach((p, i) => {
    const n = start + i + 1;
    const raw = previewFilePath(character, n, 'raw');
    fs.mkdirSync(path.dirname(R(raw)), { recursive: true });
    fs.writeFileSync(R(raw), Buffer.from(p.audio_base_64, 'base64'));
    const files = { raw };
    if (!(design.characters[character] || {}).noToon) for (const level of ['light', 'strong']) { files[level] = previewFilePath(character, n, level); applyToon(R(raw), R(files[level]), tool[level]); }
    rows.push({ n, id: p.generated_voice_id, duration: p.duration_secs, language: p.language || null, seed: call.body.seed ?? null, files, at: nowISO() });
  });
  design.outputs[character] = [...prior, ...rows];
  design.credits = design.credits || {};
  const checks = readJSON(CHECKS_FILE, {});
  for (const row of rows) for (const f of Object.values(row.files)) checks[path.relative(PILOT_DIR, R(f))] = analyzeFile(R(f));
  writeJSON(CHECKS_FILE, checks);
  const credits = Number.isFinite(cost) && cost > 0 ? cost : call.credits;
  logCredit({ kind: 'design', character, model: call.body.model_id, chars: call.chars, previews: rows.length, credits, headerCost: Number.isFinite(cost) ? cost : null, balanceBefore: g.remaining, ok: true });
  writeJSON(DESIGN_FILE, design);
  say(`  ok ${character}: ${rows.length} previews, ${credits} credits`);
  return { previews: rows, credits, text: res.json.text };
}

/**
 * Round 3 (P7-349): previews from existing Voice Library voices (Kobu and the pups, because Voice Design refuses child-like voices).
 * One text-to-speech call per candidate voice, then the same raw, light and strong files as a designed preview.
 * The library voice is used by its id and is not added to the account (no voice slot).
 */
export async function libraryCharacter(client, design, character, { maxCredits = 300, usedThisRun = 0, say = console.log } = {}) {
  const c = design.characters[character];
  const text = String(c.libraryText || '');
  if (!c.libraryVoices || !c.libraryVoices.length || text.length < 20) throw new Error(`${character}: no library voices or no text`);
  const tool = design.toon || DEFAULT_TOON;
  const rows = []; let credits = 0;
  design.outputs = design.outputs || {};
  for (const [i, v] of c.libraryVoices.entries()) {
    const n = i + 1;
    const sub = await client.subscription(); // before EVERY call
    const g = guardCall(withLedger(sub), text.length, { usedThisRun: usedThisRun + credits, maxCredits });
    if (!g.ok) throw Object.assign(new Error(`guard: ${g.reason}`), { guard: true });
    const res = await fetch(`${API}/v1/text-to-speech/${v.voiceId}?output_format=mp3_44100_128`, { method: 'POST', headers: { 'xi-api-key': loadKey(), 'Content-Type': 'application/json' }, body: JSON.stringify({ text, model_id: 'eleven_v3', voice_settings: { stability: 0.5, similarity_boost: 0.75 } }) });
    if (!res.ok) {
      const t = client.clean(String(await res.text()).slice(0, 300));
      logCredit({ kind: 'tts', character, voice: v.name, credits: 0, ok: false, status: res.status, error: t });
      const e = new Error(`library voice ${v.name} failed: HTTP ${res.status} ${t}`); e.quota = res.status === 401 || res.status === 402; throw e;
    }
    const cost = Number(res.headers.get('character-cost')) || text.length;
    const raw = previewFilePath(character, n, 'raw');
    fs.mkdirSync(path.dirname(R(raw)), { recursive: true });
    fs.writeFileSync(R(raw), Buffer.from(await res.arrayBuffer()));
    const files = { raw };
    for (const level of ['light', 'strong']) { files[level] = previewFilePath(character, n, level); applyToon(R(raw), R(files[level]), tool[level]); }
    const a = analyzeFile(R(raw));
    rows.push({ n, id: v.voiceId, library: true, name: v.name, publicOwnerId: v.publicOwnerId, duration: a.durationSec ?? null, files, at: nowISO() });
    credits += cost;
    logCredit({ kind: 'tts', character, voice: v.name, voiceId: v.voiceId, chars: text.length, credits: cost, balanceBefore: g.remaining, ok: true, file: raw });
    say(`  ok ${character} ${v.name}: ${cost} credits`);
  }
  design.outputs[character] = rows;
  const checks = readJSON(CHECKS_FILE, {});
  for (const row of rows) for (const f of Object.values(row.files)) checks[path.relative(PILOT_DIR, R(f))] = analyzeFile(R(f));
  writeJSON(CHECKS_FILE, checks);
  writeJSON(DESIGN_FILE, design);
  return { previews: rows, credits };
}

/** Save one preview as a voice in the account. Checks the free voice slots first. */
export async function createVoice(client, { name, description, generatedVoiceId, labels }) {
  const sub = await client.subscription();
  if ((Number(sub.voice_slots_used) || 0) >= (Number(sub.voice_limit) || 0)) throw new Error(`All ${sub.voice_limit} voice slots are in use. Remove a voice first.`);
  let r;
  for (let attempt = 0; attempt < 3; attempt++) {
    r = await client.api('POST', '/v1/text-to-voice', { body: { voice_name: name.slice(0, 60), voice_description: String(description).slice(0, 1000), generated_voice_id: generatedVoiceId, ...(labels ? { labels } : {}) } });
    if (r.ok || r.status !== 409) break;
    await new Promise((x) => setTimeout(x, 3000));
  }
  if (!r.ok) throw new Error(`Create voice failed (HTTP ${r.status}): ${client.clean(JSON.stringify(r.json).slice(0, 300))}`);
  logCredit({ kind: 'voice-create', name, voiceId: r.json.voice_id, credits: 0, ok: true });
  return { voice_id: r.json.voice_id, name };
}

export async function deleteVoice(client, voiceId) {
  const r = await client.api('DELETE', `/v1/voices/${encodeURIComponent(voiceId)}`);
  if (!r.ok && r.status !== 404) throw new Error(`Delete voice failed (HTTP ${r.status})`);
  logCredit({ kind: 'voice-delete', voiceId, credits: 0, ok: true });
  return true;
}

export { resolveToon, creditsRemaining };
