import { gradient, type Field2, type V2 } from './field';

/** A point on a path: position, unit tangent (direction of travel) and unit normal (away from the surface). */
export interface PathPoint {
  x: number;
  y: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
}

/**
 * A level set of a surface field (P2-081): the curve at `level` m from the smoothed surface, crawled in short steps from
 * a start point both ways, as a dense polyline with arc length. It is where the spine line (or the tail) runs over the
 * floor, round an inside corner, up a wall and over an edge. The direction of travel keeps the surface on the same side
 * all along (the belly side).
 */
export class LevelPath {
  readonly xs: Float64Array;
  readonly ys: Float64Array;
  readonly nxs: Float64Array;
  readonly nys: Float64Array;
  /** Arc length of sample 0 is 0; samples are `step` apart. */
  readonly step: number;
  readonly length: number;
  /** Arc length of the start point. */
  readonly s0: number;

  private constructor(xs: number[], ys: number[], nxs: number[], nys: number[], step: number, s0: number) {
    this.xs = Float64Array.from(xs);
    this.ys = Float64Array.from(ys);
    this.nxs = Float64Array.from(nxs);
    this.nys = Float64Array.from(nys);
    this.step = step;
    this.length = (xs.length - 1) * step;
    this.s0 = s0;
  }

  get count(): number {
    return this.xs.length;
  }

  /**
   * Crawls the level set `level` of `f` through the point nearest `start`: `back` m against `dir` and `ahead` m along it,
   * `step` m apart. `dir` only picks which way along the curve is forward.
   */
  static crawl(f: Field2, level: number, start: V2, dir: V2, back: number, ahead: number, step = 0.002): LevelPath {
    const n: V2 = { x: 0, y: 0 };
    const project = (p: V2): void => {
      for (let i = 0; i < 6; i++) {
        gradient(f, p.x, p.y, n);
        const e = f(p.x, p.y) - level;
        p.x -= n.x * e;
        p.y -= n.y * e;
        if (Math.abs(e) < 1e-7) break;
      }
      gradient(f, p.x, p.y, n);
    };
    const p0: V2 = { x: start.x, y: start.y };
    project(p0);
    // Travel keeps the surface on the right of the direction (normal turned a quarter clockwise), or on the left.
    const sign = n.y * dir.x - n.x * dir.y >= 0 ? 1 : -1;
    const run = (dist: number, way: number): Array<[number, number, number, number]> => {
      const out: Array<[number, number, number, number]> = [];
      const p: V2 = { x: p0.x, y: p0.y };
      const steps = Math.max(0, Math.round(dist / step));
      for (let i = 0; i < steps; i++) {
        gradient(f, p.x, p.y, n);
        const tx = n.y * sign * way;
        const ty = -n.x * sign * way;
        // Midpoint step (a half step, re-aimed) keeps the spacing even round tight curves.
        const mx = p.x + tx * step * 0.5;
        const my = p.y + ty * step * 0.5;
        gradient(f, mx, my, n);
        p.x += n.y * sign * way * step;
        p.y += -n.x * sign * way * step;
        project(p);
        out.push([p.x, p.y, n.x, n.y]);
      }
      return out;
    };
    const behind = run(back, -1).reverse();
    const front = run(ahead, 1);
    gradient(f, p0.x, p0.y, n);
    const all = [...behind, [p0.x, p0.y, n.x, n.y] as [number, number, number, number], ...front];
    // Re-space by true arc length (the crawl's chords are close to `step` but not exact round tight curves).
    const xs0 = all.map((a) => a[0]);
    const ys0 = all.map((a) => a[1]);
    const nx0 = all.map((a) => a[2]);
    const ny0 = all.map((a) => a[3]);
    return LevelPath.resample(xs0, ys0, nx0, ny0, step, -1, behind.length);
  }

