import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import {
  castToon, buildSpeakerMap, resolveSpeaker, chapterOf, buildVoiceJobs, selectJobs, speakerTable, estimate, estimateByChapter, backoffMs, parseRetryAfter,
  classifyError, parseLoudnormJson, normaliseFilters, runBatch, rawPath, finalPath,
} from './voiceBatch.mjs';
import { parseKeyCap, setKeyCap, settings, guardCall, creditsRemaining, KEY_CAP } from './elevenlabsLib.mjs';

const j = (f) => JSON.parse(fs.readFileSync(new URL(f, import.meta.url), 'utf8'));

const castFile = {
  cast: {
    haru: { voice_id: 'V_HARU', name: 'nezumi_haru', toon: { level: 'none' } },
    ginko: { voice_id: 'V_GINKO', name: 'nezumi_ginko', toon: { level: 'light', semitones: 3, tempo: 1.15 } },
    denki: { voice_id: 'V_DENKI', name: 'nezumi_denki', toon: { level: 'custom', semitones: 0, tempo: 0.85 } },
    police_officer: { voice_id: 'V_POL', name: 'nezumi_police_officer', toon: { level: 'none' }, covers: ['officer', 'officer_bike'] },
    shiro: { voice_id: 'V_SHIRO', name: 'nezumi_shiro', toon: { level: 'light', semitones: 3, tempo: 1.15 }, covers: ['shiro', 'white_cat'] },
    picked_none: { none: true, covers: ['ghost'] },
  },
};

describe('toon and tempo resolution (P7-350)', () => {
  it('none gives null, light and custom keep their numbers', () => {
    expect(castToon({ level: 'none' })).toBeNull();
    expect(castToon(undefined)).toBeNull();
    expect(castToon({ level: 'light', semitones: 3, tempo: 1.15 })).toEqual({ level: 'light', semitones: 3, tempo: 1.15 });
    expect(castToon({ level: 'custom', semitones: 0, tempo: 0.85 })).toEqual({ level: 'custom', semitones: 0, tempo: 0.85 });
  });
  it('rejects settings the ffmpeg filter cannot do', () => {
    expect(() => castToon({ level: 'custom', semitones: 0, tempo: 0.3 })).toThrow();
    expect(() => castToon({ level: 'custom', semitones: 'x', tempo: 1 })).toThrow();
  });
});

describe('covers lookup (P7-350)', () => {
  const map = buildSpeakerMap(castFile, { model: 'eleven_v3' });
  it('maps direct keys and covers lists to the same voice', () => {
    expect(resolveSpeaker(map, 'haru').voiceId).toBe('V_HARU');
    expect(resolveSpeaker(map, 'officer_bike')).toMatchObject({ castKey: 'police_officer', voiceId: 'V_POL', model: 'eleven_v3' });
    expect(resolveSpeaker(map, 'white_cat').toon).toEqual({ level: 'light', semitones: 3, tempo: 1.15 });
    expect(resolveSpeaker(map, 'denki').toon.tempo).toBe(0.85);
  });
  it('returns null for an unknown speaker and ignores entries with none:true', () => {
    expect(resolveSpeaker(map, 'nobody')).toBeNull();
    expect(resolveSpeaker(map, 'ghost')).toBeNull();
  });
  it('a direct key wins over a covers entry; two covers of one speaker is an error', () => {
    const c = { cast: { a: { voice_id: 'A', covers: ['b'] }, b: { voice_id: 'B' } } };
    expect(resolveSpeaker(buildSpeakerMap(c), 'b').voiceId).toBe('B');
    const dup = { cast: { a: { voice_id: 'A', covers: ['x'] }, b: { voice_id: 'B', covers: ['x'] } } };
    expect(() => buildSpeakerMap(dup)).toThrow(/covered by both/);
  });
});

