import * as THREE from 'three';
import { resolveRatParams } from './params';
import type { Cosmetic } from './ratModel';
import { SNOUT, snoutZ } from './ratShape';
import type { Sdf } from './sdf';
import { buildRatSkeleton } from './skeleton';
import { finish, HARU_SOCKET_AT, haruBody, hash2, mix, once, rgb, wear, type Rgb, type V3 } from './cosmeticsCh2';

/**
 * Chapter 4 cosmetics (P5-032): Gonzo's foil tooth (mouth, M40, reward only). Cut for Haru like the Chapter 2 and 3
 * pieces: built in the model frame on Haru's own body field and moved into the mouth socket's frame, one mesh with vertex
 * colours (one draw call), geometry built once per session and cloned per wearer. Clearance is unit tested in
 * cosmeticsCh4.test.ts (the cap hides the whole incisor it covers, stays clear of the whisker roots, the nose and the
 * lower jaw at rest, in the bite and in the run).
 */

/**
 * Haru's incisors (model frame): the same placement ratShape.ts uses for the fur mesh's teeth (`buildRatShape`, "Nose,
 * teeth, mouth"): hung from the underside of the snout tip, found on the body field. `side` 1 is the rat's left.
 */
export const INCISOR = { x: 0.0019, y: 0.036, back: 0.0072, drop: 0.0012, r: [0.0013, 0.0027, 0.0011] as V3 } as const;

