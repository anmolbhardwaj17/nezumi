import type { GameEvents, Vec3Tuple } from '../../../core/events';
import type { RoutePoint } from '../../../actors/ai/brain';
import type { GuardSeat } from '../../../actors/ai/guard';
import { createRng, hashSeed } from '../../../core/rng';
import { nearestResponder } from '../../../systems/heist';

/**
 * P5-019: the koban's staff schedule (GAME.md "AI archetypes", regions.json koban hazards: officers and Mori). Pure logic on a
 * plan clock (sim seconds since the region loaded), no Three: it only gives the station's humans routes and seats through
 * `StaffWorld` (the region's `RegionGuardsApi`) and reports each change as bus `ai:patrol`.
 *
 * - The desk sitter (`off_desk`) sits at his desk in the office and stands to stretch every 40 to 60 s (seeded): he walks to
 *   the window, stands there `stretch.hold` s, and sits again.
 * - The hall pair (`off_hall_a`, `off_hall_b`) do paperwork at the lobby's front counter and take turns to walk the hall round
 *   (the hall's east end, then its west end, back to the counter): a round every `round.every` s, the other man each time
 *   (`swap`), the first 95 s in.
 * - The door watcher (`off_door`) stands inside the glass front door looking out (now and then he looks round).
 * - Mori sits at his desk (a seated look round every 14 to 22 s: he swivels his chair 1.1 rad one way or the other for 3.5 s) and
 *   goes for coffee at the kettle under the office's south wall every 70 to 90 s (the first 35 s in; he stands there 12 s with
 *   his back to the room). Sitting, he hears his own drawer pulled: it waits for his coffee run. He tails nobody here.
 * - A blind (`camera:blind`): `check.delay` s later one of the pair (the nearest one not on a round) walks to the camera room,
 *   looks round there `check.look` s and goes back (`check`, `checked`, `back`).
 * - The alarm (`heist:alarm`): the nearest officer is sent to search the keypad (a search, his senses wide awake: a rat on or
 *   by the pad is found) for up to `alarm.search` s, then goes back (`dispatch`, `back`).
 *
 * A man who is not calm (suspicious, searching, chasing) keeps at it: his job waits and the route waits for him (the brain).
 */
export const STAFF = {
  stretch: { min: 40, max: 60, hold: 5 },
  round: { first: 95, every: 90, waitEast: 2, waitWest: 3 },
  coffee: { first: 35, min: 70, max: 90, pour: 12 },
  look: { min: 14, max: 22, hold: 3.5, turn: 1.1 },
  check: { delay: 20, look: 8 },
  /** The alarm: the officer searches the pad and the spot beside it for up to `search` s (a search, not a calm walk). */
  alarm: { search: 20 },
  /** Within this of a route point counts as there (m). */
  arrive: 0.4,
  /** A seat is armed again once he is this far from it (he would sit straight back down otherwise). */
  seatClear: 0.5,
  /** The wait at a home point: he stays until the schedule moves him. */
  stay: 1e5,
} as const;

export const STAFF_IDS = { desk: 'off_desk', hallA: 'off_hall_a', hallB: 'off_hall_b', door: 'off_door', mori: 'mori' } as const;

/** A seeded gap in [min, max] for the `k`th repeat of a job (`what`: stretch, coffee, look). */
export function staffGap(id: string, what: string, k: number, min: number, max: number): number {
  const r = createRng(hashSeed(`${id}:${what}:${k}`));
  return min + r() * (max - min);
}

/** The plan time of the `k`th stretch of the desk sitter (start to start, the first one gap 0 after the load). */
export function stretchAt(k: number, id: string = STAFF_IDS.desk): number {
  let t = 0;
  for (let i = 0; i <= k; i++) t += staffGap(id, 'stretch', i, STAFF.stretch.min, STAFF.stretch.max);
  return t;
}

/** The plan time of the hall pair's `k`th round, and who walks it (they take turns: the swap). */
export function roundAt(k: number): { t: number; who: string } {
  return { t: STAFF.round.first + k * STAFF.round.every, who: k % 2 === 0 ? STAFF_IDS.hallA : STAFF_IDS.hallB };
}

/** The plan time of Mori's `k`th coffee run (the first at `coffee.first`, then 70 to 90 s apart). */
export function coffeeAt(k: number, id: string = STAFF_IDS.mori): number {
  let t = STAFF.coffee.first;
  for (let i = 1; i <= k; i++) t += staffGap(id, 'coffee', i, STAFF.coffee.min, STAFF.coffee.max);
  return t;
}

