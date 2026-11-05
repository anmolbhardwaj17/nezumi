import * as THREE from 'three';
import type { ColliderDesc } from '../../physics/colliders';
import { boxFromBounds } from '../../physics/colliders';
import { CAGE_BOX, STEP_CRATE, TABLE_RIM } from './data';

/**
 * P6-017: the sample crate pushed against Tetsu's table (Haru's way up to the bars: floor to crate to table top), the same blue
 * supply crate as route B's, the table's steel lip, and what keeps a rat on the table out of the wire: the cage's box. The region's table has no
 * way up (nothing climbed it before M43).
 */
export function stepCrateColliders(): ColliderDesc[] {
  const c = STEP_CRATE;
  return [
    boxFromBounds([c.x0, 0, c.z0], [c.x1, c.top, c.z1], { tag: 'm43_step_crate', surface: 'wood' }),
    // The steel lip along the table's north and east edges (a rat on the 20 cm strip by the cage stays on it); taller than drawn.
    boxFromBounds([TABLE_RIM.x0, TABLE_RIM.y0, TABLE_RIM.z1 - TABLE_RIM.t], [TABLE_RIM.x1, TABLE_RIM.y0 + 0.09, TABLE_RIM.z1], { tag: 'm43_table_rim', surface: 'metal' }),
    boxFromBounds([TABLE_RIM.x1 - TABLE_RIM.t, TABLE_RIM.y0, TABLE_RIM.z0], [TABLE_RIM.x1, TABLE_RIM.y0 + 0.09, TABLE_RIM.z1], { tag: 'm43_table_rim', surface: 'metal' }),
    // In the `item` group: solid to the rat, nothing to a camera's rays (the talk two-shot aims at a point inside it, Tetsu in the wire).
    boxFromBounds([CAGE_BOX.x0, CAGE_BOX.y0, CAGE_BOX.z0], [CAGE_BOX.x1, CAGE_BOX.y1, CAGE_BOX.z1], { tag: 'm43_tetsu_cage', surface: 'metal', group: 'item' }),
  ];
}

export function buildStepCrate(): { object: THREE.Object3D; dispose(): void } {
  const c = STEP_CRATE;
  const root = new THREE.Group();
  root.name = 'm43_step_crate';
  const body = new THREE.MeshStandardMaterial({ color: 0x3f5f7e, roughness: 0.6 });
  const rim = new THREE.MeshStandardMaterial({ color: 0x2f4a64, roughness: 0.55 });
  const label = new THREE.MeshStandardMaterial({ color: 0xc9cfd2, roughness: 0.8 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xb4bcc0, roughness: 0.35, metalness: 0.55 });
  const geos: THREE.BufferGeometry[] = [];
  const box = (min: [number, number, number], max: [number, number, number], m: THREE.Material): void => {
    const g = new THREE.BoxGeometry(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
    geos.push(g);
    const o = new THREE.Mesh(g, m);
    o.position.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    o.castShadow = true;
    o.receiveShadow = true;
    root.add(o);
  };
  box([c.x0, 0, c.z0], [c.x1, c.top, c.z1], body);
  // The lid's rim, two bands round the sides and a paper label on the aisle side (a rat reads the crate as a crate).
  box([c.x0 - 0.008, c.top - 0.02, c.z0 - 0.008], [c.x1 + 0.008, c.top + 0.002, c.z1 + 0.008], rim);
  box([c.x0 - 0.006, 0.09, c.z0 - 0.006], [c.x1 + 0.006, 0.11, c.z1 + 0.006], rim);
  box([c.x0 - 0.003, 0.14, (c.z0 + c.z1) / 2 - 0.07], [c.x0, 0.22, (c.z0 + c.z1) / 2 + 0.07], label);
  const r = TABLE_RIM;
  box([r.x0, r.y0, r.z1 - r.t], [r.x1, r.y0 + 0.045, r.z1], steel);
  box([r.x1 - r.t, r.y0, r.z0], [r.x1, r.y0 + 0.045, r.z1], steel);
  return {
    object: root,
    dispose: () => {
      root.removeFromParent();
      for (const g of geos) g.dispose();
      body.dispose();
      rim.dispose();
      label.dispose();
      steel.dispose();
    },
  };
}
