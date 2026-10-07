import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { FOLLOW, PathFollower, turnToward, wrapAngle } from './follow';

const DT = 1 / 60;

describe('turnToward', () => {
  it('limits the turn rate and takes the short way round', () => {
    const t = turnToward(0, Math.PI - 0.1, 3, DT);
    expect(t.yaw).toBeCloseTo(3 * DT, 6);
    const back = turnToward(-3, 3, 3, DT);
    // From -3 rad to +3 rad the short way is through -pi: yaw gets more negative.
    expect(back.yaw).toBeLessThan(-3);
    expect(back.turn).toBeLessThan(0);
    expect(turnToward(1, 1.001, 3, DT).yaw).toBeCloseTo(1.001, 6);
  });
  it('wrapAngle stays in (-pi, pi]', () => {
    expect(wrapAngle(7)).toBeCloseTo(7 - 2 * Math.PI, 6);
    expect(wrapAngle(-4)).toBeCloseTo(-4 + 2 * Math.PI, 6);
  });
});

describe('PathFollower', () => {
  it('walks a polyline at the walk speed, ends on the last point and is done', () => {
    const f = new PathFollower();
    const path: Vec3Tuple[] = [[0, 0, 0], [0, 0, 2], [2, 0, 2]];
    f.setPath(path);
    let pos: Vec3Tuple = [0, 0, 0];
    let yaw = 0;
    let t = 0;
    while (!f.done && t < 20) {
      const s = f.step(pos, yaw, DT);
      pos = s.pos;
      yaw = s.yaw;
      t += DT;
    }
    expect(f.done).toBe(true);
    expect(pos[0]).toBeCloseTo(2, 2);
    expect(pos[2]).toBeCloseTo(2, 2);
    // 4 m of path at 1.1 m/s plus a 90 degree turn on the spot at the corner.
    expect(t).toBeGreaterThan(4 / FOLLOW.walkSpeed);
    expect(t).toBeLessThan(4 / FOLLOW.walkSpeed + 1.2);
  });

  it('turns on the spot before it steps when the path points away', () => {
    const f = new PathFollower();
    f.setPath([[0, 0, 0], [0, 0, -3]]);
    const first = f.step([0, 0, 0], 0, DT);
    expect(first.mode).toBe('turn');
    expect(first.pos).toEqual([0, 0, 0]);
    let pos: Vec3Tuple = [0, 0, 0];
    let yaw = 0;
    let turning = 0;
    for (let i = 0; i < 600 && !f.done; i++) {
      const s = f.step(pos, yaw, DT);
      if (s.mode === 'turn') turning++;
      pos = s.pos;
      yaw = s.yaw;
    }
    expect(turning).toBeGreaterThan(20);
    expect(pos[2]).toBeCloseTo(-3, 2);
  });

  it('an empty or single point path is done at once and the walker stays idle', () => {
    const f = new PathFollower();
    f.setPath([]);
    expect(f.done).toBe(true);
    expect(f.step([1, 0, 1], 0.5, DT).mode).toBe('idle');
    f.setPath([[1, 0, 1]]);
    expect(f.done).toBe(true);
    f.setPath(null);
    expect(f.done).toBe(true);
  });

  it('follows the path height', () => {
    const f = new PathFollower();
    f.setPath([[0, 0, 0], [0, 0.1, 1]]);
    let pos: Vec3Tuple = [0, 0, 0];
    for (let i = 0; i < 200 && !f.done; i++) pos = f.step(pos, 0, DT).pos;
    expect(pos[1]).toBeCloseTo(0.1, 2);
  });
});
