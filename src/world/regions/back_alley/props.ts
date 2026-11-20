import * as THREE from 'three';
import { def, type ColliderSpec, type PrefabDef } from '../../prefabs/library/types';
import type { PartBuilder, V3 } from '../../prefabs/parts';
import type { PropMatId } from '../../prefabs/propMats';
import { beerCrate } from '../../prefabs/library/containers';
import { dustPatch, wallFilm } from '../../prefabs/openings/kit';
import { ALLEY_DRESS_PREFABS } from './dressing';
import { AC1, AC2, AC_DEPTH, AC4, CLOTHES, CRATE_TOP, CRATES, JUNCTION_BOX, laundryAt, METER_BOX, ROOF_LADDER, TOWEL_AC4 } from './layout';

/**
 * Back alley only props (P2-022). Same rules as the shared library: real meters, parts merged per surface, registered on
 * the alley's PropKit (`kit.register(BACK_ALLEY_PREFABS)`). Wall props are built with the wall at z = 0 and their front
 * toward +z (a north wall prop is placed with yaw 0, a south wall one with yaw PI). The laundry is built in world
 * coordinates (placed at the origin), like the arcade's cable runs.
 */
const HALF_PI = Math.PI / 2;
const box = (half: V3, pos: V3): ColliderSpec => ({ shape: 'box', pos, half });

/**
 * An outdoor AC unit, `h` tall, its back on the wall (z 0) and its front (fan grille) toward +z: a cream steel housing, a
 * round fan behind a wire grille, the coil guard (fins behind a wire mesh) on the `coil` side, a green status LED, a
 * maker's label, the drain hose, grime and rust at the seams. P7-245: exported, the rooftops' route B unit is this build.
 */
export interface AcUnitOpts {
  blocks?: boolean;
  seed?: number;
  /** Housing depth (default `AC_DEPTH`). */
  depth?: number;
  /** The rust line's surface (default the rust texture; the rooftops have no texture budget for it: `paint`). */
  rust?: PropMatId;
  /** The grime film down the front (default on). */
  film?: boolean;
  /** Fewer triangles (two grille rings, coarser rounds): the rooftops' unit, seen from further off. */
  lite?: boolean;
}
export function acUnit(b: PartBuilder, h: number, coil: -1 | 1, o: AcUnitOpts = {}): void {
  const w = 0.8;
  const d = o.depth ?? AC_DEPTH;
  const y0 = o.blocks ? 0.1 : 0;
  const fz = d;
  const cx = y0 + h / 2;
  // Housing and its top (a lid 4 mm proud, sheet steel with a pressed rim), the seams.
  b.box('enamel', 0xd0ccbe, [w, h - 0.01, d - 0.004], { at: [0, cx - 0.005, d / 2] });
  b.box('enamel', 0xbab6a8, [w + 0.008, 0.012, d + 0.004], { at: [0, y0 + h - 0.006, d / 2] });
  b.box('enamel', 0x8a8678, [w - 0.02, 0.002, 0.012], { at: [0, y0 + h + 0.0005, d - 0.02] });
  for (const s of [-1, 1]) b.box('enamel', 0xa8a496, [0.008, h - 0.03, 0.006], { at: [s * (w / 2 - 0.004), cx, fz + 0.001] });
  // The fan: a dark round opening on the front's left two thirds, three blades, a wire grille of rings and bars.
  const fx = -coil * 0.12;
  const fr = Math.min(0.16, h * 0.36);
  const rs = o.lite ? 20 : 28;
  b.cyl('paint', 0x101214, fr, fr, 0.012, { at: [fx, cx, fz - 0.002], rot: [HALF_PI, 0, 0] }, rs);
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI * 2) / 3 + (o.seed ?? 0) * 0.7;
    b.box('paint', 0x3a3e42, [0.03, fr * 0.85, 0.004], { at: [fx + Math.sin(a) * fr * 0.45, cx + Math.cos(a) * fr * 0.45, fz - 0.01], rot: [0.3, 0, -a] });
  }
  b.cyl('paint', 0x2a2c30, 0.03, 0.03, 0.02, { at: [fx, cx, fz - 0.006], rot: [HALF_PI, 0, 0] }, 12);
  for (const r of o.lite ? [fr, fr * 0.55] : [fr, fr * 0.68, fr * 0.36]) b.torus('metal', 0x8a8e94, r, 0.0028, { at: [fx, cx, fz + 0.006] }, 4, rs);
  for (let k = -3; k <= 3; k++) b.box('metal', 0x8a8e94, [0.0035, fr * 2 * Math.sqrt(Math.max(0, 1 - (k / 3.6) ** 2)), 0.0035], { at: [fx + (k * fr) / 3.6, cx, fz + 0.007] });
  b.box('metal', 0x8a8e94, [fr * 2, 0.0035, 0.0035], { at: [fx, cx, fz + 0.008] });
  // The service panel on the right of the front (screws, the label, the green status LED).
  const px = coil * 0.27;
  b.box('enamel', 0xc4c0b2, [0.2, h * 0.7, 0.006], { at: [px, cx, fz + 0.003] });
  for (const sy of [-1, 1]) for (const sx of [-1, 1]) b.cyl('metal', 0x9a9a92, 0.005, 0.005, 0.004, { at: [px + sx * 0.085, cx + sy * h * 0.32, fz + 0.007], rot: [HALF_PI, 0, 0] }, 8);
  b.box('paper', 0xe8e0d0, [0.11, 0.06, 0.002], { at: [px, cx + h * 0.15, fz + 0.007] });
  b.box('paper', 0x2a62c8, [0.11, 0.012, 0.0022], { at: [px, cx + h * 0.15 + 0.025, fz + 0.0072] });
  b.box('glow', 0x3aff6a, [0.012, 0.008, 0.004], { at: [px + 0.06, cx - h * 0.2, fz + 0.007] });
  // The coil guard on the side: dark fins behind a wire mesh (the rat's claws hold it), the refrigerant valves.
  const sx = coil * (w / 2);
  b.box('paint', 0x2a2e30, [0.006, h - 0.05, d - 0.05], { at: [sx - coil * 0.002, cx, d / 2] });
  for (let k = 0; k < 14; k++) b.box('metal', 0x6a6e72, [0.002, h - 0.06, 0.0025], { at: [sx + coil * 0.002, cx, 0.035 + (k * (d - 0.07)) / 13] });
  for (let k = 0; k < 6; k++) b.box('metal', 0x8a8e94, [0.004, 0.003, d - 0.04], { at: [sx + coil * 0.005, y0 + 0.04 + (k * (h - 0.08)) / 5, d / 2] });
  for (let k = 0; k < 4; k++) b.box('metal', 0x8a8e94, [0.004, h - 0.04, 0.003], { at: [sx + coil * 0.005, cx, 0.03 + (k * (d - 0.06)) / 3] });
  for (const [vy, vz] of [[0.08, 0.06], [0.16, 0.06]] as const) b.cyl('metal', 0xb08040, 0.011, 0.011, 0.03, { at: [sx + coil * 0.015, y0 + vy, vz], rot: [0, 0, HALF_PI] }, 10);
  // The drain hose from the bottom corner, grime down the front, rust at the bottom seam.
  b.tube('rubber', 0x15171a, [[-coil * 0.3, y0 + 0.01, d * 0.6], [-coil * 0.32, y0 - 0.04, d * 0.7], [-coil * 0.33, y0 - 0.1, d * 0.62]], 0.006, undefined, 5, 10);
  if (o.film ?? true) wallFilm(b, 0, y0 + 0.08, fz + 0.008, w * 0.9, 0.12, 0x5a5040);
  b.box(o.rust ?? 'rust', 0x8a5a3a, [w - 0.04, 0.012, 0.004], { at: [0, y0 + 0.012, fz + 0.002] });
  if (o.blocks) {
    // Two concrete blocks under the floor unit, a puddle stain round them.
    for (const s of [-1, 1]) b.box('concrete', 0x9a948a, [0.16, 0.1, d - 0.02], { at: [s * 0.28, 0.05, d / 2] });
  }
}

