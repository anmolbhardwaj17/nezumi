import { describe, expect, it } from 'vitest';
import { DRESS } from './dressing';
import { BACK_ALLEY_ANCHORS, BACK_ALLEY_HIDE_SPOTS, BAIT_SPOTS, baitBoxAt, PUP_NESTS, STAIRS, STAIR_LANDING_Y } from './layout';

/** P7-278: the floor dressing stays off every anchor, hide spot, pup nest and bait box, and out of the human lanes. */
describe('back alley dressing footprints', () => {
  // Floor pieces as circles (x, z, radius).
  const floor: Array<[string, number, number, number]> = [
    ...DRESS.crates.filter((c) => c.y === 0).map((c, i): [string, number, number, number] => [`crate${i}`, c.x, c.z, 0.26]),
    ['drum', DRESS.drum.x, DRESS.drum.z, DRESS.drum.r],
    ...DRESS.bags.map((g, i): [string, number, number, number] => [`bag${i}`, g.x, g.z, 0.27]),
  ];
  const groundAnchors = Object.entries(BACK_ALLEY_ANCHORS).filter(([, a]) => a.pos[1] <= 0.05);

  it('clears floor anchors, hide spots, nests and bait boxes', () => {
    for (const [id, x, z, r] of floor) {
      for (const [name, a] of groundAnchors) expect(Math.hypot(a.pos[0] - x, a.pos[2] - z), `${id} vs anchor ${name}`).toBeGreaterThan(r + 0.15);
      for (const h of BACK_ALLEY_HIDE_SPOTS) expect(Math.hypot(h.pos[0] - x, h.pos[2] - z), `${id} vs ${h.id}`).toBeGreaterThan(r + h.radius);
      for (const n of PUP_NESTS) expect(Math.hypot(n.at[0] - x, n.at[2] - z), `${id} vs ${n.id}`).toBeGreaterThan(r + 0.3);
      for (const b of BAIT_SPOTS) {
        const p = baitBoxAt(b);
        expect(Math.hypot(p[0] - x, p[2] - z), `${id} vs ${b.id} box`).toBeGreaterThan(r + 0.2);
        expect(Math.hypot(b.at[0] - x, b.at[2] - z), `${id} vs ${b.id} man`).toBeGreaterThan(r + 0.3);
      }
      // Against a wall, out of the middle of the alley (the lanes run at |z| under 0.6).
      expect(Math.abs(z) - r, id).toBeGreaterThan(0.6);
    }
  });

  it('keeps the stair wall pieces clear over the treads and the landing', () => {
    const treadTop = (x: number): number => {
      if (x >= STAIRS.landing.x0) return STAIR_LANDING_Y;
      const i = Math.floor((x - STAIRS.x0) / STAIRS.run);
      return STAIRS.rise * (i + 1);
    };
    // The mailboxes over the landing, the outlet box over the lower flight: at least 0.3 m over the floor a rat walks.
    expect(DRESS.mailboxes.y - treadTop(DRESS.mailboxes.x + 0.25)).toBeGreaterThan(0.3);
    expect(DRESS.outlet.y - treadTop(DRESS.outlet.x + 0.05)).toBeGreaterThan(0.3);
  });
});
