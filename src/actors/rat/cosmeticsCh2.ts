import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { resolveRatParams } from './params';
import type { Cosmetic } from './ratModel';
import { ratBodyField, TORSO_SOCKETS } from './ratShape';
import type { Sdf } from './sdf';
import { buildRatSkeleton, RAT_LIFT } from './skeleton';

/**
 * Chapter 2 cosmetics (P3-019): the unlit cigarette (mouth), the knit scarf (neck), the red bandana, the hachimaki and the
 * fedora (head). Cut for Haru: every piece is built in the model frame on Haru's own body field (`ratBodyField`, the field
 * the fur is meshed from) and then moved into its socket's frame, so cloth lies a hair over the fur and hats sit on the
 * skull in front of the ears. Each is one mesh with vertex colours (one draw call); the geometry is built once and cloned
 * per wearer. Clearance is unit tested in cosmeticsCh2.test.ts (no vertex deeper than 2 mm in the fur, nothing within
 * 1 mm of an ear).
 */

export type V3 = [number, number, number];

/**
 * Haru's socket points in the model (lifted) frame: `RatModel.landmarks.headTop`, `.mouth` and the neck socket on the
 * torso axis (`TORSO_SOCKETS.neck` lifted). cosmeticsCh2.test.ts checks them against a built RatModel.
 */
export const HARU_SOCKET_AT = {
  head: [0, 0.07243, 0.082] as V3,
  mouth: [0, 0.0432, 0.139] as V3,
  neck: [TORSO_SOCKETS.neck[0], TORSO_SOCKETS.neck[1] + RAT_LIFT, TORSO_SOCKETS.neck[2]] as V3,
};

let haruField: Sdf | null = null;
/** Haru's body field in the model (lifted) frame: negative inside the fur. */
export function haruBody(): Sdf {
  if (haruField) return haruField;
  const p = resolveRatParams('haru');
  haruField = ratBodyField(p, buildRatSkeleton(p)).body;
  return haruField;
}

// ---------------------------------------------------------------------------------------------------------------
// Small vector and field helpers (plain arithmetic: these run a few thousand times per piece, once per session).

export const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const fAt = (f: Sdf, p: V3): number => f(p[0], p[1], p[2]);

export function gradAt(f: Sdf, p: V3): V3 {
  const h = 2e-4;
  return [
    (f(p[0] + h, p[1], p[2]) - f(p[0] - h, p[1], p[2])) / (2 * h),
    (f(p[0], p[1] + h, p[2]) - f(p[0], p[1] - h, p[2])) / (2 * h),
    (f(p[0], p[1], p[2] + h) - f(p[0], p[1], p[2] - h)) / (2 * h),
  ];
}
export const normalAt = (f: Sdf, p: V3): V3 => norm(gradAt(f, p));

/** Newton steps onto the zero surface. */
export function toSurface(f: Sdf, p: V3, steps = 8): V3 {
  let q = p;
  for (let i = 0; i < steps; i++) {
    const g = gradAt(f, q);
    const g2 = dot(g, g) || 1;
    const d = fAt(f, q);
    q = add(q, g, -d / g2);
    if (Math.abs(d) < 1e-6) break;
  }
  return q;
}

/** Moves `p` out along `n` until it is at least `min` off the fur (a safety after projecting onto a concave seam). */
export function clearOut(f: Sdf, p: V3, n: V3, min: number): V3 {
  let q = p;
  for (let i = 0; i < 60 && fAt(f, q) < min; i++) q = add(q, n, 0.00005);
  return q;
}

/** Distance from `o` (inside the fur) along `dir` to where the ray first leaves the fur. */
export function rayOut(f: Sdf, o: V3, dir: V3, max = 0.07): number {
  let lo = 0;
  let hi = max;
  for (let s = 0.0005; s <= max; s += 0.0005) {
    if (f(o[0] + dir[0] * s, o[1] + dir[1] * s, o[2] + dir[2] * s) >= 0) {
      hi = s;
      lo = s - 0.0005;
      break;
    }
  }
  for (let i = 0; i < 22; i++) {
    const m = (lo + hi) / 2;
    if (f(o[0] + dir[0] * m, o[1] + dir[1] * m, o[2] + dir[2] * m) < 0) lo = m;
    else hi = m;
  }
  return lo;
}

export const smooth01 = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
/** Piecewise linear lookup in a sorted [x, y] table. */
export function lerpTable(t: ReadonlyArray<readonly [number, number]>, x: number): number {
  if (x <= t[0]![0]) return t[0]![1];
  for (let i = 1; i < t.length; i++) {
    const [x1, y1] = t[i]!;
    const [x0, y0] = t[i - 1]!;
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return t[t.length - 1]![1];
}
/** A stable 0..1 hash of two numbers (vertex colour speckle; never Math.random). */
export const hash2 = (a: number, b: number): number => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export type Rgb = [number, number, number];
export const rgb = (hex: number): Rgb => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};
export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/**
 * A grid sheet (rows x cols vertices) from a vertex function; `wrap` closes the columns into a loop (no seam). A vertex
 * marked `cut` lies in a hole: a triangle whose three corners are all cut is left out.
 */
