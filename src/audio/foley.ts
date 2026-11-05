/**
 * Rat claw foley (P2B-015): which sound a foot plant, landing, skid, climb, ledge, balance line, wade, gnaw or squeeze
 * plays, its gain and its pitch. Pure (no Web Audio, no three.js): the player asks it for an id and a gain, the audio bus
 * plays the delivered file of that id or the surface placeholder (`placeholders.ts` `synthFoley`).
 *
 * - Every foley sound has three variants (`<base>_a`, `_b`, `_c`), played round robin so the same sample never plays twice
 *   in a row.
 * - Steps name their surface (`SURFACE_INFO[surface].step` in `systems/noise.ts`, the noise table), plus wet tile and wet
 *   concrete in a region whose floor is wet with rain.
 * - Gains: the gait's speed class (sneak 0.35, walk 0.7, gallop 0.5: P3-048, fast steps come often, so each one is
 *   quieter), landings by fall height. Pitch and gain jitter from a seeded stream (game code never calls Math.random): the
 *   gain jitter is a low discrepancy (golden ratio) sequence, so its mean over a few steps is 1 and the speed classes keep
 *   their dB steps.
 * - P3-048 (Anmol: the steps were loud, high and annoying after 10 to 20 s): every foley sound plays at `foleyPlayGain`
 *   (the event gain times `FOLEY_MIX`, 13 dB under the old 0.3), and a delivered file also gets `FOLEY_FILE_TRIM` and two
 *   low passes at `FOLEY_FILE_CUTOFF` on the bus, so a file is as soft and as dark as the placeholder takes.
 */
import { SURFACE_INFO, type StepBase, type Surface } from '../systems/noise';
import { hashId } from './blip';
import { rng } from './placeholders';
import type { SfxId } from '../assets/ids.generated';

export const VARIANTS = ['a', 'b', 'c'] as const;
export type Variant = (typeof VARIANTS)[number];

export type SpeedClass = 'sneak' | 'walk' | 'gallop';
/**
 * Step gain of each speed class (the gait's sneak, walk or trot, gallop). Sneak to walk is 6 dB up; gallop is 2.9 dB
 * under walk (P3-048: a gallop plants about twice as many feet a second, so each step is quieter and the run is no louder
 * than a walk over a second).
 */
export const SPEED_GAIN: Record<SpeedClass, number> = { sneak: 0.35, walk: 0.7, gallop: 0.5 };

/**
 * P3-048: the level every foley sound plays at under its event gain (after distance and volumes). It was 0.3 (P2B-015);
 * 0.065 is 13.3 dB under it, and with the gallop's own drop a gallop step is 19 dB under the old one.
 */
export const FOLEY_MIX = 0.065;
/** P3-048: a delivered foley file is peak normalized near 0 dBFS, the placeholder takes peak at 0.3 to 0.5: this evens them. */
export const FOLEY_FILE_TRIM = 0.55;
/** P3-048: the low pass (Hz, two 12 dB per octave stages) a delivered foley file plays through, so no file is harsh either. */
export const FOLEY_FILE_CUTOFF = 3000;

/** The gain a foley sound plays at: its event gain (capped at 1.5) times the foley mix level, times the trim for a file. */
export function foleyPlayGain(eventGain: number, file = false): number {
  return Math.min(1.5, Math.max(0, eventGain)) * FOLEY_MIX * (file ? FOLEY_FILE_TRIM : 1);
}

/** The speed class of the gait state the rat is drawn in (`RatAnimator.state`): idle re-steps are sneak quiet. */
export function speedClass(gaitState: string): SpeedClass {
  if (gaitState === 'run') return 'gallop';
  if (gaitState === 'sneak' || gaitState === 'idle') return 'sneak';
  return 'walk';
}

/** Surfaces that have a wet step (a floor wet with rain: the arcade's tiles, the alley's concrete). */
export const WET_SURFACES = ['tile', 'concrete'] as const;
export type WetSurface = (typeof WET_SURFACES)[number];
export type FoleySurface = Surface | `${WetSurface}_wet`;

