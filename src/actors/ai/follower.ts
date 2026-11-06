import type { Vec3Tuple } from '../../core/events';
import { wrapAngle } from './follow';

/**
 * Escort follower (P2-029, pure): Kobu follows Haru by replaying Haru's own motion. `Trail` records Haru's feet every sim
 * step he moves (position, heading, verb mode, speed, sneak and sprint, plus an opaque payload the drawn escort needs:
 * the climb surface, the balance line) and splits it into verb segments (walk, jump, climb, hang, squeeze, balance,
 * hide). `EscortFollower` moves a cursor along that trail in Haru's own time, so a climb, a squeeze or a jump plays back
 * with the same driven motion Haru made, 0.3 to 0.6 m behind him.
 *
 * Mentor 2026-10-08: Kobu cannot double jump, wall kick, swing, slide or launch, and only balances on wide pipes. A segment
 * he cannot do is `followable: false`: he waits at its start (state `blocked`) and rejoins the trail when Haru comes back
 * to him on the ground. A jump is only entered once it has landed (a jump still in the air may yet become a double jump).
 *
 * Rules (GAME.md M07): he freezes while Haru sneaks (a jump or a hang already started is finished first), moves again
 * when Haru stops sneaking, hides in the spot Haru hides in, squeaks when he is more than 3 m behind, and has a `stuck`
 * state (a glue trap) that only `free()` ends. Barks and squeaks come out as `FollowerEvent`s for the owner to play.
 */

export type TrailVerb = 'walk' | 'jump' | 'climb' | 'hang' | 'squeeze' | 'balance' | 'hide';

/** The leader (Haru) this step, as the recorder and the follower read it. */
export interface LeaderFrame<P = unknown> {
  pos: Vec3Tuple;
  yaw: number;
  /** The player's verb mode (`PlayerMode`: ground, air, climb, hang, mantle, squeeze, gnaw, hide, balance). */
  mode: string;
  /** Horizontal speed (m/s). */
  speed: number;
  sneaking: boolean;
  sprinting: boolean;
  /** Air jumps left: a drop from 1 to 0 in the air is a double jump. */
  airJumps: number;
  /** Tucked into a hide spot. */
  hidden: boolean;
  /** Radius (m) of the balance line he is on, else null. */
  lineRadius?: number | null;
  payload?: P;
}

export interface TrailSample<P = unknown> {
  pos: Vec3Tuple;
  yaw: number;
  mode: string;
  verb: TrailVerb;
  speed: number;
  sneak: boolean;
  sprint: boolean;
  /** Trail time (s): only time Haru moved counts, so a long stand still is not replayed. */
  tau: number;
  /** Arc length (m) from the trail's first sample. */
  s: number;
  /** Id of the segment the sample belongs to. */
  seg: number;
  payload?: P;
}

export interface TrailSegment {
  id: number;
  verb: TrailVerb;
  /** Absolute index of its first and last sample. */
  first: number;
  last: number;
  /** Haru is still doing it (its last sample is the trail's end). */
  open: boolean;
  /** Kobu can do it (no double jump, a wide enough line, a known mode). */
  followable: boolean;
  /** Why it is not followable. */
  why?: string;
}

export const ESCORT = {
  /** He walks on when the trail between him and Haru is longer than this (m)... */
  goGap: 0.6,
  /** ...and stops when it is shorter than this (m): he waits 0.3 to 0.6 m behind. */
  stopGap: 0.4,
  /** Never closer than this along the trail (m), except to hide with Haru. */
  minGap: 0.3,
  /**
   * Keeping the gap: while he walks the playback rate is 1 + `gain` x (gap - `hold`), between `minRate` and `maxRate`
   * (`maxVerb` in a climb, a squeeze or on a line), so he settles `hold` m behind and catches up at a trot.
   */
  hold: 0.5,
  gain: 1.2,
  minRate: 0.8,
  maxRate: 1.6,
  maxVerb: 1.15,
  /** How fast the playback rate changes (per second): starting and stopping. */
  accel: 5,
  decel: 8,
  /** Left behind: over this gap (m) he squeaks every `squeakEvery` s (the first after `squeakFirst` s). */
  behind: 3,
  squeakEvery: 4,
  squeakFirst: 1,
  /** Stuck (a glue trap): he squeaks every `stuckEvery` s while Haru is further than `stuckQuiet` m. */
  stuckEvery: 5,
  stuckQuiet: 0.8,
  /** Hiding: he tucks in once he is this close (m along the trail) to Haru's hide spot. */
  hideReach: 0.14,
  /** How far short of Haru's spot he stops (m), and where he tucks in: beside Haru (`hideSide` m to Haru's left, `hideBack` m back). */
  hideGap: 0.07,
  hideSide: 0.085,
  hideBack: 0.02,
  /** How fast (1/s) he slides into and out of the place beside Haru. */
  hideEase: 6,
  /** The thinnest balance line he walks (m radius): the wet pipe (3 cm) yes, the LED string (3 mm) no. */
  minLineRadius: 0.01,
  /** Shortcuts: a later walk sample within this distance (m, 3 cm up or down) and at least `loopMin` m on along the trail. */
  shortcut: 0.06,
  loopMin: 0.4,
  /** Blocked before a segment he cannot do: Haru back within this distance (m) on the ground rejoins him. */
  rejoin: 0.4,
  /** A leader step longer than this (m) is a teleport (a respawn): the escort is put back with him. */
  teleport: 1.0,
  /** Samples closer than this (m) and turned less than `still` rad are a stand still (not recorded). */
  stillMove: 0.0015,
  stillTurn: 0.01,
  /** Walking speed (m/s) of the straight joins (a spawn, a rejoin). */
  joinSpeed: 0.9,
  /** Bark cool downs (s): any bark, the same bark again. */
  barkGap: 3,
  barkSame: 8,
  /** Most trail kept (samples, 60 s at 60 Hz). */
  maxSamples: 3600,
  /**
   * P2-030: he has no collider, so Haru closer than `personal` (m, feet to feet) nudges him aside (at most `sideMax` m off
   * his trail, easing at `sideEase` 1/s); once Haru is `personal` x `sideBack` away he walks back onto his trail.
   */
  personal: 0.13,
  sideMax: 0.16,
  sideEase: 9,
  sideBack: 1.6,
  /** P2-030: after a teleport he is put this far (m) behind Haru (where the owner's `place` hook finds room), not on him. */
  teleportBack: 0.35,
  /**
   * P2-030: on a walk he also stops when Haru is this close in a straight line (m, feet to feet), whatever the trail says:
   * a trail that loops back (Haru turned round at a spot) is long while she stands right in front of his nose.
   */
  nearStop: 0.27,
} as const;

