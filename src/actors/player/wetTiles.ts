import type { MovePreset } from './movePresets';
import { wrapDelta, type V2 } from './motion';

/**
 * Wet tiles (P4-004, GAME.md "Chapter 3 systems": Wet tiles). A floor collider with `wet: true` is a surface modifier (the
 * sento's bath tiles, a mopped floor): it keeps its own surface and adds these rules. Pure, no physics: the player reads
 * the floor under its feet each grounded step (`PhysicsWorld.groundBelow`) and applies them (`player.ts`); vitest covers
 * them headless (`wetTiles.test.ts`) and with the real controller on the move_course wet lane (`player.wet.test.ts`).
 *
 * - Grip x0.35: whatever velocity is left off the facing (a body swung round) dies at 0.35 of the dry grip, and the stop
 *   brake works at `brake` of the dry one: a walk stops over 0.3 to 0.5 m, a gallop over 0.9 to 1.3 m (as built, decisions.md
 *   P4-004: the brake factor is 0.27, so the Weighty walk stop of 0.094 m dry lands at 0.35 m).
 * - A gallop stop (the stick let go) or a turn of more than 90 degrees off the heading at 1.6 m/s or more slips: 0.5 s of
 *   slide with the legs out (clip `slip_wet`, a stun), a splash noise of 1.2 m.
 * - A landing from more than 0.3 m slides 0.3 m on along the run.
 * - Sneak is always safe: no slip, the sneak brake at `sneakBrake` of the dry one (stops within 0.08 m).
 * - Steps sound like water: the wet tile foley, step noise x1.1 of the surface.
 */
export const WET = {
  /** Side grip (velocity off the facing, the skid-turn's slide) on a wet floor, of the dry one. */
  grip: 0.35,
  /** Stop brake (the walk and gallop stop, the pivot's plant, Snappy's skid) of the dry one. */
  brake: 0.27,
  /** Sneak brake of the dry one: a sneak still stops within 0.08 m. */
  sneakBrake: 0.35,
  /** A slip needs at least this horizontal speed (m/s). */
  slipSpeed: 1.6,
  /** A turn this far (deg) off the heading at speed slips. */
  slipTurn: 90,
  /** The slip's stun and slide (s). */
  slipTime: 0.5,
  /**
   * The slide's slowing (m/s2) while the legs are out: from a 2.6 m/s gallop the slip covers about 0.85 m in its 0.5 s and the
   * wet stop brake takes the rest (a gallop stop of about 1.1 m).
   */
  slipDecel: 3.6,
  /** The hind end swings out (rad/s, the side alternates per slip). */
  slipSpin: 0.9,
  /** Splash noise of a slip (m), not scaled by the floor (water on tile). */
  splash: 1.2,
  /** A landing from more than this fall (m) slides on... */
  landFrom: 0.3,
  /** ...this far (m) along the run, from a touch down speed of at least `landMinSpeed` m/s. */
  landSlide: 0.3,
  landMinSpeed: 0.3,
  /** Step noise on a wet floor, times the surface's own. */
  stepNoise: 1.1,
} as const;

const cache = new WeakMap<Readonly<MovePreset>, MovePreset>();

/** The preset as it runs on a wet floor: the brakes and the side grip scaled (cached per preset object). */
export function wetPreset(P: Readonly<MovePreset>): MovePreset {
  const hit = cache.get(P);
  if (hit) return hit;
  const W: MovePreset = {
    ...P,
    ground: {
      ...P.ground,
      brake: P.ground.brake * WET.brake,
      stopBrake: P.ground.stopBrake * WET.brake,
      stopBrakeK: P.ground.stopBrakeK * WET.brake,
      sneakBrake: P.ground.sneakBrake * WET.sneakBrake,
      grip: P.ground.grip * WET.grip,
    },
    turn: { ...P.turn, pivotBrake: P.turn.pivotBrake * WET.brake },
  };
  cache.set(P, W);
  return W;
}

export type WetSlipCause = 'stop' | 'turn';

/**
 * Whether this grounded step on a wet floor slips, and why: `vel` the horizontal velocity now, `stick` the unit stick
 * direction (world x, z) or null when it is let go. Sneaking never slips. A stop is the stick let go at a gallop (1.6 m/s
 * or more); a turn is the stick more than 90 degrees off the heading at that speed.
 */
export function wetSlip(i: { vel: V2; stick: V2 | null; sneak: boolean }): WetSlipCause | null {
  if (i.sneak) return null;
  const v = Math.hypot(i.vel[0], i.vel[1]);
  if (v < WET.slipSpeed - 1e-9) return null;
  if (!i.stick) return 'stop';
  const heading = Math.atan2(i.vel[0], i.vel[1]);
  const want = Math.atan2(i.stick[0], i.stick[1]);
  return (Math.abs(wrapDelta(heading, want)) * 180) / Math.PI > WET.slipTurn ? 'turn' : null;
}

/**
 * The landing slide (a landing from more than `WET.landFrom` m on a wet floor): the constant slowing (m/s2) and the time
 * (s) that carry a touch down speed `v` exactly `WET.landSlide` m on. Null for a fall of `fall` m or less, or too slow a
 * touch down to slide.
 */
export function landSlide(fall: number, v: number): { decel: number; time: number } | null {
  if (fall <= WET.landFrom + 1e-9 || v < WET.landMinSpeed) return null;
  const d = WET.landSlide;
  return { decel: (v * v) / (2 * d), time: (2 * d) / v };
}

/** Distance (m) a slide at speed `v` covers in `t` s at a constant slowing `a` (stopping at 0). */
export function slideDistance(v: number, a: number, t: number): number {
  const stop = a > 1e-9 ? v / a : Infinity;
  const tt = Math.min(t, stop);
  return v * tt - 0.5 * a * tt * tt;
}
