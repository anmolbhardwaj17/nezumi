import * as THREE from 'three';
import { h01 } from './dressing';

/**
 * P7-312 the shrine's ground blend (Anmol 2026-11-15: the paving "is not blending properly" with the gravel). Pure
 * geometry, render only (no collider, never a bake target or occluder: the bake and the routes never see it); index.ts
 * makes the meshes.
 *
 * - Pebbles: gravel stones piled against every paving edge on the gravel side (the hard straight line goes), a few
 *   kicked up onto the slabs' rims. 0.5 to 1.6 cm, under the 2 cm rule for flat dressing.
 * - The edge: a damp soil and moss band on the gravel along each edge (vertex alpha, fading out over 10 to 17 cm) and a thin
 *   ragged moss line in the slab's own rim joint.
 * - Wet patches: dark glossy puddles of dew on the slabs and the gravel (vertex alpha, fading at their ragged rims), that
 *   catch the lanterns.
 *
 * A rect is x0, x1, z0, z1 and its top y. `skip` drops a side that meets something other than gravel (the steps).
 */
export interface PaveRect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  y: number;
}

interface Edge {
  /** Start and end on the ground (x, z), the outward normal (toward the gravel), the paving's top. */
  a: [number, number];
  b: [number, number];
  n: [number, number];
  top: number;
}

/** The sides of the rects as gravel edges (a side `skip` says is dropped). */
export function paveEdges(rects: readonly PaveRect[], skip: (x: number, z: number) => boolean = () => false): Edge[] {
  const out: Edge[] = [];
  for (const r of rects) {
    const sides: Edge[] = [
      { a: [r.x0, r.z0], b: [r.x1, r.z0], n: [0, -1], top: r.y },
      { a: [r.x1, r.z1], b: [r.x0, r.z1], n: [0, 1], top: r.y },
      { a: [r.x0, r.z1], b: [r.x0, r.z0], n: [-1, 0], top: r.y },
      { a: [r.x1, r.z0], b: [r.x1, r.z1], n: [1, 0], top: r.y },
    ];
    for (const e of sides) if (!skip((e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2)) out.push(e);
  }
  return out;
}

/** Gravel stone colours (sRGB): pale greys with a warm and a cool one, like the gravel texture. */
const STONES = [0x8e8c86, 0x7a7872, 0xa6a39a, 0x6c6a66, 0x96908a, 0x84888a] as const;

/**
 * The pebbles along the edges: one geometry (low poly stones, vertex coloured). They are lit live (no bake): `shade` darkens
 * them where the baked floor round them is dark (the torii tunnel).
 */
export function edgePebbles(edges: readonly Edge[], perMetre = 24, shade: (x: number, z: number) => number = () => 1): THREE.BufferGeometry {
  const src = new THREE.IcosahedronGeometry(1, 0);
  const base = src.toNonIndexed();
  src.dispose();
  const bp = base.getAttribute('position') as THREE.BufferAttribute;
  const pos: number[] = [];
  const col: number[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e3 = new THREE.Euler();
  const v = new THREE.Vector3();
  const c = new THREE.Color();
  let k = 0;
  for (const e of edges) {
    const len = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]);
    const n = Math.max(2, Math.round(len * perMetre));
    for (let i = 0; i < n; i++, k++) {
      const t = (i + h01(k, 1)) / n;
      // Most on the gravel against the edge, one in six up on the slab's rim.
      const onTop = h01(k, 2) < 0.08;
      const off = onTop ? -(0.006 + h01(k, 3) * 0.035) : 0.004 + Math.pow(h01(k, 3), 1.8) * 0.09;
      const x = e.a[0] + (e.b[0] - e.a[0]) * t + e.n[0] * off;
      const z = e.a[1] + (e.b[1] - e.a[1]) * t + e.n[1] * off;
      const r = 0.005 + h01(k, 4) * (onTop ? 0.005 : 0.009);
      const y = onTop ? e.top + r * 0.25 : r * 0.3;
      e3.set(h01(k, 5) * 6.28, h01(k, 6) * 6.28, h01(k, 7) * 6.28);
      q.setFromEuler(e3);
      m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(r * (1 + h01(k, 8) * 0.5), r * 0.55, r * (0.8 + h01(k, 9) * 0.4)));
      c.setHex(STONES[k % STONES.length]!).multiplyScalar((0.45 + 0.2 * h01(k, 10)) * shade(x, z));
      for (let j = 0; j < bp.count; j++) {
        v.fromBufferAttribute(bp, j).applyMatrix4(m);
        // Never under the gravel's top by much (the flattened scale tips some down: lift them).
        pos.push(v.x, Math.max(v.y, (onTop ? e.top : 0) - 0.001), v.z);
        col.push(c.r, c.g, c.b);
      }
    }
  }
  base.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * The damp soil and moss band on the gravel along each edge (fading out over 10 to 17 cm, ragged) and a thin moss line on
 * the slab's rim: one geometry of strips with vertex rgba (a transparent material with vertex alpha).
 */
