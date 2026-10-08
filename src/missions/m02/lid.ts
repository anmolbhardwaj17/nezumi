import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import { LID } from './data';

/**
 * The pot lid the script knocks off the range (M02 beat 4). Pure kinematics (`lidPose`) so a test can check where it lands,
 * plus the mesh. It falls 95 cm in 0.44 s with a half turn, hits the tile, bounces twice and rattles flat; the first hit
 * is the loud one (`LID_HITS`), the script plays the clang and emits the noise then.
 */
const G = 9.81;
export const LID_FALL = Math.sqrt((2 * (LID.from[1] - LID.land[1])) / G);
/** Times (s after the knock) of the three hits on the floor, loudest first. */
export const LID_HITS: readonly number[] = [LID_FALL, LID_FALL + 0.224, LID_FALL + 0.336];
/** The lid is at rest after this long. */
export const LID_REST = LID_FALL + 1.4;

export interface LidPose {
  pos: Vec3Tuple;
  /** Tilt (rad) about the x axis and the spin about y. */
  tilt: number;
  spin: number;
}

export function lidPose(t: number): LidPose {
  const [fx, fy, fz] = LID.from;
  const [lx, ly, lz] = LID.land;
  if (t <= 0) return { pos: [fx, fy, fz], tilt: 0, spin: 0 };
  if (t < LID_FALL) {
    const k = t / LID_FALL;
    // Slides off the plate edge, turning over as it drops.
    return { pos: [fx + (lx - fx) * k, fy - 0.5 * G * t * t, fz + (lz - fz) * k], tilt: 0.9 * Math.sin(k * Math.PI * 0.9), spin: 3 * k };
  }
  const s = t - LID_FALL;
  // Two decaying bounces (each a parabola), then a rattling rock on its rim that dies out.
  const bounce = (tt: number, v: number): number => Math.max(0, v * tt - 0.5 * G * tt * tt);
  const v1 = 1.1;
  const t1 = (2 * v1) / G; // 0.224 s, the second bounce takes 0.112 s more
  let y = ly;
  if (s < t1) y += bounce(s, v1);
  else if (s < t1 + 0.2) y += bounce(s - t1, 0.55);
  const rest = Math.max(0, 1 - s / 1.4);
  const tilt = 0.5 * rest * rest * Math.cos(s * 34);
  return { pos: [lx + 0.02 * Math.min(1, s * 2), y, lz + 0.03 * Math.min(1, s * 2)], tilt, spin: 3 + s * 1.5 * rest };
}

export interface LidMesh {
  object: THREE.Group;
  /** Puts the lid at `t` seconds after the knock (before the knock it lies on the burner). */
  set(t: number): void;
  dispose(): void;
}

export function createLid(): LidMesh {
  const profile: THREE.Vector2[] = [
    [0, 0.0],
    [0.088, 0.0],
    [0.1, 0.004],
    [0.1, 0.01],
    [0.092, 0.012],
    [0.05, 0.016],
    [0.02, 0.017],
    [0.0, 0.017],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const geos = [new THREE.LatheGeometry(profile, 24), new THREE.TorusGeometry(0.014, 0.004, 6, 12), new THREE.CylinderGeometry(0.004, 0.004, 0.012, 6)];
  const steel = new THREE.MeshStandardMaterial({ color: 0xc8cdd3, roughness: 0.32, metalness: 0.5, emissive: 0x20262c, emissiveIntensity: 0.5, side: THREE.DoubleSide });
  const dark = new THREE.MeshStandardMaterial({ color: 0x20242a, roughness: 0.6, metalness: 0.2 });
  const object = new THREE.Group();
  object.name = 'm02_pot_lid';
  const dish = new THREE.Mesh(geos[0] as THREE.BufferGeometry, steel);
  const ring = new THREE.Mesh(geos[1] as THREE.BufferGeometry, dark);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.026;
  const post = new THREE.Mesh(geos[2] as THREE.BufferGeometry, dark);
  post.position.y = 0.021;
  object.add(dish, ring, post);
  for (const m of object.children) m.castShadow = true;
  const set = (t: number): void => {
    const p = lidPose(t);
    object.position.set(...p.pos);
    object.rotation.set(p.tilt, p.spin, 0);
  };
  set(0);
  return {
    object,
    set,
    dispose() {
      object.removeFromParent();
      for (const g of geos) g.dispose();
      steel.dispose();
      dark.dispose();
    },
  };
}
