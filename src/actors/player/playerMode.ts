/**
 * Player verb state machine. Pure: `nextMode(mode, sense)` returns the next mode and why, from a flat set of facts the
 * player system senses each fixed step (physics queries, input). All geometry lives elsewhere; this file only decides.
 *
 * Modes:
 *  - ground:  walking, sneaking, sprinting, standing (carry is a flag, not a mode)
 *  - air:     jumping or falling
 *  - hang:    holding a ledge by the forepaws after a jump
 *  - mantle:  pulling up over a ledge or the top of a climbable (timed)
 *  - climb:   on a tagged climbable surface
 *  - squeeze: moving through a tagged gap (flattened, driven along the gap)
 *  - gnaw:    sat up, chewing a gnawable (held)
 *  - hide:    tucked into a hide spot (hidden to the guards until the player moves or acts)
 *  - balance: on a balance line (a wire, rope, chopstick or pipe, P2-061), driven along it, never falling off
 *  - swing:   hanging from a cord (P2-063), a pendulum pumped with the stick; jump lets go. The Thread-Line's hook
 *             (P3-017) swings the same way from a line made at run time; `gadget` lets go of it.
 *  - zip:     hanging under a zip line by the Thread-Line (P3-017), sliding down it; jump or `gadget` drops off
 *  - slide:   riding down a gutter or rail (P2-064), driven along it; jump leaves with the ride's speed, the low end runs
 *             out onto the floor (or drops off it)
 *  - swim:    floating in water deeper than 0.08 m (P4-012), paddling; no jumps: it climbs out onto a low edge (the
 *             mantle), grabs a climbable, or stands up where the floor comes up under it
 *
 * Spring launchers (P2-064) are no mode: a landing on a pad or a jump pressed on one is a `launch` into the air.
 */
export type PlayerMode = 'ground' | 'air' | 'hang' | 'mantle' | 'climb' | 'squeeze' | 'gnaw' | 'hide' | 'balance' | 'swing' | 'zip' | 'slide' | 'swim';

export const PLAYER_MODES: readonly PlayerMode[] = ['ground', 'air', 'hang', 'mantle', 'climb', 'squeeze', 'gnaw', 'hide', 'balance', 'swing', 'zip', 'slide', 'swim'];

export interface ModeSense {
  /** Standing on something (with coyote time already folded in by the caller). */
  grounded: boolean;
  jumpPressed: boolean;
  gnawHeld: boolean;
  /** A gnawable is within reach and not yet chewed through. */
  gnawTarget: boolean;
  /** P6-051: the release beat of a rescue runs: the verb holds, the input waits. */
  gnawBeat: boolean;
  /** The mouth is full, so no gnawing. */
  carrying: boolean;
  /** A squeeze gap mouth is right here, the rat is pushing into it, and the rat fits (not a bulky carry, not too big). */
  squeezeEntry: boolean;
  /** A climbable is within reach and the rat is pushing into it. */
  climbEntry: boolean;
  /** Airborne with a ledge in the hands' reach and pushing toward it. */
  ledge: boolean;
  /** air: jump pressed (or buffered) and the double jump is available (once per air time, after its minimum air time). */
  airJump: boolean;
  /** air: jump pressed (or buffered) within the wall kick window of touching a kickable wall (P3-002). */
  wallKick: boolean;
  /** hang: the player wants up (jump or forward held a moment). */
  hangPull: boolean;
  /** hang: the player lets go (sneak). */
  hangDrop: boolean;
  /** hang: jump pressed with the stick held away from the wall (P2-109): a kick back off it. */
  hangKick: boolean;
  mantleDone: boolean;
  /** climb: at the top edge and pushing up. */
  climbTop: boolean;
  /** climb: at the bottom and pushing down. */
  climbBottom: boolean;
  squeezeDone: boolean;
  /** A hide spot was chosen with interact this step (and the mouth is not stuffed with something bulky). */
  hideEntry: boolean;
  /** hide: moving or any action asked for this step (see `leavesHide`). */
  hideLeave: boolean;
  /** ground, air: a balance line catches the feet (walked onto along it, or landed on it). */
  balanceEntry: boolean;
  /** balance: the stick has been held across the line long enough: step off to that side. */
  balanceOff: boolean;
  /** balance: walked off an end of the line. */
  balanceEnd: boolean;
  /** air: the body touches a swing cord (P2-063). */
  swingEntry: boolean;
  /** swing: sneak held at the bottom of the cord long enough: let go without a jump. */
  swingDrop: boolean;
  /** ground, air, balance (P3-017): the Thread-Line fired at a hook has reached it this step. */
  hookGrab: boolean;
  /** ground, air, balance (P3-017): the Thread-Line fired at a zip line has caught it this step. */
  zipGrab: boolean;
  /** swing on a Thread-Line hook, zip (P3-017): `gadget` pressed: let go of the line. */
  gadgetRelease: boolean;
  /** zip (P3-017): the slide reached the end of the line (or something solid stopped it). */
  zipEnd: boolean;
  /** ground, air (P2-064): a slide catches the feet (stepped onto moving downhill, or landed on). */
  slideEntry: boolean;
  /** slide: the low end was reached with a floor there (run out), or over a drop (`slideOff`). */
  slideEnd: boolean;
  slideOff: boolean;
  /** ground (a jump pressed on a pad), air (landed on a pad from high enough) (P2-064): a spring launcher fires. */
  launch: boolean;
  /** ground, air (P4-012): the feet are in water deep enough to float (an air rat once down at the float depth). */
  swimEntry: boolean;
  /** swim: the floor came up under the feet (shallow enough to stand). */
  swimFloor: boolean;
  /** swim: pushing into an edge low enough over the surface to climb out onto. */
  swimOut: boolean;
}

