import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { def, type ColliderSpec, type PrefabDef } from '../../prefabs/library/types';
import type { PartBuilder, V3 } from '../../prefabs/parts';
import type { Placement } from '../../prefabs/placement';
import type { DecalPlacement } from '../../prefabs/decals';
import { dustPatch, wallFilm } from '../../prefabs/openings/kit';
import { beerCrate } from '../../prefabs/library/containers';
import { LABEL_ATLAS, labelBox, labelWrap } from '../../prefabs/labelAtlas';
import { HALVES, KOBAN, SG, VENDING, VENDING_FRONT, halfOf, type HalfId } from './layout';

/**
 * P7-277 the arcade at rat height (docs/environment_audit.md, Shotengai rows 3 and 7): the dark piers and closed shutters
 * between the shops were bare, and the koban corner a plain pale wall. Dressed with:
 *   - on the piers: layered torn flyers and cat stickers (decals the half already draws), small electric meters with their
 *     conduit up to the cable bundles, conduits down to low outlet boxes, rust under the meters;
 *   - on the closed shutters: grime films along the bottoms and the piers' feet (the batch's `dust` film, never a bake
 *     occluder: it writes no depth), so a shutter reads as a used street front, not a clean panel;
 *   - at the shop feet: a crate of boxed goods, tied stacks of flattened cardboard, potted aspidistras, a second umbrella stand;
 *   - at the alley mouth: a trash bin and a bag beside it, in the corner east of the mouth;
 *   - at the koban: a planter of shrubs under the window, a traffic cone in the recess west of the booth, grime on its base.
 * Budget (P7-273): the west half has no draw or texture headroom, so every part is on a prop surface the west batch already
 * merges (enamel, glass, paint, metal, paper, plastic, label, cardboard, cloth, rubber, dust) and every decal id is one the
 * half already draws (no tint or opacity: those batch apart). The prefabs that cast use only surfaces whose merged mesh
 * already casts there. The east half has draw headroom but no texture headroom: the same surfaces.
 * Everything keeps off routes, hide spots, anchors, mission spots, the vending and pachinko fronts and the bike lane
 * (`dressing.test` checks the floor footprints).
 */

const HALF_PI = Math.PI / 2;
const box = (half: V3, pos: V3, rot?: V3): ColliderSpec => ({ shape: 'box', pos, half, ...(rot ? { rot } : {}) });
/** A small hash in 0..1 (no Math.random in game code). */
const hash = (a: number, b: number): number => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** The pier meter: board and meter box (foot at y 0 on the pier face, front +z), its conduit up `conduit` m from the board's top. */
export const PIER_METER = { w: 0.2, h: 0.34, d: 0.105, conduit: 1.3 } as const;
/** The potted aspidistra (origin at the pot's foot). */
export const POT_PLANT = { r: 0.142, h: 0.275 } as const;
/** The crate of boxed goods (a blue moulded crate, cartons in it and one across its rim). */
export const GOODS_CRATE = { w: 0.46, d: 0.32, h: 0.26 } as const;
/** The tied stack of flattened cardboard and the folded box leaning beside it. */
export const CARD_STACK = { w: 0.62, d: 0.44, sheets: 6, t: 0.012 } as const;
/** The koban's planter box under its window. */
export const PLANTER = { w: 0.62, d: 0.22, h: 0.28 } as const;
/** The traffic cone. */
export const CONE = { base: 0.3, h: 0.72 } as const;

/** P7-277b: two moulded crates stacked (empties in the lower one, a few full bottles in the top one). */
export const CRATE_STACK = { w: 0.46, d: 0.32, h: 0.26 } as const;
/** P7-277b: a bamboo broom and a long handled dustpan leaning on a pier (the pier face at local z 0, out along +z). */
export const PIER_BROOM = { w: 0.5, d: 0.24, h: 1.12 } as const;
/** P7-277b: a hose reel on a pier (the bracket on the face at local z 0), its green hose hanging to a tap under it. */
export const HOSE_REEL = { r: 0.17, y: 0.62, d: 0.15 } as const;
/** P7-277b: the pachinko's standing ashtray (a steel drum on a foot, a sand dish on top). */
export const ASHTRAY = { r: 0.13, h: 0.68 } as const;

/** The shop fronts' z (|z|) and the piers' face (|z|), for the wall dressing. */
const SHUTTER_FACE = SG.front - 0.03;
const PIER_FACE = SG.pillar;

/**
 * Where the floor dressing stands (x, z: the footprint's middle; yaw; half by x). North row props face +z (yaw 0), south
 * row props face -z (yaw PI). Kept out of: the ramen door and its mat, the drainpipe (route A's pole), the vending row,
 * the tobacco machine, the bike rack and route B, the pawn shop's shutter gap, the can crate and M09's spots, the alley
 * mouth's way in, the pachinko front, the nobori and the walkway ladder, the koban's mat and route D's landing.
 */
export const SG_DRESS = {
  /**
   * West half: the cardboard stack stays at the west end (x under 3): the half's merged cardboard mesh then stays out of
   * the perf view (it looks east from x 3.2), as before; anywhere further east it would cost a draw there.
   */
  // P7-277b: the crate at x 2.95 north left (its kraft cartons sat in M04's outro s1 frame, the cast on its limit).
  goodsCrates: [
    { x: 3.3, z: 3.62, yaw: Math.PI - 0.06 },
    { x: 11.25, z: -3.62, yaw: -0.07 },
    { x: 31.3, z: -3.62, yaw: -0.05 },
    { x: 29.1, z: 3.62, yaw: Math.PI + 0.05 },
  ],
  // P7-277b: the south stack moved from x 26.75 (cut by street_east's right edge) into the next bay.
  cardStacks: [
    { x: 1.75, z: -3.62, yaw: 0.03 },
    { x: 30.15, z: -3.62, yaw: 0.02 },
    { x: 31.15, z: 3.62, yaw: Math.PI - 0.03 },
  ],
  /** P7-277b: stacked crates at a shop foot (street_east's near right; the pachinko's west window). */
  crateStacks: [{ x: 27.25, z: 3.66, yaw: Math.PI + 0.06 }],
  /** P7-277b: brooms on piers (x of the pier, row): seen by noren and street_west (x 8 north), street_east (x 32 north). */
  brooms: [
    { x: 8, row: -1 },
    { x: 32, row: -1 },
  ],
  /** P7-277b: hose reels on piers: bicycle_rack (x 16 south), street_east's near right (x 28 south). */
  hoseReels: [
    { x: 16, row: 1 },
    { x: 28, row: 1 },
  ],
  /** P7-277b: the pachinko front's standing ashtray (east window; the west window's front is M11 and M50's cheese spot), the doors kept free. */
  /** P7-277b: the sleeper's bag by the pharmacy's boxes (street_west's near right), off M09's line along the north row. */
  belongings: { x: 8.52, z: -3.72, yaw: 0.08 },
  ashtray: { x: 27.22, z: -3.58, yaw: 0.3 },
  plants: [
    { x: 7.42, z: -3.64, yaw: 0.6 },
    { x: 1.0, z: 3.62, yaw: 2.1 },
    { x: 33.0, z: -3.62, yaw: 1.3 },
    { x: 23.45, z: 3.62, yaw: 0.2 },
  ],
  umbrellaStand: { x: 16.5, z: -3.62, yaw: 0.9 },
  /**
   * P7-277b: the trash bin inside the alley against its west wall (the alley runs x 17.5 to 18.9, z 3.9 to 6.5), past the
   * link spot (z 4.3) and its camera, by the bags and the crate at the alley's end: whole in the alley_mouth view (by the
   * corner east of the mouth it was cut by that view's edge). Its bag left (a bag at the mouth read as a pipe end on).
   */
  bin: { x: 17.79, z: 5.42, yaw: Math.PI + 0.08 },
  planter: { x: (KOBAN.window.x0 + KOBAN.window.x1) / 2, z: KOBAN.z0 - 0.012 - (PLANTER.d + 0.02) / 2 - 0.002, yaw: Math.PI },
  cone: { x: 32.43, z: 3.3, yaw: 0.4 },
  /** Pier meters: x of the pier, row (north -1, south 1), the board's foot. */
  meters: [
    { x: 8, row: -1, y: 1.22 },
    { x: 16, row: 1, y: 1.18 },
    { x: 32, row: -1, y: 1.2 },
    { x: 24, row: 1, y: 1.24 },
  ],
  /** Piers with a conduit down to a low outlet box (rat height detail): x, row. */
  outlets: [
    { x: 12, row: -1 },
    { x: 4, row: 1 },
    { x: 20, row: -1 },
    { x: 36, row: -1 },
  ],
} as const;

