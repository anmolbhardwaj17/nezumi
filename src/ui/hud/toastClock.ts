/**
 * P5-043: when a HUD toast ends. A toast names a game event (Caught, Seen with the capsule, Knocked out), so it stays up for
 * its time on BOTH clocks: the wall (a player at time scale 1, a bot run at scale 4 still sees it for its wall ms) and the sim
 * (a loaded page whose frames lag, or a script that holds the sim or takes a shot, never sees it end before the game moved on
 * that far). It ends only when both have passed. Without a sim clock: wall only.
 */
export interface ToastClock {
  /** Wall ms (performance.now) when the toast ends; 0 when none is up (or a debug hold dropped a gone one). */
  wallUntil: number;
  /** Sim seconds when the toast ends, or null without a sim clock. */
  simUntil: number | null;
}

export const NO_TOAST: ToastClock = { wallUntil: 0, simUntil: null };

/** The clock of a toast shown now for `ms`. */
export function toastStart(ms: number, wallNow: number, simNow: number | null): ToastClock {
  return { wallUntil: wallNow + ms, simUntil: simNow === null ? null : simNow + ms / 1000 };
}

/** Whether the toast's time has run out on both clocks. */
export function toastExpired(c: ToastClock, wallNow: number, simNow: number | null): boolean {
  if (wallNow < c.wallUntil) return false;
  if (c.simUntil !== null && simNow !== null && simNow < c.simUntil) return false;
  return true;
}

/**
 * Whether the toast element shows: up while its time runs, or held by the debug hold (`debugToastHold`) once one was shown
 * (`wallUntil > 0`).
 */
export function toastShows(c: ToastClock, wallNow: number, simNow: number | null, hold: boolean): boolean {
  return !toastExpired(c, wallNow, simNow) || (hold && c.wallUntil > 0);
}
