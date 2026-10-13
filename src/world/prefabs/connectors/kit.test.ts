import { describe, expect, it } from 'vitest';
import { bendPath, pathNearest, pathPointAt } from './kit';

// P2-076 attempt 3: the tube rail's path helpers (the camera's spot behind the rat along a connector's pipe).
describe('path helpers (pathNearest, pathPointAt)', () => {
  // North 1 m from the origin, then a quarter bend (radius 0.4) to the east, then 1 m east.
  const path = bendPath([0, 0], 0, [{ len: 1 }, { turn: -Math.PI / 2, radius: 0.4 }, { len: 1 }]);

  it('finds the distance along, the heading and the side off the centre line', () => {
    const a = pathNearest(path, 0.05, 0.5);
    expect(a.s).toBeCloseTo(0.5, 6);
    expect(a.yaw).toBeCloseTo(0, 6);
    expect(a.d).toBeCloseTo(0.05, 6);
    // +x is to the left of a heading of +z (right is (-cos yaw, sin yaw)).
    expect(a.side).toBeCloseTo(-0.05, 6);
    const b = pathNearest(path, 1.0, 1.35);
    expect(b.yaw).toBeCloseTo(Math.PI / 2, 6);
    expect(b.s).toBeGreaterThan(1 + (Math.PI / 2) * 0.4 - 0.05);
  });

  it('gives the centre line point at a distance along, and goes on straight past the ends', () => {
    const p = pathPointAt(path, 0.5);
    expect(p[0]).toBeCloseTo(0, 6);
    expect(p[1]).toBeCloseTo(0.5, 6);
    const before = pathPointAt(path, -0.2);
    expect(before[1]).toBeCloseTo(-0.2, 6);
    const end = path[path.length - 1];
    const after = pathPointAt(path, (end?.s ?? 0) + 0.3);
    expect(after[0]).toBeCloseTo((end?.p[0] ?? 0) + 0.3, 6);
    // In the bend the point lies on the arc (0.4 from its centre at (0.4, 1)).
    const mid = pathPointAt(path, 1 + (Math.PI / 4) * 0.4);
    expect(Math.hypot(mid[0] - 0.4, mid[1] - 1)).toBeCloseTo(0.4, 2);
  });
});
