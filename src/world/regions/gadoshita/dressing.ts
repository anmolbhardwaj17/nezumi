import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { def, type ColliderSpec, type PrefabDef } from '../../prefabs/library/types';
import { pointsOf, type PartBuilder, type V3 } from '../../prefabs/parts';
import type { Placement } from '../../prefabs/placement';
import type { DecalPlacement } from '../../prefabs/decals';
import { LABEL_ATLAS, labelBox, labelWrap } from '../../prefabs/labelAtlas';
import type { SignSpec } from '../../signage/draw';
import { END_ARCH, GD } from './layout';

/**
 * P7-282 the arch floors and the shut east arch (docs/environment_audit.md, Gadoshita row 10): the west and east ends of
 * the lane were empty asphalt and the brick round the shut east arch a blank wall. Dressed with:
 *   - west end: a stack of beer crates and a tied stack of flattened cartons in front of the shuttered arch A1 (north
 *     west corner), a pile of trash bags by the bin under the west bulb (south west corner), an oily puddle by the west
 *     arch's mouth;
 *   - east end: a white city bicycle parked against a small roller shutter (its "no bicycle parking" plate over it) north
 *     of the shut arch, crate stacks in the south east corner, a sleeper's bed of flattened cartons, a blanket and a jacket
 *     pillow along the south wall under the east bulb (the existing bag is his), the trash bag pile at the north east grown
 *     into a heap, an oily puddle in front of the arch;
 *   - on the east end wall: the small roller shutter in its rails and box, a grey rain downpipe from the deck down to the
 *     floor, a conduit along the wall over the arch with an electric meter box and a junction box, a faded festival
 *     poster with torn flyers and a rust streak.
 * Everything stands off routes A and B, every anchor, the M17 ambush and pickups (the middle of the lane from x 4 to 17 is
 * untouched); `dressing.test` checks the floor footprints. Library prefabs first; the two new ones (the sleeper's bed and
 * the carton stack) are on surfaces the lane already draws (cloth, paper, paint, plastic, label). The wall parts go into
 * the region's PartBuilder (bake targets with the walls).
 */

const HALF_PI = Math.PI / 2;
const box = (half: V3, pos: V3): ColliderSpec => ({ shape: 'box', pos, half });
/** A small hash in 0..1 (no Math.random in game code). */
const hash = (a: number, b: number): number => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** A lumpy soft heap (a blanket, a jacket): a jittered icosahedron of radius `r` scaled by `s`, its floor flat at y 0. */
function heap(r: number, seed: number, s: V3, j = 0.3): THREE.BufferGeometry {
  const ico = new THREE.IcosahedronGeometry(r, 3);
  ico.deleteAttribute('normal');
  ico.deleteAttribute('uv');
  const g = mergeVertices(ico);
  ico.dispose();
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const k = 1 + j * (hash(pos.getX(i) * 53 + seed, pos.getY(i) * 71 + pos.getZ(i) * 29) - 0.5);
    const y = pos.getY(i) * k * s[1];
    pos.setXYZ(i, pos.getX(i) * k * s[0], Math.max(0, y + r * s[1] * 0.92), pos.getZ(i) * k * s[2]);
  }
  g.computeVertexNormals();
  return g;
}

// ---- The sleeper's bed (origin on the floor at the bed's middle, long along x, the wall on -z) --------------------------

/** Three flattened cartons laid end to end, the blanket over the middle, the jacket pillow at the west (-x) end. */
export const BED = { w: 1.8, d: 0.62, t: 0.007, blanket: { w: 0.95, d: 0.5, h: 0.11 }, pillow: { w: 0.3, d: 0.36, h: 0.08 } } as const;

