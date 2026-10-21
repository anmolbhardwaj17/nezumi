import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { RoofPartId } from '../../world/regions/shotengai/layout';

/**
 * M18's three roof parts at rat scale (P3-034), each lying on its junction box: a steel coil spring (2.6 cm long, on its side),
 * an LED bead (a 5 mm clear red dome on a black base with two bent silver legs) and a coil of copper wire (a 2.4 cm hank of
 * turns with a loose tail). Plain standard materials with a little emissive so each reads on the dark box under the roof; the
 * LED's dome glows a touch more (a part Karasu would trade for). One kit per region load: `place` makes a group for one part,
 * `dispose` frees every geometry and material.
 */
export interface PartKit {
  place(id: RoofPartId, pos: Vec3Tuple, yaw?: number): THREE.Group;
  dispose(): void;
}

export function createPartKit(): PartKit {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const geo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const mat = (color: number, emissive: number, roughness: number, metalness: number, emissiveIntensity = 0.3): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive, emissiveIntensity });
    mats.push(m);
    return m;
  };
  // Metal reads near black at metalness 0.8 in a dim place (knowledge: enamel), so the metals stay at 0.35 with a warm emissive.
  const steel = mat(0xc9d0d8, 0x5a6068, 0.35, 0.35, 0.6);
  const copper = mat(0xd8803a, 0x7a3a14, 0.4, 0.35, 0.6);
  const black = mat(0x1c1c20, 0x050505, 0.6, 0);
  const silver = mat(0xd0d4d8, 0x30343a, 0.3, 0.3, 0.4);
  const dome = mat(0xff4a3a, 0xff2a1c, 0.15, 0, 0.9);

  // The spring: a helix tube, 9 turns, 6 mm across, lying along x.
  const helix = (turns: number, r: number, len: number, wire: number, steps: number): THREE.TubeGeometry => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const a = u * turns * Math.PI * 2;
      pts.push(new THREE.Vector3(-len / 2 + u * len, Math.sin(a) * r, Math.cos(a) * r));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), steps, wire, 5, false);
  };
  const spring = geo(helix(9, 0.0032, 0.026, 0.0007, 180));
  // The LED: a dome, its base, two legs bent out flat.
  const ledDome = geo(new THREE.SphereGeometry(0.0026, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2));
  const ledBody = geo(new THREE.CylinderGeometry(0.0026, 0.0026, 0.004, 12));
  const ledRim = geo(new THREE.CylinderGeometry(0.003, 0.003, 0.0008, 12));
  const leg = geo(new THREE.BoxGeometry(0.0005, 0.0005, 0.011));
  // The wire coil: a hank of stacked turns (a few tori leaning against each other) and a loose tail.
  const turn = geo(new THREE.TorusGeometry(0.011, 0.0011, 5, 20));
  const tail = geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0.011, 0.001, 0), new THREE.Vector3(0.017, 0.0012, 0.004), new THREE.Vector3(0.022, 0.0008, 0.002), new THREE.Vector3(0.026, 0.0006, 0.007)]), 12, 0.0009, 4, false));

  const add = (g: THREE.Group, gm: THREE.BufferGeometry, m: THREE.Material, at: Vec3Tuple, rot: Vec3Tuple = [0, 0, 0]): THREE.Mesh => {
    const mesh = new THREE.Mesh(gm, m);
    mesh.position.set(at[0], at[1], at[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.castShadow = true;
    g.add(mesh);
    return mesh;
  };

  return {
    place(id, pos, yaw = 0) {
      const g = new THREE.Group();
      g.name = `m18_part_${id}`;
      if (id === 'spring') add(g, spring, steel, [0, 0.0039, 0]);
      else if (id === 'led') {
        add(g, ledRim, black, [0, 0.0004, 0]);
        add(g, ledBody, dome, [0, 0.0028, 0]);
        add(g, ledDome, dome, [0, 0.0048, 0]);
        add(g, leg, silver, [0.0012, 0.0003, 0.0055], [0, 0.15, 0]);
        add(g, leg, silver, [-0.0012, 0.0003, 0.0058], [0, -0.1, 0]);
      } else {
        for (let i = 0; i < 4; i++) add(g, turn, copper, [i * 0.0012 - 0.002, 0.0012 + i * 0.0006, i * 0.0008], [Math.PI / 2 - 0.12 + i * 0.05, 0, i * 0.2]);
        add(g, tail, copper, [0, 0, 0]);
      }
      g.position.set(pos[0], pos[1], pos[2]);
      g.rotation.y = yaw;
      return g;
    },
    dispose() {
      for (const x of geos) x.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
