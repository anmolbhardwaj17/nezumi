/**
 * Movement presets (TECH.md "Movement presets", decisions.md 2026-10-09 "Weighty movement presets", P2-101). Plain data:
 * one object per preset with the same keys. Snappy is the 2026-10-08 tuning exactly (the numbers that used to sit in
 * `MOVE` and `CAM_FEEL`); Weighty and Balanced are the heavier, grounded feel. Numbers that are the same in every preset
 * stay in `moveTuning.ts` (`MOVE`, `CAM_FEEL`, `LANDING`).
 *
 * Read the active preset through `activeMove()` (moveTuning.ts) every step, never cache it: the Controls setting, the
 * debug tuning panel and `debug.region('movePreset')` change it live. The target ranges are the `w_`, `b_` and `s_` rows
 * of `harness/verify/move_targets.json`. Change a number here, in TECH.md and in the targets file together, with a
 * decisions.md line.
 *
 * Keys under `body` and `cam` that nothing reads yet are the inputs of the tasks that build that behaviour (body weight
 * P2-103, air P2-104, camera weight P2-105); they are here so every preset has the full table from the start.
 *
 * Units: meters, seconds, degrees where the key says so (TECH.md quotes turn rates in deg/s).
 */

export type MovePresetName = 'weighty' | 'balanced' | 'snappy';
export const MOVE_PRESET_NAMES: readonly MovePresetName[] = ['weighty', 'balanced', 'snappy'];
/**
 * The preset a new player gets: Weighty since P2-106 (it was Snappy in code while the weighty movement block was built).
 * A settings file that never picked a feel follows it (`movementFeelPicked`, settings.ts).
 */
export const DEFAULT_MOVE_PRESET: MovePresetName = 'weighty';

export interface MovePreset {
  ground: {
    /**
     * 0: the velocity follows the stick (Snappy, the 2026-10-08 rules: `stepVelocity` on the ground, the body turns at
     * `turn.rate`). 1: the rat runs where it faces: S curve momentum, skid stops, turning arcs, pivots and skid-turns,
     * turning in place (`stepGround`, P2-102).
     */
    facing: number;
    /** Exponential speed up (s, time constant at walk and at sprint): Snappy's ground, and every preset's air. */
    tauWalk: number;
    tauSprint: number;
    /** Straight line slow down (m/s2): Snappy's ground skid (the air brake is `air.brake`). */
    brake: number;
    /** facing 1: S curve speed up, time to 90% of walk and of sprint speed from standstill (s). */
    t90Walk: number;
    t90Sprint: number;
    /** facing 1: slowing down at `stopBrake + stopBrakeK x speed` (m/s2): a short slide from a walk, a longer skid from a sprint. */
    stopBrake: number;
    stopBrakeK: number;
    /** facing 1: a sneak stops at this brake (m/s2), precise in every preset. */
    sneakBrake: number;
    /** facing 1: sideways and backward slip (the body turned off its velocity) dies at this friction (m/s2): the skid. */
    grip: number;
  };
  turn: {
    /** facing 0: the body turns toward the stick at this rate (rad/s). */
    rate: number;
    /** facing 1: body yaw rate (deg/s) standing, at walk speed and at sprint speed, linear in speed between them. */
    stand: number;
    walk: number;
    sprint: number;
    /** facing 1: most body yaw in one 60 Hz sim step (deg): never an instant flip. */
    maxStep: number;
    /** facing 1: the stick this far (deg) off the heading is a reversal: a skid-turn from `skidSpeed` m/s, a pivot from `pivotSpeed`. */
    reverse: number;
    skidSpeed: number;
    pivotSpeed: number;
    /** Skid-turn: the body swings round at `skidRate` deg/s while the rat slides on; it pushes off once within `skidPush` deg of the stick. */
    skidRate: number;
    skidPush: number;
    /** Skid-turn: the slide bends round with the body by this share of its swing (the path is a U, not a line). */
    skidDrag: number;
    /** Pivot: the body swings round at `pivotRate` deg/s, the root stops at `pivotBrake` m/s2, push off within `pivotPush` deg. */
    pivotRate: number;
    pivotBrake: number;
    pivotPush: number;
    /** Turn in place: under `inPlaceSpeed` m/s with the stick more than `inPlace` deg off the facing; it moves once within `inPlaceGo` deg. */
    inPlaceSpeed: number;
    inPlace: number;
    inPlaceGo: number;
  };
  air: {
    /**
     * Air acceleration as a share of the ground one (`stepVelocity`: the speed up time constant is divided by it). The
     * measured row (`air_accel_ratio`, time to half a walk on the ground over that in the air) is about 1.4x this on the
     * facing presets, whose ground start is an S curve.
     */
    control: number;
    /**
     * Air braking (m/s2): a stick turned more than 90 degrees off the flight (a reverse) moves the velocity toward it at
     * this rate (P2-104 committed jumps: a full reverse from a walk flips in `1.1 / brake` s, from a sprint `2.6 / brake`).
     * Snappy's is its ground brake times `control`, as it always was.
     */
    brake: number;
    /**
     * Facing presets: the body turns toward the stick in the air at this share of its ground rate for the speed
     * (P2-104: a committed jump mostly keeps facing along its flight; the landing's pivot or skid-turn does the rest).
     * Snappy turns at `turn.rate` everywhere (unused there).
     */
    turn: number;
  };
  /** Body weight (P2-103, `bodyWeight.ts`; the rules in TECH.md "Movement presets", "Body weight"). */
  body: {
    /** Ground jump gather (sim steps from the press to take off) and the hips drop it reaches (mm). */
    gatherSteps: number;
    jumpGatherMm: number;
    /** Hips drop in the first 0.1 s of a walk start (mm). */
    runGatherMm: number;
    /** Bank into a full stick turn at sprint and at walk (deg), and the hips' lag behind the shoulders (time constant, s). */
    bankSprint: number;
    bankWalk: number;
    bankLag: number;
    /** Lean forward in a sprint start, back in a sprint skid (deg). */
    leanAccel: number;
    leanBrake: number;
    /** Landing recovery after a 0.4 m drop: speed capped at 60% for this long (s). */
    landRecover: number;
    /** Squash depth at a 0.5 m drop over that at 0.2 m. */
    squashRatio: number;
    /** Follow-through on a hard slow down: the tail flicks up and the ears tip forward by about this much at a sprint stop (deg). */
    tailFlick: number;
    earFlick: number;
  };
  cam: {
    /** Fast run pull back (arm and FOV) ease in and out time constants (s). */
    pullTauIn: number;
    pullTauOut: number;
    /** Horizontal follow lag spring time constant (s), velocity fed forward (P2-105 reads it; 0 is rigid). */
    lag: number;
    /** Shake strengths (0 to 1, about 1.2 degrees at 1): hard landing, roll landing (P2-105), an impact (P2-105). */
    shakeHard: number;
    shakeRoll: number;
    shakeImpact: number;
  };
}

