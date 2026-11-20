import type { SfxId } from '../../assets/ids.generated';
import type { ArchetypeId } from '../ai/tuning';
import type { HumanPose } from './gait';

/**
 * Human actor data (STYLE_BIBLE Chapter 1 look sheet). Everything is in meters for the canonical 1.70 m body; a variant
 * with another height scales the whole rig uniformly (Mori, 1.78 m).
 */
export type HumanVariantId =
  | 'night_cook' | 'officer' | 'mori' | 'sweeper' | 'shopkeeper' | 'jogger'
  | 'staff' | 'bagman' | 'customer' | 'exterminator' | 'maintenance_worker'
  | 'priest' | 'old_cook' | 'dogcatcher' | 'attendant' | 'bather' | 'mori_bath'
  | 'kujo_staff' | 'dock_worker';

/** The six humans of the Chapter 1 look sheet (STYLE_BIBLE), the set the Chapter 1 tests and the lineup cover. */
export const HUMAN_VARIANT_IDS: readonly HumanVariantId[] = ['night_cook', 'officer', 'mori', 'sweeper', 'shopkeeper', 'jogger'];
/**
 * P3-011: Chapter 2 humans of the Golden Dragon (M11): pachinko staff, the yakuza bagman and an ambient customer. The ids are
 * the bark archetypes of `CH2.json` (`CH2_bark_staff_*`, `CH2_bark_bagman_*`). P3-012: the Kujo Pest Control exterminator (M16)
 * and the arcade roof maintenance worker (M18), `CH2_bark_exterminator_*`, `CH2_bark_maintenance_worker_*`.
 */
export const CH2_HUMAN_IDS: readonly HumanVariantId[] = ['staff', 'bagman', 'customer', 'exterminator', 'maintenance_worker'];
/**
 * P4-014 and P4-015: Chapter 3 humans. The shrine priest (the Inari shrine, M23), the old cook of thirty years ago (the flashback
 * kitchen by day, M24), the dogcatcher (M28's cutscene and his van), the sento attendant and a bather (Matsu-no-yu, M26), and Mori
 * at the bath (towel, glasses off, M26). The ids are the bark archetypes of `CH3.json` except `mori_bath`, who barks as `mori`
 * (`HumanVariant.bark`).
 */
export const CH3_HUMAN_IDS: readonly HumanVariantId[] = ['priest', 'old_cook', 'dogcatcher', 'attendant', 'bather', 'mori_bath'];
/**
 * P6-013: Chapter 5 humans (decisions 2026-11-04 art call 2: the exterminator body with tints and props, no new model). The Kujo
 * facility and boat staff in a white hazmat suit, hood and filter mask (`kujo_staff`), and a dock worker in a yellow raincoat
 * (`dock_worker`). The ids are the bark archetypes of `CH5.json`; both bark from the CH5 bank (`HumanVariant.barkChapter`).
 */
