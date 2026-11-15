import type { Vec3Tuple } from '../core/events';
import { HAZARDS, inBox } from './hazards';

/**
 * P6-014 gas cycle chambers (GAME.md "Chapter 5 systems": Gas cycle). Pure rules, no three.js.
 *
 * A gas chamber is an axis aligned box with a fixed cycle on the region clock (`HazardSystem.clock`, the steam's clock):
 *
 *   safe 4 s -> warning 1.5 s (red lamp, hiss) -> fill 1 s (the vents open, the cloud grows) -> gas 4 s -> clear 1.5 s
 *
 * 12 s in all. Each chamber is out of step with the others by a seeded offset (`gasCycleOffset`). The cloud's density is 0
 * in the safe and warning phases, rises 0 to 1 over the fill, stays 1 in the gas and falls 1 to 0 over the clear. It is
 * thick (`GAS_CYCLE.thick`, density 0.5 or more: the second half of the fill, all of the gas, the first half of the clear)
 * and only then does it hurt (breath held, a gas pip `pipFirst` s after the rat's middle goes in, then every `pipEvery`
 * s) and hide the rat from sight as smoke does (x`HAZARDS.smoke.sight` on a sight line through the box).
 *
 * The safe phase is 4 s, not the 6 s of the first draft (decisions.md 2026-11-05, P6-014): a walk (1.1 m/s) crosses 4 m in
 * about 3.7 s, so with 6 s plus the 1.5 s warning a walk started anywhere in the safe phase got out before the gas.
 */
export type GasPhase = 'safe' | 'warning' | 'fill' | 'gas' | 'clear';

export const GAS_PHASES: readonly GasPhase[] = ['safe', 'warning', 'fill', 'gas', 'clear'];

export const GAS_CYCLE = {
  /** Seconds of each phase, in order. */
  dur: { safe: 4, warning: 1.5, fill: 1, gas: 4, clear: 1.5 } as Record<GasPhase, number>,
  /** Density at or over which the cloud hurts and hides. */
  thick: 0.5,
  /** Seconds in the thick gas before the first pip, then between pips. */
  pipFirst: 0.2,
  pipEvery: 1.0,
  pips: 1,
  /** The HUD ring shows while the rat's feet are within this many m of a chamber's box (flat; up or down within `hudUp`). */
  hudRange: 3,
  hudUp: 1.5,
  /** Height over the feet the rat counts as being at (its middle). */
  ratAim: HAZARDS.ratAim,
} as const;

export const GAS_PERIOD = GAS_PHASES.reduce((a, p) => a + GAS_CYCLE.dur[p], 0);

/** When each phase starts within the cycle (s). */
export const GAS_PHASE_START: Record<GasPhase, number> = (() => {
  const out = {} as Record<GasPhase, number>;
  let t = 0;
  for (const p of GAS_PHASES) {
    out[p] = t;
    t += GAS_CYCLE.dur[p];
  }
  return out;
})();

export interface GasChamberSpec {
  id: string;
  /** The box (world m) the gas fills: the rat's middle inside it while the gas is thick hurts. */
  min: Vec3Tuple;
  max: Vec3Tuple;
  /**
   * P6-022: the z band (world m) the HUD ring reads in: a chamber behind a wall is no one's clock (the Kujo office and service corridor
   * stand within 3 m of the chambers, through their walls). Default: no band, the 3 m rule alone.
   */
  hudZ?: readonly [number, number];
  /** Seconds added to the region clock. Default: seeded from `seed` (or the id) by `gasCycleOffset`. */
  offset?: number;
  /** Seed of the offset (default the id). */
  seed?: string;
  /** The red warning lamp (world m, the base of its lens). Default: the middle of the box's min x end, 8 cm under its top. */
  lamp?: Vec3Tuple;
  /** Which way the lamp's lens faces (a unit vector). Default -x (out of the min x mouth). */
  lampFace?: Vec3Tuple;
  /**
   * P7-285: the reach (m) of the lamp's render only light. Default `GAS_LAMP.distance`. Unshadowed, it lights through walls: a mouth
   * beside another room (the Kujo office and service corridor) takes a shorter reach so its red stays in the corridor.
   */
  lampReach?: number;
  /** Where the vents are (the fill and clear sounds). Default: the middle of the box's top. */
  vents?: Vec3Tuple[];
  /** Render only: the residue stains on the chamber floor (count; default 3, 0 for none). */
  residue?: number;
}

