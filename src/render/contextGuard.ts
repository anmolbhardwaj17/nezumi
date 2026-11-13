/**
 * P7-227: what the game does when the GPU drops the WebGL context (a GPU reset, a driver update, sleep, too many pages on
 * one GPU). The canvas goes blank until the browser gives the context back; without a handler that cancels the loss event
 * the browser never does, and the window stays black for good.
 *
 * three's WebGLRenderer already cancels the loss and rebuilds its own state when the context comes back (programs,
 * buffers and textures upload again on the next draw). What it cannot rebuild is content drawn once into a render target
 * (the PMREM reflection environments), so the RenderSystem rebakes those (`RenderSystem.contextRestored`). This module is
 * the policy around that: a short "Restoring graphics" note while the context is gone, and a page reload that resumes from
 * the save when the browser does not give the context back in time (`RESTORE_WAIT_MS`).
 *
 * `GfxRecovery` is pure (no DOM): the clock is passed in. `listenContext` hooks it to the canvas.
 */

/** Wall ms to wait for the browser to give the context back before reloading the page (resuming from the save). */
export const RESTORE_WAIT_MS = 6000;
/** Wall ms the note stays up after the picture is back ("Graphics restored"), so it does not flash. */
export const NOTE_AFTER_MS = 1200;

export type GfxPhase = 'ok' | 'lost' | 'restored' | 'failed';

export interface GfxRecord {
  /** performance.now() of the loss and of the restore (null: not yet). */
  lostAt: number;
  restoredAt: number | null;
  /** How it ended: restored by the browser, a page reload asked for, or still waiting. */
  result: 'waiting' | 'restored' | 'reload' | 'gave up';
}

export interface GfxTick {
  /** The note's text, or null to hide it. */
  note: string | null;
  /** True once: the context did not come back in time and the page should reload from the save. */
  reload: boolean;
}

export const NOTE_LOST = 'Restoring graphics';
export const NOTE_BACK = 'Graphics restored';
export const NOTE_FAILED = 'Graphics stopped. Reload the page to keep playing.';

export class GfxRecovery {
  phase: GfxPhase = 'ok';
  readonly log: GfxRecord[] = [];
  private lostAt = 0;
  private restoredAt = 0;

  constructor(
    private readonly waitMs = RESTORE_WAIT_MS,
    private readonly noteAfterMs = NOTE_AFTER_MS,
  ) {}

  get losses(): number {
    return this.log.length;
  }

  /** The canvas fired `webglcontextlost`. */
  lost(now: number): void {
    this.phase = 'lost';
    this.lostAt = now;
    this.log.push({ lostAt: Math.round(now), restoredAt: null, result: 'waiting' });
    if (this.log.length > 10) this.log.shift();
  }

  /** The canvas fired `webglcontextrestored`. */
  restored(now: number): void {
    const rec = this.log.at(-1);
    if (rec && rec.result === 'waiting') {
      rec.restoredAt = Math.round(now);
      rec.result = 'restored';
    }
    this.phase = 'restored';
    this.restoredAt = now;
  }

  /**
   * Called on a wall clock timer. `canReload`: a reload from the save is allowed now (not one already in the last minute,
   * so a GPU that keeps failing cannot loop the page); when it is not, the note says to reload by hand.
   */
  tick(now: number, canReload: () => boolean): GfxTick {
    if (this.phase === 'ok') return { note: null, reload: false };
    if (this.phase === 'restored') {
      if (now - this.restoredAt >= this.noteAfterMs) this.phase = 'ok';
      return { note: this.phase === 'ok' ? null : NOTE_BACK, reload: false };
    }
    if (this.phase === 'failed') return { note: NOTE_FAILED, reload: false };
    if (now - this.lostAt < this.waitMs) return { note: NOTE_LOST, reload: false };
    const rec = this.log.at(-1);
    if (canReload()) {
      if (rec) rec.result = 'reload';
      this.phase = 'failed';
      return { note: NOTE_LOST, reload: true };
    }
    if (rec) rec.result = 'gave up';
    this.phase = 'failed';
    return { note: NOTE_FAILED, reload: false };
  }
}

export interface ContextHooks {
  onLost(): void;
  onRestored(): void;
}

/**
 * Listens for the loss and the restore on `canvas`. Call it BEFORE the WebGLRenderer is made on that canvas, so this
 * listener runs first. `disabled` (the negative control `gfxguard=0`): the loss event is stopped before three sees it, so
 * nobody cancels it and the browser never restores the context (the old, black for good behaviour).
 */
export function listenContext(canvas: HTMLCanvasElement, hooks: ContextHooks, disabled = false): void {
  canvas.addEventListener(
    'webglcontextlost',
    (e) => {
      if (disabled) {
        e.stopImmediatePropagation();
        return;
      }
      // three cancels it too; cancelling here as well keeps the restore even if three ever stops doing so.
      e.preventDefault();
      hooks.onLost();
    },
    false,
  );
  canvas.addEventListener('webglcontextrestored', () => {
    if (!disabled) hooks.onRestored();
  });
}
