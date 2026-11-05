import type { Vec3Tuple } from '../../core/events';
import { THRESHOLDS } from './tuning';
import type { WorkSpec } from './humanWork';

/**
 * Human AI brain (pure state machine, GAME.md stealth model). It decides WHAT the guard does; the actor decides how
 * (navmesh path, turning, animation) and feeds the brain the detection meter. No three.js, no physics, no clock.
 *
 *   idle        stands at home (no route)
 *   patrol      walks the route, waits at each point and looks around
 *   suspicious  stops and turns toward the stimulus while the meter is between 0.3 and 0.6
 *   investigate walks to the last known position or noise point, then looks around for 3 s
 *   return      walks back to the route (or home), then resumes
 *   alert       meter full: runs after the rat (the actor turns that into a chase, a telegraphed stomp and a grab, `combat.ts`)
 *   search      lost the rat: walks to the 2 or 3 spots nearest the last known position (hide spots, corners) and looks around at each
 *
 * P3-009: a chore (`beginChore`, a spill of steel balls staff go to sweep up) is an `investigate` with its own stand spot,
 * facing and length: he walks to the spot, sweeps (`command.sweep`) instead of looking around, then returns ("swept").
 */
export type AiState = 'idle' | 'patrol' | 'suspicious' | 'investigate' | 'alert' | 'search' | 'return';

export const AI_STATES: readonly AiState[] = ['idle', 'patrol', 'suspicious', 'investigate', 'alert', 'search', 'return'];

/** One stop on a patrol route (world position, feet height). */
export interface RoutePoint {
  pos: Vec3Tuple;
  /** Seconds to stand here before moving on (default 3). */
  wait?: number;
  /** Look around while waiting (default true). */
  look?: boolean;
  /** Face this yaw while waiting (default: keep the arrival heading). */
  yaw?: number;
  /** P2B-031: what the place offers his idle layer while he waits here (a counter point to wipe, world meters). Never read by the brain. */
  idle?: { counter?: Vec3Tuple };
  /** P3-012: a job he does while he waits here (`humanWork.ts`: lay bait and spray it, look up at a lamp). Never read by the brain. */
  work?: WorkSpec;
}

export interface BrainConfig {
  route: RoutePoint[];
  /** `loop` goes 0..n-1 then back to 0, `pingpong` walks back along the route (default). */
  mode?: 'loop' | 'pingpong';
  /** Where an idle guard stands and where a route-less guard returns to. */
  home: { pos: Vec3Tuple; yaw: number };
  /** P2-033: this guard's own pace (Mori is slow and thorough); missing fields take `BRAIN`'s. */
  pace?: { lookAround?: number; searchDwell?: number; searchMax?: number };
  /**
   * P6-047: an alert guard who stands in front of a rat he sees but cannot get at (up on a counter, past a wall) for this many
   * seconds gives up the chase and goes back to work (`return`, reason `out_of_reach`). Off when missing (the raid men set it).
   */
  reachGiveUp?: number;
}

export const BRAIN = {
  /** Default wait at a route point (s). */
  defaultWait: 3,
  /** Look around at the end of an investigation (s). */
  lookAround: 3,
  /** A suspicious guard stays at least this long before he is satisfied (s). */
  suspiciousMin: 1.2,
  /** A suspicious guard is satisfied only when the meter is below the threshold by this much (hysteresis: a rat at the edge of his cone must not make him flicker). */
  calmMargin: 0.1,
  /** For this long after he calmed down, the meter must clear the suspicious threshold by `calmMargin` to make him suspicious again (s). */
  reArm: 3,
  /** A new stimulus farther than this from the investigation target retargets it (m). */
  retarget: 0.5,
  /** A chasing guard re-aims at the rat when it moved more than this from his goal (m). */
  chaseRetarget: 0.3,
  /** An alert guard that has not registered the rat for this long, and stands at the spot he last saw it, has lost it and starts searching (s). */
  loseAfter: 1.2,
  /** ... or has not registered it for this long wherever he is (a rat that vanished far from him), so he never chases a ghost forever (s). */
  loseMax: 4,
  /** Look around at each search spot (s). */
  searchDwell: 2,
  /** A search never lasts longer than this (s): about 10. */
  searchMax: 10,
  /** P3-009: a stimulus within this distance of a chore's spot (the spill) is part of it and does not end the chore (m). */
  choreKeep: 1.2,
} as const;

/**
 * P3-009: a chore a guard is sent on (sweeping up a spill): walk to `spot`, face `face`, do it for `seconds` (the actor
 * plays `command.sweep`), then back to work. `at` is what the chore is about (the spill's middle).
 */
