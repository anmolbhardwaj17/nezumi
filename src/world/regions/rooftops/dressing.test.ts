import { describe, expect, it } from 'vitest';
import { DRESS_HOLES, HOSE, MACH, POTTING, ROOF_B_RING, ROOF_C_RING, TARP, tarpGeometry } from './dressing';
import { CABLE, GUTTER_SLIDE, MACHINE, ROOFTOPS_ANCHORS, SPOON, STAIR } from './layout';

type R2 = { min: [number, number]; max: [number, number] };
/** Distance from a point to a segment (2D). */
const segDist = (p: [number, number], a: [number, number], b: [number, number]): number => {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dz));
};
/** Nearest distance from a rect to a path (sampled along the rect's edges). */
const rectToPath = (r: R2, path: Array<[number, number]>): number => {
  let best = Infinity;
  for (let i = 0; i <= 20; i++) {
    const u = i / 20;
    const pts: Array<[number, number]> = [
      [r.min[0] + (r.max[0] - r.min[0]) * u, r.min[1]],
      [r.min[0] + (r.max[0] - r.min[0]) * u, r.max[1]],
      [r.min[0], r.min[1] + (r.max[1] - r.min[1]) * u],
      [r.max[0], r.min[1] + (r.max[1] - r.min[1]) * u],
    ];
    for (const p of pts) for (let k = 0; k + 1 < path.length; k++) best = Math.min(best, segDist(p, path[k] as [number, number], path[k + 1] as [number, number]));
  }
  return best;
};

describe('P7-276 rooftops dressing', () => {
  it('the tarp is a draped sheet: a low heap in the middle, its hem flat on the roof, never under the floor', () => {
    const w = TARP.x1 - TARP.x0;
    const d = TARP.z1 - TARP.z0;
    const g = tarpGeometry(w, d, TARP.h);
    const p = g.attributes['position'];
    expect(p).toBeDefined();
    let top = 0;
    let hem = 0;
    let edge = 0;
    for (let i = 0; i < (p?.count ?? 0); i++) {
      const x = p?.getX(i) ?? 0;
      const y = p?.getY(i) ?? 0;
      const z = p?.getZ(i) ?? 0;
      expect(y).toBeGreaterThanOrEqual(0.004 - 1e-9);
      top = Math.max(top, y);
      if (Math.abs(x) > w / 2 - 1e-6 || Math.abs(z) > d / 2 - 1e-6) {
        edge++;
        if (y < 0.01) hem++;
      }
    }
    expect(top).toBeGreaterThan(TARP.h * 0.8);
    expect(top).toBeLessThan(TARP.h * 1.15);
    expect(hem).toBe(edge);
  });

  it("the solids' cat nav holes stay off the routes and mission paths on roof A and roof B", () => {
    // Roof A: the walk from the ladder north past the hut to the laundry roof (m22Routes ladderToLaundry, rooftops_routes.js)
    // and route B's sprint to the blocks; the crate stair's approach.
    const roofA: Array<Array<[number, number]>> = [
      [[2.0, 0.75], [3.6, 2.2], [3.6, 8.5], [3.0, 9.6]],
      [[2.0, 0.75], [7.6, 4.0]],
      [[3.0, 9.6], [STAIR.x0 + 0.9, STAIR.z0 - 0.4], [STAIR.x0 + 0.3, STAIR.z0 - 0.32]],
      [[3.0, 9.6], [4.2, 11.6]],
    ];
    for (const r of DRESS_HOLES.a) for (const path of roofA) expect(rectToPath(r, path)).toBeGreaterThan(0.2);
    // Roof B: off the gutter slide's foot to the spoon's run up, and M22's walk back round the stand.
    const roofB: Array<Array<[number, number]>> = [
      [[GUTTER_SLIDE.x1 + 0.3, GUTTER_SLIDE.z], [SPOON.x, SPOON.hingeZ - SPOON.runup]],
      [[11.9, 8.3], [12.5, 7.2]],
    ];
    for (const r of DRESS_HOLES.b) for (const path of roofB) expect(rectToPath(r, path)).toBeGreaterThan(0.3);
    expect(POTTING.z1).toBeLessThan(GUTTER_SLIDE.z - 0.5);
    expect(HOSE.z + HOSE.r).toBeLessThan(7.2 - 0.3);
  });

  it("attempt 2's solids on the machine room roof and roof C stay off the walks and clear of the cable", () => {
    const nest = ROOFTOPS_ANCHORS['karasu_nest']?.pos ?? [14.25, 0.9, 10.75];
    const ant = ROOFTOPS_ANCHORS['antenna']?.pos ?? [21.0, 0, 10.0];
    const n2: [number, number] = [nest[0], nest[2]];
    // The dish to the cable (TAIL), route B off the tank lid, route A off the pump box, M22's cap and roof B walks.
    const mach: Array<Array<[number, number]>> = [
      [n2, [CABLE.x0 - 0.1, CABLE.z]],
      [[14.0, 7.35], n2],
      [[13.175, 10.42], n2],
      [[14.0, MACHINE.z0 + 0.3], n2],
      [[12.6, 8.3], n2],
    ];
    for (const r of DRESS_HOLES.m) for (const path of mach) expect(rectToPath(r, path)).toBeGreaterThan(0.3);
    for (const p of [MACH.drain]) expect(Math.abs(p.z - CABLE.z)).toBeGreaterThan(0.35);
    // Roof C: the walk from the junction crate to the antenna and on to the crossing board, and the mast's north side.
    const roofC: Array<Array<[number, number]>> = [[[19.6, CABLE.z], [ant[0], ant[2]], [21.4, 11.4], [23.2, 12.8]]];
    for (const r of DRESS_HOLES.c) for (const path of roofC) expect(rectToPath(r, path)).toBeGreaterThan(0.5);
    // Every new solid stands within 2 m of the audit poses it dresses.
    for (const p of [ROOF_C_RING.drain, ROOF_C_RING.bricks, ROOF_C_RING.pail]) expect(Math.hypot(p.x - 19.6, p.z - 3.6)).toBeLessThan(2.0);
    for (const p of [MACH.drain]) expect(Math.hypot(p.x - 15.2, p.z - 10.0)).toBeLessThan(2.0);
    // Roof B's pail stands within 1.5 m of the roof B audit pose and far from the cable.
    expect(Math.hypot(ROOF_B_RING.pail.x - 10.4, ROOF_B_RING.pail.z - 1.6)).toBeLessThan(1.5);
    expect(Math.hypot(ROOF_B_RING.pail.x - CABLE.x0, ROOF_B_RING.pail.z - CABLE.z)).toBeGreaterThan(4);
  });
});
