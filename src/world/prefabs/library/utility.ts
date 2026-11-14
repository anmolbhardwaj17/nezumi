import { def, type PrefabDef } from './types';
import type { V3 } from '../parts';

const HALF_PI = Math.PI / 2;

/** Pipes, grates and cables: the plumbing a rat lives along (back_alley, storm_drains, subway, rooftops). */
export const UTILITY_PREFABS: PrefabDef[] = [
  def({
    id: 'pipe_straight',
    label: 'drain pipe, lying',
    family: 'utility',
    size: [0.92, 0.12, 0.12],
    usedBy: ['back_alley', 'storm_drains', 'harbor'],
    surface: 'metal',
    shadow: true,
    build(b) {
      b.cyl('rust', 0xffffff, 0.045, 0.045, 0.9, { at: [0, 0.06, 0], rot: [0, 0, HALF_PI] }, 16);
      for (const x of [-0.3, 0.3]) b.cyl('rust', 0xd8c7ad, 0.056, 0.056, 0.05, { at: [x, 0.06, 0], rot: [0, 0, HALF_PI] }, 16);
      for (const x of [-0.45, 0.45]) b.cyl('steel', 0xa0a4ab, 0.06, 0.06, 0.016, { at: [x, 0.06, 0], rot: [0, 0, HALF_PI] }, 16);
    },
    colliders: () => [{ shape: 'cylinder', pos: [0, 0.06, 0], halfHeight: 0.45, radius: 0.047, rot: [0, 0, HALF_PI] }],
  }),
  def({
    id: 'pipe_elbow',
    label: 'pipe elbow, lying',
    family: 'utility',
    size: [0.49, 0.12, 0.49],
    usedBy: ['back_alley', 'storm_drains'],
    surface: 'metal',
    shadow: true,
    build(b) {
      b.sphere('rust', 0xe0d0b8, 0.058, { at: [0, 0.06, 0] }, 14);
      b.cyl('rust', 0xffffff, 0.045, 0.045, 0.4, { at: [0.22, 0.06, 0], rot: [0, 0, HALF_PI] }, 16);
      b.cyl('rust', 0xffffff, 0.045, 0.045, 0.4, { at: [0, 0.06, 0.22], rot: [HALF_PI, 0, 0] }, 16);
      b.cyl('steel', 0xa0a4ab, 0.06, 0.06, 0.016, { at: [0.42, 0.06, 0], rot: [0, 0, HALF_PI] }, 16);
      b.cyl('steel', 0xa0a4ab, 0.06, 0.06, 0.016, { at: [0, 0.06, 0.42], rot: [HALF_PI, 0, 0] }, 16);
    },
    colliders: () => [
      { shape: 'cylinder', pos: [0.22, 0.06, 0], halfHeight: 0.2, radius: 0.047, rot: [0, 0, HALF_PI] },
      { shape: 'cylinder', pos: [0, 0.06, 0.22], halfHeight: 0.2, radius: 0.047, rot: [HALF_PI, 0, 0] },
    ],
  }),
  def({
    id: 'pipe_wall',
    label: 'wall pipe, vertical',
    family: 'utility',
    size: [0.15, 1.2, 0.205],
    usedBy: ['back_alley', 'ramen_kitchen', 'rooftops'],
    surface: 'metal',
    build(b) {
      b.cyl('rust', 0xffffff, 0.05, 0.05, 1.2, { at: [0, 0.6, 0] }, 16);
      b.cyl('steel', 0xa0a4ab, 0.075, 0.075, 0.016, { at: [0, 0.008, 0] }, 16);
      for (const y of [0.3, 0.8, 1.15]) {
        b.cyl('steel', 0xb9bcc2, 0.062, 0.062, 0.03, { at: [0, y, 0] }, 16);
        b.box('steel', 0xb9bcc2, [0.03, 0.03, 0.06], { at: [0, y, -0.1] });
      }
      b.cyl('rust', 0xe0d0b8, 0.066, 0.066, 0.05, { at: [0, 0.55, 0] }, 16);
    },
    colliders: () => [{ shape: 'cylinder', pos: [0, 0.6, 0], halfHeight: 0.6, radius: 0.05 }],
  }),
  def({
    // P7-246: a cast frame with its top edges chamfered (inside and out), rusty bars on two cross bars over the dark
    // pit, and gunk clogging the bar ends along both long sides (the small detail). Same surfaces and collider as before.
    id: 'drain_grate',
    label: 'drain grate',
    family: 'utility',
    size: [0.45, 0.025, 0.35],
    usedBy: ['storm_drains', 'back_alley', 'shotengai'],
    surface: 'metal',
    build(b) {
      const F = 0xc4c4be;
      b.box('paint', 0x06080c, [0.39, 0.002, 0.29], { at: [0, 0.001, 0] });
      // The frame: long sides along x (chamfered top corners 2 and 3), short sides between them along z.
      for (const s of [-1, 1]) {
        b.bevelBox('steel', F, [0.45, 0.025, 0.03], { axis: 'x', r: [0, 0, 0.006, 0.006] }, { at: [0, 0.0125, s * 0.16] });
        b.bevelBox('steel', F, [0.03, 0.025, 0.29], { axis: 'z', r: [0, 0, 0.006, 0.006] }, { at: [s * 0.21, 0.0125, 0] });
      }
      // Two cross bars under the bars, seen through the gaps.
      for (const x of [-0.1, 0.1]) b.box('rust', 0x8a6a52, [0.012, 0.008, 0.29], { at: [x, 0.006, 0] });
      // Eleven bars across, rust brown, each a touch different.
      for (let i = 0; i < 11; i++) b.box('rust', i % 3 ? 0xe0ae88 : 0xd09c78, [0.01, 0.019, 0.29], { at: [-0.18 + i * 0.036, 0.0115, 0], rot: [0, 0, (i % 2 ? 1 : -1) * 0.04] });
      // Gunk caught along the long sides, over the bar ends.
      for (const s of [-1, 1]) b.box('paint', 0x2a2218, [0.39, 0.016, 0.016], { at: [0, 0.008, s * 0.137], rot: [s * 0.25, 0, 0] });
    },
    colliders: () => [{ shape: 'box', pos: [0, 0.0125, 0], half: [0.225, 0.0125, 0.175] }],
  }),
  def({
    id: 'cable_run',
    label: 'three cables across the floor',
    family: 'utility',
    size: [1.26, 0.03, 0.16],
    usedBy: ['shotengai', 'back_alley', 'subway', 'pachinko'],
    surface: 'cloth',
    build(b) {
      const path = (z: number, w: number): V3[] => [-0.6, -0.35, -0.1, 0.15, 0.4, 0.6].map((x, i) => [x, 0.0085, z + Math.sin(i * 1.3 + w) * 0.05] as V3);
      b.tube('rubber', 0x15171c, path(-0.03, 0.2), 0.0085, undefined, 6, 28);
      b.tube('rubber', 0x4c1a1a, path(0.02, 0.5), 0.0075, undefined, 6, 28);
      b.tube('rubber', 0x3a3e46, path(-0.005, 0.35).map((p) => [p[0], p[1] + 0.012, p[2]] as V3), 0.0065, undefined, 6, 28);
      b.box('plastic', 0x20232a, [0.05, 0.022, 0.03], { at: [0.62, 0.011, 0.03] });
      b.box('metal', 0xc0c4cc, [0.012, 0.014, 0.018], { at: [0.655, 0.011, 0.03] });
    },
  }),
  def({
    id: 'cable_coil',
    label: 'coiled cable',
    family: 'utility',
    size: [0.33, 0.055, 0.24],
    usedBy: ['subway', 'rooftops', 'harbor'],
    surface: 'cloth',
    build(b) {
      for (let i = 0; i < 3; i++) b.torus('rubber', 0x16181d, 0.11 - i * 0.004, 0.0095, { at: [0, 0.0095 + i * 0.0185, 0], rot: [HALF_PI, 0, 0] }, 5, 22);
      b.tube('rubber', 0x16181d, [[0.11, 0.0095, 0], [0.16, 0.0095, 0.05], [0.2, 0.0095, 0.02]], 0.0095, undefined, 6, 10);
    },
    colliders: () => [{ shape: 'cylinder', pos: [0, 0.02, 0], halfHeight: 0.02, radius: 0.12 }],
  }),
];
