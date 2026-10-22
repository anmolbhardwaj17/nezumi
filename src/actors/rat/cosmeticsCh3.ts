import * as THREE from 'three';
import type { Cosmetic } from './ratModel';
import { TORSO_SOCKETS } from './ratShape';
import type { Sdf } from './sdf';
import { RAT_LIFT } from './skeleton';
import {
  add,
  cross,
  dot,
  finish,
  haruBody,
  hash2,
  lerpTable,
  mix,
  norm,
  normalAt,
  once,
  painted,
  rayOut,
  rgb,
  sheet,
  SKULL_C,
  smooth01,
  sub,
  toSurface,
  wear,
  type V3,
} from './cosmeticsCh2';

/**
 * Chapter 3 cosmetics (P4-016): the eye patch (eyes, M23), the leather vest (body, M27) and the mini haori (body, M30).
 * Cut for Haru like the Chapter 2 pieces (cosmeticsCh2.ts): built in the model frame on Haru's own body field and moved
 * into the socket frame, one mesh with vertex colours each (one draw call), geometry built once per session and cloned
 * per wearer. Clearance is unit tested in cosmeticsCh3.test.ts (no vertex deeper than 2 mm in the fur, nothing within
 * 1 mm of an ear, the patch over the whole right eye and clear of its brow, the cloth clear of the front legs at rest).
 */

/**
 * Haru's left eye (model frame, `RatModel.landmarks.eye`, `eyeR`, `eyeFrame`: forward, up, out); the right eye mirrors x.
 * cosmeticsCh3.test.ts checks these against a built RatModel.
 */
export const HARU_EYE = {
  c: [0.012442, 0.060522, 0.102505] as V3,
  r: 0.0058,
  f: [-0.285626, 0, 0.958341] as V3,
  u: [-0.425732, 0.895909, -0.126886] as V3,
  a: [0.858586, 0.444238, 0.255895] as V3,
} as const;

/** Haru's eyes and body socket points in the model (lifted) frame (the test checks them against a built RatModel). */
export const HARU_SOCKET_AT3 = {
  eyes: [0, HARU_EYE.c[1], HARU_EYE.c[2]] as V3,
  body: [TORSO_SOCKETS.body[0], TORSO_SOCKETS.body[1] + RAT_LIFT, TORSO_SOCKETS.body[2]] as V3,
};

const mirror = (v: V3): V3 => [-v[0], v[1], v[2]];

// ---------------------------------------------------------------------------------------------------------------
// Eye patch

/**
 * The eye patch cut (P4-016, icon_eye_patch): a domed black leather patch over one of Haru's eyes (`side`) and its brow
 * tuft, a strap from its back edge under that ear, round the nape, under the other ear, up behind the open eye, over its
 * brow and down across the forehead onto the patch's front edge, riveted at both ends, with a brass buckle on the open
 * eye's temple. Strap headings are measured toward the open eye's side. The patch's outline is a superellipse in the eye's (forward, up) plane, its half sizes in eye radii.
 */
export const EYE_PATCH = {
  /**
   * The patched eye: -1 the rat's right (-x), the side the wardrobe preview shows (lab views show the left: the lab's
   * `three_quarter_right` and `head_right` views look at this side); 1 would put it on the left.
   */
  side: -1 as 1 | -1,
  /** Half sizes (eye radii): forward, back, up, down; superellipse power. */
  front: 1.42,
  back: 1.32,
  up: 1.68,
  down: 1.22,
  power: 2.4,
  /** The cover field round the eye ball: the ball's radius plus this, blended into the fur over `blend` (m). */
  ballGap: 0.0005,
  blend: 0.0016,
  /** Lift off the cover field (m): at the middle, at the rim, and the extra at the top rim over the brow tuft. */
  liftMid: 0.0011,
  liftRim: 0.0002,
  liftBrow: 0.0011,
  /** The strap's centre line: elevation (deg) round `SKULL_C` by heading (deg; 0 straight ahead, 90 the rat's left). */
  strapLine: [
    [-40, 8],
    [-20, 13],
    [-8, 24],
    [0, 33],
    [12, 42],
    [25, 46],
    [40, 44],
    [55, 37],
    [72, 26],
    [90, 15],
    [105, 11],
    [125, 10],
    [150, 13],
    [180, 21],
    [210, 13],
    [235, 10],
    [255, 11],
    [275, 13],
    [295, 13],
    [330, 13],
  ] as ReadonlyArray<readonly [number, number]>,
  /** Strap half width, lift and thickness (m); where it stops on the patch (patch radius 0..1, the rivet). */
  strapHalf: 0.00165,
  strapLift: 0.0003,
  strapThick: 0.00035,
  strapEnd: 0.66,
  /** The buckle's heading on the strap (deg), its outer size along and across the strap (m), its bar width. */
  buckleAt: 74,
  buckle: [0.0034, 0.0047, 0.00055] as V3,
  leather: 0x1c1714,
  brass: 0xc29a48,
  stitch: 0x7d6a4c,
} as const;

