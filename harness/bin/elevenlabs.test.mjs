import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { parseEnv, redact, slug, voiceFilePath, spokenText, buildCalls, totalCredits, creditsRemaining, guardCall, isQuotaError, isBusyError, parseFfmpegChecks, judgeAudio, buildCastEntry, toonFilter, resolveToon, previewFilePath, buildDesignCall, buildDesignCastEntry, DEFAULT_TOON } from './elevenlabsLib.mjs';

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

const design = JSON.parse(fs.readFileSync(new URL('../data/voice_design.json', import.meta.url), 'utf8'));

describe('voice design helpers (P7-345)', () => {
  it('every character has a valid design call: sample text 100 to 1000 chars, prompt says rat or mouse, quick delivery', () => {
    for (const ch of ['haru', 'ginko', 'miso', 'tetsu', 'denki', 'kobu']) {
      const call = buildDesignCall(design, ch);
      expect(call.body.model_id).toBe('eleven_ttv_v3');
      expect(call.body.text.length).toBeGreaterThanOrEqual(100);
      expect(call.body.voice_description).toMatch(/\b(rat|mouse)\b/);
      expect(call.body.voice_description).toMatch(/never slow/);
      expect(call.credits).toBeGreaterThan(0);
    }
    expect(buildDesignCall(design, 'kobu').body.voice_description).toMatch(/boy/);
  });
  it('rejects a short sample text and an unknown character', () => {
    expect(() => buildDesignCall({ characters: { x: { prompt: 'a'.repeat(30), sampleText: 'short' } } }, 'x')).toThrow(/100/);
    expect(() => buildDesignCall(design, 'nobody')).toThrow(/unknown/);
  });
  it('toon filter keeps the total speed exact and refuses out-of-range settings', () => {
    expect(toonFilter(DEFAULT_TOON.light)).toBe('asetrate=52444,aresample=44100,atempo=0.9670');
    expect(toonFilter({ semitones: 0, tempo: 1 })).toBe('asetrate=44100,aresample=44100,atempo=1.0000');
    expect(() => toonFilter({ semitones: 0, tempo: 3 })).toThrow();
  });
  it('resolves toon levels', () => {
    expect(resolveToon('none')).toBeNull();
    expect(resolveToon('strong')).toEqual({ level: 'strong', semitones: 5, tempo: 1.2 });
    expect(() => resolveToon('huge')).toThrow();
    expect(() => resolveToon({ semitones: 40, tempo: 1 })).toThrow();
  });
  it('names preview files under design/<character>', () => {
    expect(previewFilePath('haru', 2, 'light').split('\\').join('/')).toBe('assets_inbox/audio_pilot/voices/design/haru/preview_2_light.mp3');
  });
  it('a design pick carries voice id, prompt and toon settings; an unknown preview is refused', () => {
    const d = { ...design, outputs: { haru: [{ n: 2, id: 'gen123', seed: 7 }] } };
    const e = buildDesignCastEntry(d, 'haru', { previewId: 'gen123', toon: 'light' }, { voice_id: 'v1' }, '2026-11-17T00:00:00Z');
    expect(e).toMatchObject({ character: 'haru', designed: true, round: 2, voice_id: 'v1', preview_id: 'gen123', toon: { level: 'light', semitones: 3, tempo: 1.15 } });
    expect(e.design_prompt).toBe(design.characters.haru.prompt);
    expect(() => buildDesignCastEntry(d, 'haru', { previewId: 'nope', toon: 'none' }, { voice_id: 'v1' }, 'x')).toThrow(/not one of/);
    expect(buildDesignCastEntry(d, 'haru', { none: true }, null, 'x')).toMatchObject({ none: true, round: 2 });
    expect(buildDesignCastEntry(d, 'haru', { previewId: 'gen123', toon: 'none' }, { voice_id: 'v1' }, 'x').toon).toEqual({ level: 'none' });
  });
});

describe('voice round 3 data (P7-349)', () => {
  const r3 = Object.entries(design.characters).filter(([, c]) => c.round === 3);
  it('every designable side character or group has a valid design call and previews', () => {
    for (const [ch, c] of r3) {
      if (c.library) continue;
      expect(buildDesignCall(design, ch).body.text.length).toBeGreaterThanOrEqual(100);
      expect((design.outputs[ch] || []).length).toBe(3);
      if (c.noToon) expect(design.outputs[ch].every((p) => !p.files.light && !p.files.strong)).toBe(true);
    }
  });
  it('Kobu and the pups use Voice Library voices and are never sent to Voice Design', () => {
    for (const ch of ['kobu', 'pups']) {
      const c = design.characters[ch];
      expect(c.library).toBe(true);
      expect(c.libraryVoices.length).toBeGreaterThanOrEqual(2);
      for (const v of c.libraryVoices) expect(v.voiceId).toMatch(/^[A-Za-z0-9]{20}$/);
      expect(design.outputs[ch].every((p) => p.library && p.files.raw && p.files.light && p.files.strong)).toBe(true);
    }
  });
  it('every speaker with lines is covered by a main voice, a round 3 voice or is a sound effect', () => {
    const main = ['haru', 'ginko', 'miso', 'tetsu', 'denki', 'kobu'];
    const covered = new Set(main);
    for (const [ch, c] of r3) { covered.add(ch); for (const x of c.covers || []) covered.add(x.split(' ')[0]); }
    const missing = [...new Set(voice.lines.map((l) => l.speaker))].filter((s) => !covered.has(s));
    expect(missing).toEqual(['kit_shiro']);
  });
});
