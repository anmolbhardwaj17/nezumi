import { describe, expect, it } from 'vitest';
import { dressFace, type FaceSpec, type FacadeOut, type FacadeStyle } from './facades';
import type { V3 } from '../../prefabs/parts';

/** Collects every piece a face is dressed with, as world boxes (cylinders as their end points' box). */
function collect(f: FaceSpec, st: FacadeStyle, night = false): { boxes: Array<[V3, V3]>; decals: number; pieces: number } {
  const boxes: Array<[V3, V3]> = [];
  const out: FacadeOut = {
    box: (_m, _c, min, max) => boxes.push([min, max]),
    cyl: (_m, _c, a, b, r) => boxes.push([[Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.min(a[2], b[2]) - r], [Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, Math.max(a[2], b[2]) + r]]),
    decals: [],
  };
  const pieces = dressFace(out, f, st, night, [0x9a6a34]);
  return { boxes, decals: out.decals.length, pieces };
}

/** How far a box stands out of an x face at `at` facing `out`. */
const outOfX = (b: [V3, V3], at: number, o: 1 | -1): number => (o > 0 ? b[1][0] - at : at - b[0][0]);

describe('rooftops facades (P7-177)', () => {
  // Roof C's west face over the cable gap: nothing stands out over 0.35 m (plus a fan disc's thickness), and nothing
  // standing out more than a frame lies near the cable's line.
  const gap: FaceSpec = { axis: 'x', at: 18.5, out: -1, from: 0.1, to: 13.9, y0: -7.6, y1: 0 };
  const style: FacadeStyle = { kind: 'backs', seed: 12, maxOut: 0.35, clear: [[8.7, 11.3]] };

  it('dresses a face with pieces and stains, the same every build', () => {
    const a = collect(gap, style);
    const b = collect(gap, style);
    expect(a.pieces).toBeGreaterThan(40);
    expect(a.pieces).toBe(b.pieces);
    expect(a.boxes).toEqual(b.boxes);
  });

  it('keeps a gap face within its reach and clear of the cable', () => {
    const { boxes } = collect(gap, style);
    for (const bx of boxes) {
      const d = outOfX(bx, gap.at, gap.out);
      expect(d).toBeLessThanOrEqual(0.36);
      expect(d).toBeGreaterThanOrEqual(-1e-6 - 0.04);
      if (d > 0.1) expect(bx[1][2] <= 8.7 || bx[0][2] >= 11.3).toBe(true);
    }
  });

  it('hangs no unit lower than its floor over the street', () => {
    const { boxes } = collect(gap, { ...style, units: 1 });
    for (const bx of boxes) if (outOfX(bx, gap.at, gap.out) > 0.2) expect(bx[0][1]).toBeGreaterThanOrEqual(gap.y0 + 2.2 - 0.33);
  });

  it('gives flats balconies only where it may stand out that far, never below the wall foot', () => {
    const flats: FaceSpec = { axis: 'z', at: 17.6, out: -1, from: -6, to: 8.5, y0: -7.6, y1: 5.4 };
    const deep = collect(flats, { kind: 'flats', seed: 25, bay: 2.4 });
    const shallow = collect(flats, { kind: 'flats', seed: 25, bay: 2.4, maxOut: 0.5 });
    const reach = (r: { boxes: Array<[V3, V3]> }): number => Math.max(...r.boxes.map((bx) => flats.at - bx[0][2]));
    expect(reach(deep)).toBeGreaterThan(0.9);
    expect(reach(shallow)).toBeLessThanOrEqual(0.5);
    for (const bx of deep.boxes) expect(bx[0][1]).toBeGreaterThanOrEqual(flats.y0 - 0.05);
  });
});
