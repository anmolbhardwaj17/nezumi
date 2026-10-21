import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec3Tuple } from '../../core/events';
import { boxGeo, cylGeo } from '../human/parts';

/**
 * P3-012: the Kujo Pest Control bait box an exterminator lays at his route points (M16): a black tamper proof plastic station
 * 20 x 14 cm and 7 cm high (lower than the rat), a lid seam, an entry hole at each short end, two screw bosses, and a hazard
 * label on the lid (yellow with black stripes round a red disc, no writing; `decal_bait_box_label` is the art request, the
 * painted label stands in until it is delivered, `BAIT_BOX.label`). One merged vertex colour geometry and one material
 * shared by every box; `BaitBoxes` keeps the boxes of a region (no colliders: a laid box is a marker, the rat walks round it).
 */
export const BAIT_BOX = { w: 0.2, h: 0.07, d: 0.14, label: 'decal_bait_box_label' } as const;

let shared: { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial; users: number } | null = null;

function paint(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  g.deleteAttribute('uv');
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  return g;
}

/** The box authored with its base on y 0, long side along x, the entry holes on its ends. */
function buildGeometry(): THREE.BufferGeometry {
  const { w, h, d } = BAIT_BOX;
  const parts: THREE.BufferGeometry[] = [];
  parts.push(paint(boxGeo([w, h * 0.62, d], [0, h * 0.31, 0], [0, 0, 0], 0.012), 0x1a1b1d));
  parts.push(paint(boxGeo([w - 0.004, h * 0.4, d - 0.004], [0, h * 0.8 - 0.002, 0], [0, 0, 0], 0.014), 0x222326));
  // The lid seam (a darker band) and the entry holes at each end.
  parts.push(paint(boxGeo([w + 0.002, 0.004, d + 0.002], [0, h * 0.62, 0], [0, 0, 0], 0.0015), 0x0c0c0d));
  for (const s of [1, -1]) parts.push(paint(boxGeo([0.006, 0.03, 0.05], [s * (w / 2 + 0.0005), h * 0.32, 0], [0, 0, 0], 0.002), 0x050505));
  for (const [x, z] of [[0.07, 0.045], [-0.07, -0.045]] as const) parts.push(paint(cylGeo(0.007, 0.007, 0.004, [x, h + 0.001, z], [0, 0, 0], 10), 0x2c2d30));
  // The label on the lid: yellow, black diagonal stripes at its ends, a red disc in the middle.
  parts.push(paint(boxGeo([0.11, 0.002, 0.08], [0, h + 0.0005, 0], [0, 0, 0], 0.0008), 0xd4ad22));
  for (const s of [1, -1]) for (let i = 0; i < 3; i++) parts.push(paint(boxGeo([0.008, 0.0024, 0.03], [s * (0.035 + i * 0.008), h + 0.0007, s * 0.022], [0, 0.6, 0], 0.0006), 0x121212));
  parts.push(paint(cylGeo(0.016, 0.016, 0.0026, [0, h + 0.0008, 0], [0, 0, 0], 16), 0xa8281f));
  const geo = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  geo.computeBoundingSphere();
  return geo;
}

function acquire(): { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial } {
  if (!shared) shared = { geo: buildGeometry(), mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0 }), users: 0 };
  shared.users++;
  return shared;
}

function release(): void {
  if (!shared) return;
  shared.users--;
  if (shared.users > 0) return;
  shared.geo.dispose();
  shared.mat.dispose();
  shared = null;
}

/** One bait box mesh (shares the geometry and the material); dispose it with `disposeBaitBox`. */
export function makeBaitBox(name = 'bait_box'): THREE.Mesh {
  const s = acquire();
  const m = new THREE.Mesh(s.geo, s.mat);
  m.name = name;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function disposeBaitBox(m: THREE.Mesh): void {
  m.removeFromParent();
  release();
}

/** The bait boxes laid in a region (by the guard system's exterminators): placed on the floor, kept until the region goes. */
export class BaitBoxes {
  private readonly boxes: Array<{ mesh: THREE.Mesh; pos: Vec3Tuple; by: string }> = [];
  constructor(private readonly parent: THREE.Object3D) {}

  /**
   * A box on the floor at `pos` (its base), turned to `yaw`. Returns its index, or -1 when a box already lies there (P3-031:
   * a man on a patrol lays at the same spot every lap; one box stays).
   */
  place(pos: Vec3Tuple, yaw: number, by: string): number {
    if (this.boxes.some((b) => Math.hypot(b.pos[0] - pos[0], b.pos[2] - pos[2]) < BAIT_BOX.w && Math.abs(b.pos[1] - pos[1]) < 0.1)) return -1;
    const mesh = makeBaitBox(`bait_box:${this.boxes.length}`);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(0, yaw, 0);
    mesh.updateMatrixWorld();
    this.parent.add(mesh);
    this.boxes.push({ mesh, pos: [pos[0], pos[1], pos[2]], by });
    return this.boxes.length - 1;
  }

  get list(): ReadonlyArray<{ pos: Vec3Tuple; by: string }> {
    return this.boxes.map((b) => ({ pos: [...b.pos] as Vec3Tuple, by: b.by }));
  }

  dispose(): void {
    for (const b of this.boxes) disposeBaitBox(b.mesh);
    this.boxes.length = 0;
  }
}
