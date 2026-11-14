import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { boxFromBounds } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { CAMERA, CameraRig, type CameraFrameInput, type CameraProbe } from './cameraRig';
import { DEFAULT_MOVE_PRESET } from './movePresets';
import { impactShake, landingShake, setMovePreset, SHAKE } from './moveTuning';

// Camera weight (P2-105) and wall hugging framing (P2-108). The verify script move_feel measures the same rows in the game.

const DT = 1 / 60;
const open: CameraProbe = { castSphere: () => null, sphereTouchesWorld: () => false };

afterEach(() => {
  setMovePreset(DEFAULT_MOVE_PRESET);
});

/** A sprint start on flat open ground along +z (Weighty-like speed curve), held, then a stop at 4 m/s2. */
function sprintRun(rig: CameraRig, stopAt = 3.0, end = 4.2): Array<{ t: number; feet: number; goal: number; pivot: number; v: number }> {
  const out: Array<{ t: number; feet: number; goal: number; pivot: number; v: number }> = [];
  let z = 0;
  let v = 0;
  const vStop = 2.6 * (1 - Math.exp(-stopAt / 0.27));
  for (let t = DT; t <= end + 1e-9; t += DT) {
    const nv = t < stopAt ? 2.6 * (1 - Math.exp(-t / 0.27)) : Math.max(0, vStop - 4 * (t - stopAt));
    z += nv * DT;
    v = nv;
    const input: CameraFrameInput = { feet: { x: 0, y: 0, z }, motion: { vx: 0, vy: 0, vz: v, supported: true, free: true }, follow: 'off', facing: 0 };
    const s = rig.update(DT, input);
    out.push({ t, feet: z, goal: s.goal.z, pivot: rig.pivotPoint.z, v });
  }
  return out;
}

describe('camera weight lag (P2-105)', () => {
  it('Weighty: the camera speed reaches 90% of top speed 0.10 to 0.20 s after its goal, no steady trail, no overshoot at the stop', () => {
    setMovePreset('weighty');
    const rig = new CameraRig(open, 0);
    rig.settle({ feet: { x: 0, y: 0, z: 0 }, motion: { vx: 0, vy: 0, vz: 0, supported: true, free: true } });
    const r = sprintRun(rig);
    const top = 2.6;
    let tg: number | null = null;
    let tc: number | null = null;
    for (let i = 1; i < r.length; i++) {
      const a = r[i]!;
      const b = r[i - 1]!;
      if (tg === null && (a.goal - b.goal) / DT >= 0.9 * top) tg = a.t;
      if (tc === null && (a.pivot - b.pivot) / DT >= 0.9 * top) tc = a.t;
    }
    expect(tg).not.toBeNull();
    expect(tc).not.toBeNull();
    const lag = (tc as number) - (tg as number);
    expect(lag).toBeGreaterThanOrEqual(0.1 - 1e-9);
    expect(lag).toBeLessThanOrEqual(0.2 + 1e-9);
    // The rat moves ahead in frame for a moment (a visible trail), but not for long.
    const maxTrail = Math.max(...r.map((s) => s.goal - s.pivot));
    expect(maxTrail).toBeGreaterThan(0.08);
    expect(maxTrail).toBeLessThanOrEqual(CAMERA.lag.max);
    const steady = r.filter((s) => s.t > 2.2 && s.t <= 3.0);
    expect(Math.max(...steady.map((s) => Math.abs(s.goal - s.pivot)))).toBeLessThan(0.03);
    const after = r.filter((s) => s.t > 3.0);
    expect(Math.max(...after.map((s) => s.pivot - s.goal))).toBeLessThanOrEqual(0.02);
  });

  it('Snappy keeps the rigid camera: the pivot is its goal on every step', () => {
    setMovePreset('snappy');
    const rig = new CameraRig(open, 0);
    rig.settle({ feet: { x: 0, y: 0, z: 0 } });
    const r = sprintRun(rig, 1.5, 2.0);
    for (const s of r) expect(Math.abs(s.goal - s.pivot)).toBeLessThan(1e-9);
  });

  it('a teleport restarts the lag at the new place (no swoop across the room)', () => {
    setMovePreset('weighty');
    const rig = new CameraRig(open, 0);
    rig.settle({ feet: { x: 0, y: 0, z: 0 } });
    sprintRun(rig, 9, 0.5);
    const s = rig.update(DT, { feet: { x: 3, y: 0, z: 5 }, motion: { vx: 0, vy: 0, vz: 0, supported: true, free: true } });
    expect(Math.hypot(s.goal.x - rig.pivotPoint.x, s.goal.z - rig.pivotPoint.z)).toBeLessThan(1e-9);
  });

  it('the lag eases out in a hide spot or a cutscene framing (rigid there)', () => {
    setMovePreset('weighty');
    const rig = new CameraRig(open, 0);
    rig.settle({ feet: { x: 0, y: 0, z: 0 } });
    sprintRun(rig, 9, 0.5);
    let s = rig.last;
    for (let i = 0; i < 40; i++) s = rig.update(DT, { feet: { x: 0, y: 0, z: 1 }, hide: 1, motion: { vx: 0, vy: 0, vz: 0, supported: true, free: false } });
    expect(Math.hypot(s.goal.x - rig.pivotPoint.x, s.goal.z - rig.pivotPoint.z)).toBeLessThan(1e-3);
  });
});

