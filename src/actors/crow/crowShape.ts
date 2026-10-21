import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * The crow's body built in code (P4-006): smooth lofted parts (body, head, a heavy arched beak, eyes, spread wings of three
 * panels each with splayed primaries, folded wings for perching, a seven feather tail fan, legs with toes and claws), every
 * vertex weighted to one bone, merged into one geometry. Real scale at look scale 1: about 0.55 m beak to tail, a 1.0 m
 * wing span. The model faces +z, y up, x is its left; the body centre is the origin and the soles are at `CROW_FOOT_Y`.
 *
 * Group 0 is feathers, beak, legs and eyes (one draw); Karasu's trinkets (the silver leg ring and the bottle cap of his
 * necklace) are group 1 (a second, metal material).
 */
export type V3 = [number, number, number];

export const CROW_BONES = ['root', 'body', 'head', 'wingL0', 'wingL1', 'wingL2', 'wingR0', 'wingR1', 'wingR2', 'foldL', 'foldR', 'tail', 'legL', 'legR'] as const;
export type CrowBone = (typeof CROW_BONES)[number];
const B = (n: CrowBone): number => CROW_BONES.indexOf(n);

/** Rest (bind) positions of the bones, model space. */
export const CROW_BIND: Record<CrowBone, V3> = {
  root: [0, 0, 0],
  body: [0, 0, 0],
  head: [0, 0.045, 0.112],
  wingL0: [0.045, 0.036, 0.04],
  wingL1: [0.178, 0.036, 0.04],
  wingL2: [0.305, 0.036, 0.035],
  wingR0: [-0.045, 0.036, 0.04],
  wingR1: [-0.178, 0.036, 0.04],
  wingR2: [-0.305, 0.036, 0.035],
  foldL: [0.04, 0.03, 0.05],
  foldR: [-0.04, 0.03, 0.05],
  tail: [0, 0.012, -0.12],
  legL: [0.022, -0.035, -0.006],
  legR: [-0.022, -0.035, -0.006],
};

/** The soles below the body centre (m, look scale 1): a perched crow stands its origin this far over the perch. */
export const CROW_FOOT_Y = -0.109;

/** The look: a plain crow or Karasu (bigger; half lidded eyes, a shaggy throat, a silver leg ring, a bottle cap necklace). */
export type CrowLook = 'crow' | 'karasu';

const COL = {
  back: 0x14161d,
  belly: 0x17171b,
  wing: 0x13151b,
  primary: 0x1a191d,
  tail: 0x15161b,
  beak: 0x1e1e21,
  leg: 0x202024,
  eye: 0x2a1910,
  glint: 0xeeeeee,
  twine: 0x8a6a46,
  silver: 0xc9ced6,
  capRim: 0xb9bdc4,
  capRed: 0xc23028,
  capBone: 0xe8e0d0,
} as const;

interface Part {
  geo: THREE.BufferGeometry;
  bone: number;
  color: number | ((p: THREE.Vector3) => number);
  group: 0 | 1;
}

/**
 * A closed tube through `rings` (each the same point count, a loop). Ends are capped by a fan to the ring's centre, or
 * pinched to `tip` points. The winding is made outward (signed volume), the normals smooth.
 */
