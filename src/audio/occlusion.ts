/**
 * Sound occlusion behind walls (P2B-014). Only what the player hears changes: guards hear through `systems/noise.ts`.
 *
 * For each positional loop (region ambience points, `sfx:play` loops with a position) and each positioned one-shot, a fan
 * of 3 rays goes from the listener (the camera) to the source through the physics world (`OcclusionRay`: the solid
 * thickness of walls, shutters, counters, fridges and doors on the line; props under 0.3 m and the rat are not in it).
 * The fan (the centre ray and one either side, weights 0.5, 0.25, 0.25) lets part of the sound through a partial gap: a
 * doorway edge, a drain, a gap under a shutter. The blocked thickness sets a low-pass cutoff (20 kHz open, 700 Hz fully
 * blocked) and a gain drop (0 to -9 dB); loops glide to a new value over 0.15 s (90 percent).
 *
 * Budget: at most 8 rays a frame. Loops are re-tested every 0.25 s (Low 0.5 s), round robin, with at most 5 rays a frame
 * (one fan); one-shots are tested when they start from the rest of the frame's budget (a fan, a single ray when only 1 or
 * 2 are left, or the newest nearby result when none is). Sources within 0.6 m of the rat (its own steps) are open.
 *
 * The curves, the fan and the smoothing are pure (vitest); `OcclusionTracker` runs the schedule over an injected ray.
 */
import type { Vec3Tuple } from '../core/events';

/** Cutoff with a clear line and when fully blocked (Hz), and the gain drop when fully blocked (dB). */
export const OPEN_HZ = 20000;
export const BLOCKED_HZ = 700;
export const BLOCKED_DB = -9;
/** Solid thickness (m) that blocks fully (a 15 cm wall; kitchen walls are 20 cm, the arcade's shutters and walls 33). */
export const FULL_THICKNESS = 0.15;
/** Seconds a loop takes to reach 90 percent of a new value. */
export const SMOOTH_90 = 0.15;
const TAU = SMOOTH_90 / Math.log(10);
/** Fan weights: centre, then each side. */
export const FAN_WEIGHTS = [0.5, 0.25, 0.25] as const;
export const MAX_RAYS_PER_FRAME = 8;
/** Rays a frame the loop re-tests may take (one fan); the rest is kept for one-shots that start in the frame. */
export const LOOP_RAYS_PER_FRAME = 5;
export const RETEST_SEC = 0.25;
export const RETEST_SEC_LOW = 0.5;
/** A source this close to the rat's feet is the rat's own (its steps, its squeak): heard open. */
export const NEAR_RAT = 0.6;

/** Occlusion 0 (open) to 1 (fully blocked) from the blocked thickness (m) on one ray. */
export function occlusionFromThickness(m: number): number {
  if (!(m > 0)) return 0;
  return Math.min(1, m / FULL_THICKNESS);
}

/** Low-pass cutoff (Hz) of an occlusion: log scale from 20 kHz (open) to 700 Hz (blocked). */
export function cutoffFor(occlusion: number): number {
  const o = Math.max(0, Math.min(1, occlusion));
  return OPEN_HZ * Math.pow(BLOCKED_HZ / OPEN_HZ, o);
}

/** Gain drop (dB) of an occlusion: 0 open to -9 blocked. */
export function gainDbFor(occlusion: number): number {
  return BLOCKED_DB * Math.max(0, Math.min(1, occlusion));
}

export const dbToGain = (db: number): number => Math.pow(10, db / 20);

/** The fan's occlusion: the weighted mean of the centre and side rays (a single ray is itself). */
export function fanAverage(values: readonly number[]): number {
  if (values.length === 0) return 0;
  if (values.length === 1) return values[0] as number;
  let s = 0;
  let w = 0;
  values.forEach((v, i) => {
    const k = FAN_WEIGHTS[Math.min(i, FAN_WEIGHTS.length - 1)] as number;
    s += v * k;
    w += k;
  });
  return s / w;
}

/** One smoothing step toward `target` over `dt` seconds: 90 percent of the way in 0.15 s (exponential). */
export function smoothToward(cur: number, target: number, dt: number): number {
  if (!(dt > 0)) return cur;
  return target + (cur - target) * Math.exp(-dt / TAU);
}