/** The phase of a chamber at one instant. */
export interface GasCycleState {
  phase: GasPhase;
  /** Progress through the phase, 0 to 1. */
  u: number;
  /** Seconds left in the phase. */
  left: number;
  /** Seconds into the cycle (0 at the start of the safe phase). */
  cycleT: number;
}

const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** A string hash to 0..1 (FNV-1a with a murmur finalizer, so ids that differ in their last letter land far apart). */
export function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** The chamber's offset on the region clock: its own `offset`, else seeded from its seed (or id), in [0, period). */
export function gasCycleOffset(c: Pick<GasChamberSpec, 'id' | 'offset' | 'seed'>): number {
  if (typeof c.offset === 'number' && Number.isFinite(c.offset)) return mod(c.offset, GAS_PERIOD);
  return Math.round(hash01(c.seed ?? c.id) * GAS_PERIOD * 1000) / 1000;
}

/** Where a time inside the cycle falls. */
export function gasPhaseAt(cycleT: number): GasCycleState {
  // A time a hair under the period (float error of a seek to the cycle's start) is its start.
  let ct = mod(cycleT, GAS_PERIOD);
  if (ct > GAS_PERIOD - 1e-9) ct = 0;
  for (const p of GAS_PHASES) {
    const s = GAS_PHASE_START[p];
    const d = GAS_CYCLE.dur[p];
    if (ct < s + d - 1e-9 || p === 'clear') return { phase: p, u: Math.min(1, Math.max(0, (ct - s) / d)), left: Math.max(0, s + d - ct), cycleT: ct };
  }
  return { phase: 'safe', u: 0, left: GAS_CYCLE.dur.safe, cycleT: 0 };
}

/** The chamber's state at region time `t`. */
export const gasCycleAt = (c: Pick<GasChamberSpec, 'id' | 'offset' | 'seed'>, t: number): GasCycleState => gasPhaseAt(t + gasCycleOffset(c));

/** The cloud's density (0 clear to 1 full) for a state. */
export function gasDensity(s: Pick<GasCycleState, 'phase' | 'u'>): number {
  if (s.phase === 'fill') return s.u;
  if (s.phase === 'gas') return 1;
  if (s.phase === 'clear') return 1 - s.u;
  return 0;
}

/** True while the gas is thick enough to hurt and hide (the second half of the fill, the gas, the first half of the clear). */
export const gasThick = (s: Pick<GasCycleState, 'phase' | 'u'>): boolean => gasDensity(s) >= GAS_CYCLE.thick - 1e-9;

/**
 * Render only: the red lamp's level (0 off to 1 full). Off while safe; it flashes in the warning (about 3 flashes a second);
 * steady through the fill and the gas; it fades out over the clear.
 */
export function gasLampLevel(s: Pick<GasCycleState, 'phase' | 'u' | 'cycleT'>): number {
  if (s.phase === 'warning') return 0.25 + 0.75 * (0.5 + 0.5 * Math.cos(2 * Math.PI * 3 * (s.cycleT - GAS_PHASE_START.warning)));
  if (s.phase === 'fill' || s.phase === 'gas') return 1;
  if (s.phase === 'clear') return 1 - s.u;
  return 0;
}

/** The region time (s, at or after `from`) when the chamber is next at `at` (0 to 1) of `phase`. */
export function gasCycleSeek(c: Pick<GasChamberSpec, 'id' | 'offset' | 'seed'>, from: number, phase: GasPhase, at = 0): number {
  const want = GAS_PHASE_START[phase] + Math.min(1, Math.max(0, at)) * GAS_CYCLE.dur[phase];
  const now = mod(from + gasCycleOffset(c), GAS_PERIOD);
  let d = want - now;
  if (d < -1e-9) d += GAS_PERIOD;
  return from + Math.max(0, d);
}

/** True when the point is inside the chamber's box. */
export const inChamber = (c: Pick<GasChamberSpec, 'min' | 'max'>, p: Vec3Tuple): boolean => inBox(c.min, c.max, p);

/** True when the segment from `a` to `b` passes through (or starts or ends in) the box (slab test). */
export function segmentInBox(a: Vec3Tuple, b: Vec3Tuple, min: Vec3Tuple, max: Vec3Tuple): boolean {
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < 3; i++) {
    const o = a[i] as number;
    const d = (b[i] as number) - o;
    const lo = min[i] as number;
    const hi = max[i] as number;
    if (Math.abs(d) < 1e-12) {
      if (o < lo || o > hi) return false;
      continue;
    }
    let ta = (lo - o) / d;
    let tb = (hi - o) / d;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return false;
  }
  return true;
}

