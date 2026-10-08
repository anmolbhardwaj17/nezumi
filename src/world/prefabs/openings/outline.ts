/**
 * 2D outlines of openings (P2-048, VERIFY.md rubric 9). Pure math, no three: a list of [x, y] points in meters, x across
 * the opening (0 is its centre line) and y up from its sill (0 is the floor). The outline is an open polyline from the
 * bottom right corner, up the right side, over the top and down to the bottom left corner; the sill is the closing edge.
 *
 * A gnawed hole is never a clean rectangle: `archOutline` is an arch with a rounded top whose edge is pushed OUTWARD by
 * chew noise and bites (semicircular notches), so the nominal width and height are always free (squeeze clearance holds).
 */
export type Pt = [number, number];

/** Deterministic value noise in [0, 1) from a number and a seed. */
function hash01(x: number, seed: number): number {
  const s = Math.sin(x * 127.1 + seed * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Smooth 1D noise in [0, 1) (cosine interpolated lattice), period free. */
export function noise1(t: number, seed: number): number {
  const i = Math.floor(t);
  const f = t - i;
  const a = hash01(i, seed);
  const b = hash01(i + 1, seed);
  const u = (1 - Math.cos(f * Math.PI)) / 2;
  return a + (b - a) * u;
}

export interface ArchSpec {
  /** Clear width at the sill and up to the spring line. */
  w: number;
  /** Clear height at the crown. */
  h: number;
  /** Where the rounded top starts (default h - w / 2: a semicircle when the arch is tall enough). */
  spring?: number;
  /** Mean outward chew of the edge, meters (0 = a clean arch). */
  chew?: number;
  /** Number of bites: semicircular notches along the edge. */
  bites?: number;
  /** Bite radius, meters. */
  biteR?: number;
  seed?: number;
  /** Points along the whole outline (more for a big opening). */
  n?: number;
  /** Lean of the arch (the crown shifts by lean x h; a gnawed hole is rarely symmetric). */
  lean?: number;
}

interface BasePoint {
  p: Pt;
  /** Outward unit normal of the clean outline. */
  nrm: Pt;
  /** Arc length position 0..1 along the outline. */
  u: number;
}

/** The clean arch, sampled evenly by arc length, with outward normals. */
function cleanArch(s: ArchSpec): BasePoint[] {
  const hw = s.w / 2;
  const spring = Math.max(0, Math.min(s.h, s.spring ?? s.h - hw));
  const rise = s.h - spring;
  const lean = s.lean ?? 0;
  const n = Math.max(16, s.n ?? 48);
  // Piecewise path: right side (0..spring), the elliptic top (angle 0..PI), left side (spring..0).
  const sideLen = spring;
  const topLen = (Math.PI / 2) * (3 * (hw + rise) - Math.sqrt((3 * hw + rise) * (hw + 3 * rise))); // Ramanujan, half ellipse
  const total = 2 * sideLen + topLen;
  const out: BasePoint[] = [];
  for (let i = 0; i <= n; i++) {
    const d = (i / n) * total;
    let p: Pt;
    let nrm: Pt;
    if (d <= sideLen && sideLen > 0) {
      p = [hw, d];
      nrm = [1, 0];
    } else if (d >= sideLen + topLen && sideLen > 0) {
      p = [-hw, spring - (d - sideLen - topLen)];
      nrm = [-1, 0];
    } else {
      const a = Math.min(1, Math.max(0, (d - sideLen) / topLen)) * Math.PI;
      const ex = Math.cos(a);
      const ey = Math.sin(a);
      p = [hw * ex + lean * rise * ey * ey, spring + rise * ey];
      // Normal of the ellipse (x / a^2, y / b^2), normalised.
      const nx = ex / Math.max(1e-6, hw);
      const ny = ey / Math.max(1e-6, rise);
      const l = Math.hypot(nx, ny) || 1;
      nrm = [nx / l, ny / l];
    }
    out.push({ p, nrm, u: i / n });
  }
  return out;
}

/** Outward displacement of the edge at arc position u: chew noise plus bites, faded out right at the sill. */
function chewAt(s: ArchSpec, u: number, y: number): number {
  const chew = s.chew ?? 0;
  if (chew <= 0) return 0;
  const seed = s.seed ?? 1;
  let d = chew * (0.25 + 0.75 * (0.6 * noise1(u * 9, seed) + 0.4 * noise1(u * 23, seed + 7)));
  const bites = s.bites ?? 0;
  const r = s.biteR ?? chew * 1.6;
  const perim = 1;
  for (let k = 0; k < bites; k++) {
    // Bites stay off the bottom 8 percent of the outline at each end (the sill corners stay put).
    const c = 0.1 + 0.8 * hash01(k * 3.7 + 1, seed + 13);
    const half = (r / Math.max(0.05, s.w + 2 * s.h)) * perim * 1.2;
    const t = (u - c) / half;
    if (Math.abs(t) < 1) d += r * Math.sqrt(1 - t * t) * (0.6 + 0.4 * hash01(k, seed + 29));
  }
  // Taper to a third at the sill so the corners meet the floor where the wall cut does.
  const fade = Math.min(1, y / Math.max(0.005, s.h * 0.12));
  return d * (0.35 + 0.65 * fade);
}

/** A gnawed arch: rounded top, chewed and bitten edge (always outside the clean arch). */
export function archOutline(s: ArchSpec): Pt[] {
  return cleanArch(s).map(({ p, nrm, u }) => {
    const d = chewAt(s, u, p[1]);
    return [p[0] + nrm[0] * d, Math.max(0, p[1] + nrm[1] * d)] as Pt;
  });
}

/** A closed circle (a hatch or pipe hole) centred on (0, cy), optionally chewed. Closed loop, no sill. */
export function circleOutline(r: number, cy: number, n = 32, chew = 0, seed = 1): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const d = chew > 0 ? chew * (0.3 + 0.7 * noise1((i / n) * 11, seed)) : 0;
    out.push([Math.cos(a) * (r + d), cy + Math.sin(a) * (r + d)]);
  }
  return out;
}

