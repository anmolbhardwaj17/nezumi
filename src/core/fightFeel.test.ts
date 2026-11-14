import { describe, expect, it } from 'vitest';
import { applyFightFeel } from './fightFeel';
import { FixedStepLoop } from './loop';
import { SettingsStore, defaultSettings, normalizeSettings } from './settings';

const spy = () => {
  const calls: string[] = [];
  return { calls, loop: { hitStop: (s: number) => void calls.push(`hold ${s}`), slowMo: (s: number, k: number) => void calls.push(`slow ${s} ${k}`) } };
};

describe('Reduce motion (P7-111)', () => {
  it('is off by default and loads off from an older file', () => {
    expect(defaultSettings().access.reduceMotion).toBe(false);
    expect(normalizeSettings({ access: { subtitles: false } }).access.reduceMotion).toBe(false);
    expect(normalizeSettings({ access: { reduceMotion: 'yes' } }).access.reduceMotion).toBe(false);
  });
  it('persists with the other settings', () => {
    const data: Record<string, string> = {};
    const storage = { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v), removeItem: (k: string) => void delete data[k] };
    new SettingsStore(storage).setAccess({ reduceMotion: true });
    expect(new SettingsStore(storage).load().access.reduceMotion).toBe(true);
  });
  it('off: a hit stop and a slow motion reach the loop', () => {
    const { calls, loop } = spy();
    expect(applyFightFeel(loop, { kind: 'hitstop', sec: 0.06 }, false)).toBe(true);
    expect(applyFightFeel(loop, { kind: 'slowmo', sec: 0.5, k: 0.3 }, false)).toBe(true);
    expect(calls).toEqual(['hold 0.06', 'slow 0.5 0.3']);
  });
  it('on: neither reaches the loop, so the real loop never holds or slows', () => {
    const real = new FixedStepLoop(() => undefined);
    expect(applyFightFeel(real, { kind: 'hitstop', sec: 0.06 }, true)).toBe(false);
    expect(applyFightFeel(real, { kind: 'slowmo', sec: 0.5, k: 0.3 }, true)).toBe(false);
    expect(real.feelInfo()).toEqual({ hold: 0, slow: 0, k: 1 });
    expect(real.feelStats.holds + real.feelStats.slows).toBe(0);
    applyFightFeel(real, { kind: 'hitstop', sec: 0.06 }, false);
    expect(real.feelInfo().hold).toBeGreaterThan(0);
  });
});
