import * as THREE from 'three';
import { flat, hashNoise, type PartBuilder, type V3 } from '../parts';
import type { PropMatId } from '../propMats';
import { archOutline, areaOf, circleOutline, insidePolygon, noise1, rectOutline, type ArchSpec, type Pt } from './outline';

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

/** How far a tunnel floor sits above the floor plane it starts on (no shared plane, no z-fighting). */
export const FLOOR_LIFT = 0.002;
/** How far below the floor a wall cut's sill goes, so the cut's bottom face hides under the floor. */
export const SILL_SINK = 0.015;

/** Sinks the sill points (y = 0) of a wall cut below the floor: the slab's sill face then never fights the floor. */
export function sinkSill(pts: readonly Pt[], sink = SILL_SINK): Pt[] {
  return pts.map(([x, y]) => [x, y <= 1e-4 ? -sink : y] as Pt);
}

/** Pushes every point of a loop out along its normal (a cut a little wider than the hole it frames). */
export function grow(pts: readonly Pt[], d: number, closed: boolean, keepSill = true): Pt[] {
  const nrm = outwardNormals(pts, closed);
  return pts.map(([x, y], i) => [x + (nrm[i] as Pt)[0] * d, keepSill ? Math.max(0, y + (nrm[i] as Pt)[1] * d) : y + (nrm[i] as Pt)[1] * d] as Pt);
}

/**
 * The inside of a tunnel: the outline swept into the wall through `rings`, facing inward. An open outline (an arch,
 * whose sill is the floor) gets a separate flat floor strip so the corner between wall and floor stays crisp.
 */
