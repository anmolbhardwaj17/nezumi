import * as THREE from 'three';
import { flat, hashNoise, type PartBuilder, type V3 } from '../parts';
import type { PropMatId } from '../propMats';
import { archOutline, areaOf, circleOutline, rectOutline, type ArchSpec, type Pt } from './outline';

/**
 * Opening kit (P2-048, VERIFY.md rubric 9): the pieces every hole, gap and grate is made of, drawn into a PartBuilder so
 * a finished opening merges per surface like any prop. Openings are built facing +z with the wall face at z = 0 and the
 * sill on the floor (y = 0); the inside of the wall is -z. Regions cut the wall with the outline the builder returns
 * (cut.ts), so the inside really shows through.
 *
 * Every interior gets depth: a liner (the tunnel walls), baked ambient occlusion (vertex colours darken with depth and
 * toward corners), gnaw marks, crumbs and dust at the threshold, and where the far side is lit, a little light leaking.
 */

const rnd = (i: number, seed: number): number => (hashNoise(i * 1.37 + 0.11, seed * 0.71 + 0.3, 3.3, seed) + 1) / 2;
const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** Makes a loop counter clockwise (seen from +z). */
export function ccw(pts: readonly Pt[]): Pt[] {
  return areaOf(pts) >= 0 ? [...pts] : [...pts].reverse();
}

/** Unit normals of a polyline that point out of a counter clockwise loop. */
export function outwardNormals(pts: readonly Pt[], closed: boolean): Pt[] {
  const n = pts.length;
  return pts.map((_, i) => {
    const a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)] as Pt;
    const b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)] as Pt;
    const tx = b[0] - a[0];
    const ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1;
    return [ty / l, -tx / l] as Pt;
  });
}

/** Flips every triangle when the mean normal points away from `want`. */
function orient(geo: THREE.BufferGeometry, want: THREE.Vector3): THREE.BufferGeometry {
  geo.computeVertexNormals();
  const nor = geo.getAttribute('normal') as THREE.BufferAttribute;
  let dot = 0;
  for (let i = 0; i < nor.count; i++) dot += nor.getX(i) * want.x + nor.getY(i) * want.y + nor.getZ(i) * want.z;
  if (dot < 0) {
    const idx = geo.index;
    if (idx) {
      for (let i = 0; i + 2 < idx.count; i += 3) {
        const t = idx.getX(i + 1);
        idx.setX(i + 1, idx.getX(i + 2));
        idx.setX(i + 2, t);
      }
      idx.needsUpdate = true;
    }
    geo.computeVertexNormals();
  }
  return geo;
}

/** A band on the face plane between two polylines with the same point count (outer edge and inner edge), facing +z (or -z). */
export function ringStrip(outer: readonly Pt[], inner: readonly Pt[], z: number, facing: 1 | -1 = 1, closed = false): THREE.BufferGeometry {
  const n = Math.min(outer.length, inner.length);
  const pos: number[] = [];
  for (let i = 0; i < n; i++) pos.push((outer[i] as Pt)[0], (outer[i] as Pt)[1], z, (inner[i] as Pt)[0], (inner[i] as Pt)[1], z);
  const idx: number[] = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % n;
    const o0 = i * 2, i0 = i * 2 + 1, o1 = j * 2, i1 = j * 2 + 1;
    idx.push(i0, o0, o1, i0, o1, i1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return orient(g, new THREE.Vector3(0, 0, facing));
}

export interface LinerRing {
  /** Distance into the wall (positive = deeper, the ring sits at z = -depth). */
  depth: number;
  scale: number;
  dx: number;
  dy: number;
}

/**
 * The inside of a tunnel: the outline swept into the wall through `rings`, facing inward. An open outline (an arch,
 * whose sill is the floor) gets a separate flat floor strip so the corner between wall and floor stays crisp.
 */
export function liner(outline: readonly Pt[], closed: boolean, rings: readonly LinerRing[], pivot: Pt = [0, 0]): { walls: THREE.BufferGeometry; floor: THREE.BufferGeometry | null } {
  const loop = ccw(outline);
  const n = loop.length;
  const ringPt = (r: LinerRing, p: Pt): V3 => [pivot[0] + (p[0] - pivot[0]) * r.scale + r.dx, pivot[1] + (p[1] - pivot[1]) * r.scale + r.dy, -r.depth];
  const pos: number[] = [];
  for (const r of rings) for (const p of loop) pos.push(...ringPt(r, p));
  const idx: number[] = [];
  const segs = closed ? n : n - 1;
  for (let k = 0; k + 1 < rings.length; k++) {
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % n;
      const a = k * n + i, b = k * n + j, c = (k + 1) * n + i, d = (k + 1) * n + j;
      // Counter clockwise loop swept toward -z: (a, b, c) faces inward.
      idx.push(a, b, c, b, d, c);
    }
  }
  const walls = new THREE.BufferGeometry();
  walls.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  walls.setIndex(idx);
  walls.computeVertexNormals();
  let floor: THREE.BufferGeometry | null = null;
  if (!closed) {
    const fp: number[] = [];
    const first = loop[0] as Pt;
    const last = loop[n - 1] as Pt;
    for (const r of rings) fp.push(...ringPt(r, first), ...ringPt(r, last));
    const fi: number[] = [];
    for (let k = 0; k + 1 < rings.length; k++) fi.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
    floor = new THREE.BufferGeometry();
    floor.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
    floor.setIndex(fi);
    orient(floor, new THREE.Vector3(0, 1, 0));
  }
  return { walls, floor };
}

