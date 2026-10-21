import type { NoiseKind, Vec3Tuple } from '../../core/events';
import { WakeMeter, type WakeTuning } from '../../systems/wake';
import type { ArchetypeTuning } from './tuning';

/**
 * P4-015: sleeping humans (GAME.md "Chapter 3 systems": Sleeping humans). Bathers dozing on the changing room bench or in the bath
 * hear through the shared `WakeMeter` with a human tuning instead of a guard's detection meter:
 *
 *  - a walk passing at 0.6 m stirs him (a snort, a shift) and does not wake him; a sprint within 2 m wakes him, so does a knock (a
 *    prop hitting something) within 3 m; sneaking past is silent. Steps count by their loudness (a gallop's step is about twice a
 *    walk's), like the cat's ears (P2-023).
 *  - woken, he sits up and looks round for `SLEEPER.look` s with a short seated cone (`SLEEPER.seated`); seeing the rat (his sight
 *    meter reaching `shoutAt`) he shouts once (a 4 m noise, his alert bark) and calls the attendant to the spot. Then he dozes off.
 *  - asleep or stirred, he snores: a noise made within `SLEEPER.snore.radius` of him (horizontally, to his body) is heard by every
 *    human at `SLEEPER.snore.factor` of its radius (`snoreFactor`), himself included. Awake, the snoring stops.
 *
 * Pure: the guard (`Guard.stepSleeper`) feeds it noises and its sight meter and turns its events into the pose, the bus and the call.
 */
export const SLEEPER = {
  /** The wake meter: stir at 0.45, wake at 1; it drains 0.1 a second; awake for the look, then back asleep at 0.3. */
  wake: { stir: 0.45, wake: 1, decayPerSec: 0.1, awakeSeconds: 6, rewake: 0.3, calm: 0.25 } satisfies WakeTuning,
  /** What a heard noise adds: `WAKE_GAIN[kind]` x proximity x `gain` x its loudness (raw radius / `loudRef`, clamped). */
  gain: 2,
  loudRef: 1.4,
  loudMin: 0.3,
  loudMax: 3,
  /** A knock heard within this distance (m) wakes him at once. */
  knockWake: 3,
  /** Seconds he sits up and looks round once woken (the wake meter's awake time). */
  look: 6,
  /**
   * His seated senses while he looks round: eyes over the seat, a short cone, but wide awake and startled: he looks for what woke him
   * (a quick fill, and he makes out a shape in a dim bath hall).
   */
  seated: { eyeOverSeat: 0.74, visionRange: 4, visionHalfAngleDeg: 60, peripheralHalfAngleDeg: 100, peripheralRange: 2, fillRate: 3.2, lightFloor: 0.12 },
  /** His sight meter at which he has seen the rat and shouts. */
  shoutAt: 0.3,
  /** The shout's noise radius (m). */
  shoutRadius: 4,
  /** Snores: a noise within `radius` m of a snorer is heard at `factor` of its radius; the snore sound every `every` s. */
  snore: { radius: 1, factor: 0.6, every: 3.4 },
  /** His body for noise distances (m over the floor: the top of his head sitting). */
  height: 1.2,
} as const;

/** The senses of a sleeper sitting up on a seat `seat` m high: the archetype's, with the short seated cone. */
export function sleeperSenses(base: ArchetypeTuning, seat: number): ArchetypeTuning {
  const s = SLEEPER.seated;
  return {
    ...base,
    eyeHeight: seat + s.eyeOverSeat,
    visionRange: s.visionRange,
    visionHalfAngleDeg: s.visionHalfAngleDeg,
    peripheralHalfAngleDeg: s.peripheralHalfAngleDeg,
    peripheralRange: s.peripheralRange,
    fillRate: Math.max(base.fillRate, s.fillRate),
    lightFloor: Math.max(base.lightFloor, s.lightFloor),
  };
}