const acCollider = (h: number, blocks = false): ColliderSpec[] => [box([0.4, (h + (blocks ? 0.1 : 0)) / 2, AC_DEPTH / 2], [0, (h + (blocks ? 0.1 : 0)) / 2, AC_DEPTH / 2])];

/** Three gas meters on a board with their pipes and a shut off valve (wall at z 0, the board's foot at y 0). */
function gasMeters(b: PartBuilder): void {
  b.box('paint', 0x3a3a34, [0.86, 0.5, 0.02], { at: [0, 0.25, 0.01] });
  for (let i = 0; i < 3; i++) {
    const x = -0.28 + i * 0.28;
    b.box('enamel', 0xd8d4c8, [0.2, 0.26, 0.14], { at: [x, 0.28, 0.09] });
    b.box('glass', 0x2a3a40, [0.13, 0.06, 0.004], { at: [x, 0.33, 0.162] });
    b.box('paint', 0x101214, [0.1, 0.02, 0.002], { at: [x, 0.33, 0.164] });
    b.box('paper', 0xe3b916, [0.06, 0.03, 0.002], { at: [x, 0.22, 0.161] });
    // In and out pipes down to the run, a red valve handle.
    for (const s of [-1, 1]) b.cyl('pipe', 0x8a8a7a, 0.012, 0.012, 0.16, { at: [x + s * 0.06, 0.08, 0.08] }, 10);
    b.box('paint', 0xc8281f, [0.05, 0.012, 0.012], { at: [x + 0.06, 0.06, 0.1] });
  }
  b.cyl('pipe', 0x8a8a7a, 0.014, 0.014, 0.86, { at: [0, 0.0, 0.08], rot: [0, 0, HALF_PI] }, 10);
  wallFilm(b, 0, 0.2, 0.022, 0.8, 0.3, 0x4a4238);
}

/** The steel meter box at the foot of the south wall (Route B's step off the gas pipe): door, louvres, padlock. */
function meterBox(b: PartBuilder): void {
  const w = METER_BOX.x1 - METER_BOX.x0;
  const h = METER_BOX.top;
  const d = METER_BOX.z1 - METER_BOX.z0;
  b.box('enamel', 0x8a9a8a, [w, h - 0.01, d], { at: [0, (h - 0.01) / 2, d / 2] });
  b.box('enamel', 0x7a8a7a, [w + 0.01, 0.012, d + 0.006], { at: [0, h - 0.006, d / 2] });
  b.box('enamel', 0x7e8e7e, [w - 0.06, h - 0.08, 0.006], { at: [0, h / 2, d + 0.003] });
  for (let k = 0; k < 5; k++) b.box('enamel', 0x5a6a5a, [w - 0.16, 0.006, 0.004], { at: [0, 0.07 + k * 0.03, d + 0.007], rot: [-0.6, 0, 0] });
  b.box('metal', 0xb8bcc4, [0.02, 0.04, 0.02], { at: [w / 2 - 0.06, h / 2, d + 0.012] });
  b.torus('metal', 0xc8a040, 0.012, 0.003, { at: [w / 2 - 0.06, h / 2 - 0.03, d + 0.02] }, 4, 12);
  b.box('rust', 0x7a4a2a, [w, 0.02, 0.006], { at: [0, 0.01, d + 0.003] });
  b.box('paper', 0xe8e0d0, [0.08, 0.05, 0.002], { at: [-w / 2 + 0.08, h - 0.06, d + 0.007] });
}

/** The police junction box: a grey steel box on the wall with a padlock, a blue tag on a wire, conduits up and down. */
function junctionBox(b: PartBuilder): void {
  const w = JUNCTION_BOX.x1 - JUNCTION_BOX.x0;
  const h = JUNCTION_BOX.y1 - JUNCTION_BOX.y0;
  const d = JUNCTION_BOX.d;
  b.box('enamel', 0x9aa0a4, [w, h, d - 0.01], { at: [0, h / 2, (d - 0.01) / 2] });
  b.box('enamel', 0x8a9094, [w - 0.03, h - 0.03, 0.008], { at: [0, h / 2, d - 0.006] });
  b.box('metal', 0xb8bcc4, [0.02, 0.06, 0.016], { at: [w / 2 - 0.04, h / 2, d + 0.004] });
  // Padlock, a blue tag hanging from it on a wire (the police installed it), a sticker.
  b.box('metal', 0xc8a040, [0.03, 0.035, 0.014], { at: [w / 2 - 0.04, h / 2 - 0.05, d + 0.008] });
  b.torus('metal', 0xc8ccd2, 0.011, 0.0025, { at: [w / 2 - 0.04, h / 2 - 0.025, d + 0.008] }, 4, 10);
  b.cyl('metal', 0x9a9a9a, 0.0012, 0.0012, 0.05, { at: [w / 2 - 0.04, h / 2 - 0.09, d + 0.01] }, 4);
  // P2B-022: a saturated police blue (the cold grade keeps it), a little larger so it reads from the floor.
  b.box('paint', 0x2a6cff, [0.04, 0.07, 0.002], { at: [w / 2 - 0.04, h / 2 - 0.145, d + 0.012], rot: [0, 0, 0.12] });
  b.box('paper', 0xe8e0d0, [0.012, 0.012, 0.0022], { at: [w / 2 - 0.044, h / 2 - 0.12, d + 0.0135] });
  // Conduits: grey pipes from the box down the wall to the floor and up to the cable run, a black cable off its side.
  b.cyl('paint', 0x8a9094, 0.016, 0.016, JUNCTION_BOX.y0, { at: [-w / 4, -JUNCTION_BOX.y0 / 2, 0.03] }, 10);
  b.cyl('paint', 0x8a9094, 0.016, 0.016, 1.3, { at: [w / 4, h + 0.65, 0.03] }, 10);
  b.tube('rubber', 0x15171a, [[-w / 2, h * 0.7, 0.05], [-w / 2 - 0.15, h * 0.6, 0.06], [-w / 2 - 0.35, h * 0.9, 0.04], [-w / 2 - 0.6, h + 0.4, 0.03]], 0.005, undefined, 5, 16);
  wallFilm(b, 0, 0.08, d + 0.002, w * 0.85, 0.12, 0x4a4840);
}

