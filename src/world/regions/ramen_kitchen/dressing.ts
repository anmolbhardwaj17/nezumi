import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { def, type ColliderSpec, type PrefabDef } from '../../prefabs/library/types';
import type { PartBuilder, V3 } from '../../prefabs/parts';
import type { Placement } from '../../prefabs/placement';
import { HOUKI, houki } from '../../prefabs/library/broom';
import { DOOR, KITCHEN } from './layout';

/**
 * P7-287 the back door corner (docs/environment_audit.md, Kitchen row 11: "the back door gap is a dark empty door over a
 * dark mat"): a bamboo broom leaning on the tiles west of the door frame (the shared `houki`; a short lean, so the rat still
 * passes in front of it to the gap behind the bin), and a small paper sack of rice standing against the wall east of the
 * frame, in front of the clogs, a few grains spilled at its foot. Both stand on the wall line, out of the door's gap, the
 * mat, the bin's hide and the clogs' hide, in both eras (`dressing.test`). Surfaces the kitchen already draws: cloth,
 * paint, paper, metal.
 */

const box = (half: V3, pos: V3): ColliderSpec => ({ shape: 'box', pos, half });
/** A small hash in 0..1 (no Math.random in game code). */
const hash = (a: number, b: number): number => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

// ---- The broom leaning on the wall (wall at local z 0, out +z) --------------------------------------------------------------

/** The fan's foot out from the wall (a short lean: the rat passes in front of it to the gap behind the bin), its size. */
export const BROOM = { foot: 0.1, w: 0.27, d: 0.13 } as const;

function leaningBroom(b: PartBuilder): void {
  // The shared houki standing on its fan, its handle's top against the tiles.
  const tilt = Math.atan2(BROOM.foot - 0.014, HOUKI.h);
  // Tipped a little about its foot so the fan's door side (local -x) rests on the mat's corner, 12 mm up.
  b.group({ at: [0, 0.0065, BROOM.foot], rot: [-tilt, 0, -0.05] }, () => houki(b));
}

// ---- The rice sack (back against the wall at local z 0, front +z, origin on the floor) ---------------------------------------

/** A 5 kg paper rice sack standing against the wall: width x, depth z (at its belly), height. */
export const RICE_SACK = { w: 0.2, d: 0.1, h: 0.4 } as const;

/** How far the sack's skin stands out at (x, y) for a box point `z` (back flat on the wall, bellied low, pinched at the fold). */
function sackSkin(x: number, y: number, z: number): number {
  const { w, d, h } = RICE_SACK;
  const nx = x / (w / 2);
  const t = y / h;
  const belly = Math.max(0, 1 - Math.pow((t - 0.35) / 0.75, 2));
  const pinch = t > 0.82 ? 1 - (t - 0.82) / 0.18 : 1;
  if (z < 0) return z * 0.55 + d * 0.275;
  const kz = (0.62 + 0.38 * belly) * (0.35 + 0.65 * pinch) * (1 - 0.12 * nx * nx);
  return z * kz + 0.006 * Math.sin(nx * 2.3 + t * 6.2) * belly + d * 0.275;
}
const sackWidth = (x: number, y: number): number => {
  const t = y / RICE_SACK.h;
  const belly = Math.max(0, 1 - Math.pow((t - 0.35) / 0.75, 2));
  const pinch = t > 0.82 ? 1 - (t - 0.82) / 0.18 : 1;
  return x * (1 + 0.05 * belly - 0.04 * (1 - pinch));
};

/** The sack's body: a box bellied out low (the rice settled) and pinched flat at the folded top, its back flat on the wall. */
function sackBody(): THREE.BufferGeometry {
  const { w, d, h } = RICE_SACK;
  const g0 = new THREE.BoxGeometry(w, h, d, 6, 10, 3);
  g0.deleteAttribute('normal');
  g0.deleteAttribute('uv');
  const g = mergeVertices(g0);
  g0.dispose();
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i) + h / 2;
    pos.setXYZ(i, sackWidth(x, y), y, sackSkin(x, y, pos.getZ(i)));
  }
  g.computeVertexNormals();
  return g;
}

/** A printed patch following the sack's front skin, 1.2 mm proud (a curved plane, not a flat box that stands off at its sides). */
function sackPrint(cx: number, cy: number, pw: number, ph: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(pw, ph, 8, 3);
  g.deleteAttribute('uv');
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + cx;
    const y = pos.getY(i) + cy;
    pos.setXYZ(i, sackWidth(x, y), y, sackSkin(x, y, RICE_SACK.d / 2) + 0.0012);
  }
  g.computeVertexNormals();
  return g;
}

