/**
 * 2D surface fields for the surface following spine (P2-081). A transition (floor to wall, an edge, a pipe) happens in
 * one plane: the rat's own sagittal plane, `x` forward and `y` up (the body's normal side). Solids are signed distance
 * fields in that plane (negative inside), built from a few primitives. Pure math, no three.js.
 *
 * Two fields per transition: the exact one (clearance, rays, feet on the surface) and a smoothed one whose level sets are
 * the paths the spine and tail follow: inside corners are filleted by a smooth union (`smoothUnion`, radius about 0.85 k)
 * and outside corners rounded (`box` with `round`), so a chain of rigid bones can follow them with small joint bends.
 */

export interface V2 {
  x: number;
  y: number;
}

/** Signed distance (m) from (x, y) to the solid: negative inside. */
export type Field2 = (x: number, y: number) => number;

/** Solid below `y0` (a floor or a table top seen side on). */
export const below =
  (y0: number): Field2 =>
  (_x, y) =>
    y - y0;

/** Solid rectangle [x0, x1] x [y0, y1] with its corners rounded by `round` (the outside stays a true distance). */
export function box(x0: number, x1: number, y0: number, y1: number, round = 0): Field2 {
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const r = Math.max(0, Math.min(round, (x1 - x0) / 2, (y1 - y0) / 2));
  const bx = (x1 - x0) / 2 - r;
  const by = (y1 - y0) / 2 - r;
  return (x, y) => {
    const qx = Math.abs(x - cx) - bx;
    const qy = Math.abs(y - cy) - by;
    const ox = Math.max(qx, 0);
    const oy = Math.max(qy, 0);
    return Math.sqrt(ox * ox + oy * oy) + Math.min(Math.max(qx, qy), 0) - r;
  };
}

/** Solid disc (a pipe or a wire seen end on). */
export const circle =
  (cx: number, cy: number, r: number): Field2 =>
  (x, y) => {
    const dx = x - cx;
    const dy = y - cy;
    return Math.sqrt(dx * dx + dy * dy) - r;
  };

export const union =
  (...fs: Field2[]): Field2 =>
  (x, y) => {
    let d = Infinity;
    for (const f of fs) d = Math.min(d, f(x, y));
    return d;
  };

/** Polynomial smooth minimum: inside corners where the two solids meet are filleted (radius about 0.85 k). */
export function smoothUnion(a: Field2, b: Field2, k: number): Field2 {
  if (k <= 0) return union(a, b);
  return (x, y) => {
    const da = a(x, y);
    const db = b(x, y);
    const h = Math.max(k - Math.abs(da - db), 0) / k;
    return Math.min(da, db) - (h * h * k) / 4;
  };
}

/** Unit gradient (the outward surface normal of the level set through the point), by central differences. */
export function gradient(f: Field2, x: number, y: number, out: V2 = { x: 0, y: 0 }, h = 1e-4): V2 {
  const gx = f(x + h, y) - f(x - h, y);
  const gy = f(x, y + h) - f(x, y - h);
  const l = Math.sqrt(gx * gx + gy * gy);
  if (l < 1e-12) {
    out.x = 0;
    out.y = 1;
  } else {
    out.x = gx / l;
    out.y = gy / l;
  }
  return out;
}

/**
 * A short ray (sphere traced on the field): distance along the unit direction (dx, dy) from (ox, oy) to the surface, or
 * null if nothing is hit within `max`. A start inside the solid returns 0.
 */
export function raycast(f: Field2, ox: number, oy: number, dx: number, dy: number, max: number, eps = 1e-5): number | null {
  let t = 0;
  for (let i = 0; i < 96; i++) {
    const d = f(ox + dx * t, oy + dy * t);
    if (d <= eps) return t;
    t += d;
    if (t > max) return null;
  }
  return null;
}

/** What a transition's solid is made of (plane coordinates, m). */
export interface Profile {
  /** A floor: solid below this height. */
  floor?: number;
  blocks?: ReadonlyArray<{ x0: number; x1: number; y0: number; y1: number }>;
  pipes?: ReadonlyArray<{ cx: number; cy: number; r: number }>;
  /** Outside edges the body arches over (block corners the rat goes round). */
  edges?: readonly V2[];
}

/** Spine path smoothing (P2-081): inside corner fillet (smooth union `k`) and the arch over an outside edge. */
export const PROFILE_SMOOTH = { k: 0.1, edge: 0.02, edgeK: 0.04, tailEdge: 0.045, tailEdgeK: 0.06 } as const;

/**
 * The exact solid of a profile and the smoothed one the spine path is a level set of: inside corners (floor to wall, a
 * pipe on the floor) are filleted by a smooth union, and every outside edge gets a small round bulge blended on, so the
 * spine arches over the edge (a radius of the spine height plus `edge`, centred on the edge) instead of folding round it.
 * The tail's field has a bigger bulge (`tailEdge`): its path runs close to the surface and bridges the edge.
 */
export function profileFields(p: Profile, scale = 1): { solid: Field2; spine: Field2; tail: Field2 } {
  const parts: Field2[] = [...(p.blocks ?? []).map((b) => box(b.x0, b.x1, b.y0, b.y1)), ...(p.pipes ?? []).map((c) => circle(c.cx, c.cy, c.r))];
  const body = parts.length > 1 ? union(...parts) : (parts[0] ?? ((): number => Infinity));
  const solid = p.floor !== undefined ? union(below(p.floor), body) : body;
  const arch = (r: number, k: number): Field2 => {
    let f = body;
    for (const e of p.edges ?? []) f = smoothUnion(f, circle(e.x, e.y, r * scale), k * scale);
    return p.floor !== undefined ? smoothUnion(below(p.floor), f, PROFILE_SMOOTH.k * scale) : f;
  };
  // The tail lies close to the surface, so its way over an edge needs a bigger bulge for the same radius.
  return { solid, spine: arch(PROFILE_SMOOTH.edge, PROFILE_SMOOTH.edgeK), tail: arch(PROFILE_SMOOTH.tailEdge, PROFILE_SMOOTH.tailEdgeK) };
}
