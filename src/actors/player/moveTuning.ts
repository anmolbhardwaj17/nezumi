import { clonePreset, DEFAULT_MOVE_PRESET, flattenPreset, isMovePresetName, MOVE_PRESETS, setPresetValue, type MovePreset, type MovePresetName } from './movePresets';

/**
 * The one movement tuning table (TECH.md "Movement feel", P2-057 and P2-058). Plain data: the player controller, the
 * landing rules, the tests and the docs read these numbers; `harness/verify/move_targets.json` holds the target ranges
 * the `move_feel` scenario measures them against. Change a number here, in TECH.md and in the targets file together,
 * with a decisions.md line.
 *
 * Numbers that differ by movement preset (Weighty, Balanced, Snappy: ground ease and brake, turn rates, air control,
 * camera ease and shake, body weight) live in `movePresets.ts`; read the active one with `activeMove()`.
 *
 * Units: meters, seconds, Haru at scale 1 (one body length is 0.2 m).
 */
export const MOVE = {
  /** Top ground speeds (m/s): sneak, trot, bounding gallop (13 BL/s). */
  speed: { sneak: 0.45, walk: 1.1, sprint: 2.6 },
  /** All speeds while something is held in the mouth. */
  carryMul: 0.8,
  /**
   * The body turn of the verbs that face something on their own (a landing roll along its run, gnaw toward the bite
   * point), rad/s. The stick turn is per preset (`activeMove().turn`, movePresets.ts).
   */
  verbTurnRate: 14,
  air: {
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
  /** Other rising (a jump off a climbable, a kick back off a hang): the old 9.81 feel until those moves are retuned (P2-060). */
  otherRise: 10.8,
  /**
   * Ledges (P2-109, TECH.md "Traversal": Ledge grab, Pull up). The sense geometry (reach, wall distance) is `LEDGE` in
   * ledge.ts. `catch`: the feet ease from where the paws caught the edge to the hang in this long (s, no snap); `pull`:
   * the pull up (s, 21 sim steps, measured 0.35); `autoPull`: forward held this long pulls up; `shimmy` m/s along the edge;
   * a jump with the stick held away from the wall kicks back off it (`kickOut` m/s away, `kickUp` m/s up, about 0.15 m).
   */
  ledge: { catch: 0.08, pull: 0.34, autoPull: 0.18, shimmy: 0.3, kickOut: 1.0, kickUp: 1.8 },
  /**
   * Wall kick (P3-002, TECH.md "Traversal": Wall kick, Chimney; the same in every preset). In the air, touching a steep
   * (over 70 degrees), flat, non climbable wall (`senseWall`, wallKick.ts), a jump pressed within `window` s of the touch
   * pushes off it: `out` m/s away along the wall's normal and `up` m/s up, rising under `rise` m/s2 (then the fall
   * gravity): about 0.29 m above the kick point, landing about 0.6 m out (`rise` is the other rising jumps' 10.8, the most
   * that keeps the gain under 0.30 m; with less a 0.6 m chimney no longer chains). The body turns away from the wall and the
   * `wall_kick` clip plays. For `control` s after the kick the stick does not steer (the push off is committed, so a single
   * wall cannot be climbed by steering back to it), and the same wall is locked for `lock` s. A press while a kickable
   * wall is close ahead along the flight is kept for the kick (not spent on the double jump). The kick does not give the
   * double jump back. Its noise is `MOVE_NOISE.wallKick` (1.0 m) times the wall's surface.
   * P5-076 (jump button only): a press in the air is kept `buffer` s for a kick (a press up to 0.25 s before the touch
   * still kicks). In a `chimney` (two tall walls facing each other at most `width` m apart) a press darts to a wall at
   * `seek` m/s (the one the stick or the flight points at, else the nearer; only while the run along the walls is under
   * `axial` m/s) and each kick flies across to the other wall at `out` m/s however the stick is held: the stick only drifts
   * the rat along the walls, at most `steer` m/s (eased over `steerTau` s). A flight ends on the other wall, over its top,
   * or after `flight` s.
   * P5-078: a flight that ends with the feet over the top of the wall ahead lands on that top (`senseTopLand`): the rat goes
   * on across (at least `topSeek` m/s) until its centre is `topDepth` m past the face (half the top when that is thinner,
   * none under `topMin` m), then stops across and drops onto it; this lasts at most `topTime` s.
   * P5-082 (mashing jump): while a top landing runs, a press never kicks off the wall being landed on; landing from a flight
   * or a top landing spends the speed across and holds the rat for `hold` s: a jump then (buffered or new) goes straight up.
   */
  wallKick: {
    window: 0.15,
    out: 1.6,
    up: 2.6,
    rise: 10.8,
    lock: 0.35,
    control: 0.25,
    buffer: 0.25,
    chimney: { width: 0.62, seek: 1.6, axial: 0.5, steer: 0.3, steerTau: 0.15, flight: 0.8, topDepth: 0.08, topMin: 0.04, topSeek: 0.8, topTime: 0.6, hold: 0.3 },
  },
  /**
   * Balance lines (P2-061, TECH.md "Traversal", Balance line; the same in every preset). Snap onto a line landing within
   * `snapSide` m sideways and `snapUp` m above its top (walking onto it, up to `snapDown` below); speeds along it (m/s,
   * `accel` up and `brake` down, m/s2); the stick moves the rat while it is within `along` rad of the line, more than
   * that across for `across` s steps it off to that side (`stepOut` m/s out, `stepUp` m/s up) and the line is locked for
   * `lock` s; turning round on it at `turn` rad/s. Steps are `noise` of a footstep. The lean (rad, + left) follows the
   * stick across the line (`leanStick` per unit of stick across: 5 degrees at 45 degrees off), plus a `wobble` (rad) at
   * `wobbleHz`, eased with `leanTau` s.
   */
  balance: {
    snapSide: 0.07,
    snapUp: 0.05,
    snapDown: 0.02,
    walk: 0.8,
    sprint: 1.4,
    sneak: 0.35,
    accel: 3.2,
    brake: 5.0,
    along: (70 * Math.PI) / 180,
    across: 0.5,
    stepOut: 0.7,
    stepUp: 0.9,
    lock: 0.35,
    turn: 9,
    noise: 0.5,
    leanStick: (5 * Math.PI) / 180 / Math.SQRT1_2,
    wobble: (1 * Math.PI) / 180,
    wobbleHz: 0.9,
    leanTau: 0.15,
  },
  /**
   * Cord swing (P2-063, TECH.md "Traversal", Cord swing; the same in every preset). The rat is a pendulum hanging from
   * the cord's pivot (`actors/player/swing.ts`): its swing gravity `g` (m/s2, half the fall gravity: a 0.6 m cord swings
   * once in about 1.05 s), the pendulum length is the grip (pivot to paws) plus `bodyDrop` (the hanging body's middle).
   * Taken in the air when the body touches the cord within `grab` m; the paws hold between `dMin` from the pivot and
   * `endKeep` from the cord's end (the hind feet hold it lower down), eased onto the cord in `catch` s. Forward or back on
   * the stick along the swing pushes `pump` m/s2 while it agrees with the swing (or from still), up to an arc of `maxArc`;
   * `damp` (1/s) takes a 65 degree arc to 20 in 4 s with no input. Sprint climbs up the cord, sneak down (`climb` m/s);
   * sneak held at the bottom for `dropHold` s lets go. Jump lets go with the swing's velocity plus `releaseUp` m/s up; a
   * release higher than `releaseCap` rad on a side throws as from that angle (a press at the peak still flies across).
   * The cord is locked `lock` s after a release. A creak (`MOVE_NOISE.cordCreak`) on the grab and at every turn of an arc
   * over `creakArc` rad. The rat gets the swing's velocity from the run it grabbed with (along the swing).
   */
  swing: {
    g: 20,
    grab: 0.08,
    dMin: 0.12,
    endKeep: 0.1,
    bodyDrop: 0.06,
    catch: 0.1,
    pump: 3.1,
    maxArc: (65 * Math.PI) / 180,
    damp: 0.575,
    climb: 0.4,
    dropHold: 0.3,
    releaseUp: 1.0,
    releaseCap: (40 * Math.PI) / 180,
    lock: 0.35,
    creakArc: (15 * Math.PI) / 180,
  },
  /**
   * Thread-Line (P3-017, GAME.md "Chapter 2 systems"; the same in every preset). Hooks: a prompt for a hook within
   * `range` m of the paws (or its own reach), at least `minAbove` m over them, in front (the way to it within `front` rad
   * of the facing; one closer than `overhead` m across counts from any facing) and with a clear line. `gadget` fires the
   * line: it flies `fire` s, then Haru swings from the hook as on a cord (`MOVE.swing`), the line `lenMin` to `lenMax` m
   * long (a hook farther away reels him in at `reel` m/s; fired from the floor or a balance line it also lifts him `lift`
   * m up the line, so the swing's arc clears what he stood on); jump lets go with the swing rules, `gadget` drops off.
   * Zip lines: `gadget` with a line within `zip.reach` m across and `zip.up` m over the paws (under it, or standing on
   * its high end) hangs him `zip.thread` m under it (the paws to the line), pulled up at `reel`; he slides with the
   * slope's pull (`zip.g` times the sine) less `zip.drag`, at most `zip.max` m/s, and the line's last `zip.end` m drops
   * him off with the speed. Jump drops off with `MOVE.swing.releaseUp` m/s up, `gadget` without. Hanging, the body sways
   * along the slide (a pendulum under the moving loop, `zip.sway` damping 1/s).
   */
  thread: {
    range: 3.0,
    minAbove: 0.15,
    front: (70 * Math.PI) / 180,
    overhead: 0.3,
    fire: 0.15,
    lenMin: 0.4,
    lenMax: 2.0,
    reel: 4.0,
    lift: 0.3,
    zip: { reach: 0.35, up: 2.0, thread: 0.12, g: 9.81, drag: 0.35, max: 2.5, end: 0.25, sway: 3.0 },
    /**
     * P4-056 swing assist (Anmol 2026-10-27: the hook swing was too hard). On a Thread-Line hook any stick along the swing
     * of at least `stick` pumps with the swing's motion (a held stick never fights it). On a hook that names its landing
     * side (`HookPoint.land`), a jump is held until the swing's arc is at least `minArc` and it moves toward that side at
     * `aim` of its arc (at most `MOVE.swing.releaseCap`), then lets go there: a press at any time crosses. The prompt
     * (the jump glyph, "Let go") shows while a press would be honoured. A press held longer than `hold` s lets go at once.
     */
    assist: { stick: 0.25, minArc: (52 * Math.PI) / 180, aim: 0.85, hold: 4.0 },
    /**
     * P7-203 (Anmol 2026-11-10 playtest: on the hook he expected left and right steering): on a Thread-Line hook the stick
     * turns the swing's plane toward its own line (either way along it) at up to `rate` rad/s at full tilt, once the line
     * has caught, never more than `max` rad from the heading it caught on (the landing side stays the same side); a stick
     * under `stick`, or within `dead` rad of the plane, turns nothing. A solid in the way stops the turn with the swing.
     */
    steer: { stick: 0.3, rate: 0.8, max: 0.7, dead: 0.05 },
  },
  /**
   * Slides (P2-064, TECH.md "Traversal": Slide; the same in every preset). Down a gutter or rail the speed along it grows
   * with `g` times the slope's sine less `drag` times the speed squared (a 25 degree slide tends to 4.6 m/s: from a
   * standstill 2.5 m/s in 0.68 s; walked onto, the 2 m course gutter reaches the cap 1.5 m down), capped at `cap`. Sneak held brakes at `brakeDecel` m/s2 to `brake` m/s and holds it
   * there. The stick across leans the feet over a gutter's channel at `lean` m/s (none on a rail). The feet ease onto the
   * line in `catch` s. Off the low end onto the floor the run carries on and eases back to the stick's speed (at least a
   * walk) with `runOutTau` s for `runOut` s, so the run out is a run, never a landing.
   */
  slide: { g: 9.81, drag: 0.2, cap: 3.2, brake: 1.0, brakeDecel: 4.0, lean: 0.15, catch: 0.08, runOut: 0.3, runOutTau: 0.06 },
  /**
   * Spring launchers (P2-064, TECH.md "Traversal": Spring launcher; the same in every preset): a landing on the pad from
   * `minFall` m or more, or a jump pressed standing on it, throws the rat `apex` m up over the pad (rising under
   * `MOVE.otherRise`, falling under `jump.fall`) and the launcher's own throw along its direction (the distance where the
   * arc is back at the pad's height with the stick let go, the air drag counted). Air control is the normal one and the
   * double jump is there after.
   */
  launcher: { apex: 1.1, minFall: 0.15 },
  /**
   * P3-013 combat verbs (GAME.md "Chapter 2 systems": Dodge, Bite, Lunge; TECH.md "Combat"). The same in every preset.
   * Stamina is a share of the bar (15 of 100 is 0.15). Dodge and lunge dashes ease out (`dashSpeed`): the distance is exact
   * on open floor. Reach counts from the front of the 3 cm capsule (`jaw.front`) along the facing, at `jaw.height` over
   * the feet, a capsule of radius `jaw.r` (about where the drawn snout tip is: 0.156 m ahead of the feet).
   */
  combat: {
    /** `dodge`: a roll of `dist` m in `time` s along the stick (back with no stick), no damage for its first `invuln` s. */
    dodge: { time: 0.35, dist: 0.6, invuln: 0.25, stamina: 0.15, noise: 0.8, buffer: 0.15 },
    /** `attack` tap: the jaws snap `reach` m ahead between `hitFrom` and `hitTo` s; the rat is planted (speed x`slow`). */
    bite: { time: 0.3, hitFrom: 0.05, hitTo: 0.14, reach: 0.12, damage: 1, stagger: 0.4, noise: 0.3, slow: 0.25, knock: 2.3 },
    /**
     * P4-067 soft lock-on: a bite or a finisher locks onto the nearest rat target within `range` m and `cone` rad of the
     * facing (the jaws aim at it, the body turns at `turn` rad/s), and steps in toward it by up to `stepMax` m in `stepTime`
     * s (ease out) until its feet are `contact` m from the target's centre, so a bite at a circling rat lands.
     */
    lock: { range: 1.1, cone: 1.75, turn: 18, stepMax: 0.3, stepTime: 0.11, contact: 0.2 },
    /**
     * P4-067 bite combo: bites that land chain; an `attack` press in a bite (from its hit window on) is kept and bites again
     * as it ends. With `chain` bites landed in a row (each within `window` s of the last one's end), the next attack is the
     * finisher: a lunge at the locked rat (lunge stamina; without it, a bite). Holding `attack` through a bite also lunges as
     * the bite ends (`hold`).
     */
    combo: { chain: 2, window: 0.4, hold: true },
    /**
     * P4-067 perfect dodge: a dodge pressed when a rival's strike is due within `lead` s is perfect: slow motion (`slow` of the
     * speed for `slowFor` s of game time) and a counter window of `window` s after the roll (a counter lunge costs no stamina).
     */
    perfect: { lead: 0.16, window: 0.6, slow: 0.3, slowFor: 0.5 },
    /** P4-067 hit stop (s of game time, the whole world holds): a bite, a lunge, a finisher, and Haru bitten; P4-082 a blocked bite. */
    hitStop: { bite: 0.05, lunge: 0.08, finisher: 0.14, hurt: 0.05, block: 0.035 },
    /**
     * `attack` within `window` s after a dodge ends (or pressed during it), or while galloping (at least `gallop` m/s): a
     * dash bite of `dist` m in `dash` s, `damage` 2, knockback `knock` m/s on the target, `stamina` 0.3 (without it, a
     * bite). P4-067: a lunge that lands stuns a rat (`stagger` 1.0 s, was 0.6): the finisher window. A hit stops the dash (`hitRecover` s); a miss leaves the rat open for `missRecover` s at speed x`slow`. The dash
     * turns toward a rat target within `aimRange` m and `aimCone` rad of the facing.
     */
    lunge: { window: 0.3, dash: 0.3, dist: 0.7, damage: 2, knock: 1.4, stagger: 1.0, stamina: 0.3, gallop: 1.9, hitRecover: 0.2, missRecover: 0.5, slow: 0.3, noise: 0.8, aimRange: 1.0, aimCone: 0.6, turnRate: 14 },
    /**
     * P4-082 a braced rat's guard (rivals' `DOBU.guard`): bites and plain lunges on it are blocked; the combo's finisher lunge
     * or a counter breaks it, the guard soaking `breakSoak` of the lunge's damage.
     */
    guard: { breakSoak: 1 },
    jaw: { front: 0.03, height: 0.035, r: 0.025 },
    /** Attack does nothing while a human or a cat is within this (m) and nearer than any rat target (combat is vs rats only). */
    peaceRange: 1.2,
    /**
     * P3-037: attack does nothing unless a fight target is within this (m, feet to its body) or a fight is on: a stray click
     * or B in open ground makes no bite, no noise and spends no stamina (Chapter 1 stealth).
     */
    engageRange: 2.0,
  },
  /** `state().player.speedFx` (0 to 1): 0 at `from` m/s, 1 at `full` m/s and above, eased with `tau` s. */
  speedFx: { from: 1.4, full: 2.2, tau: 0.12 },
  /**
   * P4-012 swimming (GAME.md "Chapter 3 systems": Swimming; `swim.ts`). Water whose surface is more than `enter` m over the
   * floor under the feet floats the rat: the feet ride `float` m under the surface (the back at the waterline, the head up)
   * and follow it at up to `rise` m/s; it stands again where the floor comes within `stand` m of the surface. Speeds (m/s):
   * `speed`, `sprint` while the stamina lasts, `tired` at 0 stamina, times `MOVE.carryMul` with something in the mouth. The
   * speed eases to the stick's at `accel` (1/s), the body turns at `turn` rad/s. Stamina (a share of the bar a second):
   * `drain` while swimming, `sprintDrain` sprinting (instead, not on top), never refilled in the water; at 0 one health pip
   * every `pipEvery` s. No jumps: the rat climbs out onto an edge up to `climbOut` m (+`climbTol`) over the surface (a pull
   * up of `outTime` s) or grabs a climbable. A paddle stroke lasts `stroke` s at the swim speed (`strokeIdle` treading
   * water) and each stroke while moving (over `quiet` m/s) is a `noise` m splash on surface water.
   */
  swim: { enter: 0.08, stand: 0.065, float: 0.05, rise: 0.5, speed: 0.55, sprint: 0.8, tired: 0.3, accel: 3.5, turn: 5, drain: 0.06, sprintDrain: 0.15, pipEvery: 2, climbOut: 0.12, climbTol: 0.006, outTime: 0.42, stroke: 0.42, strokeIdle: 0.8, quiet: 0.12, noise: 0.6 },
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
  /** Hard landing: no move, no jump for this long (s); the camera shakes (`activeMove().cam.shakeHard`, off with the camera shake setting). */
  stun: 0.7,
  /** Knocked out: the rat lies still this long (s, sim) before the restart. */
  knockoutHold: 1.2,
  /** Landing noise multipliers by kind; sneak held on landing is a soft landing (x0.6, stacks with the roll). */
  noise: { normal: 1, roll: 0.7, crouch: 1, hard: 1.5, knockout: 0 },
  soft: 0.6,
} as const;

export type LandingKind = 'normal' | 'roll' | 'crouch' | 'hard' | 'knockout';

/**
 * Camera shake (P2-105, TECH.md "Camera weight"): rotation only, strengths 0 to 1 (about 1.2 degrees at 1, `CAMERA.shake`),
 * per preset in `cam`. Landings: hard gets `shakeHard`; a roll or crouch landing gets `shakeRoll`, eased in from no shake
 * at `from` m of fall to all of it at the hard edge (so landings under 1.0 m never shake). Impacts (a stomp's contact, a
 * hit on the rat, a heavy knock from a prop) within `range` m get `shakeImpact`, `edge` less at the edge of the range; a
 * prop knock counts from `knockRadius` m of noise radius (a heavy prop, not a tipped cup).
 */
export const SHAKE = {
  from: 1.0,
  range: 1.0,
  edge: 0.3,
  knockRadius: 4,
  /** P3-006: damage on the rat (a bite, gas, heat) shakes at least this much on every preset (about 0.6 degrees). */
  hurt: 0.5,
} as const;

/** Shake strength (0 to 1) for a landing of `kind` from `height` m with the preset's camera numbers. */
export function landingShake(kind: LandingKind, height: number, cam: { shakeHard: number; shakeRoll: number }): number {
  if (kind === 'hard') return cam.shakeHard;
  if (kind !== 'roll' && kind !== 'crouch') return 0;
  const t = Math.min(1, Math.max(0, (height - SHAKE.from) / (LANDING.hard - SHAKE.from)));
  return cam.shakeRoll * t * t * (3 - 2 * t);
}

/** Shake strength (0 to 1) for an impact `dist` m from the rat (0 out of range). */
export function impactShake(dist: number, cam: { shakeImpact: number }): number {
  if (!(dist <= SHAKE.range)) return 0;
  return cam.shakeImpact * (1 - SHAKE.edge * Math.max(0, dist) / SHAKE.range);
}

/**
 * Platformer follow camera (TECH.md "Camera (platformer follow)", P2-059; Anmol 2026-10-09 "Camera follow"; lens from the
 * 2026-10-08 "Tight spaces" decision). Read by `cameraFollow.ts` and `CameraRig`; the target ranges are the `cam_*` rows
 * of `harness/verify/move_targets.json`. The camera steps on the fixed sim step, so every number is the same at any
 * frame rate or time scale.
 */
export const CAM_FEEL = {
  /** Speeds (m/s) the walk and sprint camera numbers are pinned to (the MOVE top speeds). */
  walkSpeed: MOVE.speed.walk,
  sprintSpeed: MOVE.speed.sprint,
  /** Lookahead: the pivot leads the feet along the velocity, linear in speed (0.12 m at walk, 0.30 m at sprint), eased in with `tauIn` and out with `tauOut` (0.30 m to under 1 cm in 0.8 s). */
  lookahead: { walk: 0.12, sprint: 0.3, tauIn: 0.35, tauOut: 0.23, wallGap: 0.04 },
  /**
   * Vertical deadzone: the pivot base sits on the last support. In the air it moves only when the feet are more than
   * `above` m over it (tau `tauAbove`) or `below` m under it (tau `tauBelow`), and then it holds the band edge with the
   * vertical speed fed forward (no lag at a 9 m/s fall). On a new support it eases there with `tauLand` (90% in 0.5 s).
   * While supported, a change of the feet height of `slopeStep` m or less per step (a ramp, 0.7 m/s vertical) is followed
   * at once, so walking a ramp never leaves the pivot behind.
   * A drop (P2-092): once the feet in the air are `dropBelow` m under the support the rat left (a walk off a ledge, a fall
   * past an edge), the base follows them down at once (the fall speed fed forward, the last few cm closed with `tauDrop`)
   * instead of holding the `below` band, so the camera never stays up on the ledge looking across its top.
   */
  deadzone: { above: 0.6, below: 0.25, tauAbove: 0.15, tauBelow: 0.08, tauLand: 0.5 / Math.log(10), slopeStep: 0.012, dropBelow: 0.03, tauDrop: 0.04 },
  /**
   * Auto follow (Strong): after `idle` s without look input, moving faster than `minSpeed`, the yaw swings toward behind
   * the movement at up to `walkRate` deg/s at walk speed and `runRate` at sprint speed (from 0 at `minSpeed`, linear in
   * speed); the rate eases in and out with `rateTau` (never a snap) and closes the last part of the offset with `tau`.
   * Gentle uses `gentle` of the rates. Offsets past `flipHold` rad keep the side the swing started on (a rat that turns
   * round never makes the camera hunt between left and right).
   */
  follow: { idle: 1.5, minSpeed: 0.3, walkRate: 70, runRate: 150, gentle: 0.5, tau: 0.25, rateTau: 0.1, flipHold: 2.6 },
  /** Movement reference: a stick turned more than this (rad) from where it was when the direction started takes the current camera yaw again. */
  moveRelock: 0.6,
} as const;

// ---- The active movement preset (P2-101). Module state on purpose: the controller, the camera and the noise model read
// `activeMove()` on every step, so a change from the Controls page, the debug tuning panel or `region('movePreset')` is
// live on the next sim step without wiring an object through every system.

let activeName: MovePresetName = DEFAULT_MOVE_PRESET;
let active: MovePreset = clonePreset(MOVE_PRESETS[activeName]);
let edited = false;
const listeners = new Set<(name: MovePresetName) => void>();

/** The numbers of the active preset (with any live edits from the tuning panel). Read it every step, never keep it. */
export const activeMove = (): Readonly<MovePreset> => active;
export const movePresetName = (): MovePresetName => activeName;
/** True when the tuning panel or a script changed a value since the preset was picked. */
export const movePresetEdited = (): boolean => edited;

/** Picks a preset (its plain numbers, edits dropped). False for an unknown name. */
export function setMovePreset(name: unknown): boolean {
  if (!isMovePresetName(name)) return false;
  activeName = name;
  active = clonePreset(MOVE_PRESETS[name]);
  edited = false;
  for (const l of listeners) l(name);
  return true;
}

/** Changes one value of the active preset (`group.key`, for example `ground.t90Walk`); live on the next step. */
export function setMoveValue(path: string, value: number): boolean {
  const ok = setPresetValue(active, path, value);
  if (ok) {
    edited = true;
    for (const l of listeners) l(activeName);
  }
  return ok;
}

/** Every value of the active preset as `group.key` pairs. */
export const activeMoveValues = (): Array<[string, number]> => flattenPreset(active);

/** Called after a preset change or an edit (the tuning panel redraws). Returns the unsubscribe. */
export function onMovePreset(fn: (name: MovePresetName) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