function sleeperBed(b: PartBuilder): void {
  const C = LABEL_ATLAS.carton;
  const faces = { front: C, back: C, side: C, top: C, bottom: C };
  // Printed kraft (the label atlas's carton side), a little cool so the kraft does not warm the frame (base look rule).
  const tones = [0xdfe6ec, 0xd0d8e0, 0xe4eaf0];
  const sheets: Array<[number, number, number, number]> = [
    // x, z, length, yaw
    [-0.58, 0.0, 0.66, 0.04],
    [0.02, 0.015, 0.64, -0.03],
    [0.6, -0.01, 0.62, 0.06],
  ];
  sheets.forEach(([x, z, l, yaw], i) => {
    labelBox(b, [l, BED.t, BED.d - 0.03 * (i % 2)], faces, { at: [x, BED.t / 2 + (i % 2) * BED.t, z], rot: [0, yaw, 0] }, tones[i] ?? 0xffffff);
  });
  // The blanket: a rumpled grey blue heap over the middle, a fold turned back at its head end.
  // A low rumpled heap, a body's shape under it (hips and legs), and the top turned back at the head end (its paler
  // fleece side up), so it reads as a blanket someone left, not a pad.
  b.add('cloth', 0x565a62, heap(0.5, 17, [BED.blanket.w, 0.07, BED.blanket.d], 0.5), { at: [0.12, 2 * BED.t, 0.01] });
  b.add('cloth', 0x4e525a, heap(0.3, 41, [1.25, 0.2, 0.62], 0.45), { at: [0.05, 2 * BED.t, -0.02], rot: [0, 0.08, 0] });
  b.add('cloth', 0x50545c, heap(0.2, 43, [1.5, 0.22, 0.6], 0.45), { at: [0.42, 2 * BED.t, 0.05], rot: [0, -0.12, 0] });
  b.add('cloth', 0x8a8478, heap(0.2, 23, [0.55, 0.2, 1.15], 0.3), { at: [-0.32, 2 * BED.t + 0.01, 0.02], rot: [0, 0.15, 0] });
  // The pillow: a folded dark jacket, a sleeve hanging off it.
  b.add('cloth', 0x6a5440, heap(0.18, 31, [BED.pillow.w / 0.36, BED.pillow.h / 0.36, BED.pillow.d / 0.36], 0.25), { at: [-0.68, 2 * BED.t, -0.02] });
  b.cyl('cloth', 0x5e4a38, 0.03, 0.026, 0.26, { at: [-0.6, 0.026, 0.22], rot: [HALF_PI, 0.3, 0] }, 8);
  // By its head: an instant noodle cup (empty, its lid peeled back), a can on its side, a folded newspaper.
  b.lathe('paper', 0xe8e2d4, [[0, 0], [0.034, 0], [0.045, 0.09], [0, 0.09]], { at: [-0.78, BED.t, 0.27] }, 14);
  b.cyl('paint', 0xb8302a, 0.0445, 0.0418, 0.022, { at: [-0.78, 0.07 + BED.t, 0.27] }, 14, true);
  b.box('paper', 0xe0dcd0, [0.09, 0.002, 0.09], { at: [-0.78, 0.098, 0.31], rot: [-0.9, 0, 0] });
  labelWrap(b, LABEL_ATLAS.cans[2] ?? LABEL_ATLAS.carton, 0.033, -0.06, 0.06, { at: [-0.5, 0.034, 0.33], rot: [0, 0.6, HALF_PI] }, 14, 2);
  for (let i = 0; i < 2; i++) b.box('paper', i ? 0xcfcbc0 : 0xdad6ca, [0.3, 0.003, 0.2], { at: [0.82 - i * 0.02, 2 * BED.t + 0.002 + i * 0.003, 0.1 + i * 0.01], rot: [0, 0.2 + i * 0.12, 0] });
  // Two worn shoes at the foot.
  for (const [x, z, a] of [[0.98, 0.22, 0.2], [1.0, 0.08, -0.15]] as const) {
    // Grey canvas sneakers on pale rubber soles.
    b.chamferBox('rubber', 0xb8b4aa, [0.26, 0.025, 0.09], 0.008, { at: [x - 0.08, 0.0125, z], rot: [0, a, 0] });
    b.chamferBox('cloth', 0x6a6a70, [0.2, 0.05, 0.082], 0.02, { at: [x - 0.1, 0.05, z], rot: [0, a, 0] });
  }
}

// ---- The tied carton stack (origin on the floor, long along x) -----------------------------------------------------------

export const CARTONS = { w: 0.54, d: 0.4, sheets: 7, t: 0.012 } as const;

