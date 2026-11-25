import * as THREE from 'three';
import { flat, hashNoise, smoothBlob, type PartBuilder, type V3 } from '../parts';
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
  /**
   * A tunnel that turns (P2-048 attempt 3): the ring's plane turned about the vertical (yaw, the ring's x axis becomes
   * (cos yaw, 0, sin yaw)) or about the side axis (pitch, its y axis becomes (0, cos pitch, sin pitch)). One of the two.
   */
  yaw?: number;
  pitch?: number;
  /** Distance along the tunnel's centre line from the mouth (`bentRings` sets it; otherwise the depth). */
  s?: number;
}

/** Shade of one liner vertex: its ring, the ring's index and the outline point's offset from the pivot (scaled). */
export type LinerShade = (ring: LinerRing, k: number, ox: number, oy: number) => number;

/** Where an outline point lands on a ring: offset from the pivot, scaled, turned with the ring, moved to its centre. */
export function ringPoint(r: LinerRing, p: Pt, pivot: Pt): V3 {
  const ox = (p[0] - pivot[0]) * r.scale;
  const oy = (p[1] - pivot[1]) * r.scale;
  const yaw = r.yaw ?? 0;
  const pitch = r.pitch ?? 0;
  return [pivot[0] + r.dx + ox * Math.cos(yaw), pivot[1] + r.dy + oy * Math.cos(pitch), -r.depth + ox * Math.sin(yaw) + oy * Math.sin(pitch)];
}

/** Unit direction a ring's tunnel runs (into the wall) at that ring. */
export function ringHeading(r: LinerRing): THREE.Vector3 {
  const yaw = r.yaw ?? 0;
  const pitch = r.pitch ?? 0;
  if (yaw) return new THREE.Vector3(Math.sin(yaw), 0, -Math.cos(yaw));
  return new THREE.Vector3(0, Math.sin(pitch), -Math.cos(pitch));
}

/**
 * Rings of a tunnel that runs straight in, then turns through `angle` on an arc of centre line radius `radius` (to the
 * side: +1 toward +x, -1 toward -x; or up), then runs on straight for `tail`. The far end is round the bend, so nobody
 * looking in from the room sees it head on (P2-048 attempt 3: a dark end cap seen head on read as a black ball).
 * `radius` must be bigger than the tunnel's half width or the inside of the bend folds over.
 */
export function bentRings(o: { straight: number; radius: number; angle: number; turn: 1 | -1 | 'up'; tail?: number; taper?: number; nStraight?: number; nArc?: number; start?: number }): LinerRing[] {
  const start = o.start ?? 0;
  const nS = Math.max(1, o.nStraight ?? 2);
  const nA = Math.max(2, o.nArc ?? 8);
  const tail = o.tail ?? 0;
  const pts: Array<{ c: V3; a: number }> = [];
  for (let k = 0; k <= nS; k++) pts.push({ c: [0, 0, -(start + ((o.straight - start) * k) / nS)], a: 0 });
  for (let k = 1; k <= nA; k++) {
    const a = (o.angle * k) / nA;
    const side = o.radius * (1 - Math.cos(a));
    const fwd = o.straight + o.radius * Math.sin(a);
    pts.push({ c: o.turn === 'up' ? [0, side, -fwd] : [o.turn * side, 0, -fwd], a });
  }
  if (tail > 0) {
    const last = pts[pts.length - 1] as { c: V3; a: number };
    const h = o.turn === 'up' ? [0, Math.sin(o.angle), -Math.cos(o.angle)] : [o.turn * Math.sin(o.angle), 0, -Math.cos(o.angle)];
    pts.push({ c: [last.c[0] + (h[0] as number) * tail, last.c[1] + (h[1] as number) * tail, last.c[2] + (h[2] as number) * tail], a: o.angle });
  }
  let s = start;
  const total = pts.length - 1;
  return pts.map(({ c, a }, k) => {
    if (k > 0) {
      const p = (pts[k - 1] as { c: V3 }).c;
      s += Math.hypot(c[0] - p[0], c[1] - p[1], c[2] - p[2]);
    }
    const scale = 1 - (1 - (o.taper ?? 1)) * (k / total);
    const turn = o.turn === 'up' ? { pitch: a } : { yaw: o.turn * a };
    return { depth: -c[2], dx: c[0], dy: c[1], scale, s, ...turn };
  });
}