const isWettable = (s: Surface): s is WetSurface => (WET_SURFACES as readonly string[]).includes(s);

/** The foley surface of a floor: wet tile and wet concrete when the floor is wet, else the surface itself. */
export function foleySurface(s: Surface, wet: boolean): FoleySurface {
  return wet && isWettable(s) ? `${s}_wet` : s;
}

/** The step base of a foley surface (dry steps are the noise table's ids). */
export function stepBase(s: FoleySurface): string {
  if (s.endsWith('_wet')) return `sfx_rat_step_${s}`;
  return SURFACE_INFO[s as Surface].step satisfies StepBase;
}

/** Landing and skid families: hard floors, metal, soft (cloth, cardboard, paper) and water. */
export type FoleyFamily = 'solid' | 'metal' | 'soft' | 'water';
export const FAMILY: Record<Surface, FoleyFamily> = {
  tile: 'solid',
  concrete: 'solid',
  gravel: 'solid',
  wood: 'solid',
  metal: 'metal',
  cloth: 'soft',
  cardboard: 'soft',
  paper: 'soft',
  water: 'water',
};

const baseSurface = (s: FoleySurface): Surface => (s.endsWith('_wet') ? (s.slice(0, -4) as Surface) : (s as Surface));

/** A normal landing (and a crouch): the family of the floor. Rolls and hard landings keep their own ids. */
export const landBase = (s: FoleySurface): string => `sfx_rat_land_${FAMILY[baseSurface(s)]}`;
/** A skid scuff; on water it is the wade splash. */
export const skidBase = (s: FoleySurface): string => (FAMILY[baseSurface(s)] === 'water' ? WADE : `sfx_rat_skid_${FAMILY[baseSurface(s)]}`);

/** Climb scuffs by what the rat climbs (`ClimbKind`): a pipe or pole rings, a cable or wood knocks, cloth and rope rustle. */
export type ClimbFoley = 'metal' | 'wood' | 'cloth';
export function climbBase(kind: string): string {
  const k: ClimbFoley = kind === 'pipe' ? 'metal' : kind === 'wood' || kind === 'cable' ? 'wood' : 'cloth';
  return `sfx_rat_climb_${k}`;
}

export const LEDGE_GRAB = 'sfx_rat_ledge_grab';
export const LEDGE_PULLUP = 'sfx_rat_ledge_pullup';
export const BALANCE = 'sfx_rat_balance';
export const WADE = 'sfx_rat_wade_water';
export const GNAW = 'sfx_rat_gnaw_bite';
export const RUSTLE = 'sfx_rat_rustle';

/** A step on a balance line is this share of a footstep's gain (the noise row's `MOVE.balance.noise` is 0.5). */
export const BALANCE_GAIN = 0.6;
/** Seconds between gnaw bites, and between squeeze rustles while the rat crawls. */
export const GNAW_EVERY = 0.16;
export const RUSTLE_EVERY = 0.35;

/** Landing gain by fall height (m): 0.2 m 0.52, 0.5 m 0.65, 1.0 m 0.8, 2.5 m 1.09; capped at 1.3. */
export function landGain(height: number): number {
  return Math.min(1.3, 0.3 + 0.5 * Math.sqrt(Math.max(0, height)));
}

/** Every foley base with variants (for the requests, the id test and the placeholder prewarm). */
export function foleyBases(): string[] {
  const out = new Set<string>();
  for (const s of Object.keys(SURFACE_INFO) as Surface[]) out.add(stepBase(s));
  for (const w of WET_SURFACES) out.add(stepBase(`${w}_wet`));
  for (const f of ['solid', 'metal', 'soft', 'water'] as const) out.add(`sfx_rat_land_${f}`);
  for (const f of ['solid', 'metal', 'soft'] as const) out.add(`sfx_rat_skid_${f}`);
  for (const k of ['metal', 'wood', 'cloth'] as const) out.add(`sfx_rat_climb_${k}`);
  for (const b of [LEDGE_GRAB, LEDGE_PULLUP, BALANCE, WADE, GNAW, RUSTLE, 'sfx_rat_gnaw_tug', 'sfx_rat_gnaw_grind', 'sfx_rat_gnaw_rip']) out.add(b);
  return [...out];
}