/**
 * P2-030: the owner's world checks (the follower is pure). `place(leader, want)` returns where he can stand near `want`
 * (behind Haru after a teleport), or null for Haru's own spot; `free(from, to)` says whether he may step from `from` to
 * `to` (no wall between, floor under it at the same height): a sidestep away from Haru only goes where it is free.
 */
export interface FollowerWorld {
  place?(leader: Vec3Tuple, want: Vec3Tuple): Vec3Tuple | null;
  free?(from: Vec3Tuple, to: Vec3Tuple): boolean;
}

const DT_JOIN = 1 / 60;

/**
 * P3-016: what a follower can do, applied as the trail is recorded. Kobu (`KOBU_RULES`) climbs, hangs and balances on wide
 * lines and takes any single jump; the pups (`PUP_RULES` in `actors/pup/pupLine.ts`) only walk, squeeze and hop.
 */
export interface TrailRules {
  /** Climb, hang and mantle segments. */
  climb: boolean;
  /** Balance lines at all, and the thinnest one (m radius). */
  balance: boolean;
  minLineRadius: number;
  /**
   * A jump (or a drop) is followable only when it lands at most `hopUp` m above its take off, at most `hopDown` m below it
   * and `hopFar` m away on the floor, and the move after it is on the ground (a walk, a squeeze, a hide). Null: any jump.
   */
  hopUp: number | null;
  hopDown: number | null;
  hopFar: number | null;
  /** P4-011: squeeze gaps (default true; the kitten cannot). */
  squeeze?: boolean;
  /**
   * P5-024: a gutter slide (a `slide` mode run, M38's drain channel) is followed as a walk down it, in Haru's time (default
   * false: Kobu and the pups cannot slide, mentor 2026-10-08; Ginko can).
   */
  slide?: boolean;
}

export const KOBU_RULES: TrailRules = { climb: true, balance: true, minLineRadius: ESCORT.minLineRadius, hopUp: null, hopDown: null, hopFar: null };

/** P3-016: the escort follower's behaviour switches (Kobu: all on; the pups: no freeze on a sneak, no tuck in with Haru). */
export interface FollowerOptions {
  rules?: TrailRules;
  /** P4-011: the gap and speed numbers (default Kobu's `ESCORT`): the kitten keeps further back and never goes over 1.1 m/s. */
  tune?: Partial<FollowerTune>;
  /** Freeze while the leader sneaks (Kobu). Default true. */
  freezeOnSneak?: boolean;
  /** Tuck into the leader's hide spot (Kobu). Default true. */
  hideWithLeader?: boolean;
}

/**
 * P4-011: the numbers a follower may change (`FollowerOptions.tune`), Kobu's are `ESCORT`'s. `maxSpeed` caps how fast he
 * moves along the trail (m/s of trail, Infinity: no cap): over it he falls behind Haru.
 */
export interface FollowerTune {
  /** Fastest playback on a walk (x the leader's own pace there): a slow stretch of his trail (a corner) is caught up at this. */
  maxRate: number;
  /** P5-023: how hard the playback rate pulls the gap back to `hold` (rate 1 + gain x (gap - hold)); Kobu's `ESCORT.gain`. */
  gain: number;
  goGap: number;
  stopGap: number;
  minGap: number;
  hold: number;
  behind: number;
  maxSpeed: number;
  hideReach: number;
  hideGap: number;
  hideSide: number;
  hideBack: number;
}

const tuneOf = (t: Partial<FollowerTune> = {}): FollowerTune => ({
  maxRate: ESCORT.maxRate,
  gain: ESCORT.gain,
  goGap: ESCORT.goGap,
  stopGap: ESCORT.stopGap,
  minGap: ESCORT.minGap,
  hold: ESCORT.hold,
  behind: ESCORT.behind,
  maxSpeed: Infinity,
  hideReach: ESCORT.hideReach,
  hideGap: ESCORT.hideGap,
  hideSide: ESCORT.hideSide,
  hideBack: ESCORT.hideBack,
  ...t,
});

/** P2-030: a sidestep only off a walk sample (never in a climb, a squeeze, a jump or on a line). */
const tr0Walk = (v: TrailVerb): boolean => v === 'walk';

export function verbOf(mode: string): TrailVerb | null {
  switch (mode) {
    case 'ground':
    case 'gnaw':
      return 'walk';
    case 'air':
      return 'jump';
    case 'climb':
      return 'climb';
    case 'hang':
    case 'mantle':
      return 'hang';
    case 'squeeze':
      return 'squeeze';
    case 'balance':
      return 'balance';
    case 'hide':
      return 'hide';
    default:
      return null;
  }
}