function cartonStack(b: PartBuilder): void {
  const { w, d, sheets, t } = CARTONS;
  const C = LABEL_ATLAS.carton;
  const faces = { front: C, back: C, side: C, top: C, bottom: C };
  const tones = [0xe4eaf0, 0xd4dce4, 0xe8eef2, 0xccd4dc, 0xdfe6ec, 0xd8e0e6];
  for (let i = 0; i < sheets; i++) {
    const jx = (hash(i, 5) - 0.5) * 0.04;
    const jz = (hash(i, 9) - 0.5) * 0.03;
    labelBox(b, [w - 0.02 * (i % 2), t, d - 0.015 * ((i + 1) % 2)], faces, { at: [jx, t / 2 + i * t, jz], rot: [0, (hash(i, 13) - 0.5) * 0.08 + (i % 2) * Math.PI, 0] }, tones[i % tones.length] ?? 0xffffff);
  }
  const top = sheets * t;
  for (const x of [-0.15, 0.14]) {
    b.box('cloth', 0xd8c8a0, [0.006, 0.002, d + 0.004], { at: [x, top + 0.001, 0] });
    for (const sz of [-1, 1]) b.box('cloth', 0xd8c8a0, [0.006, top, 0.002], { at: [x, top / 2, sz * (d / 2 + 0.003)] });
  }
  b.box('paper', 0x9a7a50, [0.05, 0.0012, d * 0.8], { at: [0.02, top + 0.0007, 0] });
}

/** One flattened carton lying loose (origin on the floor, 7 mm thick: under the rat's step, no collider), a crease across it. */
function cartonSheet(b: PartBuilder): void {
  const C = LABEL_ATLAS.carton;
  const faces = { front: C, back: C, side: C, top: C, bottom: C };
  // Darker than a fresh box: trodden, damp, grimy (a pale sheet read as a lit sign on the dark asphalt).
  labelBox(b, [0.62, 0.006, 0.44], faces, { at: [0, 0.003, 0] }, 0x8a9096);
  b.box('paint', 0x6a5a48, [0.004, 0.0012, 0.43], { at: [0.08, 0.0066, 0] });
  b.box('paper', 0x9a7a50, [0.05, 0.0012, 0.3], { at: [-0.2, 0.0066, 0.02], rot: [0, 0.1, 0] });
}

// ---- P7-327 the lane's trash bags (origin on the floor) ---------------------------------------------------------------------

/** An integer hash in 0..1 (Math.imul: the same in Node and every browser, so the bake's layout hash holds). */
function ihash(a: number, b: number, c: number): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * P7-327: a full bin bag slumped on the floor. The library bag (P7-240) has four soft bulges and read as a smooth balloon
 * heap at the west arch's rat eye: this one sags wide and low, its film pulled into many narrow creases from the tied neck
 * down and crumpled in shallow wrinkles round the belly, with lumps where the rubbish inside pushes out (`seed` varies
 * them). About 0.62 x 0.4 x 0.56 m.
 */
