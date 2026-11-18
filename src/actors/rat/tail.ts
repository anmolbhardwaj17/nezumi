/**
 * Verlet chain for the rat tail. Pure math on plain arrays so it is unit tested without three.js. Point 0 is pinned to
 * the root (tail base). Each step integrates the free points with damping and a little gravity, pulls them toward rest
 * targets (the tail held in its rest shape relative to the body, so it follows but lags), then restores segment lengths
 * and keeps the points above the ground.
 */
export interface V3 {
  x: number;
  y: number;
  z: number;
}

export interface TailStepOpts {
  /** Pull toward rest targets, per second, at the root (falls off toward the tip). */
  stiffness: number;
  /** Velocity kept per 1/60 s (1 = no damping). */
  damping: number;
  gravity: number;
  /** World height of the floor. */
  groundY: number;
  /** Tail radius at the tip and at the base, used to keep it off the floor. */
  radiusTip: number;
  radiusBase: number;
  iterations: number;
  /** Share of horizontal velocity a point on the floor loses each step (0 = ice, 1 = glued). Stops a dragged tail from jittering. */
  groundFriction: number;
  /**
   * World collision for the tail: given a segment's start point (already valid) and its end point, returns where the end
   * point must be moved to stay out of walls and ceilings (`radius` is the tail radius there), or null if it is free.
   */
  collide?: (from: V3, to: V3, radius: number) => V3 | null;
  /** Ground height under each point (world y, index = point), in place of the flat `groundY` (ramps, steps; P2-054). */
  floors?: ArrayLike<number>;
  /**
   * Ground under any point (P2-054 attempt 3), in place of `floors`: world floor y under (x, z) for a tail point at
   * height y (the caller casts its ray from above y). Sampled at every point and along every segment where the chain is
   * after this step's motion, so a segment that spans a step edge or the crest of a ramp is lifted over it instead of
   * cutting through the corner.
   */
  floorAt?: (x: number, z: number, y: number) => number;
  /**
   * Bending stiffness 0..1 (P2-051): each step moves every inner point this share of the way toward the middle of its two
   * neighbours (position and previous position together, so it shapes the curve without adding speed). Irons out S kinks
   * a long chain picks up on the floor; 0 keeps the plain rope.
   */
  smooth?: number;
}

export const DEFAULT_TAIL_STEP: TailStepOpts = {
  stiffness: 22,
  damping: 0.93,
  gravity: 3,
  groundY: 0,
  radiusTip: 0.002,
  radiusBase: 0.006,
  iterations: 6,
  groundFriction: 0.45,
};

/** Inner ground samples per segment for `floorAt` (evenly spaced, 1/6 to 5/6). */
const SEG_SAMPLES = 5;
/** P7-346: a ground sample is asked again once it moved this far (m) since its last ask with the same `floorAt`. */
const ASK_AGAIN = 0.001;
/** Extra room (m) over a step edge for the skinned tube (it sags a little below its bones where it bends over a corner). */
const EDGE_PAD = 0.0015;
/** Largest rise (share of the segment length) the final pass turns a segment up by to keep it out of the ground (30 degrees). */
const MAX_TIP = 0.5;

export class VerletChain {
  /** Number of points (segments + 1). */
  readonly n: number;
  /** Current world positions, xyz packed. */
  readonly pos: Float64Array;
  private readonly prev: Float64Array;
  readonly segLen: number[];
  private lastDt = 1 / 60;
  /** Scratch: ground under each point, and under each segment's inner samples (`SEG_SAMPLES` per segment). */
  private readonly pf: Float64Array;
  private readonly sf: Float64Array;
  /** P7-346: where each ground sample was last asked (x, y, z; points then segment samples) and of which `floorAt`. */
  private readonly askedAt: Float64Array;
  private askedOf: ((x: number, z: number, y: number) => number) | null = null;

