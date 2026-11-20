import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { assets } from '../assets/registry';
import { buildResidueStains, type ResidueSpot } from '../world/prefabs/residue';
import { DEN, HATCH, TETSU } from '../world/regions/den/layout';

export type { ResidueSpot };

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

/** P7-339: a non-indexed copy for merging; the indexed source is disposed (toNonIndexed() returns a new geometry). */
function flatten(g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!g.index) return g;
  const flat = g.toNonIndexed();
  g.dispose();
  return flat;
}

/** The bowls and shards as one merged mesh (vertex colours, glossy glaze). */
function buildBowls(): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  FALLEN_BOWLS.forEach((b, k) => {
    const g = bowlGeometry(b.r);
    const floor = b.y ?? 0;
    // Upside down on its rim, or on its side with the rim toward the turn (a little rolled so it rests on rim and wall).
    const rot = b.lie === 'upside' ? new THREE.Euler(Math.PI, b.yaw, 0, 'YXZ') : new THREE.Euler(1.32, b.yaw, 0.18, 'YXZ');
    restOn(g, rot, b.x, b.z, floor);
    parts.push(flatten(g));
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
      parts.push(flatten(s));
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

/** The residue: the procedural stains (two meshes, floor and wall) or, once delivered, the residue art in a decal batch. */
function buildResidue(): { object: THREE.Object3D; dispose(): void } {
  return buildResidueStains(RESIDUE, { name: 'den_aftermath_residue', origin: [DEN.x0, DEN.z0] });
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
