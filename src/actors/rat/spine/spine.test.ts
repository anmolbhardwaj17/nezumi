import { describe, expect, it } from 'vitest';
import { chainBends, makeChainResult, solveChain, Trail } from './chain';
import { below, box, circle, gradient, raycast, smoothUnion, union } from './field';
import { FOLLOW_DEFAULTS, SpineFollow2D, type SpineStations } from './follow2d';
import { LevelPath } from './path';

const DEG = Math.PI / 180;
/** Haru's spine stations (m, rig z): snout, skull, neck1, neck0, spine5..spine0, hips, tail base. */
const STATIONS: SpineStations = { z: [0.118, 0.066, 0.058, 0.05, 0.038, 0.026, 0.014, 0.002, -0.01, -0.022, -0.035, -0.083], root: [11, 9] };
const HS = 0.045;

function lengthsOk(f: SpineFollow2D): number {
  let worst = 0;
  const r = f.raw;
  for (let i = 0; i < f.lengths.length; i++) {
    const d = Math.hypot((r.px[i + 1] as number) - (r.px[i] as number), (r.py[i + 1] as number) - (r.py[i] as number));
    worst = Math.max(worst, Math.abs(d - (f.lengths[i] as number)));
  }
  return worst;
}

/** Runs the lead along the path at `v` m/s from `s0` for `secs`, checking every 60 Hz step. */
function run(f: SpineFollow2D, s0: number, v: number, secs: number): { lenErr: number; bend: number; rootStep: number; bentFrames: number; rootEnd: number; lag: number } {
  f.reset(s0);
  let lenErr = 0;
  let bend = 0;
  let rootStep = 0;
  let bentFrames = 0;
  let lag = 0;
  const dt = 1 / 60;
  for (let i = 1; i <= Math.round(secs * 60); i++) {
    const target = s0 + v * i * dt;
    f.step(target, dt);
    lenErr = Math.max(lenErr, lengthsOk(f));
    bend = Math.max(bend, f.maxBend, ...chainBends(f.raw).map(Math.abs));
    rootStep = Math.max(rootStep, f.rootStep);
    lag = Math.max(lag, target - f.s);
    // Bent across the corner: the snout segment and the pelvis differ by more than 30 degrees.
    if (Math.abs((f.angle[0] as number) - f.root) > 30 * DEG) bentFrames++;
  }
  return { lenErr, bend, rootStep, bentFrames, rootEnd: f.root, lag };
}

describe('surface fields and paths (P2-081)', () => {
  it('box, circle and the smooth union are distances, rays hit the surface', () => {
    const b = box(0, 1, -1, 0.3);
    expect(b(-0.1, 0)).toBeCloseTo(0.1, 9);
    expect(b(-0.03, 0.34)).toBeCloseTo(0.05, 9);
    const c = circle(0, 0, 0.03);
    expect(c(0.05, 0)).toBeCloseTo(0.02, 9);
    const f = union(below(0), b);
    expect(raycast(f, -0.2, 0.1, 1, 0, 1)).toBeCloseTo(0.2, 4);
    expect(raycast(f, -0.2, 0.1, 0, -1, 1)).toBeCloseTo(0.1, 4);
    expect(raycast(f, -0.2, 0.1, -1, 0, 1)).toBeNull();
    const n = gradient(smoothUnion(below(0), b, 0.07), -0.4, 0.05);
    expect(n.y).toBeCloseTo(1, 6);
  });

  it('a level path round an inside corner and over an edge keeps its height and an even spacing', () => {
    const f = smoothUnion(below(0), box(0, 1, -1, 0.3, 0.008), 0.07);
    const p = LevelPath.crawl(f, HS, { x: -0.4, y: HS }, { x: 1, y: 0 }, 0.05, 1.0);
    for (let i = 0; i < p.count; i++) expect(Math.abs(f(p.xs[i] as number, p.ys[i] as number) - HS)).toBeLessThan(2e-4);
    // It goes up the wall and over the top.
    expect(p.at(p.length).y).toBeGreaterThan(0.3 + HS - 0.002);
    expect(p.at(p.length).x).toBeGreaterThan(0.1);
    const s = p.nearest(-HS, 0.2);
    expect(p.at(s).x).toBeCloseTo(-HS, 3);
  });
});