export type ModeReason =
  | 'stay'
  | 'jump'
  | 'fall'
  | 'land'
  /** Landing kinds other than the normal squash (P2-058): the player turns `land` into one of these from the fall height. */
  | 'land_roll'
  | 'land_crouch'
  | 'land_hard'
  | 'land_knockout'
  /** The double jump (P2-057): air to air. */
  | 'double_jump'
  /** A kick off a wall touched in the air (P3-002): air to air. */
  | 'wall_kick'
  | 'grab_ledge'
  | 'pull_up'
  | 'let_go'
  /** A jump from a hang with the stick held away from the wall: kicks back off it (P2-109). */
  | 'hang_jump'
  | 'mantle_done'
  | 'climb_start'
  | 'climb_top'
  | 'climb_bottom'
  | 'climb_jump'
  | 'squeeze_in'
  | 'squeeze_out'
  | 'gnaw_start'
  | 'gnaw_end'
  | 'hide_in'
  | 'hide_out'
  /** P2-061: onto a balance line (walked or landed), off its end, or stepped off it sideways. */
  | 'balance_on'
  | 'balance_end'
  | 'balance_off'
  /** P2-063: a cord grabbed in the air, a jump off it (the swing's velocity) and letting go at its bottom. */
  | 'swing_grab'
  | 'swing_jump'
  | 'swing_drop'
  /** P3-017 Thread-Line: onto a hook's line (from the ground, the air or a balance line) and letting go with `gadget`. */
  | 'hook_grab'
  | 'hook_release'
  /** P3-017 Thread-Line: under a zip line, a jump off it, `gadget` dropping off, and its end dropping the rat. */
  | 'zip_grab'
  | 'zip_jump'
  | 'zip_drop'
  | 'zip_end'
  /** P2-064: onto a slide, its low end onto the floor (the run out) or over a drop, and a spring launcher's throw. */
  | 'slide_on'
  | 'slide_end'
  | 'slide_off'
  | 'launch'
  /** P4-012: into the water (walked in or fell in), standing up in the shallows, and climbing out onto an edge. */
  | 'swim_in'
  | 'swim_stand'
  | 'swim_out';

export interface ModeResult {
  mode: PlayerMode;
  reason: ModeReason;
}

export const noSense = (): ModeSense => ({
  grounded: false,
  jumpPressed: false,
  gnawHeld: false,
  gnawTarget: false,
  gnawBeat: false,
  carrying: false,
  squeezeEntry: false,
  climbEntry: false,
  ledge: false,
  airJump: false,
  wallKick: false,
  hangPull: false,
  hangDrop: false,
  hangKick: false,
  mantleDone: false,
  climbTop: false,
  climbBottom: false,
  squeezeDone: false,
  hideEntry: false,
  hideLeave: false,
  balanceEntry: false,
  balanceOff: false,
  balanceEnd: false,
  swingEntry: false,
  swingDrop: false,
  hookGrab: false,
  zipGrab: false,
  gadgetRelease: false,
  zipEnd: false,
  slideEntry: false,
  slideEnd: false,
  slideOff: false,
  launch: false,
  swimEntry: false,
  swimFloor: false,
  swimOut: false,
});

const to = (mode: PlayerMode, reason: ModeReason): ModeResult => ({ mode, reason });