export function ringTube(rings: readonly V3[][], o: { tipStart?: V3; tipEnd?: V3 } = {}): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const m = (rings[0] as V3[]).length;
  for (const r of rings) for (const p of r) pos.push(p[0], p[1], p[2]);
  for (let i = 0; i + 1 < rings.length; i++) {
    for (let j = 0; j < m; j++) {
      const a = i * m + j;
      const b = i * m + ((j + 1) % m);
      const c = (i + 1) * m + ((j + 1) % m);
      const d = (i + 1) * m + j;
      idx.push(a, b, c, a, c, d);
    }
  }
  // The two ends wind opposite ways (each faces away from the tube), matching the side quads.
  const cap = (ring: number, tip: V3 | undefined, end: boolean): void => {
    const r = rings[ring] as V3[];
    const c: V3 = tip ?? [r.reduce((s, p) => s + p[0], 0) / m, r.reduce((s, p) => s + p[1], 0) / m, r.reduce((s, p) => s + p[2], 0) / m];
    const ci = pos.length / 3;
    pos.push(c[0], c[1], c[2]);
    for (let j = 0; j < m; j++) {
      const a = ring * m + j;
      const b = ring * m + ((j + 1) % m);
      if (end) idx.push(ci, a, b);
      else idx.push(ci, b, a);
    }
  };
  cap(0, o.tipStart, false);
  cap(rings.length - 1, o.tipEnd, true);
  // Outward winding: a closed mesh has a positive signed volume.
  let vol = 0;
  for (let k = 0; k < idx.length; k += 3) {
    const a = (idx[k] as number) * 3;
    const b = (idx[k + 1] as number) * 3;
    const c = (idx[k + 2] as number) * 3;
    const [ax, ay, az] = [pos[a] as number, pos[a + 1] as number, pos[a + 2] as number];
    const [bx, by, bz] = [pos[b] as number, pos[b + 1] as number, pos[b + 2] as number];
    const [cx, cy, cz] = [pos[c] as number, pos[c + 1] as number, pos[c + 2] as number];
    vol += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  if (vol < 0) for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2] as number, idx[k + 1] as number];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** An ellipse ring in the plane spanned by `u` and `v` round `c` (half sizes `a` along u, `b` along v), `n` points. */
function ellipse(c: V3, u: V3, v: V3, a: number, b: number, n: number, squareTop = 0): V3[] {
  const out: V3[] = [];
  for (let j = 0; j < n; j++) {
    const t = (2 * Math.PI * j) / n;
    const ca = Math.cos(t);
    const sa = Math.sin(t);
    // A flatter top (a crow's back is broad): push the upper half toward a superellipse.
    const k = sa > 0 && squareTop > 0 ? Math.sign(ca) * Math.abs(ca) ** (1 - squareTop) : ca;
    const x = a * k;
    const y = b * sa;
    out.push([c[0] + u[0] * x + v[0] * y, c[1] + u[1] * x + v[1] * y, c[2] + u[2] * x + v[2] * y]);
  }
  return out;
}

const X: V3 = [1, 0, 0];
const Y: V3 = [0, 1, 0];

/** Body along z: stations (z, half width, half height, centre y). */
function bodyGeo(look: CrowLook): THREE.BufferGeometry {
  const st: Array<[number, number, number, number]> = [
    [-0.15, 0.012, 0.01, 0.012],
    [-0.125, 0.03, 0.022, 0.008],
    [-0.085, 0.05, 0.04, 0.002],
    [-0.035, 0.062, 0.054, 0.0],
    [0.015, 0.064, 0.058, 0.004],
    [0.06, 0.058, 0.056, 0.012],
    [0.095, 0.045, 0.047, 0.026],
    [0.12, 0.034, 0.036, 0.042],
    [0.138, 0.028, 0.03, 0.054],
  ];
  // Karasu's chest is a touch fuller.
  const k = look === 'karasu' ? 1.04 : 1;
  return ringTube(st.map(([z, hw, hh, cy]) => ellipse([0, cy, z], X, Y, hw * k, hh * k, 20, 0.25)));
}

/** Head: rounded, a steep forehead; stations (z, half width, half height, centre y). */
function headGeo(): THREE.BufferGeometry {
  const st: Array<[number, number, number, number]> = [
    [0.1, 0.028, 0.032, 0.062],
    [0.118, 0.04, 0.045, 0.071],
    [0.14, 0.045, 0.048, 0.075],
    [0.16, 0.041, 0.042, 0.077],
    [0.175, 0.031, 0.031, 0.074],
    [0.186, 0.019, 0.021, 0.071],
  ];
  return ringTube(
    st.map(([z, hw, hh, cy]) => ellipse([0, cy, z], X, Y, hw, hh, 16)),
    { tipStart: [0, 0.062, 0.092] },
  );
}