describe('the real data maps completely (P7-350)', () => {
  const plan = j('../data/voice_pilot.json');
  const map = buildSpeakerMap(j('../data/voice_cast.json'), { model: plan.model });
  const voice = j('../requests/voice.json');
  const skip = j('../data/voice_skip.json').skip;
  const missionsFile = j('../data/missions.json');
  const all = buildVoiceJobs(voice.lines, map, { skip, missionsFile });
  it('has 0 unmapped speakers and every line is a job or an explicit skip', () => {
    expect(all.unmapped).toEqual([]);
    expect(all.jobs.length + all.skipped.length).toBe(voice.lines.length);
    expect(all.skipped.every((s) => s.speaker === 'kit_shiro')).toBe(true);
  });
  it('every job has a voice id, model, text and file paths by voice id', () => {
    for (const x of all.jobs) {
      expect(x.voiceId).toMatch(/^[A-Za-z0-9]{10,}$/);
      expect(x.model).toBe('eleven_v3');
      expect(x.chars).toBeGreaterThan(0);
      expect(x.raw).toBe(rawPath(x.id));
      expect(x.final).toBe(finalPath(x.id));
    }
  });
  it('resolves the toon of the cast entries Anmol set', () => {
    const by = (sp) => all.jobs.find((x) => x.speaker === sp);
    // Anmol 2026-11-18: Ginko moved from light toon to version C (+1.5 semitones, speed follows pitch, no atempo echo).
    expect(by('ginko').toon).toMatchObject({ semitones: 1.5, tempo: 1.0905 });
    expect(by('denki').toon).toMatchObject({ semitones: 0, tempo: 0.85 });
    expect(by('haru').toon).toBeNull();
    expect(by('officer_bike').castKey).toBe('police_officer');
  });
  it('lists chapters in order and covers every line', () => {
    const e = estimateByChapter(all.jobs);
    expect(e.rows.map((r) => r.chapter)).toEqual(['1', '2', '3', '4', '5', 'extra']);
    expect(e.rows.reduce((a, r) => a + r.lines, 0)).toBe(all.jobs.length);
    expect(speakerTable(all.jobs, all.skipped).length).toBeGreaterThan(40);
  });
});

describe('job order, selection, estimates', () => {
  const missionsFile = { missions: [{ id: 'M01', chapter: 1 }, { id: 'M02', chapter: 1 }, { id: 'M11', chapter: 2 }] };
  const map = buildSpeakerMap(castFile);
  const lines = [
    { id: 'vo_M11_001', speaker: 'haru', mission: 'M11', text: 'Hello there.' },
    { id: 'vo_M02_001', speaker: 'ginko', mission: 'M02', text: 'Go.' },
    { id: 'vo_CH1_010', speaker: 'ginko', mission: 'CH1', text: 'Listen up.' },
    { id: 'vo_M01_001', speaker: 'haru', mission: 'M01', text: 'Mmh.' },
    { id: 'vo_HARU_001', speaker: 'haru', mission: 'HARU', text: 'Bark.' },
    { id: 'vo_M01_002', speaker: 'kit_shiro', mission: 'M01', text: 'Mew.' },
  ];
  const r = buildVoiceJobs(lines, map, { skip: { kit_shiro: 'mews' }, missionsFile });
  it('orders by chapter, then CH intro, then mission order', () => {
    expect(r.jobs.map((x) => x.id)).toEqual(['vo_CH1_010', 'vo_M01_001', 'vo_M02_001', 'vo_M11_001', 'vo_HARU_001']);
    expect(chapterOf('CH4', missionsFile)).toBe('4');
    expect(chapterOf('HARU', missionsFile)).toBe('extra');
  });
  it('reports an unmapped speaker and leaves a skip alone', () => {
    const u = buildVoiceJobs([{ id: 'vo_X', speaker: 'ghost2', mission: 'M01', text: 'a' }], map, { missionsFile });
    expect(u.unmapped).toEqual([{ speaker: 'ghost2', lines: 1, ids: ['vo_X'] }]);
    expect(r.skipped.length).toBe(1);
    expect(r.unmapped).toEqual([]);
  });
  it('selects by chapter, by mission and with a limit', () => {
    expect(selectJobs(r.jobs, { chapters: ['2'] }).map((x) => x.id)).toEqual(['vo_M11_001']);
    expect(selectJobs(r.jobs, { missions: ['M01', 'M02'] }).length).toBe(2);
    expect(selectJobs(r.jobs, { limit: 2 }).length).toBe(2);
  });
  it('estimates credits low and high and time at concurrency 3', () => {
    const e = estimate(r.jobs, { concurrency: 8 });
    const chars = r.jobs.reduce((a, x) => a + x.chars, 0);
    expect(e).toMatchObject({ lines: 5, chars, creditsLow: Math.ceil(chars * 0.22), creditsHigh: chars });
    expect(e.seconds).toBe(Math.ceil((5 * 5.2) / 3)); // concurrency is capped at 3
  });
});

