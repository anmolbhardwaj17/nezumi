import type { SfxId } from '../assets/ids.generated';
import type { NoiseKind } from '../core/events';

/**
 * Noise model (GAME.md): every footstep and action has a hearing radius that depends on the surface and on how the rat
 * moves. Tile and tin are loud, cloth and cardboard quiet. Radii are meters before ambient masking, which the AI
 * system applies later. Pure data and functions.
 */
export type Surface = 'tile' | 'metal' | 'wood' | 'concrete' | 'gravel' | 'cloth' | 'cardboard' | 'paper' | 'water';

export const SURFACES: readonly Surface[] = ['tile', 'metal', 'wood', 'concrete', 'gravel', 'cloth', 'cardboard', 'paper', 'water'];

export const isSurface = (s: string): s is Surface => (SURFACES as readonly string[]).includes(s);

export interface SurfaceInfo {
  /** Multiplier on every noise radius made on this surface. */
  loud: number;
  /** Footstep sound id (from harness/requests/sfx.json). */
  step: SfxId;
}

export const SURFACE_INFO: Record<Surface, SurfaceInfo> = {
  tile: { loud: 1.0, step: 'sfx_rat_step_tile' },
  metal: { loud: 1.4, step: 'sfx_rat_step_metal' },
  wood: { loud: 0.7, step: 'sfx_rat_step_tile' },
  concrete: { loud: 0.8, step: 'sfx_rat_step_gravel' },
  gravel: { loud: 1.1, step: 'sfx_rat_step_gravel' },
  cloth: { loud: 0.25, step: 'sfx_rat_step_soft' },
  cardboard: { loud: 0.35, step: 'sfx_rat_step_soft' },
  paper: { loud: 0.3, step: 'sfx_rat_step_soft' },
  water: { loud: 0.6, step: 'sfx_rat_step_water' },
};

export type MoveStyle = 'sneak' | 'walk' | 'sprint';

/** Base hearing radius of one footstep on a loudness 1 surface. */
export const STEP_RADIUS: Record<MoveStyle, number> = { sneak: 0.35, walk: 1.4, sprint: 2.8 };

/** Ground distance between footstep events (m). Short for sneak, longer for sprint. */
export const STEP_DISTANCE: Record<MoveStyle, number> = { sneak: 0.14, walk: 0.22, sprint: 0.32 };

/** Radii of non-step noises on a loudness 1 surface. */
export const ACTION_RADIUS = {
  jump: 0.8,
  /** Added per m/s of fall speed on landing, on top of `landBase`. */
  landBase: 0.5,
  landPerSpeed: 0.7,
  gnaw: 1.6,
  squeak: 5,
  squeeze: 0.3,
  climb: 0.5,
  drop: 1.0,
  interact: 0.6,
  /** A prop hitting something: base plus per m/s of impact speed. A can dropping onto a steel tray (impact about 0.75 m/s, metal x1.4) carries about 5.5 m. */
  knockBase: 2.0,
  knockPerSpeed: 2.6,
} as const;

export const stepRadius = (surface: Surface, style: MoveStyle, noiseMul = 1): number => STEP_RADIUS[style] * SURFACE_INFO[surface].loud * noiseMul;

export const landRadius = (surface: Surface, fallSpeed: number, noiseMul = 1): number =>
  (ACTION_RADIUS.landBase + ACTION_RADIUS.landPerSpeed * Math.max(0, fallSpeed)) * SURFACE_INFO[surface].loud * noiseMul;

export const knockRadius = (impactSpeed: number, surface: Surface = 'tile'): number =>
  (ACTION_RADIUS.knockBase + ACTION_RADIUS.knockPerSpeed * Math.max(0, impactSpeed)) * SURFACE_INFO[surface].loud;

/** Radius of a fixed-size action noise on a surface. */
export const actionRadius = (kind: Exclude<NoiseKind, 'step' | 'land' | 'knock'>, surface: Surface = 'tile', noiseMul = 1): number => {
  const base = ACTION_RADIUS[kind];
  // A squeak is made with the throat, so the floor does not change it.
  return kind === 'squeak' ? base * noiseMul : base * SURFACE_INFO[surface].loud * noiseMul;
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