/** The heavy arched beak: stations (z, half width, top y, bottom y); the culmen curves down to a hooked tip. */
function beakGeo(): THREE.BufferGeometry {
  const st: Array<[number, number, number, number]> = [
    [0.17, 0.0175, 0.093, 0.049],
    [0.188, 0.0148, 0.0895, 0.0515],
    [0.207, 0.0114, 0.0835, 0.0532],
    [0.224, 0.008, 0.0755, 0.0546],
    [0.238, 0.0046, 0.0665, 0.0551],
  ];
  const n = 12;
  const rings = st.map(([z, hw, top, bot]) => {
    const mid = (top + bot) / 2 + (top - bot) * 0.08;
    const out: V3[] = [];
    for (let j = 0; j < n; j++) {
      const t = (2 * Math.PI * j) / n;
      const s = Math.sin(t);
      const y = s >= 0 ? mid + (top - mid) * s : mid + (mid - bot) * s;
      // A keeled top: narrower near the ridge.
      const w = hw * Math.cos(t) * (s > 0 ? 1 - 0.35 * s * s : 1);
      out.push([w, y, z]);
    }
    return out;
  });
  return ringTube(rings, { tipEnd: [0, 0.0535, 0.25] });
}

/** A thin cambered panel between a leading edge and a trailing edge (both x, z polylines sampled by u), along +x. */
function panelGeo(le: (u: number) => [number, number], te: (u: number) => [number, number], y: number, thick: (u: number) => number, nu: number, mirror: boolean): THREE.BufferGeometry {
  const rings: V3[][] = [];
  const n = 10;
  for (let i = 0; i <= nu; i++) {
    const u = i / nu;
    const [lx, lz] = le(u);
    const [tx, tz] = te(u);
    const th = thick(u);
    const ring: V3[] = [];
    // Airfoil loop: over the top from the leading edge to the trailing edge, back along the bottom.
    for (let j = 0; j < n; j++) {
      const a = (2 * Math.PI * j) / n;
      const c = (1 - Math.cos(a)) / 2; // 0 at the leading edge, 1 at the trailing edge
      const top = Math.sin(a) >= 0;
      const camber = 0.07 * Math.sin(Math.PI * c) * Math.hypot(tx - lx, tz - lz);
      const half = th * (1 - c) ** 0.6 * Math.max(0.15, Math.sin(Math.PI * Math.min(1, c + 0.08)));
      const x = lx + (tx - lx) * c;
      const z = lz + (tz - lz) * c;
      ring.push([mirror ? -x : x, y + camber + (top ? half : -half), z]);
    }
    rings.push(ring);
  }
  return ringTube(rings);
}

/** One feather: a thin rounded blade from `a` to `b` (width `w` at its widest, a round tip), in a plane with normal `nrm`. */
function featherGeo(a: V3, b: V3, w: number, th: number, nrm: V3 = [0, 1, 0], droop = 0): THREE.BufferGeometry {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = d.length();
  d.normalize();
  const nv = new THREE.Vector3(...nrm).normalize();
  const side = new THREE.Vector3().crossVectors(nv, d).normalize();
  const up = new THREE.Vector3().crossVectors(d, side).normalize();
  const rings: V3[][] = [];
  const stations = [0, 0.18, 0.45, 0.7, 0.88, 0.97];
  for (const s of stations) {
    // Narrow at the quill, widest past the middle, a round tip.
    const width = s <= 0.55 ? w * (0.6 + 0.4 * Math.sin((Math.PI / 2) * (s / 0.55))) : w * Math.sqrt(Math.max(0, 1 - ((s - 0.55) / 0.45) ** 2));
    const c = new THREE.Vector3(...a).addScaledVector(d, len * s).addScaledVector(up, -droop * s * s);
    const ring = ellipse([c.x, c.y, c.z], [side.x, side.y, side.z], [up.x, up.y, up.z], Math.max(0.002, width / 2), th, 6);
    rings.push(ring);
  }
  const tip = new THREE.Vector3(...a).addScaledVector(d, len).addScaledVector(up, -droop);
  return ringTube(rings, { tipEnd: [tip.x, tip.y, tip.z] });
}

/** A smooth ball. */
function ballGeo(c: V3, r: V3, seg = 10): THREE.BufferGeometry {
  const rings: V3[][] = [];
  const lat = Math.max(4, Math.round(seg * 0.6));
  for (let i = 1; i < lat; i++) {
    const phi = (Math.PI * i) / lat;
    rings.push(ellipse([c[0], c[1], c[2] + r[2] * Math.cos(phi)], X, Y, r[0] * Math.sin(phi), r[1] * Math.sin(phi), seg));
  }
  return ringTube(rings, { tipStart: [c[0], c[1], c[2] + r[2]], tipEnd: [c[0], c[1], c[2] - r[2]] });
}

