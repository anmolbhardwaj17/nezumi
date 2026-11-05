import * as THREE from 'three';
import { flat, hashNoise, type PartBuilder, type V3 } from '../world/prefabs/parts';
import type { PropMatId } from '../world/prefabs/propMats';

/**
 * The keepsakes as small low poly props (P6-005). Each draws into a PartBuilder with its feet on y 0, centred on the origin,
 * its face toward +z (the shelf turns it to the room), and stays inside `KEEPSAKE_BOX`. Flat things lean back on a little
 * stick so they read from rat height. All colour is vertex colour: no texture, no light, one merged mesh for the shelf.
 */
export const KEEPSAKE_BOX = { halfWidth: 0.034, height: 0.066, halfDepth: 0.04 } as const;

const PI = Math.PI;
const LEAN = -0.32;
const BRASS = 0xc49a48;
const BONE = 0xd9d2bf;
const OLD_PAPER = 0xdcd3bb;
const STICK = 0x6a4a30;

/** A flat outline (x, y points, counter clockwise) as a thin plate, its back on z 0. */
function plate(pts: Array<[number, number]>, depth: number): THREE.BufferGeometry {
  const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
}

/** Draws `fn` leaning back about its foot, with a stick behind holding it up. */
function leaning(b: PartBuilder, height: number, fn: () => void): void {
  const foot = 0.008;
  b.group({ at: [0, 0, foot], rot: [LEAN, 0, 0] }, fn);
  const topZ = foot - Math.sin(-LEAN) * height * 0.7;
  const topY = Math.cos(LEAN) * height * 0.7;
  b.tube('paint', STICK, [[0, topY, topZ - 0.002], [0, topY * 0.5, topZ - 0.012], [0, 0.001, topZ - 0.022]], 0.0016, undefined, 5, 6);
}

const spiral = (r: number, z: number, turns: number, n = 22): V3[] => Array.from({ length: n }, (_, i) => {
  const t = (i + 1) / n;
  const a = t * turns * PI * 2;
  return [Math.cos(a) * r * t, Math.sin(a) * r * t, z] as V3;
});

