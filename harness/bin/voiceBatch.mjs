// Voice batch (P7-350): map every speaker in harness/requests/voice.json to its cast voice, plan the jobs, estimate the cost, and run
// them with rate limits, retries, resume and the credit guard. Pure logic plus one runner that takes every side effect as an injected
// dependency (`deps`), so tests drive it with a fake client. The real dependencies live in voiceBatchIo.mjs.
import { CREDIT_FLOOR, guardCall, isQuotaError, toonFilter, settings } from './elevenlabsLib.mjs';

export const MAX_CONCURRENCY = 3; // the Creator plan allows about 5 at once; stay under it
export const TARGET_LUFS = -20;
export const TARGET_TP = -1.5;
export const RATE_MEASURED = 0.22; // credits per character, measured for v3
export const RATE_HIGH = 1; // credits per character, worst case (also what the guard assumes before a call)
// Anmol 2026-11-17: no balance reads during a run (he checks the portal). The balance is read once at the start;
// after that the ledger (credits this tool logged) plus the key cap on ElevenLabs' side and the run budget guard it.
export const SUB_TTL_MS = Number.POSITIVE_INFINITY;
export const SEC_PER_CALL = 4; // rough: request plus download of one short line
export const SEC_POST = 1.2; // rough: ffmpeg two-pass normalise plus the checks

export const rawPath = (id) => `assets_inbox/voice_raw/${id}.mp3`;
export const finalPath = (id) => `public/assets/audio/voice/${id}.mp3`;
export const manifestPath = (id) => `assets/audio/voice/${id}.mp3`;

// ---------------------------------------------------------------- speaker mapping

/** Cast toon entry ({level:'none'}, {level:'light',semitones,tempo}, {level:'custom',...}) to ffmpeg settings, or null for none. Throws when out of range. */
export function castToon(toon) {
  if (!toon || toon.level === 'none') return null;
  const semitones = Number(toon.semitones ?? 0);
  const tempo = Number(toon.tempo ?? 1);
  if (!Number.isFinite(semitones) || !Number.isFinite(tempo)) throw new Error(`bad toon settings ${JSON.stringify(toon)}`);
  toonFilter({ semitones, tempo }); // throws when the filter would be out of range
  if (semitones === 0 && tempo === 1) return null;
  return { level: toon.level || 'custom', semitones, tempo };
}

export const toonLabel = (t) => (t ? `${t.level} ${t.semitones >= 0 ? '+' : ''}${t.semitones}st x${t.tempo}` : 'none');

/**
 * speaker -> { castKey, voiceId, name, source, model, toon } from voice_cast.json (the `cast` object, or the whole file).
 * A direct cast key always wins over a covers entry. Two entries that both cover one speaker is a mistake and throws.
 * `defaults` is { model } (the cast file has no model per entry; the pilot plan's model is used).
 */
export function buildSpeakerMap(castFile, defaults = {}) {
  const cast = castFile.cast || castFile;
  const map = new Map();
  const entryOf = (key, e) => ({ castKey: key, voiceId: e.voice_id, name: e.name || key, source: e.source || null, model: e.model || defaults.model || 'eleven_v3', toon: castToon(e.toon) });
  const usable = Object.entries(cast).filter(([, e]) => e && !e.none && e.voice_id);
  for (const [key, e] of usable) map.set(key, entryOf(key, e));
  const coveredBy = new Map();
  for (const [key, e] of usable) {
    for (const sp of e.covers || []) {
      if (cast[sp] && usable.some(([k]) => k === sp)) continue; // a direct entry wins
      const prev = coveredBy.get(sp);
      if (prev && prev !== key) throw new Error(`speaker ${sp} is covered by both ${prev} and ${key} in voice_cast.json`);
      coveredBy.set(sp, key);
      if (!map.has(sp)) map.set(sp, entryOf(key, e));
    }
  }
  return map;
}

export const resolveSpeaker = (map, speaker) => map.get(speaker) || null;