export function sheet(rows: number, cols: number, vert: (i: number, j: number) => { p: V3; c: Rgb; cut?: boolean }, wrap = false): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const cut: boolean[] = [];
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const v = vert(i, j);
      pos.push(v.p[0], v.p[1], v.p[2]);
      col.push(v.c[0], v.c[1], v.c[2]);
      cut.push(v.cut === true);
    }
  }
  const tri = (x: number, y: number, z: number): void => {
    if (!(cut[x] && cut[y] && cut[z])) idx.push(x, y, z);
  };
  const jEnd = wrap ? cols : cols - 1;
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < jEnd; j++) {
      const j1 = (j + 1) % cols;
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = i * cols + j1;
      const d = (i + 1) * cols + j1;
      tri(a, b, c);
      tri(c, b, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

/** A primitive geometry with one colour per vertex (from `paint`), its uv dropped so it merges with the sheets. */
export function painted(g: THREE.BufferGeometry, paint: (p: V3, n: V3) => Rgb): THREE.BufferGeometry {
  const ng = g;
  ng.deleteAttribute('uv');
  if (!ng.getAttribute('normal')) ng.computeVertexNormals();
  const pa = ng.getAttribute('position');
  const na = ng.getAttribute('normal');
  const cc = new Float32Array(pa.count * 3);
  for (let i = 0; i < pa.count; i++) {
    const c = paint([pa.getX(i), pa.getY(i), pa.getZ(i)], [na.getX(i), na.getY(i), na.getZ(i)]);
    cc.set(c, i * 3);
  }
  ng.setAttribute('color', new THREE.BufferAttribute(cc, 3));
  ng.deleteAttribute('normal');
  return ng;
}

/**
 * Merges pieces (model frame) into one geometry in the socket frame (`at` is the socket's model position). With `drape`
 * (cloth lying on the fur) every triangle is wound to face away from the fur, so the normals point out of the cloth.
 */
export function finish(pieces: THREE.BufferGeometry[], at: V3, drape: Sdf | null = null): THREE.BufferGeometry {
  for (const p of pieces) {
    if (p.getAttribute('normal')) p.deleteAttribute('normal');
    if (!p.index) {
      const n = p.getAttribute('position').count;
      p.setIndex([...Array(n).keys()]);
    }
    if (drape) orientAway(p, drape);
  }
  const merged = mergeGeometries(pieces) as THREE.BufferGeometry;
  for (const p of pieces) p.dispose();
  merged.translate(-at[0], -at[1], -at[2]);
  merged.computeVertexNormals();
  merged.computeBoundingSphere();
  return merged;
}

/** Winds a whole piece the other way when most of its triangles face into the fur (a sheet's rows may run either way). */
export function orientAway(g: THREE.BufferGeometry, f: Sdf): void {
  const pa = g.getAttribute('position');
  const ix = g.index!;
  const P = (i: number): V3 => [pa.getX(i), pa.getY(i), pa.getZ(i)];
  let vote = 0;
  for (let t = 0; t < ix.count; t += 3) {
    const A = P(ix.getX(t));
    const B = P(ix.getX(t + 1));
    const C = P(ix.getX(t + 2));
    const n = cross(sub(B, A), sub(C, A));
    const mid: V3 = [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3, (A[2] + B[2] + C[2]) / 3];
    vote += Math.sign(dot(n, gradAt(f, mid)));
  }
  if (vote >= 0) return;
  for (let t = 0; t < ix.count; t += 3) {
    const b = ix.getX(t + 1);
    ix.setX(t + 1, ix.getX(t + 2));
    ix.setX(t + 2, b);
  }
}

const built = new Map<string, THREE.BufferGeometry>();
/** Builds a piece's geometry once per session; each wearer gets a clone (its own dispose). */
export function once(key: string, build: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = built.get(key);
  if (!g) {
    g = build();
    built.set(key, g);
  }
  return g.clone();
}

export function wear(name: string, geo: THREE.BufferGeometry, mat: THREE.MeshStandardMaterial): Cosmetic {
  const g = new THREE.Group();
  g.name = `cosmetic:${name}`;
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  g.add(m);
  return { object: g, dispose: () => [geo, mat].forEach((d) => d.dispose()) };
}

// ---------------------------------------------------------------------------------------------------------------
// Head bands: a strip of cloth round the head, draped on the fur. The centre line is found by rays from inside the skull
// (around angle `a`, 0 = straight ahead, + toward the rat's left, at an elevation that follows `elev(a)`): high over the
// brow in front, low under the ears at the sides, up again over the nape at the back. Then smoothed, put back on the
// surface, and the strip is laid across it at a constant width along the surface.

/** The skull's inside point the band rays start from (model frame). */
export const SKULL_C: V3 = [0, 0.0555, 0.084];

interface BandLine {
  /** Centre line on the fur, its outward normal, the across direction (toward the crown), and the arc length (m). */
  p: V3[];
  n: V3[];
  b: V3[];
  t: V3[];
  s: number[];
  length: number;
  /** Index of the point straight ahead and straight behind. */
  front: number;
  back: number;
}

function bandLine(f: Sdf, elevDeg: ReadonlyArray<readonly [number, number]>, cols: number): BandLine {
  let p: V3[] = [];
  for (let j = 0; j < cols; j++) {
    const a = (j / cols) * Math.PI * 2;
    const aDeg = Math.abs(((a * 180) / Math.PI + 180) % 360 - 180);
    const e = (lerpTable(elevDeg, aDeg) * Math.PI) / 180;
    const dir: V3 = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
    p.push(add(SKULL_C, dir, rayOut(f, SKULL_C, dir)));
  }
  // Smooth the line (ray hits jump where the surface is grazed) and put it back on the fur.
  for (let pass = 0; pass < 6; pass++) {
    p = p.map((q, j) => {
      const a = p[(j - 1 + cols) % cols]!;
      const c = p[(j + 1) % cols]!;
      return toSurface(f, [(a[0] + 2 * q[0] + c[0]) / 4, (a[1] + 2 * q[1] + c[1]) / 4, (a[2] + 2 * q[2] + c[2]) / 4]);
    });
  }
  const n = p.map((q) => normalAt(f, q));
  const t = p.map((_, j) => norm(sub(p[(j + 1) % cols]!, p[(j - 1 + cols) % cols]!)));
  const b = p.map((_, j) => {
    let v = norm(cross(n[j]!, t[j]!));
    if (v[1] < 0) v = [-v[0], -v[1], -v[2]];
    return v;
  });
  const s: number[] = [0];
  for (let j = 1; j < cols; j++) s.push(s[j - 1]! + Math.hypot(...sub(p[j]!, p[j - 1]!)));
  const length = s[cols - 1]! + Math.hypot(...sub(p[0]!, p[cols - 1]!));
  return { p, n, b, t, s, length, front: 0, back: Math.round(cols / 2) };
}

/** Arc length from the front point, signed (+ toward the rat's left), wrapping at the back. */
function frontArc(L: BandLine, j: number): number {
  const s = L.s[j]!;
  return s <= L.length / 2 ? s : s - L.length;
}

/**
 * The band strip over a centre line: `rows` across (a flat topped half round section, edges down on the fur), `half`
 * the half width (m) along the surface, `thick` the cloth's height off the fur (m). `paint(sArc, v)` colours it.
 */
function bandStrip(f: Sdf, L: BandLine, rows: number, half: (j: number) => number, thick: number, paint: (s: number, v: number, j: number) => Rgb): THREE.BufferGeometry {
  const cols = L.p.length;
  return sheet(
    rows,
    cols,
    (i, j) => {
      const u = i / (rows - 1);
      const ang = u * Math.PI;
      const v = -Math.cos(ang);
      const lift = 0.00025 + thick * Math.pow(Math.sin(ang), 0.35);
      const q = toSurface(f, add(L.p[j]!, L.b[j]!, v * half(j)), 8);
      const n = normalAt(f, q);
      return { p: clearOut(f, add(q, n, lift), n, lift * 0.9), c: paint(frontArc(L, j), v, j) };
    },
    true,
  );
}

/** A point on the fur with its outward normal `n`, a side direction `t` and `b`, the direction toward the crown. */
interface Frame {
  p: V3;
  n: V3;
  t: V3;
  b: V3;
}
const frameAt = (L: BandLine, j: number): Frame => ({ p: L.p[j]!, n: L.n[j]!, t: L.t[j]!, b: L.b[j]! });

/** A soft lump (the knot) at a frame: radii along `t`, along `b` and out of the fur; its underside rests on the cloth. */
function knot(f: Sdf, F: Frame, r: V3, out: number, col: Rgb): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 14, 10);
  g.scale(r[0], r[1], r[2]);
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(...F.t), new THREE.Vector3(...F.b), new THREE.Vector3(...F.n));
  m.setPosition(...add(F.p, F.n, out));
  g.applyMatrix4(m);
  const pa = g.getAttribute('position');
  for (let i = 0; i < pa.count; i++) {
    const q = clearOut(f, [pa.getX(i), pa.getY(i), pa.getZ(i)], F.n, 0.0004);
    pa.setXYZ(i, q[0], q[1], q[2]);
  }
  return painted(g, () => col);
}