/**
 * P7-277b: loose pieces where the audit cameras look: the vending row's litter (its cans are the library's, already
 * instanced in the west half), the bike owners' things between the bicycles, silver balls and butts at the pachinko front,
 * the maintenance worker's tubes and paint tin on the roof walkway (both kept off the deck's middle, the hook spots and the
 * worker's stops).
 */
export const LITTER: ReadonlyArray<{ id: string; x: number; y?: number; z: number; yaw: number; rot?: V3 }> = [
  { id: 'sg_vend_litter', x: 6.65, z: 2.95, yaw: 0 },
  { id: 'can_crushed', x: 6.9, z: 2.7, yaw: 0.7 },
  { id: 'can_crushed', x: 7.3, z: 2.86, yaw: 2.1 },
  { id: 'can_drink', x: 6.4, y: 0.033, z: 2.62, yaw: 1.2, rot: [HALF_PI, 0, 0] },
  { id: 'sg_bike_things', x: 13.9, z: 2.2, yaw: 0 },
  ...[[24.98, -3.24], [25.1, -3.06], [26.98, -3.12], [27.06, -3.3], [25.2, -2.85], [26.9, -2.88], [25.3, -3.34]].map(([x, z]) => ({ id: 'steel_ball', x: x as number, z: z as number, yaw: 0 })),
  { id: 'cigarette_butt', x: 27.0, z: -3.36, yaw: 0.4 },
  { id: 'cigarette_butt', x: 27.45, z: -3.3, yaw: 2.2 },
  { id: 'cigarette_butt', x: 27.38, z: -3.44, yaw: 1.1 },
  { id: 'sg_walk_tubes', x: 31.95, y: 4.9, z: -2.848, yaw: 0 },
  { id: 'sg_walk_tin', x: 33.3, y: 4.9, z: -2.39, yaw: 0 },
];

/** A pier: x, row. Every pier between the bays (not the arcade's two ends). */
const PIERS: Array<{ x: number; row: -1 | 1 }> = [];
for (const row of [-1, 1] as const) for (let k = 1; k <= 9; k++) PIERS.push({ x: k * SG.bay, row });
/** The pachinko's flanking piers (x 24 and 28 north: the nobori pole, the walkway ladder) stay clean. */
const pierClean = (p: { x: number; row: -1 | 1 }): boolean => p.row < 0 && (p.x === 24 || p.x === 28);

// ---- Prefabs -------------------------------------------------------------------------------------------------------

/** The pier meter: a dark board, the grey meter with its window and inspection tag, the terminal cover, a conduit up. */
function pierMeter(b: PartBuilder): void {
  const { w, h, conduit } = PIER_METER;
  b.box('paint', 0x3e4440, [w, h, 0.012], { at: [0, h / 2, 0.006] });
  b.bevelBox('enamel', 0xb8b8ae, [0.15, 0.2, 0.07], { axis: 'y', r: 0.012 }, { at: [0, 0.19, 0.047] });
  b.bevelBox('enamel', 0xcac8bc, [0.13, 0.13, 0.025], { axis: 'y', r: 0.012 }, { at: [0, 0.22, 0.0925] });
  b.box('glass', 0x23323a, [0.09, 0.045, 0.003], { at: [0, 0.25, 0.1065] });
  b.box('paint', 0x0e0f10, [0.06, 0.011, 0.001], { at: [0, 0.255, 0.1083] });
  b.box('metal', 0xc0c4ca, [0.05, 0.004, 0.002], { at: [0, 0.215, 0.106] });
  b.box('paper', 0xe3b916, [0.04, 0.02, 0.0015], { at: [0.035, 0.177, 0.1058] });
  b.box('enamel', 0x8a8a80, [0.11, 0.045, 0.055], { at: [0, 0.065, 0.04] });
  b.cyl('metal', 0xd0d0d0, 0.0008, 0.0008, 0.04, { at: [0.035, 0.05, 0.069], rot: [0, 0, 0.6] }, 3);
  // Two cables out of the terminal's foot into the board, the conduit up from the board's top on its clips.
  for (const dx of [-0.025, 0.025]) b.cyl('rubber', 0x15171a, 0.006, 0.006, 0.05, { at: [dx, 0.03, 0.03] }, 6);
  b.cyl('paint', 0x7e8488, 0.012, 0.012, conduit, { at: [0.05, h + conduit / 2, 0.02] }, 10);
  b.cyl('paint', 0x7e8488, 0.016, 0.016, 0.03, { at: [0.05, h + 0.015, 0.02] }, 10);
  for (let k = 1; k <= 3; k++) b.box('metal', 0x9aa0a6, [0.036, 0.012, 0.03], { at: [0.05, h + (k * conduit) / 3.4, 0.018] });
  // Grime down the board's foot.
  wallFilm(b, 0, 0.07, 0.0125, w * 0.9, 0.12, 0x2a2622);
}

/** A potted aspidistra: a terracotta pot on its saucer, dark soil, nine broad leaves on stalks arching out. */
function potPlant(b: PartBuilder): void {
  const { r, h } = POT_PLANT;
  b.cyl('plastic', 0x5a3020, r - 0.012, r - 0.01, 0.018, { at: [0, 0.009, 0] }, 18);
  b.lathe('paint', 0xa45a36, [[0, 0.018], [r * 0.72, 0.018], [r * 0.76, 0.03], [r * 0.9, h - 0.03], [r, h - 0.028], [r, h], [r * 0.9, h], [r * 0.88, h - 0.02], [0, h - 0.02]], undefined, 18);
  b.cyl('paint', 0x2a1f16, r * 0.87, r * 0.87, 0.006, { at: [0, h - 0.024, 0] }, 16);
  const greens = [0x3f6b2e, 0x4c7a36, 0x355e28];
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4 + 0.3;
    const tilt = 0.22 + 0.32 * ((i * 7) % 3) / 2;
    const len = 0.2 + 0.06 * ((i * 5) % 3) / 2;
    const stalk = 0.09 + 0.04 * (i % 2);
    const c = greens[i % 3] ?? 0x3f6b2e;
    b.group({ at: [Math.cos(a) * 0.03, h - 0.02, Math.sin(a) * 0.03], rot: [0, a, 0] }, () => {
      b.group({ rot: [tilt, 0, 0] }, () => {
        b.cyl('paint', 0x5a7a3a, 0.0035, 0.004, stalk, { at: [0, stalk / 2, 0] }, 5);
        b.group({ at: [0, stalk, 0], rot: [0.28, 0, 0] }, () => {
          b.sphere('paint', c, 1, { at: [0, len / 2, 0], scale: [0.03, len / 2, 0.003] }, 8);
          b.box('paint', 0x6a8a4a, [0.003, len * 0.9, 0.0045], { at: [0, len / 2, 0] });
        });
      });
    });
  }
  dustPatch(b, 0, 0, r * 1.3, r * 1.3, 61, 0x3a342c);
}

/** The crate of goods: a blue moulded crate with two kraft cartons standing in it and a third lying across its rim. */
function goodsCrate(b: PartBuilder): void {
  const { w, d, h } = GOODS_CRATE;
  beerCrate(b, { w, d, h, color: 0x2a62c8, bottles: [], dividers: 0 });
  const C = LABEL_ATLAS.carton;
  const faces = { front: C, back: C, side: C, top: C, bottom: C };
  const carton = (size: [number, number, number], at: V3, rot: V3): void => {
    labelBox(b, size, faces, { at, rot }, 0xd8e0e8);
    // A plain core 1 mm inside the print (the print casts no shadow; the core does). Paint, not cardboard: the west
    // half's cardboard mesh is out of the perf view's frustum, and a core near the camera would bring it in (+1 draw).
    b.box('paint', 0xb09670, [size[0] - 0.002, size[1] - 0.002, size[2] - 0.002], { at, rot });
  };
  carton([0.19, 0.2, 0.13], [-0.11, 0.112, -0.06], [0, 0.05, 0]);
  carton([0.18, 0.18, 0.14], [0.11, 0.102, 0.05], [0, -0.08, 0]);
  // The third lies across the two (its +x end down on the lower one).
  carton([0.28, 0.1, 0.2], [0.0, 0.252, 0.0], [0, 0.12, -0.09]);
}