/**
 * Two columns of two beer crates (yellow and red plastic), the top crates full of empties, a flattened cardboard box laid
 * over the top (the cat's bed in M05; the rat walks on it). P7-300: each crate is the moulded `beerCrate` (framed walls
 * with open windows, handle slots, corner ribs, a rim lip, the divider grid), turned so its short end with the handle
 * slot faces the alley; the lower crates hold plain bottles (seen only through the windows), the top crates capped
 * empties standing level with the rim under the cardboard.
 */
function crateStack(b: PartBuilder): void {
  const cw = (CRATES.x1 - CRATES.x0) / 2;
  const d = CRATES.z1 - CRATES.z0;
  const h = CRATES.h;
  // P7-329: a worn ochre and a brick red (were 0xd09a1c and 0xb82a1c): still yellow and red, muted to the dim alley.
  const cols = [[0xb08c40, 0x9c3c30], [0x9c3c30, 0xb08c40]] as const;
  // Which of the 5 x 4 cells hold a bottle, per crate (a few gaps so the windows do not show a solid wall of glass).
  const full = [[0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 13, 14, 15, 16, 18, 19], [0, 1, 3, 4, 5, 6, 7, 9, 10, 12, 13, 14, 15, 17, 18, 19]] as const;
  for (let c = 0; c < 2; c++) {
    const x = -cw / 2 + c * cw;
    for (let r = 0; r < CRATES.rows; r++) {
      const col = cols[c]?.[r] ?? 0xb08c40;
      const top = r === CRATES.rows - 1;
      b.group({ at: [x, r * h, 0], rot: [0, HALF_PI + (c - 0.5) * 0.02 * (r + 1), 0] }, () => {
        beerCrate(b, { w: d - 0.012, d: cw - 0.014, h, color: col, bottles: full[(c + r) % 2] ?? [], plainBottles: !top });
        // The maker's sticker on the top band of the end that faces the alley (local +x is world -z), beside the handle slot.
        b.box('paper', 0xe0d8c4, [0.003, 0.026, 0.07], { at: [(d - 0.012) / 2 + 0.0015, h - 0.031, c ? -0.115 : 0.115], rot: [0.03 * (r - 0.5), 0, 0] });
      });
    }
  }
  // The flattened box over the top: two sheets, one turned a little, a fold and a strip of tape.
  const top = h * CRATES.rows;
  b.box('cardboard', 0xb89a70, [CRATES.x1 - CRATES.x0 - 0.06, 0.006, d - 0.04], { at: [-0.02, top + 0.003, 0], rot: [0, 0.04, 0] });
  b.box('cardboard', 0xa88a60, [0.34, 0.007, d - 0.08], { at: [0.16, top + 0.0035, 0.01], rot: [0, -0.08, 0] });
  b.box('paper', 0xc8b890, [0.05, 0.0075, d - 0.06], { at: [-0.08, top + 0.0037, 0] });
  dustPatch(b, 0, d / 2 + 0.05, 0.3, 0.06, 37, 0x4a4840);
}

/** The steel ladder up the north wall to the roof: two rails, rungs every 25 cm, stand off brackets, a safety cage up top. */
function roofLadder(b: PartBuilder): void {
  const w = ROOF_LADDER.w;
  const top = ROOF_LADDER.top;
  for (const s of [-1, 1]) {
    b.box('rust', 0x8a6a4a, [0.04, top, 0.02], { at: [s * (w / 2), top / 2, 0.16] });
    for (let y = 0.6; y < top; y += 1.6) b.box('rust', 0x7a5a3a, [0.03, 0.03, 0.16], { at: [s * (w / 2), y, 0.08] });
  }
  for (let y = 0.25; y < top - 0.05; y += 0.25) b.cyl('rust', 0x9a7a5a, 0.012, 0.012, w, { at: [0, y, 0.16], rot: [0, 0, HALF_PI] }, 8);
  for (let y = 2.4; y < top; y += 0.7) b.torus('rust', 0x7a5a3a, 0.36, 0.008, { at: [0, y, 0.2], rot: [HALF_PI, 0, 0], scale: [1, 0.8, 1] }, 4, 18);
}

/**
 * The kitchen's back door (wall at z 0): a steel door in a frame, a kick plate scuffed by crates, the exhaust fan's hood
 * over it with a grease run down the wall, a doorbell, a broom leaning by the frame.
 */