const dist3 = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** Haru's recorded trail: samples (one per moving sim step) split into verb segments. */
export class Trail<P = unknown> {
  private list: TrailSample<P>[] = [];
  /** Absolute index of `list[0]`. */
  private base = 0;
  readonly segments: TrailSegment[] = [];
  private nextSeg = 0;
  /** Air jumps left when the open jump segment started. */
  private jumpsAtTakeoff = 1;
  /** P3-016: feet at the open jump's take off (the hop rules measure the landing from here). */
  private takeoff: Vec3Tuple = [0, 0, 0];

  constructor(readonly rules: TrailRules = KOBU_RULES) {}

  get first(): number {
    return this.base;
  }
  /** One past the absolute index of the last sample. */
  get end(): number {
    return this.base + this.list.length;
  }
  get length(): number {
    return this.list.length;
  }
  at(i: number): TrailSample<P> {
    const s = this.list[i - this.base];
    if (!s) throw new Error(`trail sample ${i} is not kept (${this.base}..${this.end - 1})`);
    return s;
  }
  get last(): TrailSample<P> | null {
    return this.list[this.list.length - 1] ?? null;
  }
  segment(id: number): TrailSegment | null {
    for (const s of this.segments) if (s.id === id) return s;
    return null;
  }

  /** Starts over with one sample at `pos` (a spawn, a rejoin, a teleport). */
  reset(pos: Vec3Tuple, yaw: number, payload?: P): void {
    this.list = [];
    this.base = 0;
    this.segments.length = 0;
    this.nextSeg = 0;
    this.leaderSeen = false;
    this.add({ pos: [...pos], yaw, mode: 'ground', verb: 'walk', speed: 0, sneak: false, sprint: false, tau: 0, s: 0, seg: this.open('walk', true), ...(payload !== undefined ? { payload } : {}) });
  }

