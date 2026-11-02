import type { Vec3Tuple } from '../../core/events';
import { EscortFollower, type FollowerOut, type LeaderFrame, type TrailRules, type TrailSample } from './follower';

/**
 * Ginko, the ally escort (P5-023, GAME.md "Chapter 4 systems": Ally escort commands). Pure: the follow, the two commands,
 * the distract trip and the pips. She follows Haru's trail with the escort follower (P2-029) under her own rules (`ALLY`:
 * squeezes, hops up to 0.25 m, slides down a gutter (P5-024), no climbs, no hangs, no balance lines, poles or cords), 0.8 to 1.6
 * m behind.
 *
 *   order     `follow` or `wait` (the `ally_hold` toggle: Wait here holds her where she is, the trail keeps recording, and Follow
 *             walks her down it after Haru).
 *   distract  `ally_distract`: a run to the marker point (clamped 1 to 5 m from Haru by the caller) along the owner's `route`
 *             (the rat nav grid: walks, hops, squeezes), a 4 s rattle (the owner makes the noise and calls the guards near), then back the
 *             way she came to where she left the trail, and on with her order. A guard who comes within `ALLY.bolt` m while
 *             she rattles cuts it short.
 *   blocked   Haru took a move she cannot (a climb, a high hop): from the moment it is on his trail ahead of her she has no
 *             path to him; she waits at its foot and calls once (`call`), until he comes back to her on the ground.
 *   hurt      a guard saw her: one of her 3 pips, a 1.2 s flinch (no commands), then a trip turns back. At 0 pips she is `out`
 *             (the owner fails the mission: "Ginko is hurt").
 */
export const ALLY = {
  /**
   * The follow gaps (m of trail behind Haru): she sets off over `goGap`, stops under `stopGap`, never nearer than `minGap`;
   * a stiff `gain` and a high `maxRate` keep her within 1.6 m when he breaks into a sprint.
   */
  tune: { goGap: 1.25, stopGap: 0.85, minGap: 0.8, hold: 1.05, gain: 4, maxRate: 2.6, behind: 3.0 },
  /** She stops on a walk when Haru is this close in a straight line (he walked back toward her). */
  nearStop: 0.65,
  /** What she can follow: squeezes and hops up to 0.25 m (down 0.5, across 0.9); no climbs, hangs, balance lines, poles or cords. */
  hop: { up: 0.25, down: 0.5, far: 0.9 },
  distract: {
    /** The marker's distance from Haru (m): the throw marker's aim clamped to this range. */
    min: 1,
    max: 5,
    /** Seconds of rattling once there. */
    rattle: 4,
    /** The rattle's noise radius (m) and how often it sounds (s). */
    noise: 2.5,
    every: 1.0,
    /** A guard within this many m when the rattle starts goes to look. */
    lookRadius: 6,
    /** Her run (m/s) out and back. */
    speed: 1.5,
    /** The longest run there she takes (m along her way); a longer one is refused (`too_far`). */
    maxRun: 9,
  },
  /** A guard who came to look within this many m of her ends the rattle early (she runs). */
  bolt: 2.2,
  pips: 3,
  hurt: { seconds: 1.2, cooldown: 3 },
} as const;

/** Her trail rules (`ALLY.hop`): squeezes and hops; no climb, hang or balance line (a pole, a cord, a cable). */
export const ALLY_RULES: TrailRules = { climb: false, balance: false, minLineRadius: 1, hopUp: ALLY.hop.up, hopDown: ALLY.hop.down, hopFar: ALLY.hop.far, squeeze: true, slide: true };

export type AllyOrder = 'follow' | 'wait';
export type AllyState = 'follow' | 'wait' | 'blocked' | 'hide' | 'go' | 'rattle' | 'back' | 'hurt' | 'out';

export type AllyEvent =
  | { kind: 'state'; from: AllyState; to: AllyState }
  | { kind: 'order'; order: AllyOrder }
  | { kind: 'refused'; cmd: 'hold' | 'distract'; why: string }
  | { kind: 'go'; to: Vec3Tuple; dist: number }
  | { kind: 'rattle_start'; at: Vec3Tuple }
  | { kind: 'rattle'; at: Vec3Tuple }
  | { kind: 'rattle_end'; at: Vec3Tuple; why: 'time' | 'guard' | 'hurt' }
  | { kind: 'back' }
  | { kind: 'rejoin' }
  | { kind: 'call'; at: Vec3Tuple }
  | { kind: 'hurt'; pips: number; by: string }
  | { kind: 'out'; by: string };

