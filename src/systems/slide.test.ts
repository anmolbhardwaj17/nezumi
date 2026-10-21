import { describe, expect, it } from 'vitest';
import { findSlide, projectSlide, slideAt, slideFeet, slideHalf, slideLength, type SlidePath } from './slide';
import { newSlide, slideAccel, stepSlide, slideVelocity } from '../actors/player/slide';
import { launchArc, launcherFlip, launchVelocity, launcherNoise, onPad, type Launcher } from './launcher';
import { MOVE } from '../actors/player/moveTuning';

const DEG = Math.PI / 180;
const DT = 1 / 60;
/** A 2 m slide at `deg` degrees from (0, top, 0) running north (+z). */
const slideOf = (deg: number, kind: 'gutter' | 'rail' = 'gutter', len = 2): SlidePath => ({
  id: kind,
  points: [
    [0, 1, 0],
    [0, 1 - Math.sin(deg * DEG) * len, Math.cos(deg * DEG) * len],
  ],
  width: kind === 'gutter' ? 0.16 : 0,
  surface: 'metal',
  kind,
});

/** Rides from the top at `v0` m/s until the end (or `maxT` s); returns the speed over time. */
function ride(p: SlidePath, v0: number, o: { sneak?: boolean; lean?: number; maxT?: number } = {}) {
  const st = newSlide({ path: p, s: 0, side: 0, dy: 0 }, slideFeet(p, 0), v0 * Math.cos(slideAt(p, 0).slope));
  const vs: Array<{ t: number; v: number; s: number; side: number }> = [];
  let end = false;
  for (let k = 1; k < (o.maxT ?? 10) * 60 && !end; k++) {
    end = stepSlide(st, { sneak: o.sneak ?? false, lean: o.lean ?? 0 }, DT).end;
    vs.push({ t: k * DT, v: st.v, s: st.s, side: st.side });
  }
  return { st, vs, end };
}

describe('slide geometry (P2-064)', () => {
  it('measures the slope, the downhill heading and the left of a 25 degree gutter', () => {
    const p = slideOf(25);
    expect(slideLength(p)).toBeCloseTo(2, 6);
    const at = slideAt(p, 1);
    expect(at.slope / DEG).toBeCloseTo(25, 6);
    expect(at.heading).toBeCloseTo(0, 6);
    expect(at.left[0]).toBeCloseTo(1, 6);
    expect(at.pos[1]).toBeCloseTo(1 - Math.sin(25 * DEG), 6);
    const pr = projectSlide(p, 0.03, at.pos[2]);
    expect(pr.inside).toBe(true);
    expect(pr.side).toBeCloseTo(0.03, 6);
    expect(pr.s).toBeCloseTo(1, 6);
    expect(slideHalf(p)).toBeCloseTo(0.05, 6);
    expect(slideHalf(slideOf(25, 'rail'))).toBe(0);
  });

  it('catches feet walking onto it downhill or landing on it, not walking up it or far under it', () => {
    const p = slideOf(25);
    const f = slideFeet(p, 0.02);
    expect(findSlide([p], f, { kind: 'walk', along: () => 1.1 })?.path.id).toBe('gutter');
    expect(findSlide([p], f, { kind: 'walk', along: () => -1.1 })).toBeNull();
    expect(findSlide([p], [f[0], f[1] + 0.03, f[2]], { kind: 'land', vyStep: -0.05 })).not.toBeNull();
    expect(findSlide([p], [f[0], f[1] + 0.2, f[2]], { kind: 'land', vyStep: -0.05 })).toBeNull();
    // The rail only within a few cm of its line.
    const r = slideOf(25, 'rail');
    expect(findSlide([r], [0.03, f[1], f[2]], { kind: 'walk', along: () => 1 })).not.toBeNull();
    expect(findSlide([r], [0.06, f[1], f[2]], { kind: 'walk', along: () => 1 })).toBeNull();
    // Not in the last 15 cm.
    const low = slideFeet(p, 1.9);
    expect(findSlide([p], low, { kind: 'walk', along: () => 1 })).toBeNull();
  });
});

