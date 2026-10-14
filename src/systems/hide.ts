import type { Vec3Tuple } from '../core/events';
import type { Interactable } from './interact';

/**
 * A place the rat can hide: under cloth, in a bag, behind cans, under a bench. The hide verb (GAME.md): press interact
 * next to a spot (prompt "Hide") and the rat tucks in. While hidden a guard's eyes cannot register the rat; only a guard
 * that searches this very spot (a noise point he reached, or a search spot) and stands within 0.5 m facing it finds it
 * (perception.ts). Moving or any action leaves the spot.
 */
export type HideKind = 'cloth' | 'bag' | 'cans' | 'paper' | 'under';

export interface HideSpot {
  id: string;
  kind: HideKind;
  /** Centre of the hiding place on the floor (feet height). */
  pos: Vec3Tuple;
  /** Radius (m) around `pos` where the rat counts as inside it. */
  radius: number;
  /**
   * P2-033: wide enough to tuck in with a bulky carry in the mouth (behind an umbrella stand, under a long bent shutter).
   * Default false: a pocket behind a slot or under a cloth takes the rat alone (the M04 capsule rule).
   */
  roomy?: boolean;
}

/** P2-033: whether a rat may tuck into `spot` with this in its mouth (a bulky carry only fits a roomy spot). */
export const hideFits = (spot: HideSpot, carryingBulky: boolean): boolean => !carryingBulky || spot.roomy === true;

export const HIDE = {
  /** The Hide prompt shows within the spot's radius plus this (m) of the rat's feet. */
  reach: 0.12,
  /** Seconds the rat takes to slide to the middle of the spot and tuck in. */
  tuck: 0.3,
  /** Move input above this (0..1) leaves the spot. */
  leaveMove: 0.3,
  /** Short camera framing on the spot: arm length (m). */
  cameraDistance: 0.5,
  /** The hide camera keeps its arm clear of a human within this range (m) of the rat. */
  cameraAvoidRange: 2.5,
  /** The camera sits within this angle (rad) of the direction away from that human. */
  cameraAvoidAngle: 1.0,
} as const;

/** Horizontal position of the nearest human within `range` of (x, z), or null. */
export function nearestHuman(humans: readonly Vec3Tuple[], x: number, z: number, range: number): { x: number; z: number } | null {
  let best: { x: number; z: number } | null = null;
  let bestD = range;
  for (const h of humans) {
    const d = Math.hypot(h[0] - x, h[2] - z);
    if (d < bestD) {
      bestD = d;
      best = { x: h[0], z: h[2] };
    }
  }
  return best;
}

/** The hide spot whose circle contains `feet` (horizontal distance, height within 0.15 m), nearest centre first. */
export function hideSpotAt(spots: readonly HideSpot[], feet: Vec3Tuple): HideSpot | null {
  let best: HideSpot | null = null;
  let bestD = Infinity;
  for (const s of spots) {
    const d = Math.hypot(s.pos[0] - feet[0], s.pos[2] - feet[2]);
    if (d > s.radius || Math.abs(s.pos[1] - feet[1]) > 0.15) continue;
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

export const HIDE_ID_PREFIX = 'hide:';

/** Interactable id of a hide spot (what `state().player.focus` reports while the Hide prompt shows). */
export const hideFocusId = (spot: HideSpot): string => HIDE_ID_PREFIX + spot.id;

/** The Hide prompt of a spot. It ranks below any other interactable that is about as near (`weak`). */
export function hideInteractable(spot: HideSpot): Interactable {
  return { id: hideFocusId(spot), kind: 'hide', pos: spot.pos, radius: spot.radius + HIDE.reach, prompt: 'Hide', weak: true, anyFacing: true };
}

/** What the player asks for this step, as far as leaving a hiding place is concerned. */
export interface HideIntent {
  /** Length of the move axis, 0..1. */
  move: number;
  jump: boolean;
  interact: boolean;
  squeak: boolean;
  gnaw: boolean;
}

/** Moving or any action leaves the spot. */
export const leavesHide = (i: HideIntent): boolean => i.move > HIDE.leaveMove || i.jump || i.interact || i.squeak || i.gnaw;

/** Nothing asked for: the player has let go (a key held while pressing Hide must not leave at once). */
export const hideIdle = (i: HideIntent): boolean => i.move <= 0.1 && !i.jump && !i.interact && !i.squeak && !i.gnaw;

/** The hiding rule as the guards use it: a rat is hidden exactly while it is tucked into a spot (the hide verb), not when it merely stands in one. */
export const isHiddenMode = (mode: string): boolean => mode === 'hide';
