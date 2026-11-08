import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { assets } from '../../assets/registry';
import { DecalBatch, type DecalPlacement } from './decals';

/**
 * Gas residue stains (P6-010 the den after the raid, moved here for P6-014 the gas chambers): a procedural soft stain (alpha
 * only, the tint is the material's) until `decal_gas_residue_floor` is delivered (its placeholder is an opaque square), then
 * the art through a decal batch.
 */

/** A stable 0..1 hash (never Math.random). */
const hash = (a: number, b: number): number => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** A residue stain: centre, size (m), turn; `wall` is a band on the wall from the floor up (`size` high), facing `yaw` (0 faces +z). */
export interface ResidueSpot {
  x: number;
  z: number;
  size: number;
  yaw: number;
  wall?: boolean;
  /** Stretch across x (floor) or along the wall (wall): a sprayer's path is longer than wide. */
  stretch?: number;
}

export const RESIDUE_TINT = 0xbdb986;
/**
 * The wall film: always the procedural drip spray (P6-049: the floor art on a wall read as a hard mustard sticker), a pale
 * desaturated grey beige at low opacity, so it is a soft stain on the brick, never a solid yellow patch or a glowing band.
 */
export const RESIDUE_WALL_TINT = 0xb2ae9c;
export const RESIDUE_WALL_OPACITY = 0.35;

/**
 * The procedural residue stain (alpha only, the tint is the material's): `wall` is a spray that runs down in drips, the
 * floor one a blotch with a darker tide line at its edge. 128 px, built once per hub visit.
 */