const LN10 = Math.log(10);
const RAD = 180 / Math.PI;

/** The 2026-10-08 tuning, number for number (moveTuning.test.ts checks it against a frozen copy of the old table). */
const SNAPPY: MovePreset = {
  ground: { facing: 0, tauWalk: 0.05, tauSprint: 0.125, brake: 22, t90Walk: 0.12, t90Sprint: 0.3, stopBrake: 22, stopBrakeK: 0, sneakBrake: 22, grip: 22 },
  turn: {
    rate: 14,
    stand: 14 * RAD,
    walk: 14 * RAD,
    sprint: 14 * RAD,
    maxStep: 15,
    reverse: 135,
    skidSpeed: 1.6,
    pivotSpeed: 0.5,
    skidRate: 14 * RAD,
    skidPush: 90,
    skidDrag: 0,
    pivotRate: 14 * RAD,
    pivotBrake: 22,
    pivotPush: 90,
    inPlaceSpeed: 0.15,
    inPlace: 60,
    inPlaceGo: 45,
  },
  air: { control: 0.65, brake: 22 * 0.65, turn: 1 },
  // P2-069: a 1.8 mm hips dip on a walk start is Snappy's only body weight, so its first step shows (the next-frame rule).
  body: { gatherSteps: 0, jumpGatherMm: 0, runGatherMm: 1.8, bankSprint: 0, bankWalk: 0, bankLag: 0.02, leanAccel: 0, leanBrake: 0, landRecover: 0, squashRatio: 1, tailFlick: 0, earFlick: 0 },
  cam: { pullTauIn: 0.4 / LN10, pullTauOut: 0.6 / LN10, lag: 0, shakeHard: 0.5, shakeRoll: 0, shakeImpact: 0 },
};