function kitchenDoor(b: PartBuilder): void {
  const w = 0.9;
  const h = 2.0;
  // P7-278 (environment audit): the door was a flat pale slab under the sodium lamp. Now a darker green grey steel door
  // set 1.5 cm back in a chamfered frame, two pressed panels (the lower one a louvred vent), a lever handle on a backplate
  // with its key cylinder, hinges, a closer, a scuffed kick plate with screws and rust, a rubber sweep, grime and a hand
  // grease patch round the handle, the steel plate the staff only sticker is on (`BACK_ALLEY_SIGNS`).
  const DOOR = 0x4e605a;
  const RIB = 0x5e726a;
  const f = 0.055;
  for (const s of [-1, 1]) b.bevelBox('enamel', 0x363e3c, [0.06, h + 0.06, 0.07], { axis: 'y', r: 0.01 }, { at: [s * (w / 2 + 0.03), (h + 0.06) / 2, 0.035] });
  b.bevelBox('enamel', 0x363e3c, [w + 0.12, 0.06, 0.07], { axis: 'x', r: 0.01 }, { at: [0, h + 0.03, 0.035] });
  b.bevelBox('enamel', DOOR, [w, h, 0.04], { axis: 'z', r: 0.005 }, { at: [0, h / 2, 0.035] });
  // Pressed panels: a raised rim round each (lighter on top and left where the lamp catches it, darker under and right).
  const panel = (y0: number, y1: number): void => {
    const pw = w - 0.16;
    b.box('enamel', RIB, [pw, 0.016, 0.006], { at: [0, y1, f + 0.003] });
    b.box('enamel', 0x3e4e48, [pw, 0.016, 0.006], { at: [0, y0, f + 0.003] });
    b.box('enamel', RIB, [0.016, y1 - y0, 0.006], { at: [-pw / 2, (y0 + y1) / 2, f + 0.003] });
    b.box('enamel', 0x3e4e48, [0.016, y1 - y0, 0.006], { at: [pw / 2, (y0 + y1) / 2, f + 0.003] });
  };
  panel(1.08, 1.86);
  panel(0.3, 0.92);
  // The lower panel's louvred vent (the kitchen breathes through it): dark behind, seven slanted slats, a frame.
  b.box('paint', 0x0c0d0e, [0.46, 0.24, 0.002], { at: [0, 0.6, f + 0.001] });
  for (let k = 0; k < 7; k++) b.box('enamel', 0x5a6c64, [0.46, 0.028, 0.004], { at: [0, 0.505 + k * 0.032, f + 0.006], rot: [-0.7, 0, 0] });
  for (const y of [0.475, 0.725]) b.box('enamel', RIB, [0.5, 0.014, 0.012], { at: [0, y, f + 0.006] });
  for (const s of [-1, 1]) b.box('enamel', RIB, [0.014, 0.26, 0.012], { at: [s * 0.243, 0.6, f + 0.006] });
  // Kick plate: brushed steel, four screws, grime from crates and boots, rust blooming at its lower corners.
  b.box('metal', 0x9ca0a6, [w - 0.06, 0.2, 0.003], { at: [0, 0.12, f + 0.0015] });
  for (const sx of [-1, 1]) for (const y of [0.04, 0.2]) b.cyl('metal', 0x6a6e72, 0.006, 0.006, 0.004, { at: [sx * (w / 2 - 0.06), y, f + 0.004], rot: [HALF_PI, 0, 0] }, 6);
  wallFilm(b, -0.12, 0.1, f + 0.0032, 0.3, 0.12, 0x2a2622, 0.1);
  wallFilm(b, 0.2, 0.14, f + 0.0032, 0.2, 0.08, 0x2a2622, -0.15);
  for (const s of [-1, 1]) b.box('rust', 0x7a4a2a, [0.07, 0.045, 0.002], { at: [s * (w / 2 - 0.07), 0.04, f + 0.004] });
  b.box('rubber', 0x15171a, [w - 0.02, 0.014, 0.012], { at: [0, 0.007, f + 0.002] });
  // The lever handle on the latch side: backplate, rose, stem, the lever pointing at the hinges with a down turned end,
  // the brass key cylinder under it; hand grease round it.
  const hx = w / 2 - 0.09;
  b.bevelBox('enamel', 0x2e3432, [0.05, 0.22, 0.006], { axis: 'y', r: 0.008 }, { at: [hx, 0.95, f + 0.003] });
  b.cyl('metal', 0xc8ccd2, 0.024, 0.024, 0.012, { at: [hx, 1.0, f + 0.012], rot: [HALF_PI, 0, 0] }, 14);
  b.cyl('metal', 0xc8ccd2, 0.008, 0.008, 0.04, { at: [hx, 1.0, f + 0.03], rot: [HALF_PI, 0, 0] }, 8);
  b.bevelBox('metal', 0xd4d8de, [0.13, 0.02, 0.018], { axis: 'x', r: 0.006 }, { at: [hx - 0.06, 1.0, f + 0.05] });
  b.bevelBox('metal', 0xd4d8de, [0.018, 0.034, 0.018], { axis: 'y', r: 0.006 }, { at: [hx - 0.125, 0.99, f + 0.05] });
  b.cyl('metal', 0xc8a040, 0.013, 0.013, 0.01, { at: [hx, 0.88, f + 0.009], rot: [HALF_PI, 0, 0] }, 12);
  b.box('paint', 0x0c0d0e, [0.003, 0.012, 0.001], { at: [hx, 0.88, f + 0.0145] });
  wallFilm(b, hx - 0.03, 1.0, f + 0.004, 0.16, 0.24, 0x2a2620);
  // Hinges on the -x edge (a rust run under the lowest), the closer along the top, the sticker's steel plate.
  for (const y of [0.25, 1.0, 1.75]) b.cyl('metal', 0x5a5e62, 0.012, 0.012, 0.1, { at: [-w / 2 + 0.004, y, f - 0.004] }, 8);
  b.box('rust', 0x8a5a3a, [0.016, 0.18, 0.002], { at: [-w / 2 + 0.03, 0.12, f + 0.004] });
  b.box('enamel', 0x2e3236, [0.3, 0.05, 0.05], { at: [-0.2, h - 0.08, f + 0.025] });
  b.box('enamel', 0x2e3236, [0.26, 0.016, 0.016], { at: [-0.02, h - 0.05, f + 0.045] });
  b.box('metal', 0xa8acb2, [0.56, 0.11, 0.002], { at: [0, 1.32, f + 0.001] });
  for (const sx of [-1, 1]) b.cyl('metal', 0x6a6e72, 0.004, 0.004, 0.003, { at: [sx * 0.265, 1.32, f + 0.002], rot: [HALF_PI, 0, 0] }, 6);
  wallFilm(b, 0, 0.42, f + 0.004, w * 0.9, 0.5, 0x2a2620);
  // P7-317: the lower face under the louvre was one even teal slab at the rat's eye. A dent patched with two short strips of
  // old grey cloth tape (grime over them), soft black boot scuffs over the kick plate where the door is kicked open with full
  // hands, and rust bleeding from the louvre frame's lower corners.
  wallFilm(b, -0.17, 0.355, f + 0.0034, 0.22, 0.13, 0x1a1e1c, 0.2);
  b.box('cloth', 0x5c605a, [0.2, 0.044, 0.0012], { at: [-0.17, 0.36, f + 0.0056], rot: [0, 0, 0.07] });
  b.box('cloth', 0x52564f, [0.13, 0.042, 0.0012], { at: [-0.19, 0.35, f + 0.0068], rot: [0, 0, -0.55] });
  wallFilm(b, -0.17, 0.355, f + 0.0076, 0.24, 0.1, 0x2a2622, 0.1);
  for (const [x, y, sw, sh, r] of [[0.06, 0.26, 0.2, 0.05, 0.2], [0.24, 0.27, 0.12, 0.045, -0.3], [-0.07, 0.25, 0.14, 0.04, -0.08]] as const) {
    wallFilm(b, x, y, f + 0.0034, sw, sh, 0x0e0d0c, r);
  }
  for (const s of [-1, 1]) wallFilm(b, s * 0.232, 0.42, f + 0.0034, 0.035, 0.11, 0x5a3420);
  // The threshold plate in front of the door's foot.
  b.box('metal', 0x8a8e94, [w + 0.06, 0.008, 0.06], { at: [0, 0.004, f + 0.025] });
  // The exhaust hood over the door: a steel box with a louvred face, the grease streak under it.
  b.box('enamel', 0x8a8e94, [0.5, 0.3, 0.3], { at: [0.0, h + 0.55, 0.15] });
  for (let k = 0; k < 5; k++) b.box('enamel', 0x5a5e64, [0.44, 0.012, 0.004], { at: [0, h + 0.44 + k * 0.05, 0.302], rot: [-0.5, 0, 0] });
  b.box('paint', 0x2a1e12, [0.12, 0.5, 0.002], { at: [0.08, h + 0.15, 0.001] });
  // A bell push (under the kitchen's name plate) and the broom against the frame.
  b.box('plastic', 0xe8e0d0, [0.04, 0.06, 0.02], { at: [w / 2 + 0.13, 0.98, 0.01] });
  b.cyl('plastic', 0xc8281f, 0.009, 0.009, 0.006, { at: [w / 2 + 0.13, 0.985, 0.022], rot: [HALF_PI, 0, 0] }, 10);
  b.group({ at: [-w / 2 - 0.16, 0, 0.12], rot: [0.18, 0, 0.05] }, () => {
    b.cyl('wood', 0xc8a070, 0.011, 0.011, 1.15, { at: [0, 0.6, 0] }, 8);
    b.box('plastic', 0x2a5a8a, [0.25, 0.05, 0.05], { at: [0, 0.06, 0] });
    for (let k = 0; k < 8; k++) b.box('plastic', 0xc8b878, [0.012, 0.06, 0.03], { at: [-0.11 + k * 0.031, 0.02, 0] });
  });
}

