import * as THREE from 'three';
import type { PropSpec } from '../../systems/props';
import { CANS } from './data';

/**
 * M09's empty drink cans on the crate east of the bikes (P2-033): knockable props (a rat walking into one on the crate's
 * edge tips it off; it rings on the tile, a `knock` the guards take as a distraction). The library `can_drink`'s shape at
 * 6.6 by 12.7 cm: a steel body with a painted band in the can's colour, a pale lid with its tab. One geometry set shared by
 * the three, a band material per colour.
 */
export const CAN = { r: 0.033, h: 0.125, mass: 0.016, ring: 1.8 } as const;

export interface CansKit {
  specs(): PropSpec[];
  dispose(): void;
}

export function createCansKit(): CansKit {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const geo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const mat = (color: number, metalness: number, roughness: number, emissive = 0x000000): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({ color, metalness, roughness, emissive, emissiveIntensity: 0.4 });
    mats.push(m);
    return m;
  };
  const steel = mat(0xd2d4d8, 0.45, 0.35, 0x202224);
  const lid = mat(0xbfc2c6, 0.5, 0.3, 0x18191a);
  const body = geo(new THREE.CylinderGeometry(CAN.r, CAN.r, CAN.h - 0.016, 16));
  const neck = geo(new THREE.CylinderGeometry(CAN.r * 0.86, CAN.r, 0.012, 16));
  const top = geo(new THREE.CylinderGeometry(CAN.r * 0.86, CAN.r * 0.86, 0.004, 16));
  const band = geo(new THREE.CylinderGeometry(CAN.r + 0.0004, CAN.r + 0.0004, 0.07, 16, 1, true));
  const tab = geo(new THREE.BoxGeometry(0.014, 0.0015, 0.02));

  const build = (tint: number): THREE.Object3D => {
    const g = new THREE.Group();
    const paint = mat(tint, 0.2, 0.45, new THREE.Color(tint).multiplyScalar(0.18).getHex());
    // The prop's origin is the body's centre: parts sit about it.
    const b = new THREE.Mesh(body, steel);
    b.position.y = -0.008;
    const n = new THREE.Mesh(neck, steel);
    n.position.y = CAN.h / 2 - 0.016 + 0.006 - 0.008;
    const t = new THREE.Mesh(top, lid);
    t.position.y = CAN.h / 2 - 0.002;
    const p = new THREE.Mesh(band, paint);
    p.position.y = -0.004;
    const k = new THREE.Mesh(tab, lid);
    k.position.set(0.002, CAN.h / 2 + 0.0005, 0);
    g.add(b, n, t, p, k);
    for (const m of g.children) m.castShadow = true;
    g.name = 'm09_can';
    return g;
  };

  return {
    specs: () =>
      CANS.map((c) => ({
        id: c.id,
        shape: 'cylinder',
        half: [CAN.r, CAN.h / 2, CAN.r],
        pos: [c.at[0], c.at[1] + CAN.h / 2 + 0.002, c.at[2]],
        mass: CAN.mass,
        // Empty and thin walled: it rings on the tile (a tipped can lands slowly, the plain knock rule would make it a tap).
        ring: CAN.ring,
        mesh: build(c.tint),
      })),
    dispose() {
      for (const g of geos.splice(0)) g.dispose();
      for (const m of mats.splice(0)) m.dispose();
    },
  };
}
