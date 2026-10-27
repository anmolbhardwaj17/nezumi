import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { boxFromBounds } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { CameraRig, type CameraFrameInput } from './cameraRig';
import { exitTarget, frameFit, lineClear, lookAngles, PEEK, peekView, solvePeek, targetAim, type PeekTarget } from './hidePeek';

beforeAll(async () => {
  await initRapier();
});

/**
 * An arcade front like the shotengai's south row: a floor, a shop shutter at z = 1 (wall from 0 up), and a 0.5 m umbrella
 * stand (a 0.28 m box) at (0, 0.72) in front of it. The rat hides between the stand and the shutter at (0.05, 0.94).
 */
function umbrellaWorld(): PhysicsWorld {
  const w = new PhysicsWorld();
  w.addStatics([boxFromBounds([-6, -0.3, -6], [6, 0, 6]), boxFromBounds([-6, 0, 1], [6, 3, 1.3]), boxFromBounds([-0.14, 0, 0.58], [0.14, 0.5, 0.86])]);
  w.step();
  return w;
}

/** A shutter gap: a wall at z = -1 down to 0.11 m over the floor, an 18 cm pocket behind it (to z = -1.18), 0.8 m wide. */
function shutterWorld(): PhysicsWorld {
  const w = new PhysicsWorld();
  w.addStatics([
    boxFromBounds([-6, -0.3, -6], [6, 0, 6]),
    boxFromBounds([-6, 0.11, -1.18], [6, 3, -1]),
    boxFromBounds([-6, 0, -1.18], [-0.4, 0.11, -1]),
    boxFromBounds([0.4, 0, -1.18], [6, 0.11, -1]),
    boxFromBounds([-6, 0, -1.4], [6, 3, -1.18]),
  ]);
  w.step();
  return w;
}

const HALF_V = (62 * Math.PI) / 360;
const HALF_H = Math.atan(Math.tan(HALF_V) * (16 / 9));
const human = (x: number, z: number): PeekTarget => ({ x, y: 0, z, heights: PEEK.humanHeights, kind: 'threat' });

/** Where `p` lands in the frame of a camera at `cam` with `q` (NDC, |x|, |y| <= 1 is in frame), or null behind it. */
function ndc(cam: THREE.Vector3, q: THREE.Quaternion, p: { x: number; y: number; z: number }): { x: number; y: number } | null {
  const v = new THREE.Vector3(p.x, p.y, p.z).sub(cam).applyQuaternion(q.clone().invert());
  if (-v.z < 0.01) return null;
  return { x: v.x / -v.z / Math.tan(HALF_H), y: v.y / -v.z / Math.tan(HALF_V) };
}