/** Chapter of a mission id: its chapter in missions.json, CH<n> files belong to chapter n, anything else is 'extra'. */
export function chapterOf(mission, missionsFile) {
  const m = ((missionsFile && missionsFile.missions) || []).find((x) => x.id === mission);
  if (m) return String(m.chapter);
  const ch = /^CH(\d+)$/.exec(String(mission));
  return ch ? ch[1] : 'extra';
}

export const CHAPTER_ORDER = ['1', '2', '3', '4', '5', 'extra'];

/**
 * Plan one job per voice line. Returns { jobs, skipped, unmapped }.
 * skipped: lines whose speaker is in voice_skip.json (no text-to-speech by design). unmapped: speakers with no cast voice and no skip entry.
 * Jobs come in game order: chapter, then CH<n> intro files, then missions in missions.json order, then file order.
 */
export function buildVoiceJobs(lines, map, { skip = {}, missionsFile = null } = {}) {
  const order = new Map(((missionsFile && missionsFile.missions) || []).map((m, i) => [m.id, i]));
  const jobs = [];
  const skipped = [];
  const unmapped = new Map();
  lines.forEach((l, n) => {
    const sp = resolveSpeaker(map, l.speaker);
    if (!sp) {
      if (skip[l.speaker]) skipped.push({ id: l.id, speaker: l.speaker, mission: l.mission, text: l.text, reason: skip[l.speaker] });
      else (unmapped.get(l.speaker) || unmapped.set(l.speaker, []).get(l.speaker)).push(l.id);
      return;
    }
    const text = String(l.text || '').trim();
    jobs.push({
      id: l.id, speaker: l.speaker, mission: l.mission, chapter: chapterOf(l.mission, missionsFile), castKey: sp.castKey, voiceId: sp.voiceId, voiceName: sp.name,
      source: sp.source, model: sp.model, toon: sp.toon, text, chars: text.length, raw: rawPath(l.id), final: finalPath(l.id), seq: n,
    });
  });
  const rank = (j) => {
    const ch = CHAPTER_ORDER.indexOf(j.chapter);
    const intro = /^CH\d+$/.test(j.mission) ? 0 : 1;
    return [ch < 0 ? 99 : ch, intro, order.has(j.mission) ? order.get(j.mission) : 999, j.seq];
  };
  jobs.sort((a, b) => { const x = rank(a); const y = rank(b); for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; });
  return { jobs, skipped, unmapped: [...unmapped.entries()].map(([speaker, ids]) => ({ speaker, lines: ids.length, ids })) };
}

/** Keep the jobs of the chosen chapters (`1,2` or `extra`) and/or missions (`M01,M02`). No filter keeps all. A line with empty text is dropped. */
export function selectJobs(jobs, { chapters = null, missions = null, limit = null } = {}) {
  const ch = chapters && chapters.length ? new Set(chapters.map(String)) : null;
  const ms = missions && missions.length ? new Set(missions) : null;
  let out = jobs.filter((j) => (!ch || ch.has(j.chapter)) && (!ms || ms.has(j.mission)));
  if (limit) out = out.slice(0, limit);
  return out;
}

/** Per speaker rows for the dry run: speaker, cast voice, toon, lines, characters. */
export function speakerTable(jobs, skipped = []) {
  const rows = new Map();
  for (const j of jobs) {
    const r = rows.get(j.speaker) || rows.set(j.speaker, { speaker: j.speaker, castKey: j.castKey, voiceName: j.voiceName, voiceId: j.voiceId, toon: toonLabel(j.toon), lines: 0, chars: 0, skipped: false }).get(j.speaker);
    r.lines++; r.chars += j.chars;
  }
  for (const s of skipped) {
    const r = rows.get(s.speaker) || rows.set(s.speaker, { speaker: s.speaker, castKey: '-', voiceName: 'NO VOICE (skipped)', voiceId: '', toon: '-', lines: 0, chars: 0, skipped: true }).get(s.speaker);
    r.lines++; r.chars += String(s.text || '').length;
  }
  return [...rows.values()].sort((a, b) => b.lines - a.lines);
}

// ---------------------------------------------------------------- estimates

