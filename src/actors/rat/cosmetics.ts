import * as THREE from 'three';
import type { Cosmetic } from './ratModel';

/**
 * Placeholder cosmetics built from primitives, used to prove the sockets. Real shop items replace these. Each returns
 * an object positioned relative to its socket (see RatModel.sockets) and a `dispose` for its geometry and materials.
 */
function make(object: THREE.Object3D, own: Array<{ dispose(): void }>): Cosmetic {
  object.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true;
  });
  return { object, dispose: () => own.forEach((d) => d.dispose()) };
}

/** Sunglasses for the `eyes` socket (centered between the eyes, +z forward). */
export function makeSunglasses(): Cosmetic {
  const g = new THREE.Group();
  g.name = 'cosmetic:sunglasses';
  const lens = new THREE.MeshStandardMaterial({ color: 0x08090d, roughness: 0.08, metalness: 0.5 });
  const frame = new THREE.MeshStandardMaterial({ color: 0x15161c, roughness: 0.4, metalness: 0.2 });
  const lensGeo = new THREE.BoxGeometry(0.0155, 0.0125, 0.0026);
  const bridge = new THREE.BoxGeometry(0.012, 0.0022, 0.0022);
  const arm = new THREE.BoxGeometry(0.0022, 0.0022, 0.03);
  const rim = new THREE.BoxGeometry(0.0172, 0.0142, 0.0016);
  for (const s of [1, -1]) {
    const l = new THREE.Mesh(lensGeo, lens);
    l.position.set(s * 0.0205, 0.0, 0.0062);
    const r = new THREE.Mesh(rim, frame);
    r.position.set(s * 0.0205, 0.0, 0.0052);
    const a = new THREE.Mesh(arm, frame);
    a.position.set(s * 0.0285, 0.001, -0.007);
    a.rotation.y = -s * 0.12;
    g.add(l, r, a);
  }
  const b = new THREE.Mesh(bridge, frame);
  b.position.set(0, 0.0015, 0.0062);
  g.add(b);
  return make(g, [lens, frame, lensGeo, bridge, arm, rim]);
}

/** Chain with a pendant for the `neck` socket. `color` gold by default; Gonzo wears silver pull tabs. */
export function makeChain(color = 0xd9a82a): Cosmetic {
  const g = new THREE.Group();
  g.name = 'cosmetic:chain';
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.28, metalness: 0.9 });
  const linkGeo = new THREE.BoxGeometry(0.0095, 0.0058, 0.0045);
  const links = 16;
  const R = 0.0335;
  for (let i = 0; i < links; i++) {
    const a = (i / links) * Math.PI * 2;
    const m = new THREE.Mesh(linkGeo, mat);
    m.position.set(Math.sin(a) * R * 0.95, Math.cos(a) * R - 0.003, 0);
    m.rotation.z = -a + Math.PI / 2;
    m.rotation.x = i % 2 === 0 ? 0 : Math.PI / 2;
    g.add(m);
  }
  const coinGeo = new THREE.CylinderGeometry(0.0075, 0.0075, 0.0026, 8);
  const coin = new THREE.Mesh(coinGeo, mat);
  coin.rotation.x = Math.PI / 2;
  coin.position.set(0, -R - 0.0075, 0.0);
  g.add(coin);
  // Chest-sized chain hangs a little forward of the neck centre.
  g.position.set(0, 0, 0.008);
  g.rotation.x = 0.45;
  return make(g, [mat, linkGeo, coinGeo]);
}

/** A bent-pin earring for an ear socket. */
export function makeEarring(): Cosmetic {
  const g = new THREE.Group();
  g.name = 'cosmetic:earring';
  const mat = new THREE.MeshStandardMaterial({ color: 0xc9ccd2, roughness: 0.25, metalness: 0.95 });
  const geo = new THREE.TorusGeometry(0.0052, 0.0010, 4, 8, Math.PI * 1.8);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(0, -0.0045, 0.0);
  m.rotation.y = Math.PI / 2;
  g.add(m);
  return make(g, [mat, geo]);
}

/** Toothpick for the `mouth` socket. */
export function makeToothpick(): Cosmetic {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xcaa56a, roughness: 0.7 });
  const geo = new THREE.CylinderGeometry(0.0008, 0.0008, 0.03, 4);
  const m = new THREE.Mesh(geo, mat);
  m.rotation.z = Math.PI / 2;
  m.rotation.y = 0.5;
  m.position.set(0.006, 0.001, 0.0);
  g.add(m);
  return make(g, [mat, geo]);
}

/** A small sealed message capsule for the `mouth` socket (the carry pose). */
export function makeCapsule(): Cosmetic {
  const g = new THREE.Group();
  g.name = 'cosmetic:capsule';
  const mat = new THREE.MeshStandardMaterial({ color: 0xe2382b, roughness: 0.35, metalness: 0.1 });
  const geo = new THREE.CapsuleGeometry(0.0055, 0.022, 3, 8);
  const m = new THREE.Mesh(geo, mat);
  m.rotation.z = Math.PI / 2;
  m.position.set(0, -0.001, 0.003);
  g.add(m);
  return make(g, [mat, geo]);
}

/** A bandage ring for the `tail` socket. */
export function makeBandage(): Cosmetic {
  const g = new THREE.Group();
  g.name = 'cosmetic:bandage';
  const mat = new THREE.MeshStandardMaterial({ color: 0xe9e4d6, roughness: 0.9, side: THREE.DoubleSide });
  const geo = new THREE.CylinderGeometry(0.0062, 0.0058, 0.016, 7, 1, true);
  const m = new THREE.Mesh(geo, mat);
  m.rotation.x = Math.PI / 2;
  g.add(m);
  return make(g, [mat, geo]);
}

/** A bandana for the `head` socket. */
export function makeBandana(color = 0xe2382b): Cosmetic {
  const g = new THREE.Group();
  g.name = 'cosmetic:bandana';
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
  const geo = new THREE.CylinderGeometry(0.028, 0.029, 0.007, 9, 1, true, -Math.PI * 0.62, Math.PI * 1.24);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(0, -0.014, 0.0);
  m.rotation.x = -0.35;
  mat.side = THREE.DoubleSide;
  g.add(m);
  return make(g, [mat, geo]);
}

/** A haori made from a silk tea bag, draped over the back for the `body` socket. */
export function makeHaori(): Cosmetic {
  const g = new THREE.Group();
  g.name = 'cosmetic:haori';
  const mat = new THREE.MeshStandardMaterial({ color: 0xd2bd8f, roughness: 0.75, side: THREE.DoubleSide });
  const geo = new THREE.CylinderGeometry(0.0405, 0.0405, 0.08, 10, 1, true, -Math.PI * 0.5 - 0.15, Math.PI + 0.3);
  const m = new THREE.Mesh(geo, mat);
  m.rotation.x = Math.PI / 2;
  m.position.set(0, -0.004, -0.004);
  g.add(m);
  return make(g, [mat, geo]);
}

export const COSMETIC_MAKERS = {
  sunglasses: makeSunglasses,
  chain: () => makeChain(),
  silverChain: () => makeChain(0xb9bdc4),
  earring: makeEarring,
  toothpick: makeToothpick,
  capsule: makeCapsule,
  bandage: makeBandage,
  bandana: () => makeBandana(0x5b5a2e),
  haori: makeHaori,
} as const;
export type CosmeticId = keyof typeof COSMETIC_MAKERS;
