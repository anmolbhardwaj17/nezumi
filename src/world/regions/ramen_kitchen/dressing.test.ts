import { describe, expect, it } from 'vitest';
import { boundsOf, PartBuilder } from '../../prefabs/parts';
import { PropKit } from '../../prefabs/propKit';
import { BROOM, dressFootprints, KITCHEN_DRESS_PLACEMENTS, KITCHEN_DRESS_PREFABS } from './dressing';
import { KITCHEN_PREFABS } from './props';
import { BIN, CLOG, DOOR, DOOR_MAT, KITCHEN, KITCHEN_ANCHORS, KITCHEN_HIDE_SPOTS, KITTEN_BASKET, M10_CANDLE, SACKS } from './layout';

type Rect = { min: [number, number]; max: [number, number] };
const overlaps = (a: Rect, b: Rect): boolean => a.min[0] < b.max[0] && a.max[0] > b.min[0] && a.min[1] < b.max[1] && a.max[1] > b.min[1];
const around = (x: number, z: number, r: number): Rect => ({ min: [x - r, z - r], max: [x + r, z + r] });
/** Distance from a rect to a point (0 inside). */
const rectDist = (r: Rect, x: number, z: number): number => Math.hypot(Math.max(r.min[0] - x, 0, x - r.max[0]), Math.max(r.min[1] - z, 0, z - r.max[1]));

describe('ramen kitchen back door dressing (P7-287)', () => {
  it('prefab sizes match the declared size (5 percent)', () => {
    for (const d of KITCHEN_DRESS_PREFABS) {
      const b = new PartBuilder();
      d.build(b);
      const geos = b.build();
      const box = boundsOf(geos.values());
      const measured = [box.max.x - box.min.x, box.max.y, box.max.z - box.min.z];
      measured.forEach((m, i) => expect(Math.abs(m - (d.size[i] as number)), `${d.id} axis ${i}: ${m.toFixed(3)} vs ${d.size[i]}`).toBeLessThanOrEqual(Math.max(0.01, (d.size[i] as number) * 0.05)));
      geos.forEach((g) => g.dispose());
    }
  });

  it('stands on the south wall line beside the door frame, off the door, the mat and the sacks', () => {
    const frame: Rect = { min: [DOOR.cx - 0.52, KITCHEN.z1 - 0.12], max: [DOOR.cx + 0.52, KITCHEN.z1] };
    const mat: Rect = { min: [DOOR_MAT.x0, DOOR_MAT.z0], max: [DOOR_MAT.x1, DOOR_MAT.z1] };
    const sacks: Rect = { min: [SACKS.x0, SACKS.z0], max: [SACKS.x1, SACKS.z1] };
    for (const f of dressFootprints()) {
      expect(f.min[1], f.id).toBeGreaterThan(KITCHEN.z1 - 0.14);
      // The broom's fan rests its east corner on the mat's corner (3 cm), tipped up over it.
      const floor = f.id === 'kit_broom' ? [['frame', frame], ['sacks', sacks]] : [['frame', frame], ['mat', mat], ['sacks', sacks]];
      for (const [name, r] of floor as Array<[string, Rect]>) expect(overlaps(f, r), `${f.id} vs ${name}`).toBe(false);
    }
  });

  it('keeps the hide spots, the anchors, the bin, the clogs, the past kitten basket and M10 candle clear', () => {
    const feet = dressFootprints();
    for (const f of feet) for (const h of KITCHEN_HIDE_SPOTS.filter((s) => s.id !== 'hide_trash_bin')) expect(rectDist(f, h.pos[0], h.pos[2]), `${f.id} vs ${h.id}`).toBeGreaterThan(h.radius);
    const rects: Array<[string, Rect]> = [
      ...Object.entries(KITCHEN_ANCHORS)
        .filter(([, a]) => a.pos[1] < 0.01)
        .map(([id, a]): [string, Rect] => [id, around(a.pos[0], a.pos[2], 0.12)]),
      ['bin', around(BIN.x, BIN.z, 0.27)],
      ['clog', { min: [CLOG.x - 0.18, CLOG.z - 0.49], max: [CLOG.x + 0.04, CLOG.z + 0.125] }],
      ['kitten_basket', around(KITTEN_BASKET.x, KITTEN_BASKET.z, 0.26)],
      ['m10_candle', around(M10_CANDLE.x, M10_CANDLE.z, 0.08)],
    ];
    for (const f of feet) for (const [id, r] of rects) expect(overlaps(f, r), `${f.id} vs ${id}`).toBe(false);
  });

  it('the broom leaves the way in front of it to the gap behind the bin (the bin hide) a rat wide', () => {
    const broom = dressFootprints().find((f) => f.id === 'kit_broom');
    expect(broom).toBeDefined();
    // The bin is a 0.263 m round at BIN; between its edge and the broom's foot a rat (a 3 cm capsule) passes.
    if (broom) expect(rectDist(broom, BIN.x, BIN.z) - 0.263).toBeGreaterThan(0.065);
    expect(BROOM.d).toBeLessThan(0.15);
    const kit = new PropKit().register(KITCHEN_PREFABS).register(KITCHEN_DRESS_PREFABS);
    for (const p of KITCHEN_DRESS_PLACEMENTS) expect(kit.def(p.id).colliders?.().length, p.id).toBe(1);
    kit.dispose();
  });
});
