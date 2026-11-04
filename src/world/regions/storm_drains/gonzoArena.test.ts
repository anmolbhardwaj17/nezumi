import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../../core/events';
import { ARENA, arenaPoint, LOW_FLOOR, RAMPS, RING_WALK } from './arenaLayout';
import { arenaFloor, arenaRoute, GONZO_STARTS, nearestLowPoint, nearestWalkPoint, rampAt } from './gonzoArena';

// P5-028: the arena as Gonzo's brain sees it: the floors, his walks between them (down and up the ramps, round the walkway,
// never across its south gap), the phase starts.

const DEG = Math.PI / 180;
const at = (r: number, a: number, y: number): Vec3Tuple => {
  const [x, z] = arenaPoint(r, a * DEG);
  return [x, y, z];
};

describe('gonzoArena (P5-028)', () => {
  it('names the floors: the low ring, a ramp, the walkway, a platform', () => {
    expect(arenaFloor(at(2, 30, LOW_FLOOR))).toBe('low');
    expect(arenaFloor(at(6.3, 180, RING_WALK.top))).toBe('walk');
    const rp = RAMPS[0];
    expect(arenaFloor(at(4.4, rp.a / DEG, 0.3))).toBe('ramp');
    expect(rampAt(...([at(4.4, rp.a / DEG, 0.3)[0], at(4.4, rp.a / DEG, 0.3)[2]] as [number, number]))?.id).toBe(rp.id);
    expect(arenaFloor(at(6.0, 0, 1.2))).toBe('plat');
    expect(arenaFloor([ARENA.cx + 9, 0, ARENA.cz])).toBe('out');
  });

  it('a walk from the low ring to the walkway goes by a ramp foot and top, then round the walkway', () => {
    const from = at(1.5, 200, LOW_FLOOR);
    const to = at(6.3, 250, RING_WALK.top);
    const r = arenaRoute(from, to);
    expect(r.at(-1)).toEqual(to);
    const floors = r.map((p) => arenaFloor(p));
    expect(floors).toContain('walk');
    // A ramp's foot (inside its foot, on the low ring) then its top, in that order.
    const foot = r.findIndex((p) => p[1] === LOW_FLOOR);
    const top = r.findIndex((p) => p[1] === RING_WALK.top);
    expect(foot).toBeGreaterThanOrEqual(0);
    expect(top).toBeGreaterThan(foot);
  });

  it('P5-101: between a ramp foot point and the ramp, the walk up goes straight on (never back to the foot first)', () => {
    const rp = RAMPS[1];
    const goal = at(6.25, rp.a / DEG, RING_WALK.top);
    // The foot point is 0.35 m in front of the ramp (r 2.85); every spot from there up to the ramp's start heads up it.
    for (const r of [2.85, 2.95, 3.05, 3.15]) {
      const from = at(r, rp.a / DEG, LOW_FLOOR);
      const route = arenaRoute(from, goal);
      const first = route[0] as Vec3Tuple;
      // The first waypoint is up the ramp (its top or further), never the foot behind him.
      expect(Math.hypot(first[0] - ARENA.cx, first[2] - ARENA.cz)).toBeGreaterThan(r);
      expect(first[1]).toBe(RING_WALK.top);
    }
  });

  it('round the walkway never through its south gap', () => {
    const r = arenaRoute(at(6.3, 60, RING_WALK.top), at(6.3, 300, RING_WALK.top));
    for (const p of r) {
      const a = ((Math.atan2(p[0] - ARENA.cx, p[2] - ARENA.cz) / DEG) + 360) % 360;
      expect(a).toBeGreaterThanOrEqual(45);
      expect(a).toBeLessThanOrEqual(315);
    }
    // It passes north (180).
    expect(r.some((p) => Math.abs(((Math.atan2(p[0] - ARENA.cx, p[2] - ARENA.cz) / DEG + 360) % 360) - 180) < 15)).toBe(true);
  });

  it('a low ring walk across a ramp goes round its foot; the nearest points; the phase starts stand on their floors', () => {
    const rp = RAMPS[1];
    const a = rp.a / DEG;
    const r = arenaRoute(at(4.6, a - 20, LOW_FLOOR), at(4.6, a + 20, LOW_FLOOR));
    expect(r.length).toBe(2);
    expect(arenaFloor(nearestWalkPoint(at(2, 10, 0)))).toBe('walk');
    expect(arenaFloor(nearestLowPoint(at(6.3, 180, 0.6), 0.5))).toBe('low');
    expect(arenaFloor(GONZO_STARTS[1].gonzo.pos)).toBe('low');
    expect(arenaFloor(GONZO_STARTS[1].haru.pos)).toBe('low');
    expect(arenaFloor(GONZO_STARTS[3].gonzo.pos)).toBe('walk');
    expect(arenaFloor(GONZO_STARTS[3].haru.pos)).toBe('walk');
  });
});