function gdBagBody(seed: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(0.25, 36, 22);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  const w = mergeVertices(g);
  g.dispose();
  const pos = w.getAttribute('position') as THREE.BufferAttribute;
  const shade = new Float32Array(pos.count);
  const lumps = Array.from({ length: 7 }, (_, i) => {
    const a = ihash(seed, i, 1) * Math.PI * 2;
    const y = -0.5 + ihash(seed, i, 2) * 0.9;
    const r = Math.sqrt(1 - y * y);
    return [Math.cos(a) * r, y, Math.sin(a) * r, 0.06 + 0.07 * ihash(seed, i, 3)] as const;
  });
  // Creases: [azimuth, half width (rad), depth, lean (rad of azimuth per unit of height: some run slanted)].
  const creases = Array.from({ length: 10 }, (_, i) => [((i + ihash(seed, i, 4) * 0.8) / 10) * Math.PI * 2, 0.12 + 0.08 * ihash(seed, i, 5), 0.14 + 0.14 * ihash(seed, i, 6), (ihash(seed, i, 7) - 0.5) * 1.6] as const);
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), pos.getY(i), pos.getZ(i));
    n.copy(v).normalize();
    let k = 1;
    let fold = 0;
    for (const [lx, ly, lz, amt] of lumps) k += amt * Math.max(0, n.x * lx + n.y * ly + n.z * lz) ** 3;
    const az = Math.atan2(n.z, n.x);
    // Creases from the neck down, fading out toward the floor: a sharp V (the film pinched), not a soft dip.
    const up = Math.max(0, Math.min(1, (n.y + 0.6) / 1.2));
    for (const [a0, hw, amt, lean] of creases) {
      const da = Math.atan2(Math.sin(az - a0 - lean * n.y), Math.cos(az - a0 - lean * n.y));
      const c = Math.max(0, 1 - Math.abs(da) / hw) ** 1.5 * up;
      fold += amt * c;
    }
    // Wrinkles round the belly (the film crumpled where the bag was dropped).
    const belt = Math.exp(-(((n.y + 0.05) / 0.4) ** 2));
    fold += 0.04 * belt * Math.max(0, Math.sin(az * 9 + n.y * 11 + seed)) ** 4;
    k -= fold;
    // Crinkle: the film's small dents and puckers (a hash per vertex: the highlight breaks up instead of one smooth sheen).
    const cr = ihash(seed, i, 9) - 0.5;
    k += 0.07 * cr * (0.4 + up);
    // Gathered at the top into the tied neck.
    const gather = n.y > 0.3 ? ((n.y - 0.3) / 0.7) ** 1.3 : 0;
    // Slumped: wide and low, a flat bottom; the top drawn up into a cone of pleats to the knot.
    const spread = (1 + 0.2 * Math.max(0, 0.2 - n.y)) * (1 - 0.55 * gather);
    pos.setXYZ(i, v.x * k * spread * 1.12, Math.max(-0.17, v.y * k * (0.78 + 0.3 * gather)) + 0.17, v.z * k * spread * 1.02);
    // The creases' insides darker (the film folds over them), the bottom in its own shadow.
    shade[i] = Math.max(0.4, 1 - 2.6 * fold - 0.25 * gather + 0.9 * cr) * (n.y < -0.6 ? 0.8 : 1);
  }
  w.setAttribute('shade', new THREE.BufferAttribute(shade, 1));
  w.computeVertexNormals();
  return w;
}

/** The bag's tied neck and its two ears, over the body's gathered top (`h` the body's top). */
function bagNeck(b: PartBuilder, color: number, h: number): void {
  b.tube('bag', color, [[0, h - 0.03, 0], [0.004, h - 0.005, 0.002], [-0.002, h + 0.015, -0.003], [0.003, h + 0.03, 0.001]], 0.013, undefined, 6, 6);
  b.add('bag', color, new THREE.IcosahedronGeometry(0.019, 0), { at: [0.002, h + 0.036, 0], scale: [1.1, 0.8, 1] });
  b.cyl('bag', color, 0.002, 0.011, 0.05, { at: [0.022, h + 0.052, 0.01], rot: [0.3, 0, -0.9], scale: [1, 1, 0.35] }, 5);
  b.cyl('bag', color, 0.002, 0.011, 0.045, { at: [-0.02, h + 0.05, -0.012], rot: [-0.4, 0, 1.0], scale: [1, 1, 0.35] }, 5);
}

const BAG_BODIES = new Map<number, THREE.BufferGeometry>();
/** The body for a seed, built once (the collider's hull reads it too). */
function bagBody(seed: number): THREE.BufferGeometry {
  let g = BAG_BODIES.get(seed);
  if (!g) {
    g = gdBagBody(seed);
    BAG_BODIES.set(seed, g);
  }
  return g;
}

/** The bags' looks: the seed of the body and the film's colour (black, charcoal, a grey blue, a smoky translucent grey). */
export const GD_BAGS = [
  { id: 'gd_trash_bag_a', seed: 3, color: 0x34383f },
  { id: 'gd_trash_bag_b', seed: 7, color: 0x464c58 },
  { id: 'gd_trash_bag_c', seed: 11, color: 0x58606c },
] as const;

function bagDef(spec: (typeof GD_BAGS)[number]): PrefabDef {
  const body = bagBody(spec.seed);
  body.computeBoundingBox();
  const bb = body.boundingBox as THREE.Box3;
  const top = bb.max.y;
  return def({
    id: spec.id,
    label: 'slumped, creased trash bag',
    family: 'container',
    size: [+(bb.max.x - bb.min.x).toFixed(3), +(top + 0.07).toFixed(3), +(bb.max.z - bb.min.z).toFixed(3)],
    usedBy: ['gadoshita'],
    surface: 'cloth',
    shadow: true,
    build(b) {
      // The body's own copy (the builder takes ownership of what it is handed).
      b.add('bag', spec.color, body.clone());
      bagNeck(b, spec.color - 0x0a0a0a, top);
    },
    colliders: () => [{ shape: 'convex', points: pointsOf(body) }],
  });
}