describe('hide peek solver', () => {
  it('behind the umbrella stand: a spot that sees the searching man across the arcade over the stand, and the rat', () => {
    const w = umbrellaWorld();
    const feet = { x: 0.05, y: 0, z: 0.94 };
    const target = human(-1.5, -3);
    const plan = solvePeek(w, { pivot: { x: feet.x, y: 0.08, z: feet.z }, rat: { x: feet.x, y: 0.05, z: feet.z }, target, yaw: Math.PI, halfH: HALF_H, halfV: HALF_V });
    expect(plan).not.toBeNull();
    const p = plan!;
    expect(p.arm).toBeGreaterThanOrEqual(PEEK.minArm);
    expect(p.seen).toBeGreaterThan(0.6);
    expect(p.fit).toBeGreaterThan(0.9);
    expect(p.rat).toBe(true);
    // Never in the shutter or the stand.
    expect(w.sphereTouchesWorld(p.cam, 0.02)).toBe(false);
    expect(p.cam.z).toBeLessThan(1 - 0.02);
  });

  it('under the shutter gap: the camera stays out in the arcade and frames the man', () => {
    const w = shutterWorld();
    const feet = { x: 0, y: 0, z: -1.09 };
    const target = human(-3, 4);
    const plan = solvePeek(w, { pivot: { x: 0, y: 0.08 - 0.045, z: feet.z }, rat: { x: 0, y: 0.05, z: feet.z }, target, yaw: 0, halfH: HALF_H, halfV: HALF_V, tight: true });
    expect(plan).not.toBeNull();
    expect(plan!.cam.z).toBeGreaterThan(-1);
    expect(plan!.seen).toBeGreaterThan(0.6);
    expect(plan!.fit).toBeGreaterThan(0.5);
  });

  it('keeps a spot that is about as good (no flip between two spots)', () => {
    const w = umbrellaWorld();
    const feet = { x: 0.05, y: 0, z: 0.94 };
    const q = { pivot: { x: feet.x, y: 0.08, z: feet.z }, rat: { x: feet.x, y: 0.05, z: feet.z }, target: human(0, -3), yaw: Math.PI, halfH: HALF_H, halfV: HALF_V };
    const a = solvePeek(w, q)!;
    // Another spot the far side, mirror image: as good. With the first preferred, the plan stays.
    const b = solvePeek(w, { ...q, prefer: a.yaw })!;
    expect(b.yaw).toBeCloseTo(a.yaw, 6);
  });

  it('the way out of a pocket points out of its open side', () => {
    const w = new PhysicsWorld();
    // Walls on three sides (west, north, east), open to the south (+z).
    w.addStatics([boxFromBounds([-6, -0.3, -6], [6, 0, 6]), boxFromBounds([-0.3, 0, -0.3], [-0.25, 0.4, 0.3]), boxFromBounds([0.25, 0, -0.3], [0.3, 0.4, 0.3]), boxFromBounds([-0.3, 0, -0.35], [0.3, 0.4, -0.3])]);
    w.step();
    const e = exitTarget(w, { x: 0, y: 0, z: 0 })!;
    expect(e.kind).toBe('exit');
    expect(e.z).toBeGreaterThan(1);
    expect(Math.abs(e.x)).toBeLessThan(0.6);
  });

  it('peekView keeps the rat inside the frame and turns toward the target', () => {
    const cam = { x: 0, y: 0.3, z: 0 };
    const rat = { x: 0, y: 0.05, z: 0.6 };
    const t = { x: 3, y: 0.9, z: 3 };
    const v = peekView(cam, rat, t, HALF_H, HALF_V);
    const r = lookAngles(cam, rat);
    expect(Math.abs(v.yaw - r.yaw)).toBeLessThanOrEqual(HALF_H * PEEK.edgeH + 1e-9);
    expect(Math.abs(v.pitch - r.pitch)).toBeLessThanOrEqual(HALF_V * PEEK.edgeV + 1e-9);
    const t0 = lookAngles(cam, t);
    expect(Math.sign(Math.atan2(Math.sin(v.yaw - r.yaw), Math.cos(v.yaw - r.yaw)))).toBe(Math.sign(Math.atan2(Math.sin(t0.yaw - r.yaw), Math.cos(t0.yaw - r.yaw))));
    expect(frameFit(cam, rat, t, HALF_H, HALF_V)).toBeGreaterThan(0.9);
    // Straight behind the rat: centred between them.
    const v2 = peekView(cam, rat, { x: 0, y: 0.05, z: 3 }, HALF_H, HALF_V);
    expect(v2.yaw).toBeCloseTo(r.yaw, 6);
    expect(targetAim(human(0, 0)).y).toBeCloseTo((0.06 + 1.45) / 2, 6);
    expect(lineClear(umbrellaWorld(), { x: 0, y: 0.3, z: -1 }, { x: 0, y: 0.3, z: 0.9 })).toBe(false);
  });
});

describe('hide peek in the camera rig', () => {
  it('turns from behind the stand to a view with the rat and the man in frame, free all the way, no jumps', () => {
    const w = umbrellaWorld();
    const feet = { x: 0.05, y: 0, z: 0.94 };
    const man = human(-1.5, -3);
    // The rat walked in facing the shutter: the camera starts behind it, looking at the stand side on.
    const rig = new CameraRig(w, 0);
    rig.settle({ feet, hide: 0 }, 40);
    let last: THREE.Vector3 | null = null;
    let worst = 0;
    const input: CameraFrameInput = { feet, hide: 1, frame: man, motion: { vx: 0, vy: 0, vz: 0, supported: true, free: false }, facing: 0 };
    let s = rig.update(1 / 60, input);
    for (let i = 0; i < 180; i++) {
      s = rig.update(1 / 60, input);
      expect(w.sphereTouchesWorld(s.position, 0.02)).toBe(false);
      if (last) worst = Math.max(worst, s.position.distanceTo(last));
      last = s.position.clone();
    }
    // At most a few cm per step (60 Hz): never a pop.
    expect(worst).toBeLessThan(0.08);
    const rat = ndc(s.position, s.quaternion, { x: feet.x, y: 0.05, z: feet.z });
    const head = ndc(s.position, s.quaternion, { x: man.x, y: 1.0, z: man.z });
    expect(rat).not.toBeNull();
    expect(head).not.toBeNull();
    expect(Math.abs(rat!.x)).toBeLessThan(0.8);
    expect(Math.abs(rat!.y)).toBeLessThan(0.8);
    expect(Math.abs(head!.x)).toBeLessThan(1);
    expect(Math.abs(head!.y)).toBeLessThan(1);
    expect(rig.peekInfo.on).toBe(true);
    expect(rig.peekInfo.plan?.rat).toBe(true);
  });

  it('look input wins: the peek lets go of the orbit, and the elevation carries on from where the camera is', () => {
    const w = umbrellaWorld();
    const feet = { x: 0.05, y: 0, z: 0.94 };
    const rig = new CameraRig(w, 0);
    const input: CameraFrameInput = { feet, hide: 1, frame: human(-1.5, -3), facing: 0 };
    rig.settle(input, 120);
    const before = rig.update(1 / 60, input).position.clone();
    rig.applyLook({ x: 0.001, y: 0 }, { sensitivity: 1, invertY: false, invertX: false } as never);
    const after = rig.update(1 / 60, input).position.clone();
    expect(after.distanceTo(before)).toBeLessThan(0.05);
    expect(rig.peekInfo.elev).toBe(0);
  });
});
