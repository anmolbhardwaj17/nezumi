import * as THREE from 'three';
import { def, type ColliderSpec, type PrefabDef } from '../../prefabs/library/types';
import type { PartBuilder, V3 } from '../../prefabs/parts';
import { dustPatch, underGapSteps, wallFilm } from '../../prefabs/openings/kit';
import { beerCrate } from '../../prefabs/library/containers';
import { buildLowCan } from '../../prefabs/library/cans';
import { LABEL_ATLAS, labelDisc, labelQuad, type LabelRect } from '../../prefabs/labelAtlas';
import { isHot, productU, VENDING_SHELVES, type LitQuad } from './vendingAtlas';
import { AWNING_PACHINKO, AWNING_RAMEN, AWNING_TOBACCO, AWNING_TOP, BIKES, CABINET, CAN_CRATE, RECYCLE_BIN, SG, TOBACCO, UMBRELLA_STAND, VENDING } from './layout';

/**
 * Shotengai only props (P2-019). Same rules as the shared library: real meters, origin on the floor at the middle of the
 * footprint, front toward +z (a south row prop is placed with yaw PI), parts merged per surface, registered into the
 * arcade's PropKit with `kit.register(SHOTENGAI_PREFABS)`. The vending machines' lit fronts are drawn by the region (one
 * textured mesh for the row); here they are dark recesses.
 */
const HALF_PI = Math.PI / 2;
const box = (half: V3, pos: V3, rot?: V3): ColliderSpec => ({ shape: 'box', pos, half, ...(rot ? { rot } : {}) });

/** Lit display window of a vending machine, in the prefab's frame (the region lays its textured panel here). */
export const VENDING_PANEL = { y: 1.2, w: 0.66, h: 0.98, z: VENDING.d / 2 + 0.004 } as const;

/**
 * P7-235: the drink machine's door in the prefab's frame (front +z at `VENDING.d / 2`). The door is a 7 cm slab on the
 * body with two holes: the product window (the region's lit picture sits `recess` behind the door's front, shelf lips
 * and push buttons in front of it) and the dispenser pocket (6 cm deep, a push flap, a can inside). The control column
 * is right of the window, the lit header strip over it. The region draws the picture, the header and the price display
 * from the shared atlas (`vendingAtlas.ts`) on these rects (`vendingLitQuads`).
 */
export const VENDING_DOOR = {
  t: 0.07,
  recess: 0.022,
  edge: VENDING.w / 2 - 0.006,
  top: 1.785,
  win: { x0: -0.42, x1: 0.3, y0: 0.68, y1: 1.72 },
  col: { x: 0.3775, w: 0.13 },
  pocket: { x0: -0.33, x1: 0.21, y0: 0.24, y1: 0.4, depth: 0.06 },
  header: { y: 1.753, w: 0.88, h: 0.062 },
  price: { y: 1.62, w: 0.088, h: 0.022 },
} as const;

/** The drink machine's lit quads: its product picture (`variant` 0..3: two pictures, plain then mirrored), header and price display. */
export function vendingLitQuads(variant: number): LitQuad[] {
  const P = VENDING_PANEL;
  const D = VENDING_DOOR;
  const fz = VENDING.d / 2;
  return [
    { center: [-0.06, P.y, fz - D.recess], size: [P.w, P.h], slot: { kind: 'drinks', i: variant % 2 }, flip: variant >= 2 },
    { center: [0, D.header.y, fz + 0.001], size: [D.header.w, D.header.h], slot: { kind: 'header', i: variant } },
    { center: [D.col.x, D.price.y, fz + 0.0105], size: [D.price.w, D.price.h], slot: { kind: 'price', i: variant % 2 } },
  ];
}

const mulHex = (hex: number, tint: number, k = 1): number => {
  const a = new THREE.Color(hex);
  const t = new THREE.Color(tint);
  return a.multiply(t).multiplyScalar(k).getHex();
};

/**
 * A drink vending machine with a 9 cm slot under its kickplate into a 13 cm pocket (squeeze gap and hide spot).
 * P7-235: a chamfered body in a darker band than the door (`tint` on the door, the sides and cap at half), a 7 cm door
 * with the window recess, four real shelf lips with 24 push buttons (red hot, blue cold), a control column (bill
 * feeder, coin slot, return lever, card reader, change cup), a 6 cm dispenser pocket with a hinged flap and a can,
 * side seams and vents, stickers and rust. The kickplate, slot, pocket under it and colliders are unchanged.
 */
function vendingMachine(b: PartBuilder, tint = 0xffffff): void {
  for (const it = vendingSteps(b, tint); !it.next().done; );
}

