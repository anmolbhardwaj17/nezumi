import type { SfxId } from '../../assets/ids.generated';
import type { ArchetypeId } from '../ai/tuning';
import type { HumanPose } from './gait';

/**
 * Human actor data (STYLE_BIBLE Chapter 1 look sheet). Everything is in meters for the canonical 1.70 m body; a variant
 * with another height scales the whole rig uniformly (Mori, 1.78 m).
 */
export type HumanVariantId = 'night_cook' | 'officer' | 'mori' | 'sweeper' | 'shopkeeper' | 'jogger' | 'staff' | 'bagman' | 'customer' | 'exterminator' | 'maintenance_worker';

/** The six humans of the Chapter 1 look sheet (STYLE_BIBLE), the set the Chapter 1 tests and the lineup cover. */
export const HUMAN_VARIANT_IDS: readonly HumanVariantId[] = ['night_cook', 'officer', 'mori', 'sweeper', 'shopkeeper', 'jogger'];
/**
 * P3-011: Chapter 2 humans of the Golden Dragon (M11): pachinko staff, the yakuza bagman and an ambient customer. The ids are
 * the bark archetypes of `CH2.json` (`CH2_bark_staff_*`, `CH2_bark_bagman_*`). P3-012: the Kujo Pest Control exterminator (M16)
 * and the arcade roof maintenance worker (M18), `CH2_bark_exterminator_*`, `CH2_bark_maintenance_worker_*`.
 */
export const CH2_HUMAN_IDS: readonly HumanVariantId[] = ['staff', 'bagman', 'customer', 'exterminator', 'maintenance_worker'];
/** Every human variant. */
export const ALL_HUMAN_IDS: readonly HumanVariantId[] = [...HUMAN_VARIANT_IDS, ...CH2_HUMAN_IDS];

export const isHumanVariantId = (s: string): s is HumanVariantId => (ALL_HUMAN_IDS as readonly string[]).includes(s);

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
export type HeldItemId = 'mop' | 'flashlight' | 'hose' | 'notebook' | 'cup' | 'ball_tray' | 'cash' | 'spray_wand' | 'lamp_tube';

/** Arm hold: shoulder swing forward, abduction outward, elbow flexion (radians). */
export interface ArmHold {
  arm: number;
  ab: number;
  elbow: number;
}

/**
 * How a person stands when idle (P2-041): every archetype has its own posture from its portrait instead of one shared
 * A-pose. `post` is added to the pose (hips shift, torso roll and lean, head tilt), `legL`/`legR` put an ankle at
 * [z, height, foot pitch] (a mid stride), and `handL`/`handR` replace the arm hold of that hand while idle.
 */
