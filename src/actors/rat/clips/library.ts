import { applyCrawl, solveGait, type RatPose } from '../gait';
import { resolveRatParams } from '../params';
import { buildRatSkeleton } from '../skeleton';
import { bindPose } from './pose';
import { rigInfo } from './rig';
import type { ClipDef, ClipKey, PoseDef, Rot, TailPose, V3 } from './types';

/**
 * The rat's pose clips (P2-053), written in code on the P2-051 bones. Numbers are radians (euler YXZ, local to the rest
 * bone: + x tips the nose down and swings a leg's far end back) and meters (rig space, +z forward, +y up). Every clip is
 * checked by `clips.test.ts` (finite samples, no bone faster than 0.15 rad per 60 Hz frame, crossfades from every gait
 * state) and `clipProbe.test.ts` (limbs out of the torso, paws above the floor when grounded). Later tasks add balance,
 * slide and launch clips; the gameplay that triggers each clip lands with its move (P2-056 to P2-063).
 */

/** A gait pose as a clip pose (the same adapter as `gaitToBones`, so the converted pose is identical). */
export function poseDefFromGait(p: RatPose): PoseDef {
  const ca = 0.5; // arms add the chest share of the spine bones after the shoulder (0.5 for 5 and 6 bone spines)
  const eb = p.earBack;
  // The adapter keeps the hind foot flat on the floor, or flat on the wall when the body is pitched up steeply.
  const e = Math.min(1, Math.max(0, (Math.abs(p.hipsPitch) - 0.6) / 0.4));
  const onFloor = 1 - e * e * (3 - 2 * e);
  return {
    bones: {
      hips: [p.hipsPitch, p.hipsYaw, p.hipsRoll],
      gaitChest: [p.chestPitch, p.chestYaw, 0],
      // The whole back's bend (P2-055): the `spine` shorthand spreads it evenly, like the gait adapter.
      spine: [p.spineFlex, p.spineYaw, 0],
      head: [p.headPitch, p.headYaw, p.headRoll],
      earL: [-eb * 0.7, 0, eb * 0.5],
      earR: [-eb * 0.7, 0, -eb * 0.5],
      upperArmL: [p.flUp + p.chestPitch * ca, p.chestYaw * ca, p.splay],
      upperArmR: [p.frUp + p.chestPitch * ca, p.chestYaw * ca, -p.splay],
      forearmL: [p.flLow, 0, 0],
      forearmR: [p.frLow, 0, 0],
      thighL: [p.hlUp, 0, p.splay],
      thighR: [p.hrUp, 0, -p.splay],
      shinL: [p.hlLow, 0, 0],
      shinR: [p.hrLow, 0, 0],
      footL: [-(p.hlUp + p.hlLow + p.hipsPitch * onFloor), 0, 0],
      footR: [-(p.hrUp + p.hrLow + p.hipsPitch * onFloor), 0, 0],
    },
    offset: [0, p.bob, 0],
    tail: { lift: p.tailLift, yaw: p.tailYaw },
    whisker: Math.min(1, Math.max(0, p.whisker)),
  };
}

// ---- Shared limb sets ----------------------------------------------------------------------------------------------

type Bones = Record<string, Rot>;
const merge = (...b: Bones[]): Bones => Object.assign({}, ...b);
/** Standing legs (the gait's LEG_REST and splay). */
const STAND: Bones = { upperArm: [0.3, 0, 0.08], forearm: [-0.55, 0, 0], thigh: [0.5, 0, 0.08], shin: [-0.95, 0, 0] };
/** The gait's air pose legs: front reaching forward, hind trailing. */
const AIR: Bones = { upperArm: [-0.9, 0, 0.35], forearm: [0.25, 0, 0], thigh: [1.15, 0, 0.35], shin: [-0.4, 0, 0], foot: [0.3, 0, 0] };
const EARS_BACK = (k: number): Bones => ({ ear: [-0.7 * k, 0, 0.5 * k] });

const key = (t: number, pose: PoseDef, ease?: ClipKey['ease'], rootEase?: ClipKey['rootEase']): ClipKey => ({ t, pose, ...(ease ? { ease } : {}), ...(rootEase ? { rootEase } : {}) });

// ---- Clips ---------------------------------------------------------------------------------------------------------

/** Tucked into a ball for the flip: back curled, chin in, front paws folded to the chest, knees up under the belly. */
const FLIP_TUCK: Bones = merge({ hips: [0.08, 0, 0], spine: [0.85, 0, 0], head: [0.55, 0, 0], upperArm: [-0.1, 0, 0.2], forearm: [-0.6, 0, 0], thigh: [0.35, 0, 0.25], shin: [-1.25, 0, 0], foot: [0.8, 0, 0] }, EARS_BACK(1));

/**
 * The air gait's own feet and arms (P2-057): the flip starts and ends on them, so its short fixed fades from and back to
 * the air pose move no bone more than the clip itself does.
 */
const AIR_GAIT = poseDefFromGait(solveGait('air', 0, 0)).bones ?? {};
const AIR_ENDS: Bones = { foot: AIR_GAIT['footL'] ?? [0, 0, 0], upperArm: AIR_GAIT['upperArmL'] ?? [-0.9, 0, 0.35] };
/** The tucked feet: as far from the air gait's feet as the clip's 0.1 s tuck may turn them (0.15 rad per frame). */
const TUCK_FOOT: Bones = { foot: [((AIR_ENDS['foot'] as Rot)[0] as number) + 0.8, 0, 0] };

/** Double jump: one full forward somersault in 0.35 s about the body centre, tucked into a ball through the top. */
const flip: ClipDef = {
  name: 'flip',
  mode: 'override',
  end: 'once',
  fadeIn: 0.06,
  fadeOut: 0.06,
  fixedFade: true,
  pivot: [0, 0.042, -0.015],
  grounded: false,
  look: 0,
  note: 'double jump somersault, 0.35 s, tucked',
  keys: [
    key(0, { bones: merge(AIR, { hips: [-0.12, 0, 0], head: [-0.1, 0, 0] }, EARS_BACK(0.7), AIR_ENDS), offset: [0, 0.004, 0], tail: { lift: 0.2 }, whisker: 0.4 }),
    key(0.1, { bones: merge(FLIP_TUCK, TUCK_FOOT), root: [1.15, 0, 0], tail: { lift: 0.5 }, whisker: 0.5 }, 'linear', 'in'),
    key(0.24, { bones: merge(FLIP_TUCK, { spine: [1.0, 0, 0], head: [0.65, 0, 0] }, TUCK_FOOT), root: [4.95, 0, 0], tail: { lift: 0.4 }, whisker: 0.5 }, 'linear', 'linear'),
    key(0.35, { bones: merge(AIR, { hips: [-0.05, 0, 0], head: [0.0, 0, 0], forearm: [0.0, 0, 0], thigh: [0.9, 0, 0.3], shin: [-0.6, 0, 0] }, EARS_BACK(0.6), AIR_ENDS), root: [Math.PI * 2, 0, 0], offset: [0, 0.004, 0], tail: { lift: 0.25 }, whisker: 0.4 }, 'linear', 'out'),
  ],
  lab: { state: 'air', feet: (t) => [0, 0.26 + 0.06 * Math.sin((Math.min(t, 0.35) / 0.35) * Math.PI), 0.2 * t], lift: 0.27, zoom: 1.9 },
};

/** The leg angles of a planted pose minus the standing ones (Haru's rig; every rat has the same legs): an additive delta. */
const LEG_BONES = ['upperArm', 'forearm', 'paw', 'thigh', 'shin', 'foot'];
const REF_RIG = rigInfo(buildRatSkeleton(resolveRatParams('haru')));
function plantedDelta(p: PoseDef): PoseDef {
  const planted = bindPose({ ...p, plant: { front: true, hind: true } }, REF_RIG, false);
  const stand = bindPose({ bones: STAND, plant: { front: true, hind: true } }, REF_RIG, false);
  const bones: Record<string, Rot> = { ...(p.bones ?? {}) };
  for (const b of LEG_BONES) {
    const i = REF_RIG.index[`${b}L`] as number;
    bones[b] = [(planted.e[i * 3] as number) - (stand.e[i * 3] as number), 0, (p.bones?.[b]?.[2] ?? 0)];
  }
  return { ...p, bones };
}

/**
 * Normal landing (under 0.6 m, P2-058 TECH.md: down for 0.06 s, back in 0.12 s): additive squash. The paws stay planted,
 * so the short legs allow about 6 mm of hips drop; the back bunches (GAME.md "Spine in moves": flexes 20 degrees or more
 * on landing) with the pelvis tipped nose up against it so the shoulders do not drop, and the head stays level.
 */
const landSquash: ClipDef = {
  name: 'land_squash',
  mode: 'additive',
  end: 'once',
  fadeIn: 0,
  fadeOut: 0,
  grounded: true,
  note: 'additive landing squash 0.18 s: a pose (hips down, back bunched, legs folded, paws planted), never a scale',
  keys: [
    key(0, { bones: {} }),
    key(0.07, plantedDelta({ bones: merge({ hips: [-0.14, 0, 0], spine: [0.38, 0, 0], head: [-0.06, 0, 0] }, EARS_BACK(0.35)), offset: [0, -0.0045, 0], tail: { lift: -0.12 } }), 'linear'),
    key(0.18, { bones: {} }, 'inOut'),
  ],
};

/**
 * Idle sniff (GAME.md "Spine in moves": the back arches when sniffing): additive, paws planted, the back rounds up
 * (flex about 24 degrees) with the pelvis tipped against it, the head lifts and turns a little, then back, 1.1 s.
 */
const SNIFF_UP: PoseDef = plantedDelta({ bones: merge({ hips: [-0.18, 0, 0], spine: [0.42, 0, 0], head: [-0.34, 0, 0] }, EARS_BACK(-0.15)), offset: [0, 0.002, 0] });
const sniff: ClipDef = {
  name: 'sniff',
  mode: 'additive',
  end: 'once',
  fadeIn: 0,
  fadeOut: 0,
  grounded: true,
  note: 'additive idle sniff 1.1 s: back arched, head up, paws planted',
  keys: [
    key(0, { bones: {} }),
    key(0.32, SNIFF_UP, 'inOut'),
    key(0.78, { ...SNIFF_UP, bones: { ...(SNIFF_UP.bones ?? {}), head: [-0.38, 0.14, 0] } }, 'inOut'),
    key(1.1, { bones: {} }, 'inOut'),
  ],
};

/**
 * P7-293: the other sniff, the nose down to the floor: the back rounds a little less, the head dips and turns to the left,
 * two short dips, then back, 1.3 s. The idle life picks the up sniff or this one by its beat's side, and plays either at
 * its own speed and size (`RatAnimator`), so no two sniffs look the same.
 */
const SNIFF_DOWN: PoseDef = plantedDelta({ bones: merge({ hips: [-0.08, 0, 0], spine: [0.2, 0, 0], head: [0.16, -0.12, 0] }, EARS_BACK(-0.1)), offset: [0, 0.001, 0] });
const sniffLow: ClipDef = {
  name: 'sniff_low',
  mode: 'additive',
  end: 'once',
  fadeIn: 0,
  fadeOut: 0,
  grounded: true,
  note: 'additive idle floor sniff 1.3 s: the nose down and to the left, two dips, paws planted',
  keys: [
    key(0, { bones: {} }),
    key(0.34, SNIFF_DOWN, 'inOut'),
    key(0.56, { ...SNIFF_DOWN, bones: { ...(SNIFF_DOWN.bones ?? {}), head: [0.09, -0.16, 0] } }, 'inOut'),
    key(0.82, { ...SNIFF_DOWN, bones: { ...(SNIFF_DOWN.bones ?? {}), head: [0.19, -0.2, 0] } }, 'inOut'),
    key(1.3, { bones: {} }, 'inOut'),
  ],
};

/**
 * Reach stretch (GAME.md "Spine in moves": stretches when reaching): additive, as the forepaws catch a ledge the back
 * extends about 25 degrees and the arms reach on up, then it eases into the hang, 0.26 s.
 */
const reach: ClipDef = {
  name: 'reach',
  mode: 'additive',
  end: 'once',
  fadeIn: 0,
  fadeOut: 0,
  grounded: false,
  note: 'additive reach stretch 0.26 s: back extended, arms reaching up',
  keys: [
    key(0, { bones: {} }),
    key(0.08, { bones: { spine: [-0.46, 0, 0], upperArm: [-0.3, 0, 0], head: [-0.12, 0, 0] } }, 'out'),
    key(0.26, { bones: {} }, 'inOut'),
  ],
};

/**
 * Take off bunch (P2-055, GAME.md "Spine in moves": the back bunches 20 degrees or more for a jump without delaying it):
 * additive, played as the rat leaves the ground, so the push off reads while the jump is already under way.
 */
const bunch: ClipDef = {
  name: 'bunch',
  mode: 'additive',
  end: 'once',
  fadeIn: 0,
  fadeOut: 0,
  grounded: false,
  note: 'additive take off bunch: back flexed 0.4 rad then straight again in 0.2 s',
  keys: [
    key(0, { bones: {} }),
    key(0.05, { bones: { spine: [0.42, 0, 0], hips: [-0.12, 0, 0], head: [-0.12, 0, 0] } }, 'out'),
    key(0.2, { bones: {} }, 'inOut'),
  ],
};

/**
 * Roll (0.6 to 2.5 m while moving): a shoulder roll about the long axis, 0.32 s, legs tucked and chin down, then back on
 * the feet. A rat is too long to somersault on the floor (its nose and rump would sweep under it), so it barrels.
 */
const ROLL_TUCK: Bones = merge({ hips: [-0.6, 0, 0], spine: [1.9, 0, 0], head: [1.0, 0, 0], upperArm: [0.6, 0, -0.08], forearm: [-1.3, 0, 0], paw: [0.6, 0, 0], thigh: [0.0, 0, 0.1], shin: [-1.65, 0, 0], foot: [1.0, 0, 0] }, EARS_BACK(0.8));
const ROLL_HALF: Bones = merge({ hips: [-0.28, 0, 0], spine: [0.95, 0, 0], head: [0.5, 0, 0], upperArm: [0.7, 0, -0.02], forearm: [-1.2, 0, 0], paw: [0.4, 0, 0], thigh: [0.22, 0, 0.06], shin: [-1.4, 0, 0], foot: [0.9, 0, 0] }, EARS_BACK(0.6));
const landRoll: ClipDef = {
  name: 'land_roll',
  mode: 'override',
  end: 'once',
  fadeIn: 0.06,
  fadeOut: 0.08,
  fixedFade: true,
  pivot: [0, 0.036, -0.012],
  grounded: true,
  look: 0,
  note: 'landing roll, 0.32 s barrel roll along the run',
  keys: [
    key(0, { bones: merge({ upperArm: [0, 0, 0.1], thigh: [0, 0, 0.1], hips: [0.03, 0, 0], spine: [0.05, 0, 0], head: [0.1, 0, 0] }, EARS_BACK(0.6)), offset: [0, -0.004, 0], tail: { lift: 0.1 }, plant: { front: true, hind: true } }),
    // Hop up and tuck into a curled ball (back rounded, chin in, all four legs folded under) before the fast spin, so the
    // flank never sweeps through the floor; untuck on the way out.
    key(0.06, { bones: ROLL_HALF, root: [-0.5, 0, 0.12], offset: [0, 0.03, 0], tail: { lift: 0.2 } }, 'linear', 'in'),
    key(0.13, { bones: ROLL_TUCK, root: [-1.0, 0, 1.3], offset: [0, 0.045, 0], tail: { lift: 0.2 } }, 'linear', 'in'),
    key(0.19, { bones: ROLL_TUCK, root: [-1.0, 0, 4.95], offset: [0, 0.045, 0], tail: { lift: 0.2 } }, 'linear', 'linear'),
    key(0.25, { bones: ROLL_HALF, root: [-0.5, 0, 6.15], offset: [0, 0.03, 0], tail: { lift: 0.2 } }, 'linear', 'out'),
    key(0.32, { bones: merge({ upperArm: [0, 0, 0.08], thigh: [0, 0, 0.08], hips: [0.05, 0, 0], spine: [0.1, 0, 0], head: [0.1, 0, 0] }, EARS_BACK(0.4)), root: [0, 0, Math.PI * 2], offset: [0, -0.003, 0], tail: { lift: 0.15 }, plant: { front: true, hind: true } }, 'linear', 'out'),
  ],
  lab: { feet: (t) => [0, 0, 0.8 * Math.min(t, 0.3) + 0.3 * Math.max(0, t - 0.3)] },
};

