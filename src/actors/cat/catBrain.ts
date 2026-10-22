import type { NoiseKind, Vec3Tuple } from '../../core/events';
import { WakeMeter, type WakeEvent, type WakeTuning } from '../../systems/wake';

/**
 * The sleeping alley cat's mind (P2-023), pure. GAME.md "Generic cat": fast, sharp hearing, good night vision, short
 * attention span. Noise fills a `WakeMeter` (the pup's, with the cat's own thresholds and 1.5 times a pup's hearing radius).
 *
 *   asleep   curled up; noise fills the meter, time drains it
 *   stirred  the head lifts and the ears turn to the noise; it settles back when the meter calms (held at least `stirHold`)
 *   awake    looks round with a short attention span: `attention` seconds without perceiving the rat and it goes back to sleep
 *            (hopping back onto its spot first when it is away from it)
 *   crouch   it perceived the rat within pounce range in reach: crouch and wiggle `windup` seconds, aiming at the rat
 *   pounce   a leap to where the rat was at the end of the wind up (at most `pounceRange` away); landing on the rat is a catch
 *   land     a short recovery, then awake again
 *   caught   holds until the mission acts (the caught flow reloads the region) or `holdCaught` passes
 *   return   the same leap back to its spot; `settle` curls up and it is asleep again
 *
 * Cats cannot squeeze: a rat in a squeeze gap (or tucked into a hide spot) is never pounced on and never caught.
 */
export type CatState = 'asleep' | 'stirred' | 'awake' | 'crouch' | 'pounce' | 'land' | 'caught' | 'return' | 'settle';

export const CAT_WAKE: WakeTuning = {
  // With `loudness`: a walk past at 0.6 m peaks at about 0.7 (stirs, never wakes); a sprint past within 2.5 m reaches 2
  // or more (wakes); walking to and fro beside it for 5 s wakes it (catBrain.test.ts, with the real step radii and spacing).
  stir: 0.4,
  wake: 1.5,
  decayPerSec: 0.5,
  awakeSeconds: Infinity,
  rewake: 0.25,
  calm: 0.15,
};

export const CAT = {
  /** Multiplier on every noise radius the cat hears: 1.5 times a pup's (pups hear the radius as emitted). */
  hearing: 1.5,
  /** A stirred cat keeps its head up at least this long (s). */
  stirHold: 1.6,
  /** Back to sleep after this long without perceiving the rat (s): the short attention span. */
  attention: 8,
  /** Crouch and wiggle before the leap (s). */
  windup: 0.5,
  /** Longest pounce, horizontal (m). */
  pounceRange: 1.2,
  /** A crouch is called off when the rat gets this far past the range (m) or out of reach. */
  cancelSlack: 0.2,
  /** Highest and lowest a pounce reaches above or below the cat's feet (m). */
  pounceUp: 0.45,
  pounceDown: 1.2,
  /** Flight time of a leap of `d` meters (s). */
  flight: (d: number): number => 0.24 + 0.16 * d,
  /** Apex height over the higher end of a leap (m). */
  arc: (d: number): number => 0.08 + 0.1 * d,
  /** A landing catches a rat within this horizontal distance of the spot (m) and this height difference. */
  catchRadius: 0.17,
  catchHeight: 0.15,
  /** Recovery after a landing (s). */
  land: 0.6,
  /** Curling up again after the attention ran out (s). */
  settle: 1.0,
  /** Seconds the catch pose holds when nothing acts on it. */
  holdCaught: 2,
  /** The body must face the rat within this angle (rad) before the crouch starts. */
  faceTol: 0.35,
  /** Body turn speed while awake (rad/s). */
  turnRate: 3.2,
  /** A rat closer than this (horizontal, m) is perceived whatever the light, unless it is hidden or squeezed. */
  closeSense: 0.45,
  /** A hop home is at most this long (m); further away it sleeps where it is. */
  homeHop: 2.0,
} as const;

