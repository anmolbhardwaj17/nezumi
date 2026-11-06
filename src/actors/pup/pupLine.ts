import type { Vec3Tuple } from '../../core/events';
import { ESCORT, EscortFollower, type FollowerOut, type LeaderFrame, type TrailRules, type TrailSample, type TrailVerb } from '../ai/follower';

/**
 * Group escort (P3-016, pure): up to four pups follow Haru in a line, each on the trail of the one ahead (the first on
 * Haru's), using the escort follower (`follower.ts`) with pup rules. GAME.md "Chapter 2 systems", Pups:
 *
 * - A squeak (Haru's `noise:emit` kind `squeak`) calls every pup within `PUPS.callRadius` (6 m): a pup in its nest or
 *   sitting joins (or rejoins) the line. A sitting pup in the line that the squeak does not reach drops out of it and
 *   keeps waiting; the pup behind it takes over its way to the pup ahead (`Trail.appendFrom`).
 * - Haru sneaking for `PUPS.sitAfter` (1.5 s) makes every following pup sit and wait at once (`EscortFollower.halt`).
 *   Haru standing still that long (after he last moved) sits each pup down as soon as it has caught up and stopped, so a
 *   pup still on its way to him is not left sitting halfway. They stay sat until a squeak calls them.
 * - Pups walk, squeeze and hop only: a hop lands at most 0.15 m up, 0.3 m down and 0.6 m away (`PUP_RULES`). They never
 *   climb, hang, balance, swing, double jump, slide or ride a line: such a stretch blocks the pup at its start (state
 *   `blocked` in the follower, still `follow` here) until Haru comes back to it on the ground.
 * - Gas: `gas(id)` (the hazard system's contact, bus `gas:contact {actorId}`) sends the pup running back to its nest along
 *   the way it came (its own breadcrumbs, reversed). At the nest it is gathered again with a squeak.
 * - A pup grabbed (or stomped) by a human is lost (`grab(id)`), for good.
 *
 * States: `nest` (at home, not gathered), `follow` (with Haru), `sit` (waiting where it was told), `flee` (running home
 * from gas), `lost`. The HUD counts with you (follow), waiting (sit) and lost.
 */

export const PUPS = {
  /** A squeak calls every pup within this distance (m, 3D). */
  callRadius: 6,
  /** Haru sneaking or standing still this long (s) sits the line down. */
  sitAfter: 1.5,
  /** Under this speed (m/s) Haru is standing still. */
  stillSpeed: 0.05,
  /** Running home from gas (m/s along its own way back). */
  fleeSpeed: 1.0,
  /** Breadcrumb spacing (m) of a pup's way from its nest, and the most kept (halved, every other one, when full). */
  crumb: 0.04,
  maxCrumbs: 3000,
  /** Left behind: at most one pup squeak per this many seconds for the whole group (the HUD hint points at it). */
  squeakGap: 4,
  /**
   * P3-031: the front pup stops this far from Haru in a straight line (m, feet to feet; the pups behind keep the escort's
   * 0.27 m): Haru's tail reaches about 0.3 m back from her feet and lay over the head of a pup stopped closer (its snout is 9 cm ahead of its feet).
   */
  frontStop: 0.46,
} as const;

/** Pups walk, squeeze and hop 0.15 m: never climb, hang, balance (GAME.md "Chapter 2 systems"). */
export const PUP_RULES: TrailRules = { climb: false, balance: false, minLineRadius: Infinity, hopUp: 0.15, hopDown: 0.3, hopFar: 0.6 };

/**
 * P6-019: what differs from line to line. The pups' defaults are `PUP_RULES`; the mass escort's prisoners (`prisonerLine.ts`) hop
 * higher. Everything else in this file is the one rule set of a group escort.
 */
export interface LineConfig {
  rules: TrailRules;
}

/** P6-019: a belt under a rat of the line: its id and its speed (m/s). The owner's world check, as `FollowerWorld`. */
export interface LineBelt {
  id: string;
  speed: number;
  /** m/s, x and z. */
  velocity: [number, number];
}

export type PupState = 'nest' | 'follow' | 'sit' | 'flee' | 'lost';

export interface PupSpot {
  id: string;
  /** Its nest (feet) and heading there. */
  nest: Vec3Tuple;
  yaw: number;
  /** P6-019: held where it is (a shut cage): a squeak does not call it until `free`. */
  caged?: boolean;
}

