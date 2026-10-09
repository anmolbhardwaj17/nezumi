/**
 * Rear up (P2-056, GAME.md "Player verbs" and "Rat anatomy"): the rat stands on its hind legs to look over things,
 * nose twitching. Quiet, but a guard sees it 1.3x as easily (`REARED_MULT` in ai/tuning.ts).
 *
 * Input (GAME.md input rule, touch friendly): hold `rear` to stand up; a tap (released within `tap` s) keeps the rat up
 * until it moves or `rear` is pressed again, so no long hold is ever needed. Any move input drops it at once (the pose
 * fades out in `CLIPS.rear_up.fadeOut`, under 0.2 s); after that a fresh press is needed. Only on the ground (not in
 * the air, climbing, squeezing, hiding or gnawing). Pure: the player feeds it one fixed step at a time.
 */
export const REAR = {
  /** A press released within this many seconds latches the rat up (tap to toggle). */
  tap: 0.25,
  /** Move stick length that drops the rat out of it. */
  moveDrop: 0.3,
  /** Eye height targets (GAME.md): from about 0.055 m standing to 0.15 m or more within `riseTime` s. */
  eyeHeight: 0.15,
  riseTime: 0.35,
  /** Nose twitch while reared (Hz, GAME.md 6 to 10). */
  twitchHz: 8,
} as const;

export interface RearState {
  /** Standing on the hind legs now. */
  up: boolean;
  /** Up after a tap: stays up with the button released. */
  latched: boolean;
  /** Seconds the button has been held since it went up. */
  held: number;
  /** Dropped by moving (or blocked): waits for the button to be let go before it can rise again. */
  blocked: boolean;
  /** The button as seen last step (for a clean press edge, whatever the frame rate). */
  wasDown: boolean;
}

export const newRear = (): RearState => ({ up: false, latched: false, held: 0, blocked: false, wasDown: false });

export interface RearInput {
  /** The `rear` action is held. */
  down: boolean;
  /** Length of the move stick (0 to 1). */
  move: number;
  /** The rat may rear here (on the ground, not in a verb that owns the body). */
  can: boolean;
}

/** One fixed step of the rear up state. Returns a new state. */
export function stepRear(s: RearState, inp: RearInput, dt: number): RearState {
  const pressed = inp.down && !s.wasDown;
  let { up, latched, held, blocked } = s;
  if (!inp.down) blocked = false;
  if (!inp.can || inp.move > REAR.moveDrop) {
    // Moving (or leaving the ground) drops it at once; holding the button on does not bring it back.
    if (up || inp.down) blocked = inp.down;
    return { up: false, latched: false, held: 0, blocked, wasDown: inp.down };
  }
  if (pressed && !blocked) {
    if (latched) {
      up = false;
      latched = false;
      blocked = true;
    } else {
      up = true;
      held = 0;
    }
  } else if (up && inp.down) {
    held += dt;
  } else if (up && !inp.down && !latched) {
    // Let go: a short tap keeps it up, a hold ends.
    if (held < REAR.tap) latched = true;
    else up = false;
  }
  return { up, latched, held, blocked, wasDown: inp.down };
}