/** One decision. Priorities inside a mode are the order of the `if`s. */
export function nextMode(mode: PlayerMode, s: ModeSense): ModeResult {
  switch (mode) {
    case 'ground':
      if (s.hookGrab) return to('swing', 'hook_grab');
      if (s.zipGrab) return to('zip', 'zip_grab');
      if (s.swimEntry) return to('swim', 'swim_in');
      if (s.grounded && s.gnawHeld && s.gnawTarget && !s.carrying) return to('gnaw', 'gnaw_start');
      if (s.grounded && s.hideEntry) return to('hide', 'hide_in');
      if (s.grounded && s.squeezeEntry) return to('squeeze', 'squeeze_in');
      if (s.climbEntry) return to('climb', 'climb_start');
      if (s.balanceEntry) return to('balance', 'balance_on');
      if (s.slideEntry) return to('slide', 'slide_on');
      if (s.grounded && s.launch) return to('air', 'launch');
      if (s.grounded && s.jumpPressed) return to('air', 'jump');
      if (!s.grounded) return to('air', 'fall');
      return to('ground', 'stay');
    case 'air':
      if (s.hookGrab) return to('swing', 'hook_grab');
      if (s.zipGrab) return to('zip', 'zip_grab');
      if (s.climbEntry) return to('climb', 'climb_start');
      if (s.swimEntry) return to('swim', 'swim_in');
      if (s.swingEntry) return to('swing', 'swing_grab');
      if (s.ledge) return to('hang', 'grab_ledge');
      if (s.balanceEntry) return to('balance', 'balance_on');
      if (s.slideEntry) return to('slide', 'slide_on');
      if (s.grounded && s.launch) return to('air', 'launch');
      if (s.grounded) return to('ground', 'land');
      if (s.wallKick) return to('air', 'wall_kick');
      if (s.airJump) return to('air', 'double_jump');
      return to('air', 'stay');
    case 'hang':
      if (s.hangKick) return to('air', 'hang_jump');
      if (s.hangPull) return to('mantle', 'pull_up');
      if (s.hangDrop) return to('air', 'let_go');
      return to('hang', 'stay');
    case 'mantle':
      return s.mantleDone ? to('ground', 'mantle_done') : to('mantle', 'stay');
    case 'climb':
      if (s.jumpPressed) return to('air', 'climb_jump');
      if (s.climbTop) return to('mantle', 'climb_top');
      if (s.climbBottom) return to('ground', 'climb_bottom');
      return to('climb', 'stay');
    case 'squeeze':
      return s.squeezeDone ? to('ground', 'squeeze_out') : to('squeeze', 'stay');
    case 'hide':
      if (s.hideLeave) return to('ground', 'hide_out');
      if (!s.grounded) return to('air', 'fall');
      return to('hide', 'stay');
    case 'balance':
      if (s.hookGrab) return to('swing', 'hook_grab');
      if (s.zipGrab) return to('zip', 'zip_grab');
      if (s.jumpPressed) return to('air', 'jump');
      if (s.balanceOff) return to('air', 'balance_off');
      if (s.balanceEnd) return to('ground', 'balance_end');
      return to('balance', 'stay');
    case 'swing':
      if (s.jumpPressed) return to('air', 'swing_jump');
      if (s.swingDrop) return to('air', 'swing_drop');
      if (s.gadgetRelease) return to('air', 'hook_release');
      return to('swing', 'stay');
    case 'zip':
      if (s.jumpPressed) return to('air', 'zip_jump');
      if (s.gadgetRelease) return to('air', 'zip_drop');
      if (s.zipEnd) return to('air', 'zip_end');
      return to('zip', 'stay');
    case 'slide':
      if (s.jumpPressed) return to('air', 'jump');
      if (s.slideOff) return to('air', 'slide_off');
      if (s.slideEnd) return to('ground', 'slide_end');
      return to('slide', 'stay');
    case 'swim':
      // No jumps in the water (P4-012): a press does nothing.
      if (s.climbEntry) return to('climb', 'climb_start');
      if (s.swimOut) return to('mantle', 'swim_out');
      if (s.swimFloor) return to('ground', 'swim_stand');
      return to('swim', 'stay');
    case 'gnaw':
      if (s.gnawBeat && s.grounded) return to('gnaw', 'stay');
      if (!s.gnawHeld || !s.gnawTarget) return to('ground', 'gnaw_end');
      if (!s.grounded) return to('air', 'fall');
      return to('gnaw', 'stay');
  }
}
