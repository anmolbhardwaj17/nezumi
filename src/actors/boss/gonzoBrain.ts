import { hashSeed } from '../../core/rng';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { FightGroup } from '../dobu/fightBrain';
import type { ArenaPose, ArenaSnapshot, BossArena } from './bossArena';
import type { GonzoActor } from './gonzoActor';
import { barsLeft } from './gonzoHealth';
import { GONZO, GONZO_BRAIN, type GonzoMove } from './tuning';
import { gonzoBossTrack } from '../../audio/music';

/**
 * P5-028 Gonzo's brain (GAME.md "Chapter 4 systems", Boss: Gonzo): picks his moves in the three phases of the fight. The actor
 * (`gonzoActor.ts`) plays them; the arena (`bossArena.ts`) says where things are; the grunts are the region's rivals
 * (`dobu/rivals.ts`, P3-014 rules) in a fight group whose attack token Gonzo shares, so one of them strikes at a time.
 *
 *   Phase 1 (3 bars): the charge (0.9 s scrape and red line, a straight 4.0 m/s run; a wall stuns him 3.0 s) when Haru stands
 *     1.3 m or more off, the slam (1.2 m ring after the 0.8 s raised paw) when he is close. The bar holds at its last tick until
 *     3 wall stuns (`GONZO.health.gates`).
 *   Phase 2 (bar 1 gone): a roar calls 3 grunts in by the ramps; he lobs junk (0.4 m shadow 0.8 s before it lands) as well.
 *   Phase 3 (bar 2 gone): `arena:phase` 3 floods the low ring; the grunts run; he keeps to the walkway while the water is over
 *     a wade (he never swims) and comes down once it is back to one. His bite is the parry cue (1.0 s tell, the red flash): a
 *     perfect block staggers him 2.0 s, and staggered in the current's lane (valve B) the water slams him into the wall. The
 *     last bar holds at its last tick: only the slam ends the fight (`boss:end`).
 *
 * Fairness: every strike is telegraphed at least `GONZO_BRAIN.minTell` s (his moves' own tells), no two strikes land inside
 * `GONZO_BRAIN.gap` s (he asks the shared token before each strike and gives it back once the strike is over), each costs 1
 * pip. Each phase start is a checkpoint (`boss:phase {n}`): Haru knocked out in the fight goes back to it with full pips
 * (`retry`).
 */

/** Haru as the brain sees him. */
export interface BrainFoe {
  pos: Vec3Tuple;
  yaw: number;
  out: boolean;
}

export interface GonzoBrainEnv {
  bus: EventBus<GameEvents>;
  arena: BossArena;
  foe(): BrainFoe | null;
  /** The attack token he shares with the grunts (the rival system's group `GONZO_GROUP`). */
  group: FightGroup;
  /** The brain steps the group's clock (no rival system steps it). */
  ownsGroup: boolean;
  /** Spawns the grunts at these doors (aware, in the group); returns their ids. */
  summon(doors: readonly ArenaPose[]): string[];
  /** These grunts stop fighting and run off (the flood). */
  callOff(ids: readonly string[]): void;
  /** Takes these grunts out at once (a retry). */
  removeRats(ids: readonly string[]): void;
  /** Haru back at a phase start: placed there, full pips, the knock out over. */
  resetHaru(p: ArenaPose): void;
}

/** The fight group name the grunts of his fight join (`RivalSpec.group`). */
export const GONZO_GROUP = 'gonzo';

export type BrainMode = 'off' | 'enter' | 'fight' | 'bar' | 'roar' | 'route' | 'over';

/** One strike as the fairness log keeps it: who, which move, when its telegraph started and when it could first hit (s). */
export interface StrikeNote {
  by: string;
  move: string;
  tellAt: number;
  at: number;
  tell: number;
}

interface PhaseStart {
  arena: ArenaSnapshot;
  ticks: number;
  wallStuns: number;
}

const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const r3 = (x: number): number => Math.round(x * 1000) / 1000;

