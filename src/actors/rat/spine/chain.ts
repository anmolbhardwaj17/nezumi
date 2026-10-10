import type { V2 } from './field';

/**
 * Follow the leader spine (P2-081, Anmol 2026-10-09, VERIFY.md rubric 17). Pure 2D math in the transition plane (x
 * forward, y up, meters), unit tested without three.js.
 *
 * `Trail` is the breadcrumb trail of the lead (the snout end of the spine line): every point the lead passed, oldest
 * first. `solveChain` puts the joints of the spine on it: the first joint is the lead, each next one is the point on the
 * trail, further back, at exactly the segment's length from the joint before (a chord, so segment lengths are exact on
 * curves). A joint whose bend would pass the limit is turned back to the limit and the rest of the chain goes on from
 * there, so a sharp corner in the trail is spread over several joints instead of one. An optional `clear` pushes any
 * joint closer to the surface than its clearance back out along the surface normal (short rays along the body).
 */

/** Breadcrumbs of the lead, oldest first, at least `minStep` apart. */
export class Trail {
  readonly xs: number[] = [];
  readonly ys: number[] = [];
  constructor(readonly minStep = 0.0015) {}

  get count(): number {
    return this.xs.length;
  }

  clear(): void {
    this.xs.length = 0;
    this.ys.length = 0;
  }

  last(out: V2 = { x: 0, y: 0 }): V2 {
    out.x = this.xs[this.xs.length - 1] ?? 0;
    out.y = this.ys[this.ys.length - 1] ?? 0;
    return out;
  }

  /**
   * The lead is now at (x, y). Moving on adds a breadcrumb (when it is `minStep` past the last one; the newest point
   * always follows the lead); moving back over the trail (climbing down) eats the crumbs it passes, so the body behind
   * still lies on the way it came. P2-117: a repeated crumb (no direction) is dropped instead of stopping the eating, and
   * a lead moving back along the last segment slides the newest crumb back instead of laying a crumb that folds the
   * trail over itself (both made a rat climbing down hang head down from the wall).
   */
  lead(x: number, y: number): void {
    const n = this.xs.length;
    if (n === 0) {
      this.xs.push(x);
      this.ys.push(y);
      return;
    }
    // Backing up: drop crumbs that are now ahead of the lead (closer to the crumb before them than the lead is).
    while (this.xs.length >= 3) {
      const k = this.xs.length;
      const ax = this.xs[k - 3] as number;
      const ay = this.ys[k - 3] as number;
      const bx = this.xs[k - 2] as number;
      const by = this.ys[k - 2] as number;
      // The crumb b is behind the lead if the lead lies beyond b along the a to b direction.
      const vx = bx - ax;
      const vy = by - ay;
      if (vx * vx + vy * vy > 1e-14 && (x - bx) * vx + (y - by) * vy >= 0) break;
      this.xs.splice(k - 2, 1);
      this.ys.splice(k - 2, 1);
    }
    const k = this.xs.length;
    const px = this.xs[k - 2];
    const py = this.ys[k - 2];
    if (k >= 2 && px !== undefined && py !== undefined) {
      const lx = this.xs[k - 1] as number;
      const ly = this.ys[k - 1] as number;
      // The newest crumb is the lead itself; it becomes fixed once it is minStep past the one before, never while the
      // lead moves back along the last segment.
      const back = (x - lx) * (lx - px) + (y - ly) * (ly - py) < 0;
      if (back || Math.hypot(x - px, y - py) < this.minStep) {
        this.xs[k - 1] = x;
        this.ys[k - 1] = y;
        return;
      }
    }
    this.xs.push(x);
    this.ys.push(y);
  }

  /** Length of the whole trail (m). */
  length(): number {
    let L = 0;
    for (let i = 1; i < this.xs.length; i++) L += Math.hypot((this.xs[i] as number) - (this.xs[i - 1] as number), (this.ys[i] as number) - (this.ys[i - 1] as number));
    return L;
  }

  /** Puts crumbs in front of the oldest one (oldest first), used to backfill a trail from a known path. */
  prepend(xs: readonly number[], ys: readonly number[]): void {
    this.xs.unshift(...xs);
    this.ys.unshift(...ys);
  }

  /** Keeps only the newest crumbs that cover `keep` m behind the lead. */
  trim(keep: number): void {
    let L = 0;
    for (let i = this.xs.length - 1; i > 0; i--) {
      L += Math.hypot((this.xs[i] as number) - (this.xs[i - 1] as number), (this.ys[i] as number) - (this.ys[i - 1] as number));
      if (L > keep) {
        if (i - 1 > 0) {
          this.xs.splice(0, i - 1);
          this.ys.splice(0, i - 1);
        }
        return;
      }
    }
  }
}

