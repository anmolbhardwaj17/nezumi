import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import type { HookPoint, ZipLine } from '../../systems/threadLine';
import { MOVE } from './moveTuning';
import { hookLength, selectHook, selectZip, stepSway, stepZip, zipAt, zipLength, zipNearest, zipSlope, type ZipSlide } from './threadLine';

/** P3-017: the Thread-Line's rules (GAME.md "Chapter 2 systems", Thread-Line; `MOVE.thread`). */
const T = MOVE.thread;
const open = (): boolean => true;
const hook = (id: string, point: Vec3Tuple, o: Partial<HookPoint> = {}): HookPoint => ({ id, point, facing: [0, 0], ...o });
/** Paws 0.11 m over the floor at the origin, the rat facing +z. */
const PAWS: Vec3Tuple = [0, 0.11, 0];

describe('hook selection', () => {
  it('takes a hook in range and in front, the nearer of two, and reports the line length (0.4 to 2.0 m)', () => {
    const near = hook('near', [0, 1.2, 1.0]);
    const far = hook('far', [0, 1.6, 2.4]);
    const a = selectHook([far, near], PAWS, 0, open);
    expect(a?.hook.id).toBe('near');
    expect(a?.dist).toBeCloseTo(Math.hypot(1.0, 1.09), 6);
    expect(a?.len).toBeCloseTo(Math.hypot(1.0, 1.09), 6);
    expect(hookLength(0.2)).toBe(T.lenMin);
    expect(hookLength(2.9)).toBe(T.lenMax);
  });

  it('range: 3 m from the paws (or the hook own reach); a hook not over the paws is never taken', () => {
    expect(selectHook([hook('h', [0, 1.5, 2.6])], PAWS, 0, open)?.hook.id).toBe('h'); // 2.97 m
    expect(selectHook([hook('h', [0, 1.5, 2.8])], PAWS, 0, open)).toBeNull(); // 3.13 m
    expect(selectHook([hook('h', [0, 1.5, 2.8], { reach: 3.5 })], PAWS, 0, open)?.hook.id).toBe('h');
    expect(selectHook([hook('h', [0, 1.5, 2.6], { reach: 2.0 })], PAWS, 0, open)).toBeNull();
    expect(selectHook([hook('low', [0, 0.2, 1.0])], PAWS, 0, open)).toBeNull();
  });

  it('facing: in front of the rat within 70 degrees (one nearly overhead from any facing), and the rat on the side the hook faces', () => {
    const side = (deg: number): HookPoint => hook('h', [Math.sin((deg * Math.PI) / 180) * 1.2, 1.2, Math.cos((deg * Math.PI) / 180) * 1.2]);
    expect(selectHook([side(60)], PAWS, 0, open)).not.toBeNull();
    expect(selectHook([side(80)], PAWS, 0, open)).toBeNull();
    expect(selectHook([side(180)], PAWS, 0, open)).toBeNull();
    expect(selectHook([side(180)], PAWS, Math.PI, open)).not.toBeNull();
    // Right overhead (0.2 m across): any facing.
    expect(selectHook([hook('up', [0, 1.2, -0.2])], PAWS, 0, open)?.hook.id).toBe('up');
    // A wall hook facing back toward the rat (-z) is taken; one facing away (+z: the rat is behind its wall) is not.
    expect(selectHook([hook('w', [0, 1.2, 1.0], { facing: [0, -1] })], PAWS, 0, open)).not.toBeNull();
    expect(selectHook([hook('w', [0, 1.2, 1.0], { facing: [0, 1] })], PAWS, 0, open)).toBeNull();
  });

  it('clear line: a blocked hook is skipped for the next one; the ray runs from the paws to the hook', () => {
    const near = hook('near', [0, 1.2, 1.0]);
    const far = hook('far', [0.5, 1.6, 2.2]);
    const rays: Array<[Vec3Tuple, Vec3Tuple]> = [];
    const blockNear = (a: Vec3Tuple, b: Vec3Tuple): boolean => {
      rays.push([a, b]);
      return b !== near.point;
    };
    expect(selectHook([near, far], PAWS, 0, blockNear)?.hook.id).toBe('far');
    expect(rays[0]).toEqual([PAWS, near.point]);
    expect(selectHook([near], PAWS, 0, () => false)).toBeNull();
  });
});

/** A 4 m line down at `deg` degrees along +z from 1.6 m up. */
const line = (deg: number, o: Partial<ZipLine> = {}): ZipLine => {
  const r = (deg * Math.PI) / 180;
  return { id: 'zip', points: [[0, 1.6, 0], [0, 1.6 - 4 * Math.sin(r), 4 * Math.cos(r)]], radius: 0.003, surface: 'metal', ...o };
};

