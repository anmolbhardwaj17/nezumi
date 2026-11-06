import { describe, expect, it } from 'vitest';
import { SKY_MAP, SLAM, skyAt, slamAt, slamsIn } from './stormFx';

describe('harbor storm (P6-025)', () => {
  it('a wave slam per cell, on the lip, gaps long enough to hear each', () => {
    const list = Array.from({ length: 40 }, (_, n) => slamAt(n));
    for (const s of list) {
      expect(s.x).toBeGreaterThanOrEqual(SLAM.x[0]);
      expect(s.x).toBeLessThanOrEqual(SLAM.x[1]);
      expect(s.strength).toBeGreaterThanOrEqual(SLAM.strength[0]);
      expect(s.strength).toBeLessThanOrEqual(SLAM.strength[1]);
    }
    for (let i = 1; i < list.length; i++) {
      const gap = (list[i]?.t ?? 0) - (list[i - 1]?.t ?? 0);
      expect(gap).toBeGreaterThanOrEqual(SLAM.cell - SLAM.jitter);
      expect(gap).toBeLessThanOrEqual(SLAM.cell + SLAM.jitter);
    }
  });

  it('slamsIn walks every slam once over any steps', () => {
    const seen: number[] = [];
    for (let t = 0; t < 60; t += 0.137) for (const s of slamsIn(t, t + 0.137)) seen.push(s.n);
    expect(seen).toEqual([...new Set(seen)]);
    expect(seen.length).toBeGreaterThanOrEqual(9);
    expect(slamsIn(5, 5)).toEqual([]);
    expect(slamsIn(9, 3)).toEqual([]);
  });

  it('the sky map is dark up high, lifted low down, warmer to the south, and wraps', () => {
    const lum = (c: number[]): number => (c[0] as number) * 0.2126 + (c[1] as number) * 0.7152 + (c[2] as number) * 0.0722;
    expect(lum(skyAt(0.5, 0.9))).toBeLessThan(lum(skyAt(0.5, 0.12)));
    for (const v of [0.02, 0.2, 0.6, 1]) for (const u of [0, 0.3, 0.7]) for (const k of skyAt(u, v)) expect(k).toBeLessThanOrEqual(Math.max(...SKY_MAP.sodium) + 1);
    const a = skyAt(0, 0.2);
    const b = skyAt(1, 0.2);
    a.forEach((x, i) => expect(x).toBeCloseTo(b[i] as number, 3));
    const warm = (c: number[]): number => (c[0] as number) - (c[2] as number);
    expect(warm(skyAt(0.5, 0.1))).toBeGreaterThan(warm(skyAt(0, 0.1)));
  });
});