/**
 * The arcade's back door in the west wall (wall at z 0): a steel door ajar in a chamfered steel frame, the warm light of
 * the passage behind it with the reveals in shadow, a threshold plate. P7-245 (P7-234 audit row 14): the door has a
 * kick plate, a pull handle on stand offs, three hinges, a closer arm, a worn sticker and rust at its foot and hinges.
 */
function arcadeDoor(b: PartBuilder): void {
  const w = 0.9;
  const h = 2.0;
  const frame = 0x3e444a;
  // The frame: two jambs and a header, 7 cm deep, chamfered.
  for (const s of [-1, 1]) b.bevelBox('enamel', frame, [0.06, h + 0.06, 0.07], { axis: 'y', r: 0.01 }, { at: [s * (w / 2 + 0.03), (h + 0.06) / 2, 0.035] });
  b.bevelBox('enamel', frame, [w, 0.06, 0.07], { axis: 'x', r: 0.01 }, { at: [0, h + 0.03, 0.035] });
  // The passage behind (lit), the reveals' shadow down both sides and over the top, the threshold plate.
  b.box('glow', 0x9a5a28, [w, h, 0.002], { at: [0, h / 2, 0.001] });
  for (const s of [-1, 1]) b.box('paint', 0x1a1410, [0.07, h, 0.002], { at: [s * (w / 2 - 0.035), h / 2, 0.0025] });
  b.box('paint', 0x1a1410, [w - 0.14, 0.06, 0.002], { at: [0, h - 0.03, 0.0025] });
  b.box('metal', 0xa8acb2, [w + 0.06, 0.016, 0.09], { at: [0, 0.008, 0.045] });
  // The door, swung 34 degrees out into the alley about its hinges on the +x jamb.
  b.group({ at: [w / 2 - 0.01, 0, 0.07], rot: [0, 0.6, 0] }, () => {
    const dw = w - 0.03;
    const t = 0.045;
    const cx = -dw / 2;
    b.bevelBox('enamel', 0x6a7278, [dw, h - 0.02, t], { axis: 'z', r: 0.006 }, { at: [cx, h / 2, t / 2] });
    const f = t + 0.0015;
    // Kick plate, scuffed by crates; a pull handle on two stand offs near the free edge.
    b.box('enamel', 0xa4aab0, [dw - 0.06, 0.24, 0.003], { at: [cx, 0.14, f] });
    const hx = -dw + 0.08;
    b.cyl('metal', 0xc8ccd2, 0.012, 0.012, 0.3, { at: [hx, 1.05, f + 0.05] }, 8);
    for (const y of [0.92, 1.18]) b.box('metal', 0xa8acb2, [0.02, 0.02, 0.05], { at: [hx, y, f + 0.025] });
    // Three hinges on the hinge edge, a rust streak under the lowest, the closer arm along the top.
    for (const y of [0.25, 1.0, 1.75]) b.cyl('metal', 0x8a8e94, 0.012, 0.012, 0.1, { at: [0.004, y, t / 2] }, 5);
    b.box('rust', 0x8a5a3a, [0.016, 0.22, 0.002], { at: [-0.02, 0.1, f] });
    b.box('enamel', 0x2e3236, [0.32, 0.03, 0.03], { at: [-0.2, h - 0.06, f + 0.015] });
    // A worn sticker (white with a red band) and rust blooming up from the foot under the kick plate's corners.
    b.box('paper', 0xe0dace, [0.12, 0.08, 0.002], { at: [cx + 0.12, 1.5, f] });
    b.box('paper', 0xc8281f, [0.12, 0.02, 0.0022], { at: [cx + 0.12, 1.52, f + 0.0002] });
    for (const x of [-dw + 0.05, -0.06]) b.box('rust', 0x7a4a2a, [0.06, 0.05, 0.002], { at: [x, 0.04, f + 0.002] });
  });
  b.box('paper', 0xe8e0d0, [0.2, 0.28, 0.002], { at: [-w / 2 - 0.22, 1.4, 0.002] });
}

