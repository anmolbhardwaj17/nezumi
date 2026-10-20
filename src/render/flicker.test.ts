import { describe, expect, it } from 'vitest';
import { Flicker, flashStats, MACHINE_LAMP, neonBuzzStarts, NEON, STEADY, VENDING_FLICKER, SweepSchedule, sweepEnvelope, tubeStutter, tubeStutterStealth, TvScreen, type FlickerKind } from './flicker';

const DT = 1 / 240;
const SECONDS = 60;

function series(f: Flicker, calm: boolean, t0 = 0, sec = SECONDS): { level: number[]; lum: number[] } {
  const level: number[] = [];
  const lum: number[] = [];
  for (let i = 0; i < sec / DT; i++) {
    const s = f.sample(t0 + i * DT, calm);
    level.push(s.level);
    lum.push(s.lum);
  }
  return { level, lum };
}

const KINDS: Array<[FlickerKind, number, [number, number]]> = [
  ['neon', 11, [NEON.floor, 1]],
  ['neon', 9001, [NEON.floor, 1]],
  ['vending', 7, [0.25, 1]],
  ['tv', 17, [0.25, 1]],
  ['tv', 523, [0.25, 1]],
  ['tube', 0, [0.26, 1]],
  ['candle', 0.7, [0.8, 1.2]],
  // P3-024: pachinko machine lamps (attract pulse, chase sparkle, reach blinks).
  ['machine', 3, [MACHINE_LAMP.floor, 1]],
  ['machine', 4407, [MACHINE_LAMP.floor, 1]],
];

