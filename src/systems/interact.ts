import type { Vec3Tuple } from '../core/events';

/**
 * Interact framework. Anything the rat can use implements `Interactable`: a lever, a delivery spot, a pickup. Each
 * fixed step the player system asks `pickFocus` for the one in reach; the HUD (P1-008) shows its prompt from the
 * `interact:focus` event, and pressing interact calls `use`.
 */
export interface Interactable {
  id: string;
  kind: 'lever' | 'pickup' | 'deliver' | 'generic' | 'hide';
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
  /** Only offered while something is carried (a drain that takes scraps shows no prompt to an empty mouth). */
  needsCarry?: boolean;
  /** In reach from any side (a place such as a hide spot, not a thing in front of the nose): the facing test is skipped. */
  anyFacing?: boolean;
  /** Loses a tie: counts as this much farther than it is (a hide spot must not take the prompt of a lever or a pickup next to it). */
  weak?: boolean;
  /** Runs when used. */
  use?: () => void;
  /**
   * P5-027: a hold to use (a valve wheel): interact held `seconds` on it runs `use` at the end. Letting go, the focus moving
   * off it or the feet moving `HOLD.moveCancel` m cancels (the progress goes back to 0). `start` hears the press, `step` the
   * progress (0..1) every step while held, `cancel` how far it got.
   */
  hold?: InteractHold;
  /**
   * P5-096: a wheel the rat turns with its forepaws while the hold runs (a valve): the wheel's hub (world) and the flat unit
   * normal of its face toward where the rat stands. The player draws the rat at the spot in front of it where the
   * `wheel_turn` clip's paws meet the rim (looks only: the feet and the hold's move cancel stay where they are).
   */
  turn?: { at: Vec3Tuple; normal: [number, number] };
}

export interface InteractHold {
  seconds: number;
  /**
   * P5-103: how far (0..1) a new hold starts (a valve wheel keeps the turn a let go left it at); left out, every hold starts
   * at 0. The progress `step` and `cancel` hear counts from 0 as before (a resumed hold starts part way).
   */
  resume?(): number;
  start?(): void;
  step?(k: number): void;
  cancel?(k: number): void;
}

export const INTERACT = {
  /** Interactables further than this behind the rat (dot with facing below this) are ignored. */
  minFacing: -0.2,
  heightReach: 0.2,
  /** Closer than this (meters) the facing test is skipped. */
  alwaysReach: 0.06,
  /** Extra distance a `weak` interactable counts as (m). */
  weakPenalty: 0.15,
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
    if (!carrying && it.needsCarry) continue;
    const dx = it.pos[0] - feet[0];
    const dz = it.pos[2] - feet[2];
    const d = Math.hypot(dx, dz);
    if (d > it.radius || Math.abs(it.pos[1] - feet[1]) > INTERACT.heightReach) continue;
    // Standing within a rat's half length of the spot counts whatever way the rat faces (an overshoot of a few cm must not hide it).
    if (!it.anyFacing && d > INTERACT.alwaysReach && (dx * facing[0] + dz * facing[1]) / d < INTERACT.minFacing) continue;
    // A deliver spot wins over a plain interactable when carrying: that is what the player means.
    const score = d - (carrying && it.acceptsCarry ? 0.1 : 0) + (it.weak ? INTERACT.weakPenalty : 0);
    if (score < bestScore) {
      bestScore = score;
      best = it;
    }
  }
  return best;
}

export const HOLD = {
  /** The feet moving this far (m, flat) from where the hold started cancel it. */
  moveCancel: 0.1,
} as const;

/** What one step of a hold did: started it, moved it on, finished it (`use` runs) or cancelled it; null when idle. */
export type HoldEvent = { kind: 'start' | 'step' | 'done' | 'cancel'; id: string; k: number };

/**
 * P5-027 the hold to use (pure): `begin` on a fresh press of interact on an interactable with `hold`, then `step` every fixed
 * step with whether interact is still held, the focus now and the feet. The progress runs 0 to 1 over `hold.seconds`.
 */
export class HoldUse {
  private it: Interactable | null = null;
  private t = 0;
  private at: [number, number] = [0, 0];

  get active(): boolean {
    return this.it !== null;
  }

  get id(): string | null {
    return this.it?.id ?? null;
  }

  /** P5-029: where the interactable held now is (the boss camera keeps a valve Haru turns in frame), or null. */
  get pos(): Vec3Tuple | null {
    return this.it ? this.it.pos : null;
  }

  /** P5-096: the wheel the hold under way turns (`Interactable.turn`), or null. */
  get turn(): Interactable['turn'] | null {
    return this.it?.turn ?? null;
  }

  /** 0..1 of the hold now (0 when idle). */
  get k(): number {
    const h = this.it?.hold;
    return h ? Math.min(1, this.t / Math.max(1e-6, h.seconds)) : 0;
  }

  begin(it: Interactable, feet: Vec3Tuple): HoldEvent | null {
    if (!it.hold) return null;
    this.it = it;
    const k0 = Math.max(0, Math.min(0.999, it.hold.resume?.() ?? 0));
    this.t = k0 * it.hold.seconds;
    this.at = [feet[0], feet[2]];
    it.hold.start?.();
    return { kind: 'start', id: it.id, k: k0 };
  }

  /** One fixed step: `down` interact still held, `focusId` the interactable in focus now. */
  step(dt: number, down: boolean, focusId: string | null, feet: Vec3Tuple): HoldEvent | null {
    const it = this.it;
    if (!it || !it.hold) return null;
    const moved = Math.hypot(feet[0] - this.at[0], feet[2] - this.at[1]) > HOLD.moveCancel;
    if (!down || focusId !== it.id || moved || (it.enabled && !it.enabled())) return this.cancel();
    this.t += dt;
    // Sixty steps of 1/60 s sum a hair under 1 s: the last step of the hold counts as its end.
    if (this.t >= it.hold.seconds - 1e-6) this.t = it.hold.seconds;
    const k = this.k;
    it.hold.step?.(k);
    if (k >= 1) {
      this.it = null;
      this.t = 0;
      return { kind: 'done', id: it.id, k: 1 };
    }
    return { kind: 'step', id: it.id, k };
  }

  /** Lets go now (a cancel; nothing when idle). */
  cancel(): HoldEvent | null {
    const it = this.it;
    if (!it) return null;
    const k = this.k;
    this.it = null;
    this.t = 0;
    it.hold?.cancel?.(k);
    return { kind: 'cancel', id: it.id, k };
  }
}