describe('retry policy', () => {
  it('backs off exponentially with jitter and respects Retry-After', () => {
    expect(backoffMs(0, { rand: () => 0 })).toBe(1000);
    expect(backoffMs(0, { rand: () => 1 })).toBe(2000);
    expect(backoffMs(3, { rand: () => 1 })).toBe(16000);
    expect(backoffMs(10, { rand: () => 1 })).toBe(60000);
    expect(backoffMs(0, { rand: () => 0, retryAfterMs: 9000 })).toBe(9000);
  });
  it('parses Retry-After seconds and dates', () => {
    expect(parseRetryAfter('7')).toBe(7000);
    expect(parseRetryAfter(null)).toBe(0);
    expect(parseRetryAfter(new Date(10000).toUTCString(), 4000)).toBe(6000);
  });
  it('classifies errors', () => {
    expect(classifyError({ status: 429, body: { detail: { status: 'too_many_concurrent_requests' } } })).toBe('busy');
    expect(classifyError({ status: 429, body: { detail: { status: 'quota_exceeded' } } })).toBe('stop');
    expect(classifyError({ status: 401, body: 'bad key' })).toBe('stop');
    expect(classifyError({ status: 503, body: '' })).toBe('transient');
    expect(classifyError({ status: 0, network: true, body: 'x' })).toBe('transient');
    expect(classifyError({ status: 422, body: 'bad text' })).toBe('fail');
  });
});

describe('ffmpeg normalise pieces', () => {
  it('parses the loudnorm json block', () => {
    const m = parseLoudnormJson('noise\n[Parsed_loudnorm_0 @ 0x1]\n{\n "input_i" : "-27.5",\n "input_tp" : "-9.1",\n "input_lra" : "3.2",\n "input_thresh" : "-38.0",\n "target_offset" : "0.4"\n}\n');
    expect(m).toEqual({ I: -27.5, TP: -9.1, LRA: 3.2, thresh: -38, offset: 0.4 });
    expect(parseLoudnormJson('nothing here')).toBeNull();
  });
  it('puts the toon before loudnorm, targets -20 LUFS and a true peak under -1', () => {
    const f = normaliseFilters({ semitones: 3, tempo: 1.15 }, { I: -27, TP: -8, LRA: 3, thresh: -37, offset: 0 });
    expect(f.startsWith('asetrate=')).toBe(true);
    expect(f).toContain('loudnorm=I=-20:TP=-1.5');
    expect(f).toContain('linear=true');
    expect(normaliseFilters(null)).toMatch(/^loudnorm=I=-20:TP=-1.5/);
  });
});

describe('key cap setting', () => {
  it('reads ELEVENLABS_KEY_CAP, default 9000, and the guard uses it', () => {
    expect(parseKeyCap({})).toBe(9000);
    expect(parseKeyCap({ ELEVENLABS_KEY_CAP: '70000' })).toBe(70000);
    expect(parseKeyCap({ ELEVENLABS_KEY_CAP: 'abc' })).toBe(9000);
    const sub = { character_count: 8000, character_limit: 129000 };
    expect(guardCall(sub, 2000).ok).toBe(false);
    expect(guardCall(sub, 2000, { keyCap: 70000 }).ok).toBe(true);
    setKeyCap(70000);
    expect(creditsRemaining(sub)).toBe(62000);
    setKeyCap(KEY_CAP);
    expect(settings.keyCap).toBe(9000);
  });
});

// ---------------------------------------------------------------- the runner with a fake client
function mkJobs(n, chars = 20) {
  return Array.from({ length: n }, (_, i) => ({ id: `vo_T_${String(i).padStart(3, '0')}`, speaker: 'haru', mission: 'M01', chapter: '1', voiceId: 'V', voiceName: 'v', model: 'eleven_v3', toon: null, text: 'x'.repeat(chars), chars, raw: `r${i}`, final: `f${i}` }));
}