  constructor(segLen: number[], root: V3, dir: V3) {
    this.segLen = segLen.slice();
    this.n = segLen.length + 1;
    this.pos = new Float64Array(this.n * 3);
    this.prev = new Float64Array(this.n * 3);
    this.pf = new Float64Array(this.n);
    this.sf = new Float64Array(Math.max(0, this.n - 1) * SEG_SAMPLES);
    this.askedAt = new Float64Array((this.n + Math.max(0, this.n - 1) * SEG_SAMPLES) * 3).fill(Number.NaN);
    this.reset(root, dir);
  }

  /** Lays the chain straight from `root` along the unit direction `dir`, at rest. */
  reset(root: V3, dir: V3): void {
    let x = root.x;
    let y = root.y;
    let z = root.z;
    for (let i = 0; i < this.n; i++) {
      this.set(i, x, y, z);
      const L = this.segLen[i] ?? 0;
      x += dir.x * L;
      y += dir.y * L;
      z += dir.z * L;
    }
    this.prev.set(this.pos);
  }

  /** Makes the current positions the previous ones too (no velocity). */
  syncPrev(): void {
    this.prev.set(this.pos);
  }

  private set(i: number, x: number, y: number, z: number): void {
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
  }

  point(i: number): V3 {
    return { x: this.pos[i * 3] ?? 0, y: this.pos[i * 3 + 1] ?? 0, z: this.pos[i * 3 + 2] ?? 0 };
  }

  /** Total length of all segments. */
  get length(): number {
    return this.segLen.reduce((a, b) => a + b, 0);
  }

