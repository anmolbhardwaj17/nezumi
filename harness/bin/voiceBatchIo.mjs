// Real side effects for the voice batch (P7-350): the ElevenLabs request, ffmpeg normalise, the checks, the state file and the manifest.
// The key comes from .env through makeClient and is redacted from every string that is printed or logged.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { R, H, PATHS, readJSON, writeJSON, nowISO } from './lib.mjs';
import { analyzeFile, haveFfmpeg } from './audiocheck.mjs';
import { makeClient, ledgerTotal, logCredit } from './elevenlabsDesign.mjs';
import { normaliseFilters, parseLoudnormJson, parseRetryAfter, manifestPath } from './voiceBatch.mjs';

const run = promisify(execFile);
export const REPORT_DIR = H('reports', 'elevenlabs');
export const STATE_FILE = path.join(REPORT_DIR, 'voice_state.json');
export const LOG_FILE = path.join(REPORT_DIR, 'voice_batch.log');
const BITRATE = '96k';

function mp3Looks(buf) { return buf.length > 1000 && (buf.slice(0, 3).toString() === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)); }

/** ffmpeg: toon (when the cast has one), two-pass loudnorm to TARGET_LUFS with true peak under -1.5 dB, mono 44.1 kHz mp3. */
export async function normaliseFile(rawFile, outFile, toon) {
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const base = ['-y', '-hide_banner', '-nostats', '-i', rawFile, '-af'];
  let measured = null;
  try {
    const p1 = await run('ffmpeg', [...base, normaliseFilters(toon), '-f', 'null', '-'], { maxBuffer: 16 * 1024 * 1024 }).catch((e) => e);
    measured = parseLoudnormJson(p1.stderr);
  } catch { /* single pass below */ }
  if (measured && measured.I < -60) throw new Error('clip is silent');
  const filter = measured ? normaliseFilters(toon, measured) : normaliseFilters(toon).replace(':print_format=json', '');
  const tmp = `${outFile}.tmp.mp3`;
  await run('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', rawFile, '-af', filter, '-ar', '44100', '-ac', '1', '-b:a', BITRATE, tmp], { maxBuffer: 16 * 1024 * 1024 });
  fs.renameSync(tmp, outFile);
}

/** The real dependency set for runBatch. */
export function makeRealDeps() {
  const client = makeClient();
  const state = readJSON(STATE_FILE, { lines: {} });
  state.lines ||= {};
  const man = readJSON(PATHS.manifest, { images: {}, audio: {}, models: {} });
  man.audio ||= {};
  let dirty = false;
  const register = (job, check) => {
    man.audio[job.id] = { path: manifestPath(job.id), duration: check.durationSec ?? null, type: 'voice', ingestedAt: nowISO() };
    dirty = true;
  };
  const accept = (rec) => rec && (rec.verdict === 'pass' || rec.verdict === 'warn');

  return {
    log: (s) => { const line = client.clean(s); console.log(line); try { fs.mkdirSync(REPORT_DIR, { recursive: true }); fs.appendFileSync(LOG_FILE, `${nowISO()} ${line}\n`); } catch { /* log only */ } },
    now: () => Date.now(),
    rand: Math.random,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    subscription: () => client.subscription(),
    ledger: () => ledgerTotal(),
    logCredit,
    async tts(job) {
      const q = new URLSearchParams({ output_format: 'mp3_44100_128' });
      const body = { text: job.text, model_id: job.model, voice_settings: { stability: 0.5, similarity_boost: 0.75 } };
      let res;
      try {
        res = await client.fetchRaw('POST', `/v1/text-to-speech/${job.voiceId}?${q}`, body);
      } catch (e) { return { ok: false, status: 0, network: true, body: client.clean(e.message) }; }
      if (res.ok) {
        const audio = Buffer.from(await res.arrayBuffer());
        if (!mp3Looks(audio)) return { ok: false, status: 502, body: 'the reply is not an mp3' };
        return { ok: true, audio, credits: Number(res.headers.get('character-cost')) || 0 };
      }
      const text = await res.text();
      let json; try { json = JSON.parse(text); } catch { json = text; }
      return { ok: false, status: res.status, body: typeof json === 'string' ? client.clean(json) : JSON.parse(client.clean(JSON.stringify(json))), retryAfterMs: parseRetryAfter(res.headers.get('retry-after')) };
    },
    hasRaw: (job) => fs.existsSync(R(job.raw)) && fs.statSync(R(job.raw)).size > 1000,
    saveRaw(job, audio) { fs.mkdirSync(path.dirname(R(job.raw)), { recursive: true }); fs.writeFileSync(R(job.raw), audio); },
    async post(job) {
      if (!haveFfmpeg()) throw new Error('ffmpeg is not installed');
      await normaliseFile(R(job.raw), R(job.final), job.toon);
      return analyzeFile(R(job.final));
    },
    isDone(job) {
      if (!fs.existsSync(R(job.final))) return false;
      let rec = state.lines[job.id];
      if (!rec) { rec = analyzeFile(R(job.final)); state.lines[job.id] = { ...rec, at: nowISO(), reconciled: true }; }
      if (!accept(rec)) return false;
      if (!man.audio[job.id]) register(job, rec);
      return true;
    },
    markDone(job, check, credits) {
      state.lines[job.id] = { verdict: check.verdict, flags: check.flags || [], lufs: check.lufs ?? null, truePeakDb: check.truePeakDb ?? null, durationSec: check.durationSec ?? null, speaker: job.speaker, chars: job.chars, credits, at: nowISO() };
      register(job, check);
    },
    flush() {
      fs.mkdirSync(REPORT_DIR, { recursive: true });
      writeJSON(STATE_FILE, state);
      if (dirty) { const fresh = readJSON(PATHS.manifest, man); fresh.audio = { ...(fresh.audio || {}), ...man.audio }; writeJSON(PATHS.manifest, fresh); dirty = false; }
    },
    client,
  };
}
