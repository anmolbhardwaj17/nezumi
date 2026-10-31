import type { Vec3Tuple } from '../core/events';
import type { TakedownSubject } from './takedown';

/**
 * P3-013 fight targets: what Haru's bite and lunge can hit (GAME.md "Chapter 2 systems"; combat is vs rats only). A target
 * is a vertical body (feet point, radius, height) that takes a hit; the player finds it with the pure hit tests of
 * `actors/player/combat.ts`, calls `takeHit` and emits `fight:hit` on the bus. The Dobu-kai rats (P3-014) implement this;
 * until then the `TrainingDummy` (a stuffed sack on `move_course`) does, for tests, probes and frame sequences.
 */
export interface FightBody {
  id: string;
  /** Feet point (world m): the body stands from here up `height`. */
  pos: Vec3Tuple;
  radius: number;
  height: number;
}

export interface FightHit {
  /** Who bit: `haru` (later a rival's id). */
  by: string;
  kind: 'bite' | 'lunge';
  /** Damage (health points of the target: a Dobu-kai rat has 3, the thief 2). */
  n: number;
  /** Unit horizontal direction of the hit (from the biter to the target). */
  dir: [number, number];
  /** Knockback speed along `dir` (m/s; 0 for a bite), and how long the target is staggered (s). */
  knock: number;
  stagger: number;
  /** Where the jaws closed (world m). */
  pos: Vec3Tuple;
  /** P4-067: a finisher (a hit on a stunned rat): double damage. */
  finisher?: boolean;
  /** P4-082: a lunge that broke the target's guard. */
  guardBreak?: boolean;
}

export interface FightTarget {
  readonly id: string;
  /** `rat` (a rival) or `dummy` (the debug sparring sack); both are rats for the combat rules. */
  readonly kind: 'rat' | 'dummy';
  body(): FightBody;
  /** False once beaten (a beaten rat runs off and is no target). */
  alive(): boolean;
  /** Applies a hit; returns whether it landed (a dodging rival may refuse it). */
  takeHit(h: FightHit): boolean;
  /** P4-067: stunned by a lunge now: the finisher window (the next hit that lands does double damage). */
  stunned?(): boolean;
  /** P4-067: fighting Haru now (a rival hunting him; the sack always): the soft lock, the target ring and the fight camera. */
  engaged?(): boolean;
  /**
   * P4-082: braced now: this hit is blocked (`blockHit` instead of `takeHit`). `breaker`: a lunge that breaks a guard (the
   * combo's finisher, a counter after a perfect dodge) is never blocked.
   */
  guards?(kind: 'bite' | 'lunge', breaker?: boolean): boolean;
  /** P4-082: a blocked hit: no damage, no stagger; the shove and the guard's flash. */
  blockHit?(h: FightHit): void;
  /**
   * P5-011 sneak takedown (`systems/takedown.ts`): what Haru reads for one (its pose, its detection state, whether it can be
   * taken down at all), or null for a rat that never can (a fight rival, a thief, the sack).
   */
  takedown?(): TakedownSubject | null;
  /** P5-011: Haru springs at it: it stands still for `sec` s (it never walks out of the jaws). */
  seize?(sec: number): void;
  /** P5-011: the bite at the nape landed (Haru's feet `from`): it slumps away from him, stunned (`TAKEDOWN.stun` s). Returns whether it went down. */
  takeDown?(by: string, from?: Vec3Tuple): boolean;
  /** P5-011: the takedown missed (the jaws never reached the nape): it is free again and knows he is there. */
  release?(): void;
}

export interface DummySpec {
  id: string;
  pos: Vec3Tuple;
  radius: number;
  height: number;
}

/** Wobble spring of the dummy (rad/s per damage and per m/s of knockback, natural frequency, damping ratio, cap). */
export const DUMMY_WOBBLE = { perHit: 2.2, perKnock: 1.6, omega: 15, zeta: 0.22, max: 0.45 } as const;

/**
 * The sparring sack: takes every hit, logs it (the last 20) and wobbles about its base away from the hit (a damped
 * spring stepped on the sim clock). Pure: the region draws it from `tilt()`.
 */
export class TrainingDummy implements FightTarget {
  readonly kind = 'dummy' as const;
  readonly hits: FightHit[] = [];
  /** Hits taken since the last `reset` (the log keeps only 20). */
  count = 0;
  damage = 0;
  private angle = 0;
  private rate = 0;
  private dir: [number, number] = [0, 1];
  /** Seconds of stagger left (the dummy only reports it). */
  staggerT = 0;

  constructor(readonly spec: DummySpec) {}

  get id(): string {
    return this.spec.id;
  }

  body(): FightBody {
    return { id: this.spec.id, pos: [...this.spec.pos], radius: this.spec.radius, height: this.spec.height };
  }

  alive(): boolean {
    return true;
  }

  takeHit(h: FightHit): boolean {
    this.hits.push({ ...h, dir: [...h.dir], pos: [...h.pos] });
    if (this.hits.length > 20) this.hits.shift();
    this.count++;
    this.damage += h.n;
    this.staggerT = Math.max(this.staggerT, h.stagger);
    // The spring is kicked along the hit: the tilt keeps its sign, the direction follows the newest hit.
    this.dir = [h.dir[0], h.dir[1]];
    this.rate += DUMMY_WOBBLE.perHit * h.n + DUMMY_WOBBLE.perKnock * h.knock;
    return true;
  }

  step(dt: number): void {
    if (dt <= 0) return;
    this.staggerT = Math.max(0, this.staggerT - dt);
    // Semi implicit spring, cut into small steps so a long frame stays stable.
    const n = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / n;
    const w = DUMMY_WOBBLE.omega;
    for (let i = 0; i < n; i++) {
      this.rate += (-w * w * this.angle - 2 * DUMMY_WOBBLE.zeta * w * this.rate) * h;
      this.angle += this.rate * h;
      if (Math.abs(this.angle) > DUMMY_WOBBLE.max) {
        this.angle = Math.sign(this.angle) * DUMMY_WOBBLE.max;
        this.rate *= -0.3;
      }
    }
  }

  /** The tilt now: an angle (rad) toward the horizontal direction `dir` (the way the last hit pushed it). */
  tilt(): { angle: number; dir: [number, number] } {
    return { angle: this.angle, dir: [...this.dir] };
  }

  reset(): void {
    this.hits.length = 0;
    this.count = 0;
    this.damage = 0;
    this.angle = this.rate = 0;
    this.staggerT = 0;
  }

  info(): { id: string; hits: number; damage: number; last: FightHit | null; tilt: number; stagger: number } {
    const last = this.hits[this.hits.length - 1] ?? null;
    return { id: this.id, hits: this.count, damage: this.damage, last, tilt: Math.round(this.angle * 1000) / 1000, stagger: Math.round(this.staggerT * 1000) / 1000 };
  }
}