/** P7-272: the vending machine's parts in stages (a background build gives the frame back between them). */
function* vendingSteps(b: PartBuilder, tint: number): Generator<void, void, void> {
  const w = VENDING.w;
  const d = VENDING.d;
  const h = VENDING.h;
  const bb = VENDING.bodyBottom;
  const fz = d / 2;
  const sl = VENDING.slotW / 2;
  const plate = VENDING.plate;
  const D = VENDING_DOOR;
  const P = VENDING_PANEL;
  const doorC = mulHex(0xe8ecef, tint);
  const sideC = mulHex(0xd8dde2, tint, 0.52);
  const seamC = mulHex(0xd8dde2, tint, 0.3);
  // Body: chamfered vertical edges, its front 7 cm behind the door's; the cap stands 4 mm proud (coplanar tops z-fought
  // into stripes from above) with a rounded front edge.
  b.bevelBox('enamel', sideC, [w, h - bb, d - D.t], { r: 0.015 }, { at: [0, bb + (h - bb) / 2, -D.t / 2] });
  b.bevelBox('paint', mulHex(0x3a3e44, tint, 0.8), [w + 0.006, 0.044, d + 0.006], { axis: 'x', r: [0, 0, 0.022, 0.006], seg: 3 }, { at: [0, h - 0.018, 0] });
  // Side panels: an inset seam 4 cm in from each edge, louvred vents at the back (six pressed slats over a dark slot).
  for (const s of [-1, 1]) {
    const x = s * (w / 2 + 0.0008);
    const z0 = -d / 2 + 0.04;
    const z1 = fz - D.t - 0.03;
    const y0 = bb + 0.04;
    const y1 = h - 0.09;
    for (const z of [z0, z1]) b.box('paint', seamC, [0.0016, y1 - y0, 0.005], { at: [x, (y0 + y1) / 2, z] });
    for (const y of [y0, y1]) b.box('paint', seamC, [0.0016, 0.005, z1 - z0], { at: [x, y, (z0 + z1) / 2] });
    b.box('paint', 0x0c0d10, [0.0016, 0.19, 0.16], { at: [s * (w / 2 + 0.001), 0.42, -d / 2 + 0.14] });
    for (let k = 0; k < 6; k++) b.box('enamel', sideC, [0.008, 0.014, 0.15], { at: [s * (w / 2 + 0.003), 0.345 + k * 0.03, -d / 2 + 0.14], rot: [0, 0, s * 0.7] });
  }
  yield;
  // The door: slab pieces round the window and the pocket, a hinge strip down its left edge, the lock low on the right.
  const E = D.edge;
  const W = D.win;
  const K = D.pocket;
  const slab = (x0: number, x1: number, y0: number, y1: number): void => {
    b.box('enamel', doorC, [x1 - x0, y1 - y0, D.t], { at: [(x0 + x1) / 2, (y0 + y1) / 2, fz - D.t / 2] });
  };
  slab(-E, E, W.y1, D.top);
  slab(-E, W.x0, W.y0, W.y1);
  slab(W.x1, E, W.y0, W.y1);
  slab(-E, E, K.y1, W.y0);
  slab(-E, K.x0, K.y0, K.y1);
  slab(K.x1, E, K.y0, K.y1);
  slab(-E, E, bb, K.y0);
  b.box('metal', 0x8a9098, [0.01, D.top - bb - 0.02, 0.022], { at: [-E - 0.002, (D.top + bb) / 2, fz - 0.03] });
  b.cyl('metal', 0xc0c6cc, 0.012, 0.012, 0.01, { at: [0.4, 0.55, fz + 0.005], rot: [HALF_PI, 0, 0] }, 12);
  b.box('paint', 0x0c0d10, [0.003, 0.012, 0.002], { at: [0.4, 0.55, fz + 0.0105] });
  yield;
  // The window: a black bezel lining the recess, the shelf lips with their price strips and the push buttons, a glass
  // sill and a streak of reflection on the glass (additive haze: the glass itself does not hide the rows).
  const back = fz - D.recess;
  b.box('paint', 0x15181d, [W.x1 - W.x0, 0.03, D.recess], { at: [(W.x0 + W.x1) / 2, W.y1 - 0.015, back + D.recess / 2] });
  b.box('paint', 0x15181d, [W.x1 - W.x0, 0.03, D.recess], { at: [(W.x0 + W.x1) / 2, W.y0 + 0.015, back + D.recess / 2] });
  for (const x of [W.x0 + 0.015, W.x1 - 0.015]) b.box('paint', 0x15181d, [0.03, W.y1 - W.y0 - 0.06, D.recess], { at: [x, (W.y0 + W.y1) / 2, back + D.recess / 2] });
  const wy = (v: number): number => P.y - P.h / 2 + v * P.h;
  const wx = (u: number): number => -0.06 - P.w / 2 + u * P.w;
  const S = VENDING_SHELVES;
  for (let row = 0; row < S.n; row++) {
    const zoneTop = wy(S.top - (row + 1) * S.band + S.lip);
    const zoneH = S.lip * P.h;
    b.box('paint', 0x3a4048, [P.w, 0.016, 0.014], { at: [-0.06, zoneTop - 0.008, back + 0.008] });
    b.box('paper', 0xdfe4e6, [P.w, 0.004, 0.002], { at: [-0.06, zoneTop - 0.003, back + 0.0155] });
    for (let i = 0; i < S.per; i++) {
      const hot = isHot(row, i);
      b.box('glow', hot ? 0xff4a36 : 0x3a9cff, [0.03, 0.009, 0.006], { at: [wx(productU(i)), zoneTop - zoneH * 0.8, back + 0.004] });
    }
  }
  b.box('glass', 0x3a4a54, [W.x1 - W.x0 - 0.04, 0.008, 0.02], { at: [(W.x0 + W.x1) / 2, W.y0 + 0.034, back + 0.01] });
  {
    const g = new THREE.PlaneGeometry(P.w, P.h, 24, 1);
    const f = b.parts.length;
    b.add('haze', 0x3a4248, g, { at: [-0.06, P.y, fz - 0.004] });
    b.shade(f, (x, y) => {
      const u = (x + 0.06 + P.w / 2) / P.w;
      const v = (y - (P.y - P.h / 2)) / P.h;
      const streak = Math.exp(-(((u - 0.22 - 0.3 * v) / 0.05) ** 2));
      const thin = Math.exp(-(((u - 0.36 - 0.3 * v) / 0.012) ** 2));
      return 0.06 + 0.7 * streak + 0.45 * thin;
    });
  }
  yield;
  // The control column: the price display's bezel (the digits are the region's), the bill feeder with its green LED, the
  // coin slot, the return lever, a card reader, the change cup (a hollow steel scoop).
  const cx = D.col.x;
  b.box('paint', 0x1b1e24, [D.col.w, P.h, 0.008], { at: [cx, P.y, fz + 0.004] });
  b.box('paint', 0x08090b, [0.1, 0.034, 0.002], { at: [cx, D.price.y, fz + 0.009] });
  b.box('metal', 0xb8bcc4, [0.1, 0.055, 0.016], { at: [cx, 1.45, fz + 0.016] });
  b.box('paint', 0x050608, [0.074, 0.009, 0.004], { at: [cx, 1.45, fz + 0.0245] });
  b.box('glow', 0x3aff6a, [0.008, 0.008, 0.004], { at: [cx + 0.04, 1.484, fz + 0.01] });
  b.box('metal', 0xc0c4cc, [0.045, 0.07, 0.012], { at: [cx, 1.3, fz + 0.014] });
  b.box('paint', 0x050608, [0.007, 0.042, 0.004], { at: [cx, 1.3, fz + 0.0205] });
  b.box('metal', 0xa8aeb6, [0.05, 0.016, 0.022], { at: [cx, 1.19, fz + 0.019], rot: [0, 0, 0.25] });
  b.box('plastic', 0x2a2e34, [0.07, 0.07, 0.01], { at: [cx, 1.06, fz + 0.013] });
  b.box('metal', 0x9aa0a8, [0.032, 0.032, 0.003], { at: [cx, 1.06, fz + 0.019] });
  b.box('paint', 0x050608, [0.08, 0.05, 0.004], { at: [cx, 0.79, fz + 0.01] });
  b.box('metal', 0xb8bec6, [0.09, 0.008, 0.06], { at: [cx, 0.764, fz + 0.038] });
  b.box('metal', 0xb8bec6, [0.09, 0.034, 0.006], { at: [cx, 0.777, fz + 0.065] });
  for (const s of [-1, 1]) b.box('metal', 0xaab0b8, [0.006, 0.04, 0.06], { at: [cx + s * 0.045, 0.78, fz + 0.038] });
  b.box('metal', 0xc8ccd2, [0.1, 0.008, 0.03], { at: [cx, 0.822, fz + 0.022] });
  yield;
  // Dispenser pocket: dark walls, a steel floor, a smoked push flap on a hinge with an arrow, a can lying inside, a bezel.
  const pw = K.x1 - K.x0;
  const pmx = (K.x0 + K.x1) / 2;
  const pmy = (K.y0 + K.y1) / 2;
  const ph = K.y1 - K.y0;
  b.box('paint', 0x050608, [pw, ph, 0.006], { at: [pmx, pmy, fz - K.depth] });
  b.box('metal', 0x4a5058, [pw, 0.006, K.depth], { at: [pmx, K.y0 + 0.003, fz - K.depth / 2] });
  b.box('paint', 0x0a0b0d, [pw, 0.006, K.depth], { at: [pmx, K.y1 - 0.003, fz - K.depth / 2] });
  for (const x of [K.x0 + 0.003, K.x1 - 0.003]) b.box('paint', 0x0a0b0d, [0.006, ph, K.depth], { at: [x, pmy, fz - K.depth / 2] });
  b.cyl('metal', 0xc0c4ca, 0.032, 0.032, 0.12, { at: [pmx - 0.08, K.y0 + 0.038, fz - 0.036], rot: [0.3, 0, HALF_PI] }, 14);
  b.cyl('paint', 0xc83a2a, 0.0325, 0.0325, 0.07, { at: [pmx - 0.08, K.y0 + 0.038, fz - 0.036], rot: [0.3, 0, HALF_PI] }, 14);
  b.cyl('metal', 0xc8ccd2, 0.004, 0.004, pw - 0.02, { at: [pmx, K.y1 - 0.006, fz - 0.008], rot: [0, 0, HALF_PI] }, 6);
  b.group({ at: [pmx, K.y1 - 0.006, fz - 0.008], rot: [0.16, 0, 0] }, () => {
    b.box('glass', 0x2a3238, [pw - 0.02, 0.1, 0.005], { at: [0, -0.052, 0] });
    b.add('paint', 0xd8dcd8, new THREE.CylinderGeometry(0.016, 0.016, 0.001, 3), { at: [0, -0.05, 0.003], rot: [HALF_PI, 0, 0] });
  });
  b.box('paint', 0x1b1e24, [pw + 0.04, 0.02, 0.006], { at: [pmx, K.y1 + 0.01, fz + 0.003] });
  b.box('paint', 0x1b1e24, [pw + 0.04, 0.02, 0.006], { at: [pmx, K.y0 - 0.01, fz + 0.003] });
  for (const x of [K.x0 - 0.01, K.x1 + 0.01]) b.box('paint', 0x1b1e24, [0.02, ph, 0.006], { at: [x, pmy, fz + 0.003] });
  b.box('metal', 0xc8ccd2, [pw + 0.02, 0.012, 0.03], { at: [pmx, K.y0 - 0.016, fz + 0.012] });
  yield;
  // Stickers on the door (a yellow disc, a white card with a blue band, a torn one), a scuffed band where shoes kick it,
  // rust at the kickplate's corners.
  b.cyl('paper', 0xe8c43a, 0.028, 0.028, 0.002, { at: [-0.32, 0.6, fz + 0.001], rot: [HALF_PI, 0, 0] }, 16);
  b.box('paper', 0xeeeee8, [0.08, 0.05, 0.002], { at: [0.08, 0.6, fz + 0.001] });
  b.box('paper', 0x2a62c8, [0.08, 0.012, 0.0022], { at: [0.08, 0.616, fz + 0.0012] });
  b.box('paper', 0xc8c6be, [0.035, 0.022, 0.002], { at: [-0.14, 0.5, fz + 0.001], rot: [0, 0, 0.3] });
  b.box('paper', 0xb8b6ae, [0.02, 0.014, 0.002], { at: [-0.115, 0.485, fz + 0.001], rot: [0, 0, -0.5] });
  wallFilm(b, -0.04, 0.185, fz, w * 0.85, 0.1, 0x4a4640);
  for (const s of [-1, 1]) b.box('paint', 0x5a3420, [0.04, 0.035, 0.002], { at: [s * (w / 2 - 0.03), 0.03, fz + 0.001] });
  // Kickplate: panels left and right of the slot, a lintel over it, side plinths (front), the pocket behind.
  b.box('enamel', 0x15181b, [w / 2 - sl, bb, plate], { at: [-(w / 2 + sl) / 2, bb / 2, fz - plate / 2] });
  b.box('enamel', 0x15181b, [w / 2 - sl, bb, plate], { at: [(w / 2 + sl) / 2, bb / 2, fz - plate / 2] });
  b.box('enamel', 0x15181b, [VENDING.slotW, bb - VENDING.slotH, plate], { at: [0, VENDING.slotH + (bb - VENDING.slotH) / 2, fz - plate / 2] });
  for (const s of [-1, 1]) b.box('enamel', 0x2a2e32, [0.02, bb, d], { at: [s * (w / 2 - 0.01), bb / 2, 0] });
  b.box('enamel', 0x2a2e32, [w, bb, 0.02], { at: [0, bb / 2, -d / 2 + 0.01] });
  // Vent louvres in the kickplate either side of the slot (pressed slats), grime on the lower ones; a torn tab at the slot.
  for (const s of [-1, 1]) {
    const pw2 = w / 2 - sl - 0.03;
    const px = s * (sl + 0.015 + pw2 / 2);
    for (let k = 0; k < 12; k++) b.box('enamel', 0x4a5058, [pw2, 0.006, 0.0012], { at: [px, 0.016 + k * 0.009, fz + 0.0025], rot: [-0.85, 0, 0] });
    wallFilm(b, px, 0.035, fz + 0.006, pw2 * 0.9, 0.05, 0x4a4238);
    b.box('enamel', 0x5a6068, [0.012, 0.005, 0.0015], { at: [s * (sl - 0.002), 0.05, fz + 0.004], rot: [0, s * 0.6, s * 0.35] });
  }
  dustPatch(b, 0.18, fz + 0.06, 0.08, 0.035, 9, 0x7a746a);
  yield;
  // Under the machine: levelling feet, the compressor's coil and cord, dust bunnies and the lost coins every kid looks for.
  yield* underGapSteps(b, { w: w - 0.04, back: -d / 2 + 0.02, front: fz - plate - 0.005, h: bb - 0.004, coils: true, cable: true, coin: true, bunnies: 5, keepClear: [[-sl - 0.02, sl + 0.02]], seed: 191 });
  yield;
  // A warm compressor glow pooled at the back of the pocket (additive, under the bloom threshold).
  const g = new THREE.PlaneGeometry(w - 0.2, 0.2, 6, 3);
  g.rotateX(-HALF_PI);
  const f = b.parts.length;
  b.add('haze', 0x5a6a70, g, { at: [0, 0.0016, -d / 2 + 0.16] });
  b.shade(f, (px, _y, pz) => {
    const u = Math.min(1, Math.abs(px) / ((w - 0.2) / 2));
    const v = Math.min(1, Math.abs(pz + d / 2 - 0.16) / 0.1);
    return 0.9 * (1 - u * u) * (1 - u * u) * (1 - v * v);
  });
}

