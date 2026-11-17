import { describe, expect, it } from 'vitest';
import { PartBuilder, triangleCount } from '../../prefabs/parts';
import { dressPachinko, gapLadderPlacement, type PachinkoDressSolid } from './dressing';
import { BACK_EXIT_X, CORRIDOR, ISLAND_B, ISLANDS, M11_CCTV, PACHINKO_ANCHORS, ROUTES, STAFF_DOOR, STAFF_ROOM } from './layout';

/** Plan distance from a segment a-b to a solid's footprint (0 when it crosses it). */
function clearance(s: PachinkoDressSolid, ax: number, az: number, bx: number, bz: number): number {
  let best = Infinity;
  for (let i = 0; i <= 60; i++) {
    const t = i / 60;
    const x = ax + (bx - ax) * t;
    const z = az + (bz - az) * t;
    const ex = Math.max(s.min[0] - x, 0, x - s.max[0]);
    const ez = Math.max(s.min[2] - z, 0, z - s.max[2]);
    best = Math.min(best, Math.hypot(ex, ez));
  }
  return best;
}

describe('pachinko dressing (P7-284)', () => {
  const b = new PartBuilder();
  const d = dressPachinko(b);
  const corridor = d.solids.filter((s) => s.min[0] >= CORRIDOR.x0 - 0.01 && s.max[0] <= CORRIDOR.x1 + 0.01);
  const gaps = d.solids.filter((s) => !corridor.includes(s));

  it('stays on surfaces the parlour already draws (no new draw call), a modest triangle count', () => {
    for (const m of b.build().keys()) expect(['paint', 'plastic', 'steel', 'metal', 'rubber', 'cardboard', 'label', 'paper', 'cloth', 'wood', 'glow', 'glass']).toContain(m);
    expect(triangleCount(b.build().values())).toBeLessThan(30000);
  });

  it('keeps every solid clear of the floor route legs', () => {
    expect(d.solids.length).toBeGreaterThan(5);
    for (const r of Object.values(ROUTES))
      for (const leg of r.legs) {
        if (leg.from[1] > 0.05 || leg.to[1] > 0.05) continue;
        for (const s of d.solids) expect(clearance(s, leg.from[0], leg.from[2], leg.to[0], leg.to[2]), `${r.id} ${leg.note} vs ${s.tag}`).toBeGreaterThan(0.15);
      }
  });

  it('leaves the corridor a walk line (x 14.95) and room before its doors, the back exit and the M11 camera cable', () => {
    for (const s of corridor) {
      // The walk line up the middle: 0.3 m either side of it is free.
      expect(clearance(s, 14.95, CORRIDOR.z0 + 0.1, 14.95, 11.8), s.tag).toBeGreaterThan(0.25);
      // The staff door (west wall), the office door (east wall), the back exit: 0.8 m in front of each.
      const sd = (STAFF_DOOR.z0 + STAFF_DOOR.z1) / 2;
      expect(clearance(s, CORRIDOR.x0, sd, CORRIDOR.x0 + 0.8, sd), s.tag).toBeGreaterThan(0.3);
      const od = (STAFF_ROOM.door.z0 + STAFF_ROOM.door.z1) / 2;
      expect(clearance(s, CORRIDOR.x1, od, CORRIDOR.x1 - 0.8, od), s.tag).toBeGreaterThan(0.3);
      expect(clearance(s, BACK_EXIT_X, 12, BACK_EXIT_X, 11.2), s.tag).toBeGreaterThan(0.25);
      // The camera's cable runs down the west wall under the lens and north along its foot (M11's bite).
      expect(clearance(s, CORRIDOR.x0 + 0.05, M11_CCTV.pos[2] - 0.05, CORRIDOR.x0 + 0.05, M11_CCTV.pos[2] + M11_CCTV.cable.run + 0.2), s.tag).toBeGreaterThan(0.05);
    }
    // The anchors on the corridor floor stand clear.
    for (const id of ['a_corridor', 'm11_cam_pass', 'm20_chase', 'm20_corridor', 'm20_staff_in', 'back_exit']) {
      const a = PACHINKO_ANCHORS[id]?.pos;
      expect(a, id).toBeDefined();
      for (const s of corridor) expect(clearance(s, a![0], a![2], a![0], a![2]), `${id} vs ${s.tag}`).toBeGreaterThan(0.2);
    }
  });

  it('stands the step ladder turned to the gap (its face shows down it) clear of both backs and their pipes and boxes (P7-328)', () => {
    const g = gapLadderPlacement(ISLAND_B);
    expect(g.yaw).toBeGreaterThan(0.35);
    // The south back's supply pipe stands 4.8 cm out; the north back's loom and junction boxes 4.4 cm.
    expect(g.min[2]).toBeGreaterThanOrEqual(ISLAND_B.gap0 + 0.049);
    expect(g.max[2]).toBeLessThanOrEqual(ISLAND_B.gap1 - 0.045);
    expect(d.solids.find((s) => s.tag === 'gap_ladder')).toBeDefined();
  });

  it('keeps the gap pieces inside their gaps and east of the chimney the wall kicks use', () => {
    expect(gaps.length).toBeGreaterThan(0);
    for (const s of gaps) {
      const isl = ISLANDS.find((i) => s.min[2] >= i.gap0 - 0.001 && s.max[2] <= i.gap1 + 0.001);
      expect(isl, s.tag).toBeDefined();
      expect(s.min[0], s.tag).toBeGreaterThan(isl!.chimneyX1 + 0.5);
      expect(s.max[0], s.tag).toBeLessThan(isl!.x1);
    }
  });
});
