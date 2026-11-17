// Server side of the dashboard Listening page (P7-307): the voice casting pilot. Served by dashboard.mjs.
//   GET  /listening            the page (harness/dashboard/listening.html)
//   GET  /api/listening        plan, auto checks, which files exist, saved picks, credit log totals
//   GET  /pilot-audio/<path>   an mp3 from assets_inbox/audio_pilot/voices (with Range, so phones can play and seek)
//   POST /api/voice-cast       { character, voiceId | none:true, note } saved to harness/data/voice_cast.json
import fs from 'node:fs';
import path from 'node:path';
import { R, H, readJSON, writeJSON, readJSONL, nowISO } from './lib.mjs';
import { buildCastEntry } from './elevenlabsLib.mjs';

const PLAN = H('data', 'voice_pilot.json');
const CAST = H('data', 'voice_cast.json');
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
  const credits = { calls: log.filter((r) => r.kind === 'tts' && r.ok).length, used: log.filter((r) => r.kind === 'tts' && r.ok).reduce((a, r) => a + (r.credits || 0), 0) };
  const cast = readJSON(CAST, { cast: {} }).cast || {};
  return { plan, files, cast, credits };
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
