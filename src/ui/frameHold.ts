/**
 * A hold that runs on drawn frames, not on the wall clock (P2-184, the chapter card). Each frame adds its own length, capped
 * at `FRAME_CAP_MS`, so a browser stall (one 2 s frame), a hidden tab (no frames) or a paused hold (debug, a slow shot) does
 * not eat the time the player gets to read the card. At 60 fps it lasts exactly as long as the wall clock would.
 */
export const FRAME_CAP_MS = 100;

export class FrameHold {
  /** Debug: while true no frame counts (a verify shot of the card takes seconds under load). */
  paused = false;
  private left = 0;
  private last: number | null = null;
  private done: (() => void) | null = null;

  /** Starts a hold of `ms` frame time; resolves once that much has been drawn (a new start drops the old one unresolved). */
  start(ms: number): Promise<void> {
    this.left = Math.max(0, ms);
    this.last = null;
    return new Promise<void>((resolve) => {
      this.done = resolve;
      if (this.left <= 0) this.finish();
    });
  }

  /** Once per drawn frame. `hidden`: the page is not shown (the frame does not count). */
  tick(now: number, hidden = false): void {
    if (!this.done) return;
    const prev = this.last;
    this.last = now;
    if (prev === null || this.paused || hidden) return;
    this.left -= Math.min(FRAME_CAP_MS, Math.max(0, now - prev));
    if (this.left <= 0) this.finish();
  }

  /** Ends the hold without resolving it (a skip ended the card). */
  cancel(): void {
    this.done = null;
    this.left = 0;
    this.last = null;
  }

  /** Frame ms still to run (0 when no hold runs). */
  get remainingMs(): number {
    return this.done ? Math.max(0, this.left) : 0;
  }

  get running(): boolean {
    return this.done !== null;
  }

  private finish(): void {
    const d = this.done;
    this.done = null;
    this.left = 0;
    d?.();
  }
}