/**
 * A cat counts a loud noise for more: the wake gain is scaled by the noise radius over a walking step's on tile (1.4 m),
 * between 0.3 and 3. So a sprint (twice a walk's radius) wakes it where a walk only stirs it, and a squeak close by wakes it.
 */
export const loudness = (radius: number): number => Math.min(3, Math.max(0.3, radius / 1.4));

/** What the cat knows about the rat this step (the actor fills it from perception and the player's state). */
export interface CatSense {
  /** The rat is perceived now: seen (sight meter at suspicious and in view) or right beside it. */
  perceived: boolean;
  /** Where the rat really is (feet), with its state; null when there is no rat. */
  rat: { pos: Vec3Tuple; squeezed: boolean; hidden: boolean } | null;
  /** The cat's own feet and body yaw; the brain only uses them for distances and facing. */
  pos: Vec3Tuple;
  yaw: number;
  /** A clear leap to the rat (the leap's own arc tested, `catReach.ts`): a pounce needs one. */
  clear: boolean;
  /** The arc lift that leap needs (m, 0 for the plain arc). */
  lift?: number;
}

export interface CatTransition {
  from: CatState;
  to: CatState;
  reason: 'stirred' | 'calmed' | 'woke' | 'spotted' | 'lost' | 'launch' | 'landed' | 'caught' | 'bored' | 'home' | 'asleep' | 'released';
}

export interface Leap {
  from: Vec3Tuple;
  to: Vec3Tuple;
  /** Flight time (s) and apex height over the higher end. */
  time: number;
  arc: number;
}

export const flatDist = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** Yaw (0 faces +z) from `a` toward `b`. */
export const yawTo = (a: Vec3Tuple, b: Vec3Tuple): number => Math.atan2(b[0] - a[0], b[2] - a[2]);

/** A leap from `from` toward `to`, shortened to `max` horizontally; `lift` raises the arc (a leap over an edge). */
export function makeLeap(from: Vec3Tuple, to: Vec3Tuple, max: number = CAT.pounceRange, lift = 0): Leap {
  const d = flatDist(from, to);
  const k = d > max ? max / d : 1;
  const end: Vec3Tuple = [from[0] + (to[0] - from[0]) * k, to[1], from[2] + (to[2] - from[2]) * k];
  const len = Math.min(d, max);
  return { from: [...from], to: end, time: CAT.flight(len) + lift * 0.4, arc: CAT.arc(len) + lift };
}

/** Feet position along a leap at time `t` (0 to `leap.time`): straight across, a parabola up and down. */
export function leapAt(leap: Leap, t: number): Vec3Tuple {
  const s = Math.min(1, Math.max(0, t / leap.time));
  const top = Math.max(leap.from[1], leap.to[1]) + leap.arc;
  // A parabola through the start, the end and the apex height: y = a + (b - a) s + h 4 s (1 - s) with h picked for the apex.
  const lin = leap.from[1] + (leap.to[1] - leap.from[1]) * s;
  const mid = (leap.from[1] + leap.to[1]) / 2;
  const h = top - mid;
  return [leap.from[0] + (leap.to[0] - leap.from[0]) * s, lin + 4 * h * s * (1 - s), leap.from[2] + (leap.to[2] - leap.from[2]) * s];
}

/**
 * Body pitch (rad, positive nose down) at time `t` of a leap: mostly the slope from start to end (a leap down off a crate
 * dives nose first from the start: seen head on from the floor, a level or nose up body shows its belly and reads as a
 * cat standing up), a little of the arc's tangent and a small nose down bias. Barely nose up even on a hop up.
 */
export function leapPitch(leap: Leap, t: number): number {
  const s = Math.min(1, Math.max(0, t / leap.time));
  const len = Math.max(0.05, flatDist(leap.from, leap.to));
  const top = Math.max(leap.from[1], leap.to[1]) + leap.arc;
  const h = top - (leap.from[1] + leap.to[1]) / 2;
  const dy = leap.to[1] - leap.from[1] + 4 * h * (1 - 2 * s);
  const chord = Math.atan2(leap.from[1] - leap.to[1], len);
  return Math.min(0.85, Math.max(-0.1, 0.6 * chord + 0.3 * Math.atan2(-dy, len) + 0.15));
}

