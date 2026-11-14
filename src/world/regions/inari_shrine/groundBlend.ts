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