export class GonzoBrain {
  phase: 0 | 1 | 2 | 3 = 0;
  mode: BrainMode = 'off';
  private clock = 0;
  private modeT = 0;
  private rest = 0;
  private picks = 0;
  private seed: number;
  /** The move he holds the token for (given back once its strike is over). */
  private holding: GonzoMove | null = null;
  private route: Vec3Tuple[] = [];
  private goal: Vec3Tuple | null = null;
  private planT = 0;
  private stuckFrom: { at: Vec3Tuple; t: number } | null = null;
  /** Seconds left of backing out of a stuck walk (no new plans meanwhile). */
  private unstickT = 0;
  private gruntIds: string[] = [];
  private summoned = false;
  /** P5-100: this summon's grunts were sent off by valve A's flood. */
  private flushed = false;
  /** P5-103: when (brain clock) this summon's grunts came. */
  private summonAt = -99;
  /** P5-100: when he last threw at Haru up on the walkway (brain clock). */
  private walkThrowAt = Number.NEGATIVE_INFINITY;
  /** P5-115: his throws on the low ring since his last charge or slam (`GONZO_BRAIN.throwsInRow` at most). */
  private lowThrows = 0;
  /** P5-115: the spot with a charge line at Haru he walks to once he is out of throws, and when it was picked. */
  private chargeSpot: { at: Vec3Tuple | null; foe: Vec3Tuple; t: number } | null = null;
  /**
   * P5-117: spots he reached but could not charge from (the line from where he stopped grazed past the wall's reach), for Haru
   * at `foe`; skipped by `findChargeSpot` until Haru moves or he makes a move. `spotWait`: how long he has stood at the spot.
   */
  private dudSpots: { foe: Vec3Tuple; at: Vec3Tuple[] } | null = null;
  private spotWait = 0;
  private readonly starts = new Map<number, PhaseStart>();
  private nextPhase: 2 | 3 = 2;
  private outcome: 'won' | null = null;
  private retries = 0;
  /** Gonzo's move under way (the fairness log reads its telegraph). */
  private moveSeen: { move: GonzoMove; at: number; struck: boolean; hits: number } | null = null;
  private readonly riv = new Map<string, number>();
  readonly strikes: StrikeNote[] = [];
  private readonly log: Array<{ t: number; kind: string; data?: unknown }> = [];
  private readonly offs: Array<() => void> = [];

  constructor(
    readonly gonzo: GonzoActor,
    private readonly env: GonzoBrainEnv,
  ) {
    this.seed = hashSeed(`gonzo_brain:${gonzo.id}`);
    // The grunts' strikes for the fairness log (their windup is the telegraph).
    this.offs.push(
      env.bus.on('rival:attack', (e) => {
        if (!this.gruntIds.includes(e.id)) return;
        if (e.phase === 'windup') this.riv.set(e.id, this.clock);
        else if (e.phase === 'strike') {
          const t0 = this.riv.get(e.id) ?? this.clock;
          this.noteStrike(e.id, e.kind, t0);
        }
      }),
    );
  }

  private rand(k: number, lo: number, hi: number): number {
    const u = hashSeed(`${this.seed}:${this.picks}:${k}`) / 4294967296;
    return lo + (hi - lo) * u;
  }

  private mission(type: string, data?: unknown): void {
    this.env.bus.emit('mission:event', { type, ...(data !== undefined ? { data } : {}) });
  }

  private note(kind: string, data?: unknown): void {
    this.log.push({ t: r3(this.clock), kind, ...(data !== undefined ? { data } : {}) });
    if (this.log.length > 60) this.log.shift();
  }

  private setMode(m: BrainMode): void {
    if (m === this.mode) return;
    this.note('mode', { from: this.mode, to: m });
    this.mode = m;
    this.modeT = 0;
  }

  private noteStrike(by: string, move: string, tellAt: number): void {
    const s: StrikeNote = { by, move, tellAt: r3(tellAt), at: r3(this.clock), tell: r3(this.clock - tellAt) };
    this.strikes.push(s);
    if (this.strikes.length > 80) this.strikes.shift();
  }

  get active(): boolean {
    return this.mode !== 'off' && this.mode !== 'over';
  }

  /** P5-029: the roar is under way and its grunts are still to come (the boss camera frames their doors ahead). */
  get summonDue(): boolean {
    return this.mode === 'roar' && !this.summoned && this.phase === 2;
  }

  get grunts(): readonly string[] {
    return this.gruntIds;
  }

  /**
   * P5-103: phase 2's grunts are in their stare down at the ramp tops (summoned under `gruntHold` s ago, valve A not yet
   * open): the fight strip tells a first time player that now is the time for valve A.
   */
  get stareDown(): boolean {
    return this.phase === 2 && !this.flushed && this.gruntIds.length > 0 && this.clock - this.summonAt < GONZO_BRAIN.gruntHold;
  }