export interface Chore {
  spot: Vec3Tuple;
  at: Vec3Tuple;
  face: number;
  seconds: number;
  /** P4-011: he only stands and looks at it (a kitten he saw): no sweep, and the chore ends with reason `looked`. */
  look?: boolean;
  /** P4-007: the reason of the transition it starts (default `curious` for a look, `spill` for a sweep): `bang` for a firecracker. */
  reason?: string;
}

/** What the actor tells the brain each step. */
export interface BrainSense {
  /** Detection meter, 0..1. */
  meter: number;
  /** Where the rat was last seen or heard (null once forgotten). */
  lastKnown: Vec3Tuple | null;
  /** Whether the last stimulus was a noise (reasons read "heard" instead of "seen"). */
  heard: boolean;
  /** Feet position of the guard. */
  pos: Vec3Tuple;
  /** The guard has reached the current goal (the end of its navmesh path). */
  arrived: boolean;
  /** Seconds since the rat was last registered (the meter's `unseenFor`). Missing counts as 0. */
  unseenFor?: number;
  /** Where to search once the rat is lost: asked once, when the search starts (hide spots and corners near the last known point, reachable only). */
  searchSpots?: () => Vec3Tuple[];
  /** P6-047: he stands as close as he can get and still sees the rat, but it is out of his reach (too high, walled off). */
  outOfReach?: boolean;
}

export interface Transition {
  from: AiState;
  to: AiState;
  reason: string;
}

/** What the guard should do right now. `goalSerial` changes whenever the goal changes (the actor then replans its path). */
export interface BrainCommand {
  state: AiState;
  /** Walk to this point (navmesh path), or null to stand still. */
  goal: Vec3Tuple | null;
  /** Yaw to face while standing (null keeps the heading). */
  face: number | null;
  /** The head sweeps left and right (waiting at a route point, the end of an investigation). */
  lookAround: boolean;
  /** Alert: run at the rat (the goal follows its last known position). */
  chase: boolean;
  /** The spot being searched (a noise point once he stands on it, a search spot), or null. A hidden rat within reach of it is found. */
  searchAt: Vec3Tuple | null;
  /** P3-009: standing at a chore's spot doing it (sweeping a spill). */
  sweep: boolean;
  goalSerial: number;
}

export class Brain {
  state: AiState;
  /** Seconds in the current state. */
  stateTime = 0;
  /** Seconds since he last calmed down from suspicious (the re-arm hysteresis). */
  private sinceCalm = Infinity;
  /** P6-047: seconds he has stood alert in front of a rat out of his reach (`BrainSense.outOfReach`). */
  private reachT = 0;
  /** Index of the route point being walked to (or waited at). */
  wp = 0;
  private dir = 1;
  /** Investigation target. */
  target: Vec3Tuple | null = null;
  /** Seconds waited at the current route point; null while walking to it. */
  private waited: number | null = null;
  /** Seconds of look around left to do at the end of an investigation; null while walking there. */
  private lookT: number | null = null;
  /** Search: the spots, the one being walked to, seconds left to look around there (null while walking), seconds searched, all visited. */
  private spots: Vec3Tuple[] = [];
  private spotIdx = 0;
  private dwell: number | null = null;
  private searchT = 0;
  private searchDone = false;
  /** Seconds a search may last (`BRAIN.searchMax`, longer for a scripted tip off). */
  private searchLimit: number;
  /** P3-009: the chore he is on (an `investigate` that sweeps instead of looking around), or null. */
  private chore: Chore | null = null;
  /** P2-033: the look around, search dwell and search length of this guard (`BrainConfig.pace` over `BRAIN`). */
  private readonly lookAroundT: number;
  private readonly searchDwellT: number;
  private readonly searchMaxT: number;
  readonly command: BrainCommand;
  private serial = 0;

  constructor(readonly cfg: BrainConfig) {
    this.lookAroundT = cfg.pace?.lookAround ?? BRAIN.lookAround;
    this.searchDwellT = cfg.pace?.searchDwell ?? BRAIN.searchDwell;
    this.searchMaxT = cfg.pace?.searchMax ?? BRAIN.searchMax;
    this.searchLimit = this.searchMaxT;
    this.state = cfg.route.length > 0 ? 'patrol' : 'idle';
    this.command = { state: this.state, goal: null, face: null, lookAround: false, chase: false, searchAt: null, sweep: false, goalSerial: 0 };
    this.enter(this.state, null, null);
  }