describe('slide rules (P2-064, TECH.md "Traversal" Slide)', () => {
  it('reaches 2.5 m/s within 1.2 s on 25 degrees from a standstill (on a long slide) and never passes 3.2', () => {
    const { vs } = ride(slideOf(25, 'gutter', 8), 0);
    const t25 = vs.find((x) => x.v >= 2.5)?.t ?? Infinity;
    expect(t25).toBeLessThanOrEqual(1.2);
    expect(t25).toBeGreaterThan(0.6);
    expect(Math.max(...vs.map((x) => x.v))).toBeLessThanOrEqual(MOVE.slide.cap + 1e-9);
    // A steep 50 degree slide reaches the cap and holds it.
    const steep = ride(slideOf(50, 'gutter', 6), 0).vs;
    expect(steep[steep.length - 1]?.v).toBeCloseTo(MOVE.slide.cap, 6);
    // A shallow 10 degree one still rides (it never stalls).
    expect(ride(slideOf(10, 'gutter', 4), 0.3).end).toBe(true);
  });

  it('a walk onto the 2 m course gutter reaches the 3.2 cap before its low end; a sneak onto it too', () => {
    const w = ride(slideOf(25), 1.1).vs;
    const capAt = w.find((x) => x.v >= MOVE.slide.cap - 1e-9);
    expect(capAt?.s).toBeLessThan(1.7);
    expect(w[w.length - 1]?.v).toBeCloseTo(3.2, 6);
    expect(ride(slideOf(25), 0.45).vs.some((x) => x.v >= MOVE.slide.cap - 1e-9)).toBe(true);
  });

  it('sneak brakes a fast ride to 1.0 m/s and holds it there', () => {
    const p = slideOf(25, 'gutter', 4);
    const st = newSlide({ path: p, s: 0, side: 0, dy: 0 }, slideFeet(p, 0), 3.0);
    for (let k = 0; k < 60; k++) stepSlide(st, { sneak: true, lean: 0 }, DT);
    expect(st.v).toBeCloseTo(MOVE.slide.brake, 6);
    for (let k = 0; k < 30; k++) stepSlide(st, { sneak: true, lean: 0 }, DT);
    expect(st.v).toBeCloseTo(MOVE.slide.brake, 6);
  });

  it('leans 0.15 m/s across a gutter, inside its channel; never on a rail', () => {
    const g = ride(slideOf(25, 'gutter', 4), 1, { lean: 1, maxT: 0.2 }).vs;
    const a = g[2] as { side: number };
    const b = g[8] as { side: number };
    expect((b.side - a.side) / (6 * DT)).toBeCloseTo(MOVE.slide.lean, 6);
    expect(Math.max(...ride(slideOf(25, 'gutter', 4), 1, { lean: 1 }).vs.map((x) => x.side))).toBeCloseTo(0.05, 6);
    expect(Math.max(...ride(slideOf(25, 'rail', 4), 1, { lean: 1 }).vs.map((x) => Math.abs(x.side)))).toBe(0);
  });

  it('the ride velocity points down the slide; the pull is the slope less the speed drag', () => {
    const p = slideOf(25);
    const st = newSlide({ path: p, s: 0.5, side: 0, dy: 0 }, slideFeet(p, 0.5), 2 * Math.cos(25 * DEG));
    const v = slideVelocity(st);
    expect(Math.hypot(...v)).toBeCloseTo(2, 6);
    expect(v[1]).toBeLessThan(0);
    expect(slideAccel(25 * DEG, 0)).toBeCloseTo(MOVE.slide.g * Math.sin(25 * DEG), 9);
  });
});

describe('spring launchers (P2-064, TECH.md "Traversal" Spring launcher)', () => {
  const spoon: Launcher = { id: 'spoon', kind: 'spoon', pad: [0, 0.05, 0], half: [0.04, 0.06], dir: [0, 1], throw: 0.8, surface: 'metal' };

  it('the take off tops out 1.1 m over the pad on the 60 Hz step and comes back to its height at the throw with no stick', () => {
    const arc = launchArc(1.1, 0.8);
    // Play the player's integration: gravity first, then the move; rising under otherRise, falling under the fall gravity.
    let vy = arc.vy;
    let vh = arc.vh;
    let y = 0;
    let x = 0;
    let top = 0;
    for (let k = 0; k < 400; k++) {
      vy -= (vy > 0 ? MOVE.otherRise : MOVE.jump.fall) * DT;
      vh = Math.max(0, vh - MOVE.air.drag * DT);
      y += vy * DT;
      x += vh * DT;
      top = Math.max(top, y);
      if (vy < 0 && y <= 0) break;
    }
    expect(top).toBeCloseTo(1.1, 3);
    expect(x).toBeCloseTo(0.8, 3);
    const v = launchVelocity(spoon);
    expect(v[2]).toBeCloseTo(arc.vh, 9);
    expect(v[0]).toBeCloseTo(0, 9);
  });

  it('knows its pad, its noise (2.0 m times the surface: a metal spoon 2.8 m) and its flip', () => {
    expect(onPad(spoon, [0.03, 0.05, 0.05])).toBe(true);
    expect(onPad(spoon, [0.03, 0.05, 0.09])).toBe(false);
    expect(onPad(spoon, [0, 0.2, 0])).toBe(false);
    expect(launcherNoise(spoon)).toBeCloseTo(2.8, 9);
    expect(launcherFlip(-1)).toBe(0);
    expect(launcherFlip(0)).toBe(0);
    // Up past rest first (the flick), then back down through it, then still.
    expect(launcherFlip(0.05)).toBeGreaterThan(0.25);
    expect(launcherFlip(0.16)).toBeLessThan(0);
    expect(Math.abs(launcherFlip(0.95))).toBeLessThan(0.005);
    expect(launcherFlip(1.2)).toBe(0);
  });
});
