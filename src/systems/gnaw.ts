import type { Vec3Tuple } from '../core/events';

/**
 * Gnawables: rope, string, wire, bags, paper, cardboard. Hold gnaw next to one and its progress fills; noise is made
 * in pulses. When it fills, the region's `onDone` runs (a gate drops, a camera loses its cable, a bag opens).
 */
export type GnawKind = 'rope' | 'string' | 'wire' | 'bag' | 'paper' | 'cardboard';

export interface Gnawable {
  id: string;
  kind: GnawKind;
  /** Where the rat bites (world meters). */
  pos: Vec3Tuple;
  /** Seconds of gnawing to get through at normal speed. */
  time: number;
  /** Runs once when chewed through. */
  onDone?: () => void;
  /**
   * P2-030: horizontal reach (m) from the feet for this one (default `GNAW.reach`). A mission gnaw spot a player must find
   * by eye (M07's glue trap paper, the cage's string) is a little wider; the HUD shows a Gnaw prompt in reach.
   */
  reach?: number;
}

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
}

export const newGnaw = (): GnawProgress => ({ amount: 0, sincePulse: GNAW.pulseEvery * 0.5, done: false });

/** The nearest unfinished gnawable in reach, or null. */
export function findGnawable(list: readonly Gnawable[], progress: ReadonlyMap<string, GnawProgress>, feet: Vec3Tuple): Gnawable | null {
  let best: Gnawable | null = null;
  let bestD = Infinity;
  for (const g of list) {
    if (progress.get(g.id)?.done) continue;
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
}

/** Advances progress. `speedMul` is the gnaw speed buff (tsukune skewer +35%). */
export function stepGnaw(g: Gnawable, p: GnawProgress, dt: number, speedMul = 1): GnawStepResult {
  if (p.done) return { pulse: false, finished: false };
  p.amount = Math.min(1, p.amount + (dt * speedMul) / Math.max(0.1, g.time));
  p.sincePulse += dt;
  let pulse = false;
  if (p.sincePulse >= GNAW.pulseEvery) {
    p.sincePulse -= GNAW.pulseEvery;
    pulse = true;
  }
  if (p.amount >= 1) {
    p.done = true;
    return { pulse, finished: true };
  }
  return { pulse, finished: false };
}
