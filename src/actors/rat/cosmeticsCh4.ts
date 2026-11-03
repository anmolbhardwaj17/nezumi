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
 * round so the white never shows, and `stub` longer at the tip (the toothpick-like stub that reads from the front). The
 * cross-section is squared off (`square` < 1 flattens the round), the foil crinkled into flat facets (`crinkle`, only
 * ever outward, so the round core of radii `r` is always inside the foil). The incisors touch at the midline, so the cap
 * sits `out` toward its own side of the tooth and its inner edge only just passes the midline: the other incisor stays
 * white beside it. The crown is cut flat `top` over the tooth's centre: the mouth line runs across the tooth's root, and
 * a cap any higher would cover it (the last half millimetre of the root hides under that dark line).
 */
export const FOIL_TOOTH = { side: -1 as 1 | -1, r: [0.0018, 0.0036, 0.0016] as V3, out: 0.0003, down: 0.0011, top: 0.00065, square: 0.7, crinkle: 0.00008, rows: 9, cols: 14 } as const;

function foilToothGeometry(): THREE.BufferGeometry {
  const c0 = haruIncisor(FOIL_TOOTH.side);
  const c: V3 = [c0[0] + FOIL_TOOTH.side * FOIL_TOOTH.out, c0[1] - FOIL_TOOTH.down, c0[2]];
  const yTop = c0[1] + FOIL_TOOTH.top;
  const [rx, ry, rz] = FOIL_TOOTH.r;
  const { rows, cols, square, crinkle } = FOIL_TOOTH;
  const gold = rgb(0xd9a82a);
  const bright = rgb(0xf4d77c);
  const dark = rgb(0x9c6d18);
  const crimp = rgb(0x7a5414);
  const sgn = (v: number, k: number): number => Math.sign(v) * Math.abs(v) ** k;
  // A lat-long shell: ring i from the top (inside the gum) to the tip, each ring a squared oval.
  const P: V3[][] = [];
  const C: Rgb[][] = [];
  for (let i = 0; i <= rows; i++) {
    const th = (i / rows) * Math.PI;
    const ringY = Math.cos(th);
    const ringR = Math.sin(th);
    const row: V3[] = [];
    const col: Rgb[] = [];
    for (let j = 0; j < cols; j++) {
      const ph = (j / cols) * Math.PI * 2;
      const n = 1 + (i > 0 && i < rows ? (crinkle * hash2(i * 7.1, j * 3.3)) / rx : 0);
      // Squared cross-section (a crown, not a bead).
      const sx = sgn(Math.sin(ph), square) * ringR * n;
      const czv = sgn(Math.cos(ph), square) * ringR * n;
      const y = c[1] + ringY * ry * n;
      row.push([c[0] + sx * rx, Math.min(y, yTop), c[2] + czv * rz]);
      // Foil: gold facets, some catching light, some in a crease; a dark crimp where it is folded flat over the top.
      const h = hash2(i * 13.7 + 1, j * 5.9 + 2);
      let k: Rgb = h > 0.72 ? mix(gold, bright, 0.75) : h < 0.2 ? mix(gold, dark, 0.6) : gold;
      if (y >= yTop) k = mix(k, crimp, 0.55);
      col.push(k);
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
      // Outward winding (seen from outside, counter clockwise).
      if (i > 0) tri([i, j], [i + 1, j], [i, j1]);
      if (i < rows - 1) tri([i, j1], [i + 1, j], [i + 1, j1]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cc, 3));
  return finish([g], HARU_SOCKET_AT.mouth);
}

/** Gonzo's foil tooth for the `mouth` socket (P5-032, icon_foil_tooth): a crinkled gold foil cap on the right incisor. */
export function makeFoilTooth(): Cosmetic {
  const geo = once('foilTooth', foilToothGeometry);
  // Satin gold with a faint warm glow so it still reads as gold in the night scenes (metal goes dark with little to reflect).
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.7, emissive: 0x3a2606, emissiveIntensity: 1 });
  return wear('foilTooth', geo, mat);
}
