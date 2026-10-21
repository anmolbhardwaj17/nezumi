import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';

/**
 * M17's three floor scraps at the yakitori stall, at rat scale (P3-033): a chunk of grilled chicken thigh still on a broken
 * bit of skewer (3 cm), a drop of tare glaze (a glossy dark brown puddle 2.4 cm across with a smaller splash beside it), and a
 * bit of binchotan (a grey black lump 2 cm long with a faint ember on one face: "still warm"). Plain standard materials with
 * a little emissive so each reads on the dark wet asphalt under the stall bulb. One kit per region load: `place` makes a
 * group for one scrap, `dispose` frees every geometry and material.
 */
export type ScrapId = 'chicken_scrap' | 'tare_drop' | 'charcoal_bit';

export interface ScrapKit {
  place(id: ScrapId, pos: Vec3Tuple, yaw?: number): THREE.Group;
  dispose(): void;
}

export function createScrapKit(): ScrapKit {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const geo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const mat = (color: number, emissive: number, roughness: number, emissiveIntensity = 0.3): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, emissive, emissiveIntensity });
    mats.push(m);
    return m;
  };
  // Grilled chicken: a golden brown glaze with darker char on the ridges (vertex colours), the skewer pale bamboo.
  const chicken = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.42, metalness: 0, emissive: 0x3a1c08, emissiveIntensity: 0.35 });
  mats.push(chicken);
  const bamboo = mat(0xd9c28e, 0x2a2010, 0.7);
  const tare = mat(0x4a220c, 0x1a0802, 0.08, 0.4);
  const coal = mat(0x2a2a2e, 0x050506, 0.92, 0.2);
  const ember = mat(0x6a1c06, 0xff4a10, 0.6, 0.9);

  // The chunk: a squashed icosphere, its vertices pushed in and out by a fixed hash (lumpy meat), coloured darker on top.
  const chunk = geo(new THREE.IcosahedronGeometry(0.011, 2));
  {
    const p = chunk.attributes['position'] as THREE.BufferAttribute;
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      const h = Math.sin(x * 913.1 + y * 371.7 + z * 517.3) * 43758.5453;
      const k = 0.86 + 0.28 * (h - Math.floor(h));
      p.setXYZ(i, x * 1.35 * k, y * 0.72 * k, z * k);
      const top = Math.max(0, y / 0.011);
      const charred = top > 0.55 && k > 1.0;
      const c = charred ? [0.24, 0.12, 0.05] : [0.72 - top * 0.22, 0.42 - top * 0.14, 0.16 - top * 0.05];
      col.set(c, i * 3);
    }
    chunk.setAttribute('color', new THREE.BufferAttribute(col, 3));
    chunk.computeVertexNormals();
  }
  const skewer = geo(new THREE.CylinderGeometry(0.0013, 0.0013, 0.03, 6));
  skewer.rotateZ(Math.PI / 2);
  // The tare: a flat drop with a meniscus edge, and a small splash.
  const drop = geo(new THREE.SphereGeometry(0.012, 18, 6, 0, Math.PI * 2, 0, Math.PI / 2));
  drop.scale(1, 0.16, 0.8);
  const splash = geo(new THREE.SphereGeometry(0.004, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2));
  splash.scale(1, 0.25, 1);
  // The binchotan: a faceted lump (a low poly dodecahedron, longer than wide), the ember a thin patch on its south face.
  const lump = geo(new THREE.DodecahedronGeometry(0.0085, 0));
  lump.scale(1.2, 0.7, 0.8);
  const glow = geo(new THREE.CircleGeometry(0.0035, 10));

  const add = (g: THREE.Group, m: THREE.Mesh): THREE.Mesh => {
    m.castShadow = false;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };

  return {
    place(id, pos, yaw = 0) {
      const g = new THREE.Group();
      g.name = `m17_${id}`;
      g.position.set(pos[0], pos[1], pos[2]);
      g.rotation.set(0, yaw, 0);
      if (id === 'chicken_scrap') {
        add(g, new THREE.Mesh(chunk, chicken)).position.set(0, 0.0072, 0);
        const s = add(g, new THREE.Mesh(skewer, bamboo));
        s.position.set(0.012, 0.004, 0.002);
        s.rotation.set(0, 0.25, 0.08);
      } else if (id === 'tare_drop') {
        add(g, new THREE.Mesh(drop, tare)).position.set(0, 0.0004, 0);
        add(g, new THREE.Mesh(splash, tare)).position.set(0.017, 0.0003, 0.006);
      } else {
        add(g, new THREE.Mesh(lump, coal)).position.set(0, 0.0055, 0);
        const e = add(g, new THREE.Mesh(glow, ember));
        e.position.set(0.001, 0.0052, -0.0066);
        e.rotation.set(0, Math.PI, 0);
      }
      return g;
    },
    dispose() {
      for (const x of geos) x.dispose();
      for (const m of mats) m.dispose();
      geos.length = 0;
      mats.length = 0;
    },
  };
}
