import { describe, expect, it } from 'vitest';
import { MOVE } from './moveTuning';
import { chimneyKicks, chimneyVel, facesAcross, kickable, kickArc, kickMotion, sameWall, stepTouch, type WallHit } from './wallKick';

const wall = (n: [number, number], plane: number): WallHit => ({ normal: n, plane, point: [0, 0.3, 0], surface: 'tile', dist: 0.032, top: null });

describe('wall kick arc (P3-002, TECH.md "Traversal": Wall kick)', () => {
  it('kicks 1.6 m/s away along the wall normal and 2.6 m/s up', () => {
    const k = kickMotion([0, -1]);
    expect(k.vel[0]).toBeCloseTo(0, 9);
    expect(k.vel[1]).toBeCloseTo(-1.6, 9);
    expect(k.vy).toBe(2.6);
  });

  it('gains 0.15 to 0.30 m above the kick point', () => {
    const a = kickArc(0.4);
    expect(a.gain).toBeGreaterThanOrEqual(0.15);
    expect(a.gain).toBeLessThanOrEqual(0.3);
  });

  it('lands 0.35 to 0.65 m from the wall from any kick height a jump reaches (0.15 to 0.6 m)', () => {
    for (const h of [0.15, 0.25, 0.4, 0.5, 0.6]) {
      const a = kickArc(h);
      expect(a.out, `kick at ${h} m`).not.toBeNull();
      expect(a.out as number).toBeGreaterThanOrEqual(0.35);
      expect(a.out as number).toBeLessThanOrEqual(0.65);
    }
  });

  it('climbs a 0.45 m chimney 1.2 m in 6 kicks or fewer (stick let go or held across), and a 0.3 m one', () => {
    for (const w of [0.3, 0.45]) {
      for (const held of [false, true]) {
        const n = chimneyKicks(w, 0.25, 1.2, { held }).kicks;
        expect(n, `chimney ${w} m, held ${held}`).not.toBeNull();
        expect(n as number).toBeLessThanOrEqual(6);
      }
    }
  });

  it('still gains height on every kick in a 0.6 m chimney with the stick held across (the widest that chains)', () => {
    const t = chimneyKicks(0.6, 0.3, 5, { held: true, max: 6 }).touches;
    expect(t.length).toBe(6);
    let prev = 0.3;
    for (const y of t) {
      expect(y).toBeGreaterThan(prev);
      prev = y;
    }
  });
});

describe('wall touch and lock (P3-002)', () => {
  it('a touch opens the window, which runs from the touch and outlives it only to the window end', () => {
    const w = wall([0, -1], -0.3);
    let t = stepTouch(null, w, 1 / 60);
    expect(t?.age).toBe(0);
    for (let i = 0; i < 5; i++) t = stepTouch(t, w, 1 / 60);
    expect(t?.age).toBeCloseTo(5 / 60, 9);
    expect(kickable(t, null)).toBe(true);
    // Off the wall: kept until the window has passed since the touch began.
    for (let i = 0; i < 4; i++) t = stepTouch(t, null, 1 / 60);
    expect(t?.now).toBe(false);
    expect(kickable(t, null)).toBe(true);
    for (let i = 0; i < 2; i++) t = stepTouch(t, null, 1 / 60);
    expect(t).toBeNull();
  });

  it('touching the wall on and on closes the window after 0.15 s', () => {
    const w = wall([1, 0], 0.2);
    let t = stepTouch(null, w, 1 / 60);
    for (let i = 0; i < Math.round(MOVE.wallKick.window * 60) + 1; i++) t = stepTouch(t, w, 1 / 60);
    expect(kickable(t, null)).toBe(false);
  });

  it('locks the wall just kicked off, not the one across the chimney', () => {
    const a = wall([1, 0], -0.225);
    const b = wall([-1, 0], -0.225);
    expect(sameWall(a, a)).toBe(true);
    expect(sameWall(a, b)).toBe(false);
    const lock = { hit: a, t: MOVE.wallKick.lock };
    expect(kickable(stepTouch(null, a, 1 / 60), lock)).toBe(false);
    expect(kickable(stepTouch(null, b, 1 / 60), lock)).toBe(true);
    expect(kickable(stepTouch(null, a, 1 / 60), { hit: a, t: 0 })).toBe(true);
  });
});

describe('chimney flight (P5-076: the jump button only)', () => {
  const dir: [number, number] = [1, 0];
  const fly = (stick: [number, number], steps = 30): [number, number] => {
    let v: [number, number] = [MOVE.wallKick.out, 0];
    for (let i = 0; i < steps; i++) v = chimneyVel(v, dir, MOVE.wallKick.out, stick, 1 / 60);
    return v;
  };

  it('keeps the speed across with the stick let go (no drag on the way to the other wall)', () => {
    expect(fly([0, 0])[0]).toBeCloseTo(MOVE.wallKick.out, 9);
  });

  it('a stick held back at the wall just left does not slow the flight', () => {
    const v = fly([-2.6, 0]);
    expect(v[0]).toBeCloseTo(MOVE.wallKick.out, 9);
    expect(Math.abs(v[1])).toBeLessThan(1e-9);
  });

  it('the stick only drifts the rat along the walls, at most the steer speed', () => {
    const v = fly([-1.1, 2.6]);
    expect(v[0]).toBeCloseTo(MOVE.wallKick.out, 9);
    expect(v[1]).toBeGreaterThan(0.25);
    expect(v[1]).toBeLessThanOrEqual(MOVE.wallKick.chimney.steer + 1e-9);
  });

  it('two walls face each other when their normals are opposite', () => {
    expect(facesAcross(wall([1, 0], -0.2), wall([-1, 0], -0.2))).toBe(true);
    expect(facesAcross(wall([1, 0], -0.2), wall([0, 1], 0))).toBe(false);
  });
});