const vendingColliders = (): ColliderSpec[] => {
  const w = VENDING.w;
  const d = VENDING.d;
  const bb = VENDING.bodyBottom;
  const fz = d / 2;
  const sl = VENDING.slotW / 2;
  const plate = VENDING.plate;
  const out: ColliderSpec[] = [box([w / 2, (VENDING.h - bb) / 2, d / 2], [0, bb + (VENDING.h - bb) / 2, 0])];
  out.push(box([(w / 2 - sl) / 2, bb / 2, plate / 2], [-(w / 2 + sl) / 2, bb / 2, fz - plate / 2]));
  out.push(box([(w / 2 - sl) / 2, bb / 2, plate / 2], [(w / 2 + sl) / 2, bb / 2, fz - plate / 2]));
  out.push(box([sl, (bb - VENDING.slotH) / 2, plate / 2], [0, VENDING.slotH + (bb - VENDING.slotH) / 2, fz - plate / 2]));
  for (const s of [-1, 1]) out.push(box([0.01, bb / 2, d / 2], [s * (w / 2 - 0.01), bb / 2, 0]));
  out.push(box([w / 2, bb / 2, 0.01], [0, bb / 2, -d / 2 + 0.01]));
  return out;
};

const VENDING_DEF_BASE = { family: 'furniture', size: [0.932, 1.837, 0.818], usedBy: ['shotengai'], surface: 'metal', shadow: true, colliders: vendingColliders } as const;

/**
 * P7-235: one drink machine per body tint (the region registers four with `SHOTENGAI_LOOK.vending.tints`): the tint is
 * baked into the door and the darker band only, so the chrome, the buttons and the glass keep their colours (a placement
 * tint multiplied every part). Same colliders and size as `sg_vending`.
 */
export function vendingVariant(i: number, tint: number): PrefabDef {
  return def({ id: `sg_vending_${i}`, label: `drink vending machine ${i + 1} (tinted)`, ...VENDING_DEF_BASE, size: [...VENDING_DEF_BASE.size], usedBy: [...VENDING_DEF_BASE.usedBy], build: (b) => vendingMachine(b, tint), steps: (b) => vendingSteps(b, tint) });
}

/** The tobacco window's centre height and the pack rows (prefab frame): the prefab's packs and the region's lit faces. */
const TOBACCO_WIN = { y: 1.08, w: 0.66, h: 0.42 } as const;
/** The tobacco machine draws its front mirrored (`sx`, P2-170). */
const TOBACCO_SX = -1;

/** Each pack in the tobacco machine's window: its middle (prefab frame) and its design (0..7 in the atlas). */
export function tobaccoPackSpots(): Array<{ at: V3; design: number; row: number }> {
  const w = TOBACCO.w;
  const fz = TOBACCO.d / 2;
  const out: Array<{ at: V3; design: number; row: number }> = [];
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 8; i++) {
      const x = TOBACCO_SX * (-0.04 - (w - 0.2) / 2 + 0.035 + i * ((w - 0.22) / 7));
      out.push({ at: [x, TOBACCO_WIN.y + 0.12 - row * 0.13, fz + 0.011], design: (i * 3 + row) % 8, row });
    }
  }
  return out;
}

/** The tobacco machine's lit quads: the backlit window and the 24 pack fronts. */
export function tobaccoLitQuads(): LitQuad[] {
  const fz = TOBACCO.d / 2;
  const out: LitQuad[] = [{ center: [TOBACCO_SX * -0.04, TOBACCO_WIN.y, fz + 0.001], size: [TOBACCO_WIN.w, TOBACCO_WIN.h], slot: { kind: 'tobacco' } }];
  for (const p of tobaccoPackSpots()) out.push({ center: [p.at[0], p.at[1], p.at[2] + 0.0105], size: [0.045, 0.068], slot: { kind: 'packs', i: p.design } });
  return out;
}

/**
 * The tobacco machine (the yakuza drop): an older, rounder machine, a pale cream upper body over the teal lower one
 * split by a chrome trim, a lit window of packs (the region draws the backlight and the pack fronts), and a steel coin
 * return cup low on its front ringed in teal (the objective accent; the region adds a teal pool of light).
 * P7-235: bevelled body with a 3 cm round top, a proud window bezel with rails and price tags, eight selection buttons
 * in chrome rings, an age check card panel, the coin slot and lever, a 4 cm hooded chute with a hinged flap.
 */
