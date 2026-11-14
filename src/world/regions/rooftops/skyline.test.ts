import { describe, expect, it } from 'vitest';
import { bearingOf, buildSkyline, polar, SKY, skyTime, type SkyTime } from './skyline';

const TIMES: SkyTime[] = ['night', 'dusk', 'day'];

describe('rooftops skyline (P7-252)', () => {
  it('stays outside the roofs and inside the camera far plane (120 m) round the centre', () => {
    for (const time of TIMES) {
      const b = buildSkyline(time);
      for (const g of [b.plain, b.glows]) {
        const pos = g.getAttribute('position');
        for (let i = 0; i < pos.count; i++) {
          const r = Math.hypot(pos.getX(i) - SKY.c[0], pos.getZ(i) - SKY.c[1]);
          expect(r).toBeGreaterThan(30);
          expect(r).toBeLessThan(98);
        }
      }
    }
  });

  it('keeps to its triangle budget', () => {
    for (const time of TIMES) expect(buildSkyline(time).triangles).toBeLessThan(70000);
  });

  it('lights are HDR points at night and none glow by day; colours are finite', () => {
    const max = (t: SkyTime): number => {
      const a = buildSkyline(t).plain.getAttribute('color').array;
      let m = 0;
      for (let i = 0; i < a.length; i++) {
        expect(Number.isFinite(a[i] as number)).toBe(true);
        m = Math.max(m, a[i] as number);
      }
      return m;
    };
    expect(max('night')).toBeGreaterThan(1.5);
    expect(max('day')).toBeLessThan(1.3);
  });

  it('polar and bearingOf agree; it is deterministic', () => {
    const p = polar(37, 60, 0);
    const b = bearingOf(p[0], p[2]);
    expect(b.a).toBeCloseTo(37, 6);
    expect(b.r).toBeCloseTo(60, 6);
    expect(Array.from(buildSkyline('night').plain.getAttribute('position').array.slice(0, 300))).toEqual(Array.from(buildSkyline('night').plain.getAttribute('position').array.slice(0, 300)));
    expect(skyTime('dusk')).toBe('dusk');
    expect(skyTime('night')).toBe('night');
  });
});