describe('zip line geometry and selection', () => {
  it('length, points, slope and the nearest point from above', () => {
    const z = line(10);
    expect(zipLength(z)).toBeCloseTo(4, 9);
    expect(zipSlope(z, 1)).toBeCloseTo((-10 * Math.PI) / 180, 9);
    const at = zipAt(z, 2).p;
    expect(at[1]).toBeCloseTo(1.6 - 2 * Math.sin((10 * Math.PI) / 180), 9);
    const n = zipNearest(z, [0.2, 0.5, 1.0]);
    expect(n.across).toBeCloseTo(0.2, 9);
    expect(n.up).toBeCloseTo(1.6 - Math.tan((10 * Math.PI) / 180) - 0.5, 9);
  });

  it('takes a line within 0.35 m across and 2.0 m over the paws, away from its ends; not one out of reach or blocked', () => {
    const z = line(10);
    expect(selectZip([z], [0.2, 0.5, 1.0], open)?.line.id).toBe('zip');
    expect(selectZip([z], [0.5, 0.5, 1.0], open)).toBeNull();
    expect(selectZip([z], [0, -0.6, 1.0], open)).toBeNull();
    // At the high end (standing on its platform) the catch is pulled in from the anchor.
    expect(selectZip([z], [0, 1.31, 0.02], open)?.s).toBeCloseTo(T.zip.end, 9);
    expect(selectZip([z], [0.2, 0.5, 1.0], () => false)).toBeNull();
  });
});

describe('zip slide', () => {
  const run = (deg: number, secs: number, v0 = 0): { z: ZipSlide; top: number; end: number | null; trace: number[] } => {
    const zl = line(deg, { points: [[0, 10, 0], [0, 10 - 40 * Math.sin((deg * Math.PI) / 180), 40 * Math.cos((deg * Math.PI) / 180)]] });
    const z: ZipSlide = { s: T.zip.end, v: v0 };
    let top = 0;
    let end: number | null = null;
    const trace: number[] = [];
    for (let i = 0; i < Math.round(secs * 60); i++) {
      const r = stepZip(z, zl, 1 / 60);
      top = Math.max(top, Math.abs(z.v));
      trace.push(z.v);
      if (r.end && end === null) end = (i + 1) / 60;
    }
    return { z, top, end, trace };
  };

  it('on a 10 degree line: speeds up with the slope (g sin less drag) and holds at 2.5 m/s', () => {
    const a = 9.81 * Math.sin((10 * Math.PI) / 180) - T.zip.drag;
    const r = run(10, 3);
    expect(r.trace[59]).toBeCloseTo(a, 2); // 1 s in
    expect(r.top).toBeCloseTo(T.zip.max, 9);
    expect(r.top).toBeLessThanOrEqual(2.5);
    expect(r.trace[179]).toBeCloseTo(2.5, 9);
  });

  it('on a 5 degree line slower, still on its way down; too flat to pull the loop it stays put; a steeper line is capped the same', () => {
    const a5 = 9.81 * Math.sin((5 * Math.PI) / 180) - T.zip.drag;
    expect(run(5, 1).trace[59]).toBeCloseTo(a5, 2);
    expect(run(5, 1).z.v).toBeGreaterThan(0.4);
    expect(run(1.5, 2).top).toBe(0);
    expect(run(30, 3).top).toBe(T.zip.max);
  });

  it('runs into the last 0.25 m of a short line: the end', () => {
    const z: ZipSlide = { s: T.zip.end, v: 0 };
    const zl = line(10);
    let at: number | null = null;
    for (let i = 0; i < 400 && at === null; i++) if (stepZip(z, zl, 1 / 60).end) at = i;
    expect(at).not.toBeNull();
    expect(z.s).toBeGreaterThanOrEqual(zipLength(zl) - T.zip.end - 1e-9);
    expect(z.s).toBeLessThan(zipLength(zl) - T.zip.end + 0.02);
  });

  it('the same at time scale 4 (one 1/15 s step against four 1/60 s steps)', () => {
    const zl = line(10);
    const a: ZipSlide = { s: T.zip.end, v: 0 };
    const b: ZipSlide = { s: T.zip.end, v: 0 };
    for (let i = 0; i < 20; i++) stepZip(a, zl, 1 / 15);
    for (let i = 0; i < 80; i++) stepZip(b, zl, 1 / 60);
    expect(a.v).toBeCloseTo(b.v, 9);
    expect(a.s).toBeCloseTo(b.s, 9);
  });

  it('the body swings back while the loop speeds up and hangs straight at a steady slide', () => {
    const st = { theta: 0, omega: 0 };
    for (let i = 0; i < 120; i++) stepSway(st, 0.29, 1.35, 1 / 60);
    expect(st.theta).toBeCloseTo(-Math.atan(1.35 / MOVE.swing.g), 2);
    for (let i = 0; i < 180; i++) stepSway(st, 0.29, 0, 1 / 60);
    expect(Math.abs(st.theta)).toBeLessThan(0.005);
  });
});