/** The owner's world checks (pure brain): her way to a point, the floor's height under a point. */
export interface AllyWorld {
  /**
   * Her way from `from` to `to` on foot (walks, hops within `ALLY.hop`, squeezes): the points to run through after `from`,
   * ending at (or next to) `to`; null when there is none.
   */
  route(from: Vec3Tuple, to: Vec3Tuple): Vec3Tuple[] | null;
  /** Floor height under (x, z) near `y`, or null. */
  ground(x: number, z: number, y: number): number | null;
}

export interface AllyOut<P> extends FollowerOut<P> {
  ally: AllyState;
  order: AllyOrder;
  pips: number;
  allyEvents: AllyEvent[];
}

const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** A trip leg: the points she runs through (her breadcrumbs out, reversed for the way back). */
interface Leg {
  pts: Vec3Tuple[];
  /** Index of the point she runs toward. */
  i: number;
}

export class AllyBrain<P = unknown> {
  readonly follower: EscortFollower<P>;
  order: AllyOrder = 'follow';
  pips: number = ALLY.pips;
  private stateNow: AllyState = 'wait';
  private leg: Leg | null = null;
  private target: Vec3Tuple | null = null;
  private rattleT = 0;
  private noiseT = 0;
  private hurtT = 0;
  private lastHit = -Infinity;
  private clock = 0;
  private called = false;
  private pos: Vec3Tuple = [0, 0, 0];
  private yaw = 0;
  /** What a hurt goes on to: a trip turns back (`turn`), a run back goes on (`back`), on the trail she resumes. */
  private afterHurt: 'turn' | 'back' | 'resume' = 'resume';
  private pending: AllyEvent[] = [];
  private lastOut: FollowerOut<P> | null = null;
  private tripSample: TrailSample<P> | null = null;

  constructor(private readonly world: AllyWorld) {
    this.follower = new EscortFollower<P>({ rules: ALLY_RULES, tune: ALLY.tune, freezeOnSneak: false, hideWithLeader: true });
    this.follower.nearStop = ALLY.nearStop;
  }

  get state(): AllyState {
    return this.stateNow;
  }

  /** On a trip (out, rattling, back) or hurt on one. */
  get away(): boolean {
    return this.stateNow === 'go' || this.stateNow === 'rattle' || this.stateNow === 'back' || (this.stateNow === 'hurt' && this.leg !== null);
  }

  /** Where the trip goes (the marker point), or null. */
  get tripTarget(): Vec3Tuple | null {
    return this.target ? [...this.target] : null;
  }

  /** Seconds of rattle left (0 when not rattling). */
  get rattleLeft(): number {
    return this.stateNow === 'rattle' ? Math.max(0, ALLY.distract.rattle - this.rattleT) : 0;
  }

  start(pos: Vec3Tuple, yaw: number, leader: Vec3Tuple | null, payload?: P): void {
    this.follower.start(pos, yaw, leader, payload !== undefined ? { payload } : {});
    this.pos = [...pos];
    this.yaw = yaw;
    this.stateNow = 'wait';
  }

  /** Can take a command now (not out, not hurt). */
  private commandable(): string | null {
    if (this.stateNow === 'out') return 'out';
    if (this.stateNow === 'hurt') return 'hurt';
    return null;
  }

  /** `ally_hold`: toggles Wait here and Follow. On a trip it changes the order she comes back to. */
  hold(): { ok: boolean; order: AllyOrder; why?: string } {
    const why = this.commandable();
    if (why) {
      this.pending.push({ kind: 'refused', cmd: 'hold', why });
      return { ok: false, order: this.order, why };
    }
    this.setOrder(this.order === 'follow' ? 'wait' : 'follow');
    return { ok: true, order: this.order };
  }

  setOrder(o: AllyOrder): void {
    if (o === this.order) return;
    this.order = o;
    this.follower.halt = o === 'wait' || this.heldNow;
    this.pending.push({ kind: 'order', order: o });
  }

  private heldNow = false;
  /** Held where she is from outside (a mission talk: `RegionRuntime.holdFollowers`), whatever her order. */
  set held(on: boolean) {
    this.heldNow = on;
    this.follower.halt = on || this.order === 'wait';
  }
  get held(): boolean {
    return this.heldNow;
  }

  /**
   * `ally_distract`: run to `to` (the marker point) and rattle. Refused while away, hurt or out, in a climb or a squeeze, or
   * when the straight run there is not clear.
   */
  distract(to: Vec3Tuple): { ok: boolean; why?: string } {
    let why = this.commandable() ?? (this.away ? 'busy' : null) ?? this.onTrailBusy();
    const way = why ? null : this.world.route(this.pos, to);
    if (!why && (!way || way.length === 0)) why = 'no_path';
    let run = 0;
    if (!why && way) {
      let a = this.pos;
      for (const p of way) {
        run += flat(a, p);
        a = p;
      }
      if (run > ALLY.distract.maxRun) why = 'too_far';
    }
    if (why || !way) {
      const w = why ?? 'no_path';
      this.pending.push({ kind: 'refused', cmd: 'distract', why: w });
      return { ok: false, why: w };
    }
    const end = way[way.length - 1] as Vec3Tuple;
    this.target = [...end];
    this.leg = { pts: [[...this.pos], ...way.map((p) => [...p] as Vec3Tuple)], i: 1 };
    this.rattleT = 0;
    this.noiseT = 0;
    this.setState('go');
    this.pending.push({ kind: 'go', to: [...end], dist: Number(run.toFixed(3)) });
    return { ok: true };
  }