/** Polynomial smooth minimum (k in metres). */
function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
}

interface PatchFrame {
  c: V3;
  f: V3;
  u: V3;
  a: V3;
  R: number;
}

/** The patched eye's frame (`EYE_PATCH.side`; the strap headings mirror with it). */
function patchEye(): PatchFrame {
  const m = (v: V3): V3 => (EYE_PATCH.side === 1 ? [...v] : mirror(v));
  return { c: m(HARU_EYE.c), f: m(HARU_EYE.f), u: m(HARU_EYE.u), a: m(HARU_EYE.a), R: HARU_EYE.r };
}

/** The field the patch and the strap lie on: the fur, with the right eye ball (plus a gap) blended into it. */
function coverField(fur: Sdf, E: PatchFrame): Sdf {
  const rb = E.R * 1.05 + EYE_PATCH.ballGap;
  const [cx, cy, cz] = E.c;
  return (x, y, z) => smin(fur(x, y, z), Math.hypot(x - cx, y - cy, z - cz) - rb, EYE_PATCH.blend);
}

/** The patch outline's half size along direction theta (0 forward, pi/2 up) in metres, and the unit superellipse point. */
function patchShape(theta: number, R: number): [number, number] {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const e = 2 / EYE_PATCH.power;
  const x = Math.sign(c) * Math.pow(Math.abs(c), e) * (c >= 0 ? EYE_PATCH.front : EYE_PATCH.back) * R;
  const y = Math.sign(s) * Math.pow(Math.abs(s), e) * (s >= 0 ? EYE_PATCH.up : EYE_PATCH.down) * R;
  return [x, y];
}

/** Patch coordinates (rho 0..1 out to the rim, theta) of a point near the eye, from its forward and up offsets. */
function patchCoords(p: V3, E: PatchFrame): { rho: number; theta: number } {
  const d = sub(p, E.c);
  // Points well behind the patch's plane (the other side of the head) are never on it.
  if (dot(d, E.a) < -0.004) return { rho: Infinity, theta: 0 };
  const x = dot(d, E.f);
  const y = dot(d, E.u);
  const theta = Math.atan2(y, x);
  const [ex, ey] = patchShape(theta, E.R);
  const rim = Math.hypot(ex, ey) || 1e-9;
  return { rho: Math.hypot(x, y) / rim, theta };
}

/** How far the patch stands off the cover field at (rho, theta). */
function patchLift(rho: number, theta: number): number {
  const top = smooth01(0.1, 0.65, Math.sin(theta));
  const rim = EYE_PATCH.liftRim + EYE_PATCH.liftBrow * top;
  const t = Math.min(1, rho);
  return rim + (EYE_PATCH.liftMid + EYE_PATCH.liftBrow * top * 0.5 - rim) * (1 - t * t);
}