  /**
   * Advances the chain. `targets` holds the rest position of every point in world space (length n; index 0 is ignored
   * because the root is pinned).
   */
  step(dt: number, root: V3, targets: ArrayLike<V3>, opts: Partial<TailStepOpts> = {}): void {
    const o = { ...DEFAULT_TAIL_STEP, ...opts };
    const h = Math.min(Math.max(dt, 1e-4), 1 / 30);
    const ratio = h / this.lastDt;
    this.lastDt = h;
    const damp = Math.pow(o.damping, h * 60);
    const n = this.n;
    const p = this.pos;
    const q = this.prev;
    // Pin the root.
    q[0] = p[0] ?? 0;
    q[1] = p[1] ?? 0;
    q[2] = p[2] ?? 0;
    p[0] = root.x;
    p[1] = root.y;
    p[2] = root.z;
    for (let i = 1; i < n; i++) {
      const k = i * 3;
      const fall = 1 - 0.65 * ((i - 1) / Math.max(1, n - 2));
      const pull = 1 - Math.exp(-o.stiffness * fall * h);
      const t = targets[i];
      for (let a = 0; a < 3; a++) {
        const cur = p[k + a] ?? 0;
        const old = q[k + a] ?? 0;
        const vel = (cur - old) * ratio * damp;
        q[k + a] = cur;
        let next = cur + vel;
        if (a === 1) next -= o.gravity * h * h;
        if (t) next += ((a === 0 ? t.x : a === 1 ? t.y : t.z) - next) * pull;
        p[k + a] = next;
      }
    }
    const floorAt = o.floorAt;
    if (floorAt) this.sampleGround(floorAt);
    const floorOf = (i: number): number => (floorAt ? (this.pf[i] ?? o.groundY) : o.floors ? (o.floors[i] ?? o.groundY) : o.groundY);
    for (let it = 0; it < o.iterations; it++) {
      for (let i = 0; i < n - 1; i++) {
        const a = i * 3;
        const b = (i + 1) * 3;
        const dx = (p[b] ?? 0) - (p[a] ?? 0);
        const dy = (p[b + 1] ?? 0) - (p[a + 1] ?? 0);
        const dz = (p[b + 2] ?? 0) - (p[a + 2] ?? 0);
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
        const diff = (len - (this.segLen[i] ?? len)) / len;
        const wa = i === 0 ? 0 : 0.5;
        const wb = i === 0 ? 1 : 0.5;
        p[a] = (p[a] ?? 0) + dx * diff * wa;
        p[a + 1] = (p[a + 1] ?? 0) + dy * diff * wa;
        p[a + 2] = (p[a + 2] ?? 0) + dz * diff * wa;
        p[b] = (p[b] ?? 0) - dx * diff * wb;
        p[b + 1] = (p[b + 1] ?? 0) - dy * diff * wb;
        p[b + 2] = (p[b + 2] ?? 0) - dz * diff * wb;
      }
      if (floorAt) this.clampGround(o);
      else {
        for (let i = 1; i < n; i++) {
          const r = o.radiusBase + (o.radiusTip - o.radiusBase) * (i / (n - 1));
          const minY = (o.floors ? (o.floors[i] ?? o.groundY) : o.groundY) + r;
          if ((p[i * 3 + 1] ?? 0) < minY) p[i * 3 + 1] = minY;
        }
      }
    }
    // Bending stiffness: a light smoothing of the curve (no kinks), the length pass below restores the segment lengths.
    const sm = Math.min(1, Math.max(0, o.smooth ?? 0)) * 0.5;
    if (sm > 0) {
      for (let i = 1; i < n - 1; i++) {
        const k = i * 3;
        for (let a = 0; a < 3; a++) {
          const mid = ((p[k - 3 + a] ?? 0) + (p[k + 3 + a] ?? 0)) / 2;
          const d = (mid - (p[k + a] ?? 0)) * sm;
          p[k + a] = (p[k + a] ?? 0) + d;
          q[k + a] = (q[k + a] ?? 0) + d;
        }
      }
      if (floorAt) this.clampGround(o);
      else {
        for (let i = 1; i < n; i++) {
          const r = o.radiusBase + (o.radiusTip - o.radiusBase) * (i / (n - 1));
          const gy = floorOf(i);
          if ((p[i * 3 + 1] ?? 0) < gy + r) p[i * 3 + 1] = gy + r;
        }
      }
    }
    // Points resting on the floor are rubbed: a tail dragged along the ground trails straight instead of buzzing.
    for (let i = 1; i < n; i++) {
      const r = o.radiusBase + (o.radiusTip - o.radiusBase) * (i / (n - 1));
      const k = i * 3;
      if ((p[k + 1] ?? 0) <= floorOf(i) + r + 1e-4) {
        const keep = 1 - o.groundFriction;
        q[k] = (p[k] ?? 0) - ((p[k] ?? 0) - (q[k] ?? 0)) * keep;
        q[k + 2] = (p[k + 2] ?? 0) - ((p[k + 2] ?? 0) - (q[k + 2] ?? 0)) * keep;
        q[k + 1] = p[k + 1] ?? 0;
      }
    }
    // The ground where the chain is now (the points moved since it was sampled) for the final pass.
    if (floorAt) this.sampleGround(floorAt);
    // Final pass leaves segment lengths exact (the ground clamp may have nudged them by a hair).
    for (let i = 0; i < n - 1; i++) {
      const a = i * 3;
      const b = (i + 1) * 3;
      const dx = (p[b] ?? 0) - (p[a] ?? 0);
      const dy = (p[b + 1] ?? 0) - (p[a + 1] ?? 0);
      const dz = (p[b + 2] ?? 0) - (p[a + 2] ?? 0);
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
      const s = (this.segLen[i] ?? len) / len;
      p[b] = (p[a] ?? 0) + dx * s;
      p[b + 1] = (p[a + 1] ?? 0) + dy * s;
      p[b + 2] = (p[a + 2] ?? 0) + dz * s;
      // On sampled ground the segment keeps its length by turning up about its start instead of sinking its end into
      // the ground or across an edge's corner (tipped up 30 degrees at most; the rest is left to the next step).
      if (floorAt) this.liftEnd(i, o);
      if (o.collide) {
        // Walls and ceilings: the tail may end up shorter than its length (it bunches up against the wall) but never inside it.
        const r = o.radiusBase + (o.radiusTip - o.radiusBase) * ((i + 1) / (n - 1));
        // The length fix can sink a point a few mm into the floor, under the foot of a wall: keep it on the floor first.
        const gb = floorOf(i + 1);
        if ((p[b + 1] ?? 0) < gb + r) p[b + 1] = gb + r;
        const hit = o.collide({ x: p[a] ?? 0, y: p[a + 1] ?? 0, z: p[a + 2] ?? 0 }, { x: p[b] ?? 0, y: p[b + 1] ?? 0, z: p[b + 2] ?? 0 }, r);
        if (hit) {
          p[b] = hit.x;
          p[b + 1] = hit.y;
          p[b + 2] = hit.z;
          q[b] = hit.x;
          q[b + 1] = hit.y;
          q[b + 2] = hit.z;
        }
      }
    }
  }