/** A rod from `a` to `b` (radii `ra`, `rb`), `n` sides, the end at b pinched to a point when `point`. */
function rodGeo(a: V3, b: V3, ra: number, rb: number, n = 6, point = false): THREE.BufferGeometry {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
  const ref = Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const u = new THREE.Vector3().crossVectors(d, ref).normalize();
  const v = new THREE.Vector3().crossVectors(d, u).normalize();
  const U: V3 = [u.x, u.y, u.z];
  const V: V3 = [v.x, v.y, v.z];
  const rings = [ellipse(a, U, V, ra, ra, n), ellipse([a[0] + (b[0] - a[0]) * 0.9, a[1] + (b[1] - a[1]) * 0.9, a[2] + (b[2] - a[2]) * 0.9], U, V, rb, rb, n)];
  return ringTube(rings, point ? { tipEnd: b } : {});
}

/** A torus round `c` with its axis `axis` (ring radius `R`, tube `r`). */
function ringGeo(c: V3, axis: V3, R: number, r: number, seg = 16, tube = 6): THREE.BufferGeometry {
  const t = new THREE.TorusGeometry(R, r, tube, seg);
  t.deleteAttribute('uv');
  t.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...axis).normalize()));
  t.translate(c[0], c[1], c[2]);
  return t;
}

/** The spread wing of one side (left +x, `mirror` for the right): arm, forearm and hand panels with five splayed primaries. */
function wingParts(mirror: boolean): Part[] {
  const s = mirror ? -1 : 1;
  const b0 = B(mirror ? 'wingR0' : 'wingL0');
  const b1 = B(mirror ? 'wingR1' : 'wingL1');
  const b2 = B(mirror ? 'wingR2' : 'wingL2');
  const y = 0.036;
  const lerp = (a: number, b: number, u: number): number => a + (b - a) * u;
  // Trailing edge scallops: the tips of the secondaries.
  const scallop = (u: number, n: number): number => -0.008 * Math.abs(Math.sin(Math.PI * u * n));
  const parts: Part[] = [];
  parts.push({
    geo: panelGeo((u) => [lerp(0.03, 0.206, u), lerp(0.05, 0.044, u)], (u) => [lerp(0.03, 0.206, u), lerp(-0.12, -0.128, u) + scallop(u, 3)], y, (u) => lerp(0.011, 0.009, u), 7, mirror),
    bone: b0,
    color: COL.wing,
    group: 0,
  });
  parts.push({
    geo: panelGeo((u) => [lerp(0.16, 0.33, u), lerp(0.045, 0.038, u)], (u) => [lerp(0.16, 0.33, u), lerp(-0.129, -0.116, u) + scallop(u, 3.5)], y + 0.0015, (u) => lerp(0.0095, 0.007, u), 7, mirror),
    bone: b1,
    color: COL.wing,
    group: 0,
  });
  // Hand coverts (the base of the primaries).
  parts.push({
    geo: panelGeo((u) => [lerp(0.284, 0.38, u), lerp(0.039, 0.026, u)], (u) => [lerp(0.284, 0.38, u), lerp(-0.114, -0.088, u)], y + 0.003, (u) => lerp(0.0075, 0.005, u), 4, mirror),
    bone: b2,
    color: COL.wing,
    group: 0,
  });
  // Five primaries splayed like fingers: the middle ones longest; a slight lift at each tip.
  const L = [0.15, 0.185, 0.198, 0.19, 0.168];
  for (let k = 0; k < 5; k++) {
    const ang = -0.06 - k * 0.15;
    const z0 = 0.022 - k * 0.026;
    const a: V3 = [s * 0.34, y + 0.001 - k * 0.0012, z0];
    const len = L[k] as number;
    const b: V3 = [s * (0.34 + Math.cos(ang) * len), y + 0.012 - k * 0.0012, z0 + Math.sin(ang) * len];
    parts.push({ geo: featherGeo(a, b, 0.034 - k * 0.0015, 0.0022, [0, 1, 0], -0.006), bone: b2, color: COL.primary, group: 0 });
  }
  return parts;
}