function residueTexture(wall: boolean): THREE.DataTexture {
  const N = 128;
  const px = new Uint8Array(N * N * 4);
  const noise = (x: number, y: number): number => {
    let v = 0;
    let amp = 0.5;
    let f = 3;
    for (let o = 0; o < 4; o++) {
      const ix = Math.floor(x * f);
      const iy = Math.floor(y * f);
      const fx = x * f - ix;
      const fy = y * f - iy;
      const sx = fx * fx * (3 - 2 * fx);
      const sy = fy * fy * (3 - 2 * fy);
      const h = (a: number, b: number): number => hash(a + o * 17, b + (wall ? 101 : 0));
      const top = h(ix, iy) + (h(ix + 1, iy) - h(ix, iy)) * sx;
      const bot = h(ix, iy + 1) + (h(ix + 1, iy + 1) - h(ix, iy + 1)) * sx;
      v += (top + (bot - top) * sy) * amp;
      amp *= 0.5;
      f *= 2;
    }
    return v / 0.94;
  };
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const u = (i + 0.5) / N - 0.5;
      const v = (j + 0.5) / N - 0.5;
      let a: number;
      // A fine mottle: the film is powdery, never a flat sheet of paint.
      const mottle = Math.pow(noise((i * 3.1) / N + 0.37, (j * 3.1) / N + 0.11), 1.4);
      if (wall) {
        // A band from the floor up (v -0.5 at the floor): its top edge ragged, thicker low down, streaks running down it,
        // fading out at both ends.
        const x = u + 0.5;
        const y = v + 0.5;
        const edge = 0.55 + 0.3 * (noise(x * 0.7, 0.3) - 0.5) * 2;
        const band = 1 - smooth(edge - 0.18, edge + 0.04, y);
        // Runs where the film slid down: thin denser lines inside the band (never above its top edge).
        const col = Math.floor(x * 22);
        const streak = hash(col, 5) > 0.6 ? Math.max(0, 1 - Math.abs((x * 22 - col - 0.5) * 2.6)) * band : 0;
        const ends = smooth(0, 0.18, x) * smooth(1, 0.82, x);
        a = (band * (0.45 + 0.55 * (1 - y)) * (0.35 + 0.65 * mottle) + streak * 0.5) * ends;
      } else {
        const r = Math.hypot(u, v) * 2 + (noise(i / N, j / N) - 0.5) * 0.55;
        const body = 1 - smooth(0.5, 0.95, r);
        // The dried edge: a thin, denser ring where the gas settled last.
        const tide = Math.exp(-(((r - 0.8) / 0.05) ** 2)) * 0.35;
        a = Math.min(0.85, body * (0.25 + 0.75 * mottle) + tide * body);
      }
      const k = (j * N + i) * 4;
      px[k] = 255;
      px[k + 1] = 255;
      px[k + 2] = 255;
      px[k + 3] = Math.round(Math.max(0, Math.min(1, a)) * 255);
    }
  }
  const t = new THREE.DataTexture(px, N, N, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  t.name = wall ? 'den_residue_wall' : 'den_residue_floor';
  return t;
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** A stain quad on the floor (1.5 mm up) or standing on the floor against the wall, from a spot. */
function stainQuad(s: ResidueSpot): THREE.BufferGeometry {
  const w = s.size * (s.stretch ?? 1);
  const h = s.size;
  const g = new THREE.PlaneGeometry(w, h);
  if (s.wall) {
    // Standing on the floor: its bottom edge 2 mm up.
    g.rotateY(s.yaw);
    g.translate(s.x, h / 2 + 0.002, s.z);
  } else {
    g.rotateX(-Math.PI / 2);
    g.rotateY(s.yaw);
    g.translate(s.x, 0.0015, s.z);
  }
  return g;
}

/**
 * P6-014: gas residue stains for any floor (the den after the raid, a gas chamber): the procedural soft stains (a floor mesh
 * and a wall mesh, only those with spots) until `decal_gas_residue_floor` is delivered, then the art in a decal batch on the
 * floor. Wall spots always keep the procedural drip spray (P6-049: the floor art stood on a wall as a flat sticker). `y`
 * lifts the whole set (a floor that is not at 0). `origin` is the decal batch's corner (x, z). `tint` and `opacity` override
 * the floor film's (a dark steel floor wants a duller, fainter film than the den's boards).
 */
export function buildResidueStains(spots: readonly ResidueSpot[], o: { name: string; origin: [number, number]; y?: number; tint?: number; opacity?: number }): { object: THREE.Object3D; dispose(): void } {
  const group = new THREE.Group();
  group.name = o.name;
  group.position.y = o.y ?? 0;
  const own: Array<{ dispose(): void }> = [];
  const art = assets.hasFile('decal_gas_residue_floor');
  const floorArt = art ? spots.filter((s) => !s.wall) : [];
  if (floorArt.length > 0) {
    const batch = new DecalBatch(20, o.origin);
    const list: DecalPlacement[] = floorArt.map((s) => ({ id: 'decal_gas_residue_floor', pos: [s.x, 0, s.z], yaw: s.yaw, scale: s.size * (s.stretch ?? 1), orient: 'ground', tint: o.tint ?? RESIDUE_TINT, opacity: o.opacity ?? 0.7 }));
    batch.addAll(list);
    const built = batch.build();
    group.add(built.group);
    own.push(built);
  }
  for (const wall of [false, true]) {
    const set = spots.filter((s) => (s.wall === true) === wall && (wall || !art));
    if (set.length === 0) continue;
    const geos = set.map(stainQuad);
    const geo = mergeGeometries(geos, false)!;
    for (const g of geos) g.dispose();
    const map = residueTexture(wall);
    const mat = new THREE.MeshStandardMaterial({ map, color: wall ? RESIDUE_WALL_TINT : (o.tint ?? RESIDUE_TINT), transparent: true, opacity: wall ? RESIDUE_WALL_OPACITY : (o.opacity ?? 0.6), roughness: 0.7, metalness: 0, depthWrite: false });
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -2;
    mat.polygonOffsetUnits = -2;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `${o.name}_${wall ? 'wall' : 'floor'}`;
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    group.add(mesh);
    own.push(geo, mat, map);
  }
  return { object: group, dispose: () => own.forEach((d) => d.dispose()) };
}