/** Distance along the centre line of a ring (its depth for a straight tunnel). */
export const ringS = (r: LinerRing): number => r.s ?? r.depth;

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
export function liner(outline: readonly Pt[], closed: boolean, rings: readonly LinerRing[], pivot: Pt = [0, 0], floorLift = FLOOR_LIFT, morph?: readonly Pt[], shadeFn?: LinerShade): { walls: THREE.BufferGeometry; floor: THREE.BufferGeometry | null } {
  const loop = ccw(outline);
  const n = loop.length;
  // `morph` (same point count): the outline the tunnel turns into by its last ring (a chewed mouth smoothing out deeper in).
  const target = morph && morph.length === n ? ccw(morph) : null;
  const shapeAt = (k: number): Pt[] => {
    if (!target) return loop;
    const f = rings.length > 1 ? k / (rings.length - 1) : 0;
    return loop.map((p, i) => [p[0] + ((target[i] as Pt)[0] - p[0]) * f, p[1] + ((target[i] as Pt)[1] - p[1]) * f] as Pt);
  };
  const ringPt = (r: LinerRing, p: Pt): V3 => ringPoint(r, p, pivot);
  const pos: number[] = [];
  const shade: number[] = [];
  rings.forEach((r, k) => {
    for (const p of shapeAt(k)) {
      pos.push(...ringPt(r, p));
      if (shadeFn) shade.push(shadeFn(r, k, (p[0] - pivot[0]) * r.scale, (p[1] - pivot[1]) * r.scale));
    }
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
  if (shadeFn) walls.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 1));
  walls.setIndex(idx);
  walls.computeVertexNormals();
  let floor: THREE.BufferGeometry | null = null;
  if (!closed) {
    const fp: number[] = [];
    // Lifted a little so a tunnel floor never shares a plane with the room floor it starts on (z-fighting).
    const up = (v: V3): V3 => [v[0], v[1] + floorLift, v[2]];
    const fs: number[] = [];
    rings.forEach((r, k) => {
      const sh = shapeAt(k);
      const a = sh[0] as Pt, c = sh[n - 1] as Pt;
      fp.push(...up(ringPt(r, a)), ...up(ringPt(r, c)));
      if (shadeFn) fs.push(shadeFn(r, k, (a[0] - pivot[0]) * r.scale, (a[1] - pivot[1]) * r.scale), shadeFn(r, k, (c[0] - pivot[0]) * r.scale, (c[1] - pivot[1]) * r.scale));
    });
    const fi: number[] = [];
    for (let k = 0; k + 1 < rings.length; k++) fi.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
    floor = new THREE.BufferGeometry();
    floor.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
    if (shadeFn) floor.setAttribute('shade', new THREE.Float32BufferAttribute(fs, 1));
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
 * The far end of a tunnel closed on its last ring (turned with it), facing back down the tunnel. It takes the liner's
 * own surface and a shade (near black at the end of a long tunnel) so the walls fade into it: no hard edged unlit disc.
 */
export function ringCap(outline: readonly Pt[], ring: LinerRing, pivot: Pt, shade: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(ccw(outline).map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ShapeGeometry(shape, 1);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const v = ringPoint(ring, [pos.getX(i), pos.getY(i)], pivot);
    pos.setXYZ(i, v[0], v[1], v[2]);
  }
  g.setAttribute('shade', new THREE.Float32BufferAttribute(new Array<number>(pos.count).fill(shade), 1));
  return orient(g, ringHeading(ring).negate());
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
    b.add('cloth', k === 1 ? 0x9a958c : 0x86817a, smoothBlob(g), { at: [x + dx, y0 + r * 0.32, z + dz], scale: [1.2, 0.55, 1] });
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
  /**
   * Which way a blind tunnel turns once it is in the wall (P2-086): +1 toward +x, -1 toward -x (default: the sign of
   * `bend`). The far light falls on the outer wall of the turn, so pick the side the usual camera sees into.
   */
  turn?: 1 | -1;
  innerMat: PropMatId;
  innerColor: number;
  /** Raw fresh material at a chewed edge (pale wood, white plaster) and the groove colour. */
  freshColor?: number;
  /** false: no fresh rim (bare brick): broken chips round the edge instead. */
  rim?: boolean;
  /** Tint of the gnaw grooves (the scratch decal: pale fresh material with dark edges). */
  grooveColor?: number;
  /** How much darker the middle of a through passage is than its mouths (0.5 default). */
  throughShade?: number;
  /** Faint bounce light inside a through passage (additive, 0 none). */
  bounce?: number;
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

  // The tunnel: a board hole is a short straight passage. A blind hole runs in, then turns (P2-086, the roundTunnel and
  // culvert treatment): its far end is round the bend, closed by the liner itself as dark as the walls there, and far
  // light is only a haze on the outer wall of the turn. A flat unlit plate at the end read as a painted panel close up.
  const depth = s.depth;
  const turnDir: 1 | -1 = s.turn ?? ((s.bend ?? 0.035) >= 0 ? 1 : -1);
  const start = -faceZ;
  const rings = s.through
    ? tunnelRings(depth, { n: 3, taper: 1, start })
    : bentRings({ start, straight: start + depth * 0.38, radius: Math.max(w * 0.75, depth * 0.45), angle: 1.2, turn: turnDir, tail: depth * 0.12, taper: 0.8, nStraight: 3, nArc: 8 });
  const back = rings[rings.length - 1] as LinerRing;
  const sEnd = ringS(back);
  // A blind hole's chewed mouth smooths into a plain burrow deeper in (the far end never shows the bites as a silhouette).
  const smoothHole = s.through ? undefined : ccw(archOutline({ ...s.hole, chew: s.hole.chew ? s.hole.chew * 0.4 : 0, bites: 0 }));
  // Ambient occlusion of a blind tunnel along its centre line (not z: the turn runs sideways); the floor edge darker.
  const ao = s.ao ?? 0.84;
  const depthShade = (q: LinerRing): number => 1 - ao * smooth(sEnd * 0.15, sEnd * 0.92, ringS(q));
  const blindShade: LinerShade = (q, _k, _ox, oy) => depthShade(q) * (0.84 + 0.16 * Math.min(1, Math.max(0, oy) / (s.hole.h * 0.5)));
  const tun = liner(hole, false, rings, [0, 0], FLOOR_LIFT, smoothHole, s.through ? undefined : blindShade);
  const from = b.parts.length;
  b.add(s.innerMat, s.innerColor, tun.walls);
  // A hole through a partition or board is open at floor level: its floor is the room floor (no second floor to fight it).
  if (tun.floor && !s.through) b.add(s.innerMat, s.innerColor, tun.floor);
  else tun.floor?.dispose();
  if (s.through) {
    // Darkest in the middle of the passage, lighter toward both mouths.
    b.shade(from, (_x, y, z) => {
      const m = 1 - Math.abs((2 * -z) / depth - 1);
      return (1 - (s.throughShade ?? 0.5) * m) * (0.85 + 0.15 * Math.min(1, y / (s.hole.h * 0.6)));
    });
    // Bounce light off the lit floor at both mouths (P2-048 attempt 3: the side walls of a deep passage get no direct
    // light and read flat black): a faint additive warm grey, strongest low on the walls near the mouths.
    if (s.bounce) {
      const hz = liner(hole, false, rings.map((q) => ({ ...q, scale: q.scale * 0.985 })), [0, 0], FLOOR_LIFT, undefined, (q, _k, _ox, oy) => {
        const m = 1 - Math.abs((2 * q.depth) / depth - 1);
        return (s.bounce ?? 0) * (1 - 0.6 * m) * (1 - 0.7 * Math.min(1, oy / s.hole.h));
      });
      b.add('haze', 0x847a6c, hz.walls);
      hz.floor?.dispose();
    }
    // Shavings and dust along the passage floor.
    dustPatch(b, 0, -depth / 2, w * 0.42, depth * 0.45, seed + 5, s.dust ?? 0x9a9080);
    for (let k = 0; k < Math.round(depth * 70); k++) {
      const [mat, color] = (s.crumbs ?? [['paint', 0xd8c49a]])[k % (s.crumbs?.length ?? 1)] as [PropMatId, number];
      const zz = -0.006 - (depth - 0.012) * rnd(k + 700, seed);
      const x = (rnd(k + 720, seed) - 0.5) * w * 0.85;
      crumb(b, mat, color, x, zz, 0.0018 + 0.003 * Math.pow(rnd(k + 740, seed), 2), seed * 17 + k);
    }
  } else {
    // The far end, round the bend: the liner itself (the smoothed burrow outline on the last ring), as dark as the walls.
    b.add(s.innerMat, s.innerColor, ringCap(smoothHole ?? hole, back, [0, 0], depthShade(back) * 0.8));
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
    if (s.glow != null) {
      // Light leaking in round the far bend: an additive haze on the outer wall of the turn (the wall seen down the
      // straight part) and a pool of it on the floor there, rising toward the bend. Nothing on the end itself.
      const outer = -turnDir;
      const peak = s.spill ?? 0.35;
      const wrap = s.spillWrap ?? 0.2;
      const sA = start + depth * 0.12;
      const spillShade: LinerShade = (q, _k, ox, oy) => {
        const side = Math.min(1, Math.max(0, (ox * outer) / (w * 0.5 * q.scale)));
        // Brightest low on the wall (the light comes along the floor round the bend), fading toward the crown.
        const low = 1 - 0.5 * Math.min(1, Math.max(0, oy) / (s.hole.h * q.scale));
        return peak * smooth(sA, sEnd * 0.9, ringS(q)) * (wrap + (1 - wrap) * side * side) * low;
      };
      const hz = liner(hole, false, rings.map((q) => ({ ...q, scale: q.scale * 0.985 })), [0, 0], FLOOR_LIFT * 2, smoothHole, spillShade);
      const hf = b.parts.length;
      b.add('haze', s.glow, hz.walls);
      // The walls' haze eases off at the floor and the floor's pool is weaker, so the corner between them never draws a
      // bright seam (both full there did) nor a dark band.
      b.shade(hf, (_x, y) => 0.45 + 0.55 * smooth(0.002, 0.02, y));
      if (hz.floor) {
        const ff = b.parts.length;
        b.add('haze', s.glow, hz.floor);
        b.shade(ff, () => 0.6);
      }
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

/**
 * A flat strip along a tunnel's rings (a silt bed, a water surface): at height y(r), centred `off(r)` across the ring
 * from its centre, turning with the ring. `shade` bakes AO along it.
 */
function bedStrip(rings: readonly LinerRing[], halfW: (r: LinerRing) => number, y: (r: LinerRing) => number, off: (r: LinerRing) => number, mouthZ?: number, shade?: (r: LinerRing) => number): THREE.BufferGeometry {
  const pos: number[] = [];
  const sh: number[] = [];
  const list = mouthZ != null ? [{ ...(rings[0] as LinerRing), depth: -mouthZ, s: -mouthZ }, ...rings] : [...rings];
  for (const r of list) {
    const yaw = r.yaw ?? 0;
    const c = off(r);
    const hw = halfW(r);
    const cx = Math.cos(yaw), cz = Math.sin(yaw);
    pos.push(r.dx + (c - hw) * cx, y(r), -r.depth + (c - hw) * cz, r.dx + (c + hw) * cx, y(r), -r.depth + (c + hw) * cz);
    if (shade) sh.push(shade(r), shade(r));
  }
  const idx: number[] = [];
  for (let k = 0; k + 1 < list.length; k++) idx.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (shade) g.setAttribute('shade', new THREE.Float32BufferAttribute(sh, 1));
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
  /**
   * How the tunnel turns once it is in the wall (P2-048 attempt 3): straight for `straight`, then round an arc of
   * centre line `radius` through `angle` to the side (`dir` +1 toward +x, -1 toward -x) or up, then `tail` more. The
   * far end is never seen head on. Default: a right turn of 72 degrees after 40 % of `depth`.
   */
  turn?: { dir: 1 | -1 | 'up'; straight: number; radius: number; angle: number; tail?: number };
  /** Grit inside the lip and a spill of it on the floor below. */
  grit?: boolean;
  /** Light from somewhere lit round the bend (haze colour): it falls on the outer wall of the turn. */
  backGlow?: number;
  /** Strength of that light on the wall (0.35 default). */
  spill?: number;
  /**
   * A round steel hatch in a brick wall: a corroded frame ring, the door swung open on its left hinge, the mortar round
   * the frame crumbled and chewed back (the wall cut follows that ragged edge), rust flakes and grit under the lip.
   */
  hatch?: boolean;
  /** A silt bed along the bottom of the tunnel. */
  silt?: boolean;
}

/**
 * A round tunnel into the wall: rusty liner fading to near black along its length, a damp line along the bottom, and it
 * turns, so the far end is round the bend and light from beyond falls on the outer wall of the turn as a soft haze.
 */
export function roundTunnel(b: PartBuilder, r: number, cy: number, depth: number, opts: RoundTunnelOpts): OpeningShape {
  const seed = opts.seed;
  const ring = circleOutline(r, cy, 28);
  const turn = opts.turn ?? { dir: 1, straight: depth * 0.4, radius: Math.max(r * 1.6, depth * 0.45), angle: 1.25, tail: 0.04 };
  const rings = bentRings({ straight: turn.straight, radius: turn.radius, angle: turn.angle, turn: turn.dir, tail: turn.tail ?? 0, taper: opts.taper ?? 0.8, nStraight: 2, nArc: 9 });
  const back = rings[rings.length - 1] as LinerRing;
  const sEnd = ringS(back);
  const pivot: Pt = [0, cy];
  // Fades to near black along the centre line (not with z: the turn runs sideways), darker toward the floor, and damp
  // along the bottom (a soft darker band instead of a separate black strip).
  const depthShade = (q: LinerRing): number => 1 - 0.94 * smooth(sEnd * 0.1, sEnd * 0.92, ringS(q));
  const wallShade: LinerShade = (q, _k, ox, oy) => {
    const rr = r * q.scale;
    const low = Math.min(1, Math.max(0, (oy + rr) / rr));
    const damp = 1 - 0.35 * Math.max(0, 1 - Math.abs(ox) / (rr * 0.28)) * (oy < 0 ? 1 : 0);
    return depthShade(q) * (0.72 + 0.28 * low) * damp;
  };
  const tun = liner(ring, true, rings, pivot, FLOOR_LIFT, undefined, wallShade);
  const mat = opts.mat ?? 'concrete';
  const col = opts.color ?? 0xb4aa9c;
  b.add(mat, col, tun.walls);
  tun.floor?.dispose();
  // The far end, round the bend: the liner itself, as dark as the walls there.
  b.add(mat, col, ringCap(ring, back, pivot, depthShade(back) * 0.8));
  if (opts.backGlow != null) {
    // The light beyond the far end falls on the outer wall of the turn (the wall you look at down the straight part):
    // a soft additive haze rising toward the bend on that side only, nothing round the end itself.
    const outer: Pt = turn.dir === 'up' ? [0, -1] : [-turn.dir, 0];
    const peak = opts.spill ?? 0.35;
    const sA = turn.straight * 0.55;
    const spillShade: LinerShade = (q, _k, ox, oy) => {
      const l = Math.hypot(ox, oy) || 1;
      const side = Math.max(0, (ox * outer[0] + oy * outer[1]) / l);
      return peak * smooth(sA, sEnd * 0.85, ringS(q)) * (0.12 + 0.88 * side * side);
    };
    const hz = liner(ring, true, rings.map((q) => ({ ...q, scale: q.scale * 0.985 })), pivot, FLOOR_LIFT, undefined, spillShade);
    b.add('haze', opts.backGlow, hz.walls);
    hz.floor?.dispose();
  }
  if (opts.silt) {
    // Silt along the bottom: a flat bed a fifth of the way up, its edges tucked into the curved wall, following the turn.
    const bed = bedStrip(rings, (q) => r * q.scale * 0.56, (q) => cy + q.dy - r * q.scale * 0.83, () => 0, 0.002, (q) => 0.95 * depthShade(q));
    b.add('concrete', 0x8a7e6c, bed);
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
    // The door, swung open about its right hinge (P2-048 attempt 3: it read as a black faceted disc, then as a clean
    // painted plate): a smooth corroded steel plate (the rust texture, bright enough to read), islands of the old grey
    // green paint still on it, a worn steel edge band, a pressed rim, rivets and a pull ring on the outer face; a rubber
    // gasket, a painted brace bar and a rusty latch boss on the inner face (the one the room sees).
    // Hinged on the right so it never stands between a rat on the left and the opening; swung well open (132 degrees) so
    // its inner face turns toward the room and its lights.
    b.group({ at: [fr - 0.003, cy, 0.014], rot: [0, 2.3, 0] }, () => {
      const R = r - 0.005;
      const cx = -(r - 0.002);
      const t = 0.008;
      b.cyl('rust', 0xfff0e4, R, R, t, { at: [cx, 0, 0], rot: [Math.PI / 2, 0, 0] }, 48);
      b.add('rust', 0xd8c4b4, new THREE.CylinderGeometry(R + 0.0006, R + 0.0006, t + 0.0006, 48, 1, true), { at: [cx, 0, 0], rot: [Math.PI / 2, 0, 0] });
      // Paint islands: ragged blobs of the old paint, flush on both faces (a hair proud), flaking at their edges.
      for (const [px, py, pr, f, k] of [[0.02, 0.03, 0.05, -1, 1], [-0.04, -0.035, 0.038, -1, 2], [0.045, -0.05, 0.026, -1, 3], [-0.02, 0.05, 0.03, 1, 4], [0.03, -0.03, 0.045, 1, 5]] as const) {
        const blob = raggedCircle(pr, 0, 18, pr * 0.35, seed + k * 13).map(([x, y]) => [x + cx + px, y + py] as Pt);
        b.add('enamel', 0x46504a, capPolygon(blob, f * (t / 2 + 0.0004), f));
      }
      // Outer face (+z).
      b.add('enamel', 0x7c8680, new THREE.TorusGeometry(R - 0.018, 0.0032, 4, 40), { at: [cx, 0, t / 2], scale: [1, 1, 0.6] });
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + 0.2;
        b.sphere('rust', 0xd0b8a4, 0.0038, { at: [cx + Math.cos(a) * (R - 0.009), Math.sin(a) * (R - 0.009), t / 2], scale: [1, 1, 0.55] }, 8);
      }
      b.torus('rust', 0xb08a72, 0.016, 0.0028, { at: [-r * 1.7, 0, t / 2 + 0.004] }, 6, 16);
      // Inner face (-z): gasket, a brace bar across with rivets at its ends, the latch boss and its dog.
      b.add('rubber', 0x3a3632, new THREE.TorusGeometry(R - 0.008, 0.0034, 4, 40), { at: [cx, 0, -t / 2], scale: [1, 1, 0.5] });
      b.box('enamel', 0x3e4842, [R * 1.6, 0.016, 0.006], { at: [cx, 0, -t / 2 - 0.003] });
      for (const sx of [-1, 1]) b.sphere('rust', 0xd0b8a4, 0.0034, { at: [cx + sx * R * 0.74, 0, -t / 2 - 0.006], scale: [1, 1, 0.5] }, 8);
      b.cyl('rust', 0xc8aa94, 0.017, 0.019, 0.012, { at: [cx, 0, -t / 2 - 0.006], rot: [Math.PI / 2, 0, 0] }, 20);
      b.box('rust', 0xb89a84, [0.045, 0.011, 0.005], { at: [cx - 0.028, 0.004, -t / 2 - 0.013], rot: [0, 0, 0.3] });
      // Rust run streaking down from the brace (soft edged film).
      b.add('dust', 0x5a3018, new THREE.PlaneGeometry(R * 0.9, R * 0.8), { at: [cx + 0.01, -R * 0.45, -(t / 2 + 0.0008)], rot: [0, Math.PI, 0] });
    });
    // P7-326: the hinges were 1 cm grey knuckles that did not read at play distance. Now each is a pale steel knuckle
    // (1.3 cm, 4.4 cm tall) with domed pin caps, a leaf strap bolted across the frame ring, and an arm out to the door.
    const hx = fr - 0.003;
    for (const dy of [0.1, -0.1]) {
      b.cyl('steel', 0xd6dae0, 0.013, 0.013, 0.044, { at: [hx, cy + dy, 0.016] }, 12);
      for (const e of [-1, 1]) b.cyl('steel', 0xe2e6ea, e > 0 ? 0.007 : 0.0105, e > 0 ? 0.0105 : 0.007, 0.004, { at: [hx, cy + dy + e * 0.024, 0.016] }, 10);
      b.box('steel', 0xc4c8ce, [0.06, 0.026, 0.005], { at: [hx - 0.034, cy + dy, 0.0165] });
      for (const bx of [hx - 0.022, hx - 0.05]) b.cyl('rust', 0xd8c0aa, 0.0038, 0.0038, 0.003, { at: [bx, cy + dy, 0.0195], rot: [Math.PI / 2, 0, 0] }, 6);
    }
    b.group({ at: [hx, cy, 0.014], rot: [0, 2.3, 0] }, () => {
      for (const dy of [0.1, -0.1]) {
        // The arm runs from the knuckle onto the door plate (the plate is round: at the knuckle's height it has no edge).
        const ex = -0.075;
        const ey = dy * 0.72;
        const len = Math.hypot(ex, ey - dy);
        b.box('steel', 0xc4c8ce, [len, 0.022, 0.012], { at: [ex / 2, (dy + ey) / 2, 0], rot: [0, 0, Math.atan2(ey - dy, ex) - Math.PI] });
      }
    });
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
  // Tunnel liner in brick, fading to near black along the centre line, slime at the water line. It turns left after
  // 0.3 m (P2-048 attempt 3): the far end is round the bend, never a flat black arch seen head on.
  const rings = bentRings({ straight: s.depth * 0.4, radius: s.w * 1.25, angle: 1.15, turn: -1, tail: 0.06, taper: 0.82, nStraight: 3, nArc: 9 });
  const back = rings[rings.length - 1] as LinerRing;
  const sEnd = ringS(back);
  const depthShade = (q: LinerRing): number => 1 - 0.93 * smooth(sEnd * 0.08, sEnd * 0.9, ringS(q));
  const tun = liner(hole, false, rings, [0, 0], FLOOR_LIFT, undefined, (q, _k, _ox, oy) => depthShade(q) * (oy < s.water + 0.03 ? 0.6 : 1));
  b.add('brick', 0xc8a490, tun.walls);
  if (tun.floor) b.add('concrete', 0x5e6a60, tun.floor);
  b.add('brick', 0xc8a490, ringCap(hole, back, [0, 0], depthShade(back) * 0.8));
  if (s.backGlow != null) {
    // Light from the drain beyond falls on the outer (right) wall of the turn, rising toward the bend.
    const hz = liner(hole, false, rings.map((q) => ({ ...q, scale: q.scale * 0.985 })), [0, 0], FLOOR_LIFT, undefined, (q, _k, ox, oy) => {
      const side = Math.max(0, ox / (s.w * 0.5 * q.scale));
      return 0.32 * smooth(s.depth * 0.15, sEnd * 0.8, ringS(q)) * (0.1 + 0.9 * side * side) * Math.min(1, Math.max(0, (oy - s.water) / 0.05));
    });
    b.add('haze', s.backGlow, hz.walls);
    hz.floor?.dispose();
  }
  // A stone sill across the mouth: it holds the water back (its top 6 mm over the water), so the water's edge never shows.
  const kerbTop = s.water + 0.006;
  b.add('concrete', 0x9a948a, flat(new THREE.BoxGeometry(s.w + 0.03, kerbTop, 0.03)), { at: [0, kerbTop / 2, 0.003] });
  // Water running in, a dark glossy sheet that follows the tunnel round the turn (it never pokes through the walls).
  let xl = Infinity, xr = -Infinity;
  for (const [x, y] of hole) if (y < s.water + 0.02) { xl = Math.min(xl, x); xr = Math.max(xr, x); }
  const water = bedStrip(rings, (q) => ((xr - xl) / 2) * q.scale - 0.002, () => s.water, (q) => ((xl + xr) / 2) * q.scale, 0.012, (q) => 1 - 0.8 * smooth(0, sEnd * 0.8, ringS(q)));
  b.add('plastic', 0x16201e, water);
  // Scum gathered behind the sill, soft edged.
  dustPatch(b, 0.02, -0.03, s.w * 0.35, 0.025, seed + 4, 0x6a7268, s.water + 0.0005);
  // The far light's reflection: a narrow additive streak along the water toward the bend, gone at the mouth.
  if (s.backGlow != null) {
    const streak = bedStrip(rings, (q) => 0.025 * q.scale, () => s.water + 0.0012, (q) => 0.03 * q.scale, undefined, (q) => 0.45 * Math.pow(smooth(0.05, sEnd * 0.75, ringS(q)), 1.5));
    b.add('haze', s.backGlow, streak);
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
  // The pipe runs straight through, so the hole cannot turn: it fades with depth and its far end is the liner itself,
  // as dark as the walls there (P2-086: no hard black cap).
  const pipeRings = tunnelRings(0.14, { n: 4, taper: 0.9, start: 0.008 });
  const pipeShade = (q: LinerRing): number => 1 - 0.9 * smooth(0.01, 0.1, q.depth);
  const tun = liner(hole, true, pipeRings, [0, s.cy], FLOOR_LIFT, undefined, (q) => pipeShade(q));
  b.add('concrete', 0x8a7a6a, tun.walls);
  b.add('concrete', 0x8a7a6a, ringCap(hole, pipeRings[pipeRings.length - 1] as LinerRing, [0, s.cy], pipeShade(pipeRings[pipeRings.length - 1] as LinerRing) * 0.8));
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
    b.add('cloth', k % 2 ? 0x4a4236 : 0x5a5040, smoothBlob(g), { at: [Math.cos(a) * rr, s.cy + Math.sin(a) * rr, -0.004 + 0.006 * rnd(k + 230, seed)], scale: [1.3, 1, 0.9] });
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
  const GALV = 0xc4c8c6;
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
  // The duct: a galvanised liner with a seam ring, dust on its floor. It runs in, then turns up (an elbow, P2-086): the
  // far end is round the bend, closed by the duct's own sheet as dark as the walls there, never a black plate.
  const pivot: Pt = [0, s.y0 + s.h / 2];
  const rings = bentRings({ straight: s.depth * 0.6, radius: s.h * 0.75, angle: Math.PI / 2, turn: 'up', tail: 0.05, taper: 1, nStraight: 3, nArc: 8 });
  const back = rings[rings.length - 1] as LinerRing;
  const sEnd = ringS(back);
  const ductShade = (q: LinerRing): number => 1 - 0.88 * smooth(0, sEnd * 0.8, ringS(q));
  const tun = liner(hole, true, rings, pivot, FLOOR_LIFT, undefined, (q, _k, _ox, oy) => ductShade(q) * (oy < -s.h / 2 + 0.002 ? 0.8 : 1));
  b.add('enamel', 0xc4beb2, tun.walls);
  b.add('enamel', 0xc4beb2, ringCap(hole, back, pivot, ductShade(back) * 0.8));
  const seam = -s.depth * 0.42;
  const sf = b.parts.length;
  for (const [w, h, x, y] of [[s.w, 0.004, 0, s.y0 + 0.002], [s.w, 0.004, 0, s.y0 + s.h - 0.002], [0.004, s.h, -s.w / 2 + 0.002, s.y0 + s.h / 2], [0.004, s.h, s.w / 2 - 0.002, s.y0 + s.h / 2]] as const) {
    b.box('enamel', 0x8a867c, [w, h, 0.008], { at: [x, y, seam] });
  }
  b.shade(sf, () => 0.45);
  dustPatch(b, 0, -s.depth * 0.35, s.w * 0.42, s.depth * 0.3, seed, 0x8a857c, s.y0);
  dustBunny(b, s.w * 0.2, -s.depth * 0.5, 0.01, seed, s.y0);
  // Droppings: something has been through here.
  for (let k = 0; k < 4; k++) b.add('rubber', 0x1a140e, new THREE.CapsuleGeometry(0.0012, 0.004, 2, 5), { at: [-s.w * 0.25 + 0.012 * k + 0.01 * rnd(k, seed), s.y0 + 0.0013, -0.03 - 0.03 * rnd(k + 5, seed)], rot: [0, rnd(k + 9, seed) * 3, Math.PI / 2] });
  return { cut: rectOutline(s.w + 0.002, s.h + 0.002, s.y0 - 0.001), hole };
}

/**
 * One loose brick (P2-086: plain boxes read as sharp blocks): every edge chamfered 2 to 3 mm, the corners of its long
 * face knocked off unevenly, a couple of conchoidal chips (flat facets cut into a corner), faces a little uneven. Centred
 * on the origin, `l` along x, `h` up, `w` along z. `broken` leaves one end ragged (a half brick snapped off).
 */
export function chippedBrick(l: number, h: number, w: number, seed: number, broken = false): THREE.BufferGeometry {
  const c = 0.0025;
  // The long face's outline (x by y), each corner chamfered by its own small amount (worn arrises, never a machined bevel).
  const corner = (k: number): number => c * (0.6 + 0.9 * rnd(k, seed));
  const hx = l / 2, hy = h / 2;
  const cs = [corner(0), corner(1), corner(2), corner(3)] as const;
  const corners: Pt[] = [
    [-hx + cs[0], -hy], [hx - cs[1], -hy], [hx, -hy + cs[1]], [hx, hy - cs[2]], [hx - cs[2], hy], [-hx + cs[3], hy], [-hx, hy - cs[3]], [-hx, -hy + cs[0]],
  ];
  // Long edges split every 2 cm (and the faces swept from them every 1.7 cm) so chips and the rough snapped end have
  // vertices to move.
  const pts: Pt[] = [];
  corners.forEach((a, i) => {
    const b2 = corners[(i + 1) % corners.length] as Pt;
    const n = Math.max(1, Math.round(Math.hypot(b2[0] - a[0], b2[1] - a[1]) / 0.02));
    for (let k = 0; k < n; k++) pts.push([a[0] + ((b2[0] - a[0]) * k) / n, a[1] + ((b2[1] - a[1]) * k) / n]);
  });
  const shape = new THREE.Shape(ccw(pts).map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: w - 2 * c, steps: Math.max(3, Math.round(w / 0.017)), bevelEnabled: true, bevelThickness: c, bevelSize: c * 0.8, bevelSegments: 1, curveSegments: 1 });
  g.translate(0, 0, -(w - 2 * c) / 2);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  // Chips: flat facets cut into corners (whatever lies beyond the plane is pressed onto it): two or three small conchoidal
  // chips, and for a half brick the snapped end as one slanted break across the +x end.
  const cuts: Array<{ p: THREE.Vector3; n: THREE.Vector3 }> = [];
  const nChips = 3 + (rnd(50, seed) > 0.5 ? 1 : 0);
  for (let k = 0; k < nChips; k++) {
    // Mostly the top corners (the ones that hit the floor first and the ones the camera sees).
    const sx = broken && k < 2 ? -1 : rnd(k + 40, seed) > 0.5 ? 1 : -1, sy = k < 2 ? 1 : rnd(k + 41, seed) > 0.5 ? 1 : -1, sz = k === 0 ? 1 : rnd(k + 42, seed) > 0.5 ? 1 : -1;
    const n = new THREE.Vector3(sx * (0.5 + 0.7 * rnd(k + 43, seed)), sy * (0.8 + 0.6 * rnd(k + 44, seed)), sz * (0.5 + 0.7 * rnd(k + 45, seed))).normalize();
    const cornerPt = new THREE.Vector3(sx * hx, sy * hy, sz * (w / 2));
    cuts.push({ p: cornerPt.addScaledVector(n, -(0.009 + 0.01 * rnd(k + 46, seed))), n });
  }
  if (broken) {
    const n = new THREE.Vector3(1, 0.25 * (rnd(60, seed) - 0.5), 0.5 * (rnd(61, seed) - 0.5)).normalize();
    cuts.push({ p: new THREE.Vector3(hx - 0.006, 0, 0), n });
  }
  const v = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    for (const ch of cuts) {
      const d = tmp.copy(v).sub(ch.p).dot(ch.n);
      if (d > 0) v.addScaledVector(ch.n, -d);
    }
    // Uneven faces: a fraction of a millimetre (more on a snapped end), keyed on position so shared corners stay closed.
    const rough = broken && v.x > hx - 0.014 ? 0.0028 : 0.0006;
    const e = rough * hashNoise(v.x * 90, v.y * 90, v.z * 90, seed);
    if (broken && v.x > hx - 0.014) v.x += e;
    else v.multiplyScalar(1 + e / Math.max(0.02, v.length()));
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  return flat(g);
}

/** A rectangle's outline, its edges cut into short steps (so a broken end can follow a ragged hole). */
function steppedRect(x0: number, y0: number, x1: number, y1: number, nx: number, ny: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < nx; i++) out.push([x0 + ((x1 - x0) * i) / nx, y0]);
  for (let i = 0; i < ny; i++) out.push([x1, y0 + ((y1 - y0) * i) / ny]);
  for (let i = 0; i < nx; i++) out.push([x1 - ((x1 - x0) * i) / nx, y1]);
  for (let i = 0; i < ny; i++) out.push([x0, y1 - ((y1 - y0) * i) / ny]);
  return out;
}

/**
 * Cracked bricks round a hole at the foot of a wall where two bricks fell out: a patch where the render fell away shows
 * real bricks bedded in dark mortar, flush with the wall (P2-048 attempt 3: no proud slab, no pale border). The bricks
 * round the hole are broken off along its ragged edge (no clean rectangle), one is split, one pushed out a little; a
 * cavity behind; the fallen bricks on the floor with chips of mortar still on them.
 */
export function crackedBricks(b: PartBuilder, s: { seed: number }): OpeningShape {
  const seed = s.seed;
  const bw = 0.21, bh = 0.065, joint = 0.011;
  // The hole: a low, lopsided, chewed arch (open polyline bottom right, over the top, bottom left).
  const hole = ccw(archOutline({ w: 0.21, h: 0.082, spring: 0.045, chew: 0.006, bites: 3, biteR: 0.01, seed, n: 44, lean: 0.12 }));
  const holeLoop = grow(hole, 0.0025, false);
  // The patch: irregular, wide at the foot, ragged up the sides and over the top (bottom right, over, bottom left).
  const patch: Pt[] = [];
  const np = 26;
  for (let i = 0; i <= np; i++) {
    const a = (i / np) * Math.PI;
    const k = 0.8 + 0.2 * noise1(i * 0.7, seed);
    patch.push([Math.cos(a) * 0.43 * k, Math.max(0, Math.sin(a) * 0.29 * k * (0.75 + 0.25 * Math.abs(Math.cos(a))))]);
  }
  // Mortar bed: one sheet, the patch with the hole taken out of its foot (the hole path runs left to right over the top,
  // so the loop stays simple), dark like the wall's own joints so the patch edge reads as one more joint.
  const bedLoop: Pt[] = [...patch, ...[...holeLoop].reverse()];
  const mf = b.parts.length;
  b.add('concrete', 0x5c5249, capPolygon(bedLoop, 0.0012));
  b.shade(mf, (px, py) => 0.75 + 0.25 * (0.5 + 0.5 * hashNoise(px * 60, py * 60, 3, seed)));
  const holeCentre: Pt = [0, 0.03];
  const patchCentre: Pt = [0, 0.1];
  for (let row = 0; row < 5; row++) {
    for (let col = -3; col <= 3; col++) {
      const x = col * bw + (row % 2 ? bw / 2 : 0);
      const y = row * bh + bh / 2;
      const hx = (bw - joint) / 2, hy = (bh - joint) / 2;
      // Bricks at the patch edge are cut by it (the render still covers the rest): points outside the patch are pulled
      // in toward its middle until they are inside, so the bricks fill the patch and the bed only shows in the joints.
      if (![[x - hx, y - hy], [x + hx, y - hy], [x - hx, y + hy], [x + hx, y + hy], [x, y]].some(([px, py]) => insidePolygon(patch, px as number, Math.max(0.002, py as number)))) continue;
      // Bricks mostly over the hole are the ones that fell out.
      const cells = steppedRect(x - hx, y - hy, x + hx, y + hy, 14, 4);
      if (cells.filter(([px, py]) => insidePolygon(holeLoop, px, Math.max(0.0005, py))).length > cells.length * 0.35) continue;
      const inPatch = cells.map(([px, py]) => {
        if (insidePolygon(patch, px, Math.max(0.0005, py))) return [px, py] as Pt;
        const dx = patchCentre[0] - px, dy = patchCentre[1] - py;
        const l = Math.hypot(dx, dy) || 1;
        let t = 0;
        while (t < 0.5 && !insidePolygon(patch, px + (dx / l) * t, Math.max(0.0005, py + (dy / l) * t))) t += 0.002;
        return [px + (dx / l) * (t + 0.004), Math.max(0, py + (dy / l) * (t + 0.004))] as Pt;
      });
      // Broken off along the hole: every outline point that falls in the hole (or just round it) is pushed out of it
      // along the ray from the hole's middle, then chipped a little, so the brick ends follow the ragged edge.
      let broken = false;
      const outline = inPatch.map(([px, py], i) => {
        if (!insidePolygon(holeLoop, px, Math.max(0.0005, py))) return [px, py] as Pt;
        broken = true;
        const dx = px - holeCentre[0], dy = py - holeCentre[1];
        const l = Math.hypot(dx, dy) || 1;
        let t = 0;
        while (t < 0.2 && insidePolygon(holeLoop, px + (dx / l) * t, Math.max(0.0005, py + (dy / l) * t))) t += 0.0015;
        const chip = 0.001 + 0.004 * rnd(i + row * 31 + col * 7, seed + 2);
        return [px + (dx / l) * (t + chip), Math.max(0, py + (dy / l) * (t + chip))] as Pt;
      });
      const area = Math.abs(areaOf(outline));
      if (area < (bw - joint) * (bh - joint) * (broken ? 0.3 : 0.06)) continue;
      const tint = [0xe08a66, 0xd07a58, 0xe89872, 0xc86c4e, 0xe0805c][(row * 5 + col + 20) % 5] as number;
      const whole = Math.abs(area - (bw - joint) * (bh - joint)) < 1e-6;
      const crack = whole && rnd(row * 7 + col + 3, seed) > 0.72;
      const loose = whole && !crack && rnd(row * 11 + col, seed + 5) > 0.86;
      const dz = 0.0008 * rnd(row * 13 + col, seed + 9);
      const bf = b.parts.length;
      const brick = (pts: Pt[], at: V3, rot: V3 = [0, 0, 0]): void => {
        const g = new THREE.ExtrudeGeometry(new THREE.Shape(ccw(pts).map(([px, py]) => new THREE.Vector2(px, py))), { depth: 0.008, bevelEnabled: false });
        b.add('clay', tint, flat(g), { at, rot });
      };
      if (crack) {
        // Split across: two halves, the right one dropped 2 mm and pushed out 2 mm, a dark crack between.
        brick(steppedRect(x - hx, y - hy, x - 0.002, y + hy, 4, 2), [0, 0, -0.0045 + dz]);
        brick(steppedRect(x + 0.002, y - hy, x + hx, y + hy, 4, 2), [0, -0.002, -0.0025 + dz], [0, 0, -0.012]);
      } else if (loose) {
        brick(outline, [0, 0, 0.001 + dz], [0.01, 0.02, 0.006]);
      } else brick(outline, [0, 0, -0.0045 + dz]);
      // Each brick a little darker at the bottom (soot and damp), darker still where it broke.
      b.shade(bf, (_x, py) => (0.8 + 0.2 * Math.min(1, Math.max(0, (py - (y - hy)) / (2 * hy)))) * (broken ? 0.9 : 1));
    }
  }
  // Mortar crumbled out of the joints round the hole: flakes lying in the face, half sunk in the edge.
  const nh = outwardNormals(hole, false);
  for (let k = 0; k < 10; k++) {
    const i = 2 + Math.floor(rnd(k + 300, seed) * (hole.length - 4));
    const p = hole[i] as Pt;
    if (p[1] < 0.008) continue;
    const nn = nh[i] as Pt;
    const r = 0.003 + 0.003 * rnd(k + 310, seed);
    b.add('concrete', [0x8a7a6c, 0x9a5a44][k % 2] as number, flat(new THREE.IcosahedronGeometry(r, 0)), { at: [p[0] + nn[0] * r * 0.8, p[1] + nn[1] * r * 0.8, 0.0035], scale: [1.3, 0.9, 0.35], rot: [0, 0, rnd(k + 320, seed) * 3] });
  }
  // The cavity: rough walls darkening in, the inner leaf of bricks at the back, rubble on its floor.
  const rings = tunnelRings(0.18, { n: 4, taper: 0.8, bend: 0.03, start: 0 });
  const tun = liner(hole, false, rings);
  const from = b.parts.length;
  b.add('concrete', 0x9a8a7c, tun.walls);
  if (tun.floor) b.add('concrete', 0x8a7a6c, tun.floor);
  b.shade(from, (_x, _y, z) => 1 - 0.9 * smooth(0.01, 0.16, -z));
  // Close the sleeve between the wall cut and the cavity (nothing behind the wall may show through it).
  b.add('concrete', 0x5c5249, ringStrip(grow(hole, 0.0035, false), hole, 0.0004));
  const back = rings[rings.length - 1] as LinerRing;
  const bp = b.parts.length;
  b.add('concrete', 0x8a5a48, capPolygon(hole.map(([x, y]) => [x * back.scale + back.dx, y * back.scale] as Pt), -back.depth + 0.001));
  b.box('concrete', 0x2a201a, [0.2, 0.006, 0.003], { at: [back.dx, 0.04, -back.depth + 0.003] });
  b.shade(bp, () => 0.18);
  for (let k = 0; k < 8; k++) crumb(b, 'concrete', [0x8a5040, 0xb4ab9c][k % 2] as number, (rnd(k + 400, seed) - 0.5) * 0.15, -0.02 - 0.12 * rnd(k + 410, seed), 0.003 + 0.004 * rnd(k + 420, seed), seed + 60 + k, FLOOR_LIFT);
  // The fallen bricks: one whole, one broken in two, mortar chips still stuck on top, chips everywhere.
  // Chipped clay bricks (P2-086: plain sharp boxes before), the same clay as the bricks in the wall.
  const fb = b.parts.length;
  b.add('clay', 0xe08a66, chippedBrick(bw, bh, 0.1, seed + 1), { at: [0.22, bh / 2, 0.13], rot: [0, 0.5, 0] });
  b.add('clay', 0xd07a58, chippedBrick(0.1, bh, 0.1, seed + 2, true), { at: [-0.17, bh / 2, 0.11], rot: [0, -0.3, 0] });
  b.add('clay', 0xe89872, chippedBrick(0.09, bh * 0.85, 0.1, seed + 3, true), { at: [-0.27, bh * 0.425 + 0.009, 0.2], rot: [0.05, 0.6 + Math.PI, 0.12] });
  // A little darker toward the floor (their own shadow and dirt).
  b.shade(fb, (_x, y) => 0.78 + 0.22 * Math.min(1, y / bh));
  for (let k = 0; k < 4; k++) {
    const u = (rnd(k + 500, seed) - 0.5) * 0.17, v = (rnd(k + 510, seed) - 0.5) * 0.07;
    const r = 0.003 + 0.003 * rnd(k + 520, seed);
    b.add('concrete', 0xb4a898, flat(new THREE.IcosahedronGeometry(r, 0)), { at: [0.22 + u * Math.cos(0.5) + v * Math.sin(0.5), bh + r * 0.25, 0.13 - u * Math.sin(0.5) + v * Math.cos(0.5)], scale: [1.4, 0.45, 1.1], rot: [0, rnd(k + 530, seed) * 3, 0] });
  }
  dustPatch(b, 0, 0.09, 0.25, 0.08, seed + 7, 0x9a8a7a);
  threshold(b, 0.2, seed, { crumbs: [['concrete', 0xb06a50], ['concrete', 0x8a7a6c]], count: 22, inside: 0.04 });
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
  for (const it = underGapSteps(b, s); !it.next().done; );
}

/**
 * `underGap` in stages (P7-442): a staged prefab (`PrefabDef.steps`, the vending machine) gives the frame back between
 * them in a background build (it was the machine's longest stage). The same parts in the same order.
 */
export function* underGapSteps(b: PartBuilder, s: UnderGapSpec): Generator<void, void, void> {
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
  yield;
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
  yield;
  // Dust: a grey film everywhere it is never mopped, thicker toward the back; bunnies in the corners and along the back.
  dustPatch(b, 0, (s.back + s.front) / 2 - 0.01, s.w * 0.5, (s.front - s.back) * 0.5, seed, 0x6e6a62);
  dustPatch(b, -s.w * 0.22, s.back + 0.06, s.w * 0.25, 0.05, seed + 1, 0x8a857c);
  yield;
  const nb = s.bunnies ?? 5;
  for (let k = 0; k < nb; k++) {
    const x = (rnd(k, seed) - 0.5) * (s.w - 0.08);
    const zz = s.back + 0.04 + (s.front - s.back - 0.1) * Math.pow(rnd(k + 20, seed), 2);
    const r = Math.min(s.h * 0.35, 0.012 + 0.012 * rnd(k + 40, seed));
    if (!clear(x, r * 1.5) && zz > s.front - 0.25) continue;
    dustBunny(b, x, zz, r, seed + k * 7);
    yield;
  }
  yield;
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
  // P7-270: the street pit's walls are the arcade's own sooty concrete (its texture is on the GPU already): wet concrete for
  // eight triangles under a grate cost the arcade 10.6 MB at Medium.
  const wallMat = s.theme === 'street' ? 'soot' : 'concrete';
  const wall = (w: number, x: number, z: number, ry: number): void => {
    const g = new THREE.PlaneGeometry(w, s.depth);
    b.add(wallMat, 0x8c857c, g, { at: [x, -s.depth / 2, z], rot: [0, ry, 0] });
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