/** True when a landing at `spot` catches the rat: near enough, about the same height, not squeezed into a gap or hidden. */
export function catches(spot: Vec3Tuple, rat: CatSense['rat']): boolean {
  if (!rat || rat.squeezed || rat.hidden) return false;
  return flatDist(spot, rat.pos) <= CAT.catchRadius && Math.abs(rat.pos[1] - spot[1]) <= CAT.catchHeight;
}

/** The rat can be pounced on: perceived, in range, in reach (not squeezed or hidden), a clear line, not far above or below. */
export function inReach(s: CatSense, slack = 0): boolean {
  const r = s.rat;
  if (!s.perceived || !r || r.squeezed || r.hidden || !s.clear) return false;
  const dy = r.pos[1] - s.pos[1];
  return flatDist(s.pos, r.pos) <= CAT.pounceRange + slack && dy <= CAT.pounceUp && dy >= -CAT.pounceDown;
}

export class CatBrain {
  readonly meter = new WakeMeter(CAT_WAKE);
  state: CatState = 'asleep';
  /** Seconds in the current state. */
  stateT = 0;
  /** Seconds since the rat was last perceived (or heard) while awake. */
  sinceRat = 0;
  /** Where its sleeping spot is (feet) and its yaw there. */
  home: Vec3Tuple;
  homeYaw: number;
  /** Where its attention is: the last noise or the rat (feet), for the head and ears. */
  attend: Vec3Tuple | null = null;
  /** The current leap (pounce or hop home). */
  leap: Leap | null = null;
  /** Where the wind up aims (the rat's last perceived feet with a clear leap) and the arc lift that leap needs. */
  aim: Vec3Tuple | null = null;
  aimLift = 0;
  /** The last landing caught the rat. */
  caught = false;
  /** A crouch already told the mission the rat was seen in this awake spell. */
  reported = false;

  constructor(
    home: Vec3Tuple,
    homeYaw: number,
    /** P2-025: a light sleeper (`CatSpawn.lightSleep`): every noise's gain times this and its loudness again; 0 is off. */
    private readonly lightSleep = 0,
  ) {
    this.home = [...home];
    this.homeYaw = homeYaw;
  }

  get sleeping(): boolean {
    return this.state === 'asleep' || this.state === 'stirred';
  }

  /** A noise of `kind` with radius `radius` (as emitted) at `distance` meters. Returns the transition it caused, if any. */
  hear(kind: NoiseKind, distance: number, radius: number, at: Vec3Tuple, fromRat: boolean): CatTransition | null {
    const r = radius * CAT.hearing;
    if (distance >= r) return null;
    if (!this.sleeping) {
      // Awake, a rat's noise is the rat: attention back on it.
      if (fromRat && (this.state === 'awake' || this.state === 'land')) {
        this.sinceRat = 0;
        this.attend = [...at];
      }
      return null;
    }
    const loud = loudness(radius);
    const e = this.meter.hear(kind, distance, r, this.lightSleep > 0 ? loud * loud * this.lightSleep : loud);
    if (e === 'stirred' || e === 'woke') this.attend = [...at];
    return this.fromWake(e);
  }

  private fromWake(e: WakeEvent | null): CatTransition | null {
    if (e === 'stirred') {
      if (this.state === 'stirred') {
        this.stateT = 0;
        return null;
      }
      return this.go('stirred', 'stirred');
    }
    if (e === 'woke') {
      this.sinceRat = 0;
      this.reported = false;
      return this.go('awake', 'woke');
    }
    return null;
  }

  /** P4-017: Dancing Bonito: the crouch it just began is called off, free (no detection); it sniffs, awake. */
  sniff(): void {
    this.state = 'awake';
    this.stateT = 0;
    this.aim = null;
  }