/** Crouch landing (0.6 to 2.5 m, slow): a deep crouch with the paws planted, held, then up over 0.25 s. */
const CROUCH: PoseDef = { bones: merge({ upperArm: [0.45, 0, 0.18], thigh: [0.75, 0, 0.14], lumbar: [0.02, 0, 0], head: [0.1, 0, 0] }, EARS_BACK(0.6)), offset: [0, -0.012, 0], tail: { lift: -0.1 }, plant: { front: true, hind: true } };
const crouchLand: ClipDef = {
  name: 'crouch_land',
  mode: 'override',
  end: 'once',
  fadeIn: 0.06,
  fadeOut: 0.12,
  fixedFade: true,
  grounded: true,
  note: 'deep crouch landing, 0.15 s down then up',
  keys: [
    key(0, CROUCH),
    key(0.15, { ...CROUCH, offset: [0, -0.011, 0] }, 'linear'),
    key(0.27, { ...CROUCH, bones: merge({ upperArm: [0.22, 0, 0.13], thigh: [0.4, 0, 0.11], head: [0.1, 0, 0] }, EARS_BACK(0.3)), offset: [0, -0.006, 0] }, 'inOut'),
    key(0.4, { bones: merge({ head: [0.08, 0, 0], upperArm: [0, 0, 0.08], thigh: [0, 0, 0.08] }, EARS_BACK(0.1)), tail: { lift: 0.05 }, plant: { front: true, hind: true } }, 'inOut'),
  ],
};

/** Hard landing (2.5 to 6 m): belly slams flat with the legs splayed, a dazed shake, then the rat pushes up (0.7 s stun). */
const SPLAT: Bones = { upperArm: [0, 0, 0.5], thigh: [0, 0, 0.42], spine: [0.1, 0, 0] };
const hardLand: ClipDef = {
  name: 'hard_land',
  mode: 'override',
  end: 'once',
  fadeIn: 0.06,
  fadeOut: 0.12,
  fixedFade: true,
  grounded: true,
  look: 0.3,
  note: 'hard landing splat and get up, 0.7 s',
  keys: [
    key(0, { bones: merge(SPLAT, { upperArm: [0, 0, 0.4], thigh: [0, 0, 0.4], head: [0.05, 0, 0] }, EARS_BACK(0.9)), offset: [0, -0.012, 0], tail: { lift: -0.2 }, plant: { front: true, hind: true, reachFront: 0.006, reachHind: -0.004 } }),
    key(0.1, { bones: merge(SPLAT, { head: [-0.08, 0, 0.15] }, EARS_BACK(1)), offset: [0, -0.015, 0], tail: { lift: -0.3 }, plant: { front: true, hind: true, reachFront: 0.012, reachHind: -0.013 } }, 'linear'),
    key(0.42, { bones: merge(SPLAT, { head: [-0.08, 0.25, -0.2] }, EARS_BACK(0.9)), offset: [0, -0.015, 0], tail: { lift: -0.3 }, plant: { front: true, hind: true, reachFront: 0.012, reachHind: -0.013 } }, 'inOut'),
    key(0.56, { bones: merge({ upperArm: [0, 0, 0.38], thigh: [0, 0, 0.38], spine: [0.05, 0, 0], head: [0.02, 0.1, -0.05] }, EARS_BACK(0.5)), offset: [0, -0.01, 0], tail: { lift: -0.15 }, plant: { front: true, hind: true, reachFront: 0.006, reachHind: -0.004 } }, 'inOut'),
    key(0.7, { bones: merge({ upperArm: [0, 0, 0.08], thigh: [0, 0, 0.08], head: [0.08, 0, 0] }, EARS_BACK(0.2)), tail: { lift: 0 }, plant: { front: true, hind: true } }, 'inOut'),
  ],
};

/**
 * P3-009 slip on steel balls (0.5 s stun): the feet go out from under the rat, legs splayed wide and the belly dropping,
 * the hips twist one way and back and the tail flicks up for balance, the head jerks up; then it gathers its legs back under it.
 */
const SLIP_SPLAY: Bones = merge({ upperArm: [0.12, 0, 0.5], forearm: [-0.25, 0, 0], thigh: [0.38, 0, 0.46], shin: [-0.65, 0, 0], hips: [0, 0.06, 0], spine: [0.06, 0.1, 0], head: [-0.2, -0.12, 0.08] }, EARS_BACK(0.9));
const slip: ClipDef = {
  name: 'slip',
  mode: 'override',
  end: 'once',
  fadeIn: 0.06,
  fadeOut: 0.12,
  fixedFade: true,
  grounded: true,
  look: 0.3,
  note: 'slip on steel balls: legs splay, belly drops, hips twist, tail up, then gathers, 0.5 s',
  keys: [
    key(0, { bones: merge(STAND, { hips: [0, 0.03, 0], head: [-0.08, 0, 0] }, EARS_BACK(0.5)), offset: [0, -0.003, 0], tail: { lift: 0.25 }, plant: { front: true, hind: true, reachFront: 0.004, reachHind: -0.003 } }),
    key(0.11, { bones: SLIP_SPLAY, offset: [0, -0.007, 0], tail: { lift: 0.45 }, plant: { front: true, hind: true, reachFront: 0.012, reachHind: -0.01 } }, 'out'),
    key(0.24, { bones: merge(SLIP_SPLAY, { hips: [0, -0.05, 0], spine: [0.06, -0.08, 0], head: [-0.12, 0.1, -0.06] }), offset: [0, -0.008, 0], tail: { lift: 0.35 }, plant: { front: true, hind: true, reachFront: 0.012, reachHind: -0.01 } }, 'inOut'),
    key(0.38, { bones: merge({ upperArm: [0.22, 0, 0.26], forearm: [-0.45, 0, 0], thigh: [0.45, 0, 0.24], shin: [-0.85, 0, 0], hips: [0, 0.02, 0], head: [-0.04, 0.04, 0] }, EARS_BACK(0.5)), offset: [0, -0.006, 0], tail: { lift: 0.15 }, plant: { front: true, hind: true, reachFront: 0.006, reachHind: -0.004 } }, 'inOut'),
    key(0.5, { bones: merge(STAND, EARS_BACK(0.15)), tail: { lift: 0.05 }, plant: { front: true, hind: true } }, 'inOut'),
  ],
};

/**
 * P4-004 slip on wet tiles (0.5 s stun): the paws skate out on the water. The front legs shoot out ahead and wide, braced
 * against the slide, the hind legs splay out behind, the belly drops toward the tile and the hips sit back and swing as the
 * hind end slides out; the head comes up, the ears go flat and the tail flicks up for balance; then the legs gather back
 * under it. The run slides on under it (the player moves the body, the paws stay planted on the slide).
 */
const WET_SPLAY: Bones = merge({ hips: [-0.12, 0.05, 0], lumbar: [0.06, 0, 0], spine: [0.05, 0.08, 0], head: [-0.24, -0.1, 0.06], upperArm: [-0.5, 0, 0.36], forearm: [-0.1, 0, 0], thigh: [0.85, 0, 0.36], shin: [-0.5, 0, 0] }, EARS_BACK(0.9));
const slipWet: ClipDef = {
  name: 'slip_wet',
  mode: 'override',
  end: 'once',
  fadeIn: 0.06,
  fadeOut: 0.12,
  fixedFade: true,
  grounded: true,
  look: 0.3,
  note: 'slip on wet tiles: front paws skate out ahead, hind legs splay back, belly low, hips swing, tail up, then gathers, 0.56 s',
  keys: [
    key(0, { bones: merge(STAND, { hips: [-0.04, 0.02, 0], head: [-0.08, 0, 0] }, EARS_BACK(0.5)), offset: [0, -0.003, 0], tail: { lift: 0.25 }, plant: { front: true, hind: true, reachFront: 0.006, reachHind: -0.002 } }),
    key(0.12, { bones: WET_SPLAY, offset: [0, -0.011, 0], tail: { lift: 0.5 }, whisker: 0.4, plant: { front: true, hind: true, reachFront: 0.03, reachHind: -0.024 } }, 'linear'),
    key(0.26, { bones: merge(WET_SPLAY, { hips: [-0.1, -0.06, 0], spine: [0.05, -0.09, 0], head: [-0.18, 0.1, -0.05] }), offset: [0, -0.012, 0], tail: { lift: 0.4 }, whisker: 0.4, plant: { front: true, hind: true, reachFront: 0.03, reachHind: -0.024 } }, 'inOut'),
    key(0.41, { bones: merge({ upperArm: [-0.12, 0, 0.26], forearm: [-0.35, 0, 0], thigh: [0.62, 0, 0.24], shin: [-0.78, 0, 0], hips: [-0.06, 0.02, 0], head: [-0.08, 0.03, 0] }, EARS_BACK(0.55)), offset: [0, -0.008, 0], tail: { lift: 0.22 }, plant: { front: true, hind: true, reachFront: 0.014, reachHind: -0.01 } }, 'inOut'),
    key(0.56, { bones: merge(STAND, EARS_BACK(0.15)), tail: { lift: 0.05 }, plant: { front: true, hind: true } }, 'inOut'),
  ],
};

/**
 * P3-006 hit flinch (0.34 s, additive): the rat recoils from a hit, the back hunches, the hips pull back, the head jerks up
 * and aside with the ears flat, the tail flicks up; paws stay planted (`plantedDelta`), then it shakes it off.
 */
const flinch: ClipDef = {
  name: 'flinch',
  mode: 'additive',
  end: 'once',
  fadeIn: 0,
  fadeOut: 0,
  grounded: true,
  note: 'additive hit flinch 0.34 s: back hunched, hips back, head jerks up and aside, ears flat, tail flick, paws planted',
  keys: [
    key(0, { bones: {} }),
    key(0.08, plantedDelta({ bones: merge({ hips: [-0.12, 0, 0], spine: [0.3, 0.08, 0], head: [-0.26, 0.2, 0.1] }, EARS_BACK(0.6)), offset: [0, -0.003, -0.006], tail: { lift: 0.3 } }), 'linear'),
    key(0.18, plantedDelta({ bones: merge({ hips: [-0.08, 0, 0], spine: [0.2, -0.04, 0], head: [-0.14, -0.08, -0.05] }, EARS_BACK(0.5)), offset: [0, -0.002, -0.004], tail: { lift: 0.18 } }), 'inOut'),
    key(0.34, { bones: {} }, 'inOut'),
  ],
};

/**
 * P3-013 dodge roll (0.35 s, the `dodge` verb, GAME.md "Chapter 2 systems"): the landing roll's shoulder roll about the
 * long axis, a little slower, while the dash carries the body 0.6 m along the stick. The body keeps its heading (the rat
 * keeps facing its foe); `dodge_roll` goes over to the rat's right, `dodge_roll_left` to its left.
 */
const rollKeys = (side: 1 | -1): ClipKey[] => [
  key(0, { bones: merge({ upperArm: [0, 0, 0.1], thigh: [0, 0, 0.1], hips: [0.03, 0, 0], spine: [0.08, 0, 0], head: [0.1, 0, 0] }, EARS_BACK(0.7)), offset: [0, -0.004, 0], tail: { lift: 0.1 }, plant: { front: true, hind: true } }),
  key(0.06, { bones: ROLL_HALF, root: [-0.5, 0, 0.12 * side], offset: [0, 0.03, 0], tail: { lift: 0.2 } }, 'linear', 'in'),
  key(0.14, { bones: ROLL_TUCK, root: [-1.0, 0, 1.3 * side], offset: [0, 0.045, 0], tail: { lift: 0.2 } }, 'linear', 'in'),
  key(0.21, { bones: ROLL_TUCK, root: [-1.0, 0, 4.95 * side], offset: [0, 0.045, 0], tail: { lift: 0.2 } }, 'linear', 'linear'),
  key(0.28, { bones: ROLL_HALF, root: [-0.5, 0, 6.15 * side], offset: [0, 0.03, 0], tail: { lift: 0.2 } }, 'linear', 'out'),
  key(0.35, { bones: merge({ upperArm: [0, 0, 0.08], thigh: [0, 0, 0.08], hips: [0.03, 0, 0], spine: [0.05, 0, 0], head: [0.0, 0, 0] }, EARS_BACK(0.4)), root: [0, 0, Math.PI * 2 * side], offset: [0, -0.001, 0], tail: { lift: 0.15 }, plant: { front: true, hind: true } }, 'linear', 'out'),
];
const dodgeRollDef = (name: string, side: 1 | -1): ClipDef => ({
  name,
  mode: 'override',
  end: 'once',
  fadeIn: 0.06,
  fadeOut: 0.08,
  fixedFade: true,
  pivot: [0, 0.036, -0.012],
  grounded: true,
  look: 0,
  note: `dodge roll, 0.35 s barrel roll over to the ${side > 0 ? 'right' : 'left'} while the dash carries the rat 0.6 m`,
  keys: rollKeys(side),
  lab: { feet: (t) => [0.6 * side * -(1 - (1 - Math.min(1, t / 0.35)) ** 2), 0, 0] },
});
const dodgeRoll = dodgeRollDef('dodge_roll', 1);
const dodgeRollLeft = dodgeRollDef('dodge_roll_left', -1);

/**
 * P3-013 bite (the `attack` tap, 0.3 s, additive): the head pulls back with the jaw open, then the shoulders and head
 * snap forward and the jaw shuts on the 0.12 s key (the hit window is 0.05 to 0.14 s), then back.
 * The paws stay planted (`plantedDelta`).
 */
const bite: ClipDef = {
  name: 'bite',
  mode: 'additive',
  end: 'once',
  fadeIn: 0,
  fadeOut: 0,
  grounded: true,
  note: 'additive bite 0.3 s: head back with the jaw open, a snap forward and the jaw shut, paws planted',
  keys: [
    key(0, { bones: {} }),
    key(0.06, plantedDelta({ bones: merge({ chest: [-0.06, 0, 0], head: [-0.2, 0, 0], jaw: [0.34, 0, 0] }, EARS_BACK(0.3)), offset: [0, 0.001, -0.002], whisker: 0.3 }), 'linear'),
    key(0.12, plantedDelta({ bones: merge({ chest: [0.1, 0, 0], head: [0.14, 0, 0], jaw: [0.03, 0, 0] }, EARS_BACK(0.45)), offset: [0, -0.002, 0.007], tail: { lift: 0.12 }, whisker: 0.4 }), 'linear'),
    key(0.18, plantedDelta({ bones: merge({ chest: [0.06, 0, 0], head: [0.08, 0, 0] }, EARS_BACK(0.4)), offset: [0, -0.002, 0.004], tail: { lift: 0.08 } }), 'inOut'),
    key(0.3, { bones: {} }, 'inOut'),
  ],
};

/**
 * P3-013 lunge (0.5 s: the 0.3 s dash bite and the touch down): a short gather, then the body stretches out low over the
 * floor with the forelegs reaching and the hind legs driving back, jaw open, shut on the 0.25 s key, front paws down by
 * 0.36 s and up into the stand.
 */
const LUNGE_REACH: Bones = merge({ upperArm: [-0.3, 0, 0.12], forearm: [-0.62, 0, 0], paw: [0.35, 0, 0], thigh: [0.95, 0, 0.12], shin: [-0.8, 0, 0], foot: [0.45, 0, 0], spine: [-0.16, 0, 0], head: [-0.06, 0, 0] }, EARS_BACK(0.9));
const lunge: ClipDef = {
  name: 'lunge',
  mode: 'override',
  end: 'once',
  fadeIn: 0.09,
  fadeOut: 0.12,
  fixedFade: true,
  grounded: [0.36, 0.5],
  look: 0.2,
  note: 'lunge 0.5 s: gather, stretched dash with the jaw open, snap shut at 0.25 s, front paws down at 0.36 s',
  keys: [
    key(0, { bones: merge({ spine: [0.08, 0, 0], head: [0.05, 0, 0], upperArm: [0, 0, 0.08], thigh: [0, 0, 0.08] }, EARS_BACK(0.5)), offset: [0, -0.003, 0], tail: { lift: 0.15 }, plant: { front: true, hind: true } }),
    key(0.06, { bones: merge({ spine: [0.18, 0, 0], head: [0.08, 0, 0], upperArm: [0, 0, 0.1], thigh: [0, 0, 0.1] }, EARS_BACK(0.8)), offset: [0, -0.008, -0.005], tail: { lift: 0.2 }, plant: { front: true, hind: true } }, 'linear'),
    key(0.18, { bones: merge(LUNGE_REACH, { jaw: [0.36, 0, 0] }), offset: [0, 0.012, 0.008], tail: { lift: 0.35 }, whisker: 0.6 }, 'linear'),
    key(0.25, { bones: merge(LUNGE_REACH, { jaw: [0.04, 0, 0], head: [0.02, 0, 0] }), offset: [0, 0.01, 0.01], tail: { lift: 0.35 }, whisker: 0.5 }, 'linear'),
    key(0.36, { bones: merge({ spine: [0.08, 0, 0], head: [0.06, 0, 0], upperArm: [0, 0, 0.1], thigh: [0, 0, 0.1] }, EARS_BACK(0.6)), offset: [0, -0.006, 0.004], tail: { lift: 0.2 }, plant: { front: true, hind: true } }, 'linear'),
    key(0.5, { bones: merge({ head: [0.06, 0, 0], upperArm: [0, 0, 0.08], thigh: [0, 0, 0.08] }, EARS_BACK(0.2)), tail: { lift: 0.08 }, plant: { front: true, hind: true } }, 'inOut'),
  ],
  lab: { feet: (t) => [0, 0, 0.7 * (1 - (1 - Math.min(1, t / 0.3)) ** 2)] },
};

/**
 * P3-013 stagger (0.4 s, on the shared rig: a rat bitten by Haru, or any rat a bite lands on): it recoils back and twists
 * away with the head thrown up and aside, legs braced wide, the tail up for balance, then a shake and back on its feet.
 */
