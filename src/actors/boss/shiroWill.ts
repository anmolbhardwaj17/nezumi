import { applyDamage, barsLeft, maxTicks, newGonzoHealth, setTicks, type DamageOutcome, type GonzoHealth } from './gonzoHealth';
import { SHIRO_BOSS } from './shiroTuning';

/**
 * P6-028 Shiro's bar is his will, not his health (GAME.md "Chapter 5 systems", Boss: Shiro): 3 segments, one a phase, of `perBar` ticks: a slam
 * into steel or a gnawed bolt takes a tick, the tail hold the last segment. It runs on the boss bar's segment rules (`gonzoHealth.ts`), with no
 * gates; Haru's bites never touch it. Pure. The pin's clock is here too.
 */
export type ShiroWill = GonzoHealth;

export const newShiroWill = (): ShiroWill => newGonzoHealth({ bars: SHIRO_BOSS.will.bars, perBar: SHIRO_BOSS.will.perBar, gates: [0, 0, 0] });

/** Takes `n` ticks of his will: a segment never spills into the next on one loss. */
export const loseWill = (w: ShiroWill, n = 1): DamageOutcome => applyDamage(w, n);

/** Sets the ticks left (staging: the bar at 2 segments, 1 segment). */
export const setWill = (w: ShiroWill, ticks: number): void => setTicks(w, ticks);

export const willSegments = (w: ShiroWill): number => barsLeft(w);
export const willMax = (w: ShiroWill): number => maxTicks(w);

/** The pin's length: `hold` s, or `struggle` s from its start with a struggle press by then (a press after that lets go at once). */
export function pinLength(pressAt: number | null): number {
  const P = SHIRO_BOSS.pin;
  if (pressAt === null) return P.hold;
  return Math.min(P.hold, Math.max(P.struggle, pressAt));
}

/** A pin over at `t` s, with the first struggle press at `pressAt` s of it. */
export const pinOver = (t: number, pressAt: number | null): boolean => t >= pinLength(pressAt) - 1e-9;