  /** A straight walk from `from` to `to` (a spawn or a rejoin): samples at the join speed, all one walk segment. */
  join(from: Vec3Tuple, to: Vec3Tuple, payload?: P): void {
    const yaw = Math.atan2(to[0] - from[0], to[2] - from[2]);
    this.reset(from, yaw, payload);
    const d = dist3(from, to);
    const step = ESCORT.joinSpeed * DT_JOIN;
    const n = Math.ceil(d / step);
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const pos: Vec3Tuple = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t];
      this.record({ pos, yaw, mode: 'ground', speed: ESCORT.joinSpeed, sneaking: false, sprinting: false, airJumps: 1, hidden: false, ...(payload !== undefined ? { payload } : {}) }, DT_JOIN);
    }
    this.leaderSeen = false;
  }

  /**
   * P5-090: whether a leader step was recorded since the last reset or join. Until then the trail's last sample is the
   * follower's own spot (a spawn, a rejoin), not where the leader took off from.
   */
  private leaderSeen = false;

  private add(s: TrailSample<P>): void {
    this.list.push(s);
  }

  private open(verb: TrailVerb, followable: boolean, why?: string): number {
    const cur = this.segments[this.segments.length - 1];
    if (cur) cur.open = false;
    const id = this.nextSeg++;
    const idx = this.end;
    this.segments.push({ id, verb, first: idx, last: idx, open: true, followable, ...(why ? { why } : {}) });
    return id;
  }

  /**
   * Records the leader's step. Returns false when nothing was added (he stood still in the same verb). A verb change opens
   * a new segment; a double jump, a thin line or an unknown mode marks its segment as one Kobu cannot follow.
   */
  record(f: LeaderFrame<P>, dt: number): boolean {
    const verb = verbOf(f.mode) ?? (f.mode === 'slide' && this.rules.slide === true ? 'walk' : null);
    const last = this.last;
    const cur = this.segments[this.segments.length - 1];
    if (last && cur && verb === cur.verb) {
      const moved = dist3(f.pos, last.pos);
      if (moved < ESCORT.stillMove && Math.abs(wrapAngle(f.yaw - last.yaw)) < ESCORT.stillTurn && !(verb === 'jump' && f.airJumps < this.jumpsAtTakeoff)) return false;
    }
    let segId: number;
    if (!cur || verb === null || verb !== cur.verb || !cur.open) {
      if (cur && cur.open && cur.verb === 'jump' && cur.followable) this.closeHop(cur, f.pos, verb);
      if (verb === 'jump') {
        this.jumpsAtTakeoff = Math.max(f.airJumps, 1);
        // P5-090: a jump already under way at a spawn (Haru settling onto the floor at a region arrival) takes off where he
        // was first seen, not from the follower's own spot (that made a 0.9 m hop "too far").
        this.takeoff = last && this.leaderSeen ? [...last.pos] : [...f.pos];
      }
      const why = verb === null ? `mode ${f.mode}` : this.cannot(verb, f);
      segId = this.open(verb ?? 'walk', why === undefined, why);
    } else segId = cur.id;
    const seg = this.segments[this.segments.length - 1] as TrailSegment;
    if (verb === 'jump' && f.airJumps < this.jumpsAtTakeoff && seg.followable) {
      seg.followable = false;
      seg.why = 'double jump';
    }
    const tau = last ? last.tau + dt : 0;
    const s = last ? last.s + dist3(f.pos, last.pos) : 0;
    this.add({ pos: [f.pos[0], f.pos[1], f.pos[2]], yaw: f.yaw, mode: f.mode, verb: seg.verb, speed: f.speed, sneak: f.sneaking, sprint: f.sprinting, tau, s, seg: segId, ...(f.payload !== undefined ? { payload: f.payload } : {}) });
    seg.last = this.end - 1;
    this.leaderSeen = true;
    // Keep the trail bounded: drop the oldest samples (the follower trims behind itself first).
    if (this.list.length > ESCORT.maxSamples) this.trimBefore(this.end - ESCORT.maxSamples);
    return true;
  }

  /** P3-016: why the rules forbid a verb (a climb, a line), or undefined when it may be followed. */
  private cannot(verb: TrailVerb, f: LeaderFrame<P>): string | undefined {
    const r = this.rules;
    if ((verb === 'climb' || verb === 'hang') && !r.climb) return 'no climb';
    if (verb === 'squeeze' && r.squeeze === false) return 'no squeeze';
    if (verb === 'balance') {
      if (!r.balance) return 'no balance';
      if ((f.lineRadius ?? 0) < r.minLineRadius) return 'thin line';
    }
    return undefined;
  }

  /** P3-016: a jump closes (it landed at `at`, the next move is `next`): the hop rules may mark it unfollowable. */
  private closeHop(seg: TrailSegment, at: Vec3Tuple, next: TrailVerb | null): void {
    const r = this.rules;
    if (r.hopUp === null && r.hopDown === null && r.hopFar === null) return;
    const rise = at[1] - this.takeoff[1];
    let why: string | undefined;
    if (next !== 'walk' && next !== 'squeeze' && next !== 'hide') why = 'no landing';
    else if (r.hopUp !== null && rise > r.hopUp + 0.005) why = 'too high';
    else if (r.hopDown !== null && -rise > r.hopDown + 0.005) why = 'too far down';
    else if (r.hopFar !== null && flat(at, this.takeoff) > r.hopFar) why = 'too far';
    if (why) {
      seg.followable = false;
      seg.why = why;
    }
  }

  /**
   * P3-016: appends another trail from its absolute index `from` on (a pup in the line left it: the one behind it takes
   * over its way to the pup ahead). Times and arc lengths continue this trail's; segments keep the source's verdicts.
   */
  appendFrom(src: Trail<P>, from: number): void {
    let srcSeg = -1;
    for (let i = Math.max(from, src.first); i < src.end; i++) {
      const s = src.at(i);
      const last = this.last;
      const prev = i > Math.max(from, src.first) ? src.at(i - 1) : null;
      const dtau = prev ? Math.max(0, s.tau - prev.tau) : DT_JOIN;
      const cur = this.segments[this.segments.length - 1];
      let segId: number;
      if (s.seg !== srcSeg || !cur || cur.verb !== s.verb || !cur.open) {
        const ss = src.segment(s.seg);
        const ok = ss?.followable ?? true;
        // The first sample carries on the open segment it matches (the same walk), else a new one opens.
        if (srcSeg === -1 && cur && cur.open && cur.verb === s.verb && cur.followable === ok && s.verb !== 'jump') segId = cur.id;
        else segId = this.open(s.verb, ok, ss?.why);
        srcSeg = s.seg;
      } else segId = cur.id;
      this.add({ ...s, pos: [s.pos[0], s.pos[1], s.pos[2]], tau: (last?.tau ?? 0) + dtau, s: (last?.s ?? 0) + (last ? dist3(s.pos, last.pos) : 0), seg: segId });
      (this.segments[this.segments.length - 1] as TrailSegment).last = this.end - 1;
    }
    // The open state of the source's last segment carries over (its jump's take off for the hop rules).
    this.jumpsAtTakeoff = src.jumpsAtTakeoff;
    this.takeoff = [...src.takeoff];
    const tail = this.segments[this.segments.length - 1];
    const srcTail = src.segments[src.segments.length - 1];
    if (tail && srcTail) tail.open = srcTail.open;
    if (this.list.length > ESCORT.maxSamples) this.trimBefore(this.end - ESCORT.maxSamples);
  }

  /** Drops samples before absolute index `i` (and segments that end before it). */
  trimBefore(i: number): void {
    const n = Math.min(this.list.length - 1, i - this.base);
    if (n <= 0) return;
    this.list.splice(0, n);
    this.base += n;
    while (this.segments.length > 1 && (this.segments[0] as TrailSegment).last < this.base) this.segments.shift();
    const head = this.segments[0];
    if (head && head.first < this.base) head.first = this.base;
  }
}

export type EscortState = 'follow' | 'wait' | 'freeze' | 'hide' | 'stuck' | 'blocked';
/** The barks an escort says itself (`escort:bark`): a mission file names them `<prefix>_bark_<who>_<state>`. */
export const ESCORT_BARKS = ['follow', 'freeze', 'left_behind', 'spotted', 'stuck', 'happy'] as const;
export type EscortBark = (typeof ESCORT_BARKS)[number];

export type FollowerEvent =
  | { kind: 'state'; from: EscortState; to: EscortState }
  | { kind: 'squeak'; reason: 'behind' | 'stuck' }
  | { kind: 'bark'; bark: EscortBark };

export interface FollowerOut<P = unknown> {
  pos: Vec3Tuple;
  yaw: number;
  /** The sample he is replaying (verb, mode, sneak ...) and its payload. */
  sample: TrailSample<P>;
  state: EscortState;
  /** Playback rate this step (0 standing, 1 Haru's pace). */
  rate: number;
  /** Trail length (m) between him and Haru. */
  gap: number;
  /** Tucked into Haru's hide spot. */
  hidden: boolean;
  events: FollowerEvent[];
}

