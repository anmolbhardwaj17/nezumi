import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BOSS_CAM, fitBossView, outside, solveBossOrbit, subjectBox, viewPoint, yawToward, type BossSubject } from './bossCam';

const LOOK_UP = 0.3;
const FOV = 62;
const ASPECT = 16 / 9;
const tanV = Math.tan((FOV * Math.PI) / 360);
const tanH = tanV * ASPECT;
const open = (_p: unknown, _y: number, _e: number, max: number): number => max;
const LEANS = [{ x: 0, z: 0, cost: 0 }];
const FEET = { x: 0, y: 0, z: 0 };

const haru = (x = 0, z = 0): BossSubject => ({ id: 'haru', x, y: 0.05, z, r: BOSS_CAM.haruR, w: 1, must: true, hud: true });
const gonzo = (x: number, z: number, must = false): BossSubject => ({ id: 'gonzo', x, y: 0.11, z, r: 0.18, w: 3, hud: true, ...(must ? { must: true } : {}) });
const grunt = (id: string, x: number, z: number): BossSubject => ({ id, x, y: 0.05, z, r: 0.1, w: 1 });

/** The camera and view of a plan, as the solver judges it (pivot at the feet plus the pivot height). */
function planView(p: { yaw: number; elev: number; arm: number }, pivot = { x: 0, y: 0.08, z: 0 }): { cam: { x: number; y: number; z: number }; yaw: number; pitch: number } {
  const ce = Math.cos(p.elev);
  return { cam: { x: pivot.x - Math.sin(p.yaw) * ce * p.arm, y: pivot.y + Math.sin(p.elev) * p.arm, z: pivot.z - Math.cos(p.yaw) * ce * p.arm }, yaw: p.yaw + Math.PI, pitch: LOOK_UP - p.elev };
}

