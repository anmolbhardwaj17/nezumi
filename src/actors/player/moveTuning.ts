/**
 * The one movement tuning table (TECH.md "Movement feel", P2-057 and P2-058). Plain data: the player controller, the
 * landing rules, the tests and the docs read these numbers; `harness/verify/move_targets.json` holds the target ranges
 * the `move_feel` scenario measures them against. Change a number here, in TECH.md and in the targets file together,
 * with a decisions.md line.
 *
 * Units: meters, seconds, Haru at scale 1 (one body length is 0.2 m).
 */
export const MOVE = {
  /** Top ground speeds (m/s): sneak, trot, bounding gallop (13 BL/s). */
  speed: { sneak: 0.45, walk: 1.1, sprint: 2.6 },
  /** All speeds while something is held in the mouth. */
  carryMul: 0.8,
  /** How fast the body turns toward the stick direction (rad/s). */
  turnRate: 14,
  ground: {
    /**
     * Speeding up: the velocity eases toward the stick velocity with this time constant (s). 90% of a walk in about
     * 0.12 s and of a gallop in about 0.30 s (the time constant follows the target speed between the two).
     */
    tauWalk: 0.05,
    tauSprint: 0.125,
    /** Slowing down, stopping and turning more than 90 degrees: a straight line deceleration (m/s2): a 0.15 m skid from a gallop. */
    brake: 22,
  },
  air: {
    /** Air acceleration and braking as a share of the ground ones (TECH.md: at least 60%). */
    control: 0.65,
    /** With the stick let go in the air the rat keeps its momentum, slowed only by this (m/s2). */
    drag: 1.2,
  },
  jump: {
    /** Take off speed (m/s) and gravity while the button is held (m/s2): a full jump tops out 0.50 m up 0.30 s later. */
    v0: 3.36,
    rise: 10.8,
    /**
     * Letting go while still rising (before `holdFull`): the rising speed drops to `cutKeep` of itself, but never so far
     * that the jump ends under `tapApex`, then `cut` gravity takes it to the top. A tap (0.08 s or less) is a 0.2 m hop.
     */
    cutKeep: 0.4,
    cut: 30,
    tapApex: 0.215,
    /** Held this long (s) or more is a full jump: letting go later changes nothing. */
    holdFull: 0.25,
    /**
     * Falling gravity (m/s2) and terminal fall speed (m/s). 40 (P2-057 attempt 2, was 32): a sprint jump flies 1.26 m,
     * one 60 Hz step of margin under the 1.3 m long jump cap (32 flew 1.2999 m).
     */
    fall: 40,
    terminal: 9,
  },
  /** Double jump: once per air time, after `minAir` s of air, a forward flip that adds about 0.25 m above where it was pressed. */
  double: { v: 3.75, rise: 26, minAir: 0.1, flip: 0.35, noise: 0.4 },
  /** A jump pressed this long after walking off an edge is still a ground jump (s). */
  coyote: 0.12,
  /** A jump pressed this long before landing jumps on the landing frame (s). */
  buffer: 0.15,
  /** Other rising (a jump off a climbable, a hop down from a hang): the old 9.81 feel until those moves are retuned (P2-060). */
  otherRise: 10.8,
  /** `state().player.speedFx` (0 to 1): 0 at `from` m/s, 1 at `full` m/s and above, eased with `tau` s. */
  speedFx: { from: 1.4, full: 2.2, tau: 0.12 },
} as const;

/**
 * Landings and falls (TECH.md "Landings and falls", P2-058). Fall height is the highest point since the rat last had
 * support minus the landing height. Band edges allow `edgeTol` for the capsule's skin (a 2.5 m drop measures 2.5 m).
 */
export const LANDING = {
  /** Under this: a normal landing (the additive squash pose). */
  roll: 0.6,
  /** Up to this: a roll when moving, a crouch when slower. Above: a hard landing. */
  hard: 2.5,
  /** Above this: knocked out (restart at the last checkpoint). */
  knockout: 6.0,
  edgeTol: 0.005,
  /** Horizontal speed (m/s) at touch down from which a 0.6 to 2.5 m landing is a roll. */
  rollSpeed: 0.6,
  /** The roll: how long (s) and the share of the touch down speed it carries (TECH.md: at least 80%). */
  rollTime: 0.3,
  rollKeep: 0.9,
  /** Crouch landing: movement at `crouchMul` for `crouchTime` s. */
  crouchTime: 0.15,
  crouchMul: 0.3,
  /** Hard landing: no move, no jump for this long (s); the camera shakes (off with the camera shake setting). */
  stun: 0.7,
  shake: 0.5,
  /** Knocked out: the rat lies still this long (s, sim) before the restart. */
  knockoutHold: 1.2,
  /** Landing noise multipliers by kind; sneak held on landing is a soft landing (x0.6, stacks with the roll). */
  noise: { normal: 1, roll: 0.7, crouch: 1, hard: 1.5, knockout: 0 },
  soft: 0.6,
} as const;

export type LandingKind = 'normal' | 'roll' | 'crouch' | 'hard' | 'knockout';
