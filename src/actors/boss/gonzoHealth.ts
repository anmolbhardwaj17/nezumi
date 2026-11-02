import { GONZO, type GonzoAct, type GonzoPhase } from './tuning';

/**
 * P5-025 Gonzo's health and how a hit lands (pure, no three). Health is `bars` bars of `perBar` ticks, emptied right to
 * left on the boss bar. A bite takes 1 tick, a lunge 2, and a hit while he is stunned takes the stun bonus more (the
 * finisher: a lunge on a stunned Gonzo is 2 + 1). A bar never spills into the next on one hit (a bar's end is a phase
 * change for the brain), and a gated bar holds at its last tick until he has met enough walls (`gates`).
 */
export interface GonzoHealth {
  readonly bars: number;
  readonly perBar: number;
  /** Ticks left over every bar. */
  ticks: number;
  /** Charges that met a wall so far (the phase 1 gate). */
  wallStuns: number;
  /** Wall stuns needed before bar i (0: the first one emptied) can empty. */
  gates: number[];
}

export function newGonzoHealth(o: { bars?: number; perBar?: number; gates?: readonly number[] } = {}): GonzoHealth {
  const bars = o.bars ?? GONZO.health.bars;
  const perBar = o.perBar ?? GONZO.health.perBar;
  return { bars, perBar, ticks: bars * perBar, wallStuns: 0, gates: [...(o.gates ?? GONZO.health.gates)] };
}

export const maxTicks = (h: GonzoHealth): number => h.bars * h.perBar;
/** Bars with ticks left (3 full, 0 beaten). */
export const barsLeft = (h: GonzoHealth): number => Math.ceil(h.ticks / h.perBar - 1e-9);
/** The bar being emptied now (0 the first, `bars - 1` the last), or `bars` once beaten. */
export const barIndex = (h: GonzoHealth): number => h.bars - barsLeft(h);

/** Ticks a hit takes: bite 1, lunge 2, plus the stun bonus while he is stunned. */
export function ticksFor(kind: 'bite' | 'lunge', stunned: boolean): number {
  return (kind === 'lunge' ? 2 : 1) + (stunned ? GONZO.health.stunBonus : 0);
}

export interface DamageOutcome {
  /** Ticks taken (0 when the bar's gate held it at its last tick, or he was beaten already). */
  applied: number;
  /** The bar emptied by this hit (its index), or null. */
  broke: number | null;
  /** The gate held the bar at its last tick (more wall stuns needed). */
  gated: boolean;
  beaten: boolean;
  ticks: number;
}

/** Takes `n` ticks off the bar being emptied (never into the next one; a gated bar stops at its last tick). */
export function applyDamage(h: GonzoHealth, n: number): DamageOutcome {
  const left = barsLeft(h);
  if (left <= 0 || n <= 0) return { applied: 0, broke: null, gated: false, beaten: left <= 0, ticks: h.ticks };
  const bar = h.bars - left;
  const floor = (left - 1) * h.perBar;
  const gate = h.gates[bar] ?? 0;
  const open = h.wallStuns >= gate;
  const stop = open ? floor : floor + 1;
  const before = h.ticks;
  h.ticks = Math.max(stop, h.ticks - n);
  const applied = before - h.ticks;
  const broke = open && h.ticks === floor ? bar : null;
  return { applied, broke, gated: !open && h.ticks === stop && before - n < stop, beaten: h.ticks <= 0, ticks: h.ticks };
}

/** Sets the ticks left (staging: the boss bar at 2 bars, 1 bar), clamped. */
export function setTicks(h: GonzoHealth, ticks: number): void {
  h.ticks = Math.max(0, Math.min(maxTicks(h), Math.round(ticks)));
}

/**
 * How Gonzo reacts to a hit that lands (the damage is taken in every case but the fall):
 * - `none`: beaten (falling), or armoured: the charge (scrape and run), the slam (until he is back on all fours), the roar.
 *   The coat flashes white, nothing else.
 * - `jolt`: stunned (a wall stun, a parry's stagger): a small flinch on top; he stays down or reeling.
 * - `flinch`: a bite: an additive flinch that interrupts nothing.
 * - `stagger`: a lunge: he reels back `GONZO.react.stagger` s; the move under way is cut.
 */
export type GonzoReaction = 'none' | 'jolt' | 'flinch' | 'stagger';

export function reactionFor(act: GonzoAct, phase: GonzoPhase, kind: 'bite' | 'lunge', stunned: boolean): GonzoReaction {
  if (act === 'fall') return 'none';
  if (stunned || act === 'stun') return 'jolt';
  if (act === 'charge' || act === 'roar') return 'none';
  if (act === 'slam' && phase !== 'recover') return 'none';
  if (act === 'stagger') return kind === 'lunge' ? 'stagger' : 'flinch';
  return kind === 'lunge' ? 'stagger' : 'flinch';
}

/** One boss bar segment: how full (0..1), left to right; the right one empties first. */
export interface BossSegment {
  fill: number;
}

/** The boss bar's segments for `ticks` left of `bars` x `perBar`. */
export function bossSegments(ticks: number, bars: number, perBar: number): BossSegment[] {
  const out: BossSegment[] = [];
  for (let i = 0; i < bars; i++) out.push({ fill: Math.max(0, Math.min(1, (ticks - i * perBar) / perBar)) });
  return out;
}
