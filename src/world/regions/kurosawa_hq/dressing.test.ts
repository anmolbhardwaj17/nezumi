import { describe, expect, it } from 'vitest';
import { PartBuilder } from '../../prefabs/parts';
import type { ColliderDesc } from '../../../physics/colliders';
import { dressFootprints, dressRoofParts, FACE, ROOF_EDGE_DECALS, ROOF_EDGE_SMALLS } from './dressing';
import { AC_UNIT, FALL_LANE, KUROSAWA_ANCHORS, PLANT, ROOF, ROUTES, SLICK, TAIL_HOLD_SPOT } from './layout';
import { ARENA_SPOTS, firstBlock, OPEN_LINES, openLine } from './arena';

type Rect = { min: [number, number]; max: [number, number] };
const overlaps = (a: Rect, b: Rect): boolean => a.min[0] < b.max[0] && a.max[0] > b.min[0] && a.min[1] < b.max[1] && a.max[1] > b.min[1];
const rectDist = (r: Rect, x: number, z: number): number => Math.hypot(Math.max(r.min[0] - x, 0, x - r.max[0]), Math.max(r.min[1] - z, 0, z - r.max[1]));

describe('kurosawa roof edge dressing (P7-287)', () => {
  it('builds the cables and the AC, and the AC is the only new solid', () => {
    const b = new PartBuilder();
    const colliders: ColliderDesc[] = [];
    dressRoofParts(b, colliders);
    expect(b.parts.length).toBeGreaterThan(40);
    expect(colliders.map((c) => c.tag)).toEqual(['ac_unit']);
    b.build().forEach((g) => g.dispose());
  });

  it('keeps to the edges: every piece within 0.9 m of a parapet, off the slick, the fall lane and the plant', () => {
    const slick: Rect = { min: [SLICK.x0, SLICK.z0], max: [SLICK.x1, SLICK.z1] };
    const lane: Rect = { min: [FALL_LANE.x0, FALL_LANE.z0], max: [FALL_LANE.x1, FALL_LANE.z1] };
    const plant: Rect = { min: [PLANT.x0, PLANT.z0], max: [PLANT.x1, PLANT.z1] };
    for (const f of dressFootprints()) {
      const cx = (f.min[0] + f.max[0]) / 2;
      const cz = (f.min[1] + f.max[1]) / 2;
      const edge = Math.min(cx - FACE.w, FACE.e - cx, cz - FACE.s, FACE.n - cz);
      expect(edge, `${f.id} at ${cx.toFixed(2)}, ${cz.toFixed(2)}`).toBeLessThan(0.9);
      expect(f.min[0] >= ROOF.x0 && f.max[0] <= ROOF.x1 && f.min[1] >= ROOF.z0 && f.max[1] <= ROOF.z1, f.id).toBe(true);
      expect(overlaps(f, slick), `${f.id} on the slick`).toBe(false);
      expect(overlaps(f, lane), `${f.id} in the fall lane`).toBe(false);
      expect(overlaps(f, plant), `${f.id} in the plant`).toBe(false);
    }
    expect(ROOF_EDGE_DECALS.length).toBeGreaterThan(10);
    expect(ROOF_EDGE_SMALLS.length).toBeGreaterThan(10);
  });

  it('the AC stands off every route, anchor and arena spot, and every fight line stays open', () => {
    const ac: Rect = { min: [AC_UNIT.x0, AC_UNIT.z0], max: [AC_UNIT.x1, AC_UNIT.z1] };
    for (const r of Object.values(ROUTES)) for (const l of r.legs) for (const p of [l.from, l.to]) expect(rectDist(ac, p[0], p[2]), `${r.id} ${l.note}`).toBeGreaterThan(1.0);
    for (const [id, a] of Object.entries(KUROSAWA_ANCHORS)) expect(rectDist(ac, a.pos[0], a.pos[2]), id).toBeGreaterThan(1.0);
    for (const p of Object.values(ARENA_SPOTS)) expect(rectDist(ac, p[0], p[2])).toBeGreaterThan(1.5);
    expect(rectDist(ac, TAIL_HOLD_SPOT.edge[0], TAIL_HOLD_SPOT.edge[2])).toBeGreaterThan(5);
    for (const [a, b] of OPEN_LINES) expect(openLine(ARENA_SPOTS[a], ARENA_SPOTS[b]), `${a} to ${b}: ${firstBlock(ARENA_SPOTS[a], ARENA_SPOTS[b])?.id}`).toBe(true);
    // A line into the corner meets it.
    expect(firstBlock([17.0, 0, 15.1], [19.7, 0, 15.6])?.id).toBe('ac_unit');
  });
});