/** Weighty (Anmol 2026-10-09): Uncharted, Assassin's Creed, GTA. Targets in TECH.md "Movement presets", Weighty column. */
const WEIGHTY: MovePreset = {
  ground: { facing: 1, tauWalk: 0.152, tauSprint: 0.27, brake: 11, t90Walk: 0.35, t90Sprint: 0.6, stopBrake: 3.32, stopBrakeK: 3.5, sneakBrake: 22, grip: 11.3 },
  turn: {
    rate: 330 / RAD,
    stand: 330,
    walk: 300,
    sprint: 180,
    maxStep: 12,
    reverse: 135,
    skidSpeed: 1.6,
    pivotSpeed: 0.5,
    skidRate: 480,
    skidPush: 35,
    skidDrag: 0.35,
    pivotRate: 600,
    pivotBrake: 14,
    pivotPush: 45,
    inPlaceSpeed: 0.15,
    inPlace: 60,
    inPlaceGo: 45,
  },
  air: { control: 0.21, brake: 2.55, turn: 0.35 },
  body: { gatherSteps: 3, jumpGatherMm: 5.5, runGatherMm: 3.5, bankSprint: 18, bankWalk: 9, bankLag: 0.06, leanAccel: 7.5, leanBrake: 9, landRecover: 0.076, squashRatio: 1.8, tailFlick: 13, earFlick: 8 },
  cam: { pullTauIn: 0.7 / LN10, pullTauOut: 0.8 / LN10, lag: 0.1, shakeHard: 0.95, shakeRoll: 0.37, shakeImpact: 0.45 },
};

/** Balanced: between the two (TECH.md "Movement presets", Balanced column). */
const BALANCED: MovePreset = {
  ground: { facing: 1, tauWalk: 0.096, tauSprint: 0.196, brake: 16, t90Walk: 0.22, t90Sprint: 0.43, stopBrake: 5.35, stopBrakeK: 4, sneakBrake: 22, grip: 18.8 },
  turn: {
    rate: 540 / RAD,
    stand: 540,
    walk: 480,
    sprint: 300,
    maxStep: 15,
    reverse: 135,
    skidSpeed: 1.6,
    pivotSpeed: 0.5,
    skidRate: 700,
    skidPush: 35,
    skidDrag: 0.35,
    pivotRate: 850,
    pivotBrake: 18,
    pivotPush: 45,
    inPlaceSpeed: 0.15,
    inPlace: 60,
    inPlaceGo: 45,
  },
  air: { control: 0.39, brake: 3.57, turn: 0.6 },
  body: { gatherSteps: 2, jumpGatherMm: 2.5, runGatherMm: 2, bankSprint: 11, bankWalk: 5.5, bankLag: 0.035, leanAccel: 4.5, leanBrake: 5, landRecover: 0.045, squashRatio: 1.4, tailFlick: 9.5, earFlick: 5 },
  cam: { pullTauIn: 0.55 / LN10, pullTauOut: 0.7 / LN10, lag: 0.06, shakeHard: 0.75, shakeRoll: 0.25, shakeImpact: 0.33 },
};

export const MOVE_PRESETS: Readonly<Record<MovePresetName, Readonly<MovePreset>>> = { weighty: WEIGHTY, balanced: BALANCED, snappy: SNAPPY };

export const isMovePresetName = (v: unknown): v is MovePresetName => (MOVE_PRESET_NAMES as readonly unknown[]).includes(v);

/** A deep copy (presets are two levels of plain numbers). */
export function clonePreset(p: Readonly<MovePreset>): MovePreset {
  const out = {} as Record<string, Record<string, number>>;
  for (const [g, v] of Object.entries(p)) out[g] = { ...(v as Record<string, number>) };
  return out as unknown as MovePreset;
}

/** Every value as `group.key` paths, in table order (the tuning panel's rows, `region('movePreset', {get})`). */
export function flattenPreset(p: Readonly<MovePreset>): Array<[string, number]> {
  const out: Array<[string, number]> = [];
  for (const [g, v] of Object.entries(p)) for (const [k, n] of Object.entries(v as Record<string, number>)) out.push([`${g}.${k}`, n]);
  return out;
}

/** Sets `group.key` on a preset; false when the path is not a number key of the table or the value is not finite. */
export function setPresetValue(p: MovePreset, path: string, value: number): boolean {
  const [g, k, extra] = path.split('.');
  if (!g || !k || extra !== undefined || !Number.isFinite(value)) return false;
  const grp = (p as unknown as Record<string, Record<string, number>>)[g];
  if (!grp || typeof grp[k] !== 'number') return false;
  grp[k] = value;
  return true;
}