/** The folded wing of one side: a long leaf on the flank whose tip crosses over the tail. */
function foldGeo(mirror: boolean): THREE.BufferGeometry {
  const s = mirror ? -1 : 1;
  // Stations: (z, x of the centre, y of the centre, half height, half thickness).
  const st: Array<[number, number, number, number, number]> = [
    [0.075, 0.044, 0.02, 0.022, 0.008],
    [0.045, 0.054, 0.018, 0.036, 0.011],
    [-0.01, 0.059, 0.017, 0.04, 0.012],
    [-0.07, 0.054, 0.019, 0.036, 0.011],
    [-0.13, 0.04, 0.024, 0.028, 0.009],
    [-0.19, 0.026, 0.03, 0.019, 0.006],
    [-0.235, 0.017, 0.034, 0.01, 0.004],
  ];
  const roll = 0.42;
  const rings = st.map(([z, x, yc, hh, th]) => {
    const up: V3 = [-s * Math.sin(roll), Math.cos(roll), 0];
    const out: V3 = [s * Math.cos(roll), Math.sin(roll), 0];
    return ellipse([s * x, yc, z], out, up, th, hh, 12);
  });
  return ringTube(rings, { tipEnd: [s * 0.012, 0.036, -0.258] });
}

function tailParts(): Part[] {
  const parts: Part[] = [];
  const bone = B('tail');
  const root: V3 = [0, 0.014, -0.118];
  for (let i = 0; i < 7; i++) {
    const k = i - 3;
    const ang = k * 0.075;
    const len = 0.205 - 0.008 * Math.abs(k) - 0.002 * k * k;
    // The middle feather on top, the outer ones a little below (they overlap like a closed fan).
    const yo = 0.0042 - 0.0011 * Math.abs(k) ** 1.1;
    const a: V3 = [root[0] + k * 0.004, root[1] + yo, root[2]];
    const b: V3 = [a[0] + Math.sin(ang) * len, a[1] - 0.012 + yo * 0.5, a[2] - Math.cos(ang) * len];
    parts.push({ geo: featherGeo(a, b, 0.054, 0.0024, [Math.sin(ang) * 0.05 * Math.sign(k), 1, 0], 0.004), bone, color: COL.tail, group: 0 });
  }
  // A thin plate under the fan (the feathers' overlap, so no sky shows between them from below).
  parts.push({
    geo: ringTube([0, 0.25, 0.5, 0.75, 0.92].map((u) => ellipse([0, 0.0115 - 0.013 * u * u - 0.0025, -0.115 - 0.17 * u], X, Y, 0.024 + 0.05 * u, 0.0016, 10))),
    bone,
    color: COL.tail,
    group: 0,
  });
  // Coverts over the root of the fan.
  parts.push({
    geo: ringTube([0.0, -0.03, -0.06, -0.085].map((dz, i) => ellipse([0, 0.022 - i * 0.002, -0.11 + dz], X, Y, 0.03 - i * 0.004, 0.012 - i * 0.0025, 10))),
    bone,
    color: COL.tail,
    group: 0,
  });
  return parts;
}

function legParts(mirror: boolean, look: CrowLook): Part[] {
  const s = mirror ? -1 : 1;
  const bone = B(mirror ? 'legR' : 'legL');
  const x = s * 0.022;
  const top: V3 = [x, -0.045, -0.006];
  const foot: V3 = [x, -0.102, 0.0];
  const parts: Part[] = [];
  // Feathered thigh ("trousers") tucked under the belly, then the scaly tarsus.
  parts.push({ geo: ballGeo([x, -0.046, -0.008], [0.017, 0.019, 0.02], 10), bone, color: COL.belly, group: 0 });
  parts.push({ geo: rodGeo(top, foot, 0.0048, 0.0042, 7), bone, color: COL.leg, group: 0 });
  // Toes: three forward, one back, each with a curved claw.
  const toe = (ang: number, len: number): void => {
    const tip: V3 = [foot[0] + Math.sin(ang) * len, foot[1] - 0.004, foot[2] + Math.cos(ang) * len];
    parts.push({ geo: rodGeo(foot, tip, 0.0031, 0.0021, 5), bone, color: COL.leg, group: 0 });
    const claw: V3 = [tip[0] + Math.sin(ang) * 0.009, tip[1] - 0.0035, tip[2] + Math.cos(ang) * 0.009];
    parts.push({ geo: rodGeo(tip, claw, 0.0019, 0.0004, 5, true), bone, color: 0x0e0e10, group: 0 });
  };
  toe(s * 0.38, 0.03);
  toe(0, 0.036);
  toe(-s * 0.38, 0.028);
  toe(Math.PI, 0.022);
  if (look === 'karasu' && !mirror) {
    // P4-006: Karasu's silver ring on his left leg.
    parts.push({ geo: ringGeo([x, -0.079, -0.003], [0, 1, 0.08], 0.0072, 0.0023, 18, 6), bone, color: COL.silver, group: 1 });
  }
  return parts;
}

