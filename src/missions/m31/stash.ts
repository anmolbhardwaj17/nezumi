import * as THREE from 'three';

/**
 * M31's two pickups in the sentry's stash, at rat scale (P5-010): the MESSAGE the Dobu-kai took out of the capsule (M23 found
 * the capsule empty): an old paper slip folded in three, 5 cm by 3.4 cm, tied with a red cord and a little water stained; and
 * the eel scrap: a 7 cm strip of grilled eel, glazed dark brown with a charred skin side, a stub of bamboo skewer through it.
 * Plain standard materials with a little emissive so they read in the stash lamp's pool. Both lie flat (their y origin is
 * their underside).
 */
export interface StashKit {
  message: THREE.Group;
  eel: THREE.Group;
  dispose(): void;
}

export function createStashKit(): StashKit {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const geo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const mat = (color: number, emissive: number, roughness: number): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, emissive, emissiveIntensity: 0.3 });
    mats.push(m);
    return m;
  };
  const paper = mat(0xe8dcc0, 0x4a4230, 0.88);
  const stain = mat(0xb8a47e, 0x2a2416, 0.9);
  const cord = mat(0xb02a22, 0x3a0a08, 0.7);
  const glaze = mat(0x6a3416, 0x2a1006, 0.42);
  const skin = mat(0x2a1e18, 0x0a0806, 0.6);
  const bamboo = mat(0xc8b080, 0x3a3020, 0.8);

  // ---- The message: three folded panels (the top one a touch lifted at its edge), a stain, the cord round its middle.
  const message = new THREE.Group();
  message.name = 'm31_message';
  const W = 0.05;
  const D = 0.034;
  const panel = geo(new THREE.BoxGeometry(W, 0.0016, D));
  const p0 = new THREE.Mesh(panel, paper);
  p0.position.y = 0.0008;
  const p1 = new THREE.Mesh(panel, paper);
  p1.position.set(0.0006, 0.0026, -0.0004);
  p1.rotation.z = 0.025;
  const blot = new THREE.Mesh(geo(new THREE.CircleGeometry(0.008, 12)), stain);
  blot.rotation.x = -Math.PI / 2;
  blot.position.set(-0.012, 0.0036, 0.006);
  const tie = new THREE.Mesh(geo(new THREE.BoxGeometry(0.003, 0.0045, D + 0.002)), cord);
  tie.position.set(0.004, 0.0024, 0);
  const knot = new THREE.Mesh(geo(new THREE.SphereGeometry(0.0028, 8, 6)), cord);
  knot.position.set(0.004, 0.0048, D / 2 - 0.004);
  message.add(p0, p1, blot, tie, knot);
  for (const m of [p0, p1, blot, tie, knot]) m.castShadow = true;

  // ---- The eel scrap: a flattened glazed strip with a curl, the skin under it, a skewer stub through one end.
  const eel = new THREE.Group();
  eel.name = 'm31_eel';
  const strip = geo(new THREE.CapsuleGeometry(0.009, 0.05, 4, 10));
  strip.rotateZ(Math.PI / 2);
  strip.scale(1, 0.55, 1.3);
  const flesh = new THREE.Mesh(strip, glaze);
  flesh.position.y = 0.0062;
  flesh.rotation.y = 0.12;
  const under = new THREE.Mesh(strip, skin);
  under.scale.set(0.98, 0.6, 1.02);
  under.position.y = 0.0032;
  under.rotation.y = 0.12;
  const stick = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.0013, 0.0013, 0.05, 6)), bamboo);
  stick.rotation.z = Math.PI / 2;
  stick.rotation.y = 0.12;
  stick.position.set(-0.03, 0.006, 0.004);
  eel.add(flesh, under, stick);
  for (const m of [flesh, under, stick]) m.castShadow = true;

  return {
    message,
    eel,
    dispose: () => {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
