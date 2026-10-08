import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Cosmetic } from './ratModel';
import type { Sdf } from './sdf';
import { resolveRatParams } from './params';
import { ratBodyField, TORSO_SOCKETS } from './ratShape';
import { buildRatSkeleton } from './skeleton';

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

/** Sunglasses for the `eyes` socket (centered between the eyes, +z forward). Lenses wrap round the face over each eye. */
export function makeSunglasses(): Cosmetic {
  const g = new THREE.Group();
  g.name = 'cosmetic:sunglasses';
  const lens = new THREE.MeshStandardMaterial({ color: 0x08090d, roughness: 0.08, metalness: 0.5 });
  const frame = new THREE.MeshStandardMaterial({ color: 0x15161c, roughness: 0.4, metalness: 0.2 });
  const lensGeo = new THREE.SphereGeometry(1, 18, 12);
  lensGeo.scale(0.0072, 0.0058, 0.0011);
  const bridge = new THREE.BoxGeometry(0.02, 0.0018, 0.0018);
  const rim = new THREE.TorusGeometry(1, 0.1, 5, 20);
  rim.scale(0.0073, 0.0059, 0.0062);
  const armGeo = new THREE.BoxGeometry(0.002, 0.002, 1);
  // P2-052: the beady eyes sit on the side of a narrower head (eye centre x 0.0135), so the lenses sit closer in and turn
  // further to the side, each just over its eye.
  const turn = 0.62;
  const LX = 0.0168;
  const LZ = 0.0036;
  for (const s of [1, -1]) {
    const l = new THREE.Mesh(lensGeo, lens);
    l.position.set(s * LX, 0.0, LZ);
    l.rotation.y = s * turn;
    const r = new THREE.Mesh(rim, frame);
    r.position.set(s * LX, 0.0, LZ);
    r.rotation.y = s * turn;
    // Arm: from the outer corner of the lens back along the side of the head to the ear.
    const sx = s * (LX + 0.0072 * Math.cos(turn));
    const sz = LZ - 0.0072 * Math.sin(turn);
    const ex = s * 0.0162;
    const ez = -0.0165;
    const a = new THREE.Mesh(armGeo, frame);
    const len = Math.hypot(ex - sx, ez - sz);
    a.scale.z = len;
    a.position.set((sx + ex) / 2, 0.0008, (sz + ez) / 2);
    a.rotation.y = Math.atan2(ex - sx, ez - sz);
    g.add(l, r, a);
  }
  const b = new THREE.Mesh(bridge, frame);
  b.position.set(0, 0.0026, 0.0086);
  g.add(b);
  return make(g, [lens, frame, lensGeo, bridge, rim, armGeo]);
}

/**
 * Chain with a pendant for the `neck` socket. `color` gold by default; Gonzo wears silver pull tabs. Rounded links lie
 * along the neck (the neck ring is an oval a hair outside the fur) and sag into a short U on the chest.
 */
export function makeChain(color = 0xd9a82a): Cosmetic {
  const g = new THREE.Group();
  g.name = 'cosmetic:chain';
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.85 });
  const f = torso();
  // Socket is on the nape axis (TORSO_SOCKETS.neck). Ring centre and radii come from the torso field at that spot, plus a hair.
  const SY = TORSO_SOCKETS.neck[1];
  const SZ = TORSO_SOCKETS.neck[2];
  const AX = SY;
  const links = 40;
  const pieces: THREE.BufferGeometry[] = [];
  let bottomY = 0;
  for (let i = 0; i < links; i++) {
    const a = (i / links) * Math.PI * 2;
    const r = torsoRadius(f, AX, SZ, a) + 0.0011;
    // The lower half swings forward a little so the chain rests on the chest instead of cutting into it.
    const down = Math.max(0, -Math.cos(a));
    const x = Math.sin(a) * r;
    const y = AX + Math.cos(a) * r - SY;
    const z = 0.0035 * down * down;
    if (y < bottomY) bottomY = y;
    const link = new THREE.TorusGeometry(0.0022, 0.00066, 5, 10);
    link.scale(1.35, 1, 1);
    // Alternate links turn a quarter so they interlock like a real chain.
    if (i % 2 === 1) link.rotateX(Math.PI / 2);
    link.rotateZ(Math.atan2(-Math.sin(a), Math.cos(a)));
    link.translate(x, y, z);
    pieces.push(link);
  }
  const merged = mergeGeometries(pieces) as THREE.BufferGeometry;
  for (const p of pieces) p.dispose();
  g.add(new THREE.Mesh(merged, mat));
  const coinGeo = new THREE.CylinderGeometry(0.0062, 0.0062, 0.0020, 14);
  const coin = new THREE.Mesh(coinGeo, mat);
  coin.rotation.x = Math.PI / 2;
  coin.position.set(0, bottomY - 0.0035, 0.0062);
  coin.rotation.x = Math.PI / 2 + 0.5;
  g.add(coin);
  return make(g, [mat, merged, coinGeo]);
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
  // P2-052: a band round the brow of the narrower skull (an oval, longer than wide), tied off behind the ears.
  const geo = new THREE.CylinderGeometry(1, 1.04, 0.0062, 18, 1, true, -Math.PI * 0.62, Math.PI * 1.24);
  geo.scale(0.0168, 1, 0.0215);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(0, -0.0062, 0.002);
  m.rotation.x = -0.3;
  mat.side = THREE.DoubleSide;
  g.add(m);
  return make(g, [mat, geo]);
}