export const GD_DRESS_PREFABS: readonly PrefabDef[] = [
  ...GD_BAGS.map(bagDef),
  def({ id: 'gd_carton_sheet', label: 'a flattened carton lying loose', family: 'container', size: [0.62, 0.007, 0.44], usedBy: ['gadoshita'], surface: 'cardboard', shadow: false, build: cartonSheet }),
  def({
    id: 'gd_sleeper_bed',
    label: 'flattened cartons, a blanket and a jacket pillow where someone sleeps',
    family: 'container',
    size: [1.993, 0.137, 0.729],
    usedBy: ['gadoshita'],
    surface: 'cloth',
    shadow: true,
    build: sleeperBed,
    // The blanket's heap (the cartons, the pillow and the cup are under the rat's step or round about it: a low box).
    colliders: () => [box([0.45, 0.05, 0.24], [0.12, 0.05, 0.01]), box([0.15, 0.035, 0.17], [-0.68, 0.035, -0.02])],
  }),
  def({
    id: 'gd_carton_stack',
    label: 'tied stack of flattened cartons',
    family: 'container',
    size: [0.552, 0.086, 0.418],
    usedBy: ['gadoshita'],
    surface: 'cardboard',
    shadow: false,
    build: cartonStack,
    colliders: () => [box([CARTONS.w / 2, (CARTONS.sheets * CARTONS.t) / 2, CARTONS.d / 2], [0, (CARTONS.sheets * CARTONS.t) / 2, 0])],
  }),
];

// ---- Placements ---------------------------------------------------------------------------------------------------------

/** The beer crate (library `crate_beer`): 0.25 m tall, its caps level with its rim, so a crate stacks on a crate. */
const CRATE_H = 0.25;
const stack = (x: number, z: number, n: number, yaw: number): Placement[] =>
  Array.from({ length: n }, (_, k) => ({ id: 'crate_beer', pos: [x + (hash(x * 7 + k, z) - 0.5) * 0.02, k * CRATE_H, z + (hash(z * 5 + k, x) - 0.5) * 0.02] as V3, yaw: yaw + (hash(x + k, z * 3) - 0.5) * 0.08 }));

/** The east end's bicycle and its small shutter (on the east end wall north of the arch). */
export const BIKE_SPOT = { x: 23.52, z: 5.08, yaw: 0.05 } as const;
export const SMALL_SHUTTER = { z0: 4.48, z1: 5.72, top: 1.5 } as const;
/** The sleeper's bed (centre) along the south wall under the east bulb. */
export const BED_SPOT = { x: 21.95, z: 0.55 } as const;

