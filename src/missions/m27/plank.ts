import * as THREE from 'three';
import type { BoxColliderDesc } from '../../physics/colliders';
import { WIN_AC } from '../../world/regions/rooftops/eastLayout';
import { SILL_PLANK } from './data';

/**
 * M27's plank back from Mori's sill (P6-080): two weathered slats side by side with a rope band near each end, lying from the
 * window unit's sun board over the slot to the sill's outer edge (`SILL_PLANK`). One tilted box collider (wood underfoot).
 * Plain standard materials (no texture: the script builds it at run time, outside the region's bake).
 */
export interface SillPlankKit {
  object: THREE.Object3D;
  colliders(): BoxColliderDesc[];
  dispose(): void;
}

/** The plank's tilt about z (radians, negative: it runs down to the east) and its length along that tilt. */
const P = SILL_PLANK;
const SLOPE = Math.atan2(P.y1 - P.y0, P.x1 - P.x0);
const LEN = Math.hypot(P.x1 - P.x0, P.y1 - P.y0);
/** The box's centre: the underside's middle, half a thickness up along the tilted normal. */
const CENTRE: [number, number, number] = [(P.x0 + P.x1) / 2 - (Math.sin(SLOPE) * P.t) / 2, (P.y0 + P.y1) / 2 + (Math.cos(SLOPE) * P.t) / 2, P.z];
const QUAT: [number, number, number, number] = [0, 0, Math.sin(SLOPE / 2), Math.cos(SLOPE / 2)];
/** Over the east parapet, between the window unit's edge and the slot (clear of the pigeon spikes under it). */
const WEST_BATTEN_X = WIN_AC.x1 + 0.1;

export function plankColliders(): BoxColliderDesc[] {
  return [{ shape: 'box', pos: [...CENTRE], half: [LEN / 2, P.t / 2, P.half], rot: [...QUAT], surface: 'wood', tag: 'm27_plank' }];
}

export function createSillPlank(): SillPlankKit {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const geo = <T extends THREE.BufferGeometry>(g: T): T => (geos.push(g), g);
  const mat = (color: number, roughness = 0.92): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0 });
    mats.push(m);
    return m;
  };
  const group = new THREE.Group();
  group.name = 'm27_plank';
  // The tilted frame: x along the plank, y its normal, z across.
  const frame = new THREE.Group();
  frame.position.set(...CENTRE);
  frame.rotation.z = SLOPE;
  group.add(frame);
  // Two slats with a hairline gap, one a shade darker (old boards, not one new plank).
  const gap = 0.008;
  const slatW = P.half - gap / 2;
  const slatGeo = geo(new THREE.BoxGeometry(LEN, P.t, slatW));
  for (const [side, color] of [[-1, 0x5c4636], [1, 0x503d2f]] as const) {
    const slat = new THREE.Mesh(slatGeo, mat(color));
    slat.position.z = side * (gap / 2 + slatW / 2);
    slat.castShadow = true;
    slat.receiveShadow = true;
    frame.add(slat);
  }
  // A batten under each end across both slats (it keeps them together), and a rope band round the slats near each end.
  const battenGeo = geo(new THREE.BoxGeometry(0.045, 0.018, P.half * 2 - 0.01));
  const ropeGeo = geo(new THREE.BoxGeometry(0.022, P.t + 0.008, P.half * 2 + 0.01));
  const batten = mat(0x342a21);
  const rope = mat(0x857452, 0.98);
  // The battens hang in the open (west: over the parapet past the unit's edge; east: just inside the slot, off the sill's edge).
  const local = (x: number): number => (x - (P.x0 + P.x1) / 2) / Math.cos(SLOPE);
  for (const x of [local(WEST_BATTEN_X), local(P.x1 - 0.1)]) {
    const b = new THREE.Mesh(battenGeo, batten);
    b.position.set(x, -P.t / 2 - 0.009, 0);
    frame.add(b);
  }
  for (const x of [local(P.x0 + 0.12), local(P.x1 - 0.17)]) {
    const r = new THREE.Mesh(ropeGeo, rope);
    r.position.set(x, 0, 0);
    frame.add(r);
  }
  return {
    object: group,
    colliders: plankColliders,
    dispose: () => {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
