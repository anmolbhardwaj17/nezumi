import type { Vec3Tuple } from '../core/events';

/**
 * Gnawables: rope, string, wire, plastic, wood, bags, paper, cardboard. Hold gnaw next to one and its progress fills; noise is
 * made in pulses. Letting go keeps the progress. When it fills, the region's `onDone` runs (a gate drops, a camera loses its
 * cable, a bag opens). P6-051: what the rat does and how the prompt reads comes from the kind's chew set (`gnawSets.ts`).
 */
export type GnawKind = 'rope' | 'string' | 'wire' | 'plastic' | 'wood' | 'bag' | 'paper' | 'cardboard';

/**
 * P6-051: a gnawable that holds a rat (Kobu's glue paper, a Chapter 5 cage's string). The rat reacts on the bus (`gnaw:rescue`:
 * `chew`, `pause`, `stage`, `release`), Haru holds a short release beat (`RELEASE_BEAT`) when it comes free. `who` is the rat's
 * id (`EscortSpec.id`, a prisoner's id).
 */
export interface GnawRescue {
  who: string;
  /** Seconds of the release beat (default `RELEASE_BEAT.seconds`). */
  beat?: number;
}

export interface Gnawable {
  id: string;
  kind: GnawKind;
  /** Where the rat bites (world meters). */
  pos: Vec3Tuple;
  /** Seconds of gnawing to get through at normal speed. */
  time: number;
  /** Runs once when chewed through (P4-004: `torn` when a delicate one came free torn). */
  onDone?: (o?: { torn: boolean }) => void;
  /** P6-051: the prompt, what the chew does in plain words ("Free Kobu"); left out, the kind's own (`gnawPrompt`). */
  prompt?: string;
  /** P6-051: runs when the binding weakens a step (`gnawStage`: 1, 2): the owner shows it fray, split or gap (`GnawBindingView`). */
  onStage?: (stage: number) => void;
  /** P6-051: it holds a rat: the rescue beat runs on it. */
  rescue?: GnawRescue;
  /**
   * P2-030: horizontal reach (m) from the feet for this one (default `GNAW.reach`). A mission gnaw spot a player must find
   * by eye (M07's glue trap paper, the cage's string) is a little wider; the HUD shows a Gnaw prompt in reach.
   */
  reach?: number;
  /**
   * P4-004 slow gnaw (GAME.md "Chapter 3 systems": Slow gnaw): a delicate thing (Mori's page). Its progress fills at
   * `DELICATE.rate` a second whatever `time` says, and a tear meter fills at `DELICATE.tear` while the teeth work and cools at
   * `DELICATE.cool` while gnaw is let go: taps and short holds get it out whole; a full tear meter tears it (`gnaw:torn`),
   * and it still comes free (it counts, a mission's optional fails). Its gnaw noise is x`DELICATE.noise`.
   */
  delicate?: boolean;
  /** P4-030: false while it cannot be gnawed (M26's page already taken after a restart: the region shows it gone). */
  enabled?: () => boolean;
}

/** P4-004 slow gnaw numbers (per second of gnawing, of a full bar of 1). */
export const DELICATE = {
  /** Progress per second while gnawing (4 s of teeth for the whole page). */
  rate: 0.25,
  /** Tear meter per second while gnawing (a hold tears it in 2 s)... */
  tear: 0.5,
  /** ...and its cool down per second with gnaw let go. */
  cool: 0.6,
  /** Gnaw noise times this. */
  noise: 0.5,
} as const;

export const GNAW = {
  /** The rat can gnaw when its feet are within this horizontal distance of the bite point. */
  reach: 0.13,
  heightReach: 0.18,
  /** Seconds between noise pulses while gnawing. */
  pulseEvery: 0.45,
} as const;

export interface GnawProgress {
  /** 0 to 1 per gnawable id. */
  amount: number;
  /** Time since the last noise pulse. */
  sincePulse: number;
  done: boolean;
  /** P4-004: a delicate gnawable's tear meter (0 to 1) and whether it tore. */
  tear: number;
  torn: boolean;
  /** P6-051: the binding's step shown so far (`gnawStage`). */
  stage: number;
}

export const newGnaw = (): GnawProgress => ({ amount: 0, sincePulse: GNAW.pulseEvery * 0.5, done: false, tear: 0, torn: false, stage: 0 });

/** The nearest unfinished gnawable in reach, or null. */
export function findGnawable(list: readonly Gnawable[], progress: ReadonlyMap<string, GnawProgress>, feet: Vec3Tuple): Gnawable | null {
  let best: Gnawable | null = null;
  let bestD = Infinity;
  for (const g of list) {
    if (progress.get(g.id)?.done || g.enabled?.() === false) continue;
    const d = Math.hypot(g.pos[0] - feet[0], g.pos[2] - feet[2]);
    if (d > (g.reach ?? GNAW.reach) || Math.abs(g.pos[1] - feet[1]) > GNAW.heightReach) continue;
    if (d < bestD) {
      bestD = d;
      best = g;
    }
  }
  return best;
}

export interface GnawStepResult {
  /** A noise pulse is due this step. */
  pulse: boolean;
  /** Just finished. */
  finished: boolean;
  /** P4-004: a delicate one's tear meter filled this step: it tore (and finished). */
  torn: boolean;
}

/**
 * Advances progress. `speedMul` is the gnaw speed buff (tsukune skewer +35%; on a delicate gnawable it speeds the progress,
 * not the tear). A delicate one also fills its tear meter; a full meter tears it, which finishes it too (it comes free torn).
 */
export function stepGnaw(g: Gnawable, p: GnawProgress, dt: number, speedMul = 1): GnawStepResult {
  if (p.done) return { pulse: false, finished: false, torn: false };
  const rate = g.delicate ? DELICATE.rate : 1 / Math.max(0.1, g.time);
  p.amount = Math.min(1, p.amount + dt * speedMul * rate);
  p.sincePulse += dt;
  let pulse = false;
  if (p.sincePulse >= GNAW.pulseEvery) {
    p.sincePulse -= GNAW.pulseEvery;
    pulse = true;
  }
  if (p.amount >= 1) {
    p.done = true;
    return { pulse, finished: true, torn: false };
  }
  if (g.delicate) {
    p.tear = Math.min(1, p.tear + dt * DELICATE.tear);
    if (p.tear >= 1 - 1e-9) {
      p.torn = true;
      p.done = true;
      return { pulse, finished: true, torn: true };
    }
  }
  return { pulse, finished: false, torn: false };
}

/** P4-004: a delicate gnawable's tear meter cools while gnaw is let go (or the teeth are on something else). */
export function coolGnaw(p: GnawProgress, dt: number): void {
  if (p.done || p.tear <= 0) return;
  p.tear = Math.max(0, p.tear - dt * DELICATE.cool);
}