export type PupEvent =
  | { kind: 'state'; id: string; from: PupState; to: PupState }
  | { kind: 'squeak'; id: string; pos: Vec3Tuple }
  | { kind: 'called'; ids: string[]; pos: Vec3Tuple }
  /** P6-019: it came onto a belt, or left one. */
  | { kind: 'ride'; id: string; belt: string; phase: 'board' | 'off'; pos: Vec3Tuple };

export interface PupCounts {
  /** Following Haru. */
  with: number;
  /** Sitting where they were told (in the line or left behind). */
  waiting: number;
  lost: number;
  /** In the nest (not gathered yet, or back from gas). */
  home: number;
  /** Running home from gas. */
  fleeing: number;
  total: number;
  /** P3-031: in the line (following, or sat down in it). */
  line: number;
  /** P3-031: the farthest pup of the line from Haru (m, flat, at the last step), 0 for an empty line. */
  spread: number;
}

interface Crumb {
  pos: Vec3Tuple;
  verb: TrailVerb;
  mode: string;
}

interface Pup<P> {
  spot: PupSpot;
  state: PupState;
  follower: EscortFollower<P>;
  /** In the line (following, or sat down in it). A pup left sitting is out of it. */
  inLine: boolean;
  pos: Vec3Tuple;
  yaw: number;
  speed: number;
  out: FollowerOut<P>;
  /** Its way from the nest (oldest first), for the run home. */
  crumbs: Crumb[];
  /** Running home: how far back along the crumbs it is (m from the newest). */
  fleeS: number;
  /** P6-026: an authored run's speed (m/s), in place of `PUPS.fleeSpeed`. */
  runSpeed: number | null;
  /** P6-019: a shut cage holds it (`PupSpot.caged`). */
  caged: boolean;
  /** P6-019: the belt under it this step. */
  belt: LineBelt | null;
}

const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const dist3 = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** A replay sample for a pup that is not on a trail (in its nest, running home): the follower out's shape. */
function still<P>(pos: Vec3Tuple, yaw: number, verb: TrailVerb = 'walk', mode = 'ground', speed = 0, sprint = false): TrailSample<P> {
  return { pos: [...pos], yaw, mode, verb, speed, sneak: false, sprint, tau: 0, s: 0, seg: -1 };
}

export class PupLine<P = unknown> {
  private readonly pups: Pup<P>[];
  /** Ids of the pups in the line, front (right behind Haru) first. */
  private line: string[] = [];
  private stillT = 0;
  /** Haru moved since the last call: only then does standing still sit the line down. */
  private armed = false;
  /** Haru has stood still `sitAfter` s: pups that have caught up sit down (until he moves). */
  private stillSit = false;
  private clock = 0;
  private lastSqueak = -Infinity;
  private pending: PupEvent[] = [];
  /** Where Haru stood at the last step (the line's spread is measured from him). */
  private lastLeader: Vec3Tuple | null = null;
  /** P6-019: the belt under a point of a rat in the line (the owner's world check; none: no belts here). */
  beltAt: ((pos: Vec3Tuple) => LineBelt | null) | null = null;

  constructor(spots: readonly PupSpot[], config: LineConfig = { rules: PUP_RULES }) {
    this.pups = spots.map((spot) => {
      const follower = new EscortFollower<P>({ rules: config.rules, freezeOnSneak: false, hideWithLeader: false });
      follower.start(spot.nest, spot.yaw, null);
      return { spot, state: 'nest', follower, inLine: false, pos: [...spot.nest], yaw: spot.yaw, speed: 0, out: this.idleOut(spot.nest, spot.yaw), crumbs: [], fleeS: 0, runSpeed: null, caged: spot.caged === true, belt: null };
    });
  }

  private idleOut(pos: Vec3Tuple, yaw: number, sample: TrailSample<P> = still<P>(pos, yaw)): FollowerOut<P> {
    return { pos: [...pos], yaw, sample, state: 'wait', rate: 0, gap: 0, hidden: false, events: [] };
  }

  private pup(id: string): Pup<P> | null {
    return this.pups.find((p) => p.spot.id === id) ?? null;
  }

