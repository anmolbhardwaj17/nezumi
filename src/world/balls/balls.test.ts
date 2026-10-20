import { describe, expect, it } from 'vitest';
import { floorFootprint, type FootCollider } from '../creatures/creatures';
import { BALLS, BallSim, SlipWatch, boxSpills, shouldSlip, underFeet, type BallRat, type BallWorld } from './balls';

/** A flat floor at y 0 in a 3 x 3 m room with walls, a crate and a low step (16 cm, its own top a second floor). */
const COLLIDERS: FootCollider[] = [
  { shape: 'box', pos: [0, -0.15, 0], half: [1.5, 0.15, 1.5] },
  { shape: 'box', pos: [1.55, 1, 0], half: [0.05, 1, 1.5] },
  { shape: 'box', pos: [-1.55, 1, 0], half: [0.05, 1, 1.5] },
  { shape: 'box', pos: [0, 1, 1.55], half: [1.5, 1, 0.05] },
  { shape: 'box', pos: [0, 1, -1.55], half: [1.5, 1, 0.05] },
  { shape: 'box', pos: [0.6, 0.2, 0.3], half: [0.15, 0.2, 0.15], yaw: 0.4 },
  { shape: 'box', pos: [-0.5, 0.08, -0.5], half: [0.2, 0.08, 0.2] },
];
const STEP_TOP = 0.16;
const onStep = (x: number, z: number): boolean => Math.abs(x + 0.5) <= 0.2 && Math.abs(z + 0.5) <= 0.2;
const world: BallWorld = {
  floorAt: (x, z, y) => (onStep(x, z) && y >= STEP_TOP - 1e-3 ? STEP_TOP : Math.abs(x) <= 1.5 && Math.abs(z) <= 1.5 ? 0 : null),
  blocksAt: (y) => floorFootprint(COLLIDERS, y),
};
const DT = 1 / 60;

function run(sim: BallSim, steps: number, rat: ((k: number) => BallRat | null) | null = null, each?: (k: number) => void): void {
  for (let k = 0; k < steps; k++) {
    sim.step(DT, rat ? rat(k) : null);
    each?.(k);
  }
}