/**
 * The three ray ends of a fan from `from` to `to`: the source itself and one either side of it (horizontal, square to
 * the line), spread with the distance (8 cm plus 4 percent of it, at most 30 cm).
 */
export function fanTargets(from: Vec3Tuple, to: Vec3Tuple): Vec3Tuple[] {
  const dx = to[0] - from[0];
  const dz = to[2] - from[2];
  const d = Math.hypot(dx, to[1] - from[1], dz);
  const h = Math.hypot(dx, dz);
  const spread = Math.min(0.3, 0.08 + 0.04 * d);
  // Square to the line in the horizontal plane (a source straight overhead fans along x).
  const sx = h > 1e-4 ? -dz / h : 1;
  const sz = h > 1e-4 ? dx / h : 0;
  return [to, [to[0] + sx * spread, to[1], to[2] + sz * spread], [to[0] - sx * spread, to[1], to[2] - sz * spread]];
}

export interface OcclusionValue {
  /** 0 open to 1 blocked (loops: smoothed). */
  occlusion: number;
  /** Low-pass cutoff (Hz) and gain factor of that occlusion. */
  cutoff: number;
  gain: number;
}

export const OPEN: OcclusionValue = { occlusion: 0, cutoff: OPEN_HZ, gain: 1 };

export function valueOf(occlusion: number): OcclusionValue {
  return { occlusion, cutoff: cutoffFor(occlusion), gain: dbToGain(gainDbFor(occlusion)) };
}

/**
 * Length (m) of the segment `from` to `to` inside an axis aligned box (slab test): a region's sound only boxes. 0 when it
 * misses, or when either end is inside the box (a source in its own mass is not behind it).
 */
export function segmentBoxChord(from: Vec3Tuple, to: Vec3Tuple, min: readonly number[], max: readonly number[]): number {
  const inside = (p: Vec3Tuple): boolean => p[0] >= (min[0] as number) && p[0] <= (max[0] as number) && p[1] >= (min[1] as number) && p[1] <= (max[1] as number) && p[2] >= (min[2] as number) && p[2] <= (max[2] as number);
  if (inside(from) || inside(to)) return 0;
  let t0 = 0;
  let t1 = 1;
  for (let k = 0; k < 3; k++) {
    const f = from[k] as number;
    const d = (to[k] as number) - f;
    const lo = min[k] as number;
    const hi = max[k] as number;
    if (Math.abs(d) < 1e-12) {
      if (f < lo || f > hi) return 0;
      continue;
    }
    let a = (lo - f) / d;
    let b = (hi - f) / d;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, b);
    if (t0 >= t1) return 0;
  }
  return (t1 - t0) * Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
}

/** The blocked thickness (m) between two points, or null when there is no world to ask (no region). */
export type OcclusionRay = (from: Vec3Tuple, to: Vec3Tuple) => number | null;

export interface OcclusionDeps {
  /** Wall seconds (the schedule and the smoothing keep their pace under any time scale). */
  now: () => number;
  /** The Low preset (re-test loops every 0.5 s). */
  low: () => boolean;
  /** Seconds of CPU clock for the cost probe (performance.now / 1000 in the browser). */
  clock?: () => number;
}

interface Tracked {
  key: string;
  pos: Vec3Tuple;
  target: number;
  value: number;
  /** Wall time of the last test (-Infinity: never). */
  tested: number;
  /** Wall time it was last asked for (a source nobody asks for over 1 s is dropped). */
  seen: number;
}

export interface OcclusionStats {
  /** Rays cast in the last finished frame, the most in any frame since the reset, and in total. */
  raysLastFrame: number;
  maxRaysFrame: number;
  rays: number;
  frames: number;
  /** One-shots tested, and those that found no budget left (a single ray or the nearby cached result). */
  oneShots: number;
  oneShotsShort: number;
  /** CPU ms a frame the occlusion took (rays and bookkeeping): mean, p95 and max over the frames since the reset. */
  msMean: number;
  msP95: number;
  msMax: number;
  /** Loops tracked now and the re-test interval in force. */
  tracked: number;
  interval: number;
  /** The world answers (a region is loaded). */
  world: boolean;
}

