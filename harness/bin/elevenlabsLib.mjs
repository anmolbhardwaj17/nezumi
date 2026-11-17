// Pure helpers for harness/bin/elevenlabs.mjs (P7-307). No network, no file writes: everything here is unit tested.
import path from 'node:path';

// Floor Anmol set: never let the account drop below this many credits (the key itself has a 9000 cap on a 10000 account).
export const CREDIT_FLOOR = 1000;
export const KEY_CAP = 9000;

/** The key's own credit cap lives in ElevenLabs; the tool mirrors it. Set `ELEVENLABS_KEY_CAP=70000` in .env (default 9000). */
export const settings = { keyCap: KEY_CAP };
export function parseKeyCap(env) {
  const n = Number(env && env.ELEVENLABS_KEY_CAP);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : KEY_CAP;
}
export const setKeyCap = (n) => { settings.keyCap = n; return n; };

/** Parse a .env file body. Returns a plain object; never logs. */
export function parseEnv(text) {
  const out = {};
  for (const raw of String(text).split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 1) continue;
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[line.slice(0, i).trim()] = v;
  }
  return out;
}

/** Replace every occurrence of the secret (and its first 8 characters) in a string. */
export function redact(text, secret) {
  let s = String(text);
  if (secret && secret.length >= 8) {
    s = s.split(secret).join('<key>');
    s = s.split(secret.slice(0, 8)).join('<key>');
  }
  return s;
}

export const slug = (s) => String(s).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

/** assets_inbox/audio_pilot/voices/<character>/<voiceName>_<lineKind>.mp3 (relative to the repo root). */
export function voiceFilePath(character, voiceName, lineKind) {
  return path.join('assets_inbox', 'audio_pilot', 'voices', slug(character), `${slug(voiceName)}_${slug(lineKind)}.mp3`);
}

/** The text sent to the model: audio tag first, then the line. */
export const spokenText = (line) => (line.tag ? `${line.tag} ${line.text}` : line.text);

/**
 * Flatten the plan into one call per candidate voice per line.
 * Each call: { kind:'tts', character, voice, voiceId, source, publicOwnerId, lineKind, lineId, text, chars, rate, credits, file }.
 * Credits = characters x the voice's rate (library voices can carry a rate above 1; the pilot only uses rate 1).
 */
export function buildCalls(plan, only) {
  const calls = [];
  for (const [character, c] of Object.entries(plan.characters || {})) {
    if (only && only.length && !only.includes(character)) continue;
    for (const cand of c.candidates || []) {
      for (const line of c.lines || []) {
        const text = spokenText(line);
        const rate = cand.rate || 1;
        calls.push({
          kind: 'tts', character, voice: cand.name, voiceId: cand.voiceId, source: cand.source, publicOwnerId: cand.publicOwnerId || null,
          lineKind: line.kind, lineId: line.id, text, chars: text.length, rate, credits: Math.ceil(text.length * rate),
          file: voiceFilePath(character, cand.name, line.kind),
        });
      }
    }
  }
  return calls;
}

export const totalCredits = (calls) => calls.reduce((a, c) => a + c.credits, 0);

/** Credits left under both limits: the account's own and Anmol's key cap. */
export function creditsRemaining(sub, keyCap = settings.keyCap) {
  const count = Number(sub.character_count) || 0;
  return Math.min((Number(sub.character_limit) || 0) - count, keyCap - count);
}

/**
 * The guard that runs before EVERY call. Returns { ok, remaining, after, reason }.
 * Stops when fewer than `floor` credits of the ACCOUNT would remain after this call, when the key's cap would be passed,
 * or when a run budget is used up.
 */
export function guardCall(sub, cost, { floor = CREDIT_FLOOR, usedThisRun = 0, maxCredits = Infinity, keyCap = settings.keyCap } = {}) {
  const count = Number(sub.character_count) || 0;
  const accountLeft = (Number(sub.character_limit) || 0) - count;
  const remaining = creditsRemaining(sub, keyCap);
  const after = accountLeft - cost;
  if (after < floor) return { ok: false, remaining, after, reason: `only ${accountLeft} credits left in the account; this call costs ${cost}; the floor is ${floor}` };
  if (count + cost > keyCap) return { ok: false, remaining, after, reason: `the key cap of ${keyCap} credits would be passed (${count} used, call costs ${cost})` };
  if (usedThisRun + cost > maxCredits) return { ok: false, remaining, after, reason: `run budget of ${maxCredits} credits would be passed (${usedThisRun} used, call costs ${cost})` };
  return { ok: true, remaining, after, reason: '' };
}

