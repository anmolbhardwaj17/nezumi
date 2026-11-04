import { hashSeed } from '../../core/rng';
import { dashSpeed } from '../player/combat';
import { DOBU, type RivalKind } from './tuning';

/**
 * P3-014 the Dobu-kai fight brain (pure; GAME.md "Chapter 2 systems", Dobu-kai rats). One brain per rival rat, one
 * `FightGroup` per group of rats that fight together. The brain only decides; the actor (`rival.ts`) moves the body,
 * tests the jaws and plays the clips.
 *
 * Phases: `approach` (farther than `fight.engage`: go to the foe), `circle` (0.35 to 0.5 m round him, flipping direction
 * now and then; wait for the group's attack token), `windup` (the telegraph: a 0.35 s rear back and squeal before a bite,
 * a 0.6 s crouch before a lunge; the body turns to face the foe), `strike` (the bite's snap or the lunge's dash, straight
 * along the heading the windup ended on: a dodge gets out of it), `recover` (open to a counter), `stagger` (hit: the act
 * is cut, the token goes back, a knockback), `flee` (beaten at 0 health: runs off for good, no longer a target).
 *
 * Token: only the holder of the group's token may wind up. It is asked for once the rat's own cooldown has run out while
 * it circles, held for at most `token.hold` s to get in range, and given back when the strike ends (or a hit cuts it);
 * the next rat may take it `token.gap` s later.
 */
export type FightPhase = 'approach' | 'circle' | 'windup' | 'strike' | 'recover' | 'stagger' | 'flee';
export type AttackKind = 'bite' | 'lunge';

export type BrainEvent =
  | { kind: 'phase'; from: FightPhase; to: FightPhase }
  | { kind: 'windup'; attack: AttackKind }
  | { kind: 'strike'; attack: AttackKind }
  | { kind: 'recover'; attack: AttackKind; hit: boolean }
  | { kind: 'hurt'; n: number; health: number }
  | { kind: 'beaten' };

/** The attack token of a group: one rat attacks at a time. */
export class FightGroup {
  holder: string | null = null;
  clock = 0;
  nextFree = 0;
  /** Ids that held the token, in order (tests and the debug read). */
  readonly log: string[] = [];

  constructor(readonly id: string) {}

  step(dt: number): void {
    this.clock += dt;
  }

  /** P4-082: when each rat last took the token, and when each last asked for it (the queue). */
  private readonly lastHeld = new Map<string, number>();
  private readonly asked = new Map<string, number>();

  /**
   * Asks for the token: true when `id` holds it now (it already did, or it was free and the gap after the last attack ran
   * out). P4-082: of the rats asking now (within the last 0.1 s), the one that held it longest ago goes first, so a third rat
   * is never starved by two with short cooldowns.
   */
  request(id: string): boolean {
    if (this.holder === id) return true;
    this.asked.set(id, this.clock);
    if (this.holder !== null || this.clock < this.nextFree - 1e-9) return false;
    let first = id;
    let firstAt = this.lastHeld.get(id) ?? -Infinity;
    for (const [other, at] of this.asked) {
      if (other === id || this.clock - at > 0.1) continue;
      const held = this.lastHeld.get(other) ?? -Infinity;
      if (held < firstAt) {
        first = other;
        firstAt = held;
      }
    }
    if (first !== id) return false;
    this.asked.delete(id);
    this.lastHeld.set(id, this.clock);
    this.holder = id;
    this.log.push(id);
    if (this.log.length > 32) this.log.shift();
    return true;
  }

  release(id: string): void {
    if (this.holder !== id) return;
    this.holder = null;
    this.nextFree = this.clock + DOBU.token.gap;
  }

  /**
   * P5-100: a fresh token (no holder, no gap, no queue or history). A new fight that reuses rat ids (Gonzo's grunts are
   * `gonzo_grunt_<n>_<i>` per fight) would otherwise inherit who held it last, and replay a seed differently.
   */
  reset(): void {
    this.holder = null;
    // P5-104: the clock from 0 too. It is a float sum of steps: the queue's 0.1 s window and the gap came out a step apart
    // depending on how long the group had run before (an earlier fight in the page).
    this.clock = 0;
    this.nextFree = 0;
    this.lastHeld.clear();
    this.asked.clear();
    this.log.length = 0;
  }
}