export const GD_DRESS_PLACEMENTS: readonly Placement[] = [
  // West, north west corner in front of the shuttered arch A1: two columns of crates, a tied carton stack.
  ...stack(0.55, 5.74, 3, 0),
  ...stack(1.0, 5.76, 2, 0.06),
  { id: 'gd_carton_stack', pos: [1.6, 0, 5.72], yaw: -0.05 },
  // West, along the south wall east of the bin (where the west arch's camera sees it): a pile of bags, one thrown on top.
  // P7-327: slumped, creased bags (the library's read as smooth balloons here); the top one rests on the pair under it.
  { id: 'gd_trash_bag_a', pos: [3.82, 0, 0.44], yaw: 0.4 },
  { id: 'gd_trash_bag_c', pos: [4.4, 0, 0.47], yaw: 1.9, scale: 0.92 },
  { id: 'gd_trash_bag_b', pos: [4.02, 0, 0.98], yaw: 2.8, scale: 0.86 },
  { id: 'gd_trash_bag_b', pos: [4.1, 0.2, 0.58], yaw: 0.7, rot: [-0.22, 0, 0.18], scale: 0.8 },
  // West, a flattened carton blown out onto the lane by the west arch, and a second half under the bin.
  { id: 'gd_carton_sheet', pos: [3.05, 0, 2.05], yaw: 0.5 },
  { id: 'gd_carton_sheet', pos: [2.45, 0, 0.62], yaw: -0.3 },
  // P7-327: the west arch's floor south of route A (it was sparse at rat eye): a beer crate kicked over on its side, an
  // empty rolled out of it, a crushed can, a cigarette box and a crumpled paper ball.
  { id: 'crate_beer', pos: [2.72, 0.154, 1.02], yaw: 0.6, rot: [HALF_PI, 0, 0] },
  { id: 'bottle_beer', pos: [3.55, 0.032, 1.38], yaw: 1.25, rot: [0, 0, HALF_PI] },
  { id: 'can_crushed', pos: [3.72, 0, 1.78], yaw: 0.9 },
  { id: 'cigarette_box', pos: [2.05, 0, 1.12], yaw: 2.2 },
  { id: 'paper_ball', pos: [3.48, 0, 1.95], yaw: 0.3 },
  // East, the north east heap of bags grown on (two were there: 21.0 and 21.5).
  // A heap, not a row: two in front at different depths, one behind, one thrown on top in the saddle of the back pair.
  { id: 'gd_trash_bag_b', pos: [20.42, 0, 5.66], yaw: 2.3, scale: 0.92 },
  { id: 'gd_trash_bag_a', pos: [21.15, 0, 5.0], yaw: 0.9, scale: 0.88 },
  { id: 'gd_trash_bag_c', pos: [21.8, 0, 5.18], yaw: -0.6, scale: 0.95 },
  { id: 'gd_trash_bag_a', pos: [21.27, 0.2, 5.5], yaw: 1.4, rot: [0.25, 0, -0.18], scale: 0.8 },
  // East, the bicycle against the small shutter.
  { id: 'bicycle', pos: [BIKE_SPOT.x, 0, BIKE_SPOT.z], yaw: BIKE_SPOT.yaw },
  // East, south east corner: crate stacks against the end wall and a wooden crate beside them.
  ...stack(23.72, 0.38, 3, HALF_PI),
  ...stack(23.72, 0.82, 2, HALF_PI + 0.05),
  { id: 'crate_wood', pos: [23.28, 0, 0.42], yaw: HALF_PI + 0.08 },
  // East, the sleeper's bed along the south wall (the bag at 20.6 is his).
  { id: 'gd_sleeper_bed', pos: [BED_SPOT.x, 0, BED_SPOT.z], yaw: 0 },
];

/** Floor decals: the oily puddles at both arch mouths, grime under the bags and the crates. */
export const GD_DRESS_DECALS: readonly DecalPlacement[] = [
  // Toned down and thinned: at full strength the art's rainbow read as a sticker on the dark asphalt.
  { id: 'decal_puddle_oil', pos: [2.0, 0, 1.55], yaw: 0.6, scale: 1.4, tint: 0x6a6c78, opacity: 0.7 },
  { id: 'decal_puddle_oil', pos: [22.35, 0, 2.05], yaw: 2.1, scale: 1.6, tint: 0x6a6c78, opacity: 0.7 },
  { id: 'decal_grime_smudge', pos: [21.3, 0, 5.3], yaw: 0.4, scale: 1.4 },
  { id: 'decal_grime_smudge', pos: [23.4, 0, 0.75], yaw: 1.7, scale: 1.2 },
  { id: 'decal_grime_smudge', pos: [0.9, 0, 5.55], yaw: 2.9, scale: 1.1 },
  // P7-327: tracked grime on the west arch's floor where the lane is walked (the near floor read bare at rat eye).
  { id: 'decal_grime_smudge', pos: [3.5, 0, 2.55], yaw: 1.2, scale: 1.5 },
  { id: 'decal_grime_smudge', pos: [2.3, 0, 1.3], yaw: 0.3, scale: 1.2 },
];

/**
 * Wall decals on the east end wall (facing -x): torn flyers round the poster, a rust streak high by the pipe. (P7-327: the
 * streak under the meter box read as an odd orange stain on the brick: gone.)
 */
const EAST_FACE = GD.x1 - 0.004;
export const GD_DRESS_WALL_DECALS: readonly DecalPlacement[] = [
  { id: 'decal_torn_flyer', pos: [EAST_FACE, 1.18, 0.5], yaw: -HALF_PI, orient: 'wall', roll: 0.12 },
  { id: 'decal_torn_flyer', pos: [EAST_FACE, 0.98, 1.36], yaw: -HALF_PI, orient: 'wall', roll: -0.2, scale: 0.8 },
  { id: 'decal_torn_flyer', pos: [EAST_FACE, 1.05, 4.32], yaw: -HALF_PI, orient: 'wall', roll: 0.05, scale: 0.9 },
  { id: 'decal_rust_streak', pos: [EAST_FACE, 3.0, 1.62], yaw: -HALF_PI, orient: 'wall', scale: 1.4 },
];