function fake({ script = () => ({ ok: true, credits: 5 }), count = 0, limit = 100000, checks = () => ({ verdict: 'pass', flags: [] }), done = new Set(), raw = new Set() } = {}) {
  const t = { now: 0, sleeps: [], logs: [], calls: [], credits: [], marked: [], flushes: 0, inflight: 0, maxInflight: 0, raws: new Set(raw), subReads: 0 };
  const deps = {
    now: () => t.now,
    sleep: async (ms) => { t.sleeps.push(ms); t.now += ms; await Promise.resolve(); },
    rand: () => 0.5,
    log: (s) => t.logs.push(s),
    subscription: async () => { t.subReads++; return { character_count: count + t.calls.filter((c) => c.res.ok).length * 5, character_limit: limit }; },
    ledger: () => 0,
    logCredit: (r) => t.credits.push(r),
    flush: () => { t.flushes++; },
    isDone: (job) => done.has(job.id),
    hasRaw: (job) => t.raws.has(job.id),
    saveRaw: (job) => t.raws.add(job.id),
    post: async (job) => checks(job, t.calls.filter((c) => c.job.id === job.id).length),
    markDone: (job, check, credits) => t.marked.push({ id: job.id, verdict: check.verdict, credits }),
    tts: async (job) => {
      t.inflight++; t.maxInflight = Math.max(t.maxInflight, t.inflight);
      await new Promise((r) => setTimeout(r, 1));
      const n = t.calls.filter((c) => c.job.id === job.id).length;
      const res = script(job, n, t.calls.length);
      t.calls.push({ job, res });
      t.inflight--;
      return res.ok ? { ...res, audio: Buffer.from('x') } : res;
    },
  };
  return { t, deps };
}

