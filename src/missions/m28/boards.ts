import * as THREE from 'three';
import type { ColliderDesc } from '../../physics/colliders';
import type { Vec3Tuple } from '../../core/events';
import { BOARD_T, BOARD_W, BOARDS, type BoardSpec } from './data';

/**
 * M28's flood boards (P4-032): old floorboards the young clan leaned on the den's high places, so a rat in the rising water
 * can always get out of it (a swimmer cannot jump and climbs out only onto an edge 12 cm over the water): onto the shrine dais
 * (0.7 m), over the matchbox chest between the west and middle rooms (0.47 m, both sides) and onto Miso's pantry (0.53 m, the
 * pantry shelf run's way up). Each is a 13 cm plank at about 30 degrees, its foot on the floor and its head on the top's edge
 * flush with the top: a box collider (walked like any slope under the 45 degree limit) and a plank with nail heads and a
 * darker water line. Added by the mission script for the run (not part of the den's build: no bake change).
 */
export interface BoardKit {
  object: THREE.Group;
  colliders(): ColliderDesc[];
  dispose(): void;
}

/** The plank's frame: centre of the box, its rotation, length, and the basis (x across, y the plank's normal, z up the slope). */
export function boardFrame(b: BoardSpec): { center: Vec3Tuple; rot: [number, number, number, number]; length: number; x: THREE.Vector3; y: THREE.Vector3; z: THREE.Vector3 } {
  const a = new THREE.Vector3(...b.from);
  const c = new THREE.Vector3(...b.to);
  const z = c.clone().sub(a);
  const length = z.length();
  z.normalize();
  const x = new THREE.Vector3(0, 1, 0).cross(z).normalize();
  const y = z.clone().cross(x).normalize();
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  const mid = a.clone().add(c).multiplyScalar(0.5).addScaledVector(y, -BOARD_T / 2);
  return { center: [mid.x, mid.y, mid.z], rot: [q.x, q.y, q.z, q.w], length, x, y, z };
}

/** The walking surface's height along a board's centre line at horizontal distance `s` from its foot (tests). */
export function boardTopAt(b: BoardSpec, s: number): number {
  const run = Math.hypot(b.to[0] - b.from[0], b.to[2] - b.from[2]);
  const k = Math.max(0, Math.min(1, s / run));
  return b.from[1] + (b.to[1] - b.from[1]) * k;
}

/** The wedge under a board: its foot on the floor, the horizontal run and the rise, the across axis and a basis for panels. */
function wedgeFrame(b: BoardSpec): { foot: THREE.Vector3; run: number; rise: number; across: THREE.Vector3; basis: THREE.Matrix4 } {
  const foot = new THREE.Vector3(...b.from);
  const h = new THREE.Vector3(b.to[0] - b.from[0], 0, b.to[2] - b.from[2]);
  const run = h.length();
  h.normalize();
  const up = new THREE.Vector3(0, 1, 0);
  const across = h.clone().cross(up).normalize();
  return { foot, run, rise: b.to[1] - b.from[1], across, basis: new THREE.Matrix4().makeBasis(h, up, across) };
}

/**
 * A board's collider: the solid wedge from its walking surface down to the floor (convex: foot edge, head edge, the floor under
 * the head), so the slope is walked and nothing gets in under it.
 */
export function boardCollider(b: BoardSpec): ColliderDesc {
  const w = wedgeFrame(b);
  const half = BOARD_W / 2;
  const pts: number[] = [];
  const top = new THREE.Vector3(...b.to);
  const headFloor = new THREE.Vector3(b.to[0], b.from[1], b.to[2]);
  for (const p of [w.foot, top, headFloor]) {
    for (const s of [-1, 1]) {
      const q = p.clone().addScaledVector(w.across, s * half);
      pts.push(q.x, q.y, q.z);
    }
  }
  return { shape: 'convex', points: pts, surface: 'wood', tag: b.id };
}

export function createBoards(list: readonly BoardSpec[] = BOARDS): BoardKit {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const geo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const mat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };
  // Old pine gone grey brown, a darker band where the floods soaked it, black iron nail heads.
  const wood = mat(new THREE.MeshStandardMaterial({ color: 0x9a7b58, roughness: 0.86, metalness: 0 }));
  const soaked = mat(new THREE.MeshStandardMaterial({ color: 0x5e4a36, roughness: 0.6, metalness: 0 }));
  const iron = mat(new THREE.MeshStandardMaterial({ color: 0x2c2724, roughness: 0.55, metalness: 0.4 }));
  const object = new THREE.Group();
  object.name = 'm28_boards';
  const side = mat(new THREE.MeshStandardMaterial({ color: 0x6f5640, roughness: 0.9, metalness: 0 }));
  for (const b of list) {
    const f = boardFrame(b);
    const g = new THREE.Group();
    g.name = b.id;
    g.position.set(...f.center);
    g.quaternion.set(...f.rot);
    // The plank (its foot runs 3 cm into the floor, its head ends on the top's edge).
    const plank = new THREE.Mesh(geo(new THREE.BoxGeometry(BOARD_W, BOARD_T, f.length + 0.03)), wood);
    plank.position.z = -0.015;
    // The soaked lower end: a slightly larger sleeve over the bottom 22 cm.
    const band = new THREE.Mesh(geo(new THREE.BoxGeometry(BOARD_W + 0.002, BOARD_T + 0.002, 0.22)), soaked);
    band.position.z = -f.length / 2 + 0.08;
    // A grain groove along the top and a split near the head.
    const groove = new THREE.Mesh(geo(new THREE.BoxGeometry(0.004, 0.002, f.length * 0.8)), soaked);
    groove.position.set(0.03, BOARD_T / 2, -0.02);
    const split = new THREE.Mesh(geo(new THREE.BoxGeometry(0.003, 0.002, 0.12)), soaked);
    split.position.set(-0.04, BOARD_T / 2, f.length / 2 - 0.09);
    g.add(plank, band, groove, split);
    // Two nail heads near each end, a little proud of the top.
    const nail = geo(new THREE.CylinderGeometry(0.004, 0.004, 0.002, 8));
    for (const zz of [-f.length / 2 + 0.06, f.length / 2 - 0.04]) {
      for (const xx of [-0.05, 0.05]) {
        const n = new THREE.Mesh(nail, iron);
        n.position.set(xx, BOARD_T / 2 + 0.0008, zz);
        g.add(n);
      }
    }
    object.add(g);
    // Under it, two offcut side boards and a back board make it a solid wedge (no rat walks in under a ramp).
    const w = wedgeFrame(b);
    const tri = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(w.run, 0), new THREE.Vector2(w.run, w.rise - BOARD_T)]);
    const panel = geo(new THREE.ExtrudeGeometry(tri, { depth: 0.012, bevelEnabled: false }));
    for (const s of [-1, 1]) {
      const m = new THREE.Mesh(panel, side);
      m.matrixAutoUpdate = false;
      const across = s < 0 ? -(BOARD_W / 2 - 0.004) : BOARD_W / 2 - 0.016;
      m.matrix.copy(w.basis).setPosition(w.foot.clone().addScaledVector(w.across, across));
      object.add(m);
    }
  }
  object.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });
  return {
    object,
    colliders: () => list.map((b) => boardCollider(b)),
    dispose() {
      object.removeFromParent();
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