/** A flat polygon (the back of a blind tunnel) at depth `z`, facing +z. */
export function capPolygon(pts: readonly Pt[], z: number, facing: 1 | -1 = 1): THREE.BufferGeometry {
  const shape = new THREE.Shape(ccw(pts).map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ShapeGeometry(shape, 1);
  g.translate(0, 0, z);
  return orient(g, new THREE.Vector3(0, 0, facing));
}

/**
 * The far end of a tunnel that opens onto somewhere lit (a sewer, the kitchen up the riser): the end polygon in the unlit
 * glow surface, bright in the middle (or toward `bias`) and fading to black at the rim, so the tunnel reads as a long
 * tube with light at the end instead of a flat black disc. Colours stay well under the bloom threshold.
 */
export function backGlow(b: PartBuilder, pts: readonly Pt[], z: number, color: number, bias: Pt = [0, 0]): void {
  let cx = 0, cy = 0;
  for (const [x, y] of pts) { cx += x; cy += y; }
  cx /= pts.length;
  cy /= pts.length;
  let r = 0;
  for (const [x, y] of pts) r = Math.max(r, Math.hypot(x - cx, y - cy));
  const from = b.parts.length;
  b.add('glow', color, capPolygon(pts, z));
  b.shade(from, (x, y) => {
    const d = Math.min(1, Math.hypot(x - cx - bias[0] * r, y - cy - bias[1] * r) / r);
    return 0.05 + 0.95 * Math.pow(1 - d, 2);
  });
}

/** Rings of a tunnel that narrows a little and bends to one side as it goes in. */
export function tunnelRings(depth: number, opts: { n?: number; taper?: number; bend?: number; drop?: number; start?: number } = {}): LinerRing[] {
  const n = Math.max(2, opts.n ?? 5);
  const start = opts.start ?? 0;
  const out: LinerRing[] = [];
  for (let k = 0; k <= n; k++) {
    const f = k / n;
    const e = f * f;
    out.push({ depth: start + (depth - start) * f, scale: 1 - (1 - (opts.taper ?? 0.85)) * f, dx: (opts.bend ?? 0) * e, dy: (opts.drop ?? 0) * e });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Small debris

/** A crumb or chip resting on the floor (flat shaded, squashed, turned). */
export function crumb(b: PartBuilder, mat: PropMatId, color: number, x: number, z: number, r: number, seed: number, y0 = 0): void {
  const g = flat(new THREE.IcosahedronGeometry(r, 0));
  const sy = 0.45 + 0.25 * rnd(seed, 2);
  b.add(mat, color, g, { at: [x, y0 + r * sy * 0.75, z], rot: [0.3 * (rnd(seed, 3) - 0.5), rnd(seed, 4) * Math.PI * 2, 0.3 * (rnd(seed, 5) - 0.5)], scale: [1 + 0.4 * rnd(seed, 6), sy, 0.8 + 0.3 * rnd(seed, 7)] });
}

/** A flat irregular dust film on the floor (1 mm above it so it never fights the floor). */
export function dustPatch(b: PartBuilder, x: number, z: number, rx: number, rz: number, seed: number, color = 0x77726a, y0 = 0): void {
  const pts: THREE.Vector2[] = [];
  const n = 14;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 0.62 + 0.38 * rnd(i, seed);
    pts.push(new THREE.Vector2(Math.cos(a) * rx * k, Math.sin(a) * rz * k));
  }
  const g = new THREE.ShapeGeometry(new THREE.Shape(pts), 1);
  g.rotateX(-Math.PI / 2);
  b.add('cloth', color, orient(g, new THREE.Vector3(0, 1, 0)), { at: [x, y0 + 0.0009, z] });
}

/** A dust bunny: a few lumpy grey puffs with lint threads. */
export function dustBunny(b: PartBuilder, x: number, z: number, r: number, seed: number, y0 = 0): void {
  for (let k = 0; k < 3; k++) {
    const g = new THREE.IcosahedronGeometry(r * (0.75 - k * 0.15), 1);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const s = 1 + 0.35 * hashNoise(p.getX(i) * 300, p.getY(i) * 300, p.getZ(i) * 300, seed + k);
      p.setXYZ(i, p.getX(i) * s, p.getY(i) * s, p.getZ(i) * s);
    }
    const dx = (rnd(k, seed) - 0.5) * r * 1.4;
    const dz = (rnd(k + 5, seed) - 0.5) * r * 1.2;
    b.add('cloth', k === 1 ? 0x9a958c : 0x86817a, flat(g), { at: [x + dx, y0 + r * 0.32, z + dz], scale: [1.2, 0.55, 1] });
  }
  // Lint threads trailing off.
  for (let k = 0; k < 2; k++) {
    const a = rnd(k + 11, seed) * Math.PI * 2;
    b.box('cloth', 0x8c877e, [0.0012, 0.0008, r * 1.8], { at: [x + Math.cos(a) * r, y0 + 0.0008, z + Math.sin(a) * r], rot: [0, a, 0] });
  }
}

/** Two parallel incisor grooves (a gnaw mark) on a face at depth z, running along `dir` (unit, in the face plane). */
export function gnawPair(b: PartBuilder, mat: PropMatId, color: number, x: number, y: number, z: number, dir: Pt, len: number): void {
  const ang = Math.atan2(dir[1], dir[0]) - Math.PI / 2;
  const px = -dir[1];
  const py = dir[0];
  for (const s of [-1, 1]) b.box(mat, color, [0.0015, len, 0.0012], { at: [x + px * s * 0.0014, y + py * s * 0.0014, z], rot: [0, 0, ang] });
}

/** Gnaw marks around an outline: grooves running out from the edge into the face. */
export function gnawRing(b: PartBuilder, outline: readonly Pt[], z: number, mat: PropMatId, color: number, count: number, seed: number, minY = 0.012): void {
  const loop = ccw(outline);
  const nrm = outwardNormals(loop, false);
  for (let k = 0; k < count; k++) {
    const i = Math.floor(rnd(k, seed) * loop.length);
    const p = loop[i] as Pt;
    const nn = nrm[i] as Pt;
    if (p[1] < minY) continue;
    const len = 0.004 + 0.005 * rnd(k + 40, seed);
    const off = 0.002 + len / 2 + 0.004 * rnd(k + 80, seed);
    const tilt = (rnd(k + 120, seed) - 0.5) * 0.6;
    const dir: Pt = [nn[0] * Math.cos(tilt) - nn[1] * Math.sin(tilt), nn[0] * Math.sin(tilt) + nn[1] * Math.cos(tilt)];
    gnawPair(b, mat, color, p[0] + dir[0] * off, p[1] + dir[1] * off, z, dir, len);
  }
}

/** Crumbs, chunks and a dust film spread over the floor in front of (and just inside) an opening of width w. */
export function threshold(b: PartBuilder, w: number, seed: number, opts: { crumbs?: Array<[PropMatId, number]>; count?: number; inside?: number; out?: number; chunks?: number; dust?: number } = {}): void {
  const crumbs = opts.crumbs ?? [['paint', 0xd2cbbd], ['paint', 0xb8b0a2]];
  const count = opts.count ?? 22;
  const inside = opts.inside ?? 0.05;
  const out = opts.out ?? 0.11;
  if (opts.dust != null) dustPatch(b, 0, 0.035, w * 0.6, 0.04, seed, opts.dust);
  for (let k = 0; k < count; k++) {
    const [mat, color] = crumbs[k % crumbs.length] as [PropMatId, number];
    // More crumbs close to the mouth, a few strays further out.
    const zz = -inside + (inside + out) * Math.pow(rnd(k, seed), 1.6);
    const spread = zz < 0 ? w * 0.4 : w * (0.45 + zz * 3);
    const x = (rnd(k + 300, seed) - 0.5) * 2 * spread;
    const r = 0.0018 + 0.0045 * Math.pow(rnd(k + 600, seed), 2);
    crumb(b, mat, color, x, zz, r, seed * 31 + k);
  }
  for (let k = 0; k < (opts.chunks ?? 2); k++) {
    const [mat, color] = crumbs[k % crumbs.length] as [PropMatId, number];
    const x = (rnd(k + 900, seed) - 0.5) * w * 1.6;
    const zz = 0.02 + 0.07 * rnd(k + 950, seed);
    const s = 0.006 + 0.005 * rnd(k + 990, seed);
    b.add(mat, color, flat(new THREE.BoxGeometry(s, s * 0.35, s * 0.7)), { at: [x, s * 0.17, zz], rot: [0, rnd(k + 999, seed) * 3, 0.15] });
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Gnawed holes

export interface GnawedHoleSpec {
  /** The chewed hole (clear width and height are kept free). */
  hole: ArchSpec;
  /**
   * Plaster over brick: the outline where the plaster crumbled off around the hole (bigger than `hole`). The brick under
   * it shows 12 mm behind the wall face. Leave out for a bare wall (brick, wood): then the hole edge is the face edge.
   */
  band?: ArchSpec;
  /** Exposed material in the band (brick) and its colour. */
  bandMat?: PropMatId;
  bandColor?: number;
  /** Colour of the broken plaster edge. */
  lipColor?: number;
  /** Tunnel length behind the face (blind hole) or the board thickness (`through`). */
  depth: number;
  through?: boolean;
  /** Side shift of the tunnel at its far end (a bend you cannot see round). */
  bend?: number;
  innerMat: PropMatId;
  innerColor: number;
  /** Raw fresh material at a chewed edge (pale wood, white plaster) and the groove colour. */
  freshColor?: number;
  /** false: no fresh rim (bare brick): broken chips round the edge instead. */
  rim?: boolean;
  grooveMat?: PropMatId;
  grooveColor?: number;
  /** A dim light leaking at the far end (unlit glow colour), or null. */
  glow?: number | null;
  /** Threshold crumbs (material, colour) pairs. */
  crumbs?: Array<[PropMatId, number]>;
  seed: number;
}

export interface OpeningShape {
  /** The outline to cut the wall with (opening frame, sill at y = 0). */
  cut: Pt[];
  /** The clear hole outline (for clearance checks). */
  hole: Pt[];
}

const BAND_DEPTH = 0.012;

/** A gnawed hole: chewed arch, crumbled plaster and exposed brick (or a fresh chewed edge), a tunnel with depth and AO. */
export function gnawedHole(b: PartBuilder, s: GnawedHoleSpec): OpeningShape {
  const hole = ccw(archOutline(s.hole));
  const seed = s.seed;
  const faceZ = s.band ? -BAND_DEPTH : 0;
  const w = s.hole.w;
  let cut: Pt[];
  if (s.band) {
    const band = ccw(archOutline({ ...s.band, n: s.hole.n ?? 48 }));
    cut = band;
    // Exposed brick 12 mm behind the face, between the plaster edge and the hole (tucked 4 mm under the wall's cut edge).
    const nb = outwardNormals(band, false);
    const tucked = band.map(([x, y], i) => [x + (nb[i] as Pt)[0] * 0.004, Math.max(0, y + (nb[i] as Pt)[1] * 0.004)] as Pt);
    b.add(s.bandMat ?? 'brick', s.bandColor ?? 0xc89a82, ringStrip(tucked, hole, faceZ));
    // The broken plaster edge: a thin crumbly lip just inside the wall's cut, from the face back to the brick.
    const inset = band.map(([x, y], i) => [x - (nb[i] as Pt)[0] * 0.0015, y] as Pt);
    const lip = liner(inset, false, [{ depth: -0.0004, scale: 1, dx: 0, dy: 0 }, { depth: BAND_DEPTH + 0.0005, scale: 1, dx: 0, dy: 0 }]);
    const from = b.parts.length;
    b.add('paint', s.lipColor ?? 0xbdb5a6, lip.walls);
    lip.floor?.dispose();
    // Crumbly: blotchy, and darker toward the brick (the edge is in its own shadow).
    b.shade(from, (x, y, z) => (0.6 + 0.3 * (0.5 + 0.5 * hashNoise(x * 220, y * 220, 1, seed))) * (1 - 12 * Math.max(0, -z)));
    // Gnaw marks on the brick round the hole.
    gnawRing(b, hole, faceZ + 0.0007, s.grooveMat ?? 'paint', s.grooveColor ?? 0x5a3a2c, 16, seed + 3);
  } else {
    const nh = outwardNormals(hole, false);
    cut = hole.map(([x, y], i) => [x + (nh[i] as Pt)[0] * 0.0015, Math.max(0, y + (nh[i] as Pt)[1] * 0.0015)] as Pt);
    // A pale fresh chewed rim on the face (and the back face of a board), with grooves running out from it.
    // A torn, uneven band of fresh material (wide where a bite tore a flake off, nearly nothing elsewhere), never a clean outline.
    const rimOuter = hole.map(([x, y], i) => {
      const n = 0.5 + 0.5 * hashNoise(x * 260, y * 260, 2, seed);
      const d = 0.0006 + 0.0055 * n * n * n;
      return [x + (nh[i] as Pt)[0] * d, Math.max(0, y + (nh[i] as Pt)[1] * d)] as Pt;
    });
    const fresh = s.freshColor ?? 0xd8c4a0;
    if (s.rim !== false) b.add('paint', fresh, ringStrip(rimOuter, hole, 0.0006));
    else {
      // Bare masonry: broken chips still clinging round the edge instead of a fresh rim.
      for (let k = 0; k < 14; k++) {
        const i = 2 + Math.floor(rnd(k + 500, seed) * (hole.length - 4));
        const p = hole[i] as Pt;
        if (p[1] < 0.01) continue;
        const nn = nh[i] as Pt;
        const r = 0.004 + 0.005 * rnd(k + 520, seed);
        const c = (s.crumbs?.[k % (s.crumbs?.length ?? 1)]?.[1]) ?? 0x9a5a44;
        b.add('concrete', c, flat(new THREE.IcosahedronGeometry(r, 0)), { at: [p[0] + nn[0] * r * 0.9, p[1] + nn[1] * r * 0.9, 0.0015], scale: [1.2, 0.9, 0.45], rot: [0, 0, rnd(k + 540, seed) * 3] });
      }
    }
    gnawRing(b, hole, 0.0009, s.grooveMat ?? s.innerMat, s.grooveColor ?? 0x6a5a44, 9, seed + 3);
    if (s.through) {
      b.add('paint', fresh, ringStrip(rimOuter, hole, -s.depth - 0.0006, -1));
      // Grooves on the back face too.
      const g0 = b.parts.length;
      gnawRing(b, hole, 0, s.grooveMat ?? s.innerMat, s.grooveColor ?? 0x6a5a44, 10, seed + 9);
      for (let i = g0; i < b.parts.length; i++) b.parts[i]?.geo.translate(0, 0, -s.depth - 0.0009);
    }
  }

  // The tunnel: blind holes narrow and bend away into the dark; a board hole is a short straight passage.
  const depth = s.depth;
  const rings = s.through ? tunnelRings(depth + (s.band ? 0 : 0), { n: 3, taper: 1, start: -faceZ }) : tunnelRings(depth, { n: 6, taper: 0.78, bend: s.bend ?? 0.035, start: -faceZ });
  const tun = liner(hole, false, rings);
  const from = b.parts.length;
  b.add(s.innerMat, s.innerColor, tun.walls);
  if (tun.floor) b.add(s.innerMat, s.innerColor, tun.floor);
  if (s.through) {
    // Darkest in the middle of the passage, lighter toward both mouths.
    b.shade(from, (_x, y, z) => {
      const m = 1 - Math.abs((2 * -z) / depth - 1);
      return (1 - 0.55 * m) * (0.85 + 0.15 * Math.min(1, y / (s.hole.h * 0.6)));
    });
  } else {
    // Ambient occlusion: light at the mouth, near black at the bend; the floor edge darker than the middle.
    b.shade(from, (_x, y, z) => (1 - 0.86 * smooth(depth * 0.15, depth * 0.95, -z)) * (0.82 + 0.18 * Math.min(1, y / (s.hole.h * 0.5))));
    const back = rings[rings.length - 1] as LinerRing;
    const backPts = hole.map(([x, y]) => [x * back.scale + back.dx, y * back.scale + back.dy] as Pt);
    b.add('rubber', 0x0b0908, capPolygon(backPts, -back.depth + 0.0005));
    // Gnaw grooves along the tunnel walls just inside the mouth.
    for (let k = 0; k < 6; k++) {
      const side = k % 2 ? 1 : -1;
      const y = 0.015 + (s.hole.h * 0.5) * rnd(k + 400, seed);
      const zz = -(Math.abs(faceZ) + 0.012 + 0.04 * rnd(k + 410, seed));
      b.box(s.grooveMat ?? 'paint', s.grooveColor ?? 0x3a2a20, [0.0012, 0.0015, 0.014], { at: [side * (w / 2 - 0.0006), y, zz], rot: [0.2 * (rnd(k, seed) - 0.5), 0, 0] });
    }
    // Light leaking in round the far bend: a thin crack of glow and a faint pool on the tunnel floor.
    if (s.glow != null) {
      const side = (s.bend ?? 0.035) >= 0 ? 1 : -1;
      const gx = back.dx + side * w * back.scale * 0.42;
      b.box('glow', s.glow, [0.003, s.hole.h * 0.55 * back.scale, 0.002], { at: [gx, s.hole.h * 0.3 * back.scale, -back.depth + 0.002], rot: [0, 0, 0.08] });
      b.box('glow', s.glow, [w * back.scale * 0.5, 0.0008, 0.035], { at: [gx * 0.6, 0.0012, -back.depth + 0.02] });
      b.shade(b.parts.length - 1, () => 0.45);
    }
  }
  // Threshold: crumbs, chunks and a dust film in front (both sides of a board).
  threshold(b, w, seed, { crumbs: s.crumbs, inside: s.through ? 0.0 : 0.05 });
  if (s.through) {
    const f = b.parts.length;
    threshold(b, w, seed + 50, { crumbs: s.crumbs, count: 12, chunks: 1, inside: 0 });
    for (let i = f; i < b.parts.length; i++) {
      const g = b.parts[i]?.geo;
      if (!g) continue;
      g.scale(1, 1, -1);
      g.translate(0, 0, -s.depth);
      // A mirrored scale reverses the winding (knowledge: turn it back). Part geometry is non indexed.
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      for (let k = 0; k + 2 < pos.count; k += 3) swapVerts(g, k + 1, k + 2);
    }
  }
  return { cut, hole };
}

function swapVerts(g: THREE.BufferGeometry, i: number, j: number): void {
  for (const name of ['position', 'normal', 'uv', 'color']) {
    const a = g.getAttribute(name) as THREE.BufferAttribute | undefined;
    if (!a) continue;
    for (let c = 0; c < a.itemSize; c++) {
      const t = a.getComponent(i, c);
      a.setComponent(i, c, a.getComponent(j, c));
      a.setComponent(j, c, t);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Round tunnel behind a hatch, a culvert with bars, a pipe through a ragged hole, a broken vent, cracked bricks

/** A round tunnel into the wall behind a hatch: rusty liner, AO into the dark, a wet floor line and a cold light at the end. */
export function roundTunnel(b: PartBuilder, r: number, cy: number, depth: number, opts: { glow?: number; seed: number; mat?: PropMatId; color?: number; taper?: number; bend?: number; drop?: number; grit?: boolean; backGlow?: number; backBias?: Pt }): OpeningShape {
  const ring = circleOutline(r, cy, 28);
  const rings = tunnelRings(depth, { n: 6, taper: opts.taper ?? 0.8, drop: opts.drop ?? -0.02, bend: opts.bend ?? 0.03 });
  const tun = liner(ring, true, rings, [0, cy]);
  const from = b.parts.length;
  b.add(opts.mat ?? 'concrete', opts.color ?? 0xb4aa9c, tun.walls);
  tun.floor?.dispose();
  b.shade(from, (_x, y, z) => (1 - 0.88 * smooth(depth * 0.12, depth * 0.9, -z)) * (0.75 + 0.25 * Math.min(1, (y - (cy - r)) / r)));
  const back = rings[rings.length - 1] as LinerRing;
  const backPts = circleOutline(r * back.scale, cy + back.dy, 20).map(([x, y]) => [x + back.dx, y] as Pt);
  if (opts.backGlow != null) backGlow(b, backPts, -depth + 0.001, opts.backGlow, opts.backBias);
  else b.add('rubber', 0x070809, capPolygon(backPts, -depth + 0.001));
  // A wet trickle along the bottom of the tunnel and grit at the lip.
  const wet = new THREE.PlaneGeometry(0.03, depth * 0.8);
  wet.rotateX(-Math.PI / 2);
  b.add('glue', 0x1d2624, wet, { at: [0.006, cy - r * 0.97 + 0.002, -depth * 0.42] });
  if (opts.glow != null) {
    // Light from round the far bend: a thin crescent along the top left of the far end, a faint pool on the wet floor.
    const arc = new THREE.TorusGeometry(r * back.scale * 0.9, 0.0025, 3, 14, 1.6);
    arc.rotateZ(1.2);
    b.add('glow', opts.glow, arc, { at: [back.dx, cy + back.dy, -depth + 0.004] });
    b.box('glow', opts.glow, [0.03, 0.0008, 0.06], { at: [back.dx, cy + back.dy - r * back.scale * 0.97 + 0.002, -depth + 0.04] });
    b.shade(b.parts.length - 1, () => 0.5);
  }
  // Grit just inside the lip, on the curved floor (kept near the bottom line so nothing floats or sinks).
  if (opts.grit !== false) for (let k = 0; k < 9; k++) crumb(b, 'concrete', 0x8c857a, (rnd(k, opts.seed) - 0.5) * r * 0.5, -0.01 - 0.05 * rnd(k + 9, opts.seed), 0.002 + 0.0025 * rnd(k + 19, opts.seed), opts.seed + k, cy - r * 0.985);
  return { cut: circleOutline(r + 0.002, cy, 28), hole: ring };
}

/** An arched brick culvert: a ring of voussoir bricks (two missing, one cracked), brick tunnel, slime, water and bars (one bent, one broken). */
export function culvert(b: PartBuilder, s: { w: number; h: number; depth: number; water: number; bars: number; glow?: number; backGlow?: number; seed: number }): OpeningShape {
  const seed = s.seed;
  const hole = ccw(archOutline({ w: s.w, h: s.h, chew: 0.006, bites: 2, biteR: 0.012, seed, n: 40 }));
  // Voussoir ring: bricks radiating round the arch, 1.5 cm proud of the wall.
  const hw = s.w / 2;
  const spring = s.h - hw;
  const nV = 13;
  for (let k = 0; k < nV; k++) {
    if (k === 3 || k === 9) {
      // Missing bricks: a dark socket and crumbled mortar below.
      const a = Math.PI * (k + 0.5) / nV;
      const x = Math.cos(a) * (hw + 0.045);
      const y = spring + Math.sin(a) * (hw + 0.045);
      b.box('rubber', 0x120e0c, [0.03, 0.055, 0.004], { at: [x, y, 0.001], rot: [0, 0, a - Math.PI / 2] });
      continue;
    }
    const a = Math.PI * (k + 0.5) / nV;
    const x = Math.cos(a) * (hw + 0.045);
    const y = spring + Math.sin(a) * (hw + 0.045);
    const tint = [0xd08a6c, 0xc07a5e, 0xdc9878, 0xb06c54][k % 4] as number;
    const cracked = k === 6;
    if (cracked) {
      for (const sgn of [-1, 1]) b.add('concrete', tint, flat(new THREE.BoxGeometry(0.03, 0.026, 0.03)), { at: [x + Math.cos(a) * sgn * 0.015, y + Math.sin(a) * sgn * 0.015 + (sgn > 0 ? 0.002 : 0), 0.012 + (sgn > 0 ? 0.004 : 0)], rot: [0, 0, a - Math.PI / 2 + sgn * 0.06] });
    } else {
      b.add('concrete', tint, flat(new THREE.BoxGeometry(0.034, 0.075, 0.03)), { at: [x, y, 0.009], rot: [0, 0, a - Math.PI / 2] });
    }
  }
  for (const side of [-1, 1]) {
    for (let k = 0; k < 3; k++) b.add('concrete', [0xc07a5e, 0xd08a6c, 0xb06c54][k] as number, flat(new THREE.BoxGeometry(0.075, 0.034, 0.03)), { at: [side * (hw + 0.045), 0.02 + k * 0.038, 0.009] });
  }
  // Tunnel liner in brick, darkening into the wall, slime at the water line.
  const rings = tunnelRings(s.depth, { n: 6, taper: 0.82, bend: -0.05 });
  const tun = liner(hole, false, rings);
  const from = b.parts.length;
  b.add('brick', 0xc8a490, tun.walls);
  if (tun.floor) b.add('concrete', 0x5e6a60, tun.floor);
  b.shade(from, (_x, y, z) => (1 - 0.88 * smooth(s.depth * 0.1, s.depth * 0.85, -z)) * (y < s.water + 0.03 ? 0.6 : 1));
  const back = rings[rings.length - 1] as LinerRing;
  const backPts = hole.map(([x, y]) => [x * back.scale + back.dx, y * back.scale] as Pt);
  if (s.backGlow != null) backGlow(b, backPts, -s.depth + 0.001, s.backGlow, [0.1, 0.25]);
  else b.add('rubber', 0x060807, capPolygon(backPts, -s.depth + 0.001));
  // Water running in, a dark glossy sheet with a foam line at the mouth.
  const water = new THREE.PlaneGeometry(s.w * 0.98, s.depth * 0.95);
  water.rotateX(-Math.PI / 2);
  const wf = b.parts.length;
  b.add('plastic', 0x16201e, water, { at: [back.dx * 0.5, s.water, -s.depth * 0.47] });
  b.shade(wf, (_x, _y, z) => 1 - 0.8 * smooth(0, s.depth * 0.8, -z));
  b.box('cloth', 0xbac2b4, [s.w * 0.8, 0.0012, 0.006], { at: [0, s.water + 0.0006, -0.01], rot: [0, 0.05, 0] });
  // The far light's reflection: a narrow glinting streak down the middle of the water, bright far in, gone at the mouth.
  if (s.backGlow != null) {
    const streak = new THREE.PlaneGeometry(0.05, s.depth * 0.92);
    streak.rotateX(-Math.PI / 2);
    const sf = b.parts.length;
    b.add('glow', s.backGlow, streak, { at: [back.dx * 0.6 + 0.01, s.water + 0.0008, -s.depth * 0.5] });
    b.shade(sf, (x, _y, z) => Math.pow(smooth(0, s.depth, -z), 1.5) * (1 - Math.min(1, Math.abs(x - back.dx * 0.6 - 0.01) / 0.025)) * 0.9);
  }
  // Bars: iron, set into the arch; one bent outward, one snapped short.
  for (let k = 0; k < s.bars; k++) {
    const x = -hw + 0.04 + (k * (s.w - 0.08)) / (s.bars - 1);
    const top = spring + Math.sqrt(Math.max(0, hw * hw - x * x)) - 0.004;
    if (k === 2) {
      const pts: V3[] = [[x, 0, 0.012], [x, top * 0.35, 0.02], [x + 0.012, top * 0.55, 0.05], [x, top * 0.8, 0.02], [x, top, 0.012]];
      b.tube('rust', 0x9a8070, pts, 0.0055, undefined, 6, 14);
    } else if (k === s.bars - 2) {
      b.cyl('rust', 0x9a8070, 0.0055, 0.0055, top * 0.3, { at: [x, top * 0.15, 0.012] }, 8);
      b.cyl('rust', 0x9a8070, 0.0055, 0.0055, top * 0.25, { at: [x, top * 0.875, 0.012] }, 8);
      b.cyl('rust', 0x8a7060, 0.0055, 0.0055, top * 0.3, { at: [x + 0.05, s.water + 0.006, 0.08], rot: [Math.PI / 2, 0, 0.6] }, 8);
    } else {
      b.cyl('rust', 0x9a8070, 0.0055, 0.0055, top, { at: [x, top / 2, 0.012] }, 8);
    }
  }
  b.box('rust', 0x8a7060, [s.w + 0.04, 0.012, 0.016], { at: [0, 0.006, 0.012] });
  if (s.glow != null) {
    b.box('glow', s.glow, [0.004, s.h * 0.4, 0.002], { at: [back.dx + s.w * 0.3, s.h * 0.4, -s.depth + 0.003] });
    b.box('glow', s.glow, [s.w * 0.35, 0.0008, 0.06], { at: [back.dx, s.water + 0.0012, -s.depth + 0.06] });
    b.shade(b.parts.length - 1, () => 0.4);
  }
  return { cut: hole.map(([x, y]) => [x * 1.006, y * 1.004] as Pt), hole };
}

/** A pipe through a ragged hole in a wall: the gap round the pipe shows the dark inside of the wall and crumbled plaster. */
export function pipeGap(b: PartBuilder, s: { r: number; gap: number; cy: number; out: number; seed: number }): OpeningShape {
  const hole = circleOutline(s.r + s.gap, s.cy, 30, s.gap * 0.8, s.seed);
  const band = circleOutline(s.r + s.gap + 0.022, s.cy, 30, 0.018, s.seed + 5);
  b.add('brick', 0xc0927c, ringStrip(band, hole, -BAND_DEPTH, 1, true));
  const lip = liner(band.map(([x, y]) => [x * 0.996, s.cy + (y - s.cy) * 0.996] as Pt), true, [{ depth: -0.0004, scale: 1, dx: 0, dy: 0 }, { depth: BAND_DEPTH + 0.0005, scale: 1, dx: 0, dy: 0 }], [0, s.cy]);
  const lf = b.parts.length;
  b.add('paint', 0xa49c8c, lip.walls);
  b.shade(lf, (x, y, z) => (0.55 + 0.35 * (0.5 + 0.5 * hashNoise(x * 220, y * 220, 4, s.seed))) * (1 - 12 * Math.max(0, -z)));
  const tun = liner(hole, true, tunnelRings(0.14, { n: 4, taper: 0.9, start: BAND_DEPTH }), [0, s.cy]);
  const from = b.parts.length;
  b.add('concrete', 0x6a625a, tun.walls);
  b.shade(from, (_x, _y, z) => 1 - 0.92 * smooth(0, 0.11, -z));
  b.add('rubber', 0x080706, capPolygon(circleOutline((s.r + s.gap) * 0.9, s.cy, 20), -0.139));
  // The pipe: through the wall, out into the room, an elbow down to the floor.
  b.cyl('rust', 0xb09080, s.r, s.r, 0.16 + s.out, { at: [0, s.cy, (s.out - 0.16) / 2], rot: [Math.PI / 2, 0, 0] }, 16);
  b.torus('steel', 0x8c9098, s.r + 0.004, 0.004, { at: [0, s.cy, s.out * 0.5] }, 5, 18);
  b.tube('rust', 0xb09080, [[0, s.cy, s.out], [0, s.cy, s.out + s.r * 1.2], [0, s.cy - s.r * 1.2, s.out + s.r * 1.6], [0, 0.004, s.out + s.r * 1.6]], s.r, undefined, 12, 12);
  b.cyl('steel', 0x7c8088, s.r + 0.012, s.r + 0.012, 0.006, { at: [0, 0.003, s.out + s.r * 1.6] }, 16);
  threshold(b, s.r * 2.2, s.seed, { count: 14, inside: 0, out: 0.08, chunks: 2 });
  return { cut: band, hole };
}

/** A broken wall vent: steel frame, louvres (two missing, one hanging by a corner), a dusty duct behind. */
export function brokenVent(b: PartBuilder, s: { w: number; h: number; y0: number; depth: number; seed: number }): OpeningShape {
  const hole = rectOutline(s.w, s.h, s.y0);
  const fw = 0.012;
  for (const [w, h, x, y] of [[s.w + 2 * fw, fw, 0, s.y0 - fw / 2], [s.w + 2 * fw, fw, 0, s.y0 + s.h + fw / 2], [fw, s.h, -s.w / 2 - fw / 2, s.y0 + s.h / 2], [fw, s.h, s.w / 2 + fw / 2, s.y0 + s.h / 2]] as const) {
    b.box('paint', 0x8a9096, [w, h, 0.008], { at: [x, y, 0.004] });
  }
  const n = Math.max(3, Math.round(s.h / 0.02));
  for (let k = 0; k < n; k++) {
    const y = s.y0 + ((k + 0.5) * s.h) / n;
    if (k === 1 || k === 2) continue;
    if (k === 3) {
      // Hanging by its left end, swung down.
      b.box('paint', 0x7a8086, [s.w, 0.016, 0.0015], { at: [-s.w / 2 + (s.w / 2) * Math.cos(0.3), y - (s.w / 2) * Math.sin(0.3), 0.006], rot: [0.6, 0, -0.3] });
      continue;
    }
    b.box('paint', k % 2 ? 0x8a9096 : 0x7a8086, [s.w, 0.016, 0.0015], { at: [0, y, 0.002], rot: [0.7, 0, 0] });
  }
  // A louvre fallen on the floor below, a dust streak under the vent.
  b.box('paint', 0x7a8086, [s.w, 0.0015, 0.016], { at: [0.02, 0.001, 0.05], rot: [0, 0.4, 0] });
  // The duct: a rectangular liner with dust on its floor, dark at the back.
  const rings = tunnelRings(s.depth, { n: 3, taper: 1 });
  const tun = liner(hole, true, rings, [0, s.y0 + s.h / 2]);
  const from = b.parts.length;
  b.add('paint', 0x6a7076, tun.walls);
  b.shade(from, (_x, _y, z) => 1 - 0.85 * smooth(0, s.depth * 0.8, -z));
  b.add('rubber', 0x0a0b0c, capPolygon(rectOutline(s.w * 0.95, s.h * 0.95, s.y0 + s.h * 0.025), -s.depth + 0.001));
  dustPatch(b, 0, -s.depth * 0.4, s.w * 0.42, s.depth * 0.3, s.seed, 0x8a857c, s.y0);
  dustBunny(b, s.w * 0.2, -s.depth * 0.5, 0.01, s.seed, s.y0);
  return { cut: rectOutline(s.w + 0.002, s.h + 0.002, s.y0 - 0.001), hole };
}

/** Cracked bricks round a hole where two bricks fell out at the foot of a wall; the bricks lie on the floor. */
export function crackedBricks(b: PartBuilder, s: { seed: number }): OpeningShape {
  const seed = s.seed;
  const bw = 0.21, bh = 0.065, gap = 0.01;
  // The hole where the two bottom bricks were: ragged, a little higher on one side.
  const hole: Pt[] = ccw([[0.11, 0], [0.115, 0.06], [0.09, 0.078], [0.03, 0.084], [-0.04, 0.079], [-0.1, 0.07], [-0.11, 0.03], [-0.108, 0]]);
  // A patch of proud, cracked bricks round it (running bond, 2 cm proud of a plastered wall).
  for (let row = 0; row < 4; row++) {
    for (let col = -2; col <= 2; col++) {
      const x = col * (bw + gap) + (row % 2 ? (bw + gap) / 2 : 0);
      const y = row * (bh + gap) + bh / 2;
      if (row === 0 && Math.abs(x) < 0.15) continue;
      // An irregular patch where the plaster fell away: wider at the foot, ragged at the top and the sides.
      const reach = 0.42 - row * 0.07 - 0.08 * rnd(row * 11 + col, seed + 3);
      if (Math.abs(x) > reach) continue;
      const tint = [0xa8624a, 0x96563f, 0xb06c52, 0x8a4c38][(row * 5 + col + 10) % 4] as number;
      const crack = rnd(row * 7 + col, seed) > 0.62;
      const dz = 0.004 * (rnd(row * 13 + col, seed + 9) - 0.5);
      if (crack) {
        for (const sgn of [-1, 1]) b.add('concrete', tint, flat(new THREE.BoxGeometry(bw / 2 - 0.003, bh, 0.012)), { at: [x + sgn * (bw / 4 + 0.0015), y + (sgn > 0 ? -0.002 : 0), 0.004 + dz + (sgn > 0 ? 0.002 : 0)], rot: [0, 0, sgn * 0.02] });
      } else b.add('concrete', tint, flat(new THREE.BoxGeometry(bw, bh, 0.012)), { at: [x, y, 0.004 + dz] });
    }
  }
  const tun = liner(hole, false, tunnelRings(0.18, { n: 4, taper: 0.8, bend: 0.03, start: 0 }));
  const from = b.parts.length;
  b.add('concrete', 0x7a6a5e, tun.walls);
  if (tun.floor) b.add('concrete', 0x6a5e52, tun.floor);
  b.shade(from, (_x, _y, z) => 1 - 0.9 * smooth(0, 0.15, -z));
  b.add('rubber', 0x0a0908, capPolygon(hole.map(([x, y]) => [x * 0.8 + 0.03, y * 0.8] as Pt), -0.179));
  // The fallen bricks: one whole, one broken in two, chips everywhere.
  b.add('concrete', 0xc07a5e, flat(new THREE.BoxGeometry(bw, bh, 0.1)), { at: [0.22, bh / 2, 0.13], rot: [0, 0.5, 0] });
  b.add('concrete', 0xd08a6c, flat(new THREE.BoxGeometry(0.1, bh, 0.1)), { at: [-0.17, bh / 2, 0.11], rot: [0, -0.3, 0] });
  b.add('concrete', 0xd08a6c, flat(new THREE.BoxGeometry(0.09, bh, 0.1)), { at: [-0.27, bh / 2, 0.2], rot: [0, 0.6, 0] });
  threshold(b, 0.2, seed, { crumbs: [['concrete', 0x9a5a44], ['concrete', 0xb4ab9c]], count: 20, inside: 0.04 });
  return { cut: hole.map(([x, y]) => [x * 1.01, y * 1.01] as Pt), hole };
}

// ---------------------------------------------------------------------------------------------------------------------
// Under furniture

export interface UnderGapSpec {
  /** Footprint of the space under the furniture: x from -w/2 to w/2, z from back to front (front is the open side). */
  w: number;
  back: number;
  front: number;
  /** Clear height of the gap. */
  h: number;
  feet?: boolean;
  coils?: boolean;
  cable?: boolean;
  coin?: boolean;
  bunnies?: number;
  /** x ranges kept clear on the floor (a squeeze path): nothing taller than 3 mm is put there. */
  keepClear?: Array<[number, number]>;
  seed: number;
}

/** The real detail under a fridge or cabinet: levelling feet, condenser coils, a cord, dust bunnies, a lost coin, AO. */
export function underGap(b: PartBuilder, s: UnderGapSpec): void {
  const seed = s.seed;
  const from = b.parts.length;
  const clear = (x: number, r: number): boolean => !(s.keepClear ?? []).some(([a, c]) => x + r > a && x - r < c);
  if (s.feet !== false) {
    for (const sx of [-1, 1]) {
      for (const zz of [s.back + 0.04, s.front - 0.05]) {
        const x = sx * (s.w / 2 - 0.035);
        b.cyl('rubber', 0x1a1a1c, 0.013, 0.015, 0.006, { at: [x, 0.003, zz] }, 12);
        b.cyl('metal', 0x8c9098, 0.0045, 0.0045, s.h - 0.006, { at: [x, 0.006 + (s.h - 0.006) / 2, zz] }, 8);
        b.cyl('metal', 0x6c7078, 0.008, 0.008, 0.005, { at: [x, s.h - 0.012, zz] }, 6);
        for (let t = 0; t < 4; t++) b.torus('metal', 0x7c8088, 0.0047, 0.0007, { at: [x, 0.012 + t * 0.006, zz], rot: [Math.PI / 2, 0, 0] }, 3, 8);
      }
    }
  }
  if (s.coils) {
    // A condenser grid at the back: a black tube snaking across with wire fins.
    const pts: V3[] = [];
    const runs = 5;
    for (let k = 0; k < runs; k++) {
      const y = 0.02 + ((s.h - 0.035) * k) / (runs - 1);
      const xa = -s.w / 2 + 0.07;
      const xb = s.w / 2 - 0.07;
      pts.push([k % 2 ? xb : xa, y, s.back + 0.03], [k % 2 ? xa : xb, y, s.back + 0.03]);
    }
    b.tube('metal', 0x2a2a2e, pts, 0.0032, undefined, 5, 60);
    for (let k = 0; k < 9; k++) b.box('metal', 0x3a3a40, [0.0012, s.h - 0.03, 0.0012], { at: [-s.w / 2 + 0.09 + (k * (s.w - 0.18)) / 8, (s.h - 0.03) / 2 + 0.015, s.back + 0.034] });
  }
  if (s.cable) {
    const x0 = s.w / 2 - 0.05;
    b.tube('rubber', 0x101012, [[x0, 0.0035, s.back + 0.015], [x0 - 0.02, 0.0035, s.back + 0.08], [x0 - 0.01, 0.004, (s.back + s.front) / 2], [x0 + 0.01, 0.0035, s.front - 0.08], [x0 - 0.02, 0.0035, s.front - 0.02]], 0.0034, undefined, 6, 20);
    b.box('paint', 0x2c2e32, [0.03, 0.018, 0.02], { at: [x0, 0.009, s.back + 0.01] });
  }
  if (s.coin) {
    const cx = clear(-s.w * 0.22, 0.012) ? -s.w * 0.22 : -s.w * 0.36;
    b.cyl('metal', 0xd9a93a, 0.0115, 0.0115, 0.0016, { at: [cx, 0.0009, s.front - 0.05] }, 16);
    b.cyl('metal', 0xc0c4cc, 0.01, 0.01, 0.0015, { at: [s.w * 0.28, 0.0009, s.back + 0.12] }, 14);
  }
  // Dust: a grey film everywhere it is never mopped, thicker toward the back; bunnies in the corners and along the back.
  dustPatch(b, 0, (s.back + s.front) / 2 - 0.02, s.w * 0.55, (s.front - s.back) * 0.5, seed, 0x6e6a62);
  dustPatch(b, -s.w * 0.25, s.back + 0.06, s.w * 0.25, 0.05, seed + 1, 0x8a857c);
  const nb = s.bunnies ?? 5;
  for (let k = 0; k < nb; k++) {
    const x = (rnd(k, seed) - 0.5) * (s.w - 0.08);
    const zz = s.back + 0.04 + (s.front - s.back - 0.1) * Math.pow(rnd(k + 20, seed), 2);
    const r = Math.min(s.h * 0.35, 0.012 + 0.012 * rnd(k + 40, seed));
    if (!clear(x, r * 1.5) && zz > s.front - 0.25) continue;
    dustBunny(b, x, zz, r, seed + k * 7);
  }
  // A bottle cap and a crumpled wrapper that rolled under.
  if (clear(s.w * 0.3, 0.02)) b.cyl('metal', 0xc23a2c, 0.0135, 0.0135, 0.006, { at: [s.w * 0.3, 0.003, s.front - 0.09] }, 12);
  b.add('paper', 0xe6dcc6, flat(new THREE.IcosahedronGeometry(0.009, 0)), { at: [-s.w * 0.3, 0.005, s.back + 0.09], scale: [1.3, 0.6, 1] });
  // AO: darker toward the back wall and under the low ceiling.
  b.shade(from, (_x, y, z) => 0.5 + 0.5 * smooth(s.back, s.front, z) * (1 - 0.3 * Math.min(1, y / s.h)));
}

// ---------------------------------------------------------------------------------------------------------------------
// Pits under grates

export interface PitSpec {
  /** Inside size of the pit (x by z) and its depth below the floor. */
  w: number;
  d: number;
  depth: number;
  /** Grate on top: bars along z, one bent. */
  grate?: boolean;
  bars?: number;
  /** Street (leaves, a can) or kitchen (noodles, a chopstick) debris on the sludge. */
  theme: 'street' | 'kitchen';
  /** Light leaking from the outlet pipe (unlit glow colour), or null. */
  glow?: number | null;
  seed: number;
}

/** A drain pit: concrete walls darkening down, sludge water at the bottom with debris, an outlet pipe, and the grate. */
export function pit(b: PartBuilder, s: PitSpec): OpeningShape {
  const seed = s.seed;
  const hw = s.w / 2, hd = s.d / 2;
  const from = b.parts.length;
  // Walls: four inward facing planes from the floor down.
  const wall = (w: number, x: number, z: number, ry: number): void => {
    const g = new THREE.PlaneGeometry(w, s.depth);
    b.add('concrete', 0x8c857c, g, { at: [x, -s.depth / 2, z], rot: [0, ry, 0] });
  };
  wall(s.w, 0, -hd, 0);
  wall(s.w, 0, hd, Math.PI);
  wall(s.d, -hw, 0, Math.PI / 2);
  wall(s.d, hw, 0, -Math.PI / 2);
  b.shade(from, (_x, y) => 0.15 + 0.85 * Math.pow(1 - Math.min(1, -y / s.depth), 1.6));
  // Sludge: dark glossy water a little above the bottom, with a scum line.
  const wl = -s.depth + 0.03;
  const water = new THREE.PlaneGeometry(s.w, s.d);
  water.rotateX(-Math.PI / 2);
  b.add('plastic', s.theme === 'street' ? 0x141a18 : 0x1c1a14, water, { at: [0, wl, 0] });
  b.box('cloth', 0x5a5446, [s.w - 0.004, 0.004, 0.004], { at: [0, wl + 0.002, -hd + 0.002] });
  // The outlet: a pipe mouth low in one wall, dark inside, a little light leaking from where it goes.
  b.torus('rust', 0x8a7060, 0.032, 0.005, { at: [hw * 0.3, wl + 0.035, -hd + 0.002] }, 5, 16);
  b.cyl('rubber', 0x060606, 0.031, 0.031, 0.002, { at: [hw * 0.3, wl + 0.035, -hd + 0.001], rot: [Math.PI / 2, 0, 0] }, 14);
  if (s.glow != null) b.torus('glow', s.glow, 0.022, 0.0015, { at: [hw * 0.3, wl + 0.035, -hd + 0.003] }, 3, 14);
  // Debris floating and stuck at the edge.
  const dz = (k: number): number => (rnd(k + 50, seed) - 0.5) * (s.d - 0.04);
  const dx = (k: number): number => (rnd(k + 70, seed) - 0.5) * (s.w - 0.04);
  if (s.theme === 'street') {
    for (let k = 0; k < 9; k++) {
      const leaf = new THREE.CircleGeometry(0.012 + 0.008 * rnd(k, seed), 7);
      leaf.rotateX(-Math.PI / 2);
      b.add('paper', [0x6a5a2a, 0x7a4a22, 0x4e5a2a, 0x8a6a30][k % 4] as number, leaf, { at: [dx(k), wl + 0.001 + k * 0.0002, dz(k)], rot: [0, rnd(k + 90, seed) * 6, 0], scale: [1, 1, 1.8] });
    }
    b.cyl('metal', 0x3a9aa0, 0.033, 0.033, 0.12, { at: [dx(20), wl + 0.012, dz(20)], rot: [Math.PI / 2, 0, 0.6] }, 12);
    for (let k = 0; k < 3; k++) b.cyl('paper', 0xe8e2d4, 0.0038, 0.0038, 0.03, { at: [dx(30 + k), wl + 0.004, dz(30 + k)], rot: [Math.PI / 2, 0, rnd(k, seed) * 3] }, 6);
  } else {
    for (let k = 0; k < 8; k++) b.tube('paper', 0xe8d8a0, [[dx(k), wl + 0.002, dz(k)], [dx(k) + 0.01, wl + 0.003, dz(k) + 0.012], [dx(k) + 0.004, wl + 0.002, dz(k) + 0.026]], 0.0016, undefined, 4, 6);
    b.box('wood', 0xe0c88e, [0.005, 0.005, 0.2], { at: [0, wl + 0.004, 0], rot: [0, 0.7, 0.05] });
    for (let k = 0; k < 4; k++) crumb(b, 'paint', 0x5e7a4c, dx(40 + k), dz(40 + k), 0.004, seed + k, wl);
  }
  // Slime streaks down the walls.
  for (let k = 0; k < 5; k++) {
    const x = (rnd(k + 200, seed) - 0.5) * (s.w - 0.02);
    b.box('glue', 0x2a3226, [0.01, s.depth * (0.4 + 0.4 * rnd(k, seed)), 0.001], { at: [x, -s.depth * 0.55, -hd + 0.0012] });
  }
  if (s.grate !== false) {
    // Grate: a frame flush with the floor and bars along z; one bar bent down into the pit, one missing.
    const n = s.bars ?? Math.max(5, Math.round(s.w / 0.04));
    const fr = 0.016;
    for (const [w, d, x, z] of [[s.w + 2 * fr, fr, 0, -hd - fr / 2], [s.w + 2 * fr, fr, 0, hd + fr / 2], [fr, s.d, -hw - fr / 2, 0], [fr, s.d, hw + fr / 2, 0]] as const) {
      b.box('rust', 0x5a5450, [w, 0.009, d], { at: [x, 0.0035, z] });
    }
    for (let k = 0; k < n; k++) {
      const x = -hw + ((k + 0.5) * s.w) / n;
      if (k === n - 2) continue;
      if (k === 1) {
        b.tube('rust', 0x55504c, [[x, 0.007, -hd], [x, 0.0, -hd * 0.3], [x + 0.006, -0.03, hd * 0.2], [x + 0.01, -0.05, hd * 0.6]], 0.006, undefined, 5, 10);
        continue;
      }
      b.box('rust', 0x5a5450, [0.01, 0.012, s.d], { at: [x, 0.002, 0] });
    }
  }
  return { cut: rectOutline(s.w, s.d, -hd), hole: rectOutline(s.w, s.d, -hd) };
}
