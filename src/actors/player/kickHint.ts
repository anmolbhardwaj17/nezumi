/**
 * P5-078 (decisions.md "2026-10-31 P5-078"): a one-time hint for a player who hops in a chimney and never kicks. In a
 * chimney (`senseChimney`, sensed every `sense` s on the floor and in the air) a jump off the floor starts a clock; when
 * `after` s pass with at least `hops` landings back on the floor and no wall kick, the hint is due (once per player, the
 * save keeps it to once ever: `eventsSeen` `hint:<id>`). A kick in a chimney means the player has it: no hint. Leaving
 * the chimney for `gone` s starts over. Pure state, stepped by `PlayerSystem`.
 */
export const KICK_HINT = {
  id: 'wall_kick_chain',
  text: 'Press {jump} again while in the air',
  /** Seconds from the first jump in the chimney with no kick. */
  after: 3,
  /** Landings back on the floor in that time. */
  hops: 1,
  /** Out of the chimney this long starts over (s). */
  gone: 1,
  /** The chimney is sensed this often (s). */
  sense: 0.1,
  /** How long the HUD shows it (sim s), or until the next kick. */
  show: 7,
} as const;

export interface KickHintState {
  /** Shown, or not needed any more (a kick in a chimney). */
  done: boolean;
  inChimney: boolean;
  /** Seconds since the first jump off the floor in this chimney, or null. */
  clock: number | null;
  /** Landings back on the floor since then. */
  hops: number;
  /** A jump off the floor in the chimney is in the air (its landing is a hop). */
  airborne: boolean;
  outT: number;
}

export function newKickHint(): KickHintState {
  return { done: false, inChimney: false, clock: null, hops: 0, airborne: false, outT: 0 };
}

/** A mode change of the player: `jump` (off the floor), `kick` (a wall kick), `land` (back on the floor). */
export function kickHintEvent(s: KickHintState, ev: 'jump' | 'kick' | 'land'): void {
  if (s.done) return;
  if (ev === 'kick') {
    if (s.inChimney || s.clock !== null) s.done = true;
    s.airborne = false;
    return;
  }
  if (ev === 'jump') {
    if (!s.inChimney) return;
    if (s.clock === null) {
      s.clock = 0;
      s.hops = 0;
    }
    s.airborne = true;
    return;
  }
  if (s.airborne && s.clock !== null) s.hops++;
  s.airborne = false;
}

/** One step: `inChimney` is the latest sense. True on the step the hint becomes due (once). */
export function kickHintStep(s: KickHintState, inChimney: boolean, dt: number): boolean {
  if (s.done) return false;
  s.inChimney = inChimney;
  s.outT = inChimney ? 0 : s.outT + dt;
  if (s.outT > KICK_HINT.gone) {
    s.clock = null;
    s.hops = 0;
    s.airborne = false;
  }
  if (s.clock === null) return false;
  s.clock += dt;
  if (s.clock >= KICK_HINT.after && s.hops >= KICK_HINT.hops && inChimney) {
    s.done = true;
    return true;
  }
  return false;
}
