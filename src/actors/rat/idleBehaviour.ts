/**
 * Haru's idle life (P6-003, the slice of P2-077), pure: when he may groom, shake off water or go tense. The owner feeds it
 * what it senses each fixed step and turns the cues into clips, a face and a sound. No clock but the steps it is given and
 * no `Math.random`, so a lockstep run plays the same idles.
 *
 * Rules: `free` false (input, sneak, a carry, a chew, a hang, a cutscene, speech and so on) cancels at once and starts the
 * count again. A threat near makes him tense, which cancels and blocks every relaxed idle. A wet rat shakes first; a dry one
 * grooms after `groomAfter` seconds of standing still, then again every `groomAgain` seconds.
 */
export const IDLE = {
  /** Standing still this long (s, drawn between the two) before the first groom. */
  groomAfter: [8, 15] as readonly [number, number],
  /** Gap (s) after a groom ends before the next one (P7-293: was 14 to 26, a groom never again within 20 s of the last). */
  groomAgain: [18, 32] as readonly [number, number],
  /** P7-293: never a groom within this many seconds of the last one's start, even when a step of input cut the count short. */
  groomGap: 20,
  /** Clip lengths (s), as authored in `clips/library.ts`. */
  groomSec: 3.4,
  shakeSec: 1.25,
  /** A wet rat shakes this long (s) after he stops, and at most once in `shakeGap` s (standing in the rain; P7-293: was 14). */
  shakeAfter: 0.9,
  shakeGap: 22,
  /** Standing still this long (s) before the tense pose: walking past a guard does not flash it. */
  tenseAfter: 0.3,
  /** A calm threat tenses him from this close (m), a threat that lost him lets go at `tenseOff`, an alerted one from `tenseAlert`. */
  tenseRange: 3,
  tenseOff: 3.6,
  tenseAlert: 8,
  /** After a threat has gone he stays wary this long (s) before any relaxed idle. */
  calmDown: 4,
} as const;

/**
 * The wet coat: 1 soaked, 0 dry. A swim soaks it at once, a wet floor (rain, a puddle, wading) soaks it in a couple of
 * seconds, and it dries slowly. `wet` is what the idle reads; a shake takes it down to `shaken`.
 */
export const COAT = { wetAt: 0.35, soakRate: 0.5, dryRate: 1 / 120, shaken: 0.2 } as const;

export class WetCoat {
  level = 0;

  get wet(): boolean {
    return this.level >= COAT.wetAt;
  }

  step(dt: number, s: { swimming: boolean; wetFloor: boolean }): void {
    if (s.swimming) this.level = 1;
    else if (s.wetFloor) this.level = Math.min(1, this.level + COAT.soakRate * dt);
    else this.level = Math.max(0, this.level - COAT.dryRate * dt);
  }

  /** He shook: most of the water is gone. */
  shake(): void {
    this.level = Math.min(this.level, COAT.shaken);
  }

  reset(): void {
    this.level = 0;
  }
}

export type IdleAct = 'groom' | 'shake';

export interface IdleSense {
  /** Nothing else owns the rat: no input, no verb, nothing that forbids an idle. */
  free: boolean;
  /** A threat is close enough (`threatNear`). */
  tense: boolean;
  wet: boolean;
}

/** What changed this step. */
export interface IdleCue {
  started: IdleAct | null;
  /** The act stopped before its end (input, or a threat came near). */
  cancelled: IdleAct | null;
  /** The tense pose goes on (true), off (false), or stays as it was (null). */
  tense: boolean | null;
}

/** A small seeded stream (mulberry32): the gaps vary, a replay does not. */
const stream = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const between = (r: () => number, range: readonly [number, number]): number => range[0] + (range[1] - range[0]) * r();

export class IdleDirector {
  private rand: () => number;
  /** Seconds standing free, and when (on that count) the next groom is due. */
  private still = 0;
  private nextGroom = 0;
  private left = 0;
  private sinceShake: number = IDLE.shakeGap;
  private sinceGroom: number = IDLE.groomGap;
  private tenseOn = false;
  /** The act playing, or null. */
  act: IdleAct | null = null;

  constructor(private readonly seed = 1) {
    this.rand = stream(seed);
    this.nextGroom = between(this.rand, IDLE.groomAfter);
  }

  get tense(): boolean {
    return this.tenseOn;
  }

  /** A new place or a restart: everything from the start, same stream. */
  reset(): void {
    this.rand = stream(this.seed);
    this.still = 0;
    this.nextGroom = between(this.rand, IDLE.groomAfter);
    this.left = 0;
    this.sinceShake = IDLE.shakeGap;
    this.sinceGroom = IDLE.groomGap;
    this.tenseOn = false;
    this.act = null;
  }

  private stopAct(): IdleAct | null {
    const a = this.act;
    this.act = null;
    this.left = 0;
    return a;
  }

  step(dt: number, s: IdleSense): IdleCue {
    const cue: IdleCue = { started: null, cancelled: null, tense: null };
    this.sinceShake += dt;
    this.sinceGroom += dt;
    if (!s.free) {
      cue.cancelled = this.stopAct();
      if (this.tenseOn) cue.tense = false;
      this.tenseOn = false;
      this.still = 0;
      this.nextGroom = between(this.rand, IDLE.groomAfter);
      return cue;
    }
    this.still += dt;
    if (s.tense) {
      cue.cancelled = this.stopAct();
      this.nextGroom = Math.max(this.nextGroom, this.still + IDLE.calmDown);
      if (!this.tenseOn && this.still >= IDLE.tenseAfter) {
        this.tenseOn = true;
        cue.tense = true;
      }
      return cue;
    }
    if (this.tenseOn) {
      this.tenseOn = false;
      cue.tense = false;
    }
    if (this.act) {
      this.left -= dt;
      if (this.left > 0) return cue;
      this.act = null;
    }
    const start = (a: IdleAct, sec: number): void => {
      this.act = a;
      this.left = sec;
      cue.started = a;
    };
    if (s.wet) {
      if (this.still >= IDLE.shakeAfter && this.sinceShake >= IDLE.shakeGap) {
        this.sinceShake = 0;
        start('shake', IDLE.shakeSec);
      }
      return cue;
    }
    if (this.still >= this.nextGroom && this.sinceGroom >= IDLE.groomGap) {
      this.sinceGroom = 0;
      start('groom', IDLE.groomSec);
      this.nextGroom = this.still + IDLE.groomSec + between(this.rand, IDLE.groomAgain);
    }
    return cue;
  }
}

/** A threat as the idle reads it (`VerbContext.threats`). */
export interface IdleThreat {
  pos: readonly [number, number, number];
  alert: boolean;
  ambient: boolean;
  sitting: boolean;
}

/**
 * The threat that keeps him tense, nearest first, or null. A passer by or a seated human is no threat. `was` true (already
 * tense): he lets go a little further out than he tensed, so a guard at the edge of the range does not flicker it.
 */
export function threatNear(threats: readonly IdleThreat[], at: readonly [number, number, number], scale: number, was: boolean): readonly [number, number, number] | null {
  let best: readonly [number, number, number] | null = null;
  let bestD = Infinity;
  for (const t of threats) {
    if (t.ambient || t.sitting) continue;
    const d = Math.hypot(t.pos[0] - at[0], t.pos[1] - at[1], t.pos[2] - at[2]);
    const reach = (t.alert ? IDLE.tenseAlert : was ? IDLE.tenseOff : IDLE.tenseRange) * Math.sqrt(scale);
    if (d <= reach && d < bestD) {
      best = t.pos;
      bestD = d;
    }
  }
  return best;
}