export interface IdleStyle {
  post?: Partial<HumanPose>;
  legL?: readonly [number, number, number];
  legR?: readonly [number, number, number];
  handL?: ArmHold;
  handR?: ArmHold;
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
  /** Idle posture (see IdleStyle); the walk keeps its own gait. */
  idle?: IdleStyle;
  /** Toe-out of the feet (radians). */
  toeOut: number;
  /** Extra weight in the walk: more hip drop and a slower, heavier cadence (multiplier on cycle time). */
  heavy: number;
  /** Third draw group: Mori's flashlight beam, the jogger's reflective strips. */
  fx: 'beam' | 'reflect' | null;
  /** P3-011: an ambient walker (the pachinko customer): no perception, no hearing, no HUD eye, no cone, no barks. */
  ambient?: boolean;
  /** P3-011: never goes to sweep up a spill of steel balls (the bagman: not his job). Everyone else does (P3-009). */
  noChores?: boolean;
  /**
   * P3-012: a lamp worn on the body (the exterminator's chest torch, the maintenance worker's headlamp): its lens in the rest
   * pose (model space, m, the 1.70 m body), the beam direction there, and the bone it rides on. The housing is part of the mesh,
   * the drawn cone a plain mesh on the bone (`HumanModel.lamp`); a guard spawned with `flashlight` puts the real carried light
   * here (no hand torch).
   */
  lamp?: { bone: 'chest' | 'head'; lens: readonly [number, number, number]; dir: readonly [number, number, number] };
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
    // P2B-118: the mop stands upright at his right side (hand by the hip, the head beside his right foot), walking and
    // standing: the old hold (0.42, -0.5, 0.8) put the hand in front of his chest and the mop through any counter he faced.
    holdR: { item: 'mop', pose: arm(-0.04, 0.18, 0.7) },
    holdL: { pose: arm(0, 0.1, 0.2) },
    swing: { L: 1, R: 0.08 },
    // Standing with the mop upright against his right side, the left arm loose, weight on one hip.
    idle: { post: { hipsX: 0.025, pelvisRoll: -0.03, spineRoll: 0.035, headRoll: 0.04, pelvisPitch: 0.04, spinePitch: 0.05, headPitch: 0.03 } },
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
    holdL: { pose: arm(0, 0.04, 0.12) },
    holdR: { pose: arm(0, 0.04, 0.12) },
    swing: { L: 1, R: 1 },
    // Upright, arms in, chest out.
    idle: { post: { pelvisPitch: -0.015, spinePitch: -0.01, chestPitch: -0.015, headPitch: -0.04 } },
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
    holdR: { item: 'flashlight', pose: arm(0.3, 0.12, 0.6) },
    holdL: { item: 'notebook', pose: arm(0.5, -0.25, 1.05) },
    swing: { L: 0.15, R: 0.2 },
    // Hunched over the notebook, the beam low.
    idle: { post: { pelvisPitch: 0.03, spinePitch: 0.1, chestPitch: 0.08, headPitch: 0.12, hipsX: -0.01 } },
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
    holdR: { item: 'hose', pose: arm(0.25, 0.2, 0.55) },
    holdL: { pose: arm(0.1, 0.18, 0.35) },
    swing: { L: 0.8, R: 0.15 },
    // Planted, one fist on the hip over the hose coil, nozzle low in the other hand.
    idle: { handL: arm(-0.1, 0.3, 1.6), post: { hipsX: 0.015, spineRoll: -0.02, spinePitch: 0.03, headPitch: 0.04 } },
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
    holdR: { item: 'cup', pose: arm(0.42, -0.36, 1.45) },
    holdL: { pose: arm(0, 0.1, 0.25) },
    swing: { L: 0.9, R: 0.1 },
    // Stooped, the cup held at the chest in both hands.
    idle: { handL: arm(0.42, -0.48, 1.6), post: { hipsY: -0.015, pelvisPitch: 0.03, spinePitch: 0.1, chestPitch: 0.08, headPitch: 0.1 } },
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
    holdL: { pose: arm(0, 0.06, 0.2) },
    holdR: { pose: arm(0, 0.06, 0.2) },
    swing: { L: 1, R: 1 },
    // Caught mid stride: left knee up, right foot planted behind, arms in the run swing, fists closed.
    idle: {
      legL: [0.3, 0.3, -0.35],
      legR: [-0.1, 0.085, 0],
      handL: arm(-0.55, 0.08, 1.4),
      handR: arm(0.55, 0.08, 1.3),
      post: { hipsY: -0.03, pelvisPitch: 0.08, spinePitch: 0.06, chestPitch: 0.04, chestYaw: 0.1, pelvisYaw: -0.06, headPitch: -0.1 },
    },
    toeOut: 0.05,
    heavy: 0.95,
    fx: 'reflect',
  },
  // P3-011 (Chapter 2, the Golden Dragon). Pachinko staff: white shirt, black vest, bow tie; a ball tray carried by its rim
  // at his right hip (the left hand stays free for the broom when he sweeps up a spill).
  staff: {
    id: 'staff',
    label: 'pachinko staff',
    height: 1.7,
    archetype: 'staff',
    stepSfx: 'sfx_human_step_shoes',
    stepRadius: 3.2,
    holdR: { item: 'ball_tray', pose: arm(0.1, 0.16, 0.42) },
    holdL: { pose: arm(0, 0.07, 0.18) },
    swing: { L: 0.9, R: 0.12 },
    // Upright and brisk, chin up.
    idle: { post: { pelvisPitch: -0.01, spinePitch: -0.01, chestPitch: -0.01, headPitch: -0.02 } },
    toeOut: 0.08,
    heavy: 0.97,
    fx: null,
  },
  // The yakuza bagman (portrait_human_bagman): heavy, purple suit jacket over a patterned shirt, a roll of notes in his left hand.
  bagman: {
    id: 'bagman',
    label: 'bagman',
    height: 1.7,
    archetype: 'bagman',
    stepSfx: 'sfx_human_step_shoes',
    stepRadius: 3.6,
    holdL: { item: 'cash', pose: arm(0.1, 0.2, 0.5) },
    holdR: { pose: arm(0.02, 0.16, 0.25) },
    swing: { L: 0.3, R: 0.7 },
    // Belly out, weight back on his heels, head up.
    idle: { post: { hipsX: -0.012, pelvisPitch: -0.03, spinePitch: -0.02, chestPitch: 0.0, headPitch: 0.04, spineRoll: 0.015 } },
    toeOut: 0.18,
    heavy: 1.12,
    fx: null,
    noChores: true,
  },
  // A pachinko customer: an ambient walker in a jacket over a loud shirt, hands empty (used by M11 to hold the doors open).
  customer: {
    id: 'customer',
    label: 'pachinko customer',
    height: 1.7,
    archetype: 'customer',
    stepSfx: 'sfx_human_step_shoes',
    stepRadius: 3.0,
    holdL: { pose: arm(0.02, 0.1, 0.22) },
    holdR: { pose: arm(0.02, 0.1, 0.22) },
    swing: { L: 0.75, R: 0.75 },
    idle: { post: { hipsX: 0.015, pelvisRoll: -0.02, spinePitch: 0.03, chestPitch: 0.02, headPitch: 0.02 } },
    toeOut: 0.14,
    heavy: 1.03,
    fx: null,
    ambient: true,
  },
  // P3-012 (portrait_human_exterminator, M16): a Kujo Pest Control exterminator, tall and bulky in a pale coverall, a respirator
  // with two filters, goggles and a cap, a backpack sprayer whose wand he carries in his right hand, a torch clipped on his chest
  // (his carried light), rubber boots in white covers. Slow and heavy.
  exterminator: {
    id: 'exterminator',
    label: 'Kujo exterminator',
    height: 1.7,
    archetype: 'exterminator',
    stepSfx: 'sfx_boot_step_rubber',
    stepRadius: 3.4,
    holdR: { item: 'spray_wand', pose: arm(0.22, 0.2, 0.5) },
    holdL: { pose: arm(0.02, 0.12, 0.28) },
    swing: { L: 0.85, R: 0.2 },
    // Planted wide, the wand low and forward, a little hunched under the tank.
    idle: { post: { hipsX: 0.012, pelvisPitch: 0.03, spinePitch: 0.04, chestPitch: 0.03, headPitch: 0.06 }, legL: [0.06, BODY.ankleY, 0], legR: [-0.05, BODY.ankleY, 0] },
    toeOut: 0.16,
    heavy: 1.1,
    fx: null,
    lamp: { bone: 'chest', lens: [0.118, 1.3, 0.178], dir: [0, -0.48, 0.877] },
  },
  // P3-012 (portrait_human_maintenance, M18): the arcade roof maintenance worker, lean, in his fifties, faded blue overalls, a
  // white hard hat with a headlamp (his carried light), a tool belt, a coil of cable over his right shoulder and a spare
  // fluorescent tube in his left hand. Walks slowly along the roof lights and looks up at each one.
  maintenance_worker: {
    id: 'maintenance_worker',
    label: 'maintenance worker',
    height: 1.7,
    archetype: 'maintenance_worker',
    stepSfx: 'sfx_human_step_shoes',
    stepRadius: 3.2,
    holdL: { item: 'lamp_tube', pose: arm(0.04, 0.16, 0.22) },
    holdR: { pose: arm(0.02, 0.1, 0.3) },
    swing: { L: 0.15, R: 0.8 },
    // A loose stoop, weight on one hip, head forward.
    idle: { post: { hipsX: -0.014, pelvisRoll: 0.02, spinePitch: 0.05, chestPitch: 0.03, headPitch: 0.05, spineRoll: -0.015 } },
    toeOut: 0.12,
    heavy: 1.08,
    fx: null,
    lamp: { bone: 'head', lens: [0, 1.645, 0.168], dir: [0, -0.42, 0.91] },
  },
};

export const humanVariant = (id: HumanVariantId): HumanVariant => HUMAN_VARIANTS[id];

/**
 * P2-034: a variant with nothing in its hands (M10's night cook drinking at the counter has put his mop away): plain arm holds
 * on both sides, both arms swing, the plain idle (the cook's own idle leans on the mop).
 */
export function bareHanded(v: HumanVariant): HumanVariant {
  const plain: ArmHold = { arm: 0, ab: 0.04, elbow: 0.12 };
  const { idle: _idle, ...rest } = v;
  return { ...rest, holdL: { pose: plain }, holdR: { pose: plain }, swing: { L: 1, R: 1 } };
}