describe('runBatch with a fake client (P7-350)', () => {
  it('never runs more than 3 requests at once, even when asked for more', async () => {
    const { t, deps } = fake();
    const r = await runBatch({ jobs: mkJobs(20), deps, opts: { concurrency: 10, progressEvery: 5 } });
    expect(t.maxInflight).toBeLessThanOrEqual(3);
    expect(t.maxInflight).toBeGreaterThan(1);
    expect(r.made).toBe(20);
    expect(r.creditsUsed).toBe(100);
    expect(t.subReads).toBeGreaterThanOrEqual(20); // the balance is read before every call
    expect(t.logs.filter((l) => l.startsWith('[')).length).toBe(4); // progress every 5 lines
  });

  it('backs off on 429 with jitter, respects Retry-After, and the retry succeeds', async () => {
    const { t, deps } = fake({ script: (job, n) => (n < 2 ? { ok: false, status: 429, body: { detail: { status: 'too_many_concurrent_requests' } }, retryAfterMs: n === 0 ? 7000 : 0 } : { ok: true, credits: 5 }) });
    const r = await runBatch({ jobs: mkJobs(1), deps, opts: { concurrency: 1 } });
    expect(r.made).toBe(1);
    expect(r.retries).toBe(2);
    expect(t.sleeps[0]).toBe(7000); // Retry-After wins over the 1.5 s jittered delay
    expect(t.sleeps[1]).toBe(3000); // second try: 2 s x2 = 4 s ceiling, jitter 0.5 -> 3 s
  });

  it('gives up on one line after the busy retries and lists it, then keeps going', async () => {
    const { deps } = fake({ script: (job) => (job.id.endsWith('000') ? { ok: false, status: 429, body: 'slow down' } : { ok: true, credits: 5 }) });
    const r = await runBatch({ jobs: mkJobs(3), deps, opts: { concurrency: 1, maxBusyRetries: 2 } });
    expect(r.made).toBe(2);
    expect(r.failed).toHaveLength(1);
    expect(r.failed[0]).toMatchObject({ id: 'vo_T_000' });
  });

  it('retries 5xx and network errors up to 3 times, then lists the line', async () => {
    const { t, deps } = fake({ script: (job, n) => (job.id.endsWith('000') ? { ok: false, status: 503, body: 'down' } : job.id.endsWith('001') ? (n < 2 ? { ok: false, status: 0, network: true, body: 'reset' } : { ok: true, credits: 5 }) : { ok: true, credits: 5 }) });
    const r = await runBatch({ jobs: mkJobs(3), deps, opts: { concurrency: 1 } });
    expect(t.calls.filter((c) => c.job.id.endsWith('000')).length).toBe(4); // first try plus 3 retries
    expect(r.failed.map((f) => f.id)).toEqual(['vo_T_000']);
    expect(r.made).toBe(2);
  });

  it('a 4xx for one line fails that line without retrying and the run continues', async () => {
    const { t, deps } = fake({ script: (job) => (job.id.endsWith('001') ? { ok: false, status: 422, body: 'bad text' } : { ok: true, credits: 5 }) });
    const r = await runBatch({ jobs: mkJobs(3), deps, opts: { concurrency: 1 } });
    expect(t.calls.filter((c) => c.job.id.endsWith('001')).length).toBe(1);
    expect(r.failed).toHaveLength(1);
    expect(r.made).toBe(2);
    expect(r.stopped).toBe('');
  });

  it('resumes: lines already done are skipped, a raw download is only post processed', async () => {
    const jobs = mkJobs(4);
    const { t, deps } = fake({ done: new Set([jobs[0].id, jobs[1].id]), raw: [jobs[2].id] });
    const r = await runBatch({ jobs, deps, opts: { concurrency: 2 } });
    expect(r.skipped).toBe(2);
    expect(r.postOnly).toBe(1);
    expect(r.made).toBe(1);
    expect(t.calls.map((c) => c.job.id)).toEqual([jobs[3].id]); // the only paid call
    expect(r.creditsUsed).toBe(5);
  });

  it('stops cleanly at the 1000 credit floor', async () => {
    const { t, deps } = fake({ count: 127500, limit: 129000 }); // 1500 left; each 20 char line reserves 20 at the high rate
    const jobs = mkJobs(100, 400);
    const r = await runBatch({ jobs, deps, opts: { concurrency: 1 } });
    expect(r.stopped).toMatch(/guard/);
    expect(r.made).toBeLessThan(100);
    expect(r.remaining).toBeGreaterThan(0);
    expect(t.logs.some((l) => l.startsWith('STOPPING'))).toBe(true);
  });

  it('stops at the key cap setting', async () => {
    const { deps } = fake({ count: 1000, limit: 129000 });
    const r = await runBatch({ jobs: mkJobs(10, 400), deps, opts: { concurrency: 1, keyCap: 1300 } });
    expect(r.stopped).toMatch(/key cap of 1300/);
    expect(r.made).toBeLessThan(10);
  });

  it('stops at the run budget (--max-credits) before it is passed', async () => {
    const { deps } = fake({ script: () => ({ ok: true, credits: 10 }) });
    const r = await runBatch({ jobs: mkJobs(50, 40), deps, opts: { concurrency: 1, maxCredits: 100, rate: 0.25 } });
    expect(r.stopped).toMatch(/run budget of 100/);
    expect(r.creditsUsed).toBeLessThanOrEqual(100);
    expect(r.made).toBeGreaterThan(5);
  });

  it('a quota error ends the run cleanly and the other workers stop', async () => {
    const { deps } = fake({ script: (job, n, total) => (total >= 3 ? { ok: false, status: 401, body: { detail: { status: 'quota_exceeded' } } } : { ok: true, credits: 5 }) });
    const r = await runBatch({ jobs: mkJobs(30), deps, opts: { concurrency: 3 } });
    expect(r.stopped).toMatch(/quota/);
    expect(r.made).toBeLessThan(10);
    expect(r.failed).toEqual([]);
  });

  it('a failed check regenerates the clip once; a second failure is listed', async () => {
    const jobs = mkJobs(2);
    const { t, deps } = fake({ checks: (job, calls) => (job.id.endsWith('000') ? (calls < 2 ? { verdict: 'fail', flags: ['clipping'] } : { verdict: 'pass', flags: [] }) : { verdict: 'fail', flags: ['nearly silent'] }) });
    const r = await runBatch({ jobs, deps, opts: { concurrency: 1 } });
    expect(r.checkRetries).toBe(2);
    expect(t.calls.filter((c) => c.job.id.endsWith('000')).length).toBe(2);
    expect(t.calls.filter((c) => c.job.id.endsWith('001')).length).toBe(2);
    expect(r.made).toBe(1);
    expect(r.failed).toHaveLength(1);
    expect(r.failed[0].reason).toMatch(/nearly silent/);
  });

  it('warnings are accepted and listed; a post process crash counts as a failed check', async () => {
    const { deps } = fake({ checks: (job) => { if (job.id.endsWith('001')) throw new Error('ffmpeg broke'); return { verdict: 'warn', flags: ['long tail silence'] }; } });
    const r = await runBatch({ jobs: mkJobs(2), deps, opts: { concurrency: 1 } });
    expect(r.warned).toHaveLength(1);
    expect(r.failed[0].reason).toMatch(/post process failed/);
  });

  it('Ctrl-C finishes the lines in flight and stops', async () => {
    const { deps, t } = fake();
    deps.shouldStop = () => t.calls.length >= 4;
    const r = await runBatch({ jobs: mkJobs(40), deps, opts: { concurrency: 1 } });
    expect(r.stopped).toMatch(/Ctrl-C/);
    expect(r.made).toBe(4);
  });
});