  private setState(p: Pup<P>, to: PupState): void {
    if (p.state === to) return;
    this.pending.push({ kind: 'state', id: p.spot.id, from: p.state, to });
    p.state = to;
  }

  /** Every pup: id, state, where, its follower's out this step. */
  get all(): ReadonlyArray<{ id: string; state: PupState; pos: Vec3Tuple; yaw: number; speed: number; inLine: boolean; out: FollowerOut<P>; caged: boolean; belt: LineBelt | null }> {
    return this.pups.map((p) => ({ id: p.spot.id, state: p.state, pos: p.pos, yaw: p.yaw, speed: p.speed, inLine: p.inLine, out: p.out, caged: p.caged, belt: p.belt }));
  }

  /** The sit timer (debug snapshot): Haru's still or sneaking time, whether he moved since the last call, the still sit on. */
  get sitClock(): { stillT: number; armed: boolean; stillSit: boolean } {
    return { stillT: Number(this.stillT.toFixed(3)), armed: this.armed, stillSit: this.stillSit };
  }

  /** Line order, front first (tests and the debug snapshot). */
  get order(): readonly string[] {
    return this.line;
  }

  state(id: string): PupState | null {
    return this.pup(id)?.state ?? null;
  }

  /** The follower of a pup (tests: its trail's segments). */
  follower(id: string): EscortFollower<P> | null {
    return this.pup(id)?.follower ?? null;
  }

  counts(): PupCounts {
    const c: PupCounts = { with: 0, waiting: 0, lost: 0, home: 0, fleeing: 0, total: this.pups.length, line: this.line.length, spread: 0 };
    const lead = this.lastLeader;
    if (lead) for (const id of this.line) c.spread = Math.max(c.spread, flat((this.pup(id) as Pup<P>).pos, lead));
    c.spread = Number(c.spread.toFixed(3));
    for (const p of this.pups) {
      // P4-095: a pup the talk hold sat down is still with Haru (it follows again when the talk ends): the chip says so.
      if (p.state === 'follow' || (p.state === 'sit' && this.held?.has(p.spot.id))) c.with++;
      else if (p.state === 'sit') c.waiting++;
      else if (p.state === 'lost') c.lost++;
      else if (p.state === 'nest') c.home++;
      else c.fleeing++;
    }
    return c;
  }

  /** Where the last pup of the line is (or Haru when the line is empty). */
  private tailPos(leader: Vec3Tuple): Vec3Tuple {
    const id = this.line[this.line.length - 1];
    const p = id ? this.pup(id) : null;
    return p ? p.pos : leader;
  }

  /**
   * Takes a pup out of the line. The pup behind it (if any) takes over its trail from where it stands to the pup ahead,
   * so it walks the same way on and does not cut across.
   */
  private detach(p: Pup<P>): void {
    const i = this.line.indexOf(p.spot.id);
    if (i < 0) return;
    const behind = this.pup(this.line[i + 1] ?? '');
    if (behind) {
      const tr = p.follower.trail;
      behind.follower.trail.appendFrom(tr, p.follower.cursor);
      const ahead = this.pup(this.line[i - 1] ?? '');
      const last = tr.last;
      behind.follower.setLeaderPos(ahead ? ahead.pos : last ? last.pos : p.pos);
    }
    this.line.splice(i, 1);
    p.inLine = false;
    p.follower.halt = false;
    p.follower.carry = 0;
  }

  /** Puts a pup at the end of the line: a straight walk from where it is to the pup (or Haru) it now follows. */
  private join(p: Pup<P>, leader: Vec3Tuple): void {
    const to = this.tailPos(leader);
    p.follower.halt = false;
    p.follower.start(p.pos, p.yaw, to);
    p.follower.setLeaderPos(to);
    if (p.crumbs.length === 0) p.crumbs.push({ pos: [...p.pos], verb: 'walk', mode: 'ground' });
    this.line.push(p.spot.id);
    p.inLine = true;
  }