/** Cached recent one-shot results, for a one-shot that finds the frame's budget spent. */
interface Recent {
  pos: Vec3Tuple;
  occ: number;
  t: number;
}

/**
 * The schedule. `frame()` once per rendered frame (resets the budget, re-tests the loops that are due, smooths);
 * `track(key, pos)` from the mixer each step for every positional loop; `oneShot(pos)` when a positioned one-shot starts.
 */
export class OcclusionTracker {
  private ray: OcclusionRay | null = null;
  private readonly listener: Vec3Tuple = [0, 0, 0];
  private rat: Vec3Tuple | null = null;
  private readonly tracked = new Map<string, Tracked>();
  private order: string[] = [];
  private cursor = 0;
  private frameNo = 0;
  private budget = MAX_RAYS_PER_FRAME;
  private raysFrame = 0;
  private last: number | null = null;
  private frameMs = 0;
  private readonly recent: Recent[] = [];
  private readonly costs: number[] = [];
  private readonly s = { raysLastFrame: 0, maxRaysFrame: 0, rays: 0, frames: 0, oneShots: 0, oneShotsShort: 0 };

  constructor(private readonly deps: OcclusionDeps) {}

  setRay(ray: OcclusionRay | null): void {
    this.ray = ray;
  }

  /** The camera (rays start here) and the rat's feet (its own sounds are open). */
  setListener(camera: Vec3Tuple, rat?: Vec3Tuple | null): void {
    this.listener[0] = camera[0];
    this.listener[1] = camera[1];
    this.listener[2] = camera[2];
    if (rat !== undefined) this.rat = rat ? [rat[0], rat[1], rat[2]] : null;
  }

  private clock(): number {
    return this.deps.clock ? this.deps.clock() : 0;
  }

  private nearRat(pos: Vec3Tuple): boolean {
    const r = this.rat;
    return !!r && Math.hypot(pos[0] - r[0], pos[1] - r[1], pos[2] - r[2]) < NEAR_RAT;
  }

  /** One fan (or a single ray) from the listener to `pos`; null when there is no world. Spends the budget. */
  private test(pos: Vec3Tuple, rays: 1 | 3): number | null {
    const ray = this.ray;
    if (!ray) return null;
    const from: Vec3Tuple = [this.listener[0], this.listener[1], this.listener[2]];
    const ends = rays === 3 ? fanTargets(from, pos) : [pos];
    const occ: number[] = [];
    for (const to of ends) {
      const m = ray(from, to);
      this.budget--;
      this.raysFrame++;
      this.s.rays++;
      if (m === null) return null;
      occ.push(occlusionFromThickness(m));
    }
    return fanAverage(occ);
  }

  /**
   * A positional loop: registers it (first test as soon as the budget allows) and returns its smoothed value. Call it
   * every step the loop plays; a loop not asked for over 1 s is dropped (`release` drops it at once).
   */
  track(key: string, pos: Vec3Tuple): OcclusionValue {
    let t = this.tracked.get(key);
    if (!t) {
      t = { key, pos: [pos[0], pos[1], pos[2]], target: 0, value: 0, tested: -Infinity, seen: this.deps.now() };
      this.tracked.set(key, t);
      this.order.push(key);
    } else {
      t.pos[0] = pos[0];
      t.pos[1] = pos[1];
      t.pos[2] = pos[2];
      t.seen = this.deps.now();
    }
    if (this.nearRat(t.pos)) {
      t.target = 0;
      t.value = 0;
    }
    return valueOf(t.value);
  }

  /** The value of a tracked loop without touching it (the probe). */
  peek(key: string): OcclusionValue | null {
    const t = this.tracked.get(key);
    return t ? valueOf(t.value) : null;
  }

  release(key: string): void {
    if (this.tracked.delete(key)) this.order = this.order.filter((k) => k !== key);
  }