/** The same Newton walk onto the surface ratShape.ts uses for the teeth (so the cap and the tooth agree to the micron). */
function snap(f: Sdf, p: V3): V3 {
  let [x, y, z] = p;
  const e = 0.0004;
  for (let it = 0; it < 12; it++) {
    const d = f(x, y, z);
    const gx = f(x + e, y, z) - f(x - e, y, z);
    const gy = f(x, y + e, z) - f(x, y - e, z);
    const gz = f(x, y, z + e) - f(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    x -= (gx / l) * d;
    y -= (gy / l) * d;
    z -= (gz / l) * d;
  }
  return [x, y, z];
}

/** Centre of Haru's incisor on `side` (model frame, lifted), as the fur mesh draws it. */
export function haruIncisor(side: 1 | -1): V3 {
  const p = resolveRatParams('haru');
  const L = buildRatSkeleton(p).lift;
  const tz = snoutZ(SNOUT.z0 + SNOUT.len, p.snout) - INCISOR.back * p.snout;
  const under = snap(haruBody(), [side * INCISOR.x, INCISOR.y + L, tz]);
  return [under[0], under[1] - INCISOR.drop, under[2]];
}

/**
 * The foil cap (m): on the rat's right incisor (side -1, the side the wardrobe preview looks at), a little wider than the tooth all
 * round so the white never shows. P7-147 (icon_foil_tooth): a crown, not a nugget. A rolled rim at the gum line (`rim` times the
 * radii, `rimH` tall, a crease under it), a straight sleeve down the tooth creased into `folds` vertical crumples (only ever
 * outward, `crinkle` deep), and a crumpled closed end round the tip that stands `down` + the core's bottom below the tooth (the stub
 * that reads from the front). The cross-section is squared off (`square` < 1). The core ellipsoid of radii `r`, centred `down`
 * under the tooth's centre, is always inside the foil (the clearance tests use it). The incisors touch at the midline, so the cap
 * sits `out` toward its own side and its inner edge only just passes the midline: the other incisor stays white beside it. The
 * rim is cut `top` over the tooth's centre: the mouth line runs across the tooth's root, and a cap any higher would cover it.
 */
export const FOIL_TOOTH = { side: -1 as 1 | -1, r: [0.0018, 0.0036, 0.0016] as V3, out: 0.0003, down: 0.0008, top: 0.00065, square: 0.62, crinkle: 0.00013, rim: 1.16, rimH: 0.00055, folds: 5, cols: 20 } as const;

/** The crown's closed end: (share of the core's lower radius `ry` under its centre, cross-section scale), sleeve to tip. */
const FOIL_DOME: ReadonlyArray<readonly [number, number]> = [
  [0.35, 1.0],
  [0.6, 0.94],
  [0.8, 0.77],
  [0.92, 0.52],
  [0.98, 0.26],
  [1.0, 0],
];

function foilToothGeometry(): THREE.BufferGeometry {
  const c0 = haruIncisor(FOIL_TOOTH.side);
  const c: V3 = [c0[0] + FOIL_TOOTH.side * FOIL_TOOTH.out, c0[1] - FOIL_TOOTH.down, c0[2]];
  const yTop = c0[1] + FOIL_TOOTH.top;
  const [rx, ry, rz] = FOIL_TOOTH.r;
  const { cols, square, crinkle, rim, rimH, folds } = FOIL_TOOTH;
  const gold = rgb(0xe0ac34);
  const bright = rgb(0xfff0a8);
  const dark = rgb(0x8f6214);
  const crimp = rgb(0x6e4a10);
  const sgn = (v: number, k: number): number => Math.sign(v) * Math.abs(v) ** k;
  // The profile from the gum down: [y, cross-section scale, kind]. 'top' is hidden in the gum, 'rim' the rolled lip,
  // 'crease' the fold under it, 'sleeve' the creased straight wall, 'end' the crumpled closed end.
  type Kind = 'pole' | 'top' | 'rim' | 'crease' | 'sleeve' | 'end';
  const prof: Array<[number, number, Kind]> = [
    [yTop + 0.0002, 0, 'pole'],
    [yTop + 0.0002, 0.96, 'top'],
    [yTop, rim, 'rim'],
    [yTop - rimH, rim, 'rim'],
    [yTop - rimH - 0.00022, 1.0, 'crease'],
  ];
  const sleeveTop = yTop - rimH - 0.00022;
  const sleeveEnd = c[1] - ry * FOIL_DOME[0]![0];
  for (let k = 1; k <= 3; k++) prof.push([sleeveTop + ((sleeveEnd - sleeveTop) * k) / 3, 1.0, 'sleeve']);
  for (const [u, sc] of FOIL_DOME.slice(1)) prof.push([c[1] - ry * u, sc, sc === 0 ? 'pole' : 'end']);
  const rows = prof.length - 1;
  const P: V3[][] = [];
  const C: Rgb[][] = [];
  for (let i = 0; i <= rows; i++) {
    const [y, sc, kind] = prof[i]!;
    const row: V3[] = [];
    const col: Rgb[] = [];
    for (let j = 0; j < cols; j++) {
      const ph = (j / cols) * Math.PI * 2;
      // Crumples, only ever outward: vertical folds down the sleeve (each row a little twisted), random dents at the end.
      const h = hash2(i * 7.1, j * 3.3);
      const fold = 0.5 + 0.5 * Math.cos(ph * folds + 0.9 * hash2(j * 1.7, 3.1) + 0.5 * (hash2(i * 2.3, 7.7) - 0.5));
      let n = 0;
      if (kind === 'sleeve' || kind === 'crease') n = crinkle * (0.25 + 0.75 * fold) + crinkle * 0.35 * h;
      else if (kind === 'end') n = crinkle * (0.3 + 0.9 * h);
      else if (kind === 'rim') n = crinkle * 0.25 * h;
      const k = sc + n / rx;
      const sx = sgn(Math.sin(ph), square) * k;
      const czv = sgn(Math.cos(ph), square) * k;
      row.push([c[0] + sx * rx, y, c[2] + czv * rz]);
      // Foil: bright on the fold ridges and the rolled rim, dark in the creases, a dark crimp under the rim.
      let colr: Rgb;
      if (kind === 'rim') colr = mix(gold, bright, 0.45 + 0.35 * h);
      else if (kind === 'crease') colr = mix(gold, crimp, 0.65);
      else if (kind === 'top' || kind === 'pole') colr = mix(gold, crimp, 0.5);
      else if (kind === 'sleeve') colr = fold > 0.8 ? mix(gold, bright, 0.55 + 0.3 * h) : fold < 0.25 ? mix(gold, dark, 0.6) : mix(gold, h > 0.7 ? bright : gold, 0.4);
      else colr = h > 0.66 ? mix(gold, bright, 0.6) : h < 0.25 ? mix(gold, dark, 0.55) : gold;
      col.push(colr);
    }
    P.push(row);
    C.push(col);
  }
  // Flat facets: every triangle gets its own corners (non indexed), coloured by its first corner.
  const pos: number[] = [];
  const cc: number[] = [];
  const tri = (a: [number, number], b: [number, number], d: [number, number]): void => {
    const k = C[a[0]]![a[1]]!;
    for (const [i, j] of [a, b, d]) {
      const q = P[i]![j % cols]!;
      pos.push(q[0], q[1], q[2]);
      cc.push(k[0], k[1], k[2]);
    }
  };
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const j1 = (j + 1) % cols;
      // Outward winding (seen from outside, counter clockwise); the two poles are fans.
      if (i > 0) tri([i, j], [i + 1, j], [i, j1]);
      if (i < rows - 1) tri([i, j1], [i + 1, j], [i + 1, j1]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cc, 3));
  return finish([g], HARU_SOCKET_AT.mouth);
}

/** Gonzo's foil tooth for the `mouth` socket (P5-032, icon_foil_tooth; P7-147 a crumpled crown with a rim): a gold foil cap on the right incisor. */
export function makeFoilTooth(): Cosmetic {
  const geo = once('foilTooth', foilToothGeometry);
  // Satin gold with a faint warm glow so it still reads as gold in the night scenes (metal goes dark with little to reflect).
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.26, metalness: 0.72, emissive: 0x3a2606, emissiveIntensity: 1 });
  return wear('foilTooth', geo, mat);
}