const stagger: ClipDef = {
  name: 'stagger',
  mode: 'override',
  end: 'once',
  fadeIn: 0.1,
  fadeOut: 0.12,
  fixedFade: true,
  grounded: true,
  look: 0.2,
  note: 'stagger 0.4 s: recoil back and twist away, head up and aside, legs braced, tail up, a shake, then up',
  keys: [
    key(0, { bones: merge({ upperArm: [0, 0, 0.08], thigh: [0, 0, 0.08], head: [0.05, 0, 0] }, EARS_BACK(0.4)), tail: { lift: 0.1 }, plant: { front: true, hind: true } }),
    key(0.1, { bones: merge({ hips: [0, 0.1, 0], spine: [0.22, 0.12, 0.05], head: [-0.28, 0.28, 0.14], upperArm: [0, 0, 0.24], thigh: [0, 0, 0.22] }, EARS_BACK(1)), offset: [0, -0.005, -0.01], tail: { lift: 0.45 }, plant: { front: true, hind: true, reachFront: -0.003, reachHind: -0.002 } }, 'linear'),
    key(0.22, { bones: merge({ hips: [0, -0.04, 0], spine: [0.14, -0.08, 0], head: [-0.1, -0.22, -0.1], upperArm: [0, 0, 0.2], thigh: [0, 0, 0.18] }, EARS_BACK(0.8)), offset: [0, -0.004, -0.007], tail: { lift: 0.3 }, plant: { front: true, hind: true, reachFront: -0.002, reachHind: -0.002 } }, 'inOut'),
    key(0.4, { bones: merge({ upperArm: [0, 0, 0.08], thigh: [0, 0, 0.08], head: [0.05, 0, 0] }, EARS_BACK(0.3)), tail: { lift: 0.1 }, plant: { front: true, hind: true } }, 'inOut'),
  ],
};

/**
 * P3-014 the Dobu-kai bite telegraph (GAME.md "Chapter 2 systems": a 0.35 s rear back and a squeal before the bite): the
 * weight goes back onto the haunches, the forequarters lift with the front paws just off the floor, the head goes up and
 * back with the jaw wide open (the squeal), the ears flat, the tail stiff and low. Held until the snap (the `bite` clip on
 * top as this one fades: the head comes down and forward onto the foe).
 */
const REAR_BACK: PoseDef = {
  bones: merge({ hips: [-0.24, 0, 0], lumbar: [-0.3, 0, 0], chest: [-0.08, 0, 0], head: [-0.22, 0, 0], jaw: [0.42, 0, 0], upperArm: [-0.32, 0, 0.12], forearm: [-0.7, 0, 0], paw: [0.45, 0, 0], thigh: [0.86, 0, 0.12] }, EARS_BACK(1)),
  offset: [0, 0.004, -0.014],
  tail: { lift: -0.05 },
  whisker: 0.9,
  plant: { hind: true, reachHind: 0.006 },
};
const rearBack: ClipDef = {
  name: 'rear_back',
  mode: 'override',
  end: 'hold',
  fadeIn: 0.08,
  fadeOut: 0.12,
  grounded: true,
  look: 0.5,
  note: 'Dobu-kai bite telegraph 0.35 s: rear back on the haunches, front paws up, head back, jaw wide (the squeal), held to the snap',
  keys: [
    key(0, { bones: merge(STAND, { head: [0.05, 0, 0] }, EARS_BACK(0.4)), tail: { lift: 0.05 } }),
    key(0.12, { bones: merge({ hips: [-0.12, 0, 0], lumbar: [-0.15, 0, 0], head: [-0.12, 0, 0], jaw: [0.22, 0, 0], upperArm: [-0.12, 0, 0.1], forearm: [-0.62, 0, 0], paw: [0.25, 0, 0], thigh: [0.66, 0, 0.1] }, EARS_BACK(0.8)), offset: [0, 0.002, -0.007], tail: { lift: 0 }, whisker: 0.6, plant: { hind: true, reachHind: 0.003 } }, 'linear'),
    key(0.3, REAR_BACK, 'out'),
  ],
  lab: { lift: 0.03 },
};

/**
 * P3-014 the Dobu-kai lunge telegraph (GAME.md: a 0.6 s crouch before the lunge): the body sinks low and long, the head
 * down and pushed forward on the foe, the haunches loaded high over the folded hind legs, the ears flat, and the tail
 * lashes side to side twice, then holds out low behind. Held until the dash (the `lunge` clip takes over).
 */
const COIL = (lash: number): PoseDef => ({
  bones: merge({ hips: [0.06, 0, 0], spine: [0.06, 0, 0], head: [0.1, 0, 0], upperArm: [0.1, 0, 0.14], forearm: [-0.7, 0, 0], thigh: [0.7, 0, 0.14], shin: [-1.05, 0, 0] }, EARS_BACK(1)),
  offset: [0, -0.004, -0.004],
  tail: { lift: -0.1, yaw: lash },
  whisker: 0.8,
  plant: { front: true, hind: true, reachFront: 0.006, reachHind: -0.004 },
});
const crouchCoil: ClipDef = {
  name: 'crouch_coil',
  mode: 'override',
  end: 'hold',
  fadeIn: 0.12,
  fadeOut: 0.08,
  grounded: true,
  look: 0.6,
  note: 'Dobu-kai lunge telegraph 0.6 s: sink low and long, head down on the foe, haunches loaded, tail lashing twice, held to the dash',
  keys: [
    key(0, { bones: merge(STAND, { head: [0.05, 0, 0] }, EARS_BACK(0.4)), tail: { lift: 0.05 }, plant: { front: true, hind: true } }),
    key(0.22, COIL(0.3), 'inOut'),
    key(0.34, COIL(-0.3), 'inOut'),
    key(0.46, COIL(0.25), 'inOut'),
    key(0.58, COIL(0), 'inOut'),
  ],
};

/** Rat lab staging: the top of the ledge prop (m above the lab floor). */
export const LAB_LEDGE = 0.3;
/** Rat lab staging: the ledge's front face, m ahead of the clip's feet frame at rat scale 1 (scaled with the rat). */
export const LAB_LEDGE_FACE = 0.034;

// Hanging and pulling up. The feet frame while hanging is LEDGE.hangDrop (0.085 m) under the top, the wall 3.4 cm ahead.
/** Body upright against the wall, front paws hooked over the edge. */
const HANG_BONES: Bones = merge({ hips: [0, 0, 0], spine: [-0.1, 0, 0], head: [0.5, 0, 0], upperArm: [-1.5, 0, 0.12], forearm: [0.35, 0, 0], paw: [0.6, 0, 0], thigh: [-0.2, 0, 0.2], shin: [-0.9, 0, 0], foot: [0.6, 0, 0] }, EARS_BACK(0.3));
/** Wrists on the ledge top (y 8.5 cm over the hang feet, 4 mm for the hand) just past the wall face (3.4 cm ahead). */
const HANG_GRIP: readonly [number, number] = [0.085 + 0.004, 0.034 + 0.007];
const HANG: PoseDef = { bones: HANG_BONES, root: [-1.32, 0, 0], offset: [0, -0.012, 0.012], tail: { lift: -0.2 }, whisker: 0.3, plant: { front: true, frontAt: HANG_GRIP } };

const ledgeHang: ClipDef = {
  name: 'ledge_hang',
  mode: 'override',
  end: 'loop',
  fadeIn: 0.08,
  fadeOut: 0.1,
  pivot: [0, 0.045, -0.012],
  mask: { head: 0 },
  grounded: false,
  note: 'hanging from a ledge by the front paws, hind feet scrabbling at the wall (loop)',
  keys: [
    key(0, HANG),
    key(0.6, { ...HANG, bones: merge(HANG_BONES, { thighL: [-0.45, 0, 0.2], shinL: [-1.1, 0, 0], thighR: [0.0, 0, -0.2], shinR: [-0.75, 0, 0] }), offset: [0, -0.014, 0.012] }),
    key(1.2, HANG),
  ],
  lab: { prop: 'ledge', state: 'climb', feet: () => [0, LAB_LEDGE - 0.085, 0], lift: LAB_LEDGE - 0.02 },
};

/** Pull up: from the hang, chest over the edge, hind feet push, then standing on top (0.34 s, the mantle time). */
const pullUp: ClipDef = {
  name: 'pull_up',
  mode: 'override',
  end: 'once',
  fadeIn: 0.06,
  fadeOut: 0.06,
  pivot: [0, 0.045, -0.012],
  grounded: [0.3, 0.34],
  look: 0,
  note: 'ledge pull up, 0.34 s',
  keys: [
    key(0, HANG),
    // From the hooked grip the arms swing down and back under the shoulders while the driven feet rise and go over
    // (player.runMantle), hands pressing on the top, then the rat stands. P2-084: the body stays back (offset z 0) while
    // it is still below the top, or the chest cuts through the ledge's front edge (prop clearance in rat_clip_seq.js).
    key(0.08, { bones: merge({ spine: [0.1, 0, 0], head: [0.3, 0, 0], upperArm: [0.15, 0, 0.12], forearm: [-1.15, 0, 0], paw: [1.8, 0, 0], thigh: [-0.45, 0, 0.2], shin: [-0.8, 0, 0], foot: [0.8, 0, 0] }, EARS_BACK(0.35)), root: [-1.15, 0, 0], offset: [0, -0.008, 0], tail: { lift: -0.2 } }, 'linear'),
    key(0.17, { bones: merge({ spine: [0.25, 0, 0], head: [0.2, 0, 0], upperArm: [0.45, 0, 0.12], forearm: [-1.0, 0, 0], paw: [1.1, 0, 0], thigh: [-0.5, 0, 0.2], shin: [-0.8, 0, 0], foot: [0.9, 0, 0] }, EARS_BACK(0.4)), root: [-0.62, 0, 0], offset: [0, 0.0, 0.016], tail: { lift: -0.2 } }, 'linear'),
    key(0.26, { bones: merge({ spine: [0.15, 0, 0], head: [0.15, 0, 0], upperArm: [0.4, 0, 0.1], forearm: [-0.75, 0, 0], paw: [0.35, 0, 0], thigh: [0.2, 0, 0.12], shin: [-1.25, 0, 0], foot: [1.0, 0, 0] }, EARS_BACK(0.3)), root: [-0.18, 0, 0], offset: [0, 0.003, 0.006], tail: { lift: -0.1 } }, 'linear'),
    key(0.34, { bones: merge({ upperArm: [0, 0, 0.08], thigh: [0, 0, 0.08], head: [0.1, 0, 0] }, EARS_BACK(0.15)), tail: { lift: 0 }, plant: { front: true, hind: true } }, 'inOut'),
  ],
  lab: {
    prop: 'ledge',
    state: 'climb',
    lift: LAB_LEDGE - 0.02,
    // The mantle path (player.runMantle): up first, then over the edge, landing 5.5 cm past it on top.
    feet: (t) => {
      const u = Math.min(1, t / 0.34);
      const sm = (x: number): number => x * x * (3 - 2 * x);
      const up = sm(Math.min(1, u * 1.6));
      const over = sm(Math.max(0, (u - 0.35) / 0.65));
      return [0, LAB_LEDGE - 0.085 + 0.085 * up, 0.089 * over];
    },
  },
};

/** Wall kick: tucked against the wall, then an explosive push off with the hind legs, back arched, front paws reaching. */
const wallKick: ClipDef = {
  name: 'wall_kick',
  mode: 'override',
  end: 'once',
  fadeIn: 0.06,
  fadeOut: 0.1,
  pivot: [0, 0.045, -0.02],
  grounded: false,
  look: 0.5,
  note: 'wall kick push off, 0.32 s',
  keys: [
    key(0, { bones: merge({ hips: [0, 0, 0], spine: [0.3, 0, 0], head: [0.25, 0, 0], upperArm: [-0.6, 0, 0.25], forearm: [-0.2, 0, 0], thigh: [0.1, 0, 0.25], shin: [-1.4, 0, 0], foot: [0.9, 0, 0] }, EARS_BACK(0.6)), root: [-0.5, 0, 0], tail: { lift: 0.1 } }),
    key(0.1, { bones: merge({ spine: [-0.35, 0, 0], head: [-0.2, 0, 0], upperArm: [-1.4, 0, 0.3], forearm: [0.3, 0, 0], thigh: [0.95, 0, 0.2], shin: [-0.55, 0, 0], foot: [0.4, 0, 0] }, EARS_BACK(1)), root: [-0.75, 0, 0], tail: { lift: 0.4 }, whisker: 0.6 }, 'linear'),
    key(0.32, { bones: merge(AIR, { hips: [-0.12, 0, 0], head: [-0.1, 0, 0] }, EARS_BACK(0.7)), offset: [0, 0.004, 0], tail: { lift: 0.2 }, whisker: 0.4 }, 'inOut'),
  ],
  lab: { prop: 'wall', state: 'air', feet: (t) => [0, 0.2 + 0.9 * t - 1.6 * t * t, 0.5 * t], lift: 0.24 },
};

/**
 * Cord swing: the rat hugs the cord the way rats hold a rope, front paws gripping it in front of the face and hind feet
 * on it lower down, body hanging just behind it; pumping is a 1.2 s loop (the hind legs kick out and in, the back bends).
 * P2-084: the head is turned 20 degrees to one side of the cord and tipped back a little more at the forward peak (the
 * back curls less there), and the forearms straighten at the back peak so the chest stays off the cord: the snout keeps
 * 5 mm or more off the cord in every frame (`propClearance`, clipProbe.test.ts and rat_clip_seq.js).
 */
const SWING_BONES: Bones = merge({ spine: [0.25, 0, 0], head: [-0.3, 0.35, 0], upperArm: [-0.55, 0, -0.1], forearm: [-0.45, 0, 0], paw: [0.6, 0, 0], thigh: [0.05, 0, 0.0], shin: [-0.85, 0, 0], foot: [0.5, 0, 0] }, EARS_BACK(0.4));
const swing: ClipDef = {
  name: 'swing',
  mode: 'override',
  end: 'loop',
  fadeIn: 0.1,
  fadeOut: 0.12,
  pivot: [0, 0.045, -0.012],
  grounded: false,
  note: 'hanging on a cord, hugging it, pumping (loop); the head looks up the cord, the look at turns it',
  keys: [
    key(0, { bones: SWING_BONES, root: [-1.7, 0, 0], tail: { lift: -0.3 } }),
    key(0.3, { bones: merge(SWING_BONES, { spine: [0.35, 0, 0], head: [-0.4, 0.35, 0], thigh: [-0.35, 0, 0.0], shin: [-1.1, 0, 0] }), root: [-1.6, 0, 0], tail: { lift: -0.1 } }),
    key(0.6, { bones: SWING_BONES, root: [-1.7, 0, 0], tail: { lift: -0.3 } }),
    key(0.9, { bones: merge(SWING_BONES, { spine: [0.15, 0, 0], forearm: [0, 0, 0], thigh: [0.75, 0, 0.0], shin: [-0.5, 0, 0] }), root: [-1.82, 0, 0], tail: { lift: -0.5 } }),
    key(1.2, { bones: SWING_BONES, root: [-1.7, 0, 0], tail: { lift: -0.3 } }),
  ],
  // The cord swings in the lab: forward peak at 0.3 s (knees up), back peak at 0.9 s (legs out behind), 30 degrees.
  lab: { prop: 'cord', state: 'climb', feet: () => [0, 0.2, 0], lift: 0.3, zoom: 1.6, pendulum: { pivot: [0.42, 0.03], amp: 0.52, period: 1.2 } },
};

/**
 * Rear up's head mask: the clip only levels the nose (the body is pitched up), the rest of the head is the gait's idle
 * sniffing and the look at. The head keys are divided by it so the blend lands on the levelled pitch.
 */
const REAR_HEAD = 0.5;

/**
 * Rear up (P2-056, GAME.md "Rat anatomy"): on the hind legs, the back nearly upright with the chest a little forward and
 * the forepaws held at the chest, so the eyes rise from 0.055 m to about 0.165 m (0.15 m or more within 0.35 s); held. The
 * rump sits just off the floor between the heels. The nose twitch is the animator's (`NOSE_TWITCH`), over the head. The head
 * key levels the snout to about 5 to 10 degrees up (P2-069: 1.0 left it about 20 degrees up, read as staring at the sky).
 */
const REAR_TOP: PoseDef = {
  bones: merge({ head: [1.25 / REAR_HEAD, 0, 0], hips: [-0.65, 0, 0], lumbar: [-1.1, 0, 0], chest: [0.15, 0, 0], upperArm: [-0.2, 0, 0.12], forearm: [-1.1, 0, 0], paw: [0.6, 0, 0], thigh: [1.4, 0, 0.12], shin: [-0.9, 0, 0] }, EARS_BACK(-0.1)),
  offset: [0, 0.007, -0.022],
  // The tail leaves the rump backward and lies on the floor behind the heels (a lower lift tucks it under the body).
  tail: { lift: 0.55 },
  plant: { hind: true, reachHind: 0.01 },
};
const rearUp: ClipDef = {
  name: 'rear_up',
  mode: 'override',
  end: 'hold',
  fadeIn: 0.08,
  fadeOut: 0.12,
  mask: { head: REAR_HEAD },
  grounded: true,
  note: 'rear up on the hind legs (held), eyes at about 0.165 m by 0.28 s; the head is mostly the gait and the look at, the clip levels the nose',
  keys: [
    key(0, { bones: merge(STAND, { head: [0.08, 0, 0] }), tail: { lift: 0 } }),
    key(0.14, { bones: merge({ head: [0.55 / REAR_HEAD, 0, 0], hips: [-0.4, 0, 0], lumbar: [-0.5, 0, 0], chest: [0.15, 0, 0], upperArm: [0.0, 0, 0.1], forearm: [-0.8, 0, 0], paw: [0.3, 0, 0], thigh: [0.95, 0, 0.1] }, EARS_BACK(0)), offset: [0, 0.006, -0.012], tail: { lift: 0.25 }, plant: { hind: true, reachHind: 0.005 } }, 'inOut'),
    key(0.28, REAR_TOP, 'inOut'),
  ],
  lab: { lift: 0.09 },
};