/** A noise's loudness for a sleeper: its raw radius against a walking step's (1.4 m). */
export const sleeperLoudness = (rawRadius: number): number => Math.min(SLEEPER.loudMax, Math.max(SLEEPER.loudMin, rawRadius / SLEEPER.loudRef));

/**
 * The snore masking at a noise source: `SLEEPER.snore.factor` when it is within `SLEEPER.snore.radius` (on the floor plane) of any
 * snoring sleeper, else 1.
 */
export function snoreFactor(snorers: readonly Vec3Tuple[], at: Vec3Tuple): number {
  for (const s of snorers) if (Math.hypot(at[0] - s[0], at[2] - s[2]) <= SLEEPER.snore.radius) return SLEEPER.snore.factor;
  return 1;
}

export type SleeperPhase = 'asleep' | 'stirred' | 'awake';

export type SleeperEvent =
  | { type: 'stir'; by: NoiseKind; dist: number }
  | { type: 'wake'; by: NoiseKind | 'staged'; dist: number }
  | { type: 'calm' }
  | { type: 'shout' }
  | { type: 'doze' };

/** One sleeper's state: the wake meter, the look round once woken, whether he has shouted this time. */
export class SleeperBrain {
  readonly meter = new WakeMeter(SLEEPER.wake);
  /** He shouted in this waking spell. */
  shouted = false;
  /** Seconds since he woke (0 asleep). */
  awakeFor = 0;

  get phase(): SleeperPhase {
    return this.meter.state;
  }

  /** Snoring: asleep or only stirred (a woken man is quiet). */
  get snoring(): boolean {
    return this.meter.state !== 'awake';
  }

  /** Seconds of the look round left (0 asleep). */
  get lookLeft(): number {
    return this.meter.state === 'awake' ? Math.max(0, SLEEPER.look - this.awakeFor) : 0;
  }

  /**
   * A noise of `kind` he hears `dist` m away with an effective radius `radius` (after his hearing, the masking and the snores);
   * `raw` is the radius it was made with (its loudness). Returns what it did.
   */
  hear(kind: NoiseKind, dist: number, radius: number, raw: number): SleeperEvent | null {
    if (this.meter.state === 'awake' || radius <= 0 || dist >= radius) return null;
    const before = this.meter.state;
    let e: ReturnType<WakeMeter['hear']>;
    if (kind === 'knock' && dist <= SLEEPER.knockWake) e = this.meter.hear(kind, 0, 1, 1e3);
    else e = this.meter.hear(kind, dist, radius, SLEEPER.gain * sleeperLoudness(raw));
    if (e === 'woke') return this.woke(kind, dist);
    if (e === 'stirred' && before === 'asleep') return { type: 'stir', by: kind, dist };
    return null;
  }

  /** Staging (scripts, stills): wakes him now. */
  wakeNow(): SleeperEvent | null {
    if (this.meter.state === 'awake') return null;
    this.meter.hear('knock', 0, 1, 1e3);
    return this.woke('staged', 0);
  }

  private woke(by: NoiseKind | 'staged', dist: number): SleeperEvent {
    this.awakeFor = 0;
    this.shouted = false;
    return { type: 'wake', by, dist };
  }

  /** Advances time; `sight` is his sight meter now (0 asleep). Returns the shout, a calm down or the doze off. */
  step(dt: number, sight: number): SleeperEvent[] {
    const out: SleeperEvent[] = [];
    if (this.meter.state === 'awake') {
      this.awakeFor += dt;
      if (!this.shouted && sight >= SLEEPER.shoutAt) {
        this.shouted = true;
        out.push({ type: 'shout' });
      }
    }
    const e = this.meter.update(dt);
    if (e === 'calmed') out.push({ type: 'calm' });
    else if (e === 'asleep_again') {
      this.awakeFor = 0;
      this.shouted = false;
      out.push({ type: 'doze' });
    }
    return out;
  }
}
