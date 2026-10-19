import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { M01_MISSION } from '../../missions/defs/M01';
import { M02_MISSION } from '../../missions/defs/M02';
import { COOK_SPAWN } from '../../missions/m02/data';
import { SPEAKER_ALIASES } from '../../narrative/dialogueData';
import { PortraitCache } from './portraitCache';
import { barkFileFor, missionArchetypes, missionSpeakers, portraitIdsFor, preloadMissionPortraits } from './portraitPreload';
import { portraitIdFor } from './portraits';

const DIR = path.resolve(__dirname, '../../data/dialogue');
const file = (name: string): unknown => JSON.parse(fs.readFileSync(path.join(DIR, `${name}.json`), 'utf8'));

/** Every speaker of a raw dialogue file, read straight from the JSON (dialogue lines and barks, pups folded as the game does). */
function rawSpeakers(f: unknown): string[] {
  const d = f as { dialogues?: Record<string, { lines?: Array<{ speaker?: string }> }>; barks?: Array<{ speaker?: string }> };
  const out = new Set<string>();
  for (const dl of Object.values(d.dialogues ?? {})) for (const l of dl.lines ?? []) if (l.speaker) out.add(SPEAKER_ALIASES[l.speaker] ?? l.speaker);
  for (const b of d.barks ?? []) if (b.speaker) out.add(SPEAKER_ALIASES[b.speaker] ?? b.speaker);
  return [...out];
}

describe('mission portrait preload list (P2-134)', () => {
  it('barks of chapter 1 live in CH1', () => {
    expect(barkFileFor('night_cook')).toBe('CH1');
  });

  it('P3-001: barks of chapter 2 live in CH2, and the CH1 line is a fallback speaker source', () => {
    expect(barkFileFor('staff', 2)).toBe('CH2');
    const speakers = missionSpeakers(null, { CH2: file('CH2'), CH1: file('CH1') }, ['staff', 'night_cook'], 2);
    expect(speakers).toContain('staff');
    expect(speakers).toContain('night_cook');
  });

  it('M02: every speaker of its dialogue and barks, plus the night cook it spawns, and nobody else', () => {
    const archetypes = missionArchetypes(M02_MISSION);
    expect(archetypes).toEqual([COOK_SPAWN.archetype]);
    const speakers = missionSpeakers(file('M02'), { CH1: file('CH1') }, archetypes);
    for (const s of rawSpeakers(file('M02'))) expect(speakers).toContain(s);
    expect(speakers).toContain('night_cook');
    expect(speakers).not.toContain('officer');
    const ids = portraitIdsFor(speakers);
    expect(ids).toContain('portrait_human_night_cook');
    for (const s of speakers) {
      const id = portraitIdFor(s);
      if (id) expect(ids).toContain(id);
    }
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('M01: every speaker of its dialogue and barks (no barking humans)', () => {
    expect(missionArchetypes(M01_MISSION)).toEqual([]);
    const speakers = missionSpeakers(file('M01'), { CH1: file('CH1') }, []);
    expect(speakers.sort()).toEqual(rawSpeakers(file('M01')).sort());
    expect(speakers).toContain('pup'); // pup1 and pup2 share one speaker
  });

  it('an archetype with no bark lines still counts (its fallback bark speaks as it)', () => {
    expect(missionSpeakers(null, {}, ['mori'])).toEqual(['mori']);
    expect(missionArchetypes({ actors: [{ archetype: 'officer' }], barkers: ['night_cook', 'officer'] })).toEqual(['night_cook', 'officer']);
  });

  it('decodes every portrait of the list into the cache before it resolves', async () => {
    const decoded: string[] = [];
    const cache = new PortraitCache((url) => ({ img: url, done: Promise.resolve().then(() => void decoded.push(url)) }));
    const files: Record<string, unknown> = { M02: file('M02'), CH1: file('CH1') };
    const r = await preloadMissionPortraits({ mission: 'M02', archetypes: ['night_cook', 'night_cook'], cache, imageUrl: (id) => `u/${id}`, loadFile: async (n) => files[n] ?? null });
    expect(r.archetypes).toEqual(['night_cook']);
    expect(r.ready).toBe(r.ids.length);
    for (const id of r.ids) expect(cache.ready(`u/${id}`)).toBe(true);
    expect(decoded.sort()).toEqual(r.ids.map((id) => `u/${id}`).sort());
  });

  it('a missing dialogue file or image file never throws', async () => {
    const cache = new PortraitCache((url) => ({ img: url, done: url.includes('haru') ? Promise.reject(new Error('404')) : Promise.resolve() }));
    const r = await preloadMissionPortraits({ mission: 'M02', archetypes: ['night_cook'], cache, imageUrl: (id) => (id === 'portrait_ginko' ? null : `u/${id}`), loadFile: async (n) => (n === 'M02' ? file('M02') : null) });
    expect(r.ids).toContain('portrait_haru');
    expect(cache.state('u/portrait_haru')).toBe('failed');
    expect(cache.state('u/portrait_ginko')).toBeNull();
    expect(r.ready).toBe(r.ids.length - 2);
  });
});

describe('PortraitCache (P2-134)', () => {
  it('loads a url once, reports loading then ready', async () => {
    let calls = 0;
    let release: () => void = () => undefined;
    const cache = new PortraitCache(() => {
      calls++;
      return { img: null, done: new Promise<void>((r) => (release = r)) };
    });
    const a = cache.load('x');
    const b = cache.load('x');
    expect(calls).toBe(1);
    expect(cache.ready('x')).toBe(false);
    expect(cache.state('x')).toBe('loading');
    release();
    expect(await a).toBe(true);
    expect(await b).toBe(true);
    expect(cache.ready('x')).toBe(true);
    expect(cache.describe()).toEqual({ x: 'ready' });
  });
});
