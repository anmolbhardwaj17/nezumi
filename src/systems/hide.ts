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
  /**
   * P2-172: a long low slot the rat fits only lengthwise (the pawn shop's shutter gap, 0.8 m wide and 18 cm deep): while it
   * tucks in it turns to lie along this yaw (either way, the nearer one) and its feet sit `HIDE.alongShift` forward of `pos`,
   * so the snout, the hindquarters and the tail all stay inside. Left out: the rat keeps the facing it came in with.
   */
  along?: number;
  /**
   * P2-172: the camera yaw (the way it looks) the hide framing turns to as the rat tucks in, for a slot whose own pocket has no
   * room for the arm (the shutter gap is looked into from the arcade). Left out: the camera keeps its yaw.
   */
  view?: number;
  /**
   * P7-184: a held hide peek framing for a spot whose threat walks all round it (M35's mop bucket: the officer comes up the
   * corridor, searches the pad beside the rat and goes back). The peek camera goes to this orbit spot (yaw, elevation, arm
   * round the rat) once as the hide starts and holds there: no re-solves, so no swings or cuts to chase the threat; the view
   * still pans to keep the threat and the rat in frame (`peekFrame`). Left out: the peek solves its spot (hidePeek.ts).
   */
  peek?: { yaw: number; elev: number; arm: number };
}

/** P2-172: the yaw a rat tucking into `spot` ends at, from the yaw it came in with (the nearer end of `spot.along`). */
export function hideYaw(spot: HideSpot, from: number): number {
  if (spot.along === undefined) return from;
  const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
  const a = wrap(spot.along);
  const b = wrap(spot.along + Math.PI);
  return Math.abs(wrap(a - from)) <= Math.abs(wrap(b - from)) ? a : b;
}

/** P2-172: where the feet end in `spot` for a rat ending at `yaw` (shifted forward along a lengthwise slot). */
export function hideFeet(spot: HideSpot, yaw: number): Vec3Tuple {
  if (spot.along === undefined) return spot.pos;
  return [spot.pos[0] + Math.sin(yaw) * HIDE.alongShift, spot.pos[1], spot.pos[2] + Math.cos(yaw) * HIDE.alongShift];
}

/** P2-033: whether a rat may tuck into `spot` with this in its mouth (a bulky carry only fits a roomy spot). */
export const hideFits = (spot: HideSpot, carryingBulky: boolean): boolean => !carryingBulky || spot.roomy === true;

export const HIDE = {
  /** The Hide prompt shows within the spot's radius plus this (m) of the rat's feet. */
  reach: 0.12,
  /** Seconds the rat takes to slide to the middle of the spot and tuck in. */
  tuck: 0.3,
  /**
   * P2-172: in a lengthwise slot (`HideSpot.along`) the feet sit this far (m) forward of the spot's middle: the snout reaches
   * 0.16 m ahead of the feet, the rump and tail about 0.3 m behind, so the whole rat is centred on the slot.
   */
  alongShift: 0.07,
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