  /**
   * Haru squeaked at `pos` (`leader` is where he stands): every pup within `callRadius` that is in its nest or sitting comes.
   * Returns the ids called (front of the line first for those already in it).
   */
  squeak(pos: Vec3Tuple, leader: Vec3Tuple = pos): string[] {
    // P4-084: held for a talk: they stay sat until it ends.
    if (this.held) return [];
    const called = this.pups.filter((p) => !p.caged && (p.state === 'nest' || p.state === 'sit') && dist3(p.pos, pos) <= PUPS.callRadius);
    if (called.length === 0) return [];
    const set = new Set(called.map((p) => p.spot.id));
    // Sitting pups in the line out of earshot drop out of it (front to back) and keep waiting where they are.
    for (const id of [...this.line]) {
      const p = this.pup(id) as Pup<P>;
      if (p.state === 'sit' && !set.has(id)) this.detach(p);
    }
    const ids: string[] = [];
    for (const id of this.line) {
      const p = this.pup(id) as Pup<P>;
      if (set.has(id)) {
        p.follower.halt = false;
        this.setState(p, 'follow');
        ids.push(id);
      }
    }
    // Pups from their nests and pups left sitting join at the back, nearest first.
    const outside = called.filter((p) => !p.inLine).sort((a, b) => flat(a.pos, leader) - flat(b.pos, leader));
    for (const p of outside) {
      this.join(p, leader);
      this.setState(p, 'follow');
      ids.push(p.spot.id);
    }
    this.stillT = 0;
    this.armed = false;
    this.stillSit = false;
    this.pending.push({ kind: 'called', ids, pos: [...pos] });
    return ids;
  }

  /**
   * P3-031: puts these pups (in their nests or sitting out of the line) at the back of the line behind `leader` without a
   * squeak, in the order given: a mission carrying the line over a region link spawns them behind Haru, already with him.
   * Returns the ids that joined.
   */
  gather(ids: readonly string[], leader: Vec3Tuple): string[] {
    const out: string[] = [];
    for (const id of ids) {
      const p = this.pup(id);
      if (!p || p.inLine || p.caged || (p.state !== 'nest' && p.state !== 'sit')) continue;
      this.join(p, leader);
      this.setState(p, 'follow');
      out.push(id);
    }
    if (out.length > 0) {
      this.stillT = 0;
      this.armed = false;
      this.stillSit = false;
    }
    return out;
  }

  /** P6-019: opens these cages (none named: all): a squeak calls them from now on. Returns the ids let out. */
  free(ids?: readonly string[]): string[] {
    const out: string[] = [];
    for (const p of this.pups) {
      if (!p.caged || (ids && !ids.includes(p.spot.id))) continue;
      p.caged = false;
      out.push(p.spot.id);
    }
    return out;
  }

  /**
   * P6-022: a rat in its nest has a new home: where a rescue's release beat left it (`rescueBeat.ts`), so it does not snap back into
   * the cage it came out of. A squeak calls it from there.
   */
  rehome(id: string, pos: Vec3Tuple, yaw: number): void {
    const p = this.pup(id);
    if (!p || p.state !== 'nest') return;
    p.spot = { ...p.spot, nest: [...pos], yaw };
    this.place(p, pos, yaw, 0);
    p.out = this.idleOut(pos, yaw);
    p.follower.start(pos, yaw, null);
  }

  /**
   * P6-026: an authored run: the rat, out of a shut cage, goes along `path` (the flee's way of moving, in reverse) and its last point is
   * its new home (M46: a freed rat to the stern gate, the leap, the quay). A point's verb and mode draw it (`jump`, `air` over a leap).
   */
  run(id: string, path: ReadonlyArray<{ pos: Vec3Tuple; verb?: TrailVerb; mode?: string }>, speed: number, endYaw: number): boolean {
    const p = this.pup(id);
    const end = path[path.length - 1];
    if (!p || !end || p.caged || p.state === 'lost' || p.state === 'flee') return false;
    this.detach(p);
    p.spot = { ...p.spot, nest: [...end.pos], yaw: endYaw };
    p.crumbs = [...path].reverse().map((c) => ({ pos: [...c.pos] as Vec3Tuple, verb: c.verb ?? 'walk', mode: c.mode ?? 'ground' }));
    p.crumbs.push({ pos: [...p.pos], verb: path[0]?.verb ?? 'walk', mode: path[0]?.mode ?? 'ground' });
    p.fleeS = 0;
    p.runSpeed = speed;
    this.setState(p, 'flee');
    return true;
  }

