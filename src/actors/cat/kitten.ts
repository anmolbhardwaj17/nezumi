import type { Vec3Tuple } from '../../core/events';
import { ACTION_RADIUS, SURFACE_INFO, type Surface } from '../../systems/noise';
import { EscortFollower, type FollowerOut, type FollowerTune, type LeaderFrame, type TrailRules } from '../ai/follower';
import type { CatHopDrive } from './catMover';

/**
 * Young Shiro, the kitten follower (P4-011, pure). GAME.md "Chapter 3 systems" (Kitten follower): a tiny white kitten with
 * a bell on a red string follows young Tetsu on his trail (the escort `Trail` and `EscortFollower` of P2-029, with the
 * kitten's own numbers), 0.35 to 0.8 m behind and never faster than 1.1 m/s.
 *
 * What it can do: walk, and hop 0.2 m up or down (0.6 m on at most, as the pups; P4-029: 0.2, not 0.15, so it follows Tetsu
 * on and off the alley's 18 cm kitchen stoop). It never climbs, squeezes, balances or swings
 * (`KITTEN_RULES`): it waits before such a move and is soon left behind.
 *
 * Rules:
 * - Bell: every `KITTEN.bellStep` m it walks the bell rings, a noise of 0.6 m times the surface (`bellRadius`) that guards
 *   hear. Never while it sits, hides or sleeps.
 * - Sit: standing still 1.0 s it sits down (quiet).
 * - Left behind: more than 3 m behind on the trail it mews (noise 1.5 m, the throat: no surface) and sits; it mews again
 *   every 4 s until Tetsu comes back within 1 m, then walks to him.
 * - Hide: when Tetsu tucks into a hide spot with the kitten within 1 m, it walks in and tucks in beside him; further off it
 *   sits where it is (in the open).
 * - Bolt: a human who sees it walks over to look (`GuardEnv.curios`) and it bolts back to its basket (`seen`); the owner
 *   runs it there on its own path (`arrived`). It sits in the basket until Tetsu fetches it (comes within 0.45 m): it hops
 *   out (the owner, then `landed`) and follows again. A hidden or sleeping kitten is not seen.
 * - Sleep: the M24 ending's curled sleep against Tetsu (`sleep`), until `wake`.
 * - P4-029 (M24): it can start in its basket (`inBasket`) and stay in it while `keepIn` holds (hungry, waiting for the fish
 *   cake) until `release` hops it out.
 *
 * The owner (`kittenSystem.ts`) records Tetsu's step (`step` does it), turns the events into noise and sounds, and draws
 * the body on the cat rig (`CatWalker.drive` with the hold and hop poses).
 */

export const KITTEN = {
  /**
   * Gap along the trail (m): it walks on over `goGap`, stops under `stopGap`, never nearer than `minGap`, settles at `hold`;
   * starting at 0.5 its pick up keeps it within 0.8 m of a walking Tetsu (its top speed is his walk, so it never gains).
   */
  tune: { maxRate: 3, goGap: 0.5, stopGap: 0.42, minGap: 0.35, hold: 0.5, behind: 3, maxSpeed: 1.1, hideReach: 0.16, hideGap: 0.09, hideSide: 0.13, hideBack: 0.06 } satisfies Partial<FollowerTune>,
  /**
   * `maxRate`: on a walk it may replay his trail up to 3x his own pace there (a corner he took slowly), never over 1.1 m/s.
   * It stops on a walk when Tetsu is this close in a straight line (m, feet to feet).
   */
  nearStop: 0.33,
  /** Walked distance per bell ring (m): one hind paw step at a walk. */
  bellStep: 0.12,
  /** Still this long (s) it sits. */
  sitAfter: 1.0,
  /** Left behind: over this gap (m) it mews and sits; again every `mewEvery` s; Tetsu back within `fetch` m takes it along. */
  behind: 3,
  mewEvery: 4,
  fetch: 1.0,
  /** It hides with Tetsu when it is within this (m) as he tucks in. */
  hideWithin: 1.0,
  /** In its basket: Tetsu within this (m) fetches it out. */
  basketFetch: 0.45,
  /** Its moves (`KITTEN_RULES`): the kitchen's 15 cm step board and the alley's 18 cm back stoop (P4-029, M24). */
  hopUp: 0.2,
  hopDown: 0.2,
  hopFar: 0.6,
  /** A hop's arc over the straight line from take off to landing (m), plus half the rise or drop. */
  hopArc: 0.06,
  /** It waits at a hop's take off while Tetsu stands within this of its landing (it would land on him). */
  landClear: 0.3,
} as const;

