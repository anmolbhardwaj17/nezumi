import * as THREE from 'three';
import { def, type ColliderSpec, type PrefabDef } from '../../prefabs/library/types';
import type { PartBuilder, V3 } from '../../prefabs/parts';
import { dustPatch, underGap, wallFilm } from '../../prefabs/openings/kit';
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

/** A drink vending machine with a 9 cm slot under its kickplate into a 13 cm pocket (squeeze gap and hide spot). */
function vendingMachine(b: PartBuilder): void {
  const w = VENDING.w;
  const d = VENDING.d;
  const h = VENDING.h;
  const bb = VENDING.bodyBottom;
  const fz = d / 2;
  const sl = VENDING.slotW / 2;
  const plate = VENDING.plate;
  // Body: painted steel shell (tinted per machine through the batch tint), a darker top cap and side seams.
  b.box('enamel', 0xd8dde2, [w, h - bb, d], { at: [0, bb + (h - bb) / 2, 0] });
  // The cap stands 4 mm proud of the body's top (coplanar tops z-fought into stripes from above).
  b.box('paint', 0x23262b, [w + 0.006, 0.044, d + 0.006], { at: [0, h - 0.018, 0] });
  for (const s of [-1, 1]) b.box('enamel', 0xb8bec4, [0.012, h - bb - 0.06, 0.01], { at: [s * (w / 2 - 0.006), bb + (h - bb) / 2, fz + 0.002] });
  // The display window's frame (the region draws the lit bottles inside it), a smoked glass over it.
  const P = VENDING_PANEL;
  b.box('paint', 0x15181d, [P.w + 0.06, P.h + 0.06, 0.012], { at: [-0.06, P.y, fz - 0.004] });
  b.box('glass', 0x2a3a44, [P.w + 0.01, 0.012, 0.03], { at: [-0.06, P.y - P.h / 2 - 0.006, fz + 0.012] });
  // Button column with lit buttons, the coin slot and bill feeder, the change cup.
  b.box('paint', 0x1b1e24, [0.13, P.h, 0.02], { at: [w / 2 - 0.1, P.y, fz + 0.005] });
  for (let i = 0; i < 8; i++) b.box('glow', i % 3 === 0 ? 0xff6a3a : 0x3ab0ff, [0.03, 0.012, 0.006], { at: [w / 2 - 0.1, P.y + 0.4 - i * 0.07, fz + 0.017] });
  b.box('metal', 0xb8bcc4, [0.04, 0.07, 0.012], { at: [w / 2 - 0.1, 0.98, fz + 0.012] });
  b.box('paint', 0x0c0d10, [0.008, 0.04, 0.004], { at: [w / 2 - 0.1, 0.98, fz + 0.019] });
  b.box('metal', 0x9aa0a8, [0.08, 0.05, 0.02], { at: [w / 2 - 0.1, 0.84, fz + 0.012] });
  b.box('metal', 0x8a9098, [0.07, 0.05, 0.05], { at: [w / 2 - 0.1, 0.5, fz + 0.02] });
  b.box('paint', 0x0a0b0d, [0.05, 0.03, 0.03], { at: [w / 2 - 0.1, 0.51, fz + 0.03] });
  // Dispenser pocket at the bottom: a bezel, a dark pocket and a smoked push flap, a can lying inside.
  b.box('paint', 0x1b1e24, [0.62, 0.2, 0.03], { at: [-0.06, 0.32, fz + 0.005] });
  b.box('paint', 0x050608, [0.54, 0.13, 0.01], { at: [-0.06, 0.32, fz + 0.016] });
  b.box('glass', 0x2a3238, [0.55, 0.12, 0.006], { at: [-0.06, 0.335, fz + 0.026], rot: [-0.12, 0, 0] });
  b.box('metal', 0xc8ccd2, [0.6, 0.012, 0.035], { at: [-0.06, 0.226, fz + 0.022] });
  // Stickers, scuffs and grime: a wear film low on the front where shoes kick it.
  wallFilm(b, -0.04, 0.3, fz + 0.03, w * 0.8, 0.3, 0x4a4640);
  // Kickplate: panels left and right of the slot, a lintel over it, side plinths (front), the pocket behind.
  b.box('enamel', 0x15181b, [w / 2 - sl, bb, plate], { at: [-(w / 2 + sl) / 2, bb / 2, fz - plate / 2] });
  b.box('enamel', 0x15181b, [w / 2 - sl, bb, plate], { at: [(w / 2 + sl) / 2, bb / 2, fz - plate / 2] });
  b.box('enamel', 0x15181b, [VENDING.slotW, bb - VENDING.slotH, plate], { at: [0, VENDING.slotH + (bb - VENDING.slotH) / 2, fz - plate / 2] });
  for (const s of [-1, 1]) b.box('enamel', 0x2a2e32, [0.02, bb, d], { at: [s * (w / 2 - 0.01), bb / 2, 0] });
  b.box('enamel', 0x2a2e32, [w, bb, 0.02], { at: [0, bb / 2, -d / 2 + 0.01] });
  // Vent louvres in the kickplate either side of the slot (pressed slats), grime on the lower ones; a torn tab at the slot.
  for (const s of [-1, 1]) {
    const pw = w / 2 - sl - 0.03;
    const px = s * (sl + 0.015 + pw / 2);
    for (let k = 0; k < 12; k++) b.box('enamel', 0x4a5058, [pw, 0.006, 0.0012], { at: [px, 0.016 + k * 0.009, fz + 0.0025], rot: [-0.85, 0, 0] });
    wallFilm(b, px, 0.035, fz + 0.006, pw * 0.9, 0.05, 0x4a4238);
    b.box('enamel', 0x5a6068, [0.012, 0.005, 0.0015], { at: [s * (sl - 0.002), 0.05, fz + 0.004], rot: [0, s * 0.6, s * 0.35] });
  }
  dustPatch(b, 0.18, fz + 0.06, 0.08, 0.035, 9, 0x7a746a);
  // Under the machine: levelling feet, the compressor's coil and cord, dust bunnies and the lost coins every kid looks for.
  underGap(b, { w: w - 0.04, back: -d / 2 + 0.02, front: fz - plate - 0.005, h: bb - 0.004, coils: true, cable: true, coin: true, bunnies: 5, keepClear: [[-sl - 0.02, sl + 0.02]], seed: 191 });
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

/**
 * The tobacco machine (the yakuza drop): an older, shorter machine, dark teal enamel, a lit window of packs, and a steel
 * coin return cup low on its front ringed in teal (the objective accent; the region adds a teal pool of light).
 */
function tobaccoMachine(b: PartBuilder): void {
  const w = TOBACCO.w;
  const d = TOBACCO.d;
  const h = TOBACCO.h;
  const fz = d / 2;
  // P2-170: the machine stands with yaw PI (front to -z), which mirrors x: the front's layout is drawn with `sx` so the cup
  // lands at world x TOBACCO.x + cup.dx, where the drop, its anchor and the teal light are (it was 0.48 m west of them).
  const sx = -1;
  b.box('enamel', 0x3a5a5c, [w, h - 0.06, d], { at: [0, 0.06 + (h - 0.06) / 2, 0] });
  b.box('paint', 0x1a1e20, [w - 0.04, 0.06, d - 0.04], { at: [0, 0.03, 0] });
  // Rounded top cap.
  b.add('enamel', 0x2e4a4c, new THREE.CylinderGeometry(d / 2, d / 2, w, 16, 1, false, 0, Math.PI), { at: [0, h - 0.002, 0], rot: [0, 0, HALF_PI], scale: [0.35, 1, 1] });
  // Window of cigarette packs: three shelves of little boxes behind smoked glass, a dim backlight.
  const wy = 1.08;
  b.box('glow', 0x34403e, [w - 0.14, 0.42, 0.004], { at: [sx * -0.04, wy, fz - 0.03] });
  const packs = [0xe8e0d0, 0xc8281f, 0x2a62c8, 0xd8b04a, 0x1a1a1a, 0x5e7a4c, 0xe8e0d0, 0xff9e3d];
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 8; i++) {
      const x = sx * (-0.04 - (w - 0.2) / 2 + 0.035 + i * ((w - 0.22) / 7));
      b.box('paint', packs[(i * 3 + row) % packs.length] ?? 0xe8e0d0, [0.045, 0.07, 0.02], { at: [x, wy + 0.12 - row * 0.13, fz - 0.015] });
      b.box('paint', 0xe8e0d0, [0.045, 0.012, 0.004], { at: [x, wy + 0.07 - row * 0.13, fz - 0.003] });
    }
  }
  b.box('glass', 0x203034, [w - 0.12, 0.46, 0.006], { at: [sx * -0.04, wy, fz + 0.004] });
  b.box('paint', 0x15181b, [w - 0.1, 0.03, 0.03], { at: [sx * -0.04, wy + 0.245, fz + 0.005] });
  b.box('paint', 0x15181b, [w - 0.1, 0.03, 0.03], { at: [sx * -0.04, wy - 0.245, fz + 0.005] });
  // Selection buttons under the window, the coin slot on the right.
  for (let i = 0; i < 8; i++) b.box('glow', 0x2ee6d6, [0.028, 0.012, 0.006], { at: [sx * (-0.04 - (w - 0.2) / 2 + 0.035 + i * ((w - 0.22) / 7)), wy - 0.29, fz + 0.004] });
  b.box('metal', 0xb8bcc4, [0.06, 0.1, 0.014], { at: [sx * (w / 2 - 0.07), 0.86, fz + 0.007] });
  b.box('paint', 0x0c0d10, [0.008, 0.05, 0.004], { at: [sx * (w / 2 - 0.07), 0.87, fz + 0.015] });
  // Teal strip along the top of the front: the drop reads from far down the arcade.
  b.box('glow', 0x2ee6d6, [w - 0.06, 0.018, 0.008], { at: [0, h - 0.07, fz + 0.004] });
  // Product chute (mid height) with a steel flap.
  b.box('paint', 0x0a0b0d, [0.4, 0.1, 0.02], { at: [sx * -0.1, 0.5, fz + 0.002] });
  b.box('metal', 0x9aa0a8, [0.42, 0.012, 0.04], { at: [sx * -0.1, 0.445, fz + 0.015] });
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
}

