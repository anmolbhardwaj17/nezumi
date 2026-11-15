import { describe, expect, it } from 'vitest';
import { boundsOf, PartBuilder } from '../../prefabs/parts';
import { isKnownWord } from '../../signage/words';
import { BED_SPOT, dressFootprints, EAST_ARCH_SPAN, GD_DRESS_PREFABS, GD_DRESS_SIGNS } from './dressing';
import { GADOSHITA_ANCHORS, GD, ROUTES } from './layout';
import { STALL_SCRAPS, IZAKAYA_FRONT } from '../../../missions/m17/data';

type Rect = { min: [number, number]; max: [number, number] };
const overlaps = (a: Rect, b: Rect): boolean => a.min[0] < b.max[0] && a.max[0] > b.min[0] && a.min[1] < b.max[1] && a.max[1] > b.min[1];
/** Distance from a rect to a segment (sampled along the segment). */
const rectSegDist = (r: Rect, a: [number, number], b: [number, number]): number => {
  let best = Infinity;
  for (let i = 0; i <= 200; i++) {
    const x = a[0] + ((b[0] - a[0]) * i) / 200;
    const z = a[1] + ((b[1] - a[1]) * i) / 200;
    const dx = Math.max(r.min[0] - x, 0, x - r.max[0]);
    const dz = Math.max(r.min[1] - z, 0, z - r.max[1]);
    best = Math.min(best, Math.hypot(dx, dz));
  }
  return best;
};

describe('gadoshita dressing (P7-282)', () => {
  it('prefab sizes match the declared size (5 percent)', () => {
    for (const d of GD_DRESS_PREFABS) {
      const b = new PartBuilder();
      d.build(b);
      const geos = b.build();
      const box = boundsOf(geos.values());
      const measured = [box.max.x - box.min.x, box.max.y, box.max.z - box.min.z];
      measured.forEach((m, i) => expect(Math.abs(m - (d.size[i] as number)), `${d.id} axis ${i}: ${m.toFixed(3)} vs ${d.size[i]}`).toBeLessThanOrEqual(Math.max(0.01, (d.size[i] as number) * 0.05)));
      geos.forEach((g) => g.dispose());
    }
  });

  it('stands only at the two arch ends (x under 4.7 or over 17): the middle of the lane (the stalls, the M17 fight) is untouched', () => {
    for (const f of dressFootprints()) expect(f.max[0] < 4.7 || f.min[0] > 17.0, f.id).toBe(true);
  });

  it('keeps 0.45 m off the floor legs of routes A and B, and 0.5 m off every floor anchor and M17 spot', () => {
    const feet = dressFootprints();
    for (const r of Object.values(ROUTES))
      for (const l of r.legs) {
        if (l.from[1] > 0.01 || l.to[1] > 0.01) continue;
        for (const f of feet) expect(rectSegDist(f, [l.from[0], l.from[2]], [l.to[0], l.to[2]]), `${r.id} ${l.note} vs ${f.id}`).toBeGreaterThan(0.45);
      }
    const spots: Array<[string, number, number]> = [
      ...Object.entries(GADOSHITA_ANCHORS)
        .filter(([, a]) => a.pos[1] < 0.01)
        .map(([id, a]): [string, number, number] => [id, a.pos[0], a.pos[2]]),
      ['izakaya_front', IZAKAYA_FRONT[0], IZAKAYA_FRONT[2]],
      ...STALL_SCRAPS.map((c): [string, number, number] => [c.id, c.pos[0], c.pos[2]]),
    ];
    for (const [id, x, z] of spots) for (const f of feet) expect(overlaps(f, { min: [x - 0.5, z - 0.5], max: [x + 0.5, z + 0.5] }), `${id} vs ${f.id}`).toBe(false);
  });

  it('leaves the shut east arch and the way to it clear, and keeps inside the lane', () => {
    for (const f of dressFootprints()) {
      expect(overlaps(f, { min: [21.5, EAST_ARCH_SPAN.z0], max: [GD.x1, EAST_ARCH_SPAN.z1] }), f.id).toBe(false);
      expect(f.min[0] >= GD.x0 && f.max[0] <= GD.x1 && f.min[1] >= GD.z0 && f.max[1] <= GD.z1, f.id).toBe(true);
    }
    expect(BED_SPOT.z).toBeLessThan(1);
  });

  it('signs use words from the word list only', () => {
    for (const s of GD_DRESS_SIGNS) for (const l of s.spec.lines) expect(isKnownWord(l), `${s.id}: ${l}`).toBe(true);
  });
});
