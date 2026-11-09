import { hashSeed } from '../../core/rng';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { ShiroArena, ShiroPose, StrikeLine } from './shiroArena';
import { ShiroBossActor } from './shiroActor';
import { SHIRO_BOSS } from './shiroTuning';

/**
 * P6-031 Shiro's brain (GAME.md "Chapter 5 systems", Boss: Shiro): picks his moves in the three phases of the rooftop fight. The actor (`shiroActor.ts`) plays them, the
 * arena (`shiroArena.ts`, the roof's `roofArena`) says where things are, the hazards and the tail hold do their own work and report on the bus.
 *
 *   Phase 1: he stalks Tetsu in his corner, feinting at him. A squeak, a noise of 2 m or more or a bite on his tail draws him to Haru for 12 s. A pounce that ends in a tank leg
 *     or the mast is a slam and a 2.5 s stun, a tick of his will. Three slams end the phase.
 *   Phase 2: gusts every 7 to 9 s (the region's clock runs from this phase's start, so they fall the same on every run). He ambushes from cover, a pounce with a gust flies 1.5x
 *     (the ring shows it), he goes for a rat gnawing a bolt. Each bolt is a tick. After the third the letter creaks and he runs for the pocket.
 *   Phase 3: the letter's shake takes him off the wet edge: the tail hold. `shiro_pulled_up` takes the last of his will, its `done` ends the fight.
 *
 * The P5 lessons, as rules of this file:
 *   Clocks: every timer is a count of whole sim steps from this fight's own start (`steps`, reset by a retry). Nothing reads the page's sim time, an event's `t` or a float sum.
 *   Reset: a start or a retry clears the clocks, the picks (the RNG is a hash of seed, pick count and slot) and the spot memory. A fight seed re-seeds his picks.
 *   No idle: on the move he bounds (a telegraphed leap along his way) rather than go `tellBy` s without a tell. Standing, a spot with no strike from it, or no spot at all, counts
 *     toward giving up on it (`spotWait`, `spotDuds`, the P5-117 rule); past `spotDuds` he closes in and swipes, whatever stands between them.
 *   Fairness: his moves carry the 0.8 s tell, and he never starts a tell that would strike inside `minGap` s of the last strike.
 */
export const SHIRO_BRAIN = {
  /** The hold before phase 1's first move (s). */
  enter: 0.6,
  /** Drawn to Haru (s). */
  draw: 12,
  /** The noise that draws him, by phase (m). A sneak on steel is 2.1 m: phase 1's 2 m hears it, phase 2's 2.5 m does not (decisions.md P6-031). */
  drawNoise: { 1: 2, 2: 2.5 } as Record<number, number>,
  /** The breath after a move (s), picked per move. Phase 2's is longer: 3 s of teeth have to fit between his strikes, with the step back to the bolt. */
  rest: [0.25, 0.7] as const,
  rest2: [1.0, 1.7] as const,
  /** After a pin lets go (s): Haru's time to run. Phase 1's is longer (P6-078: hits 3 to 5 s apart outran the pip that comes back per 10 s, a novice died 5 times in 15 phase 1 runs; with 3.5 s a pinned rat is hit again about 6 s later). */
  restAfterPin: { 1: 3.5, 2: 1.3 } as Record<number, number>,
  /** Never two strikes inside this (s). */
  minGap: 1.2,
  /** Within this he swipes (m): the swipe's reach and half its step in. */
  swipeWithin: 0.68,
  /** A pounce starts this far inside his reach (m). */
  reachPad: 0.08,
  /** A pounce leads a moving rat by what the tell takes, at most `leadMax` m (the ring shows where). */
  lead: { sec: 0.8, max: 0.9, from: 0.3 },
  /** On the move he is in a tell by this long after his last one (s): 6 s is the rule. */
  tellBy: 4.4,
  /** Stalking Tetsu: the next feint this long after the last tell (s), landing `feintShort` m short of him. */
  feint: [2.6, 3.8] as const,
  feintShort: 0.5,
  /** Near a stand he stalks (m). */
  stalkNear: 0.7,
  /** Stands round Haru (m off him) he tries a pounce from, on the floor and at the catwalk's deck; the yaws tried. */
  stands: [1.55, 1.25, 0.95] as const,
  deckStands: [1.08, 0.95, 0.75] as const,
  yaws: 24,
  /** How near a stand counts as there (m), and how far Haru moves before the stand is looked for again (m). */
  atSpot: 0.25,
  moved: 0.3,
  /** P5-117: this long at a stand with no strike, or with no stand at all, is a dud (s); after `spotDuds` he gives up on it and closes in. */
  spotWait: 0.8,
  spotDuds: 3,
  /** Skips stands this near a dud (m). */
  dudNear: 0.35,
  /** Closing in: how far off Haru he stops to swipe (m). */
  close: 0.5,
  /** The walk's plan is looked at again after this (s). */
  plan: 0.5,
  /** Waiting in cover (s), and how near Haru a cover may be (m). */
  ambush: [1.2, 2.4] as const,
  coverNear: 1.0,
  /** A gust's warning this far on counts as a gust at take off. */
  gustWarn: 0.33,
} as const;

/** Whole sim steps of a time (s). */
const STEP_HZ = 60;
const steps = (sec: number): number => Math.round(sec * STEP_HZ);

