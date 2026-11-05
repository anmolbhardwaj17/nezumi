import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { assets } from '../assets/registry';
import { DecalBatch, type DecalPlacement } from '../world/prefabs/decals';
import { DEN, HATCH, TETSU } from '../world/regions/den/layout';

/**
 * P6-010: the den after the raid (GAME.md "Den after the raid"): from M41 done until the M50 ending the den hub shows the
 * raid's damage over the normal den build: pale gas residue on the floor where the sprayers walked and up the walls by
 * Tetsu's mat and the hatch, Obaa Miso's bowls knocked over (two upside down, one on its side by its shards, Tetsu's tea cup
 * rolled off his mat), and Tetsu's mat empty (`denLook`: he is not in the hub). The drain trap is gone (it was the raid's).
 *
 * A hub overlay like the clan: dynamic meshes added at the hub's load and taken away at its exit, never part of the den's
 * build, so the den keeps its bake (no rebake, no light, no collider; the bowls are ankle high clutter off the walk lines).
 * The residue is a procedural soft stain until `decal_gas_residue_floor` is delivered (the placeholder is an opaque square),
 * then the delivered art through the decal batch. Two draw calls for the bowls and shards, one or two for the residue.
 */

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

/** A knocked over bowl: where it lies, its turn, how it lies, and its radius (m). */
export interface FallenBowl {
  x: number;
  z: number;
  yaw: number;
  lie: 'upside' | 'side';
  r: number;
  /** Lying on this floor height (Tetsu's mat top for a cup still on it). */
  y?: number;
  /** Broken: a few shards beside it. */
  shards?: boolean;
}

const WALL_N = DEN.z1 - 0.012;
const WALL_E = DEN.x1 - 0.012;

/**
 * Where the residue lies: a faint film along the sprayers' lanes in the east room and the middle room, and a band low on
 * the walls they gassed (behind Tetsu's mat, where the grate's cold light shows it, and either side of the hatch). Floor
 * films stay out of the grate's moonlight pool in front of the mat (a pale film there blows out to mint).
 */
export const RESIDUE: readonly ResidueSpot[] = [
  // East room: in from the hatch, past the pups' nests (raid_den_a's lane).
  { x: 4.25, z: -0.5, size: 0.55, yaw: 0.3, stretch: 1.6 },
  { x: 3.0, z: -0.25, size: 0.48, yaw: 2.2, stretch: 1.3 },
  // Middle room: the pantry to the arch (raid_den_b's lane).
  { x: 0.1, z: 0.25, size: 0.55, yaw: 0.8, stretch: 1.5 },
  { x: -0.3, z: 1.05, size: 0.42, yaw: 2.6 },
  // Haru's room, where the arch man turned his torch and gas west.
  { x: -1.6, z: 0.35, size: 0.4, yaw: 1.7 },
  // The walls: bands from the floor up, behind Tetsu's mat and either side of the hatch.
  { x: TETSU.cx - 0.2, z: WALL_N, size: 0.34, yaw: Math.PI, wall: true, stretch: 3.2 },
  { x: WALL_E, z: HATCH.z - 0.55, size: 0.3, yaw: -Math.PI / 2, wall: true, stretch: 1.6 },
  { x: WALL_E, z: HATCH.z + 0.55, size: 0.26, yaw: -Math.PI / 2, wall: true, stretch: 1.4 },
];

/**
 * Obaa Miso's bowls knocked over by the search (on the open floor between the pier's east face, x -0.7, and her stove,
 * off the walk to her), and Tetsu's tea cup rolled off his mat.
 */
export const FALLEN_BOWLS: readonly FallenBowl[] = [
  { x: -0.63, z: -1.5, yaw: 0.4, lie: 'upside', r: 0.032 },
  { x: -0.18, z: -1.52, yaw: 2.1, lie: 'side', r: 0.03, shards: true },
  { x: 0.04, z: -1.4, yaw: 1.2, lie: 'upside', r: 0.028 },
  { x: TETSU.cx - 0.5, z: TETSU.cz - 0.48, yaw: 0.9, lie: 'side', r: 0.02 },
];

/** Glaze and clay colours (Obaa Miso's bowls: cream glaze, an indigo band at the rim, bare clay on the foot). */
const GLAZE = 0xbfb59a;
const BAND = 0x2c3a5c;
const CLAY = 0x8a6a4c;
const RESIDUE_TINT = 0xbdb986;
/** The wall film is darker: candle light close to the soot dark brick made a pale band read as a glow. */
const RESIDUE_WALL_TINT = 0x8a8660;

/** One bowl's lathe (rim up, foot on y 0): a rounded wall, a foot ring; vertex colours glaze, band, clay. */
function bowlGeometry(r: number): THREE.BufferGeometry {
  const h = r * 0.62;
  const pts: THREE.Vector2[] = [];
  // Outside from the foot up to the rim, then the lip, then the inside down to the well.
  const N = 10;
  pts.push(new THREE.Vector2(0.001, 0), new THREE.Vector2(r * 0.42, 0), new THREE.Vector2(r * 0.44, h * 0.12));
  for (let i = 1; i <= N; i++) {
    const t = i / N;
    pts.push(new THREE.Vector2(r * (0.44 + 0.56 * Math.sin((t * Math.PI) / 2)), h * (0.12 + 0.88 * t)));
  }
  const wall = r * 0.07;
  for (let i = N; i >= 1; i--) {
    const t = i / N;
    pts.push(new THREE.Vector2(r * (0.44 + 0.56 * Math.sin((t * Math.PI) / 2)) - wall, h * (0.12 + 0.88 * t) - (i === N ? wall * 0.4 : 0)));
  }
  pts.push(new THREE.Vector2(0.001, h * 0.16));
  const g = new THREE.LatheGeometry(pts, 20);
  g.deleteAttribute('uv');
  const pos = g.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / h;
    const rr = Math.hypot(pos.getX(i), pos.getZ(i)) / r;
    if (y < 0.13 && rr > 0.3) c.setHex(CLAY);
    else if (y > 0.8 && rr > 0.85) c.setHex(BAND);
    else c.setHex(GLAZE);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** Puts a piece down: turned, then lifted so its lowest point rests on `floor`. */
function restOn(g: THREE.BufferGeometry, rot: THREE.Euler, x: number, z: number, floor: number): void {
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(rot));
  g.computeBoundingBox();
  const b = g.boundingBox!;
  g.translate(x, floor - b.min.y, z);
}