/** Flattened boxes stacked and tied with twine, a folded box leaning on the shutter beside them. */
function cardStack(b: PartBuilder): void {
  const { w, d, sheets, t } = CARD_STACK;
  // Printed kraft (the label atlas's carton side: a red shipping band, handling marks): the textured cardboard surface read
  // as a dark plank at night, and a flattened shipping box shows its print anyway.
  const C = LABEL_ATLAS.carton;
  const faces = { front: C, back: C, side: C, top: C, bottom: C };
  // A little cool, so the kraft does not warm the frames it sits in (hue_all: the base pixels stay neutral).
  const tones = [0xe4eaf0, 0xd4dce4, 0xe8eef2, 0xccd4dc, 0xdfe6ec, 0xd8e0e6];
  for (let i = 0; i < sheets; i++) {
    const jx = (hash(i, 3) - 0.5) * 0.04;
    const jz = (hash(i, 7) - 0.5) * 0.03;
    labelBox(b, [w - 0.02 * (i % 2), t, d - 0.015 * ((i + 1) % 2)], faces, { at: [jx, t / 2 + i * t, jz], rot: [0, (hash(i, 11) - 0.5) * 0.07 + (i % 2) * Math.PI, 0] }, tones[i % tones.length] ?? 0xffffff);
  }
  const top = sheets * t;
  // Twine: two bands round the stack (over the top and down the long sides).
  for (const x of [-0.17, 0.16]) {
    b.box('cloth', 0xd8c8a0, [0.006, 0.002, d + 0.004], { at: [x, top + 0.001, 0] });
    for (const sz of [-1, 1]) b.box('cloth', 0xd8c8a0, [0.006, top, 0.002], { at: [x, top / 2, sz * (d / 2 + 0.003)] });
  }
  // Packing tape across the top sheet, a bow on the twine.
  b.box('paper', 0x9a7a50, [0.05, 0.0012, d * 0.8], { at: [0.02, top + 0.0007, 0] });
  b.torus('cloth', 0xd8c8a0, 0.018, 0.003, { at: [0.16, top + 0.004, 0.08], rot: [HALF_PI, 0, 0] }, 4, 10);
  // A folded box leaning on the shutter east of the stack, its foot 14 cm out (its top 1 cm off the shutter's face).
  // Its two faces with the fold between them (a crease line), brown tape over the seam of its flaps.
  b.group({ at: [w / 2 + 0.26, 0, -d / 2 + 0.14], rot: [-0.17, 0.05, 0] }, () => {
    labelBox(b, [0.48, 0.74, 0.012], faces, { at: [0, 0.36, 0] }, 0xdfe6ec);
    b.box('paint', 0x8a7458, [0.004, 0.74, 0.0014], { at: [0.06, 0.36, 0.0067] });
    b.box('paper', 0x9a7a50, [0.48, 0.045, 0.0012], { at: [0, 0.69, 0.0066] });
  });
  dustPatch(b, 0.05, 0, w * 0.6, d * 0.6, 67, 0x3a342c);
}

/** The koban's planter: a grey fibre box with a lip, dark soil, low clipped shrubs, a few pale flowers. */
function planter(b: PartBuilder): void {
  const { w, d, h } = PLANTER;
  b.bevelBox('paint', 0x8c8c86, [w, h - 0.02, d], { axis: 'y', r: 0.01 }, { at: [0, (h - 0.02) / 2, 0] });
  b.box('paint', 0x9a9a94, [w + 0.02, 0.02, d + 0.02], { at: [0, h - 0.01, 0] });
  b.box('paint', 0x2a1f16, [w - 0.03, 0.006, d - 0.03], { at: [0, h - 0.004, 0] });
  // P7-277b: four clumps of strap leaved lilyturf (the clipped shrub mounds read as melons at night): narrow arching blades
  // in two greens, pale tips, and a few spikes of small lilac flowers standing out of them.
  // Squeezed front to back (the box stands against the koban's wall: no blade reaches back into it).
  b.group({ at: [0, 0, 0.012], scale: [1, 1, 0.55] }, () => {
    for (let m = 0; m < 4; m++) strapClump(b, -0.22 + m * 0.147 + (hash(m, 1) - 0.5) * 0.02, h - 0.006, (hash(m, 3) - 0.5) * 0.04, 31 + m * 7);
  });
  for (let i = 0; i < 6; i++) {
    const x = -0.24 + i * 0.095 + (hash(i, 2) - 0.5) * 0.03;
    const z = (hash(i, 8) - 0.5) * 0.08;
    const top = h + 0.16 + hash(i, 4) * 0.06;
    b.cyl('paint', 0x4a6a34, 0.0025, 0.003, top - h, { at: [x, (h + top) / 2, z] }, 4);
    for (let k = 0; k < 4; k++) b.sphere('paint', k % 2 ? 0xb49ad8 : 0xc8b0e6, 0.008, { at: [x + (k % 2 ? 0.005 : -0.005), top - 0.012 - k * 0.018, z] }, 5);
  }
  // Rain splash grime at its foot.
  wallFilm(b, 0, 0.05, d / 2 + 0.0005, w * 0.95, 0.09, 0x3a3630);
}

/**
 * P7-277b: a clump of strap leaves (lilyturf) rooted at (cx, y, cz): 14 narrow blades, each a thin flattened ellipsoid on a
 * short stalk, arching out all round; bright greens with a pale tip strip so the clump reads as leaves at night.
 */
function strapClump(b: PartBuilder, cx: number, y: number, cz: number, seed: number): void {
  const greens = [0x5e9a40, 0x6eac4a, 0x4f8a36, 0x7cb854];
  for (let i = 0; i < 14; i++) {
    const a = i * 2.39996 + hash(seed, i) * 0.5;
    const tilt = 0.18 + 0.55 * hash(i, seed + 1);
    const len = 0.13 + 0.07 * hash(seed + i, 3);
    const c = greens[(i + seed) % greens.length] ?? 0x5e9a40;
    b.group({ at: [cx + Math.cos(a) * 0.012, y, cz + Math.sin(a) * 0.012], rot: [0, a, 0] }, () => {
      b.group({ rot: [tilt, 0, 0] }, () => {
        b.sphere('paint', c, 1, { at: [0, len / 2, 0], scale: [0.011, len / 2, 0.0025] }, 6);
        b.group({ at: [0, len * 0.8, 0], rot: [0.35, 0, 0] }, () => b.sphere('paint', 0x9cc874, 1, { at: [0, len * 0.12, 0], scale: [0.008, len * 0.14, 0.0022] }, 5));
      });
    });
  }
}

/** A traffic cone: a black rubber base, an orange body with two white reflective bands, a grimy foot. */
function cone(b: PartBuilder): void {
  const { base, h } = CONE;
  b.bevelBox('rubber', 0x1c1c1e, [base, 0.03, base], { axis: 'x', r: 0.01 }, { at: [0, 0.015, 0] });
  const rAt = (y: number): number => 0.11 - 0.085 * ((y - 0.03) / (h - 0.05));
  const bands: Array<[number, number, number]> = [
    [0.03, 0.34, 0xe0501e],
    [0.34, 0.43, 0xe6e6de],
    [0.43, 0.5, 0xe0501e],
    [0.5, 0.56, 0xe6e6de],
    [0.56, h - 0.02, 0xe0501e],
  ];
  for (const [y0, y1, c] of bands) b.cyl('paint', c, rAt(y1), rAt(y0), y1 - y0, { at: [0, (y0 + y1) / 2, 0] }, 16, true);
  b.cyl('paint', 0xc8461a, rAt(h - 0.02) * 0.8, rAt(h - 0.02), 0.02, { at: [0, h - 0.01, 0] }, 16);
  dustPatch(b, 0, 0, base * 0.5, base * 0.5, 71, 0x2a2622, 0.031);
}