const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const yawTo = (a: Vec3Tuple, b: Vec3Tuple): number => Math.atan2(b[0] - a[0], b[2] - a[2]);
const r3 = (x: number): number => Math.round(x * 1000) / 1000;
const r3v = (p: Vec3Tuple): Vec3Tuple => [r3(p[0]), r3(p[1]), r3(p[2])];

export interface ShiroBrainFoe {
  pos: Vec3Tuple;
  yaw: number;
  out: boolean;
}

export interface ShiroBrainEnv {
  bus: EventBus<GameEvents>;
  arena: ShiroArena;
  foe(): ShiroBrainFoe | null;
  /** The typhoon gust now: the push and the warning, 0..1. */
  gust(): { level: number; warn: number };
  /** Puts the region's gust clock at `t`: the fight's wind runs from its own start. */
  windClock(t: number): void;
  /** Haru back at a phase start: placed there, full pips, the knock out over. */
  resetHaru(p: ShiroPose): void;
  /** Starts and stops the tail hold (`BossHost`). */
  startHold(): boolean;
  stopHold(): void;
}

export type ShiroMode = 'off' | 'enter' | 'stalk' | 'hunt' | 'cover' | 'ambush' | 'shift' | 'flee' | 'slide' | 'hold' | 'over';

/** One strike: which move, when its tell started, when it left his body and when it could first hit, in steps of this fight. */
export interface ShiroStrike {
  move: string;
  tellAt: number;
  at: number;
  tell: number;
}

/** What he does this step. */
type Strike = { kind: 'swipe' } | { kind: 'pounce'; to: Vec3Tuple; line: StrikeLine; gust: boolean };

export interface ShiroStartOpts {
  placeHaru?: boolean;
  seed?: number;
  /** The negative control: a dud spot never counts toward giving up on it. */
  noDud?: boolean;
}

export class ShiroBrain {
  phase: 0 | 1 | 2 | 3 = 0;
  mode: ShiroMode = 'off';
  /** Whole sim steps since this fight (or its last retry) started, and in this mode. */
  private clock = 0;
  private modeT = 0;
  private seed: number;
  private picks = 0;
  private noDud = false;
  /** Drawn to Haru until this step. */
  private drawUntil = 0;
  /** No new move before this step. */
  private restUntil = 0;
  /** No strike may land before this step. */
  private lastStrike = -1000;
  private lastTell = 0;
  private tellOpen: { move: string; at: number; left: number | null } | null = null;
  private afterMove = false;
  private slams = 0;
  private holdOn = false;
  private retries = 0;
  private outcome: 'won' | null = null;
  private feintAt = 0;
  private standI = 0;
  private ambushTo = 0;
  private coverSpot: Vec3Tuple | null = null;
  /** Haru a step ago, for the pounce's lead. */
  private lastFoe: Vec3Tuple | null = null;
  private foeVel: [number, number] = [0, 0];
  private route: Vec3Tuple[] = [];
  private routeGoal: Vec3Tuple | null = null;
  private planAt = 0;
  /** The stand he is going to, for Haru at `foe`, picked at step `t`; null `at`: there is none. */
  private spot: { at: Vec3Tuple | null; foe: Vec3Tuple; t: number } | null = null;
  /** P5-117 spot memory: the stands that gave nothing for Haru at `foe`, and how many times nothing was found at all. */
  private duds: { foe: Vec3Tuple; at: Vec3Tuple[]; none: number } | null = null;
  private spotWait = 0;
  /** Given up on a line: he walks in and swipes. */
  private closing = false;
  /** The fairness and no idle numbers of this fight (the steps of its clock). */
  readonly strikes: ShiroStrike[] = [];
  private readonly stats = { firstTell: -1, maxGap: 0, tells: 0, modeRun: 0, maxModeRun: 0 };
  private readonly log: Array<{ t: number; kind: string; data?: unknown }> = [];
  private readonly offs: Array<() => void> = [];

