import * as THREE from 'three';
import { def, type ColliderSpec, type PrefabDef } from '../../prefabs/library/types';
import type { PartBuilder, V3 } from '../../prefabs/parts';
import type { Placement } from '../../prefabs/placement';
import type { DecalPlacement } from '../../prefabs/decals';
import { dustPatch, wallFilm } from '../../prefabs/openings/kit';
import { beerCrate } from '../../prefabs/library/containers';
import { LABEL_ATLAS, labelBox } from '../../prefabs/labelAtlas';
import { HALVES, KOBAN, SG, halfOf, type HalfId } from './layout';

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
  goodsCrates: [
    { x: 2.95, z: -3.62, yaw: 0.04 },
    { x: 3.3, z: 3.62, yaw: Math.PI - 0.06 },
    { x: 11.25, z: -3.62, yaw: -0.07 },
    { x: 31.3, z: -3.62, yaw: -0.05 },
    { x: 29.1, z: 3.62, yaw: Math.PI + 0.05 },
  ],
  cardStacks: [
    { x: 1.75, z: -3.62, yaw: 0.03 },
    { x: 30.15, z: -3.62, yaw: 0.02 },
    { x: 26.75, z: 3.62, yaw: Math.PI - 0.03 },
  ],
  plants: [
    { x: 7.42, z: -3.64, yaw: 0.6 },
    { x: 1.0, z: 3.62, yaw: 2.1 },
    { x: 33.0, z: -3.62, yaw: 1.3 },
    { x: 23.45, z: 3.62, yaw: 0.2 },
  ],
  umbrellaStand: { x: 16.5, z: -3.62, yaw: 0.9 },
  /**
   * The trash bin in the corner east of the alley mouth (the alley runs x 17.5 to 18.9 behind the south row; the pier at
   * x 20), its bag dumped in front of it (beside it would narrow the way into the alley).
   */
  bin: { x: 19.42, z: 3.55, yaw: Math.PI + 0.08 },
  bag: { x: 19.38, z: 3.0, yaw: 0.9 },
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
  // Three clipped azalea mounds, each a cluster of small lumpy leaf clumps (matte cloth: smooth gloss read as melons).
  for (let m = 0; m < 3; m++) shrubMound(b, -0.19 + m * 0.19 + (hash(m, 1) - 0.5) * 0.03, h - 0.01, (hash(m, 3) - 0.5) * 0.03, 0.11 + 0.015 * hash(m, 4), 31 + m * 7);
  for (let i = 0; i < 7; i++) b.sphere('paint', i % 3 ? 0xf0dce6 : 0xf4ecd0, 0.011, { at: [-0.25 + i * 0.083 + hash(i, 2) * 0.03, h + 0.1 + hash(i, 4) * 0.05, (hash(i, 8) - 0.5) * 0.12] }, 5);
  // Rain splash grime at its foot.
  wallFilm(b, 0, 0.05, d / 2 + 0.0005, w * 0.95, 0.09, 0x3a3630);
}

/** A clipped shrub mound: small leaf clumps (jittered icosahedra, facets for leaves) in a dome of radius `R` on `y`. */
function shrubMound(b: PartBuilder, cx: number, y: number, cz: number, R: number, seed: number): void {
  const greens = [0x5a8a40, 0x6a9a4a, 0x4e7c38, 0x78a852, 0x5f9244];
  for (let k = 0; k < 9; k++) {
    const a = hash(seed, k) * Math.PI * 2;
    const rr = R * 0.6 * Math.sqrt(hash(k, seed + 2));
    const r = R * (0.38 + 0.18 * hash(seed + k, 5));
    const g = new THREE.IcosahedronGeometry(r, 1);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const j = 1 + 0.32 * (hash(pos.getX(i) * 97 + seed, pos.getY(i) * 61 + pos.getZ(i) * 13 + k) - 0.5);
      pos.setXYZ(i, pos.getX(i) * j, pos.getY(i) * j, pos.getZ(i) * j);
    }
    g.computeVertexNormals();
    const up = Math.max(0, 1 - rr / R);
    b.add('cloth', greens[(k + seed) % greens.length] ?? 0x355a28, g, { at: [cx + Math.cos(a) * rr, y + r * 0.7 + up * R * 0.45, cz + Math.sin(a) * rr * 0.55], scale: [1, 0.82, 1] });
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
  def({ id: 'sg_planter', label: 'planter box of clipped shrubs', family: 'container', size: [0.669, 0.436, 0.24], usedBy: ['shotengai'], surface: 'concrete', shadow: true, build: planter, colliders: () => [box([PLANTER.w / 2, PLANTER.h / 2, PLANTER.d / 2], [0, PLANTER.h / 2, 0])] }),
  def({ id: 'sg_cone', label: 'traffic cone', family: 'container', size: [0.3, 0.72, 0.3], usedBy: ['shotengai'], surface: 'concrete', shadow: true, build: cone, colliders: () => [{ shape: 'cylinder', pos: [0, CONE.h / 2, 0], halfHeight: CONE.h / 2, radius: 0.12 }] }),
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
      if (half === 'east') {
        // The grime under the east floor dressing (the `_e` prefabs leave their dust films out).
        const D = SG_DRESS;
        const under = [...D.goodsCrates, ...D.cardStacks, ...D.plants, D.cone].filter((p) => halfOf(p.x) === 'east');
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
    rect('trash_bag', D.bag.x, D.bag.z, 0.27, 0.27),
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
  o.at('trash_bag', D.bag.x, 0, D.bag.z, D.bag.yaw);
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