/**
 * Sit up (P2-181, cutscenes: Tetsu pours the sake): half reared on the haunches, the back leaning forward over the knees and
 * both forepaws held out in front, low (about two thirds of the way down from a rear up), as a rat sits to hold something
 * it works on. Held. The head is the gait's and the look at's (a cast rat looks at what it holds).
 */
const SIT_UP: PoseDef = {
  bones: merge({ head: [0.3 / REAR_HEAD, 0, 0], hips: [-0.42, 0, 0], lumbar: [-0.55, 0, 0], chest: [0.3, 0, 0], upperArm: [-0.55, 0, 0.1], forearm: [-0.45, 0, 0], paw: [0.35, 0, 0], thigh: [1.15, 0, 0.12], shin: [-0.9, 0, 0] }, EARS_BACK(0.2)),
  offset: [0, 0.004, -0.014],
  tail: { lift: 0.45 },
  plant: { hind: true, reachHind: 0.008 },
};
const sitUp: ClipDef = {
  name: 'sit_up',
  mode: 'override',
  end: 'hold',
  fadeIn: 0.1,
  fadeOut: 0.15,
  mask: { head: REAR_HEAD },
  grounded: true,
  note: 'sit up on the haunches, forepaws held out low in front (cutscenes: holding and pouring), held',
  keys: [key(0, { bones: merge(STAND, { head: [0.08, 0, 0] }), tail: { lift: 0 } }), key(0.3, SIT_UP, 'inOut')],
  lab: { lift: 0.06 },
};

/**
 * P7-216: a formal bow (cutscenes: Ginko receiving the haori in CH5_end): from standing, the chest sinks over folded
 * forelegs, the whole body tips forward (P7-221: rump up, nose toward the floor), ears back, held until stopped
 * (`pose: 'bow'`, then any other pose rises out of it). The paws stay planted.
 */
const BOW: PoseDef = {
  bones: merge(STAND, { hips: [0.0, 0, 0], chest: [0.1, 0, 0], head: [0.0, 0, 0], upperArm: [0.5, 0, 0.12], forearm: [-0.95, 0, 0], thigh: [0.56, 0, 0.08], shin: [-1.0, 0, 0] }, EARS_BACK(0.4)),
  // P7-221: the whole body pitches forward (the rump up, the back sloping down to the shoulders) instead of only the head
  // dropping: it reads as a bow from the side. The head stays on the body's line so the long Ginko nose keeps ~1 mm off the floor.
  root: [0.18, 0, 0],
  offset: [0, 0, -0.002],
  tail: { lift: -0.08 },
  whisker: 0.2,
  plant: { front: true, hind: true },
};
const bow: ClipDef = {
  name: 'bow',
  mode: 'override',
  end: 'hold',
  fadeIn: 0.12,
  fadeOut: 0.2,
  fixedFade: true,
  grounded: true,
  look: 0,
  note: 'a formal bow, held: chest down over folded forelegs, head bowed deep, ears back (cutscenes)',
  keys: [key(0, { bones: merge(STAND, { head: [0.08, 0, 0] }), tail: { lift: 0 }, plant: { front: true, hind: true } }), key(0.8, BOW, 'inOut')],
};

/**
 * A low, long crawl loop on the floor plane of the body (P2-071 `applyCrawl` over one sneak cycle): eight keys, the paws
 * planted and shuffling `reach` m in step with the sneak gait's leg phases. `wiggle` (rad) bends the back from side to
 * side with the steps (a rat working through a gap curls round its planted feet); `extra` adds bones on top.
 */
function crawlKeys(o: { reach: number; wiggle: number; extra?: Bones; tail?: TailPose; lift?: number }): ClipKey[] {
  return Array.from({ length: 9 }, (_, i) => {
    const ph = (i / 8) * Math.PI * 2;
    const p = poseDefFromGait(applyCrawl(solveGait('sneak', ph, 0), 1));
    const step = (off: number): number => -o.reach * Math.cos(ph + off);
    // 1.5 mm up from P2-071's pose: the belly rests on the floor instead of sinking into it.
    p.offset = [0, (p.offset?.[1] ?? 0) + 0.0015 + (o.lift ?? 0), 0];
    // The back curls toward the side whose hind foot is planted (an S that travels with the steps), the head stays on line.
    const curl = o.wiggle * Math.sin(ph);
    const bones = merge(p.bones ?? {}, { lumbar: [0, curl, 0], chest: [0, -curl * 0.6, 0] }, o.extra ?? {});
    return key(i / 8, { ...p, bones, ...(o.tail ? { tail: { ...p.tail, ...o.tail } } : {}), plant: { front: true, hind: true, reachFront: [step(Math.PI / 2), step((3 * Math.PI) / 2)], reachHind: [step(0) - o.reach, step(Math.PI) - o.reach] } }, 'linear');
  });
}

/** Ears folded flat back along the skull in a squeeze (they are the highest point of a crawling rat otherwise). */
const EARS_FLAT: Bones = { earL: [-1.05, 0, 0.75], earR: [-1.05, 0, -0.75] };

/**
 * The squeeze crawl and hide tuck (P2-071, P2-056) as a driven loop: low and long, belly on the floor, ears flat, the back
 * curling from side to side round the planted feet as it works through.
 */
const crawl: ClipDef = {
  name: 'crawl',
  mode: 'override',
  end: 'loop',
  fadeIn: 0.15,
  fadeOut: 0.15,
  grounded: true,
  note: 'squeeze crawl and hide tuck (driven by the crawl amount and the gait phase), back curling round the steps',
  keys: crawlKeys({ reach: 0.007, wiggle: 0.18, extra: EARS_FLAT }),
};

/**
 * Climbing (P2-056, GAME.md "Spine in moves": follows the surface on walls, pipes and poles). Built like the crawl on the
 * body's floor plane, which the animator turns onto the climbed surface (`CLIMB_POSE`): the belly flat on a wall, the back
 * straight along it, longer steps up it, the tail hanging down the wall (a free tail, not one lying on the floor).
 */
const climbWall: ClipDef = {
  name: 'climb_wall',
  mode: 'override',
  end: 'loop',
  fadeIn: 0.15,
  fadeOut: 0.15,
  grounded: false,
  note: 'wall climb on the body floor plane (the animator turns it onto the wall): belly to the surface, back straight, paws stepping',
  keys: crawlKeys({ reach: 0.012, wiggle: 0.04, extra: { earL: [-0.6, 0, 0.45], earR: [-0.6, 0, -0.45] }, tail: { lift: 0.2 } }),
};

/**
 * Pole climb: the body hugs a pole, pipe or cable (radius 8 to 50 mm): arms and legs wrap round it (folded in under the
 * body, the paws meeting the far side), the back curves a little round it (a slow helix: the hips roll one way, the
 * shoulders the other) and the tail spirals round the pole. The animator puts the belly on the pole's near line.
 */
const POLE_WRAP: Bones = {
  upperArmL: [0.15, 0, -0.5], upperArmR: [0.15, 0, 0.5], forearmL: [-0.15, 0, -0.35], forearmR: [-0.15, 0, 0.35], pawL: [0.35, 0, -0.4], pawR: [0.35, 0, 0.4],
  thighL: [0.55, 0, -0.3], thighR: [0.55, 0, 0.3], shinL: [-0.75, 0, -0.2], shinR: [-0.75, 0, 0.2], footL: [0.35, 0, -0.3], footR: [0.35, 0, 0.3],
  hips: [0, 0, 0], chest: [0, 0, 0],
  earL: [-0.6, 0, 0.45], earR: [-0.6, 0, -0.45],
};
const climbPole: ClipDef = {
  name: 'climb_pole',
  mode: 'override',
  end: 'loop',
  fadeIn: 0.15,
  fadeOut: 0.15,
  grounded: false,
  note: 'pole climb: limbs wrapped round the pole, the back in a gentle helix, the tail spiralling round it',
  keys: Array.from({ length: 9 }, (_, i) => {
    const ph = (i / 8) * Math.PI * 2;
    const p = poseDefFromGait(solveGait('sneak', ph, 0));
    // Hand over hand: each girdle reaches up the pole and pulls in turn.
    const reachF = 0.18 * Math.sin(ph);
    const reachH = 0.18 * Math.sin(ph + Math.PI);
    const bones = merge(p.bones ?? {}, POLE_WRAP, {
      upperArmL: [0.15 - reachF, 0, -0.5], upperArmR: [0.15 + reachF, 0, 0.5],
      thighL: [0.55 - reachH, 0, -0.3], thighR: [0.55 + reachH, 0, 0.3],
      lumbar: [0.05, 0.03 * Math.sin(ph), 0], gaitChest: [0, 0, 0], head: [0.1, 0, 0],
    });
    return key(i / 8, { bones, offset: [0, 0.006, 0], tail: { lift: 0.15, yaw: 0, curlYaw: 0.22 }, whisker: 0.25 }, 'linear');
  }),
};

/** Limb bones of a pose (arms, legs, ears), without the trunk, head or tail. */
function limbsOnly(b: Readonly<Record<string, Rot>> | undefined): Bones {
  const out: Bones = {};
  for (const [k, v] of Object.entries(b ?? {})) if (/^(shoulder|upperArm|forearm|paw|thigh|shin|foot|toes|ear)/.test(k)) out[k] = v;
  return out;
}
const CLIMB_KEY0 = (climbWall.keys[0] as ClipKey).pose;
/**
 * Over an edge (P2-081, the wall to top transition): the hand posed pull up's limbs (its keys from the hands pressing
 * on the top to the hind legs' push, at half speed) on the climb pose's trunk. Driven by the player and the lab with the
 * progress over the edge while the surface follow arches the back over it; it ends on the climb pose, planted.
 */
const crest: ClipDef = {
  name: 'crest',
  mode: 'override',
  end: 'once',
  fadeIn: 0.12,
  fadeOut: 0.12,
  grounded: false,
  note: "over an edge: the pull up's arms and push off legs on the climb pose; the surface follow bends the back over the edge",
  keys: [
    ...pullUp.keys.slice(1, 4).map((k) => key((k.t - 0.08) * 2, { bones: merge(CLIMB_KEY0.bones ?? {}, limbsOnly(k.pose.bones)), ...(CLIMB_KEY0.offset ? { offset: CLIMB_KEY0.offset } : {}), tail: { lift: 0.2 }, whisker: 0.3 }, k.ease)),
    key(0.66, { ...CLIMB_KEY0, tail: { lift: 0.2 } }, 'inOut'),
  ],
};

/**
 * Skid (P2-103): the Weighty skid-turn slides on along the old line while the body swings round. Instead of galloping
 * on the spot the rat brakes on braced legs: front paws planted out ahead, hind feet tucked forward under the haunches,
 * the body sat back (pelvis nose up), the head up and looking where it is going, the tail out behind for balance. Driven
 * by the player's skid amount (held while the skid lasts); the feet slide with the body.
 */
const SKID: PoseDef = {
  bones: merge({ hips: [-0.16, 0, 0], lumbar: [0.06, 0, 0], chest: [-0.04, 0, 0], head: [-0.1, 0, 0], upperArm: [0, 0, 0.16], thigh: [0, 0, 0.14] }, EARS_BACK(0.55)),
  offset: [0, -0.003, 0],
  tail: { lift: 0.3 },
  whisker: 0.45,
  plant: { front: true, hind: true, reachFront: 0.016, reachHind: 0.01 },
};
const skid: ClipDef = {
  name: 'skid',
  mode: 'override',
  end: 'hold',
  fadeIn: 0.08,
  fadeOut: 0.14,
  grounded: true,
  note: 'skid-turn brake: braced front legs, hind feet under, sat back, head up (driven by the skid amount)',
  keys: [key(0, SKID), key(0.3, SKID)],
};

/**
 * Slide (P2-064): riding down a gutter or a rail. Crouched low like a skid held on, the front legs braced out ahead with
 * the paws flat on the slide, the hind feet tucked in under the haunches, the legs drawn in close to the body (on a rail
 * the paws sit on its top), the head up and looking down the slide (the player tips the whole body onto the slope, so the
 * head comes up against it), ears flat back, whiskers swept, the tail trailing low behind along the slide. Driven by the
 * player's slide weight (held while it rides); the feet ride with the body (no foot IK under it).
 */
const SLIDE_POSE: PoseDef = {
  bones: merge({ hips: [-0.1, 0, 0], lumbar: [0.12, 0, 0], chest: [-0.02, 0, 0], head: [-0.3, 0, 0], upperArm: [0, 0, 0.02], thigh: [0, 0, 0.03] }, EARS_BACK(0.85)),
  offset: [0, -0.007, 0],
  // The body lies on the slope, so a level held tail would point up the slide: it trails low along the slide behind.
  tail: { lift: -0.3 },
  whisker: 0.15,
  plant: { front: true, hind: true, reachFront: 0.024, reachHind: 0.012 },
};
const slide: ClipDef = {
  name: 'slide',
  mode: 'override',
  end: 'hold',
  fadeIn: 0.1,
  fadeOut: 0.16,
  grounded: true,
  look: 0.3,
  note: 'riding a gutter or rail: crouched low, front legs braced ahead, hind feet under, head up, ears back, tail out (driven by the slide weight)',
  keys: [key(0, SLIDE_POSE), key(0.3, SLIDE_POSE)],
};

/**
 * Slide on a rail (P2-064): the slide pose with the legs closed in under the body (rolled toward the midline), so the paws
 * and the hind feet grip the bar's top from either side instead of standing out over the air beside it.
 */
const SLIDE_RAIL_POSE: PoseDef = { ...SLIDE_POSE, bones: merge(SLIDE_POSE.bones ?? {}, { upperArm: [0, 0, -0.16], thigh: [0, 0, -0.14] }) };
const slideRail: ClipDef = {
  ...slide,
  name: 'slide_rail',
  note: 'riding a rail: the slide pose with the legs closed in on the bar (driven by the slide weight)',
  keys: [key(0, SLIDE_RAIL_POSE), key(0.3, SLIDE_RAIL_POSE)],
};

/**
 * Swim (P4-012, GAME.md "Chapter 3 systems": Swimming): one paddle stroke, looped at the owner's stroke time (the player
 * runs it faster sprinting, slower treading water). The body lies level in the water, the back at the waterline (the
 * player floats the feet 5 cm under the surface), the head held up so the nose and eyes stay out, ears back, whiskers
 * fanned. The hind legs do the work: alternate kicks back and out, the knees drawn up under the belly on the recovery. The
 * front paws paddle short strokes under the chin. The tail trails straight out behind on the surface, stiffer than on
 * land (a rudder: the animator's tail balance swings it out of a turn). Sines on 8 linear segments, every bone under the
 * clips' 0.15 rad a frame.
 */
export const SWIM_STROKE = 0.42;
/** P4-032: the swim clip's root lift (m): the back and the head over the waterline. */
export const SWIM_LIFT = 0.014;
function swimKeys(): ClipKey[] {
  return Array.from({ length: 9 }, (_, i) => {
    const ph = (i / 8) * Math.PI * 2;
    const sl = Math.sin(ph);
    const cl = Math.cos(ph);
    // Hind kick: the thigh swings back (+) as the shin opens; the right leg half a stroke later.
    const thigh = (a: number): Rot => [0.85 + 0.38 * Math.sin(ph + a), 0, 0.22];
    const shin = (a: number): Rot => [-0.8 + 0.35 * Math.sin(ph + a - 0.9), 0, 0];
    const foot = (a: number): Rot => [0.5 + 0.28 * Math.sin(ph + a - 0.4), 0, 0];
    // Front paddle: short strokes under the chin, a quarter stroke after the hind leg of the same side.
    const arm = (a: number): Rot => [-0.3 + 0.32 * Math.sin(ph + a + 1.2), 0, 0.2];
    const fore = (a: number): Rot => [-0.6 + 0.25 * Math.cos(ph + a + 1.2), 0, 0];
    return key(
      (i / 8) * SWIM_STROKE,
      {
        bones: merge(
          {
            hips: [0.04, 0, 0.05 * sl],
            lumbar: [-0.08, 0.05 * cl, 0],
            chest: [-0.06, -0.03 * cl, 0],
            head: [-0.32, 0, -0.03 * sl],
            thighL: thigh(0),
            thighR: thigh(Math.PI),
            shinL: shin(0),
            shinR: shin(Math.PI),
            footL: foot(0),
            footR: foot(Math.PI),
            upperArmL: arm(0),
            upperArmR: arm(Math.PI),
            forearmL: fore(0),
            forearmR: fore(Math.PI),
            paw: [0.55, 0, 0],
          },
          EARS_BACK(0.55),
        ),
        // P4-032: the body rides 1.8 cm higher than the feet's float (a rat swims with its back out): in the den's dark flood
        // water (M28) only the whiskers showed over the near opaque sheet.
        offset: [0, SWIM_LIFT + 0.0012 * Math.cos(2 * ph), 0],
        tail: { lift: 0.3, stiffness: 4 },
        whisker: 0.65,
      },
      'linear',
    );
  });
}
const swim: ClipDef = {
  name: 'swim',
  mode: 'override',
  end: 'loop',
  fadeIn: 0.2,
  fadeOut: 0.2,
  grounded: false,
  look: 0.5,
  note: 'swimming: level in the water, head up, hind legs kicking alternately, front paws paddling under the chin, the tail a straight rudder (loop at the stroke time)',
  keys: swimKeys(),
  lab: { state: 'idle', feet: () => [0, 0.05, 0], lift: 0.05, zoom: 1.4 },
};