/** Keepsake id to its shape. Every id in items.json `keepsakes` has one (keepsakes.test.ts). */
export const KEEPSAKE_SHAPES: Record<string, (b: PartBuilder) => void> = {
  tin_scrap(b) {
    leaning(b, 0.05, () => {
      b.box('metal', 0x98a0a4, [0.052, 0.048, 0.0016], { at: [0, 0.024, 0] });
      for (let i = -2; i <= 2; i++) b.box('metal', 0xb1b8bb, [0.0045, 0.048, 0.0028], { at: [i * 0.0105, 0.024, 0.0012] });
      b.box('paint', 0x7a4a2a, [0.02, 0.012, 0.0006], { at: [-0.012, 0.012, 0.0028] });
      b.box('metal', 0x98a0a4, [0.018, 0.014, 0.0016], { at: [0.019, 0.05, 0.003], rot: [0.5, 0, 0.3] });
    });
  },
  fish_cake(b) {
    leaning(b, 0.05, () => {
      b.group({ at: [0, 0.025, 0] }, () => {
        b.cyl('paper', 0xeee6da, 0.0245, 0.0245, 0.008, { rot: [PI / 2, 0, 0], at: [0, 0, 0.004] }, 12);
        b.tube('paint', 0xdd6c8c, spiral(0.019, 0.0085, 2), 0.0018, undefined, 4, 40);
      });
    });
  },
  first_slip(b) {
    b.group({ rot: [0, 0, 0.1], at: [-0.004, 0, 0] }, () => {
      b.cyl('paper', 0xe6dcc4, 0.0095, 0.0095, 0.054, { at: [0, 0.027, 0] }, 10);
      b.cyl('paper', 0xbfb59c, 0.0042, 0.0042, 0.0545, { at: [0.002, 0.027, 0] }, 8);
      b.torus('cloth', 0xb0342c, 0.0098, 0.0016, { at: [0, 0.03, 0], rot: [PI / 2, 0, 0] }, 5, 14);
    });
    b.tube('cloth', 0xb0342c, [[0.004, 0.03, 0.009], [0.012, 0.02, 0.012], [0.016, 0.008, 0.012], [0.02, 0.0015, 0.016]], 0.0013, undefined, 4, 10);
  },
  grate_piece(b) {
    leaning(b, 0.05, () => {
      const c = 0x6a635a;
      for (const x of [-0.021, 0, 0.021]) b.box('metal', c, [0.0052, 0.05, 0.0052], { at: [x, 0.025, 0.0026] });
      for (const y of [0.004, 0.025, 0.046]) b.box('metal', 0x7d756a, [0.05, 0.0048, 0.0042], { at: [0, y, 0.0026] });
    });
  },
  glue_corner(b) {
    leaning(b, 0.05, () => {
      const edge: Array<[number, number]> = [[-0.027, 0], [0.027, 0], [0.027, 0.05], [0.014, 0.042], [0.009, 0.032], [-0.002, 0.024], [-0.012, 0.012], [-0.022, 0.009]];
      b.add('paper', 0xc9a24c, plate(edge, 0.003));
      b.add('glue', 0xeac65a, plate(edge.map(([x, y]) => [x * 0.85 + 0.002, y * 0.85 + 0.002]), 0.0012), { at: [0, 0, 0.003] });
      for (const [x, y] of [[0.012, 0.012], [0.019, 0.022], [0.006, 0.006]] as Array<[number, number]>) b.sphere('paint', 0x4a3524, 0.0024, { at: [x, y, 0.0045], scale: [1, 1, 0.4] }, 6);
    });
  },
  coat_button(b) {
    leaning(b, 0.05, () => {
      b.group({ at: [0, 0.025, 0] }, () => {
        b.cyl('paint', 0x3a2d26, 0.0245, 0.0245, 0.005, { rot: [PI / 2, 0, 0], at: [0, 0, 0.0025] }, 18);
        b.torus('paint', 0x5a4639, 0.0215, 0.0022, { at: [0, 0, 0.005] }, 5, 18);
        for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as Array<[number, number]>) b.cyl('paint', 0x0e0b09, 0.0025, 0.0025, 0.0006, { rot: [PI / 2, 0, 0], at: [x * 0.0065, y * 0.0065, 0.0053] }, 8);
        b.box('cloth', 0xcfc4ad, [0.016, 0.0016, 0.0009], { at: [0, 0, 0.0056], rot: [0, 0, PI / 4] });
        b.box('cloth', 0xcfc4ad, [0.016, 0.0016, 0.0009], { at: [0, 0, 0.0056], rot: [0, 0, -PI / 4] });
      });
    });
  },
  sakazuki_thimble(b) {
    b.lathe('metal', BRASS, [[0.0001, 0], [0.019, 0], [0.0225, 0.034], [0.0235, 0.036], [0.021, 0.036], [0.017, 0.004], [0.0001, 0.003]], undefined, 18);
    b.torus('paint', 0xa8302a, 0.0222, 0.0014, { at: [0, 0.03, 0], rot: [PI / 2, 0, 0] }, 5, 20);
  },
  pachinko_ball(b) {
    b.torus('rubber', 0x2c2a28, 0.012, 0.0032, { at: [0, 0.0032, 0], rot: [PI / 2, 0, 0] }, 5, 14);
    b.sphere('metal', 0xdfe3e6, 0.0205, { at: [0, 0.0235, 0] }, 16);
  },
  bait_tray(b) {
    leaning(b, 0.045, () => {
      const c = 0x2a2d31;
      b.box('plastic', c, [0.054, 0.042, 0.002], { at: [0, 0.021, 0.001] });
      for (const y of [0.002, 0.04]) b.box('plastic', 0x3a3e44, [0.054, 0.004, 0.007], { at: [0, y, 0.0035] });
      for (const x of [-0.025, 0.025]) b.box('plastic', 0x3a3e44, [0.004, 0.042, 0.007], { at: [x, 0.021, 0.0035] });
      b.sphere('paint', 0x4f8ac4, 0.0058, { at: [-0.007, 0.018, 0.005] }, 8);
      b.sphere('paint', 0x6aa0d4, 0.0034, { at: [0.009, 0.027, 0.004] }, 6);
    });
  },
  dobu_tooth(b) {
    b.sphere('paint', 0x5a3e2a, 0.012, { at: [0, 0.006, 0], scale: [1.2, 0.55, 1] }, 10);
    b.tube('paint', 0xd8ae4e, [[0, 0.008, 0], [0.001, 0.024, 0.001], [0.004, 0.04, 0.004]], 0.0072, undefined, 7, 10);
    b.cyl('paint', 0xe4c26c, 0.0008, 0.0072, 0.02, { at: [0.0062, 0.0495, 0.0062], rot: [0.22, 0, -0.2] }, 7);
  },
  thread_spool(b) {
    b.cyl('paint', 0xa97b4f, 0.021, 0.021, 0.006, { at: [0, 0.003, 0] }, 14);
    b.cyl('paint', 0xa97b4f, 0.021, 0.021, 0.006, { at: [0, 0.043, 0] }, 14);
    b.cyl('cloth', 0xb8392c, 0.0165, 0.0165, 0.034, { at: [0, 0.023, 0] }, 14);
    for (let i = 0; i < 5; i++) b.torus('cloth', 0xd04a3c, 0.0167, 0.0009, { at: [0, 0.011 + i * 0.006, 0], rot: [PI / 2 + 0.06, 0, 0] }, 4, 14);
    b.cyl('paint', 0x2a1c12, 0.0042, 0.0042, 0.0005, { at: [0, 0.0462, 0] }, 8);
  },
  dragon_token(b) {
    leaning(b, 0.05, () => {
      b.group({ at: [0, 0.025, 0] }, () => {
        b.cyl('metal', 0xc9a03e, 0.0245, 0.0245, 0.0042, { rot: [PI / 2, 0, 0], at: [0, 0, 0.002] }, 18);
        b.torus('metal', 0xe0bb58, 0.0222, 0.0016, { at: [0, 0, 0.0042] }, 5, 20);
        b.tube('metal', 0x8e6a22, spiral(0.0165, 0.0045, 1.6), 0.0016, undefined, 4, 30);
      });
    });
  },
  crow_shiny(b) {
    b.cyl('rubber', 0x2c2a28, 0.012, 0.014, 0.004, { at: [0, 0.002, 0] }, 10);
    b.torus('metal', 0xd3d7da, 0.0185, 0.0032, { at: [0, 0.0215, 0] }, 7, 22);
    b.sphere('metal', 0x4a8fe0, 0.0082, { at: [0, 0.0465, 0] }, 10);
    b.cyl('metal', 0xd3d7da, 0.0062, 0.0042, 0.004, { at: [0, 0.0405, 0] }, 8);
  },
  empty_capsule(b) {
    b.group({ at: [-0.008, 0, 0], rot: [0, 0, 0.05] }, () => {
      b.cyl('paint', 0xc8281f, 0.0092, 0.0092, 0.012, { at: [0, 0.006, 0] }, 12);
      b.lathe('metal', BRASS, [[0.0078, 0.012], [0.0078, 0.058], [0.0062, 0.058], [0.0062, 0.016]], undefined, 14);
      b.cyl('paint', 0x0d0a08, 0.0062, 0.0062, 0.0006, { at: [0, 0.0555, 0] }, 12);
    });
    b.cyl('paint', 0xc8281f, 0.0092, 0.0092, 0.012, { at: [0.019, 0.0092, 0.009], rot: [PI / 2, 0, 0.3] }, 12);
  },
  fish_bone(b) {
    leaning(b, 0.05, () => {
      b.tube('paint', BONE, [[-0.002, 0.003, 0.002], [0.002, 0.018, 0.002], [-0.001, 0.034, 0.002]], 0.0016, undefined, 4, 8);
      for (let i = 0; i < 5; i++) {
        const y = 0.008 + i * 0.0058;
        const w = 0.016 - i * 0.0012;
        b.box('paint', BONE, [w * 2, 0.0014, 0.0014], { at: [0, y, 0.002], rot: [0, 0, 0.3] });
      }
      b.add('paint', BONE, plate([[-0.011, 0.036], [0.011, 0.036], [0.003, 0.054], [-0.003, 0.054]], 0.0034), { at: [0, 0, 0.0005] });
      b.sphere('paint', 0x201814, 0.0016, { at: [0.002, 0.043, 0.0042] }, 6);
    });
  },
  page_corner(b) {
    leaning(b, 0.05, () => {
      b.add('paper', OLD_PAPER, plate([[-0.027, 0], [0.027, 0], [0.027, 0.05], [0.018, 0.04], [0.011, 0.043], [0.003, 0.03], [-0.006, 0.027], [-0.012, 0.014], [-0.022, 0.012]], 0.0012));
      for (const [y, x0] of [[0.01, -0.016], [0.02, -0.006], [0.03, 0.006], [0.04, 0.019]] as Array<[number, number]>) b.box('paint', 0x4a6a96, [0.026 - x0 * 0.95 - 0.004, 0.0009, 0.0006], { at: [(x0 + 0.0255) / 2, y, 0.0014] });
      b.tube('paint', 0x20242c, [[-0.002, 0.006, 0.0014], [0.003, 0.008, 0.0014], [0.008, 0.005, 0.0014], [0.013, 0.008, 0.0014], [0.019, 0.006, 0.0014]], 0.0007, undefined, 3, 12);
    });
  },
  white_fur(b) {
    const c = 0xebe7e0;
    for (const [x, y, z, r] of [[0, 0.0148, 0, 0.0145], [0.012, 0.0112, 0.004, 0.0105], [-0.012, 0.0115, -0.002, 0.011], [0.002, 0.027, -0.001, 0.0105], [-0.006, 0.036, 0, 0.0065]] as Array<[number, number, number, number]>) b.sphere('cloth', c, r, { at: [x, y, z] }, 9);
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9;
      const lean = 0.012 + 0.01 * ((hashNoise(i, 3, 1) + 1) / 2);
      b.tube('cloth', 0xf2eee8, [[Math.cos(a) * 0.006, 0.02, Math.sin(a) * 0.006], [Math.cos(a) * lean, 0.034, Math.sin(a) * lean], [Math.cos(a) * lean * 1.5, 0.044 - (i % 3) * 0.004, Math.sin(a) * lean * 1.5]], 0.0007, undefined, 3, 6);
    }
  },
  bell_string(b) {
    b.box('paint', STICK, [0.004, 0.056, 0.004], { at: [-0.017, 0.028, 0] });
    b.box('paint', STICK, [0.034, 0.004, 0.004], { at: [-0.002, 0.054, 0] });
    b.box('paint', STICK, [0.018, 0.003, 0.014], { at: [-0.017, 0.0015, 0] });
    b.tube('cloth', 0xc0352c, [[0.009, 0.054, 0.002], [0.0095, 0.043, 0.003], [0.009, 0.032, 0.002]], 0.0012, undefined, 4, 8);
    b.torus('cloth', 0xc0352c, 0.0028, 0.001, { at: [0.009, 0.0545, 0.0025], rot: [0, PI / 2, 0] }, 4, 10);
    b.lathe('metal', BRASS, [[0.0001, 0.031], [0.0035, 0.0305], [0.0078, 0.024], [0.0098, 0.016], [0.0105, 0.012], [0.0001, 0.012]], { at: [0.009, -0.002, 0.002] }, 12);
    b.sphere('paint', 0x2c1e10, 0.0024, { at: [0.009, 0.0085, 0.002] }, 6);
  },
  neon_chip(b) {
    b.sphere('wax', 0x4c423a, 0.0115, { at: [-0.015, 0.0065, 0], scale: [1.2, 0.6, 1] }, 8);
    b.sphere('wax', 0x4c423a, 0.0115, { at: [0.015, 0.0065, 0], scale: [1.2, 0.6, 1] }, 8);
    b.tube('glass', 0xe0403a, [[-0.015, 0.006, 0], [-0.0165, 0.03, 0], [-0.009, 0.046, 0.001], [0, 0.051, 0.001], [0.009, 0.046, 0.001], [0.0165, 0.03, 0], [0.015, 0.006, 0]], 0.0044, undefined, 6, 22);
  },
  lighter_wheel(b) {
    const c = 0x5a5f64;
    for (const z of [-0.0072, 0.0072]) b.add('metal', c, plate([[-0.019, 0], [0.019, 0], [0.012, 0.03], [-0.012, 0.03]], 0.0016), { at: [0, 0, z - 0.0008] });
    b.box('metal', c, [0.038, 0.004, 0.016], { at: [0, 0.002, 0] });
    b.cyl('metal', 0xb9bec2, 0.0165, 0.0165, 0.0115, { at: [0, 0.033, 0], rot: [PI / 2, 0, 0] }, 11);
    b.cyl('metal', 0x7f858a, 0.0034, 0.0034, 0.02, { at: [0, 0.033, 0], rot: [PI / 2, 0, 0] }, 8);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * PI * 2;
      b.box('metal', 0xd8dde0, [0.0014, 0.0034, 0.0118], { at: [Math.cos(a) * 0.0163, 0.033 + Math.sin(a) * 0.0163, 0], rot: [0, 0, a] });
    }
  },
  ledger_clip(b) {
    b.add('paper', OLD_PAPER, plate([[-0.024, 0], [0.024, 0], [0.024, 0.03], [0.008, 0.033], [-0.024, 0.03]], 0.001), { at: [0, 0, -0.0005] });
    b.add('paint', 0x17181b, plate([[-0.018, 0.018], [0.018, 0.018], [0.018, 0.034], [-0.018, 0.034]], 0.0012), { at: [0, 0, 0.0008], rot: [-0.1, 0, 0] });
    b.add('paint', 0x17181b, plate([[-0.018, 0.018], [0.018, 0.018], [0.018, 0.034], [-0.018, 0.034]], 0.0012), { at: [0, 0, -0.002], rot: [0.1, 0, 0] });
    for (const z of [0.0035, -0.0035]) b.tube('metal', 0xcbd0d4, [[-0.012, 0.034, z * 0.3], [-0.012, 0.05, z * 2], [-0.002, 0.0595, z * 3], [0.002, 0.0595, z * 3], [0.012, 0.05, z * 2], [0.012, 0.034, z * 0.3]], 0.0012, undefined, 4, 16);
  },
  evidence_tag(b) {
    leaning(b, 0.052, () => {
      b.add('paper', 0xc9a76a, plate([[-0.02, 0], [0.02, 0], [0.02, 0.04], [0.009, 0.052], [-0.009, 0.052], [-0.02, 0.04]], 0.0014));
      b.box('paint', 0xa8302a, [0.04, 0.008, 0.0005], { at: [0, 0.012, 0.0016] });
      for (const y of [0.022, 0.029]) b.box('paint', 0x2a2420, [0.03, 0.0014, 0.0005], { at: [0, y, 0.0016] });
      b.torus('metal', BRASS, 0.0032, 0.0011, { at: [0, 0.044, 0.0016] }, 4, 12);
    });
  },
  bath_tile(b) {
    leaning(b, 0.05, () => {
      b.add('plastic', 0x8cc0c8, plate([[-0.026, 0], [0.026, 0], [0.026, 0.038], [0.019, 0.042], [0.015, 0.05], [-0.026, 0.05]], 0.0055));
      b.add('plastic', 0xb6dfe2, plate([[-0.0225, 0.0035], [0.0225, 0.0035], [0.0225, 0.036], [0.0175, 0.039], [0.0135, 0.0465], [-0.0225, 0.0465]], 0.0007), { at: [0, 0, 0.0055] });
    });
  },
  gonzo_foil(b) {
    const g = new THREE.IcosahedronGeometry(0.0225, 1);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const k = 1 + 0.2 * hashNoise(Math.round(x * 400), Math.round(y * 400), Math.round(z * 400));
      pos.setXYZ(i, x * k, y * k * 1.1, z * k);
    }
    b.add('metal', 0xd6dade, flat(g), { at: [0, 0.0275, 0] });
  },
  siren_shard(b) {
    leaning(b, 0.05, () => {
      b.add('glass', 0xc23632, plate([[-0.024, 0], [0.02, 0], [0.026, 0.018], [0.008, 0.052], [-0.004, 0.036], [-0.02, 0.03]], 0.0032));
      for (const x of [-0.012, -0.003, 0.006, 0.015]) b.box('glass', 0xe05a50, [0.0026, 0.024 + x * 0.3, 0.0012], { at: [x, 0.015, 0.0036] });
    });
  },
  cage_tag(b) {
    leaning(b, 0.052, () => {
      b.add('metal', 0xa9afb3, plate([[-0.017, 0], [0.017, 0], [0.017, 0.038], [0.007, 0.045], [-0.007, 0.045], [-0.017, 0.038]], 0.0014));
      for (const [x, h] of [[-0.009, 0.016], [-0.002, 0.016], [0.0075, 0.016]] as Array<[number, number]>) b.box('paint', 0x26282b, [0.0034, h, 0.0005], { at: [x, 0.018, 0.0016] });
      b.torus('metal', 0x7e8488, 0.0072, 0.0011, { at: [0, 0.049, 0.0008] }, 4, 14);
    });
  },
  cage_latch(b) {
    const c = 0x777c80;
    b.box('metal', 0x5a5f63, [0.042, 0.004, 0.02], { at: [0, 0.002, 0] });
    b.tube('metal', c, [[-0.016, 0.004, 0], [-0.016, 0.026, 0], [-0.008, 0.04, 0.001], [0.008, 0.042, -0.002], [0.016, 0.052, -0.004], [0.022, 0.05, -0.006]], 0.0032, undefined, 6, 18);
    b.cyl('metal', 0x8f9498, 0.0048, 0.0048, 0.003, { at: [-0.016, 0.0055, 0] }, 8);
  },
  rope_knot(b) {
    b.add('cloth', 0xb49a6a, new THREE.TorusKnotGeometry(0.0125, 0.0046, 44, 6, 2, 3), { at: [0, 0.022, 0], rot: [0.3, 0.2, 0] });
    b.tube('cloth', 0xa78c5c, [[0.012, 0.008, 0.002], [0.02, 0.006, 0.006], [0.027, 0.002, 0.012]], 0.0036, undefined, 5, 8);
    for (const a of [-0.8, 0, 0.8]) b.tube('cloth', 0xc8b184, [[0.027, 0.002, 0.012], [0.03 + a * 0.001, 0.0025, 0.016 + a * 0.004], [0.03, 0.0012, 0.022 + a * 0.006]], 0.0009, undefined, 3, 4);
  },
  red_collar(b) {
    const g = new THREE.TorusGeometry(0.022, 0.0058, 5, 18, 4.7);
    b.add('cloth', 0xa02c2a, g, { at: [0, 0.0272, 0], rot: [0, 0, -0.78], scale: [1, 1, 0.5] });
    b.box('metal', BRASS, [0.012, 0.0115, 0.0042], { at: [0, 0.0055, 0.0012] });
    b.box('paint', 0x3a1c18, [0.006, 0.0048, 0.005], { at: [0, 0.0055, 0.0012] });
  },
  haori_corner(b) {
    leaning(b, 0.05, () => {
      b.add('cloth', 0xc2b596, plate([[-0.026, 0], [0.026, 0], [0.026, 0.05], [0.012, 0.038], [0.004, 0.04], [-0.01, 0.018]], 0.0012));
      b.add('cloth', 0x8a7d62, plate([[-0.014, 0.003], [0.024, 0.003], [0.024, 0.042], [0.012, 0.033], [0.004, 0.035], [-0.004, 0.018]], 0.0005), { at: [0, 0, 0.0012] });
      b.torus('cloth', 0x2f3a4a, 0.0052, 0.0009, { at: [0.012, 0.014, 0.002] }, 4, 12);
    });
    b.tube('cloth', 0xe0d8c4, [[0.018, 0.03, -0.01], [0.027, 0.018, -0.008], [0.03, 0.006, 0.0]], 0.0008, undefined, 3, 8);
    b.box('paper', 0xe0d8c4, [0.01, 0.013, 0.0008], { at: [0.0285, 0.0065, 0.002], rot: [-0.2, 0.2, 0] });
  },
};

/** The material groups the shelf draws: most keepsakes are matte, metal and foil share one shiny mesh. */
export const shinyMat = (m: PropMatId): boolean => m === 'metal';