  /** A one-shot at `pos` starting now: tested at once from what is left of the frame's budget (no smoothing). */
  oneShot(pos: Vec3Tuple): OcclusionValue {
    if (!this.ray || this.nearRat(pos)) return OPEN;
    const c0 = this.clock();
    this.s.oneShots++;
    let occ: number | null = null;
    if (this.budget >= 3) occ = this.test(pos, 3);
    else if (this.budget >= 1) {
      this.s.oneShotsShort++;
      occ = this.test(pos, 1);
    } else {
      this.s.oneShotsShort++;
      const now = this.deps.now();
      let best: Recent | null = null;
      let bd = 1;
      for (const r of this.recent) {
        if (now - r.t > 0.5) continue;
        const d = Math.hypot(r.pos[0] - pos[0], r.pos[1] - pos[1], r.pos[2] - pos[2]);
        if (d < bd) {
          bd = d;
          best = r;
        }
      }
      occ = best ? best.occ : 0;
    }
    if (occ === null) occ = 0;
    this.remember(pos, occ);
    this.frameMs += (this.clock() - c0) * 1000;
    return valueOf(occ);
  }

  private remember(pos: Vec3Tuple, occ: number): void {
    this.recent.push({ pos: [pos[0], pos[1], pos[2]], occ, t: this.deps.now() });
    if (this.recent.length > 16) this.recent.shift();
  }

  /** Once per rendered frame: closes the last frame's count, re-tests due loops round robin, smooths every loop. */
  frame(): void {
    const c0 = this.clock();
    // Close the frame that ended (its one-shots ran during its steps).
    if (this.frameNo > 0) {
      this.s.raysLastFrame = this.raysFrame;
      this.s.maxRaysFrame = Math.max(this.s.maxRaysFrame, this.raysFrame);
      this.s.frames++;
      this.costs.push(this.frameMs);
      if (this.costs.length > 600) this.costs.shift();
    }
    this.frameNo++;
    this.raysFrame = 0;
    this.budget = MAX_RAYS_PER_FRAME;
    this.frameMs = 0;
    const now = this.deps.now();
    const dt = this.last === null ? 0 : Math.max(0, Math.min(0.25, now - this.last));
    this.last = now;
    // Loops nobody asked for over the last second are gone (their source stopped; a paused game keeps them).
    for (const [key, t] of this.tracked) if (now - t.seen > 1) this.release(key);
    const interval = this.deps.low() ? RETEST_SEC_LOW : RETEST_SEC;
    // Round robin from the cursor: at most one fan for the loops this frame (never tested first).
    let loopBudget = LOOP_RAYS_PER_FRAME;
    const n = this.order.length;
    if (this.ray && n > 0) {
      let pick: Tracked | null = null;
      for (let k = 0; k < n; k++) {
        const t = this.tracked.get(this.order[(this.cursor + k) % n] as string);
        if (!t || this.nearRat(t.pos)) continue;
        if (t.tested === -Infinity) {
          pick = t;
          this.cursor = (this.cursor + k + 1) % n;
          break;
        }
        if (!pick && now - t.tested >= interval) {
          pick = t;
          this.cursor = (this.cursor + k + 1) % n;
        }
      }
      if (pick && loopBudget >= 3) {
        const occ = this.test(pick.pos, 3);
        loopBudget -= 3;
        if (occ !== null) {
          // The first answer is taken at once (a loop starting behind a wall starts muffled).
          if (pick.tested === -Infinity) pick.value = occ;
          pick.target = occ;
          pick.tested = now;
        }
      }
    }
    for (const t of this.tracked.values()) t.value = smoothToward(t.value, t.target, dt);
    this.frameMs += (this.clock() - c0) * 1000;
  }

  stats(): OcclusionStats {
    const sorted = [...this.costs].sort((a, b) => a - b);
    const mean = sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : 0;
    const p95 = sorted.length ? (sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] as number) : 0;
    const r3 = (v: number): number => Math.round(v * 1000) / 1000;
    return {
      ...this.s,
      msMean: r3(mean),
      msP95: r3(p95),
      msMax: r3(sorted.length ? (sorted[sorted.length - 1] as number) : 0),
      tracked: this.tracked.size,
      interval: this.deps.low() ? RETEST_SEC_LOW : RETEST_SEC,
      world: this.ray !== null,
    };
  }

  resetStats(): void {
    this.costs.length = 0;
    this.s.maxRaysFrame = 0;
    this.s.rays = 0;
    this.s.frames = 0;
    this.s.oneShots = 0;
    this.s.oneShotsShort = 0;
  }
}