/**
 * Launch (P2-064): thrown off a spring launcher. From the crouch the pad pressed it into, the body unfolds straight up the
 * throw in 0.15 s: nose up, back stretched, front paws reaching up past the head, hind legs kicked out long below, ears
 * flat, the tail held straight out behind the rump (stiffer, so the sudden throw does not fling it to one side); then it
 * eases into the air pose for the rest of the flight.
 */
const launch: ClipDef = {
  name: 'launch',
  mode: 'override',
  end: 'once',
  fadeIn: 0.06,
  fadeOut: 0.12,
  // It starts from the standing gait on the pad and ends on the air pose: a distance aware fade out measured against the
  // standing pose at the start was longer than the clip and dropped it at once.
  fixedFade: true,
  pivot: [0, 0.045, -0.015],
  grounded: false,
  look: 0.3,
  note: 'thrown off a spring launcher: crouch, then a full stretch up the throw (paws up, hind legs long below), then the air pose, 0.5 s',
  keys: [
    key(0, { bones: merge({ hips: [0.05, 0, 0], spine: [0.3, 0, 0], head: [0.15, 0, 0], upperArm: [0.3, 0, 0.18], forearm: [-0.75, 0, 0], thigh: [0.6, 0, 0.18], shin: [-1.25, 0, 0], foot: [0.7, 0, 0] }, EARS_BACK(0.7)), offset: [0, -0.006, 0], tail: { lift: 0.1, stiffness: 2 } }),
    key(0.15, { bones: merge({ hips: [0.1, 0, 0], spine: [-0.3, 0, 0], head: [-0.35, 0, 0], upperArm: [-0.95, 0, 0.12], forearm: [0.25, 0, 0], thigh: [1.15, 0, 0.1], shin: [-0.25, 0, 0], foot: [0.75, 0, 0] }, EARS_BACK(1)), root: [-0.5, 0, 0], tail: { lift: -0.05, stiffness: 3 }, whisker: 0.7 }, 'linear'),
    key(0.5, { bones: merge(AIR, { hips: [-0.08, 0, 0], head: [-0.05, 0, 0] }, EARS_BACK(0.6)), offset: [0, 0.003, 0], tail: { lift: 0.1, stiffness: 1.5 }, whisker: 0.4 }, 'inOut'),
  ],
  lab: { state: 'air', feet: (t) => [0, 0.05 + 4.9 * t - 5.4 * t * t, 0.9 * t], lift: 0.4, zoom: 1.7 },
};

/**
 * Push off (P2-103): played as a skid-turn or pivot ends with the stick held. Additive and short: the haunches rise and
 * drive forward under an arched back, the head comes up, so the start out of the turn reads as a push from planted hind
 * feet instead of a flat slide away (the foot IK keeps the paws where they are).
 */
const pushOff: ClipDef = {
  name: 'push_off',
  mode: 'additive',
  end: 'once',
  fadeIn: 0,
  fadeOut: 0,
  grounded: true,
  note: 'additive push off out of a skid-turn or pivot: haunches up and forward, back arched, head up, 0.24 s',
  keys: [
    key(0, { bones: {} }),
    key(0.08, { bones: { hips: [-0.08, 0, 0], lumbar: [0.16, 0, 0], chest: [0.04, 0, 0], head: [-0.16, 0, 0] }, offset: [0, 0.005, 0.003], tail: { lift: 0.15 } }, 'out'),
    key(0.24, { bones: {} }, 'inOut'),
  ],
};

/**
 * Balance (P2-061): on a wire, rope, chopstick or pipe. Additive over the walk or trot on the line: the body sits a
 * little lower with the back slightly hunched, the head level and the nose on the line ahead, ears half back, whiskers
 * forward. The foot IK closes the paws in onto the line (`RatLocomotion.narrow`); the tail is held out behind on its own
 * line and swings against the lean in the procedural tail layer (`TAIL_BALANCE_LINE`, `TAIL_BALANCE.lean`). Driven by
 * the balance weight, one clip second per gait cycle; a slow sway of the hips over the cycle. A held, driven additive
 * (like `crawl`, never played): it does not start and end at no change (clips.test.ts `DRIVEN`).
 */
const BALANCE_POSE = (roll: number): PoseDef => ({
  bones: merge({ hips: [0, 0, roll], lumbar: [0.07, 0, 0], chest: [-0.03, 0, 0], head: [0.05, 0, 0] }, EARS_BACK(0.25)),
  offset: [0, -0.005, 0],
  tail: { lift: 0.1 },
  whisker: 0.25,
});
const balance: ClipDef = {
  name: 'balance',
  mode: 'additive',
  end: 'loop',
  fadeIn: 0,
  fadeOut: 0,
  // On a line, not the floor: the paws are the foot IK's, closed in onto the line (the crouch sinks them in a still).
  grounded: false,
  note: 'additive balance on a line: crouched, back a little hunched, head level on the line, ears half back (driven by the balance weight)',
  keys: [key(0, BALANCE_POSE(0.02)), key(0.5, BALANCE_POSE(-0.02)), key(1, BALANCE_POSE(0.02))],
};

/**
 * Cower (P2-030): Kobu frozen while Haru sneaks, a small rat making himself smaller. Additive over the stand: the back
 * hunched up into a ball, the chin tucked, the front paws drawn in under the chest, the haunches folded, ears flat back,
 * the tail pulled in low; a small fast tremble of the shoulders. It must read as scared and alert, never as a rat lying
 * flat (the sneak crouch read like a fallen rat in a lamp pool, P2-029 verifier). A held, driven additive like `balance`
 * (clips.test.ts `DRIVEN`), driven by `RatMotion.cower` on the free clock.
 */
const COWER_POSE = (roll: number): PoseDef => ({
  bones: merge({ hips: [-0.14, 0, 0], lumbar: [0.2, 0, 0], chest: [-0.06, 0, roll], head: [0.1, 0, -roll], upperArm: [0.12, 0, 0.04], forearm: [-0.12, 0, 0], thigh: [0.16, 0, 0.04], shin: [-0.18, 0, 0] }, EARS_BACK(1)),
  offset: [0, -0.001, -0.003],
  tail: { lift: -0.2 },
  whisker: 0,
  plant: { front: true, hind: true },
});
const cower: ClipDef = {
  name: 'cower',
  mode: 'additive',
  end: 'loop',
  fadeIn: 0,
  fadeOut: 0,
  grounded: true,
  note: 'additive cower (Kobu frozen): back hunched into a ball, chin tucked, paws in, ears flat, a small shoulder tremble (driven)',
  keys: [key(0, COWER_POSE(0.025)), key(0.12, COWER_POSE(-0.025), 'inOut'), key(0.24, COWER_POSE(0.025), 'inOut')],
};

/**
 * P5-011 slump (a Dobu-kai rat taken down by Haru's bite at the nape, or asleep on the floor): the knees go, it sags and rolls
 * over onto its side (`side` +1 its right, -1 its left: away from Haru), the legs loose and bent, the head down on the floor,
 * the ears back, the tail limp. Held until it wakes (the rival stops it). The stir tell (`slump_stir`) loops over the same
 * lying pose: the head lifts off the floor and shakes a little, the ears twitch, the paws paddle once.
 */
const SLUMP_PIVOT: V3 = [0, 0.034, -0.01];
const SLUMP_ROLL = 1.25;
/** The lie as first authored (P5-011): the legs loose, the head down. Its folded down side hind leg is added by `SLUMP_LIE`. */
const LIE_BASE = (side: 1 | -1, lift = 0, yaw = 0, paddle = 0): PoseDef => ({
  bones: merge(
    {
      spine: [0.16, 0.05 * side, 0],
      head: [0.2 - lift, (0.12 + yaw) * side, -0.28 * side + lift * 0.8 * side],
      upperArm: [-0.15 + paddle, 0, 0.12],
      forearm: [-0.7 - paddle, 0, 0],
      paw: [0.4, 0, 0],
      thigh: [0.55 - paddle * 0.5, 0, 0.12],
      shin: [-1.0, 0, 0],
      foot: [0.5, 0, 0],
    },
    EARS_BACK(0.9 - lift * 1.5),
  ),
  root: [0, 0, SLUMP_ROLL * side],
  offset: [0, 0.002 + lift * 0.004, 0],
  tail: { lift: 0.1, yaw: 0.3 * side },
  whisker: lift * 1.5,
});
/**
 * P5-094: the down side hind leg folded up along the body (the loose leg went 18 to 22 mm under the floor and the flank 8 to
 * 10 mm), the whole lie lifted `SLUMP_LIFT` (rig m) so the flank rests on the floor. Gonzo's lie lifts more (his belly).
 */
const SLUMP_LIFT = 0.0025;
const LIE_FOLD = (side: 1 | -1): Record<string, V3> =>
  side > 0 ? { thighR: [0.3, 0, 0.6], shinR: [-1.3, 0, 0], footR: [0.9, 0, 0] } : { thighL: [0.3, 0, -0.6], shinL: [-1.3, 0, 0], footL: [0.9, 0, 0] };
const SLUMP_LIE = (side: 1 | -1, lift = 0, yaw = 0, paddle = 0, rise = SLUMP_LIFT): PoseDef => {
  const p = LIE_BASE(side, lift, yaw, paddle);
  return { ...p, bones: merge(p.bones ?? {}, LIE_FOLD(side)), offset: [0, rise + lift * 0.004, 0] };
};
/** Half way over onto the side (the roll's middle, `k` of the full roll): the down side hind leg already folded up out of the floor. */
const SLUMP_ROLLING = (side: 1 | -1, k: number, rise: number): PoseDef => {
  const p = SLUMP_LIE(side);
  // The down side forepaw tucked in as it goes over (loose, it reached 3 mm into the floor half way round).
  const s = side > 0 ? 'R' : 'L';
  return { ...p, bones: merge(p.bones ?? {}, { [`upperArm${s}`]: [-0.35, 0, 0.12 * -side], [`forearm${s}`]: [-1.1, 0, 0], [`paw${s}`]: [0.6, 0, 0] }), root: [0, 0, SLUMP_ROLL * k * side], offset: [0, rise, 0] };
};
const slumpDef = (name: string, side: 1 | -1): ClipDef => ({
  name,
  mode: 'override',
  end: 'hold',
  fadeIn: 0.08,
  fadeOut: 0.2,
  fixedFade: true,
  pivot: SLUMP_PIVOT,
  // P5-094: lying on the floor the whole way (the probe checks every frame; the tail lies on the floor, not through it).
  grounded: true,
  look: 0,
  note: `slump 0.65 s (taken down, held): knees go, it rolls onto its ${side > 0 ? 'right' : 'left'} side, the down side hind leg folded under, head down on the floor, tail limp`,
  keys: [
    key(0, { bones: merge({ head: [0.05, 0, 0], upperArm: [0, 0, 0.08], thigh: [0, 0, 0.08] }, EARS_BACK(0.5)), tail: { lift: 0.05 }, plant: { front: true, hind: true } }),
    key(0.18, { bones: merge(SPLAT, { head: [0.1, 0.1 * side, 0.1 * side], upperArm: [0, 0, 0.3], thigh: [0, 0, 0.28] }, EARS_BACK(1)), offset: [0, -0.006, 0], tail: { lift: 0.05 }, plant: { front: true, hind: true, reachFront: 0.006, reachHind: -0.006 } }, 'inOut'),
    // The down side hind leg folds up out of the floor as it goes over (0.2 s: quicker breaks the 0.15 rad a frame limit).
    key(0.38, SLUMP_ROLLING(side, 0.3, 0.005), 'inOut'),
    key(0.5, SLUMP_ROLLING(side, 0.55, 0.003), 'inOut'),
    key(0.65, SLUMP_LIE(side), 'inOut'),
  ],
});
const slump = slumpDef('slump', 1);
const slumpLeft = slumpDef('slump_left', -1);
const slumpStirDef = (name: string, side: 1 | -1): ClipDef => ({
  name,
  mode: 'override',
  end: 'loop',
  fadeIn: 0.15,
  fadeOut: 0.2,
  fixedFade: true,
  pivot: SLUMP_PIVOT,
  grounded: true,
  look: 0,
  note: `slump stir (loop over the ${side > 0 ? 'right' : 'left'} side slump): the head lifts off the floor and shakes, the ears twitch, a paddle of the paws`,
  keys: [
    key(0, SLUMP_LIE(side, 0.04)),
    key(0.2, SLUMP_LIE(side, 0.18, -0.14, 0.25), 'inOut'),
    key(0.4, SLUMP_LIE(side, 0.13, 0.12, 0.1), 'inOut'),
    key(0.6, SLUMP_LIE(side, 0.04), 'inOut'),
  ],
});
const slumpStir = slumpStirDef('slump_stir', 1);
const slumpStirLeft = slumpStirDef('slump_stir_left', -1);

/**
 * P5-011 the takedown bite (0.62 s, Haru, `TAKEDOWN` timings): a low spring forward with the jaw open, up onto the haunches
 * with the forequarters over the rat's shoulder and the head down onto its nape, the jaw shuts at 0.22 s, a short worry of
 * the head, let go at 0.46 s and back into the stand.
 */
const NAPE_REAR = (head: number, jaw: number, yaw = 0, roll = 0): PoseDef => ({
  bones: merge({ hips: [-0.14, 0, 0], lumbar: [-0.16, 0, 0], chest: [0.02, 0, 0], head: [head, yaw, roll], jaw: [jaw, 0, 0], upperArm: [-0.32, 0, 0.14], forearm: [-0.45, 0, 0], paw: [0.35, 0, 0], thigh: [0.75, 0, 0.1], shin: [-0.85, 0, 0] }, EARS_BACK(0.9)),
  offset: [0, 0.004, 0.004],
  tail: { lift: 0.3 },
  whisker: 0.8,
  plant: { hind: true, reachHind: 0.004 },
});
const napeBite: ClipDef = {
  name: 'nape_bite',
  mode: 'override',
  end: 'once',
  fadeIn: 0.06,
  fadeOut: 0.12,
  fixedFade: true,
  grounded: true,
  look: 0,
  note: 'takedown bite 0.62 s: a low spring, up over the shoulder, jaw shut on the nape at 0.22 s, a worry, let go, stand',
  keys: [
    key(0, { bones: merge({ head: [0.08, 0, 0], upperArm: [0, 0, 0.08], thigh: [0, 0, 0.08] }, EARS_BACK(0.3)), tail: { lift: 0.05 }, plant: { front: true, hind: true } }),
    key(0.11, { bones: merge(LUNGE_REACH, { jaw: [0.34, 0, 0] }), offset: [0, 0.006, 0.006], tail: { lift: 0.35 }, whisker: 0.6 }, 'inOut'),
    key(0.2, NAPE_REAR(0.16, 0.3), 'inOut'),
    key(0.24, NAPE_REAR(0.28, 0.02), 'linear'),
    key(0.32, NAPE_REAR(0.28, 0.02, 0.14, 0.1), 'inOut'),
    key(0.4, NAPE_REAR(0.28, 0.02, -0.12, -0.08), 'inOut'),
    key(0.46, NAPE_REAR(0.12, 0.26), 'inOut'),
    key(0.62, { bones: merge({ head: [0.08, 0, 0], upperArm: [0, 0, 0.08], thigh: [0, 0, 0.08] }, EARS_BACK(0.3)), tail: { lift: 0.05 }, plant: { front: true, hind: true } }, 'inOut'),
  ],
};

// ---- P5-096 Haru turns a valve wheel (the arena's valves, `Interactable.hold`) ---------------------------------------------

/**
 * The wheel the clip grips, in the rat's feet frame (rig space at Haru's scale 1, m): its hub `hubY` over the floor and `z`
 * ahead of the feet (the wheel's plane), the rim's radius and tube (the arena's `VALVE.wheelR` and its 11 mm enamel rim), the
 * spokes' half depth and the hub. The player draws the rat this far from the wheel while a hold runs (`PlayerSystem`, the
 * turn spot), so the paws meet the rim in game as in the lab.
 */