function tobaccoMachine(b: PartBuilder): void {
  const w = TOBACCO.w;
  const d = TOBACCO.d;
  const h = TOBACCO.h;
  const fz = d / 2;
  // P2-170: the machine stands with yaw PI (front to -z), which mirrors x: the front's layout is drawn with `sx` so the cup
  // lands at world x TOBACCO.x + cup.dx, where the drop, its anchor and the teal light are (it was 0.48 m west of them).
  const sx = TOBACCO_SX;
  const split = 0.56;
  b.bevelBox('enamel', 0x3a5a5c, [w, split - 0.06, d], { r: 0.012 }, { at: [0, 0.06 + (split - 0.06) / 2, 0] });
  b.bevelBox('enamel', 0xd8d0b8, [w, h - split, d], { axis: 'x', r: [0, 0, 0.03, 0.03], seg: 4 }, { at: [0, split + (h - split) / 2, 0] });
  b.box('metal', 0xc8ccd2, [w + 0.006, 0.014, d + 0.006], { at: [0, split, 0] });
  b.box('paint', 0x1a1e20, [w - 0.04, 0.06, d - 0.04], { at: [0, 0.03, 0] });
  // Window: a proud dark bezel, rails with price tags under each row of packs (the packs' fronts are the region's).
  const wy = TOBACCO_WIN.y;
  const wx = sx * -0.04;
  const ww = TOBACCO_WIN.w;
  const wh = TOBACCO_WIN.h;
  for (const s of [-1, 1]) b.box('paint', 0x15181b, [ww + 0.06, 0.03, 0.035], { at: [wx, wy + s * (wh / 2 + 0.015), fz + 0.0175] });
  for (const s of [-1, 1]) b.box('paint', 0x15181b, [0.03, wh + 0.06, 0.035], { at: [wx + s * (ww / 2 + 0.015), wy, fz + 0.0175] });
  const spots = tobaccoPackSpots();
  for (const p of spots) {
    b.box('paint', 0x8a8478, [0.045, 0.07, 0.02], { at: p.at });
    b.box('paper', p.row === 1 ? 0xf0e0a0 : 0xeeeee8, [0.034, 0.01, 0.002], { at: [p.at[0], p.at[1] - 0.046, fz + 0.026] });
  }
  for (let row = 0; row < 3; row++) b.box('metal', 0xb0b6bc, [ww, 0.006, 0.026], { at: [wx, wy + 0.12 - row * 0.13 - 0.041, fz + 0.013] });
  {
    const g = new THREE.PlaneGeometry(ww, wh, 16, 1);
    const f = b.parts.length;
    b.add('haze', 0x3a4248, g, { at: [wx, wy, fz + 0.033] });
    b.shade(f, (x, y) => {
      const u = (x - wx + ww / 2) / ww;
      const v = (y - wy + wh / 2) / wh;
      return 0.05 + 0.75 * Math.exp(-(((u - 0.62 + 0.25 * v) / 0.06) ** 2));
    });
  }
  // Selection buttons in chrome rings under the columns.
  for (let i = 0; i < 8; i++) {
    const x = sx * (-0.04 - (w - 0.2) / 2 + 0.035 + i * ((w - 0.22) / 7));
    b.box('metal', 0xc8ccd2, [0.036, 0.03, 0.006], { at: [x, wy - 0.29, fz + 0.003] });
    b.box('glow', 0x2ee6d6, [0.024, 0.018, 0.006], { at: [x, wy - 0.29, fz + 0.005] });
  }
  // Age check card panel (a card slot and a green LED), the coin slot and its return lever.
  const ax = sx * -0.22;
  b.box('plastic', 0x202428, [0.12, 0.08, 0.01], { at: [ax, 0.69, fz + 0.005] });
  b.box('paint', 0x050608, [0.08, 0.006, 0.004], { at: [ax, 0.672, fz + 0.011] });
  b.box('paper', 0xe8e4d8, [0.05, 0.02, 0.002], { at: [ax - sx * 0.02, 0.705, fz + 0.011] });
  b.box('glow', 0x3aff6a, [0.008, 0.008, 0.004], { at: [ax + sx * -0.045, 0.705, fz + 0.011] });
  const kx = sx * (w / 2 - 0.07);
  b.box('metal', 0xb8bcc4, [0.05, 0.08, 0.014], { at: [kx, 0.69, fz + 0.007] });
  b.box('paint', 0x0c0d10, [0.007, 0.045, 0.004], { at: [kx, 0.695, fz + 0.015] });
  b.box('metal', 0xa8aeb6, [0.045, 0.016, 0.02], { at: [kx, 0.61, fz + 0.01], rot: [0, 0, sx * 0.25] });
  // Teal strip along the top of the front: the drop reads from far down the arcade.
  b.box('glow', 0x2ee6d6, [w - 0.06, 0.018, 0.008], { at: [0, h - 0.07, fz + 0.004] });
  // Product chute (mid height): a 4 cm steel hood over a dark mouth, a flap hinged at its top.
  const chx = sx * -0.1;
  b.box('paint', 0x0a0b0d, [0.4, 0.1, 0.004], { at: [chx, 0.5, fz + 0.002] });
  b.box('metal', 0x9aa0a8, [0.44, 0.012, 0.04], { at: [chx, 0.556, fz + 0.02] });
  b.box('metal', 0x9aa0a8, [0.44, 0.012, 0.045], { at: [chx, 0.444, fz + 0.0225] });
  for (const s of [-1, 1]) b.box('metal', 0x8a9098, [0.012, 0.1, 0.04], { at: [chx + s * 0.214, 0.5, fz + 0.02] });
  b.group({ at: [chx, 0.548, fz + 0.012], rot: [0.14, 0, 0] }, () => {
    b.box('metal', 0xb0b6bc, [0.4, 0.085, 0.004], { at: [0, -0.044, 0] });
  });
  // The coin return cup low on the front: a steel scoop with a dark mouth, ringed in teal (the drop).
  const cx = sx * TOBACCO.cup.dx;
  const cy = TOBACCO.cup.y;
  b.box('metal', 0xc0c6cc, [0.12, 0.012, 0.07], { at: [cx, cy - 0.04, fz + 0.03] });
  b.box('metal', 0xc0c6cc, [0.12, 0.05, 0.008], { at: [cx, cy - 0.017, fz + 0.062] });
  for (const s of [-1, 1]) b.box('metal', 0xb0b6bc, [0.008, 0.05, 0.07], { at: [cx + s * 0.056, cy - 0.017, fz + 0.03] });
  b.box('paint', 0x050608, [0.1, 0.06, 0.004], { at: [cx, cy + 0.01, fz + 0.002] });
  b.box('glow', 0x2ee6d6, [0.14, 0.01, 0.006], { at: [cx, cy + 0.05, fz + 0.004] });
  for (const s of [-1, 1]) b.box('glow', 0x2ee6d6, [0.01, 0.09, 0.006], { at: [cx + s * 0.07, cy + 0.005, fz + 0.004] });
  // A coin left in the cup and wear on the paint round it (a lot of hands, and a lot of rats).
  b.cyl('metal', 0xd8b04a, 0.011, 0.011, 0.002, { at: [cx + 0.02, cy - 0.032, fz + 0.03], rot: [0.2, 0, 0.1] }, 14);
  wallFilm(b, 0, 0.18, fz + 0.006, w * 0.85, 0.2, 0x4a4640);
  // Rust creeping up the lower corners.
  for (const s of [-1, 1]) b.box('paint', 0x5a3420, [0.035, 0.05, 0.002], { at: [s * (w / 2 - 0.025), 0.085, fz + 0.001] });
}

/** Steel stand ashtray beside the tobacco machine: a can on a post with a dented lid; butts around its foot. */
function ashtray(b: PartBuilder): void {
  b.cyl('steel', 0xc8ccd2, 0.11, 0.11, 0.012, { at: [0, 0.006, 0] }, 18);
  b.cyl('steel', 0xb8bcc4, 0.025, 0.025, 0.42, { at: [0, 0.22, 0] }, 10);
  b.cyl('steel', 0xc8ccd2, 0.09, 0.08, 0.2, { at: [0, 0.52, 0] }, 18);
  b.cyl('paint', 0x15171a, 0.075, 0.075, 0.006, { at: [0, 0.622, 0] }, 16);
  for (let i = 0; i < 5; i++) b.cyl('paper', 0xe8e0d0, 0.0035, 0.0035, 0.025, { at: [Math.cos(i * 1.3) * 0.04, 0.63, Math.sin(i * 1.3) * 0.04], rot: [0.9, i, 0.4] }, 6);
}

/**
 * P7-167: the stand ashtray's colliders follow its drawn parts: a 5 cm block at the foot with the old 9 cm footprint (a rat
 * walks round it on the same line as before; a 1.2 cm disc of the plate's 11 cm caught its capsule and moved route E's
 * bot), the 5 cm stem and the drum on top (0.42 to 0.62 m). One solid 18 cm cylinder from the floor up filled the air round
 * the stem, and the camera's arm trailing a rat past the parlour's front closed in on it at rat height (0.3 m, and down to
 * 0.14 m on M50's bot route); the thin stem is now held past and dithered like a table leg, the drum is over a rat's camera.
 */
export function ashtrayColliders(): ColliderSpec[] {
  return [
    { shape: 'cylinder', pos: [0, 0.025, 0], halfHeight: 0.025, radius: 0.09 },
    { shape: 'cylinder', pos: [0, 0.26, 0], halfHeight: 0.17, radius: 0.025 },
    { shape: 'cylinder', pos: [0, 0.52, 0], halfHeight: 0.1, radius: 0.09 },
  ];
}

/** Umbrella stand: a steel bin with five closed umbrellas and a broken one, by the coffee shop's door. */
function umbrellaStand(b: PartBuilder): void {
  const r = UMBRELLA_STAND.r;
  const h = UMBRELLA_STAND.h;
  b.cyl('steel', 0xb8bcc4, r, r * 0.92, h, { at: [0, h / 2, 0] }, 20, true);
  b.cyl('steel', 0xb8bcc4, r * 0.92, r * 0.92, 0.01, { at: [0, 0.005, 0] }, 20);
  b.torus('steel', 0xd0d4da, r, 0.006, { at: [0, h, 0], rot: [HALF_PI, 0, 0] }, 6, 24);
  const cols = [0x1e2a55, 0xe8e0d0, 0x5b5a2e, 0x2a2a2e, 0xc8281f, 0x7ab0d0];
  for (let i = 0; i < 6; i++) {
    const a = i * 1.05 + 0.3;
    const rr = r * 0.55;
    const tilt = 0.08 + (i % 3) * 0.05;
    const x = Math.cos(a) * rr;
    const z = Math.sin(a) * rr;
    // Closed canopy (a long thin cone), the shaft, a J handle on top.
    const len = 0.78 + (i % 2) * 0.08;
    b.group({ at: [x, 0.02, z], rot: [Math.sin(a) * tilt, 0, -Math.cos(a) * tilt] }, () => {
      b.cyl('cloth', cols[i] ?? 0x2a2a2e, 0.012, 0.035, len * 0.72, { at: [0, len * 0.36 + 0.02, 0] }, 8);
      b.cyl('metal', 0x8a9098, 0.005, 0.005, len * 0.3, { at: [0, len * 0.72 + len * 0.15, 0] }, 6);
      b.add('plastic', i % 2 ? 0x3a2418 : 0x1a1a1c, new THREE.TorusGeometry(0.025, 0.007, 6, 12, Math.PI), { at: [0.025, len + 0.02, 0], rot: [0, 0, Math.PI] });
      b.cyl('plastic', 0x2a2a2e, 0.004, 0.004, 0.04, { at: [0, 0.01, 0] }, 6);
    });
  }
  dustPatch(b, 0, 0, r * 1.6, r * 1.6, 23, 0x4a5058);
}