/**
 * The body field of the default rat (the very field the fur is meshed from: torso, haunches, shoulders, head), in sketch
 * coordinates (unlifted), for cloth that has to lie on it. Cosmetics are cut for build 1 and scaled per rat.
 */
let torsoField: Sdf | null = null;
function torso(): Sdf {
  if (torsoField) return torsoField;
  const p = resolveRatParams('haru');
  const skel = buildRatSkeleton(p);
  const { body } = ratBodyField(p, skel);
  const L = skel.lift;
  torsoField = (x, y, z) => body(x, y + L, z);
  return torsoField;
}

/** Distance from the axis point (0, y0, z) out along (sin a, cos a) to the torso surface. */
function torsoRadius(f: Sdf, y0: number, z: number, a: number): number {
  const sx = Math.sin(a);
  const sy = Math.cos(a);
  let lo = 0;
  let hi = 0.06;
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2;
    if (f(sx * m, y0 + sy * m, z) < 0) lo = m;
    else hi = m;
  }
  return lo;
}

/**
 * A haori made from a silk tea bag, draped over the back for the `body` socket. A loose sheet that lies a hair above the
 * fur along the whole back (it is built from the body field, so it follows the arch and leaves no gaps at neck and rump),
 * cream silk with a dark leaf print, a black collar band at the neck end and a brown hem (see portrait_tetsu).
 */
export function makeHaori(): Cosmetic {
  const g = new THREE.Group();
  g.name = 'cosmetic:haori';
  const f = torso();
  // Socket is on the torso axis (TORSO_SOCKETS.body); the field is in sketch coordinates.
  const SY = TORSO_SOCKETS.body[1];
  const SZ = TORSO_SOCKETS.body[2];
  const AX = SY;
  const zs = 100;
  const as = 110;
  const z0 = -0.08;
  const z1 = 0.047;
  const arc = 1.8;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const cream = new THREE.Color(0xb3a074);
  const dark = new THREE.Color(0x17130f);
  const hemC = new THREE.Color(0x6b4a2a);
  const c = new THREE.Color();
  for (let i = 0; i <= zs; i++) {
    const z = z0 + ((z1 - z0) * i) / zs;
    for (let j = 0; j <= as; j++) {
      const u = j / as;
      const a = (u * 2 - 1) * arc;
      const r = torsoRadius(f, AX, z, a);
      // A loose coat: it lifts off the fur a little more toward the hem and the ends.
      const lift = 0.0012 + 0.0016 * Math.pow(Math.abs(a) / arc, 2) + 0.0005 * Math.pow(Math.abs((z - (z0 + z1) / 2) / ((z1 - z0) / 2)), 3);
      const rr = r + lift;
      pos.push(Math.sin(a) * rr, AX + Math.cos(a) * rr - SY, z - SZ);
      // Colour: bands at the ends, leaf print in between (diamonds on a staggered lattice, soft edged).
      const s = a * (AX + r * 0.6);
      const cell = 0.0125;
      const row = Math.floor((z + 1) / cell);
      const sOff = (row % 2) * cell * 0.5;
      const du = ((((s + sOff) / cell) % 1) + 1) % 1 - 0.5;
      const dv = ((((z + 1) / cell) % 1) + 1) % 1 - 0.5;
      const leaf = 1 - smoothstepJs(0.26, 0.4, Math.abs(du) * 1.2 + Math.abs(dv) * 0.9);
      c.copy(cream).lerp(dark, leaf * 0.85);
      const collar = smoothstepJs(0.036, 0.0385, z);
      const hem = 1 - smoothstepJs(-0.0775, -0.0745, z);
      c.lerp(dark, collar).lerp(hemC, hem);
      col.push(c.r, c.g, c.b);
    }
  }
  const row = as + 1;
  for (let i = 0; i < zs; i++) {
    for (let j = 0; j < as; j++) {
      const a = i * row + j;
      idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide });
  g.add(new THREE.Mesh(geo, mat));
  // Rope ties hang from the front edge on each flank.
  const tieMat = new THREE.MeshStandardMaterial({ color: 0xa8324a, roughness: 0.6 });
  const tieGeo = new THREE.CylinderGeometry(0.0012, 0.0012, 0.0125, 6);
  for (const s of [1, -1]) {
    const a = s * 1.55;
    const zt = 0.034;
    const r = torsoRadius(f, AX, zt, a) + 0.0045;
    const tie = new THREE.Mesh(tieGeo, tieMat);
    tie.position.set(Math.sin(a) * r, AX + Math.cos(a) * r - SY - 0.005, zt - SZ);
    g.add(tie);
  }
  return make(g, [mat, tieMat, geo, tieGeo]);
}

function smoothstepJs(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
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
