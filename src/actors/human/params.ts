import type { SfxId } from '../../assets/ids.generated';
import type { ArchetypeId } from '../ai/tuning';

/**
 * Human actor data (STYLE_BIBLE Chapter 1 look sheet). Everything is in meters for the canonical 1.70 m body; a variant
 * with another height scales the whole rig uniformly (Mori, 1.78 m).
 */
export type HumanVariantId = 'night_cook' | 'officer' | 'mori' | 'sweeper' | 'shopkeeper' | 'jogger';

export const HUMAN_VARIANT_IDS: readonly HumanVariantId[] = ['night_cook', 'officer', 'mori', 'sweeper', 'shopkeeper', 'jogger'];

export const isHumanVariantId = (s: string): s is HumanVariantId => (HUMAN_VARIANT_IDS as readonly string[]).includes(s);

/** Body proportions of the canonical human (hips joint, leg segments, shoulders), meters. */
export const BODY = {
  height: 1.7,
  hipY: 0.89,
  hipHalf: 0.09,
  thigh: 0.41,
  shin: 0.395,
  ankleY: 0.085,
  kneeY: 0.89 - 0.41,
  spineY: 1.0,
  chestY: 1.2,
  shoulderY: 1.42,
  shoulderX: 0.205,
  neckY: 1.46,
  upperArm: 0.3,
  foreArm: 0.26,
  /** Wrist to grip centre. */
  hand: 0.07,
  /** Foot: heel and ball positions along the shoe relative to the ankle bone. */
  heelZ: -0.06,
  ballZ: 0.14,
} as const;

export const WRIST_Y = BODY.shoulderY - BODY.upperArm - BODY.foreArm;

/** Held items (hand sockets). Built into the body mesh, so they cost no draw call. */
export type HeldItemId = 'mop' | 'flashlight' | 'hose' | 'notebook' | 'cup';

/** Arm hold: shoulder swing forward, abduction outward, elbow flexion (radians). */
export interface ArmHold {
  arm: number;
  ab: number;
  elbow: number;
}

export interface HumanVariant {
  id: HumanVariantId;
  label: string;
  /** Total height with hair or hat (m). The rig is scaled to it. */
  height: number;
  archetype: ArchetypeId;
  /** Sound id of one foot plant and the hearing radius (m) of one step, before the listener's hearing factor. */
  stepSfx: SfxId;
  stepRadius: number;
  /** Held item per hand and the arm pose that goes with it. `swing` scales the arm swing of each arm while walking (a mop arm barely swings). */
  holdL?: { item?: HeldItemId; pose: ArmHold };
  holdR?: { item?: HeldItemId; pose: ArmHold };
  swing: { L: number; R: number };
  /** Toe-out of the feet (radians). */
  toeOut: number;
  /** Extra weight in the walk: more hip drop and a slower, heavier cadence (multiplier on cycle time). */
  heavy: number;
  /** Third draw group: Mori's flashlight beam, the jogger's reflective strips. */
  fx: 'beam' | 'reflect' | null;
}

const arm = (a: number, ab: number, elbow: number): ArmHold => ({ arm: a, ab, elbow });

export const HUMAN_VARIANTS: Record<HumanVariantId, HumanVariant> = {
  night_cook: {
    id: 'night_cook',
    label: 'night cook',
    height: 1.7,
    archetype: 'night_cook',
    stepSfx: 'sfx_human_step_clogs',
    stepRadius: 3.2,
    holdR: { item: 'mop', pose: arm(0.22, 0.1, 0.55) },
    holdL: { pose: arm(0, 0.1, 0.2) },
    swing: { L: 1, R: 0.08 },
    toeOut: 0.12,
    heavy: 1.05,
    fx: null,
  },
  officer: {
    id: 'officer',
    label: 'patrol officer',
    height: 1.7,
    archetype: 'officer',
    stepSfx: 'sfx_human_step_shoes',
    stepRadius: 3.6,
    holdL: { pose: arm(0, 0.1, 0.15) },
    holdR: { pose: arm(0, 0.1, 0.15) },
    swing: { L: 1, R: 1 },
    toeOut: 0.1,
    heavy: 1,
    fx: null,
  },
  mori: {
    id: 'mori',
    label: 'Inspector Mori',
    height: 1.78,
    archetype: 'mori',
    stepSfx: 'sfx_human_step_shoes',
    stepRadius: 3.8,
    holdR: { item: 'flashlight', pose: arm(0.55, 0.12, 0.95) },
    holdL: { item: 'notebook', pose: arm(0.45, 0.1, 1.25) },
    swing: { L: 0.15, R: 0.2 },
    toeOut: 0.09,
    heavy: 1.04,
    fx: 'beam',
  },
  sweeper: {
    id: 'sweeper',
    label: 'street sweeper',
    height: 1.7,
    archetype: 'sweeper',
    stepSfx: 'sfx_boot_step_rubber',
    stepRadius: 3.4,
    holdR: { item: 'hose', pose: arm(0.45, 0.12, 0.7) },
    holdL: { pose: arm(0.1, 0.18, 0.35) },
    swing: { L: 0.8, R: 0.15 },
    toeOut: 0.14,
    heavy: 1.08,
    fx: null,
  },
  shopkeeper: {
    id: 'shopkeeper',
    label: 'shopkeeper',
    height: 1.7,
    archetype: 'shopkeeper',
    stepSfx: 'sfx_human_step_sandals',
    stepRadius: 3,
    holdR: { item: 'cup', pose: arm(0.35, 0.1, 1.45) },
    holdL: { pose: arm(0, 0.1, 0.25) },
    swing: { L: 0.9, R: 0.1 },
    toeOut: 0.1,
    heavy: 1,
    fx: null,
  },
  jogger: {
    id: 'jogger',
    label: 'jogger',
    height: 1.7,
    archetype: 'jogger',
    stepSfx: 'sfx_sneaker_step_jog',
    stepRadius: 2.6,
    holdL: { pose: arm(0, 0.1, 0.2) },
    holdR: { pose: arm(0, 0.1, 0.2) },
    swing: { L: 1, R: 1 },
    toeOut: 0.05,
    heavy: 0.95,
    fx: 'reflect',
  },
};

export const humanVariant = (id: HumanVariantId): HumanVariant => HUMAN_VARIANTS[id];