/** The rack's posts along its rail (x in the rack's frame): one at each end, two between. */
const rackPosts = (): number[] => {
  const len = BIKES.rail.x1 - BIKES.rail.x0;
  return [-len / 2 + 0.03, -len / 6, len / 6, len / 2 - 0.03];
};

/** Bicycle rack: a low steel frame of front wheel slots and its top rail (the wheel stop, Route B's balance line). */
function bikeRack(b: PartBuilder): void {
  const R = BIKES.rail;
  const len = R.x1 - R.x0;
  const top = R.top - R.r;
  // Top rail along x on posts, a bottom rail on the floor.
  b.add('steel', 0xc8ccd2, new THREE.CylinderGeometry(R.r, R.r, len, 12), { at: [0, top, 0], rot: [0, 0, HALF_PI] });
  b.add('steel', 0xb0b6bc, new THREE.CylinderGeometry(0.014, 0.014, len, 10), { at: [0, 0.016, -0.02], rot: [0, 0, HALF_PI] });
  for (const x of rackPosts()) {
    b.cyl('steel', 0xb8bcc4, 0.018, 0.018, top, { at: [x, top / 2, 0] }, 10);
    b.cyl('rubber', 0x1a1a1c, 0.03, 0.03, 0.008, { at: [x, 0.004, 0] }, 12);
  }
  // Wheel slots: a pair of bent flat bars per bicycle, sloping up from the floor toward the rail.
  for (const bx of BIKES.xs) {
    const lx = bx - (R.x0 + R.x1) / 2;
    for (const s of [-1, 1]) b.tube('steel', 0xaeb4ba, [[lx + s * 0.035, 0.01, -0.42], [lx + s * 0.035, 0.12, -0.3], [lx + s * 0.035, 0.22, -0.12], [lx + s * 0.035, 0.24, -0.015]], 0.006, undefined, 5, 12);
  }
  // A cable lock looped round the rail, a sticker.
  b.torus('rubber', 0xc8281f, 0.03, 0.004, { at: [-0.4, top - 0.02, 0.0], rot: [0, HALF_PI, 0.3] }, 5, 16);
  b.box('paper', 0xe8e0d0, [0.06, 0.03, 0.002], { at: [0.9, top - 0.03, R.r + 0.001] });
}

/** Cans recycling bin: a steel box with a round mouth on its sloping top (Route B's step up onto the rail). */
/**
 * P7-240 (audit row 4): a Japanese can recycling box. A chamfered blue body on a dark plinth, a steel lid plate with a lip
 * and two round can holes at the front (real holes: a dark well and a can's top inside), steel rings round them, a lid
 * seam and back hinges, a recycling sticker and a no bottles sticker on the front (label atlas), grime low on the
 * front, two cans dropped beside it. The top stays flat at `RECYCLE_BIN.h` (routes B in M05 and M09 run along it).
 */
function recycleBin(b: PartBuilder): void {
  const w = RECYCLE_BIN.x1 - RECYCLE_BIN.x0;
  const d = RECYCLE_BIN.z1 - RECYCLE_BIN.z0;
  const h = RECYCLE_BIN.h;
  const lid = 0.014;
  const holeZ = d / 2 - 0.1;
  const holes = [-0.1, 0.1];
  const holeR = 0.04;
  b.box('paint', 0x1c2226, [w - 0.03, 0.04, d - 0.03], { at: [0, 0.02, 0] });
  b.bevelBox('enamel', 0x2a6a8a, [w, h - lid - 0.04, d], { axis: 'y', r: 0.02 }, { at: [0, 0.04 + (h - lid - 0.04) / 2, 0] });
  // The lid plate: a rounded rectangle 6 mm over the body each side, with two round holes, extruded down `lid`.
  const plate = new THREE.Shape();
  const pw = w / 2 + 0.006, pd = d / 2 + 0.006, pr = 0.022;
  plate.moveTo(-pw + pr, -pd);
  plate.lineTo(pw - pr, -pd);
  plate.quadraticCurveTo(pw, -pd, pw, -pd + pr);
  plate.lineTo(pw, pd - pr);
  plate.quadraticCurveTo(pw, pd, pw - pr, pd);
  plate.lineTo(-pw + pr, pd);
  plate.quadraticCurveTo(-pw, pd, -pw, pd - pr);
  plate.lineTo(-pw, -pd + pr);
  plate.quadraticCurveTo(-pw, -pd, -pw + pr, -pd);
  for (const hx of holes) {
    const hole = new THREE.Path();
    // Shape space y is the box's -z after the plate is laid flat (rotateX -PI/2 sends shape +y to -z).
    hole.absarc(hx, -holeZ, holeR, 0, Math.PI * 2, true);
    plate.holes.push(hole);
  }
  const pg = new THREE.ExtrudeGeometry(plate, { depth: lid, bevelEnabled: false, curveSegments: 3 });
  pg.rotateX(-Math.PI / 2);
  b.add('steel', 0xc8ccd2, pg, { at: [0, h - lid, 0] });
  for (const hx of holes) {
    // Under each hole (the plate's 14 mm well): a dark disc on the body's top and a dropped can's top showing in it.
    b.add('paint', 0x07080a, new THREE.CircleGeometry(holeR, 12).rotateX(-HALF_PI), { at: [hx, h - lid + 0.0006, holeZ] });
    labelDisc(b, LABEL_ATLAS.canTop, 0.028, h - lid + 0.0012, { at: [hx + 0.006, 0, holeZ - 0.004] }, 12, 0x9a9ca0);
    b.torus('steel', 0xd0d4da, holeR + 0.002, 0.003, { at: [hx, h + 0.0005, holeZ], rot: [HALF_PI, 0, 0] }, 3, 14);
  }
  // Lid seam just under the plate, and two hinges at the back.
  b.box('paint', 0x14303e, [w + 0.002, 0.004, d + 0.002], { at: [0, h - lid - 0.004, 0] });
  for (const s of [-1, 1]) b.box('steel', 0x9aa0a8, [0.05, 0.022, 0.008], { at: [s * 0.13, h - lid - 0.012, -d / 2 - 0.003] });
  // Stickers on the front.
  labelQuad(b, LABEL_ATLAS.stickers[0], 0.16, 0.16, { at: [-0.06, h - 0.15, d / 2 + 0.0012] }, 0xc8c8c8);
  labelQuad(b, LABEL_ATLAS.stickers[1], 0.09, 0.09, { at: [0.13, h - 0.13, d / 2 + 0.0012] }, 0xc8c8c8);
  wallFilm(b, 0, 0.12, d / 2 + 0.002, w * 0.9, 0.16, 0x3a3430);
  // Two cans that missed: one standing by the back corner, one lying.
  buildLowCan(b, LABEL_ATLAS.cans[1] as LabelRect, { at: [-w / 2 + 0.06, 0, -d / 2 - 0.05], rot: [0, 0.7, 0] });
  buildLowCan(b, LABEL_ATLAS.cans[4] as LabelRect, { at: [0.08, 0.0325, -d / 2 - 0.06], rot: [0, 1.9, HALF_PI] });
}

/** P7-301: the pale piping along the plain (unstriped) awning's front edge and its valance's print. */
const AWNING_PIPING = 0xe4dccb;
/** P7-301: the valance panels (from the middle one) that carry the firefly crest. */
const VALANCE_CREST = [-4, 0, 4];

/** A cloth awning on steel arms, wall at z = 0, top at the awning height, a valance along its front edge. */
function awning(b: PartBuilder, w: number, depth: number, cloth: number, stripe: number | null): void {
  const top = AWNING_TOP;
  b.box('cloth', cloth, [w, 0.03, depth], { at: [0, top - 0.015, depth / 2] });
  if (stripe !== null) for (let i = 0; i < Math.floor(w / 0.34); i++) b.box('cloth', stripe, [0.15, 0.031, depth + 0.002], { at: [-w / 2 + 0.17 + i * 0.34, top - 0.015, depth / 2] });
  // The valance (scalloped front) is not part of the prop: it sways in the wind (`awningValance`, P2B-027).
  // Steel arms from the wall to the front corners, wall brackets, the front tube. The brackets sit 28 cm under the top, over
  // the shop's windows (the ramen front's lattice windows end at 1.85 m).
  for (const s of [-1, 1]) {
    b.tube('steel', 0x9aa0a8, [[s * (w / 2 - 0.05), top - 0.28, 0.01], [s * (w / 2 - 0.05), top - 0.16, depth * 0.55], [s * (w / 2 - 0.05), top - 0.04, depth - 0.02]], 0.012, undefined, 6, 10);
    b.box('steel', 0x8a9098, [0.06, 0.08, 0.03], { at: [s * (w / 2 - 0.05), top - 0.28, 0.015] });
  }
  b.add('steel', 0x9aa0a8, new THREE.CylinderGeometry(0.012, 0.012, w, 8), { at: [0, top - 0.035, depth - 0.02], rot: [0, 0, HALF_PI] });
  // Rain marks: darker wet edge along the front.
  b.box('cloth', 0x000000, [w, 0.0005, 0.06], { at: [0, top + 0.0003, depth - 0.03] });
  // P7-301: what a rat sees of it is the underside: the canvas's paler lining with the sewn seams between its widths (a
  // darker line every 55 cm, front to back), and a pale piping along the front edge over the valance.
  if (stripe === null) {
    const under = new THREE.Color(cloth).lerp(new THREE.Color(0xb4bcd4), 0.45).getHex();
    b.box('cloth', under, [w - 0.004, 0.002, depth - 0.004], { at: [0, top - 0.031, depth / 2] });
    const seams = Math.max(1, Math.round(w / 0.55));
    for (let i = 1; i < seams; i++) b.box('cloth', new THREE.Color(cloth).multiplyScalar(0.6).getHex(), [0.01, 0.0015, depth - 0.006], { at: [-w / 2 + (i * w) / seams, top - 0.0325, depth / 2] });
    b.box('cloth', AWNING_PIPING, [w + 0.004, 0.01, 0.008], { at: [0, top - 0.002, depth + 0.001] });
  }
}