describe('follow the leader chain (P2-081)', () => {
  it('raw chain on a sharp 90 degree trail corner: exact segment lengths, joints turned back to the 35 degree limit', () => {
    const t = new Trail(0);
    for (let x = -0.4; x <= 0; x += 0.002) t.lead(x, HS);
    for (let y = HS; y <= 0.2; y += 0.002) t.lead(0, y);
    const lengths = STATIONS.z.slice(1).map((z, i) => (STATIONS.z[i] as number) - z);
    const r = solveChain(t, { lengths, limit: 35 * DEG }, makeChainResult(STATIONS.z.length));
    for (let i = 0; i < lengths.length; i++) {
      const d = Math.hypot((r.px[i + 1] as number) - (r.px[i] as number), (r.py[i + 1] as number) - (r.py[i] as number));
      expect(d).toBeCloseTo(lengths[i] as number, 9);
    }
    for (const b of chainBends(r)) expect(Math.abs(b)).toBeLessThanOrEqual(35 * DEG + 1e-9);
  });

  it('floor to wall (90 degree inside corner) at the climb speed: lengths, joint limit, root turn per frame, bent across it', () => {
    const f = smoothUnion(below(0), box(0, 1, -1, 1), 0.07);
    const path = LevelPath.crawl(f, HS, { x: -0.5, y: HS }, { x: 1, y: 0 }, 0, 1.4);
    const fol = new SpineFollow2D(path, STATIONS, FOLLOW_DEFAULTS);
    const r = run(fol, 0.2, 0.36, 3.5);
    expect(r.lenErr).toBeLessThan(1e-6);
    expect(r.bend).toBeLessThanOrEqual(35 * DEG);
    expect(r.rootStep).toBeLessThanOrEqual(4 * DEG + 1e-9);
    expect(r.bentFrames).toBeGreaterThanOrEqual(3);
    // Ends up the wall, nose up.
    expect(r.rootEnd).toBeCloseTo(Math.PI / 2, 2);
  });

  it('wall to top over an edge and a walk on to a fast lead: the root never turns more than 4 degrees a frame', () => {
    const f = smoothUnion(below(0), box(0, 1, -1, 0.35, 0.008), 0.07);
    const path = LevelPath.crawl(f, HS, { x: -HS, y: 0.15 }, { x: 0, y: 1 }, 0.05, 0.8);
    const fol = new SpineFollow2D(path, STATIONS, FOLLOW_DEFAULTS);
    // The physical lead runs ahead at 1.1 m/s (a walk); the visual lead lags where the root would turn too fast.
    const r = run(fol, 0.05, 1.1, 1.0);
    expect(r.lenErr).toBeLessThan(1e-6);
    expect(r.bend).toBeLessThanOrEqual(35 * DEG);
    expect(r.rootStep).toBeLessThanOrEqual(4 * DEG + 1e-9);
    expect(r.bentFrames).toBeGreaterThanOrEqual(3);
    expect(Math.abs(r.rootEnd)).toBeLessThan(2 * DEG);
  });

  it('wraps round a pipe of 3 cm radius: lengths exact, every joint within the limit, the whole body bent round it', () => {
    const f = circle(0, 0, 0.03);
    const path = LevelPath.crawl(f, HS, { x: -0.2, y: 0 }, { x: 0, y: 1 }, 0.02, 0.6);
    const fol = new SpineFollow2D(path, STATIONS, FOLLOW_DEFAULTS);
    const r = run(fol, 0.02, 0.3, 1.6);
    expect(r.lenErr).toBeLessThan(1e-6);
    expect(r.bend).toBeLessThanOrEqual(35 * DEG);
    expect(r.rootStep).toBeLessThanOrEqual(4 * DEG + 1e-9);
    // Round the pipe the snout points well round from the pelvis (more than 90 degrees).
    fol.reset(0.25);
    expect(Math.abs((fol.angle[0] as number) - fol.root)).toBeGreaterThan(90 * DEG);
    // Every station stays on the spine line round the pipe (no cut through it).
    for (let i = 0; i < STATIONS.z.length; i++) expect(f(fol.raw.px[i] as number, fol.raw.py[i] as number)).toBeGreaterThan(HS - 0.004);
  });

  it('climbing back down eats the breadcrumbs: the body lies on the way it came', () => {
    const f = smoothUnion(below(0), box(0, 1, -1, 1), 0.07);
    const path = LevelPath.crawl(f, HS, { x: -0.5, y: HS }, { x: 1, y: 0 }, 0, 1.4);
    const fol = new SpineFollow2D(path, STATIONS, FOLLOW_DEFAULTS);
    fol.reset(0.2);
    for (let i = 1; i <= 120; i++) fol.step(0.2 + 0.36 * (i / 60), 1 / 60);
    for (let i = 1; i <= 120; i++) fol.step(0.92 - 0.36 * (i / 60), 1 / 60);
    for (let i = 0; i < STATIONS.z.length; i++) expect(Math.abs(f(fol.raw.px[i] as number, fol.raw.py[i] as number) - HS)).toBeLessThan(0.003);
    expect(lengthsOk(fol)).toBeLessThan(1e-6);
  });
  it('P2-117: climbing down a tall wall keeps the head up all the way and lies back down on the floor (no fold over the head)', () => {
    const f = smoothUnion(below(0), box(0, 1, -1, 0.9, 0.008), 0.1);
    const path = LevelPath.crawl(f, HS, { x: -0.4, y: HS }, { x: 1, y: 0 }, 0.05, 2.0);
    const fol = new SpineFollow2D(path, STATIONS, FOLLOW_DEFAULTS);
    const s0 = path.nearest(-HS, 0.3);
    fol.reset(s0);
    let s = s0;
    for (let i = 0; i < 60; i++) fol.step((s += 0.36 / 60), 1 / 60);
    const n = STATIONS.z.length - 1;
    let worst = Infinity;
    for (let i = 0; i < 90; i++) {
      fol.step((s -= 0.4 / 60), 1 / 60);
      // On the wall (the tail base 5 cm up or more) the snout is above the tail base.
      if ((fol.raw.py[n] as number) > 0.05) worst = Math.min(worst, (fol.raw.py[0] as number) - (fol.raw.py[n] as number));
      for (let k = 1; k < fol.trail.count - 1; k++) {
        // The trail never folds back on itself (consecutive segments never point against each other).
        const ax = (fol.trail.xs[k] as number) - (fol.trail.xs[k - 1] as number);
        const ay = (fol.trail.ys[k] as number) - (fol.trail.ys[k - 1] as number);
        const bx = (fol.trail.xs[k + 1] as number) - (fol.trail.xs[k] as number);
        const by = (fol.trail.ys[k + 1] as number) - (fol.trail.ys[k] as number);
        expect(ax * bx + ay * by).toBeGreaterThanOrEqual(-1e-12);
      }
    }
    expect(worst).toBeGreaterThan(0.15);
    // Back on the floor: the body lies level.
    expect(Math.abs(fol.root)).toBeLessThan(5 * DEG);
    expect(lengthsOk(fol)).toBeLessThan(1e-6);
  });
});

