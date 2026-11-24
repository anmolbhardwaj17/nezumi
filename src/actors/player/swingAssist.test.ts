import { describe, expect, it } from 'vitest';
import { MOVE } from './moveTuning';
import { pendulumLength, stepPendulum, swingArc } from './swing';
import { assistPump, landSide, releaseAngle, releaseCue, releaseReady, steerYaw } from './swingAssist';

const A = MOVE.thread.assist;
const S = MOVE.swing;
const deg = (d: number): number => (d * Math.PI) / 180;

describe('swing assist (P4-056)', () => {
  it('a stick held either way pumps with the swing; a tiny stick or a still swing is left as it is', () => {
    expect(assistPump(1, 2)).toBe(1);
    expect(assistPump(1, -2)).toBe(-1);
    expect(assistPump(-0.6, 2)).toBeCloseTo(0.6, 9);
    expect(assistPump(0.1, -2)).toBe(0.1);
    expect(assistPump(0.8, 0)).toBe(0.8);
  });

  it('a stick held one way the whole time builds the swing as fast as pumping in time with it', () => {
    const len = pendulumLength(1.18, 1);
    const run = (stick: (omega: number) => number): number => {
      const st = { theta: deg(-12), omega: 0 };
      for (let i = 0; i < 200; i++) stepPendulum(st, len, stick(st.omega), 1 / 60);
      return swingArc(st.theta, st.omega, len);
    };
    const timed = run((w) => (Math.abs(w) < 0.05 ? 1 : Math.sign(w)));
    const novice = run((w) => assistPump(1, w));
    const plain = run(() => 1);
    expect(Math.abs(novice - timed)).toBeLessThan(0.01);
    expect(plain).toBeLessThan(novice);
    expect(novice).toBeGreaterThan(A.minArc);
  });

  it('a held jump lets go only toward the landing side, at the release angle, once the arc is big enough', () => {
    const len = pendulumLength(1.18, 1);
    const omegaAt = (theta: number, arc: number, dir: 1 | -1): number => dir * Math.sqrt((2 * S.g * (Math.cos(theta) - Math.cos(arc))) / len);
    const arc = deg(60);
    const at = releaseAngle(arc);
    expect(at).toBeCloseTo(Math.min(S.releaseCap, arc * A.aim), 9);
    // Low on the far stroke: not yet; at the release angle moving far: now; past it moving back: only above the cap.
    expect(releaseReady(deg(10), omegaAt(deg(10), arc, 1), len, 1, 0)).toBe(false);
    expect(releaseReady(at + 1e-4, omegaAt(at + 1e-4, arc, 1), len, 1, 0)).toBe(true);
    expect(releaseReady(-at - 0.01, omegaAt(-at - 0.01, arc, -1), len, 1, 0)).toBe(false);
    // A small swing never lets go (the assist pumps it up first), unless held too long.
    const small = deg(30);
    expect(releaseReady(deg(25), omegaAt(deg(25), small, 1), len, 1, 0)).toBe(false);
    expect(releaseReady(deg(25), omegaAt(deg(25), small, 1), len, 1, A.hold)).toBe(true);
    expect(releaseCue(deg(25), omegaAt(deg(25), small, 1), len)).toBe(false);
    expect(releaseCue(0, omegaAt(0, arc, 1), len)).toBe(true);
    // P7-203: a hook's own smaller release arc lets a 40 degree swing cue and throw back (the M18 roof hooks, 34 degrees).
    const mid = deg(40);
    const midAt = releaseAngle(mid);
    expect(releaseCue(0, omegaAt(0, mid, 1), len)).toBe(false);
    expect(releaseCue(0, omegaAt(0, mid, 1), len, deg(34))).toBe(true);
    expect(releaseReady(-midAt - 1e-4, omegaAt(-midAt - 1e-4, mid, -1), len, -1, 0, deg(34))).toBe(true);
    expect(releaseReady(-midAt - 1e-4, omegaAt(-midAt - 1e-4, mid, -1), len, -1, 0)).toBe(false);
    expect([landSide('far'), landSide('back'), landSide(undefined)]).toEqual([1, -1, 0]);
  });
});

describe('swing plane steering (P7-203)', () => {
  const T = MOVE.thread.steer;
  const dirOf = (yaw: number): [number, number] => [Math.sin(yaw), Math.cos(yaw)];
  it('turns toward the stick at the rate, either way along the plane', () => {
    // Plane heading 0 (+z); stick toward +x (yaw pi/2 is square across): turns +rate*dt.
    expect(steerYaw(0, 0, dirOf(0.5), 1, 0.1)).toBeCloseTo(T.rate * 0.1, 6);
    // A stick pointing back and to the side (yaw pi - 0.5) is the same line taken the other way: turns the other way.
    expect(steerYaw(0, 0, dirOf(Math.PI - 0.5), 1, 0.1)).toBeCloseTo(-T.rate * 0.1, 6);
    // Half tilt, half rate; never past the stick's line.
    expect(steerYaw(0, 0, dirOf(0.5), 0.5, 0.1)).toBeCloseTo(T.rate * 0.05, 6);
    expect(steerYaw(0, 0, dirOf(0.02 + T.dead), 1, 1)).toBeCloseTo(0.02 + T.dead, 6);
  });
  it('a stick along the plane, under the threshold or let go turns nothing', () => {
    expect(steerYaw(0.3, 0, dirOf(0.3), 1, 0.1)).toBe(0.3);
    expect(steerYaw(0.3, 0, dirOf(0.3 + Math.PI), 1, 0.1)).toBe(0.3);
    expect(steerYaw(0.3, 0, dirOf(1.2), T.stick - 0.01, 0.1)).toBe(0.3);
    expect(steerYaw(0.3, 0, [0, 0], 1, 0.1)).toBe(0.3);
  });
  it('stays within max of the heading the line caught on', () => {
    let yaw = 0;
    for (let i = 0; i < 200; i++) yaw = steerYaw(yaw, 0, dirOf(1.5), 1, 1 / 60);
    expect(yaw).toBeCloseTo(T.max, 6);
    yaw = 2.9;
    for (let i = 0; i < 200; i++) yaw = steerYaw(yaw, 2.9, dirOf(2.9 + 1.5), 1, 1 / 60);
    expect(yaw).toBeCloseTo(2.9 + T.max, 6);
  });
});