/** Distance to the surface below a point and its outward normal (from short rays), or null when nothing is near. */
export type ClearFn = (x: number, y: number) => { d: number; nx: number; ny: number } | null;

export interface ChainOpts {
  /** Segment lengths from the lead backward (segment i joins joint i to joint i + 1). */
  lengths: readonly number[];
  /** Largest bend between two segments (rad). */
  limit: number;
  /** Least distance from the surface per joint (m), with `clear`. */
  clearance?: readonly number[];
  clear?: ClearFn;
  /** Direction (rad) the first segment is bent against (a tail continues the pelvis), limited by `startLimit`. */
  startAngle?: number;
  startLimit?: number;
}

export interface ChainResult {
  /** Joint positions from the lead (0) backward, packed x, y. */
  px: Float64Array;
  py: Float64Array;
  /** Direction angle (rad, atan2(dy, dx) of the vector toward the lead) of each segment. */
  angle: Float64Array;
  /** How many joints had to be turned back to the bend limit (0 when the trail is smooth enough). */
  limited: number;
}

export function makeChainResult(joints: number): ChainResult {
  return { px: new Float64Array(joints), py: new Float64Array(joints), angle: new Float64Array(Math.max(0, joints - 1)), limited: 0 };
}

const wrap = (a: number): number => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

/**
 * Places the chain on the trail (see the file header). `out` must have `lengths.length + 1` joints. Past the oldest
 * crumb the chain goes on straight along the trail's first segment.
 */
export function solveChain(trail: Trail, o: ChainOpts, out: ChainResult): ChainResult {
  const xs = trail.xs;
  const ys = trail.ys;
  const n = xs.length;
  const J = o.lengths.length + 1;
  out.limited = 0;
  if (n === 0) {
    out.px.fill(0);
    out.py.fill(0);
    out.angle.fill(0);
    return out;
  }
  let jx = xs[n - 1] as number;
  let jy = ys[n - 1] as number;
  out.px[0] = jx;
  out.py[0] = jy;
  // Search position on the trail: segment (seg - 1, seg) and the parameter along it of the current joint.
  let seg = n - 1;
  let segT = 1;
  let prevAngle = o.startAngle ?? NaN;
  for (let k = 1; k < J; k++) {
    const L = o.lengths[k - 1] as number;
    let found = false;
    let cx = 0;
    let cy = 0;
    const lastSeg = seg;
    const lastT = segT;
    // Walk back along the trail for the first point at distance L from the joint.
    while (seg >= 1) {
      const ax = xs[seg - 1] as number;
      const ay = ys[seg - 1] as number;
      const bx = xs[seg] as number;
      const by = ys[seg] as number;
      // Point on the segment: b + (a - b) u, u from (1 - segT) (where we are) toward 1 (the older end).
      const vx = ax - bx;
      const vy = ay - by;
      const wx = bx - jx;
      const wy = by - jy;
      const A = vx * vx + vy * vy;
      const B = 2 * (vx * wx + vy * wy);
      const C = wx * wx + wy * wy - L * L;
      const u0 = 1 - segT;
      if (A > 1e-16) {
        const disc = B * B - 4 * A * C;
        if (disc >= 0) {
          const sq = Math.sqrt(disc);
          const u1 = (-B - sq) / (2 * A);
          const u2 = (-B + sq) / (2 * A);
          // The nearest root past where we are (the chain only moves back along the trail).
          let u = Infinity;
          for (const r of [u1, u2]) if (r >= u0 - 1e-9 && r <= 1 + 1e-9 && r < u) u = r;
          if (u !== Infinity) {
            cx = bx + vx * u;
            cy = by + vy * u;
            segT = 1 - u;
            found = true;
            break;
          }
        }
      }
      seg--;
      segT = 1;
    }
    if (!found && lastSeg >= 1) {
      // The joint is off the trail by more than a segment (turned back to the limit round a tight corner): aim at the
      // trail a segment's length further back from where the search was, so the chain comes back onto it.
      const back = pointBack(xs, ys, lastSeg, lastT, L);
      if (back) {
        const dx = back.x - jx;
        const dy = back.y - jy;
        const l = Math.hypot(dx, dy) || 1;
        cx = jx + (dx / l) * L;
        cy = jy + (dy / l) * L;
        seg = back.seg;
        segT = back.t;
        found = true;
      }
    }
    if (!found) {
      // Off the old end: straight on along the oldest segment's direction (or the last segment angle).
      let dx: number;
      let dy: number;
      if (n >= 2) {
        dx = (xs[0] as number) - (xs[1] as number);
        dy = (ys[0] as number) - (ys[1] as number);
      } else {
        dx = -Math.cos(Number.isNaN(prevAngle) ? 0 : prevAngle);
        dy = -Math.sin(Number.isNaN(prevAngle) ? 0 : prevAngle);
      }
      const l = Math.hypot(dx, dy) || 1;
      cx = jx + (dx / l) * L;
      cy = jy + (dy / l) * L;
      seg = 0;
      segT = 1;
    }
    // Direction toward the lead of this segment.
    let ang = Math.atan2(jy - cy, jx - cx);
    if (!Number.isNaN(prevAngle)) {
      const bend = wrap(ang - prevAngle);
      const lim = k === 1 && o.startLimit !== undefined ? o.startLimit : o.limit;
      if (Math.abs(bend) > lim) {
        ang = prevAngle + Math.sign(bend) * lim;
        cx = jx - Math.cos(ang) * L;
        cy = jy - Math.sin(ang) * L;
        out.limited++;
        // Go on from the trail point nearest the turned joint.
        const near = nearestOnTrail(xs, ys, cx, cy, seg);
        seg = near.seg;
        segT = near.t;
      }
    }
    if (o.clear && o.clearance) {
      const c = o.clear(cx, cy);
      const need = o.clearance[k] ?? 0;
      if (c && c.d < need) {
        cx += c.nx * (need - c.d);
        cy += c.ny * (need - c.d);
        // Keep the length: put the pushed joint back at L from the one before, along the new direction.
        const dx = cx - jx;
        const dy = cy - jy;
        const l = Math.hypot(dx, dy) || 1;
        cx = jx + (dx / l) * L;
        cy = jy + (dy / l) * L;
        ang = Math.atan2(jy - cy, jx - cx);
      }
    }
    out.px[k] = cx;
    out.py[k] = cy;
    out.angle[k - 1] = ang;
    prevAngle = ang;
    jx = cx;
    jy = cy;
  }
  return out;
}

