import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { boxFromBounds } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { CameraRig, poleCamDebug, type CameraFrameInput } from './cameraRig';

beforeAll(async () => {
  await initRapier();
});

afterEach(() => {
  poleCamDebug.noCut = false;
});

const SHELF_TOP = 1.58;
const POLE = { x: 14.478, z: 10.55 };

/**
 * P6-054: M44's monitor stand in miniature: the office floor, its east wall at x 15 with a hole the bundle runs through (z 10.4 to 10.7,
 * y 1.4 to 1.9), the shelf from x 14.5 to the wall. The rat comes west through the hole with the camera still in the room behind it,
 * so a pole just past the shelf's lip has the arm through the hole and the shelf right over the pivot on the way down.
 */
function standWorld(): PhysicsWorld {
  const w = new PhysicsWorld();
  w.addStatics([
    boxFromBounds([10, -0.2, 6], [20, 0, 14]),
    boxFromBounds([14.5, SHELF_TOP - 0.02, 10.3], [14.96, SHELF_TOP, 10.8]),
    // The wall, in five parts round the hole.
    boxFromBounds([14.96, 0, 6], [15.06, 3, 10.4]),
    boxFromBounds([14.96, 0, 10.7], [15.06, 3, 14]),
    boxFromBounds([14.96, 0, 10.4], [15.06, 1.4, 10.7]),
    boxFromBounds([14.96, 1.9, 10.4], [15.06, 3, 10.7]),
  ]);
  w.step();
  return w;
}

const input = (y: number, vy: number, poleDown: boolean): CameraFrameInput => ({
  feet: { x: POLE.x, y, z: POLE.z },
  sneak: true,
  poleDown,
  motion: { vx: 0, vy, vz: 0, supported: true, free: false },
  facing: -Math.PI / 2,
});

/** Down the pole from the lip at 0.7 m/s with the camera behind him through the hole, as M44's bot. The shortest arm on the way. */
function descend(): { min: number; cuts: number; end: number } {
  const rig = new CameraRig(standWorld(), -1.62);
  rig.settle(input(SHELF_TOP, 0, false));
  let min = Infinity;
  let y = SHELF_TOP;
  let end = 0;
  const step = 1 / 60;
  for (let i = 0; i < 120; i++) {
    y -= 0.7 * step;
    const s = rig.update(step, input(y, -0.7, true));
    min = Math.min(min, s.length);
    end = s.length;
  }
  return { min, cuts: rig.poleCuts, end };
}

describe('pole swing under a shelf (CAMERA.poleSwing, P6-054)', () => {
  it('the arm never crowds the rat: one cut out of the hole, then the minimum arm or more all the way', () => {
    const r = descend();
    expect(r.cuts).toBe(1);
    expect(r.min).toBeGreaterThanOrEqual(0.3);
    expect(r.end).toBeGreaterThan(0.45);
  });

  it('negative control: with the cut off the swing runs the arm into the shelf', () => {
    poleCamDebug.noCut = true;
    const r = descend();
    expect(r.cuts).toBe(0);
    expect(r.min).toBeLessThan(0.25);
  });
});

describe('a line rat under the lens (CAMERA.lensRat, P6-054)', () => {
  const floorWorld = (): PhysicsWorld => {
    const w = new PhysicsWorld();
    w.addStatics([boxFromBounds([-5, -0.2, -5], [5, 0, 5])]);
    w.step();
    return w;
  };
  const run = (hop: boolean): number => {
    const rig = new CameraRig(floorWorld(), 0);
    const base = (): CameraFrameInput => ({ feet: { x: 0, y: 0, z: 0 }, motion: { vx: 0, vy: 0, vz: 0, supported: true, free: true }, facing: 0 });
    const c = rig.settle(base()).position.clone();
    let near = Infinity;
    // A rat hops up to the lens's height right under it, and down.
    for (let i = 0; i <= 60; i++) {
      const k = Math.sin((i / 60) * Math.PI);
      const r: [number, number, number] = [c.x, (c.y - 0.05) * k, c.z];
      const s = rig.update(1 / 60, { ...base(), ...(hop ? { lensRats: [r] } : {}) });
      near = Math.min(near, Math.hypot(s.position.x - r[0], s.position.y - r[1] - 0.05, s.position.z - r[2]));
    }
    return near;
  };

  it('the camera rises over him: he stays 0.1 m or more from the lens', () => {
    expect(run(true)).toBeGreaterThanOrEqual(0.1);
  });

  it('without the list he goes into the lens', () => {
    const rig = new CameraRig(floorWorld(), 0);
    const y = rig.settle({ feet: { x: 0, y: 0, z: 0 }, motion: { vx: 0, vy: 0, vz: 0, supported: true, free: true }, facing: 0 }).position.y;
    expect(y).toBeGreaterThan(0.1);
    expect(run(false)).toBeLessThan(0.05);
  });
});