  /** The gas contact (P3-007 wires real clouds to it): the pup runs back to its nest. Returns whether it started to run. */
  gas(id: string): boolean {
    const p = this.pup(id);
    if (!p || (p.state !== 'follow' && p.state !== 'sit')) return false;
    this.detach(p);
    const lastCrumb = p.crumbs[p.crumbs.length - 1];
    if (!lastCrumb || dist3(lastCrumb.pos, p.pos) > 1e-3) p.crumbs.push({ pos: [...p.pos], verb: p.out.sample.verb, mode: p.out.sample.mode });
    p.fleeS = 0;
    this.setState(p, 'flee');
    return true;
  }

  /** A human grabbed (or stomped) the pup: it is lost. Returns whether it was lost now. */
  grab(id: string): boolean {
    const p = this.pup(id);
    if (!p || p.state === 'lost') return false;
    this.detach(p);
    this.setState(p, 'lost');
    return true;
  }

  /** The frame a pup in the line records of the one ahead of it (as Haru's for the first). */
  private frameOf(p: Pup<P>): LeaderFrame<P> {
    const s = p.out.sample;
    return { pos: [...p.pos], yaw: p.yaw, mode: s.mode, speed: p.speed, sneaking: false, sprinting: s.sprint, airJumps: 1, hidden: false, ...(s.payload !== undefined ? { payload: s.payload } : {}) };
  }

  private crumb(p: Pup<P>): void {
    const last = p.crumbs[p.crumbs.length - 1];
    if (last && dist3(last.pos, p.pos) < PUPS.crumb) return;
    p.crumbs.push({ pos: [...p.pos], verb: p.out.sample.verb, mode: p.out.sample.mode });
    if (p.crumbs.length > PUPS.maxCrumbs) p.crumbs = p.crumbs.filter((_, i) => i % 2 === 0 || i === p.crumbs.length - 1);
  }

  /** Running home: back along its crumbs at `fleeSpeed`; at the first crumb it is home. */
  private flee(p: Pup<P>, dt: number): void {
    const speed = p.runSpeed ?? PUPS.fleeSpeed;
    p.fleeS += speed * dt;
    let left = p.fleeS;
    let i = p.crumbs.length - 1;
    while (i > 0) {
      const a = p.crumbs[i] as Crumb;
      const b = p.crumbs[i - 1] as Crumb;
      const d = dist3(a.pos, b.pos);
      if (left <= d) {
        const t = d > 0 ? left / d : 1;
        const pos: Vec3Tuple = [a.pos[0] + (b.pos[0] - a.pos[0]) * t, a.pos[1] + (b.pos[1] - a.pos[1]) * t, a.pos[2] + (b.pos[2] - a.pos[2]) * t];
        const dx = b.pos[0] - a.pos[0];
        const dz = b.pos[2] - a.pos[2];
        const yaw = Math.hypot(dx, dz) > 1e-4 ? Math.atan2(dx, dz) : p.yaw;
        this.place(p, pos, yaw, dt);
        p.out = this.idleOut(pos, yaw, still<P>(pos, yaw, a.verb, a.mode, speed, a.verb === 'walk'));
        p.out.rate = 1;
        return;
      }
      left -= d;
      i--;
    }
    // Home.
    p.runSpeed = null;
    const nest = p.spot.nest;
    this.place(p, nest, p.yaw, dt);
    p.crumbs = [];
    p.out = this.idleOut(nest, p.yaw);
    p.follower.start(nest, p.yaw, null);
    this.setState(p, 'nest');
  }

  private place(p: Pup<P>, pos: Vec3Tuple, yaw: number, dt: number): void {
    p.speed = dt > 0 ? flat(pos, p.pos) / dt : 0;
    p.pos = [...pos];
    p.yaw = yaw;
  }

  /** Sits down the following pups of the line that `which` picks. */
  private sitDown(which: (p: Pup<P>) => boolean): void {
    for (const id of this.line) {
      const p = this.pup(id) as Pup<P>;
      if (p.state !== 'follow' || !which(p)) continue;
      p.follower.halt = true;
      this.setState(p, 'sit');
    }
  }

  /** P4-084: pups sat down by `hold` (and still held), let go when it ends. */
  private held: Set<string> | null = null;

  /** P4-084: the line is held (a mission talk is on): following pups sit where they are and a squeak calls nobody. */
  get holding(): boolean {
    return this.held !== null;
  }