  /**
   * Starts the fight at a phase (1 the arena intro; 2 or 3 a checkpoint start: health, the arena and Gonzo's place as the
   * phase start has them). Haru is left where he is unless `placeHaru`.
   */
  start(phase: 1 | 2 | 3 = 1, o: { placeHaru?: boolean; seed?: number } = {}): void {
    const g = this.gonzo;
    // P5-031: a fight seed (the fairness runs) varies his rests and move picks; none keeps the default.
    if (o.seed !== undefined) {
      this.seed = hashSeed(`gonzo_brain:${g.id}:${o.seed}`);
      this.picks = 0;
    }
    g.fightOn = true;
    // P5-028: only the current slam ends the fight: the last bar holds at its last tick against bites.
    g.health.gates[2] = Number.POSITIVE_INFINITY;
    this.outcome = null;
    this.phase = phase;
    const per = g.health.perBar;
    const ticks = (4 - phase) * per;
    const wallStuns = phase === 1 ? 0 : Math.max(g.health.wallStuns, GONZO.health.gates[0] ?? 0);
    g.setHealth(ticks, wallStuns);
    const pose = this.env.arena.phaseStart(phase);
    if (phase > 1 || o.placeHaru) g.place(pose.gonzo.pos, pose.gonzo.yaw);
    this.starts.clear();
    this.starts.set(phase, { arena: this.env.arena.snapshot(), ticks, wallStuns });
    this.clearMoves();
    this.walkThrowAt = Number.NEGATIVE_INFINITY;
    this.hitsSeen = g.info().hits;
    if (phase === 3) {
      // A start at phase 3 (a checkpoint, staging): the flood is under way as the phase start has it.
      this.env.bus.emit('arena:phase', { phase: 3 });
      const s3 = this.starts.get(3);
      if (s3) s3.arena = this.env.arena.snapshot();
    }
    if (phase === 1) {
      this.setMode('enter');
      this.mission('gonzo_enters');
    } else this.setMode(phase === 2 ? 'roar' : 'fight');
    if (phase === 2) {
      this.summoned = false;
      g.startMove('roar');
    }
    // P5-029: Haru placed once the fight's mode is set: the camera's settle at the placing already frames the fight (the
    // boss camera, with the doors of a phase 2 roar).
    if (o.placeHaru) this.env.resetHaru(pose.haru);
    this.emitPhase(phase, false);
  }

  /** Ends the brain (the fight is called off: a mission's own end, the region unloading). The grunts are left. */
  stop(): void {
    // P5-030: a fight called off mid way ends its boss music (a won fight ended it already).
    if (this.mode !== 'off' && this.mode !== 'over') this.env.bus.emit('music:boss', { track: null });
    this.release();
    this.clearMoves();
    this.gonzo.idle();
    this.setMode('off');
  }

  private emitPhase(n: number, retry: boolean): void {
    this.env.bus.emit('boss:phase', { id: this.gonzo.id, n, retry });
    // P5-030: the boss music's phase layer (the bed swaps to the phase's loop; a mission's own script may raise it again).
    this.env.bus.emit('music:boss', { track: gonzoBossTrack(n) });
    this.mission('boss_phase', { n, retry });
    this.note('phase', { n, retry });
  }

  private clearMoves(): void {
    this.lowThrows = 0;
    this.chargeSpot = null;
    this.dudSpots = null;
    this.spotWait = 0;
    this.route = [];
    this.goal = null;
    this.stuckFrom = null;
    this.unstickT = 0;
    this.rest = 0;
    this.moveSeen = null;
  }

  private release(): void {
    if (this.holding !== null) this.env.group.release(this.gonzo.id);
    this.holding = null;
  }

  /**
   * Haru was knocked out in the fight (the runtime asks before its own knock out path): everything goes back to this phase's
   * start (Gonzo's place and health, the arena, the grunts called again in phase 2) and Haru stands at its start with full pips.
   * Returns false when no fight is on.
   */
  retry(): boolean {
    if (!this.active) return false;
    const n = this.phase === 0 ? 1 : this.phase;
    const s = this.starts.get(n);
    const g = this.gonzo;
    this.release();
    this.clearMoves();
    if (this.gruntIds.length > 0) this.env.removeRats(this.gruntIds);
    this.gruntIds = [];
    this.walkThrowAt = Number.NEGATIVE_INFINITY;
    if (s) {
      this.env.arena.restore(s.arena);
      g.setHealth(s.ticks, s.wallStuns);
    }
    g.idle();
    const pose = this.env.arena.phaseStart(n as 1 | 2 | 3);
    g.place(pose.gonzo.pos, pose.gonzo.yaw);
    if (n === 2) {
      this.summoned = false;
      this.setMode('roar');
      g.startMove('roar');
    } else this.setMode(n === 1 ? 'enter' : 'fight');
    // P5-029: Haru placed once the mode is set (the camera's settle frames the phase start as the fight has it).
    this.env.resetHaru(pose.haru);
    this.retries++;
    this.mission(`retry_phase${n}`);
    this.emitPhase(n, true);
    this.rest = GONZO_BRAIN.enter;
    return true;
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.release();
  }