/**
 * A cloth end hanging from a knot: it runs `len` m down the nape (away from the crown, swung by `swing` radians toward
 * the rat's left or right), lying on the fur at `lift`, `w0` wide at the knot narrowing to `w1`, with a shallow cloth
 * section `thick` high. `pointed` ends it in a point (a bandana corner); `rise` (m) lifts it further off the fur toward
 * its tip (cloth hanging a little free of the neck).
 */
function ribbonEnd(f: Sdf, F: Frame, swing: number, len: number, w0: number, w1: number, lift: number, thick: number, col: (s: number, v: number) => Rgb, pointed = false, rise = 0.0006): THREE.BufferGeometry {
  const N = 16;
  const dirDown = add(add([0, 0, 0], F.b, -Math.cos(swing)), F.t, Math.sin(swing));
  const line: V3[] = [];
  let q: V3 = F.p;
  line.push(q);
  for (let k = 1; k <= N; k++) {
    // Step along the surface, bending the heading back onto it each step so the end lies on the nape.
    const n = normalAt(f, q);
    const d = norm(sub(dirDown, [n[0] * dot(dirDown, n), n[1] * dot(dirDown, n), n[2] * dot(dirDown, n)]));
    q = toSurface(f, add(q, d, len / N), 5);
    line.push(q);
  }
  const rows = 7;
  return sheet(N + 1, rows, (k, i) => {
    const s = k / N;
    const p0 = line[k]!;
    const n = normalAt(f, p0);
    const tan = norm(sub(line[Math.min(N, k + 1)]!, line[Math.max(0, k - 1)]!));
    const across = norm(cross(n, tan));
    const v = (i / (rows - 1)) * 2 - 1;
    let w = w0 + (w1 - w0) * s;
    if (pointed) w *= Math.min(1, (1 - s) * 2.2);
    const h = lift + s * rise + thick * Math.sqrt(Math.max(0, 1 - v * v));
    const qq = toSurface(f, add(p0, across, v * w), 8);
    const nq = normalAt(f, qq);
    return { p: clearOut(f, add(qq, nq, h), nq, h * 0.9), c: col(s, v) };
  });
}

/**
 * Hachimaki for the `head` socket (P3-019, icon_hachimaki): a white cotton headband across the forehead over the brows,
 * down behind the eyes and under the ears at the sides, knotted on the nape with two ends hanging down; a red sun disc on
 * the front.
 */
