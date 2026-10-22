import type { NoiseKind } from '../core/events';

/**
 * Noise model (GAME.md): every footstep and action has a hearing radius that depends on the surface and on how the rat
 * moves. Tile and tin are loud, cloth and cardboard quiet. Radii are meters before ambient masking, which the AI
 * system applies later. Pure data and functions.
 */
export type Surface = 'tile' | 'metal' | 'wood' | 'concrete' | 'gravel' | 'cloth' | 'cardboard' | 'paper' | 'water';

export const SURFACES: readonly Surface[] = ['tile', 'metal', 'wood', 'concrete', 'gravel', 'cloth', 'cardboard', 'paper', 'water'];

export const isSurface = (s: string): s is Surface => (SURFACES as readonly string[]).includes(s);

/** The footstep sound of a surface (P2B-015): the base of its three variants `<base>_a`, `_b`, `_c` (`src/audio/foley.ts`). */
export type StepBase = `sfx_rat_step_${Surface}`;

export interface SurfaceInfo {
  /** Multiplier on every noise radius made on this surface. */
  loud: number;
  /** Footstep sound (P2B-015): the base id of its round robin variants in harness/requests/sfx.json. */
  step: StepBase;
}

export const SURFACE_INFO: Record<Surface, SurfaceInfo> = {
  tile: { loud: 1.0, step: 'sfx_rat_step_tile' },
  metal: { loud: 1.4, step: 'sfx_rat_step_metal' },
  wood: { loud: 0.7, step: 'sfx_rat_step_wood' },
  concrete: { loud: 0.8, step: 'sfx_rat_step_concrete' },
  // P4-014 (GAME.md "Chapter 3 systems": Gravel): the loudest surface, x1.8 (the shrine's paths; stone x0.8, wood x0.7 go round it).
  gravel: { loud: 1.8, step: 'sfx_rat_step_gravel' },
  cloth: { loud: 0.25, step: 'sfx_rat_step_cloth' },
  cardboard: { loud: 0.35, step: 'sfx_rat_step_cardboard' },
  paper: { loud: 0.3, step: 'sfx_rat_step_paper' },
  water: { loud: 0.6, step: 'sfx_rat_step_water' },
};

export type MoveStyle = 'sneak' | 'walk' | 'sprint';

/**
 * Base hearing radius of one footstep on a loudness 1 surface (TECH.md "Stealth balance", P2-065): sneak 0.35 m, walk
 * 1.4 m at a trot (1.1 m/s) up to 3.0 m at a gallop (2.6 m/s), linear in speed between the two. The sprint value is the
 * radius at the full gallop.
 */
export const STEP_RADIUS: Record<MoveStyle, number> = { sneak: 0.35, walk: 1.4, sprint: 3.0 };

/** The ground speeds (m/s) the walk and gallop step radii belong to (MOVE.speed walk and sprint). */
export const STEP_SPEED = { walk: 1.1, sprint: 2.6 } as const;

/** Ground distance between footstep events (m). Short for sneak, longer for sprint. */
export const STEP_DISTANCE: Record<MoveStyle, number> = { sneak: 0.14, walk: 0.22, sprint: 0.32 };

/**
 * Landing noise (TECH.md "Stealth balance", P2-065): r = `base` + `perSqrtM` x sqrt(fall height) on tile, times the surface,
 * the landing kind's multiplier (`LANDING.noise`: roll 0.7, hard 1.5; sneak held x0.6) and `noiseMul`: 0.2 m 1.0 m,
 * 0.5 m 1.5 m, 1.0 m 2.1 m, 2.5 m 3.3 m.
 */
export const LAND_NOISE = { base: 0.1, perSqrtM: 2.0 } as const;

/**
 * Other move noises on a loudness 1 surface (TECH.md "Stealth balance", "Other move noises"). `skid`: one scuff for a
 * sprint skid stop or a skid-turn; `double`: the double jump's whoosh (no surface); `climbPerSec`: a pole or towel climb
 * makes one pulse of this radius every `climbEvery` s while it moves; `balanceStep`: a step on a balance line is this share
 * of a footstep. `wallKick` is the wall kick's (P3-002, times the wall's surface, kind jump); launcher, slide and cord creak
 * are the rows the later moves wire in (P2-063, P2-064).
 */
export const MOVE_NOISE = {
  skid: 0.8,
  /** A skid stop scuffs when the stick is let go at this ground speed or more (m/s, a gallop), once per stop; re-armed under `skidRearm`. */
  skidFrom: 2.0,
  skidRearm: 0.3,
  /** A drop inside the coyote time (a short walk off, no air mode) makes its landing noise from this fall (m). */
  coyoteLandFrom: 0.05,
  double: 0.4,
  wallKick: 1.0,
  launcher: 2.0,
  launcherSteel: 2.8,
  slide: 1.2,
  slideEvery: 0.25,
  cordCreak: 0.5,
  /** P3-017: the Thread-Line's loop whirring down a zip line, one pulse every `zipEvery` s while it slides (no surface). */
  zipWhirr: 0.6,
  zipEvery: 0.3,
  balanceStep: 0.5,
  climbPerSec: 0.5,
  climbEvery: 1.0,
} as const;

