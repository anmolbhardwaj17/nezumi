import { describe, expect, it } from 'vitest';
import { isKnownWord } from '../../signage/words';
import { CRANE } from './docksLayout';
import { CRANE_DECALS, dressingSolids, WAREHOUSE_DECALS, WAREHOUSE_SIGNS, type Footprint } from './dressing';
import { BALE_HI, BALE_LO, DOCK_DOOR, FORK, HARBOR_ANCHORS, HARBOR_HIDE_SPOTS, LOAD_E, LOAD_N, LOAD_W, RISER, STAIR, STOCK, TROLLEY, WEST_DOOR, WH } from './layout';

type P = [number, number];

/** Distance from a point to a footprint (0 inside). */
const rectDist = (f: Footprint, x: number, z: number): number => Math.hypot(Math.max(f.x0 - x, 0, x - f.x1), Math.max(f.z0 - z, 0, z - f.z1));

/** The least distance from a polyline (sampled every 2 cm) to a footprint. */
function lineDist(f: Footprint, pts: readonly P[]): number {
  let d = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i] as P, pts[i + 1] as P];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.02));
    for (let k = 0; k <= n; k++) d = Math.min(d, rectDist(f, a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n));
  }
  return d;
}

const at = (id: string): P => {
  const a = HARBOR_ANCHORS[id]?.pos;
  return a ? [a[0], a[2]] : [NaN, NaN];
};

/**
 * P7-279: the warehouse's goods stand off every walk a rat or a man takes on its floor: M44's way in from the west door,
 * routes A and B (M46's start and end), the staff's lanes (a man needs 0.6 m), the hide spots and the doors.
 */
describe('harbor warehouse dressing footprints', () => {
  const solids = dressingSolids();

  it('keeps the rat walks clear (0.35 m) and the staff lanes clear (0.6 m)', () => {
    const rat: Array<[string, P[]]> = [
      ['M44 west door to the floor', [at('west_door'), at('warehouse_floor')]],
      ['M46 and route A to the stair', [at('warehouse_floor'), [12.4, 7.2], [14.0, 6.5], at('a_foot')]],
      ['route B to the forklift', [at('warehouse_floor'), [13.1, 15.75]]],
      ['route A off the bales to the door', [at('a_floor'), at('warehouse_door')]],
      ['M46 past the tarp to the door', [[26.1, 12.8], [27.4, 12.8], [26.9, 15.0], [25.4, 16.0], at('warehouse_door')]],
      ['route B off the riser to the door', [[RISER.x - 0.05, RISER.z], at('b_riser_foot'), at('warehouse_door')]],
    ];
    const men: Array<[string, P[]]> = [
      ['the worker', [at('lane_w'), at('lane_e')]],
      ['the Kujo man', [at('lane_door'), at('lane_s')]],
      ['out of the door', [at('lane_door'), at('warehouse_door')]],
    ];
    for (const f of solids) {
      for (const [name, pts] of rat) expect(lineDist(f, pts), `${f.id} vs ${name}`).toBeGreaterThan(0.35);
      for (const [name, pts] of men) expect(lineDist(f, pts), `${f.id} vs ${name}`).toBeGreaterThan(0.6);
      for (const h of HARBOR_HIDE_SPOTS) expect(rectDist(f, h.pos[0], h.pos[2]), `${f.id} vs ${h.id}`).toBeGreaterThan(h.radius + 0.2);
    }
  });

  it('stands inside the walls, off the doors, and off the stock, loads, trolley and forklift already there', () => {
    const old = [...STAIR, LOAD_W, LOAD_E, LOAD_N, BALE_HI, BALE_LO, ...STOCK];
    const kept: Array<[string, number, number, number, number]> = [
      ...old.map((s): [string, number, number, number, number] => [s.id, s.x0, s.x1, s.z0, s.z1]),
      ['trolley', TROLLEY.x - TROLLEY.l / 2, TROLLEY.x + TROLLEY.l / 2, TROLLEY.z - TROLLEY.w / 2, TROLLEY.z + TROLLEY.w / 2],
      ['forklift', FORK.x0, FORK.tineX1, FORK.z - 0.65, FORK.z + 0.65],
    ];
    for (const f of solids) {
      expect(f.x0, f.id).toBeGreaterThanOrEqual(WH.x0);
      expect(f.x1, f.id).toBeLessThanOrEqual(WH.x1);
      expect(f.z0, f.id).toBeGreaterThanOrEqual(WH.z0);
      expect(f.z1, f.id).toBeLessThanOrEqual(WH.z1);
      // The west door's opening and the dock door's (a metre in front of each).
      expect(f.x0 > WH.x0 + 1.2 || f.z1 < WEST_DOOR.z0 - 0.2 || f.z0 > WEST_DOOR.z1 + 0.2, `${f.id} in the west door`).toBe(true);
      expect(f.z1 < WH.z1 - 1.2 || f.x1 < DOCK_DOOR.x0 - 0.2 || f.x0 > DOCK_DOOR.x1 + 0.2, `${f.id} in the dock door`).toBe(true);
      for (const [id, x0, x1, z0, z1] of kept) {
        const overlap = f.x0 < x1 - 0.01 && f.x1 > x0 + 0.01 && f.z0 < z1 - 0.01 && f.z1 > z0 + 0.01;
        expect(overlap, `${f.id} overlaps ${id}`).toBe(false);
      }
    }
  });

  it('every sign reads only words from the word list; decals sit on their floors and walls', () => {
    for (const s of WAREHOUSE_SIGNS) for (const w of s.spec.lines) expect(isKnownWord(w), `${s.id}: ${w}`).toBe(true);
    for (const d of WAREHOUSE_DECALS) {
      if (d.orient === 'ground') expect(d.pos[1], d.id).toBeLessThan(0.005);
      else expect(Math.min(Math.abs(d.pos[2] - WH.z0), Math.abs(d.pos[2] - WH.z1)), d.id).toBeLessThan(0.01);
    }
    for (const d of CRANE_DECALS) if (d.orient === 'ground') expect(d.pos[1] - CRANE.top, d.id).toBeLessThan(0.005);
  });
});
