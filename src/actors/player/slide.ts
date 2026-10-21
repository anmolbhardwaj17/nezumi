import type { Vec3Tuple } from '../../core/events';
import { slideAt, slideFeet, slideHalf, slideLength, type SlideHit, type SlidePath } from '../../systems/slide';
import { MOVE } from './moveTuning';

/**
 * Riding a slide (P2-064, TECH.md "Traversal", Slide; `MOVE.slide`, the same in every preset). Pure rules: the speed along
 * the slide (the slope's pull less a drag that grows with the speed squared, capped; sneak brakes to a slow ride), the
 * lean across a gutter's channel, and where the feet are. The player's `slide` mode drives the body there (no gravity,
 * like the balance line), so the rat never falls off a rail.
 */
export interface SlideState {
  path: SlidePath;
  /** Arc length from the high end (m), the speed along the slide (m/s, + downhill) and the lean off its line (m, + left). */
  s: number;
  v: number;
  side: number;
  /** Seconds on the slide, and the feet's offset from the line at the catch (eased out over `MOVE.slide.catch`). */
  t: number;
  from: Vec3Tuple;
  /** Seconds since the last slide noise. */
  noiseT: number;
  /** The rat's scale (the lean room). */
  scale: number;
}

/** Onto the slide where it caught the feet, with the run along its downhill direction carried in (never uphill). */
export function newSlide(hit: SlideHit, feet: Vec3Tuple, along: number, scale = 1): SlideState {
  const at = slideFeet(hit.path, hit.s, hit.side);
  const slope = slideAt(hit.path, hit.s).slope;
  // A horizontal run along the slide is that much speed along its line (the slope does not take it away).
  const v = Math.max(0, Math.min(MOVE.slide.cap, along / Math.max(0.2, Math.cos(slope))));
  return { path: hit.path, s: hit.s, v, side: hit.side, t: 0, from: [feet[0] - at[0], feet[1] - at[1], feet[2] - at[2]], noiseT: 0, scale };
}

/** The pull along a slide at `slope` (rad) and speed `v` (m/s2): the slope's share of gravity less the speed drag. */
export const slideAccel = (slope: number, v: number): number => MOVE.slide.g * Math.sin(slope) - MOVE.slide.drag * v * Math.abs(v);

export interface SlideStepResult {
  /** The low end was reached this step (the rat runs out or drops off it). */
  end: boolean;
  /** Metres past the low end this step's move would have gone (carried into the run out). */
  over: number;
}

/**
 * One step down the slide. `sneak`: brake toward `MOVE.slide.brake` (from above at `brakeDecel`, never faster than it).
 * `lean`: the stick across the slide (-1 right .. 1 left): the feet lean over a gutter's channel at `MOVE.slide.lean` m/s
 * (a rail has no room).
 */
export function stepSlide(st: SlideState, input: { sneak: boolean; lean: number }, dt: number): SlideStepResult {
  const S = MOVE.slide;
  const at = slideAt(st.path, st.s);
  const a = slideAccel(at.slope, st.v);
  if (input.sneak) {
    if (st.v > S.brake) st.v = Math.max(S.brake, st.v - S.brakeDecel * dt);
    else st.v = Math.min(S.brake, st.v + Math.max(0, a) * dt);
  } else st.v += a * dt;
  st.v = Math.max(0, Math.min(S.cap, st.v));
  const half = slideHalf(st.path, st.scale);
  st.side = half > 0 ? Math.max(-half, Math.min(half, st.side + Math.max(-1, Math.min(1, input.lean)) * S.lean * dt)) : 0;
  st.t += dt;
  const len = slideLength(st.path);
  const next = st.s + st.v * dt;
  st.s = Math.min(len, next);
  return { end: next >= len - 1e-9, over: Math.max(0, next - len) };
}

/** Where the feet are driven this step: on the line (and the lean), the catch offset eased out. */
export function slideTarget(st: SlideState): Vec3Tuple {
  const p = slideFeet(st.path, st.s, st.side);
  const k = Math.max(0, 1 - st.t / MOVE.slide.catch);
  const e = k * k * (3 - 2 * k);
  return [p[0] + st.from[0] * e, p[1] + st.from[1] * e, p[2] + st.from[2] * e];
}

/** The ride's velocity (world m/s) at its current point: the speed along the slide's downhill tangent. */
export function slideVelocity(st: SlideState): Vec3Tuple {
  const t = slideAt(st.path, st.s).tangent;
  return [t[0] * st.v, t[1] * st.v, t[2] * st.v];
}