export function makeHachimaki(): Cosmetic {
  const geo = once('hachimaki', () => {
    const f = haruBody();
    const L = bandLine(
      f,
      [
        [0, 47],
        [25, 45],
        [45, 38],
        [65, 26],
        [85, 15],
        [105, 11],
        [125, 10],
        [150, 13],
        [180, 21],
      ],
      300,
    );
    const white = rgb(0xd6d0c2);
    const shade = rgb(0xb5ae9f);
    const red = rgb(0xc8302a);
    const HALF = 0.003;
    const band = bandStrip(f, L, 13, () => HALF, 0.001, (s, v) => {
      // The sun disc (2.4 mm radius, soft 0.15 mm edge) straight ahead; the edges a shade darker where the cloth rolls.
      const d = Math.hypot(s, v * HALF);
      const disc = 1 - smooth01(0.00225, 0.0024, d);
      const base = mix(white, shade, smooth01(0.7, 1, Math.abs(v)) * 0.6);
      return mix(base, red, disc);
    });
    const K = frameAt(L, L.back);
    const k = knot(f, K, [0.0032, 0.0029, 0.0021], 0.0012, white);
    const ends = [-0.42, 0.42].map((sw) => ribbonEnd(f, K, sw, 0.013, 0.0022, 0.0017, 0.0006, 0.0004, (s, v) => mix(white, shade, 0.25 + 0.3 * Math.abs(v) + 0.15 * s)));
    return finish([band, k, ...ends], HARU_SOCKET_AT.head, f);
  });
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide });
  return wear('hachimaki', geo, mat);
}

/**
 * Red bandana cut (P3-019 attempt 2), in azimuth `a` (0 straight ahead, + to the rat's left) and elevation `e` (90
 * straight up) round the skull's inside point `SKULL_C`. Haru's ears stand at a 108 to 135, e 18 to 60 and his eyes at
 * a 20 to 48, e 0 to 27, so the wrap is a cap: its rolled hem runs over the brows, behind the eyes and under the ears to
 * the nape (the hachimaki's line), the cloth fills everything above the hem, and each ear stands in an oval hole cut
 * round its base. A low camera sees the red on the temples and round the ears, not only the crown.
 */
export const BANDANA_RED = {
  /** The hem line's elevation (deg) by azimuth (deg, both sides). */
  hemLine: [
    [0, 48],
    [25, 46],
    [45, 39],
    [65, 27],
    [85, 16],
    [105, 11],
    [125, 10],
    [150, 13],
    [180, 21],
  ] as ReadonlyArray<readonly [number, number]>,
  /**
   * The ear hole: an ellipse round each ear's base, centre (azimuth, elevation, deg), turned `tilt` deg, half axes in
   * degrees of arc (azimuth scaled by cos e). Fitted to Haru's ear base (half axes 11 and 19.6) plus about 1.3 mm.
   */
  hole: { a: 125, e: 40, tilt: 12, ra: 15.2, rb: 23.8 },
  /** Cloth height off the fur (m): the cap's crown, the rolled hem's radius. */
  lift: 0.0009,
  hem: 0.0011,
  /** The nape knot (its radii and lift, m) and the two corner ends hanging from it (length, widths, swing). */
  knot: [0.005, 0.0044, 0.0034] as V3,
  knotOut: 0.0023,
  end: { len: 0.018, w0: 0.004, w1: 0.0032, swing: 1.0, rise: 0.002 },
} as const;

/**
 * Red bandana for the `head` socket (P3-019, icon_bandana_red), worn as a head wrap (cut in `BANDANA_RED`): a cap over
 * the head from a rolled hem round the brows, temples and nape, the ears standing through holes, the corners knotted on
 * the nape with two pointed ends hanging down the neck. A calm white dot print. (Dobu-kai's olive `bandana` keeps the
 * plain band of `makeBandana`.)
 */