export function edgeBands(edges: readonly Edge[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const soil = new THREE.Color(0x2c3020);
  const moss = new THREE.Color(0x4a6630);
  const c = new THREE.Color();
  let k = 0;
  const strip = (e: Edge, y: number, w0: number, w1: number, a0: number, colour: THREE.Color, mossy: number): void => {
    const len = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]);
    const n = Math.max(2, Math.ceil(len / 0.05));
    const base = pos.length / 3;
    for (let i = 0; i <= n; i++, k++) {
      const t = i / n;
      const x = e.a[0] + (e.b[0] - e.a[0]) * t;
      const z = e.a[1] + (e.b[1] - e.a[1]) * t;
      // Ragged: the band's width and strength wander along the edge.
      const w = w0 + (w1 - w0) * h01(k, 31);
      const s = a0 * (0.55 + 0.45 * h01(k, 32));
      c.copy(colour).lerp(moss, mossy * h01(k, 33));
      pos.push(x - e.n[0] * 0.002, y, z - e.n[1] * 0.002, x + e.n[0] * w, y, z + e.n[1] * w);
      col.push(c.r, c.g, c.b, s, c.r, c.g, c.b, 0);
      if (i < n) {
        const a = base + i * 2;
        idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
  };
  for (const e of edges) {
    strip(e, 0.0025, 0.1, 0.17, 0.7, soil, 0.8);
    // The rim's joint moss: inward over the slab's edge (the normal turned round).
    strip({ a: e.a, b: e.b, n: [-e.n[0], -e.n[1]], top: e.top }, e.top + 0.0012, 0.015, 0.04, 0.75, moss, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  // Facing up whichever way the strip runs.
  const nrm = new Float32Array(pos.length);
  for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  return g;
}

/**
 * P7-315 the precinct's lip at the top of the steps: where the sando meets the top step there was one straight line the
 * whole width (the paving's edge over the gravel's riser face). It is now a row of old step stones (render only, under 4 mm
 * proud of the paving, sitting on the colliders' edge): each its own width, its own overhang over the riser (0.4 to 1.8
 * cm), chipped corners, a worn dip in the front edge, a ragged back edge on the gravel, joints between them for moss. A
 * flush stone face covers the riser under them.
 */
export interface StepLip {
  /** The riser's x (the precinct starts here, the top step's tread lies at -x). */
  x: number;
  z0: number;
  z1: number;
  /** The top step's tread (y). */
  tread: number;
  /** The paving's z range and top: stones over it stand just proud of it (never level: no z fighting). */
  paveZ: readonly [number, number];
  paveTop: number;
}

export interface LipStone {
  za: number;
  zb: number;
  /** Overhang toward -x over the riser, depth toward +x into the precinct, top y, the slab's thickness. */
  over: number;
  depth: number;
  top: number;
  thick: number;
  /** The plan outline (x, z), counter clockwise seen from above. */
  outline: Array<[number, number]>;
}

/** The lip's stones (pure: placement only). */
export function lipStones(L: StepLip): LipStone[] {
  const out: LipStone[] = [];
  let z = L.z0;
  for (let k = 0; z < L.z1 - 0.01; k++) {
    let w = 0.34 + 0.28 * h01(k, 51);
    if (L.z1 - (z + w) < 0.24) w = L.z1 - z;
    const za = z + (k === 0 ? 0 : 0.004);
    const zb = Math.min(L.z1, z + w) - (z + w >= L.z1 - 1e-6 ? 0 : 0.004);
    z += w;
    const onPave = zb > L.paveZ[0] && za < L.paveZ[1];
    const over = 0.004 + 0.014 * h01(k, 52);
    const depth = onPave ? 0.2 + 0.12 * h01(k, 53) : 0.13 + 0.17 * h01(k, 53);
    const top = onPave ? L.paveTop + 0.0018 + 0.0018 * h01(k, 54) : 0.006 + 0.007 * h01(k, 54);
    const x0 = L.x - over;
    const x1 = L.x + depth;
    const chip = (j: number): number => 0.008 + 0.026 * h01(k * 7 + j, 55);
    const c0 = chip(0);
    const c1 = chip(1);
    const c2 = chip(2);
    const c3 = chip(3);
    // Each stone set a little askew: its front runs from x0 at za to x0 + skew at zb (the joints show as steps in the
    // nosing's line).
    const skew = (h01(k, 60) - 0.5) * 0.03;
    const fx = (zz: number): number => x0 + skew * ((zz - za) / Math.max(0.01, zb - za));
    // The outline runs front left, back left, back right, front right, then back along the front (bites out of the
    // nosing on the way: a stone in two loses a 2 to 5 cm chunk of its front edge).
    const backWob = onPave ? 0 : (h01(k, 58) - 0.5) * 0.06;
    const outline: Array<[number, number]> = [
      [fx(za + c0), za + c0],
      [fx(za) + c0 * 0.8, za],
      [x1 - c1, za],
      [x1, za + c1 * 0.7],
      [x1 + backWob, (za + zb) / 2],
      [x1, zb - c2 * 0.7],
      [x1 - c2, zb],
      [fx(zb) + c3 * 0.8, zb],
      [fx(zb - c3), zb - c3],
    ];
    const span = zb - c3 - (za + c0);
    if (h01(k, 61) < 0.6 && span > 0.2) {
      const bw = 0.05 + 0.08 * h01(k, 62);
      const bz = za + c0 + 0.04 + (span - bw - 0.08) * h01(k, 63);
      const bd = 0.02 + 0.03 * h01(k, 64);
      outline.push([fx(bz + bw), bz + bw], [fx(bz + bw * 0.7) + bd, bz + bw * 0.7], [fx(bz + bw * 0.35) + bd * 0.8, bz + bw * 0.35], [fx(bz), bz]);
    } else {
      const dz = za + (zb - za) * (0.3 + 0.4 * h01(k, 57));
      outline.push([fx(dz) + 0.004 + 0.009 * h01(k, 56), dz]);
    }
    out.push({ za, zb, over, depth, top, thick: 0.05 + 0.015 * h01(k, 59), outline });
  }
  return out;
}

/** The joints between the lip's stones (x, z at the front of each joint), for moss and grit. */
export function lipJoints(stones: readonly LipStone[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 1; i < stones.length; i++) out.push([0, (stones[i - 1]!.zb + stones[i]!.za) / 2]);
  return out;
}

/**
 * The lip's geometry (stone textured, uv in metres over `tile`): each stone a slab with a worn bevel round its top (the
 * outline's ring 4 mm down, an inset ring on top), and one flush stone face over the riser under the slabs. `part` picks
 * the tops (the bevel and the top faces), the sides (the slabs' fronts, sides and the riser face) or both. P7-321: the
 * sides take their own softened material in the region (the masonry map's lichen and joints, squeezed into 5 cm fronts,
 * read as gritty gravel), so the two parts are built apart.
 */
export function stepLipGeometry(L: StepLip, tile: number, part: 'all' | 'top' | 'sides' = 'all'): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const tri = (a: readonly number[], b: readonly number[], c: readonly number[], side: boolean, shade: readonly [number, number, number] = [1, 1, 1]): void => {
    if ((side && part === 'top') || (!side && part === 'sides')) return;
    for (const [i, p] of [a, b, c].entries()) {
      pos.push(p[0]!, p[1]!, p[2]!);
      uv.push(side ? (p[2]! + p[0]!) / tile : p[0]! / tile, side ? p[1]! / tile : p[2]! / tile);
      const v = shade[i]!;
      col.push(v * lipTint(v)[0], v, v * lipTint(v)[1]);
    }
  };
  for (const [k, s] of lipStones(L).entries()) {
    const n = s.outline.length;
    let cx = 0;
    let cz = 0;
    for (const [x, z] of s.outline) {
      cx += x / n;
      cz += z / n;
    }
    // Worn: the nosing (the front, toward -x) rounded off more than the sides and back.
    const front = (x: number): number => Math.max(0, 1 - (x - (L.x - s.over)) / 0.06);
    const outer = s.outline.map(([x, z], i) => [x, s.top - 0.004 - 0.008 * front(x) * (0.5 + 0.5 * h01(i + s.za * 97, 65)), z] as const);
    const inner = s.outline.map(([x, z]) => {
      const dx = cx - x;
      const dz = cz - z;
      const d = Math.hypot(dx, dz) || 1;
      const inset = 0.008 + 0.014 * front(x);
      return [x + (dx / d) * inset, s.top, z + (dz / d) * inset] as const;
    });
    const bottom = s.outline.map(([x, z]) => [x, s.top - s.thick, z] as const);
    const c = [cx, s.top, cz] as const;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      // The outline runs clockwise seen from above (+y): wind the top's triangles to face up.
      tri(c, inner[j]!, inner[i]!, false);
      tri(inner[i]!, inner[j]!, outer[j]!, false);
      tri(inner[i]!, outer[j]!, outer[i]!, false);
      // P7-330: the side in columns about 3.5 cm wide and two rows (a worn arris band at the top), each corner shaded by
      // `lipShade` (the stone's own tone, damp at the foot, stains running down, pale chips on the arris).
      const o0 = outer[i]!;
      const o1 = outer[j]!;
      const b0 = bottom[i]!;
      const b1 = bottom[j]!;
      const cols = Math.max(1, Math.min(14, Math.round(Math.hypot(o1[0] - o0[0], o1[2] - o0[2]) / 0.035)));
      const at = (t: number, f: number): [number, number, number] => {
        const top = [o0[0] + (o1[0] - o0[0]) * t, o0[1] + (o1[1] - o0[1]) * t, o0[2] + (o1[2] - o0[2]) * t];
        const bot = [b0[0] + (b1[0] - b0[0]) * t, b0[1] + (b1[1] - b0[1]) * t, b0[2] + (b1[2] - b0[2]) * t];
        return [bot[0]! + (top[0]! - bot[0]!) * f, bot[1]! + (top[1]! - bot[1]!) * f, bot[2]! + (top[2]! - bot[2]!) * f];
      };
      // Breakpoints along the side: the columns, plus on a long front run (facing -x) now and then a hairline crack from
      // the arris down (a dark vertex between two clean ones, gone at the foot).
      const ts: number[] = [];
      for (let q = 0; q <= cols; q++) ts.push(q / cols);
      const run = Math.hypot(o1[0] - o0[0], o1[2] - o0[2]);
      const crackAt = o0[0] < L.x + 0.03 && o1[0] < L.x + 0.03 && run > 0.12 && lipHash(k * 31 + i * 7 + 4) > 0.25 ? 0.2 + 0.6 * lipHash(k * 31 + i * 7 + 5) : -1;
      const crackW = 0.011 / Math.max(run, 0.01);
      if (crackAt > 0) ts.push(crackAt - crackW, crackAt, crackAt + crackW);
      ts.sort((x, y) => x - y);
      const sh = (t: number, f: number): number => lipShade(k, k * 977 + i * 41 + Math.round(t * cols), f) * (crackAt > 0 && Math.abs(t - crackAt) < 1e-9 ? 0.3 + 0.7 * (1 - f) ** 2 : 1);
      for (let q = 0; q + 1 < ts.length; q++) {
        const t0 = ts[q]!;
        const t1 = ts[q + 1]!;
        if (t1 - t0 < 1e-6) continue;
        for (const [f0, f1] of [[0, LIP_ARRIS], [LIP_ARRIS, 1]] as const) {
          const a0 = at(t0, f1);
          const a1 = at(t1, f1);
          const z0 = at(t0, f0);
          const z1 = at(t1, f0);
          tri(a0, a1, z1, true, [sh(t0, f1), sh(t1, f1), sh(t1, f0)]);
          tri(a0, z1, z0, true, [sh(t0, f1), sh(t1, f0), sh(t0, f0)]);
        }
      }
    }
  }
  // The riser's stone face under the slabs (facing -x): darkest up under the nosing.
  const fx = L.x - 0.002;
  const yTop = L.paveTop - 0.04;
  tri([fx, L.tread, L.z0], [fx, yTop, L.z1], [fx, yTop, L.z0], true, [0.9, 0.62, 0.62]);
  tri([fx, L.tread, L.z0], [fx, L.tread, L.z1], [fx, yTop, L.z1], true, [0.9, 0.9, 0.62]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (part !== 'top') g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  // The riser face sits in the nosing's shade: its normals tipped down so the sky and the lanterns light it less (render
  // only, no extra material).
  if (part !== 'top') {
    const nr = g.getAttribute('normal') as THREE.BufferAttribute;
    for (let i = nr.count - 6; i < nr.count; i++) nr.setXYZ(i, -0.8, -0.6, 0);
  }
  return g;
}

/** P7-330: the lip fronts' worn arris band (fraction of the slab's height from the top's edge down is 1 - this). */
export const LIP_ARRIS = 0.86;

/**
 * P7-330 the lip fronts' shade (a vertex colour, about 1 on average, the material's map under it): each stone its own tone,
 * damp and dark at the foot, dark stains running down some columns, a lighter worn arris with pale chips. `col` is a
 * column key (hashed), `f` the height up the front (0 foot, 1 top edge).
 */
export function lipShade(stone: number, col: number, f: number): number {
  const tone = 0.8 + 0.34 * lipHash(stone * 13 + 1);
  const height = f >= 0.999 ? 1.24 : f >= LIP_ARRIS - 1e-6 ? 1.0 : 0.6;
  const s = lipHash(col * 3 + 2);
  const stain = s > 0.62 ? 1 - 0.45 * ((s - 0.62) / 0.38) * (f >= 0.999 ? 0.4 : 1) : 1;
  const chip = f >= 0.999 && lipHash(col * 5 + 3) > 0.78 ? 1.25 : 1;
  return tone * height * stain * chip;
}

/** P7-330: an even hash in 0..1 (the shared `h01` is value noise, bunched round 0.5: too few stains and chips). */
function lipHash(n: number): number {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

/** P7-330: the damp foot leans a touch green (moss), the arris stays neutral: red and blue over green. */
function lipTint(v: number): readonly [number, number] {
  return v < 0.85 ? [0.95, 0.9] : [1, 1];
}

/** A wet patch: centre x, y (its floor), z, radius (m), and how wet (its centre's alpha). */
export type WetPatch = readonly [number, number, number, number, number];

/** The wet patches: ragged discs, opaque toward the middle, gone at the rim (vertex rgba, dark). */
export function wetPatches(patches: readonly WetPatch[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const seg = 22;
  for (const [i, [x, y, z, r, a]] of patches.entries()) {
    const base = pos.length / 3;
    pos.push(x, y, z);
    col.push(1, 1, 1, a);
    // Two rings: the wet body, then its fading rim (ragged by a hash, stretched a little along a random axis).
    const stretch = 0.7 + 0.6 * h01(i, 41);
    const rot = h01(i, 42) * Math.PI;
    for (const [ring, f, al] of [[0, 0.6, a * 0.9], [1, 1, 0]] as const) {
      for (let s = 0; s < seg; s++) {
        const ang = (s / seg) * Math.PI * 2;
        const rr = r * f * (0.72 + 0.5 * h01(i * 31 + s, 43 + ring));
        const lx = Math.cos(ang) * rr * stretch;
        const lz = Math.sin(ang) * rr;
        pos.push(x + lx * Math.cos(rot) - lz * Math.sin(rot), y, z + lx * Math.sin(rot) + lz * Math.cos(rot));
        col.push(1, 1, 1, al);
      }
    }
    for (let s = 0; s < seg; s++) {
      const s1 = (s + 1) % seg;
      idx.push(base, base + 1 + s1, base + 1 + s);
      const a0 = base + 1 + s;
      const a1 = base + 1 + s1;
      const b0 = base + 1 + seg + s;
      const b1 = base + 1 + seg + s1;
      idx.push(a0, a1, b0, a1, b1, b0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  const nrm = new Float32Array(pos.length);
  for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  return g;
}