/** P7-277b: two moulded crates stacked at a shop foot: empties under, a few full bottles in the top one, turned a little. */
function crateStack(b: PartBuilder): void {
  const { w, d, h } = CRATE_STACK;
  beerCrate(b, { w, d, h, color: 0xd8a41e, bottles: [0, 2, 3, 6, 9, 11, 14, 16, 18], plainBottles: true, dividers: 0.5 });
  b.group({ at: [0.012, h, -0.008], rot: [0, 0.07, 0] }, () => beerCrate(b, { w, d, h, color: 0xb8302a, bottles: [0, 1, 2, 4, 6, 7, 9, 13, 18] }));
}

/**
 * P7-277b: a bamboo broom leaning on a pier with a long handled dustpan beside it (the pier's face at local z 0, out +z): the
 * broom's twig fan on the floor 0.19 m out, its handle up against the face; the dustpan's pan on the floor, its handle
 * standing up the face. Matte paint, cloth and plastic only (surfaces the halves already draw and cast).
 */
function pierBroom(b: PartBuilder): void {
  const tilt = Math.atan2(0.17, 1.06);
  b.group({ at: [-0.09, 0, 0.19], rot: [-tilt, 0, 0.05] }, () => {
    // The twig fan: a flat tapered bundle, loose twigs fanned out at its foot, two red cords round its neck.
    b.cyl('cloth', 0x9a8456, 0.026, 0.13, 0.34, { at: [0, 0.17, 0], scale: [1, 1, 0.3] }, 12);
    for (let i = 0; i < 9; i++) {
      const a = (i / 8 - 0.5) * 0.62;
      b.group({ at: [0, 0.3, 0], rot: [0, 0, a] }, () => b.cyl('cloth', i % 2 ? 0x8a7244 : 0xa89062, 0.003, 0.004, 0.31, { at: [0, -0.155, (hash(i, 5) - 0.5) * 0.03] }, 4));
    }
    for (const y of [0.27, 0.31]) b.torus('cloth', 0xa82a24, 0.03, 0.004, { at: [0, y, 0], rot: [HALF_PI, 0, 0], scale: [1, 0.4, 1] }, 4, 12);
    // The bamboo handle with its nodes.
    b.cyl('paint', 0xc4aa6c, 0.012, 0.012, 0.8, { at: [0, 0.7, 0] }, 8);
    for (const y of [0.42, 0.68, 0.94]) b.cyl('paint', 0x9a8250, 0.0135, 0.0135, 0.008, { at: [0, y, 0] }, 8);
    b.cyl('paint', 0x6a5634, 0.013, 0.013, 0.01, { at: [0, 1.1, 0] }, 8);
  });
  // The dustpan: a blue plastic pan (floor, back and sides, a lid over half of it) and its handle up the face.
  b.group({ at: [0.15, 0, 0.11], rot: [0, -0.06, 0] }, () => {
    const pw = 0.24;
    const pd = 0.17;
    b.box('plastic', 0x2c5a9e, [pw, 0.006, pd], { at: [0, 0.003, 0] });
    b.box('plastic', 0x264f8c, [pw, 0.1, 0.008], { at: [0, 0.05, -pd / 2] });
    for (const s of [-1, 1]) b.box('plastic', 0x2c5a9e, [0.008, 0.07, pd - 0.02], { at: [s * (pw / 2 - 0.004), 0.035, -0.01], rot: [-0.25, 0, 0] });
    b.box('plastic', 0x30629f, [pw, 0.008, pd * 0.5], { at: [0, 0.095, -pd / 2 + pd * 0.25], rot: [0.32, 0, 0] });
    b.group({ at: [0, 0.1, -pd / 2 + 0.004] }, () => {
      b.cyl('paint', 0x2a2c30, 0.011, 0.011, 0.74, { at: [0, 0.37, 0] }, 8);
      b.cyl('plastic', 0x264f8c, 0.014, 0.014, 0.1, { at: [0, 0.69, 0] }, 8);
    });
  });
  dustPatch(b, 0.02, 0.1, 0.24, 0.11, 73, 0x2a2622);
}

/**
 * P7-277b: a hose reel on a pier (its back plate on the face at local z 0): a drum of green hose between two cream discs,
 * the crank on the front disc, the hose's end hanging down in a loop with its nozzle, a tap under the reel feeding it.
 */
function hoseReel(b: PartBuilder): void {
  const { r, y } = HOSE_REEL;
  b.box('paint', 0x3a3e40, [0.07, 0.36, 0.012], { at: [0, y, 0.006] });
  b.cyl('paint', 0x4a4e52, 0.012, 0.012, 0.035, { at: [0, y, 0.03], rot: [HALF_PI, 0, 0] }, 8);
  // The back disc solid, the front one an open rim on three spokes (the wound hose shows through it).
  b.cyl('plastic', 0xd8cfb4, r, r, 0.008, { at: [0, y, 0.045], rot: [HALF_PI, 0, 0] }, 20);
  b.torus('plastic', 0xd8cfb4, r - 0.008, 0.008, { at: [0, y, 0.138] }, 5, 24);
  for (let k = 0; k < 3; k++) b.box('plastic', 0xd0c6aa, [0.014, r - 0.02, 0.008], { at: [Math.sin((k * 2 * Math.PI) / 3) * (r / 2), y + Math.cos((k * 2 * Math.PI) / 3) * (r / 2), 0.14], rot: [0, 0, -(k * 2 * Math.PI) / 3] });
  // The wound hose: a drum and three bulging rings of turns.
  b.cyl('plastic', 0x2f7a34, 0.122, 0.122, 0.082, { at: [0, y, 0.09], rot: [HALF_PI, 0, 0] }, 18);
  for (const z of [0.06, 0.09, 0.12]) b.torus('plastic', 0x358a3a, 0.12, 0.013, { at: [0, y, z] }, 6, 22);
  // The crank: a hub, an arm, a knob.
  b.cyl('plastic', 0xd8cfb4, 0.03, 0.03, 0.02, { at: [0, y, 0.148], rot: [HALF_PI, 0, 0] }, 12);
  b.box('paint', 0x2a2c30, [0.012, 0.11, 0.01], { at: [0, y - 0.05, 0.155] });
  b.cyl('plastic', 0x1c1c1e, 0.011, 0.011, 0.04, { at: [0, y - 0.1, 0.175], rot: [HALF_PI, 0, 0] }, 8);
  // The hose's end off the drum's bottom, down in a loop, its nozzle hooked back on the reel's foot.
  b.tube('plastic', 0x2f7a34, [[0.09, y - 0.09, 0.1], [0.12, y - 0.25, 0.11], [0.06, y - 0.38, 0.1], [-0.04, y - 0.35, 0.1], [-0.08, y - 0.22, 0.12]], 0.011, undefined, 6, 20);
  b.cyl('paint', 0xd8a020, 0.014, 0.018, 0.07, { at: [-0.085, y - 0.18, 0.12], rot: [0.2, 0, 0] }, 8);
  // The tap under the reel and its short feed hose into the hub.
  b.box('metal', 0xb8bcc0, [0.03, 0.05, 0.03], { at: [0.11, y - 0.28, 0.015] });
  b.cyl('metal', 0xc0c4c8, 0.01, 0.01, 0.05, { at: [0.11, y - 0.3, 0.045], rot: [HALF_PI, 0, 0] }, 8);
  b.cyl('paint', 0xb02a24, 0.016, 0.016, 0.01, { at: [0.11, y - 0.25, 0.035] }, 8);
  b.tube('plastic', 0x2f7a34, [[0.11, y - 0.31, 0.07], [0.14, y - 0.2, 0.05], [0.05, y - 0.02, 0.03]], 0.008, undefined, 6, 12);
  wallFilm(b, 0.05, y - 0.32, 0.0005, 0.16, 0.22, 0x2a2622);
}

/**
 * P7-277b: litter in front of the vending row (between the machines' slots): a drink bottle lying on its side, a crumpled
 * white shopping bag, a torn straw wrapper and two receipts. Render only (flat: a rat walks over them).
 */