  /** Re-spaces a polyline by its true arc length, `step` apart. `s0` is kept, or taken at sample `startIndex`. */
  private static resample(px: number[], py: number[], pnx: number[], pny: number[], step: number, s0: number, startIndex = 0): LevelPath {
    const all = px.map((x, i) => [x, py[i] as number, pnx[i] as number, pny[i] as number] as [number, number, number, number]);
    const cum: number[] = [0];
    for (let i = 1; i < all.length; i++) {
      const a = all[i - 1] as [number, number, number, number];
      const b = all[i] as [number, number, number, number];
      cum.push((cum[i - 1] as number) + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    const total = cum[cum.length - 1] as number;
    const startS = s0 >= 0 ? s0 : (cum[startIndex] as number);
    const m = Math.max(2, Math.round(total / step) + 1);
    const st = total / (m - 1);
    const xs: number[] = [];
    const ys: number[] = [];
    const nxs: number[] = [];
    const nys: number[] = [];
    let j = 0;
    for (let i = 0; i < m; i++) {
      const s = i * st;
      while (j < all.length - 2 && (cum[j + 1] as number) < s) j++;
      const a = all[j] as [number, number, number, number];
      const b = all[j + 1] as [number, number, number, number];
      const len = (cum[j + 1] as number) - (cum[j] as number);
      const u = len > 1e-12 ? Math.min(1, Math.max(0, (s - (cum[j] as number)) / len)) : 0;
      xs.push(a[0] + (b[0] - a[0]) * u);
      ys.push(a[1] + (b[1] - a[1]) * u);
      const nx = a[2] + (b[2] - a[2]) * u;
      const ny = a[3] + (b[3] - a[3]) * u;
      const nl = Math.hypot(nx, ny) || 1;
      nxs.push(nx / nl);
      nys.push(ny / nl);
    }
    return new LevelPath(xs, ys, nxs, nys, st, startS);
  }

  /** The point at arc length `s` (clamped to the path), with tangent and normal. */
  at(s: number, out: PathPoint = { x: 0, y: 0, tx: 1, ty: 0, nx: 0, ny: 1 }): PathPoint {
    const last = this.count - 1;
    const f = Math.min(last, Math.max(0, s / this.step));
    const i = Math.min(last - 1, Math.floor(f));
    const u = f - i;
    const x0 = this.xs[i] as number;
    const y0 = this.ys[i] as number;
    const x1 = this.xs[i + 1] as number;
    const y1 = this.ys[i + 1] as number;
    out.x = x0 + (x1 - x0) * u;
    out.y = y0 + (y1 - y0) * u;
    // Past either end the path goes on straight.
    if (s < 0) {
      out.x += ((x1 - x0) / this.step) * s;
      out.y += ((y1 - y0) / this.step) * s;
    } else if (s > this.length) {
      out.x += ((x1 - x0) / this.step) * (s - this.length);
      out.y += ((y1 - y0) / this.step) * (s - this.length);
    }
    const tl = Math.hypot(x1 - x0, y1 - y0) || 1;
    out.tx = (x1 - x0) / tl;
    out.ty = (y1 - y0) / tl;
    const nx = (this.nxs[i] as number) * (1 - u) + (this.nxs[i + 1] as number) * u;
    const ny = (this.nys[i] as number) * (1 - u) + (this.nys[i + 1] as number) * u;
    const nl = Math.hypot(nx, ny) || 1;
    out.nx = nx / nl;
    out.ny = ny / nl;
    return out;
  }

  /** Arc length of the path point nearest (x, y) (searching all samples, or within `window` m of `near`). */
  nearest(x: number, y: number, near?: number, window = 0.25): number {
    let lo = 0;
    let hi = this.count - 1;
    if (near !== undefined) {
      lo = Math.max(0, Math.floor((near - window) / this.step));
      hi = Math.min(this.count - 1, Math.ceil((near + window) / this.step));
    }
    let best = lo;
    let bd = Infinity;
    for (let i = lo; i <= hi; i++) {
      const dx = (this.xs[i] as number) - x;
      const dy = (this.ys[i] as number) - y;
      const d = dx * dx + dy * dy;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    // Refine on the two neighbouring segments.
    let bestS = best * this.step;
    for (const i of [best - 1, best]) {
      if (i < 0 || i >= this.count - 1) continue;
      const ax = this.xs[i] as number;
      const ay = this.ys[i] as number;
      const bx = this.xs[i + 1] as number;
      const by = this.ys[i + 1] as number;
      const vx = bx - ax;
      const vy = by - ay;
      const l2 = vx * vx + vy * vy;
      if (l2 < 1e-14) continue;
      const u = Math.min(1, Math.max(0, ((x - ax) * vx + (y - ay) * vy) / l2));
      const px = ax + vx * u - x;
      const py = ay + vy * u - y;
      const d = px * px + py * py;
      if (d <= bd + 1e-15) {
        bd = d;
        bestS = (i + u) * this.step;
      }
    }
    return bestS;
  }
}