  /** One sim step, before Gonzo's own. */
  step(dt: number): void {
    if (this.mode === 'off') return;
    this.clock += dt;
    this.modeT += dt;
    if (this.env.ownsGroup) this.env.group.step(dt);
    if (this.mode === 'over') return;
    const g = this.gonzo;
    this.watchMove();
    if (!g.alive()) return this.end();
    this.watchToken();
    this.watchValveA();
    // A bar gone: the next phase (after the slow motion).
    const bl = barsLeft(g.health);
    if (this.mode !== 'bar') {
      if (this.phase === 1 && bl <= 2) this.toBar(2);
      else if (this.phase === 2 && bl <= 1) this.toBar(3);
    }
    switch (this.mode) {
      case 'enter':
        if (this.modeT >= GONZO_BRAIN.enter) this.setMode('fight');
        break;
      case 'bar':
        if (this.modeT >= GONZO_BRAIN.barPause) this.beginPhase(this.nextPhase);
        break;
      case 'roar':
        this.stepRoar();
        break;
      case 'route':
        if (this.followRoute(dt)) this.setMode('fight');
        break;
      case 'fight':
        this.fight(dt);
        break;
      default:
        break;
    }
  }

  /**
   * P5-100: valve A's flood sends phase 2's grunts off (they do not fight in the water, as in phase 3's flood): the player's
   * answer to the roar. Grunts called in while it is already open leave at once.
   */
  private watchValveA(): void {
    if (this.phase !== 2 || this.flushed || this.gruntIds.length === 0 || !this.env.arena.valveOpen('valve_a')) return;
    this.flushed = true;
    this.env.callOff(this.gruntIds);
    this.mission('grunts_flushed', { ids: [...this.gruntIds] });
    this.note('flushed', { ids: [...this.gruntIds] });
  }

  private toBar(next: 2 | 3): void {
    this.release();
    this.clearMoves();
    this.nextPhase = next;
    this.setMode('bar');
  }

  private beginPhase(n: 2 | 3): void {
    const g = this.gonzo;
    this.phase = n;
    g.idle();
    this.starts.set(n, { arena: this.env.arena.snapshot(), ticks: g.health.ticks, wallStuns: g.health.wallStuns });
    if (n === 3) {
      // The flood: the world floods the low ring and sinks the platforms; the grunts run from the water.
      this.env.bus.emit('arena:phase', { phase: 3 });
      this.mission('arena_flood');
      if (this.gruntIds.length > 0) this.env.callOff(this.gruntIds);
      // The checkpoint has the flood (the arena's snapshot after the phase's hazards started).
      const s = this.starts.get(3);
      if (s) s.arena = this.env.arena.snapshot();
    }
    this.summoned = n === 3;
    g.startMove('roar');
    this.setMode('roar');
    this.emitPhase(n, false);
  }

  private stepRoar(): void {
    const g = this.gonzo;
    const i = g.info();
    if (!this.summoned && i.act === 'roar' && i.phase !== 'tell') {
      this.summoned = true;
      this.mission('gonzo_roar');
      if (this.phase === 2) {
        const doors = this.env.arena.gruntDoors().slice(0, GONZO_BRAIN.grunts);
        this.gruntIds = this.env.summon(doors);
        this.summonAt = this.clock;
        this.flushed = false;
        this.mission('grunts_summoned', { ids: [...this.gruntIds] });
      }
    }
    if (i.act !== 'roar') {
      this.rest = this.rand(1, GONZO_BRAIN.rest[0], GONZO_BRAIN.rest[1]);
      this.setMode('fight');
    }
  }

  private end(): void {
    if (this.mode === 'over') return;
    this.release();
    this.outcome = 'won';
    this.setMode('over');
    this.env.bus.emit('boss:end', { id: this.gonzo.id, outcome: 'won' });
    this.env.bus.emit('music:boss', { track: null });
    this.mission('gonzo_beaten');
  }