  constructor(
    readonly shiro: ShiroBossActor,
    private readonly env: ShiroBrainEnv,
  ) {
    this.seed = hashSeed(`shiro_brain:${shiro.id}`);
    const b = env.bus;
    this.offs.push(
      b.on('shiro:boss', (e) => {
        if (e.id === shiro.id) this.onActor(e.type, e.data);
      }),
      b.on('roof:hazard', (e) => this.onHazard(e.type, e.data)),
      b.on('noise:emit', (e) => this.onNoise(e)),
      b.on('gnaw:progress', (e) => {
        if (this.phase === 2 && e.id.startsWith('bolt_')) this.draw('gnaw');
      }),
      b.on('tail_hold:event', (e) => this.onTail(e.type)),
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
    this.log.push({ t: r3(this.clock / STEP_HZ), kind, ...(data !== undefined ? { data } : {}) });
    if (this.log.length > 120) this.log.shift();
  }

  private setMode(m: ShiroMode): void {
    if (m === this.mode) return;
    this.note('mode', { from: this.mode, to: m });
    this.mode = m;
    this.modeT = 0;
  }

  get active(): boolean {
    return this.mode !== 'off' && this.mode !== 'over';
  }

  /** A bite can draw him now: his tail is a target (`BossHost`). */
  get biteOpen(): boolean {
    return this.phase === 1 && this.active && this.mode !== 'shift';
  }

  /** Haru's teeth closed on his tail. */
  tailBitten(): void {
    this.mission('shiro_tail_bite');
    this.draw('bite');
  }

  private clearPlans(): void {
    this.route = [];
    this.routeGoal = null;
    this.planAt = 0;
    this.spot = null;
    this.duds = null;
    this.spotWait = 0;
    this.closing = false;
    this.coverSpot = null;
    this.afterMove = false;
    this.tellOpen = null;
  }

  /** Clears the fight's clocks and picks: what a start and a retry share. */
  private clearFight(): void {
    this.clearPlans();
    this.clock = 0;
    this.modeT = 0;
    this.picks = 0;
    this.drawUntil = 0;
    this.restUntil = 0;
    this.lastStrike = -1000;
    this.lastTell = 0;
    this.slams = 0;
    this.holdOn = false;
    this.feintAt = 0;
    this.standI = 0;
    this.ambushTo = 0;
    this.lastFoe = null;
    this.foeVel = [0, 0];
    this.strikes.length = 0;
    this.stats.firstTell = -1;
    this.stats.maxGap = 0;
    this.stats.tells = 0;
    this.stats.modeRun = 0;
    this.stats.maxModeRun = 0;
  }

  /** His will at a phase's start: phase 2 keeps the bolts already cut. */
  private ticksFor(n: 1 | 2 | 3): number {
    const per = this.shiro.will.perBar;
    if (n === 1) return per * 3;
    if (n === 2) return per * 2 - this.env.arena.cut();
    return per;
  }

  /**
   * Starts the fight at a phase (1 his stalk of Tetsu; 2 or 3 a checkpoint start: his will, the arena and his place as the phase's start has them). Haru is left where he is
   * unless `placeHaru`.
   */
  start(phase: 1 | 2 | 3 = 1, o: ShiroStartOpts = {}): void {
    const s = this.shiro;
    if (o.seed !== undefined) this.seed = hashSeed(`shiro_brain:${s.id}:${o.seed}`);
    this.noDud = o.noDud === true;
    this.clearFight();
    this.log.length = 0;
    this.outcome = null;
    this.retries = 0;
    s.fightOn = true;
    if (phase === 3 && !this.env.arena.letterDown()) this.env.arena.stageDown();
    this.env.arena.boltsOpen(phase > 1);
    const pose = this.env.arena.phaseStart(phase);
    s.reset(phase > 1 || o.placeHaru ? pose.shiro.pos : s.feet, phase > 1 || o.placeHaru ? pose.shiro.yaw : s.heading, this.ticksFor(phase));
    this.env.windClock(0);
    this.phase = phase;
    this.enterPhase(phase);
    if (phase === 1) this.mission('shiro_enters');
    if (o.placeHaru) this.env.resetHaru(pose.haru);
    this.emitPhase(phase, false);
  }

  private enterPhase(n: 1 | 2 | 3): void {
    if (n === 1) {
      this.restUntil = this.clock + steps(SHIRO_BRAIN.enter);
      this.setMode('enter');
    } else if (n === 2) {
      // He opens phase 2 for cover, from wherever the phase found him.
      this.afterMove = true;
      this.setMode('hunt');
    } else this.setMode('slide');
  }

  private emitPhase(n: number, retry: boolean): void {
    this.env.bus.emit('boss:phase', { id: this.shiro.id, n, retry });
    this.env.bus.emit('music:boss', { track: 'mus_boss_shiro' });
    this.mission('boss_phase', { n, retry });
    this.note('phase', { n, retry });
  }

  /** Ends the brain (the fight called off, the region unloading). */
  stop(): void {
    if (this.mode !== 'off' && this.mode !== 'over') this.env.bus.emit('music:boss', { track: null });
    this.env.stopHold();
    this.env.arena.boltsOpen(true);
    this.shiro.fightOn = false;
    this.shiro.idle();
    this.setMode('off');
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
  }

  /**
   * Haru was knocked out in the fight (the runtime asks before its own knock out path): everything goes back to this phase's start, the clocks, the picks and the spot memory
   * clear, the roof keeps what the teeth did (P6-029). False when no fight is on.
   */
  retry(): boolean {
    if (!this.active) return false;
    const n = (this.phase === 0 ? 1 : this.phase) as 1 | 2 | 3;
    this.env.stopHold();
    if (n === 3) this.mission('tetsu_off_line');
    if (n < 3) this.env.bus.emit('roof:restart', { keep: true });
    this.clearFight();
    const pose = this.env.arena.phaseStart(n);
    this.env.arena.boltsOpen(n > 1);
    this.shiro.reset(pose.shiro.pos, pose.shiro.yaw, this.ticksFor(n));
    this.env.windClock(0);
    // A mode that does not change: its own count starts again all the same.
    this.mode = 'off';
    this.enterPhase(n);
    this.env.resetHaru(pose.haru);
    this.retries++;
    this.mission(`retry_phase${n}`);
    this.emitPhase(n, true);
    return true;
  }

  private onActor(type: string, data: Record<string, unknown>): void {
    switch (type) {
      case 'tell': {
        const move = String(data['move']);
        this.sawTell();
        this.tellOpen = { move, at: this.clock, left: null };
        this.note('tell', { move, ...(data['aim'] ? { aim: data['aim'] } : {}), ...(data['into'] ? { into: data['into'] } : {}), ...(data['gust'] ? { gust: true } : {}) });
        this.mission('shiro_tell', { move, ...(data['aim'] ? { aim: data['aim'] } : {}), gust: data['gust'] === true });
        break;
      }
      case 'leap':
        if (this.tellOpen) this.tellOpen.left = this.clock;
        this.mission('shiro_pounce');
        break;
      case 'strike':
        if (this.tellOpen) this.tellOpen.left = this.clock;
        this.noteStrike();
        this.afterMove = true;
        this.mission('shiro_swipe');
        break;
      case 'land':
        this.noteStrike();
        this.afterMove = true;
        break;
      case 'slam':
        this.noteStrike();
        this.afterMove = true;
        this.mission('shiro_slam', { post: data['post'] });
        break;
      case 'stunned':
        this.mission('shiro_stunned');
        break;
      case 'pin':
        this.restUntil = this.clock + steps(SHIRO_BOSS.pin.hold + SHIRO_BOSS.pin.release + this.pinRest());
        this.mission('shiro_pin');
        break;
      case 'pin_end':
        // A struggle let go sooner: his rest runs from now.
        this.restUntil = this.clock + steps(SHIRO_BOSS.pin.release + this.pinRest());
        break;
      default:
        break;
    }
  }

  private pinRest(): number {
    return SHIRO_BRAIN.restAfterPin[this.phase] ?? SHIRO_BRAIN.restAfterPin[2]!;
  }

  /** A tell or a strike happened: the no idle clocks. */
  private sawTell(): void {
    const gap = this.clock - this.lastTell;
    this.stats.maxGap = Math.max(this.stats.maxGap, gap);
    if (this.stats.firstTell < 0) this.stats.firstTell = this.clock;
    this.stats.tells++;
    this.lastTell = this.clock;
    this.stats.modeRun = 0;
  }

  private noteStrike(): void {
    const o = this.tellOpen;
    if (!o) return;
    this.tellOpen = null;
    const left = o.left ?? this.clock;
    this.strikes.push({ move: o.move, tellAt: r3(o.at / STEP_HZ), at: r3(this.clock / STEP_HZ), tell: r3((left - o.at) / STEP_HZ) });
    if (this.strikes.length > 80) this.strikes.shift();
    this.lastStrike = this.clock;
    this.sawTell();
    this.picks++;
    const R = this.phase === 2 ? SHIRO_BRAIN.rest2 : SHIRO_BRAIN.rest;
    this.restUntil = Math.max(this.restUntil, this.clock + steps(this.rand(1, R[0], R[1])));
  }

  private onHazard(type: string, data: Record<string, unknown>): void {
    if (!this.active) return;
    const s = this.shiro;
    switch (type) {
      case 'slam':
        if (this.phase !== 1) break;
        this.slams++;
        s.loseWill(1);
        this.note('slam', { n: this.slams, post: data['post'] });
        if (this.slams >= s.will.perBar) this.setMode('shift');
        break;
      case 'bolt_cut': {
        if (this.phase !== 2) break;
        const n = typeof data['cut'] === 'number' ? data['cut'] : this.env.arena.cut();
        s.loseWill(1);
        this.mission(`bolt_${n}`, { id: data['id'] });
        this.note('bolt', { n });
        break;
      }
      case 'bolt_shut':
        // P6-035: a rat at the bolts in phase 1 gets a line (the bolts open with phase 2).
        if (this.phase === 1) this.mission('bolts_shut', { id: data['id'] });
        break;
      case 'creak':
        this.mission('letter_creak');
        this.clearPlans();
        this.setMode('flee');
        break;
      case 'down':
        this.mission('letter_fallen');
        // Under it Haru is knocked out and the retry takes it back. Clear of it, it is phase 3.
        if (data['hit'] !== true) this.toPhase3();
        break;
      default:
        break;
    }
  }

  private toPhase3(): void {
    this.phase = 3;
    this.env.windClock(0);
    this.lastTell = this.clock;
    this.emitPhase(3, false);
    this.setMode('slide');
  }

  private onNoise(e: GameEvents['noise:emit']): void {
    if (e.source !== 'player' || (this.phase !== 1 && this.phase !== 2)) return;
    const need = SHIRO_BRAIN.drawNoise[this.phase] ?? 2;
    if (e.kind === 'squeak' || e.radius >= need - 1e-9) this.draw(e.kind);
  }

  private draw(why: string): void {
    if (!this.active || this.phase > 2 || this.mode === 'shift' || this.mode === 'flee') return;
    const fresh = this.clock >= this.drawUntil;
    this.drawUntil = this.clock + steps(SHIRO_BRAIN.draw);
    if (!fresh) return;
    this.note('drawn', { why });
    this.mission('shiro_drawn', { why });
  }

  private get drawn(): boolean {
    return this.clock < this.drawUntil;
  }

  private onTail(type: string): void {
    if (!this.active) return;
    switch (type) {
      case 'fired':
        // M49's own Tetsu goes while the hold's Tetsu (`TailTetsu`) is a body of his own on the line.
        this.mission('tetsu_on_line');
        break;
      case 'shiro_pulled_up':
        this.mission('shiro_pulled_up');
        this.shiro.loseWill(this.shiro.will.perBar);
        break;
      case 'let_go':
        this.mission('shiro_let_go');
        this.mission('tetsu_off_line');
        break;
      case 'done':
        this.mission('tetsu_off_line');
        this.end();
        break;
      default:
        break;
    }
  }

  private end(): void {
    this.outcome = 'won';
    this.setMode('over');
    this.env.bus.emit('boss:end', { id: this.shiro.id, outcome: 'won' });
    this.env.bus.emit('music:boss', { track: null });
    this.mission('shiro_saved');
  }

  /** One sim step, before Shiro's own. */
  step(_dt: number): void {
    if (this.mode === 'off') return;
    this.clock++;
    this.modeT++;
    if (this.mode === 'over') return;
    const f = this.env.foe();
    this.watchFoe(f);
    // Phase 1 has no gusts: the wind's clock stands at the fight's start until phase 2.
    if (this.phase === 1) this.env.windClock(0);
    this.stats.modeRun++;
    this.stats.maxModeRun = Math.max(this.stats.maxModeRun, this.stats.modeRun);
    switch (this.mode) {
      case 'enter':
        if (this.clock >= this.restUntil) this.setMode(this.drawn ? 'hunt' : 'stalk');
        break;
      case 'stalk':
        this.stepStalk(f);
        break;
      case 'hunt':
        this.stepHunt(f);
        break;
      case 'cover':
        this.stepCover(f);
        break;
      case 'ambush':
        this.stepAmbush(f);
        break;
      case 'shift':
        this.stepShift();
        break;
      case 'flee':
      case 'slide':
        this.stepFlee();
        break;
      default:
        break;
    }
  }

  private watchFoe(f: ShiroBrainFoe | null): void {
    if (f && this.lastFoe) {
      this.foeVel[0] = (f.pos[0] - this.lastFoe[0]) * STEP_HZ;
      this.foeVel[1] = (f.pos[2] - this.lastFoe[2]) * STEP_HZ;
    }
    this.lastFoe = f ? [...f.pos] : null;
  }

  /** He can start something now: no move under way and his rest is over. */
  private get ready(): boolean {
    const a = this.shiro.currentAct;
    return (a === 'idle' || a === 'stalk' || a === 'walk' || a === 'run' || a === 'ambush') && this.clock >= this.restUntil;
  }

  /** On the move too long with no tell. */
  private get tellDue(): boolean {
    return this.clock - this.lastTell >= steps(SHIRO_BRAIN.tellBy);
  }

  private strikeRoom(): boolean {
    return this.clock + steps(SHIRO_BOSS.pounce.tell) >= this.lastStrike + steps(SHIRO_BRAIN.minGap);
  }

  /** The strike he has from here at Haru, or null. */
  private pickStrike(f: ShiroBrainFoe): Strike | null {
    if (!this.strikeRoom()) return null;
    const A = this.env.arena;
    const me = this.shiro.feet;
    const d = flat(me, f.pos);
    if (d <= SHIRO_BRAIN.swipeWithin && Math.abs(f.pos[1] - me[1]) < 0.3) return { kind: 'swipe' };
    if (d <= SHIRO_BRAIN.swipeWithin) return null;
    const g = this.env.gust();
    const gust = this.phase === 2 && (g.level > 0 || g.warn >= SHIRO_BRAIN.gustWarn);
    const reach = ShiroBossActor.reach(gust) - SHIRO_BRAIN.reachPad;
    const to = this.leadOn(f, reach);
    if (flat(me, to) > reach) return null;
    const line = A.strikeLine(me, to);
    return line.open ? { kind: 'pounce', to, line, gust } : null;
  }

  /** Where a moving rat will be when the tell is over, if he can stand there; a still rat is where he is. */
  private leadOn(f: ShiroBrainFoe, reach: number): Vec3Tuple {
    const B = SHIRO_BRAIN.lead;
    const v = Math.hypot(this.foeVel[0], this.foeVel[1]);
    if (v < B.from) return [...f.pos];
    const k = Math.min(B.sec, B.max / v);
    const to: Vec3Tuple = [f.pos[0] + this.foeVel[0] * k, f.pos[1], f.pos[2] + this.foeVel[1] * k];
    return this.env.arena.standable(to) && flat(this.shiro.feet, to) <= reach ? to : [...f.pos];
  }

  private doStrike(st: Strike, f: ShiroBrainFoe): boolean {
    const s = this.shiro;
    if (st.kind === 'swipe') return s.swipe(yawTo(s.feet, f.pos));
    const post = st.line.post;
    const reach = ShiroBossActor.reach(st.gust);
    const into = post && flat(s.feet, [post.x, 0, post.z]) - post.r - SHIRO_BOSS.pounce.nose <= reach ? post : null;
    return s.pounce(st.to, { gust: st.gust, ...(into ? { into } : {}) });
  }

  /** A walk to `goal` at a gait, by the arena's route. Off the deck first. */
  private walkTo(goal: Vec3Tuple, gait: 'stalk' | 'walk' | 'run'): void {
    const s = this.shiro;
    const A = this.env.arena;
    const me = s.feet;
    if (A.onDeck(me) && !A.onDeck(goal)) {
      this.route = [];
      this.routeGoal = null;
      s.hop(A.offDeck(me, goal));
      return;
    }
    if (!this.routeGoal || flat(this.routeGoal, goal) > 0.2 || this.clock >= this.planAt || this.route.length === 0) {
      this.routeGoal = [...goal];
      this.route = A.onDeck(me) ? [[...goal]] : A.route(me, goal);
      this.planAt = this.clock + steps(SHIRO_BRAIN.plan);
    }
    while (this.route.length > 1 && flat(me, this.route[0] as Vec3Tuple) < 0.12) this.route.shift();
    const next = this.route[0];
    if (next) s.goTo(next, gait);
  }

  /** A telegraphed leap along his way (the ring on the floor ahead): he never goes `tellBy` s without a tell. A hiss and a swipe at the air where no leap fits. */
  private bound(goal: Vec3Tuple): void {
    if (!this.strikeRoom()) return;
    const s = this.shiro;
    const A = this.env.arena;
    const me = s.feet;
    const next = this.route[0] ?? goal;
    const d = flat(me, next);
    const R = SHIRO_BOSS.pounce.reach - SHIRO_BRAIN.reachPad;
    const k = d > R ? R / d : 1;
    const to: Vec3Tuple = [me[0] + (next[0] - me[0]) * k, next[1], me[2] + (next[2] - me[2]) * k];
    this.note('bound', { to: r3v(to) });
    if (d >= 0.5 && A.strikeLine(me, to).open && s.pounce(to)) return;
    s.swipe(yawTo(me, goal));
  }

  // ---- Phase 1: Tetsu ------------------------------------------------------------------------------------------------------------------

  private stepStalk(f: ShiroBrainFoe | null): void {
    if (this.drawn) {
      this.clearPlans();
      this.setMode('hunt');
      return;
    }
    if (this.afterMove) {
      this.afterMove = false;
      this.standI = (this.standI + 1 + Math.floor(this.rand(2, 0, 2))) % this.env.arena.tetsuStands.length;
      this.route = [];
      this.feintAt = this.clock + steps(this.rand(3, SHIRO_BRAIN.feint[0], SHIRO_BRAIN.feint[1]));
    }
    if (!this.ready) return;
    const A = this.env.arena;
    const s = this.shiro;
    const me = s.feet;
    const stand = A.tetsuStands[this.standI] as Vec3Tuple;
    if (this.feintAt === 0) this.feintAt = this.clock + steps(SHIRO_BRAIN.feint[0]);
    const d = flat(me, stand);
    // A still Haru in reach of a feint is in the corner with him: he goes for the rat.
    if (f && !f.out && this.clock >= this.feintAt) {
      const st = this.pickStrike(f);
      if (st && flat(f.pos, A.tetsu) < 1.2 && this.doStrike(st, f)) return;
    }
    if (this.clock >= this.feintAt && this.feintTetsu()) return;
    if (this.tellDue) {
      this.bound(stand);
      return;
    }
    if (d > 0.1) this.walkTo(stand, d > 3 ? 'run' : d > SHIRO_BRAIN.stalkNear ? 'walk' : 'stalk');
    else s.idle(yawTo(me, A.tetsu));
  }

  /** The feint: a pounce that lands short of Tetsu. */
  private feintTetsu(): boolean {
    const s = this.shiro;
    const A = this.env.arena;
    const me = s.feet;
    const T = A.tetsu;
    const dT = flat(me, T);
    const R = SHIRO_BOSS.pounce.reach - SHIRO_BRAIN.reachPad;
    if (!this.strikeRoom() || dT - SHIRO_BRAIN.feintShort > R || dT <= SHIRO_BRAIN.feintShort + 0.3) return false;
    const k = (dT - SHIRO_BRAIN.feintShort) / dT;
    const to: Vec3Tuple = [me[0] + (T[0] - me[0]) * k, T[1], me[2] + (T[2] - me[2]) * k];
    if (!A.strikeLine(me, to).open) return false;
    this.note('feint', { to: r3v(to) });
    return s.pounce(to);
  }

  // ---- Going for Haru ------------------------------------------------------------------------------------------------------------------

  private stepHunt(f: ShiroBrainFoe | null): void {
    if (this.phase === 1 && !this.drawn) {
      this.clearPlans();
      this.setMode('stalk');
      return;
    }
    if (this.afterMove) {
      this.afterMove = false;
      this.route = [];
      if (this.phase === 2 && !this.drawn && this.toCover(f)) return;
    }
    if (!this.ready || !f || f.out) return;
    const s = this.shiro;
    const me = s.feet;
    const st = this.pickStrike(f);
    if (st && this.doStrike(st, f)) {
      this.spotWait = 0;
      this.closing = false;
      return;
    }
    if (this.closing) {
      this.closeIn(f);
      return;
    }
    const A = this.env.arena;
    const spot = A.onDeck(me) && A.onDeck(f.pos) ? this.deckSpot(f) : this.spotFor(f);
    if (!spot) {
      this.standing(f, null);
      return;
    }
    if (flat(me, spot) < SHIRO_BRAIN.atSpot) {
      this.standing(f, spot);
      return;
    }
    this.spotWait = 0;
    this.walkTo(spot, 'run');
    if (this.tellDue) this.bound(spot);
  }

  /** At a stand with no strike, or with no stand at all: the wait that counts toward giving up. The negative control never counts. */
  private standing(f: ShiroBrainFoe, spot: Vec3Tuple | null): void {
    const s = this.shiro;
    if (s.currentAct !== 'idle') s.idle(yawTo(s.feet, f.pos));
    if (this.noDud) return;
    const B = SHIRO_BRAIN;
    if (!this.duds || flat(this.duds.foe, f.pos) >= B.moved) this.duds = { foe: [...f.pos], at: [], none: 0 };
    // Out of time for more stands: the same give up, now.
    if (this.tellDue) {
      this.closing = true;
      this.note('close_in', { foe: r3v(f.pos), late: true });
      return;
    }
    this.spotWait++;
    if (this.spotWait < steps(B.spotWait)) return;
    this.spotWait = 0;
    if (spot) this.duds.at.push([...spot]);
    else this.duds.none++;
    this.spot = null;
    const n = this.duds.at.length + this.duds.none;
    this.note('spot_dud', { at: spot ? r3v(spot) : null, duds: n, me: r3v(s.feet), foe: r3v(f.pos) });
    if (n >= B.spotDuds) {
      this.closing = true;
      this.note('close_in', { foe: r3v(f.pos) });
    }
  }

  /** Given up on a line: right up to him and a swipe, whatever stands between them or under him. */
  private closeIn(f: ShiroBrainFoe): void {
    const s = this.shiro;
    const A = this.env.arena;
    const me = s.feet;
    if (this.duds && flat(this.duds.foe, f.pos) >= SHIRO_BRAIN.moved) {
      this.closing = false;
      this.duds = null;
      return;
    }
    const d = flat(me, f.pos);
    if (d <= SHIRO_BRAIN.swipeWithin) {
      if (this.strikeRoom() && s.swipe(yawTo(me, f.pos))) this.closing = false;
      return;
    }
    const k = SHIRO_BRAIN.close / d;
    const to = A.clamp([f.pos[0] + (me[0] - f.pos[0]) * k, A.onDeck(me) ? me[1] : 0, f.pos[2] + (me[2] - f.pos[2]) * k], 0.12);
    this.walkTo(to, 'run');
    if (this.tellDue) this.bound(to);
  }

  /** Along the deck, to a pounce's distance. */
  private deckSpot(f: ShiroBrainFoe): Vec3Tuple {
    const me = this.shiro.feet;
    const d = flat(me, f.pos);
    if (d <= 1) return me;
    const k = 1 / d;
    return [f.pos[0] + (me[0] - f.pos[0]) * k, me[1], f.pos[2] + (me[2] - f.pos[2]) * k];
  }

  /**
   * P5-115, P5-117: a stand with a strike at Haru, the nearest to him, looked for again when Haru moves or every `plan` s. Stands that gave nothing for Haru where he is are
   * skipped (`dudNear`). Null when none fits.
   */
  private spotFor(f: ShiroBrainFoe): Vec3Tuple | null {
    const B = SHIRO_BRAIN;
    const c = this.spot;
    if (c && this.clock - c.t < steps(B.plan) && flat(c.foe, f.pos) < B.moved) return c.at;
    if (this.duds && flat(this.duds.foe, f.pos) >= B.moved) this.duds = null;
    const A = this.env.arena;
    const me = this.shiro.feet;
    const duds = this.duds?.at ?? [];
    const onDeck = A.onDeck(f.pos);
    const dist = onDeck ? B.deckStands : B.stands;
    const y = onDeck ? 0 : f.pos[1];
    let best: Vec3Tuple | null = null;
    let bestD = Number.POSITIVE_INFINITY;
    for (let k = 0; k < B.yaws; k++) {
      const yaw = (k / B.yaws) * Math.PI * 2;
      const ux = Math.sin(yaw);
      const uz = Math.cos(yaw);
      for (const r of dist) {
        const at: Vec3Tuple = [f.pos[0] - ux * r, y, f.pos[2] - uz * r];
        const dMe = flat(me, at);
        if (dMe >= bestD) continue;
        if (!A.standable(at) || duds.some((p) => flat(p, at) < B.dudNear) || !A.strikeLine(at, f.pos).open) continue;
        best = at;
        bestD = dMe;
        break;
      }
    }
    this.spot = { at: best, foe: [...f.pos], t: this.clock };
    return best;
  }

  // ---- Phase 2: cover --------------------------------------------------------------------------------------------------------------------

  /** To a cover near Haru, when he can be there and still tell in time. */
  private toCover(f: ShiroBrainFoe | null): boolean {
    if (!f || f.out) return false;
    const B = SHIRO_BRAIN;
    const A = this.env.arena;
    const me = this.shiro.feet;
    const left = (steps(B.tellBy) - (this.clock - this.lastTell)) / STEP_HZ;
    let best: Vec3Tuple | null = null;
    let bestK = Number.POSITIVE_INFINITY;
    for (const c of A.cover) {
      const d = flat(c.at, f.pos);
      if (d < B.coverNear || flat(me, c.at) / SHIRO_BOSS.move.run > left - 0.6) continue;
      const k = d + this.rand(4, 0, 0.8);
      if (k < bestK) {
        bestK = k;
        best = c.at;
      }
    }
    if (!best) return false;
    this.coverSpot = best;
    this.route = [];
    this.setMode('cover');
    return true;
  }

  private stepCover(f: ShiroBrainFoe | null): void {
    if (this.drawn || !this.coverSpot) {
      this.clearPlans();
      this.setMode('hunt');
      return;
    }
    if (!this.ready || !f || f.out) return;
    const st = this.pickStrike(f);
    if (st && this.doStrike(st, f)) {
      this.afterMove = false;
      this.setMode('hunt');
      return;
    }
    const s = this.shiro;
    if (flat(s.feet, this.coverSpot) < SHIRO_BRAIN.atSpot) {
      s.ambush(yawTo(s.feet, f.pos));
      const left = steps(SHIRO_BRAIN.tellBy) - (this.clock - this.lastTell);
      this.ambushTo = this.clock + Math.min(steps(this.rand(5, SHIRO_BRAIN.ambush[0], SHIRO_BRAIN.ambush[1])), Math.max(1, left));
      this.setMode('ambush');
      this.mission('shiro_ambush', { at: r3v(s.feet) });
      return;
    }
    this.walkTo(this.coverSpot, 'run');
    if (this.tellDue) this.bound(this.coverSpot);
  }

  private stepAmbush(f: ShiroBrainFoe | null): void {
    if (this.drawn || this.clock >= this.ambushTo) {
      this.clearPlans();
      this.setMode('hunt');
      return;
    }
    if (!this.ready || !f || f.out) return;
    const st = this.pickStrike(f);
    if (st && this.doStrike(st, f)) this.setMode('hunt');
  }

  // ---- The ends of the phases ---------------------------------------------------------------------------------------------------------------

  /** Three slams: once the stun is over he shakes it off and phase 2 starts. */
  private stepShift(): void {
    const s = this.shiro;
    if (s.currentAct !== 'idle') return;
    this.phase = 2;
    this.clearPlans();
    this.drawUntil = 0;
    this.env.arena.boltsOpen(true);
    this.env.windClock(0);
    this.lastTell = this.clock;
    this.stats.firstTell = -1;
    this.emitPhase(2, false);
    s.shake();
    this.afterMove = true;
    this.setMode('hunt');
  }

  /** The letter creaks: to the pocket and the slide. Phase 3: on the slide he goes over the lip, wherever the shake finds him. */
  private stepFlee(): void {
    const s = this.shiro;
    const A = this.env.arena;
    if (this.holdOn) return;
    const a = s.currentAct;
    if (this.mode === 'slide' && (a === 'slip' || a === 'hang_claws' || A.onSlide(s.feet)) && a !== 'pounce' && a !== 'hop') {
      this.holdOn = true;
      this.mission('shiro_slips');
      if (!this.env.startHold()) this.note('no_tail_hold');
      this.setMode('hold');
      return;
    }
    if (a !== 'idle' && a !== 'stalk' && a !== 'walk' && a !== 'run' && a !== 'ambush') return;
    if (flat(s.feet, A.pocket) > SHIRO_BRAIN.atSpot) this.walkTo(A.pocket, 'run');
    else if (a !== 'idle') s.idle(yawTo(s.feet, A.tetsu));
  }

  /** Debug read (`region('shiroFight')`, the bot, the scenarios). */
  info(): {
    phase: number;
    mode: ShiroMode;
    steps: number;
    drawn: number;
    rest: number;
    slams: number;
    retries: number;
    outcome: string | null;
    closing: boolean;
    duds: number;
    strikes: ShiroStrike[];
    minGap: number | null;
    minTell: number | null;
    firstTell: number | null;
    maxGap: number;
    maxModeRun: number;
    tells: number;
    noDud: boolean;
    log: Array<{ t: number; kind: string; data?: unknown }>;
  } {
    let minGap: number | null = null;
    let minTell: number | null = null;
    for (let i = 0; i < this.strikes.length; i++) {
      const s = this.strikes[i] as ShiroStrike;
      minTell = minTell === null ? s.tell : Math.min(minTell, s.tell);
      if (i > 0) {
        const gap = s.at - (this.strikes[i - 1] as ShiroStrike).at;
        minGap = minGap === null ? gap : Math.min(minGap, gap);
      }
    }
    const d = this.duds;
    return {
      phase: this.phase,
      mode: this.mode,
      steps: this.clock,
      drawn: Math.max(0, this.drawUntil - this.clock),
      rest: Math.max(0, this.restUntil - this.clock),
      slams: this.slams,
      retries: this.retries,
      outcome: this.outcome,
      closing: this.closing,
      duds: d ? d.at.length + d.none : 0,
      strikes: this.strikes.slice(-40),
      minGap: minGap === null ? null : r3(minGap),
      minTell: minTell === null ? null : r3(minTell),
      firstTell: this.stats.firstTell < 0 ? null : r3(this.stats.firstTell / STEP_HZ),
      maxGap: r3(this.stats.maxGap / STEP_HZ),
      maxModeRun: r3(this.stats.maxModeRun / STEP_HZ),
      tells: this.stats.tells,
      noDud: this.noDud,
      log: this.log.slice(-60),
    };
  }
}