/** Where a line from `o` along `-dir` first meets the field `g` (o outside). */
function castIn(g: Sdf, o: V3, dir: V3, max = 0.03): V3 {
  let lo = 0;
  let hi = max;
  for (let s = 0.0004; s <= max; s += 0.0004) {
    if (g(o[0] - dir[0] * s, o[1] - dir[1] * s, o[2] - dir[2] * s) < 0) {
      hi = s;
      lo = s - 0.0004;
      break;
    }
  }
  for (let i = 0; i < 22; i++) {
    const m = (lo + hi) / 2;
    if (g(o[0] - dir[0] * m, o[1] - dir[1] * m, o[2] - dir[2] * m) >= 0) lo = m;
    else hi = m;
  }
  return add(o, dir, -hi);
}

/** Moves `p` out along `n` until it is at least `min` off the field (plain steps). */
function pushOut(f: Sdf, p: V3, n: V3, min: number, step = 0.00005): V3 {
  let q = p;
  for (let i = 0; i < 80 && f(q[0], q[1], q[2]) < min; i++) q = add(q, n, step);
  return q;
}

function eyePatchGeometry(): THREE.BufferGeometry {
  const fur = haruBody();
  const E = patchEye();
  const g = coverField(fur, E);
  const leather = rgb(EYE_PATCH.leather);
  const brass = rgb(EYE_PATCH.brass);
  const stitch = rgb(EYE_PATCH.stitch);
  const dark = rgb(0x0d0b0a);
  const pieces: THREE.BufferGeometry[] = [];

  // The patch: rings out from the middle of the eye to the rim, laid on the cover field and lifted into a dome.
  const RINGS = 22;
  const SEGS = 72;
  const patchPoint = (rho: number, theta: number): V3 => {
    const [ex, ey] = patchShape(theta, E.R);
    const o = add(add(add(E.c, E.f, ex * rho), E.u, ey * rho), E.a, 0.014);
    const hit = castIn(g, o, E.a);
    const n = normalAt(g, hit);
    const lift = patchLift(rho, theta);
    return pushOut(fur, add(hit, n, lift), n, Math.min(lift, 0.0002));
  };
  pieces.push(
    sheet(
      RINGS + 1,
      SEGS,
      (i, j) => {
        const rho = i / RINGS;
        const theta = (j / SEGS) * Math.PI * 2;
        // Black leather, a little lighter toward the middle (the dome's sheen), a darker rolled rim, a stitched ring.
        let c = mix(leather, rgb(0x2a231e), 0.35 * (1 - rho * rho));
        const dash = ((theta / (Math.PI * 2)) * 46) % 1;
        if (rho > 0.8 && rho < 0.87 && dash < 0.55) c = mix(c, stitch, 0.75);
        if (rho > 0.93) c = mix(c, dark, 0.6);
        c = mix(c, dark, 0.12 * hash2(rho * 13.1, theta * 7.7));
        return { p: patchPoint(rho, theta), c };
      },
      true,
    ),
  );

  // The strap: its centre line round the head on the cover field, trimmed where it reaches `strapEnd` on the patch.
  const N = 260;
  const phi0 = EYE_PATCH.strapLine[0]![0];
  const phi1 = EYE_PATCH.strapLine[EYE_PATCH.strapLine.length - 1]![0];
  let line: V3[] = [];
  for (let k = 0; k <= N; k++) {
    const phi = phi0 + ((phi1 - phi0) * k) / N;
    const e = (lerpTable(EYE_PATCH.strapLine, phi) * Math.PI) / 180;
    // Headings in the table are toward the open eye's side; the patched side is the other.
    const a = (-EYE_PATCH.side * phi * Math.PI) / 180;
    const dir: V3 = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
    line.push(add(SKULL_C, dir, rayOut(g, SKULL_C, dir)));
  }
  for (let pass = 0; pass < 6; pass++) {
    line = line.map((q, k) => {
      if (k === 0 || k === N) return q;
      const a = line[k - 1]!;
      const c = line[k + 1]!;
      return toSurface(g, [(a[0] + 2 * q[0] + c[0]) / 4, (a[1] + 2 * q[1] + c[1]) / 4, (a[2] + 2 * q[2] + c[2]) / 4]);
    });
  }
  // Trim: from the back of the head both ways until the line is `strapEnd` into the patch.
  const rhoAt = (q: V3): number => patchCoords(q, E).rho;
  let k0 = Math.round(N / 2);
  while (k0 > 0 && rhoAt(line[k0]!) > EYE_PATCH.strapEnd) k0--;
  let k1 = Math.round(N / 2);
  while (k1 < N && rhoAt(line[k1]!) > EYE_PATCH.strapEnd) k1++;
  line = line.slice(k0, k1 + 1);
  const M = line.length;
  const frames = line.map((p, k) => {
    const n = normalAt(g, p);
    const t = norm(sub(line[Math.min(M - 1, k + 1)]!, line[Math.max(0, k - 1)]!));
    const b = norm(cross(n, t));
    return { p, n, t, b };
  });
  /** The strap's height off the cover field at a point: on the patch it rides over it. */
  const rideLift = (q: V3, base: number): number => {
    const pc = patchCoords(q, E);
    if (pc.rho >= 1.06) return base;
    const over = patchLift(Math.min(1, pc.rho), pc.theta) + 0.00012;
    // Over the rim the strap climbs onto the patch smoothly (the last 6 % outside the rim).
    const w = 1 - smooth01(0.98, 1.06, pc.rho);
    return Math.max(base, base + (over - base) * w);
  };
  const ROWS = 7;
  const strapLift: number[] = [];
  pieces.push(
    sheet(M, ROWS, (k, i) => {
      const F = frames[k]!;
      const v = (i / (ROWS - 1)) * 2 - 1;
      const q = toSurface(g, add(F.p, F.b, v * EYE_PATCH.strapHalf), 6);
      const n = normalAt(g, q);
      const h = rideLift(q, EYE_PATCH.strapLift) + EYE_PATCH.strapThick * Math.sqrt(Math.max(0, 1 - v * v));
      if (i === (ROWS - 1) / 2) strapLift[k] = h;
      // Darker edges, a faint stitch line along each side.
      let c = mix(leather, dark, smooth01(0.7, 1, Math.abs(v)) * 0.55);
      if (Math.abs(v) > 0.5 && Math.abs(v) < 0.75) c = mix(c, stitch, 0.25);
      return { p: pushOut(fur, add(q, n, h), n, 0.0002), c };
    }),
  );

  // Rivets at both ends of the strap, on top of it.
  for (const k of [1, M - 2]) {
    const F = frames[k]!;
    const r = new THREE.SphereGeometry(1, 10, 6);
    r.scale(0.00078, 0.00078, 0.00042);
    const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(...F.t), new THREE.Vector3(...F.b), new THREE.Vector3(...F.n));
    m.setPosition(...add(F.p, F.n, strapLift[k]! + 0.0001));
    r.applyMatrix4(m);
    pieces.push(painted(r, (_p, nn) => mix(brass, rgb(0xf0d48a), Math.max(0, dot(nn, F.n)) * 0.35)));
  }

  // The buckle on the left temple: a brass rectangle frame and its prong, lying on the strap.
  let kb = 0;
  let best = Infinity;
  for (let k = 0; k < M; k++) {
    const p = frames[k]!.p;
    const head = (-EYE_PATCH.side * Math.atan2(p[0] - SKULL_C[0], p[2] - SKULL_C[2]) * 180) / Math.PI;
    const d = Math.abs(head - EYE_PATCH.buckleAt);
    if (d < best) {
      best = d;
      kb = k;
    }
  }
  const B = frames[kb]!;
  const [bl, bw, bar] = EYE_PATCH.buckle;
  const bh = 0.00045;
  const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(...B.t), new THREE.Vector3(...B.b), new THREE.Vector3(...B.n));
  basis.setPosition(...add(B.p, B.n, (strapLift[kb] ?? EYE_PATCH.strapLift) + bh / 2 + 0.00008));
  const box = (sx: number, sy: number, x: number, y: number): void => {
    const q = new THREE.BoxGeometry(sx, sy, bh);
    q.translate(x, y, 0);
    q.applyMatrix4(basis);
    pieces.push(painted(q, (_p, nn) => mix(brass, rgb(0xf0d48a), Math.max(0, dot(nn, B.n)) * 0.4)));
  };
  box(bar, bw, -(bl - bar) / 2, 0);
  box(bar, bw, (bl - bar) / 2, 0);
  box(bl, bar, 0, -(bw - bar) / 2);
  box(bl, bar, 0, (bw - bar) / 2);
  box(bl * 0.9, bar * 0.55, 0.0002, 0);

  return finish(pieces, HARU_SOCKET_AT3.eyes, fur);
}