export function liner(outline: readonly Pt[], closed: boolean, rings: readonly LinerRing[], pivot: Pt = [0, 0], floorLift = FLOOR_LIFT, morph?: readonly Pt[]): { walls: THREE.BufferGeometry; floor: THREE.BufferGeometry | null } {
  const loop = ccw(outline);
  const n = loop.length;
  // `morph` (same point count): the outline the tunnel turns into by its last ring (a chewed mouth smoothing out deeper in).
  const target = morph && morph.length === n ? ccw(morph) : null;
  const shapeAt = (k: number): Pt[] => {
    if (!target) return loop;
    const f = rings.length > 1 ? k / (rings.length - 1) : 0;
    return loop.map((p, i) => [p[0] + ((target[i] as Pt)[0] - p[0]) * f, p[1] + ((target[i] as Pt)[1] - p[1]) * f] as Pt);
  };
  const ringPt = (r: LinerRing, p: Pt): V3 => [pivot[0] + (p[0] - pivot[0]) * r.scale + r.dx, pivot[1] + (p[1] - pivot[1]) * r.scale + r.dy, -r.depth];
  const pos: number[] = [];
  rings.forEach((r, k) => {
    for (const p of shapeAt(k)) pos.push(...ringPt(r, p));
  });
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
    // Lifted a little so a tunnel floor never shares a plane with the room floor it starts on (z-fighting).
    const up = (v: V3): V3 => [v[0], v[1] + floorLift, v[2]];
    rings.forEach((r, k) => {
      const sh = shapeAt(k);
      fp.push(...up(ringPt(r, sh[0] as Pt)), ...up(ringPt(r, sh[n - 1] as Pt)));
    });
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
 * Far light (P2-048 attempt 2): a faint additive spill on the inside of a tunnel between depths d0 and d1, black at d0
 * and brightest at the far end on the side the light comes from (round the bend), never a disc or a ring: the end cap
 * itself stays dark. Any centred radial glow on the cap read as a solid ball (verifier, attempt 1 and a test in attempt 2).
 */
export function wallSpill(b: PartBuilder, outline: readonly Pt[], closed: boolean, rings: readonly LinerRing[], d0: number, d1: number, color: number, pivot: Pt, dir: Pt, peak = 0.35, center: Pt = pivot, wrap = 0.2, morph?: readonly Pt[]): void {
  // The same rings (and morph) as the tunnel's liner, 1.5 % in, from d0 on.
  const n = rings.length;
  const keep = rings.map((r, k) => ({ r, k })).filter(({ r }) => r.depth >= d0 - 1e-6 && r.depth <= d1 + 1e-6);
  if (keep.length < 2) return;
  const loop = ccw(outline);
  const target = morph && morph.length === loop.length ? ccw(morph) : null;
  const k0 = (keep[0] as { k: number }).k;
  const f0 = n > 1 ? k0 / (n - 1) : 0;
  const start = target ? loop.map((p, i) => [p[0] + ((target[i] as Pt)[0] - p[0]) * f0, p[1] + ((target[i] as Pt)[1] - p[1]) * f0] as Pt) : loop;
  const part = keep.map(({ r }) => ({ ...r, scale: r.scale * 0.985 }));
  const sp = liner(start, closed, part, pivot, FLOOR_LIFT, target ?? undefined);
  sp.floor?.dispose();
  const from = b.parts.length;
  b.add('haze', color, sp.walls);
  const dl = Math.hypot(dir[0], dir[1]) || 1;
  b.shade(from, (x, y, z) => {
    const t = Math.min(1, Math.max(0, (-z - d0) / Math.max(1e-6, d1 - d0)));
    // Rises toward the far end (the light is round the bend), only on the side it comes from.
    const along = t * t * (3 - 2 * t);
    const dx = x - center[0], dy = y - center[1];
    const l = Math.hypot(dx, dy) || 1;
    const side = wrap + (1 - wrap) * Math.max(0, (dx * dir[0] + dy * dir[1]) / (l * dl));
    return peak * along * side;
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

/**
 * A soft dust film on the floor (P2-048 attempt 2): a quad with the procedural soft alpha falloff (`dust` surface), so it
 * has no polygon edge; 1 mm above the floor plus a polygon offset, never fighting it.
 */
export function dustPatch(b: PartBuilder, x: number, z: number, rx: number, rz: number, seed: number, color = 0x77726a, y0 = 0): void {
  const g = new THREE.PlaneGeometry(rx * 2, rz * 2);
  g.rotateX(-Math.PI / 2);
  // Variety without growing the quad: the mask is turned and flipped inside it (UVs about the middle).
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  const a = rnd(seed, 17) * Math.PI * 2;
  const flip = rnd(seed, 19) > 0.5 ? -1 : 1;
  for (let i = 0; i < uv.count; i++) {
    const u = (uv.getX(i) - 0.5) * flip, v = uv.getY(i) - 0.5;
    uv.setXY(i, 0.5 + u * Math.cos(a) - v * Math.sin(a), 0.5 + u * Math.sin(a) + v * Math.cos(a));
  }
  b.add('dust', color, g, { at: [x, y0 + 0.001, z] });
}

/** The same soft film standing on a wall face (facing +z): grime streaks, soot round a hole, a stain under a vent. */
export function wallFilm(b: PartBuilder, x: number, y: number, z: number, w: number, h: number, color: number, rot = 0): void {
  b.add('dust', color, new THREE.PlaneGeometry(w, h), { at: [x, y, z + 0.0008], rot: [0, 0, rot] });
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

/** Angle of the scratches in the scratch decal (u axis to the groove direction, measured on the delivered image). */
const SCRATCH_ANGLE = 0.99;

/**
 * Gnaw grooves on a face at depth z running along `dir` (unit, in the face plane): the scratch decal (shaded carved
 * grooves, dark edges) on a small quad turned so its grooves run along `dir`, tinted by `color` (P2-048 attempt 2: the old
 * pale boxes read as stickers). `facing` -1 puts it on a face looking toward -z (the back of a board).
 */
export function gnawPair(b: PartBuilder, color: number, x: number, y: number, z: number, dir: Pt, len: number, facing: 1 | -1 = 1): void {
  const th = Math.atan2(dir[1], dir[0]);
  const size = len * 1.25;
  const g = new THREE.PlaneGeometry(size, size);
  // Seen from behind the quad is mirrored in x, so the turn that lines its grooves up with `dir` is mirrored too.
  g.rotateZ(facing > 0 ? th - SCRATCH_ANGLE : -th - SCRATCH_ANGLE);
  if (facing < 0) g.rotateY(Math.PI);
  b.add('scratch', color, g, { at: [x, y, z + facing * 0.0004] });
}

/** Gnaw grooves on a tunnel wall just inside the mouth: a scratch quad facing into the tunnel at an outline point. */
export function tunnelGnaw(b: PartBuilder, color: number, p: Pt, nrm: Pt, depth: number, len: number, tilt: number): void {
  const inward = new THREE.Vector3(-nrm[0], -nrm[1], 0);
  const along = new THREE.Vector3(0, 0, -1);
  const up = new THREE.Vector3().crossVectors(inward, along).normalize();
  const m = new THREE.Matrix4().makeBasis(along, up, inward);
  const g = new THREE.PlaneGeometry(len * 1.25, len * 1.25);
  g.rotateZ(-SCRATCH_ANGLE + tilt);
  g.applyMatrix4(m);
  b.add('scratch', color, g, { at: [p[0] - nrm[0] * 0.0012, p[1] - nrm[1] * 0.0012, -depth] });
}

/** Gnaw marks around an outline: grooves running out from the edge into the face. */
export function gnawRing(b: PartBuilder, outline: readonly Pt[], z: number, color: number, count: number, seed: number, minY = 0.012, facing: 1 | -1 = 1): void {
  const loop = ccw(outline);
  const nrm = outwardNormals(loop, false);
  for (let k = 0; k < count; k++) {
    const i = Math.floor(rnd(k, seed) * loop.length);
    const p = loop[i] as Pt;
    const nn = nrm[i] as Pt;
    if (p[1] < minY) continue;
    const len = 0.008 + 0.006 * rnd(k + 40, seed);
    const off = 0.001 + len * 0.45 + 0.003 * rnd(k + 80, seed);
    const tilt = (rnd(k + 120, seed) - 0.5) * 0.6;
    const dir: Pt = [nn[0] * Math.cos(tilt) - nn[1] * Math.sin(tilt), nn[0] * Math.sin(tilt) + nn[1] * Math.cos(tilt)];
    gnawPair(b, color, p[0] + dir[0] * off, p[1] + dir[1] * off, z, dir, len, facing);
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
  /** Tint of the gnaw grooves (the scratch decal: pale fresh material with dark edges). */
  grooveColor?: number;
  /** Ambient occlusion strength inside a blind tunnel (0 none, 1 black at the bend). */
  ao?: number;
  /** Strength of the far light spilling on the tunnel walls (with `glow`) and how much of it wraps to the far side. */
  spill?: number;
  spillWrap?: number;
  /** A dim light leaking at the far end (unlit glow colour), or null. */
  glow?: number | null;
  /** Threshold crumbs (material, colour) pairs and the colour of the dust film they lie in. */
  crumbs?: Array<[PropMatId, number]>;
  dust?: number;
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
  const groove = s.grooveColor ?? 0xd8c8b0;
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
    b.add('concrete', s.lipColor ?? 0xe8e0d0, lip.walls);
    lip.floor?.dispose();
    // Crumbly: blotchy, and darker toward the brick (the edge is in its own shadow).
    b.shade(from, (x, y, z) => (0.6 + 0.3 * (0.5 + 0.5 * hashNoise(x * 220, y * 220, 1, seed))) * (1 - 12 * Math.max(0, -z)));
    // Gnaw grooves on the brick round the hole.
    gnawRing(b, hole, faceZ, groove, 16, seed + 3);
  } else {
    const nh = outwardNormals(hole, false);
    cut = grow(hole, 0.0015, false);
    // A ring on the face from just outside the wall's cut to the hole edge: the 1.5 mm sleeve between the cut and the tunnel
    // liner is closed, so nothing behind the wall ever shows through it (the thin blue line of attempt 1).
    const fill = s.innerColor;
    const fillMat: PropMatId = s.innerMat;
    b.add(fillMat, fill, ringStrip(grow(hole, 0.003, false), hole, 0.0003));
    if (s.through) b.add(fillMat, fill, ringStrip(grow(hole, 0.003, false), hole, -s.depth - 0.0003, -1));
    // A torn, uneven band of fresh material (wide where a bite tore a flake off, nearly nothing elsewhere), never a clean outline.
    const rimOuter = hole.map(([x, y], i) => {
      const n = 0.5 + 0.5 * hashNoise(x * 260, y * 260, 2, seed);
      const d = 0.0006 + 0.0055 * n * n * n;
      return [x + (nh[i] as Pt)[0] * d, Math.max(0, y + (nh[i] as Pt)[1] * d)] as Pt;
    });
    const fresh = s.freshColor ?? 0xd8c4a0;
    if (s.rim !== false) {
      b.add('paint', fresh, ringStrip(rimOuter, hole, 0.0006));
      if (s.through) b.add('paint', fresh, ringStrip(rimOuter, hole, -s.depth - 0.0006, -1));
    } else {
      // Bare masonry: broken chips still clinging round the edge instead of a fresh rim, and pale mortar dust in the joints.
      for (let k = 0; k < 16; k++) {
        const i = 2 + Math.floor(rnd(k + 500, seed) * (hole.length - 4));
        const p = hole[i] as Pt;
        if (p[1] < 0.01) continue;
        const nn = nh[i] as Pt;
        // Flat flakes lying in the face, half sunk in the edge (never lumps standing proud of it).
        const r = 0.003 + 0.0035 * rnd(k + 520, seed);
        const c = (s.crumbs?.[k % (s.crumbs?.length ?? 1)]?.[1]) ?? 0x9a5a44;
        b.add('concrete', c, flat(new THREE.IcosahedronGeometry(r, 0)), { at: [p[0] + nn[0] * r * 0.5, p[1] + nn[1] * r * 0.5, 0.0004], scale: [1.3, 0.9, 0.3], rot: [0, 0, rnd(k + 540, seed) * 3] });
      }
    }
    gnawRing(b, hole, 0.0009, groove, 10, seed + 3);
    if (s.through) gnawRing(b, hole, -s.depth - 0.0009, groove, 10, seed + 9, 0.012, -1);
  }

  // The tunnel: blind holes narrow and bend away into the dark; a board hole is a short straight passage.
  const depth = s.depth;
  const rings = s.through ? tunnelRings(depth, { n: 3, taper: 1, start: -faceZ }) : tunnelRings(depth, { n: 6, taper: 0.78, bend: s.bend ?? 0.035, start: -faceZ });
  // A blind hole's chewed mouth smooths into a plain burrow deeper in (the far end never shows the bites as a silhouette).
  const smoothHole = s.through ? undefined : ccw(archOutline({ ...s.hole, chew: s.hole.chew ? s.hole.chew * 0.4 : 0, bites: 0 }));
  const tun = liner(hole, false, rings, [0, 0], FLOOR_LIFT, smoothHole);
  const from = b.parts.length;
  b.add(s.innerMat, s.innerColor, tun.walls);
  // A hole through a partition or board is open at floor level: its floor is the room floor (no second floor to fight it).
  if (tun.floor && !s.through) b.add(s.innerMat, s.innerColor, tun.floor);
  else tun.floor?.dispose();
  if (s.through) {
    // Darkest in the middle of the passage, lighter toward both mouths.
    b.shade(from, (_x, y, z) => {
      const m = 1 - Math.abs((2 * -z) / depth - 1);
      return (1 - 0.5 * m) * (0.85 + 0.15 * Math.min(1, y / (s.hole.h * 0.6)));
    });
    // Shavings and dust along the passage floor.
    dustPatch(b, 0, -depth / 2, w * 0.42, depth * 0.45, seed + 5, s.dust ?? 0x9a9080);
    for (let k = 0; k < Math.round(depth * 70); k++) {
      const [mat, color] = (s.crumbs ?? [['paint', 0xd8c49a]])[k % (s.crumbs?.length ?? 1)] as [PropMatId, number];
      const zz = -0.006 - (depth - 0.012) * rnd(k + 700, seed);
      const x = (rnd(k + 720, seed) - 0.5) * w * 0.85;
      crumb(b, mat, color, x, zz, 0.0018 + 0.003 * Math.pow(rnd(k + 740, seed), 2), seed * 17 + k);
    }
  } else {
    // Ambient occlusion: light at the mouth, dark at the bend; the floor edge darker than the middle.
    const ao = s.ao ?? 0.84;
    b.shade(from, (_x, y, z) => (1 - ao * smooth(depth * 0.2, depth * 0.95, -z)) * (0.84 + 0.16 * Math.min(1, y / (s.hole.h * 0.5))));
    const back = rings[rings.length - 1] as LinerRing;
    const backPts = (smoothHole ?? hole).map(([x, y]) => [x * back.scale + back.dx, y * back.scale + back.dy] as Pt);
    // The far end: unlit, dark; where light leaks round the bend it is a dim warm brown, not a black cut out.
    const capColor = s.glow != null ? new THREE.Color(s.glow).multiplyScalar(0.18).getHex() : 0x000000;
    b.add('glow', capColor, capPolygon(backPts, -back.depth + 0.0005));
    // Gnaw grooves on the tunnel walls just inside the mouth, running into the tunnel.
    const nh = outwardNormals(hole, false);
    for (let k = 0; k < 6; k++) {
      const lo = Math.floor(hole.length * 0.06);
      const i = lo + Math.floor(rnd(k + 400, seed) * (hole.length - 2 * lo));
      const p = hole[i] as Pt;
      if (p[1] < 0.012 || p[1] > s.hole.h * 0.8) continue;
      tunnelGnaw(b, groove, p, nh[i] as Pt, Math.abs(faceZ) + 0.012 + 0.03 * rnd(k + 410, seed), 0.012, (rnd(k, seed) - 0.5) * 0.4);
    }
    // Dust on the tunnel floor just inside the mouth.
    if (s.dust != null) dustPatch(b, 0, faceZ - 0.035, w * 0.42, 0.04, seed + 7, s.dust, FLOOR_LIFT);
    // Light leaking in round the far bend: a thin crack of glow, a faint pool on the tunnel floor and a soft haze.
    if (s.glow != null) {
      const side = (s.bend ?? 0.035) >= 0 ? 1 : -1;
      const gx = back.dx + side * w * back.scale * 0.42;
      b.box('glow', s.glow, [0.003, s.hole.h * 0.55 * back.scale, 0.002], { at: [gx, s.hole.h * 0.3 * back.scale, -back.depth + 0.002], rot: [0, 0, 0.08] });
      wallSpill(b, hole, false, rings, depth * 0.25, depth, s.glow, [0, 0], [side, 0.2], s.spill ?? 0.3, [0, s.hole.h * 0.4], s.spillWrap ?? 0.2, smoothHole);
    }
  }
  // Threshold: crumbs, chunks and a dust film in front (both sides of a board).
  threshold(b, w, seed, { crumbs: s.crumbs, inside: s.through ? 0.0 : 0.05, ...(s.dust != null ? { dust: s.dust } : {}) });
  if (s.through) {
    const f = b.parts.length;
    threshold(b, w, seed + 50, { crumbs: s.crumbs, count: 12, chunks: 1, inside: 0, ...(s.dust != null ? { dust: s.dust } : {}) });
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
  return { cut: sinkSill(cut), hole };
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

/** A closed ragged loop round (0, cy): radius r pushed out by two octaves of chew noise and a few bitten notches. */
export function raggedCircle(r: number, cy: number, n: number, chew: number, seed: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const u = i / n;
    const a = u * Math.PI * 2;
    let d = chew * (0.15 + 0.5 * noise1(u * 7, seed) + 0.6 * Math.pow(noise1(u * 23, seed + 3), 2));
    for (let k = 0; k < 4; k++) {
      const c = rnd(k + 31, seed);
      const t = (((u - c + 1.5) % 1) - 0.5) / 0.035;
      if (Math.abs(t) < 1) d += chew * 0.7 * Math.sqrt(1 - t * t);
    }
    out.push([Math.cos(a) * (r + d), cy + Math.sin(a) * (r + d)]);
  }
  return out;
}

/** A flat strip along a tunnel's rings at a height below each ring's centre (a silt bed, a water surface). */
function bedStrip(rings: readonly LinerRing[], halfW: (r: LinerRing) => number, y: (r: LinerRing) => number, cx: (r: LinerRing) => number, mouthZ?: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const list = mouthZ != null ? [{ ...(rings[0] as LinerRing), depth: -mouthZ }, ...rings] : [...rings];
  for (const r of list) {
    const c = cx(r);
    const hw = halfW(r);
    pos.push(c - hw, y(r), -r.depth, c + hw, y(r), -r.depth);
  }
  const idx: number[] = [];
  for (let k = 0; k + 1 < list.length; k++) idx.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // UVs 0..1 across and along (the dust surface keeps them).
  const uv: number[] = [];
  list.forEach((_, k) => uv.push(0, k / (list.length - 1), 1, k / (list.length - 1)));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return orient(g, new THREE.Vector3(0, 1, 0));
}

export interface RoundTunnelOpts {
  seed: number;
  mat?: PropMatId;
  color?: number;
  taper?: number;
  bend?: number;
  drop?: number;
  /** Grit inside the lip and a spill of it on the floor below. */
  grit?: boolean;
  /** Light from somewhere lit beyond the far end (haze colour) and the side it comes from. */
  backGlow?: number;
  backBias?: Pt;
  /**
   * A round steel hatch in a brick wall: a corroded frame ring, the door swung open on its left hinge, the mortar round
   * the frame crumbled and chewed back (the wall cut follows that ragged edge), rust flakes and grit under the lip.
   */
  hatch?: boolean;
  /** A silt bed along the bottom of the tunnel. */
  silt?: boolean;
}

/** A round tunnel into the wall: rusty liner, AO into the dark, a wet floor line, light from far in as a soft haze. */
export function roundTunnel(b: PartBuilder, r: number, cy: number, depth: number, opts: RoundTunnelOpts): OpeningShape {
  const seed = opts.seed;
  const ring = circleOutline(r, cy, 28);
  const rings = tunnelRings(depth, { n: 6, taper: opts.taper ?? 0.8, drop: opts.drop ?? -0.02, bend: opts.bend ?? 0.03 });
  const tun = liner(ring, true, rings, [0, cy]);
  const from = b.parts.length;
  b.add(opts.mat ?? 'concrete', opts.color ?? 0xb4aa9c, tun.walls);
  tun.floor?.dispose();
  b.shade(from, (_x, y, z) => (1 - 0.86 * smooth(depth * 0.12, depth * 0.9, -z)) * (0.75 + 0.25 * Math.min(1, (y - (cy - r)) / r)));
  const back = rings[rings.length - 1] as LinerRing;
  const backPts = circleOutline(r * back.scale, cy + back.dy, 20).map(([x, y]) => [x + back.dx, y] as Pt);
  b.add('glow', 0x000000, capPolygon(backPts, -depth + 0.001));
  if (opts.backGlow != null) {
    const bias = opts.backBias ?? [0.2, 0.3];
    wallSpill(b, ring, true, rings, depth * 0.35, depth, opts.backGlow, [0, cy], bias, 0.35);
  }
  // A wet trickle along the bottom of the tunnel.
  const wet = new THREE.PlaneGeometry(0.03, depth * 0.8);
  wet.rotateX(-Math.PI / 2);
  b.add('glue', 0x1d2624, wet, { at: [0.006, cy - r * 0.97 + 0.002, -depth * 0.42] });
  if (opts.silt) {
    // Silt along the bottom: a flat bed a fifth of the way up, its edges tucked into the curved wall.
    const bed = bedStrip(rings, (q) => r * q.scale * 0.56, (q) => cy + q.dy - r * q.scale * 0.83, (q) => q.dx, 0.002);
    const sf = b.parts.length;
    b.add('concrete', 0x8a7e6c, bed);
    b.shade(sf, (_x, _y, z) => 1 - 0.85 * smooth(depth * 0.1, depth * 0.85, -z));
    dustPatch(b, 0, -0.04, r * 0.5, 0.045, seed + 3, 0x9a8e78, cy - r * 0.83);
  }
  // Grit just inside the lip, on the curved floor (kept near the bottom line so nothing floats or sinks).
  const lipY = opts.silt ? cy - r * 0.83 : cy - r * 0.985;
  if (opts.grit !== false) {
    for (let k = 0; k < 9; k++) crumb(b, 'concrete', 0x8c857a, (rnd(k, seed) - 0.5) * r * 0.5, -0.01 - 0.05 * rnd(k + 9, seed), 0.002 + 0.0025 * rnd(k + 19, seed), seed + k, lipY);
  }
  let cut: Pt[];
  if (opts.hatch) {
    // Mortar crumbled and chewed back round the frame: a ragged recess 8 mm deep, its broken edge, chips clinging on.
    const fr = r + 0.007;
    // (flattened where it meets the floor: the frame stands 1 mm off it)
    const ragged = raggedCircle(r + 0.026, cy, 28, 0.024, seed + 5).map(([x, y]) => [x, Math.max(0.002, y)] as Pt);
    cut = grow(ragged, 0.0015, true, false);
    const rf = b.parts.length;
    b.add('concrete', 0x8a6858, ringStrip(grow(ragged, 0.004, true, false), ring, -0.008, 1, true));
    const edge = liner(grow(ragged, 0.001, true, false), true, [{ depth: -0.0004, scale: 1, dx: 0, dy: 0 }, { depth: 0.0085, scale: 1, dx: 0, dy: 0 }], [0, cy]);
    b.add('concrete', 0x7a5a4a, edge.walls);
    b.shade(rf, (x, y) => 0.55 + 0.4 * (0.5 + 0.5 * hashNoise(x * 180, y * 180, 5, seed)));
    const nr = outwardNormals(ragged, true);
    for (let k = 0; k < 12; k++) {
      const i = Math.floor(rnd(k + 60, seed) * ragged.length);
      const p = ragged[i] as Pt;
      const nn = nr[i] as Pt;
      const cr = 0.004 + 0.004 * rnd(k + 70, seed);
      b.add('concrete', [0x9a5a44, 0xb4ab9c, 0x7a4636][k % 3] as number, flat(new THREE.IcosahedronGeometry(cr, 0)), { at: [p[0] - nn[0] * cr * 0.4, p[1] - nn[1] * cr * 0.4, -0.004], scale: [1.2, 0.9, 0.6], rot: [0, 0, rnd(k + 80, seed) * 3] });
    }
    gnawRing(b, ragged, -0.0075, 0xd0b8a0, 10, seed + 7, cy - r * 0.6);
    // The frame: a corroded steel ring, thick and thin where rust ate it, one short section rusted through.
    const segs = 22;
    for (let k = 0; k < segs; k++) {
      if (k === 15) continue;
      const a0 = (k / segs) * Math.PI * 2;
      const a1 = ((k + 1) / segs) * Math.PI * 2;
      const t = 0.011 + 0.005 * rnd(k + 90, seed);
      const arc = new THREE.TorusGeometry(fr, t, 6, 3, a1 - a0 + 0.02);
      arc.rotateZ(a0);
      b.add('rust', [0xb89a84, 0xa88a74, 0xc8aa90][k % 3] as number, arc, { at: [0, cy, 0.006], scale: [1, 1, 0.75] });
    }
    // Flakes scaling off the ring and the stub ends where it broke.
    for (let k = 0; k < 10; k++) {
      const a = rnd(k + 100, seed) * Math.PI * 2;
      b.box('rust', 0x7a4a30, [0.008, 0.006, 0.0015], { at: [Math.cos(a) * (fr + 0.012), cy + Math.sin(a) * (fr + 0.012), 0.012], rot: [0.4, 0.2, a] });
    }
    for (let k = 0; k < 8; k++) {
      const x = (rnd(k + 120, seed) - 0.5) * r * 1.4;
      b.box('rust', [0x6a4028, 0x8a5a3a][k % 2] as number, [0.006, 0.0012, 0.005], { at: [x, 0.0006, 0.015 + 0.06 * rnd(k + 130, seed)], rot: [0, rnd(k + 140, seed) * 3, 0] });
    }
    // Rust run down the bricks beside the frame.
    wallFilm(b, -fr - 0.03, cy - 0.04, 0.0005, 0.04, 0.12, 0x6a3a22);
    // The door, swung open about its right hinge: a painted steel disc gone to rust, a pressed rim, rivets and a pull
    // ring; hinge pins. (Hinged on the right so it never stands between a rat on the left and the opening.)
    b.group({ at: [fr - 0.003, cy, 0.014], rot: [0, 1.9, 0] }, () => {
      b.cyl('rust', 0x9aa49c, r - 0.005, r - 0.005, 0.01, { at: [-(r - 0.002), 0, 0], rot: [Math.PI / 2, 0, 0] }, 26);
      b.torus('rust', 0x8a7a6a, r - 0.02, 0.0035, { at: [-(r - 0.002), 0, 0.006] }, 5, 26);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        b.sphere('metal', 0x8c8f96, 0.0045, { at: [-(r - 0.002) + Math.cos(a) * (r - 0.02), Math.sin(a) * (r - 0.02), 0.006] }, 6);
      }
      b.torus('metal', 0x2c2c32, 0.016, 0.0028, { at: [-r * 1.7, 0, 0.012] }, 5, 14);
      wallFilm(b, -r * 0.9, -r * 0.35, 0.0055, r * 1.1, r * 0.7, 0x5a3420);
    });
    for (const dy of [0.1, -0.1]) b.cyl('steel', 0x8c9098, 0.01, 0.01, 0.03, { at: [fr - 0.003, cy + dy, 0.016] }, 8);
    // Grit and mortar dust spilled down from the lip onto the floor.
    dustPatch(b, 0, 0.04, r * 1.1, 0.045, seed + 11, 0x8a8070);
    for (let k = 0; k < 14; k++) crumb(b, 'concrete', [0x8c857a, 0x9a5a44, 0xb4ab9c][k % 3] as number, (rnd(k + 150, seed) - 0.5) * r * 1.6, 0.008 + 0.07 * Math.pow(rnd(k + 160, seed), 1.5), 0.0018 + 0.003 * rnd(k + 170, seed), seed * 3 + k);
  } else {
    cut = circleOutline(r + 0.002, cy, 28);
    // Close the 2 mm sleeve between the cut and the liner (nothing behind the wall may show through it).
    b.add(opts.mat ?? 'concrete', opts.color ?? 0xb4aa9c, ringStrip(circleOutline(r + 0.003, cy, 28), ring, 0.0003, 1, true));
  }
  return { cut, hole: ring };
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
  // Close the sleeve between the wall cut and the liner.
  b.add('brick', 0xa88470, ringStrip(grow(hole, 0.003, false), hole, 0.0003));
  // Tunnel liner in brick, darkening into the wall, slime at the water line.
  const rings = tunnelRings(s.depth, { n: 6, taper: 0.82, bend: -0.05 });
  const tun = liner(hole, false, rings);
  const from = b.parts.length;
  b.add('brick', 0xc8a490, tun.walls);
  if (tun.floor) b.add('concrete', 0x5e6a60, tun.floor);
  b.shade(from, (_x, y, z) => (1 - 0.88 * smooth(s.depth * 0.1, s.depth * 0.85, -z)) * (y < s.water + 0.03 ? 0.6 : 1));
  const back = rings[rings.length - 1] as LinerRing;
  const backPts = hole.map(([x, y]) => [x * back.scale + back.dx, y * back.scale] as Pt);
  b.add('glow', 0x000000, capPolygon(backPts, -s.depth + 0.001));
  if (s.backGlow != null) {
    wallSpill(b, hole, false, rings, s.depth * 0.3, s.depth, s.backGlow, [0, 0], [0.6, 0.8], 0.3, [0, s.h * 0.45]);
  }
  // A stone sill across the mouth: it holds the water back (its top 6 mm over the water), so the water's edge never shows.
  const kerbTop = s.water + 0.006;
  b.add('concrete', 0x9a948a, flat(new THREE.BoxGeometry(s.w + 0.03, kerbTop, 0.03)), { at: [0, kerbTop / 2, 0.003] });
  // Water running in, a dark glossy sheet that follows the tunnel (it never pokes through the narrowing walls).
  let xl = Infinity, xr = -Infinity;
  for (const [x, y] of hole) if (y < s.water + 0.02) { xl = Math.min(xl, x); xr = Math.max(xr, x); }
  const water = bedStrip(rings, (q) => ((xr - xl) / 2) * q.scale - 0.002, () => s.water, (q) => ((xl + xr) / 2) * q.scale + q.dx, 0.012);
  const wf = b.parts.length;
  b.add('plastic', 0x16201e, water);
  b.shade(wf, (_x, _y, z) => 1 - 0.8 * smooth(0, s.depth * 0.8, -z));
  // Scum gathered behind the sill, soft edged.
  dustPatch(b, 0.02, -0.03, s.w * 0.35, 0.025, seed + 4, 0x6a7268, s.water + 0.0005);
  // The far light's reflection: a narrow additive streak down the middle of the water, bright far in, gone at the mouth.
  if (s.backGlow != null) {
    const streak = new THREE.PlaneGeometry(0.05, s.depth * 0.9);
    streak.rotateX(-Math.PI / 2);
    const sf = b.parts.length;
    b.add('haze', s.backGlow, streak, { at: [back.dx * 0.6 + 0.01, s.water + 0.0012, -s.depth * 0.52] });
    b.shade(sf, (x, _y, z) => 0.5 * Math.pow(smooth(0.05, s.depth, -z), 1.5) * Math.max(0, 1 - Math.abs(x - back.dx * 0.6 - 0.01) / 0.025));
  }
  // Bars: iron, set into the sill and the arch; one bent outward, one snapped short (its piece lies on the sill).
  for (let k = 0; k < s.bars; k++) {
    const x = -hw + 0.04 + (k * (s.w - 0.08)) / (s.bars - 1);
    const top = spring + Math.sqrt(Math.max(0, hw * hw - x * x)) - 0.004;
    const len = top - kerbTop;
    if (k === 2) {
      const pts: V3[] = [[x, kerbTop, 0.012], [x, kerbTop + len * 0.35, 0.02], [x + 0.012, kerbTop + len * 0.55, 0.05], [x, kerbTop + len * 0.8, 0.02], [x, top, 0.012]];
      b.tube('rust', 0x9a8070, pts, 0.0055, undefined, 6, 14);
    } else if (k === s.bars - 2) {
      b.cyl('rust', 0x9a8070, 0.0055, 0.0055, len * 0.3, { at: [x, kerbTop + len * 0.15, 0.012] }, 8);
      b.cyl('rust', 0x9a8070, 0.0055, 0.0055, len * 0.25, { at: [x, top - len * 0.125, 0.012] }, 8);
      b.cyl('rust', 0x8a7060, 0.0055, 0.0055, len * 0.3, { at: [x - 0.04, kerbTop + 0.0055, 0.008], rot: [0, 0, Math.PI / 2 - 0.15] }, 8);
    } else {
      b.cyl('rust', 0x9a8070, 0.0055, 0.0055, len, { at: [x, kerbTop + len / 2, 0.012] }, 8);
    }
  }
  if (s.glow != null) {
    b.box('glow', s.glow, [0.004, s.h * 0.4, 0.002], { at: [back.dx + s.w * 0.3, s.h * 0.4, -s.depth + 0.003] });
  }
  return { cut: sinkSill(grow(hole, 0.0015, false)), hole };
}

/** A flat washer or plate with a hole (a pipe escutcheon), lying in the XY plane, thickness along +z. */
function washer(rIn: number, rOut: number, t: number, seg = 24): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry([new THREE.Vector2(rIn, 0), new THREE.Vector2(rOut, 0), new THREE.Vector2(rOut, t), new THREE.Vector2(rIn, t), new THREE.Vector2(rIn, 0)], seg);
  g.rotateX(Math.PI / 2);
  return g;
}

/**
 * A pipe through a ragged hole in a wall: the mortar round it crumbled back into a rough recess, chips clinging to the
 * edge, an old rag stuffed into the gap, the escutcheon plate slid down the pipe, gnaw grooves and grit below.
 */
export function pipeGap(b: PartBuilder, s: { r: number; gap: number; cy: number; out: number; seed: number }): OpeningShape {
  const seed = s.seed;
  const R = s.r + s.gap;
  const hole = circleOutline(R, s.cy, 30, s.gap * 0.9, seed);
  const ragged = raggedCircle(R + 0.01, s.cy, 40, 0.022, seed + 5);
  const rf = b.parts.length;
  // The crumbled recess (brick and old mortar, 8 mm back) between the ragged edge and the hole, and its broken edge.
  b.add('concrete', 0x8a6454, ringStrip(grow(ragged, 0.004, true, false), hole, -0.008, 1, true));
  const edge = liner(grow(ragged, 0.001, true, false), true, [{ depth: -0.0004, scale: 1, dx: 0, dy: 0 }, { depth: 0.0085, scale: 1, dx: 0, dy: 0 }], [0, s.cy]);
  b.add('concrete', 0x7a5446, edge.walls);
  b.shade(rf, (x, y) => 0.55 + 0.4 * (0.5 + 0.5 * hashNoise(x * 200, y * 200, 4, seed)));
  const nr = outwardNormals(ragged, true);
  for (let k = 0; k < 12; k++) {
    const i = Math.floor(rnd(k + 60, seed) * ragged.length);
    const p = ragged[i] as Pt;
    const nn = nr[i] as Pt;
    const cr = 0.0035 + 0.004 * rnd(k + 70, seed);
    b.add('concrete', [0x9a5a44, 0xb4ab9c, 0x7a4636][k % 3] as number, flat(new THREE.IcosahedronGeometry(cr, 0)), { at: [p[0] - nn[0] * cr * 0.4, p[1] - nn[1] * cr * 0.4, -0.004], scale: [1.2, 0.9, 0.6], rot: [0, 0, rnd(k + 80, seed) * 3] });
  }
  gnawRing(b, hole, -0.0078, 0xd0b8a0, 8, seed + 7, s.cy - R * 0.2);
  // The hole round the pipe: a rough tunnel darkening fast, rubble on its bottom.
  const tun = liner(hole, true, tunnelRings(0.14, { n: 4, taper: 0.9, start: 0.008 }), [0, s.cy]);
  const from = b.parts.length;
  b.add('concrete', 0x8a7a6a, tun.walls);
  b.shade(from, (_x, _y, z) => 1 - 0.9 * smooth(0.01, 0.1, -z));
  b.add('glow', 0x000000, capPolygon(circleOutline(R * 0.9, s.cy, 20), -0.139));
  for (let k = 0; k < 7; k++) crumb(b, 'concrete', [0x6a5a4c, 0x8a6a58][k % 2] as number, (rnd(k + 200, seed) - 0.5) * R * 0.9, -0.012 - 0.05 * rnd(k + 210, seed), 0.003 + 0.002 * rnd(k + 220, seed), seed + 40 + k, s.cy - R * 0.93);
  // An old rag stuffed into the bottom left of the gap, a few frayed threads hanging from it.
  for (let k = 0; k < 6; k++) {
    const a = Math.PI * (1.12 + 0.42 * (k / 5));
    const rr = s.r + s.gap * 0.55;
    const g = new THREE.IcosahedronGeometry(s.gap * 0.62, 1);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const f = 1 + 0.3 * hashNoise(p.getX(i) * 400, p.getY(i) * 400, p.getZ(i) * 400, seed + k);
      p.setXYZ(i, p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f);
    }
    b.add('cloth', k % 2 ? 0x4a4236 : 0x5a5040, flat(g), { at: [Math.cos(a) * rr, s.cy + Math.sin(a) * rr, -0.004 + 0.006 * rnd(k + 230, seed)], scale: [1.3, 1, 0.9] });
  }
  for (let k = 0; k < 3; k++) {
    const a = Math.PI * (1.25 + 0.12 * k);
    const rr = s.r + s.gap * 0.7;
    const len = 0.02 + 0.015 * rnd(k + 240, seed);
    b.box('cloth', 0x5a5040, [0.0012, len, 0.0012], { at: [Math.cos(a) * rr, s.cy + Math.sin(a) * rr - len / 2, 0.006], rot: [0, 0, 0.15 * (k - 1)] });
  }
  // The pipe: through the wall, out into the room, an elbow down to the floor.
  b.cyl('rust', 0xb09080, s.r, s.r, 0.16 + s.out, { at: [0, s.cy, (s.out - 0.16) / 2], rot: [Math.PI / 2, 0, 0] }, 16);
  b.torus('steel', 0x8c9098, s.r + 0.004, 0.004, { at: [0, s.cy, s.out * 0.5] }, 5, 18);
  // The escutcheon plate that once covered the hole: fallen, standing on its edge against the foot of the wall.
  b.add('rust', 0x9a7a66, washer(s.r + 0.004, s.r + 0.034, 0.002), { at: [-0.07, s.r + 0.033, 0.012], rot: [-0.18, 0.25, 0] });
  b.tube('rust', 0xb09080, [[0, s.cy, s.out], [0, s.cy, s.out + s.r * 1.2], [0, s.cy - s.r * 1.2, s.out + s.r * 1.6], [0, 0.004, s.out + s.r * 1.6]], s.r, undefined, 12, 12);
  b.cyl('steel', 0x7c8088, s.r + 0.012, s.r + 0.012, 0.006, { at: [0, 0.003, s.out + s.r * 1.6] }, 16);
  // Grit and mortar that fell out of the hole, and a dust film on the floor under it.
  dustPatch(b, -0.01, 0.04, 0.09, 0.05, seed + 9, 0x8a8070);
  threshold(b, s.r * 2.2, seed, { count: 14, inside: 0, out: 0.08, chunks: 2, crumbs: [['concrete', 0x9a5a44], ['concrete', 0xb4ab9c]] });
  return { cut: grow(ragged, 0.0015, true, false), hole };
}

/** A broken wall vent: galvanised frame and louvres (two missing, one hanging), screws, a dusty duct behind, grime stains. */
export function brokenVent(b: PartBuilder, s: { w: number; h: number; y0: number; depth: number; seed: number }): OpeningShape {
  const seed = s.seed;
  const hole = rectOutline(s.w, s.h, s.y0);
  const fw = 0.014;
  const GALV = 0xd4cec2;
  for (const [w, h, x, y] of [[s.w + 2 * fw, fw, 0, s.y0 - fw / 2], [s.w + 2 * fw, fw, 0, s.y0 + s.h + fw / 2], [fw, s.h, -s.w / 2 - fw / 2, s.y0 + s.h / 2], [fw, s.h, s.w / 2 + fw / 2, s.y0 + s.h / 2]] as const) {
    b.box('enamel', GALV, [w, h, 0.006], { at: [x, y, 0.003] });
  }
  // A rolled lip on the inside of the frame, and the screws (one gone: its hole and a rust ring).
  for (const [w, h, x, y] of [[s.w, 0.003, 0, s.y0 + 0.0015], [s.w, 0.003, 0, s.y0 + s.h - 0.0015], [0.003, s.h, -s.w / 2 + 0.0015, s.y0 + s.h / 2], [0.003, s.h, s.w / 2 - 0.0015, s.y0 + s.h / 2]] as const) {
    b.box('enamel', 0xb8b2a6, [w, h, 0.012], { at: [x, y, 0.0] });
  }
  const sx = s.w / 2 + fw / 2;
  const sy = [s.y0 - fw / 2, s.y0 + s.h + fw / 2];
  [[-sx, sy[0]], [sx, sy[0]], [-sx, sy[1]], [sx, sy[1]]].forEach(([x, y], i) => {
    if (i === 1) {
      b.cyl('rubber', 0x141210, 0.002, 0.002, 0.001, { at: [x as number, y as number, 0.0062], rot: [Math.PI / 2, 0, 0] }, 8);
      wallFilm(b, x as number, (y as number) - 0.012, 0.0062, 0.012, 0.03, 0x7a4a2a);
    } else b.cyl('metal', 0x9a948a, 0.0032, 0.0032, 0.0015, { at: [x as number, y as number, 0.0065], rot: [Math.PI / 2, 0, 0] }, 10);
  });
  const n = Math.max(3, Math.round(s.h / 0.02));
  for (let k = 0; k < n; k++) {
    const y = s.y0 + ((k + 0.5) * s.h) / n;
    if (k === 1 || k === 2) {
      // Missing louvres: bent stubs left at both ends.
      for (const side of [-1, 1]) b.box('enamel', 0xa8a296, [0.008, 0.012, 0.0015], { at: [side * (s.w / 2 - 0.004), y, 0.002], rot: [0.7, side * 0.5, 0] });
      continue;
    }
    if (k === 3) {
      // Hanging by its left end, swung down.
      b.box('enamel', 0xb0aa9e, [s.w, 0.016, 0.0015], { at: [-s.w / 2 + (s.w / 2) * Math.cos(0.3), y - (s.w / 2) * Math.sin(0.3), 0.006], rot: [0.6, 0, -0.3] });
      continue;
    }
    const lf = b.parts.length;
    b.box('enamel', k % 2 ? 0xc0baae : 0xb4aea2, [s.w, 0.016, 0.0015], { at: [0, y, 0.002], rot: [0.7, 0, 0] });
    // Grime settles on the lower louvres.
    b.shade(lf, () => 0.7 + 0.3 * (k / n));
  }
  // A louvre fallen on the floor below in a little dust.
  b.box('enamel', 0xa8a296, [s.w, 0.0015, 0.016], { at: [0.02, 0.001, 0.05], rot: [0, 0.4, 0] });
  dustPatch(b, 0.01, 0.045, s.w * 0.6, 0.04, seed + 2, 0x8a857c);
  // Grime: a dark stain spreading down from the sill, soot above the frame where the warm air came out.
  wallFilm(b, 0.01, s.y0 - fw - 0.03, 0.0004, s.w * 0.7, 0.06, 0x3a3026);
  wallFilm(b, 0, s.y0 + s.h + fw + 0.02, 0.0004, s.w * 1.1, 0.045, 0x2e2a24);
  // The duct: a galvanised liner with a seam ring, dust on its floor, dark at the back.
  const rings = tunnelRings(s.depth, { n: 3, taper: 1 });
  const tun = liner(hole, true, rings, [0, s.y0 + s.h / 2]);
  const from = b.parts.length;
  b.add('enamel', 0xc4beb2, tun.walls);
  b.shade(from, (_x, y, z) => (1 - 0.85 * smooth(0, s.depth * 0.8, -z)) * (y < s.y0 + 0.002 ? 0.8 : 1));
  const seam = -s.depth * 0.42;
  const sf = b.parts.length;
  for (const [w, h, x, y] of [[s.w, 0.004, 0, s.y0 + 0.002], [s.w, 0.004, 0, s.y0 + s.h - 0.002], [0.004, s.h, -s.w / 2 + 0.002, s.y0 + s.h / 2], [0.004, s.h, s.w / 2 - 0.002, s.y0 + s.h / 2]] as const) {
    b.box('enamel', 0x8a867c, [w, h, 0.008], { at: [x, y, seam] });
  }
  b.shade(sf, () => 0.45);
  b.add('glow', 0x000000, capPolygon(rectOutline(s.w * 0.95, s.h * 0.95, s.y0 + s.h * 0.025), -s.depth + 0.001));
  dustPatch(b, 0, -s.depth * 0.35, s.w * 0.42, s.depth * 0.3, seed, 0x8a857c, s.y0);
  dustBunny(b, s.w * 0.2, -s.depth * 0.5, 0.01, seed, s.y0);
  // Droppings: something has been through here.
  for (let k = 0; k < 4; k++) b.add('rubber', 0x1a140e, new THREE.CapsuleGeometry(0.0012, 0.004, 2, 5), { at: [-s.w * 0.25 + 0.012 * k + 0.01 * rnd(k, seed), s.y0 + 0.0013, -0.03 - 0.03 * rnd(k + 5, seed)], rot: [0, rnd(k + 9, seed) * 3, Math.PI / 2] });
  return { cut: rectOutline(s.w + 0.002, s.h + 0.002, s.y0 - 0.001), hole };
}

/**
 * Cracked bricks round a hole at the foot of a wall where two bricks fell out: a patch where the render fell away shows
 * real bricks bedded in pale mortar (one split, one pushed out), a cavity behind the hole, the fallen bricks on the floor.
 */
export function crackedBricks(b: PartBuilder, s: { seed: number }): OpeningShape {
  const seed = s.seed;
  const bw = 0.21, bh = 0.065, joint = 0.011;
  const hole: Pt[] = ccw([[0.11, 0], [0.115, 0.06], [0.09, 0.078], [0.03, 0.084], [-0.04, 0.079], [-0.1, 0.07], [-0.11, 0.03], [-0.108, 0]]);
  // The patch: irregular, wide at the foot, ragged up the sides and over the top.
  const patch: Pt[] = [];
  const np = 26;
  for (let i = 0; i <= np; i++) {
    const a = (i / np) * Math.PI;
    const k = 0.8 + 0.2 * noise1(i * 0.7, seed);
    patch.push([Math.cos(a) * 0.43 * k, Math.max(0, Math.sin(a) * 0.29 * k * (0.75 + 0.25 * Math.abs(Math.cos(a))))]);
  }
  for (let row = 0; row < 5; row++) {
    for (let col = -3; col <= 3; col++) {
      const x = col * bw + (row % 2 ? bw / 2 : 0);
      const y = row * bh + bh / 2;
      if (row === 0 && Math.abs(x) < 0.15) continue;
      // Only bricks inside the patch (all four corners a little inside its edge).
      const hx = (bw - joint) / 2, hy = (bh - joint) / 2;
      if (![[x - hx, y - hy], [x + hx, y - hy], [x - hx, y + hy], [x + hx, y + hy]].every(([px, py]) => insidePolygon(patch, px as number, Math.max(0.002, py as number)))) continue;
      const tint = [0xff9a72, 0xf08a64, 0xffa880, 0xe07a58, 0xff9068][(row * 5 + col + 20) % 5] as number;
      // Its bed of pale mortar (shows in every joint), blotchy.
      const mf = b.parts.length;
      b.box('concrete', 0xfff4e4, [bw + 0.0005, bh + 0.0005, 0.003], { at: [x, y, 0.0015] });
      b.shade(mf, (px, py) => 0.8 + 0.2 * (0.5 + 0.5 * hashNoise(px * 60, py * 60, 3, seed)));
      const crack = rnd(row * 7 + col + 3, seed) > 0.72;
      const loose = !crack && rnd(row * 11 + col, seed + 5) > 0.86;
      const dz = 0.0015 * rnd(row * 13 + col, seed + 9);
      const bf = b.parts.length;
      if (crack) {
        // Split across: two halves, the right one dropped and pushed out, a dark crack between.
        b.add('concrete', tint, flat(new THREE.BoxGeometry(hx - 0.002, bh - joint, 0.014)), { at: [x - hx / 2 - 0.001, y, 0.008 + dz], rot: [0, 0, 0.01] });
        b.add('concrete', tint, flat(new THREE.BoxGeometry(hx - 0.002, bh - joint, 0.014)), { at: [x + hx / 2 + 0.001, y - 0.002, 0.0105 + dz], rot: [0.03, -0.04, -0.03] });
        b.box('rubber', 0x1a1410, [0.003, bh - joint, 0.008], { at: [x, y - 0.001, 0.006], rot: [0, 0, 0.12] });
      } else if (loose) {
        b.add('concrete', tint, flat(new THREE.BoxGeometry(bw - joint, bh - joint, 0.014)), { at: [x, y, 0.016 + dz], rot: [0.02, 0.06, 0.015] });
      } else b.add('concrete', tint, flat(new THREE.BoxGeometry(bw - joint, bh - joint, 0.014)), { at: [x, y, 0.008 + dz] });
      // Each brick a little darker at the bottom (soot and damp).
      b.shade(bf, (_x, py) => 0.82 + 0.18 * Math.min(1, Math.max(0, (py - (y - hy)) / (2 * hy))));
    }
  }
  // Mortar crumbled out of the joints round the hole.
  for (let k = 0; k < 8; k++) {
    const p = hole[1 + Math.floor(rnd(k + 300, seed) * (hole.length - 2))] as Pt;
    b.add('concrete', 0xd0c8b8, flat(new THREE.IcosahedronGeometry(0.004 + 0.003 * rnd(k + 310, seed), 0)), { at: [p[0] * 1.06, p[1] * 1.06, 0.004], scale: [1.3, 0.8, 0.6] });
  }
  // The cavity: rough walls darkening in, the inner leaf of bricks at the back, rubble on its floor.
  const rings = tunnelRings(0.18, { n: 4, taper: 0.8, bend: 0.03, start: 0 });
  const tun = liner(hole, false, rings);
  const from = b.parts.length;
  b.add('concrete', 0x9a8a7c, tun.walls);
  if (tun.floor) b.add('concrete', 0x8a7a6c, tun.floor);
  b.shade(from, (_x, _y, z) => 1 - 0.9 * smooth(0.01, 0.16, -z));
  const back = rings[rings.length - 1] as LinerRing;
  const bp = b.parts.length;
  b.add('concrete', 0x8a5a48, capPolygon(hole.map(([x, y]) => [x * back.scale + back.dx, y * back.scale] as Pt), -back.depth + 0.001));
  b.box('concrete', 0x2a201a, [0.2, 0.006, 0.003], { at: [back.dx, 0.04, -back.depth + 0.003] });
  b.shade(bp, () => 0.18);
  for (let k = 0; k < 8; k++) crumb(b, 'concrete', [0x8a5040, 0xb4ab9c][k % 2] as number, (rnd(k + 400, seed) - 0.5) * 0.15, -0.02 - 0.12 * rnd(k + 410, seed), 0.003 + 0.004 * rnd(k + 420, seed), seed + 60 + k, FLOOR_LIFT);
  // The fallen bricks: one whole, one broken in two, mortar still stuck to them, chips everywhere.
  b.add('concrete', 0xff9a72, flat(new THREE.BoxGeometry(bw, bh, 0.1)), { at: [0.22, bh / 2, 0.13], rot: [0, 0.5, 0] });
  b.add('concrete', 0xf08a64, flat(new THREE.BoxGeometry(0.1, bh, 0.1)), { at: [-0.17, bh / 2, 0.11], rot: [0, -0.3, 0] });
  b.add('concrete', 0xffa880, flat(new THREE.BoxGeometry(0.09, bh * 0.85, 0.1)), { at: [-0.27, bh * 0.425 + 0.009, 0.2], rot: [0.05, 0.6, 0.12] });
  b.add('concrete', 0xfff0e0, flat(new THREE.BoxGeometry(0.12, 0.006, 0.06)), { at: [0.22, bh + 0.003, 0.13], rot: [0, 0.5, 0] });
  dustPatch(b, 0, 0.09, 0.25, 0.08, seed + 7, 0x9a8a7a);
  threshold(b, 0.2, seed, { crumbs: [['concrete', 0xb06a50], ['concrete', 0xd0c8b8]], count: 22, inside: 0.04 });
  return { cut: sinkSill(grow(hole, 0.0015, false)), hole };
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
  dustPatch(b, 0, (s.back + s.front) / 2 - 0.01, s.w * 0.5, (s.front - s.back) * 0.5, seed, 0x6e6a62);
  dustPatch(b, -s.w * 0.22, s.back + 0.06, s.w * 0.25, 0.05, seed + 1, 0x8a857c);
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
