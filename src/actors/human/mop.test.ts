import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { neutralPose, solveGait, solveIdle, solveLook, solveTurn, type HumanPose, type HumanStyle } from './gait';
import { MOP, mopLayout } from './items';
import { HUMAN_VARIANTS } from './params';
import { PoseFrames } from './poseFk';

/**
 * P2B-118: the night cook's mop stands at his right side and is carried there while he walks. Before, the hold put his hand in
 * front of his chest and the 1.2 m shaft, authored without the arm's abduction, swung 0.9 m out to his left through any
 * counter he faced. Rig space: +x is his left, +z ahead, meters.
 */
const v = HUMAN_VARIANTS.night_cook;
const hold = v.holdR?.pose;
const style: HumanStyle = {
  holdL: v.holdL?.pose ?? { arm: 0, ab: 0.1, elbow: 0.2 },
  holdR: hold ?? { arm: 0, ab: 0.1, elbow: 0.2 },
  swingL: v.swing.L,
  swingR: v.swing.R,
  heavy: v.heavy,
  ...(v.idle ? { idle: v.idle } : {}),
};

/** The mop's points (head, fist, top and the strand tips) where the posed hand carries them. */
function mopPoints(p: HumanPose): THREE.Vector3[] {
  const lay = mopLayout('R', style.holdR);
  const f = new PoseFrames().update(p);
  const rest = new PoseFrames().update(neutralPose());
  // bind -> posed: the posed hand times the inverse of its bind frame.
  const m = f.handR.clone().multiply(rest.handR.clone().invert()).multiply(lay.toBind);
  const reach = 0.03 + MOP.strand * 1.15;
  const tips = [MOP.fan[0], 0, MOP.fan[1]].map((th) => new THREE.Vector3(lay.head.x - Math.cos(th) * reach, 0.01, lay.head.z - Math.sin(th) * reach));
  return [lay.head, lay.grip, lay.top, ...tips].map((q) => q.clone().applyMatrix4(m));
}

describe('the night cook carries his mop at his side (P2B-118)', () => {
  it('holds a mop in the right hand', () => {
    expect(v.holdR?.item).toBe('mop');
  });

  // [state, pose, lowest head (a walk's hip bob dips it a little), the lowest x of the fist and the top (a look turns his shoulders)]
  const cases: Array<[string, (p: HumanPose, k: number) => HumanPose, number, number]> = [
    ['idle', (p, k) => solveIdle(p, k * 0.7, style), 0.02, -0.2],
    ['look', (p, k) => solveLook(p, k * 0.7, style), 0.02, -0.1],
    ['walk', (p, k) => solveGait(p, k / 12, 1.1, style), -0.03, -0.2],
    ['turn', (p, k) => solveTurn(p, k / 12, 1.2, style), -0.03, -0.18],
  ];
  for (const [name, solve, low, inner] of cases) {
    it(`${name}: the mop stays at his right side, its head on the floor, nothing out in front of his belly`, () => {
      const p = neutralPose();
      for (let k = 0; k < 24; k++) {
        const [head, grip, top, ...tips] = mopPoints(solve(p, k));
        if (!head || !grip || !top) throw new Error('no points');
        // On the floor (a walking swing lifts or sinks it by a few cm at most).
        expect(head.y, `${name} ${k} head y`).toBeGreaterThan(low);
        expect(head.y, `${name} ${k} head y`).toBeLessThan(0.08);
        // Out beside his right foot (his feet are within 0.16 m of the middle), never across to his left.
        expect(head.x, `${name} ${k} head x`).toBeLessThan(-0.22);
        for (const q of [grip, top]) expect(q.x, `${name} ${k} x`).toBeLessThan(inner);
        for (const q of [head, grip, top, ...tips]) {
          // A counter he faces or wipes is at least his belly's depth away: nothing of the mop reaches past 0.36 m ahead (a look
          // turns his shoulders half a radian, and the top of the shaft goes with them).
          expect(Math.abs(q.z), `${name} ${k} |z|`).toBeLessThan(name === 'look' ? 0.42 : 0.36);
        }
        for (const t of tips) expect(t.x, `${name} ${k} strand`).toBeLessThan(-0.2);
        // Upright: the shaft leans at most 25 degrees off vertical.
        const up = top.clone().sub(head).normalize();
        expect(up.y, `${name} ${k} lean`).toBeGreaterThan(Math.cos(0.44));
      }
    });
  }
});
