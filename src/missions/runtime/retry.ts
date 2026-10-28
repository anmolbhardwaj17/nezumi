/**
 * Caught flow rules (P2-113, GAME.md "Being caught"). A mission fail never opens the results screen: the catch plays, a
 * quick fade to black, the mission reloads at the last checkpoint with progress kept and a short toast names the reason.
 * Pure: the reason a fail carries to its toast text and to whether it counts as a catch (Times caught, a detection for the
 * grade). The timeline itself is `src/ui/retryFlow.ts`.
 */

export type FailKind = 'caught' | 'capsule_seen' | 'timer' | 'knockout' | 'pups_lost' | 'thief_lost' | 'tail_lost' | 'tail_seen' | 'water_took' | 'sign_early' | 'swept' | 'fell_off' | 'other';

/** The fail reason a debug mission or M04 uses when the rat is seen while it carries the capsule. */
export const CAPSULE_SEEN = 'capsule_seen';
/** P3-031: M16 fails when every pup of the group escort was taken by the exterminators (GAME.md "Chapter 2 systems"). */
export const PUPS_LOST = 'pups_lost';
/** P3-035: M20 fails when the thief got away in the chase (`thief:lost`): back at the chase's checkpoint. */
export const THIEF_LOST = 'thief_lost';
/**
 * P4-013: a tail's two fails (GAME.md "Chapter 3 systems", Tail a human; bus `tail:fail`, `mission:event` `tail_fail`): the meter
 * red for 5 s ("Lost him"), or the tailed man's meter reaching alert ("Seen"). Neither is a catch.
 */
export const TAIL_LOST = 'tail_lost';
export const TAIL_SEEN = 'tail_seen';
/**
 * P4-032: M28's flood clock ran out with pups still in the den (GAME.md "Chapter 3 systems", Rising water): "The water took
 * them". The flood timer's `failReason` (`TimerNode.failReason`); back at the last checkpoint with its water level.
 */
export const WATER_TOOK = 'water_took';
/**
 * P4-034: M30's neon sign came down before the white cat was under it (its stay gnawed too soon): "He was not under it",
 * back at the phase 3 checkpoint with the sign upright again (the region reloads).
 */
export const SIGN_EARLY = 'sign_early';
/**
 * P4-056 (Anmol 2026-10-27: no skipping the swings by walking the floor): the flooded alley floor between the arcade's back
 * landing and the vent is a gate in M05 and M18: a rat in it is swept back to the last checkpoint ("Swept away"). Not a catch.
 */
export const SWEPT = 'swept';
/** P4-056: M18's fall off a roof swing onto the arcade floor: back to the checkpoint before the swing ("Fell"). Not a catch. */
export const FELL_OFF = 'fell_off';
/** The reason of a knock out restart (a fall over 6 m or a kill volume, P2-058). */
export const KNOCKOUT = 'knockout';
/** P4-027: the flow's toast for a knock out by a fall over 6 m (a gust off a cable bridge); its reason stays `knockout`. */
export const FELL = 'Fell';

/** Timeline of the flow in ms of wall clock (the fade and the toast are UI; the catch hold lets the stomp or grab read). */
export const RETRY_TIMING = {
  /** The catch pose stays on screen before the fade starts (the guard holds it). A knock out had its own 1.2 s hold. */
  holdMs: 350,
  /** Fade to black (GAME.md: 0.3 to 0.6 s). */
  fadeOutMs: 450,
  /** Fade back in over the checkpoint; the player has control from its first frame. */
  fadeInMs: 300,
  /** How long the toast naming the reason stays up. */
  toastMs: 1500,
  /** Budget from the catch to control (the acceptance limit, for logs). */
  budgetMs: 2000,
} as const;

export function failKind(reason: string): FailKind {
  if (reason === 'caught') return 'caught';
  if (reason === CAPSULE_SEEN) return 'capsule_seen';
  if (reason === KNOCKOUT) return 'knockout';
  if (reason === PUPS_LOST) return 'pups_lost';
  if (reason === THIEF_LOST) return 'thief_lost';
  if (reason === TAIL_LOST) return 'tail_lost';
  if (reason === TAIL_SEEN) return 'tail_seen';
  if (reason === WATER_TOOK) return 'water_took';
  if (reason === SIGN_EARLY) return 'sign_early';
  if (reason === SWEPT) return 'swept';
  if (reason === FELL_OFF) return 'fell_off';
  if (reason.startsWith('timer') || reason === 'time_out' || reason === 'out_of_time') return 'timer';
  return 'other';
}

/** The toast text for a fail reason. */
export function failToast(reason: string): string {
  switch (failKind(reason)) {
    case 'caught':
      return 'Caught';
    case 'capsule_seen':
      return 'Seen with the capsule';
    case 'timer':
      return 'Out of time';
    case 'knockout':
      return 'Knocked out';
    case 'pups_lost':
      return 'The van took every pup';
    case 'thief_lost':
    case 'tail_lost':
      return 'Lost him';
    case 'tail_seen':
      return 'Seen';
    case 'water_took':
      return 'The water took them';
    case 'sign_early':
      return 'Too soon. He was not under it';
    case 'swept':
      return 'Swept away';
    case 'fell_off':
      return 'Fell';
    default:
      return 'Mission failed';
  }
}

/** A human caught the rat (a grab, a stomp, seen with the capsule): it counts in Times caught and as a detection. */
export function countsAsCaught(reason: string): boolean {
  const k = failKind(reason);
  return k === 'caught' || k === 'capsule_seen';
}

/** Hold before the fade for this reason (ms): a knock out already held its pose before the flow started. */
export function holdFor(reason: string): number {
  return failKind(reason) === 'knockout' ? 0 : RETRY_TIMING.holdMs;
}

/** What the mission runtime hands the flow. */
export interface RetryInfo {
  reason: string;
  text: string;
  holdMs: number;
  /** P4-057: where the run goes back to ("Back to checkpoint 2 of 3", "Back to the start"), shown on the black and under the toast. */
  back?: string;
  /** P4-057: the step it restarts at ("Step 4: Hide under the fridge until the cook gives up"). */
  step?: string | null;
}

export function retryInfo(reason: string, text?: string): RetryInfo {
  return { reason, text: text ?? failToast(reason), holdMs: holdFor(reason) };
}
