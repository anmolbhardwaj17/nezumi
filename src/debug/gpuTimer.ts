// GPU frame time with EXT_disjoint_timer_query_webgl2 (P2-118).
// One TIME_ELAPSED query brackets the GL work of a render frame. Results come back a few frames later (the GPU runs
// behind the CPU, and WebGL only exposes a result after control returns to the browser), so `poll()` reads finished
// queries oldest first at the start of each frame. When the GPU reports a disjoint event (power state change, context
// switch, timer overflow), every result in flight is meaningless and is dropped, not averaged in.
// Without the extension (WebGL1, Firefox, Safari, a privacy setting) `available` is false and `reason` says why.

/** The subset of WebGL2 the timer uses, so tests can drive it with a fake. */
export interface TimerGl {
  readonly QUERY_RESULT_AVAILABLE: number;
  readonly QUERY_RESULT: number;
  createQuery(): WebGLQuery | null;
  deleteQuery(q: WebGLQuery | null): void;
  beginQuery(target: number, q: WebGLQuery): void;
  endQuery(target: number): void;
  getQueryParameter(q: WebGLQuery, pname: number): unknown;
  getParameter(pname: number): unknown;
}

/** The constants of EXT_disjoint_timer_query_webgl2 the timer needs. */
export interface TimerExt {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

export const GPU_TIMER_EXT = 'EXT_disjoint_timer_query_webgl2';

/** Queries in flight at most; a frame that finds them all busy is not timed (counted in `skipped`). */
export const MAX_PENDING = 8;

interface Pending {
  q: WebGLQuery;
  frame: number;
}

export class GpuTimer {
  readonly available: boolean;
  /** Why the timer is unavailable, or null. */
  readonly reason: string | null;
  /** Results thrown away because the GPU reported a disjoint event. */
  dropped = 0;
  /** Frames not timed because MAX_PENDING queries were still in flight. */
  skipped = 0;
  /** Frames between the end of a query and its result, for the last result read. */
  lastLatency = 0;
  private readonly pending: Pending[] = [];
  private readonly spare: WebGLQuery[] = [];
  private active: WebGLQuery | null = null;
  private frame = 0;

  constructor(
    private readonly gl: TimerGl | null,
    private readonly ext: TimerExt | null,
    reason: string | null = null,
  ) {
    this.available = !!gl && !!ext;
    this.reason = this.available ? null : reason ?? `${GPU_TIMER_EXT} is not exposed by this browser`;
  }

  /** A timer for a live context: unavailable on WebGL1 or when the browser hides the extension. */
  static forContext(gl: WebGLRenderingContext | WebGL2RenderingContext): GpuTimer {
    const isGl2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
    if (!isGl2) return new GpuTimer(null, null, 'gpu timer unavailable: not a WebGL2 context');
    const ext = gl.getExtension(GPU_TIMER_EXT) as TimerExt | null;
    if (!ext) return new GpuTimer(null, null, `gpu timer unavailable: ${GPU_TIMER_EXT} is not exposed by this browser`);
    return new GpuTimer(gl as unknown as TimerGl, ext);
  }

  /** Queries started and not read back yet (the in flight count). */
  get inFlight(): number {
    return this.pending.length + (this.active ? 1 : 0);
  }

  /**
   * Read every finished query (call once per frame, before `begin`). Returns GPU times in ms, oldest first. Results
   * are read in order and the first unfinished one stops the read, since later queries cannot finish before it.
   */
  poll(): number[] {
    this.frame++;
    const gl = this.gl;
    const ext = this.ext;
    if (!gl || !ext || !this.pending.length) return [];
    // Reading GPU_DISJOINT_EXT also clears it. A disjoint event makes every query in flight undefined: drop them all.
    if (gl.getParameter(ext.GPU_DISJOINT_EXT)) {
      this.dropped += this.pending.length;
      for (const p of this.pending.splice(0)) gl.deleteQuery(p.q);
      return [];
    }
    const out: number[] = [];
    while (this.pending.length) {
      const p = this.pending[0] as Pending;
      if (!gl.getQueryParameter(p.q, gl.QUERY_RESULT_AVAILABLE)) break;
      const ns = Number(gl.getQueryParameter(p.q, gl.QUERY_RESULT));
      this.pending.shift();
      this.spare.push(p.q);
      this.lastLatency = this.frame - p.frame;
      if (Number.isFinite(ns) && ns >= 0) out.push(ns / 1e6);
    }
    return out;
  }

  /** Start timing this frame's GL work. Does nothing when unavailable, already begun, or MAX_PENDING are in flight. */
  begin(): void {
    const gl = this.gl;
    const ext = this.ext;
    if (!gl || !ext || this.active) return;
    if (this.pending.length >= MAX_PENDING) {
      this.skipped++;
      return;
    }
    const q = this.spare.pop() ?? gl.createQuery();
    if (!q) return;
    gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
    this.active = q;
  }

  /** End the frame's query; its result is read by a later `poll`. */
  end(): void {
    const gl = this.gl;
    const ext = this.ext;
    if (!gl || !ext || !this.active) return;
    gl.endQuery(ext.TIME_ELAPSED_EXT);
    this.pending.push({ q: this.active, frame: this.frame });
    this.active = null;
  }

  /** Free every query (an active one is ended first). */
  dispose(): void {
    const gl = this.gl;
    if (!gl) return;
    this.end();
    for (const p of this.pending.splice(0)) gl.deleteQuery(p.q);
    for (const q of this.spare.splice(0)) gl.deleteQuery(q);
  }
}