/** Moves Kobu along Haru's trail. Call `step` once per sim step after Haru moved. */
export class EscortFollower<P = unknown> {
  readonly trail: Trail<P>;
  /** P3-016: behaviour switches (`FollowerOptions`). */
  private readonly freezeOnSneak: boolean;
  /** Tuck into the leader's hide spot (P4-011: the kitten turns it on only when it was within 1 m as he hid). */
  hideWithLeader: boolean;
  /** P4-011: the gap and speed numbers. */
  readonly T: FollowerTune;
  /**
   * P3-016: held where he is (a pup told to sit and wait): he stops as on a freeze (a jump or a hang already started is
   * finished first) and reports `wait`; the trail keeps recording, so he walks it once let go.
   */
  halt = false;
  /**
   * P3-031: he stops on a walk when the one he follows is this close in a straight line (m, feet to feet; Kobu's
   * `ESCORT.nearStop`). The group escort's front pup keeps further back from Haru, whose tail lies over a closer pup.
   */
  nearStop: number = ESCORT.nearStop;
  /**
   * P6-019: he stands on a belt that moves this fast (m/s; 0: no belt): he goes along the trail at least this fast, whatever his
   * own gap says and also told to wait (a sat rat is carried), up to the trail's `minGap` short of the one ahead. His own walk
   * rate stays what it was, so a carried rat stands or sits while it rides.
   */
  carry = 0;
  /** Cursor in trail time (s) and the absolute index of the sample at or before it. */
  private tau = 0;
  private idx = 0;
  private rate = 0;
  private moving = false;
  private tucked = false;
  private stateNow: EscortState = 'wait';
  private behindT = 0;
  private squeakT = 0;
  private stuckT = 0;
  private wasBehind = false;
  private freezeBarked = false;
  private clock = 0;
  private lastBark = -Infinity;
  private readonly barkAt = new Map<EscortBark, number>();
  private lastLeader: Vec3Tuple | null = null;
  private stuck = false;
  private shortcutT = 0;
  private outPos: Vec3Tuple = [0, 0, 0];
  private outYaw = 0;
  private pendingStart = false;
  /** Sideways offset (x, z) from the trail while tucked in beside Haru. */
  private readonly tuck: [number, number] = [0, 0];
  /** P2-030: the sidestep (x, z) out of Haru's way (he has no collider). */
  private readonly side: [number, number] = [0, 0];
  /** P2-030: world checks for the teleport placement and the sidestep (none: Haru's spot, no sidestep checks). */
  world: FollowerWorld = {};

  constructor(o: FollowerOptions = {}) {
    this.trail = new Trail<P>(o.rules ?? KOBU_RULES);
    this.freezeOnSneak = o.freezeOnSneak ?? true;
    this.hideWithLeader = o.hideWithLeader ?? true;
    this.T = tuneOf(o.tune);
  }

  /**
   * P3-016: the leader changed (a pup ahead left the line, the one behind now follows the pup ahead of it): its position
   * is the last seen one, so the jump to it is not taken for a teleport.
   */
  setLeaderPos(pos: Vec3Tuple): void {
    this.lastLeader = [...pos];
  }

  /** Starts at `pos` with a straight walk to the leader (a spawn). `stuck` starts him in a trap. */
  start(pos: Vec3Tuple, yaw: number, leader: Vec3Tuple | null, o: { stuck?: boolean; payload?: P } = {}): void {
    if (leader && flat(pos, leader) > 0.02 && Math.abs(pos[1] - leader[1]) < 0.1) this.trail.join(pos, leader, o.payload);
    else this.trail.reset(pos, yaw, o.payload);
    this.cursorTo(this.trail.first);
    this.outPos = [...pos];
    this.outYaw = yaw;
    this.rate = 0;
    this.moving = false;
    this.tucked = false;
    this.stuck = o.stuck === true;
    this.stuckT = ESCORT.stuckEvery - 1;
    this.stateNow = this.stuck ? 'stuck' : 'wait';
    this.lastLeader = leader ? [...leader] : null;
    this.pendingStart = !this.stuck;
  }

  /** A trap holds him (until `free`). */
  stick(): void {
    this.stuck = true;
    this.rate = 0;
    this.moving = false;
    this.stuckT = ESCORT.stuckEvery - 1;
  }

  /** Freed from a trap: he walks to the leader from where he is. */
  free(leader: Vec3Tuple | null): void {
    if (!this.stuck) return;
    this.stuck = false;
    this.pendingStart = true;
    if (leader) this.rejoin(leader);
  }

  /** P6-051: no "wait for me" bark for this start (a rescued rat's thanks is on stage). */
  quietStart(): void {
    this.pendingStart = false;
  }

  /** P4-011: starts over from where he is with a straight walk to the leader (the kitten fetched after it was left behind). */
  regather(leader: Vec3Tuple): void {
    this.rejoin(leader);
    this.lastLeader = [...leader];
  }

  get isStuck(): boolean {
    return this.stuck;
  }

  get state(): EscortState {
    return this.stateNow;
  }

  /** Where he is (the last step's position) and his heading. */
  get pos(): Vec3Tuple {
    return this.outPos;
  }
  get yaw(): number {
    return this.outYaw;
  }

  /** Absolute index of the sample he is on (tests). */
  get cursor(): number {
    return this.idx;
  }

  private cursorTo(i: number): void {
    this.idx = i;
    this.tau = this.trail.at(i).tau;
  }

  private rejoin(leader: Vec3Tuple): void {
    this.trail.join(this.outPos, leader, this.trail.last?.payload);
    this.cursorTo(this.trail.first);
  }

  /** Trail length (m) from the cursor to the trail's end, plus the leader's distance past that end. */
  private gapTo(leader: Vec3Tuple): number {
    const last = this.trail.last;
    if (!last) return 0;
    return Math.max(0, last.s - this.arcAt()) + flat(last.pos, leader);
  }

  private arcAt(): number {
    const a = this.trail.at(this.idx);
    if (this.idx + 1 >= this.trail.end) return a.s;
    const b = this.trail.at(this.idx + 1);
    const t = b.tau > a.tau ? (this.tau - a.tau) / (b.tau - a.tau) : 0;
    return a.s + (b.s - a.s) * Math.min(1, Math.max(0, t));
  }