/** When the officer sent to look at a blinded camera room leaves (a blind at `blindAt`). */
export const checkAt = (blindAt: number): number => blindAt + STAFF.check.delay;

export interface StaffSpot {
  pos: Vec3Tuple;
  yaw: number;
}

/** Where the staff work (world points from the region's anchors). */
export interface StaffLayout {
  deskSeat: GuardSeat;
  deskWindow: StaffSpot;
  restA: StaffSpot;
  restB: StaffSpot;
  hallE: StaffSpot;
  hallW: StaffSpot;
  door: StaffSpot;
  moriSeat: GuardSeat;
  moriCoffee: StaffSpot;
  /** In the camera room, facing the monitors (the blind check). */
  check: StaffSpot;
  /** Where the alarm sends the nearest officer (by the keypad). */
  pad: StaffSpot;
}

export interface StaffGuardView {
  id: string;
  archetype: string;
  state: string;
  pos: Vec3Tuple;
  seated?: boolean;
}

/** What the schedule may do (the region's guards API and its bus). */
export interface StaffWorld {
  info(): readonly StaffGuardView[];
  route(id: string, route: readonly RoutePoint[], mode?: 'loop' | 'pingpong'): boolean;
  sit(id: string, seat: GuardSeat | null): boolean;
  /** Search these spots now (the alarm), at most `maxSeconds`. */
  tipOff(id: string, spots: readonly Vec3Tuple[], maxSeconds?: number): boolean;
  emit(e: GameEvents['ai:patrol']): void;
}

type JobKind = 'stretch' | 'round' | 'coffee' | 'check' | 'dispatch';
type Phase = GameEvents['ai:patrol']['phase'];

interface Leg {
  point: RoutePoint;
  /** Emitted when he gets there. */
  arrive?: Phase;
}

interface Job {
  kind: JobKind;
  legs: Leg[];
  /** Legs reached so far. */
  reached: number;
  started: number;
}

interface Member {
  id: string;
  home: StaffSpot;
  seat: GuardSeat | null;
  /** His standing work at home (a counter, the door): looks round there or not. */
  homeLook: boolean;
  homeWait: number;
  job: Job | null;
  /** His seat is given back (he left it on this job). */
  seatArmed: boolean;
  /** Mori's seated look: until when he looks round (plan time), or null. */
  lookUntil: number | null;
}

const CALM = new Set(['idle', 'patrol', 'return']);
const dist2 = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const r3 = (p: Vec3Tuple): Vec3Tuple => [Number(p[0].toFixed(3)), Number(p[1].toFixed(3)), Number(p[2].toFixed(3))];

export interface StaffSnapshot {
  clock: number;
  held: boolean;
  jobs: Record<string, { kind: JobKind; reached: number; legs: number; since: number } | null>;
  next: { stretch: number; round: number; roundWho: string; coffee: number; look: number };
  blindAt: number | null;
  checkAt: number | null;
  checked: string | null;
  dispatched: string | null;
}

/** The koban's staff schedule. `step` every fixed step after the guards (their positions are this step's). */
export class KobanStaff {
  private clock = 0;
  private held = false;
  private readonly members = new Map<string, Member>();
  private stretchK = 0;
  private nextStretch: number;
  private roundK = 0;
  private coffeeK = 0;
  private nextCoffee: number;
  private lookK = 0;
  private nextLook: number;
  private blindAt: number | null = null;
  private checkDue: number | null = null;
  private checkedBy: string | null = null;
  private dispatched: string | null = null;
  private started = false;

  constructor(
    private readonly world: StaffWorld,
    private readonly layout: StaffLayout,
  ) {
    const L = layout;
    const seatSpot = (s: GuardSeat): StaffSpot => ({ pos: s.pos, yaw: s.yaw });
    const add = (id: string, home: StaffSpot, o: { seat?: GuardSeat; look?: boolean; wait?: number } = {}): void => {
      this.members.set(id, { id, home, seat: o.seat ?? null, homeLook: o.look ?? false, homeWait: o.wait ?? STAFF.stay, job: null, seatArmed: true, lookUntil: null });
    };
    add(STAFF_IDS.desk, seatSpot(L.deskSeat), { seat: L.deskSeat });
    add(STAFF_IDS.hallA, L.restA);
    add(STAFF_IDS.hallB, L.restB);
    add(STAFF_IDS.door, L.door, { look: true, wait: 9 });
    add(STAFF_IDS.mori, seatSpot(L.moriSeat), { seat: L.moriSeat });
    this.nextStretch = stretchAt(0);
    this.nextCoffee = coffeeAt(0);
    this.nextLook = staffGap(STAFF_IDS.mori, 'look', 0, STAFF.look.min, STAFF.look.max);
  }