  /** In the middle of a move she cannot leave (a squeeze, a jump, tucked in a hide). */
  private onTrailBusy(): string | null {
    const o = this.lastOut;
    if (!o) return null;
    if (o.hidden) return 'hidden';
    const v = o.sample.verb;
    if (v !== 'walk' || o.sample.mode !== 'ground') return 'busy';
    return null;
  }

  /** A guard saw her (`by`): one pip, a flinch; at 0 she is out. Once per `ALLY.hurt.cooldown` s. */
  hit(by: string): boolean {
    if (this.stateNow === 'out' || this.clock - this.lastHit < ALLY.hurt.cooldown) return false;
    this.lastHit = this.clock;
    this.pips = Math.max(0, this.pips - 1);
    this.pending.push({ kind: 'hurt', pips: this.pips, by });
    if (this.stateNow === 'rattle' && this.target) this.pending.push({ kind: 'rattle_end', at: [...this.target], why: 'hurt' });
    if (this.pips <= 0) {
      this.setState('out');
      this.pending.push({ kind: 'out', by });
      return true;
    }
    this.afterHurt = !this.leg ? 'resume' : this.stateNow === 'back' ? 'back' : 'turn';
    this.hurtT = 0;
    this.setState('hurt');
    return true;
  }

  /** A guard came within `ALLY.bolt` m while she rattles: she runs back now. */
  guardNear(): void {
    if (this.stateNow !== 'rattle' || !this.target) return;
    this.pending.push({ kind: 'rattle_end', at: [...this.target], why: 'guard' });
    this.turnBack();
  }

  private setState(s: AllyState): void {
    if (s === this.stateNow) return;
    this.pending.push({ kind: 'state', from: this.stateNow, to: s });
    this.stateNow = s;
  }

  private turnBack(): void {
    const pts = this.leg ? this.leg.pts.slice(0, Math.max(1, this.leg.i)).reverse() : [];
    // From where she stands back through her breadcrumbs to where she left the trail.
    this.leg = { pts: [[...this.pos], ...pts], i: 1 };
    this.setState('back');
    this.pending.push({ kind: 'back' });
  }

  /** Runs along the leg at the run speed; true when its last point is reached. */
  private run(dt: number): boolean {
    const leg = this.leg;
    if (!leg) return true;
    let left = ALLY.distract.speed * dt;
    while (left > 0 && leg.i < leg.pts.length) {
      const to = leg.pts[leg.i] as Vec3Tuple;
      const d = flat(this.pos, to);
      if (d > 1e-4) this.yaw = Math.atan2(to[0] - this.pos[0], to[2] - this.pos[2]);
      if (d <= left) {
        this.pos = [to[0], to[1], to[2]];
        left -= d;
        leg.i++;
      } else {
        const k = left / d;
        const x = this.pos[0] + (to[0] - this.pos[0]) * k;
        const z = this.pos[2] + (to[2] - this.pos[2]) * k;
        const lin = this.pos[1] + (to[1] - this.pos[1]) * k;
        const y = this.world.ground(x, z, Math.max(lin, this.pos[1]) + 0.1);
        this.pos = [x, y ?? lin, z];
        left = 0;
      }
    }
    return leg.i >= leg.pts.length;
  }

  /** The sample the drawn body plays on a trip (a run, a stand, a rattle). */
  private sample(speed: number, payload: P | undefined): TrailSample<P> {
    const base = this.tripSample;
    const s: TrailSample<P> = { pos: [...this.pos], yaw: this.yaw, mode: 'ground', verb: 'walk', speed, sneak: false, sprint: speed > 1.2, tau: 0, s: 0, seg: base?.seg ?? 0 };
    if (payload !== undefined) s.payload = payload;
    return s;
  }