/** Eye patch for the `eyes` socket (P4-016, icon_eye_patch; cut in `EYE_PATCH`). */
export function makeEyePatch(): Cosmetic {
  const geo = once('eyePatch', eyePatchGeometry);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.15, side: THREE.DoubleSide });
  // Skinned (RatModel.skinCosmetic): the strap under the ears and round the nape lies where the head meets the neck, and
  // rigid on the skull it sank into the neck as soon as the head turned.
  return { ...wear('eyePatch', geo, mat), skin: true };
}

// ---------------------------------------------------------------------------------------------------------------
// Cloth on the torso (vest, mini haori): sheets over (z, angle round the torso axis), angle 0 on the spine, + toward the
// rat's left, pi under the belly. The axis is the body socket's (TORSO_SOCKETS.body), so the build scale grows the cloth
// about the same line as the fur.

const AXIS_Y = HARU_SOCKET_AT3.body[1];

/** Distance from the axis point (0, AXIS_Y, z) out along angle `a` to the fur. */
function torsoR(f: Sdf, z: number, a: number): number {
  const sx = Math.sin(a);
  const sy = Math.cos(a);
  let lo = 0;
  let hi = 0.06;
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2;
    if (f(sx * m, AXIS_Y + sy * m, z) < 0) lo = m;
    else hi = m;
  }
  return lo;
}