  private go(to: CatState, reason: CatTransition['reason']): CatTransition {
    const from = this.state;
    this.state = to;
    this.stateT = 0;
    return { from, to, reason };
  }

  /** Advances `dt` seconds. Returns the transition, if any. */
  tick(dt: number, s: CatSense): CatTransition | null {
    this.stateT += dt;
    switch (this.state) {
      case 'asleep':
      case 'stirred': {
        this.meter.update(dt);
        // The meter may calm first; the head stays up for the whole stir hold, then it settles.
        if (this.state === 'stirred' && this.meter.state === 'asleep' && this.stateT >= CAT.stirHold) return this.go('asleep', 'calmed');
        return null;
      }
      case 'awake': {
        this.sinceRat += dt;
        if (s.perceived && s.rat) {
          this.sinceRat = 0;
          this.attend = [...s.rat.pos];
        }
        if (inReach(s)) {
          const off = Math.abs(wrap(yawTo(s.pos, (s.rat as NonNullable<CatSense['rat']>).pos) - s.yaw));
          if (off <= CAT.faceTol) {
            this.aim = [...(s.rat as NonNullable<CatSense['rat']>).pos];
            this.aimLift = s.lift ?? 0;
            return this.go('crouch', 'spotted');
          }
        }
        if (this.sinceRat >= CAT.attention) {
          const away = flatDist(s.pos, this.home) > 0.08 || Math.abs(s.pos[1] - this.home[1]) > 0.05;
          if (away && flatDist(s.pos, this.home) <= CAT.homeHop) {
            this.leap = makeLeap(s.pos, this.home, CAT.homeHop);
            return this.go('return', 'bored');
          }
          if (away) {
            this.home = [...s.pos];
            this.homeYaw = s.yaw;
          }
          return this.go('settle', 'bored');
        }
        return null;
      }
      case 'crouch': {
        this.sinceRat = 0;
        // The aim follows the rat while a leap to it is clear; a rat that slips somewhere the leap cannot reach (under the
        // crate's edge) keeps the last clear aim: the crouch goes on and the leap may miss. Called off only when the rat is
        // lost from sight, out of range, squeezed or hidden.
        if (s.perceived && s.rat && !s.rat.squeezed && !s.rat.hidden && s.clear) {
          this.aim = [...s.rat.pos];
          this.aimLift = s.lift ?? 0;
        }
        if (!inReach({ ...s, clear: true }, CAT.cancelSlack)) return this.go('awake', 'lost');
        if (this.stateT >= CAT.windup && this.aim) {
          this.leap = makeLeap(s.pos, this.aim, CAT.pounceRange, this.aimLift);
          this.caught = false;
          return this.go('pounce', 'launch');
        }
        return null;
      }
      case 'pounce': {
        if (this.leap && this.stateT >= this.leap.time) {
          this.caught = catches(this.leap.to, s.rat);
          return this.caught ? this.go('caught', 'caught') : this.go('land', 'landed');
        }
        return null;
      }
      case 'land':
        this.sinceRat += dt;
        if (this.stateT >= CAT.land) return this.go('awake', 'landed');
        return null;
      case 'caught':
        if (this.stateT >= CAT.holdCaught) {
          this.caught = false;
          this.sinceRat = 0;
          return this.go('awake', 'released');
        }
        return null;
      case 'return':
        if (this.leap && this.stateT >= this.leap.time) return this.go('settle', 'home');
        return null;
      case 'settle':
        if (this.stateT >= CAT.settle) {
          this.meter.fallAsleep();
          this.attend = null;
          this.aim = null;
          this.leap = null;
          return this.go('asleep', 'asleep');
        }
        return null;
    }
  }

  /** Debug and tests: wake straight away (as if a loud noise came from `at`). */
  forceWake(at: Vec3Tuple): CatTransition | null {
    if (!this.sleeping) return null;
    this.meter.value = CAT_WAKE.wake;
    this.meter.state = 'awake';
    this.attend = [...at];
    return this.fromWake('woke');
  }
}
