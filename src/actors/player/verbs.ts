import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { Climbable } from '../../systems/climb';
import type { Gnawable } from '../../systems/gnaw';
import type { Interactable } from '../../systems/interact';
import type { HideSpot } from '../../systems/hide';
import type { PropWorld } from '../../systems/props';
import type { SqueezeGap } from '../../systems/squeeze';

/** Everything in the world the player verbs act on. Built by the region runtime from the built region. */
export interface VerbContext {
  bus: EventBus<GameEvents>;
  climbables: readonly Climbable[];
  squeezeGaps: readonly SqueezeGap[];
  gnawables: readonly Gnawable[];
  /** Fixed interactables from the region (levers, delivery spots). Pickups come from `props`. */
  interactables: readonly Interactable[];
  props: PropWorld | null;
  /** The region's hide spots (the Hide prompt and the hide verb). */
  hideSpots?: readonly HideSpot[];
  /** False while the Hide prompt would only be noise (story dialogue up, or nobody awake and hostile in the region, like the den). Default true. */
  hideAvailable?: () => boolean;
  /** Feet positions of the AI humans in the region: the hide camera keeps its arm clear of the nearest one. */
  humans?: () => readonly Vec3Tuple[];
}

/** Numbers that dish buffs, upgrades and big rats change. Defaults are the normal rat. */
export interface PlayerTuning {
  speedMul: number;
  /** Multiplies every noise radius (menma crunch: 0.7). */
  noiseMul: number;
  gnawSpeedMul: number;
  staminaMaxMul: number;
  /** Body scale. Above a gap's `maxScale` the rat cannot squeeze. */
  scale: number;
}

export const defaultTuning = (): PlayerTuning => ({ speedMul: 1, noiseMul: 1, gnawSpeedMul: 1, staminaMaxMul: 1, scale: 1 });
