import * as THREE from 'three';
import { def, type PrefabDef } from './types';
import { hashNoise, pointsOf, smoothBlob, type V3 } from '../parts';

const HALF_PI = Math.PI / 2;

/** Crates, boxes, bins and the rest of what gets stacked and dumped in a back alley. */
function bagGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.25, 2);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = 1 + hashNoise(Math.round(x * 40), Math.round(y * 40), Math.round(z * 40), 3) * 0.11;
    // Soft sag: wider low down, a flat bottom, a squeezed top where the knot is.
    const squeeze = y > 0.1 ? 1 - (y - 0.1) * 1.4 : 1;
    pos.setXYZ(i, x * k * squeeze * 1.05, Math.max(-0.2, y * k * 0.9) + 0.2, z * k * squeeze);
  }
  // P2-128: weld before shading; the non indexed icosahedron shaded per face and the bag read as a faceted rock.
  return smoothBlob(g);
}

export const CONTAINER_PREFABS: PrefabDef[] = [
  def({
    id: 'crate_wood',
    label: 'wooden crate',
    family: 'container',
    size: [0.5, 0.315, 0.35],
    usedBy: ['back_alley', 'harbor', 'fish_market', 'shotengai'],
    surface: 'wood',
    build(b) {
      const W = 0.5, D = 0.35, H = 0.3;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box('wood', 0xe6d6bc, [0.04, H, 0.04], { at: [sx * (W / 2 - 0.02), H / 2, sz * (D / 2 - 0.02)] });
      for (let i = 0; i < 4; i++) {
        const y = 0.05 + i * 0.075;
        const tone = i % 2 ? 0xf2e6d0 : 0xd8c6a8;
        for (const sz of [-1, 1]) b.box('wood', tone, [W, 0.06, 0.012], { at: [0, y + 0.01, sz * (D / 2 - 0.006)] });
        for (const sx of [-1, 1]) b.box('wood', tone, [0.012, 0.06, D - 0.08], { at: [sx * (W / 2 - 0.006), y + 0.01, 0] });
      }
      b.box('wood', 0xcdbb9c, [W - 0.08, 0.014, D - 0.08], { at: [0, 0.007, 0] });
    },
    colliders: () => [{ shape: 'box', pos: [0, 0.15, 0], half: [0.25, 0.15, 0.175] }],
  }),
  def({
    id: 'crate_beer',
    label: 'beer crate with bottles',
    family: 'container',
    size: [0.4, 0.36, 0.3],
    usedBy: ['back_alley', 'gadoshita'],
    surface: 'tile',
    build(b) {
      const W = 0.4, D = 0.3, H = 0.25, red = 0xb23a24;
      b.box('plastic', red, [W, 0.02, D], { at: [0, 0.01, 0] });
      for (const sz of [-1, 1]) b.box('plastic', red, [W, H, 0.01], { at: [0, H / 2, sz * (D / 2 - 0.005)] });
      for (const sx of [-1, 1]) b.box('plastic', red, [0.01, H, D], { at: [sx * (W / 2 - 0.005), H / 2, 0] });
      for (const x of [-0.1, 0, 0.1]) b.box('plastic', 0x9b2f1d, [0.006, 0.2, D - 0.02], { at: [x, 0.12, 0] });
      for (const z of [-0.05, 0.05]) b.box('plastic', 0x9b2f1d, [W - 0.02, 0.2, 0.006], { at: [0, 0.12, z] });
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
        const x = -0.15 + i * 0.1, z = -0.1 + j * 0.1;
        b.cyl('glass', 0x4a2a12, 0.0135, 0.0165, 0.1, { at: [x, 0.3, z] }, 10);
        b.cyl('metal', 0xc9ccd2, 0.0155, 0.0155, 0.007, { at: [x, 0.3535, z] }, 10);
      }
    },
    colliders: () => [{ shape: 'box', pos: [0, 0.125, 0], half: [0.2, 0.125, 0.15] }],
  }),
  def({
    id: 'cardboard_box',
    label: 'cardboard box, flaps open',
    family: 'container',
    size: [0.45, 0.45, 0.5],
    usedBy: ['back_alley', 'shotengai', 'konbini', 'ramen_kitchen', 'koban'],
    surface: 'cardboard',
    build(b) {
      const W = 0.45, D = 0.35, H = 0.3;
      b.box('cardboard', 0xffffff, [W, H, D], { at: [0, H / 2, 0] });
      b.box('paint', 0x18130c, [W - 0.05, 0.002, D - 0.05], { at: [0, H + 0.0005, 0] });
      b.box('cardboard', 0xe8dcc8, [W, 0.004, 0.17], { at: [0, H + 0.08, -D / 2 - 0.02], rot: [-0.9, 0, 0] });
      b.box('cardboard', 0xe8dcc8, [W, 0.004, 0.17], { at: [0, H + 0.06, D / 2 + 0.04], rot: [1.15, 0, 0] });
      b.box('paint', 0xe4dccb, [0.14, 0.09, 0.002], { at: [0.08, 0.17, D / 2 + 0.0012] });
      b.box('paint', 0x5a5348, [0.1, 0.004, 0.0015], { at: [0.08, 0.19, D / 2 + 0.0024] });
      b.box('paint', 0x5a5348, [0.07, 0.004, 0.0015], { at: [0.065, 0.165, D / 2 + 0.0024] });
      b.box('paint', 0xb88a4a, [0.05, H, 0.002], { at: [-0.12, H / 2, D / 2 + 0.001] });
    },
    colliders: () => [{ shape: 'box', pos: [0, 0.15, 0], half: [0.225, 0.15, 0.175] }],
  }),
  def({
    id: 'cardboard_flat',
    label: 'flattened cardboard, three sheets',
    family: 'container',
    size: [0.67, 0.032, 0.63],
    usedBy: ['back_alley', 'shotengai', 'konbini'],
    surface: 'cardboard',
    shadow: false,
    build(b) {
      for (let i = 0; i < 3; i++) {
        const tone = [0xffffff, 0xe6d8c0, 0xf4e8d2][i] ?? 0xffffff;
        b.box('cardboard', tone, [0.6 - i * 0.04, 0.006, 0.45 - i * 0.03], { at: [i * 0.012, 0.003 + i * 0.0065, i * 0.01], rot: [0, i * 0.35, i === 2 ? 0.05 : 0] });
      }
    },
  }),
  def({
    id: 'styro_crate',
    label: 'styrofoam fish crate, lid ajar',
    family: 'container',
    size: [0.77, 0.3, 0.44],
    usedBy: ['fish_market'],
    surface: 'cardboard',
    build(b) {
      const W = 0.55, D = 0.4, H = 0.27, T = 0.03;
      b.box('styrofoam', 0xffffff, [W, T, D], { at: [0, T / 2, 0] });
      for (const sz of [-1, 1]) b.box('styrofoam', 0xf2f2ec, [W, H, T], { at: [0, H / 2, sz * (D / 2 - T / 2)] });
      for (const sx of [-1, 1]) b.box('styrofoam', 0xf2f2ec, [T, H, D - 2 * T], { at: [sx * (W / 2 - T / 2), H / 2, 0] });
      b.box('styrofoam', 0xe8e8e0, [W, T, D], { at: [0.2, H + T / 2, 0.01], rot: [0, 0.08, 0] });
      for (let i = 0; i < 7; i++) b.sphere('plastic', 0xcfe2ea, 0.035, { at: [-0.16 + (i % 4) * 0.1, 0.08 + (i % 3) * 0.015, -0.1 + Math.floor(i / 4) * 0.12], scale: [1, 0.8, 1] }, 7);
    },
    colliders: () => {
      const W = 0.55, D = 0.4, H = 0.27, T = 0.03;
      return [
        { shape: 'box', pos: [0, T / 2, 0], half: [W / 2, T / 2, D / 2] },
        { shape: 'box', pos: [0, H / 2, D / 2 - T / 2], half: [W / 2, H / 2, T / 2] },
        { shape: 'box', pos: [0, H / 2, -D / 2 + T / 2], half: [W / 2, H / 2, T / 2] },
        { shape: 'box', pos: [W / 2 - T / 2, H / 2, 0], half: [T / 2, H / 2, D / 2 - T] },
        { shape: 'box', pos: [-W / 2 + T / 2, H / 2, 0], half: [T / 2, H / 2, D / 2 - T] },
        { shape: 'box', pos: [0.2, H + T / 2, 0.01], half: [W / 2, T / 2, D / 2], rot: [0, 0.08, 0] },
      ];
    },
  }),
  def({
    id: 'bucket',
    label: 'mop bucket',
    family: 'container',
    size: [0.32, 0.345, 0.32],
    usedBy: ['ramen_kitchen', 'sento', 'back_alley'],
    surface: 'tile',
    build(b) {
      b.cyl('plastic', 0xc6a02a, 0.15, 0.12, 0.28, { at: [0, 0.14, 0] }, 20);
      b.cyl('paint', 0x0a0c10, 0.142, 0.142, 0.002, { at: [0, 0.27, 0] }, 20);
      b.torus('plastic', 0xb08c20, 0.152, 0.008, { at: [0, 0.28, 0], rot: [HALF_PI, 0, 0] }, 6, 28);
      b.torus('plastic', 0x9aa0a8, 0.15, 0.0045, { at: [0, 0.28, 0], rot: [1.15, 0, 0] }, 5, 18);
      b.box('plastic', 0xaa8820, [0.05, 0.02, 0.012], { at: [0, 0.2, 0.135], rot: [-0.2, 0, 0] });
    },
    colliders: () => [{ shape: 'convex', points: pointsOf(new THREE.CylinderGeometry(0.15, 0.12, 0.28, 14), { at: [0, 0.14, 0] }) }],
  }),
  def({
    id: 'trash_bag',
    label: 'tied trash bag',
    family: 'container',
    size: [0.54, 0.49, 0.54],
    usedBy: ['back_alley', 'shotengai', 'konbini', 'gadoshita'],
    surface: 'cloth',
    build(b) {
      b.add('bag', 0x4a505e, bagGeometry());
      b.cyl('bag', 0x3a3f4a, 0.012, 0.035, 0.07, { at: [0, 0.4, 0] }, 7);
      b.cyl('bag', 0x3a3f4a, 0.003, 0.02, 0.08, { at: [0.03, 0.46, 0.01], rot: [0.3, 0, -0.6] }, 5);
      b.cyl('bag', 0x3a3f4a, 0.003, 0.02, 0.07, { at: [-0.03, 0.45, -0.02], rot: [-0.4, 0, 0.7] }, 5);
    },
    colliders: () => [{ shape: 'convex', points: pointsOf(bagGeometry()) }],
  }),
  def({
    id: 'trash_bin',
    label: 'lidded trash bin',
    family: 'container',
    size: [0.49, 0.68, 0.49],
    usedBy: ['back_alley', 'shotengai', 'gadoshita'],
    surface: 'tile',
    build(b) {
      b.cyl('paint', 0x4d5c52, 0.23, 0.2, 0.6, { at: [0, 0.3, 0] }, 18);
      b.cyl('paint', 0x3b4840, 0.245, 0.245, 0.03, { at: [0, 0.615, 0] }, 18);
      b.cyl('paint', 0x333f38, 0.2, 0.235, 0.025, { at: [0, 0.64, 0] }, 18);
      b.box('paint', 0x2c3631, [0.1, 0.02, 0.03], { at: [0, 0.665, 0] });
      for (const s of [-1, 1]) b.torus('rubber', 0x20262a, 0.04, 0.007, { at: [s * 0.235, 0.5, 0], rot: [0, HALF_PI, 0] }, 5, 10);
      b.cyl('paint', 0x3b4840, 0.205, 0.205, 0.02, { at: [0, 0.03, 0] }, 18);
    },
    colliders: () => [{ shape: 'cylinder', pos: [0, 0.32, 0], halfHeight: 0.32, radius: 0.235 }],
  }),
  def({
    id: 'pallet',
    label: 'wooden pallet',
    family: 'container',
    size: [1.2, 0.16, 1.0],
    usedBy: ['fish_market', 'harbor', 'back_alley'],
    surface: 'wood',
    shadow: true,
    build(b) {
      for (let i = 0; i < 7; i++) b.box('wood', i % 2 ? 0xf0e4cc : 0xd9c8aa, [0.1, 0.02, 1.0], { at: [-0.55 + i * 0.183, 0.15, 0] });
      for (const z of [-0.455, 0, 0.455]) b.box('wood', 0xcdbb9c, [1.2, 0.125, 0.09], { at: [0, 0.0875, z] });
      for (const x of [-0.55, 0, 0.55]) b.box('wood', 0xe0d0b4, [0.09, 0.015, 1.0], { at: [x, 0.0075, 0] });
    },
    colliders: () => [
      { shape: 'box', pos: [0, 0.15, 0], half: [0.6, 0.01, 0.5] },
      ...[-0.455, 0, 0.455].map((z) => ({ shape: 'box' as const, pos: [0, 0.0875, z] as V3, half: [0.6, 0.0625, 0.045] as V3 })),
      ...[-0.55, 0, 0.55].map((x) => ({ shape: 'box' as const, pos: [x, 0.0075, 0] as V3, half: [0.045, 0.0075, 0.5] as V3 })),
    ],
  }),
  def({
    id: 'drum_steel',
    label: 'steel drum',
    family: 'container',
    size: [0.6, 0.91, 0.6],
    usedBy: ['harbor', 'fish_market', 'kujo_facility', 'back_alley'],
    surface: 'metal',
    build(b) {
      b.cyl('rust', 0x8fa4b8, 0.29, 0.29, 0.86, { at: [0, 0.43, 0] }, 20);
      for (const y of [0.2, 0.43, 0.66]) b.cyl('rust', 0xb8b0a4, 0.3, 0.3, 0.03, { at: [0, y, 0] }, 20);
      b.cyl('steel', 0x9aa0a8, 0.3, 0.3, 0.03, { at: [0, 0.885, 0] }, 20);
      b.cyl('steel', 0x80868e, 0.27, 0.27, 0.004, { at: [0, 0.9, 0] }, 20);
      b.cyl('steel', 0xaaaeb5, 0.032, 0.032, 0.014, { at: [0.1, 0.907, 0.08] }, 10);
      b.cyl('steel', 0xaaaeb5, 0.02, 0.02, 0.012, { at: [-0.12, 0.906, -0.06] }, 10);
    },
    colliders: () => [{ shape: 'cylinder', pos: [0, 0.45, 0], halfHeight: 0.45, radius: 0.3 }],
  }),
  def({
    id: 'brick',
    label: 'brick',
    family: 'masonry',
    size: [0.21, 0.065, 0.1],
    usedBy: ['back_alley', 'shotengai', 'storm_drains'],
    surface: 'concrete',
    shadow: false,
    build(b) {
      b.box('paint', 0xa5513c, [0.21, 0.065, 0.1], { at: [0, 0.0325, 0] });
      b.box('paint', 0x8c4332, [0.12, 0.002, 0.06], { at: [0, 0.0655, 0] });
    },
    colliders: () => [{ shape: 'box', pos: [0, 0.0325, 0], half: [0.105, 0.0325, 0.05] }],
  }),
  def({
    id: 'brick_stack',
    label: 'stack of bricks',
    family: 'masonry',
    size: [0.5, 0.2, 0.22],
    usedBy: ['back_alley', 'storm_drains'],
    surface: 'concrete',
    build(b) {
      brickStackBoxes().forEach((k, i) => b.box('paint', [0xa5513c, 0x95472f, 0xb25b44, 0x8c4332][i % 4] ?? 0xa5513c, [0.21, 0.065, 0.1], { at: k.at, rot: [0, k.yaw, 0] }));
    },
    colliders: () => brickStackBoxes().map((k) => ({ shape: 'box' as const, pos: k.at, half: [0.105, 0.0325, 0.05] as V3, rot: [0, k.yaw, 0] as V3 })),
  }),
];

function brickStackBoxes(): Array<{ at: V3; yaw: number }> {
  const out: Array<{ at: V3; yaw: number }> = [];
  for (let layer = 0; layer < 3; layer++) {
    const shift = layer % 2 ? 0.1 : 0;
    for (let row = 0; row < 2; row++) for (let col = 0; col < 2; col++) {
      out.push({ at: [-0.11 + col * 0.215 + shift * 0.5 - (layer === 2 ? 0.02 : 0), 0.0325 + layer * 0.067, -0.055 + row * 0.105], yaw: (layer * 0.05 - 0.03) * (row ? 1 : -1) });
    }
  }
  return out;
}