  /** The route of a man at home: stand (or sit) at his spot. */
  private homeRoute(m: Member): RoutePoint[] {
    return [{ pos: [...m.home.pos], yaw: m.home.yaw, wait: m.homeWait, look: m.homeLook }];
  }

  private view(id: string, all: readonly StaffGuardView[]): StaffGuardView | undefined {
    return all.find((g) => g.id === id);
  }

  /** Sends `m` on a job: the legs, then home. A seated man stands first; his seat comes back once he is clear of it. */
  private start(m: Member, kind: JobKind, legs: Leg[], phase: Phase, why: string, at: Vec3Tuple): void {
    if (m.seat) {
      this.world.sit(m.id, null);
      m.seatArmed = false;
    }
    m.lookUntil = null;
    m.job = { kind, legs, reached: 0, started: this.clock };
    this.world.route(m.id, [...legs.map((l) => l.point), ...this.homeRoute(m)]);
    this.world.emit({ id: m.id, phase, at: r3(at), why });
  }

  /** Advances the plan clock by `dt` and moves the staff on. */
  step(dt: number): void {
    const all = this.world.info();
    if (!this.started) {
      this.started = true;
      // Everyone on his home route (the spawn data gives the seats).
      for (const m of this.members.values()) if (this.view(m.id, all)) this.world.route(m.id, this.homeRoute(m));
    }
    if (!this.held) this.clock += dt;
    const t = this.clock;
    // Jobs under way: legs reached, seats given back, home again.
    for (const m of this.members.values()) {
      const g = this.view(m.id, all);
      if (!g) continue;
      if (m.seat && !m.seatArmed && dist2(g.pos, m.seat.pos) > STAFF.seatClear) {
        this.world.sit(m.id, m.seat);
        m.seatArmed = true;
      }
      const j = m.job;
      if (!j || !CALM.has(g.state)) continue;
      const leg = j.legs[j.reached];
      if (leg && dist2(g.pos, leg.point.pos) < STAFF.arrive) {
        j.reached++;
        if (leg.arrive) {
          if (leg.arrive === 'checked') this.checkedBy = m.id;
          this.world.emit({ id: m.id, phase: leg.arrive, at: r3(g.pos), why: j.kind });
        }
      }
      if (j.reached >= j.legs.length && dist2(g.pos, m.home.pos) < STAFF.arrive && t - j.started > 1) {
        m.job = null;
        if (j.kind === 'dispatch') this.dispatched = null;
        this.world.emit({ id: m.id, phase: m.seat ? 'sit' : 'back', at: r3(g.pos), why: j.kind });
      }
    }
    if (this.held) return;
    this.schedule(t, all);
  }

  private free(id: string, all: readonly StaffGuardView[]): Member | null {
    const m = this.members.get(id);
    const g = this.view(id, all);
    return m && g && !m.job && CALM.has(g.state) ? m : null;
  }