/** Karasu's bottle cap necklace: a twine loop round the neck, a small bail and the crimped cap on his chest. */
function necklaceParts(): Part[] {
  const body = B('body');
  const parts: Part[] = [];
  // The twine: round the base of the neck, dipping in front.
  const pts: V3[] = [];
  const n = 22;
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    const front = Math.max(0, Math.cos(a));
    pts.push([Math.sin(a) * 0.04, 0.05 - 0.03 * front ** 2, 0.11 + Math.cos(a) * 0.032 + 0.006 * front]);
  }
  const rings: V3[][] = [];
  for (let i = 0; i <= n; i++) {
    const p = pts[i % n] as V3;
    const q = pts[(i + 1) % n] as V3;
    const d = new THREE.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]).normalize();
    const u = new THREE.Vector3().crossVectors(d, new THREE.Vector3(0, 1, 0)).normalize();
    const v = new THREE.Vector3().crossVectors(d, u).normalize();
    rings.push(ellipse(p, [u.x, u.y, u.z], [v.x, v.y, v.z], 0.0017, 0.0017, 5));
  }
  parts.push({ geo: ringTube(rings), bone: body, color: COL.twine, group: 0 });
  // The cap hangs on the chest facing forward and a little down: crimped skirt (21 teeth), a lacquered red top with a pale ring.
  const c = new THREE.Vector3(0, 0.006, 0.146);
  const axis = new THREE.Vector3(0, -0.3, 1).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
  const R = 0.0145;
  const H = 0.0055;
  const seg = 42;
  const ringAt = (y: number, rf: (a: number) => number): V3[] => {
    const out: V3[] = [];
    for (let j = 0; j < seg; j++) {
      const a = (2 * Math.PI * j) / seg;
      const r = rf(a);
      const v = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).applyQuaternion(q).add(c);
      out.push([v.x, v.y, v.z]);
    }
    return out;
  };
  const crimp = (a: number): number => R * (1 + 0.075 * Math.max(0, Math.cos(21 * a)) ** 0.6);
  const top = new THREE.Vector3(0, H / 2, 0).applyQuaternion(q).add(c);
  const bot = new THREE.Vector3(0, -H / 2, 0).applyQuaternion(q).add(c);
  const capGeo = ringTube([ringAt(-H / 2, () => R * 0.92), ringAt(-H / 2 + 0.0008, crimp), ringAt(H / 2 - 0.0012, crimp), ringAt(H / 2, () => R * 0.9)], { tipStart: [bot.x, bot.y, bot.z], tipEnd: [top.x, top.y, top.z] });
  const rel = new THREE.Vector3();
  parts.push({
    geo: capGeo,
    bone: body,
    group: 1,
    color: (p) => {
      // The painted top: red with a bone ring; the crimped skirt bare metal.
      rel.copy(p).sub(c);
      const along = rel.dot(axis);
      if (along < H / 2 - 0.0009) return COL.capRim;
      const r = Math.sqrt(Math.max(0, rel.lengthSq() - along * along));
      return r > R * 0.55 && r < R * 0.7 ? COL.capBone : COL.capRed;
    },
  });
  // The bail joining the twine to the cap.
  parts.push({ geo: ringGeo([0, 0.024, 0.141], [1, 0, 0], 0.0045, 0.0012, 10, 5), bone: body, color: COL.silver, group: 1 });
  return parts;
}

