import { describe, expect, it } from 'vitest';
import { GpuTimer, MAX_PENDING, type TimerExt, type TimerGl } from './gpuTimer';

/** A fake GL whose queries finish `latency` polls after they end; `disjointNext` makes the next disjoint read true. */
class FakeGl implements TimerGl {
  readonly QUERY_RESULT_AVAILABLE = 0x8867;
  readonly QUERY_RESULT = 0x8866;
  readonly ext: TimerExt = { TIME_ELAPSED_EXT: 0x88bf, GPU_DISJOINT_EXT: 0x8fbb };
  polls = 0;
  disjointNext = false;
  created = 0;
  deleted = 0;
  active: { id: number } | null = null;
  readonly ended = new Map<object, { at: number; ns: number }>();
  constructor(
    public latency: number,
    public nsPerFrame: (i: number) => number,
  ) {}
  private frame = 0;
  createQuery(): WebGLQuery {
    this.created++;
    return { id: this.created } as unknown as WebGLQuery;
  }
  deleteQuery(): void {
    this.deleted++;
  }
  beginQuery(target: number, q: WebGLQuery): void {
    expect(target).toBe(this.ext.TIME_ELAPSED_EXT);
    expect(this.active).toBeNull();
    this.active = q as unknown as { id: number };
  }
  endQuery(): void {
    if (!this.active) throw new Error('endQuery without begin');
    this.ended.set(this.active, { at: this.polls, ns: this.nsPerFrame(this.frame++) });
    this.active = null;
  }
  getQueryParameter(q: WebGLQuery, pname: number): unknown {
    const e = this.ended.get(q as unknown as object);
    if (!e) return pname === this.QUERY_RESULT_AVAILABLE ? false : 0;
    if (pname === this.QUERY_RESULT_AVAILABLE) return this.polls - e.at >= this.latency;
    return e.ns;
  }
  getParameter(pname: number): unknown {
    expect(pname).toBe(this.ext.GPU_DISJOINT_EXT);
    const d = this.disjointNext;
    this.disjointNext = false;
    return d;
  }
}

/** One render frame the way the probe drives it: poll (count it on the fake), begin, end. */
function frame(t: GpuTimer, gl: FakeGl): number[] {
  gl.polls++;
  const r = t.poll();
  t.begin();
  t.end();
  return r;
}

describe('GpuTimer', () => {
  it('reads results a few frames late, oldest first, in ms', () => {
    const gl = new FakeGl(3, (i) => (i + 1) * 1e6);
    const t = new GpuTimer(gl, gl.ext);
    expect(t.available).toBe(true);
    const got: number[][] = [];
    for (let i = 0; i < 6; i++) got.push(frame(t, gl));
    // Frames 1..3 see nothing; from then on each frame reads the query that ended three polls before.
    expect(got.slice(0, 3)).toEqual([[], [], []]);
    expect(got.slice(3).flat()).toEqual([1, 2, 3]);
    expect(t.lastLatency).toBe(3);
    expect(t.inFlight).toBe(3);
  });

  it('drops every result in flight when the GPU reports a disjoint event', () => {
    const gl = new FakeGl(2, () => 4e6);
    const t = new GpuTimer(gl, gl.ext);
    frame(t, gl);
    frame(t, gl);
    gl.disjointNext = true;
    expect(frame(t, gl)).toEqual([]); // the two in flight are thrown away, not averaged in
    expect(t.dropped).toBe(2);
    expect(gl.deleted).toBe(2);
    // Later frames time normally again.
    const after: number[] = [];
    for (let i = 0; i < 4; i++) after.push(...frame(t, gl));
    expect(after.length).toBeGreaterThan(0);
    expect(after.every((ms) => ms === 4)).toBe(true);
  });

  it('skips timing a frame when MAX_PENDING queries are still in flight, and reuses finished queries', () => {
    const gl = new FakeGl(1000, () => 1e6);
    const t = new GpuTimer(gl, gl.ext);
    for (let i = 0; i < MAX_PENDING + 3; i++) frame(t, gl);
    expect(t.inFlight).toBe(MAX_PENDING);
    expect(t.skipped).toBe(3);
    expect(gl.created).toBe(MAX_PENDING);
    gl.latency = 0;
    gl.polls++;
    expect(t.poll()).toHaveLength(MAX_PENDING);
    t.begin();
    t.end();
    expect(gl.created).toBe(MAX_PENDING); // a spare query was reused
  });

  it('the unavailable path does nothing and says why', () => {
    const t = new GpuTimer(null, null, 'gpu timer unavailable: not a WebGL2 context');
    expect(t.available).toBe(false);
    expect(t.reason).toMatch(/unavailable/);
    t.begin();
    t.end();
    expect(t.poll()).toEqual([]);
    expect(t.inFlight).toBe(0);
    expect(new GpuTimer(null, null).reason).toMatch(/EXT_disjoint_timer_query_webgl2 is not exposed/);
  });

  it('dispose frees active, pending and spare queries', () => {
    const gl = new FakeGl(1, () => 1e6);
    const t = new GpuTimer(gl, gl.ext);
    frame(t, gl);
    frame(t, gl); // the first result is read, its query becomes a spare
    t.begin();
    t.dispose();
    expect(gl.deleted).toBe(gl.created);
    expect(gl.active).toBeNull();
  });
});