  /** The trail time of the farthest point he may reach now: before a segment he cannot (yet) enter. */
  private limitTau(): number {
    const tr = this.trail;
    const cur = tr.at(this.idx).seg;
    for (const seg of tr.segments) {
      if (seg.id <= cur) continue;
      const enter = seg.followable && !(seg.verb === 'jump' && seg.open);
      if (!enter) return seg.first > tr.first ? tr.at(seg.first - 1).tau : tr.at(tr.first).tau;
    }
    return (tr.last as TrailSample<P>).tau;
  }

  /** Trail time at which he would be `gap` m (arc) short of the trail's end. */
  private tauShortOf(gap: number): number {
    const tr = this.trail;
    const last = tr.last as TrailSample<P>;
    const want = last.s - gap;
    if (want <= tr.at(this.idx).s) return this.tau;
    let i = tr.end - 1;
    while (i > this.idx && tr.at(i - 1).s > want) i--;
    const b = tr.at(i);
    const a = tr.at(Math.max(this.idx, i - 1));
    if (b.s <= a.s) return b.tau;
    const t = (want - a.s) / (b.s - a.s);
    return a.tau + (b.tau - a.tau) * Math.min(1, Math.max(0, t));
  }

  /** P4-011: trail time `d` m over the ground (horizontal) on from where he is (the trail's end when it is shorter). */
  private tauAtFlat(d: number): number {
    const tr = this.trail;
    let left = d;
    let from: Vec3Tuple = this.outPos;
    let fromTau = this.tau;
    for (let i = this.idx + 1; i < tr.end; i++) {
      const b = tr.at(i);
      if (b.tau <= fromTau) continue;
      const step = flat(from, b.pos);
      if (step >= left) return fromTau + (b.tau - fromTau) * (step > 1e-9 ? left / step : 1);
      left -= step;
      from = b.pos;
      fromTau = b.tau;
    }
    return (tr.last as TrailSample<P>).tau;
  }

  /** Moves the cursor to trail time `tau` (forward only) and returns the interpolated pose. */
  private advance(tau: number): void {
    const tr = this.trail;
    this.tau = Math.max(this.tau, tau);
    while (this.idx + 1 < tr.end && tr.at(this.idx + 1).tau <= this.tau) this.idx++;
    const a = tr.at(this.idx);
    if (this.idx + 1 >= tr.end) {
      this.tau = a.tau;
      this.outPos = [...a.pos];
      this.outYaw = a.yaw;
      return;
    }
    const b = tr.at(this.idx + 1);
    const t = b.tau > a.tau ? Math.min(1, Math.max(0, (this.tau - a.tau) / (b.tau - a.tau))) : 0;
    this.outPos = [a.pos[0] + (b.pos[0] - a.pos[0]) * t, a.pos[1] + (b.pos[1] - a.pos[1]) * t, a.pos[2] + (b.pos[2] - a.pos[2]) * t];
    this.outYaw = wrapAngle(a.yaw + wrapAngle(b.yaw - a.yaw) * t);
  }

  /** A later walk sample right where he stands (Haru looped back over his own trail): skip the loop. */
  private shortcut(): void {
    const tr = this.trail;
    const here = tr.at(this.idx);
    if (here.verb !== 'walk') return;
    const s0 = this.arcAt();
    const endS = (tr.last as TrailSample<P>).s;
    let best = -1;
    for (let i = tr.end - 1; i > this.idx; i--) {
      const c = tr.at(i);
      if (c.s - s0 < ESCORT.loopMin) break;
      // Never onto the trail's last `stopGap` m (Haru pacing on the spot crosses Kobu's place: he would land on Haru).
      if (c.verb !== 'walk' || endS - c.s < this.T.stopGap) continue;
      if (flat(c.pos, this.outPos) <= ESCORT.shortcut && Math.abs(c.pos[1] - this.outPos[1]) < 0.03) {
        best = i;
        break;
      }
    }
    if (best > 0) this.cursorTo(best);
  }

  /** Says bark `b` unless a cool down holds it back; returns whether it was said. */
  private bark(b: EscortBark, events: FollowerEvent[]): boolean {
    const last = this.barkAt.get(b) ?? -Infinity;
    if (this.clock - this.lastBark < ESCORT.barkGap || this.clock - last < ESCORT.barkSame) return false;
    this.lastBark = this.clock;
    this.barkAt.set(b, this.clock);
    events.push({ kind: 'bark', bark: b });
    return true;
  }

  /** A bark from outside (a guard spotted him), under the same cool downs. Returns whether it is said. */
  barkNow(b: EscortBark): boolean {
    const ev: FollowerEvent[] = [];
    this.bark(b, ev);
    return ev.length > 0;
  }

  /** Playback rate that keeps him `hold` m behind (faster on the flat when far behind). */
  private paceFor(gap: number, verb: TrailVerb): number {
    const r = 1 + this.T.gain * (gap - this.T.hold);
    return Math.min(verb === 'walk' ? this.T.maxRate : ESCORT.maxVerb, Math.max(ESCORT.minRate, r));
  }