export const WHEEL_TURN = { hubY: 0.2, radius: 0.1, tube: 0.011, z: 0.03, spoke: 0.004, hub: { r: 0.02, half: 0.015 } } as const;
/** The paws' spread across the rim (m, the wrists' x: about where the shoulders put them). */
const GRIP_X = 0.021;
/**
 * Wrist spot (y, z) for a paw hooked over the low rim: just over the tube's top at the paws' spread, a little short of the
 * wheel's plane (the arm is at its full reach there: the hand pitched down over the tube makes the hook). `up` lifts the paw
 * off to re-grip (m).
 */
const GRIP = (up = 0): readonly [number, number] => {
  const W = WHEEL_TURN;
  return [W.hubY - Math.sqrt(W.radius ** 2 - GRIP_X ** 2) + W.tube + 0.009 + up, W.z - 0.006 - 0.6 * up];
};

/**
 * A high rear in front of the wheel, both forepaws hooked over its low rim, the head turned to the left and looking up past
 * the rim at the hub (about 40 degrees up: the snout stays clear of the spokes and the hub). `twist` turns the shoulders toward the left paw (+) and the head with them, `liftL` / `liftR` take a paw off the
 * rim to re-grip (m), `sink` drops the hips a few mm into a heave.
 */
const WHEEL_GRIP = (o: { twist?: number; liftL?: number; liftR?: number; sink?: number } = {}): PoseDef => {
  const tw = o.twist ?? 0;
  return {
    bones: merge(
      {
        // Looking up past the wheel at its hub, the head turned to the left (a level nose would go into the spokes).
        head: [0.2, 0.7 - 0.5 * tw, 0.25 * tw],
        hips: [-0.6, 0, 0],
        lumbar: [-1.0, 0.3 * tw, 0],
        chest: [0.3, 0.6 * tw, 0.2 * tw],
        upperArm: [-0.4, 0, 0.12],
        thigh: [1.35, 0, 0.12],
        shin: [-0.9, 0, 0],
      },
      EARS_BACK(0.35),
    ),
    offset: [0, 0.006 - (o.sink ?? 0), -0.02],
    tail: { lift: 0.5, yaw: -0.3 * tw },
    whisker: 0.7,
    plant: { hind: true, reachHind: 0.008, front: true, frontAt: [GRIP(o.liftL ?? 0), GRIP(o.liftR ?? 0)], frontPitch: 0.9 },
  };
};
/** One paw over the other: the shoulders swing to the paw that pulls while the other lets go and re-grips. */
const WHEEL_TW = 0.15;
const WHEEL_LIFT = 0.012;
const wheelTurn: ClipDef = {
  name: 'wheel_turn',
  mode: 'override',
  end: 'loop',
  fadeIn: 0.2,
  fadeOut: 0.2,
  grounded: true,
  look: 0,
  note: 'turning a valve wheel (loop 1.2 s, played while a hold runs): reared, forepaws hooked over the low rim, paw over paw',
  keys: [
    key(0, WHEEL_GRIP({ twist: WHEEL_TW })),
    key(0.3, WHEEL_GRIP({ liftR: WHEEL_LIFT, sink: 0.002 }), 'inOut'),
    key(0.6, WHEEL_GRIP({ twist: -WHEEL_TW }), 'inOut'),
    key(0.9, WHEEL_GRIP({ liftL: WHEEL_LIFT, sink: 0.002 }), 'inOut'),
    key(1.2, WHEEL_GRIP({ twist: WHEEL_TW }), 'inOut'),
  ],
  lab: { prop: 'wheel', lift: 0.08, zoom: 1.6 },
};

// ---- P6-051 the chew sets (`systems/gnawSets.ts`): one loop per material at two heights, the release and the rescued rat -----

/**
 * The chew's body: `low` crouched over the thing on the floor, paws pinning it either side of the bite, head down onto it; `mid`
 * a half rear curled over the line, both paws up under the chin holding it. `head` adds to the head (pitch, yaw, roll: the head turns on
 * the neck), `jaw` opens it, `pull` draws the body back off the bite (m), `wristL` / `wristR` move a paw's grip (y, z).
 */
interface ChewOpts {
  head?: Rot;
  jaw?: number;
  pull?: number;
  chest?: Rot;
  reach?: readonly [number, number];
  wrist?: readonly [readonly [number, number], readonly [number, number]];
  ears?: number;
  whisker?: number;
  tail?: number;
}
const CHEW_LOW = (o: ChewOpts = {}): PoseDef => {
  const h = o.head ?? [0, 0, 0];
  const c = o.chest ?? [0, 0, 0];
  const pull = o.pull ?? 0;
  return {
    bones: merge({ hips: [0.05, 0, 0], lumbar: [0.02, 0, 0], chest: [0.1 + c[0], c[1], c[2]], head: [0.05 + h[0], h[1], h[2]], jaw: [o.jaw ?? 0.03, 0, 0], thigh: [0.5, 0, 0.1], shin: [-0.95, 0, 0] }, EARS_BACK(o.ears ?? 0.4)),
    offset: [0, 0, 0.008 - pull],
    tail: { lift: o.tail ?? 0.15 },
    whisker: o.whisker ?? 0.6,
    plant: { hind: true, reachHind: 0.004, front: true, reachFront: o.reach ?? [0.06, 0.06] },
  };
};
const CHEW_MID = (o: ChewOpts = {}): PoseDef => {
  const h = o.head ?? [0, 0, 0];
  const c = o.chest ?? [0, 0, 0];
  const pull = o.pull ?? 0;
  const w = o.wrist ?? [
    [0.028, 0.1],
    [0.028, 0.1],
  ];
  return {
    bones: merge({ hips: [-0.3, 0, 0], lumbar: [-0.5, 0, 0], chest: [0.1 + c[0], c[1], c[2]], head: [1.3 + h[0], h[1], h[2]], jaw: [o.jaw ?? 0.03, 0, 0], upperArm: [-0.3, 0, 0.12], thigh: [1.15, 0, 0.12], shin: [-1.15, 0, 0] }, EARS_BACK(o.ears ?? 0.4)),
    offset: [0, -0.002, -0.004 - pull],
    tail: { lift: o.tail ?? 0.3 },
    whisker: o.whisker ?? 0.6,
    plant: { hind: true, reachHind: 0.006, front: true, frontAt: [[w[0][0], w[0][1] - pull], [w[1][0], w[1][1] - pull]], frontPitch: 0.7 },
  };
};
/**
 * P6-030 Haru (and Tetsu) on the taut line of the tail hold: the half rear of the chew on a line, leaned right back on the hind feet with the paws out in
 * front on the line, the head up along it. Loop 0.8 s: the body heaves back, paw over paw, and the strain trembles through the chest.
 */
const HAUL = (s: number, pull: number): PoseDef =>
  CHEW_MID({
    pull,
    head: [-0.5, 0.05 * s, 0.04 * s],
    chest: [-0.12, 0.05 * s, 0],
    jaw: 0.12,
    tail: 0.05,
    whisker: 0.85,
    wrist: [
      [0.034 + 0.004 * s, 0.098 + 0.006 * s],
      [0.034 - 0.004 * s, 0.098 - 0.006 * s],
    ],
  });
const lineHaul: ClipDef = {
  name: 'line_haul',
  mode: 'override',
  end: 'loop',
  fadeIn: 0.16,
  fadeOut: 0.2,
  grounded: true,
  look: 0,
  note: 'hauling on a taut line (loop 0.8 s): leaned back on the hind feet, paws out on the line, heaving paw over paw',
  keys: [key(0, HAUL(1, 0.01)), key(0.4, HAUL(-1, 0.016), 'inOut'), key(0.8, HAUL(1, 0.01), 'inOut')],
};

type ChewPose = (o?: ChewOpts) => PoseDef;

/** Rope or string: two tugging bites, the head pulling back and shaking to one side and then the other. */
const chewFibre = (name: string, pose: ChewPose, note: string): ClipDef => {
  const bite = (jaw: number): PoseDef => pose({ jaw });
  const tug = (s: number): PoseDef => pose({ pull: 0.008, head: [-0.16, 0.2 * s, 0.14 * s], chest: [-0.06, 0.05 * s, 0], ears: 0.6, whisker: 0.8 });
  return {
    name,
    mode: 'override',
    end: 'loop',
    fadeIn: 0.14,
    fadeOut: 0.14,
    grounded: true,
    look: 0,
    note,
    keys: [key(0, bite(0.03)), key(0.15, tug(1), 'inOut'), key(0.24, bite(0.2), 'inOut'), key(0.3, bite(0.03), 'inOut'), key(0.45, tug(-1), 'inOut'), key(0.54, bite(0.2), 'inOut'), key(0.6, bite(0.03), 'inOut')],
  };
};
/** Wire or plastic: side on in the back teeth, four quick short grinds, one paw on the line. */
const chewHard = (name: string, pose: ChewPose, note: string): ClipDef => {
  const SIDE: Rot = [0, 0.34, 0.62];
  const low = pose === CHEW_LOW;
  const paws: Partial<ChewOpts> = low
    ? { reach: [0.065, 0.03] }
    : {
        wrist: [
          [0.03, 0.1],
          [0.014, 0.06],
        ],
      };
  const shut = (j: number): PoseDef => pose({ ...paws, head: [SIDE[0], SIDE[1] + 0.04 * j, SIDE[2]], jaw: 0.02, ears: 0.7, whisker: 0.3 });
  const open = (j: number): PoseDef => pose({ ...paws, head: [SIDE[0] + 0.03, SIDE[1] - 0.04 * j, SIDE[2]], jaw: 0.15, ears: 0.7, whisker: 0.3 });
  return {
    name,
    mode: 'override',
    end: 'loop',
    fadeIn: 0.14,
    fadeOut: 0.14,
    grounded: true,
    look: 0,
    note,
    keys: [key(0, shut(1)), key(0.07, open(1), 'inOut'), key(0.14, shut(-1), 'inOut'), key(0.21, open(-1), 'inOut'), key(0.28, shut(1), 'inOut'), key(0.35, open(1), 'inOut'), key(0.42, shut(-1), 'inOut'), key(0.49, open(-1), 'inOut'), key(0.56, shut(1), 'inOut')],
  };
};
/** Wood, cardboard, paper: a bite down into it, then a rip up and to one side with the jaw full, spitting the chip. */
const chewChip = (name: string, pose: ChewPose, note: string): ClipDef => {
  const down = pose({ head: [0.1, 0, 0], jaw: 0.03 });
  const rip = (s: number): PoseDef => pose({ head: [-0.3, 0.22 * s, 0.1 * s], chest: [-0.1, 0, 0], pull: 0.004, jaw: 0.05, ears: 0.55 });
  const spit = (s: number): PoseDef => pose({ head: [-0.2, 0.1 * s, 0.05 * s], jaw: 0.26, ears: 0.5 });
  return {
    name,
    mode: 'override',
    end: 'loop',
    fadeIn: 0.14,
    fadeOut: 0.14,
    grounded: true,
    look: 0,
    note,
    keys: [key(0, down), key(0.1, rip(1), 'inOut'), key(0.17, spit(1), 'inOut'), key(0.24, down, 'inOut'), key(0.34, rip(-1), 'inOut'), key(0.41, spit(-1), 'inOut'), key(0.48, down, 'inOut')],
  };
};
const gnawFibreLow = chewFibre('gnaw_fibre_low', CHEW_LOW, 'rope or string on the floor (loop 0.6 s): two tugging bites, the head shakes left and right, paws pinning it');
const gnawFibreMid = chewFibre('gnaw_fibre_mid', CHEW_MID, 'rope or string at mouth height (loop 0.6 s): half reared, paws on the line, two tugging bites with head shakes');
const gnawHardLow = chewHard('gnaw_hard_low', CHEW_LOW, 'wire or plastic on the floor (loop 0.56 s): head side on in the back teeth, four short grinds, one paw on it');
const gnawHardMid = chewHard('gnaw_hard_mid', CHEW_MID, 'wire or plastic at mouth height (loop 0.56 s): half reared, head side on, four short grinds, one paw on the line');
const gnawChipLow = chewChip('gnaw_chip_low', CHEW_LOW, 'wood, cardboard or paper on the floor (loop 0.48 s): a bite down, ripped up to one side and spat, paws pinning it');
const gnawChipMid = chewChip('gnaw_chip_mid', CHEW_MID, 'wood or cardboard at mouth height (loop 0.48 s): half reared, a bite in, ripped up to one side and spat');

/** The binding gives: the head comes up and back off it with a little toss (additive, 0.34 s). */
const gnawSnap: ClipDef = {
  name: 'gnaw_snap',
  mode: 'additive',
  end: 'once',
  fadeIn: 0,
  fadeOut: 0,
  grounded: true,
  note: 'additive 0.34 s: the thing gives, the head tosses up and back off it',
  keys: [key(0, { bones: {} }), key(0.1, plantedDelta({ bones: merge({ chest: [-0.1, 0, 0], head: [-0.34, 0.1, 0.06], jaw: [0.2, 0, 0] }, EARS_BACK(0.2)), offset: [0, 0.001, -0.004], whisker: 0.6 }), 'inOut'), key(0.34, { bones: {} }, 'inOut')],
};

/**
 * The release: Haru sits back from what she bit through, forepaws low, her head free for the look at (the rat she freed).
 * Held for the beat (`RELEASE_BEAT`).
 */
const gnawRelease: ClipDef = {
  name: 'gnaw_release',
  mode: 'override',
  end: 'hold',
  fadeIn: 0.16,
  fadeOut: 0.2,
  mask: { head: 0.35 },
  grounded: true,
  look: 1,
  note: 'release beat: sat back from the bite, forepaws low, the head turned to the rat she freed (the look at); held',
  keys: [key(0, CHEW_LOW({ head: [-0.2, 0, 0] })), key(0.3, { bones: merge({ head: [0.1, 0, 0], hips: [-0.3, 0, 0], lumbar: [-0.3, 0, 0], chest: [0.26, 0, 0], thigh: [1.0, 0, 0.12], shin: [-1.15, 0, 0] }, EARS_BACK(0.1)), offset: [0, 0.002, -0.01], tail: { lift: 0.3 }, whisker: 0.8, plant: { hind: true, reachHind: 0.005, front: true, reachFront: [0.012, 0.012] } }, 'inOut')],
};

/**
 * A rat held by the feet pulling against it (a loop of 1.44 s): the body leans back off its stuck paws and heaves, twice,
 * head turned up; the hands stay where they stick.
 */
const STRAIN = (lean: number, head: number, yaw: number): PoseDef => ({
  bones: merge({ hips: [0.1 - 0.3 * lean, 0.06 * yaw, 0], lumbar: [-0.16 * lean, 0, 0], chest: [-0.1 * lean, 0.1 * yaw, 0], head: [-0.05 - 0.2 * head, 0.24 * yaw, 0.08 * yaw], thigh: [0.62 + 0.25 * lean, 0, 0.1], shin: [-1.1, 0, 0] }, EARS_BACK(0.55 + 0.3 * lean)),
  offset: [0, 0.002 * lean, -0.012 * lean],
  tail: { lift: 0.1 + 0.25 * lean, yaw: -0.2 * yaw },
  whisker: 0.8,
  plant: { hind: true, reachHind: 0.002, front: true },
});
const trappedStrain: ClipDef = {
  name: 'trapped_strain',
  mode: 'override',
  end: 'loop',
  fadeIn: 0.2,
  fadeOut: 0.2,
  mask: { head: 0.6 },
  grounded: true,
  look: 0.7,
  note: 'a rat stuck by the feet heaving against it (loop 1.44 s): leans back off its planted paws, twice, the look at on who helps',
  keys: [key(0, STRAIN(0.15, 0, 0)), key(0.38, STRAIN(0.9, 1, 1), 'inOut'), key(0.72, STRAIN(0.15, 0.2, 0), 'inOut'), key(1.1, STRAIN(0.9, 1, -1), 'inOut'), key(1.44, STRAIN(0.15, 0, 0), 'inOut')],
};

/** The binding weakens a step: a startled jerk up on the rat that feels it go (additive, 0.32 s). */
const trappedJolt: ClipDef = {
  name: 'trapped_jolt',
  mode: 'additive',
  end: 'once',
  fadeIn: 0,
  fadeOut: 0,
  grounded: true,
  note: 'additive 0.32 s: the binding gave a step, a quick jerk up and back',
  keys: [key(0, { bones: {} }), key(0.1, plantedDelta({ bones: merge({ chest: [-0.2, 0, 0], head: [-0.26, 0, 0] }), offset: [0, 0.004, -0.004], tail: { lift: 0.2 }, whisker: 0.6 }), 'inOut'), key(0.32, { bones: {} }, 'inOut')],
};

/** The rat tears free: one last heave, the paws come up off the trap and it is out, a low skitter pose at the end (0.5 s). */
const rescueSlip: ClipDef = {
  name: 'rescue_slip',
  mode: 'override',
  end: 'once',
  fadeIn: 0.1,
  fadeOut: 0.16,
  grounded: [0, 0.05],
  mask: { head: 0.6 },
  look: 0.6,
  note: 'torn free 0.5 s: a last heave back, the paws rip up off the trap, a little hop out',
  keys: [
    key(0, STRAIN(1, 0.6, 0)),
    key(0.2, { bones: merge({ hips: [-0.34, 0, 0], lumbar: [-0.2, 0, 0], head: [-0.14, 0, 0], upperArm: [-0.6, 0, 0.14], forearm: [-0.7, 0, 0], thigh: [0.8, 0, 0.12], shin: [-0.9, 0, 0] }, EARS_BACK(0.3)), offset: [0, 0.012, -0.008], tail: { lift: 0.4 }, whisker: 1 }, 'inOut'),
    key(0.36, { bones: merge({ hips: [0.06, 0, 0], upperArm: [-0.4, 0, 0.12], forearm: [-0.4, 0, 0], thigh: [0.6, 0, 0.1], shin: [-0.9, 0, 0] }, EARS_BACK(0.1)), offset: [0, 0.008, 0.006], tail: { lift: 0.3 }, whisker: 0.9 }, 'inOut'),
    key(0.5, { bones: merge(STAND, { head: [0.08, 0, 0] }), tail: { lift: 0.1 }, plant: { front: true, hind: true } }, 'inOut'),
  ],
};

