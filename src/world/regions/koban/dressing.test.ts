import { describe, expect, it } from 'vitest';
import { PartBuilder, triangleCount } from '../../prefabs/parts';
import { dressKoban, type DressSolid } from './dressing';
import { EVIDENCE_ROUTES, KOBAN_ANCHORS, ROUTES, W_N, W_S } from './layout';

/** Distance in plan from point (px, pz) to segment a-b. */
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

/** Plan distance from a segment to a solid's footprint (0 when it crosses it). */
function clearance(s: DressSolid, ax: number, az: number, bx: number, bz: number): number {
  if (s.cyl) return Math.max(0, segDist(s.cyl.at[0], s.cyl.at[2], ax, az, bx, bz) - s.cyl.r);
  const b = s.box!;
  let best = Infinity;
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const x = ax + (bx - ax) * t;
    const z = az + (bz - az) * t;
    const ex = Math.max(b.min[0] - x, 0, x - b.max[0]);
    const ez = Math.max(b.min[2] - z, 0, z - b.max[2]);
    best = Math.min(best, Math.hypot(ex, ez));
  }
  return best;
}

describe('koban dressing (P7-283)', () => {
  const b = new PartBuilder();
  const d = dressKoban(b);

  it('stays on the floor builder surfaces the station already draws (no new draw call)', () => {
    const mats = [...b.build().keys()];
    for (const m of mats) expect(['cardboard', 'wood', 'paper', 'plastic', 'metal', 'glass', 'cloth', 'rubber', 'glow', 'enamel']).toContain(m);
    expect(triangleCount(b.build().values())).toBeLessThan(16000);
  });

  it('keeps every solid clear of the floor route legs (rat) and the officers\' hall lane', () => {
    expect(d.solids.length).toBeGreaterThan(0);
    for (const routes of [ROUTES, EVIDENCE_ROUTES]) {
      for (const r of Object.values(routes)) {
        for (const leg of r.legs) {
          if (leg.from[1] > 0.05 || leg.to[1] > 0.05) continue;
          for (const s of d.solids) expect(clearance(s, leg.from[0], leg.from[2], leg.to[0], leg.to[2]), `${r.id} ${leg.note} vs ${s.tag}`).toBeGreaterThan(0.15);
        }
      }
    }
    const w = KOBAN_ANCHORS['off_hall_w']?.pos;
    const e = KOBAN_ANCHORS['off_hall_e']?.pos;
    expect(w && e).toBeTruthy();
    for (const s of d.solids) expect(clearance(s, w![0], w![2], e![0], e![2]), s.tag).toBeGreaterThan(0.35);
  });

  it('keeps the hall\'s doors clear (0.85 m before each)', () => {
    const doors: Array<[number, number, number]> = [
      [(W_S.office[0] + W_S.office[1]) / 2, W_S.z1, 1],
      [(W_S.lobby[0] + W_S.lobby[1]) / 2, W_S.z1, 1],
      [(W_N.cam[0] + W_N.cam[1]) / 2, W_N.z0, -1],
      [(W_N.evidence[0] + W_N.evidence[1]) / 2, W_N.z0, -1],
    ];
    for (const [x, z, s] of doors) for (const sol of d.solids) expect(clearance(sol, x, z, x, z + s * 0.85), sol.tag).toBeGreaterThan(0.1);
  });
});