/** A point `lift` off the fur at (z, a), pushed further out along the ray until it is at least 0.85 lift clear. */
function onTorso(f: Sdf, z: number, a: number, lift: number): V3 {
  const r = torsoR(f, z, a) + lift;
  const d: V3 = [Math.sin(a), Math.cos(a), 0];
  return pushOut(f, [d[0] * r, AXIS_Y + d[1] * r, z], d, lift * 0.85, 0.0001);
}

/**
 * Leather vest cut (P4-016, icon_leather_vest). It covers the back and flanks from the waist (`hem`) to the base of the
 * neck (`collar`), down to `side` rad from the spine over the ribs and the front legs; in front of the legs the two front
 * panels reach down round the chest to `chest` rad, leaving a V open on the breastbone, three brass buttons down the left
 * panel's edge. A red lining shows under the edges; flap pockets on both flanks.
 */
export const LEATHER_VEST = {
  hem: -0.027,
  collar: 0.0488,
  side: 2.0,
  chest: 2.62,
  /** The front panels drop from `side` to `chest` between these z (m). */
  panelZ: [0.0375, 0.0472] as const,
  lift: 0.001,
  edgeLift: 0.0007,
  lining: 0.00045,
  leather: 0x241b16,
  lining_c: 0x7a201b,
  brass: 0xc29a48,
} as const;

