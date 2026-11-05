import type { Vec3Tuple } from '../core/events';

/**
 * Hazard volumes (P3-007, GAME.md "Chapter 2 systems": Gas clouds, Heat zones, Smoke cover). Pure rules, no three.js:
 *
 * - Gas clouds drift (0.1 to 0.3 m/s), live 12 to 20 s, fade in and out and grow a little. Inside one Haru holds his
 *   breath: stamina drains `HAZARDS.gas.drain` per s and does not refill. At 0 he coughs (a 2.0 m `cough` noise) and loses a
 *   pip, then again every 1.5 s while he stays in (`stepBreath`).
 * - Heat zones (grill fronts, charcoal boxes) are boxes: a pip after 0.6 s inside, then one every 1.2 s (`stepHeat`).
 * - Smoke volumes are ellipsoids: every AI sight ray that passes through one counts `HAZARDS.smoke.sight` (x0.25) of its rate
 *   (`smokeSight`, fed to `perceive` as `SightEnv.smoke`). Hearing is unchanged.
 * - P4-004 steam (GAME.md "Chapter 3 systems": Steam cover) is a smoke volume with a `steam` cycle: it swells and thins over
 *   10 to 16 s (`steamThickness`), and a sight ray through it counts `HAZARDS.steam.sight` (x0.3) of its rate at its thickest,
 *   nothing at its thinnest (`steamSightFactor`); the ellipsoid shrinks a little as it thins (`steamRadii`).
 *
 * The region runtime's `HazardSystem` (`src/world/hazards/hazardSystem.ts`) applies these each sim step; the drawing is
 * `src/world/hazards/hazardView.ts`.
 */
export const HAZARDS = {
  gas: {
    /**
     * Stamina per second while holding the breath, of a full bar of 1 (`STAMINA.max`): GAME.md's "25 per s" on a bar of
     * 100, so a full bar lasts 4 s in a cloud.
     */
    drain: 0.25,
    /** Seconds between coughs (and pips) once the bar is empty in a cloud. */
    coughEvery: 1.5,
    /** Hearing radius of a cough (m). Not scaled by the floor: it comes out of the mouth. */
    coughNoise: 2.0,
    /** Pips a cough costs. */
    pips: 1,
    /** Contract ranges for a sprayed cloud: radius (m), drift speed (m/s), life (s). A spawn is clamped into them unless it says `standing`. */
    radius: [0.6, 1.2] as const,
    drift: [0, 0.3] as const,
    life: [12, 20] as const,
    /** Default spawn when a spec leaves something out. */
    defaults: { radius: 0.8, life: 16 },
    /** Seconds of the fade in at birth and the fade out before the end of life. */
    fadeIn: 0.8,
    fadeOut: 3,
    /** The radius grows by this share over a cloud's life (it spreads as it thins). */
    grow: 0.2,
    /** A point counts as in the gas inside this share of the drawn radius, and only while the cloud is at least `minStrength` thick. */
    core: 0.9,
    /** A cloud is a little flattened: its height radius is this share of its width (the drawing and the inside test agree). */
    flat: 0.8,
    minStrength: 0.35,
  },
  heat: {
    /** Seconds inside before the first pip. */
    first: 0.6,
    /** Seconds between further pips while inside. */
    every: 1.2,
    pips: 1,
  },
  smoke: {
    /** Factor on an AI's sight rate through smoke. */
    sight: 0.25,
  },
  steam: {
    /** Factor on an AI's sight rate through steam at its thickest (GAME.md: x0.3); thinned out it hides nothing. */
    sight: 0.3,
    /** The swell and thin cycle (s), clamped into this range. */
    period: [10, 16] as const,
    /**
     * The cycle's wave (0 thinnest to 1 thickest) is shaped: under `thin` it counts as gone, over `thick` as full, so about
     * 44% of each cycle is full cover and about 30% none.
     */
    thin: 0.2,
    thick: 0.6,
    /** At its thinnest the volume's radii are this share of its full radii. */
    swellMin: 0.75,
  },
  /** Height over the feet the rat counts as being at (its middle, like `TARGET_AIM_HEIGHT`). */
  ratAim: 0.06,
} as const;

// ---------------------------------------------------------------------------------------------------------------
// Gas clouds

