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

/**
 * Per character: who they are, the sample text and each option with its raw, light ("more cartoon") and strong files.
 * Round 3 (P7-349) adds who, covers (every speaker the voice is used for), library options and noToon (humans).
 * `finished` is the locked main cast with one sample file each.
 */
function designState(checks) {
  const d = readJSON(DESIGN, null);
  if (!d) return null;
  const rel = (f) => path.relative(AUDIO_ROOT, R(f));
  const ok = (r) => fs.existsSync(path.join(AUDIO_ROOT, r));
  const characters = {};
  for (const [ch, c] of Object.entries(d.characters || {})) {
    const previews = ((d.outputs || {})[ch] || []).map((p) => {
      const files = {};
      for (const [kind, f] of Object.entries(p.files || {})) {
        const r = rel(f);
        if (ok(r)) files[kind] = { rel: r, check: checks[r] || null };
      }
      return { n: p.n, id: p.id, name: p.name || null, library: !!p.library, duration: p.duration, files };
    });
    characters[ch] = { name: c.name, who: c.who || '', round: c.round || 2, covers: c.covers || [], lineCount: c.lineCount || 0, group: !!c.group, noToon: !!c.noToon, library: !!c.library, blocked: c.blocked || '', prompt: c.prompt, sampleText: c.libraryText || c.sampleText, previews };
  }
  const cast = readJSON(CAST, { cast: {} }).cast || {};
  const finished = [];
  for (const [ch, e] of Object.entries(cast)) {
    if (!e || e.none || !(d.characters || {})[ch] || (d.characters[ch].round || 2) !== 2) continue;
    const prev = ((d.outputs || {})[ch] || []).find((p) => p.id === e.preview_id);
    if (!prev) continue;
    const lvl = e.toon && e.toon.level;
    let f = lvl === 'light' || lvl === 'strong' ? prev.files[lvl] : prev.files.raw;
    if (lvl === 'custom' && e.toon.tempo) { const alt = f && f.replace(/raw\.mp3$/, `slow${Math.round(e.toon.tempo * 100)}.mp3`); if (alt && ok(rel(alt))) f = alt; }
    const r = f ? rel(f) : null;
    finished.push({ character: ch, name: d.characters[ch].name, note: lvl === 'light' ? 'a little more cartoon' : lvl === 'strong' ? 'strong cartoon' : lvl === 'custom' ? 'slowed a little' : 'natural', rel: r && ok(r) ? r : null });
  }
  return { model: d.model, toon: d.toon || DEFAULT_TOON, characters, finished };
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

const coversOf = (design, character) => ((design.characters[character] || {}).covers || []).map((x) => String(x).split(' ')[0]);

/** Save a round 2 or 3 pick. Creates the voice in the account first (needs body.confirm === true). `client` is injectable for tests. */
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
  const covers = coversOf(design, character);
  if (prev.library) { // a Voice Library voice: used by its id, no voice slot, no API call
    if (old && old.designed && old.voice_id) await deleteVoice(client || makeClient(), old.voice_id);
    const entry = { ...buildDesignCastEntry(design, character, body, { voice_id: prev.id, name: prev.name }, nowISO()), round: 3, designed: false, source: 'library', publicOwnerId: prev.publicOwnerId || null, library_name: prev.name, covers };
    delete entry.design_prompt; delete entry.design_model;
    writeCast(entry);
    return entry;
  }
  const c = client || makeClient();
  if (old && old.designed && old.voice_id) await deleteVoice(c, old.voice_id); // one voice per character: replace the old one
  const name = `nezumi_${character}`;
  const voice = await createVoice(c, { name, description: design.characters[character].prompt, generatedVoiceId: prev.id, labels: { project: 'nezumi', character } });
  const entry = { ...buildDesignCastEntry(design, character, body, { voice_id: voice.voice_id, name }, nowISO()), round: design.characters[character].round || 2, covers };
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