/** A stable 0..1 hash (never Math.random). */
const hash = (a: number, b: number): number => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** The bowls and shards as one merged mesh (vertex colours, glossy glaze). */
function buildBowls(): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  FALLEN_BOWLS.forEach((b, k) => {
    const g = bowlGeometry(b.r);
    const floor = b.y ?? 0;
    // Upside down on its rim, or on its side with the rim toward the turn (a little rolled so it rests on rim and wall).
    const rot = b.lie === 'upside' ? new THREE.Euler(Math.PI, b.yaw, 0, 'YXZ') : new THREE.Euler(1.32, b.yaw, 0.18, 'YXZ');
    restOn(g, rot, b.x, b.z, floor);
    parts.push(g.index ? g.toNonIndexed() : g);
    if (!b.shards) return;
    // Shards: curved chips of the same glaze lying flat beside it.
    for (let i = 0; i < 4; i++) {
      const a = b.yaw + 0.9 + i * 1.3 + hash(k, i) * 0.6;
      const d = b.r * (1.3 + 0.5 * hash(i, k));
      const s = new THREE.CylinderGeometry(b.r * 0.95, b.r * 0.95, b.r * 0.06, 6, 1, true, 0, 0.45 + 0.35 * hash(k + 3, i));
      s.deleteAttribute('uv');
      const n = s.getAttribute('position').count;
      const col = new Float32Array(n * 3);
      const c = new THREE.Color(i === 1 ? BAND : GLAZE);
      for (let v = 0; v < n; v++) col.set([c.r, c.g, c.b], v * 3);
      s.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      restOn(s, new THREE.Euler(Math.PI / 2 + 0.2 * hash(i, 9), a, 0, 'YXZ'), b.x + Math.sin(a) * d, b.z + Math.cos(a) * d, floor);
      parts.push(s.index ? s.toNonIndexed() : s);
    }
  });
  const merged = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  merged.computeVertexNormals();
  merged.computeBoundingSphere();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(merged, mat);
  mesh.name = 'den_aftermath_bowls';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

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

/** The residue: the procedural stains (two meshes, floor and wall) or, once delivered, the residue art in a decal batch. */
function buildResidue(): { object: THREE.Object3D; dispose(): void } {
  const group = new THREE.Group();
  group.name = 'den_aftermath_residue';
  const own: Array<{ dispose(): void }> = [];
  if (assets.hasFile('decal_gas_residue_floor')) {
    const batch = new DecalBatch(20, [DEN.x0, DEN.z0]);
    const art = 1;
    const list: DecalPlacement[] = RESIDUE.map((s) => ({ id: 'decal_gas_residue_floor', pos: [s.x, s.wall ? s.size / 2 : 0, s.z], yaw: s.yaw, scale: (s.size / art) * (s.stretch ?? 1), orient: s.wall ? 'wall' : 'ground', tint: RESIDUE_TINT, opacity: 0.7 }));
    batch.addAll(list);
    const built = batch.build();
    group.add(built.group);
    own.push(built);
    return { object: group, dispose: () => own.forEach((d) => d.dispose()) };
  }
  for (const wall of [false, true]) {
    const spots = RESIDUE.filter((s) => (s.wall === true) === wall);
    const geos = spots.map(stainQuad);
    const geo = mergeGeometries(geos, false)!;
    for (const g of geos) g.dispose();
    const map = residueTexture(wall);
    const mat = new THREE.MeshStandardMaterial({ map, color: wall ? RESIDUE_WALL_TINT : RESIDUE_TINT, transparent: true, opacity: wall ? 0.5 : 0.6, roughness: 0.7, metalness: 0, depthWrite: false });
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -2;
    mat.polygonOffsetUnits = -2;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = wall ? 'den_aftermath_residue_wall' : 'den_aftermath_residue_floor';
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    group.add(mesh);
    own.push(geo, mat, map);
  }
  return { object: group, dispose: () => own.forEach((d) => d.dispose()) };
}

/** P6-010: the raided den's dressing as one group for the hub (`DenHub.populate` adds it while `denLook(save).raided`). */
export function buildDenAftermath(): { object: THREE.Group; dispose(): void; describe(): Record<string, unknown> } {
  const object = new THREE.Group();
  object.name = 'den_aftermath';
  const bowls = buildBowls();
  object.add(bowls);
  const residue = buildResidue();
  object.add(residue.object);
  object.updateMatrixWorld(true);
  return {
    object,
    dispose: () => {
      bowls.geometry.dispose();
      (bowls.material as THREE.Material).dispose();
      residue.dispose();
      object.removeFromParent();
    },
    describe: () => ({ bowls: FALLEN_BOWLS.map((b) => ({ pos: [b.x, b.y ?? 0, b.z], lie: b.lie })), residue: RESIDUE.length, art: assets.hasFile('decal_gas_residue_floor') }),
  };
}
