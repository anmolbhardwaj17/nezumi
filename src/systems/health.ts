/**
 * Player health (P3-006, GAME.md "Chapter 2 systems" Health). Pure: pips, damage with a source and a short invulnerable
 * window after each hit, one pip back after 10 s with no damage, the max raised by a dish buff (Onigiri Bite +1). At 0
 * pips the rat is knocked out; the region runtime turns that into the caught flow ("Knocked out", full pips at the
 * checkpoint). `RegionRuntime` owns one `HealthState` for the whole run (it survives region changes) and steps it on the
 * sim clock; other systems ask for damage with a `player:damage` bus event.
 */

export const HEALTH = {
  /** Haru's pips without a buff. */
  pips: 3,
  /** Seconds with no damage before one pip comes back (and then one more every further 10 s). */
  regenAfter: 10,
  /** Seconds after a hit when further damage is ignored (a bite and a lunge in one beat cost one pip, not two). */
  invulnerable: 0.8,
  /** Seconds the knocked out rat lies still before the caught flow takes it to the checkpoint (a fall's hold is 1.2 s). */
  koHold: 0.5,
} as const;

export interface HealthState {
  pips: number;
  max: number;
  /** Seconds of the invulnerable window left. */
  invulnT: number;
  /** Seconds since the last damage (or since the last pip came back). */
  sinceHit: number;
  /** What did the last damage (`gas`, `heat`, `bite:<id>` ...), or null. */
  lastSource: string | null;
  /** Damage taken since the last refill (pips), for logs and tests. */
  taken: number;
  /** P4-017: seconds with no damage before a pip comes back (`HEALTH.regenAfter`; Inari Broth halves it). */
  regenAfter: number;
}

export type DamageBlock = 'invulnerable' | 'down' | 'none';

export interface DamageResult {
  /** Pips actually lost (0 when blocked). */
  applied: number;
  /** Why nothing was lost: in the invulnerable window, already at 0, or a damage of 0 or less. Null when it landed. */
  blocked: DamageBlock | null;
  pips: number;
  max: number;
  /** This hit took the last pip. */
  knockout: boolean;
}

/** The max for a dish buff that adds `extra` pips (whole pips only; a negative or missing value adds none). */
export function healthMaxFor(extra = 0): number {
  return HEALTH.pips + Math.max(0, Math.round(Number.isFinite(extra) ? extra : 0));
}

export function newHealth(max: number = HEALTH.pips): HealthState {
  const m = Math.max(1, Math.round(max));
  return { pips: m, max: m, invulnT: 0, sinceHit: 0, lastSource: null, taken: 0, regenAfter: HEALTH.regenAfter };
}

/** Full pips again (a checkpoint restart, a respawn, a new mission). */
export function refillHealth(h: HealthState): void {
  h.pips = h.max;
  h.invulnT = 0;
  h.sinceHit = 0;
  h.taken = 0;
}

/** A new max (a buff came or went): a full bar stays full at the new size; pips never exceed the max. */
export function setHealthMax(h: HealthState, max: number): void {
  const m = Math.max(1, Math.round(max));
  const wasFull = h.pips >= h.max;
  h.max = m;
  if (wasFull || h.pips > m) h.pips = m;
}

/**
 * P4-017: the regen delay from a dish buff (Inari Broth: a pip comes back after 5 s instead of 10). A missing, zero or
 * negative value restores the default; the clock already running is kept.
 */
export function setHealthRegen(h: HealthState, seconds: number): void {
  h.regenAfter = Number.isFinite(seconds) && seconds > 0 ? seconds : HEALTH.regenAfter;
}

/** Takes `n` pips for `source` unless the rat is in its invulnerable window or already down. */
export function damageHealth(h: HealthState, n: number, source: string): DamageResult {
  const out = (applied: number, blocked: DamageBlock | null): DamageResult => ({ applied, blocked, pips: h.pips, max: h.max, knockout: applied > 0 && h.pips === 0 });
  const amount = Math.round(Number.isFinite(n) ? n : 0);
  if (amount <= 0) return out(0, 'none');
  if (h.pips <= 0) return out(0, 'down');
  if (h.invulnT > 0) return out(0, 'invulnerable');
  const applied = Math.min(amount, h.pips);
  h.pips -= applied;
  h.taken += applied;
  h.invulnT = HEALTH.invulnerable;
  h.sinceHit = 0;
  h.lastSource = source;
  return out(applied, null);
}

/** One sim step: the invulnerable window runs out, and a pip comes back after `h.regenAfter` s with no damage. Returns true on a regen. */
export function stepHealth(h: HealthState, dt: number): boolean {
  h.invulnT = Math.max(0, h.invulnT - dt);
  // Down (knocked out): nothing comes back; the restart refills.
  if (h.pips <= 0) return false;
  if (h.pips >= h.max) {
    h.sinceHit = 0;
    return false;
  }
  h.sinceHit += dt;
  if (h.sinceHit + 1e-9 < h.regenAfter) return false;
  h.sinceHit -= h.regenAfter;
  h.pips += 1;
  if (h.pips >= h.max) h.sinceHit = 0;
  return true;
}