/** Every foley id (each base's three variants). */
export const foleyIds = (): string[] => foleyBases().flatMap((b) => VARIANTS.map((v) => `${b}_${v}`));

const FOLEY_RE = /^sfx_rat_(step|land|skid|climb|ledge|balance|wade|gnaw_bite|gnaw_tug|gnaw_grind|gnaw_rip|rustle)_/;
/** Is this a foley id (its missing file plays the surface placeholder, not the blip)? The old single landing ids count too. */
export const isFoleyId = (id: string): boolean => FOLEY_RE.test(id) || id === 'sfx_rat_land' || id === 'sfx_rat_squeeze' || id === 'sfx_hide_rustle';

/** The variant letter of a foley id, or null. */
export function variantOf(id: string): Variant | null {
  const m = /_([abc])$/.exec(id);
  return m ? (m[1] as Variant) : null;
}

const GOLDEN = 0.6180339887498949;

/**
 * Picks variants round robin per base (never the same id twice in a row, across bases too) and draws the jitter: gain
 * 1 +- `gainJitter` (a golden ratio sequence: zero mean within a few draws) and pitch 1 +- `rateJitter` (seeded uniform).
 * P3-048: 1 +- 0.1 and 1 +- 0.07 (were 0.05 and 0.06), so a run of steps does not sound like one sample repeated.
 */
export class FoleyPicker {
  private readonly next = new Map<string, number>();
  private last: string | null = null;
  private readonly r: () => number;
  private g: number;
  constructor(
    seed = 'foley',
    readonly gainJitter = 0.1,
    readonly rateJitter = 0.07,
  ) {
    this.r = rng(hashId(seed));
    this.g = (hashId(`${seed}:gain`) % 1000) / 1000;
  }

  /** The next variant id of a base. */
  pick(base: string): SfxId {
    let i = this.next.get(base) ?? hashId(base) % VARIANTS.length;
    let id = `${base}_${VARIANTS[i]}`;
    if (id === this.last) {
      i = (i + 1) % VARIANTS.length;
      id = `${base}_${VARIANTS[i]}`;
    }
    this.next.set(base, (i + 1) % VARIANTS.length);
    this.last = id;
    return id as SfxId;
  }

  /** Gain and pitch (playback rate) jitter of the next sound. */
  jitter(): { gain: number; rate: number } {
    this.g = (this.g + GOLDEN) % 1;
    const gain = 1 + (this.g * 2 - 1) * this.gainJitter;
    const rate = 1 + (this.r() * 2 - 1) * this.rateJitter;
    return { gain, rate };
  }
}

/** A foley-only patch of floor (no collider, the noise is unchanged): a puddle splashes, a drain grate rings. */
export interface FoleySpot {
  x: number;
  z: number;
  rx: number;
  rz: number;
  /** Rotation of the ellipse about y (rad). */
  yaw?: number;
  surface: Surface;
}

/** Floor surfaces a foley spot may sound over (the bare floor; a mat or a box on it keeps its own sound). */
const SPOT_OVER: readonly Surface[] = ['tile', 'concrete', 'gravel', 'wood'];

/** The foley spot under a foot at (x, z) on a floor of `under`, or null. */
export function spotAt(spots: readonly FoleySpot[] | undefined, x: number, z: number, under: Surface): FoleySpot | null {
  if (!spots || !SPOT_OVER.includes(under)) return null;
  for (const s of spots) {
    const dx = x - s.x;
    const dz = z - s.z;
    const c = Math.cos(s.yaw ?? 0);
    const sn = Math.sin(s.yaw ?? 0);
    const u = (dx * c - dz * sn) / s.rx;
    const v = (dx * sn + dz * c) / s.rz;
    if (u * u + v * v <= 1) return s;
  }
  return null;
}