function vendLitter(b: PartBuilder): void {
  // The bottle (origin at the middle, lying along x, 0.4 m east): a pale body, a cool label, a green cap.
  b.group({ at: [0.42, 0.034, 0.06], rot: [0, 0.18, HALF_PI] }, () => {
    b.lathe('plastic', 0xdce8ee, [[0, -0.1], [0.032, -0.1], [0.034, -0.085], [0.034, 0.03], [0.03, 0.06], [0.014, 0.085], [0.012, 0.1], [0, 0.1]], undefined, 14);
    labelWrap(b, LABEL_ATLAS.cans[5] ?? LABEL_ATLAS.carton, 0.0348, -0.06, 0.0, undefined, 14, 2);
    b.cyl('plastic', 0x2a8a4a, 0.0135, 0.0135, 0.018, { at: [0, 0.109, 0] }, 10);
  });
  // The shopping bag (0.4 m west): a crumpled white heap (lumpy flattened spheres) with a handle loop standing up.
  b.group({ at: [-0.4, 0, 0.0], rot: [0, 0.5, 0] }, () => {
    const g = new THREE.IcosahedronGeometry(0.09, 2);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const j = 1 + 0.38 * (hash(pos.getX(i) * 53 + 3, pos.getY(i) * 71 + pos.getZ(i) * 29) - 0.5);
      pos.setXYZ(i, pos.getX(i) * j * 1.25, Math.max(0, pos.getY(i) * j) * 0.7, pos.getZ(i) * j * 0.85);
    }
    g.computeVertexNormals();
    b.add('plastic', 0xe6e6e0, g, { at: [0, 0.002, 0] });
    b.torus('plastic', 0xdedcd4, 0.035, 0.005, { at: [0.05, 0.07, 0.02], rot: [0.3, 0.4, 0] }, 4, 12);
  });
  // The straw wrapper and receipts flat on the tile.
  b.box('paper', 0xe8e4da, [0.12, 0.002, 0.008], { at: [0.05, 0.001, -0.12], rot: [0, 0.6, 0] });
  b.box('paper', 0xf0eee6, [0.06, 0.0015, 0.09], { at: [-0.15, 0.001, -0.18], rot: [0, -0.4, 0] });
  b.box('paper', 0xe0dcd0, [0.05, 0.0015, 0.07], { at: [0.2, 0.001, -0.22], rot: [0, 0.9, 0] });
}

/**
 * P7-277b: what the bike owners dropped between the parked bicycles' rear wheels: a shopping bag standing up with a leek
 * out of it (in the middle gap), a U lock lying in the west gap, a work glove in the east gap. Positions in metres from the
 * middle gap's centre.
 */
function bikeThings(b: PartBuilder): void {
  // The bag: a slumped off white plastic sack (a lumpy, creased heap taller than wide), its two handles tied in a knot on
  // top, a leek out of it (white shaft, three flat green blades) and a carton's corner showing.
  b.add('plastic', 0xcfcfc6, lumpy(0.1, 41, [1.05, 1.25, 0.78], 0.42), { at: [0, 0.0, 0] });
  for (const s of [-1, 1]) b.sphere('plastic', 0xc8c8be, 1, { at: [s * 0.03, 0.24, 0], rot: [0, 0, s * 0.5], scale: [0.03, 0.045, 0.008] }, 8);
  b.sphere('plastic', 0xc0c0b6, 0.016, { at: [0, 0.255, 0] }, 8);
  b.cyl('paint', 0xe4e8d6, 0.014, 0.016, 0.18, { at: [-0.045, 0.24, 0.02], rot: [0.12, 0, 0.25] }, 8);
  for (const [a, c] of [[-0.35, 0x3c7a2c], [0.05, 0x4a8a34], [0.45, 0x5a9a40]] as const)
    b.group({ at: [-0.083, 0.33, 0.032], rot: [0.12, a, 0.25 + a * 0.4] }, () => b.sphere('paint', c, 1, { at: [0, 0.09, 0], scale: [0.018, 0.1, 0.004] }, 6));
  labelBox(b, [0.1, 0.07, 0.06], { front: LABEL_ATLAS.carton, back: LABEL_ATLAS.carton, side: LABEL_ATLAS.carton, top: LABEL_ATLAS.carton, bottom: LABEL_ATLAS.carton }, { at: [0.045, 0.2, -0.01], rot: [0.1, 0.3, -0.25] }, 0xd8e0e6);
  // A cable lock coiled on the tile 0.8 m west: two loops of blue coated cable and its black lock body.
  b.group({ at: [-0.8, 0, -0.12] }, () => {
    for (let k = 0; k < 2; k++) b.torus('plastic', k ? 0x2f68c8 : 0x2a5eb8, 0.07 - k * 0.006, 0.009, { at: [k * 0.012, 0.009 + k * 0.016, k * 0.006], rot: [HALF_PI - 0.08 * k, 0, 0] }, 6, 22);
    b.box('rubber', 0x1a1b1e, [0.07, 0.03, 0.035], { at: [0.08, 0.017, 0.02], rot: [0, 0.5, 0] });
    b.cyl('metal', 0xc0c4c8, 0.006, 0.006, 0.012, { at: [0.08, 0.034, 0.02] }, 8);
  });
  // A white cotton work glove with a red rubber palm, dropped flat on the tile 0.8 m east: palm, four fingers, thumb, cuff.
  b.group({ at: [0.8, 0.004, -0.2], rot: [0, 2.3, 0] }, () => {
    b.box('cloth', 0xe2ded2, [0.08, 0.009, 0.09], { at: [0, 0, 0] });
    b.box('paint', 0xb83226, [0.074, 0.002, 0.07], { at: [0, 0.0055, 0.008] });
    for (let i = 0; i < 4; i++) {
      const at: V3 = [-0.03 + i * 0.02, 0, 0.075 + (i % 3) * 0.006];
      b.box('cloth', 0xd8d4c8, [0.017, 0.008, 0.07], { at, rot: [0, (i - 1.5) * 0.08, 0] });
      b.box('paint', 0xb83226, [0.016, 0.002, 0.02], { at: [at[0], 0.005, at[2] + 0.026], rot: [0, (i - 1.5) * 0.08, 0] });
    }
    b.box('cloth', 0xd8d4c8, [0.017, 0.008, 0.05], { at: [0.052, 0, 0.02], rot: [0, -0.7, 0] });
    b.box('cloth', 0xd0ccc0, [0.084, 0.01, 0.025], { at: [0, 0, -0.055] });
  });
}

