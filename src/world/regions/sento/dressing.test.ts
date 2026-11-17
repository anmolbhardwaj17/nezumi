import { describe, expect, it } from 'vitest';
import { PartBuilder, type V3 } from '../../prefabs/parts';
import type { ColliderDesc } from '../../../physics/colliders';
import { dressFootprints, dressSento, FAN, FRONT_DOOR_SPAN, SENTO_DRESS_FILLS, SLIPPER_RACK, TOWEL_BASKET, WALL_LAMP } from './dressing';
import { BASKET_SHELF, ENTRANCE, MASSAGE, PARTITION, CHANGING, GETABAKO, HUMAN_LANE, PIPE, ROUTES, SENTO_ANCHORS, SENTO_HIDE_SPOTS, W_EAST } from './layout';
import { CHEESE } from '../../../missions/m26/data';

type Rect = { min: [number, number]; max: [number, number] };
const overlaps = (a: Rect, b: Rect): boolean => a.min[0] < b.max[0] && a.max[0] > b.min[0] && a.min[1] < b.max[1] && a.max[1] > b.min[1];
const rectDist = (r: Rect, x: number, z: number): number => Math.hypot(Math.max(r.min[0] - x, 0, x - r.max[0]), Math.max(r.min[1] - z, 0, z - r.max[1]));
const rectSegDist = (r: Rect, a: [number, number], b: [number, number]): number => {
  let best = Infinity;
  for (let i = 0; i <= 200; i++) best = Math.min(best, rectDist(r, a[0] + ((b[0] - a[0]) * i) / 200, a[1] + ((b[1] - a[1]) * i) / 200));
  return best;
};

describe('sento dressing (P7-287)', () => {
  it('builds parts and a collider for every floor piece', () => {
    const b = new PartBuilder();
    const colliders: ColliderDesc[] = [];
    dressSento({ b, colliders });
    expect(b.parts.length).toBeGreaterThan(50);
    for (const tag of ['umbrella_stand', 'slipper_rack', 'street_shoes', 'fan_base', 'fan_pole', 'towel_basket']) expect(colliders.some((c) => c.tag === tag), tag).toBe(true);
    b.build().forEach((g) => g.dispose());
  });

  it('stands inside its room: the entrance pieces in the entrance off the front door, the rest east of the attendant lane (x 8 on)', () => {
    for (const f of dressFootprints()) {
      const entrance = f.max[0] < ENTRANCE.x1;
      const room = entrance ? ENTRANCE : CHANGING;
      expect(f.min[0] >= room.x0 && f.max[0] <= room.x1 && f.min[1] >= room.z0 && f.max[1] <= room.z1, f.id).toBe(true);
      if (entrance) expect(overlaps(f, { min: [FRONT_DOOR_SPAN.x0, 0], max: [FRONT_DOOR_SPAN.x1, 0.65] }), `${f.id} vs the front door`).toBe(false);
      else expect(f.min[0], f.id).toBeGreaterThan(8.0);
    }
    expect(SLIPPER_RACK.x0).toBeGreaterThan(GETABAKO.x1);
    // The fan leaves the way along the glass to the massage chair's back (M26's wedge) open, and stands off the chair.
    expect(PARTITION.z0 - (FAN.z + FAN.base)).toBeGreaterThan(0.25);
    expect(MASSAGE.x0 - (FAN.x + FAN.base)).toBeGreaterThan(0.4);
    expect(TOWEL_BASKET.z + TOWEL_BASKET.r).toBeLessThan(BASKET_SHELF.z0);
    expect(TOWEL_BASKET.x + TOWEL_BASKET.r).toBeLessThan(W_EAST.x0);
  });

  it('keeps 0.3 m off the floor legs of routes A and B and the humans\' lane, and off every floor anchor, hide spot and the M26 wedges', () => {
    const feet = dressFootprints();
    for (const r of Object.values(ROUTES))
      for (const l of r.legs) {
        if (Math.abs(l.from[1]) > 0.02 || Math.abs(l.to[1]) > 0.02) continue;
        for (const f of feet) expect(rectSegDist(f, [l.from[0], l.from[2]], [l.to[0], l.to[2]]), `${r.id} ${l.note} vs ${f.id}`).toBeGreaterThan(0.3);
      }
    for (const [name, p] of HUMAN_LANE) for (const f of feet) expect(rectDist(f, p[0], p[2]), `${name} vs ${f.id}`).toBeGreaterThan(0.6);
    for (const [id, a] of Object.entries(SENTO_ANCHORS)) {
      if (Math.abs(a.pos[1]) > 0.02) continue;
      for (const f of feet) expect(rectDist(f, a.pos[0], a.pos[2]), `${id} vs ${f.id}`).toBeGreaterThan(0.3);
    }
    for (const h of SENTO_HIDE_SPOTS) for (const f of feet) expect(rectDist(f, h.pos[0], h.pos[2]), `${h.id} vs ${f.id}`).toBeGreaterThan(h.radius + 0.25);
    for (const f of feet) expect(rectDist(f, CHEESE.massage[0], CHEESE.massage[2]), f.id).toBeGreaterThan(0.4);
    // The pipe's wedge is 1.8 m up, over the basket's corner: nothing reaches it.
    expect(TOWEL_BASKET.x).toBeGreaterThan(PIPE.x0);
  });

  it('the lamp is a bake fill only, its fills 0.25 m off the shelf, the basket and the towel heap (a near fill bakes a part white)', () => {
    expect(WALL_LAMP.bulb[0]).toBeLessThan(W_EAST.x0);
    const boxDist = (p: readonly number[], min: V3, max: V3): number => Math.hypot(Math.max(min[0] - (p[0] ?? 0), 0, (p[0] ?? 0) - max[0]), Math.max(min[1] - (p[1] ?? 0), 0, (p[1] ?? 0) - max[1]), Math.max(min[2] - (p[2] ?? 0), 0, (p[2] ?? 0) - max[2]));
    const S = BASKET_SHELF;
    const T = TOWEL_BASKET;
    for (const [pos] of SENTO_DRESS_FILLS) {
      expect(W_EAST.x0 - pos[0]).toBeGreaterThan(0.25);
      expect(boxDist(pos, [S.x0, 0, S.z0], [W_EAST.x0, S.top, S.z1])).toBeGreaterThan(0.25);
      expect(boxDist(pos, [T.x - T.r, 0, T.z - T.r], [T.x + T.r, T.h + 0.06, T.z + T.r])).toBeGreaterThan(0.25);
      expect(boxDist(pos, [9.9, 0, 0.6], [10.5, 0.1, 1.3])).toBeGreaterThan(0.25);
    }
  });
});