/** A rectangle (grates, slots: real shapes that stay rectangular), counter clockwise, centred on x = 0, sill at y0. */
export function rectOutline(w: number, h: number, y0 = 0): Pt[] {
  return [[w / 2, y0], [w / 2, y0 + h], [-w / 2, y0 + h], [-w / 2, y0]];
}

/** Moves every point by (dx, dy). */
export const shiftOutline = (pts: readonly Pt[], dx: number, dy: number): Pt[] => pts.map(([x, y]) => [x + dx, y + dy]);

/** Ray casting point in polygon (closed by joining the last point to the first). */
export function insidePolygon(pts: readonly Pt[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i] as Pt;
    const [xj, yj] = pts[j] as Pt;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi) inside = !inside;
  }
  return inside;
}

/** True when the rectangle [x0, x1] x [y0, y1] lies inside the outline (sampled on a grid, edges included). */
export function containsRect(pts: readonly Pt[], x0: number, x1: number, y0: number, y1: number, steps = 8): boolean {
  for (let i = 0; i <= steps; i++) {
    for (let j = 0; j <= steps; j++) {
      const x = x0 + ((x1 - x0) * i) / steps;
      const y = y0 + ((y1 - y0) * j) / steps;
      if (!insidePolygon(pts, x, y)) return false;
    }
  }
  return true;
}

/** Bounding box [minX, minY, maxX, maxY]. */
export function boundsOf2(pts: readonly Pt[]): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return [x0, y0, x1, y1];
}

/** Signed area (positive when counter clockwise). */
export function areaOf(pts: readonly Pt[]): number {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i] as Pt;
    const [xj, yj] = pts[j] as Pt;
    a += xj * yi - xi * yj;
  }
  return a / 2;
}

/** Scales an outline about its sill centre (x = 0, y = 0) and pushes it out by a margin (a wall cut a little wider than the hole). */
export function grownOutline(pts: readonly Pt[], margin: number): Pt[] {
  const [x0, , x1, y1] = boundsOf2(pts);
  const cx = (x0 + x1) / 2;
  const sx = (x1 - x0 + 2 * margin) / Math.max(1e-6, x1 - x0);
  const sy = (y1 + margin) / Math.max(1e-6, y1);
  return pts.map(([x, y]) => [cx + (x - cx) * sx, y * sy]);
}
