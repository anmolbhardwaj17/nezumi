/**
 * Pose keyframe clips for the rat rig (P2-053, TECH.md "Rat rig"). Poses are written in code as named bone rotations on
 * the P2-051 skeleton plus a root offset and a root rotation; clips are keyframe lists with easing. The `ClipPlayer`
 * crossfades clips and layers them over the procedural gait with bone masks; the head look at runs last.
 *
 * Conventions (same as the gait, `gait.ts`): radians, euler order YXZ, local to each bone's rest frame (the rest rig has
 * identity rotations, so x is pitch about the rat's left axis, y yaw, z roll). Positive x tips the nose down on the body
 * and swings a leg's far end backward. Offsets are meters in rig space before the model scale, +z forward, +y up.
 */

export type Rot = readonly [number, number, number];
export type V3 = readonly [number, number, number];

/** The three bone masks: spine plus legs (with the root), head and neck (with the ears and jaw), tail (its rest shape). */
export type BoneGroup = 'body' | 'head' | 'tail';
export const BONE_GROUPS: readonly BoneGroup[] = ['body', 'head', 'tail'];

/** Tail rest shape, fed to the verlet chain (the tail bones themselves are always written by the sim). */
export interface TailPose {
  /** Same meaning as the gait's `tailLift` and `tailYaw`. */
  lift?: number;
  yaw?: number;
  /** Extra bend per tail bone (rad): pitch up (+) or down, yaw to the rat's left (+). A curl round the body is a yaw curl. */
  curlPitch?: number;
  curlYaw?: number;
  /** Multiplies the verlet pull toward the rest shape (1 = the loose default; 3 holds a curl while asleep). */
  stiffness?: number;
}

export interface PoseDef {
  /**
   * Bone rotations by bone name. Shorthands: a limb or ear name without L/R (`thigh`, `shin`, `foot`, `toes`, `shoulder`,
   * `upperArm`, `forearm`, `paw`, `ear`) sets both sides, mirrored (y and z negated on the right); `spine` spreads evenly
   * over the whole spine chain, `lumbar` over its back half and `chest` over its front half (added together),
   * `gaitChest` with the gait adapter's chest shares; `head`
   * spreads over neck0, neck1 and the skull (HEAD_SHARES). An explicit name (`thighL`, `spine3`) wins over a shorthand.
   * A hind foot left out is kept flat on the floor (it cancels the hips, thigh and shin pitch).
   */
  bones?: Readonly<Record<string, Rot>>;
  /** Hips offset (m, rig space) from the standing height. */
  offset?: V3;
  /** Rotation of the whole body about the clip pivot (euler YXZ); may run past 2 PI across keys (a flip). */
  root?: Rot;
  tail?: TailPose;
  /** Whisker fan 0..1 (the gait's `whisker`). */
  whisker?: number;
  /**
   * Plant the legs (override poses): the planar solver (`plant.ts`) sets the leg pitches so the wrists and heels stay
   * where they stand (moved by `reachFront` / `reachHind` m), hands and hind feet flat. Splay (roll) is kept.
   */
  plant?: { front?: boolean; hind?: boolean; reachFront?: number | readonly [number, number]; reachHind?: number | readonly [number, number]; frontAt?: readonly [number, number] | readonly [readonly [number, number], readonly [number, number]]; frontPitch?: number };
}

export type EaseName = 'linear' | 'in' | 'out' | 'inOut' | 'hold';

export interface ClipKey {
  /** Time in seconds from the clip start. */
  t: number;
  pose: PoseDef;
  /** Easing of the segment that ENDS at this key (default inOut). */
  ease?: EaseName;
  /** Easing of the root rotation over that segment (default `ease`): a flip spins smoothly while the limbs move linearly. */
  rootEase?: EaseName;
}

export type ClipMode = 'override' | 'additive';

export interface ClipDef {
  name: string;
  /** Keys sorted by time; the first at 0, the last at the clip duration. */
  keys: readonly ClipKey[];
  /** `override` replaces the masked bones (crossfaded by weight); `additive` rotates on top (squash and flinch). */
  mode: ClipMode;
  /** Mask weight per group (default 1 each). A group at 0 keeps the gait (and the look at) for those bones. */
  mask?: Partial<Record<BoneGroup, number>>;
  /** After the end: `once` fades back out by itself (over `fadeOut`), `hold` keeps the last key, `loop` wraps. */
  end: 'once' | 'hold' | 'loop';
  /** Crossfade in and out times (s), 0.06 to 0.2 for override clips. Additive clips start and end at zero, so 0 is fine. */
  fadeIn: number;
  fadeOut: number;
  /**
   * Use exactly `fadeIn` and `fadeOut`, never the longer distance aware fades (P2-057): the flip and the roll spin the
   * root through half a turn in a third of a second, so a long fade either never reaches full weight or blends a spin
   * back the short way. Their first and last keys are authored close to the gait they start from and end in.
   */
  fixedFade?: boolean;
  /** Pivot of the root rotation (rig space, m): the body centre for a flip or a roll. */
  pivot?: V3;
  /** Frames with the paws on the floor (for the ground check): true, false, or a time range [from, to] in seconds. */
  grounded: boolean | readonly [number, number];
  /** How much the head look at may turn the head while this clip plays (default 1; 0 during a flip). */
  look?: number;
  /** One line for docs and the lab. */
  note: string;
  /** Rat lab staging: a prop and a feet path so stills and sequences read (a ledge to hang on, a cord, a wall). */
  lab?: ClipLab;
}

export interface ClipLab {
  prop?: 'ledge' | 'cord' | 'wall' | 'wheel';
  /** Gait state under the clip in the lab (what drives the groups the clip masks out); default idle. */
  state?: 'idle' | 'climb' | 'air';
  /** Feet position (rig space, m) over the clip, from t in seconds. Default: standing still at the origin. */
  feet?: (t: number) => V3;
  /** Camera look height added to the view (m) for clips that rise (rear up, hang). */
  lift?: number;
  /** Camera distance multiplier for the lab views (default 1.25). */
  zoom?: number;
  /** Swing the whole rat about a pivot over the feet (rig space y, z) like a pendulum: amp (rad) times sin(2 PI t / period). */
  pendulum?: { pivot: readonly [number, number]; amp: number; period: number };
}