export interface BrainInput {
  /** Horizontal distance from this rat's feet to the foe's (m), or null with no foe to fight (lost, none). */
  dist: number | null;
}

/** What the body should do this step (the actor turns it into motion). */
export interface BrainIntent {
  phase: FightPhase;
  attack: AttackKind | null;
  /** Seconds into the phase. */
  t: number;
  /**
   * How to move: `toward` the foe (run or walk), `circle` round him (`dir` +1 counter clockwise seen from above, the band
   * `want` m), `face` him standing, `dash` straight along the locked heading at `speed`, `knock` back along `knock`, `away`
   * from him (fleeing), `still`.
   */
  move: 'toward' | 'circle' | 'face' | 'dash' | 'knock' | 'away' | 'still';
  speed: number;
  dir: 1 | -1;
  want: number;
}

const phaseLen = (p: FightPhase, a: AttackKind | null, hit: boolean, stagger: number, minWindup = 0): number => {
  if (p === 'windup') return Math.max(minWindup, a === 'lunge' ? DOBU.lunge.windup : DOBU.bite.windup);
  if (p === 'strike') return a === 'lunge' ? DOBU.lunge.dash : DOBU.bite.strike;
  if (p === 'recover') return a === 'lunge' ? (hit ? DOBU.lunge.recoverHit : DOBU.lunge.recoverMiss) : DOBU.bite.recover;
  if (p === 'stagger') return stagger;
  return Infinity;
};

export class FightBrain {
  phase: FightPhase = 'approach';
  attack: AttackKind | null = null;
  t = 0;
  health: number;
  readonly maxHealth: number;
  /** The strike's jaws closed on the foe (one hit per strike). */
  hit = false;
  /** Seconds left before this rat may ask for the token again. */
  cooldown: number;
  private dir: 1 | -1;
  private flipT: number;
  private staggerLen = 0;
  /** Attacks started (seeds the choice and the cooldowns). */
  private n = 0;
  /** Seconds this rat has held the token without winding up. */
  private holdT = 0;
  /**
   * P5-028: the shortest windup (s). 0 keeps the P3-014 telegraphs (0.35 s bite, 0.6 s lunge); Gonzo's grunts hold theirs 0.8 s
   * (the boss fight's fairness rule: every strike telegraphed 0.8 s or more). The red flash stays the windup's last 0.35 s.
   */
  minWindup = 0;
  private readonly seed: number;
  private lastDt = 1 / 60;

  constructor(
    readonly id: string,
    readonly kind: RivalKind,
    readonly group: FightGroup,
  ) {
    this.maxHealth = DOBU.health[kind];
    this.health = this.maxHealth;
    this.seed = hashSeed(`dobu:${id}`);
    this.dir = (this.seed & 1) === 0 ? 1 : -1;
    this.flipT = this.rand(1, DOBU.fight.flip[0], DOBU.fight.flip[1]);
    // The first attack comes after a short look at the foe (a staggered start for a group).
    this.cooldown = this.rand(2, 0.5, 1.1);
  }

  /** A seeded number in [lo, hi] for draw `k` of attack `this.n` (no Math.random in game code). */
  private rand(k: number, lo: number, hi: number): number {
    const u = hashSeed(`${this.seed}:${this.n}:${k}`) / 4294967296;
    return lo + (hi - lo) * u;
  }

  get alive(): boolean {
    return this.health > 0;
  }

  /** Holds the group's token now. */
  get holdsToken(): boolean {
    return this.group.holder === this.id;
  }

  /** The strike's jaws may close now (in the strike, after its opening time, no hit yet). */
  get jawsOpen(): boolean {
    if (this.phase !== 'strike' || this.hit) return false;
    return this.attack === 'lunge' || this.t >= DOBU.bite.open - 1e-9;
  }

  /** Seconds until the strike starts (in the windup), else null: what a player reads off the telegraph. */
  get strikeIn(): number | null {
    return this.phase === 'windup' ? Math.max(0, phaseLen('windup', this.attack, false, 0, this.minWindup) - this.t) : null;
  }

  private go(to: FightPhase, events: BrainEvent[]): void {
    if (to === this.phase) return;
    events.push({ kind: 'phase', from: this.phase, to });
    this.phase = to;
    this.t = 0;
  }