/** Thanks: pressed in against Haru's cheek, rubbing the head up and down her jaw, tail up (loop 0.9 s, `RELEASE_BEAT`). */
const NUZZLE = (rub: number): PoseDef => ({
  bones: merge({ hips: [0.04, 0, 0], chest: [0.02, 0, 0.04], head: [-0.06 + 0.05 * rub, -0.2 + 0.1 * rub, -0.34], thigh: [0.56, 0, 0.1], shin: [-1.0, 0, 0] }, EARS_BACK(0.45)),
  offset: [0, -0.003, 0.004 + 0.006 * rub],
  tail: { lift: 0.5, yaw: 0.2 * rub },
  whisker: 0.3,
  plant: { hind: true, front: true, reachFront: 0.006 },
});
const rescueNuzzle: ClipDef = {
  name: 'rescue_nuzzle',
  mode: 'override',
  end: 'loop',
  fadeIn: 0.16,
  fadeOut: 0.2,
  grounded: true,
  look: 0,
  note: 'thanks (loop 0.9 s): head tilted, pressed against the one who freed it, rubbing up and down, tail up',
  keys: [key(0, NUZZLE(-1)), key(0.45, NUZZLE(1), 'inOut'), key(0.9, NUZZLE(-1), 'inOut')],
};

// ---- P6-003 Haru's idles (the slice of P2-077): groom, shake off water, tense ------------------------------------------

/**
 * Sitting back to wash: on the haunches with the trunk tipped up, the chin bowed to the paws. `rub` -1 is the paws at the
 * bridge of the nose, 1 at the chin; `turn` (+ to his left) swings the head to the side to wash a cheek, with the far paw
 * carrying on and the near paw dropping away (`drop`, 0 to 1).
 */
const GROOM = (rub: number, turn = 0, drop = 0): PoseDef => ({
  bones: merge(
    {
      head: [1.3 + 0.12 * rub, 0.42 * turn, 0.24 * turn],
      hips: [-0.55, 0, 0],
      lumbar: [-0.7, 0, 0],
      chest: [0.6, 0.05 * turn, 0],
      thigh: [1.2, 0, 0.12],
      shin: [-0.9, 0, 0],
      upperArmL: [-0.2 + 0.12 * rub + 0.5 * drop * Math.max(0, turn), 0, 0.14],
      upperArmR: [-0.2 + 0.12 * rub + 0.5 * drop * Math.max(0, -turn), 0, -0.14],
      forearmL: [-0.75 - 0.12 * rub + 0.3 * drop * Math.max(0, turn), 0, 0],
      forearmR: [-0.75 - 0.12 * rub + 0.3 * drop * Math.max(0, -turn), 0, 0],
      paw: [0.9, 0, 0],
    },
    EARS_BACK(0.3),
  ),
  offset: [0, 0.005, -0.016],
  tail: { lift: 0.45 },
  whisker: 0.15,
  plant: { hind: true, reachHind: 0.008 },
});
const groom: ClipDef = {
  name: 'groom',
  mode: 'override',
  end: 'once',
  fadeIn: 0.14,
  fadeOut: 0.18,
  grounded: true,
  look: 0,
  note: 'P6-003 idle: sits back and washes his face (3.4 s): three strokes down the muzzle, a cheek each side, then back onto all fours',
  keys: [
    key(0, { bones: merge(STAND, { head: [0.08, 0, 0] }), tail: { lift: 0 } }),
    key(0.34, GROOM(-1), 'inOut'),
    key(0.56, GROOM(1), 'inOut'),
    key(0.78, GROOM(-1), 'inOut'),
    key(1.0, GROOM(1), 'inOut'),
    key(1.22, GROOM(-1), 'inOut'),
    key(1.46, GROOM(0.6), 'inOut'),
    key(1.74, GROOM(-1, 1, 1), 'inOut'),
    key(1.96, GROOM(0.8, 1, 1), 'inOut'),
    key(2.18, GROOM(-1, 1, 1), 'inOut'),
    key(2.46, GROOM(-1, -1, 1), 'inOut'),
    key(2.68, GROOM(0.8, -1, 1), 'inOut'),
    key(3.0, GROOM(-1), 'inOut'),
    key(3.4, { bones: merge(STAND, { head: [0.08, 0, 0] }), tail: { lift: 0.05 }, plant: { front: true, hind: true } }, 'inOut'),
  ],
  lab: { lift: 0.05 },
};

/**
 * Wet dog shake: on all fours, paws planted, a twist that starts at the head and runs back down the body to the tail tip.
 * `h`, `c` and `r` are the head's, the chest's and the rump's sideways swing (rad, each flips sign from key to key).
 */
const SHAKE = (h: number, c: number, r: number, tail: number): PoseDef => ({
  bones: merge(STAND, {
    hips: [0, 0.3 * r, 0.3 * r],
    lumbar: [0.04, 0.2 * r, 0.45 * r],
    chest: [0.04, 0.6 * c, 0.42 * c],
    head: [0.2, h, h * 1.3],
    earL: [-0.5, 0, 0.5 + 0.6 * h],
    earR: [-0.5, 0, -0.5 + 0.6 * h],
  }),
  offset: [0.003 * r, 0.001, 0],
  tail: { lift: 0.5, yaw: tail },
  whisker: 0.1,
  plant: { front: true, hind: true },
});
/** Half period of the shake (s): about 7 swings a second. */
const SHAKE_T = 0.072;
const SHAKE_ROW: ReadonlyArray<readonly [number, number, number, number]> = [
  [0.14, 0.04, 0, 0.1],
  [-0.24, -0.1, 0.02, -0.15],
  [0.28, 0.17, 0.06, 0.25],
  [-0.28, -0.22, -0.1, -0.5],
  [0.26, 0.24, 0.13, 0.7],
  [-0.22, -0.24, -0.16, -0.9],
  [0.18, 0.22, 0.17, 1.0],
  [-0.14, -0.2, -0.17, -1.0],
  [0.1, 0.16, 0.15, 1.0],
  [-0.06, -0.11, -0.12, -0.9],
  [0.03, 0.06, 0.08, 0.7],
  [0, -0.03, -0.04, -0.4],
];
const shakeOff: ClipDef = {
  name: 'shake_off',
  mode: 'override',
  end: 'once',
  fadeIn: 0.1,
  fadeOut: 0.16,
  grounded: true,
  look: 0,
  note: 'P6-003 idle when wet: a dog shake on planted paws, head first, then chest, rump and tail (1.25 s)',
  keys: [
    key(0, { bones: merge(STAND, { head: [0.08, 0, 0] }), tail: { lift: 0 }, plant: { front: true, hind: true } }),
    key(0.2, SHAKE(0, 0, 0, 0), 'inOut'),
    ...SHAKE_ROW.map(([h, c, r, t], i) => key(0.2 + (i + 1) * SHAKE_T, SHAKE(h, c, r, t), 'inOut')),
    key(0.2 + SHAKE_ROW.length * SHAKE_T + 0.19, { bones: merge(STAND, { head: [0.08, 0, 0] }), tail: { lift: 0.1 }, plant: { front: true, hind: true } }, 'inOut'),
  ],
};

/**
 * Tense idle (held): dropped low on bent legs with the weight back, ready to go, head down and level, ears back, tail low.
 * Only the breath moves. No head mask of its own beyond a share: the look at keeps the eyes and head on the threat.
 */
const TENSE = (breath: number, flick: number): PoseDef => ({
  bones: merge(CROUCH.bones ?? {}, EARS_BACK(0.85), {
    hips: [0.05, 0, 0],
    lumbar: [0.1 + 0.015 * breath, 0, 0],
    chest: [-0.08 - 0.02 * breath, 0, 0],
    head: [0.1, 0, 0],
  }),
  offset: [0, -0.01 + 0.0007 * breath, -0.004],
  tail: { lift: 0.32, yaw: 0.1 + 0.12 * flick },
  whisker: 0.75,
  plant: { front: true, hind: true },
});
const tenseIdle: ClipDef = {
  name: 'tense_idle',
  mode: 'override',
  end: 'loop',
  fadeIn: 0.14,
  fadeOut: 0.14,
  grounded: true,
  note: 'P6-003 idle near a threat (loop 2.4 s): crouched low and ready, ears back, tail low with a nervous flick, quick shallow breath',
  keys: [key(0, TENSE(0, 0)), key(0.4, TENSE(1, 0.4), 'inOut'), key(0.8, TENSE(0, 1), 'inOut'), key(1.2, TENSE(1, 0.2), 'inOut'), key(1.6, TENSE(0, -0.4), 'inOut'), key(2.0, TENSE(1, -0.2), 'inOut'), key(2.4, TENSE(0, 0), 'inOut')],
};

// ---- P5-025 Gonzo the boss: the rat rig's clips for his moves (rig space; his model is the rig at 1.55) -----------------

/**
 * The charge's tell, the bull scrape (0.9 s, held to the run): head low on the foe, ears flat, haunches loaded high, the
 * tail up and lashing, and the right forepaw scraping back along the floor twice. The left foreleg stands braced.
 */
const SCRAPE = (upper: number, fore: number, lash: number): PoseDef => ({
  bones: merge(STAND, { hips: [-0.04, 0, 0], head: [0.08, 0, 0], thigh: [0.62, 0, 0.12], shin: [-1.05, 0, 0], upperArmR: [upper, 0, -0.1], forearmR: [fore, 0, 0], pawR: [0.3, 0, 0] }, EARS_BACK(1)),
  offset: [0, -0.002, -0.003],
  tail: { lift: 0.35, yaw: lash },
  whisker: 0.9,
  plant: { hind: true, reachHind: -0.003 },
});
/** The scrape's forepaw: lifted forward, and dragged back along the floor. */
const SCR_UP: readonly [number, number] = [0, -0.95];
const SCR_BACK: readonly [number, number] = [0.35, -0.6];
const gonzoScrape: ClipDef = {
  name: 'gonzo_scrape',
  mode: 'override',
  end: 'hold',
  fadeIn: 0.1,
  fadeOut: 0.1,
  fixedFade: true,
  grounded: true,
  look: 0.4,
  note: 'Gonzo charge tell 0.9 s: head low, haunches loaded, the right forepaw scrapes back twice, tail lashing; held to the run',
  keys: [
    key(0, { bones: merge(STAND, { head: [0.05, 0, 0] }, EARS_BACK(0.4)), tail: { lift: 0.05 }, plant: { front: true, hind: true } }),
    key(0.15, SCRAPE(SCR_UP[0], SCR_UP[1], 0.25), 'inOut'),
    key(0.3, SCRAPE(SCR_BACK[0], SCR_BACK[1], -0.25), 'inOut'),
    key(0.45, SCRAPE(SCR_UP[0], SCR_UP[1], 0.25), 'inOut'),
    key(0.6, SCRAPE(SCR_BACK[0], SCR_BACK[1], -0.25), 'inOut'),
    key(0.75, SCRAPE(SCR_UP[0], SCR_UP[1], 0.15), 'inOut'),
    key(0.9, SCRAPE(0.3, -0.55, 0), 'inOut'),
  ],
};

/** The charge run's head (the gait runs the legs): head down and forward, ears flat, jaw a little open. Held. */
const gonzoChargeHead: ClipDef = {
  name: 'gonzo_charge_head',
  mode: 'override',
  end: 'hold',
  fadeIn: 0.12,
  fadeOut: 0.15,
  mask: { body: 0, tail: 0 },
  grounded: true,
  look: 0,
  note: 'Gonzo charge run: head down and forward on the line, ears flat, jaw a little open (the gait runs the body); held',
  keys: [key(0, { bones: merge({ head: [0.05, 0, 0] }, EARS_BACK(0.4)) }), key(0.2, { bones: merge({ head: [0.3, 0, 0], jaw: [0.14, 0, 0] }, EARS_BACK(1)), whisker: 1 }, 'inOut')],
};

/**
 * The slam (2.0 s): up on the haunches in 0.4 s with the right forepaw raised high, up by his head (a rat's short arm) (held 0.45 s with a small
 * lift: the 0.8 s tell runs from the top to the impact), down in 0.35 s onto both forepaws at 1.2 s (the ground ring), held
 * low while the ring runs out, then up.
 */
const SLAM_TOP = (paw: number): PoseDef => ({
  bones: merge({ hips: [-0.65, 0, 0], lumbar: [-1.1, 0, 0], chest: [0.15, 0, 0], head: [1.6, 0, 0], upperArmL: [-0.2, 0, 0.12], forearmL: [-1.1, 0, 0], pawL: [0.6, 0, 0], upperArmR: [paw, 0, -0.5], forearmR: [0.25, 0, 0], pawR: [-0.25, 0, 0], thigh: [1.4, 0, 0.12], shin: [-0.9, 0, 0] }, EARS_BACK(0.7)),
  offset: [0, 0.007, -0.022],
  tail: { lift: 0.5 },
  whisker: 0.8,
  plant: { hind: true, reachHind: 0.01 },
});
const SLAM_LOW: PoseDef = {
  bones: merge({ hips: [0.02, 0, 0], spine: [0.05, 0, 0], head: [-0.06, 0, 0], upperArm: [-0.4, 0, 0.3], forearm: [-0.25, 0, 0], thigh: [0.6, 0, 0.16], shin: [-1.0, 0, 0] }, EARS_BACK(1)),
  offset: [0, -0.005, 0.006],
  tail: { lift: 0.3 },
  whisker: 1,
  plant: { front: true, hind: true, reachFront: 0.02, reachHind: -0.006 },
};
const gonzoSlam: ClipDef = {
  name: 'gonzo_slam',
  mode: 'override',
  end: 'once',
  fadeIn: 0.1,
  fadeOut: 0.15,
  fixedFade: true,
  grounded: true,
  look: 0.3,
  note: 'Gonzo slam 2.0 s: rear up with the right paw raised high (the 0.8 s tell from 0.4 s), down onto both forepaws at 1.2 s, held low, up',
  keys: [
    key(0, { bones: merge(STAND, { head: [0.05, 0, 0] }, EARS_BACK(0.4)), tail: { lift: 0.05 }, plant: { front: true, hind: true } }),
    key(0.2, { bones: merge({ hips: [-0.4, 0, 0], lumbar: [-0.5, 0, 0], chest: [0.15, 0, 0], head: [0.55, 0, 0], upperArmL: [0.0, 0, 0.1], forearmL: [-0.8, 0, 0], pawL: [0.3, 0, 0], upperArmR: [-0.75, 0, -0.16], forearmR: [-0.4, 0, 0], pawR: [0.1, 0, 0], thigh: [0.95, 0, 0.1] }, EARS_BACK(0.5)), offset: [0, 0.006, -0.012], tail: { lift: 0.25 }, plant: { hind: true, reachHind: 0.005 } }, 'linear'),
    key(0.4, SLAM_TOP(-1.5), 'linear'),
    key(0.85, SLAM_TOP(-1.65), 'inOut'),
    key(1.03, { bones: merge({ hips: [-0.3, 0, 0], lumbar: [-0.42, 0, 0], chest: [0.12, 0, 0], head: [0.42, 0, 0], upperArmL: [-0.3, 0, 0.2], forearmL: [-0.6, 0, 0], pawL: [0.3, 0, 0], upperArmR: [-0.85, 0, -0.22], forearmR: [-0.3, 0, 0], pawR: [0.15, 0, 0], thigh: [0.95, 0, 0.12] }, EARS_BACK(0.9)), offset: [0, 0.004, -0.009], tail: { lift: 0.4 }, whisker: 0.9, plant: { hind: true, reachHind: 0.004 } }, 'linear'),
    key(1.2, SLAM_LOW, 'linear'),
    key(1.55, { ...SLAM_LOW, offset: [0, -0.004, 0.004], plant: { front: true, hind: true, reachFront: 0.012, reachHind: -0.004 } }, 'inOut'),
    key(2.0, { bones: merge(STAND, { head: [0.08, 0, 0] }, EARS_BACK(0.3)), tail: { lift: 0.08 }, plant: { front: true, hind: true } }, 'inOut'),
  ],
  lab: { lift: 0.08 },
};