export function makeBandanaTied(color = 0x951b1e): Cosmetic {
  const geo = once(`bandanaTied:${color}`, () => {
    const f = haruBody();
    const C = BANDANA_RED;
    const red = rgb(color);
    // Not a pure red: under the blue night fill a fully saturated red goes black on every face turned to the sky.
    const deep = mix(red, [0.2, 0.05, 0.05], 0.4);
    const white = rgb(0xefe4d6);
    const D2R = Math.PI / 180;
    const R = 0.018;
    const dirOf = (aDeg: number, eDeg: number): V3 => {
      const a = aDeg * D2R;
      const e = eDeg * D2R;
      return [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
    };
    /** Where the cap starts (deg) at azimuth `a`: just under the hem. */
    const capLow = (a: number): number => lerpTable(C.hemLine, Math.abs(a)) + 1.5;
    const H = C.hole;
    const ct = Math.cos(H.tilt * D2R);
    const st = Math.sin(H.tilt * D2R);
    /**
     * The ear hole at (a, e): `q` < 1 inside, the angular distance (deg) to its rim, and (a, e) moved onto the rim when
     * inside (so the cut edge is a smooth ellipse, not grid steps).
     */
    const hole = (a: number, e: number): { q: number; dist: number; a: number; e: number } => {
      const sg = a < 0 ? -1 : 1;
      const x = (Math.abs(a) - H.a) * Math.cos(e * D2R);
      const y = e - H.e;
      const u = x * ct + y * st;
      const v = -x * st + y * ct;
      const q = Math.hypot(u / H.ra, v / H.rb);
      const r = Math.hypot(u, v);
      const dist = q > 0 ? r * (1 - 1 / q) : -1;
      if (q >= 1) return { q, dist, a, e };
      const k = q > 1e-6 ? 1 / q : 0;
      const uu = u * k;
      const vv = (q > 1e-6 ? v * k : H.rb);
      const xx = uu * ct - vv * st;
      const ee = uu * st + vv * ct + H.e;
      return { q, dist: 0, a: sg * (H.a + xx / Math.cos(ee * D2R)), e: ee };
    };
    /** Angular distance (deg) of (a, e) from the nearest cut edge: the hem or an ear hole. */
    const edgeDeg = (a: number, e: number): number => Math.min(Math.max(0, hole(a, e).dist), e - capLow(a));
    /**
     * Cloth colour: red with a calm, low contrast darker red mottle (the print, read as a pattern only up close) and a
     * thin white border line `STRIPE` deg above the hem (a red bandana's border), darker where the cloth turns down.
     */
    const STRIPE = 3.6;
    const cloth = (su: number, sv: number, shade: number, fromHem = 90): Rgb => {
      const cell = 0.003;
      const gx = su / cell;
      const gy = sv / cell;
      const ix = Math.floor(gx);
      const iy = Math.floor(gy);
      const tx = smooth01(0, 1, gx - ix);
      const ty = smooth01(0, 1, gy - iy);
      const h = (x: number, y: number): number => hash2(x, y);
      const mottle = (h(ix, iy) * (1 - tx) + h(ix + 1, iy) * tx) * (1 - ty) + (h(ix, iy + 1) * (1 - tx) + h(ix + 1, iy + 1) * tx) * ty;
      const line = 1 - smooth01(0.5, 0.9, Math.abs(fromHem - STRIPE));
      return mix(mix(red, deep, Math.min(1, shade + 0.22 * mottle)), white, line * 0.8);
    };
    const COLS = 160;
    const ROWS = 30;
    const OFFS = [0, 1.5, 2.6, 3.0, 3.6, 4.2, 4.6];
    const cap = sheet(
      ROWS,
      COLS,
      (i, j) => {
        const a = (j / COLS) * 360;
        const aS = a > 180 ? a - 360 : a;
        const lo = capLow(aS);
        // The first rows sit at fixed steps over the hem (so the border line is drawn sharp), the rest spread to the crown.
        const e0 = i < OFFS.length ? lo + OFFS[i]! : lo + 6 + (84 - lo) * (1 - Math.pow(1 - (i - OFFS.length + 1) / (ROWS - OFFS.length), 1.4));
        const h = hole(aS, e0);
        const a1 = h.a;
        const e = h.e;
        const dir = dirOf(a1, e);
        const p = add(SKULL_C, dir, rayOut(f, SKULL_C, dir));
        const n = normalAt(f, p);
        const ed = h.q < 1 ? 0 : edgeDeg(a1, e);
        const lift = 0.00025 + C.lift * smooth01(0, 6, ed);
        // Print coordinates along the surface: azimuth round the head, elevation up it.
        const su = a1 * D2R * R * Math.cos(e * D2R);
        const sv = e * D2R * R;
        const shade = 0.12 + 0.3 * (1 - smooth01(0, 4, ed));
        return { p: clearOut(f, add(p, n, lift), n, lift * 0.9), c: cloth(su, sv, shade, e - lo), cut: h.q < 1 };
      },
      true,
    );
    // The rolled hem: a round tube round the head on the hem line (the hachimaki's line, smoothed onto the fur).
    const L = bandLine(f, C.hemLine, 240);
    const hemPts = L.p.map((q, j) => new THREE.Vector3(...add(q, L.n[j]!, 0.0003 + C.hem * 0.75)));
    const curve = new THREE.CatmullRomCurve3(hemPts, true);
    const SEG = 160;
    const RAD = 8;
    const tube = new THREE.TubeGeometry(curve, SEG, C.hem, RAD, true);
    {
      const pa = tube.getAttribute('position');
      for (let i = 0; i < pa.count; i++) {
        const q: V3 = [pa.getX(i), pa.getY(i), pa.getZ(i)];
        const qq = clearOut(f, q, normalAt(f, q), 0.0003);
        pa.setXYZ(i, qq[0], qq[1], qq[2]);
      }
    }
    const hem = painted(tube, (_p, n) => mix(red, deep, 0.3 - 0.25 * Math.max(0, n[1])));
    const K = frameAt(L, L.back);
    const k = knot(f, K, C.knot, C.knotOut, mix(red, deep, 0.25));
    const e = C.end;
    const ends = [-e.swing, e.swing].map((sw) => ribbonEnd(f, K, sw, e.len, e.w0, e.w1, 0.0012, 0.0006, (s, v) => cloth(v * e.w0 + sw * 0.01, s * e.len, 0.2 + 0.3 * s), true, e.rise));
    return finish([cap, hem, k, ...ends], HARU_SOCKET_AT.head, f);
  });
  // A faint red floor: the faces turned to a blue night sky get no red light at all and would read as a black hole in
  // the cloth (rat_sockets_ch2 front view); this keeps them a dark red.
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide, emissive: 0x4a120d, emissiveIntensity: 1 });
  return wear('bandanaRed', geo, mat);
}

// ---------------------------------------------------------------------------------------------------------------
// Fedora

/** Fedora sizes (m, hat frame: y up, z ahead) and how it sits on Haru's head (tipped forward, a touch to his right). */
export const FEDORA = {
  crown: { rx: 0.008, rz: 0.0093, h: 0.0099, taper: 0.8 },
  /** The brim is egg shaped: wide in front and at the sides (ahead of the ears), narrow behind (between the ears). */
  brim: { rxF: 0.0148, rzF: 0.0162, rxB: 0.0092, rzB: 0.0118, thick: 0.0006, curl: 0.0019, snap: 0.0011 },
  band: 0.0027,
  /** Seat in the head socket frame: forward of the crown top (ears are behind it), pitch forward, roll to his right. */
  seat: { z: 0.0076, pitch: 0.13, roll: -0.06, gap: 0.0004 },
} as const;