/**
 * P2B-027: an awning's valance, scalloped, hanging 18 cm from its front edge, one panel per 25 cm: each panel's builder and
 * its hinge (the panel's top, in the awning's coordinates). The region adds them to its wind mesh (they swing out off the
 * frame in a gust, never back into the front tube).
 */
export function awningValance(w: number, depth: number, cloth: number, stripe: number | null): Array<{ build: (b: PartBuilder) => void; pivot: [number, number, number] }> {
  const top = AWNING_TOP;
  const n = Math.round(w / 0.25);
  const out: Array<{ build: (b: PartBuilder) => void; pivot: [number, number, number] }> = [];
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + (i + 0.5) * (w / n);
    const col = stripe !== null && i % 2 ? stripe : cloth;
    out.push({
      pivot: [x, top - 0.02, depth + 0.004],
      build: (b) => {
        b.box('cloth', col, [w / n - 0.004, 0.16, 0.012], { at: [x, top - 0.1, depth + 0.004] });
        b.add('cloth', col, new THREE.CylinderGeometry(w / n / 2 - 0.002, w / n / 2 - 0.002, 0.012, 10, 1, false, 0, Math.PI), { at: [x, top - 0.18, depth + 0.004], rot: [HALF_PI, 0, 0] });
        // P7-301: the plain valance's print: a pale band top and bottom, and the shop's firefly crest (a ring round a warm
        // dot) on three panels, 1.5 mm proud of the cloth's front.
        if (stripe === null) {
          const zp = depth + 0.0115;
          for (const y of [top - 0.036, top - 0.158]) b.box('cloth', AWNING_PIPING, [w / n - 0.004, 0.01, 0.002], { at: [x, y, zp] });
          if (VALANCE_CREST.includes(i - Math.floor(n / 2))) {
            b.add('cloth', AWNING_PIPING, new THREE.RingGeometry(0.032, 0.042, 20), { at: [x, top - 0.097, zp] });
            b.add('cloth', 0xf0c860, new THREE.CircleGeometry(0.011, 10), { at: [x + 0.008, top - 0.091, zp] });
          }
        }
      },
    });
  }
  return out;
}

/** The two awnings' looks (the prefabs and their valances share them). */
export const AWNING_LOOK = { ramen: { cloth: 0x24305a, stripe: null }, tobacco: { cloth: 0x2a5a4a, stripe: 0xd8d0b8 }, pachinko: { cloth: 0x8e1a1c, stripe: 0xd8a830 } } as const;

/**
 * P3-023: the pachinko canopy's fixed fringe (no wind valance in the east half: the wind mesh is the west half's): a red
 * band with a gold edge hanging 14 cm from the front tube, a gold trim round its ends.
 */
function pachinkoFringe(b: PartBuilder, w: number, depth: number): void {
  const top = AWNING_TOP;
  b.box('cloth', AWNING_LOOK.pachinko.cloth, [w, 0.14, 0.012], { at: [0, top - 0.08, depth + 0.006] });
  b.box('cloth', AWNING_LOOK.pachinko.stripe, [w + 0.004, 0.022, 0.014], { at: [0, top - 0.15, depth + 0.006] });
  for (const s of [-1, 1]) b.box('cloth', AWNING_LOOK.pachinko.stripe, [0.012, 0.14, depth], { at: [s * (w / 2 + 0.004), top - 0.08, depth / 2] });
}

/**
 * P3-023: a steel electrical cabinet under the cable tray's east end (route C drops onto its top): grey painted doors with
 * louvres, a hinge line, a padlock and a hazard sticker (the region draws the conduit from the tray down into its top).
 */
function cabinet(b: PartBuilder): void {
  const w = CABINET.x1 - CABINET.x0;
  const d = CABINET.z1 - CABINET.z0;
  const h = CABINET.h;
  b.box('enamel', 0x5c6a62, [w, h - 0.05, d], { at: [0, 0.05 + (h - 0.05) / 2, 0] });
  b.box('paint', 0x2a2d31, [w + 0.02, 0.05, d + 0.02], { at: [0, 0.025, 0] });
  b.box('enamel', 0x4e5a54, [w + 0.03, 0.02, d + 0.03], { at: [0, h - 0.01, 0] });
  const fz = d / 2;
  b.box('paint', 0x3a3e44, [0.006, h - 0.15, 0.004], { at: [0, 0.05 + (h - 0.05) / 2, fz + 0.002] });
  for (const sx of [-1, 1]) for (let i = 0; i < 5; i++) b.box('paint', 0x4a5056, [w / 2 - 0.12, 0.012, 0.006], { at: [sx * (w / 4), 0.25 + i * 0.035, fz + 0.003] });
  b.box('metal', 0xc8ccd0, [0.03, 0.04, 0.02], { at: [0.04, 0.68, fz + 0.012] });
  b.box('plastic', 0xe3b916, [0.12, 0.1, 0.002], { at: [-w / 4, 0.92, fz + 0.002] });
  b.box('paint', 0x1a1408, [0.05, 0.05, 0.003], { at: [-w / 4, 0.92, fz + 0.003], rot: [0, 0, Math.PI / 4] });
}

/**
 * P7-243 (audit row 9): the koban's notice board, on the wall left of its door (wall at z = 0, front +z, origin on the
 * floor under the board). An aluminium frame with a little rain hood, a cork backing, and the posters a police box keeps
 * up: a wanted notice with a red header and a photo, a blue safety notice, a yellow one, a card, pins. Text is grey lines
 * (no words). Batch surfaces only (metal, cardboard, paper, paint, plastic): no draw of its own in the arcade.
 */
export const KOBAN_BOARD = { w: 0.78, h: 0.66, y: 1.35 } as const;
function kobanBoard(b: PartBuilder): void {
  const { w, h, y } = KOBAN_BOARD;
  const AL = 0xb4b8bc;
  // Cork backing and the frame round it.
  b.box('cardboard', 0xb88a58, [w - 0.04, h - 0.04, 0.012], { at: [0, y, 0.01] });
  for (const s of [-1, 1]) {
    b.box('metal', AL, [0.022, h, 0.024], { at: [s * (w / 2 - 0.011), y, 0.012] });
    b.box('metal', AL, [w, 0.022, 0.024], { at: [0, y + s * (h / 2 - 0.011), 0.012] });
  }
  // The hood: a sheet sloping out over the top edge, its two cheeks.
  b.box('metal', AL, [w + 0.06, 0.006, 0.085], { at: [0, y + h / 2 + 0.03, 0.04], rot: [0.32, 0, 0] });
  for (const s of [-1, 1]) b.box('metal', AL, [0.006, 0.03, 0.07], { at: [s * (w / 2 + 0.024), y + h / 2 + 0.014, 0.034] });
  const Z = 0.0165;
  const sheet = (x: number, cy: number, sw: number, sh: number, ground: number, roll: number): ((dx: number, dy: number, bw: number, bh: number, color: number) => void) => {
    b.box('paper', ground, [sw, sh, 0.001], { at: [x, cy, Z], rot: [0, 0, roll] });
    const c = Math.cos(roll);
    const sn = Math.sin(roll);
    return (dx, dy, bw, bh, color) => b.box('paint', color, [bw, bh, 0.001], { at: [x + dx * c - dy * sn, cy + dx * sn + dy * c, Z + 0.001], rot: [0, 0, roll] });
  };
  const lines = (put: (dx: number, dy: number, bw: number, bh: number, color: number) => void, x0: number, y0: number, n: number, lw: number): void => {
    for (let i = 0; i < n; i++) put(x0 + (i % 3 === 2 ? -lw * 0.15 : 0), y0 - i * 0.022, lw * (i % 3 === 2 ? 0.7 : 1), 0.007, 0x4a4a4c);
  };
  // The wanted notice (A4): red header, a grey photo, lines of text.
  const a = sheet(-0.2, y + 0.04, 0.21, 0.297, 0xf2f0ea, 0.02);
  a(0, 0.12, 0.19, 0.035, 0xb0201c);
  a(-0.045, 0.035, 0.08, 0.1, 0x8a8c90);
  a(-0.045, 0.045, 0.045, 0.055, 0x5a5c60);
  lines(a, 0.055, 0.075, 4, 0.07);
  lines(a, 0, -0.05, 4, 0.17);
  // A blue safety notice, landscape.
  const bl = sheet(0.15, y + 0.17, 0.25, 0.17, 0xf4f4f0, -0.03);
  bl(0, 0.06, 0.25, 0.04, 0x2a5aa8);
  lines(bl, 0, 0.01, 3, 0.2);
  bl(0.08, -0.055, 0.05, 0.03, 0x2a5aa8);
  // A yellow notice, a white card under it.
  const ye = sheet(0.18, y - 0.13, 0.17, 0.22, 0xe6cc3a, 0.05);
  ye(0, 0.075, 0.14, 0.03, 0x1e1e20);
  lines(ye, 0, 0.025, 4, 0.13);
  const card = sheet(-0.02, y - 0.2, 0.1, 0.07, 0xfafaf6, -0.08);
  lines(card, 0, 0.012, 2, 0.07);
  // Pins.
  for (const [px, py, c] of [
    [-0.2, y + 0.18, 0xc0281e],
    [0.15, y + 0.25, 0x2a5aa8],
    [0.18, y - 0.03, 0xc0281e],
    [-0.02, y - 0.17, 0xe0b020],
  ] as const)
    b.sphere('plastic', c, 0.006, { at: [px, py, 0.021] }, 6);
}