  /**
   * Ground under every point and under each segment's inner samples, where the chain is now (`floorAt`). P7-346: a sample
   * that moved under `ASK_AGAIN` since the same `floorAt` was last asked there keeps that answer (the final pass of a
   * step re-samples points the solve moved a hair; every ask is a physics ray, a hundred a step).
   */
  private sampleGround(floorAt: (x: number, z: number, y: number) => number): void {
    const p = this.pos;
    if (this.askedOf !== floorAt) {
      this.askedOf = floorAt;
      this.askedAt.fill(Number.NaN);
    }
    for (let i = 0; i < this.n; i++) {
      const v = this.ask(floorAt, i, p[i * 3] ?? 0, p[i * 3 + 1] ?? 0, p[i * 3 + 2] ?? 0);
      if (v !== null) this.pf[i] = v;
    }
    for (let i = 0; i < this.n - 1; i++) {
      const a = i * 3;
      const b = a + 3;
      for (let k = 0; k < SEG_SAMPLES; k++) {
        const s = (k + 1) / (SEG_SAMPLES + 1);
        const x = (p[a] ?? 0) + ((p[b] ?? 0) - (p[a] ?? 0)) * s;
        const y = (p[a + 1] ?? 0) + ((p[b + 1] ?? 0) - (p[a + 1] ?? 0)) * s;
        const z = (p[a + 2] ?? 0) + ((p[b + 2] ?? 0) - (p[a + 2] ?? 0)) * s;
        const v = this.ask(floorAt, this.n + i * SEG_SAMPLES + k, x, y, z);
        if (v !== null) this.sf[i * SEG_SAMPLES + k] = v;
      }
    }
  }

  /** The ground at sample `j`, or null when it moved under `ASK_AGAIN` since its last ask (the stored answer holds). */
  private ask(floorAt: (x: number, z: number, y: number) => number, j: number, x: number, y: number, z: number): number | null {
    const q = this.askedAt;
    const o = j * 3;
    if (Math.abs(x - (q[o] ?? Number.NaN)) < ASK_AGAIN && Math.abs(z - (q[o + 2] ?? Number.NaN)) < ASK_AGAIN && Math.abs(y - (q[o + 1] ?? Number.NaN)) < ASK_AGAIN) return null;
    q[o] = x;
    q[o + 1] = y;
    q[o + 2] = z;
    return floorAt(x, z, y);
  }