  /**
   * P2-030: he has no collider, so a Haru walking back into him would overlap: within `personal` m of her feet he is
   * nudged straight away from her (on the ground, not stuck, not tucked in), at most `sideMax` m off his trail and only
   * where the owner's `free` check allows; once she is `sideBack` x `personal` away he eases back onto his trail.
   */
  private stepAside(base: Vec3Tuple, leader: LeaderFrame<P> | null, dt: number): void {
    const k = 1 - Math.exp(-ESCORT.sideEase * dt);
    let tx = 0;
    let tz = 0;
    const can = !!leader && !this.stuck && !this.tucked && Math.abs(leader.pos[1] - base[1]) < 0.06 && verbOf(leader.mode) === 'walk' && tr0Walk(this.trail.at(this.idx).verb);
    if (can && leader) {
      const cx = base[0] + this.side[0];
      const cz = base[2] + this.side[1];
      const dx = cx - leader.pos[0];
      const dz = cz - leader.pos[2];
      const d = Math.hypot(dx, dz);
      if (d < ESCORT.personal) {
        // Away from her; standing exactly on him, to her left.
        const ux = d > 1e-4 ? dx / d : Math.cos(leader.yaw);
        const uz = d > 1e-4 ? dz / d : -Math.sin(leader.yaw);
        tx = this.side[0] + ux * (ESCORT.personal - d);
        tz = this.side[1] + uz * (ESCORT.personal - d);
        const len = Math.hypot(tx, tz);
        if (len > ESCORT.sideMax) {
          tx *= ESCORT.sideMax / len;
          tz *= ESCORT.sideMax / len;
        }
        const to: Vec3Tuple = [base[0] + tx, base[1], base[2] + tz];
        if (this.world.free && !this.world.free([cx, base[1], cz], to)) {
          tx = this.side[0];
          tz = this.side[1];
        }
      } else if (flat(base, leader.pos) < ESCORT.personal * ESCORT.sideBack) {
        // She is still close to his trail spot: he holds where he stepped to.
        tx = this.side[0];
        tz = this.side[1];
      }
    }
    this.side[0] += (tx - this.side[0]) * k;
    this.side[1] += (tz - this.side[1]) * k;
    if (Math.hypot(this.side[0], this.side[1]) < 1e-4) this.side[0] = this.side[1] = 0;
  }

