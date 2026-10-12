import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { CAT, CatBrain, leapAt, type CatSense } from './catBrain';
import { arcClear, boxOccluder, leanPoint, leapLift, REACH, sightBlocked } from './catReach';

/** The stealth lab's cat crate (0.3 m) and the cat on it, 0.25 m from the west edge and 0.15 m from the north edge. */
const CRATE = { min: [1.55, 0, -1.45] as Vec3Tuple, max: [2.05, 0.3, -1.0] as Vec3Tuple };
const CAT_AT: Vec3Tuple = [1.8, 0.3, -1.15];
const occ = boxOccluder([CRATE]);
const aim = (p: Vec3Tuple): Vec3Tuple => [p[0], p[1] + REACH.ratAim, p[2]];
const WEST_05: Vec3Tuple = [CAT_AT[0] - 0.5, 0, CAT_AT[2]];
const NE_085: Vec3Tuple = [CAT_AT[0] + 0.85 * Math.SQRT1_2, 0, CAT_AT[2] + 0.85 * Math.SQRT1_2];

describe('cat sight and leap from a crate (catReach)', () => {
  it('the old straight lines from the middle of the crate are cut by its edge (the blind spot this fixes)', () => {
    expect(occ([CAT_AT[0], CAT_AT[1] + 0.18, CAT_AT[2]], aim(WEST_05))).toBe(true);
    expect(occ([CAT_AT[0], CAT_AT[1] + 0.12, CAT_AT[2]], aim(WEST_05))).toBe(true);
  });

  it('sees a rat on the floor 0.5 m in front and 0.85 m to the north east with its head leant over the edge', () => {
    expect(sightBlocked(CAT_AT, aim(WEST_05), occ)).toBe(false);
    expect(sightBlocked(CAT_AT, aim(NE_085), occ)).toBe(false);
    for (let d = 0.5; d <= 1.2; d += 0.05) {
      for (const yaw of [-Math.PI / 2, 0.3, Math.PI / 4, Math.PI]) {
        const p: Vec3Tuple = [CAT_AT[0] + Math.sin(yaw) * d, 0, CAT_AT[2] + Math.cos(yaw) * d];
        expect(sightBlocked(CAT_AT, aim(p), occ), `d ${d.toFixed(2)} yaw ${yaw.toFixed(2)}`).toBe(false);
      }
    }
  });

  it('never leans its head through a wall, and a wall between them still blocks the sight', () => {
    const wall = { min: [1.3, 0, -1.6] as Vec3Tuple, max: [1.35, 1, -0.6] as Vec3Tuple };
    const both = boxOccluder([CRATE, wall]);
    expect(sightBlocked(CAT_AT, aim([1.0, 0, -1.15]), both)).toBe(true);
    const lean = leanPoint(CAT_AT, [1.0, 0, -1.15]);
    expect(lean[0]).toBeCloseTo(CAT_AT[0] - REACH.lean, 6);
    expect(lean[1]).toBeCloseTo(CAT_AT[1] + REACH.leanHeight, 6);
  });

  it('a leap to the floor 0.5 to 1.2 m in front clears the crate edge with the plain arc', () => {
    expect(leapLift(CAT_AT, WEST_05, occ)).toBe(0);
    expect(leapLift(CAT_AT, NE_085, occ)).toBe(0);
    for (let d = 0.5; d <= 1.2; d += 0.05) expect(leapLift(CAT_AT, [CAT_AT[0] - d, 0, CAT_AT[2]], occ), `d ${d.toFixed(2)}`).toBe(0);
  });

  it('a rat tucked against the foot of the crate is out of reach (every arc cuts the edge)', () => {
    expect(arcClear(CAT_AT, [1.5, 0, -1.15], 0, occ)).toBe(false);
    expect(leapLift(CAT_AT, [1.5, 0, -1.15], occ)).toBeNull();
  });

  it('a higher arc is tried when the plain one clips the edge, and the leap carries that lift', () => {
    // 0.4 m in front: the plain arc's paws pass the corner low, the lifted one clears it.
    const p: Vec3Tuple = [CAT_AT[0] - 0.4, 0, CAT_AT[2]];
    const lift = leapLift(CAT_AT, p, occ);
    expect(lift).not.toBeNull();
    expect(REACH.lifts).toContain(lift);
  });
});

describe('the crouch keeps its aim when the rat walks under the leap (walking toward it does not call it off)', () => {
  const DT = 1 / 60;
  const sense = (rat: Vec3Tuple, o: Partial<CatSense> = {}): CatSense => ({
    perceived: true,
    rat: { pos: rat, squeezed: false, hidden: false },
    pos: CAT_AT,
    yaw: -Math.PI / 2,
    clear: true,
    lift: 0,
    ...o,
  });

  it('a rat walking in under the crate edge during the wind up still gets a pounce at its last clear spot', () => {
    const b = new CatBrain(CAT_AT, -Math.PI / 2);
    b.forceWake(WEST_05);
    let rat: Vec3Tuple = [CAT_AT[0] - 0.8, 0, CAT_AT[2]];
    expect(b.tick(DT, sense(rat))?.to).toBe('crouch');
    const seen: string[] = [];
    let lastClear: Vec3Tuple = rat;
    for (let t = 0; t < CAT.windup + 0.1 && b.state === 'crouch'; t += DT) {
      rat = [Math.min(1.5, rat[0] + 1.1 * DT), 0, rat[2]];
      const lift = leapLift(CAT_AT, rat, occ);
      if (lift !== null) lastClear = rat;
      const tr = b.tick(DT, sense(rat, { clear: lift !== null, lift: lift ?? 0 }));
      if (tr) seen.push(`${tr.from}>${tr.to}`);
    }
    expect(seen).toEqual(['crouch>pounce']);
    expect(b.leap?.to[0]).toBeCloseTo(lastClear[0], 6);
    // The leap it launched clears the crate.
    const l = b.leap as NonNullable<typeof b.leap>;
    for (let i = 0; i <= 10; i++) {
      const p = leapAt(l, (l.time * i) / 10);
      const over = p[0] >= CRATE.min[0] && p[0] <= CRATE.max[0];
      if (over) expect(p[1]).toBeGreaterThanOrEqual(CRATE.max[1] - 1e-6);
    }
  });
});