describe('camera shake strengths (P2-105)', () => {
  const weighty = { shakeHard: 0.95, shakeRoll: 0.37, shakeImpact: 0.45 };
  it('hard landings get the hard strength, rolls ease in from 1.0 m, short landings and knock outs none', () => {
    expect(landingShake('hard', 3.0, weighty)).toBe(0.95);
    expect(landingShake('roll', 2.5, weighty)).toBeCloseTo(0.37, 6);
    expect(landingShake('roll', SHAKE.from, weighty)).toBe(0);
    expect(landingShake('crouch', 0.8, weighty)).toBe(0);
    expect(landingShake('normal', 0.5, weighty)).toBe(0);
    expect(landingShake('knockout', 7, weighty)).toBe(0);
    expect(landingShake('roll', 1.75, weighty)).toBeGreaterThan(0);
    expect(landingShake('roll', 1.75, weighty)).toBeLessThan(0.37);
  });
  it('impacts within 1 m shake, a little less at the edge, none beyond', () => {
    expect(impactShake(0, weighty)).toBeCloseTo(0.45, 6);
    expect(impactShake(1.0, weighty)).toBeCloseTo(0.45 * (1 - SHAKE.edge), 6);
    expect(impactShake(1.01, weighty)).toBe(0);
  });
  it('the rig turns the view by about strength x 1.2 degrees at most, gone in 0.35 s; a weaker shake never cuts a stronger one', () => {
    const rig = new CameraRig(open, 0);
    rig.settle({ feet: { x: 0, y: 0, z: 0 } });
    rig.shake(1);
    let peak = 0;
    let last = 0;
    for (let i = 0; i < 30; i++) {
      rig.update(DT, { feet: { x: 0, y: 0, z: 0 } });
      if (i === 2) rig.shake(0.2);
      peak = Math.max(peak, rig.shakeDeg);
      last = rig.shakeDeg;
    }
    expect(peak).toBeGreaterThan(0.8);
    expect(peak).toBeLessThanOrEqual((CAMERA.shake.amp * 180) / Math.PI + 1e-6);
    expect(last).toBe(0);
  });
});

describe('wall hugging framing (P2-108)', () => {
  beforeAll(async () => {
    await initRapier();
  });

  function wallWorld(): PhysicsWorld {
    const w = new PhysicsWorld();
    // Floor and a west wall at x = -1 (inner face), 1 m tall.
    w.addStatics([boxFromBounds([-3, -0.3, -3], [3, 0, 3]), boxFromBounds([-1.2, 0, -3], [-1, 1, 3])]);
    w.step();
    return w;
  }

  it('a rat walking along a wall with the camera on the wall side: the camera turns to open space, the arm opens again', () => {
    const w = wallWorld();
    // Camera yaw PI/2: the arm points to -x, into the wall the rat walks along 3 cm from it (+z at 1 m/s).
    const rig = new CameraRig(w, Math.PI / 2);
    const feet = { x: -0.968, y: 0, z: -1.5 };
    const step = (): ReturnType<CameraRig['update']> => {
      feet.z += DT;
      return rig.update(DT, { feet: { ...feet }, motion: { vx: 0, vy: 0, vz: 1, supported: true, free: true }, follow: 'strong', facing: 0 });
    };
    let s = step();
    const startLen = s.length;
    for (let i = 0; i < 90; i++) s = step();
    expect(startLen).toBeLessThan(0.35);
    expect(s.length).toBeGreaterThan(0.5);
    // The arm now points away from the wall (+x side).
    expect(s.position.x).toBeGreaterThan(feet.x);
  });

  it('keeps still for a rat standing by the wall (like auto follow)', () => {
    const w = wallWorld();
    const rig = new CameraRig(w, Math.PI / 2);
    // Facing along the wall, the camera on the wall side. (P2-168: a still rat with its BACK to the wall, facing PI/2 here,
    // does swing to the side: cameraRig.test.ts "back to a wall on plain floor".)
    for (let i = 0; i < 60; i++) rig.update(DT, { feet: { x: -0.968, y: 0, z: 0 }, motion: { vx: 0, vy: 0, vz: 0, supported: true, free: true }, follow: 'strong', facing: 0 });
    expect(rig.yaw).toBeCloseTo(Math.PI / 2, 6);
  });

  it('never turns on its own with Camera follow Off or right after look input', () => {
    const w = wallWorld();
    const feet = { x: -0.968, y: 0, z: 0 };
    const off = new CameraRig(w, Math.PI / 2);
    for (let i = 0; i < 60; i++) off.update(DT, { feet: { x: feet.x, y: 0, z: i * DT }, motion: { vx: 0, vy: 0, vz: 1, supported: true, free: true }, follow: 'off', facing: 0 });
    expect(off.yaw).toBeCloseTo(Math.PI / 2, 6);
    const looked = new CameraRig(w, Math.PI / 2);
    for (let i = 0; i < 30; i++) {
      looked.applyLook({ x: 1e-6, y: 0 }, { sensitivity: 1, invertX: false, invertY: false, follow: 'strong', distance: 'near' });
      looked.update(DT, { feet: { x: feet.x, y: 0, z: i * DT }, motion: { vx: 0, vy: 0, vz: 1, supported: true, free: true }, follow: 'strong', facing: 0 });
    }
    expect(Math.abs(looked.yaw - Math.PI / 2)).toBeLessThan(0.01);
  });
});