  /** One sim step. `leader` is Haru this step (already recorded with `trail.record`), or null when there is none. */
  step(dt: number, leader: LeaderFrame<P> | null): FollowerOut<P> {
    this.clock += dt;
    const events: FollowerEvent[] = [];
    const tr = this.trail;
    // P5-023: a follower held off its trail for long (Ginko on a trip while Haru walked on) may find its spot trimmed off the
    // trail's front (it keeps `ESCORT.maxSamples`): it goes on from the oldest kept sample.
    if (this.idx < tr.first) this.cursorTo(tr.first);
    const from = this.stateNow;
    let next: EscortState = from;
    let gap = leader ? this.gapTo(leader.pos) : 0;

    // A teleport (a respawn, a checkpoint): he is put back with Haru.
    if (leader && this.lastLeader && dist3(leader.pos, this.lastLeader) > ESCORT.teleport && !this.stuck) {
      // P2-030: behind Haru where there is room (the owner's `place`), walking up to him; else on his spot as before.
      const want: Vec3Tuple = [leader.pos[0] - Math.sin(leader.yaw) * ESCORT.teleportBack, leader.pos[1], leader.pos[2] - Math.cos(leader.yaw) * ESCORT.teleportBack];
      const at = this.world.place?.(leader.pos, want) ?? null;
      if (at && flat(at, leader.pos) > 0.05) tr.join(at, leader.pos, leader.payload);
      else tr.reset(leader.pos, leader.yaw, leader.payload);
      this.side[0] = this.side[1] = 0;
      this.cursorTo(tr.first);
      this.advance(this.tau);
      this.rate = 0;
      this.moving = false;
      this.tucked = false;
      gap = 0;
    }
    this.lastLeader = leader ? [...leader.pos] : null;

    if (this.stuck || !leader) {
      this.rate = 0;
      next = this.stuck ? 'stuck' : 'wait';
      if (this.stuck && leader) {
        this.stuckT += dt;
        if (this.stuckT >= ESCORT.stuckEvery && flat(leader.pos, this.outPos) > ESCORT.stuckQuiet) {
          this.stuckT = 0;
          events.push({ kind: 'squeak', reason: 'stuck' });
          this.bark('stuck', events);
        }
      }
    } else {
      if (this.pendingStart) {
        this.pendingStart = false;
        this.bark('follow', events);
      }
      const here = tr.at(this.idx);
      const nextSample = this.idx + 1 < tr.end ? tr.at(this.idx + 1) : here;
      // Mid jump or hanging he finishes the move (no freezing in the air).
      const busy = (here.verb === 'jump' || here.verb === 'hang') && (nextSample.verb === 'jump' || nextSample.verb === 'hang') && this.idx + 1 < tr.end;
      const limit = this.limitTau();
      const blocked = !busy && this.tau >= limit - 1e-9 && limit < (tr.last as TrailSample<P>).tau;
      // Blocked before a move he cannot make: Haru coming back to him on the ground takes him along again.
      if (blocked && leader.mode === 'ground' && flat(leader.pos, this.outPos) <= ESCORT.rejoin && Math.abs(leader.pos[1] - this.outPos[1]) < 0.06) {
        this.rejoin(leader.pos);
        gap = this.gapTo(leader.pos);
      }
      const hideWanted = leader.hidden && this.hideWithLeader;
      const sneakFreeze = leader.sneaking && this.freezeOnSneak && !hideWanted;
      const freeze = (sneakFreeze || this.halt) && !busy;
      let target: number;
      let stopShort: number = this.T.minGap;
      if (busy) {
        target = 1;
        this.rate = Math.max(this.rate, 1);
      } else if (hideWanted) {
        stopShort = this.T.hideGap;
        this.moving = gap > this.T.hideReach;
        target = this.moving ? this.paceFor(gap, here.verb) : 0;
      } else if (freeze) {
        target = 0;
      } else {
        // In a climb or a squeeze he keeps going (no hanging on a ladder or lying in a slot because Haru stopped just past
        // it); only the trail's `minGap` short of Haru holds him there.
        const through = here.verb === 'climb' || here.verb === 'squeeze';
        const near = here.verb === 'walk' && leader.mode === 'ground' && dist3(this.outPos, leader.pos) < this.nearStop;
        // Right behind her while the trail says he is far back (she looped round to him): the loop is skipped, he starts
        // over from a straight trail to her (and so is caught up).
        if (near && gap > this.T.goGap && Math.abs(leader.pos[1] - this.outPos[1]) < 0.06) {
          this.rejoin(leader.pos);
          gap = this.gapTo(leader.pos);
        }
        if (this.tucked) this.moving = gap >= this.T.goGap;
        else if (through && gap > this.T.minGap + 0.02) this.moving = true;
        else if (this.moving && (gap <= this.T.stopGap || near)) this.moving = false;
        else if (!this.moving && gap >= this.T.goGap && !near) this.moving = true;
        target = this.moving ? this.paceFor(gap, here.verb) : 0;
        // Right at her: he stops at once (no slowing down into her).
        if (near) this.rate = 0;
      }
      const d = target - this.rate;
      this.rate += Math.max(-ESCORT.decel * dt, Math.min(ESCORT.accel * dt, d));
      if (this.rate < 1e-4) this.rate = 0;
      let want = this.tau + this.rate * dt;
      if (!busy) {
        const stop = Math.min(limit, Math.max(this.tau, this.tauShortOf(stopShort)));
        want = Math.min(want, stop);
        if (this.carry > 0) want = Math.max(want, Math.min(stop, this.tauAtFlat(this.carry * dt)));
      }
      // P4-011: never faster than `maxSpeed` over the ground (the kitten's 1.1 m/s): a faster leader leaves him behind. Over
      // the ground only: a hop's rise and fall take the leader's time.
      const tau0 = this.tau;
      const capped = Number.isFinite(this.T.maxSpeed);
      if (capped) want = Math.min(want, this.tauAtFlat(this.T.maxSpeed * dt));
      this.advance(want);
      // Capped, the rate is what it really moved at (else a stop from a high rate would slide on at the cap).
      if (capped && !busy && dt > 0) this.rate = Math.min(this.rate, Math.max(0, (this.tau - tau0) / dt));
      // Skip loops Haru made over his own trail (every 6th step, it scans the trail).
      this.shortcutT += 1;
      if (this.shortcutT >= 6 && !busy) {
        this.shortcutT = 0;
        this.shortcut();
      }
      gap = this.gapTo(leader.pos);
      // Hiding: tucked in once he reached Haru's spot; out again when Haru has left and walked on.
      if (hideWanted && gap <= this.T.hideReach + 0.02) this.tucked = true;
      else if (this.tucked && !hideWanted && gap >= this.T.goGap) this.tucked = false;
      const stillBlocked = !busy && this.tau >= this.limitTau() - 1e-9 && this.limitTau() < (tr.last as TrailSample<P>).tau;
      next = this.tucked ? 'hide' : freeze ? (sneakFreeze ? 'freeze' : 'wait') : stillBlocked ? 'blocked' : this.rate > 0 ? 'follow' : 'wait';
      // The freeze bark once per freeze (as soon as the cool downs let it).
      if (next === 'freeze' && !this.freezeBarked) this.freezeBarked = this.bark('freeze', events);
      if (next !== 'freeze') this.freezeBarked = false;
      // Left behind: a squeak (and now and then a bark) so Haru can find him.
      const behind = gap > this.T.behind;
      if (behind) {
        this.behindT += dt;
        this.squeakT += dt;
        if ((this.behindT >= ESCORT.squeakFirst && this.squeakT >= this.behindT) || this.squeakT >= ESCORT.squeakEvery) {
          this.squeakT = 0;
          events.push({ kind: 'squeak', reason: 'behind' });
          this.bark('left_behind', events);
        }
        this.wasBehind = true;
      } else {
        this.behindT = 0;
        this.squeakT = 0;
        if (this.wasBehind && gap < this.T.goGap + 0.2) {
          this.wasBehind = false;
          this.bark('happy', events);
        }
      }
      // Trim the trail behind him (keep a few samples for interpolation).
      if (this.idx - tr.first > 240) tr.trimBefore(this.idx - 4);
    }
    if (next !== from) events.unshift({ kind: 'state', from, to: next });
    this.stateNow = next;
    // Tucked in, he sits beside Haru (to his left, a little back) rather than in him; the offset eases in and out.
    let ox = 0;
    let oz = 0;
    if (this.tucked && leader) {
      const y = leader.yaw;
      ox = Math.cos(y) * this.T.hideSide - Math.sin(y) * this.T.hideBack + (leader.pos[0] - this.outPos[0]);
      oz = -Math.sin(y) * this.T.hideSide - Math.cos(y) * this.T.hideBack + (leader.pos[2] - this.outPos[2]);
    }
    const k = 1 - Math.exp(-ESCORT.hideEase * dt);
    this.tuck[0] += (ox - this.tuck[0]) * k;
    this.tuck[1] += (oz - this.tuck[1]) * k;
    const base: Vec3Tuple = [this.outPos[0] + this.tuck[0], this.outPos[1], this.outPos[2] + this.tuck[1]];
    this.stepAside(base, leader, dt);
    const pos: Vec3Tuple = [base[0] + this.side[0], base[1], base[2] + this.side[1]];
    return { pos, yaw: this.outYaw, sample: tr.at(this.idx), state: next, rate: this.rate, gap, hidden: this.tucked, events };
  }
}