function fedoraLocal(): THREE.BufferGeometry[] {
  const { crown, brim } = FEDORA;
  const felt = rgb(0x3b3b40);
  const feltDark = rgb(0x2a2a2e);
  const ribbon = rgb(0x111114);
  const COLS = 64;
  const pieces: THREE.BufferGeometry[] = [];
  const shade = (c: Rgb, p: V3): Rgb => mix(c, feltDark, 0.25 * hash2(Math.round(p[0] * 4000), Math.round(p[2] * 4000) + Math.round(p[1] * 4000)));
  // Crown wall radii: tapering up, with the two front pinches near the top.
  const wall = (theta: number, u: number): [number, number] => {
    const k = 1 - (1 - crown.taper) * u;
    const pinch = 1 - 0.27 * smooth01(0.4, 1, u) * (Math.exp(-(((theta - 0.62) / 0.38) ** 2)) + Math.exp(-(((theta + 0.62) / 0.38) ** 2)));
    return [crown.rx * k * pinch, crown.rz * k * pinch];
  };
  const ring = (theta: number, u: number, out = 0): V3 => {
    const [rx, rz] = wall(theta, u);
    return [Math.sin(theta) * (rx + out), u * crown.h, Math.cos(theta) * (rz + out)];
  };
  // Wall.
  pieces.push(
    sheet(
      12,
      COLS,
      (i, j) => {
        const u = i / 11;
        const th = (j / COLS) * Math.PI * 2;
        const p = ring(th, u);
        return { p, c: shade(felt, p) };
      },
      true,
    ),
  );
  // Top: from the wall's top edge in to the middle, with the long centre crease (teardrop dent) and a soft dome.
  pieces.push(
    sheet(
      9,
      COLS,
      (i, j) => {
        const rho = 1 - i / 8;
        const th = (j / COLS) * Math.PI * 2;
        const e = ring(th, 1);
        const x = e[0] * rho;
        const z = e[2] * rho;
        const crease = 0.0033 * Math.exp(-((x / 0.0026) ** 2)) * (0.55 + 0.45 * smooth01(-crown.rz, crown.rz * 0.6, z)) * (1 - rho ** 6);
        const y = crown.h + 0.0011 * (1 - rho * rho) - crease;
        const p: V3 = [x, y, z];
        return { p, c: shade(mix(felt, feltDark, (crease / 0.0033) * 0.5), p) };
      },
      true,
    ),
  );
  // Ribbon band round the base of the crown, a hair proud of the felt, with a flat bow on the rat's left side.
  pieces.push(
    sheet(
      5,
      COLS,
      (i, j) => {
        const u = (i / 4) * (FEDORA.band / crown.h);
        const th = (j / COLS) * Math.PI * 2;
        const out = 0.00028 * Math.sin((i / 4) * Math.PI) + 0.00012;
        return { p: ring(th, u + 0.0002 / crown.h, out), c: ribbon };
      },
      true,
    ),
  );
  const bow = new THREE.SphereGeometry(1, 10, 8);
  bow.scale(0.0006, 0.0013, 0.0024);
  const side = ring(Math.PI / 2 - 0.25, FEDORA.band / crown.h / 2, 0.0005);
  bow.rotateY(-0.25);
  bow.translate(side[0], side[1], side[2]);
  pieces.push(painted(bow, () => ribbon));
  // Brim: one closed strip from the middle of the underside out to the edge and back in on top (the edge is rounded by
  // the shared normals); the sides curl up, the front snaps down.
  const brimY = (theta: number, rho: number): number => {
    const t = Math.max(0, rho);
    return t * t * (brim.curl * Math.sin(theta) ** 2 - brim.snap * Math.max(0, Math.cos(theta)) ** 2 + 0.0004 * Math.max(0, -Math.cos(theta)) ** 2);
  };
  const ROWS = 21;
  pieces.push(
    sheet(
      ROWS,
      COLS,
      (i, j) => {
        const th = (j / COLS) * Math.PI * 2;
        const [crx, crz] = wall(th, 0);
        const back = smooth01(0, 1, -Math.cos(th));
        const bx = brim.rxF + (brim.rxB - brim.rxF) * back;
        const bz = brim.rzF + (brim.rzB - brim.rzF) * back;
        // i 0..9: underside from the sweatband out to the edge; 10: the edge; 11..20: top from the edge in to under the wall.
        let rx: number;
        let rz: number;
        let y: number;
        let rho: number;
        if (i <= 10) {
          const t = i / 10;
          // From a little inside the crown's footprint (the sweatband, where the head goes in) out under the brim.
          if (t < 0.1) {
            const k = 0.92 + 0.08 * (t / 0.1);
            rx = crx * k;
            rz = crz * k;
            rho = 0;
          } else {
            rho = (t - 0.1) / 0.9;
            rx = crx + (bx - crx) * rho;
            rz = crz + (bz - crz) * rho;
          }
          y = brimY(th, rho) - brim.thick + (i === 10 ? brim.thick * 0.5 : 0);
        } else {
          rho = 1 - (i - 11) / 9;
          rx = crx + (bx - crx) * rho - (i === 20 ? 0.0002 : 0);
          rz = crz + (bz - crz) * rho - (i === 20 ? 0.0002 : 0);
          y = brimY(th, rho) + (i === 20 ? 0.0004 : 0);
        }
        const p: V3 = [Math.sin(th) * rx, y, Math.cos(th) * rz];
        return { p, c: shade(i === 0 ? ribbon : i <= 10 ? feltDark : felt, p) };
      },
      true,
    ),
  );
  return pieces;
}

/**
 * Fedora for the `head` socket (P3-019, icon_fedora): a charcoal felt hat with a pinched, creased crown, a black ribbon
 * with a small bow and a short snap brim, tipped forward over the brow in front of the ears so both ears stand clear behind
 * it. It is set down on Haru's skull until every vertex is `FEDORA.seat.gap` off the fur.
 */