  /**
   * Staging (frame sequences of the telegraphs, debug `region('rivals', {op: 'windup'})`): winds up `attack` now, taking the
   * group's token whoever held it. Returns the events (the windup's).
   */
  force(attack: AttackKind): BrainEvent[] {
    const events: BrainEvent[] = [];
    if (!this.alive) return events;
    if (this.group.holder && this.group.holder !== this.id) this.group.holder = null;
    this.group.nextFree = 0;
    this.group.request(this.id);
    this.attack = attack;
    this.holdT = 0;
    this.phase = 'circle';
    this.go('windup', events);
    events.push({ kind: 'windup', attack });
    this.forced.push(...events);
    return events;
  }

  /** Events of a forced windup, handed out on the next step. */
  private readonly forced: BrainEvent[] = [];

  /** The strike's jaws closed on the foe: one hit per strike; a lunge stops its dash and recovers. */
  landed(events: BrainEvent[] = []): void {
    if (this.phase !== 'strike' || this.hit) return;
    this.hit = true;
    if (this.attack === 'lunge') this.endStrike(events);
  }

  private endStrike(events: BrainEvent[]): void {
    const a = this.attack ?? 'bite';
    this.group.release(this.id);
    this.go('recover', events);
    events.push({ kind: 'recover', attack: a, hit: this.hit });
  }

  /**
   * Haru's bite or lunge landed: `n` damage, the act is cut and the token given back; at 0 the rat is beaten and runs
   * off. Returns false when it was not a target any more (already beaten).
   */
  takeHit(n: number, stagger: number, events: BrainEvent[] = []): boolean {
    if (!this.alive) return false;
    this.health = Math.max(0, this.health - n);
    this.group.release(this.id);
    events.push({ kind: 'hurt', n, health: this.health });
    if (this.health <= 0) {
      this.go('flee', events);
      this.attack = null;
      events.push({ kind: 'beaten' });
      return true;
    }
    this.staggerLen = stagger;
    this.go('stagger', events);
    // P4-082: a hit on a staggered rat staggers it afresh (its knockback plays out; it was cut short when the old stagger ran out).
    this.t = 0;
    this.attack = null;
    // A hit rat waits a little before it may attack again.
    this.cooldown = Math.max(this.cooldown, 0.6);
    return true;
  }

  /**
   * P5-012: the strike met Haru's perfect block: no hit, the token goes back, it counts as a strike that missed (the miss
   * event, the next attack's cooldown) and it staggers `stagger` s (the actor stuns it: open to a finisher).
   */
  parry(stagger: number, events: BrainEvent[] = []): void {
    if (!this.alive || this.phase !== 'strike') return;
    const a = this.attack ?? 'bite';
    this.hit = false;
    this.group.release(this.id);
    events.push({ kind: 'recover', attack: a, hit: false });
    this.n++;
    this.cooldown = this.rand(3, DOBU.token.cooldown[0], DOBU.token.cooldown[1]);
    this.attack = null;
    this.staggerLen = stagger;
    this.go('stagger', events);
    this.t = 0;
  }

  /**
   * P3-035: called off (M20's grunts run when the thief has the capsule): the act in hand is cut, the token goes back and it
   * runs off like a beaten rat, but unhurt (no `beaten` event: it was not beaten).
   */
  runOff(events: BrainEvent[] = []): void {
    if (!this.alive || this.phase === 'flee') return;
    this.group.release(this.id);
    this.attack = null;
    this.go('flee', events);
  }