/** The trail point `L` m of arc further back from (seg, t), or null past the old end. */
function pointBack(xs: readonly number[], ys: readonly number[], seg: number, t: number, L: number): { x: number; y: number; seg: number; t: number } | null {
  let left = L;
  let s = seg;
  let u = 1 - t; // along (b -> a) from b
  while (s >= 1) {
    const ax = xs[s - 1] as number;
    const ay = ys[s - 1] as number;
    const bx = xs[s] as number;
    const by = ys[s] as number;
    const len = Math.hypot(ax - bx, ay - by);
    const rest = len * (1 - u);
    if (rest >= left && len > 1e-12) {
      const nu = u + left / len;
      return { x: bx + (ax - bx) * nu, y: by + (ay - by) * nu, seg: s, t: 1 - nu };
    }
    left -= rest;
    s--;
    u = 0;
  }
  return null;
}

function nearestOnTrail(xs: readonly number[], ys: readonly number[], x: number, y: number, upTo: number): { seg: number; t: number } {
  let best = { seg: 0, t: 1, d: Infinity };
  for (let s = Math.min(upTo, xs.length - 1); s >= 1; s--) {
    const ax = xs[s - 1] as number;
    const ay = ys[s - 1] as number;
    const bx = xs[s] as number;
    const by = ys[s] as number;
    const vx = ax - bx;
    const vy = ay - by;
    const l2 = vx * vx + vy * vy;
    const u = l2 > 1e-16 ? Math.min(1, Math.max(0, ((x - bx) * vx + (y - by) * vy) / l2)) : 0;
    const px = bx + vx * u - x;
    const py = by + vy * u - y;
    const d = px * px + py * py;
    if (d < best.d) best = { seg: s, t: 1 - u, d };
  }
  return { seg: best.seg, t: best.t };
}

/** Bends between consecutive segments (rad, + turns the front up relative to the segment behind it). */
export function chainBends(r: ChainResult, out: number[] = []): number[] {
  out.length = 0;
  for (let i = 0; i + 1 < r.angle.length; i++) out.push(wrap((r.angle[i] as number) - (r.angle[i + 1] as number)));
  return out;
}

export const wrapAngle = wrap;