/** The sight factor along a sight line at region time `t`: x`HAZARDS.smoke.sight` through a chamber whose gas is thick, else 1. */
export function chamberSight(chambers: readonly GasChamberSpec[], from: Vec3Tuple, to: Vec3Tuple, t: number): number {
  for (const c of chambers) if (gasThick(gasCycleAt(c, t)) && segmentInBox(from, to, c.min, c.max)) return HAZARDS.smoke.sight;
  return 1;
}

/** The flat distance (m) from a point to the chamber's box (0 inside its footprint). */
export function chamberDistance(c: Pick<GasChamberSpec, 'min' | 'max'>, p: Vec3Tuple): number {
  const dx = Math.max(c.min[0] - p[0], 0, p[0] - c.max[0]);
  const dz = Math.max(c.min[2] - p[2], 0, p[2] - c.max[2]);
  return Math.hypot(dx, dz);
}

/** The red lamp's place: its own, else on the middle of the box's min x end, 8 cm under its top. */
export const chamberLamp = (c: GasChamberSpec): Vec3Tuple => c.lamp ?? [c.min[0], c.max[1] - 0.08, (c.min[2] + c.max[2]) / 2];

/** The way the red lamp faces: its own, else -x. */
export const chamberLampFace = (c: GasChamberSpec): Vec3Tuple => c.lampFace ?? [-1, 0, 0];

/** The vents: their own, else one in the middle of the box's top. */
export const chamberVents = (c: GasChamberSpec): Vec3Tuple[] => c.vents ?? [[(c.min[0] + c.max[0]) / 2, c.max[1], (c.min[2] + c.max[2]) / 2]];

/** Pip clock of the rat in a chamber's thick gas. */
export interface ChamberBreath {
  /** In thick chamber gas this step. */
  inside: boolean;
  /** Seconds in this visit. */
  t: number;
  /** Time in (s) of the next pip. */
  next: number;
  pips: number;
}

export const newChamberBreath = (): ChamberBreath => ({ inside: false, t: 0, next: GAS_CYCLE.pipFirst, pips: 0 });

/** One sim step in or out of thick chamber gas. Returns true when it costs a pip this step: `pipFirst` s in, then every `pipEvery` s. */
export function stepChamberBreath(b: ChamberBreath, i: { dt: number; inside: boolean }): boolean {
  if (!i.inside) {
    b.inside = false;
    b.t = 0;
    b.next = GAS_CYCLE.pipFirst;
    return false;
  }
  if (!b.inside) {
    b.inside = true;
    b.t = 0;
    b.next = GAS_CYCLE.pipFirst;
  }
  b.t += i.dt;
  if (b.t + 1e-9 < b.next) return false;
  b.next += GAS_CYCLE.pipEvery;
  b.pips++;
  return true;
}

/** What the HUD ring shows for the chamber nearest the rat. */
export interface GasRingHud {
  id: string;
  phase: GasPhase;
  /** Seconds into the cycle and the cycle's length (the ring's marker). */
  cycleT: number;
  period: number;
  /** Seconds the count shows: until the gas comes (safe, warning) or until it is safe again (fill, gas, clear). */
  count: number;
  /** Flat distance to the box (m). */
  dist: number;
}

/** The ring for the nearest chamber within `GAS_CYCLE.hudRange` of the rat's feet at region time `t`, or null. */
export function gasRingHud(chambers: readonly GasChamberSpec[], feet: Vec3Tuple | null, t: number): GasRingHud | null {
  if (!feet) return null;
  let best: GasRingHud | null = null;
  for (const c of chambers) {
    const d = chamberDistance(c, feet);
    if (d > GAS_CYCLE.hudRange || feet[1] < c.min[1] - GAS_CYCLE.hudUp || feet[1] > c.max[1] + GAS_CYCLE.hudUp) continue;
    if (c.hudZ && (feet[2] < c.hudZ[0] || feet[2] > c.hudZ[1])) continue;
    if (best && d >= best.dist) continue;
    const s = gasCycleAt(c, t);
    const toFill = mod(GAS_PHASE_START.fill - s.cycleT, GAS_PERIOD);
    const toSafe = mod(GAS_PERIOD - s.cycleT, GAS_PERIOD);
    const count = s.phase === 'safe' || s.phase === 'warning' ? toFill : toSafe;
    best = { id: c.id, phase: s.phase, cycleT: Math.round(s.cycleT * 1000) / 1000, period: GAS_PERIOD, count: Math.round(count * 1000) / 1000, dist: Math.round(d * 1000) / 1000 };
  }
  return best;
}