/** Is this API error body a quota or limit error that should end the run cleanly? */
export function isQuotaError(status, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body || {});
  const detail = (body && typeof body === 'object' && body.detail) || {};
  const st = String((detail && detail.status) || '');
  if (/quota|limit_exceeded|insufficient|credit|payment|billing/i.test(st)) return true;
  if (status === 401 && /quota|limit|credit/i.test(text)) return true;
  if (status === 402) return true;
  return false;
}

/** 429 that is only about concurrency (retry after a pause), not quota. */
export const isBusyError = (status, body) => status === 429 && !isQuotaError(status, body);

// ---------------------------------------------------------------- audio checks (ffmpeg output parsing)

/** Parse the ffmpeg `ebur128=peak=true` summary and `silencedetect` lines. totalSec comes from ffprobe. */
export function parseFfmpegChecks(stderr, totalSec) {
  const s = String(stderr);
  const summary = s.includes('Summary:') ? s.slice(s.lastIndexOf('Summary:')) : s;
  const lufs = /I:\s+(-?[\d.]+)\s+LUFS/.exec(summary);
  const peak = /True peak:[\s\S]*?Peak:\s+(-?[\d.]+)\s+dBFS/.exec(summary);
  const silences = [];
  let open = null;
  for (const line of s.split('\n')) {
    const a = /silence_start:\s*(-?[\d.]+)/.exec(line);
    if (a) { open = Number(a[1]); continue; }
    const b = /silence_end:\s*(-?[\d.]+)\s*\|\s*silence_duration:\s*([\d.]+)/.exec(line);
    if (b) { silences.push({ start: open === null ? Number(b[1]) - Number(b[2]) : open, end: Number(b[1]) }); open = null; }
  }
  if (open !== null) silences.push({ start: open, end: totalSec });
  let leading = 0;
  let trailing = 0;
  for (const z of silences) {
    if (z.start <= 0.05) leading = Math.max(leading, z.end - Math.max(0, z.start));
    if (totalSec - z.end <= 0.05) trailing = Math.max(trailing, z.end - z.start);
  }
  const num = (m) => (m ? Number(m[1]) : null);
  return { lufs: num(lufs), truePeakDb: num(peak), leadingSilenceSec: round(leading), trailingSilenceSec: round(trailing) };
}

const round = (n) => Math.round(n * 100) / 100;

/** Turn measurements into a verdict. fail = unusable, warn = Anmol should know. */
export function judgeAudio(m) {
  const fail = [];
  const warn = [];
  if (!m || m.durationSec == null) return { verdict: 'fail', flags: ['unreadable file'] };
  if (m.durationSec < 0.3) fail.push(`too short (${m.durationSec}s)`);
  if (m.durationSec > 25) fail.push(`too long (${m.durationSec}s)`);
  if (m.truePeakDb != null && m.truePeakDb >= -0.1) fail.push(`clipping (peak ${m.truePeakDb} dB)`);
  else if (m.truePeakDb != null && m.truePeakDb > -1) warn.push(`hot peak (${m.truePeakDb} dB)`);
  if (m.lufs != null && m.lufs < -35) fail.push(`nearly silent (${m.lufs} LUFS)`);
  else if (m.lufs != null && (m.lufs < -28 || m.lufs > -12)) warn.push(`loudness ${m.lufs} LUFS is far from the usual -24 to -14`);
  if (m.leadingSilenceSec > 0.8) warn.push(`long lead-in silence (${m.leadingSilenceSec}s)`);
  if (m.trailingSilenceSec > 1.5) warn.push(`long tail silence (${m.trailingSilenceSec}s)`);
  return { verdict: fail.length ? 'fail' : warn.length ? 'warn' : 'pass', flags: [...fail, ...warn] };
}

// ---------------------------------------------------------------- voice cast picks (written by the dashboard)

/**
 * Validate and normalise a pick body from the Listening page. Returns the cast entry.
 * A pick is either a voice (voiceId from the plan) or none:true. The plan decides name, model and settings, so a bad client cannot invent a voice.
 */
export function buildCastEntry(plan, character, body, nowIso) {
  const c = (plan.characters || {})[character];
  if (!c) throw new Error(`unknown character ${character}`);
  const note = String((body && body.note) || '').trim().slice(0, 600);
  if (body && body.none) return { character, none: true, note, at: nowIso };
  const cand = (c.candidates || []).find((x) => x.voiceId === (body && body.voiceId));
  if (!cand) throw new Error(`voice ${body && body.voiceId} is not a candidate for ${character}`);
  return {
    character, none: false, voice_id: cand.voiceId, name: cand.name, source: cand.source, publicOwnerId: cand.publicOwnerId || null,
    model: plan.model, settings: { ...plan.voiceSettings }, note, at: nowIso,
  };
}

