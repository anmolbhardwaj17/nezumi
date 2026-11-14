import { describe, expect, it } from 'vitest';
import { bearingOf, buildSkyline, polar, SKY, skyTime, type SkyTime } from './skyline';
import { ATLAS, atlasUv, GLOW_UV, glowAtlasPixels, windowAtlasPixels } from './skylineTextures';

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

  it('P7-261: facades carry window atlas attributes; the glows use the atlas rects', () => {
    const b = buildSkyline('night');
    const win = b.plain.getAttribute('win');
    const uv = b.plain.getAttribute('winUv');
    expect(win.count).toBe(b.plain.getAttribute('position').count);
    expect(uv.count).toBe(win.count);
    let windowed = 0;
    for (let i = 0; i < win.count; i++) {
      if (win.getX(i) > 0) windowed++;
      expect(win.getY(i)).toBeGreaterThanOrEqual(0);
      expect(win.getY(i)).toBeLessThanOrEqual(1);
    }
    // A large share of every vertex (hills, ground and water included) is windowed facade: a dense city, not plain boxes.
    expect(windowed / win.count).toBeGreaterThan(0.2);
    const guv = b.glows.getAttribute('uv');
    for (let i = 0; i < guv.count; i++) {
      expect(guv.getX(i)).toBeGreaterThan(0);
      expect(guv.getX(i)).toBeLessThan(1);
    }
    expect(GLOW_UV.streak[0]).toBeGreaterThanOrEqual(0.5);
  });

  it('P7-261: the window atlas lights about the planned share at night and none by day', () => {
    const lit = (t: SkyTime): number => {
      const px = windowAtlasPixels(t);
      let on = 0;
      let glass = 0;
      for (let i = 0; i < px.length; i += 4) {
        if ((px[i + 3] as number) === 0) continue;
        glass++;
        if (Math.max(px[i] as number, px[i + 1] as number, px[i + 2] as number) > 150) on++;
      }
      return on / glass;
    };
    expect(lit('night')).toBeGreaterThan(0.25);
    expect(lit('night')).toBeLessThan(0.6);
    // By day the glass holds the sky: no warm lit pane (blue never under red).
    const day = windowAtlasPixels('day');
    for (let i = 0; i < day.length; i += 4) if ((day[i + 3] as number) > 0) expect(day[i + 2] as number).toBeGreaterThanOrEqual(day[i] as number);
    expect(glowAtlasPixels().length).toBe(128 * 128 * 4);
    // A facade's columns stay inside its style's half of the atlas.
    for (const c0 of [0, 7, 31, 63, 1000]) {
      const [u0, , u1] = atlasUv('flats', c0, 3, 20, 9);
      expect(u0).toBeGreaterThanOrEqual(0);
      expect(u1).toBeLessThanOrEqual(ATLAS.office / ATLAS.cols + 1e-9);
      const [o0, , o1] = atlasUv('office', c0, 3, 32, 9);
      expect(o0).toBeCloseTo(0.5, 9);
      expect(o1).toBeCloseTo(1, 9);
    }
  });
});
