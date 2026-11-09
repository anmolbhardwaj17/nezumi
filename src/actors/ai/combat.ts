import type { Vec3Tuple } from '../../core/events';
import { STOMP, STOMP_SHAPE } from '../human/gait';
import { hypot2 } from './math';

/**
 * P6-038: a crew man's plain catch (`HumanSpawn.crew`): only a rat that runs into his feet. The body is a 0.2 m cylinder, so
 * `reach` is its edge plus the rat's nose. Sneaking or standing near his feet is safe, as is being on a thing above the floor.
 */
export const CREW_FOOT = { reach: 0.3, maxRise: 0.08 } as const;
export function crewFootCatch(o: { feet: Vec3Tuple; rat: Vec3Tuple; movement: string; hidden: boolean }): boolean {
  if (o.hidden || o.movement === 'still' || o.movement === 'sneak') return false;
  if (Math.abs(o.rat[1] - o.feet[1]) > CREW_FOOT.maxRise) return false;
  return hypot2(o.feet, o.rat) <= CREW_FOOT.reach;
}

/**
 * Catching the rat (pure). Two ways a human hurts the rat, both telegraphed (GAME.md: "stomp attack telegraphed"):
 *
 *   stomp  The guard stops, faces the rat and lifts a foot. The foot comes down exactly `STOMP.windup` (0.6 s) later on a
 *          spot that is fixed when the wind-up starts and shown on the floor as a foot shadow. The rat is hit when it is
 *          inside the `hitRadius` (0.18 m) circle around that spot at the moment of contact and on the floor (a hop over
 *          the shoe is clear). A miss leaves the guard in his recovery pose until `STOMP.recover`.
 *   grab   The rat is within `grabRange` (0.35 m) of the guard, too close to stomp: he reaches down and closes his hand
 *          after `grabTime`. Stepping away in time escapes it.
 *
 * `Attack` holds the timeline only; the guard decides when an attack may start (alert, rat known) and moves the body.
 */
export const COMBAT = {
  /** Running speed of a chasing human (m/s). The rat sprints at 1.8, so a rat with stamina keeps its lead but loses a standing fight. */
  chaseSpeed: 2.0,
  /** Other humans this close to an alerted one come to investigate (m). */
  callRadius: 6,
  stompWindup: STOMP.windup,
  stompRecover: STOMP.recover,
  /** Radius of the circle the foot flattens (m). */
  hitRadius: 0.18,
  /** Where the ankle lands in front of the guard (m, root frame; the animation's `stompZ`). */
  landZ: STOMP_SHAPE.landZ,
  /** The stomping (right) foot lands this far to his right (m, measured on the model: the ankle ends at x -0.091) and the middle of the shoe is this far past the ankle (m). */
  footX: -0.091,
  shoeMid: 0.03,
  /** After a catch nobody acts on he stands down this many seconds later (s). */
  holdCaught: 2,
  /** An alert guard this close to a rat that is not hidden knows where it is even when it is dark and the rat keeps still (m). */
  pointBlank: 0.6,
  /** A chasing guard stops this far from the rat (m) and turns to face it: the foot then lands (0.36 m ahead) within the hit circle of a rat that stays put. */
  standOff: 0.44,
  /** A stomp starts when the rat is within this of the landing spot (m): a rat that stands still is hit, a moving one is not aimed at. */
  trigger: 0.16,
  grabRange: 0.35,
  /** Seconds the rat stays within grab range before the hand closes. */
  grabTime: 0.45,
  /** The rat must be no higher than this above the guard's feet to be stomped or grabbed (m): a ledge or a table keeps it safe. */
  maxRise: 0.5,
  /** The rat must be no higher than this above the floor under the shoe at contact to be hit (m): jumping over the foot works. */
  hopClear: 0.12,
} as const;

export type AttackPhase = 'none' | 'windup' | 'recover' | 'grab';
export type AttackEvent =
  | { type: 'windup'; spot: Vec3Tuple }
  | { type: 'contact'; spot: Vec3Tuple; hit: boolean }
  | { type: 'grab_start' }
  | { type: 'grab_abort' }
  | { type: 'caught'; how: 'stomp' | 'grab' };