  /** P2B-031: the route point he is waiting at now (patrol, standing), or null. Read only. */
  get dwellPoint(): RoutePoint | null {
    return this.state === 'patrol' && this.waited !== null ? (this.point ?? null) : null;
  }

  private get point(): RoutePoint | undefined {
    return this.cfg.route[this.wp];
  }

  /**
   * P2-020: a new home (a bicycle patrol stepped off: home is beside his bike). A route-less guard walking home now walks
   * to the new one; an idle one faces its heading.
   */
  setHome(pos: Vec3Tuple, yaw: number): void {
    this.cfg.home = { pos: [pos[0], pos[1], pos[2]], yaw };
    if (this.cfg.route.length > 0) return;
    if (this.state === 'return') this.setGoal(this.cfg.home.pos);
    else if (this.state === 'idle') this.command.face = yaw;
  }

  /**
   * P4-030: a new route (a mission sends a man somewhere: M26's Mori out of the bath to his locker). A calm man (idle, on his
   * route or walking back to it) starts walking it from its first point at once; a suspicious, investigating, alert or
   * searching one keeps at it and walks the new route when he calms down.
   */
  setRoute(route: readonly RoutePoint[], mode?: 'loop' | 'pingpong'): void {
    this.cfg.route = route.map((r) => ({ ...r, pos: [r.pos[0], r.pos[1], r.pos[2]] as Vec3Tuple }));
    if (mode) this.cfg.mode = mode;
    this.wp = 0;
    this.dir = 1;
    if (this.state !== 'idle' && this.state !== 'patrol' && this.state !== 'return') return;
    const from = this.state;
    this.state = this.cfg.route.length > 0 ? 'patrol' : 'idle';
    this.stateTime = 0;
    // Not `from` 'return' into patrol: that starts the wait where he stands.
    this.enter(this.state, null, from === 'return' ? null : from);
  }

  /** Back to work after a catch nobody acted on (a region without a mission, a test): walks back to the route, calm. */
  standDown(): void {
    this.state = 'return';
    this.stateTime = 0;
    this.enter('return', null, 'alert');
  }

  /**
   * A tip off (a mission script, not a stimulus): go and search exactly these spots, as if he had lost the rat there. Returns the
   * transition, or null when he is already alert (a chase is not interrupted).
   */
  beginSearch(spots: readonly Vec3Tuple[], s: BrainSense, maxSeconds: number = this.searchMaxT): Transition | null {
    if (this.state === 'alert' || spots.length === 0) return null;
    const from = this.state;
    this.state = 'search';
    this.stateTime = 0;
    this.enter('search', { ...s, searchSpots: () => spots.map((p) => [...p] as Vec3Tuple) }, from);
    this.searchLimit = maxSeconds;
    return { from, to: 'search', reason: 'tipped' };
  }

  /**
   * P3-009: send him on a chore (sweep up a spill): an `investigate` that walks to `c.spot` and does the chore there for
   * `c.seconds` instead of looking around. Returns the transition (reason `spill`), or null when he is chasing or searching.
   */
  beginChore(c: Chore, s: BrainSense): Transition | null {
    if (this.state === 'alert' || this.state === 'search') return null;
    const from = this.state;
    this.state = 'investigate';
    this.stateTime = 0;
    this.enter('investigate', { ...s, lastKnown: [...c.spot] }, from);
    this.chore = { spot: [...c.spot], at: [...c.at], face: c.face, seconds: c.seconds, ...(c.look ? { look: true } : {}) };
    return { from, to: 'investigate', reason: c.reason ?? (c.look ? 'curious' : 'spill') };
  }

  /** P3-009: the chore he is on now (read only), or null. */
  get choreNow(): Readonly<Chore> | null {
    return this.chore;
  }

  /** Advances the brain. Returns the transition that happened this step (at most one), if any. */
  tick(dt: number, s: BrainSense): Transition | null {
    this.stateTime += dt;
    this.sinceCalm += dt;
    this.reachT = this.state === 'alert' && s.outOfReach === true ? this.reachT + dt : 0;
    const t = this.transition(s);
    if (t) {
      const from = this.state;
      this.state = t.to;
      this.stateTime = 0;
      this.enter(t.to, s, from);
      return { from, to: t.to, reason: t.reason };
    }
    this.run(dt, s);
    return null;
  }