export function estimate(jobs, { concurrency = MAX_CONCURRENCY } = {}) {
  const chars = jobs.reduce((a, j) => a + j.chars, 0);
  const n = jobs.length;
  const seconds = Math.ceil((n * (SEC_PER_CALL + SEC_POST)) / Math.max(1, Math.min(concurrency, MAX_CONCURRENCY)));
  return { lines: n, chars, creditsLow: Math.ceil(chars * RATE_MEASURED), creditsHigh: Math.ceil(chars * RATE_HIGH), seconds };
}

/** Estimates per chapter in chapter order, plus a total row. */
export function estimateByChapter(jobs, opts) {
  const rows = CHAPTER_ORDER.map((c) => ({ chapter: c, ...estimate(jobs.filter((j) => j.chapter === c), opts) })).filter((r) => r.lines > 0);
  return { rows, total: estimate(jobs, opts) };
}

export function fmtDuration(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}

// ---------------------------------------------------------------- retry policy

/** Exponential delay with jitter that also respects Retry-After. attempt starts at 0. */
export function backoffMs(attempt, { retryAfterMs = 0, rand = Math.random, base = 2000, cap = 60000 } = {}) {
  const ceil = Math.min(cap, base * 2 ** attempt);
  const jittered = Math.round(ceil / 2 + rand() * (ceil / 2));
  return Math.max(Number(retryAfterMs) || 0, jittered);
}

/** Retry-After header (seconds or an HTTP date) to milliseconds. */
export function parseRetryAfter(value, nowMs = Date.now()) {
  if (value == null || value === '') return 0;
  const s = Number(value);
  if (Number.isFinite(s)) return Math.max(0, Math.round(s * 1000));
  const t = Date.parse(String(value));
  return Number.isFinite(t) ? Math.max(0, t - nowMs) : 0;
}

/** What to do with a failed response: 'stop' (quota, bad key), 'busy' (429 rate or concurrency), 'transient' (5xx, network), or 'fail' (this line only). */
export function classifyError(res) {
  const status = Number(res.status) || 0;
  if (isQuotaError(status, res.body)) return 'stop';
  if (status === 401 || status === 403) return 'stop';
  if (status === 429) return 'busy';
  if (status === 0 || status >= 500 || res.network) return 'transient';
  return 'fail';
}

// ---------------------------------------------------------------- ffmpeg pieces (pure)

/** The JSON block that ffmpeg loudnorm prints in pass one. Returns the measured values or null. */
export function parseLoudnormJson(stderr) {
  const s = String(stderr);
  const i = s.lastIndexOf('{');
  const j = s.indexOf('}', i);
  if (i < 0 || j < 0) return null;
  try {
    const o = JSON.parse(s.slice(i, j + 1));
    const m = { I: Number(o.input_i), TP: Number(o.input_tp), LRA: Number(o.input_lra), thresh: Number(o.input_thresh), offset: Number(o.target_offset) };
    return Object.values(m).every(Number.isFinite) ? m : null;
  } catch { return null; }
}

/** Audio filter chains for the two normalise passes: the cast's toon first, then loudnorm. `measured` comes from parseLoudnormJson. */
export function normaliseFilters(toon, measured = null) {
  const pre = toon ? `${toonFilter(toon)},` : '';
  const target = `loudnorm=I=${TARGET_LUFS}:TP=${TARGET_TP}:LRA=11`;
  if (!measured) return `${pre}${target}:print_format=json`;
  return `${pre}${target}:measured_I=${measured.I}:measured_TP=${measured.TP}:measured_LRA=${measured.LRA}:measured_thresh=${measured.thresh}:offset=${measured.offset}:linear=true:print_format=summary`;
}

// ---------------------------------------------------------------- the runner

/**
 * Run the jobs. Every side effect comes from `deps`:
 *   tts(job)            -> { ok:true, audio, credits } | { ok:false, status, body, retryAfterMs?, network? }   (one request, never throws for HTTP errors)
 *   subscription()      -> { character_count, character_limit }     (read before EVERY call)
 *   ledger()            -> credits this tool has logged so far (the larger of this and the subscription count is used)
 *   isDone(job)         -> true when the final clip exists, passed its checks and is registered (resume)
 *   hasRaw(job)         -> true when the un-normalised download is on disk (post process again without spending credits)
 *   saveRaw(job, audio) ; post(job) -> check { verdict, flags, ... } (toon, normalise, checks; may throw) ; markDone(job, check, credits)
 *   logCredit(row) ; shouldStop() (optional, true after Ctrl-C) ; flush() (checkpoint state and manifest) ; log(line) ; sleep(ms) ; now() ; rand()
 * opts: { concurrency (max 3), maxCredits, floor, keyCap, rate, maxBusyRetries, maxTransientRetries, progressEvery, force }
 */