/** The signs on the east end wall (every text a word from words.json): the faded festival poster, the no parking plate. */
export const GD_DRESS_SIGNS: Array<{ id: string; spec: SignSpec; pos: V3; yaw: number }> = [
  { id: 'faded_festival_poster', spec: { style: 'poster', lines: ['祭'], orientation: 'v', width: 0.4, height: 0.56, color: '#7a4c44', ground: '#a8a090', ink: '#6a3a32', seed: 821, ppm: 420 }, pos: [GD.x1 - 0.003, 1.3, 0.95], yaw: -HALF_PI },
  { id: 'no_bike_plate', spec: { style: 'plate', lines: ['駐輪禁止'], orientation: 'h', width: 0.34, height: 0.1, color: '#c8281f', ground: '#e8e6e0', ink: '#c8281f', seed: 822, ppm: 500 }, pos: [GD.x1 - 0.047, 1.34, (SMALL_SHUTTER.z0 + SMALL_SHUTTER.z1) / 2], yaw: -HALF_PI },
];

type Box3 = (mat: 'metal' | 'enamel' | 'plastic' | 'paint', color: number, min: V3, max: V3) => void;
type Cyl3 = (mat: 'metal' | 'plastic', color: number, a: V3, b: V3, r: number, seg?: number) => void;

/**
 * The east end wall's parts (drawn into the region's PartBuilder, on surfaces it already draws): the small roller shutter's
 * box, rails, bottom bar, handle and padlock (its slats are the region's painted shutter material, `smallShutterBox`),
 * the downpipe with its brackets and shoe, the conduit over the arch, the meter and junction boxes.
 */
export function dressEastWall(pbox: Box3, pcyl: Cyl3): void {
  const X = GD.x1;
  const { z0, z1, top } = SMALL_SHUTTER;
  // The small shutter's box over it, the rails each side, its bottom bar, a handle and a padlock.
  pbox('enamel', 0x4a4c50, [X - 0.16, top, z0 - 0.05], [X, top + 0.2, z1 + 0.05]);
  for (const z of [z0 - 0.05, z1]) pbox('metal', 0x6a6c70, [X - 0.07, 0, z], [X, top, z + 0.05]);
  pbox('metal', 0x7a7c80, [X - 0.075, 0, z0], [X - 0.04, 0.06, z1]);
  pbox('metal', 0x9a9ca0, [X - 0.09, 0.12, (z0 + z1) / 2 - 0.08], [X - 0.06, 0.14, (z0 + z1) / 2 + 0.08]);
  pbox('metal', 0xb0a060, [X - 0.1, 0.04, z1 - 0.28], [X - 0.075, 0.1, z1 - 0.23]);
  // The downpipe: grey PVC from the deck's edge down to a shoe turned out over the floor, three brackets.
  const pz = 1.6;
  const px = X - 0.075;
  // P7-327: weathered, not new white PVC: each length a little different, the grime darkest low down where the splash
  // reaches; the joins sit under the brackets.
  const lengths: Array<[number, number, number]> = [
    [0.2, 0.9, 0x3e403c],
    [0.9, 2.0, 0x4c504e],
    [2.0, 3.1, 0x555a5a],
    [3.1, GD.deck - 0.02, 0x50555a],
  ];
  for (const [y0, y1, c] of lengths) pcyl('plastic', c, [px, y0, pz], [px, y1, pz], 0.048, 12);
  pcyl('plastic', 0x3a3c38, [px, 0.22, pz], [px - 0.14, 0.06, pz], 0.048, 12);
  pcyl('plastic', 0x34362f, [px - 0.14, 0.06, pz], [px - 0.2, 0.05, pz], 0.05, 12);
  for (const y of [0.9, 2.0, 3.1]) {
    pbox('metal', 0x44464a, [X - 0.13, y - 0.02, pz - 0.055], [X, y + 0.02, pz + 0.055]);
  }
  // The conduit: along the wall at 3.35 m over the arch (over the shutter lamp's bracket), down to the meter box south of
  // the arch and to the junction box over the small shutter's box.
  const cy = 3.35;
  const cx = X - 0.03;
  const mz = 0.42;
  // (P7-327: the galvanised conduit dulled with soot; bright grey it read as a white line over the brick.)
  pcyl('metal', 0x5c5e60, [cx, cy, mz], [cx, cy, 5.3], 0.014, 6);
  for (let z = 0.8; z < 5.3; z += 0.8) pbox('metal', 0x4a4c50, [X - 0.05, cy - 0.025, z - 0.02], [X, cy + 0.025, z + 0.02]);
  pcyl('metal', 0x5c5e60, [cx, 2.32, mz], [cx, cy, mz], 0.014, 6);
  pcyl('metal', 0x5c5e60, [cx, 2.08, 5.3], [cx, cy, 5.3], 0.014, 6);
  // The meter box (a grey enamel case, its dark window and the dial's pale face) under the conduit, south of the arch.
  pbox('enamel', 0x6e7270, [X - 0.13, 1.96, mz - 0.13], [X, 2.32, mz + 0.13]);
  pbox('paint', 0x1a1c20, [X - 0.132, 2.12, mz - 0.08], [X - 0.128, 2.26, mz + 0.08]);
  pbox('paint', 0xc8ccc8, [X - 0.134, 2.15, mz - 0.05], [X - 0.13, 2.22, mz + 0.05]);
  // The junction box over the small shutter.
  pbox('enamel', 0x6a7074, [X - 0.1, 1.86, 5.18], [X, 2.08, 5.42]);
}