/** What it can follow on Tetsu's trail: walks and 0.2 m hops; no climb, hang, squeeze, balance (a swing is no trail verb). */
export const KITTEN_RULES: TrailRules = { climb: false, balance: false, minLineRadius: Infinity, hopUp: KITTEN.hopUp, hopDown: KITTEN.hopDown, hopFar: KITTEN.hopFar, squeeze: false };

/** The bell's noise radius on a surface (0.6 m times its loudness). */
export const bellRadius = (s: Surface): number => ACTION_RADIUS.bell * SURFACE_INFO[s].loud;

export type KittenState = 'follow' | 'sit' | 'left' | 'hide' | 'bolt' | 'basket' | 'out' | 'sleep';

export type KittenEvent = { kind: 'state'; from: KittenState; to: KittenState; reason: string } | { kind: 'bell'; pos: Vec3Tuple } | { kind: 'mew'; pos: Vec3Tuple };

export interface KittenOut {
  pos: Vec3Tuple;
  yaw: number;
  state: KittenState;
  /** The held pose to draw (sat, curled asleep), or null. */
  hold: 'sit' | 'curl' | null;
  /** A hop in progress on the trail, or null. */
  hop: CatHopDrive | null;
  /** Tucked into Tetsu's hide spot. */
  hidden: boolean;
  /** Trail gap to Tetsu (m) while it follows, else its straight distance. */
  gap: number;
  /** Ground speed this step (m/s). */
  speed: number;
  events: KittenEvent[];
}

const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** The kitten's hop height at `t` through it: take off to landing plus a small arc (6 cm plus half the rise or drop). */
export function hopY(h: CatHopDrive): number {
  const t = Math.min(1, Math.max(0, h.t));
  const rise = h.to[1] - h.from[1];
  return h.from[1] + rise * t + 4 * (KITTEN.hopArc + 0.5 * Math.abs(rise)) * t * (1 - t);
}
const FOLLOWING: readonly KittenState[] = ['follow', 'sit', 'left', 'hide'];

export class KittenBrain<P = unknown> {
  readonly follower: EscortFollower<P>;
  private stateNow: KittenState = 'follow';
  private posNow: Vec3Tuple;
  private yawNow: number;
  private stillT = 0;
  private bellD = 0;
  private mewT = 0;
  private leaderHid = false;
  /** Tetsu hid too far off: it sits in the open until he comes out. */
  private hideHalt = false;
  private lastOut: FollowerOut<P> | null = null;
  /** The hop it is in: its trail segment, take off and landing. */
  private hopSeg: { id: number; from: Vec3Tuple; to: Vec3Tuple } | null = null;
  /** Rings and mews so far (tests, the debug read). */
  bells = 0;
  mews = 0;
  /**
   * P4-029 (M24): it stays in its basket however close Tetsu comes (hungry, it waits for the fish cake); `release` lets it
   * out. Off by default (P4-011's fetch within `basketFetch`).
   */
  keepIn = false;

  constructor(at: Vec3Tuple, yaw: number, leader: Vec3Tuple | null, payload?: P) {
    this.follower = new EscortFollower<P>({ rules: KITTEN_RULES, freezeOnSneak: false, hideWithLeader: false, tune: KITTEN.tune });
    this.follower.nearStop = KITTEN.nearStop;
    this.posNow = [...at];
    this.yawNow = yaw;
    this.follower.start(at, yaw, leader, payload !== undefined ? { payload } : {});
  }

  get state(): KittenState {
    return this.stateNow;
  }
  get pos(): Vec3Tuple {
    return this.posNow;
  }
  get yaw(): number {
    return this.yawNow;
  }
  /** On Tetsu's trail (following, sat, left behind or hidden with him). */
  get following(): boolean {
    return FOLLOWING.includes(this.stateNow);
  }
  /** Hidden from human eyes: tucked in with Tetsu, or asleep. */
  get hidden(): boolean {
    return (this.stateNow === 'hide' && (this.lastOut?.hidden ?? false)) || this.stateNow === 'sleep';
  }

  private set(to: KittenState, reason: string, events: KittenEvent[]): void {
    if (to === this.stateNow) return;
    events.push({ kind: 'state', from: this.stateNow, to, reason });
    this.stateNow = to;
  }

  /** The owner moved it (the bolt to the basket, the hop out of it): where it is now. */
  setPose(pos: Vec3Tuple, yaw: number): void {
    this.posNow = [...pos];
    this.yawNow = yaw;
  }

