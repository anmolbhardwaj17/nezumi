/**
 * P2-164: waits, a frame at a time, until the GPU has finished everything queued so far (a WebGL2 fence). The background
 * precompile of a connector's next region (`RenderSystem.precompile`) queues texture uploads, program links and a draw of
 * every mesh; under a busy GPU that backlog was still running when the swap came, and the first frame of the new region
 * waited behind it (rAF gaps of 130 to 680 ms on the black at the hand over). With the fence the region is only "ready"
 * once the GPU is idle again, so the swap frame costs what it costs on a quiet machine.
 */

/** The WebGL2 calls the fence needs (a fake in tests). */
export interface FenceGl {
  readonly SYNC_GPU_COMMANDS_COMPLETE: number;
  readonly SYNC_STATUS: number;
  readonly SIGNALED: number;
  fenceSync(condition: number, flags: number): unknown;
  getSyncParameter(sync: never, pname: number): unknown;
  deleteSync(sync: never): void;
  flush(): void;
}

export interface FenceWait {
  /** Frames waited before the fence signalled (0: it was already done at the first check). */
  frames: number;
  /** Wall ms from the fence to the signal (or to giving up). */
  ms: number;
  /** False when there is no fence (WebGL1, a lost context) or it never signalled within `maxFrames`. */
  signalled: boolean;
}

/** True for a WebGL2 context (or anything with the fence calls). */
export function hasFences(gl: unknown): gl is FenceGl {
  const g = gl as Partial<FenceGl> | null;
  return !!g && typeof g.fenceSync === 'function' && typeof g.getSyncParameter === 'function' && typeof g.deleteSync === 'function';
}

/**
 * Inserts a fence after all GL work issued so far and resolves once the GPU has passed it, checking once per `frame()`.
 * Gives up after `maxFrames` (the caller goes on: a slow GPU must not hold a trip forever). `keepGoing` false stops early.
 */
export async function waitGpuIdle(gl: unknown, frame: () => Promise<void>, maxFrames = 90, keepGoing: () => boolean = () => true): Promise<FenceWait> {
  const t0 = performance.now();
  if (!hasFences(gl)) return { frames: 0, ms: 0, signalled: false };
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!sync) return { frames: 0, ms: 0, signalled: false };
  gl.flush();
  let frames = 0;
  try {
    for (;;) {
      if (gl.getSyncParameter(sync as never, gl.SYNC_STATUS) === gl.SIGNALED) return { frames, ms: Math.round(performance.now() - t0), signalled: true };
      if (frames >= maxFrames || !keepGoing()) return { frames, ms: Math.round(performance.now() - t0), signalled: false };
      frames++;
      await frame();
    }
  } finally {
    gl.deleteSync(sync as never);
  }
}

/**
 * P2B-103: paces background GPU work (the precompile's slices) so it never queues up ahead of the GPU. `mark()` fences what
 * a slice issued; `settle(frame)`, before the next slice, waits a frame at a time (at most `maxFrames`) until the GPU passed
 * that fence. A sync call of the next slice (a program's first use reads its link info) then waits on nothing of ours, and
 * neither does the game's own frame. Without fences (WebGL1) it does nothing.
 */
export class GpuPacer {
  private sync: unknown = null;
  /** Frames waited on fences in all, and the most for one slice. */
  waited = 0;
  most = 0;

  constructor(
    private readonly gl: unknown,
    private readonly maxFrames = 3,
  ) {}

  /** Fences everything issued so far (replaces an earlier fence not waited on). */
  mark(): void {
    const gl = this.gl;
    if (!hasFences(gl)) return;
    this.drop();
    this.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) ?? null;
    gl.flush();
  }

  /** Waits (a `frame()` at a time, at most `maxFrames`) until the GPU passed the last mark. Returns the frames waited. */
  async settle(frame: () => Promise<void>): Promise<number> {
    const gl = this.gl;
    if (!this.sync || !hasFences(gl)) return 0;
    let n = 0;
    while (gl.getSyncParameter(this.sync as never, gl.SYNC_STATUS) !== gl.SIGNALED && n < this.maxFrames) {
      n++;
      await frame();
      if (!this.sync) break;
    }
    this.drop();
    this.waited += n;
    this.most = Math.max(this.most, n);
    return n;
  }

  /** Frees a fence still held. */
  drop(): void {
    const gl = this.gl;
    if (this.sync && hasFences(gl)) gl.deleteSync(this.sync as never);
    this.sync = null;
  }
}
