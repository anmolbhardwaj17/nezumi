import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { parseEnv, redact, slug, voiceFilePath, spokenText, buildCalls, totalCredits, creditsRemaining, guardCall, isQuotaError, isBusyError, parseFfmpegChecks, judgeAudio, buildCastEntry } from './elevenlabsLib.mjs';

const plan = JSON.parse(fs.readFileSync(new URL('../data/voice_pilot.json', import.meta.url), 'utf8'));
const voice = JSON.parse(fs.readFileSync(new URL('../requests/voice.json', import.meta.url), 'utf8'));

describe('elevenlabs helpers (P7-307)', () => {
  it('parses .env and redacts the key and its first 8 characters', () => {
    expect(parseEnv('# c\nELEVENLABS_API_KEY="abcd1234efgh"\nX=1\n')).toEqual({ ELEVENLABS_API_KEY: 'abcd1234efgh', X: '1' });
    const out = redact('boom abcd1234efgh and abcd1234 only', 'abcd1234efgh');
    expect(out).not.toContain('abcd1234');
  });
  it('names files character/voice_lineKind.mp3', () => {
    expect(slug('Old Outlaw')).toBe('Old_Outlaw');
    expect(voiceFilePath('tetsu', 'Old Outlaw', 'calm').split('\\').join('/')).toBe('assets_inbox/audio_pilot/voices/tetsu/Old_Outlaw_calm.mp3');
  });
  it('puts the audio tag before the line', () => {
    expect(spokenText({ tag: '[low]', text: 'Go.' })).toBe('[low] Go.');
    expect(spokenText({ text: 'Go.' })).toBe('Go.');
  });
  it('estimates credits per call and in total', () => {
    const calls = buildCalls(plan);
    expect(calls.length).toBeGreaterThanOrEqual(36);
    expect(totalCredits(calls)).toBe(calls.reduce((a, c) => a + c.chars, 0));
    expect(buildCalls(plan, ['haru']).every((c) => c.character === 'haru')).toBe(true);
  });
  it('guard stops when fewer than 1000 credits would remain, at the key cap and at the run budget', () => {
    const sub = (count) => ({ character_limit: 10000, character_count: count });
    expect(creditsRemaining(sub(0))).toBe(9000);
    expect(guardCall(sub(0), 100).ok).toBe(true);
    expect(guardCall(sub(8900), 100).ok).toBe(true);
    expect(guardCall(sub(8901), 100).ok).toBe(false);
    expect(guardCall(sub(100), 50, { usedThisRun: 5990, maxCredits: 6000 }).ok).toBe(false);
  });
  it('tells quota errors from busy errors', () => {
    expect(isQuotaError(401, { detail: { status: 'quota_exceeded' } })).toBe(true);
    expect(isQuotaError(429, { detail: { status: 'too_many_concurrent_requests' } })).toBe(false);
    expect(isBusyError(429, { detail: { status: 'too_many_concurrent_requests' } })).toBe(true);
    expect(isQuotaError(400, { detail: { status: 'voice_not_found' } })).toBe(false);
  });
  it('parses ffmpeg loudness and silence output', () => {
    const text = [
      '[silencedetect @ 0x1] silence_start: 0', '[silencedetect @ 0x1] silence_end: 0.31 | silence_duration: 0.31',
      '[silencedetect @ 0x1] silence_start: 4.1',
      '[Parsed_ebur128_0 @ 0x2] Summary:', '', '  Integrated loudness:', '    I:         -19.3 LUFS', '    Threshold: -29.3 LUFS', '', '  True peak:', '    Peak:       -1.2 dBFS',
    ].join('\n');
    expect(parseFfmpegChecks(text, 4.6)).toEqual({ lufs: -19.3, truePeakDb: -1.2, leadingSilenceSec: 0.31, trailingSilenceSec: 0.5 });
  });
  it('judges clipping, silence and long gaps', () => {
    const ok = { durationSec: 3, lufs: -19, truePeakDb: -2, leadingSilenceSec: 0.1, trailingSilenceSec: 0.2 };
    expect(judgeAudio(ok).verdict).toBe('pass');
    expect(judgeAudio({ ...ok, truePeakDb: 0 }).verdict).toBe('fail');
    expect(judgeAudio({ ...ok, lufs: -40 }).verdict).toBe('fail');
    expect(judgeAudio({ ...ok, truePeakDb: -0.5 }).verdict).toBe('warn');
    expect(judgeAudio({ ...ok, leadingSilenceSec: 1.2 }).verdict).toBe('warn');
    expect(judgeAudio({ durationSec: null }).verdict).toBe('fail');
  });
  it('builds a cast entry from the plan only', () => {
    const first = plan.characters.haru.candidates[0];
    const e = buildCastEntry(plan, 'haru', { voiceId: first.voiceId, note: ' this one ' }, 'T');
    expect(e).toMatchObject({ character: 'haru', none: false, voice_id: first.voiceId, name: first.name, model: 'eleven_v3', note: 'this one' });
    expect(buildCastEntry(plan, 'haru', { none: true, note: 'x' }, 'T')).toMatchObject({ none: true, note: 'x' });
    expect(() => buildCastEntry(plan, 'haru', { voiceId: 'nope' }, 'T')).toThrow();
    expect(() => buildCastEntry(plan, 'zzz', { none: true }, 'T')).toThrow();
  });
});

describe('voice pilot plan', () => {
  it('uses real lines from voice.json (same id, speaker and text)', () => {
    const byId = new Map(voice.lines.map((l) => [l.id, l]));
    for (const [ch, c] of Object.entries(plan.characters)) {
      expect(c.lines.map((l) => l.kind)).toEqual(['calm', 'urgent', 'emotional']);
      for (const l of c.lines) {
        const real = byId.get(l.id);
        expect(real, l.id).toBeTruthy();
        expect(real.speaker).toBe(ch);
        expect(real.text).toBe(l.text);
      }
    }
  });
  it('has 2 or 3 premade or library candidates per speaker, never designed or cloned', () => {
    expect(Object.keys(plan.characters)).toEqual(['haru', 'ginko', 'miso', 'tetsu', 'denki', 'kobu']);
    for (const c of Object.values(plan.characters)) {
      expect(c.candidates.length).toBeGreaterThanOrEqual(2);
      expect(c.candidates.length).toBeLessThanOrEqual(3);
      for (const v of c.candidates) { expect(['premade', 'library']).toContain(v.source); expect(['generated', 'cloned']).not.toContain(v.category); expect(v.why.length).toBeGreaterThan(10); }
    }
  });
});