  /** Starts following again from `pos` with a straight walk to Tetsu (a spawn, after the basket, after sleeping). */
  private restart(pos: Vec3Tuple, yaw: number, leader: Vec3Tuple | null, payload?: P): void {
    this.follower.halt = false;
    this.follower.hideWithLeader = false;
    this.hideHalt = false;
    this.leaderHid = false;
    this.stillT = 0;
    this.bellD = 0;
    this.lastOut = null;
    this.hopSeg = null;
    this.posNow = [...pos];
    this.yawNow = yaw;
    this.follower.start(pos, yaw, leader, payload !== undefined ? { payload } : {});
  }

  /** A human saw it: it bolts for its basket (a hidden, sleeping or already running kitten does not). Returns whether it bolts. */
  seen(by: string, events: KittenEvent[] = []): boolean {
    if (!this.following || this.hidden) return false;
    this.set('bolt', `seen by ${by}`, events);
    this.follower.halt = false;
    this.hideHalt = false;
    return true;
  }

  /** The bolt reached the basket. */
  arrived(pos: Vec3Tuple, yaw: number, events: KittenEvent[] = []): void {
    this.setPose(pos, yaw);
    if (this.stateNow === 'bolt') this.set('basket', 'home', events);
  }

  /** Out of the basket again (the hop landed): it follows Tetsu from here. */
  landed(pos: Vec3Tuple, yaw: number, leader: Vec3Tuple | null, events: KittenEvent[] = [], payload?: P): void {
    this.restart(pos, yaw, leader, payload);
    this.set('follow', 'fetched', events);
  }

  /** P4-029: sitting in its basket at `pos` (a spawn there: M24's hungry kitten), not on the trail. */
  inBasket(pos: Vec3Tuple, yaw: number, events: KittenEvent[] = []): void {
    this.setPose(pos, yaw);
    this.set('basket', 'in basket', events);
  }

  /** P4-029: out of the basket now (fed: the owner hops it out toward Tetsu); `keepIn` is off from here. */
  release(events: KittenEvent[] = []): void {
    this.keepIn = false;
    if (this.stateNow === 'basket') this.set('out', 'fed', events);
  }

  /** The curled sleep (against Tetsu, M24's ending) at `pos`. */
  sleep(pos: Vec3Tuple, yaw: number, events: KittenEvent[] = []): void {
    this.setPose(pos, yaw);
    this.set('sleep', 'sleep', events);
  }

  /** Awake again: it follows Tetsu from where it lies. */
  wake(leader: Vec3Tuple | null, events: KittenEvent[] = [], payload?: P): void {
    if (this.stateNow !== 'sleep') return;
    this.restart(this.posNow, this.yawNow, leader, payload);
    this.set('follow', 'woke', events);
  }

  /** Put it at `pos` following Tetsu (staging, a respawn). */
  place(pos: Vec3Tuple, yaw: number, leader: Vec3Tuple | null, events: KittenEvent[] = [], payload?: P): void {
    this.restart(pos, yaw, leader, payload);
    this.set('follow', 'placed', events);
  }

  /**
   * The next move on the trail is a hop whose landing Tetsu stands on (within `landClear`), and it is nearly at the take off:
   * it waits there (a hop already started is finished: `halt` never stops one).
   */
  private landingTaken(leader: Vec3Tuple): boolean {
    const f = this.follower;
    const tr = f.trail;
    if (tr.length === 0) return false;
    const cur = tr.at(f.cursor);
    if (cur.verb === 'jump') return false;
    for (const seg of tr.segments) {
      if (seg.id <= cur.seg) continue;
      if (seg.verb !== 'jump' || !seg.followable || seg.open) return false;
      const off = tr.at(Math.max(tr.first, seg.first - 1)).pos;
      if (flat(off, this.posNow) > 0.25) return false;
      return flat(tr.at(seg.last).pos, leader) < KITTEN.landClear;
    }
    return false;
  }