const awningCollider = (w: number, depth: number): ColliderSpec[] => [box([w / 2, 0.015, depth / 2], [0, AWNING_TOP - 0.015, depth / 2])];

/** One roof truss across the arcade: a pitched steel rafter pair from eave to ridge, a tie, struts and the eave brackets. */
function truss(b: PartBuilder): void {
  const span = SG.wall;
  const steel = 0x5a6068;
  const rafter = (s: number): void => {
    const len = Math.hypot(span, SG.ridge - SG.eave);
    const ang = Math.atan2(SG.ridge - SG.eave, span);
    b.box('enamel', steel, [0.08, 0.14, len], { at: [0, (SG.ridge + SG.eave) / 2 - 0.08, (s * span) / 2], rot: [s * ang, 0, 0] });
  };
  rafter(-1);
  rafter(1);
  b.box('enamel', steel, [0.05, 0.05, span * 2], { at: [0, SG.eave - 0.35, 0] });
  for (const z of [-2.8, -1.4, 0, 1.4, 2.8]) {
    const yTop = SG.ridge - (SG.ridge - SG.eave) * (Math.abs(z) / span) - 0.15;
    b.box('enamel', steel, [0.03, yTop - (SG.eave - 0.35), 0.03], { at: [0, (yTop + SG.eave - 0.35) / 2, z] });
  }
  for (const s of [-1, 1]) b.box('enamel', 0x4a5058, [0.12, 0.6, 0.08], { at: [0, SG.eave - 0.3, s * (span - 0.06)] });
}

/** A sodium pendant lamp: a rod down from the roof purlin, an enamel shade and the orange bulb (the region adds the light). */
function sodiumLamp(b: PartBuilder): void {
  const drop = 2.9;
  b.cyl('metal', 0x2a2c30, 0.006, 0.006, drop, { at: [0, drop / 2 + 0.2, 0] }, 6);
  b.add('enamel', 0x2e3338, new THREE.CylinderGeometry(0.06, 0.26, 0.16, 18, 1, true), { at: [0, 0.16, 0] });
  b.cyl('enamel', 0x2e3338, 0.06, 0.06, 0.05, { at: [0, 0.25, 0] }, 12);
  b.sphere('glow', 0xff9e3d, 0.06, { at: [0, 0.06, 0] }, 12);
}

/** Overhead cable bundles of the west half: sagging black runs along both shop fronts between the bays, ties, a junction box. */
/**
 * West half cables. P7-247 (audit row 20): 4 sided tubes with segments by length (about 0.35 m on the long runs), the
 * brackets on the same rubber surface, so the whole set is one mesh the arcade hides past `FAR_DETAIL` (10.5k triangles
 * before, about 3k now). The junction box is its own prefab (`sg_junction_box`) in the props batch.
 */
function cablesWest(b: PartBuilder): void {
  for (const zs of [-1, 1]) {
    for (const [y, r, c] of [[3.35, 0.012, 0x15171c], [3.42, 0.008, 0x23252a], [3.5, 0.01, 0x101114]] as const) {
      const pts: V3[] = [];
      for (let x = 0.2; x <= 19.8; x += 0.5) {
        const k = ((x - 0.2) % 4) / 4;
        pts.push([x, y - 0.22 * Math.sin(Math.PI * k), zs * (SG.front - 0.08)]);
      }
      b.tube('rubber', c, pts, r, undefined, 4, 56);
    }
    for (let x = 0.2; x <= 20; x += 4) b.box('rubber', 0x3a3e44, [0.04, 0.2, 0.06], { at: [x, 3.45, zs * (SG.front - 0.05)] });
  }
  // Two runs across the arcade (power to the roof lamps).
  b.tube('rubber', 0x15171c, [[9.6, 3.5, -3.82], [9.7, 3.1, -1.5], [9.75, 3.0, 0], [9.7, 3.1, 1.5], [9.6, 3.5, 3.82]], 0.009, undefined, 4, 22);
  b.tube('rubber', 0x23252a, [[16.2, 3.6, -3.82], [16.3, 3.25, -1.2], [16.3, 3.2, 1.2], [16.2, 3.6, 3.82]], 0.007, undefined, 4, 20);
}

/** P7-247: the junction box the west cables used to carry (origin on its bottom face, against the north wall). */
function junctionBox(b: PartBuilder): void {
  b.box('enamel', 0x6a7078, [0.28, 0.34, 0.12], { at: [0, 0.17, 0] });
}

/** East half cables in the half's own frame (placed at x 20, so the batch puts them in the east cell). */
function cablesEast(b: PartBuilder): void {
  for (const zs of [-1, 1]) {
    const pts: V3[] = [];
    for (let x = 0.2; x <= 19.8; x += 0.5) {
      const k = ((x - 0.2) % 4) / 4;
      pts.push([x, 3.4 - 0.2 * Math.sin(Math.PI * k), zs * (SG.front - 0.08)]);
    }
    b.tube('rubber', 0x15171c, pts, 0.011, undefined, 5, 160);
  }
}

/** A pair of beer crates stacked by the izakaya (small detail and a hop up). */
/**
 * P7-240: two moulded beer crates stacked (the library's `beerCrate`): a yellow one with plain bottles under a red one
 * turned a little, full of bottles with their caps at its rim. Same 0.62 m collider as before.
 */
function crateStack(b: PartBuilder): void {
  beerCrate(b, { w: 0.46, d: 0.32, h: 0.31, color: 0xe0b020, bottles: Array.from({ length: 20 }, (_, i) => i), plainBottles: true });
  b.group({ at: [0.012, 0.31, -0.006], rot: [0, 0.08, 0] }, () => {
    beerCrate(b, { w: 0.46, d: 0.32, h: 0.31, color: 0xc8281f, bottles: [0, 1, 3, 5, 6, 9, 12, 15, 17, 18] });
  });
}

/**
 * P2-033: an upturned wooden crate (its slatted bottom on top, a flat table for empty cans): corner posts, four rows of side
 * slats with gaps, three top boards with 1 cm gaps, a stencilled band. Pale weathered pine so it reads on the dark tile.
 */
function canCrate(b: PartBuilder): void {
  const W = CAN_CRATE.w;
  const D = CAN_CRATE.d;
  const H = CAN_CRATE.h;
  const top = 0.018;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box('wood', 0xcdb898, [0.04, H - top, 0.04], { at: [sx * (W / 2 - 0.02), (H - top) / 2, sz * (D / 2 - 0.02)] });
  for (let i = 0; i < 4; i++) {
    const y = 0.04 + i * 0.07;
    const tone = i % 2 ? 0xe2d2b4 : 0xc9b48f;
    for (const sz of [-1, 1]) b.box('wood', tone, [W, 0.05, 0.012], { at: [0, y, sz * (D / 2 - 0.006)] });
    for (const sx of [-1, 1]) b.box('wood', tone, [0.012, 0.05, D - 0.02], { at: [sx * (W / 2 - 0.006), y, 0] });
  }
  // The bottom boards, now the top: three planks along x with 1 cm gaps, a cross batten under them.
  const plank = (D - 0.02) / 3;
  for (let k = 0; k < 3; k++) b.box('wood', k === 1 ? 0xd9c7a6 : 0xd0bc99, [W, top, plank - 0.01], { at: [0, H - top / 2, -D / 2 + 0.01 + plank * (k + 0.5)] });
  for (const sx of [-1, 1]) b.box('wood', 0xb8a27e, [0.05, 0.02, D - 0.03], { at: [sx * (W / 2 - 0.07), H - top - 0.01, 0] });
  // A faded stencil band on the long faces (paint, a darker red brown).
  for (const sz of [-1, 1]) b.box('paint', 0x7a3a2a, [0.22, 0.03, 0.002], { at: [0.06, 0.18, sz * (D / 2 + 0.001)] });
}