/** The small shutter's slats (min, max) for the region's painted shutter material. */
export function smallShutterBox(): { min: V3; max: V3 } {
  return { min: [GD.x1 - 0.045, 0, SMALL_SHUTTER.z0], max: [GD.x1 - 0.005, SMALL_SHUTTER.top, SMALL_SHUTTER.z1] };
}

/** Floor footprints (x, z rects) of everything the dressing stands on the floor, for the route and spot checks. */
export function dressFootprints(): Array<{ id: string; min: [number, number]; max: [number, number] }> {
  const rect = (id: string, x: number, z: number, hx: number, hz: number): { id: string; min: [number, number]; max: [number, number] } => ({ id, min: [x - hx, z - hz], max: [x + hx, z + hz] });
  const out: Array<{ id: string; min: [number, number]; max: [number, number] }> = [];
  for (const p of GD_DRESS_PLACEMENTS) {
    // (Things lying on the floor count: a crate on its side stands on its middle, a bottle on its radius.)
    if (p.pos[1] > 0.16) continue;
    const s = p.scale ?? 1;
    const along = Math.abs(Math.sin(p.yaw ?? 0)) > 0.7;
    const half: Record<string, [number, number]> = { crate_beer: [0.204, 0.154], crate_wood: [0.25, 0.175], trash_bag: [0.265, 0.26], gd_trash_bag_a: [0.32, 0.29], gd_trash_bag_b: [0.32, 0.29], gd_trash_bag_c: [0.32, 0.29], bottle_beer: [0.13, 0.04], bicycle: [0.3, 0.875], gd_carton_stack: [0.276, 0.209], gd_carton_sheet: [0.31, 0.22], gd_sleeper_bed: [BED.w / 2 + 0.1, 0.4] };
    const h = half[p.id] ?? [0.3, 0.3];
    const hx = (along ? h[1] : h[0]) * s;
    const hz = (along ? h[0] : h[1]) * s;
    out.push(rect(p.id, p.pos[0], p.pos[2], hx, hz));
  }
  // The small shutter, the downpipe's shoe.
  out.push({ id: 'small_shutter', min: [GD.x1 - 0.08, SMALL_SHUTTER.z0 - 0.05], max: [GD.x1, SMALL_SHUTTER.z1 + 0.05] });
  out.push({ id: 'downpipe', min: [GD.x1 - 0.33, 1.54], max: [GD.x1, 1.66] });
  return out;
}

/** The east arch's opening (z), kept clear in front of the shutter. */
export const EAST_ARCH_SPAN = { z0: END_ARCH.z - END_ARCH.w / 2, z1: END_ARCH.z + END_ARCH.w / 2 } as const;
