/**
 * Sneak input. Held mode: sneaking while the button is down. Toggle mode (accessibility setting): each press flips it.
 * Switching the setting off always returns to the held state, so a stuck toggle cannot survive.
 */
export function nextSneak(prev: boolean, held: boolean, pressed: boolean, toggle: boolean): boolean {
  if (!toggle) return held;
  return pressed ? !prev : prev;
}