/** A rusty downpipe from the roof gutter to the floor (wall at z 0), its brackets and a splashed shoe at the foot. */
function downpipe(b: PartBuilder, h: number): void {
  b.cyl('pipe', 0x7a6a5a, 0.035, 0.035, h, { at: [0, h / 2 + 0.06, 0.06] }, 12);
  for (let y = 0.8; y < h; y += 1.5) b.torus('rust', 0x5a4a3a, 0.038, 0.006, { at: [0, y, 0.06], rot: [HALF_PI, 0, 0] }, 4, 14);
  b.add('pipe', 0x7a6a5a, new THREE.CylinderGeometry(0.035, 0.04, 0.14, 12), { at: [0, 0.07, 0.1], rot: [0.9, 0, 0] });
}

/** A clothes peg (two little sticks on the rope). */
function peg(b: PartBuilder, p: V3, color: number): void {
  for (const s of [-1, 1]) b.box('plastic', color, [0.006, 0.05, 0.012], { at: [p[0] + s * 0.004, p[1] - 0.012, p[2]] });
}

/** One piece of laundry on the line (P2B-027: it sways in the wind, so the region builds it into its wind mesh). */
export interface LaundryPiece {
  id: string;
  kind: (typeof CLOTHES)[number]['kind'];
  /** Where it is pegged (the top middle, world). */
  pivot: V3;
  /** The cloth's normal (world, unit): the way it swings. */
  normal: V3;
  build: (b: PartBuilder) => void;
}

/** The laundry hanging under the rope, in world coordinates: shirts, towels, trousers and socks, square to the line. */
export function laundryPieces(): LaundryPiece[] {
  const a0 = laundryAt(0);
  const a1 = laundryAt(1);
  const yaw = Math.atan2(a1[0] - a0[0], a1[2] - a0[2]);
  const ry = yaw - HALF_PI;
  return CLOTHES.map((c, i) => {
    const p = laundryAt(c.u);
    // Hung from the rope's underside, flat in the vertical plane along the line.
    const top = p[1] - 0.012;
    return {
      id: `laundry_${i}_${c.kind}`,
      kind: c.kind,
      pivot: [p[0], top, p[2]] as V3,
      normal: [Math.sin(ry), 0, Math.cos(ry)] as V3,
      build: (b: PartBuilder) =>
        b.group({ at: [p[0], top, p[2]], rot: [0, ry, 0] }, () => {
          const sway = (i % 2 ? 1 : -1) * 0.04;
          if (c.kind === 'towel') {
            b.box('cloth', c.color, [0.32, c.drop, 0.008], { at: [0, -c.drop / 2, 0], rot: [sway, 0, 0] });
            b.box('cloth', 0xe8e0d0, [0.32, 0.02, 0.009], { at: [0, -c.drop + 0.04, Math.sin(sway) * c.drop] });
          } else if (c.kind === 'shirt' || c.kind === 'tshirt') {
            const w = c.kind === 'shirt' ? 0.42 : 0.38;
            b.box('cloth', c.color, [w * 0.62, c.drop, 0.01], { at: [0, -c.drop / 2, 0], rot: [sway, 0, 0] });
            for (const s of [-1, 1]) b.box('cloth', c.color, [w * 0.24, c.kind === 'shirt' ? c.drop * 0.8 : 0.14, 0.009], { at: [s * w * 0.38, c.kind === 'shirt' ? -c.drop * 0.42 : -0.08, 0], rot: [sway, 0, s * 0.12] });
            if (c.kind === 'shirt') {
              for (let k = 0; k < 4; k++) b.sphere('cloth', 0xe8e0d0, 0.005, { at: [0, -0.06 - k * 0.1, 0.007] }, 6);
              // The collar folded over the peg line, a breast pocket, the placket seam.
              b.box('cloth', 0x4a6a88, [w * 0.4, 0.035, 0.012], { at: [0, -0.02, 0.002] });
              b.box('cloth', 0x5a7a98, [0.07, 0.07, 0.012], { at: [w * 0.15, -0.14, 0.003] });
              b.box('cloth', 0x5a7a98, [0.008, c.drop - 0.05, 0.0115], { at: [0.012, -c.drop / 2 - 0.02, 0.001] });
            } else {
              // A faded print on the T-shirt's chest and its ribbed collar.
              b.box('cloth', 0xe8d8b0, [0.1, 0.08, 0.0115], { at: [0, -0.14, 0.001] });
              b.box('cloth', 0x9a2a1e, [0.1, 0.02, 0.012], { at: [0, -0.015, 0.002] });
            }
          } else if (c.kind === 'trousers') {
            for (const s of [-1, 1]) b.box('cloth', c.color, [0.14, c.drop, 0.012], { at: [s * 0.075, -c.drop / 2, 0], rot: [sway, 0, s * 0.05] });
            b.box('cloth', c.color, [0.3, 0.1, 0.013], { at: [0, -0.05, 0] });
            b.box('cloth', 0x2a2420, [0.3, 0.025, 0.014], { at: [0, -0.02, 0.001] });
          } else {
            for (const s of [-1, 1]) {
              b.box('cloth', c.color, [0.05, c.drop, 0.012], { at: [s * 0.05, -c.drop / 2, 0] });
              b.box('cloth', c.color, [0.08, 0.04, 0.012], { at: [s * 0.05 + s * 0.02, -c.drop + 0.02, 0] });
            }
          }
        }),
    };
  });
}

/**
 * The fixed part of the laundry in world coordinates (placed at the origin): the pegs on the rope over each piece's
 * corners, the tie loops, and the bath towel hung over AC4's east side from the line's tie (the rat climbs it, so it never
 * moves). The pieces themselves sway in the wind (`laundryPieces`, built by the region).
 */