describe('steel ball sim (P3-009)', () => {
  it('is deterministic for a seed (and a different seed spills differently)', () => {
    const a = new BallSim(40, world, 'lab');
    const b = new BallSim(40, world, 'lab');
    const c = new BallSim(40, world, 'other');
    for (const s of [a, b, c]) {
      s.spill([0, 0.04, 0], [1, 0], 40);
      run(s, 240, (k) => ({ pos: [-0.4 + k * 0.004, 0, 0.05], yaw: Math.PI / 2, vel: [0.24, 0], grounded: true }));
    }
    const pos = (s: BallSim): number[] => s.balls.flatMap((x) => [x.x, x.y, x.z]);
    expect(pos(a)).toEqual(pos(b));
    expect(pos(a)).not.toEqual(pos(c));
    expect(a.spilled).toBe(40);
  });

  it('never puts a ball inside a collider footprint: spills against a wall and a crate, a rat ploughing through', () => {
    const sim = new BallSim(80, world, 'walls');
    // Toward the east wall from close by, and into the turned crate.
    sim.spill([1.35, 0.06, -0.6], [1, 0.2], 40);
    sim.spill([0.3, 0.06, 0.3], [1, 0], 40);
    let worst = 0;
    run(
      sim,
      600,
      (k) => ({ pos: [1.0 + 0.3 * Math.sin(k / 40), 0, -0.8 + k * 0.002], yaw: 0, vel: [0, 1.1], grounded: true }),
      () => {
        worst = Math.max(worst, sim.insideCount());
      },
    );
    expect(worst).toBe(0);
    for (const b of sim.balls) {
      expect(Number.isFinite(b.x + b.y + b.z)).toBe(true);
      expect(Math.abs(b.x)).toBeLessThan(1.5);
      expect(Math.abs(b.z)).toBeLessThan(1.5);
      expect(b.y).toBeGreaterThanOrEqual(b.floor + BALLS.radius - 1e-6);
    }
  });

  it('pours off a ledge onto the floor below, spreads, and settles asleep', () => {
    const sim = new BallSim(40, world, 'ledge');
    // On the step's top, pouring east over its edge (x -0.3).
    sim.spill([-0.36, STEP_TOP + 0.04, -0.5], [1, 0], 40);
    run(sim, 60 * 6);
    const floors = sim.balls.map((b) => b.floor);
    expect(floors.filter((f) => f === 0).length).toBeGreaterThan(20);
    expect(sim.awake).toBe(0);
    const xs = sim.balls.map((b) => b.x);
    // A fan: spread out, mostly past the edge.
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.2);
    expect(sim.insideCount()).toBe(0);
  });

  it('is one way: the rat pushes balls out of its body, a still rat stops a rolling ball, a shoe kicks them clear', () => {
    const sim = new BallSim(3, world, 'push');
    sim.spill([0, 0.006, 0], [0, 1], 3);
    run(sim, 300);
    const [b0, b1, b2] = sim.balls as [(typeof sim.balls)[0], (typeof sim.balls)[0], (typeof sim.balls)[0]];
    // Put them in a row along +z, at rest.
    for (const [b, z] of [[b0, 0.2], [b1, 0.4], [b2, 0.6]] as const) {
      Object.assign(b, { x: 0, z, y: BALLS.radius, vx: 0, vz: 0, vy: 0, floor: 0, awake: false });
    }
    // A rat walking up +z through them: each is kicked aside by the paws and is out from under the feet within 0.1 s.
    const under = new Map<number, number>();
    for (let k = 0; k < 60; k++) {
      const z = k * (1.1 * DT);
      const rat: BallRat = { pos: [0, 0, z], yaw: 0, vel: [0, 1.1], grounded: true };
      sim.step(DT, rat);
      for (const b of sim.balls) if (underFeet(b, rat)) under.set(b.index, (under.get(b.index) ?? 0) + 1);
    }
    expect(under.size).toBe(3);
    expect(Math.max(...under.values())).toBeLessThanOrEqual(6);
    expect(sim.balls.every((b) => Math.abs(b.x) > 0.04)).toBe(true);
    // A shoe standing on a ball pushes it out of its circle.
    Object.assign(b0, { x: 1.0, z: 1.0, vx: 0, vz: 0, awake: false });
    sim.step(DT, null, [{ pos: [1.0, 0, 1.03], vel: [0, 0] }]);
    expect(Math.hypot(b0.x - 1.0, b0.z - 1.03)).toBeGreaterThanOrEqual(BALLS.shoe);
  });

  it('counts the balls under the feet: a run over 3 slips, 2 does not, a sneak never, balls beside the paws do not count', () => {
    const lay = (sim: BallSim, spots: Array<[number, number]>): void => {
      sim.spill([0, 0.006, -1], [0, -1], spots.length);
      spots.forEach(([x, z], i) => Object.assign(sim.balls[i] as object, { x, z, y: BALLS.radius, vx: 0, vz: 0, vy: 0, floor: 0, awake: false }));
    };
    const cross = (spots: Array<[number, number]>, sneaking: boolean, speed: number): { max: number; slip: boolean } => {
      const sim = new BallSim(spots.length, world, 'slip');
      lay(sim, spots);
      const watch = new SlipWatch();
      let max = 0;
      let slip = false;
      for (let k = 0; k < 90; k++) {
        const z = -0.4 + k * speed * DT;
        const rat: BallRat = { pos: [0, 0, z], yaw: 0, vel: [0, speed], grounded: true };
        const st = sim.step(DT, rat);
        const n = watch.add(st.stepped, k * DT);
        max = Math.max(max, n);
        if (shouldSlip({ count: n, speed, sneaking, grounded: true, slipping: false })) slip = true;
      }
      return { max, slip };
    };
    const three: Array<[number, number]> = [[0.01, 0], [-0.015, 0.1], [0.02, 0.22]];
    expect(cross(three, false, 1.1)).toEqual({ max: 3, slip: true });
    expect(cross(three.slice(0, 2), false, 1.1)).toEqual({ max: 2, slip: false });
    // Sneaking over the same three: counted, no slip.
    expect(cross(three, true, 0.45)).toEqual({ max: 3, slip: false });
    // Beside the paws (6 cm out): not under the feet.
    expect(cross([[0.06, 0], [-0.06, 0.1], [0.07, 0.2]], false, 1.1).max).toBe(0);
    // Spread out more than the window (0.5 s) apart at a slow walk: never 3 at once.
    expect(cross([[0, -0.2], [0, 0.25], [0, 0.7]], false, 0.65)).toEqual({ max: 1, slip: false });
  });

  it('the feet rectangle and the slip rule', () => {
    const rat: BallRat = { pos: [0, 0, 0], yaw: Math.PI / 2, vel: [1, 0], grounded: true };
    const b = (x: number, z: number, floor = 0): { x: number; y: number; z: number; floor: number } => ({ x, z, y: floor + BALLS.radius, floor });
    expect(underFeet(b(0.07, 0), rat)).toBe(true);
    expect(underFeet(b(-0.06, 0.02), rat)).toBe(true);
    expect(underFeet(b(0.09, 0), rat)).toBe(false);
    expect(underFeet(b(0, 0.04), rat)).toBe(false);
    expect(underFeet(b(0, 0, 0.2), rat)).toBe(false);
    const base = { count: 3, speed: 1.1, sneaking: false, grounded: true, slipping: false };
    expect(shouldSlip(base)).toBe(true);
    expect(shouldSlip({ ...base, sneaking: true })).toBe(false);
    expect(shouldSlip({ ...base, speed: 0.45 })).toBe(false);
    expect(shouldSlip({ ...base, count: 2 })).toBe(false);
    expect(shouldSlip({ ...base, slipping: true })).toBe(false);
    expect(shouldSlip({ ...base, grounded: false })).toBe(false);
  });

  it('a box spills when it tips over or lands after a fall, not while it rests or slides', () => {
    expect(boxSpills({ upY: 1, y: 0.2, restY: 0.2, vy: 0, prevVy: 0 })).toBeNull();
    expect(boxSpills({ upY: 0.97, y: 0.2, restY: 0.2, vy: 0, prevVy: -0.1 })).toBeNull();
    expect(boxSpills({ upY: 0.4, y: 0.2, restY: 0.2, vy: 0, prevVy: 0 })).toBe('tip');
    expect(boxSpills({ upY: 0.95, y: 0.04, restY: 0.2, vy: -0.1, prevVy: -1.7 })).toBe('fall');
    // Still falling: not yet.
    expect(boxSpills({ upY: 0.95, y: 0.1, restY: 0.2, vy: -1.4, prevVy: -1.2 })).toBeNull();
  });
});
