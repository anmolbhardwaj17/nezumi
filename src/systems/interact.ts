import type { Vec3Tuple } from '../core/events';

/**
 * Interact framework. Anything the rat can use implements `Interactable`: a lever, a delivery spot, a pickup. Each
 * fixed step the player system asks `pickFocus` for the one in reach; the HUD (P1-008) shows its prompt from the
 * `interact:focus` event, and pressing interact calls `use`.
 */
export interface Interactable {
  id: string;
  kind: 'lever' | 'pickup' | 'deliver' | 'generic';
  pos: Vec3Tuple;
  /** Reach in meters (distance from the rat's feet). */
  radius: number;
  /** Short prompt text, e.g. "Pull". The HUD adds the key. */
  prompt: string;
  /** False hides it (used up, locked). */
  enabled?: () => boolean;
  /** Needs an empty mouth (pickups). */
  needsFreeMouth?: boolean;
  /** Deliver spots take whatever is carried. */
  acceptsCarry?: boolean;
  /** Runs when used. */
  use?: () => void;
}

export const INTERACT = {
  /** Interactables further than this behind the rat (dot with facing below this) are ignored. */
  minFacing: -0.2,
  heightReach: 0.2,
  /** Closer than this (meters) the facing test is skipped. */
  alwaysReach: 0.06,
} as const;

/**
 * The interactable to use: nearest in reach, not behind the rat. With a full mouth, only ones that accept a carried
 * item or do not need a free mouth count.
 */
export function pickFocus(list: readonly Interactable[], feet: Vec3Tuple, facing: [number, number], carrying: boolean): Interactable | null {
  let best: Interactable | null = null;
  let bestScore = Infinity;
  for (const it of list) {
    if (it.enabled && !it.enabled()) continue;
    if (carrying && it.needsFreeMouth) continue;
    const dx = it.pos[0] - feet[0];
    const dz = it.pos[2] - feet[2];
    const d = Math.hypot(dx, dz);
    if (d > it.radius || Math.abs(it.pos[1] - feet[1]) > INTERACT.heightReach) continue;
    // Standing within a rat's half length of the spot counts whatever way the rat faces (an overshoot of a few cm must not hide it).
    if (d > INTERACT.alwaysReach && (dx * facing[0] + dz * facing[1]) / d < INTERACT.minFacing) continue;
    // A deliver spot wins over a plain interactable when carrying: that is what the player means.
    const score = d - (carrying && it.acceptsCarry ? 0.1 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = it;
    }
  }
  return best;
}