/** Radii of non-step noises on a loudness 1 surface. */
export const ACTION_RADIUS = {
  jump: 0.8,
  gnaw: 1.6,
  squeak: 5,
  squeeze: 0.3,
  climb: MOVE_NOISE.climbPerSec,
  skid: MOVE_NOISE.skid,
  drop: 1.0,
  interact: 0.6,
  /** P4-011: the kitten's bell, every step it walks (times the surface), and its mew when left behind (the throat: no surface). */
  bell: 0.6,
  mew: 1.5,
  /** A prop hitting something: base plus per m/s of impact speed. A can dropping onto a steel tray (impact about 0.75 m/s, metal x1.4) carries about 5.5 m. */
  knockBase: 2.0,
  knockPerSpeed: 2.6,
} as const;

/**
 * The footstep radius of a way of moving at a ground speed (m/s) on a loudness 1 surface: sneak is always 0.35 m; walk and
 * sprint steps are 1.4 m up to a trot and grow linearly to 3.0 m at a gallop. Without a speed the style's own top speed.
 */
export function footstepRadius(style: MoveStyle, speed?: number): number {
  if (style === 'sneak') return STEP_RADIUS.sneak;
  const v = speed ?? STEP_SPEED[style];
  const k = Math.min(1, Math.max(0, (v - STEP_SPEED.walk) / (STEP_SPEED.sprint - STEP_SPEED.walk)));
  return STEP_RADIUS.walk + (STEP_RADIUS.sprint - STEP_RADIUS.walk) * k;
}

export const stepRadius = (surface: Surface, style: MoveStyle, noiseMul = 1, speed?: number): number => footstepRadius(style, speed) * SURFACE_INFO[surface].loud * noiseMul;

/** Landing noise radius for a fall of `fallHeight` m (before the landing kind's multiplier). No fall, no noise. */
export const landRadius = (surface: Surface, fallHeight: number, noiseMul = 1): number =>
  fallHeight <= 0 ? 0 : (LAND_NOISE.base + LAND_NOISE.perSqrtM * Math.sqrt(fallHeight)) * SURFACE_INFO[surface].loud * noiseMul;

export const knockRadius = (impactSpeed: number, surface: Surface = 'tile'): number =>
  (ACTION_RADIUS.knockBase + ACTION_RADIUS.knockPerSpeed * Math.max(0, impactSpeed)) * SURFACE_INFO[surface].loud;

/**
 * Loose clutter the rat brushes or lands by (P2B-029, TECH.md "Stealth balance"): a cap or coin ticking away, a receipt
 * sliding. r = `base` + `perSpeed` x the clutter's speed (m/s), times `metal` or `paper`, capped at `max`. The cap keeps it
 * under 0.5 m for every human ear (the keenest, Mori, hears 1.3x: 0.38 x 1.3 = 0.49 m), so clutter never draws a guard who
 * is not within 0.5 m. Its source is `clutter`, never `player`: the HUD noise meter and the move probes ignore it.
 */
export const CLUTTER_NOISE = { base: 0.08, perSpeed: 0.3, metal: 1.0, paper: 0.6, max: 0.38 } as const;

export const clutterNoiseRadius = (speed: number, sound: 'metal' | 'paper'): number =>
  Math.min(CLUTTER_NOISE.max, (CLUTTER_NOISE.base + CLUTTER_NOISE.perSpeed * Math.max(0, speed)) * CLUTTER_NOISE[sound]);

/** Radius of a fixed-size action noise on a surface. */
export const actionRadius = (kind: Exclude<NoiseKind, 'step' | 'land' | 'knock' | 'clutter' | 'cough' | 'scuffle' | 'shout' | 'toss' | 'puff' | 'bang'>, surface: Surface = 'tile', noiseMul = 1): number => {
  const base = ACTION_RADIUS[kind];
  // A squeak (or the kitten's mew) is made with the throat, so the floor does not change it.
  return kind === 'squeak' || kind === 'mew' ? base * noiseMul : base * SURFACE_INFO[surface].loud * noiseMul;
};

/**
 * Footstep cadence: call each fixed step with the ground distance moved; returns how many step events are due.
 * Keeps a remainder so the cadence follows distance, not time.
 */
export class StepCounter {
  private acc = 0;
  advance(distance: number, style: MoveStyle): number {
    this.acc += distance;
    const d = STEP_DISTANCE[style];
    let n = 0;
    while (this.acc >= d) {
      this.acc -= d;
      n++;
    }
    return n;
  }
  reset(): void {
    this.acc = 0;
  }
}