/** A lumpy, creased heap (a sack): a jittered icosahedron of radius `r` scaled by `s`, its floor flat at y 0. */
function lumpy(r: number, seed: number, s: V3, j = 0.36): THREE.BufferGeometry {
  const ico = new THREE.IcosahedronGeometry(r, 3);
  ico.deleteAttribute('normal');
  ico.deleteAttribute('uv');
  // Welded, so the creases shade smooth (the flat faceted heap read as a paper model).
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

/**
 * P7-277b: the belongings of whoever sleeps on the flattened boxes by the closed pharmacy: a big blue plastic bag stuffed
 * full, its white handles tied over it, an instant noodle cup by its foot (against the shutter, north row).
 */
function belongings(b: PartBuilder): void {
  b.add('plastic', 0x2a58a4, lumpy(0.13, 57, [1.15, 1.45, 0.82], 0.3), { at: [0, 0, 0] });
  // Its handles pulled together over the top and knotted (thin loops, the knot a small lump).
  for (const s of [-1, 1]) b.torus('plastic', 0x24508f, 0.045, 0.007, { at: [s * 0.022, 0.355, -0.005], rot: [0, 0, s * 0.35] }, 5, 14);
  b.add('plastic', 0x2a58a4, lumpy(0.022, 61, [1.2, 0.9, 1], 0.4), { at: [0, 0.37, -0.005] });
  b.lathe('paper', 0xe8e2d4, [[0, 0], [0.034, 0], [0.045, 0.09], [0, 0.09]], { at: [0.17, 0, 0.1] }, 14);
  b.cyl('paint', 0xb8302a, 0.0445, 0.0418, 0.022, { at: [0.17, 0.07, 0.1] }, 14, true);
}

/**
 * P7-277b: the maintenance worker's spare tubes on the roof walkway, along the north kick plate: a long printed carton of
 * fluorescent tubes, a pair of grey gloves dropped on it, a roll of grey tape by its end (origin on the deck, carton
 * along x).
 */
function walkTubes(b: PartBuilder): void {
  const C = LABEL_ATLAS.carton;
  labelBox(b, [1.22, 0.075, 0.075], { front: C, back: C, side: C, top: C, bottom: C }, { at: [0, 0.0375, 0] }, 0xe6ecf0);
  b.box('paint', 0xb8a07a, [1.218, 0.073, 0.073], { at: [0, 0.0375, 0] });
  for (const [x, a] of [[0.18, 0.4], [0.3, -0.3]] as const)
    b.group({ at: [x, 0.079, 0.015], rot: [0, a, 0] }, () => {
      b.box('cloth', 0x9a9890, [0.08, 0.008, 0.07], { at: [0, 0, 0] });
      for (let i = 0; i < 4; i++) b.box('cloth', 0x8e8c84, [0.016, 0.007, 0.06], { at: [-0.028 + i * 0.019, 0, 0.06], rot: [0, (i - 1.5) * 0.08, 0] });
    });
  b.torus('plastic', 0x8a9094, 0.032, 0.016, { at: [0.72, 0.022, 0.02], rot: [HALF_PI, 0, 0], scale: [1, 1, 1.3] }, 8, 16);
}

/**
 * P7-277b: by the south kick plate further on: a paint tin with its brush across the lid, drips down its side, and a coil
 * of orange extension cord lying flat beside it (the tin at the origin, the coil 0.38 m west, by the north kick: z -0.4).
 */
function walkTin(b: PartBuilder): void {
  const r = 0.07;
  b.cyl('metal', 0xb8bcc0, r, r, 0.1, { at: [0, 0.05, 0] }, 16);
  labelWrap(b, LABEL_ATLAS.tin, r + 0.0008, 0.02, 0.085, undefined, 16, 1);
  b.cyl('paint', 0x2e6a8e, r - 0.004, r - 0.004, 0.004, { at: [0, 0.101, 0] }, 16);
  b.torus('metal', 0xc8ccd0, r - 0.002, 0.003, { at: [0, 0.102, 0], rot: [HALF_PI, 0, 0] }, 4, 18);
  for (const a of [0.4, 1.9]) b.box('paint', 0x2e6a8e, [0.012, 0.04, 0.003], { at: [Math.cos(a) * (r + 0.001), 0.08, Math.sin(a) * (r + 0.001)], rot: [0, -a + HALF_PI, 0] });
  b.group({ at: [0.01, 0.112, 0], rot: [0, 0.5, 0] }, () => {
    b.box('paint', 0xa86a32, [0.17, 0.014, 0.022], { at: [0.03, 0, 0] });
    b.box('metal', 0xc0c4c8, [0.03, 0.016, 0.05], { at: [-0.06, 0, 0] });
    b.box('cloth', 0x2e6a8e, [0.02, 0.012, 0.048], { at: [-0.085, 0, 0] });
  });
  // The cord coil: three flat loops and its plug end.
  b.group({ at: [-0.38, 0, -0.4] }, () => {
    for (let k = 0; k < 3; k++) b.torus('plastic', k % 2 ? 0xe8742a : 0xe06a22, 0.075 + k * 0.006, 0.009, { at: [k * 0.008, 0.009 + k * 0.012, k * 0.004], rot: [HALF_PI, 0, 0] }, 6, 22);
    b.box('plastic', 0x1c1c1e, [0.05, 0.022, 0.034], { at: [0.11, 0.011, 0.04], rot: [0, 0.6, 0] });
  });
}

/**
 * The east half's copy of a prefab without its `dust` films: the east batch has no dust mesh, and one would be drawn in
 * the west half's views down the arcade (+1 draw there). The east films go in the half's far detail (`halfDressingDef`).
 */
const withoutDust = (d: PrefabDef): PrefabDef =>
  def({
    ...d,
    id: `${d.id}_e`,
    build: (b) => {
      const from = b.parts.length;
      d.build(b);
      for (let i = b.parts.length - 1; i >= from; i--) if (b.parts[i]?.mat === 'dust') b.parts.splice(i, 1)[0]?.geo.dispose();
    },
  });

const DRESS_BASE: readonly PrefabDef[] = [
  def({ id: 'sg_pier_meter', label: 'electric meter on a pier with its conduit up', family: 'utility', size: [0.2, 1.64, 0.109], usedBy: ['shotengai'], surface: 'metal', shadow: false, build: pierMeter }),
  def({ id: 'sg_pot_plant', label: 'potted aspidistra by a shop front', family: 'container', size: [0.394, 0.581, 0.404], usedBy: ['shotengai'], surface: 'tile', shadow: true, build: potPlant, colliders: () => [{ shape: 'cylinder', pos: [0, POT_PLANT.h / 2, 0], halfHeight: POT_PLANT.h / 2, radius: POT_PLANT.r }] }),
  def({ id: 'sg_goods_crate', label: 'blue crate of boxed goods', family: 'container', size: [0.476, 0.314, 0.336], usedBy: ['shotengai'], surface: 'cardboard', shadow: true, build: goodsCrate, colliders: () => [box([GOODS_CRATE.w / 2, 0.155, GOODS_CRATE.d / 2], [0, 0.155, 0])] }),
  def({
    id: 'sg_card_stack',
    label: 'tied stack of flattened cardboard, a folded box leaning beside it',
    family: 'container',
    size: [1.141, 0.723, 0.528],
    usedBy: ['shotengai'],
    surface: 'cardboard',
    shadow: true,
    build: cardStack,
    colliders: () => [box([CARD_STACK.w / 2, 0.037, CARD_STACK.d / 2], [0, 0.037, 0]), box([0.24, 0.37, 0.008], [CARD_STACK.w / 2 + 0.26, 0.365, -CARD_STACK.d / 2 + 0.077], [-0.17, 0.05, 0])],
  }),
  def({ id: 'sg_planter', label: 'planter box of lilyturf', family: 'container', size: [0.64, 0.481, 0.24], usedBy: ['shotengai'], surface: 'concrete', shadow: true, build: planter, colliders: () => [box([PLANTER.w / 2, PLANTER.h / 2, PLANTER.d / 2], [0, PLANTER.h / 2, 0])] }),
  def({ id: 'sg_cone', label: 'traffic cone', family: 'container', size: [0.3, 0.72, 0.3], usedBy: ['shotengai'], surface: 'concrete', shadow: true, build: cone, colliders: () => [{ shape: 'cylinder', pos: [0, CONE.h / 2, 0], halfHeight: CONE.h / 2, radius: 0.12 }] }),
  // P7-277b.
  def({ id: 'sg_crate_stack', label: 'two crates of bottles stacked', family: 'container', size: [0.498, 0.52, 0.367], usedBy: ['shotengai'], surface: 'wood', shadow: true, build: crateStack, colliders: () => [box([CRATE_STACK.w / 2, CRATE_STACK.h, CRATE_STACK.d / 2], [0, CRATE_STACK.h, 0])] }),
  def({
    id: 'sg_pier_broom',
    label: 'bamboo broom and dustpan leaning on a pier',
    family: 'utility',
    size: [0.5, 1.1, 0.239],
    usedBy: ['shotengai'],
    surface: 'cloth',
    shadow: true,
    build: pierBroom,
    // One block from the pier face over the fan and the pan (two boxes left a rat sized pocket against the face).
    colliders: () => [box([0.25, 0.15, PIER_BROOM.d / 2], [0.025, 0.15, PIER_BROOM.d / 2])],
  }),
  def({ id: 'sg_hose_reel', label: 'hose reel on a pier', family: 'utility', size: [0.34, 0.8, 0.195], usedBy: ['shotengai'], surface: 'metal', shadow: false, build: hoseReel, colliders: () => [box([HOSE_REEL.r, HOSE_REEL.r, HOSE_REEL.d / 2], [0, HOSE_REEL.y, HOSE_REEL.d / 2])] }),
  def({ id: 'sg_vend_litter', label: 'bottle, bag and receipts in front of the vending row', family: 'utility', size: [1.032, 0.108, 0.362], usedBy: ['shotengai'], surface: 'paper', shadow: false, build: vendLitter }),
  def({ id: 'sg_bike_things', label: 'shopping bag, U lock and glove between parked bicycles', family: 'utility', size: [1.788, 0.518, 0.391], usedBy: ['shotengai'], surface: 'paper', shadow: true, build: bikeThings, colliders: () => [box([0.1, 0.12, 0.08], [0, 0.12, 0])] }),
  def({ id: 'sg_belongings', label: 'a stuffed blue bag and a noodle cup by the pharmacy', family: 'container', size: [0.377, 0.418, 0.262], usedBy: ['shotengai'], surface: 'cloth', shadow: true, build: belongings, colliders: () => [box([0.14, 0.18, 0.1], [0, 0.18, 0])] }),
  def({ id: 'sg_walk_tubes', label: 'carton of spare tubes and gloves on the walkway', family: 'utility', size: [1.378, 0.083, 0.145], usedBy: ['shotengai'], surface: 'cardboard', shadow: true, build: walkTubes, colliders: () => [box([0.61, 0.0375, 0.0375], [0, 0.0375, 0])] }),
  def({ id: 'sg_walk_tin', label: 'paint tin, brush and a coiled extension cord on the walkway', family: 'utility', size: [0.58, 0.12, 0.558], usedBy: ['shotengai'], surface: 'metal', shadow: true, build: walkTin, colliders: () => [{ shape: 'cylinder', pos: [0, 0.05, 0], halfHeight: 0.05, radius: 0.07 }] }),
];

/** The dressing prefabs, and each one's east half copy (`<id>_e`, no dust films). */
export const SG_DRESS_PREFABS: readonly PrefabDef[] = [...DRESS_BASE, ...DRESS_BASE.map(withoutDust)];

/** The prefab id to place at `x`: the east half takes the copy without dust. */
export const dressId = (id: string, x: number): string => (id.startsWith('sg_') && halfOf(x) === 'east' ? `${id}_e` : id);

// ---- The halves' wall films and conduits (one prefab per half, render only) -----------------------------------------

/** A closed shutter's face from x0 to x1 on a row (from the region's `shutterBay`): only parts down to the floor. */
export interface ShutterSpan {
  row: -1 | 1;
  x0: number;
  x1: number;
  y0: number;
}

/**
 * The half's wall films (grime along the closed shutters' bottoms and the piers' feet) and the conduits down the piers to
 * low outlet boxes, built in world coordinates less `HALVES[half].x0` (the half's prefab is placed at its x0, so the batch
 * merges it in the half's cell). Built per region build: by day the half raised shutters are left out.
 */
export function halfDressingDef(half: HalfId, spans: readonly ShutterSpan[]): PrefabDef {
  const x0 = HALVES[half].x0;
  const mine = spans.filter((s) => s.y0 <= 0.001 && halfOf((s.x0 + s.x1) / 2) === half);
  const build = (b: PartBuilder): void => {
    b.group({ at: [-x0, 0, 0] }, () => {
      // A wall film group on a row's face at |z| = face, facing the arcade.
      const onRow = (row: -1 | 1, face: number, fn: () => void): void => {
        b.group({ at: [0, 0, row * (face - 0.001)], rot: [0, row < 0 ? 0 : Math.PI, 0] }, fn);
      };
      // x on the row's face: a south row group is turned (yaw PI), so its local x runs the other way.
      const fx = (row: -1 | 1, x: number): number => (row < 0 ? x : -x);
      for (const s of mine) {
        const w = s.x1 - s.x0;
        onRow(s.row, SHUTTER_FACE, () => {
          // A low band the whole width, and two or three darker splash blooms along it.
          wallFilm(b, fx(s.row, (s.x0 + s.x1) / 2), 0.13, 0, w - 0.08, 0.24, 0x26221e);
          const n = w > 2.5 ? 3 : 2;
          for (let k = 0; k < n; k++) {
            const u = (k + 0.25 + 0.5 * hash(s.x0 + k, s.row)) / n;
            const ww = 0.35 + 0.35 * hash(s.x0, k + 3);
            const hh = 0.18 + 0.2 * hash(k, s.x0 + 1);
            wallFilm(b, fx(s.row, s.x0 + 0.1 + u * (w - 0.2)), hh / 2 + 0.02, 0.0004, ww, hh, 0x1e1b18);
          }
        });
      }
      for (const p of PIERS) {
        if (halfOf(p.x) !== half || pierClean(p)) continue;
        onRow(p.row, PIER_FACE, () => wallFilm(b, fx(p.row, p.x), 0.16, 0, 0.28, 0.3, 0x24201c));
      }
      // Conduits down the piers from the cable bundles to a low outlet box about 0.5 m up (a plug in it, at a rat's eye on its hind legs).
      for (const o of SG_DRESS.outlets) {
        if (halfOf(o.x) !== half) continue;
        onRow(o.row, PIER_FACE, () => {
          const x = fx(o.row, o.x) + 0.07;
          const top = 3.0;
          const y0 = 0.5;
          b.cyl('paint', 0x7e8488, 0.011, 0.011, top - y0, { at: [x, (top + y0) / 2, 0.016] }, 10);
          for (let k = 1; k <= 4; k++) b.box('metal', 0x9aa0a6, [0.032, 0.011, 0.028], { at: [x, y0 + (k * (top - y0)) / 4.6, 0.014] });
          b.bevelBox('enamel', 0x9ea2a0, [0.09, 0.12, 0.045], { axis: 'z', r: 0.006 }, { at: [x, y0 - 0.06, 0.0235] });
          b.box('paint', 0xd8d4c8, [0.05, 0.06, 0.004], { at: [x, y0 - 0.065, 0.048] });
          for (const dx of [-0.009, 0.009]) b.box('paint', 0x1a1a1a, [0.003, 0.012, 0.002], { at: [x + dx, y0 - 0.06, 0.0505] });
          wallFilm(b, x, y0 - 0.17, 0.0005, 0.08, 0.12, 0x2a2622);
        });
      }
      if (half === 'west') {
        // P7-277b: grime on the tile at the vending machines' feet, between their slots (never over a slot: a hide).
        for (const [i, x] of VENDING.xs.entries()) {
          if (i === 0) continue;
          const gx = (x + (VENDING.xs[i - 1] ?? x)) / 2;
          dustPatch(b, gx, VENDING_FRONT - 0.07, 0.2, 0.07, 90 + i, 0x2a2622);
        }
      }
      if (half === 'east') {
        // The grime under the east floor dressing (the `_e` prefabs leave their dust films out).
        const D = SG_DRESS;
        const under = [...D.goodsCrates, ...D.cardStacks, ...D.plants, ...D.crateStacks, D.cone].filter((p) => halfOf(p.x) === 'east');
        under.forEach((p, i) => dustPatch(b, p.x, p.z, 0.26, 0.2, 80 + i, 0x2a2622));
        // The planter's splash on its front.
        b.group({ at: [D.planter.x, 0, D.planter.z - (PLANTER.d + 0.02) / 2 - 0.001], rot: [0, Math.PI, 0] }, () => wallFilm(b, 0, 0.05, 0, PLANTER.w * 0.95, 0.09, 0x3a3630));
        // The koban's base course: rain splash along its foot.
        const z = KOBAN.z0 - 0.012;
        b.group({ at: [0, 0, z - 0.001], rot: [0, Math.PI, 0] }, () => {
          for (const [xa, xb] of [
            [KOBAN.x0, KOBAN.door.x0 - 0.1],
            [KOBAN.door.x1 + 0.1, KOBAN.x1],
          ] as const)
            wallFilm(b, -(xa + xb) / 2, 0.09, 0, xb - xa - 0.04, 0.14, 0x4a463e);
        });
      }
    });
  };
  return def({ id: `sg_dress_${half}`, label: `wall grime and pier conduits (${half} half)`, family: 'utility', size: [HALVES[half].x1 - x0, 3.0, 2 * SG.front], usedBy: ['shotengai'], surface: 'concrete', shadow: false, build });
}

/** The floor dressing's footprints (x then z), for the clutter scatter to leave alone and the layout test. */
export function dressFootprints(): Array<{ id: string; min: [number, number]; max: [number, number] }> {
  const D = SG_DRESS;
  const rect = (id: string, x: number, z: number, hw: number, hd: number): { id: string; min: [number, number]; max: [number, number] } => ({ id, min: [x - hw, z - hd], max: [x + hw, z + hd] });
  return [
    ...D.goodsCrates.map((c) => rect('goods_crate', c.x, c.z, 0.26, 0.18)),
    // The stack with the leaning box beside it (east of the stack on a north row, west of it on a south row: yaw PI).
    ...D.cardStacks.map((c) => rect('card_stack', c.z < 0 ? c.x + 0.25 : c.x - 0.25, c.z, 0.58, 0.23)),
    ...D.plants.map((p) => rect('pot_plant', p.x, p.z, 0.16, 0.16)),
    rect('umbrella_stand', D.umbrellaStand.x, D.umbrellaStand.z, 0.24, 0.24),
    rect('trash_bin', D.bin.x, D.bin.z, 0.28, 0.27),
    ...D.crateStacks.map((c) => rect('crate_stack', c.x, c.z, CRATE_STACK.w / 2 + 0.02, CRATE_STACK.d / 2 + 0.02)),
    ...D.brooms.map((p) => rect('broom', p.x, p.row * (PIER_FACE - PIER_BROOM.d / 2), PIER_BROOM.w / 2, PIER_BROOM.d / 2)),
    rect('ashtray', D.ashtray.x, D.ashtray.z, ASHTRAY.r + 0.02, ASHTRAY.r + 0.02),
    rect('belongings', D.belongings.x + 0.025, D.belongings.z + 0.014, 0.19, 0.135),
    rect('planter', D.planter.x, D.planter.z, PLANTER.w / 2, PLANTER.d / 2),
    rect('cone', D.cone.x, D.cone.z, CONE.base / 2 + 0.03, CONE.base / 2 + 0.03),
  ];
}

// ---- Placement ---------------------------------------------------------------------------------------------------

export interface ShotengaiDressOut {
  at(id: string, x: number, y: number, z: number, yaw?: number, extra?: Partial<Placement>): void;
  decal(p: DecalPlacement): void;
}

/** A wall decal on a pier's face (no day lift: piers are not shop fronts). */
const pierDecal = (o: ShotengaiDressOut, id: string, x: number, y: number, row: -1 | 1, scale: number, roll = 0): void =>
  o.decal({ id, pos: [x, y, row * (PIER_FACE - 0.002)], yaw: row < 0 ? 0 : Math.PI, scale, orient: 'wall', roll });

/**
 * Places the P7-277 dressing (the half prefabs must be registered first: `halfDressingDef`). `spans` are the shutters'
 * faces: a decal on a shutter raised by day (a span off the floor) moves up off the lit shop front.
 */
export function dressShotengai(o: ShotengaiDressOut, spans: readonly ShutterSpan[]): void {
  const D = SG_DRESS;
  const shutterDecal = (id: string, x: number, y: number, row: -1 | 1, scale: number, roll = 0): void => {
    const s = spans.find((p) => p.row === row && x > p.x0 && x < p.x1);
    const yy = s && s.y0 > 0.2 ? Math.max(y, s.y0 + 0.35) : y;
    o.decal({ id, pos: [x, yy, row * (SHUTTER_FACE - 0.002)], yaw: row < 0 ? 0 : Math.PI, scale, orient: 'wall', roll });
  };
  // Low on the shutters either side of the alley mouth, and on the koban's pale wall under its notice board.
  shutterDecal('decal_torn_flyer', 17.05, 0.52, 1, 0.62, 0.08);
  shutterDecal('decal_sticker_cat', 16.72, 0.27, 1, 1.0, -0.25);
  shutterDecal('decal_torn_flyer', 19.3, 0.98, 1, 0.55, -0.12);
  o.decal({ id: 'decal_torn_flyer', pos: [33.42, 0.36, KOBAN.z0 - 0.004], yaw: Math.PI, scale: 0.5, orient: 'wall', roll: -0.1 });
  o.decal({ id: 'decal_sticker_cat', pos: [32.92, 0.26, KOBAN.z0 - 0.004], yaw: Math.PI, scale: 0.9, orient: 'wall', roll: 0.3 });
  // The east half's films and conduits are not batched: the region draws them as the half's far detail (`dust` is a
  // new surface there, and a batched one would cost a draw in the west half's views down the arcade).
  o.at('sg_dress_west', HALVES.west.x0, 0, 0);
  for (const c of D.goodsCrates) o.at(dressId('sg_goods_crate', c.x), c.x, 0, c.z, c.yaw);
  for (const c of D.cardStacks) o.at(dressId('sg_card_stack', c.x), c.x, 0, c.z, c.yaw);
  for (const p of D.plants) o.at(dressId('sg_pot_plant', p.x), p.x, 0, p.z, p.yaw);
  o.at('sg_umbrella_stand', D.umbrellaStand.x, 0, D.umbrellaStand.z, D.umbrellaStand.yaw);
  o.at('trash_bin', D.bin.x, 0, D.bin.z, D.bin.yaw);
  // P7-277b: rat height pieces where the audit cameras look (vending_row, bicycle_rack, street_west, pachinko_entrance,
  // street_east, roof_walkway).
  for (const c of D.crateStacks) o.at(dressId('sg_crate_stack', c.x), c.x, 0, c.z, c.yaw);
  for (const p of D.brooms) o.at(dressId('sg_pier_broom', p.x), p.x, 0, p.row * (PIER_FACE - 0.001), p.row < 0 ? 0 : Math.PI);
  for (const p of D.hoseReels) o.at(dressId('sg_hose_reel', p.x), p.x, 0, p.row * (PIER_FACE - 0.001), p.row < 0 ? 0 : Math.PI);
  o.at('sg_ashtray', D.ashtray.x, 0, D.ashtray.z, D.ashtray.yaw);
  o.at(dressId('sg_belongings', D.belongings.x), D.belongings.x, 0, D.belongings.z, D.belongings.yaw);
  for (const l of LITTER) o.at(dressId(l.id, l.x), l.x, l.y ?? 0, l.z, l.yaw, l.rot ? { rot: l.rot } : {});
  o.at(dressId('sg_planter', D.planter.x), D.planter.x, 0, D.planter.z, D.planter.yaw);
  o.at(dressId('sg_cone', D.cone.x), D.cone.x, 0, D.cone.z, D.cone.yaw);
  for (const m of D.meters) {
    o.at(dressId('sg_pier_meter', m.x), m.x, m.y, m.row * (PIER_FACE - 0.001), m.row < 0 ? 0 : Math.PI);
    pierDecal(o, 'decal_rust_streak', m.x - 0.02, m.y - 0.2, m.row, 0.5);
  }
  // Layered flyers and stickers on the piers: a few torn sheets pasted over each other, a cat sticker low (rat's eye).
  for (const [i, p] of PIERS.entries()) {
    const k = hash(p.x, p.row);
    const metered = D.meters.some((m) => m.x === p.x && m.row === p.row);
    const outlet = D.outlets.some((m) => m.x === p.x && m.row === p.row);
    if (pierClean(p)) continue;
    const y = metered ? 0.62 : 0.95 + 0.35 * k;
    // On an outlet pier the sheets sit off the conduit's side (south row piers are seen turned: the conduit is at -x there).
    const dx = outlet ? 0.045 * p.row : 0;
    pierDecal(o, 'decal_torn_flyer', p.x + dx + (k - 0.5) * 0.04, y, p.row, outlet ? 0.55 : 0.72, (k - 0.5) * 0.3);
    if (!metered) pierDecal(o, 'decal_torn_flyer', p.x + dx - 0.02 + k * 0.03, y + 0.17, p.row, outlet ? 0.48 : 0.6, (0.5 - k) * 0.4);
    if (i % 3 !== 1 && !outlet) pierDecal(o, 'decal_sticker_cat', p.x + (k - 0.5) * 0.12, 0.3 + 0.12 * k, p.row, 1.0, (k - 0.5) * 0.6);
  }
}