export function makeFedora(): Cosmetic {
  const geo = once('fedora', () => {
    const f = haruBody();
    const head = HARU_SOCKET_AT.head;
    const local = fedoraLocal();
    const tilt = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(FEDORA.seat.pitch, 0, FEDORA.seat.roll, 'XYZ'));
    const up = new THREE.Vector3(0, 1, 0).applyMatrix4(tilt);
    for (const g of local) g.applyMatrix4(tilt);
    // Set it down: start high over the head and lower it along its own up axis until it would touch the fur.
    const verts: V3[] = [];
    for (const g of local) {
      const pa = g.getAttribute('position');
      for (let i = 0; i < pa.count; i++) verts.push([pa.getX(i), pa.getY(i), pa.getZ(i)]);
    }
    const base: V3 = [head[0], head[1], head[2] + FEDORA.seat.z];
    const clearAt = (h: number): number => {
      let worst = Infinity;
      for (const v of verts) worst = Math.min(worst, f(base[0] + v[0] + up.x * h, base[1] + v[1] + up.y * h, base[2] + v[2] + up.z * h));
      return worst;
    };
    let h = 0.012;
    while (h > -0.01 && clearAt(h - 0.0001) >= FEDORA.seat.gap) h -= 0.0001;
    for (const g of local) g.translate(base[0] + up.x * h, base[1] + up.y * h, base[2] + up.z * h);
    return finish(local, head);
  });
  // Double sided: the inside of the crown shows past the ears from low cameras.
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide });
  return wear('fedora', geo, mat);
}

// ---------------------------------------------------------------------------------------------------------------
// Cigarette

/** The unlit cigarette (m, model frame): the filter end just inside the lips, left of centre, pointing out and down. */
export const CIGARETTE = { r: 0.00155, filter: 0.0062, paper: 0.0128, tip: [0.0024, 0.0433, 0.1372] as V3, dir: [0.5, -0.3, 0.81] as V3, bite: 0.0015 } as const;

/**
 * Unlit cigarette for the `mouth` socket (P3-019, icon_cigarette): an orange cork filter held in the left corner of the
 * mouth, white paper, a thin gold line at the join and a brown tobacco end. No ember and no smoke (GAME.md: flavour only).
 */
export function makeCigarette(): Cosmetic {
  const geo = once('cigarette', () => {
    const { r, filter, paper } = CIGARETTE;
    const cork = rgb(0xd9853a);
    const corkDark = rgb(0xa85e22);
    const gold = rgb(0xd8b45a);
    const white = rgb(0xd9d4ca);
    const tobacco = rgb(0x5c3a1f);
    const ash = rgb(0x8a7a66);
    const len = filter + paper;
    // Built along +y from the filter end (y 0) to the tip (y len), then turned onto `dir`.
    const body = new THREE.CylinderGeometry(r, r, len, 16, 24, false);
    body.translate(0, len / 2, 0);
    const piece = painted(body, (p, n) => {
      const y = p[1];
      if (n[1] > 0.5 && y > len - 1e-5) {
        // The open tip: shredded tobacco, darker in the middle.
        const rr = Math.hypot(p[0], p[2]) / r;
        return mix(tobacco, ash, 0.35 * hash2(p[0] * 9e4, p[2] * 9e4) * rr);
      }
      if (y < filter) {
        // Cork paper speckle.
        const sp = hash2(Math.round(Math.atan2(p[0], p[2]) * 20), Math.round(y * 4000));
        return mix(cork, corkDark, sp > 0.72 ? 0.7 : 0.1);
      }
      if (y < filter + 0.0004) return gold;
      return white;
    });
    const d = norm([...CIGARETTE.dir] as V3);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...d));
    piece.applyQuaternion(q);
    // Slide it along its own axis until the filter end is held between the lips: its deepest point `bite` into the fur.
    const f = haruBody();
    const pa = piece.getAttribute('position');
    const deepest = (k: number): number => {
      let w = Infinity;
      for (let i = 0; i < pa.count; i++) w = Math.min(w, f(CIGARETTE.tip[0] + pa.getX(i) + d[0] * k, CIGARETTE.tip[1] + pa.getY(i) + d[1] * k, CIGARETTE.tip[2] + pa.getZ(i) + d[2] * k));
      return w;
    };
    let k = 0.006;
    while (k > -0.01 && deepest(k - 0.0001) > -CIGARETTE.bite) k -= 0.0001;
    piece.translate(CIGARETTE.tip[0] + d[0] * k, CIGARETTE.tip[1] + d[1] * k, CIGARETTE.tip[2] + d[2] * k);
    return finish([piece], HARU_SOCKET_AT.mouth);
  });
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  return wear('cigarette', geo, mat);
}

// ---------------------------------------------------------------------------------------------------------------
// Knit scarf

/** Knit scarf (m, model frame): the wrap round the neck and the end thrown back over the left shoulder. */
export const SCARF = { z: 0.0535, width: 0.0112, thick: 0.003, ribs: 5, rib: 0.0013, endLen: 0.025, frontLen: 0.015, endW: 0.0048, fringe: 0.0034 } as const;

/**
 * Knit scarf for the `neck` socket (P3-019, icon_scarf_knit): a chunky mustard rib knit wrapped round the neck where the
 * chain sits, one end thrown back over the left shoulder onto the back (where the follow camera sees it), the other
 * hanging down the chest, both with a fringe.
 */