  /** Gonzo's move under way: the mission's cue events and the fairness log's telegraph and strike times. */
  private watchMove(): void {
    const g = this.gonzo;
    const i = g.info();
    const m = i.move;
    if (m && (!this.moveSeen || this.moveSeen.move !== m || i.t < this.clock - this.moveSeen.at - 0.05)) {
      // A new move (its clock restarted).
      this.moveSeen = { move: m, at: this.clock - i.t, struck: false, hits: i.struck };
      if (m === 'charge') this.mission('gonzo_charge_tell');
      else if (m === 'slam') this.mission('gonzo_slam_tell');
      else if (m === 'bite') {
        this.mission('gonzo_bite_tell');
        this.mission('gonzo_parry_cue');
      } else if (m === 'throw') this.mission('junk_throw');
    }
    const s = this.moveSeen;
    if (s && !s.struck && m === s.move) {
      const hitNow = m === 'throw' ? i.phase === 'recover' : i.phase === 'strike';
      if (hitNow && m !== 'roar') {
        s.struck = true;
        // The junk hits where it lands (0.8 s after the release): its whole time in the air counts as telegraph.
        if (m === 'throw') this.pendingJunk = s.at;
        else this.noteStrike(g.id, m, s.at);
        if (m === 'charge') this.mission('gonzo_charge');
      }
    }
    if (this.pendingJunk !== null && i.junk === null && !(i.act === 'throw' && i.phase === 'tell')) {
      this.noteStrike(g.id, 'throw', this.pendingJunk);
      this.pendingJunk = null;
    }
    // A charge that ended without touching Haru: a miss (the mission's "he missed" line).
    if (s && s.move === 'charge' && m !== 'charge') {
      // A run that met a wall on its first step (no step showed its run): it struck all the same.
      if (!s.struck && this.clock - s.at >= GONZO.charge.tell - 0.05) {
        s.struck = true;
        this.noteStrike(g.id, 'charge', s.at);
        this.mission('gonzo_charge');
      }
      this.note('charge_end', { act: i.act, at: i.pos });
      if (i.struck === s.hits) this.mission('gonzo_miss');
      this.moveSeen = null;
    } else if (s && m !== s.move) this.moveSeen = null;
    if (i.act === 'stagger' && i.parried && !this.staggerSeen) {
      this.staggerSeen = true;
      this.mission('parry');
      this.mission('gonzo_staggered');
    } else if (i.act !== 'stagger') this.staggerSeen = false;
    if (i.act === 'stun' && !this.stunSeen) {
      this.stunSeen = true;
      this.mission('gonzo_stunned');
    } else if (i.act !== 'stun') this.stunSeen = false;
    if (i.hits > this.hitsSeen) this.mission('gonzo_hurt', { ticks: i.health.ticks });
    this.hitsSeen = i.hits;
  }

  private pendingJunk: number | null = null;
  private staggerSeen = false;
  private stunSeen = false;
  private hitsSeen = 0;

  /** The token goes back once the strike he holds it for is over (the junk: once it landed). */
  private watchToken(): void {
    const h = this.holding;
    if (!h) return;
    const i = this.gonzo.info();
    let done = false;
    if (i.act === 'stun' || i.act === 'stagger' || i.act === 'fall' || i.act === 'idle' || i.act === 'walk') done = h !== 'throw' || i.junk === null;
    else if (h === 'throw') done = i.junk === null && i.phase === 'recover' && i.act === 'throw' && i.t > GONZO.throwJunk.release + GONZO.throwJunk.flight;
    else if (i.move === h && i.phase === 'recover') done = true;
    if (done) this.release();
  }

  /** Asks the token and starts `move`; false when another holds it (or he cannot start it now). */
  private tryMove(move: GonzoMove, o: { yaw?: number; to?: Vec3Tuple } = {}): boolean {
    if (this.rest > 0) return false;
    const g = this.gonzo;
    if (!this.env.group.request(g.id)) return false;
    if (!g.startMove(move, o)) {
      this.env.group.release(g.id);
      return false;
    }
    this.holding = move;
    this.picks++;
    if (move !== 'throw' && move !== 'roar') {
      this.lowThrows = 0;
      this.chargeSpot = null;
      this.dudSpots = null;
    }
    this.spotWait = 0;
    this.route = [];
    this.goal = null;
    const c = g.info().charge;
    this.note('move', { move, at: g.feet.map(r3), ...(c ? { len: c.len, yaw: c.yaw } : {}) });
    return true;
  }

  /** Walks to `to` by the arena's route (re-planned when the goal moves). Returns true once there (or nothing to do). */
  private goTo(to: Vec3Tuple, dt: number, stop = 0.05): boolean {
    const g = this.gonzo;
    const me = g.feet;
    if (flat(me, to) <= stop && Math.abs(me[1] - to[1]) < 0.3) {
      if (g.currentAct === 'walk') g.idle();
      this.route = [];
      this.goal = null;
      return true;
    }
    this.planT -= dt;
    if (!this.goal || flat(this.goal, to) > 0.2 || this.planT <= 0 || this.route.length === 0) {
      this.goal = [...to];
      this.route = this.env.arena.route(me, to);
      this.planT = 0.5;
      // The last leg stops `stop` m short of the goal (walking into Haru is the push out's to stop).
      const last = this.route[this.route.length - 1];
      const prev = this.route.length > 1 ? this.route[this.route.length - 2] : me;
      if (last && prev && stop > 0.05) {
        const d = flat(prev, last);
        if (d > stop) {
          const k = (d - stop) / d;
          this.route[this.route.length - 1] = [prev[0] + (last[0] - prev[0]) * k, last[1], prev[2] + (last[2] - prev[2]) * k];
        }
      }
      this.walkNext(true);
    }
    return this.followRoute(dt);
  }

  private walkNext(force = false): void {
    const g = this.gonzo;
    const next = this.route[0];
    if (!next) return;
    if (force || g.currentAct !== 'walk') g.walk(next);
  }