  /** One sim step after Tetsu's: records his step (while it is on his trail) and moves. */
  step(dt: number, leader: LeaderFrame<P> | null): KittenOut {
    const events: KittenEvent[] = [];
    const prev = this.posNow;
    if (!this.following) {
      // In the basket: Tetsu close by on the ground fetches it (the owner hops it out).
      if (this.stateNow === 'basket' && !this.keepIn && leader && leader.mode === 'ground' && flat(leader.pos, this.posNow) <= KITTEN.basketFetch) this.set('out', 'fetched', events);
      const hold = this.stateNow === 'sleep' ? 'curl' : this.stateNow === 'basket' ? 'sit' : null;
      return { pos: [...this.posNow], yaw: this.yawNow, state: this.stateNow, hold, hop: null, hidden: this.hidden, gap: leader ? flat(leader.pos, this.posNow) : 0, speed: 0, events };
    }
    if (leader) this.follower.trail.record(leader, dt);
    // Hide: as Tetsu tucks in, it goes with him only from within 1 m; else it sits in the open until he comes out.
    const hid = !!leader && leader.hidden;
    if (hid && !this.leaderHid && leader) {
      const near = flat(leader.pos, this.posNow) <= KITTEN.hideWithin;
      this.follower.hideWithLeader = near;
      this.hideHalt = !near;
    } else if (!hid && this.leaderHid) {
      this.follower.hideWithLeader = false;
      this.hideHalt = false;
    }
    this.leaderHid = hid;
    // Left behind: it waits (sat, mewing) until Tetsu comes back within reach.
    if (this.stateNow === 'left' && leader && leader.mode === 'ground' && flat(leader.pos, this.posNow) <= KITTEN.fetch && Math.abs(leader.pos[1] - this.posNow[1]) < 0.1) {
      this.follower.regather(leader.pos);
      this.set('follow', 'fetched', events);
      this.mewT = 0;
    }
    this.follower.halt = this.stateNow === 'left' || this.hideHalt || (!!leader && this.landingTaken(leader.pos));
    const out = this.follower.step(dt, leader);
    this.lastOut = out;
    if (this.stateNow !== 'left' && out.gap > KITTEN.behind) {
      this.set('left', 'left behind', events);
      this.follower.halt = true;
      this.mewT = 0;
      this.mews++;
      events.push({ kind: 'mew', pos: [...out.pos] });
    } else if (this.stateNow === 'left') {
      this.mewT += dt;
      if (this.mewT >= KITTEN.mewEvery) {
        this.mewT = 0;
        this.mews++;
        events.push({ kind: 'mew', pos: [...out.pos] });
      }
    }
    // The hop it is in (a closed jump segment of the trail): its take off, landing and how far along it is.
    // Its take off and landing are kept from the step it enters the hop (the trail behind it is trimmed as it goes).
    let hop: CatHopDrive | null = null;
    if (out.sample.verb === 'jump') {
      const tr = this.follower.trail;
      if (this.hopSeg?.id !== out.sample.seg) {
        const seg = tr.segment(out.sample.seg);
        this.hopSeg = seg ? { id: seg.id, from: [...tr.at(Math.max(tr.first, seg.first - 1)).pos], to: [...tr.at(seg.last).pos] } : null;
      }
      const h = this.hopSeg;
      if (h) {
        const d = flat(h.from, h.to);
        hop = { t: d > 1e-4 ? Math.min(1, flat(h.from, out.pos) / d) : 1, from: [...h.from], to: [...h.to] };
      }
    }
    // A kitten's hop is its own low arc (not the leader's: young Tetsu's jump onto a 15 cm step tops out near half a metre).
    if (hop) out.pos[1] = hopY(hop);
    const moved = Math.hypot(out.pos[0] - prev[0], out.pos[1] - prev[1], out.pos[2] - prev[2]);
    const speed = dt > 0 ? Math.hypot(out.pos[0] - prev[0], out.pos[2] - prev[2]) / dt : 0;
    this.posNow = [...out.pos];
    this.yawNow = out.yaw;
    // The bell rings on its steps (not hidden; a hop's take off and landing ring too, as steps).
    if (!out.hidden && moved > 1e-5) {
      this.bellD += moved;
      while (this.bellD >= KITTEN.bellStep) {
        this.bellD -= KITTEN.bellStep;
        this.bells++;
        events.push({ kind: 'bell', pos: [...out.pos] });
      }
    }
    const still = speed < 0.03 && !hop;
    this.stillT = still ? this.stillT + dt : 0;
    if (this.stateNow !== 'left') {
      const next: KittenState = out.hidden ? 'hide' : this.stillT >= KITTEN.sitAfter || (this.hideHalt && still) ? 'sit' : still ? this.stateNow === 'sit' ? 'sit' : 'follow' : 'follow';
      this.set(next, next === 'hide' ? 'with Tetsu' : next === 'sit' ? (this.hideHalt ? 'too far to hide' : 'still') : 'moving', events);
    }
    const hold = this.stateNow === 'sit' || this.stateNow === 'left' || (this.stateNow === 'hide' && this.stillT >= 0.3) ? 'sit' : null;
    return { pos: [...out.pos], yaw: out.yaw, state: this.stateNow, hold, hop, hidden: out.hidden, gap: out.gap, speed, events };
  }
}