describe('P5-029 boss camera math', () => {
  it('projects like a three camera with the same YXZ euler', () => {
    const cam = new THREE.PerspectiveCamera(FOV, ASPECT, 0.02, 100);
    for (const [yaw, pitch] of [
      [0.3, -0.2],
      [2.4, 0.15],
      [-1.7, -0.6],
    ] as const) {
      cam.position.set(1, 0.8, -2);
      cam.quaternion.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
      cam.updateMatrixWorld();
      for (const p of [new THREE.Vector3(1.4, 0.1, -3), new THREE.Vector3(0, 0, 0), new THREE.Vector3(3, 1, -1)]) {
        const v = viewPoint(cam.position, yaw, pitch, p);
        if (v.depth < 0.1) continue;
        const n = p.clone().project(cam);
        expect(v.x / (v.depth * tanH)).toBeCloseTo(n.x, 4);
        expect(v.y / (v.depth * tanV)).toBeCloseTo(n.y, 4);
      }
    }
  });

  it('turns the view toward a subject off the side, keeping Haru in', () => {
    // Behind Haru looking north (+z); Gonzo 1.2 m off to the east, 1 m ahead: out of the frame to one side.
    const v = planView({ yaw: 0, elev: 0.45, arm: 1.0 });
    const subs = [haru(), gonzo(-1.6, 0.6)];
    const before = subjectBox(v.cam, v.yaw, v.pitch, subs[1] as BossSubject, tanH, tanV);
    expect(outside(before, BOSS_CAM.viewBox)).toBeGreaterThan(0);
    const fit = fitBossView(v.cam, v.yaw, v.pitch, subs, tanH, tanV);
    expect(fit.out[0]).toBe(0);
    expect(fit.out[1]).toBe(0);
    expect(Math.abs(fit.dy)).toBeGreaterThan(0.05);
  });

  it('keeps the view as it is when everything is framed', () => {
    const v = planView({ yaw: 0, elev: 0.45, arm: 1.0 });
    const fit = fitBossView(v.cam, v.yaw, v.pitch, [haru(), gonzo(0, 1.5)], tanH, tanV);
    expect(fit.dy).toBe(0);
    expect(fit.dp).toBe(0);
  });

  it('keeps Haru and Gonzo off the boss bar', () => {
    // Gonzo far ahead and up on the walkway: at the plain view he sits under the bar at the top middle.
    const v = planView({ yaw: 0, elev: 0.3, arm: 1.0 });
    const g: BossSubject = { ...gonzo(0, 5), y: 3.2 };
    const box0 = subjectBox(v.cam, v.yaw, v.pitch, g, tanH, tanV);
    expect(box0 && box0.y1 > BOSS_CAM.hud[0]!.y0).toBe(true);
    const fit = fitBossView(v.cam, v.yaw, v.pitch, [haru(), g], tanH, tanV);
    expect(fit.hud[1]).toBe(0);
    expect(fit.out[0]).toBe(0);
  });

  it('plans an orbit that frames Haru, Gonzo ahead and grunts beside and behind him within the 1.6 m arm', () => {
    const subs = [haru(), gonzo(0, 4), grunt('g1', 0.9, -0.5), grunt('g2', -1.2, 1.0)];
    const plan = solveBossOrbit({ feet: FEET, pivotH: 0.08, leans: LEANS, subjects: subs, yaw: Math.PI, plan: null, fov: FOV, aspect: ASPECT, lookUp: LOOK_UP, clear: open, extraYaws: [yawToward(subs[0]!, subs[1]!)] });
    expect(plan.arm).toBeLessThanOrEqual(BOSS_CAM.maxArm);
    const v = planView(plan);
    const fit = fitBossView(v.cam, v.yaw, v.pitch, subs, tanH, tanV, { b: BOSS_CAM.box });
    expect(fit.out.every((o) => o === 0)).toBe(true);
  });

  it('keeps the plan it has when the best one is not clearly better (no hunting)', () => {
    const subs = [haru(), gonzo(0, 3)];
    const q = { feet: FEET, pivotH: 0.08, leans: LEANS, subjects: subs, yaw: 0, plan: null, fov: FOV, aspect: ASPECT, lookUp: LOOK_UP, clear: open };
    const p1 = solveBossOrbit(q);
    const p2 = solveBossOrbit({ ...q, yaw: p1.yaw, plan: p1 });
    expect(p2.yaw).toBeCloseTo(p1.yaw, 6);
    expect(p2.elev).toBe(p1.elev);
    expect(p2.arm).toBe(p1.arm);
  });

  it('P6-061: passes over a plan the orbit cannot swing to without running into something solid', () => {
    // From yaw 0, Gonzo behind the camera: the best plan swings the camera round to face him. A solid on that swing's way (the
    // tank's side, a band of yaws halfway there) blocks it: the plan then frames him from a yaw the swing reaches.
    const subs = [haru(), gonzo(0.6, -2.5)];
    const q = { feet: FEET, pivotH: 0.08, leans: LEANS, subjects: subs, yaw: 0, plan: null, fov: FOV, aspect: ASPECT, lookUp: LOOK_UP, clear: open };
    const free = solveBossOrbit(q);
    const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
    expect(Math.abs(wrap(free.yaw))).toBeGreaterThan(0.6);
    const mid = wrap(free.yaw) / 2;
    const passes = (to: number): boolean => {
      const d = wrap(to);
      for (let k = 1; k <= 16; k++) if (Math.abs((d * k) / 16 - mid) < 0.15) return true;
      return false;
    };
    expect(passes(free.yaw)).toBe(true);
    const asked: number[] = [];
    const blocked = solveBossOrbit({ ...q, swingBlocked: (y: number) => (asked.push(y), passes(y)) });
    expect(passes(blocked.yaw)).toBe(false);
    // Each yaw is asked once a solve (cached across leans, elevations and arms).
    expect(new Set(asked.map((y) => y.toFixed(4))).size).toBe(asked.length);
    const v = planView(blocked);
    expect(fitBossView(v.cam, v.yaw, v.pitch, subs, tanH, tanV, { b: BOSS_CAM.box }).out.every((o) => o === 0)).toBe(true);
  });

  it('counts an arm a wall cuts short', () => {
    // Every arm toward -z (behind Haru looking north) is cut at 0.3 m: the plan looks from elsewhere.
    const subs = [haru(), gonzo(0, 3)];
    const clear = (_p: unknown, yaw: number, _e: number, max: number): number => (Math.abs(Math.atan2(Math.sin(yaw), Math.cos(yaw))) < 0.6 ? 0.3 : max);
    const plan = solveBossOrbit({ feet: FEET, pivotH: 0.08, leans: LEANS, subjects: subs, yaw: 0, plan: null, fov: FOV, aspect: ASPECT, lookUp: LOOK_UP, clear });
    expect(Math.abs(Math.atan2(Math.sin(plan.yaw), Math.cos(plan.yaw)))).toBeGreaterThanOrEqual(0.6);
  });

  it('P5-098: one sweep per lean, yaw and elevation serves both arm sets (half the sweeps in a far pass)', () => {
    // A ring of walls 1.1 to 2.6 m out (by yaw), and a summons spread round Haru so the far pass runs.
    const wall = (yaw: number): number => 1.1 + 1.5 * (0.5 + 0.5 * Math.sin(yaw * 3 + 0.4));
    let n = 0;
    const clear = (_p: unknown, yaw: number, _e: number, max: number): number => {
      n++;
      return Math.min(max, wall(yaw));
    };
    const subs = [haru(), gonzo(0, 4), grunt('g1', 3.5, -2), grunt('g2', -3.5, -2.5), grunt('g3', -0.5, -4)];
    const q = { feet: FEET, pivotH: 0.08, leans: [{ x: 0, z: 0, cost: 0 }, { x: 0.3, z: -0.4, cost: BOSS_CAM.groupCost }], subjects: subs, yaw: 0, plan: null, fov: FOV, aspect: ASPECT, lookUp: LOOK_UP, clear };
    const plan = solveBossOrbit(q);
    const sweeps = n;
    // The far pass ran (nothing near framed everyone), and the plan's arm still keeps inside the wall along its yaw.
    expect(plan.loss).toBeGreaterThan(BOSS_CAM.farFrom);
    expect(Math.min(plan.arm, wall(plan.yaw) - 0.03)).toBeGreaterThan(0);
    // Each (lean, yaw, elevation) is swept once, out to the far arm: 2 leans x 4 elevations x 16 yaws = 128 sweeps (the
    // old cache keyed by the arm set swept each twice in a far pass: 256).
    expect(sweeps).toBe(2 * BOSS_CAM.elevs.length * BOSS_CAM.yawSteps);
  });
});
