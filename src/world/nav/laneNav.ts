import type { Vec3Tuple } from '../../core/events';

/**
 * What a guard asks of his walkable ground (`Guard.plan`, his search spots, his spawn snap): the region's recast navmesh
 * (`HumanNav`) or a lane he never leaves (`LaneNav`).
 */
export interface GuardNav {
  findPath(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple[] | null;
  closestPoint(p: Vec3Tuple): Vec3Tuple | null;
}

/** Half the width (m) of a catwalk lane (M18's walkway is 0.6 m): what a guard's drawn wedge keeps to (`ConeView.ground`). */
export const LANE_HALF_WIDTH = 0.3;

/** How far (m) a point may be from the lane, across and up or down, and still be taken onto it. */
export const LANE_SNAP = { across: 4.0, vertical: 2.5 } as const;

/**
 * P3-034: a walkable lane as a polyline (M18's roof walkway: a 0.6 m steel catwalk 4.9 m over the arcade floor, too narrow
 * for the recast mesh's 0.25 m agent radius and off the region's floor mesh). Every path runs along the line, so a guard on it
 * never steps off: a goal off the lane (a rat hanging out over the arcade) is taken to the lane point nearest it; a goal more
 * than `LANE_SNAP` away (the arcade floor under the walkway) has no path, and he stays on the lane. Pure.
 */
export class LaneNav implements GuardNav {
  private readonly pts: Vec3Tuple[];
  /** Distance along the lane at each point. */
  private readonly at: number[];

  constructor(points: readonly Vec3Tuple[]) {
    if (points.length < 2) throw new Error('a lane needs two points');
    this.pts = points.map((p) => [p[0], p[1], p[2]] as Vec3Tuple);
    this.at = [0];
    for (let i = 1; i < this.pts.length; i++) {
      const a = this.pts[i - 1] as Vec3Tuple;
      const b = this.pts[i] as Vec3Tuple;
      this.at.push((this.at[i - 1] as number) + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
    }
  }

  get length(): number {
    return this.at[this.at.length - 1] as number;
  }

  /** The lane point nearest `p` on the floor plane: its distance along the lane and the point; null when off the lane. */
  project(p: Vec3Tuple): { s: number; point: Vec3Tuple } | null {
    let best: { s: number; point: Vec3Tuple; d: number } | null = null;
    for (let i = 1; i < this.pts.length; i++) {
      const a = this.pts[i - 1] as Vec3Tuple;
      const b = this.pts[i] as Vec3Tuple;
      const dx = b[0] - a[0];
      const dz = b[2] - a[2];
      const len2 = dx * dx + dz * dz;
      const u = len2 > 1e-12 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[2] - a[2]) * dz) / len2)) : 0;
      const q: Vec3Tuple = [a[0] + dx * u, a[1] + (b[1] - a[1]) * u, a[2] + dz * u];
      const d = Math.hypot(p[0] - q[0], p[2] - q[2]);
      if (!best || d < best.d) best = { s: (this.at[i - 1] as number) + u * ((this.at[i] as number) - (this.at[i - 1] as number)), point: q, d };
    }
    if (!best || best.d > LANE_SNAP.across || Math.abs(p[1] - best.point[1]) > LANE_SNAP.vertical) return null;
    return { s: best.s, point: best.point };
  }

  /** Flat distance (m) from (x, z) to the lane line (its nearest point, ends included). */
  across(x: number, z: number): number {
    let best = Infinity;
    for (let i = 1; i < this.pts.length; i++) {
      const a = this.pts[i - 1] as Vec3Tuple;
      const b = this.pts[i] as Vec3Tuple;
      const dx = b[0] - a[0];
      const dz = b[2] - a[2];
      const len2 = dx * dx + dz * dz;
      const u = len2 > 1e-12 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / len2)) : 0;
      best = Math.min(best, Math.hypot(x - (a[0] + dx * u), z - (a[2] + dz * u)));
    }
    return best;
  }

  closestPoint(p: Vec3Tuple): Vec3Tuple | null {
    return this.project(p)?.point ?? null;
  }

  /** From the lane point nearest `a` to the one nearest `b`, through the lane's corners between them. */
  findPath(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple[] | null {
    const pa = this.project(a);
    const pb = this.project(b);
    if (!pa || !pb) return null;
    const out: Vec3Tuple[] = [pa.point];
    const fwd = pb.s >= pa.s;
    for (let i = 0; i < this.pts.length; i++) {
      const k = fwd ? i : this.pts.length - 1 - i;
      const s = this.at[k] as number;
      if (fwd ? s > pa.s && s < pb.s : s < pa.s && s > pb.s) out.push([...(this.pts[k] as Vec3Tuple)]);
    }
    out.push(pb.point);
    return out;
  }
}