  /**
   * P4-084: holds the line still while a mission talk plays (the talk two-shot frames Haru and the speaker; a pup walking
   * up to Haru could pass right in front of the lens). On: every following pup sits where it stands. Off: the pups it sat
   * down (still sitting in the line) follow again, as before the talk.
   */
  hold(on: boolean): void {
    if (on === this.holding) return;
    if (on) {
      const ids = new Set<string>();
      this.sitDown((p) => (ids.add(p.spot.id), true));
      this.held = ids;
      return;
    }
    const ids = this.held ?? new Set<string>();
    this.held = null;
    for (const id of this.line) {
      const p = this.pup(id) as Pup<P>;
      if (!ids.has(id) || p.state !== 'sit') continue;
      p.follower.halt = false;
      this.setState(p, 'follow');
    }
    this.stillT = 0;
    this.armed = false;
    this.stillSit = false;
  }

  /** One sim step after Haru moved. `leader` is Haru (null: none). Returns this step's events. */
  step(dt: number, leader: LeaderFrame<P> | null): PupEvent[] {
    this.clock += dt;
    const events = this.pending;
    this.pending = [];
    this.lastLeader = leader ? [...leader.pos] : null;
    // Sit and wait: Haru sneaking or standing still for `sitAfter` s, once he has moved since the last call.
    if (leader) {
      // P6-019: Haru riding a belt is on the move, whatever his own speed over it (the line must not sit down behind him).
      const moving = (leader.speed > PUPS.stillSpeed || (this.beltAt?.(leader.pos) ?? null) !== null) && !leader.hidden;
      if (moving) {
        this.armed = true;
        this.stillSit = false;
      }
      if (moving && !leader.sneaking) this.stillT = 0;
      else if (this.armed) this.stillT += dt;
      if (this.stillT >= PUPS.sitAfter) {
        this.stillT = 0;
        this.armed = false;
        // Sneaking: everyone sits now. Standing still: each pup as soon as it has stopped (below).
        if (moving) this.sitDown(() => true);
        else this.stillSit = true;
      }
    }
    // The line, front to back: each pup records the one ahead of it and follows that trail.
    let ahead: LeaderFrame<P> | null = leader ? { ...leader, sneaking: false, hidden: false } : null;
    for (const [i, id] of this.line.entries()) {
      const p = this.pup(id) as Pup<P>;
      p.follower.nearStop = i === 0 ? PUPS.frontStop : ESCORT.nearStop;
      p.follower.carry = this.ride(p, events);
      if (ahead) p.follower.trail.record(ahead, dt);
      const o = p.follower.step(dt, ahead);
      this.place(p, o.pos, o.yaw, dt);
      p.out = o;
      this.crumb(p);
      for (const e of o.events) {
        if (e.kind !== 'squeak' || this.clock - this.lastSqueak < PUPS.squeakGap) continue;
        this.lastSqueak = this.clock;
        events.push({ kind: 'squeak', id, pos: [...p.pos] });
      }
      ahead = this.frameOf(p);
    }
    if (this.stillSit) this.sitDown((p) => p.out.rate === 0);
    for (const p of this.pups) {
      if (p.state === 'flee') this.flee(p, dt);
      else if (!p.inLine) {
        p.speed = 0;
        p.out = this.idleOut(p.pos, p.yaw, p.state === 'sit' ? p.out.sample : undefined);
      }
      if (!p.inLine && p.belt) {
        events.push({ kind: 'ride', id: p.spot.id, belt: p.belt.id, phase: 'off', pos: [...p.pos] });
        p.belt = null;
      }
    }
    return events.concat(this.pending.splice(0));
  }

  /** P6-019: the belt under a rat of the line this step: board and off events, and the speed that carries it (0: none). */
  private ride(p: Pup<P>, events: PupEvent[]): number {
    const verb = p.out.sample.verb;
    const now = this.beltAt && verb === 'walk' ? this.beltAt(p.pos) : null;
    const was = p.belt;
    p.belt = now;
    if (was && was.id !== now?.id) events.push({ kind: 'ride', id: p.spot.id, belt: was.id, phase: 'off', pos: [...p.pos] });
    if (now && was?.id !== now.id) events.push({ kind: 'ride', id: p.spot.id, belt: now.id, phase: 'board', pos: [...p.pos] });
    return now?.speed ?? 0;
  }
}