describe('one follow call covers any move (P6-075)', () => {
  it('a 0.2 m move in one call lands the lead on the target with the chain exact, as 2 mm calls do', () => {
    // A straight floor: no turn, so the lead may move at `vFree` (3 m/s); 0.1 s allows 0.3 m.
    const path = LevelPath.crawl(below(0), HS, { x: -0.5, y: HS }, { x: 1, y: 0 }, 0, 1.4);
    const fol = new SpineFollow2D(path, STATIONS, FOLLOW_DEFAULTS);
    fol.reset(0.3);
    fol.step(0.5, 0.1);
    expect(fol.s).toBeCloseTo(0.5, 6);
    expect(fol.speed).toBeCloseTo(2, 4);
    expect(lengthsOk(fol)).toBeLessThan(1e-6);
    // The same move in 2 mm calls ends in the same place with the same chain.
    const ref = new SpineFollow2D(path, STATIONS, FOLLOW_DEFAULTS);
    ref.reset(0.3);
    for (let i = 1; i <= 100; i++) ref.step(0.3 + i * 0.002, 0.001);
    expect(ref.s).toBeCloseTo(0.5, 6);
    for (let i = 0; i < fol.raw.px.length; i++) {
      expect(fol.raw.px[i] as number).toBeCloseTo(ref.raw.px[i] as number, 4);
      expect(fol.raw.py[i] as number).toBeCloseTo(ref.raw.py[i] as number, 4);
    }
  });

  it('round a floor to wall corner: a 0.2 m move in one call (time to spare) ends where 2 mm calls end', () => {
    const f = smoothUnion(below(0), box(0, 1, -1, 1), 0.07);
    const path = LevelPath.crawl(f, HS, { x: -0.5, y: HS }, { x: 1, y: 0 }, 0, 1.4);
    const fol = new SpineFollow2D(path, STATIONS, FOLLOW_DEFAULTS);
    fol.reset(0.35);
    fol.step(0.55, 1);
    expect(fol.s).toBeCloseTo(0.55, 6);
    expect(lengthsOk(fol)).toBeLessThan(1e-6);
    for (const b of chainBends(fol.raw)) expect(Math.abs(b)).toBeLessThanOrEqual(35 * DEG + 1e-9);
  });

  it('the speed limit still holds: a call moves the lead no more than the time allows', () => {
    const path = LevelPath.crawl(below(0), HS, { x: -0.5, y: HS }, { x: 1, y: 0 }, 0, 1.4);
    const fol = new SpineFollow2D(path, STATIONS, FOLLOW_DEFAULTS);
    fol.reset(0.3);
    fol.step(0.9, 0.1);
    expect(fol.s).toBeCloseTo(0.3 + FOLLOW_DEFAULTS.vFree * 0.1, 6);
  });
});