  /** One sim step after Haru's (`leader` recorded on the trail already by the owner). */
  step(dt: number, leader: LeaderFrame<P> | null): AllyOut<P> {
    this.clock += dt;
    const ev: AllyEvent[] = this.pending;
    this.pending = [];
    const payload = leader?.payload ?? this.lastOut?.sample.payload;
    let out: FollowerOut<P>;
    if (this.stateNow === 'out') {
      out = this.still(0, payload);
    } else if (this.away) {
      // Off the trail: the trip. The follower stands where she left it; its leader is kept current (no teleport later).
      if (leader) this.follower.setLeaderPos(leader.pos);
      let speed = 0;
      if (this.stateNow === 'hurt') {
        this.hurtT += dt;
        if (this.hurtT >= ALLY.hurt.seconds) {
          if (this.afterHurt === 'back') this.setState('back');
          else this.turnBack();
        }
      } else if (this.stateNow === 'go') {
        const before: Vec3Tuple = [...this.pos];
        const done = this.run(dt);
        speed = flat(before, this.pos) / Math.max(1e-6, dt);
        if (done && this.target) {
          this.setState('rattle');
          this.rattleT = 0;
          this.noiseT = 0;
          ev.push({ kind: 'rattle_start', at: [...this.target] });
          ev.push({ kind: 'rattle', at: [...this.target] });
        }
      } else if (this.stateNow === 'rattle' && this.target) {
        this.rattleT += dt;
        this.noiseT += dt;
        if (this.rattleT >= ALLY.distract.rattle - 1e-6) {
          ev.push({ kind: 'rattle_end', at: [...this.target], why: 'time' });
          this.turnBack();
        } else if (this.noiseT >= ALLY.distract.every - 1e-6) {
          this.noiseT = 0;
          ev.push({ kind: 'rattle', at: [...this.target] });
        }
      } else if (this.stateNow === 'back') {
        const before: Vec3Tuple = [...this.pos];
        const done = this.run(dt);
        speed = flat(before, this.pos) / Math.max(1e-6, dt);
        if (done) {
          this.leg = null;
          this.target = null;
          this.pos = [...this.follower.pos];
          ev.push({ kind: 'rejoin' });
          this.setState(this.order === 'wait' ? 'wait' : 'follow');
        }
      }
      out = this.still(speed, payload);
      if (this.stateNow === 'follow' || this.stateNow === 'wait') out = this.trail(dt, leader, ev);
    } else if (this.stateNow === 'hurt') {
      // Hurt on the trail: she flinches where she stands, then goes on.
      if (leader) this.follower.setLeaderPos(leader.pos);
      this.hurtT += dt;
      out = this.still(0, payload);
      if (this.hurtT >= ALLY.hurt.seconds) this.setState(this.order === 'wait' ? 'wait' : 'follow');
    } else {
      out = this.trail(dt, leader, ev);
    }
    ev.push(...this.pending);
    this.pending = [];
    return { ...out, ally: this.stateNow, order: this.order, pips: this.pips, allyEvents: ev };
  }

  /** Her follower's step (on the trail): its state becomes hers; a block calls once. */
  private trail(dt: number, leader: LeaderFrame<P> | null, ev: AllyEvent[]): FollowerOut<P> {
    const o = this.follower.step(dt, leader);
    // Her own events only: the follower's squeaks and barks (Kobu's) are not hers.
    o.events = o.events.filter((e) => e.kind === 'state');
    this.lastOut = o;
    this.tripSample = o.sample;
    this.pos = [...o.pos];
    this.yaw = o.yaw;
    // No path to Haru: a move she cannot make lies on his trail ahead of her (a climb, a high hop), even while he is still
    // within her follow gap (on top of the crate right over her): she waits and calls once.
    const tr = this.follower.trail;
    const cur = tr.at(this.follower.cursor).seg;
    // She walks on to where she can go no further, then stops there: the call comes once she stands at its foot (and stays
    // the one call while that move is still ahead of her, a creep closer included).
    const ahead = !o.hidden && tr.segments.some((g) => g.id > cur && !g.followable);
    const noPath = ahead && (o.rate === 0 || this.stateNow === 'blocked');
    // P5-090: the follower also stops at a jump Haru has not landed yet (its verdict is still open): that is a wait, not a
    // block (a fresh trail at a region arrival, Haru settling onto the floor right where she stands, must not call).
    const s: AllyState = o.state === 'hide' ? 'hide' : this.follower.halt ? 'wait' : (o.state === 'blocked' && ahead) || noPath ? 'blocked' : 'follow';
    if (s === 'blocked' && !this.called) {
      this.called = true;
      ev.push({ kind: 'call', at: [...o.pos] });
    }
    if (!ahead && o.state !== 'blocked') this.called = false;
    this.setState(s);
    return o;
  }

  /** A standing (or running, `speed`) out off the trail. */
  private still(speed: number, payload: P | undefined): FollowerOut<P> {
    const sample = this.sample(speed, payload);
    return { pos: [...this.pos], yaw: this.yaw, sample, state: 'wait', rate: speed > 0 ? 1 : 0, gap: 0, hidden: false, events: [] };
  }
}
