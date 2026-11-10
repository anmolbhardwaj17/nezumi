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

describe('P6-039 a thin deck over the orbit on the way up a pole (CAMERA.deck)', () => {
  const DECK = { x0: 28.85, x1: 29.65, z0: -3.85, z1: -2.9, under: 4.86, top: 4.9 };
  const RAT = { x: 28.803, z: -3.62 };
  const POLE_TOP = 4.9;
  const deckWorld = (): PhysicsWorld => {
    const w = new PhysicsWorld();
    w.addStatics([boxFromBounds([DECK.x0, DECK.under, DECK.z0], [DECK.x1, DECK.top, DECK.z1]), boxFromBounds([20, -0.2, -10], [40, 0, 10])]);
    w.step();
    return w;
  };
  const climb = (poleInfo: boolean, pitch = 0.16): { min: number; cuts: number } => {
    const up = (y: number): CameraFrameInput => ({ feet: { x: RAT.x, y, z: RAT.z }, sneak: false, ...(poleInfo ? { poleTop: POLE_TOP, poleUp: true } : {}), motion: { vx: 0, vy: 0.55, vz: 0, supported: true, free: false }, facing: -Math.PI / 2 });
    const rig = new CameraRig(deckWorld(), -Math.PI / 2);
    rig.snap(-Math.PI / 2, pitch);
    rig.settle(up(4.2));
    let min = Infinity;
    const step = 1 / 60;
    for (let y = 4.2; y < POLE_TOP; y += 0.55 * step) {
      const s = rig.update(step, up(y));
      min = Math.min(min, s.length);
    }
    return { min, cuts: rig.poleCuts };
  };
  it('keeps the arm out and cuts once over the deck', () => {
    for (const pitch of [0.16, 0.3]) {
      const r = climb(true, pitch);
      expect(r.min).toBeGreaterThan(0.3);
      expect(r.cuts).toBe(1);
    }
  });
  it('fails without the pole information (the old collapse)', () => {
    expect(climb(false).min).toBeLessThan(0.2);
  });
});