function vestGeometry(): THREE.BufferGeometry {
  const f = haruBody();
  const V = LEATHER_VEST;
  const leather = rgb(V.leather);
  const seam = rgb(0x0f0b09);
  const edge = rgb(0x3a2c22);
  const lining = rgb(V.lining_c);
  const brass = rgb(V.brass);
  const pieces: THREE.BufferGeometry[] = [];
  const A = (z: number): number => V.side + (V.chest - V.side) * smooth01(V.panelZ[0], V.panelZ[1], z);
  const zOf = (u: number, v: number): number => {
    const zb = V.hem - 0.0025 * u * u;
    const zf = V.collar - 0.0012 * u * u;
    return zb + (zf - zb) * v;
  };
  const liftOf = (u: number, z: number): number => {
    const collar = smooth01(V.collar - 0.0045, V.collar - 0.0025, z);
    return V.lift + V.edgeLift * Math.pow(Math.abs(u), 3) + 0.00045 * collar;
  };
  const NV = 64;
  const NU = 96;
  for (const layer of ['lining', 'outer'] as const) {
    pieces.push(
      sheet(NV + 1, NU + 1, (i, j) => {
        // The lining stops a little inside every edge, so it shows only from under the cloth, never as a line on the edge.
        const inset = layer === 'lining' ? 0.96 : 1;
        const v = (1 - inset) / 2 + (i / NV) * inset;
        const u = ((j / NU) * 2 - 1) * inset;
        const z = zOf(u, v);
        const a = u * A(z);
        const lift = liftOf(u, z) - (layer === 'lining' ? V.lining : 0);
        const p = onTorso(f, z, a, lift);
        if (layer === 'lining') return { p, c: lining };
        // Leather: grain speckle, a seam down the spine and down each side, a yoke seam over the shoulders, the rolled
        // collar and the edges a shade lighter (worn), a stitch line inside every edge.
        let c = mix(leather, rgb(0x2f241d), hash2(i * 0.37, j * 0.61) * 0.5);
        const near = (x: number, w: number): number => 1 - smooth01(w * 0.5, w, Math.abs(x));
        const s = a * 0.02;
        c = mix(c, seam, 0.8 * Math.max(near(s, 0.0007), near(Math.abs(s) - 0.026, 0.0007), near(z - 0.031, 0.0006) * (Math.abs(u) < 0.75 ? 1 : 0)));
        const toEdge = Math.min(1 - Math.abs(u), v * 6, (1 - v) * 9);
        c = mix(c, edge, (1 - smooth01(0, 0.06, toEdge)) * 0.8);
        if (toEdge > 0.06 && toEdge < 0.085) c = mix(c, rgb(0x6b5440), 0.22);
        return { p, c };
      }),
    );
  }
  // Flap pockets on each flank: a small leather flap standing on the vest, a darker shadow line under it and a brass stud.
  for (const sgn of [1, -1]) {
    const a0 = 1.3;
    const a1 = 1.66;
    const z0 = -0.0125;
    const z1 = -0.003;
    const RW = 8;
    const CW = 12;
    pieces.push(
      sheet(RW + 1, CW + 1, (i, j) => {
        const w = i / RW;
        const h = j / CW;
        // The flap's lower edge is cut in a shallow point at its middle.
        const z = z0 + (z1 - z0) * w;
        const point = 0.06 * (1 - Math.abs(w * 2 - 1));
        const a = sgn * (a0 + (a1 + point - a0) * h);
        const p = onTorso(f, z, a, liftOf(a / A(z), z) + 0.0004 + 0.0002 * h);
        const c = h > 0.88 || w < 0.06 || w > 0.94 ? mix(leather, edge, 0.7) : mix(leather, rgb(0x2f241d), 0.4);
        return { p, c };
      }),
    );
    const zs = (z0 + z1) / 2;
    const as = sgn * (a1 + 0.06 - 0.05);
    const stud = new THREE.SphereGeometry(1, 10, 6);
    stud.scale(0.0006, 0.0006, 0.00035);
    const pos = onTorso(f, zs, as, liftOf(as / A(zs), zs) + 0.0008);
    const n: V3 = [Math.sin(as), Math.cos(as), 0];
    const m = new THREE.Matrix4().lookAt(new THREE.Vector3(...n), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 1));
    m.setPosition(...pos);
    stud.applyMatrix4(m);
    pieces.push(painted(stud, () => brass));
  }
  // Three brass buttons down the left front panel, just inside its edge.
  for (const z of [0.0398, 0.0432, 0.0466]) {
    const a = 0.9 * A(z);
    const lift = liftOf(0.9, z) + 0.0005;
    const pos = onTorso(f, z, a, lift);
    const n = normalAt(f, pos);
    const b = new THREE.SphereGeometry(1, 12, 8);
    b.scale(0.00105, 0.00105, 0.00055);
    const m = new THREE.Matrix4().lookAt(new THREE.Vector3(...n), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0));
    m.setPosition(...pos);
    b.applyMatrix4(m);
    pieces.push(painted(b, (_p, nn) => mix(brass, rgb(0xf3d995), Math.max(0, dot(nn, n)) * 0.45)));
  }
  return finish(pieces, HARU_SOCKET_AT3.body, f);
}

