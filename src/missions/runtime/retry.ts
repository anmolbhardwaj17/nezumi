/**
 * Caught flow rules (P2-113, GAME.md "Being caught"). A mission fail never opens the results screen: the catch plays, a
 * quick fade to black, the mission reloads at the last checkpoint with progress kept and a short toast names the reason.
 * Pure: the reason a fail carries to its toast text and to whether it counts as a catch (Times caught, a detection for the
 * grade). The timeline itself is `src/ui/retryFlow.ts`.
 */

export type FailKind = 'caught' | 'capsule_seen' | 'timer' | 'knockout' | 'pups_lost' | 'thief_lost' | 'other';

/** The fail reason a debug mission or M04 uses when the rat is seen while it carries the capsule. */
export const CAPSULE_SEEN = 'capsule_seen';
/** P3-031: M16 fails when every pup of the group escort was taken by the exterminators (GAME.md "Chapter 2 systems"). */
export const PUPS_LOST = 'pups_lost';
/** P3-035: M20 fails when the thief got away in the chase (`thief:lost`): back at the chase's checkpoint. */
export const THIEF_LOST = 'thief_lost';
/** The reason of a knock out restart (a fall over 6 m or a kill volume, P2-058). */
export const KNOCKOUT = 'knockout';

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
      return 'Lost him';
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
}

export function retryInfo(reason: string): RetryInfo {
  return { reason, text: failToast(reason), holdMs: holdFor(reason) };
}