function laundry(b: PartBuilder): void {
  const a0 = laundryAt(0);
  const a1 = laundryAt(1);
  const yaw = Math.atan2(a1[0] - a0[0], a1[2] - a0[2]);
  const pegCols = [0x3ab0ff, 0xff6a3a, 0xe8e0d0, 0x5ac85a];
  CLOTHES.forEach((c, i) => {
    const p = laundryAt(c.u);
    // Pegs on the rope over each piece's corners.
    const half = c.kind === 'socks' ? 0.06 : 0.14;
    const dx = Math.sin(yaw);
    const dz = Math.cos(yaw);
    for (const s of [-1, 1]) peg(b, [p[0] + dx * half * s, p[1] + 0.004, p[2] + dz * half * s], pegCols[(i + (s > 0 ? 1 : 0)) % pegCols.length] ?? 0xe8e0d0);
  });
  // Tie loops: the rope's ends knotted round the AC brackets (a few turns of cord).
  for (const p of [a0, a1]) for (let k = 0; k < 3; k++) b.torus('cloth', 0xc9b088, 0.02, 0.004, { at: [p[0], p[1] - 0.01, p[2] + (p[2] < 0 ? -0.02 : 0.02)], rot: [0, k * 0.6, HALF_PI] }, 4, 12);
  // The bath towel hung over AC4's east side from the tie (the rat climbs it from the crates): over the top, down the side.
  const tx = TOWEL_AC4.x;
  const tz = TOWEL_AC4.z;
  const top = AC4.y1;
  b.box('cloth', TOWEL_AC4.color, [0.1, 0.008, TOWEL_AC4.w], { at: [tx - 0.05, top + 0.005, tz] });
  b.box('cloth', TOWEL_AC4.color, [0.008, top - CRATE_TOP - 0.01, TOWEL_AC4.w], { at: [tx + 0.006, (top + CRATE_TOP) / 2 + 0.005, tz] });
  for (const s of [-1, 1]) b.box('cloth', 0xe8e0d0, [0.009, 0.02, TOWEL_AC4.w], { at: [tx + 0.007, top - 0.08 + s * 0.02 - 0.02, tz] });
  peg(b, [tx - 0.02, top + 0.03, tz - 0.08], 0x3ab0ff);
  peg(b, [tx - 0.02, top + 0.03, tz + 0.08], 0xff6a3a);
}

/**
 * P3-029: an empty yellow beer crate lying on its side against a wall, its open top toward +z (M16's pup nest 3 is inside):
 * the bottom (now the back), the two long sides (now the floor and the roof), the short sides with their hand holes, a
 * pressed rim round the open face, the stubs of the bottle dividers at the back. 0.4 m long, 0.3 m tall, 0.25 m deep.
 */
export const CRATE_SIDE = { w: 0.4, h: 0.3, d: 0.25, wall: 0.012 } as const;
function crateSide(b: PartBuilder): void {
  const { w, h, d } = CRATE_SIDE;
  // P7-245 (P7-234 audit row 14): the moulded beer crate (`beerCrate`), empty, tipped onto its side: its depth stands up
  // (0.3 m), its height lies toward the open face (+z), only short stubs of the divider grid at the back.
  b.group({ at: [0, h / 2, -d / 2], rot: [HALF_PI, 0, 0] }, () => beerCrate(b, { w, d: h, h: d, color: 0xb89a48, bottles: [], dividers: 0.2 }));
  // A worn sticker on the outside of the bottom (now the back).
  b.box('paper', 0xe8e0d0, [0.07, 0.05, 0.002], { at: [0.1, h * 0.55, -d / 2 - 0.001] });
}

/**
 * P4-026 (past era): an old galvanised dustbin, the kind every back door had thirty years ago: a ribbed grey steel can, a
 * domed lid with a bar handle, two side handles, a dent and a rust ring at its foot.
 */
function galvBin(b: PartBuilder): void {
  const r = 0.22;
  const h = 0.6;
  b.cyl('enamel', 0x9a9e9c, r, r * 0.92, h, { at: [0, h / 2, 0] }, 20);
  // Pressed ribs round the can and the rolled rim.
  for (const y of [0.12, 0.3, 0.48]) b.torus('enamel', 0x8a8e8c, r + 0.002, 0.007, { at: [0, y, 0], rot: [HALF_PI, 0, 0] }, 5, 24);
  b.torus('enamel', 0xa8aca8, r + 0.004, 0.009, { at: [0, h - 0.004, 0], rot: [HALF_PI, 0, 0] }, 5, 24);
  // A rust ring on the foot where it stands in the wet, and a dark dent on its alley side.
  b.cyl('rust', 0x7a5a3a, r * 0.93, r * 0.94, 0.03, { at: [0, 0.015, 0] }, 20);
  b.sphere('enamel', 0x6c706e, 0.06, { at: [0.08, 0.36, r * 0.86], scale: [1.2, 0.8, 0.25] }, 8);
  // The lid: a flat ring, a low dome and a bar handle on two posts.
  b.cyl('enamel', 0x8e9290, r + 0.016, r + 0.016, 0.018, { at: [0, h + 0.009, 0] }, 20);
  b.sphere('enamel', 0x9a9e9c, r, { at: [0, h + 0.016, 0], scale: [1, 0.2, 1] }, 16);
  for (const s of [-1, 1]) b.box('enamel', 0x6c706e, [0.012, 0.03, 0.012], { at: [s * 0.045, h + 0.07, 0] });
  b.box('enamel', 0x7c807e, [0.11, 0.014, 0.016], { at: [0, h + 0.088, 0] });
  // Side handles.
  for (const s of [-1, 1]) b.torus('enamel', 0x6c706e, 0.032, 0.006, { at: [s * (r + 0.004), h - 0.1, 0], rot: [0, HALF_PI, 0] }, 5, 10);
}

/**
 * P4-026 (past era): the apartment's wall vent as it was before Denki broke it open: a steel frame on the wall (z 0, front
 * +z) with four louvres tipped down, a dark duct behind them, four screws, a little rust under its sill. Sits where the
 * broken vent will be (`VENT`), over the old AC pad.
 */
function ventLouvre(b: PartBuilder): void {
  const w = 0.24;
  const h = 0.16;
  const cy = 0.14;
  b.box('paint', 0x141414, [w - 0.03, h - 0.03, 0.004], { at: [0, cy, 0.004] });
  for (const [sx, sy, x, y] of [[w, 0.02, 0, cy + h / 2 - 0.01], [w, 0.02, 0, cy - h / 2 + 0.01], [0.02, h, -w / 2 + 0.01, cy], [0.02, h, w / 2 - 0.01, cy]] as const) b.box('enamel', 0xb0aca0, [sx, sy, 0.024], { at: [x, y, 0.012] });
  for (let k = 0; k < 4; k++) b.box('enamel', 0xa09c90, [w - 0.04, 0.005, 0.03], { at: [0, cy - 0.045 + k * 0.03, 0.014], rot: [0.62, 0, 0] });
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.cyl('steel', 0x5a5650, 0.004, 0.004, 0.004, { at: [sx * (w / 2 - 0.01), cy + sy * (h / 2 - 0.01), 0.025], rot: [HALF_PI, 0, 0] }, 6);
  b.box('rust', 0x6a4a30, [0.05, 0.05, 0.001], { at: [0.03, cy - h / 2 - 0.025, 0.0006] });
}