describe('flicker generators (P2B-026)', () => {
  it.each(KINDS)('%s (seed %s): brightness stays in its range over 60 s', (kind, seed, [lo, hi]) => {
    const { level } = series(new Flicker(kind, seed), false);
    expect(Math.min(...level)).toBeGreaterThanOrEqual(lo);
    expect(Math.max(...level)).toBeLessThanOrEqual(hi);
    // It does move (a flicker, not a constant).
    expect(Math.max(...level) - Math.min(...level)).toBeGreaterThan(0.02);
  });

  it.each(KINDS)('%s (seed %s): no swing over 0.15 faster than 3 Hz over 60 s (photosensitive rule)', (kind, seed) => {
    const { lum } = series(new Flicker(kind, seed), false);
    const st = flashStats(lum, DT, 0.15);
    expect(st.maxRate).toBeLessThanOrEqual(3);
    expect(st.maxPerSecond).toBeLessThanOrEqual(6);
  });

  it('guard (P2B-033): the vending stutter keeps its dips at least 0.4 s apart (2.5 Hz, under the 3 Hz rule)', () => {
    // The P2B-026 verifier measured the stutter right at 3 flashes a second over 120 s of seeds: there is no margin, so a
    // shorter gap must never come in through a tuning change.
    expect(VENDING_FLICKER.gap).toBeGreaterThanOrEqual(0.4);
    expect(1 / VENDING_FLICKER.gap).toBeLessThanOrEqual(2.5);
    // Each dip (plateau plus its two edges) ends well before the next starts.
    expect(VENDING_FLICKER.dur + 2 * VENDING_FLICKER.edge).toBeLessThan(VENDING_FLICKER.gap);
  });

  it('a later minute is safe too (the schedules are not front loaded)', () => {
    for (const kind of ['neon', 'vending', 'tv'] as const) {
      const { lum } = series(new Flicker(kind, 31), false, 3600, 60);
      expect(flashStats(lum, DT).maxRate).toBeLessThanOrEqual(3);
    }
  });

  it('the neon buzz drops come 2 to 6 times a second, irregularly, never at 6 Hz or more', () => {
    for (const seed of [1, 11, 77, 9001]) {
      const s = neonBuzzStarts(0, SECONDS, seed);
      const rate = s.length / SECONDS;
      expect(rate).toBeGreaterThanOrEqual(2);
      expect(rate).toBeLessThanOrEqual(6);
      const gaps = s.slice(1).map((t, i) => t - (s[i] as number));
      expect(1 / Math.min(...gaps)).toBeLessThan(6);
      // Irregular: the gaps are not all the same.
      expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(0.1);
    }
  });

  it('the TV changes colour and brightness at cuts 1.5 to 5 s apart', () => {
    const tv = new TvScreen(17);
    const cuts: number[] = [];
    let last = tv.at(0).scene;
    const colours = new Set<string>();
    for (let i = 0; i < SECONDS / DT; i++) {
      const s = tv.at(i * DT);
      colours.add(s.color.join(','));
      if (s.scene !== last) cuts.push(i * DT);
      last = s.scene;
    }
    expect(colours.size).toBeGreaterThan(2);
    const gaps = cuts.slice(1).map((t, i) => t - (cuts[i] as number));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(1.5 - DT);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(5 + DT);
  });

  it.each(KINDS)('%s: the no flashing setting (calm) gives one constant value', (kind, seed) => {
    const f = new Flicker(kind, seed);
    const { level, lum } = series(f, true, 0, 20);
    expect(new Set(level).size).toBe(1);
    expect(new Set(lum).size).toBe(1);
    expect(level[0]).toBe(STEADY[kind]);
    const c = f.sample(3.3, true).color;
    expect(c === null ? null : c.join(',')).toBe(f.sample(17.9, true).color?.join(',') ?? null);
  });

  it('the kitchen tube keeps its stutter window and dips, but the gem reads the old numbers', () => {
    // Outside the stutter window both are the same (region_openings holds the visual clock at 1 s).
    for (const t of [1, 2, 3.3, 4.1]) expect(tubeStutter(t)).toBe(tubeStutterStealth(t));
    // The old one flickers at about 10 Hz in the window (why the drawn tube changed).
    const old: number[] = [];
    for (let i = 0; i < SECONDS / DT; i++) old.push(tubeStutterStealth(i * DT));
    expect(flashStats(old, DT).maxRate).toBeGreaterThan(3);
    // The new one still dips to 0.28 in every window.
    let dips = 0;
    for (let i = 0; i < SECONDS / DT; i++) if (tubeStutter(i * DT) < 0.3 && tubeStutter((i - 1) * DT) >= 0.3) dips++;
    expect(dips).toBeGreaterThanOrEqual(16);
  });

  it('flashStats counts a 5 Hz square flicker as unsafe and a 2 Hz one as safe', () => {
    const sq = (hz: number): number[] => Array.from({ length: 10 / DT }, (_, i) => (Math.sin(2 * Math.PI * hz * i * DT) > 0 ? 1 : 0.5));
    expect(flashStats(sq(5), DT).maxRate).toBeGreaterThan(3);
    expect(flashStats(sq(2), DT).maxRate).toBeLessThanOrEqual(3);
    // Small fast buzz is free.
    const buzz = Array.from({ length: 10 / DT }, (_, i) => 1 - 0.12 * (Math.sin(2 * Math.PI * 8 * i * DT) > 0 ? 1 : 0));
    expect(flashStats(buzz, DT).swings).toBe(0);
  });
});

describe('sweep schedule (P2B-026 car headlights)', () => {
  it('passes come 25 to 60 s apart from a seed, the same every run', () => {
    const a = new SweepSchedule(5, 25, 60, 3);
    const b = new SweepSchedule(5, 25, 60, 3);
    const s = a.between(0, 1200);
    expect(s).toEqual(b.between(0, 1200));
    expect(s[0]).toBeLessThanOrEqual(25);
    const gaps = s.slice(1).map((t, i) => t - (s[i] as number));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(25);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(60);
    const first = s[0] as number;
    expect(a.at(first + 1.5)?.u).toBeCloseTo(0.5, 6);
    expect(a.at(first + 3.1)).toBeNull();
    expect(a.next(first)).toBe(s[1]);
  });

  it('the envelope peaks at the middle of the pass and is 0 at its ends', () => {
    expect(sweepEnvelope(0)).toBe(0);
    expect(sweepEnvelope(1)).toBe(0);
    expect(sweepEnvelope(0.5)).toBeCloseTo(1, 9);
    expect(sweepEnvelope(0.25)).toBeLessThan(sweepEnvelope(0.5));
  });
});
