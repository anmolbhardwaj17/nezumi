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

export class VerletChain {
  /** Number of points (segments + 1). */
  readonly n: number;
  /** Current world positions, xyz packed. */
  readonly pos: Float64Array;
  private readonly prev: Float64Array;
  readonly segLen: number[];
  private lastDt = 1 / 60;

  constructor(segLen: number[], root: V3, dir: V3) {
    this.segLen = segLen.slice();
    this.n = segLen.length + 1;
    this.pos = new Float64Array(this.n * 3);
    this.prev = new Float64Array(this.n * 3);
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
    for (let it = 0; it < o.iterations; it++) {
      for (let i = 0; i < n - 1; i++) {
        const a = i * 3;
        const b = (i + 1) * 3;
        const dx = (p[b] ?? 0) - (p[a] ?? 0);
        const dy = (p[b + 1] ?? 0) - (p[a + 1] ?? 0);
        const dz = (p[b + 2] ?? 0) - (p[a + 2] ?? 0);
        const len = Math.hypot(dx, dy, dz) || 1e-9;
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
      for (let i = 1; i < n; i++) {
        const r = o.radiusBase + (o.radiusTip - o.radiusBase) * (i / (n - 1));
        const minY = (o.floors ? (o.floors[i] ?? o.groundY) : o.groundY) + r;
        if ((p[i * 3 + 1] ?? 0) < minY) p[i * 3 + 1] = minY;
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
      for (let i = 1; i < n; i++) {
        const r = o.radiusBase + (o.radiusTip - o.radiusBase) * (i / (n - 1));
        const gy = o.floors ? (o.floors[i] ?? o.groundY) : o.groundY;
        if ((p[i * 3 + 1] ?? 0) < gy + r) p[i * 3 + 1] = gy + r;
      }
    }
    // Points resting on the floor are rubbed: a tail dragged along the ground trails straight instead of buzzing.
    for (let i = 1; i < n; i++) {
      const r = o.radiusBase + (o.radiusTip - o.radiusBase) * (i / (n - 1));
      const k = i * 3;
      if ((p[k + 1] ?? 0) <= (o.floors ? (o.floors[i] ?? o.groundY) : o.groundY) + r + 1e-4) {
        const keep = 1 - o.groundFriction;
        q[k] = (p[k] ?? 0) - ((p[k] ?? 0) - (q[k] ?? 0)) * keep;
        q[k + 2] = (p[k + 2] ?? 0) - ((p[k + 2] ?? 0) - (q[k + 2] ?? 0)) * keep;
        q[k + 1] = p[k + 1] ?? 0;
      }
    }
    // Final pass leaves segment lengths exact (the ground clamp may have nudged them by a hair).
    for (let i = 0; i < n - 1; i++) {
      const a = i * 3;
      const b = (i + 1) * 3;
      const dx = (p[b] ?? 0) - (p[a] ?? 0);
      const dy = (p[b + 1] ?? 0) - (p[a + 1] ?? 0);
      const dz = (p[b + 2] ?? 0) - (p[a + 2] ?? 0);
      const len = Math.hypot(dx, dy, dz) || 1e-9;
      const s = (this.segLen[i] ?? len) / len;
      p[b] = (p[a] ?? 0) + dx * s;
      p[b + 1] = (p[a + 1] ?? 0) + dy * s;
      p[b + 2] = (p[a + 2] ?? 0) + dz * s;
      if (o.collide) {
        // Walls and ceilings: the tail may end up shorter than its length (it bunches up against the wall) but never inside it.
        const r = o.radiusBase + (o.radiusTip - o.radiusBase) * ((i + 1) / (n - 1));
        // The length fix can sink a point a few mm into the floor, under the foot of a wall: keep it on the floor first.
        const gb = o.floors ? (o.floors[i + 1] ?? o.groundY) : o.groundY;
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
}
