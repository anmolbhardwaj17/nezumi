import type { Vec3Tuple } from '../core/events';
import { MOVE } from '../actors/player/moveTuning';
import { SURFACE_INFO, MOVE_NOISE, type Surface } from './noise';

/**
 * Spring launchers (P2-064, TECH.md "Traversal", Spring launcher): spoons on the edge of a block, chopstick levers,
 * sponges, bent tin. A launcher is a pad (the top the rat lands on: its centre, half sizes across and along the throw,
 * world m), the throw's direction and horizontal distance, the surface it sounds on and its kind (what the runtime draws:
 * `world/launcherView.ts`). The region adds the pad's collider (and whatever the launcher rests on) as usual; the runtime
 * draws the launcher and flips it when it fires.
 *
 * Pure here: whether feet are on a pad, the throw's take off velocity (`launchArc`, exact on the 60 Hz sim step) and the
 * flip of the drawn part over time (`launcherFlip`).
 */
export type LauncherKind = 'spoon' | 'chopstick' | 'sponge';

export interface Launcher {
  id: string;
  kind: LauncherKind;
  /** The middle of the pad's top (world m). */
  pad: Vec3Tuple;
  /** Half sizes of the pad (m): across the throw and along it. */
  half: [number, number];
  /** Unit direction of the throw (world x, z). */
  dir: [number, number];
  /** Horizontal throw (m, 0.4 to 0.9): from the pad to where the arc is back at the pad's height with the stick let go. */
  throw: number;
  surface: Surface;
  /**
   * Drawing (spoon): the hinge the free end flips about (world m, the block's front top edge) and the yaw the spoon lies
   * along (its handle to its bowl, rad). Left out: the pad's middle and the throw's heading.
   */
  hinge?: Vec3Tuple;
  yaw?: number;
}

/** Feet on a pad: inside its half sizes (plus `margin` m) and within `up` m over or `down` m under its top. */
export const PAD_SENSE = { margin: 0.015, up: 0.03, down: 0.02 } as const;

export function onPad(l: Launcher, feet: Vec3Tuple): boolean {
  const dx = feet[0] - l.pad[0];
  const dz = feet[2] - l.pad[2];
  const along = dx * l.dir[0] + dz * l.dir[1];
  const across = dx * l.dir[1] - dz * l.dir[0];
  const dy = feet[1] - l.pad[1];
  return Math.abs(across) <= l.half[0] + PAD_SENSE.margin && Math.abs(along) <= l.half[1] + PAD_SENSE.margin && dy <= PAD_SENSE.up && dy >= -PAD_SENSE.down;
}

/** The pad the feet are on, or null (the first one listed wins). */
export const padUnder = (list: readonly Launcher[], feet: Vec3Tuple): Launcher | null => list.find((l) => onPad(l, feet)) ?? null;

/** The launcher's noise (m): `MOVE_NOISE.launcher` times its surface (a metal spoon 2.8 m). */
export const launcherNoise = (l: Launcher, noiseMul = 1): number => MOVE_NOISE.launcher * SURFACE_INFO[l.surface].loud * noiseMul;

export interface LaunchArc {
  /** Take off speeds (m/s): up, and along the throw. */
  vy: number;
  vh: number;
  /** Steps to the apex and back down to the pad's height, and the apex reached (m over the pad). */
  upSteps: number;
  steps: number;
  apex: number;
}

/**
 * The take off that tops out `apex` m over the pad and comes back to its height `dist` m along the throw with the stick
 * let go, on the player's own integration (each step the speed takes this step's gravity first, then the body moves:
 * `RatController.step`): rising under `rise`, falling under `fall`, the horizontal speed losing `drag` m/s2 (no stick in
 * the air: `stepVelocity`). Exact for the 60 Hz step, so the measured apex and throw are the asked ones.
 */
export function launchArc(apex: number, dist: number, o: { dt?: number; rise?: number; fall?: number; drag?: number } = {}): LaunchArc {
  const dt = o.dt ?? 1 / 60;
  const rise = o.rise ?? MOVE.otherRise;
  const fall = o.fall ?? MOVE.jump.fall;
  const drag = o.drag ?? MOVE.air.drag;
  // The highest point of a rise from `vy`: each step the gravity of the speed before it, then the move.
  const peak = (vy: number): number => {
    let v = vy;
    let h = 0;
    for (let n = 0; n < 2000 && v > 0; n++) {
      v -= rise * dt;
      if (v > 0) h += v * dt;
    }
    return h;
  };
  // Bisection on the take off speed for the apex.
  let lo = 0;
  let hi = 20;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (peak(mid) < apex) lo = mid;
    else hi = mid;
  }
  const vy = (lo + hi) / 2;
  // The whole flight back to the pad's height: the rise, then the fall from the apex.
  let v = vy;
  let y = 0;
  let steps = 0;
  let upSteps = 0;
  let top = 0;
  for (; steps < 2000; ) {
    v -= (v > 0 ? rise : fall) * dt;
    y += v * dt;
    steps++;
    if (y > top) {
      top = y;
      upSteps = steps;
    }
    if (v < 0 && y <= 0) break;
  }
  // Bisection on the horizontal take off speed for the distance (the drag takes off `drag * dt` every step, never below 0).
  const run = (vh0: number): number => {
    let h = vh0;
    let x = 0;
    for (let k = 0; k < steps; k++) {
      h = Math.max(0, h - drag * dt);
      x += h * dt;
    }
    return x;
  };
  let a = 0;
  let b = 10;
  for (let i = 0; i < 60; i++) {
    const mid = (a + b) / 2;
    if (run(mid) < dist) a = mid;
    else b = mid;
  }
  return { vy, vh: (a + b) / 2, upSteps, steps, apex: top };
}

const ARCS = new Map<string, LaunchArc>();

/** The take off velocity (world m/s) a launcher gives: `MOVE.launcher.apex` up and its throw along its direction. */
export function launchVelocity(l: Launcher): Vec3Tuple {
  const key = `${MOVE.launcher.apex}:${l.throw}`;
  let arc = ARCS.get(key);
  if (!arc) {
    arc = launchArc(MOVE.launcher.apex, l.throw);
    ARCS.set(key, arc);
  }
  return [l.dir[0] * arc.vh, arc.vy, l.dir[1] * arc.vh];
}

/**
 * The drawn flip of a launcher's free end after it fires (rad, + the free end up), `t` s after the shot: it snaps up past
 * its rest with the throw, swings back down through it and rings out (a damped spring, `FLIP`), still again by about
 * 0.9 s. Negative `t` (never fired): at rest.
 */
export const FLIP = { amp: 0.62, hz: 4.6, tau: 0.16, end: 1.0 } as const;

export function launcherFlip(t: number): number {
  if (!(t >= 0) || t >= FLIP.end) return 0;
  return FLIP.amp * Math.exp(-t / FLIP.tau) * Math.sin(2 * Math.PI * FLIP.hz * t);
}