/** Steel stand ashtray beside the tobacco machine: a can on a post with a dented lid; butts around its foot. */
function ashtray(b: PartBuilder): void {
  b.cyl('steel', 0xc8ccd2, 0.11, 0.11, 0.012, { at: [0, 0.006, 0] }, 18);
  b.cyl('steel', 0xb8bcc4, 0.025, 0.025, 0.42, { at: [0, 0.22, 0] }, 10);
  b.cyl('steel', 0xc8ccd2, 0.09, 0.08, 0.2, { at: [0, 0.52, 0] }, 18);
  b.cyl('paint', 0x15171a, 0.075, 0.075, 0.006, { at: [0, 0.622, 0] }, 16);
  for (let i = 0; i < 5; i++) b.cyl('paper', 0xe8e0d0, 0.0035, 0.0035, 0.025, { at: [Math.cos(i * 1.3) * 0.04, 0.63, Math.sin(i * 1.3) * 0.04], rot: [0.9, i, 0.4] }, 6);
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
function recycleBin(b: PartBuilder): void {
  const w = RECYCLE_BIN.x1 - RECYCLE_BIN.x0;
  const d = RECYCLE_BIN.z1 - RECYCLE_BIN.z0;
  const h = RECYCLE_BIN.h;
  b.box('enamel', 0x2a6a8a, [w, h - 0.01, d], { at: [0, (h - 0.01) / 2, 0] });
  b.box('steel', 0xc8ccd2, [w + 0.01, 0.012, d + 0.01], { at: [0, h - 0.006, 0] });
  b.cyl('paint', 0x050608, 0.045, 0.045, 0.004, { at: [0, h + 0.001, 0.06] }, 16);
  b.torus('steel', 0xd0d4da, 0.046, 0.004, { at: [0, h + 0.002, 0.06], rot: [HALF_PI, 0, 0] }, 5, 18);
  b.box('paint', 0xe8e0d0, [w - 0.06, 0.08, 0.002], { at: [0, h - 0.1, d / 2 + 0.001] });
  wallFilm(b, 0, 0.12, d / 2 + 0.002, w * 0.9, 0.16, 0x3a3430);
  for (let i = 0; i < 3; i++) b.cyl('metal', [0xd8433a, 0x3a9aa0, 0xe0a040][i] ?? 0xd8433a, 0.033, 0.033, 0.12, { at: [-0.12 + i * 0.1, 0.035, -d / 2 - 0.05], rot: [0, i, HALF_PI] }, 12);
}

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
function cablesWest(b: PartBuilder): void {
  for (const zs of [-1, 1]) {
    for (const [y, r, c] of [[3.35, 0.012, 0x15171c], [3.42, 0.008, 0x23252a], [3.5, 0.01, 0x101114]] as const) {
      const pts: V3[] = [];
      for (let x = 0.2; x <= 19.8; x += 0.5) {
        const k = ((x - 0.2) % 4) / 4;
        pts.push([x, y - 0.22 * Math.sin(Math.PI * k), zs * (SG.front - 0.08)]);
      }
      b.tube('rubber', c, pts, r, undefined, 5, 160);
    }
    for (let x = 0.2; x <= 20; x += 4) b.box('paint', 0x3a3e44, [0.04, 0.2, 0.06], { at: [x, 3.45, zs * (SG.front - 0.05)] });
  }
  // Two runs across the arcade (power to the roof lamps), and a junction box.
  b.tube('rubber', 0x15171c, [[9.6, 3.5, -3.82], [9.7, 3.1, -1.5], [9.75, 3.0, 0], [9.7, 3.1, 1.5], [9.6, 3.5, 3.82]], 0.009, undefined, 5, 40);
  b.tube('rubber', 0x23252a, [[16.2, 3.6, -3.82], [16.3, 3.25, -1.2], [16.3, 3.2, 1.2], [16.2, 3.6, 3.82]], 0.007, undefined, 5, 40);
  b.box('enamel', 0x6a7078, [0.28, 0.34, 0.12], { at: [3.0, 3.1, -SG.front + 0.06] });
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
function crateStack(b: PartBuilder): void {
  for (const [y, rot, col] of [[0, 0, 0xe0b020], [0.31, 0.08, 0xc8281f]] as const) {
    b.group({ at: [0, y, 0], rot: [0, rot, 0] }, () => {
      b.box('plastic', col, [0.46, 0.04, 0.32], { at: [0, 0.02, 0] });
      for (const s of [-1, 1]) {
        b.box('plastic', col, [0.46, 0.3, 0.02], { at: [0, 0.15, s * 0.15] });
        b.box('plastic', col, [0.02, 0.3, 0.32], { at: [s * 0.22, 0.15, 0] });
      }
      for (let i = 0; i < 4; i++) for (let k = 0; k < 2; k++) b.cyl('glass', 0x4a3010, 0.032, 0.032, 0.24, { at: [-0.15 + i * 0.1, 0.16, -0.07 + k * 0.14] }, 10);
    });
  }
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
  def({ id: 'sg_vending', label: 'drink vending machine with a 9 cm slot under it', family: 'furniture', size: [0.932, 1.837, 0.818], usedBy: ['shotengai'], surface: 'metal', shadow: true, build: vendingMachine, colliders: vendingColliders }),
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
  def({ id: 'sg_ashtray', label: 'steel stand ashtray', family: 'furniture', size: [0.22, 0.65, 0.22], usedBy: ['shotengai'], surface: 'metal', shadow: true, build: ashtray, colliders: () => [{ shape: 'cylinder', pos: [0, 0.31, 0], halfHeight: 0.31, radius: 0.09 }] }),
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
  def({ id: 'sg_recycle_bin', label: 'cans recycling bin', family: 'container', size: [0.45, 0.63, 0.503], usedBy: ['shotengai'], surface: 'metal', shadow: true, build: recycleBin, colliders: () => [box([(RECYCLE_BIN.x1 - RECYCLE_BIN.x0) / 2, RECYCLE_BIN.h / 2, (RECYCLE_BIN.z1 - RECYCLE_BIN.z0) / 2], [0, RECYCLE_BIN.h / 2, 0])] }),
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
  def({ id: 'sg_truss', label: 'arcade roof truss', family: 'utility', size: [0.12, 7.99, 8.43], usedBy: ['shotengai'], surface: 'metal', shadow: true, build: truss }),
  def({ id: 'sg_sodium_lamp', label: 'sodium pendant lamp', family: 'utility', size: [0.52, 3.1, 0.52], usedBy: ['shotengai'], surface: 'metal', shadow: false, build: sodiumLamp }),
  def({ id: 'sg_cables_west', label: 'overhead cable bundles (west half)', family: 'utility', size: [19.52, 3.61, 7.78], usedBy: ['shotengai'], surface: 'cloth', shadow: false, build: cablesWest }),
  def({ id: 'sg_cables_east', label: 'overhead cable runs (east half)', family: 'utility', size: [19.5, 3.41, 7.66], usedBy: ['shotengai'], surface: 'cloth', shadow: false, build: cablesEast }),
  def({ id: 'sg_can_crate', label: 'upturned wooden crate, a table for empty cans', family: 'container', size: [CAN_CRATE.w, CAN_CRATE.h, CAN_CRATE.d], usedBy: ['shotengai'], surface: 'wood', shadow: true, build: canCrate, colliders: () => [box([CAN_CRATE.w / 2, CAN_CRATE.h / 2, CAN_CRATE.d / 2], [0, CAN_CRATE.h / 2, 0])] }),
  def({ id: 'sg_crates', label: 'two stacked beer crates', family: 'container', size: [0.5, 0.62, 0.36], usedBy: ['shotengai'], surface: 'cloth', shadow: true, build: crateStack, colliders: () => [box([0.23, 0.31, 0.16], [0, 0.31, 0])] }),
];