/** Size of the world coordinates laundry (measured; the size test keeps it in step). */
const LAUNDRY_SIZE: V3 = [4.336, 1.443, 2.985];

export const BACK_ALLEY_PREFABS: readonly PrefabDef[] = [
  def({ id: 'ba_ac_floor', label: 'outdoor AC unit on concrete blocks, coil guard on its west side', family: 'utility', size: [0.834, AC1.y1, 0.344], usedBy: ['back_alley'], surface: 'metal', shadow: true, build: (b) => acUnit(b, AC1.y1 - AC1.y0, -1, { blocks: true, seed: 1 }), colliders: () => acCollider(AC1.y1 - AC1.y0, true) }),
  def({ id: 'ba_ac_wall_w', label: 'outdoor AC unit for a wall bracket, coil guard on its local -x side', family: 'utility', size: [0.834, AC2.y1 - AC2.y0, 0.343], usedBy: ['back_alley'], surface: 'metal', shadow: true, build: (b) => acUnit(b, AC2.y1 - AC2.y0, -1, { seed: 2 }), colliders: () => acCollider(AC2.y1 - AC2.y0) }),
  def({ id: 'ba_ac_wall_e', label: 'outdoor AC unit for a wall bracket, coil guard on its local +x side', family: 'utility', size: [0.834, AC4.y1 - AC4.y0, 0.343], usedBy: ['back_alley'], surface: 'metal', shadow: true, build: (b) => acUnit(b, AC4.y1 - AC4.y0, 1, { seed: 3 }), colliders: () => acCollider(AC4.y1 - AC4.y0) }),
  def({ id: 'ba_gas_meters', label: 'three gas meters on a board with their pipes', family: 'utility', size: [0.86, 0.5, 0.165], usedBy: ['back_alley'], surface: 'metal', shadow: false, build: gasMeters }),
  def({ id: 'ba_meter_box', label: 'low steel meter box at the foot of a wall', family: 'utility', size: [0.51, METER_BOX.top, 0.346], usedBy: ['back_alley'], surface: 'metal', shadow: true, build: meterBox, colliders: () => [box([(METER_BOX.x1 - METER_BOX.x0) / 2, METER_BOX.top / 2, (METER_BOX.z1 - METER_BOX.z0) / 2], [0, METER_BOX.top / 2, (METER_BOX.z1 - METER_BOX.z0) / 2])] }),
  def({ id: 'ba_junction_box', label: 'police junction box with a blue tag', family: 'utility', size: [1.104, 1.9, 0.195], usedBy: ['back_alley'], surface: 'metal', shadow: false, build: junctionBox, colliders: () => [box([(JUNCTION_BOX.x1 - JUNCTION_BOX.x0) / 2, (JUNCTION_BOX.y1 - JUNCTION_BOX.y0) / 2, JUNCTION_BOX.d / 2], [0, (JUNCTION_BOX.y1 - JUNCTION_BOX.y0) / 2, JUNCTION_BOX.d / 2])] }),
  def({
    id: 'ba_crates',
    label: 'beer crate stack, two by two',
    family: 'container',
    size: [0.796, CRATES.h * CRATES.rows, 0.574],
    usedBy: ['back_alley'],
    // Plastic crates: duller than tile under the paws (wood is the closest surface).
    surface: 'wood',
    shadow: true,
    build: crateStack,
    colliders: () => [box([(CRATES.x1 - CRATES.x0) / 2, CRATE_TOP / 2, (CRATES.z1 - CRATES.z0) / 2], [0, CRATE_TOP / 2, 0])],
  }),
  def({ id: 'ba_roof_ladder', label: 'steel ladder up the wall to the roof', family: 'utility', size: [0.736, ROOF_LADDER.top, 0.58], usedBy: ['back_alley'], surface: 'metal', shadow: false, build: roofLadder }),
  def({ id: 'ba_kitchen_door', label: 'kitchen back door, exhaust hood, a broom by the frame', family: 'utility', size: [1.349, 2.7, 0.341], usedBy: ['back_alley'], surface: 'metal', shadow: false, build: kitchenDoor }),
  def({ id: 'ba_arcade_door', label: 'steel back door ajar, warm passage behind', family: 'utility', size: [1.28, 2.06, 0.608], usedBy: ['back_alley'], surface: 'metal', shadow: false, build: arcadeDoor }),
  def({ id: 'ba_downpipe', label: 'rusty downpipe from the roof gutter', family: 'utility', size: [0.088, 6.26, 0.159], usedBy: ['back_alley'], surface: 'metal', shadow: false, build: (b) => downpipe(b, 6.2) }),
  def({ id: 'ba_laundry', label: 'laundry pegged on the alley line, a towel over AC4', family: 'utility', size: LAUNDRY_SIZE, usedBy: ['back_alley'], surface: 'cloth', shadow: true, build: laundry }),
  // P4-026 (past era): the old galvanised dustbin and the wall vent before Denki broke it open.
  def({ id: 'ba_bin_galv', label: 'old galvanised dustbin with a domed lid', family: 'container', size: [0.472, 0.71, 0.47], usedBy: ['back_alley'], surface: 'metal', shadow: true, build: galvBin, colliders: () => [{ shape: 'cylinder', pos: [0, 0.32, 0], halfHeight: 0.32, radius: 0.225 }] }),
  def({ id: 'ba_vent_louvre', label: 'steel wall vent with louvres, intact', family: 'utility', size: [0.24, 0.22, 0.03], usedBy: ['back_alley'], surface: 'metal', shadow: false, build: ventLouvre }),
  def({
    id: 'ba_crate_side',
    label: 'empty beer crate on its side, open to the front',
    family: 'container',
    size: [CRATE_SIDE.w, CRATE_SIDE.h, CRATE_SIDE.d],
    usedBy: ['back_alley', 'M16'],
    surface: 'wood',
    shadow: true,
    build: crateSide,
    colliders: () => {
      const { w, h, d, wall: t } = CRATE_SIDE;
      return [
        box([w / 2, t / 2, d / 2], [0, t / 2, 0]),
        box([w / 2, t / 2, d / 2], [0, h - t / 2, 0]),
        box([w / 2, h / 2, t / 2], [0, h / 2, -d / 2 + t / 2]),
        box([t / 2, h / 2, d / 2], [-w / 2 + t / 2, h / 2, 0]),
        box([t / 2, h / 2, d / 2], [w / 2 - t / 2, h / 2, 0]),
      ];
    },
  }),
  // P7-278: the wall dressing by the kitchen door, the vent and the stairs (`dressing.ts`).
  ...ALLEY_DRESS_PREFABS,
];