  /**
   * Keeps the tube on the sampled ground: every point, then every segment at its ends and inner samples. The ground at a sample
   * counts as the highest of it and its neighbours (an edge between two samples is somewhere in that span), so a segment
   * over a step edge rides over the corner; on a slope this lifts the tube a mm or so at most. The lift is shared by
   * the segment's two ends by their weight at the sample.
   */
  private clampGround(o: TailStepOpts): void {
    const n = this.n;
    const p = this.pos;
    const q = this.prev;
    // A lift moves the previous position too: the ground stops a point, it does not throw it (a tail dragged into the
    // riser of a step flicked its tip up 5 cm when the lift became upward speed).
    const lift = (k: number, d: number): void => {
      p[k] = (p[k] ?? 0) + d;
      q[k] = (q[k] ?? 0) + d;
    };
    for (let i = 1; i < n; i++) {
      const minY = (this.pf[i] ?? o.groundY) + this.radius(o, i);
      const y = p[i * 3 + 1] ?? 0;
      if (y < minY) lift(i * 3 + 1, minY - y);
    }
    const S = SEG_SAMPLES + 2;
    for (let i = 0; i < n - 1; i++) {
      const ya = i * 3 + 1;
      const yb = ya + 3;
      // The root segment leaves the body above the ground: only its far end counts (a lift at a sample near the pinned
      // root would have to be multiplied at the far end).
      for (let k = i === 0 ? S - 1 : 0; k < S; k++) {
        const s = k / (S - 1);
        const y = (p[ya] ?? 0) + ((p[yb] ?? 0) - (p[ya] ?? 0)) * s;
        const d = this.floorAtSample(o, i, k) + this.radius(o, i + s) - y;
        if (d <= 0) continue;
        if (i === 0) {
          lift(yb, d);
        } else {
          const w = (1 - s) * (1 - s) + s * s;
          lift(ya, (d * (1 - s)) / w);
          lift(yb, (d * s) / w);
        }
      }
    }
  }

  /** Tube radius at point index `i` (fractional along a segment). */
  private radius(o: TailStepOpts, i: number): number {
    return o.radiusBase + (o.radiusTip - o.radiusBase) * (i / (this.n - 1));
  }

  /**
   * Ground at sample `k` of segment `i` (0 its start, SEG_SAMPLES + 1 its end): the highest of it and its neighbours,
   * plus `EDGE_PAD` next to an edge (the skinned tube sags a mm below its bones where it bends over a corner).
   */
  private floorAtSample(o: TailStepOpts, i: number, k: number): number {
    const S = SEG_SAMPLES + 2;
    const at = (j: number): number => (j <= 0 ? (this.pf[i] ?? o.groundY) : j >= S - 1 ? (this.pf[i + 1] ?? o.groundY) : (this.sf[i * SEG_SAMPLES + j - 1] ?? o.groundY));
    const own = at(k);
    const near = Math.max(at(Math.max(0, k - 1)), own, at(Math.min(S - 1, k + 1)));
    return near > own + 0.002 ? near + EDGE_PAD : near;
  }

  /**
   * Final pass helper: segment i has its exact length; if its end or any of its samples is in the ground, turn it up
   * about its start (same length, same heading) until it clears, by at most `MAX_TIP` of its length in height.
   */
  private liftEnd(i: number, o: TailStepOpts): void {
    const p = this.pos;
    const a = i * 3;
    const b = a + 3;
    const L = this.segLen[i] ?? 0;
    const ay = p[a + 1] ?? 0;
    const S = SEG_SAMPLES + 2;
    let need = -Infinity;
    for (let k = i === 0 ? S - 1 : 1; k < S; k++) {
      const s = k / (S - 1);
      need = Math.max(need, ay + (this.floorAtSample(o, i, k) + this.radius(o, i + s) - ay) / s);
    }
    const by = p[b + 1] ?? 0;
    if (by >= need) return;
    const dy = Math.min(need - ay, MAX_TIP * L);
    if (dy <= by - ay) return;
    const dx = (p[b] ?? 0) - (p[a] ?? 0);
    const dz = (p[b + 2] ?? 0) - (p[a + 2] ?? 0);
    const h = Math.hypot(dx, dz);
    if (h < 1e-9) return;
    const k = Math.sqrt(Math.max(0, L * L - dy * dy)) / h;
    p[b] = (p[a] ?? 0) + dx * k;
    this.prev[b + 1] = (this.prev[b + 1] ?? 0) + (ay + dy - by);
    p[b + 1] = ay + dy;
    p[b + 2] = (p[a + 2] ?? 0) + dz * k;
  }
}