export async function runBatch({ jobs, deps, opts = {} }) {
  const o = {
    concurrency: MAX_CONCURRENCY, maxCredits: Infinity, floor: CREDIT_FLOOR, keyCap: settings.keyCap, rate: 0.25,
    maxBusyRetries: 8, maxTransientRetries: 3, progressEvery: 50, force: false, ...opts,
  };
  o.concurrency = Math.max(1, Math.min(MAX_CONCURRENCY, Math.floor(o.concurrency) || 1));
  const st = { used: 0, reserved: 0, reservedEst: 0, stopped: '', cooldownUntil: 0, made: 0, postOnly: 0, skipped: 0, failed: [], warned: [], processed: 0, checkRetries: 0, calls: 0, retries: 0, maxInFlight: 0, inFlight: 0 };
  const t0 = deps.now();
  const stop = (why) => { if (!st.stopped) { st.stopped = why; deps.log(`STOPPING: ${why}`); } };

  let chain = Promise.resolve();
  const exclusive = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };

  async function reserve(job) {
    return exclusive(async () => {
      if (st.stopped) return { ok: false };
      // The subscription endpoint has its own rate limit (HTTP 429 after a few reads a second, 2026-11-17 chapter 1 run).
      // Read it at most every SUB_TTL_MS; between reads the ledger (this tool's own logged credits) keeps the count current.
      let sub = (st.subAt && deps.now() - st.subAt < SUB_TTL_MS) ? st.sub : null;
      for (let a = 0; a < 6 && !sub; a++) {
        try { sub = await deps.subscription(); st.sub = sub; st.subAt = deps.now(); } catch (e) { if (a === 5) { stop(`cannot read the balance (${e.message})`); return { ok: false }; } await deps.sleep(backoffMs(a + 1, { rand: deps.rand })); }
      }
      const counted = { ...sub, character_count: Math.max(Number(sub.character_count) || 0, Number(deps.ledger()) || 0) };
      const g = guardCall(counted, st.reserved + job.chars * RATE_HIGH, { floor: o.floor, keyCap: o.keyCap });
      if (!g.ok) { stop(`guard: ${g.reason}`); return { ok: false }; }
      const est = Math.ceil(job.chars * o.rate);
      if (st.used + st.reservedEst + est > o.maxCredits) { stop(`run budget of ${o.maxCredits} credits reached (${st.used} used, next line about ${est})`); return { ok: false }; }
      st.reserved += job.chars * RATE_HIGH; st.reservedEst += est;
      return { ok: true, high: job.chars * RATE_HIGH, est };
    });
  }
  const release = (r) => { st.reserved -= r.high; st.reservedEst -= r.est; };

  /** One paid generation with the retry policy. Returns { ok:true } | { stopped:true } | { ok:false, reason }. */
  async function generate(job) {
    let busy = 0; let transient = 0;
    for (;;) {
      const r = await reserve(job);
      if (!r.ok) return { stopped: true };
      const wait = st.cooldownUntil - deps.now();
      if (wait > 0) await deps.sleep(wait);
      let res;
      st.calls++; st.inFlight++; st.maxInFlight = Math.max(st.maxInFlight, st.inFlight);
      try { res = await deps.tts(job); } catch (e) { res = { ok: false, status: 0, network: true, body: String(e && e.message || e) }; }
      st.inFlight--;
      release(r);
      if (res.ok) {
        const credits = Number(res.credits) > 0 ? Number(res.credits) : Math.ceil(job.chars * o.rate);
        st.used += credits;
        deps.saveRaw(job, res.audio);
        deps.logCredit({ kind: 'tts', job: 'voice', id: job.id, speaker: job.speaker, voice: job.voiceName, voiceId: job.voiceId, model: job.model, chars: job.chars, credits, ok: true, file: job.raw });
        return { ok: true, credits };
      }
      deps.logCredit({ kind: 'tts', job: 'voice', id: job.id, speaker: job.speaker, voice: job.voiceName, chars: job.chars, credits: 0, ok: false, status: res.status, error: String(typeof res.body === 'string' ? res.body : JSON.stringify(res.body)).slice(0, 300) });
      const kind = classifyError(res);
      if (kind === 'stop') { stop(`HTTP ${res.status}: ${String(typeof res.body === 'string' ? res.body : JSON.stringify(res.body)).slice(0, 160)}`); return { stopped: true }; }
      const tries = kind === 'busy' ? ++busy : kind === 'transient' ? ++transient : 0;
      const max = kind === 'busy' ? o.maxBusyRetries : o.maxTransientRetries;
      if (kind === 'fail' || tries > max) return { ok: false, reason: kind === 'fail' ? `HTTP ${res.status}` : `HTTP ${res.status} after ${max} retries` };
      st.retries++;
      const delay = backoffMs(tries - 1, { retryAfterMs: res.retryAfterMs, rand: deps.rand });
      st.cooldownUntil = Math.max(st.cooldownUntil, deps.now() + delay); // every worker waits, not only this one
      await deps.sleep(delay);
    }
  }

  async function processJob(job) {
    if (!o.force && deps.isDone(job)) { st.skipped++; return true; }
    for (let pass = 0; pass < 2; pass++) {
      const useRaw = pass === 0 && !o.force && deps.hasRaw(job);
      let credits = 0;
      if (!useRaw) {
        const g = await generate(job);
        if (g.stopped) return false;
        if (!g.ok) { st.failed.push({ id: job.id, speaker: job.speaker, reason: g.reason }); return true; }
        credits = g.credits;
      }
      let check;
      try { check = await deps.post(job); } catch (e) { check = { verdict: 'fail', flags: [`post process failed: ${e.message}`] }; }
      if (check.verdict !== 'fail') {
        deps.markDone(job, check, credits);
        if (useRaw) st.postOnly++; else st.made++;
        if (check.verdict === 'warn') st.warned.push({ id: job.id, speaker: job.speaker, flags: check.flags });
        return true;
      }
      if (pass === 0) { st.checkRetries++; deps.log(`  check failed for ${job.id} (${(check.flags || []).join('; ')}); generating it once more`); continue; }
      st.failed.push({ id: job.id, speaker: job.speaker, reason: `checks failed twice: ${(check.flags || []).join('; ')}` });
    }
    return true;
  }

  let next = 0;
  async function worker() {
    while (!st.stopped) {
      if (deps.shouldStop && deps.shouldStop()) { stop('stopped by you (Ctrl-C); finished the lines in flight'); return; }
      const i = next++;
      if (i >= jobs.length) return;
      let completed = true;
      try { completed = await processJob(jobs[i]); } catch (e) { st.failed.push({ id: jobs[i].id, speaker: jobs[i].speaker, reason: `unexpected: ${e.message}` }); }
      if (!completed) continue;
      st.processed++;
      if (st.processed % o.progressEvery === 0) {
        deps.flush();
        deps.log(`[${st.processed}/${jobs.length}] made ${st.made + st.postOnly}, skipped ${st.skipped}, failed ${st.failed.length}, credits ${st.used}, ${fmtDuration(Math.round((deps.now() - t0) / 1000))} elapsed`);
      }
    }
  }
  await Promise.all(Array.from({ length: o.concurrency }, worker));
  deps.flush();
  return {
    planned: jobs.length, processed: st.processed, made: st.made, postOnly: st.postOnly, skipped: st.skipped, failed: st.failed, warned: st.warned,
    checkRetries: st.checkRetries, calls: st.calls, retries: st.retries, maxInFlight: st.maxInFlight, creditsUsed: st.used,
    stopped: st.stopped, remaining: jobs.length - st.processed, seconds: Math.round((deps.now() - t0) / 1000),
  };
}