/** Leather vest for the `body` socket (P4-016, icon_leather_vest; cut in `LEATHER_VEST`). */
export function makeLeatherVest(): Cosmetic {
  const geo = once('leatherVest', vestGeometry);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.1, side: THREE.DoubleSide });
  // Skinned to the rat (RatModel.skinCosmetic): it bends with the chest and the shoulders instead of sinking into them.
  return { ...wear('leatherVest', geo, mat), skin: true };
}

/**
 * Mini haori cut (P4-016, icon_haori_mini): Tetsu's haori (`makeHaori`) cut short for Haru. Black silk with a faint woven
 * lattice over the back from the collar (`collar`) to a hem over the haunches (`hem`), hanging to `arc` rad either side of
 * the spine and standing off the flanks toward its lower edge, a red lining under it, turned out at the collar with a gold
 * edge, and two wide short sleeves hanging off the shoulders (red inside, a gold hem).
 */
export const HAORI_MINI = {
  hem: -0.057,
  collar: 0.0476,
  arc: 1.9,
  lift: 0.0012,
  flare: 0.0022,
  lining: 0.0005,
  /** Sleeves: where they hang from (angle off the spine, z span), how far they drop and flare out (m). */
  sleeveA: 1.72,
  sleeveZ: [0.012, 0.042] as const,
  sleeveDrop: 0.0135,
  sleeveFlare: 0.0032,
  black: 0x18161c,
  weave: 0x29262e,
  red: 0x8e2420,
  gold: 0xb58a3a,
} as const;

/** Gives a piece its `skinAt` attribute (RatModel.skinCosmetic): the vertex itself, or the point `at(n)` (model frame). */
function anchored(g: THREE.BufferGeometry, at?: (n: number) => V3): THREE.BufferGeometry {
  const pa = g.getAttribute('position');
  const out = new Float32Array(pa.count * 3);
  for (let n = 0; n < pa.count; n++) {
    const q = at ? at(n) : ([pa.getX(n), pa.getY(n), pa.getZ(n)] as V3);
    out.set(q, n * 3);
  }
  g.setAttribute('skinAt', new THREE.BufferAttribute(out, 3));
  return g;
}

/** `finish` moves positions into the socket frame; this moves `skinAt` the same way. */
function anchorToSocket(g: THREE.BufferGeometry, at: V3): THREE.BufferGeometry {
  const a = g.getAttribute('skinAt');
  for (let n = 0; n < a.count; n++) a.setXYZ(n, a.getX(n) - at[0], a.getY(n) - at[1], a.getZ(n) - at[2]);
  return g;
}