  /** One sim step. */
  step(dt: number, inp: BrainInput): { intent: BrainIntent; events: BrainEvent[] } {
    const events: BrainEvent[] = this.forced.splice(0);
    this.lastDt = dt > 0 ? dt : this.lastDt;
    this.t += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    const d = inp.dist;
    const F = DOBU.fight;
    // Timed phases run out first.
    const len = phaseLen(this.phase, this.attack, this.hit, this.staggerLen, this.minWindup);
    if (this.t >= len - 1e-9) {
      if (this.phase === 'windup') {
        this.go('strike', events);
        this.hit = false;
        events.push({ kind: 'strike', attack: this.attack ?? 'bite' });
      } else if (this.phase === 'strike') this.endStrike(events);
      else if (this.phase === 'recover' || this.phase === 'stagger') {
        if (this.phase === 'recover') {
          this.n++;
          this.cooldown = this.rand(3, DOBU.token.cooldown[0], DOBU.token.cooldown[1]);
          this.attack = null;
        }
        this.go(d !== null && d <= F.engage ? 'circle' : 'approach', events);
      }
    }
    if (this.phase === 'flee') return { intent: this.intent('away', DOBU.flee.speed), events };
    // No foe: no fight. A held token goes back; a windup or strike in hand plays out (the telegraph stays honest).
    if (d === null) {
      if (this.phase === 'approach' || this.phase === 'circle') {
        this.group.release(this.id);
        this.holdT = 0;
        return { intent: this.intent('still', 0), events };
      }
    } else if (this.phase === 'approach' && d <= F.engage) this.go('circle', events);
    else if (this.phase === 'circle' && d > F.engage + F.hysteresis) this.go('approach', events);
    // Circling: the direction flips now and then; with the cooldown out, ask for the token and wind up once in range.
    if (this.phase === 'circle' && d !== null) {
      this.flipT -= dt;
      if (this.flipT <= 0) {
        this.dir = this.dir === 1 ? -1 : 1;
        this.flipT = this.rand(4 + Math.floor(this.t * 10), F.flip[0], F.flip[1]);
      }
      if (this.cooldown <= 0 && this.group.request(this.id)) {
        this.holdT += dt;
        const lungeOk = d >= DOBU.lunge.min && d <= DOBU.lunge.range;
        const biteOk = d <= DOBU.bite.range;
        const wantLunge = this.rand(5, 0, 1) < DOBU.lungeChance[this.kind];
        const pick: AttackKind | null = lungeOk && (wantLunge || !biteOk) ? 'lunge' : biteOk ? 'bite' : null;
        if (pick) {
          this.attack = pick;
          this.holdT = 0;
          this.go('windup', events);
          events.push({ kind: 'windup', attack: pick });
        } else if (this.holdT > DOBU.token.hold) {
          // Could not get in range in time: give the token to another.
          this.group.release(this.id);
          this.holdT = 0;
          this.cooldown = 0.5;
        }
      }
    }
    return { intent: this.currentIntent(d), events };
  }

  private intent(move: BrainIntent['move'], speed: number, want = 0): BrainIntent {
    return { phase: this.phase, attack: this.attack, t: this.t, move, speed, dir: this.dir, want };
  }

  private currentIntent(d: number | null): BrainIntent {
    const F = DOBU.fight;
    switch (this.phase) {
      case 'approach':
        return this.intent('toward', d !== null && d > DOBU.move.runFrom ? DOBU.move.run : DOBU.move.walk);
      case 'circle': {
        // The token holder closes in to its strike distance; the rest keep the band.
        const want = this.holdsToken ? Math.min(F.circleMin + 0.04, DOBU.bite.range - 0.1) : (F.circleMin + F.circleMax) / 2;
        return this.intent('circle', DOBU.move.circle, want);
      }
      case 'windup':
        return this.intent('face', 0);
      case 'strike': {
        // The jaws closed: the snap stops there (the snout meets Haru, it does not run on into him).
        if (this.hit) return this.intent('face', 0);
        const a = this.attack ?? 'bite';
        const dist = a === 'lunge' ? DOBU.lunge.dist : DOBU.bite.dash;
        const time = a === 'lunge' ? DOBU.lunge.dash : DOBU.bite.strike;
        // The speed over the step that just ran (the actor moves after the brain).
        return this.intent('dash', dashSpeed(dist, time, Math.max(0, this.t - this.lastDt), this.lastDt));
      }
      case 'recover':
        return this.intent('face', 0);
      case 'stagger':
        return this.intent('knock', 0);
      default:
        return this.intent('still', 0);
    }
  }

  /** Debug and the bot's read: phase, attack, time, health, token. */
  info(): { phase: FightPhase; attack: AttackKind | null; t: number; strikeIn: number | null; health: number; max: number; token: boolean; cooldown: number; jaws: boolean } {
    const r = (x: number): number => Math.round(x * 1000) / 1000;
    const s = this.strikeIn;
    return { phase: this.phase, attack: this.attack, t: r(this.t), strikeIn: s === null ? null : r(s), health: this.health, max: this.maxHealth, token: this.holdsToken, cooldown: r(this.cooldown), jaws: this.jawsOpen };
  }
}