/** The roar (1.6 s): up on the haunches, forepaws out wide, head thrown back and the jaw wide, a shake of the head, down. */
const ROAR = (jaw: number, yaw: number, pitch = -0.15): PoseDef => ({
  bones: merge({ hips: [-0.42, 0, 0], lumbar: [-0.55, 0, 0], chest: [0.12, -yaw * 0.3, yaw * 0.15], head: [pitch + 0.6, yaw, -yaw * 0.6], jaw: [jaw, 0, 0], upperArm: [-0.75, 0, 0.42], forearm: [-0.55, 0, 0], paw: [0.3, 0, 0], thigh: [1.15, 0, 0.14], shin: [-0.9, 0, 0] }, EARS_BACK(1)),
  offset: [0, 0.004, -0.014],
  tail: { lift: 0.5 },
  whisker: 1,
  plant: { hind: true, reachHind: 0.008 },
});
/**
 * P7-141: the roar never holds still. Up with the jaw dropping (0.3 s), the head thrown back on the widest jaw (0.42 s), then
 * a hard shake of the head side to side with the jaw pumping (a new key every 0.12 s to 1.14 s), and down.
 */
const gonzoRoar: ClipDef = {
  name: 'gonzo_roar',
  mode: 'override',
  end: 'once',
  fadeIn: 0.1,
  fadeOut: 0.15,
  fixedFade: true,
  grounded: true,
  look: 0,
  note: 'Gonzo roar 1.6 s: up on the haunches, forepaws out wide, head back, jaw wide, a hard head shake with the jaw pumping, down',
  keys: [
    key(0, { bones: merge(STAND, { head: [0.05, 0, 0] }, EARS_BACK(0.4)), tail: { lift: 0.05 }, plant: { front: true, hind: true } }),
    key(0.28, ROAR(0.35, 0, -0.05), 'inOut'),
    key(0.42, ROAR(0.72, 0, -0.24), 'inOut'),
    key(0.54, ROAR(0.6, 0.45, -0.16), 'inOut'),
    key(0.66, ROAR(0.74, -0.45, -0.2), 'inOut'),
    key(0.78, ROAR(0.58, 0.42, -0.14), 'inOut'),
    key(0.9, ROAR(0.74, -0.42, -0.2), 'inOut'),
    key(1.02, ROAR(0.6, 0.34, -0.12), 'inOut'),
    key(1.14, ROAR(0.7, -0.26, -0.16), 'inOut'),
    key(1.32, ROAR(0.4, 0, -0.05), 'inOut'),
    key(1.6, { bones: merge(STAND, { head: [0.08, 0, 0] }, EARS_BACK(0.3)), tail: { lift: 0.08 }, plant: { front: true, hind: true } }, 'inOut'),
  ],
  lab: { lift: 0.06 },
};

/**
 * The junk throw (1.3 s): a dip down and to the right to scoop the junk with the right forepaw (0.3 s), up on the
 * haunches with the paw drawn back over the shoulder (0.55 s), the lob forward and up (let go at 0.75 s), back down.
 */
const THROW_UP = (upper: number, fore: number, paw: number): PoseDef => ({
  bones: merge({ hips: [-0.35, 0, 0], lumbar: [-0.45, 0, 0], chest: [0.1, 0, 0], head: [0.55, 0, 0], upperArmL: [-0.3, 0, 0.12], forearmL: [-1.0, 0, 0], pawL: [0.5, 0, 0], upperArmR: [upper, 0, -0.3], forearmR: [fore, 0, 0], pawR: [paw, 0, 0], thigh: [1.0, 0, 0.12], shin: [-0.9, 0, 0] }, EARS_BACK(0.6)),
  offset: [0, 0.004, -0.012],
  tail: { lift: 0.4 },
  whisker: 0.7,
  plant: { hind: true, reachHind: 0.006 },
});
const gonzoThrow: ClipDef = {
  name: 'gonzo_throw',
  mode: 'override',
  end: 'once',
  fadeIn: 0.1,
  fadeOut: 0.15,
  fixedFade: true,
  grounded: true,
  look: 0.3,
  note: 'Gonzo junk throw 1.3 s: scoop down to the right with the right forepaw, up with it drawn back over the shoulder, lob at 0.75 s, down',
  keys: [
    key(0, { bones: merge(STAND, { head: [0.05, 0, 0] }, EARS_BACK(0.3)), tail: { lift: 0.05 }, plant: { front: true, hind: true } }),
    key(0.25, { bones: merge({ hips: [0, 0.06, 0], spine: [0.04, -0.14, 0], head: [-0.04, -0.22, 0], upperArm: [0, 0, 0.14], thigh: [0, 0, 0.12] }, EARS_BACK(0.3)), offset: [0, -0.003, 0.002], tail: { lift: 0.2 }, plant: { front: true, hind: true, reachFront: [0.004, 0.022], reachHind: -0.004 } }, 'inOut'),
    key(0.55, THROW_UP(-1.25, -1.1, 0.4), 'linear'),
    key(0.75, THROW_UP(-1.7, -0.2, -0.2), 'linear'),
    key(1.0, THROW_UP(-1.2, -0.3, 0), 'inOut'),
    key(1.3, { bones: merge(STAND, { head: [0.08, 0, 0] }, EARS_BACK(0.3)), tail: { lift: 0.08 }, plant: { front: true, hind: true } }, 'inOut'),
  ],
  lab: { lift: 0.06 },
};

/**
 * Gonzo lying on his right side (the wall stun, the fall): the shared slump's lie, lifted 11 mm (his big belly and the
 * folded leg under him met the floor) with the down side hind leg folded up along the body.
 */
const GONZO_LIE = (lift = 0, yaw = 0, paddle = 0): PoseDef => SLUMP_LIE(1, lift, yaw, paddle, 0.011);
/** Half way over onto the side (the roll's middle): the down side hind leg already folded up out of the floor. */
const GONZO_ROLLING: PoseDef = { ...GONZO_LIE(), root: [0, 0, SLUMP_ROLL * 0.55], offset: [0, 0.006, 0] };
/** The wall stun (held until the stir): the knees go and he rolls onto his right side, dazed. */
const gonzoStun: ClipDef = {
  name: 'gonzo_stun',
  mode: 'override',
  end: 'hold',
  fadeIn: 0.08,
  fadeOut: 0.2,
  fixedFade: true,
  pivot: SLUMP_PIVOT,
  grounded: [0, 0.2],
  look: 0,
  note: 'Gonzo wall stun 0.7 s (held): the knees go, he rolls onto his right side, legs loose, head down, dazed',
  keys: [
    key(0, { bones: merge({ head: [0.05, 0, 0], upperArm: [0, 0, 0.08], thigh: [0, 0, 0.08] }, EARS_BACK(0.5)), tail: { lift: 0.05 }, plant: { front: true, hind: true } }),
    key(0.2, { bones: merge(SPLAT, { head: [0.1, 0.1, 0.1], upperArm: [0, 0, 0.3], thigh: [0, 0, 0.28] }, EARS_BACK(1)), offset: [0, -0.004, 0], tail: { lift: 0.05 }, plant: { front: true, hind: true, reachFront: 0.006, reachHind: -0.006 } }, 'inOut'),
    key(0.4, { ...GONZO_ROLLING, root: [0, 0, SLUMP_ROLL * 0.3], offset: [0, 0.006, 0] }, 'inOut'),
    key(0.53, GONZO_ROLLING, 'inOut'),
    key(0.7, GONZO_LIE(), 'inOut'),
  ],
};
/** The stun's last 0.6 s (a loop over the lie): the head lifts and shakes, the paws paddle. */
const gonzoStunStir: ClipDef = {
  name: 'gonzo_stun_stir',
  mode: 'override',
  end: 'loop',
  fadeIn: 0.15,
  fadeOut: 0.2,
  fixedFade: true,
  pivot: SLUMP_PIVOT,
  grounded: false,
  look: 0,
  note: 'Gonzo stun stir (loop over the lie): the head lifts off the floor and shakes, a paddle of the paws',
  keys: [key(0, GONZO_LIE(0.04)), key(0.2, GONZO_LIE(0.18, -0.14, 0.25), 'inOut'), key(0.4, GONZO_LIE(0.13, 0.12, 0.1), 'inOut'), key(0.6, GONZO_LIE(0.04), 'inOut')],
};

/** Beaten (held): the knees go, the chest drops with the chin to the floor, then he rolls heavily onto his right side. */
const gonzoFall: ClipDef = {
  name: 'gonzo_fall',
  mode: 'override',
  end: 'hold',
  fadeIn: 0.1,
  fadeOut: 0.2,
  fixedFade: true,
  pivot: SLUMP_PIVOT,
  grounded: [0, 0.6],
  look: 0,
  note: 'Gonzo beaten 1.4 s (held): knees go, chest down with the chin on the floor, then a heavy roll onto his right side',
  keys: [
    key(0, { bones: merge({ head: [0.05, 0, 0], upperArm: [0, 0, 0.08], thigh: [0, 0, 0.08] }, EARS_BACK(0.5)), tail: { lift: 0.05 }, plant: { front: true, hind: true } }),
    key(0.3, { bones: merge(SPLAT, { head: [0.08, 0, 0], upperArm: [0, 0, 0.36], thigh: [0, 0, 0.3] }, EARS_BACK(1)), offset: [0, -0.008, 0], tail: { lift: 0 }, plant: { front: true, hind: true, reachFront: 0.01, reachHind: -0.006 } }, 'inOut'),
    key(0.6, { bones: merge(SPLAT, { spine: [0.1, 0.05, 0], head: [0.05, 0.08, 0.06], upperArm: [0, 0, 0.42], thigh: [0, 0, 0.32] }, EARS_BACK(1)), offset: [0, -0.01, 0], tail: { lift: 0 }, plant: { front: true, hind: true, reachFront: 0.016, reachHind: -0.008 } }, 'inOut'),
    key(0.8, { ...GONZO_ROLLING, root: [0, 0, SLUMP_ROLL * 0.3], offset: [0, 0.006, 0] }, 'inOut'),
    key(1.0, GONZO_ROLLING, 'inOut'),
    key(1.4, GONZO_LIE(), 'inOut'),
  ],
};

/** Idle breathing (a driven additive loop of 1.8 s: the actor drives its weight and time): a heavy chest rise and fall. */
const gonzoBreathe: ClipDef = {
  name: 'gonzo_breathe',
  mode: 'additive',
  end: 'loop',
  fadeIn: 0.3,
  fadeOut: 0.3,
  grounded: true,
  note: 'Gonzo idle breathing, additive loop 1.8 s: a heavy chest rise and fall',
  // P7-293: the heave is in the body's rise (3 mm), the chest tips a little and the head barely: the old chest -0.05 and head
  // -0.04 nodded the skull every 1.8 s (1.4 deg even under a look at); now about 0.4 deg, and `gonzoActor` runs the loop's
  // clock at a wandering rate.
  keys: [key(0, { bones: {} }), key(0.8, plantedDelta({ bones: { chest: [-0.012, 0, 0], head: [0.01, 0, 0] }, offset: [0, 0.003, 0] }), 'inOut'), key(1.8, { bones: {} }, 'inOut')],
};

/**
 * P7-141 Gonzo's face loops (driven additive, 1.2 s, `gonzoActor` FACE_CLIP): the jaw and the head that make his snarl, laugh
 * and pain read apart in a close up (the face presets carry the eyes, brows, ears and nose). Head x + is nose down, jaw + open.
 */
const FACE_LOOP = (name: string, note: string, poses: Array<[number, Record<string, [number, number, number]>]>): ClipDef => ({
  name,
  mode: 'additive',
  end: 'loop',
  fadeIn: 0.2,
  fadeOut: 0.2,
  grounded: true,
  note,
  keys: [...poses.map(([t, bones], i) => key(t, { bones }, i === 0 ? undefined : 'inOut')), key(1.2, { bones: poses[0]![1] }, 'inOut')],
});
/** A growl: the head dropped toward the foe, the jaw a little open on the bared teeth, trembling. */
const gonzoFaceSnarl = FACE_LOOP('gonzo_face_snarl', 'Gonzo snarl face loop 1.2 s: head low toward the foe, jaw part open on bared teeth, a growl tremble', [
  [0, { head: [0.1, 0, 0], jaw: [0.17, 0, 0], chest: [0.03, 0, 0] }],
  [0.3, { head: [0.13, 0, 0], jaw: [0.25, 0, 0], chest: [0.04, 0, 0] }],
  [0.6, { head: [0.09, 0, 0], jaw: [0.16, 0, 0], chest: [0.03, 0, 0] }],
  [0.9, { head: [0.13, 0, 0], jaw: [0.26, 0, 0], chest: [0.04, 0, 0] }],
]);
/** A wet belly laugh: the head thrown back and bobbing, the jaw wide and pumping with each chuckle. */
const gonzoFaceLaugh = FACE_LOOP('gonzo_face_laugh', 'Gonzo laugh face loop 1.2 s: head back and bobbing, jaw wide and pumping, chest shaking', [
  [0, { head: [-0.12, 0, 0], jaw: [0.3, 0, 0], chest: [-0.03, 0, 0] }],
  [0.2, { head: [-0.24, 0, 0.04], jaw: [0.46, 0, 0], chest: [-0.06, 0, 0] }],
  [0.4, { head: [-0.12, 0, 0], jaw: [0.28, 0, 0], chest: [-0.03, 0, 0] }],
  [0.6, { head: [-0.24, 0, -0.04], jaw: [0.46, 0, 0], chest: [-0.06, 0, 0] }],
  [0.8, { head: [-0.12, 0, 0], jaw: [0.3, 0, 0], chest: [-0.03, 0, 0] }],
  [1.0, { head: [-0.22, 0, 0.03], jaw: [0.44, 0, 0], chest: [-0.06, 0, 0] }],
]);
/** A wince: the head turned away and down, the jaw clamped on a grimace, a shiver. */
const gonzoFacePain = FACE_LOOP('gonzo_face_pain', 'Gonzo pain face loop 1.2 s: head turned away and down, jaw clamped a crack open, a shiver', [
  [0, { head: [0.14, 0.3, 0.16], jaw: [0.07, 0, 0], chest: [0.02, 0.06, 0] }],
  [0.3, { head: [0.17, 0.35, 0.2], jaw: [0.05, 0, 0], chest: [0.02, 0.08, 0] }],
  [0.6, { head: [0.13, 0.28, 0.15], jaw: [0.08, 0, 0], chest: [0.02, 0.06, 0] }],
  [0.9, { head: [0.17, 0.34, 0.2], jaw: [0.05, 0, 0], chest: [0.02, 0.08, 0] }],
]);

export const CLIPS = {
  flip,
  land_squash: landSquash,
  bunch,
  sniff,
  sniff_low: sniffLow,
  reach,
  land_roll: landRoll,
  crouch_land: crouchLand,
  hard_land: hardLand,
  slip,
  slip_wet: slipWet,
  flinch,
  dodge_roll: dodgeRoll,
  dodge_roll_left: dodgeRollLeft,
  bite,
  lunge,
  stagger,
  rear_back: rearBack,
  crouch_coil: crouchCoil,
  pull_up: pullUp,
  ledge_hang: ledgeHang,
  wall_kick: wallKick,
  swing,
  rear_up: rearUp,
  sit_up: sitUp,
  bow,
  crawl,
  climb_wall: climbWall,
  climb_pole: climbPole,
  crest,
  skid,
  slide,
  slide_rail: slideRail,
  launch,
  swim,
  push_off: pushOff,
  balance,
  cower,
  slump,
  slump_left: slumpLeft,
  slump_stir: slumpStir,
  slump_stir_left: slumpStirLeft,
  nape_bite: napeBite,
  gonzo_scrape: gonzoScrape,
  gonzo_charge_head: gonzoChargeHead,
  gonzo_slam: gonzoSlam,
  gonzo_roar: gonzoRoar,
  gonzo_face_snarl: gonzoFaceSnarl,
  gonzo_face_laugh: gonzoFaceLaugh,
  gonzo_face_pain: gonzoFacePain,
  gonzo_throw: gonzoThrow,
  gonzo_fall: gonzoFall,
  gonzo_stun: gonzoStun,
  gonzo_stun_stir: gonzoStunStir,
  gonzo_breathe: gonzoBreathe,
  wheel_turn: wheelTurn,
  line_haul: lineHaul,
  gnaw_fibre_low: gnawFibreLow,
  gnaw_fibre_mid: gnawFibreMid,
  gnaw_hard_low: gnawHardLow,
  gnaw_hard_mid: gnawHardMid,
  gnaw_chip_low: gnawChipLow,
  gnaw_chip_mid: gnawChipMid,
  gnaw_snap: gnawSnap,
  gnaw_release: gnawRelease,
  trapped_strain: trappedStrain,
  trapped_jolt: trappedJolt,
  rescue_slip: rescueSlip,
  rescue_nuzzle: rescueNuzzle,
  groom,
  shake_off: shakeOff,
  tense_idle: tenseIdle,
} satisfies Record<string, ClipDef>;

export type ClipName = keyof typeof CLIPS;
export const CLIP_NAMES = Object.keys(CLIPS) as ClipName[];

/** Tail rest poses for still poses that are not clips (the sleeping pups' curl, P2-051 verifier note). */
export const TAIL_POSES = {
  /** Asleep: the tail curls round the body on the floor and holds there. */
  sleep: { lift: -0.25, yaw: 0, curlYaw: 0.26, curlPitch: 0, stiffness: 3 },
  /** Stirred: still curled, a little looser. */
  stirred: { lift: -0.15, yaw: 0, curlYaw: 0.17, curlPitch: 0, stiffness: 2 },
} satisfies Record<string, Required<TailPose>>;