/** The rat as an attack sees it. `rise` is its feet height above the guard's feet. */
export interface AttackTarget {
  pos: Vec3Tuple;
  rise: number;
}

export interface AttackBody {
  /** Guard feet position and facing (forward is (sin yaw, cos yaw)). */
  pos: Vec3Tuple;
  yaw: number;
}

/** Where the middle of the shoe lands for a guard standing at `pos` facing `yaw` (local x is his left, so the right foot has a negative x). */
export const stompSpot = (pos: Vec3Tuple, yaw: number): Vec3Tuple => {
  const z = COMBAT.landZ + COMBAT.shoeMid;
  const x = COMBAT.footX;
  return [pos[0] + x * Math.cos(yaw) + z * Math.sin(yaw), pos[1], pos[2] - x * Math.sin(yaw) + z * Math.cos(yaw)];
};

/** How far to turn past the rat so the right foot, not his centre line, comes down on it (rad, toward his left). */
export const AIM_OFFSET = Math.atan2(-COMBAT.footX, COMBAT.landZ + COMBAT.shoeMid);

export class Attack {
  phase: AttackPhase = 'none';
  /** Seconds in the current phase. */
  t = 0;
  /** Where the foot comes down (fixed when the wind-up starts), or null. */
  spot: Vec3Tuple | null = null;
  private grabT = 0;

  reset(): void {
    this.phase = 'none';
    this.t = 0;
    this.spot = null;
    this.grabT = 0;
  }

  /** Seconds the hand has been closing (0 when not grabbing). */
  get grabbing(): number {
    return this.phase === 'grab' ? this.grabT : 0;
  }

  /** The guard may not walk or turn: he is winding up, recovering or holding the rat. */
  get busy(): boolean {
    return this.phase !== 'none';
  }

  /**
   * Advances `dt` seconds. `ready` says the guard may start an attack (alert, the rat known and in reach of his eyes);
   * an attack already running finishes whatever `ready` says. Returns the events of this step, in order.
   */
  tick(dt: number, body: AttackBody, rat: AttackTarget | null, ready: boolean): AttackEvent[] {
    const out: AttackEvent[] = [];
    const reach = !!rat && rat.rise <= COMBAT.maxRise;
    switch (this.phase) {
      case 'none': {
        if (!ready || !rat || !reach) break;
        const d = hypot2(rat.pos, body.pos);
        if (d <= COMBAT.grabRange) {
          this.phase = 'grab';
          this.t = 0;
          this.grabT = 0;
          out.push({ type: 'grab_start' });
          break;
        }
        const spot = stompSpot(body.pos, body.yaw);
        if (hypot2(rat.pos, spot) <= COMBAT.trigger) {
          this.phase = 'windup';
          this.t = 0;
          this.spot = spot;
          out.push({ type: 'windup', spot });
        }
        break;
      }
      case 'windup': {
        this.t += dt;
        if (this.t + 1e-9 >= COMBAT.stompWindup && this.spot) {
          const hit = !!rat && rat.rise <= COMBAT.maxRise && rat.rise <= COMBAT.hopClear + (this.spot[1] - body.pos[1]) && hypot2(rat.pos, this.spot) <= COMBAT.hitRadius;
          out.push({ type: 'contact', spot: this.spot, hit });
          if (hit) out.push({ type: 'caught', how: 'stomp' });
          this.phase = 'recover';
        }
        break;
      }
      case 'recover': {
        this.t += dt;
        if (this.t >= COMBAT.stompRecover) {
          this.reset();
        }
        break;
      }
      case 'grab': {
        this.t += dt;
        if (!rat || !reach || hypot2(rat.pos, body.pos) > COMBAT.grabRange + 0.08) {
          out.push({ type: 'grab_abort' });
          this.reset();
          break;
        }
        this.grabT += dt;
        if (this.grabT >= COMBAT.grabTime) {
          out.push({ type: 'caught', how: 'grab' });
          this.reset();
        }
        break;
      }
    }
    return out;
  }
}
