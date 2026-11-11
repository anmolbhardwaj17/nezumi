/**
 * P5-078: one-time HUD hints (a movement tip the game raises once, for example the chimney's "Press {jump} again while in
 * the air"). The save's `eventsSeen` keeps `hint:<id>` so a hint shows once per save. While up, the hint takes the tracker's
 * hint line (as a place's context hint does) for its time on the sim clock, or until it is cleared (the move was done).
 */
export const onceHintKey = (id: string): string => `hint:${id}`;

export class OnceHints {
  private cur: { id: string; text: string; until: number } | null = null;

  /** Shows `text` from `now` for `secs` (sim s); a newer hint replaces an older one. */
  show(id: string, text: string, now: number, secs: number): void {
    this.cur = { id, text, until: now + secs };
  }

  /** Takes the hint `id` down (any hint when `id` is left out). */
  clear(id?: string): void {
    if (!this.cur || id === undefined || this.cur.id === id) this.cur = null;
  }

  /** The hint text up at `now`, or null. */
  text(now: number): string | null {
    if (this.cur && now >= this.cur.until) this.cur = null;
    return this.cur?.text ?? null;
  }
}

/** P7-172: the Thread-Line's first Hook prompt of a save teaches the gadget button (down once the line catches a hook). */
export const HOOK_HINT = { id: 'thread_hook', text: 'Press {gadget} at the Hook prompt to throw the line and swing from the hook' } as const;