export interface GasCloudSpec {
  /** Optional id (default `gas_<n>`). */
  id?: string;
  /** Centre at birth (world m). A cloud on the floor sits about a third of its radius up; the floor clips the drawing. */
  pos: Vec3Tuple;
  /** Radius at birth (m), 0.6 to 1.2. */
  radius?: number;
  /** Drift velocity (m/s, world), at most 0.3 m/s. */
  drift?: Vec3Tuple;
  /** Seconds it lives, 12 to 20. */
  life?: number;
  /** Who made it (`sprayer:<guard id>`, `script`, `region`, `debug`). */
  source?: string;
  /**
   * A standing cloud (a region's leak, a lab): no clamping of radius and life, no growth, and `life` may be Infinity. Sprayed
   * clouds never set it.
   */
  standing?: boolean;
  /**
   * P6-011: the cloud hides the rat from sight as smoke does (x`HAZARDS.smoke.sight` on a sight line through its core while it
   * is at least `minStrength` thick): the raid's sprayer clouds. Older clouds (M16) only hurt.
   */
  hides?: boolean;
}

export interface GasCloud {
  id: string;
  /** Centre now. */
  pos: Vec3Tuple;
  radius0: number;
  drift: Vec3Tuple;
  life: number;
  age: number;
  source: string;
  standing: boolean;
  /** P6-011: hides the rat from sight (`GasCloudSpec.hides`). */
  hides?: boolean;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const finite = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** A new cloud from a spawn spec, inside the contract ranges (a standing one keeps its own numbers). */
export function newGasCloud(spec: GasCloudSpec, id: string): GasCloud {
  const G = HAZARDS.gas;
  const standing = spec.standing === true;
  const r = finite(spec.radius, G.defaults.radius);
  const lifeIn = spec.life === Infinity && standing ? Infinity : finite(spec.life, G.defaults.life);
  const d = spec.drift ?? [0, 0, 0];
  let drift: Vec3Tuple = [finite(d[0], 0), finite(d[1], 0), finite(d[2], 0)];
  const sp = Math.hypot(drift[0], drift[1], drift[2]);
  if (!standing && sp > G.drift[1]) drift = [(drift[0] / sp) * G.drift[1], (drift[1] / sp) * G.drift[1], (drift[2] / sp) * G.drift[1]];
  return {
    id,
    pos: [spec.pos[0], spec.pos[1], spec.pos[2]],
    radius0: standing ? Math.max(0.05, r) : clamp(r, G.radius[0], G.radius[1]),
    drift,
    life: standing ? Math.max(0.1, lifeIn) : clamp(lifeIn, G.life[0], G.life[1]),
    age: 0,
    source: spec.source ?? 'script',
    standing,
    ...(spec.hides === true ? { hides: true } : {}),
  };
}

/** Advances a cloud `dt` s (drift, age). Returns false once its life is over. */
export function stepGasCloud(c: GasCloud, dt: number): boolean {
  c.age += dt;
  c.pos[0] += c.drift[0] * dt;
  c.pos[1] += c.drift[1] * dt;
  c.pos[2] += c.drift[2] * dt;
  return c.age < c.life;
}

/** How thick the cloud is now (0..1): fades in over `fadeIn`, out over the last `fadeOut` of its life. */
export function gasStrength(c: GasCloud): number {
  const G = HAZARDS.gas;
  const a = clamp(c.age / G.fadeIn, 0, 1);
  const b = c.life === Infinity ? 1 : clamp((c.life - c.age) / G.fadeOut, 0, 1);
  return Math.min(a, b);
}

/** The cloud's radius now: it spreads a little as it thins (standing clouds keep theirs). */
export function gasRadius(c: GasCloud): number {
  if (c.standing || c.life === Infinity) return c.radius0;
  return c.radius0 * (1 + HAZARDS.gas.grow * clamp(c.age / c.life, 0, 1));
}

/** True when point `p` is in the cloud's breathable-no-more core. */
export function inGas(c: GasCloud, p: Vec3Tuple): boolean {
  if (gasStrength(c) < HAZARDS.gas.minStrength) return false;
  const r = gasRadius(c) * HAZARDS.gas.core;
  const dx = p[0] - c.pos[0];
  const dy = (p[1] - c.pos[1]) / HAZARDS.gas.flat;
  const dz = p[2] - c.pos[2];
  return dx * dx + dy * dy + dz * dz <= r * r;
}

// ---------------------------------------------------------------------------------------------------------------
// Breath hold and cough

export interface BreathState {
  /** In gas this step (stamina drains, no refill). */
  holding: boolean;
  /** The bar ran out in this cloud visit (the first cough has come). */
  out: boolean;
  /** Seconds since the last cough while out of breath. */
  coughT: number;
  coughs: number;
}

export const newBreath = (): BreathState => ({ holding: false, out: false, coughT: 0, coughs: 0 });

/**
 * One sim step of the breath: `inGas` (the rat's middle is in a cloud) and `stamina` (the bar after this step's drain).
 * Returns true when he coughs this step: the moment the bar is empty in a cloud, then every `coughEvery` s while he stays.
 * Out of the gas (or with breath left) the cough clock resets.
 */
export function stepBreath(b: BreathState, i: { dt: number; inGas: boolean; stamina: number }): boolean {
  b.holding = i.inGas;
  if (!i.inGas || i.stamina > 1e-6) {
    b.out = false;
    b.coughT = 0;
    return false;
  }
  if (!b.out) {
    b.out = true;
    b.coughT = 0;
    b.coughs++;
    return true;
  }
  b.coughT += i.dt;
  if (b.coughT + 1e-9 < HAZARDS.gas.coughEvery) return false;
  b.coughT -= HAZARDS.gas.coughEvery;
  b.coughs++;
  return true;
}

// ---------------------------------------------------------------------------------------------------------------
// Heat zones

export interface HeatZone {
  id: string;
  /** Axis aligned box (world m) the rat's feet point must be in. */
  min: Vec3Tuple;
  max: Vec3Tuple;
  /**
   * Where the cue is drawn: the hot surface (the coals' top, a grill front's bars) as a box the shimmer rises from. Default:
   * the zone's own footprint at its floor.
   */
  cue?: { min: Vec3Tuple; max: Vec3Tuple };
  /**
   * P3-027: the warm glow drawn on the zone's floor (its min y). False for a zone raised off the floor (a grill on its stand:
   * the glow floated under the trough as a lit sheet); the shimmer over the cue still shows. Render only. Default true.
   */
  floorGlow?: boolean;
}

export interface HeatState {
  inside: boolean;
  /** Seconds inside this visit. */
  t: number;
  /** Time inside (s) of the next pip. */
  next: number;
  burns: number;
}

export const newHeat = (): HeatState => ({ inside: false, t: 0, next: HAZARDS.heat.first, burns: 0 });

export function inBox(min: Vec3Tuple, max: Vec3Tuple, p: Vec3Tuple): boolean {
  return p[0] >= min[0] && p[0] <= max[0] && p[1] >= min[1] && p[1] <= max[1] && p[2] >= min[2] && p[2] <= max[2];
}

/** One sim step in or out of heat. Returns true when it burns this step (a pip): 0.6 s after stepping in, then every 1.2 s. */
export function stepHeat(h: HeatState, i: { dt: number; inside: boolean }): boolean {
  if (!i.inside) {
    h.inside = false;
    h.t = 0;
    h.next = HAZARDS.heat.first;
    return false;
  }
  if (!h.inside) {
    // The step that enters counts from 0: the first pip lands `first` s of sim time after it.
    h.inside = true;
    h.t = 0;
    h.next = HAZARDS.heat.first;
    return false;
  }
  h.t += i.dt;
  if (h.t + 1e-9 < h.next) return false;
  h.next += HAZARDS.heat.every;
  h.burns++;
  return true;
}

// ---------------------------------------------------------------------------------------------------------------
// Smoke cover

export interface SmokeVolume {
  id: string;
  /** Centre (world m). */
  pos: Vec3Tuple;
  /** Ellipsoid radii along x, y, z (m). */
  radii: Vec3Tuple;
  /**
   * P3-027: how it is drawn (render only; the AI reads the volume the same): `opacity` scales the haze's peak opacity
   * (default 1), `albedo` replaces the smoke's warm grey (linear hex). A region whose steam carries the plume draws it thin.
   */
  view?: { opacity?: number; albedo?: number };
  /** P4-004: a steam volume (a bath, a steam booth): swells and thins on this cycle. None: smoke, always on. */
  steam?: SteamCycle;
}

/** P4-004: the swell and thin cycle of a steam volume. */
export interface SteamCycle {
  /** Seconds a full cycle takes (10 to 16). */
  period: number;
  /** Seconds added to the region clock (volumes out of step with each other); at clock + offset 0 it is at its thinnest. */
  offset?: number;
}

const smooth01 = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** The cycle's period, inside the contract range. */
export const steamPeriod = (c: SteamCycle): number => clamp(finite(c.period, 13), HAZARDS.steam.period[0], HAZARDS.steam.period[1]);

/** How thick a steam volume is at region time `t` (0 thinned out to 1 full cover). Thinnest at t + offset = 0 (mod period). */
export function steamThickness(c: SteamCycle, t: number): number {
  const p = steamPeriod(c);
  const ph = (((t + (c.offset ?? 0)) % p) + p) % p;
  const raw = 0.5 - 0.5 * Math.cos((2 * Math.PI * ph) / p);
  return smooth01(HAZARDS.steam.thin, HAZARDS.steam.thick, raw);
}

/** The region time (s, at or after `from`) when a steam volume is next at the middle of its thick (`'thick'`) or thin phase. */
export function steamSeek(c: SteamCycle, from: number, phase: 'thick' | 'thin'): number {
  const p = steamPeriod(c);
  const want = phase === 'thick' ? p / 2 : 0;
  const ph = (((from + (c.offset ?? 0)) % p) + p) % p;
  let d = want - ph;
  if (d < 0) d += p;
  return from + d;
}

/** The sight factor through a steam volume of thickness `k`: x0.3 at full, 1 thinned out. */
export const steamSightFactor = (k: number): number => 1 - (1 - HAZARDS.steam.sight) * clamp(k, 0, 1);

/** A volume's radii now: smoke keeps its own; steam shrinks to `swellMin` of them as it thins. */
export function volumeRadii(v: SmokeVolume, t: number): Vec3Tuple {
  if (!v.steam) return v.radii;
  const s = HAZARDS.steam.swellMin + (1 - HAZARDS.steam.swellMin) * steamThickness(v.steam, t);
  return [v.radii[0] * s, v.radii[1] * s, v.radii[2] * s];
}

/** The sight factor of one volume now (smoke x0.25; steam by its cycle). */
export function volumeSight(v: SmokeVolume, t: number): number {
  return v.steam ? steamSightFactor(steamThickness(v.steam, t)) : HAZARDS.smoke.sight;
}

/** True when the segment from `a` to `b` passes through (or starts or ends in) the ellipsoid. */
export function segmentInEllipsoid(a: Vec3Tuple, b: Vec3Tuple, c: Vec3Tuple, r: Vec3Tuple): boolean {
  // In the ellipsoid's unit space the segment is o + t d, t in [0, 1]; |o + t d|^2 = 1 at the surface.
  const ox = (a[0] - c[0]) / r[0];
  const oy = (a[1] - c[1]) / r[1];
  const oz = (a[2] - c[2]) / r[2];
  const dx = (b[0] - a[0]) / r[0];
  const dy = (b[1] - a[1]) / r[1];
  const dz = (b[2] - a[2]) / r[2];
  const A = dx * dx + dy * dy + dz * dz;
  const B = ox * dx + oy * dy + oz * dz;
  const C = ox * ox + oy * oy + oz * oz - 1;
  if (C <= 0) return true;
  if (A < 1e-12) return false;
  // The nearest point of the segment to the centre.
  const t = clamp(-B / A, 0, 1);
  return C + 2 * B * t + A * t * t <= 0;
}

/**
 * The factor on a sight rate along `from` to `to` at region time `t`: the lowest of the volumes on it (smoke
 * `HAZARDS.smoke.sight`; steam by its cycle, P4-004), else 1.
 */
/**
 * P6-011: the sight factor of the hiding gas clouds along a sight line: `HAZARDS.smoke.sight` when the line runs through the
 * core of a cloud with `hides` that is at least `minStrength` thick (the same core and flattening as `inGas`), else 1.
 */
export function gasSight(clouds: readonly GasCloud[], from: Vec3Tuple, to: Vec3Tuple): number {
  for (const c of clouds) {
    if (!c.hides || gasStrength(c) < HAZARDS.gas.minStrength) continue;
    const r = gasRadius(c) * HAZARDS.gas.core;
    if (segmentInEllipsoid(from, to, c.pos, [r, r * HAZARDS.gas.flat, r])) return HAZARDS.smoke.sight;
  }
  return 1;
}

export function smokeSight(volumes: readonly SmokeVolume[], from: Vec3Tuple, to: Vec3Tuple, t = 0): number {
  let f = 1;
  for (const v of volumes) {
    const k = volumeSight(v, t);
    if (k < f && segmentInEllipsoid(from, to, v.pos, volumeRadii(v, t))) f = k;
  }
  return f;
}
