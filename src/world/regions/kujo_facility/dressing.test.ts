import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../../core/events';
import { PartBuilder, triangleCount } from '../../prefabs/parts';
import { cameraCovers } from '../koban/coverage';
import { DESK2, dressKujo, type KujoDressSolid } from './dressing';
import { DOCK_POSTS, EVAC_ROUTE, HALL, KUJO_ANCHORS, KUJO_CAMERAS, KUJO_HIDE_SPOTS, OFFICE, ROUTES, SERVICE_DOOR, SLOT, STAND_POLE, W_N } from './layout';

/** Plan distance from a segment a-b to a solid's footprint (0 when it crosses it). */
function clearance(s: KujoDressSolid, ax: number, az: number, bx: number, bz: number): number {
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

describe('kujo facility dressing (P7-285)', () => {
  const office = new PartBuilder();
  const hall = new PartBuilder();
  const d = dressKujo(office, hall);
  const inOffice = d.solids.filter((s) => s.max[2] <= OFFICE.z1 + 0.001);
  const inHall = d.solids.filter((s) => s.min[2] >= W_N.z1 - 0.001);

  it('draws on the surfaces its rooms already use (plus the screens glow, the extinguisher), a modest triangle count', () => {
    for (const m of office.build().keys()) expect(['paint', 'plastic', 'metal', 'rubber', 'paper', 'cloth', 'enamel', 'glow']).toContain(m);
    for (const m of hall.build().keys()) expect(['paint', 'plastic', 'metal', 'rubber', 'paper', 'cloth', 'glow', 'enamel', 'label']).toContain(m);
    expect(triangleCount([...office.build().values(), ...hall.build().values()])).toBeLessThan(100000);
    expect(d.decals.some((x) => x.id === 'decal_coffee_ring_papers' && Math.abs(x.pos[1] - DESK2.top) < 0.01)).toBe(true);
  });

  it('keeps every solid in its room: the office or the hall', () => {
    expect(inOffice.length + inHall.length).toBe(d.solids.length);
    for (const s of inOffice) {
      expect(s.min[0], s.tag).toBeGreaterThanOrEqual(OFFICE.x0 - 0.001);
      expect(s.max[0], s.tag).toBeLessThanOrEqual(OFFICE.x1 + 0.001);
      expect(s.min[2], s.tag).toBeGreaterThanOrEqual(OFFICE.z0 - 0.001);
    }
    for (const s of inHall) {
      expect(s.min[0], s.tag).toBeGreaterThanOrEqual(HALL.x0 - 0.001);
      expect(s.max[0], s.tag).toBeLessThanOrEqual(HALL.x1 + 0.001);
      expect(s.max[2], s.tag).toBeLessThanOrEqual(HALL.z1 + 0.001);
    }
  });

  it('keeps every solid clear of the floor legs of every route, the floor anchors and the hide spots', () => {
    for (const r of Object.values(ROUTES))
      for (const leg of r.legs) {
        if (leg.from[1] > 0.05 || leg.to[1] > 0.05) continue;
        for (const s of d.solids) expect(clearance(s, leg.from[0], leg.from[2], leg.to[0], leg.to[2]), `${r.id} ${leg.note} vs ${s.tag}`).toBeGreaterThan(0.3);
      }
    for (const [id, a] of Object.entries(KUJO_ANCHORS)) {
      if (a.pos[1] > 0.05) continue;
      for (const s of d.solids) expect(clearance(s, a.pos[0], a.pos[2], a.pos[0], a.pos[2]), `${id} vs ${s.tag}`).toBeGreaterThan(0.3);
    }
    for (const hs of KUJO_HIDE_SPOTS) for (const s of d.solids) expect(clearance(s, hs.pos[0], hs.pos[2], hs.pos[0], hs.pos[2]), `${hs.id} vs ${s.tag}`).toBeGreaterThan(0.3);
  });

  it("leaves the staff's ways open: the sprinklers' evacuation, the dock's posts, M44's fuse box and its two men", () => {
    for (let i = 0; i + 1 < EVAC_ROUTE.length; i++) {
      const a = EVAC_ROUTE[i] as Vec3Tuple;
      const b = EVAC_ROUTE[i + 1] as Vec3Tuple;
      for (const s of d.solids) expect(clearance(s, a[0], a[2], b[0], b[2]), `evac ${i} vs ${s.tag}`).toBeGreaterThan(0.55);
    }
    for (const p of DOCK_POSTS) for (const s of d.solids) expect(clearance(s, p.pos[0], p.pos[2], p.pos[0], p.pos[2]), s.tag).toBeGreaterThan(0.6);
    // M44 (`m44/data.ts`): the hall box on the south wall at x 11.85, the men who walk up to it at (11.3, 11.95) and (12.45, 12.05).
    for (const [x, z] of [[11.85, 11.2], [11.3, 11.95], [12.45, 12.05]] as const) for (const s of inHall) expect(clearance(s, x, z, x, z), s.tag).toBeGreaterThan(0.6);
  });

  it("keeps the office's door, the floor slot and the monitor stand's foot clear (route C's way out of the office)", () => {
    const dx = (SERVICE_DOOR.x0 + SERVICE_DOOR.x1) / 2;
    for (const s of inOffice) {
      expect(clearance(s, dx, OFFICE.z0, dx, OFFICE.z0 + 0.9), s.tag).toBeGreaterThan(0.4);
      expect(clearance(s, (SLOT.x0 + SLOT.x1) / 2, OFFICE.z1, (SLOT.x0 + SLOT.x1) / 2, OFFICE.z1 - 0.6), s.tag).toBeGreaterThan(0.4);
      expect(clearance(s, STAND_POLE.x, STAND_POLE.z, STAND_POLE.x, STAND_POLE.z - 0.6), s.tag).toBeGreaterThan(0.4);
    }
  });

  it("stands nowhere the hall's camera sees (its view cone stays as it was)", () => {
    const cam = KUJO_CAMERAS.find((c) => c.id === 'cam_hall');
    expect(cam).toBeDefined();
    for (const s of inHall) {
      for (const x of [s.min[0], (s.min[0] + s.max[0]) / 2, s.max[0]])
        for (const z of [s.min[2], (s.min[2] + s.max[2]) / 2, s.max[2]]) expect(cameraCovers({ id: cam!.id, lens: cam!.lens, yaw: cam!.yaw, sweepDeg: cam!.sweepDeg }, [x, 0, z], []), `${s.tag} at ${x}, ${z}`).not.toBe('seen');
    }
  });
});
