// Server side of the dashboard Listening page (P7-307): the voice casting pilot. Served by dashboard.mjs.
//   GET  /listening            the page (harness/dashboard/listening.html)
//   GET  /api/listening        plan, auto checks, which files exist, saved picks, credit log totals
//   GET  /pilot-audio/<path>   an mp3 from assets_inbox/audio_pilot/voices (with Range, so phones can play and seek)
//   POST /api/voice-cast       { character, voiceId | none:true, note } saved to harness/data/voice_cast.json
//   POST /api/voice-design-pick   (P7-345) { character, previewId, toon:'none'|'light'|'strong', confirm:true, note } creates the picked designed
//                              voice in the ElevenLabs account, then writes voice_id, design prompt and toon settings to voice_cast.json;
//                              { character, none:true } records "none fits" with no API call
//   POST /api/voice-design-remove { character } deletes that designed voice from the account and removes the entry
import fs from 'node:fs';
import path from 'node:path';
import { R, H, readJSON, writeJSON, readJSONL, nowISO } from './lib.mjs';
import { buildCastEntry, buildDesignCastEntry, DEFAULT_TOON } from './elevenlabsLib.mjs';
import { makeClient, createVoice, deleteVoice } from './elevenlabsDesign.mjs';

const PLAN = H('data', 'voice_pilot.json');
const CAST = H('data', 'voice_cast.json');
const DESIGN = H('data', 'voice_design.json');
const AUDIO_ROOT = R('assets_inbox', 'audio_pilot', 'voices');
const CREDIT_LOG = H('reports', 'elevenlabs', 'credits.jsonl');
const CAST_DOC = 'Voice cast picked by Anmol on the dashboard Listening page (P7-307). character -> voice_id, name, model and settings. Only premade and Voice Library voices.';

export function listeningState() {
  const plan = readJSON(PLAN, null);
  if (!plan) return { error: 'No plan yet (harness/data/voice_pilot.json).' };
  const checks = readJSON(path.join(AUDIO_ROOT, 'checks.json'), {});
  const files = {};
  for (const [ch, c] of Object.entries(plan.characters)) {
    for (const v of c.candidates) {
      for (const l of c.lines) {
        const rel = `${ch}/${v.name.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}_${l.kind}.mp3`;
        if (fs.existsSync(path.join(AUDIO_ROOT, rel))) files[`${ch}|${v.voiceId}|${l.kind}`] = { rel, check: checks[rel] || null };
      }
    }
  }
  const log = readJSONL(CREDIT_LOG);
  const paid = log.filter((r) => (r.kind === 'tts' || r.kind === 'design') && r.ok);
  const credits = { calls: paid.length, used: paid.reduce((a, r) => a + (r.credits || 0), 0) };
  const cast = readJSON(CAST, { cast: {} }).cast || {};
  return { plan, files, cast, credits, design: designState(checks) };
}

/** Round 2 (P7-345): per character, the design prompt, the sample text and each preview with its raw, light and strong files. */
function designState(checks) {
  const d = readJSON(DESIGN, null);
  if (!d) return null;
  const characters = {};
  for (const [ch, c] of Object.entries(d.characters || {})) {
    const previews = ((d.outputs || {})[ch] || []).map((p) => {
      const files = {};
      for (const [kind, f] of Object.entries(p.files || {})) {
        const rel = path.relative(AUDIO_ROOT, R(f));
        if (fs.existsSync(path.join(AUDIO_ROOT, rel))) files[kind] = { rel, check: checks[rel] || null };
      }
      return { n: p.n, id: p.id, duration: p.duration, files };
    });
    characters[ch] = { name: c.name, prompt: c.prompt, sampleText: c.sampleText, previews };
  }
  return { model: d.model, toon: d.toon || DEFAULT_TOON, characters };
}