  /** Meter escalation shared by every calm state. */
  private escalate(s: BrainSense): { to: AiState; reason: string } | null {
    if (s.meter >= THRESHOLDS.alert) return { to: 'alert', reason: 'spotted' };
    if (s.meter >= THRESHOLDS.investigating) return { to: 'investigate', reason: s.heard ? 'heard' : 'seen' };
    const need = THRESHOLDS.suspicious + (this.sinceCalm < BRAIN.reArm ? BRAIN.calmMargin : 0);
    if (s.meter >= need) return { to: 'suspicious', reason: s.heard ? 'heard' : 'seen' };
    return null;
  }

  private transition(s: BrainSense): { to: AiState; reason: string } | null {
    switch (this.state) {
      case 'idle':
      case 'patrol':
        return this.escalate(s);
      case 'return': {
        const up = this.escalate(s);
        if (up) return up;
        if (s.arrived) return this.cfg.route.length > 0 ? { to: 'patrol', reason: 'resumed' } : { to: 'idle', reason: 'home' };
        return null;
      }
      case 'suspicious': {
        if (s.meter >= THRESHOLDS.alert) return { to: 'alert', reason: 'spotted' };
        if (s.meter >= THRESHOLDS.investigating) return { to: 'investigate', reason: 'escalated' };
        if (s.meter < THRESHOLDS.suspicious - BRAIN.calmMargin && this.stateTime >= BRAIN.suspiciousMin) {
          this.sinceCalm = 0;
          return { to: 'return', reason: 'calmed' };
        }
        return null;
      }
      case 'investigate': {
        if (s.meter >= THRESHOLDS.alert) return { to: 'alert', reason: 'spotted' };
        if (this.lookT !== null && this.lookT <= 0) {
          // P4-087: satisfied there is nothing there: the re-arm hysteresis holds as after calming down.
          if (!this.chore) this.sinceCalm = 0;
          return { to: 'return', reason: this.chore ? (this.chore.look ? 'looked' : 'swept') : 'searched' };
        }
        return null;
      }
      case 'alert': {
        const u = s.unseenFor ?? 0;
        if ((u >= BRAIN.loseAfter && s.arrived) || u >= BRAIN.loseMax) return { to: 'search', reason: 'lost' };
        // P6-047: he cannot get at it: back to work, with the re-arm hysteresis as after calming down.
        const giveUp = this.cfg.reachGiveUp;
        if (giveUp !== undefined && this.reachT >= giveUp) {
          this.sinceCalm = 0;
          this.reachT = 0;
          return { to: 'return', reason: 'out_of_reach' };
        }
        return null;
      }
      case 'search': {
        if (s.meter >= THRESHOLDS.alert) return { to: 'alert', reason: 'spotted' };
        if (this.searchDone || this.searchT >= this.searchLimit) return { to: 'return', reason: 'searched' };
        return null;
      }
    }
  }

  /** Sets the goal and the flags for a freshly entered state. */
  private enter(state: AiState, s: BrainSense | null, from: AiState | null): void {
    const c = this.command;
    c.state = state;
    c.lookAround = false;
    c.face = null;
    c.chase = false;
    c.searchAt = null;
    c.sweep = false;
    this.waited = null;
    this.lookT = null;
    // Any state change ends a chore (`beginChore` sets its chore after entering `investigate`).
    this.chore = null;
    switch (state) {
      case 'idle':
        this.setGoal(null);
        c.face = this.cfg.home.yaw;
        break;
      case 'patrol':
        if (from === 'return' && this.point) {
          // Back on the route point he was heading to: start its wait right here.
          this.setGoal(null);
          this.waited = 0;
          c.face = this.point.yaw ?? null;
          c.lookAround = this.point.look !== false;
        } else this.setGoal(this.point?.pos ?? null);
        break;
      case 'return': {
        // Back to the route point he was heading to (it keeps `wp` while he was away), or home.
        this.setGoal(this.point?.pos ?? this.cfg.home.pos);
        break;
      }
      case 'suspicious':
        this.setGoal(null);
        c.face = s?.lastKnown ? bearing(s.pos, s.lastKnown) : null;
        break;
      case 'investigate':
        this.target = s?.lastKnown ?? s?.pos ?? this.target;
        this.setGoal(this.target);
        break;
      case 'alert':
        // Run at the rat: the goal is where it was last seen (it follows the rat while he sees it).
        c.chase = true;
        this.target = s?.lastKnown ?? s?.pos ?? this.target;
        this.setGoal(this.target);
        break;
      case 'search': {
        const spots = s?.searchSpots?.() ?? [];
        this.spots = spots.length > 0 ? spots : s?.lastKnown ? [s.lastKnown] : [];
        this.spotIdx = 0;
        this.dwell = null;
        this.searchT = 0;
        this.searchLimit = this.searchMaxT;
        this.searchDone = this.spots.length === 0;
        c.searchAt = this.spots[0] ?? null;
        this.setGoal(this.spots[0] ?? null);
        break;
      }
    }
  }

