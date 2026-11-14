import { describe, expect, it } from 'vitest';
import { SG } from './layout';
import { brickTilePixels, buildStreetEnd, buildStreetEndSliced, endTime, haloPixels, type EndSide, type EndTime } from './streetEnds';

const TIMES: EndTime[] = ['night', 'dawn', 'day'];
const SIDES: EndSide[] = ['east', 'west'];

function maxOf(a: ArrayLike<number>): number {
  let m = -Infinity;
  for (let i = 0; i < a.length; i++) m = Math.max(m, a[i] as number);
  return m;
}

describe('shotengai street ends (P7-252)', () => {
  it('stays past the end barriers, out of the arcade', () => {
    for (const side of SIDES) {
      for (const time of TIMES) {
        const b = buildStreetEnd(side, time);
        for (const g of [b.plain, b.brick, b.glows]) {
          if (!g) continue;
          const pos = g.getAttribute('position');
          for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i);
            if (side === 'east') expect(x).toBeGreaterThan(SG.x1 + 0.25);
            else expect(x).toBeLessThan(SG.x0 - 0.25);
          }
        }
      }
    }
  });

  it('keeps to its triangle budget and its draw counts (west one draw, east at most three)', () => {
    for (const time of TIMES) {
      const e = buildStreetEnd('east', time);
      const w = buildStreetEnd('west', time);
      expect(e.triangles).toBeLessThan(40000);
      expect(w.triangles).toBeLessThan(30000);
      expect(w.brick).toBeNull();
      expect(w.glows).toBeNull();
      expect(e.brick).not.toBeNull();
    }
  });

  it('lit points are HDR at night and nothing glows by day; colours are finite', () => {
    for (const side of SIDES) {
      const night = buildStreetEnd(side, 'night').plain.getAttribute('color').array;
      const day = buildStreetEnd(side, 'day').plain.getAttribute('color').array;
      expect(maxOf(night)).toBeGreaterThan(1.5);
      expect(maxOf(day)).toBeLessThan(1.3);
      for (const a of [night, day]) for (let i = 0; i < a.length; i++) expect(Number.isFinite(a[i] as number)).toBe(true);
    }
  });

  it('is deterministic', () => {
    const a = buildStreetEnd('east', 'night').plain.getAttribute('position').array;
    const b = buildStreetEnd('east', 'night').plain.getAttribute('position').array;
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(brickTilePixels()).toEqual(brickTilePixels());
    expect(brickTilePixels().length).toBe(128 * 128 * 4);
    expect(haloPixels().length).toBe(32 * 32 * 4);
  });

  it('maps the region times', () => {
    expect(endTime('night')).toBe('night');
    expect(endTime('dawn')).toBe('dawn');
    expect(endTime('day')).toBe('day');
  });

  it('P7-270: the sliced build paints the same geometry, a few steps a frame', async () => {
    for (const side of SIDES) {
      const a = buildStreetEnd(side, 'night');
      let slices = 0;
      const b = await buildStreetEndSliced(side, 'night', async () => {
        slices++;
      }, -1);
      expect(slices).toBeGreaterThan(4);
      expect(b.triangles).toBe(a.triangles);
      expect(Array.from(b.plain?.getAttribute('position').array ?? [])).toEqual(Array.from(a.plain?.getAttribute('position').array ?? []));
    }
  });
});