function eyeParts(look: CrowLook): Part[] {
  const head = B('head');
  const parts: Part[] = [];
  for (const s of [1, -1]) {
    const c: V3 = [s * 0.0375, 0.082, 0.157];
    parts.push({ geo: ballGeo(c, [0.0068, 0.0068, 0.0068], 10), bone: head, color: COL.eye, group: 0 });
    // A small catch light so the eye reads on the black head.
    parts.push({ geo: ballGeo([c[0] + s * 0.0045, c[1] + 0.0028, c[2] + 0.0035], [0.0016, 0.0016, 0.0016], 6), bone: head, color: COL.glint, group: 0 });
    if (look === 'karasu') {
      // Sly half closed lids: a feathered cap over the upper half of each eye.
      const lid = ringTube(
        [0.0, 0.25, 0.5, 0.75, 1.0].map((u) => {
          const phi = 0.15 + u * 1.25;
          return ellipse([c[0] + s * 0.0012, c[1] + Math.cos(phi) * 0.0078 - 0.0005, c[2]], [0, 0, 1], [s, 0, 0], Math.sin(phi) * 0.0085, Math.sin(phi) * 0.0035 + 0.0012, 10);
        }),
      );
      parts.push({ geo: lid, bone: head, color: COL.back, group: 0 });
    }
  }
  return parts;
}

/** Karasu's shaggy throat: a few long hackles under the beak. */
function throatParts(): Part[] {
  const head = B('head');
  const parts: Part[] = [];
  for (let i = 0; i < 5; i++) {
    const k = i - 2;
    const a: V3 = [k * 0.009, 0.05, 0.16];
    const b: V3 = [k * 0.014, 0.022, 0.128];
    parts.push({ geo: featherGeo(a, b, 0.014, 0.0028, [0, -0.4, 1], 0.003), bone: head, color: COL.belly, group: 0 });
  }
  return parts;
}

export interface CrowShape {
  geometry: THREE.BufferGeometry;
  triangles: number;
}

/** Builds the merged, skinned geometry of a look (one group per material). Dispose the geometry with the model. */
export function buildCrowShape(look: CrowLook): CrowShape {
  const parts: Part[] = [
    { geo: bodyGeo(look), bone: B('body'), color: (p) => (p.y < -0.01 ? COL.belly : COL.back), group: 0 },
    { geo: headGeo(), bone: B('head'), color: COL.back, group: 0 },
    { geo: beakGeo(), bone: B('head'), color: COL.beak, group: 0 },
    ...eyeParts(look),
    ...wingParts(false),
    ...wingParts(true),
    { geo: foldGeo(false), bone: B('foldL'), color: COL.wing, group: 0 },
    { geo: foldGeo(true), bone: B('foldR'), color: COL.wing, group: 0 },
    ...tailParts(),
    ...legParts(false, look),
    ...legParts(true, look),
    ...(look === 'karasu' ? [...necklaceParts(), ...throatParts()] : []),
  ];
  const groups: THREE.BufferGeometry[][] = [[], []];
  const col = new THREE.Color();
  const p = new THREE.Vector3();
  for (const part of parts) {
    const g = part.geo.index ? part.geo : part.geo;
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const n = pos.count;
    const colors = new Float32Array(n * 3);
    const skinIndex = new Uint16Array(n * 4);
    const skinWeight = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      p.fromBufferAttribute(pos, i);
      col.setHex(typeof part.color === 'number' ? part.color : part.color(p));
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
      skinIndex[i * 4] = part.bone;
      skinWeight[i * 4] = 1;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'color', 'skinIndex', 'skinWeight'].includes(name)) g.deleteAttribute(name);
    if (!g.index) {
      const idx: number[] = [];
      for (let i = 0; i < n; i++) idx.push(i);
      g.setIndex(idx);
    }
    (groups[part.group] as THREE.BufferGeometry[]).push(g);
  }
  const merged = groups.filter((l) => l.length > 0).map((l) => mergeGeometries(l, false) as THREE.BufferGeometry);
  const geometry = merged.length === 1 ? (merged[0] as THREE.BufferGeometry) : (mergeGeometries(merged, true) as THREE.BufferGeometry);
  if (merged.length === 1) geometry.addGroup(0, geometry.index?.count ?? 0, 0);
  for (const l of groups) for (const g of l) g.dispose();
  if (merged.length > 1) for (const g of merged) g.dispose();
  const triangles = Math.round((geometry.index?.count ?? 0) / 3);
  return { geometry, triangles };
}