export const SHOTENGAI_PREFABS: readonly PrefabDef[] = [
  def({ id: 'sg_vending', label: 'drink vending machine with a 9 cm slot under it', ...VENDING_DEF_BASE, size: [...VENDING_DEF_BASE.size], usedBy: [...VENDING_DEF_BASE.usedBy], build: (b) => vendingMachine(b, 0xffffff), steps: (b) => vendingSteps(b, 0xffffff) }),
  def({
    id: 'sg_tobacco',
    label: 'old tobacco vending machine, teal coin return (the drop)',
    family: 'furniture',
    size: [0.8, 1.55, 0.517],
    usedBy: ['shotengai'],
    surface: 'metal',
    shadow: true,
    build: tobaccoMachine,
    // The body, and the coin return cup that sticks 6.6 cm out of its front (P2-170: a rat bumps it, never walks into it).
    // The front is drawn mirrored in x (`tobaccoMachine`'s `sx`), so the cup is at local -cup.dx.
    colliders: () => [
      box([TOBACCO.w / 2, TOBACCO.h / 2, TOBACCO.d / 2], [0, TOBACCO.h / 2, 0]),
      box([0.064, 0.027, 0.033], [-TOBACCO.cup.dx, TOBACCO.cup.y - 0.019, TOBACCO.d / 2 + 0.033]),
    ],
  }),
  def({ id: 'sg_ashtray', label: 'steel stand ashtray', family: 'furniture', size: [0.22, 0.65, 0.22], usedBy: ['shotengai'], surface: 'metal', shadow: true, build: ashtray, colliders: () => ashtrayColliders() }),
  def({ id: 'sg_umbrella_stand', label: 'umbrella stand with closed umbrellas', family: 'furniture', size: [0.455, 0.9, 0.448], usedBy: ['shotengai'], surface: 'metal', shadow: true, build: umbrellaStand, colliders: () => [{ shape: 'cylinder', pos: [0, UMBRELLA_STAND.h / 2, 0], halfHeight: UMBRELLA_STAND.h / 2, radius: UMBRELLA_STAND.r }] }),
  def({
    id: 'sg_bike_rack',
    label: 'bicycle rack with its wheel stop rail',
    family: 'utility',
    size: [3.7, 0.45, 0.47],
    usedBy: ['shotengai'],
    surface: 'metal',
    shadow: true,
    build: bikeRack,
    // The rail itself is the balance line's collider (the region adds it); here the posts.
    colliders: () => rackPosts().map((x): ColliderSpec => ({ shape: 'cylinder', pos: [x, (BIKES.rail.top - 0.04) / 2, 0], halfHeight: (BIKES.rail.top - 0.04) / 2, radius: 0.018 })),
  }),
  def({ id: 'sg_recycle_bin', label: 'cans recycling bin', family: 'container', size: [0.452, 0.621, 0.468], usedBy: ['shotengai'], surface: 'metal', shadow: true, build: recycleBin, colliders: () => [box([(RECYCLE_BIN.x1 - RECYCLE_BIN.x0) / 2, RECYCLE_BIN.h / 2, (RECYCLE_BIN.z1 - RECYCLE_BIN.z0) / 2], [0, RECYCLE_BIN.h / 2, 0])] }),
  def({
    id: 'sg_awning_ramen',
    label: 'indigo canvas awning over the ramen front',
    family: 'utility',
    size: [AWNING_RAMEN.x1 - AWNING_RAMEN.x0 + 0.02, AWNING_TOP, 0.77],
    usedBy: ['shotengai'],
    surface: 'cloth',
    shadow: true,
    build: (b) => awning(b, AWNING_RAMEN.x1 - AWNING_RAMEN.x0, AWNING_RAMEN.z1 - AWNING_RAMEN.z0, AWNING_LOOK.ramen.cloth, AWNING_LOOK.ramen.stripe),
    colliders: () => awningCollider(AWNING_RAMEN.x1 - AWNING_RAMEN.x0, AWNING_RAMEN.z1 - AWNING_RAMEN.z0),
    // The valance is the region's wind mesh (`awningValance`); the prop studio shows it with the awning.
    studio: (b) => {
      for (const p of awningValance(AWNING_RAMEN.x1 - AWNING_RAMEN.x0, AWNING_RAMEN.z1 - AWNING_RAMEN.z0, AWNING_LOOK.ramen.cloth, AWNING_LOOK.ramen.stripe)) p.build(b);
    },
  }),
  def({
    id: 'sg_awning_tobacco',
    label: 'striped canvas awning over the tobacconist',
    family: 'utility',
    size: [AWNING_TOBACCO.x1 - AWNING_TOBACCO.x0 + 0.02, AWNING_TOP, 0.82],
    usedBy: ['shotengai'],
    surface: 'cloth',
    shadow: true,
    build: (b) => awning(b, AWNING_TOBACCO.x1 - AWNING_TOBACCO.x0, AWNING_TOBACCO.z1 - AWNING_TOBACCO.z0, AWNING_LOOK.tobacco.cloth, AWNING_LOOK.tobacco.stripe),
    colliders: () => awningCollider(AWNING_TOBACCO.x1 - AWNING_TOBACCO.x0, AWNING_TOBACCO.z1 - AWNING_TOBACCO.z0),
  }),
  def({
    id: 'sg_awning_pachinko',
    label: 'red canvas canopy over the pachinko doors',
    family: 'utility',
    size: [AWNING_PACHINKO.x1 - AWNING_PACHINKO.x0 + 0.03, AWNING_TOP, 0.87],
    usedBy: ['shotengai'],
    surface: 'cloth',
    shadow: true,
    build: (b) => {
      awning(b, AWNING_PACHINKO.x1 - AWNING_PACHINKO.x0, AWNING_PACHINKO.z1 - AWNING_PACHINKO.z0, AWNING_LOOK.pachinko.cloth, AWNING_LOOK.pachinko.stripe);
      pachinkoFringe(b, AWNING_PACHINKO.x1 - AWNING_PACHINKO.x0, AWNING_PACHINKO.z1 - AWNING_PACHINKO.z0);
    },
    colliders: () => awningCollider(AWNING_PACHINKO.x1 - AWNING_PACHINKO.x0, AWNING_PACHINKO.z1 - AWNING_PACHINKO.z0),
  }),
  def({ id: 'sg_cabinet', label: 'steel electrical cabinet under the cable tray', family: 'utility', size: [CABINET.x1 - CABINET.x0 + 0.03, CABINET.h, CABINET.z1 - CABINET.z0 + 0.03], usedBy: ['shotengai'], surface: 'metal', shadow: true, build: cabinet, colliders: () => [box([(CABINET.x1 - CABINET.x0) / 2, CABINET.h / 2, (CABINET.z1 - CABINET.z0) / 2], [0, CABINET.h / 2, 0])] }),
  def({ id: 'sg_koban_board', label: 'koban notice board with posters', family: 'utility', size: [0.84, 1.726, 0.083], usedBy: ['shotengai'], surface: 'metal', shadow: false, build: kobanBoard }),
  def({ id: 'sg_truss', label: 'arcade roof truss', family: 'utility', size: [0.12, 7.99, 8.43], usedBy: ['shotengai'], surface: 'metal', shadow: true, build: truss }),
  def({ id: 'sg_sodium_lamp', label: 'sodium pendant lamp', family: 'utility', size: [0.52, 3.1, 0.52], usedBy: ['shotengai'], surface: 'metal', shadow: false, build: sodiumLamp }),
  def({ id: 'sg_cables_west', label: 'overhead cable bundles (west half)', family: 'utility', size: [19.52, 3.61, 7.78], usedBy: ['shotengai'], surface: 'cloth', shadow: false, build: cablesWest }),
  def({ id: 'sg_junction_box', label: 'cable junction box on the north wall', family: 'utility', size: [0.28, 0.34, 0.12], usedBy: ['shotengai'], surface: 'metal', shadow: false, build: junctionBox }),
  def({ id: 'sg_cables_east', label: 'overhead cable runs (east half)', family: 'utility', size: [19.5, 3.41, 7.66], usedBy: ['shotengai'], surface: 'cloth', shadow: false, build: cablesEast }),
  def({ id: 'sg_can_crate', label: 'upturned wooden crate, a table for empty cans', family: 'container', size: [CAN_CRATE.w, CAN_CRATE.h, CAN_CRATE.d], usedBy: ['shotengai'], surface: 'wood', shadow: true, build: canCrate, colliders: () => [box([CAN_CRATE.w / 2, CAN_CRATE.h / 2, CAN_CRATE.d / 2], [0, CAN_CRATE.h / 2, 0])] }),
  def({ id: 'sg_crates', label: 'two stacked beer crates', family: 'container', size: [0.5, 0.62, 0.36], usedBy: ['shotengai'], surface: 'cloth', shadow: true, build: crateStack, colliders: () => [box([0.23, 0.31, 0.16], [0, 0.31, 0])] }),
];