// ---------------------------------------------------------------- voice design (P7-345)

export const DESIGN_MODEL = 'eleven_ttv_v3';
export const DESIGN_TEXT_MIN = 100;
export const DESIGN_TEXT_MAX = 1000;
export const DEFAULT_TOON = { light: { semitones: 3, tempo: 1.15 }, strong: { semitones: 5, tempo: 1.2 } };

/**
 * ffmpeg audio filter that raises the pitch by `semitones` and makes the clip `tempo` times faster overall (2 means half as long).
 * asetrate moves pitch and speed together, atempo then takes back the extra speed so the total speed is exactly `tempo`.
 */
export function toonFilter({ semitones = 0, tempo = 1 }, sampleRate = 44100) {
  const ratio = 2 ** (semitones / 12);
  const at = tempo / ratio;
  if (!(at >= 0.5 && at <= 2)) throw new Error(`toon settings out of range (semitones ${semitones}, tempo ${tempo})`);
  return `asetrate=${Math.round(sampleRate * ratio)},aresample=${sampleRate},atempo=${at.toFixed(4)}`;
}

/** A toon level name ('none', 'light', 'strong') or a { semitones, tempo } object to settings. Returns null for none. */
export function resolveToon(toon, levels = DEFAULT_TOON) {
  if (!toon || toon === 'none') return null;
  if (typeof toon === 'string') { if (!levels[toon]) throw new Error(`unknown toon level ${toon}`); return { level: toon, ...levels[toon] }; }
  const s = Number(toon.semitones); const t = Number(toon.tempo);
  if (!Number.isFinite(s) || !Number.isFinite(t) || Math.abs(s) > 12 || t < 0.7 || t > 1.6) throw new Error('toon settings out of range');
  return { level: toon.level || 'custom', semitones: s, tempo: t };
}

/** assets_inbox/audio_pilot/voices/design/<character>/preview_<n>_<raw|light|strong>.mp3 (relative to the repo root). */
export function previewFilePath(character, n, kind = 'raw') {
  return path.join('assets_inbox', 'audio_pilot', 'voices', 'design', slug(character), `preview_${n}_${slug(kind)}.mp3`);
}

/**
 * One design call for one character: the request body, the text length and the credit estimate.
 * The estimate is the text length (a deliberately high guess: the first real call measures the true cost from the subscription).
 */
export function buildDesignCall(design, character) {
  const c = (design.characters || {})[character];
  if (!c) throw new Error(`unknown character ${character}`);
  const d = design.defaults || {};
  const text = String(c.sampleText || '');
  if (text.length < DESIGN_TEXT_MIN || text.length > DESIGN_TEXT_MAX) throw new Error(`${character}: sample text must be ${DESIGN_TEXT_MIN} to ${DESIGN_TEXT_MAX} characters (is ${text.length})`);
  const prompt = String(c.prompt || '');
  if (prompt.length < 20 || prompt.length > 1000) throw new Error(`${character}: the prompt must be 20 to 1000 characters (is ${prompt.length})`);
  const body = { voice_description: prompt, text, model_id: design.model || DESIGN_MODEL, guidance_scale: c.guidanceScale ?? d.guidanceScale ?? 5, loudness: c.loudness ?? d.loudness ?? 0.5 };
  if (c.seed != null) body.seed = c.seed;
  return { kind: 'design', character, body, chars: text.length, credits: Math.ceil(text.length * (d.creditsPerChar ?? 1)) };
}

/** What the dashboard sends when Anmol picks one preview and a toon level for one character. */
export function buildDesignCastEntry(design, character, body, voice, nowIso) {
  const c = (design.characters || {})[character];
  if (!c) throw new Error(`unknown character ${character}`);
  const note = String((body && body.note) || '').trim().slice(0, 600);
  if (body && body.none) return { character, none: true, round: 2, note, at: nowIso };
  const out = (design.outputs || {})[character] || [];
  const prev = out.find((p) => p.id === (body && body.previewId));
  if (!prev) throw new Error(`preview ${body && body.previewId} is not one of the designed previews for ${character}`);
  const toon = resolveToon(body.toon, design.toon || DEFAULT_TOON);
  return {
    character, none: false, round: 2, designed: true, voice_id: voice.voice_id, name: voice.name || `nezumi_${character}`, source: 'designed',
    preview_id: prev.id, preview_n: prev.n, seed: prev.seed ?? c.seed ?? null, design_prompt: c.prompt, design_model: design.model || DESIGN_MODEL, sample_text: c.sampleText,
    toon: toon || { level: 'none' }, note, at: nowIso,
  };
}