export function makeKnitScarf(): Cosmetic {
  const geo = once('scarfKnit', () => {
    const f = haruBody();
    const at = HARU_SOCKET_AT.neck;
    const AX = at[1];
    const knit = rgb(0xcf9c34);
    const groove = rgb(0x7a5214);
    const pieces: THREE.BufferGeometry[] = [];
    const radial = (th: number, z: number): { p: V3; n: V3 } => {
      const dir: V3 = [Math.sin(th), Math.cos(th), 0];
      const o: V3 = [0, AX, z];
      const p = add(o, dir, rayOut(f, o, dir, 0.05));
      return { p, n: normalAt(f, p) };
    };
    // The wrap: a fat rib knit tube, rows along the neck, columns round it.
    const COLS = 220;
    const ROWS = 21;
    const RIBS = 70;
    pieces.push(
      sheet(
        ROWS,
        COLS,
        (i, j) => {
          const u = i / (ROWS - 1);
          const th = (j / COLS) * Math.PI * 2;
          // The wrap's edges wave a little (a hand wound scarf, not a ring).
          const z = SCARF.z + (u - 0.5) * SCARF.width * (1 + 0.12 * Math.sin(3 * th + 0.7));
          const { p, n } = radial(th, z);
          // Rib knit: the ribs run along the scarf (round the neck), five across it; small stitch rows across them in
          // colour only. The wrap bunches up at the lower left where the outer turn crosses over, and a fold line marks
          // where it does.
          const ribT = 0.5 + 0.5 * Math.cos(2 * Math.PI * u * SCARF.ribs);
          const stitch = 0.5 + 0.5 * Math.cos(RIBS * th + 2 * Math.PI * u * SCARF.ribs);
          const da = Math.atan2(Math.sin(th - 2.3), Math.cos(th - 2.3));
          const nape = (th > Math.PI ? th - 2 * Math.PI : th) / 0.8;
          const bunch = 1 + 0.35 * Math.exp(-((da / 0.9) ** 2)) - 0.12 * Math.exp(-(nape * nape));
          const fold = Math.exp(-(((da - 0.55 * (u - 0.5)) / 0.05) ** 2));
          const body = Math.pow(Math.sin(Math.PI * u), 0.4);
          const lift = 0.0005 + SCARF.thick * bunch * body + 0.0003 * ribT * body - 0.0004 * fold * body;
          // The band leans on the fur under it: push along the fur normal, a little more radially.
          const out = norm(add(n, [Math.sin(th), Math.cos(th), 0], 0.6));
          const yarn = 0.08 * (hash2(Math.floor((RIBS * th) / (2 * Math.PI)), i) - 0.5);
          const shade = Math.min(1, 0.3 + 0.55 * ribT + 0.15 * stitch + yarn) * (1 - 0.5 * fold);
          return { p: add(p, out, lift), c: mix(groove, knit, shade) };
        },
        true,
      ),
    );
    // The two ends: thick knit strips with a fringe. One starts under the wrap at the top left and lies back along the
    // left shoulder (the follow camera sees it); the other hangs down the chest from the left of the throat, between the
    // forelegs.
    const strip = (line: Array<{ p: V3; n: V3 }>, w: number): void => {
      const N = line.length - 1;
      const W = 9;
      const endAt = (k: number, v: number): { p: V3; n: V3 } => {
        const { p, n } = line[k]!;
        const tan = norm(sub(line[Math.min(N, k + 1)]!.p, line[Math.max(0, k - 1)]!.p));
        const across = norm(cross(n, tan));
        const q = toSurface(f, add(p, across, v * w), 6);
        return { p: q, n: normalAt(f, q) };
      };
      pieces.push(
        sheet(N + 1, W, (k, i) => {
          const s = k / N;
          const v = (i / (W - 1)) * 2 - 1;
          const { p, n } = endAt(k, v);
          const ribT = 0.5 + 0.5 * Math.cos((2 * Math.PI * (v * w)) / SCARF.rib);
          const h = 0.0008 + (0.0019 + 0.0004 * ribT) * Math.sqrt(Math.max(0, 1 - v * v)) + 0.0006 * (1 - s);
          return { p: clearOut(f, add(p, n, h), n, h * 0.9), c: mix(groove, knit, 0.3 + 0.7 * ribT) };
        }),
      );
      // Fringe: short yarn tassels off the end, lying on the fur.
      const along = norm(sub(line[N]!.p, line[N - 1]!.p));
      for (let t = 0; t < 6; t++) {
        const v = -0.8 + (1.6 * t) / 5;
        const { p, n } = endAt(N, v);
        const g = new THREE.CylinderGeometry(0.00045, 0.0003, SCARF.fringe, 5, 1);
        g.translate(0, SCARF.fringe / 2, 0);
        const fan = norm(add(along, cross(n, along), v * 0.25));
        g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...fan)));
        const tip = add(p, fan, SCARF.fringe);
        const lift = Math.max(0.0011, 0.0011 - fAt(f, tip));
        g.translate(...add(p, n, lift));
        pieces.push(painted(g, () => mix(groove, knit, 0.8)));
      }
    };
    const N = 14;
    const back: Array<{ p: V3; n: V3 }> = [];
    for (let k = 0; k <= N; k++) back.push(radial(0.42 + 0.62 * (k / N), SCARF.z - 0.001 - SCARF.endLen * (k / N)));
    strip(back, SCARF.endW);
    // The chest end: marched down the fur from under the wrap's lower left, heading down and a little forward.
    const front: Array<{ p: V3; n: V3 }> = [];
    let q = radial(2.75, SCARF.z + 0.0015).p;
    const down: V3 = norm([0.1, -1, 0.35]);
    for (let k = 0; k <= 10; k++) {
      const n = normalAt(f, q);
      front.push({ p: q, n });
      const d = norm(sub(down, [n[0] * dot(down, n), n[1] * dot(down, n), n[2] * dot(down, n)]));
      q = toSurface(f, add(q, d, SCARF.frontLen / 10), 6);
    }
    strip(front, SCARF.endW * 0.9);
    return finish(pieces, at, f);
  });
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  return wear('scarfKnit', geo, mat);
}