function haoriMiniGeometry(): THREE.BufferGeometry {
  const f = haruBody();
  const H = HAORI_MINI;
  const black = rgb(H.black);
  const weave = rgb(H.weave);
  const red = rgb(H.red);
  const gold = rgb(H.gold);
  const band = rgb(0x0c0b0e);
  const pieces: THREE.BufferGeometry[] = [];
  const zOf = (u: number, v: number): number => {
    // The back hem hangs a little longer over the spine, the collar curves back a touch on the sides.
    const zb = H.hem - 0.003 * (1 - u * u);
    const zf = H.collar - 0.0015 * u * u;
    return zb + (zf - zb) * v;
  };
  const liftOf = (u: number, v: number): number => H.lift + H.flare * Math.pow(Math.abs(u), 2.5) + 0.0009 * Math.pow(1 - v, 4);
  const NV = 64;
  const NU = 88;
  for (const layer of ['lining', 'outer'] as const) {
    pieces.push(
      anchored(sheet(NV + 1, NU + 1, (i, j) => {
        // The lining stops a little inside every edge (seen only from under the cloth).
        const inset = layer === 'lining' ? 0.965 : 1;
        const v = (1 - inset) / 2 + (i / NV) * inset;
        const u = ((j / NU) * 2 - 1) * inset;
        const z = zOf(u, v);
        const a = u * H.arc;
        const lift = liftOf(u, v) - (layer === 'lining' ? H.lining : 0);
        const p = onTorso(f, z, a, lift);
        if (layer === 'lining') return { p, c: red };
        // A faint woven lattice (diamonds on a staggered grid, like the tea bag haori's print but tone on tone).
        const r = torsoR(f, z, a);
        const s = a * r;
        const cell = 0.0062;
        const row = Math.floor((z + 1) / cell);
        const du = ((((s + (row % 2) * cell * 0.5) / cell) % 1) + 1) % 1 - 0.5;
        const dv = ((((z + 1) / cell) % 1) + 1) % 1 - 0.5;
        const lattice = 1 - smooth01(0.3, 0.42, Math.abs(du) + Math.abs(dv));
        let c = mix(black, weave, lattice * 0.38);
        // The collar band round the neck end: the red lining turned out over the black, a gold edge behind it; a thin
        // gold line inside the hem and the lower edges.
        const collar = smooth01(0.9, 0.915, v);
        c = mix(c, red, collar);
        if (v > 0.885 && v < 0.905) c = gold;
        const toEdge = Math.min(1 - Math.abs(u), v * 4);
        if (toEdge > 0.012 && toEdge < 0.03) c = mix(c, gold, 0.85);
        return { p, c };
      })),
    );
  }
  // Sleeves: each hangs from the shoulder as a wide flat bag, the outer face black with the lattice, the inner red, open
  // at the bottom with a gold hem; the back lower corner rounded like a real haori sleeve.
  for (const sgn of [1, -1]) {
    const SZ = 28;
    const SD = 18;
    const [za, zb] = H.sleeveZ;
    const top = (z: number): V3 => onTorso(f, z, sgn * H.sleeveA, liftOf(H.sleeveA / H.arc, 0.6) + 0.0004);
    for (const layer of ['inner', 'outer'] as const) {
      const seam: V3[] = [];
      const g = sheet(SD + 1, SZ + 1, (i, j) => {
          // The red inner face starts a little under the shoulder seam, so it never shows along the top edge.
          const d = layer === 'inner' ? 0.08 + (i / SD) * 0.92 : i / SD;
          const w = j / SZ;
          const z = za + (zb - za) * w;
          const p0 = top(z);
          // Rounded back corner: the drop shortens toward the back end.
          const corner = 1 - 0.35 * Math.pow(1 - smooth01(0, 0.35, w), 2);
          const drop = H.sleeveDrop * corner * d;
          const out = H.sleeveFlare * d * d + (layer === 'outer' ? 0.0005 : 0) + 0.0004 * Math.sin(Math.PI * w) * d;
          let p: V3 = [p0[0] + sgn * out, p0[1] - drop, p0[2]];
          p = pushOut(f, p, [sgn, 0, 0], 0.0009 + (layer === 'outer' ? 0.0005 : 0));
          seam.push(p0);
          if (layer === 'inner') return { p, c: red };
          let c = black;
          if (d > 0.9) c = gold;
          else if (d > 0.84) c = band;
          return { p, c: mix(c, weave, 0.15 * hash2(i, j)) };
        });
      // The whole sleeve hangs from its seam: every vertex is skinned like the shoulder it hangs from.
      pieces.push(anchored(g, (n) => seam[n]!));
    }
  }
  return anchorToSocket(finish(pieces, HARU_SOCKET_AT3.body, f), HARU_SOCKET_AT3.body);
}

/** Mini haori for the `body` socket (P4-016, icon_haori_mini; cut in `HAORI_MINI`). */
export function makeHaoriMini(): Cosmetic {
  const geo = once('haoriMini', haoriMiniGeometry);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, side: THREE.DoubleSide });
  // Skinned to the rat (RatModel.skinCosmetic); each sleeve takes the weights of its shoulder seam (`skinAt`).
  return { ...wear('haoriMini', geo, mat), skin: true };
}