  private schedule(t: number, all: readonly StaffGuardView[]): void {
    const L = this.layout;
    // The desk sitter's stretch (start to start; a busy man stretches when he is free).
    if (t >= this.nextStretch) {
      const m = this.free(STAFF_IDS.desk, all);
      if (m) {
        this.start(m, 'stretch', [{ point: { pos: [...L.deskWindow.pos], yaw: L.deskWindow.yaw, wait: STAFF.stretch.hold, look: true } }], 'stretch', `every ${STAFF.stretch.min} to ${STAFF.stretch.max} s`, L.deskWindow.pos);
        this.stretchK++;
        this.nextStretch = Math.max(t, this.nextStretch) + staffGap(STAFF_IDS.desk, 'stretch', this.stretchK, STAFF.stretch.min, STAFF.stretch.max);
      }
    }
    // The hall pair's round: the next man in turn, or the other one when he is busy (checking the camera room).
    const r = roundAt(this.roundK);
    if (t >= r.t) {
      const other = r.who === STAFF_IDS.hallA ? STAFF_IDS.hallB : STAFF_IDS.hallA;
      const m = this.free(r.who, all) ?? this.free(other, all);
      if (m) {
        const legs: Leg[] = [
          { point: { pos: [...L.hallE.pos], yaw: L.hallE.yaw, wait: STAFF.round.waitEast, look: true } },
          { point: { pos: [...L.hallW.pos], yaw: L.hallW.yaw, wait: STAFF.round.waitWest, look: true } },
        ];
        this.start(m, 'round', legs, 'swap', `round ${this.roundK}`, L.hallW.pos);
        this.roundK++;
      }
    }
    // Mori: coffee, else now and then a look round from his chair.
    const mori = this.members.get(STAFF_IDS.mori);
    const mv = this.view(STAFF_IDS.mori, all);
    if (mori && mv) {
      if (t >= this.nextCoffee && this.free(STAFF_IDS.mori, all)) {
        if (mori.lookUntil !== null) this.world.sit(mori.id, L.moriSeat);
        this.start(mori, 'coffee', [{ point: { pos: [...L.moriCoffee.pos], yaw: L.moriCoffee.yaw, wait: STAFF.coffee.pour, look: false } }], 'coffee', 'the kettle', L.moriCoffee.pos);
        this.coffeeK++;
        this.nextCoffee = coffeeAt(this.coffeeK);
      } else if (mori.lookUntil !== null && t >= mori.lookUntil) {
        mori.lookUntil = null;
        if (mori.seatArmed) this.world.sit(mori.id, L.moriSeat);
      } else if (mori.lookUntil === null && !mori.job && mv.seated && t >= this.nextLook) {
        const side = this.lookK % 2 === 0 ? -1 : 1;
        this.world.sit(mori.id, { ...L.moriSeat, yaw: L.moriSeat.yaw + side * STAFF.look.turn });
        mori.lookUntil = t + STAFF.look.hold;
        this.world.emit({ id: mori.id, phase: 'look', at: r3(mv.pos), why: side < 0 ? 'the office' : 'the counter' });
        this.lookK++;
        this.nextLook = t + staffGap(STAFF_IDS.mori, 'look', this.lookK, STAFF.look.min, STAFF.look.max);
      }
    }
    // The blind check.
    if (this.checkDue !== null && t >= this.checkDue) {
      const pair = [STAFF_IDS.hallA, STAFF_IDS.hallB].map((id) => this.view(id, all)).filter((g): g is StaffGuardView => !!g && CALM.has(g.state));
      const idle = pair.filter((g) => !this.members.get(g.id)?.job);
      const pick = nearestResponder(idle.length > 0 ? idle : pair, L.check.pos, ['officer']);
      const m = pick ? this.members.get(pick) : undefined;
      if (m) {
        this.checkDue = null;
        this.start(m, 'check', [{ point: { pos: [...L.check.pos], yaw: L.check.yaw, wait: STAFF.check.look, look: true }, arrive: 'checked' }], 'check', 'camera:blind', L.check.pos);
      }
    }
  }

  /** The feed was cut (`camera:blind`): one of the pair goes to look `check.delay` s later (once). */
  blind(): void {
    if (this.blindAt !== null) return;
    this.blindAt = this.clock;
    this.checkDue = checkAt(this.clock);
  }

  /** The keypad's alarm rang at `pos`: the nearest officer walks to the pad (one at a time). Returns his id. */
  alarm(pos: Vec3Tuple): string | null {
    if (this.dispatched) return null;
    const all = this.world.info().filter((g) => this.members.has(g.id) && CALM.has(g.state));
    const id = nearestResponder(all, pos, ['officer']);
    const m = id ? this.members.get(id) : undefined;
    if (!m) return null;
    this.dispatched = m.id;
    const L = this.layout;
    // Home is where he goes after the search; the search itself is the brain's (spots: beside the pad, the pad's middle).
    this.start(m, 'dispatch', [], 'dispatch', 'heist:alarm', L.pad.pos);
    this.world.tipOff(m.id, [[...L.pad.pos], [pos[0], pos[1], pos[2]]], STAFF.alarm.search);
    return m.id;
  }

  /** Debug staging: hold the schedule (nobody is sent anywhere new) or move the plan clock to `t`. */
  hold(on: boolean): void {
    this.held = on;
  }

  setClock(t: number): void {
    this.clock = Math.max(0, t);
  }

  snapshot(): StaffSnapshot {
    const jobs: StaffSnapshot['jobs'] = {};
    for (const m of this.members.values()) jobs[m.id] = m.job ? { kind: m.job.kind, reached: m.job.reached, legs: m.job.legs.length, since: Number((this.clock - m.job.started).toFixed(2)) } : null;
    const r = roundAt(this.roundK);
    return {
      clock: Number(this.clock.toFixed(2)),
      held: this.held,
      jobs,
      next: { stretch: Number(this.nextStretch.toFixed(2)), round: r.t, roundWho: r.who, coffee: Number(this.nextCoffee.toFixed(2)), look: Number(this.nextLook.toFixed(2)) },
      blindAt: this.blindAt,
      checkAt: this.blindAt === null ? null : checkAt(this.blindAt),
      checked: this.checkedBy,
      dispatched: this.dispatched,
    };
  }
}