  /** Steps the walk along the route; true when it is done. A walk with no headway for `stuck` s gives up. */
  private followRoute(dt: number): boolean {
    const g = this.gonzo;
    if (this.route.length === 0) return true;
    const me = g.feet;
    const next = this.route[0] as Vec3Tuple;
    if (flat(me, next) < 0.06 || g.currentAct === 'idle') {
      this.route.shift();
      if (this.route.length === 0) return true;
      this.walkNext(true);
    } else if (g.currentAct !== 'walk') this.walkNext(true);
    if (!this.stuckFrom || flat(this.stuckFrom.at, me) > 0.05) this.stuckFrom = { at: me, t: 0 };
    else {
      this.stuckFrom.t += dt;
      if (this.stuckFrom.t >= GONZO_BRAIN.stuck) {
        this.note('stuck', { at: me.map(r3), unstick: this.unstickT > 0 });
        this.stuckFrom = null;
        // P5-117: stuck on the way to a charge spot (a junk pile in the way): that spot is a dud too.
        const cs = this.chargeSpot;
        if (cs?.at && this.goal && flat(this.goal, cs.at) < 0.3) this.dudSpot(cs.at, cs.foe);
        if (this.unstickT <= 0) {
          // Back out of it (a junk pile, a ramp's side): the open way nearest to the room's middle (or straight back), 0.6 m.
          const inward = this.env.arena.nearestLow(me, 1.5);
          const want = flat(inward, me) > 0.3 ? Math.atan2(inward[0] - me[0], inward[2] - me[2]) : g.heading + Math.PI;
          let yaw = want;
          for (const off of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.6, -1.6, 2.0, -2.0, 2.4, -2.4, Math.PI]) {
            if (g.canStep(want + off, 0.6)) {
              yaw = want + off;
              break;
            }
          }
          const back: Vec3Tuple = [me[0] + Math.sin(yaw) * 0.6, me[1], me[2] + Math.cos(yaw) * 0.6];
          this.route = [back];
          this.goal = null;
          this.unstickT = GONZO_BRAIN.unstick;
          g.walk(back);
          return false;
        }
        this.route = [];
        this.goal = null;
        this.unstickT = 0;
        g.idle();
        this.rest = 0.3;
        return true;
      }
    }
    return false;
  }

  /** The fight: a move when one fits and the token is his; otherwise he closes in or stalks. */
  private fight(dt: number): void {
    const g = this.gonzo;
    const act = g.currentAct;
    const f = this.env.foe();
    if (act === 'stun' || act === 'stagger') {
      // P5-105: a parried stagger rests longer (the window to turn a valve after a parry).
      this.rest = Math.max(this.rest, g.stunned() && act === 'stagger' ? GONZO_BRAIN.restAfterParry : GONZO_BRAIN.restAfterStun);
      this.route = [];
      return;
    }
    if (act !== 'idle' && act !== 'walk') {
      // A move under way: the breath after it.
      this.rest = Math.max(this.rest, this.rand(1, GONZO_BRAIN.rest[0], GONZO_BRAIN.rest[1]));
      return;
    }
    this.rest = Math.max(0, this.rest - dt);
    if (this.unstickT > 0) {
      this.unstickT -= dt;
      if (!this.followRoute(dt) && this.unstickT > 0) return;
      this.unstickT = 0;
      this.route = [];
    }
    if (!f || f.out) {
      if (act === 'walk') g.idle();
      return;
    }
    if (this.phase === 3) this.fightPhase3(f, dt);
    else this.fightLow(f, dt);
  }

  /** Phases 1 and 2: on the low ring. */
  private fightLow(f: BrainFoe, dt: number): void {
    const B = GONZO_BRAIN;
    const A = this.env.arena;
    const g = this.gonzo;
    const me = g.feet;
    const mine = A.where(me);
    // A ramp's foot (a few cm up it) is the fight floor too.
    if (mine !== 'low' && !(mine === 'ramp' && me[1] < 0.15)) {
      // Back down to the fight floor (a charge took him up a ramp).
      this.goTo(A.nearestLow(me, 0.6), dt);
      return;
    }
    const d = flat(me, f.pos);
    const hers = A.where(f.pos);
    const level = Math.abs(f.pos[1] - me[1]) < 0.12;
    if (hers === 'low' || (hers === 'ramp' && level)) {
      if (d <= B.slamWithin && this.tryMove('slam')) return;
      // P5-115: out of throws (`throwsInRow` since his last charge or slam): no more junk until he has charged.
      const throwOk = this.phase === 2 && d >= B.throwFrom && d <= B.throwTo && this.lowThrows < B.throwsInRow;
      // He charges at Haru with a wall behind him in reach (a run that would only skid out is not worth it to him).
      // The line must also reach Haru (not a wall between them).
      const line = d >= B.chargeFrom && d <= B.chargeTo ? g.chargeLength(Math.atan2(f.pos[0] - me[0], f.pos[2] - me[2])) : 0;
      const chargeOk = line > d - GONZO.nose && line < GONZO.charge.maxDist - 0.05;
      if (throwOk && (!chargeOk || this.rand(2, 0, 1) < B.throwShare) && this.tryMove('throw', { to: [...f.pos] })) {
        this.lowThrows++;
        return;
      }
      if (chargeOk && this.tryMove('charge')) return;
      if (!chargeOk && this.phase === 2) {
        // P5-115: phase 2 with no charge line from here: between throws (and once out of them) he walks round to a spot that
        // has one (a wall in reach behind Haru) rather than straight in, so a Haru who keeps his distance still gets a charge.
        const spot = this.findChargeSpot(f);
        if (spot) {
          // P5-117: at the spot and still no line from where he stopped (a line that grazes a far wall: a few cm off the spot
          // it runs past the charge's reach): after `spotWait` s the spot is a dud and he tries the next one, then closes in.
          // He stood there for ever (out of throws, Haru still at the bait spot: M40's 345 s stall).
          if (flat(me, spot) < 0.25) {
            this.spotWait += dt;
            if (this.spotWait >= B.spotWait) {
              this.dudSpot(spot, f.pos);
              return;
            }
          } else this.spotWait = 0;
          if (this.goTo(spot, dt, 0.08) && g.currentAct === 'walk') g.idle();
          return;
        }
      }
      // No move fits (or no wall behind Haru): he closes in (the slam, or a line with a wall in reach).
      if (d > B.slamWithin - 0.05) this.goTo(f.pos, dt, B.slamWithin - 0.15);
      else if (g.currentAct === 'walk') g.idle();
      return;
    }
    // Haru up out of his reach: junk at him (phase 2; P5-100 at most every `walkThrow` s), or under him on the low ring.
    if (this.phase === 2 && d <= B.throwTo && this.clock - this.walkThrowAt >= B.walkThrow && this.tryMove('throw', { to: [...f.pos] })) {
      this.walkThrowAt = this.clock;
      return;
    }
    this.goTo(A.nearestLow(f.pos, 0.55), dt, 0.1);
  }

  /**
   * P5-115: a spot on the low ring `chargeStand` m off Haru from which his charge line runs through Haru into a wall in reach
   * (the same test as the charge itself), the nearest to Gonzo; re-picked every 0.5 s or when Haru moved. Null when none fits
   * (Haru in the open middle: he closes in to slam instead).
   */
  private findChargeSpot(f: BrainFoe): Vec3Tuple | null {
    const g = this.gonzo;
    const me = g.feet;
    const c = this.chargeSpot;
    if (c && this.clock - c.t < 0.5 && flat(c.foe, f.pos) < 0.3) return c.at;
    // P5-117: the duds are for Haru where he stood; past `spotDuds` of them he closes in instead.
    if (this.dudSpots && flat(this.dudSpots.foe, f.pos) >= 0.3) this.dudSpots = null;
    const duds = this.dudSpots?.at ?? [];
    if (duds.length >= GONZO_BRAIN.spotDuds) {
      this.chargeSpot = { at: null, foe: [...f.pos], t: this.clock };
      return null;
    }
    const A = this.env.arena;
    const max = GONZO.charge.maxDist - 0.3;
    let best: Vec3Tuple | null = null;
    let bestD = Number.POSITIVE_INFINITY;
    for (let k = 0; k < 24; k++) {
      const yaw = (k / 24) * Math.PI * 2;
      const ux = Math.sin(yaw);
      const uz = Math.cos(yaw);
      for (const s of GONZO_BRAIN.chargeStand) {
        const at: Vec3Tuple = [f.pos[0] - ux * s, me[1], f.pos[2] - uz * s];
        const dMe = flat(me, at);
        if (dMe >= bestD) continue;
        if (A.where(at) !== 'low') continue;
        if (duds.some((p) => flat(p, at) < 0.35)) continue;
        const line = g.chargeLengthFrom(at, yaw);
        if (line > s - GONZO.nose + 0.1 && line < max) {
          best = at;
          bestD = dMe;
          break;
        }
      }
    }
    this.chargeSpot = { at: best, foe: [...f.pos], t: this.clock };
    if (best && (!c?.at || flat(c.at, best) > 0.3)) this.note('charge_spot', { at: best.map(r3), throws: this.lowThrows });
    return best;
  }

  /** P5-117: the spot he stands at gives no charge line: skip it (and spots within 0.35 m) while Haru stays put. */
  private dudSpot(spot: Vec3Tuple, foe: Vec3Tuple): void {
    if (!this.dudSpots || flat(this.dudSpots.foe, foe) >= 0.3) this.dudSpots = { foe: [...foe], at: [] };
    this.dudSpots.at.push([...spot]);
    this.note('spot_dud', { at: spot.map(r3), duds: this.dudSpots.at.length, me: this.gonzo.feet.map(r3) });
    this.chargeSpot = null;
    this.spotWait = 0;
  }

  /** Phase 3: the walkway while the flood is up; the low ring once it is a wade again. */
  private fightPhase3(f: BrainFoe, dt: number): void {
    const B = GONZO_BRAIN;
    const A = this.env.arena;
    const g = this.gonzo;
    const me = g.feet;
    const mine = A.where(me);
    const hers = A.where(f.pos);
    const d = flat(me, f.pos);
    // Over a wade now, or a flood on its way up (phase 3's rise): he keeps out of it.
    const wet = A.level() > B.wadeMax || A.waterGoal() > B.wadeMax;
    const sameLevel = Math.abs(f.pos[1] - me[1]) < 0.15;
    if (wet) {
      if (mine !== 'walk' && mine !== 'plat') {
        this.goTo(A.nearestWalk(me), dt);
        return;
      }
      if (hers === 'walk' && sameLevel) {
        if (d <= B.biteWithin && this.tryMove('bite')) return;
        if (d >= B.walkCharge[0] && d <= B.walkCharge[1] && this.chordOnWalk(me, f.pos) && this.tryMove('charge')) return;
        this.goTo(f.pos, dt, B.biteStop);
        return;
      }
      if (d >= B.throwFrom * 0.8 && d <= B.throwTo && this.tryMove('throw', { to: [...f.pos] })) return;
      this.goTo(A.nearestWalk(f.pos), dt, 0.1);
      return;
    }
    // The water is a wade (or the room dry): he hunts Haru where he is.
    if ((hers === 'low' || hers === 'ramp') && (mine === 'low' || mine === 'ramp') && sameLevel) {
      if (d <= B.biteWithin && this.tryMove('bite')) return;
      if (d >= 2.0 && d <= B.throwTo && this.rand(3, 0, 1) < 0.35 && this.tryMove('throw', { to: [...f.pos] })) return;
      this.goTo(f.pos, dt, B.biteStop);
      return;
    }
    if (hers === 'walk' && mine === 'walk' && sameLevel) {
      if (d <= B.biteWithin && this.tryMove('bite')) return;
      this.goTo(f.pos, dt, B.biteStop);
      return;
    }
    if (hers === 'plat' || hers === 'out') {
      if (d <= B.throwTo && this.tryMove('throw', { to: [...f.pos] })) return;
      this.goTo(A.nearestWalk(f.pos), dt, 0.1);
      return;
    }
    // Haru on another floor than his: go to him (down a ramp or up one).
    this.goTo(f.pos, dt, B.biteStop);
  }

  /** The straight run from `a` to `b` keeps on the walkway (its middle and quarter points). */
  private chordOnWalk(a: Vec3Tuple, b: Vec3Tuple): boolean {
    for (const k of [0.25, 0.5, 0.75, 1.1]) {
      const p: Vec3Tuple = [a[0] + (b[0] - a[0]) * k, a[1], a[2] + (b[2] - a[2]) * k];
      if (this.env.arena.where(p) !== 'walk') return false;
    }
    return true;
  }

  /** Debug read (`region('boss')`, the bot, the scenarios). */
  info(): {
    phase: number;
    mode: BrainMode;
    t: number;
    holding: GonzoMove | null;
    token: string | null;
    rest: number;
    grunts: string[];
    retries: number;
    outcome: string | null;
    route: Vec3Tuple[];
    strikes: StrikeNote[];
    minGap: number | null;
    minTell: number | null;
    log: Array<{ t: number; kind: string; data?: unknown }>;
  } {
    let minGap: number | null = null;
    let minTell: number | null = null;
    for (let i = 0; i < this.strikes.length; i++) {
      const s = this.strikes[i] as StrikeNote;
      minTell = minTell === null ? s.tell : Math.min(minTell, s.tell);
      if (i > 0) {
        const gap = s.at - (this.strikes[i - 1] as StrikeNote).at;
        minGap = minGap === null ? gap : Math.min(minGap, gap);
      }
    }
    return {
      phase: this.phase,
      mode: this.mode,
      t: r3(this.clock),
      holding: this.holding,
      token: this.env.group.holder,
      rest: r3(this.rest),
      grunts: [...this.gruntIds],
      retries: this.retries,
      outcome: this.outcome,
      route: this.route.map((p) => p.map(r3) as Vec3Tuple),
      strikes: this.strikes.slice(-30),
      minGap: minGap === null ? null : r3(minGap),
      minTell: minTell === null ? null : r3(minTell),
      log: this.log.slice(-30),
    };
  }
}