export function saveCast(body) {
  const plan = readJSON(PLAN);
  const entry = buildCastEntry(plan, String(body.character || ''), body, nowISO());
  const cur = readJSON(CAST, { _doc: CAST_DOC, cast: {} });
  cur._doc = CAST_DOC;
  cur.cast = { ...(cur.cast || {}), [entry.character]: entry };
  writeJSON(CAST, cur);
  return entry;
}

/** Serve one mp3 with Range support. Returns false when the path is not a file under the pilot folder. */
export function serveAudio(req, res, rel) {
  const clean = path.normalize(decodeURIComponent(rel)).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '');
  const f = path.join(AUDIO_ROOT, clean);
  if (!f.startsWith(AUDIO_ROOT + path.sep) || !f.endsWith('.mp3') || !fs.existsSync(f) || !fs.statSync(f).isFile()) return false;
  const size = fs.statSync(f).size;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  const base = { 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  if (m && (m[1] || m[2])) {
    let start = m[1] ? Number(m[1]) : size - Number(m[2]);
    let end = m[1] && m[2] ? Number(m[2]) : size - 1;
    start = Math.max(0, start); end = Math.min(size - 1, end);
    if (start > end) { res.writeHead(416, { ...base, 'Content-Range': `bytes */${size}` }); res.end(); return true; }
    res.writeHead(206, { ...base, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    fs.createReadStream(f, { start, end }).pipe(res);
    return true;
  }
  res.writeHead(200, { ...base, 'Content-Length': size });
  fs.createReadStream(f).pipe(res);
  return true;
}

const DESIGN_DOC_CAST = CAST_DOC + ' Round 2 entries (round: 2, designed: true) are voices made with ElevenLabs Voice Design: they carry the design prompt, seed and toon settings.';

function writeCast(entry) {
  const cur = readJSON(CAST, { _doc: CAST_DOC, cast: {} });
  cur._doc = DESIGN_DOC_CAST;
  cur.cast = { ...(cur.cast || {}), [entry.character]: entry };
  writeJSON(CAST, cur);
}

/** Save a round 2 pick. Creates the voice in the account first (needs body.confirm === true). `client` is injectable for tests. */
export async function saveDesignPick(body, client = null) {
  const design = readJSON(DESIGN);
  const character = String((body && body.character) || '');
  if (body && body.none) { const e = buildDesignCastEntry(design, character, body, null, nowISO()); writeCast(e); return e; }
  if (!body || body.confirm !== true) throw new Error('Confirm first: saving creates the voice in your ElevenLabs account and uses one of the voice slots.');
  const prev = ((design.outputs || {})[character] || []).find((p) => p.id === body.previewId);
  buildDesignCastEntry(design, character, body, { voice_id: 'check' }, nowISO()); // validates the preview and toon before any API call
  if (!prev) throw new Error('Unknown preview.');
  const cast = readJSON(CAST, { cast: {} }).cast || {};
  const old = cast[character];
  const c = client || makeClient();
  if (old && old.designed && old.voice_id) await deleteVoice(c, old.voice_id); // one voice per character: replace the old one
  const name = `nezumi_${character}`;
  const voice = await createVoice(c, { name, description: design.characters[character].prompt, generatedVoiceId: prev.id, labels: { project: 'nezumi', character } });
  const entry = buildDesignCastEntry(design, character, body, { voice_id: voice.voice_id, name }, nowISO());
  writeCast(entry);
  return entry;
}

/** Delete the designed voice of one character from the account and drop its entry. */
export async function removeDesignPick(body, client = null) {
  const character = String((body && body.character) || '');
  const cur = readJSON(CAST, { _doc: CAST_DOC, cast: {} });
  const e = (cur.cast || {})[character];
  if (!e) throw new Error(`no saved pick for ${character}`);
  if (e.designed && e.voice_id) await deleteVoice(client || makeClient(), e.voice_id);
  delete cur.cast[character];
  writeJSON(CAST, cur);
  return { character, removed: true };
}