  private setGoal(g: Vec3Tuple | null): void {
    this.command.goal = g;
    this.command.goalSerial = ++this.serial;
  }

  /** Per step behaviour inside a state. */
  private run(dt: number, s: BrainSense): void {
    const c = this.command;
    switch (this.state) {
      case 'idle':
        break;
      case 'patrol': {
        const p = this.point;
        if (!p) break;
        if (this.waited === null) {
          if (s.arrived) {
            this.waited = 0;
            c.goal = null;
            c.face = p.yaw ?? null;
            c.lookAround = p.look !== false;
          }
        } else {
          this.waited += dt;
          if (this.waited >= (p.wait ?? BRAIN.defaultWait)) this.nextPoint();
        }
        break;
      }
      case 'suspicious':
        // Keep turning toward the rat while it is still known.
        if (s.lastKnown) c.face = bearing(s.pos, s.lastKnown);
        break;
      case 'investigate': {
        // A fresh stimulus somewhere else moves the target (the guard walks on to the new spot). On a chore a stimulus near
        // its spot (the spill's own noise) is part of it; one elsewhere ends the chore.
        const ref = this.chore ? this.chore.at : this.target;
        const keep = this.chore ? BRAIN.choreKeep : BRAIN.retarget;
        if (s.lastKnown && ref && dist2(s.lastKnown, ref) > keep && s.meter >= THRESHOLDS.suspicious) {
          this.chore = null;
          this.target = s.lastKnown;
          this.lookT = null;
          c.lookAround = false;
          c.searchAt = null;
          c.sweep = false;
          this.setGoal(this.target);
          // `arrived` still describes the old goal: wait for the actor to replan before reading it.
          break;
        }
        if (this.lookT === null) {
          if (s.arrived) {
            const chore = this.chore;
            this.lookT = chore ? chore.seconds : this.lookAroundT;
            c.goal = null;
            c.lookAround = !chore;
            c.sweep = !!chore && !chore.look;
            c.face = chore ? chore.face : this.target ? bearing(s.pos, this.target) : null;
            // He searches the spot he came to: a rat within reach of it (hidden or just keeping still) is found.
            c.searchAt = chore ? chore.at : this.target;
          }
        } else {
          this.lookT -= dt;
        }
        break;
      }
      case 'alert': {
        // Keep running at the rat while he sees it; once it is out of sight he goes to where it was.
        if (s.lastKnown && this.target && dist2(s.lastKnown, this.target) > BRAIN.chaseRetarget) {
          this.target = s.lastKnown;
          this.setGoal(this.target);
        }
        // Standing on the spot (or in front of an unreachable rat): face where it was.
        if (s.lastKnown) c.face = bearing(s.pos, s.lastKnown);
        break;
      }
      case 'search': {
        this.searchT += dt;
        if (this.dwell === null) {
          if (s.arrived) {
            this.dwell = this.searchDwellT;
            c.goal = null;
            c.lookAround = true;
            const spot = this.spots[this.spotIdx];
            c.face = spot ? bearing(s.pos, spot) : null;
          }
        } else {
          this.dwell -= dt;
          if (this.dwell <= 0) {
            this.spotIdx++;
            this.dwell = null;
            c.lookAround = false;
            const next = this.spots[this.spotIdx];
            if (next) {
              c.searchAt = next;
              this.setGoal(next);
              // `arrived` still describes the old goal: the actor replans before it is read again.
            } else this.searchDone = true;
          }
        }
        break;
      }
    }
  }

  private nextPoint(): void {
    const n = this.cfg.route.length;
    if (n <= 1) {
      this.waited = null;
      this.setGoal(this.point?.pos ?? null);
      return;
    }
    if ((this.cfg.mode ?? 'pingpong') === 'loop') this.wp = (this.wp + 1) % n;
    else {
      if (this.wp + this.dir >= n || this.wp + this.dir < 0) this.dir = -this.dir;
      this.wp += this.dir;
    }
    this.waited = null;
    this.command.lookAround = false;
    this.command.face = null;
    this.setGoal(this.point?.pos ?? null);
  }
}

/** Yaw (0 faces +z, forward is (sin, cos)) from `from` toward `to`. */
export const bearing = (from: Vec3Tuple, to: Vec3Tuple): number => Math.atan2(to[0] - from[0], to[2] - from[2]);

const dist2 = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
