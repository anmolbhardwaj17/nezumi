/**
 * One handled press per input poll (P2-183). Escape is bound to both `pause` and `ui_cancel`, so one key press fires two
 * `onPress` callbacks inside the same `InputManager.poll`. A guard keyed on the poll serial drops only that true
 * duplicate; a real second press always lands on a later poll and is never eaten (a wall clock window, the old 60 ms,
 * swallowed a fast double tap and the menu script's Escapes four frames apart).
 */
export interface PollGuard {
  /** True when nothing was taken yet on the current poll; marks the poll as taken. */
  take(): boolean;
  /** True when a press was already taken on the current poll (does not mark it). */
  readonly takenThisPoll: boolean;
}

export function onePerPoll(serial: () => number): PollGuard {
  let takenAt = Number.NaN;
  return {
    take(): boolean {
      const s = serial();
      if (s === takenAt) return false;
      takenAt = s;
      return true;
    },
    get takenThisPoll(): boolean {
      return serial() === takenAt;
    },
  };
}