export const CH5_HUMAN_IDS: readonly HumanVariantId[] = ['kujo_staff', 'dock_worker'];
/** Every human variant. */
export const ALL_HUMAN_IDS: readonly HumanVariantId[] = [...HUMAN_VARIANT_IDS, ...CH2_HUMAN_IDS, ...CH3_HUMAN_IDS, ...CH5_HUMAN_IDS];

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
export type HeldItemId =
  | 'mop' | 'flashlight' | 'hose' | 'notebook' | 'cup' | 'ball_tray' | 'cash' | 'spray_wand' | 'lamp_tube'
  // P4-014 and P4-015: the priest's bamboo broom, the old cook's ladle, the dogcatcher's catch pole and the basket he can carry,
  // the attendant's deck brush, a bather's wooden bath pail.
  | 'bamboo_broom' | 'ladle' | 'catch_pole' | 'basket' | 'deck_brush' | 'bath_pail';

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
  /** Third draw group: Mori's flashlight beam, the jogger's reflective strips, P7-170 the hazmat staff's clear face shield (`glass`). */
  fx: 'beam' | 'reflect' | 'glass' | null;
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
  /** P4-015: the bark archetype when it is not the id (Mori at the bath barks as `mori`). */
  bark?: string;
  /**
   * P6-013: the bark bank chapter this human speaks from when the spawn names none (`HumanSpawn.bark.chapter` wins): the
   * Chapter 5 humans speak their CH5 lines in any mission and in the labs.
   */
  barkChapter?: number;
  /**
   * P6-013: a sound his gear makes on a clock (the hazmat filter breath): `sfx` every `every` s on his age clock, heard by the rat
   * within `heard` m (bus `ai:breath` each time, the sound only when heard). It tells the player where he is.
   */
  breath?: { sfx: SfxId; every: number; heard: number };
  /**
   * P4-014: a long handled tool held in both hands while he works (`sweep` state): the right hand grips it at the hold, the left
   * hand takes the shaft this far (m) further up it (the priest's bamboo broom, the attendant's deck brush).
   */
  twoHand?: number;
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
  // P4-014 (portrait_human_priest, M23): the Inari shrine priest, a lean man in a white hakui and light blue hakama, a black eboshi,
  // white tabi in geta, a long bamboo broom upright at his right side. He sweeps the gravel paths (route work `sweep`, both hands
  // on the broom), rests on the priest house veranda (a seat), and his ears are the sharpest of the shrine: gravel carries.
  priest: {
    id: 'priest',
    label: 'shrine priest',
    height: 1.7,
    archetype: 'priest',
    stepSfx: 'sfx_human_step_sandals',
    stepRadius: 3.0,
    holdR: { item: 'bamboo_broom', pose: arm(0.16, 0.12, 0.62) },
    holdL: { pose: arm(0.02, 0.08, 0.3) },
    swing: { L: 0.55, R: 0.08 },
    // Upright and still, the broom stood at his side, the left hand loose in the wide sleeve.
    idle: { post: { pelvisPitch: -0.01, spinePitch: 0.0, chestPitch: -0.01, headPitch: 0.03 } },
    toeOut: 0.06,
    heavy: 1.06,
    fx: null,
    twoHand: 0.3,
  },
  // P4-014 (portrait_human_old_cook, M24 flashback): the ramen shop's cook thirty years ago, by day: stocky and old, grey hair under a
  // knotted white headband, a thick moustache, a dark samue with rolled sleeves over a white undershirt, a long stained apron,
  // white kitchen clogs, a ladle in his right hand. Works the counter lanes (route points with a counter: he wipes it).
  old_cook: {
    id: 'old_cook',
    label: 'old cook',
    height: 1.66,
    archetype: 'old_cook',
    stepSfx: 'sfx_human_step_clogs',
    stepRadius: 3.2,
    holdR: { item: 'ladle', pose: arm(0.04, 0.16, 0.5) },
    holdL: { pose: arm(0, 0.12, 0.28) },
    swing: { L: 0.85, R: 0.3 },
    // Heavy on his heels, belly out, the ladle low at his side.
    idle: { post: { hipsX: -0.012, pelvisPitch: -0.02, spinePitch: 0.02, chestPitch: 0.01, headPitch: 0.06, spineRoll: 0.015 } },
    toeOut: 0.16,
    heavy: 1.12,
    fx: null,
  },
  // P4-014 (portrait_human_dogcatcher, M28 cutscene and the van): a gaunt city dogcatcher of thirty years ago in an olive uniform,
  // a peaked cap, a short oilskin cape, black gloves, breeches in tall black boots, the catch pole (a wire loop on a long pole)
  // upright in his right hand. `HumanModelOptions.carry: 'basket'` puts the basket in his left hand (M28: the kittens' basket).
  dogcatcher: {
    id: 'dogcatcher',
    label: 'dogcatcher',
    height: 1.74,
    archetype: 'dogcatcher',
    stepSfx: 'sfx_human_step_shoes',
    stepRadius: 3.6,
    holdR: { item: 'catch_pole', pose: arm(0.14, 0.14, 0.62) },
    holdL: { pose: arm(0.02, 0.1, 0.26) },
    swing: { L: 0.8, R: 0.06 },
    // Stiff and watchful, the pole planted beside his right boot.
    idle: { post: { pelvisPitch: -0.01, spinePitch: 0.02, chestPitch: 0.0, headPitch: 0.05, hipsX: 0.008 } },
    toeOut: 0.1,
    heavy: 1.02,
    fx: null,
  },
  // P4-015 (portrait_human_attendant, M26): the Matsu-no-yu attendant, a woman in a green work kimono and monpe trousers with a
  // white apron, her hair in a bun, white rubber boots for the wet tiles, a deck brush. She walks the tile lanes and scrubs
  // (route work `sweep`), and goes to the spot when a woken bather shouts.
  attendant: {
    id: 'attendant',
    label: 'sento attendant',
    height: 1.6,
    archetype: 'attendant',
    stepSfx: 'sfx_boot_step_rubber',
    stepRadius: 3.0,
    holdR: { item: 'deck_brush', pose: arm(0.16, 0.12, 0.6) },
    holdL: { pose: arm(0.02, 0.06, 0.28) },
    swing: { L: 0.7, R: 0.08 },
    idle: { post: { hipsX: 0.012, pelvisRoll: -0.02, spinePitch: 0.03, chestPitch: 0.01, headPitch: 0.05 } },
    toeOut: 0.04,
    heavy: 0.96,
    fx: null,
    twoHand: 0.28,
  },
  // P4-015 (portrait_human_bather, M26): a round old bather, a towel wrapped from the waist to the knee (nothing else shows that should
  // not), a small towel over his shoulder, blue bath slippers, a wooden pail in his left hand. From rat height: shins and slippers.
  // Walking bathers go between the lockers and the bath; dozing ones (spawned `sleep`, bare handed) sleep on the bench or in the bath.
  bather: {
    id: 'bather',
    label: 'bather',
    height: 1.64,
    archetype: 'bather',
    stepSfx: 'sfx_human_step_sandals',
    stepRadius: 2.4,
    holdL: { item: 'bath_pail', pose: arm(0.06, 0.2, 0.62) },
    holdR: { pose: arm(0.02, 0.14, 0.3) },
    swing: { L: 0.25, R: 0.85 },
    idle: { post: { hipsX: -0.01, pelvisPitch: -0.03, spinePitch: -0.01, headPitch: 0.03 } },
    toeOut: 0.2,
    heavy: 1.1,
    fx: null,
    noChores: true,
  },
  // P4-015 (M26): Inspector Mori at the bath: the same man as `mori` (grey hair, the tired face), a towel wrapped round his waist and a
  // small one over his shoulder, slippers, glasses off. His eyes are worse without them (`mori_bath` senses); he barks as `mori`.
  // A scripted walk from the bath to his locker is a route spawn.
  mori_bath: {
    id: 'mori_bath',
    label: 'Mori at the bath',
    height: 1.78,
    archetype: 'mori_bath',
    stepSfx: 'sfx_human_step_sandals',
    stepRadius: 2.6,
    holdL: { pose: arm(0.02, 0.1, 0.25) },
    holdR: { pose: arm(0.02, 0.1, 0.25) },
    swing: { L: 0.6, R: 0.6 },
    idle: { post: { pelvisPitch: 0.03, spinePitch: 0.06, chestPitch: 0.04, headPitch: 0.1, hipsX: -0.01 } },
    toeOut: 0.09,
    heavy: 1.04,
    fx: null,
    bark: 'mori',
    noChores: true,
  },
  // P6-013 (portrait_human_kujo_staff, the Kujo facility and boat, Chapter 5; matched to the portrait in P6-050): the exterminator's
  // body in a white hazmat suit with yellow tape, the hood up, a clear face shield over a half mask with one filter, grey gloves,
  // black boots. Bare hands. Calm and methodical; the mask muffles his ears
  // and breathes every 3 s (`breath`). Senses: `ARCHETYPES.kujo_staff`.
  kujo_staff: {
    id: 'kujo_staff',
    label: 'Kujo hazmat staff',
    height: 1.7,
    archetype: 'kujo_staff',
    stepSfx: 'sfx_hazmat_step_rubber',
    stepRadius: 3.2,
    holdL: { pose: arm(0.02, 0.12, 0.3) },
    holdR: { pose: arm(0.02, 0.12, 0.3) },
    swing: { L: 0.7, R: 0.7 },
    // Upright and still, the hands loose at the sides, the masked head a little down.
    idle: { post: { pelvisPitch: 0.01, spinePitch: 0.02, chestPitch: 0.01, headPitch: 0.05 }, legL: [0.05, BODY.ankleY, 0], legR: [-0.04, BODY.ankleY, 0] },
    toeOut: 0.12,
    heavy: 1.06,
    // P7-170: the clear face shield is the third draw (a see-through glass mesh, no shadow).
    fx: 'glass',
    barkChapter: 5,
    breath: { sfx: 'sfx_hazmat_breath_filter', every: 3, heard: 5 },
  },
  // P6-013 (portrait_human_dock_worker, the Kujo boat's dock, Chapter 5; matched to the portrait in P6-050): the same body in a
  // yellow slicker open over navy bib waders, the hood up over a white hard hat, grey work gloves, black boots, a rope coil over the
  // left shoulder. Normal guard senses (`ARCHETYPES.dock_worker`).
  dock_worker: {
    id: 'dock_worker',
    label: 'dock worker',
    height: 1.7,
    archetype: 'dock_worker',
    stepSfx: 'sfx_boot_step_rubber',
    stepRadius: 3.4,
    holdL: { pose: arm(0.02, 0.14, 0.3) },
    holdR: { pose: arm(0.02, 0.14, 0.3) },
    swing: { L: 0.9, R: 0.9 },
    // Weight on one hip, shoulders rounded against the rain.
    idle: { post: { hipsX: 0.014, pelvisRoll: -0.02, spinePitch: 0.04, chestPitch: 0.03, headPitch: 0.04, spineRoll: 0.015 } },
    toeOut: 0.15,
    heavy: 1.08,
    fx: null,
    barkChapter: 5,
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

/** P4-014: what a human can be given to carry in his left hand, with its arm hold. */
export type CarryItem = 'basket';
export const CARRY_HOLD: Record<CarryItem, ArmHold> = { basket: { arm: 0.06, ab: 0.16, elbow: 0.2 } };

/** The variant with the carried item in its left hand (that arm barely swings). */
export function withCarry(v: HumanVariant, item: CarryItem): HumanVariant {
  return { ...v, holdL: { item, pose: CARRY_HOLD[item] }, swing: { ...v.swing, L: Math.min(v.swing.L, 0.2) } };
}

/** The body options that change a human's mesh arrays (P2-034 bare hands, P4-014 a carried item). */
export interface HumanShapeOpts {
  bareHands?: boolean;
  carry?: CarryItem;
}

/** P7-313: the variant a human's mesh is built from, and the key its arrays are cached under (`buildHumanArrays`). */
export function humanShapeVariant(id: HumanVariantId, o: HumanShapeOpts = {}): { variant: HumanVariant; key: string } {
  const base = o.bareHands ? bareHanded(humanVariant(id)) : humanVariant(id);
  return { variant: o.carry ? withCarry(base, o.carry) : base, key: `${id}${o.bareHands ? ':bare' : ''}${o.carry ? `:${o.carry}` : ''}` };
}