function riceSack(b: PartBuilder): void {
  const { w, d, h } = RICE_SACK;
  const lean: V3 = [-0.03, 0, 0];
  b.add('paper', 0xd8ceb8, sackBody(), { rot: lean });
  // The print on the front (no text): a red band round the belly, a green panel over it, a cream bar for the brand line,
  // pale rice plant strokes on the panel.
  b.add('paint', 0xb8302a, sackPrint(0, h * 0.32, w * 0.94, h * 0.1), { rot: lean });
  b.add('paint', 0x3a6a3a, sackPrint(0, h * 0.6, w * 0.6, h * 0.26), { rot: lean });
  b.add('paint', 0xe8e0c8, sackPrint(0, h * 0.51, w * 0.42, h * 0.036), { rot: lean, at: [0, 0, 0.0008] });
  for (let k = 0; k < 5; k++) b.add('paint', 0xd8c870, sackPrint(-w * 0.18 + k * w * 0.09, h * 0.66, 0.004, h * 0.12), { rot: lean, at: [0, 0, 0.0008] });
  // The folded top: the paper turned over once and stitched, a paper tag under the stitches.
  const ty = h - 0.016;
  const tz = sackSkin(0, ty, d / 2);
  b.box('paper', 0xd8ccb6, [w * 0.98, 0.03, 0.012], { at: [0, ty, tz], rot: [-0.03, 0, 0] });
  for (let k = 0; k < 11; k++) b.box('cloth', 0xe8e4da, [0.006, 0.012, 0.002], { at: [-w * 0.44 + (k * w * 0.88) / 10, ty - 0.002, tz + 0.007], rot: [-0.03, 0, 0] });
  b.box('paper', 0xc8a050, [0.04, 0.03, 0.002], { at: [w * 0.3, ty - 0.03, sackSkin(w * 0.3, ty - 0.03, d / 2) + 0.002], rot: [-0.03, 0, 0.1] });
  // A few grains spilled at the foot (out of a nick in the paper's +x corner: toward the door when it stands east of it).
  for (let i = 0; i < 16; i++) {
    const gx = w * 0.1 + hash(i, 3) * w * 0.45;
    const gz = d * 0.85 + hash(i, 7) * 0.05;
    b.box('paper', 0xf2eee4, [0.005, 0.0025, 0.0028], { at: [gx, 0.0013, gz], rot: [0, hash(i, 11) * Math.PI, 0] });
  }
}

export const KITCHEN_DRESS_PREFABS: readonly PrefabDef[] = [
  def({
    id: 'kit_broom',
    label: 'bamboo broom leaning on the wall',
    family: 'utility',
    size: [0.27, 1.1, 0.13],
    usedBy: ['ramen_kitchen'],
    surface: 'cloth',
    shadow: true,
    build: leaningBroom,
    // The fan only (the handle leans against the wall over the rat).
    colliders: () => [box([0.13, 0.15, 0.035], [0, 0.15, BROOM.foot - 0.01])],
  }),
  def({
    id: 'kit_rice_sack',
    label: 'paper sack of rice against the wall, grains spilled',
    family: 'container',
    size: [0.217, 0.401, 0.15],
    usedBy: ['ramen_kitchen'],
    surface: 'cloth',
    shadow: true,
    build: riceSack,
    colliders: () => [box([RICE_SACK.w / 2, RICE_SACK.h / 2, 0.04], [0, RICE_SACK.h / 2, 0.04])],
  }),
];

// ---- Placements (south wall at z KITCHEN.z1, things on it face north: yaw PI) ---------------------------------------------

/** The door frame's posts end 0.52 m either side of the door's middle: the broom hangs west of the frame, the sack stands east. */
const POST = 0.52;
export const BROOM_SPOT = { x: DOOR.cx - POST - 0.012 - BROOM.w / 2, z: KITCHEN.z1 } as const;
export const SACK_SPOT = { x: DOOR.cx + POST + 0.012 + RICE_SACK.w / 2 + 0.034, z: KITCHEN.z1 - 0.003 } as const;

export const KITCHEN_DRESS_PLACEMENTS: readonly Placement[] = [
  { id: 'kit_broom', pos: [BROOM_SPOT.x, 0, BROOM_SPOT.z], yaw: Math.PI },
  { id: 'kit_rice_sack', pos: [SACK_SPOT.x, 0, SACK_SPOT.z], yaw: Math.PI + 0.05 },
];

/** Floor footprints (x, z rects) of the dressing, for the route and spot checks. */
export function dressFootprints(): Array<{ id: string; min: [number, number]; max: [number, number] }> {
  return [
    { id: 'kit_broom', min: [BROOM_SPOT.x - BROOM.w / 2, KITCHEN.z1 - BROOM.d], max: [BROOM_SPOT.x + BROOM.w / 2, KITCHEN.z1] },
    { id: 'kit_rice_sack', min: [SACK_SPOT.x - RICE_SACK.w / 2 - 0.012, KITCHEN.z1 - 0.086], max: [SACK_SPOT.x + RICE_SACK.w / 2 + 0.005, KITCHEN.z1] },
  ];
}
