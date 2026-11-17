import * as THREE from 'three';
import { def, type ColliderSpec, type PrefabDef } from '../../prefabs/library/types';
import type { PartBuilder, V3 } from '../../prefabs/parts';
import { dustPatch, underGap, wallFilm } from '../../prefabs/openings/kit';
import { LABEL_ATLAS, labelDisc, labelWrap } from '../../prefabs/labelAtlas';
import { COUNTER_H, DOOR_MAT, FRIDGE, RANGE_H, SHELF, TOWEL } from './layout';

/**
 * Kitchen only props (P2-014): steel counters, the island, the gas range, the fridge with its warm slot, the spice
 * shelf, stock pots, the clog and the rest. Same rules as the shared library: real meters, origin on the floor at the
 * middle of the footprint, front toward +z (a wall prop has its wall at z = 0 or at the back edge, so a placement yaw
 * turns it onto any wall), parts merged per surface, registered into the kitchen's PropKit with `kit.register(...)`.
 * Steel stays matte (tex_steel_brushed through the `steel` surface), never a baked highlight.
 */
const HALF_PI = Math.PI / 2;
const STEEL = 0xdde1e6;
const STEEL_DARK = 0xb4bac2;
const STEEL_LIGHT = 0xf0f3f6;

const box = (half: V3, pos: V3, rot?: V3): ColliderSpec => ({ shape: 'box', pos, half, ...(rot ? { rot } : {}) });
const pick = <T>(list: readonly T[], i: number): T => list[((i % list.length) + list.length) % list.length] as T;

/** P7-242: cabinet doors and drawer fronts are painted sheet steel (`enamel`, pale cool grey; brushed steel read as dark wood). */
const DOOR = 0xa9b0b8;
const DOOR_PANEL = 0x969da6;
const HANDLE = 0xd6dade;
/** Door and drawer fronts stand at most this far proud of the body (counter A's cord runs down a door 1.9 cm out). */
const FRONT = 0.011;

/**
 * A framed front facing +z (a cabinet door or a drawer): a raised frame (an extruded ring, 32 triangles) round a panel
 * recessed 8 mm, at (x, y) on the face plane `z` (its back flush with the body). `side` -1 turns it to face -z.
 */
function framedFront(b: PartBuilder, x: number, y: number, z: number, w: number, h: number, rail: number, side: number): void {
  const s = new THREE.Shape([new THREE.Vector2(-w / 2, -h / 2), new THREE.Vector2(w / 2, -h / 2), new THREE.Vector2(w / 2, h / 2), new THREE.Vector2(-w / 2, h / 2)]);
  const iw = w / 2 - rail;
  const ih = h / 2 - rail;
  s.holes.push(new THREE.Path([new THREE.Vector2(-iw, -ih), new THREE.Vector2(-iw, ih), new THREE.Vector2(iw, ih), new THREE.Vector2(iw, -ih)]));
  const ring = new THREE.ExtrudeGeometry(s, { depth: FRONT, bevelEnabled: false, curveSegments: 1 });
  const rot: V3 = side > 0 ? [0, 0, 0] : [0, Math.PI, 0];
  b.add('enamel', DOOR, ring, { at: [x, y, z], rot });
  // The recessed panel: a plain face 3 mm out, darker at the bottom (kitchen grime and the frame's shadow).
  // P7-304: matte `paint`, not enamel: the enamel's sheen put a hot spot in the middle of every panel under a lamp.
  const f = b.parts.length;
  b.add('paint', DOOR_PANEL, new THREE.PlaneGeometry(iw * 2, ih * 2), { at: [x, y, z + side * 0.003], rot });
  b.shade(f, (_x, py) => 0.82 + 0.18 * Math.min(1, Math.max(0, (py - (y - ih)) / (ih * 2))));
}

/**
 * A bar pull on two standoffs, `len` long, vertical or flat, about 2.4 cm off the face plane `z` (toward `side`). P7-304: a
 * round 1.5 cm steel bar on round standoffs (a 1.1 cm square bar did not read).
 */
function barPull(b: PartBuilder, x: number, y: number, z: number, len: number, vertical: boolean, side: number): void {
  const zz = z + side * (FRONT + 0.016);
  b.cyl('metal', HANDLE, 0.0075, 0.0075, len, { at: [x, y, zz], rot: vertical ? [0, 0, 0] : [0, 0, HALF_PI] }, 10);
  // The standoffs reach back to the recessed panel's plane (3 mm), so a pull over the panel never floats.
  for (const e of [-1, 1]) {
    const o = e * (len / 2 - 0.016);
    const zc = z + side * ((0.003 + FRONT + 0.016) / 2);
    const at: V3 = vertical ? [x, y + o, zc] : [x + o, y, zc];
    b.cyl('metal', 0xb8bdc4, 0.0055, 0.0065, FRONT + 0.013, { at, rot: [HALF_PI, 0, 0] }, 8);
  }
}

/**
 * A steel cabinet (P7-242): a grey kick plate (P7-304), the steel body, a bevelled steel top with a rolled front lip, and
 * on the front (+z; `both` also the back, an island) framed enamel doors in pairs with vertical bar pulls at the meeting
 * edges. `drawers` puts a row of framed drawer fronts with flat pulls over the doors. Fronts stay within `FRONT` of the body.
 */
function cabinet(b: PartBuilder, w: number, d: number, both: boolean, drawers = false): void {
  // P7-304: a grey sheet kick plate 1.2 cm back from the doors (the old black recess read as a gap under the body), its
  // bottom edge scuffed darker by mops and boots.
  b.box('enamel', 0x7c838b, [w - 0.02, 0.08, d - 0.024], { at: [0, 0.04, 0] });
  for (const side of both ? [1, -1] : [1]) b.box('paint', 0x3e444b, [w - 0.02, 0.016, 0.001], { at: [0, 0.008, side * ((d - 0.024) / 2 + 0.0005)] });
  b.box('steel', STEEL, [w, 0.78, d], { at: [0, 0.47, 0] });
  // The top: a 4 cm slab with its front (and an island's back) edge rounded, and a rolled lip under the front edge.
  const r = 0.014;
  b.bevelBox('steel', STEEL_LIGHT, [w + 0.03, 0.04, d + 0.03], { axis: 'x', r: [0, 0, r, both ? r : 0], seg: 3 }, { at: [0, COUNTER_H - 0.02, 0] });
  for (const side of both ? [1, -1] : [1]) {
    b.box('steel', STEEL_DARK, [w + 0.03, 0.022, 0.012], { at: [0, COUNTER_H - 0.05, side * (d / 2 + 0.009)] });
    // P7-304: the top's front edge as a pale sheet steel nosing (the brushed slab's edge read near black from the floor;
    // polished 'metal' glinted white under the follow fill).
    b.box('enamel', 0xc8cdd3, [w + 0.03, 0.024, 0.002], { at: [0, COUNTER_H - 0.027, side * ((d + 0.03) / 2 + 0.001)] });
  }
  const n = Math.max(2, Math.round(w / 0.55));
  const pw = w / n;
  const gap = 0.006;
  // Doors from the kick plate's top (0.085) to under the drawers or the lip (0.84).
  const top = drawers ? 0.66 : 0.835;
  const dh = top - 0.09;
  const dy = 0.09 + dh / 2;
  for (const side of both ? [1, -1] : [1]) {
    const z = side * (d / 2);
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + pw * (i + 0.5);
      framedFront(b, x, dy, z, pw - gap, dh, 0.045, side);
      // Doors hang in pairs that meet in the middle: the pull sits at the meeting edge (a last odd door: its left edge).
      const towardRight = i % 2 === 0 && i < n - 1;
      // P7-304: the pull stands on the middle of the frame's stile (it straddled the stile's edge and the recessed panel).
      const px = x + (towardRight ? 1 : -1) * (pw / 2 - gap / 2 - 0.0225) * side;
      barPull(b, px, top - 0.13, z, 0.16, true, side);
      if (drawers) {
        framedFront(b, x, 0.75, z, pw - gap, 0.16, 0.03, side);
        barPull(b, x, 0.775, z, 0.14, false, side);
      }
    }
  }
  if (!both) b.box('steel', STEEL_LIGHT, [w, 0.15, 0.02], { at: [0, COUNTER_H + 0.075, -d / 2 + 0.01] });
}

const cabinetCollider = (w: number, d: number): ColliderSpec[] => [box([w / 2, COUNTER_H / 2, d / 2], [0, COUNTER_H / 2, 0])];

/** Counter A: the sink counter. A raised basin with dark water and a goose neck tap. */
function counterA(b: PartBuilder): void {
  const w = 2.2;
  cabinet(b, w, 0.6, false);
  const sx = -0.55;
  for (const [sw, sd, at] of [
    [0.74, 0.02, [sx, 0.925, 0.2]],
    [0.74, 0.02, [sx, 0.925, -0.18]],
    [0.02, 0.4, [sx - 0.36, 0.925, 0.01]],
    [0.02, 0.4, [sx + 0.36, 0.925, 0.01]],
  ] as Array<[number, number, V3]>) b.box('steel', STEEL_LIGHT, [sw, 0.05, sd], { at });
  b.box('paint', 0x0d1218, [0.7, 0.004, 0.36], { at: [sx, 0.904, 0.01] });
  b.cyl('metal', 0x1a1c20, 0.02, 0.02, 0.004, { at: [sx, 0.907, 0.01] }, 12);
  b.tube('metal', 0xd0d4da, [[sx, 0.95, -0.2], [sx, 1.12, -0.2], [sx + 0.03, 1.2, -0.16], [sx + 0.1, 1.2, -0.06], [sx + 0.1, 1.12, -0.02]], 0.009, undefined, 6, 20);
  b.box('metal', 0xc0c4ca, [0.06, 0.03, 0.05], { at: [sx, 0.935, -0.2] });
  // A sponge and a dish brush by the basin.
  b.box('paint', 0xd8c04a, [0.09, 0.03, 0.06], { at: [sx + 0.5, 0.915, 0.12], rot: [0, 0.3, 0] });
  b.cyl('wood', 0xc9a46a, 0.01, 0.012, 0.16, { at: [sx + 0.52, 0.93, -0.1], rot: [0.1, 0, 1.4] }, 8);
  // A power strip on the lip and its cord down the front to the floor: the cable the rat climbs (anchor a_cord).
  b.box('paint', 0x23262b, [0.26, 0.03, 0.05], { at: [0.3, 0.915, 0.22] });
  b.box('glow', 0xff5a3a, [0.008, 0.004, 0.004], { at: [0.4, 0.932, 0.246] });
  b.tube('rubber', 0x1a1c20, [[0.3, 0.9, 0.24], [0.3, 0.88, 0.318], [0.302, 0.6, 0.319], [0.298, 0.3, 0.318], [0.3, 0.05, 0.319], [0.24, 0.012, 0.42], [0.1, 0.01, 0.5]], 0.01, undefined, 6, 28);
  b.box('paint', 0x23262b, [0.04, 0.02, 0.05], { at: [0.08, 0.012, 0.5], rot: [0, 0.2, 0] });
}

function counterB(b: PartBuilder): void {
  cabinet(b, 1.7, 0.6, false, true);
  // The pass: a rail along the back with a hanging wire basket.
  b.box('steel', STEEL_DARK, [1.7, 0.018, 0.02], { at: [0, 1.22, -0.27] });
  for (const x of [-0.8, 0.8]) b.box('steel', STEEL_DARK, [0.018, 0.34, 0.018], { at: [x, 1.05, -0.27] });
}

function island(b: PartBuilder): void {
  cabinet(b, 1.5, 0.7, true);
  // A rolled lip and a pot rail on the south side.
  b.box('steel', STEEL_DARK, [1.5, 0.014, 0.014], { at: [0, 0.99, 0.345] });
  for (const x of [-0.72, 0.72]) b.box('steel', STEEL_DARK, [0.014, 0.09, 0.014], { at: [x, 0.945, 0.345] });
}

const COUNTER_A = def({ id: 'kit_counter_a', label: 'steel counter with the sink, 2.2 m', family: 'furniture', size: [2.23, 1.221, 0.843], usedBy: ['ramen_kitchen'], surface: 'metal', shadow: true, build: counterA, colliders: () => [...cabinetCollider(2.2, 0.6), box([0.37, 0.025, 0.2], [-0.55, COUNTER_H + 0.025, 0.01])] });
const COUNTER_B = def({ id: 'kit_counter_b', label: 'steel prep counter, 1.7 m', family: 'furniture', size: [1.73, 1.229, 0.646], usedBy: ['ramen_kitchen'], surface: 'metal', shadow: true, build: counterB, colliders: () => cabinetCollider(1.7, 0.6) });
const ISLAND = def({ id: 'kit_island', label: 'steel island, 1.5 x 0.7 m', family: 'furniture', size: [1.53, 0.997, 0.763], usedBy: ['ramen_kitchen'], surface: 'metal', shadow: true, build: island, colliders: () => cabinetCollider(1.5, 0.7) });

/** One burner: grate ring and cross bars (cast iron), a blue pilot ring on the front ones. */
function burner(b: PartBuilder, x: number, z: number, r: number, pilot: boolean): void {
  const y = RANGE_H + 0.012;
  b.torus('paint', 0x15171a, r, 0.006, { at: [x, y + 0.016, z], rot: [HALF_PI, 0, 0] }, 5, 20);
  for (const a of [0, HALF_PI]) b.box('paint', 0x15171a, [r * 2, 0.012, 0.012], { at: [x, y + 0.012, z], rot: [0, a + 0.4, 0] });
  b.cyl('paint', 0x0d0e10, r * 0.55, r * 0.55, 0.01, { at: [x, y - 0.004, z] }, 12);
  if (pilot) {
    b.torus('glow', 0x58a8ff, r * 0.5, 0.004, { at: [x, y + 0.004, z], rot: [HALF_PI, 0, 0] }, 4, 16);
    b.sphere('glow', 0x7cc0ff, 0.006, { at: [x + r * 0.5, y + 0.008, z] }, 6);
  }
}

/** The gas range: oven body, knobs, plate with four burners, a riser with a shelf and three ladles on a rail. */
function gasRange(b: PartBuilder): void {
  const w = 1.1;
  const d = 0.75;
  b.box('steel', STEEL, [w, 0.87, d], { at: [0, 0.435, 0] });
  b.box('paint', 0x14171b, [w - 0.04, 0.05, d - 0.1], { at: [0, 0.025, 0] });
  b.box('steel', STEEL_LIGHT, [w + 0.01, 0.04, d + 0.01], { at: [0, RANGE_H - 0.02, 0] });
  // Oven door with a window and a bar handle; knobs above it.
  b.box('steel', STEEL_DARK, [0.9, 0.46, 0.014], { at: [0, 0.4, d / 2 + 0.006] });
  b.box('paint', 0x14181d, [0.6, 0.22, 0.004], { at: [0, 0.42, d / 2 + 0.015] });
  b.tube('metal', 0xd0d4da, [[-0.4, 0.62, d / 2 + 0.05], [0.4, 0.62, d / 2 + 0.05]], 0.008, undefined, 6, 2);
  for (const x of [-0.4, 0.4]) b.box('metal', 0xc8ccd2, [0.012, 0.012, 0.045], { at: [x, 0.62, d / 2 + 0.027] });
  for (let i = 0; i < 4; i++) {
    const x = -0.375 + i * 0.25;
    b.cyl('paint', 0x14171b, 0.022, 0.022, 0.03, { at: [x, 0.8, d / 2 + 0.02], rot: [HALF_PI, 0, 0] }, 12);
    b.box('metal', 0xd0d4da, [0.006, 0.02, 0.006], { at: [x, 0.8, d / 2 + 0.037], rot: [0, 0, i * 0.7] });
  }
  // Burners: two big ones at the back (the stock pots), two small at the front.
  burner(b, -0.27, -0.095, 0.12, false);
  burner(b, 0.27, -0.095, 0.12, false);
  burner(b, -0.27, 0.205, 0.07, true);
  burner(b, 0.27, 0.205, 0.07, true);
  // Riser at the back with a steel shelf on top (P2-067: route 1 runs along it behind the stock pots, 1.27 m up), and the ladle
  // rail high under the hood: the ladles hang against the wall over the shelf, their bowls 15 cm over it, clear of a rat's ears.
  b.box('steel', STEEL, [w, 0.3, 0.08], { at: [0, RANGE_H + 0.15, -d / 2 + 0.04] });
  b.box('steel', STEEL_LIGHT, [w, 0.02, 0.14], { at: [0, RANGE_H + 0.31, -d / 2 + 0.07] });
  // A rolled front lip, so the shelf edge reads from the floor and from the counter.
  b.box('steel', STEEL_DARK, [w, 0.03, 0.006], { at: [0, RANGE_H + 0.305, -d / 2 + 0.137] });
  b.tube('metal', 0xc0c4ca, [[-0.5, LADLE_RAIL_Y, -d / 2 + 0.012], [0.5, LADLE_RAIL_Y, -d / 2 + 0.012]], 0.006, undefined, 6, 2);
  for (const [i, x] of ([-0.38, 0.12, 0.42] as const).entries()) {
    b.tube('metal', 0xc8ccd2, [[x, LADLE_RAIL_Y, -d / 2 + 0.016], [x + 0.004, LADLE_RAIL_Y - 0.07, -d / 2 + 0.02]], 0.0045, undefined, 5, 4);
    b.lathe('metal', 0xb8bcc4, [[0, 0.0], [0.03, 0.01], [0.05, 0.04], [0.052, 0.06], [0.044, 0.06], [0.026, 0.044], [0, 0.032]], { at: [x + 0.004, LADLE_RAIL_Y - 0.085 + i * 0.004, -d / 2 + 0.022], rot: [Math.PI / 2, 0, 0] }, 12);
  }
}

/** Height of the ladle rail under the hood (the hood's lower edge is at 1.585). */
const LADLE_RAIL_Y = 1.565;

const RANGE_DEF = def({
  id: 'kit_range',
  label: 'gas range with four burners and a ladle rail',
  family: 'furniture',
  size: [1.11, 1.571, 0.813],
  usedBy: ['ramen_kitchen'],
  surface: 'metal',
  shadow: true,
  build: gasRange,
  // The body, the riser and (P2-067) the steel shelf on the riser: route 1 walks its top at 1.27 m.
  colliders: () => [box([0.55, RANGE_H / 2, 0.375], [0, RANGE_H / 2, 0]), box([0.55, 0.15, 0.04], [0, RANGE_H + 0.15, -0.335]), box([0.55, 0.01, 0.07], [0, RANGE_H + 0.31, -0.305])],
});

/** Stock pot: stainless body with two ear handles; `open` shows a pale broth, the other has its lid on. */
function stockPot(b: PartBuilder, open: boolean): void {
  const outer: Array<[number, number]> = [[0, 0], [0.17, 0], [0.18, 0.012], [0.18, 0.32], [0.186, 0.332], [0.186, 0.34]];
  const inner: Array<[number, number]> = [[0.18, 0.34], [0.172, 0.33], [0.172, 0.014], [0, 0.012]];
  b.lathe('metal', 0xa8aeb6, outer, undefined, 22);
  b.lathe('metal', 0x8f949c, inner, undefined, 22);
  for (const s of [-1, 1]) b.torus('metal', 0xb0b4bc, 0.03, 0.007, { at: [s * 0.19, 0.27, 0], rot: [0, HALF_PI, 0] }, 5, 12);
  b.torus('metal', 0x9a9fa7, 0.181, 0.005, { at: [0, 0.2, 0], rot: [HALF_PI, 0, 0] }, 4, 24);
  if (open) {
    b.cyl('glue', 0xc79a52, 0.171, 0.171, 0.002, { at: [0, 0.285, 0] }, 20);
    for (let i = 0; i < 5; i++) b.cyl('paper', 0xe8dcb8, 0.01, 0.01, 0.0015, { at: [Math.cos(i * 1.9) * 0.08, 0.2865, Math.sin(i * 1.9) * 0.08] }, 8);
  } else {
    b.lathe('metal', 0xb4b8c0, [[0, 0.356], [0.04, 0.35], [0.15, 0.342], [0.188, 0.338], [0.19, 0.334]], { rot: [0.05, 0, 0.04] }, 22);
    b.sphere('metal', 0x2a2a2e, 0.014, { at: [0.004, 0.364, 0] }, 8);
  }
}

const POT_COLLIDER = (): ColliderSpec[] => [{ shape: 'cylinder', pos: [0, 0.17, 0], halfHeight: 0.17, radius: 0.18 }];
const POT_OPEN = def({ id: 'kit_pot_open', label: 'stock pot with broth', family: 'container', size: [0.393, 0.34, 0.372], usedBy: ['ramen_kitchen'], surface: 'metal', shadow: true, build: (b) => stockPot(b, true), colliders: POT_COLLIDER });
const POT_LID = def({ id: 'kit_pot_lid', label: 'stock pot with the lid on', family: 'container', size: [0.398, 0.378, 0.392], usedBy: ['ramen_kitchen'], surface: 'metal', shadow: true, build: (b) => stockPot(b, false), colliders: POT_COLLIDER });

/** A ladle lying on a counter, bowl down. */
const LADLE = def({
  id: 'kit_ladle',
  label: 'ladle',
  family: 'small',
  size: [0.283, 0.122, 0.104],
  usedBy: ['ramen_kitchen'],
  surface: 'metal',
  shadow: false,
  build(b) {
    b.tube('metal', 0xc4c8d0, [[0.0, 0.016, 0], [0.1, 0.02, 0.004], [0.2, 0.05, 0.002]], 0.005, undefined, 5, 8);
    b.lathe('metal', 0xb8bcc4, [[0, 0.0], [0.03, 0.01], [0.05, 0.04], [0.052, 0.06], [0.044, 0.06], [0.026, 0.044], [0, 0.032]], { at: [-0.08, 0.052, 0], rot: [0, 0, -1.2] }, 12);
  },
});

/** Four ramen bowls nested: white with a red band. */
const BOWL_STACK = def({
  id: 'kit_bowl_stack',
  label: 'stack of four ramen bowls',
  family: 'small',
  size: [0.167, 0.15, 0.17],
  usedBy: ['ramen_kitchen'],
  surface: 'tile',
  shadow: false,
  build(b) {
    const outer: Array<[number, number]> = [[0, 0], [0.035, 0], [0.04, 0.006], [0.07, 0.04], [0.085, 0.07], [0.083, 0.075]];
    const inner: Array<[number, number]> = [[0.083, 0.075], [0.08, 0.07], [0.066, 0.04], [0.036, 0.01], [0, 0.008]];
    for (let i = 0; i < 4; i++) {
      const y = i * 0.025;
      b.lathe('paint', i % 2 ? 0xd2cdc0 : 0xdcd8cc, outer, { at: [0, y, 0] }, 18);
      b.lathe('paint', 0xe4dfd0, inner, { at: [0, y, 0] }, 18);
      b.torus('paint', 0xc23a2c, 0.0795, 0.004, { at: [0, y + 0.06, 0], rot: [HALF_PI, 0, 0] }, 4, 22);
    }
  },
  colliders: () => [{ shape: 'cylinder', pos: [0, 0.075, 0], halfHeight: 0.075, radius: 0.08 }],
});

/** Scallion offcuts: green rings and two short stalks with white ends. */
const SCALLION = def({
  id: 'kit_scallion',
  label: 'scallion offcuts',
  family: 'small',
  size: [0.093, 0.008, 0.082],
  usedBy: ['ramen_kitchen'],
  surface: 'paper',
  shadow: false,
  build(b) {
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4;
      b.cyl('paper', i % 3 === 0 ? 0xb8d06a : 0x7fa44a, 0.0048, 0.0048, 0.004, { at: [Math.cos(a) * (0.012 + i * 0.004), 0.003, Math.sin(a) * (0.012 + i * 0.003)], rot: [HALF_PI * (i % 2), 0, 0.2 * i] }, 8);
    }
    b.cyl('paper', 0x6f9a3e, 0.004, 0.0045, 0.07, { at: [0.0, 0.0045, -0.025], rot: [0, 0, HALF_PI] }, 6);
    b.cyl('paper', 0xeceed0, 0.0045, 0.0045, 0.02, { at: [-0.04, 0.0045, -0.025], rot: [0, 0, HALF_PI] }, 6);
    b.cyl('paper', 0x6f9a3e, 0.004, 0.0045, 0.06, { at: [0.01, 0.0045, 0.03], rot: [0, 0.5, HALF_PI] }, 6);
  },
});

/** Menma jar: glass with brown bamboo shoots and a metal lid. */
const MENMA_JAR = def({
  id: 'kit_menma_jar',
  label: 'menma jar',
  family: 'container',
  size: [0.108, 0.173, 0.108],
  usedBy: ['ramen_kitchen'],
  surface: 'metal',
  shadow: false,
  build(b) {
    // P7-241: the glass shows the brown shoots (opaque glass, tinted), a printed label (shoots on pale yellow, green
    // bands) and a gold screw lid with a pressed top.
    b.lathe('glass', 0xa27a44, [[0.05, 0], [0.054, 0.006], [0.054, 0.135], [0.05, 0.146], [0.046, 0.149]], undefined, 16);
    labelWrap(b, LABEL_ATLAS.jars.menma, 0.0545, 0.03, 0.11, undefined, 16, 2);
    b.lathe('metal', 0xc8a860, [[0.048, 0.147], [0.051, 0.149], [0.051, 0.168], [0.049, 0.171]], undefined, 16);
    labelDisc(b, LABEL_ATLAS.menmaLid, 0.049, 0.171, undefined, 16);
  },
  colliders: () => [{ shape: 'cylinder', pos: [0, 0.085, 0], halfHeight: 0.085, radius: 0.052 }],
});

/** A steel tray with five slices of braised pork. */
const CHASHU_TRAY = def({
  id: 'kit_chashu_tray',
  label: 'chashu tray',
  family: 'small',
  size: [0.424, 0.03, 0.276],
  usedBy: ['ramen_kitchen'],
  surface: 'metal',
  shadow: false,
  build(b) {
    b.box('steel', STEEL_LIGHT, [0.42, 0.012, 0.27], { at: [0, 0.006, 0] });
    for (const [sx, sz, w, d] of [[0, 0.132, 0.42, 0.012], [0, -0.132, 0.42, 0.012], [0.206, 0, 0.012, 0.27], [-0.206, 0, 0.012, 0.27]] as const) b.box('steel', STEEL, [w, 0.03, d], { at: [sx, 0.015, sz] });
    for (let i = 0; i < 5; i++) {
      const x = -0.13 + i * 0.066;
      b.cyl('paper', 0xd49a78, 0.045, 0.045, 0.01, { at: [x, 0.018 + (i % 2) * 0.004, 0.01 * Math.sin(i * 2)], rot: [0, 0, 0.12 * (i - 2)], scale: [0.6, 1, 1] }, 14);
      b.cyl('paper', 0x7a4a34, 0.047, 0.047, 0.004, { at: [x, 0.0185 + (i % 2) * 0.004, 0.01 * Math.sin(i * 2)], rot: [0, 0, 0.12 * (i - 2)], scale: [0.6, 1, 1] }, 14);
    }
  },
  colliders: () => [box([0.21, 0.015, 0.135], [0, 0.015, 0])],
});

/** The rice cooker (modern: not in the past dressing). */
const RICE_COOKER = def({
  id: 'kit_rice_cooker',
  label: 'electric rice cooker',
  family: 'container',
  size: [0.421, 0.285, 0.286],
  usedBy: ['ramen_kitchen'],
  surface: 'metal',
  shadow: true,
  modern: true,
  build(b) {
    b.lathe('paint', 0xcfcdc2, [[0, 0.01], [0.115, 0.01], [0.135, 0.04], [0.14, 0.14], [0.13, 0.19]], { at: [0, 0, 0] }, 22);
    b.lathe('paint', 0xd8d6cc, [[0.13, 0.19], [0.12, 0.225], [0.07, 0.255], [0, 0.262]], { at: [0, 0, 0] }, 22);
    b.cyl('paint', 0x2a2d32, 0.138, 0.138, 0.012, { at: [0, 0.09, 0] }, 22);
    b.box('paint', 0xb83a2e, [0.05, 0.02, 0.012], { at: [0.04, 0.115, 0.14] });
    b.box('glow', 0xffa040, [0.012, 0.012, 0.004], { at: [-0.04, 0.115, 0.143] });
    b.cyl('paint', 0x2a2d32, 0.012, 0.012, 0.03, { at: [0, 0.27, 0] }, 8);
    b.tube('rubber', 0x1a1c20, [[0.14, 0.04, 0.0], [0.2, 0.01, 0.02], [0.28, 0.005, 0.08]], 0.005, undefined, 5, 8);
  },
  colliders: () => [{ shape: 'cylinder', pos: [0, 0.135, 0], halfHeight: 0.135, radius: 0.14 }],
});

/**
 * The fridge on the east wall (front toward +z, so yaw -PI/2 on the east wall). A 6 cm slot in the dark kickplate leads
 * into a hide pocket 13 cm tall under the body; a warm amber glow leaks out of it.
 */
function fridge(b: PartBuilder, tint: number): void {
  const w = FRIDGE.z1 - FRIDGE.z0;
  const d = FRIDGE.x1 - FRIDGE.x0;
  const bb = FRIDGE.bodyBottom;
  const h = FRIDGE.height;
  const fz = d / 2;
  // Painted sheet steel (P2-048 attempt 3: brushed steel at 1 m a repeat read as wood grain on a fridge body).
  b.box('enamel', tint, [w, h - bb, d], { at: [0, bb + (h - bb) / 2, 0] });
  // Doors: a freezer door at the top and a fridge door below, seams between, tall handles.
  b.box('enamel', 0x5a6068, [w - 0.04, 0.012, 0.01], { at: [0, 1.28, fz + 0.002] });
  const df = b.parts.length;
  b.box('enamel', tint, [w - 0.03, 0.55, 0.012], { at: [0, 1.56, fz + 0.005] });
  b.box('enamel', tint, [w - 0.03, 1.08, 0.012], { at: [0, 0.72, fz + 0.005] });
  // Scuffed and greyer toward the floor (mops, boots, kitchen grease).
  b.shade(df, (_x, y) => 0.86 + 0.14 * Math.min(1, Math.max(0, (y - 0.18) / 0.6)));
  wallFilm(b, -0.05, 0.3, fz + 0.0115, w * 0.8, 0.28, 0x4a4238);
  for (const [y0, hh] of [[1.4, 0.3], [0.9, 0.5]] as const) b.box('metal', 0xc8ccd2, [0.022, hh, 0.03], { at: [w / 2 - 0.07, y0, fz + 0.025] });
  b.box('paint', 0x1a1c20, [w + 0.002, 0.03, d + 0.002], { at: [0, h + 0.015, 0] });
  // Kickplate: thin dark panels left and right of the slot and one over it, side plinths and a back.
  const ph = bb;
  const sl = FRIDGE.slotW / 2;
  const sh = FRIDGE.slotH;
  const plate = FRIDGE.plate;
  // Kickplate panels: dark enamelled steel (textured, P2-048 attempt 2), side plinths and a back.
  // The panel behind the louvres is in their shadow (the gaps between slats read dark, like a real grille, not a fence).
  b.box('enamel', 0x15181b, [w / 2 - sl, ph, plate], { at: [-(w / 2 + sl) / 2, ph / 2, fz - plate / 2] });
  b.box('enamel', 0x15181b, [w / 2 - sl, ph, plate], { at: [(w / 2 + sl) / 2, ph / 2, fz - plate / 2] });
  b.box('enamel', 0x15181b, [FRIDGE.slotW, ph - sh, plate], { at: [0, sh + (ph - sh) / 2, fz - plate / 2] });
  for (const s of [-1, 1]) b.box('enamel', 0x2a2e32, [0.02, ph, d], { at: [s * (w / 2 - 0.01), ph / 2, 0] });
  // The kickplate is a louvred vent grille (P2-048): pressed steel slats across both panels, grey with kitchen grease and
  // dust settled on the lower ones; the slot is where a section of the grille broke out. Its edges are bent tabs, one slat
  // hangs from the lintel (above the 9 cm crawl), another lies on the floor in a little dust.
  for (const s of [-1, 1]) {
    const pw = w / 2 - sl - 0.03;
    const px = s * (sl + 0.015 + pw / 2);
    // Pressed sheet louvres (P2-048 attempt 3): thin, angled down, cool grey, so they read as a steel grille and not as
    // wooden slats under the fridge's warm glow.
    for (let k = 0; k < 13; k++) {
      const f = b.parts.length;
      b.box('enamel', 0x4a5058, [pw, 0.006, 0.0012], { at: [px, 0.013 + k * 0.008, fz + 0.0025], rot: [-0.85, 0, 0] });
      b.shade(f, () => 0.75 + 0.025 * k);
    }
    b.box('enamel', 0x5a6068, [0.006, ph - 0.01, 0.006], { at: [s * (sl + 0.004), ph / 2, fz + 0.001] });
    // Torn tabs where the broken section was riveted on.
    for (const y of [0.02, 0.05, 0.075]) b.box('enamel', 0x5a6068, [0.012, 0.005, 0.0015], { at: [s * (sl - 0.002), y, fz + 0.004], rot: [0, s * 0.6, s * 0.35] });
    // Grease and dust film on the lower slats, soft edged.
    wallFilm(b, px, 0.03, fz + 0.006, pw * 0.9, 0.05, 0x4a4238);
  }
  for (let k = 0; k < 4; k++) b.box('enamel', 0x4a5058, [FRIDGE.slotW - 0.02, 0.006, 0.0012], { at: [0, sh + 0.006 + k * 0.008, fz + 0.0025], rot: [-0.85, 0, 0] });
  b.box('enamel', 0x5a6068, [0.07, 0.006, 0.0012], { at: [-0.03, sh + 0.006, fz + 0.005], rot: [-1.1, 0.2, 0.18] });
  b.box('enamel', 0x4a5058, [FRIDGE.slotW - 0.02, 0.0012, 0.006], { at: [sl + 0.1, 0.0006, fz + 0.07], rot: [0, 0.6, 0] });
  dustPatch(b, sl + 0.1, fz + 0.07, 0.07, 0.035, 7, 0x7a746a);
  // Under the fridge: levelling feet, the condenser coil and cord, dust bunnies, a lost coin, AO (the crawl path stays clear).
  underGap(b, { w: w - 0.04, back: -d / 2 + 0.005, front: fz - plate - 0.005, h: bb - 0.004, coils: true, cable: true, coin: true, bunnies: 6, keepClear: [[-sl - 0.02, sl + 0.02]], seed: 131 });
  // Inside the pocket: a compressor, a warm light leak along the foot of the back wall and under the slot lintel, a dropped
  // chopstick and dust. The leaks are thin dim lines tucked into corners (P2-071: at head height the old 0.4 m strip and the
  // 0.1 m bar in the middle of the taller slot read as flat glowing slabs across the rat at the 0.3 m camera arm).
  compressor(b, 0, -d / 2 + 0.15);
  // The warm light in the pocket (P2-048 attempt 3: the old glowing bars read as solid orange planks): soft additive pools
  // on the floor, one along the foot of the back wall and one just inside the slot, spilling a little out under the lintel.
  // P2-088: the source is a thin amber line at the foot of the back wall (behind the compressor, a tucked corner strip,
  // under the bloom threshold); the pools are brighter so the slot reads as glowing from the room, and a short spill runs
  // out onto the tile under the lintel. Additive haze, not a light: it never burns a disc or lights the tile under the
  // camera of a rat in the slot (the old 0.4 cd floor spot did that).
  b.box('glow', 0x9a5a28, [0.46, 0.004, 0.003], { at: [0, 0.0035, -d / 2 + 0.008] });
  floorHaze(b, 0xb0682a, 0, -d / 2 + 0.07, 0.6, 0.16, 1.6);
  floorHaze(b, 0xa86026, 0, -0.02, w - 0.1, d - 0.16, 1.7);
  // Just inside the slot (seen from the room) but behind the lintel line, so the camera of a rat in the slot does not sit on it.
  floorHaze(b, 0xa86026, 0, fz - plate - 0.06, FRIDGE.slotW + 0.14, 0.16, 1.0);
  floorHaze(b, 0x8a4a18, 0, fz + 0.03, FRIDGE.slotW + 0.04, 0.06, 0.4);
  // The same glow seen through the louvre gaps: a soft warm film just behind the slats, brightest low (P2-088).
  for (const s of [-1, 1]) {
    const pw = w / 2 - sl - 0.03;
    ventHaze(b, 0xc08040, s * (sl + 0.015 + pw / 2), fz + 0.001, pw, 0.004, ph - 0.012, 1.5);
  }
  ventHaze(b, 0xc08040, 0, fz + 0.001, FRIDGE.slotW - 0.01, sh + 0.004, ph - sh - 0.008, 1.1);
  // The back wall over the strip: the glow washes up it (seen past the compressor from the slot).
  ventHaze(b, 0xa86026, 0, -d / 2 + 0.012, w - 0.12, 0.006, bb - 0.012, 1.4);
  // And the fridge's belly over the pocket catches the warm floor: a faint film on the pocket ceiling, facing down.
  const ceil = new THREE.PlaneGeometry(w - 0.08, d - 0.12, 8, 6);
  ceil.rotateX(HALF_PI);
  const cf = b.parts.length;
  b.add('haze', 0x8a4a18, ceil, { at: [0, bb - 0.002, -0.01] });
  b.shade(cf, (px, _y, pz) => {
    const u = Math.min(1, Math.abs(px) / ((w - 0.08) / 2));
    // Zero at the slot end (the lintel cuts it there, a bright edge read as a slab), strongest toward the back strip.
    const v = Math.min(1, Math.max(0, (fz - 0.07 - pz) / (d - 0.14)));
    return 0.55 * (1 - u * u) * (1 - u * u) * v * v * (1 - v * v * v * v);
  });
  // A magnet and a paper tag on the door at human height; a dent low on the door where a trolley hits it.
  b.box('paint', 0xe8e0d0, [0.07, 0.09, 0.003], { at: [-0.12, 1.38, fz + 0.012], rot: [0, 0, 0.05] });
  b.sphere('paint', 0xc23a2c, 0.012, { at: [-0.12, 1.42, fz + 0.015] }, 8);
}

/** Warm light seen through a vent grille: an upright additive film facing +z (w by h from y0), brightest low (or at the top), gone at the sides. */
function ventHaze(b: PartBuilder, color: number, x: number, z: number, w: number, y0: number, h: number, peak: number, fromTop = false): void {
  const g = new THREE.PlaneGeometry(w, h, 8, 4);
  const f = b.parts.length;
  b.add('haze', color, g, { at: [x, y0 + h / 2, z] });
  b.shade(f, (px, py) => {
    const u = Math.min(1, Math.abs(px - x) / (w / 2));
    const t = Math.min(1, Math.max(0, (py - y0) / h));
    const v = fromTop ? 1 - t : t;
    // A wash lit from above fades out at the bottom edge too, so no line where it meets the range.
    const edge = fromTop ? Math.min(1, t * 4) : 1;
    return peak * (1 - u * u * u * u) * (1 - 0.7 * v) * (1 - 0.7 * v) * edge;
  });
}

/** A soft additive pool of light on the floor (w by d, centred), brightest in the middle and gone at every edge. */
function floorHaze(b: PartBuilder, color: number, x: number, z: number, w: number, d: number, peak: number, y = 0.0016): void {
  const g = new THREE.PlaneGeometry(w, d, 8, 4);
  g.rotateX(-HALF_PI);
  const f = b.parts.length;
  b.add('haze', color, g, { at: [x, y, z] });
  b.shade(f, (px, _y, pz) => {
    const u = Math.min(1, Math.abs(px - x) / (w / 2));
    const v = Math.min(1, Math.abs(pz - z) / (d / 2));
    return peak * (1 - u * u) * (1 - u * u) * (1 - v * v) * (1 - v * v);
  });
}

/**
 * The fridge's compressor in the pocket (P2-048 attempt 3, was an untextured box): a squat black painted shell on rubber
 * grommets and a rusty base plate, a weld seam, copper pipes looping off the top, a terminal box with its cable, a maker's
 * label and grime. Under 11 cm tall (the pocket is 13 cm).
 */
function compressor(b: PartBuilder, cx: number, cz: number): void {
  b.box('rust', 0x8a6a58, [0.3, 0.006, 0.2], { at: [cx, 0.003, cz] });
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.cyl('rubber', 0x3a3836, 0.011, 0.012, 0.012, { at: [cx + sx * 0.11, 0.012, cz + sz * 0.07] }, 10);
  const sf = b.parts.length;
  b.add('enamel', 0x3a3e44, new THREE.CapsuleGeometry(0.042, 0.11, 6, 20), { at: [cx, 0.058, cz], rot: [0, 0, HALF_PI], scale: [0.85, 1, 1] });
  // Darker underneath and grimy on top.
  b.shade(sf, (_x, y) => 0.6 + 0.4 * Math.min(1, Math.max(0, (y - 0.03) / 0.05)));
  b.add('metal', 0x2a2c30, new THREE.TorusGeometry(0.042, 0.0016, 4, 24), { at: [cx, 0.058, cz], rot: [0, HALF_PI, 0], scale: [1, 0.85, 1] });
  // Copper suction and discharge pipes looping up off the shell and away to the back.
  b.tube('metal', 0xc0804a, [[cx + 0.03, 0.09, cz + 0.005], [cx + 0.045, 0.108, cz - 0.03], [cx + 0.08, 0.112, cz - 0.07], [cx + 0.14, 0.11, cz - 0.09]], 0.0035, undefined, 6, 16);
  b.tube('metal', 0xb07040, [[cx - 0.02, 0.092, cz], [cx - 0.03, 0.11, cz - 0.04], [cx - 0.07, 0.112, cz - 0.08], [cx - 0.14, 0.108, cz - 0.09]], 0.003, undefined, 6, 16);
  // Terminal box on the front with its cable running off to the side.
  b.box('paint', 0x23262a, [0.045, 0.032, 0.022], { at: [cx + 0.07, 0.052, cz + 0.04] });
  b.tube('rubber', 0x2a2a2c, [[cx + 0.092, 0.05, cz + 0.045], [cx + 0.12, 0.03, cz + 0.06], [cx + 0.15, 0.005, cz + 0.06]], 0.003, undefined, 5, 10);
  // Maker's label (a pale plate with a red band) on the front of the shell, and grime round it.
  b.box('paper', 0xd8d0b8, [0.05, 0.028, 0.001], { at: [cx - 0.03, 0.06, cz + 0.0425], rot: [-0.2, 0, 0] });
  b.box('paint', 0xb83a2c, [0.05, 0.006, 0.0012], { at: [cx - 0.03, 0.069, cz + 0.0418], rot: [-0.35, 0, 0] });
  dustPatch(b, cx, cz, 0.2, 0.14, 41, 0x5a544a);
}

const fridgeColliders = (): ColliderSpec[] => {
  const w = FRIDGE.z1 - FRIDGE.z0;
  const d = FRIDGE.x1 - FRIDGE.x0;
  const fz = d / 2;
  const sl = FRIDGE.slotW / 2;
  const plate = FRIDGE.plate;
  const bb = FRIDGE.bodyBottom;
  const out: ColliderSpec[] = [box([w / 2, (FRIDGE.height - bb) / 2, d / 2], [0, bb + (FRIDGE.height - bb) / 2, 0])];
  out.push(box([(w / 2 - sl) / 2, bb / 2, plate / 2], [-(w / 2 + sl) / 2, bb / 2, fz - plate / 2]));
  out.push(box([(w / 2 - sl) / 2, bb / 2, plate / 2], [(w / 2 + sl) / 2, bb / 2, fz - plate / 2]));
  out.push(box([sl, (bb - FRIDGE.slotH) / 2, plate / 2], [0, FRIDGE.slotH + (bb - FRIDGE.slotH) / 2, fz - plate / 2]));
  for (const s of [-1, 1]) out.push(box([0.01, bb / 2, d / 2], [s * (w / 2 - 0.01), bb / 2, 0]));
  return out;
};
const FRIDGE_DEF = def({ id: 'kit_fridge', label: 'steel fridge with a 6 cm slot under it', family: 'furniture', size: [0.702, 1.88, 0.76], usedBy: ['ramen_kitchen'], surface: 'metal', shadow: true, build: (b) => fridge(b, 0xb4bac2), colliders: fridgeColliders });
const FRIDGE_OLD = def({ id: 'kit_fridge_old', label: 'older cream fridge with a 6 cm slot under it', family: 'furniture', size: [0.702, 1.88, 0.76], usedBy: ['ramen_kitchen'], surface: 'metal', shadow: true, build: (b) => fridge(b, 0xcdc4a6), colliders: fridgeColliders });

/** The spice shelf on the north wall: two boards at 1.2 and 1.55 m, brackets, tins, and the towel that hangs to the counter. Wall at z = 0 (back edge). */
function spiceShelf(b: PartBuilder): void {
  const w = SHELF.w;
  const dd = SHELF.depth;
  for (const y of [SHELF.lowTop, SHELF.highTop]) {
    // P7-242: a cream painted board (the old wood texture read as black planks) with its front edge rounded and a raised
    // front lip (a rail on the board, things do not slide off).
    b.bevelBox('paint', 0xd6cfbd, [w, 0.025, dd], { axis: 'x', r: [0.006, 0, 0.008, 0], seg: 2 }, { at: [0, y - 0.0125, dd / 2] });
    b.box('paint', 0xc4bca8, [w, 0.014, 0.01], { at: [0, y + 0.007, dd - 0.005] });
    // Two steel brackets under each board: an arm under the board and a diagonal brace down to the tile (a triangle).
    for (const x of [-w / 2 + 0.1, w / 2 - 0.1]) {
      b.box('steel', STEEL_DARK, [0.016, 0.004, dd - 0.015], { at: [x, y - 0.027, (dd - 0.015) / 2] });
      const run = dd - 0.03;
      b.box('steel', STEEL_DARK, [0.012, Math.hypot(0.1, run), 0.004], { at: [x, y - 0.079, run / 2 + 0.004], rot: [Math.atan2(run, 0.1), 0, 0] });
    }
  }
  // Tins (printed labels from the shared atlas, P7-241) and bottles on the upper board (the three loose jars on the lower
  // board are knockable props the region adds).
  // P7-259: the tins were 5 cm pale steel cans with a cream label and read as white dots from the game camera. Now 7 cm
  // painted tins (a red, a mustard, a green and a red again, like the shop's own spice brands) with a bright label band
  // tinted to the tin, a silver lid with a rolled rim, so each one is a colour block from the floor.
  const labels = [LABEL_ATLAS.jars.chili, LABEL_ATLAS.jars.sesame, LABEL_ATLAS.jars.pepper, LABEL_ATLAS.jars.menma];
  const TINS: ReadonlyArray<[number, number]> = [
    [0xc0302a, 0xffb8a8],
    [0xd8a224, 0xfff0b8],
    [0x2f7a44, 0xc8f0c8],
    [0xb8282a, 0xffe0c8],
  ];
  const TIN_R = 0.035;
  for (let i = 0; i < 4; i++) {
    const [body, band] = pick(TINS, i);
    const h = 0.1 + (i % 3) * 0.012;
    const at: V3 = [-w / 2 + 0.07 + i * 0.085, SHELF.highTop, dd / 2 - 0.004];
    b.lathe('paint', body, [[TIN_R, 0], [TIN_R, h - 0.012], [0, h - 0.012]], { at }, 12);
    labelWrap(b, pick(labels, i), TIN_R + 0.0012, 0.018, h - 0.026, { at, rot: [0, 0.3 + i * 1.3, 0] }, 12, 1, band);
    // The lid: a silver cap a touch wider than the tin, a rolled rim, a flat top.
    b.lathe('metal', 0xc8ccd0, [[TIN_R + 0.002, h - 0.013], [TIN_R + 0.003, h - 0.006], [TIN_R + 0.001, h], [0, h]], { at }, 12);
  }
  for (let i = 0; i < 2; i++) {
    const h = 0.15 + i * 0.03;
    const at: V3 = [-w / 2 + 0.56 + i * 0.16, SHELF.highTop, dd / 2];
    // A soy or vinegar bottle: a shouldered glass lathe with a coloured cap.
    b.lathe('glass', i === 1 ? 0x8ab07a : 0x5a3a22, [[0.03, 0], [0.03, h * 0.7], [0.014, h * 0.9], [0.012, h]], { at }, 8);
    b.cyl('paint', i === 1 ? 0xd8c860 : 0xb8322a, 0.0135, 0.0135, 0.022, { at: [at[0], at[1] + h + 0.01, at[2]] }, 6);
  }
  // The hanging towel: a folded top on the board, then it hangs in front of the lip down to the counter.
  const tx = TOWEL.x - SHELF.cx;
  b.box('cloth', 0xcfd6dc, [0.2, 0.012, 0.06], { at: [tx, SHELF.lowTop + 0.006, dd - 0.04] });
  b.box('cloth', 0xcfd6dc, [0.2, SHELF.lowTop - COUNTER_H - 0.01, 0.008], { at: [tx, (SHELF.lowTop + COUNTER_H) / 2 + 0.003, dd + 0.0105] });
  for (const dy of [0.08, 0.14, 0.2]) b.box('cloth', 0x3a5a8a, [0.2, 0.012, 0.0095], { at: [tx, COUNTER_H + dy, dd + 0.0105] });
  b.box('cloth', 0xb8c0c8, [0.2, 0.02, 0.012], { at: [tx, COUNTER_H + 0.012, dd + 0.0105] });
}

const SPICE_SHELF = def({
  id: 'kit_spice_shelf',
  label: 'spice shelf with a hanging towel',
  family: 'furniture',
  size: [1, 1.751, 0.156],
  usedBy: ['ramen_kitchen'],
  surface: 'wood',
  shadow: true,
  build: spiceShelf,
  colliders: () => [box([SHELF.w / 2, 0.0125, SHELF.depth / 2], [0, SHELF.lowTop - 0.0125, SHELF.depth / 2]), box([SHELF.w / 2, 0.0125, SHELF.depth / 2], [0, SHELF.highTop - 0.0125, SHELF.depth / 2])],
});

/** A knockable spice jar (a dynamic prop the region wraps in a PropSpec): glass, coloured spice, a tin lid. */
/**
 * P7-241: the three spice jars on the shared label atlas. The glass shows its contents' colour (the glass surface is
 * opaque, so the jar is tinted, not see through), a printed label round it, and a cap of its own: chili a red flip top
 * shaker, sesame a cream domed sifter, pepper a black ribbed grinder.
 */
type JarKind = 'chili' | 'sesame' | 'pepper';
const JAR_LOOK: Record<JarKind, { contents: number; cap: number }> = {
  chili: { contents: 0xa0341f, cap: 0xc22e24 },
  sesame: { contents: 0xd2bc86, cap: 0xece4d0 },
  pepper: { contents: 0x4a4038, cap: 0x26231f },
};
const JAR_TOP = 0.084;
const jar = (id: string, kind: JarKind, height: number): PrefabDef =>
  def({
    id,
    label: 'spice jar (knockable)',
    family: 'small',
    size: [0.062, height, 0.062],
    usedBy: ['ramen_kitchen'],
    surface: 'metal',
    shadow: false,
    build(b) {
      const L = JAR_LOOK[kind];
      b.lathe('glass', L.contents, [[0.028, 0], [0.031, 0.004], [0.031, 0.074], [0.027, 0.081], [0.0255, JAR_TOP]], undefined, 12);
      labelWrap(b, LABEL_ATLAS.jars[kind], 0.0314, 0.016, 0.062, undefined, 12, 2);
      if (kind === 'chili') {
        b.cyl('paint', L.cap, 0.0275, 0.0275, 0.012, { at: [0, JAR_TOP + 0.006, 0] }, 12);
        labelDisc(b, LABEL_ATLAS.sifter, 0.021, JAR_TOP + 0.0122, undefined, 12);
        // The flip lid, open: a half disc hinged at the back, tilted up.
        b.add('paint', L.cap, new THREE.CylinderGeometry(0.026, 0.026, 0.003, 8, 1, false, Math.PI / 2, Math.PI), { at: [0, JAR_TOP + 0.016, -0.004], rot: [-0.9, 0, 0] });
      } else if (kind === 'sesame') {
        b.lathe('paint', L.cap, [[0.0278, JAR_TOP], [0.0285, JAR_TOP + 0.009], [0.026, JAR_TOP + 0.014], [0.021, JAR_TOP + 0.0152]], undefined, 12);
        labelDisc(b, LABEL_ATLAS.sifter, 0.021, JAR_TOP + 0.0152, undefined, 12);
      } else {
        // The grinder: a ribbed black crown (every other side pulled in) and its ribbed top.
        const g = new THREE.CylinderGeometry(0.029, 0.0285, 0.022, 16, 1, true);
        const pos = g.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
          const k = i % 17 % 2 ? 0.93 : 1;
          pos.setXYZ(i, pos.getX(i) * k, pos.getY(i), pos.getZ(i) * k);
        }
        g.computeVertexNormals();
        b.add('paint', L.cap, g, { at: [0, JAR_TOP + 0.011, 0] });
        labelDisc(b, LABEL_ATLAS.grinder, 0.027, JAR_TOP + 0.022, undefined, 12);
      }
    },
  });
const JARS = [jar('kit_jar_chili', 'chili', 0.099), jar('kit_jar_sesame', 'sesame', 0.099), jar('kit_jar_pepper', 'pepper', 0.106)];

/**
 * P7-242: a hanging cloth, both faces: a `w` x `h` sheet in the local XY plane facing +z, hung from its top edge (y = 0 down
 * to -h), its folds swinging out toward +z more toward the hem (never behind z = 0). `stripes` adds blue bands (front face
 * only, 1.5 mm out on the same folds) at those depths below the top.
 */
function drape(b: PartBuilder, color: number, w: number, h: number, xf: { at: V3; rot?: V3 }, seed: number, stripes: readonly number[] = [], sx = 8): void {
  const fold = (x: number, y: number): number => {
    const t = Math.min(1, -y / h);
    return (0.004 + 0.02 * t) * (0.5 + 0.5 * Math.sin(x * 34 + seed + t * 1.3)) + 0.003 * t * (1 + Math.sin(x * 83 + seed * 2));
  };
  const ROWS = 3;
  const sheet = (sw: number, sh: number, y0: number, nx: number, ny: number, out: number): THREE.PlaneGeometry => {
    const g = new THREE.PlaneGeometry(sw, sh, nx, ny);
    g.translate(0, y0 - sh / 2, 0);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      // The hem is not quite straight: a little lift where a fold swings out.
      const lift = y < -h + 1e-4 ? 0.008 * (0.5 + 0.5 * Math.sin(x * 34 + seed + 1.3)) : 0;
      // A stripe sits on the main sheet's facets (its rows are linear between the fold rows), not on the true fold curve.
      const k = Math.min(ROWS - 1, Math.max(0, Math.floor((-y / h) * ROWS)));
      const ya = (-k * h) / ROWS;
      const yb = (-(k + 1) * h) / ROWS;
      const f = out ? fold(x, ya) + ((y - ya) / (yb - ya)) * (fold(x, yb) - fold(x, ya)) : fold(x, y);
      p.setXYZ(i, x, y + lift, f + out);
    }
    g.computeVertexNormals();
    return g;
  };
  const front = sheet(w, h, 0, sx, ROWS, 0);
  const back = front.clone();
  const idx = back.getIndex() as THREE.BufferAttribute;
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i + 1);
    idx.setX(i + 1, idx.getX(i + 2));
    idx.setX(i + 2, a);
  }
  const n = back.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  b.add('cloth', color, front, xf);
  b.add('cloth', color, back, xf);
  for (const d of stripes) b.add('cloth', 0x3a5a8a, sheet(w, 0.012, -d, sx, 1, 0.0015), xf);
}

/**
 * Dish drying rack (P7-242, audit row 7): a wire rack of rails and tines holding eight plates on edge, standing in a drip
 * tray on a low steel stand, a hand towel thrown over the rack's east end. A cloth hangs from under the tray down the front
 * (the wall side) and both ends, so the rat hides under the stand (`hide_dish_rack`); the back (the room side) is open.
 * Colliders unchanged.
 */
function dishRack(b: PartBuilder): void {
  // The stand: four legs and two low stretchers.
  for (const [x, z] of [[-0.22, -0.15], [0.22, -0.15], [-0.22, 0.15], [0.22, 0.15]] as const) b.box('steel', STEEL_DARK, [0.02, 0.19, 0.02], { at: [x, 0.095, z] });
  for (const z of [-0.15, 0.15]) b.box('steel', STEEL_DARK, [0.42, 0.014, 0.01], { at: [0, 0.05, z] });
  // The drip tray: a shallow steel pan with a rim and a spout at the front east corner.
  b.box('steel', STEEL, [0.5, 0.008, 0.35], { at: [0, 0.196, 0] });
  for (const z of [-0.171, 0.171]) b.box('steel', STEEL_LIGHT, [0.5, 0.02, 0.008], { at: [0, 0.206, z] });
  for (const x of [-0.246, 0.246]) b.box('steel', STEEL_LIGHT, [0.008, 0.02, 0.334], { at: [x, 0.206, 0] });
  b.box('steel', STEEL_LIGHT, [0.03, 0.006, 0.03], { at: [0.235, 0.2, 0.185], rot: [0.3, 0, 0] });
  // The wire rack: base rails and cross wires, tines in pairs between the plates, top rails over the tines.
  const y0 = 0.205;
  const W = 0.006;
  for (const z of [-0.11, 0.11]) {
    b.box('steel', STEEL_LIGHT, [0.46, W, W], { at: [0, y0 + 0.004, z] });
    b.box('steel', STEEL_LIGHT, [0.46, W * 0.7, W * 0.7], { at: [0, y0 + 0.075, z] });
  }
  for (const x of [-0.22, -0.075, 0.075, 0.22]) b.box('steel', STEEL_LIGHT, [W, W, 0.26], { at: [x, y0 + 0.004, 0] });
  for (let i = 0; i <= 8; i++) for (const z of [-0.11, 0.11]) b.box('steel', STEEL_LIGHT, [0.004, 0.072, 0.004], { at: [-0.2 + i * 0.05, y0 + 0.04, z] });
  // Eight plates on edge in the slots, alternately white and cream, one indigo; each leans a little.
  const plates = [0xe6e2d6, 0xd9d4c4, 0xe6e2d6, 0x5a6f94, 0xd9d4c4, 0xe6e2d6, 0xd9d4c4, 0xe6e2d6];
  for (let i = 0; i < 8; i++) {
    const lean = 0.07 * Math.sin(i * 2.3);
    b.cyl('paint', pick(plates, i), 0.1, 0.072, 0.013, { at: [-0.175 + i * 0.05, y0 + 0.1, 0], rot: [0, 0, HALF_PI + lean] }, 12);
  }
  // The hand towel over the east end: a tent over the three end plates' tops, hanging down both faces of the rack.
  const tw = 0.15;
  const tx = 0.15;
  const g = new THREE.PlaneGeometry(tw, 0.46, 6, 10);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const s = p.getY(i); // along the cloth, -0.23 (front hem) to 0.23 (back hem)
    const a = Math.abs(s);
    // Round the plate tops (a circle of radius R about the plates' middle), then down past the rails, a little outward.
    const R = 0.107;
    const s1 = R * 1.2;
    const th = Math.min(a, s1) / R;
    const hang = Math.max(0, a - s1);
    // Soft folds that deepen as it falls, and an uneven hem.
    const z = Math.sign(s) * (R * Math.sin(th) + hang * 0.32 + hang * 0.09 * Math.sin(x * 70 + s * 8)) + 0.002 * Math.sin(x * 60 + s * 30);
    const y = y0 + 0.1 + R * Math.cos(th) - hang + (a > 0.22 ? 0.012 * Math.sin(x * 45 + s * 20) : 0);
    p.setXYZ(i, x + tx + 0.006 * Math.sin(s * 25), y, z);
  }
  g.computeVertexNormals();
  const back = g.clone();
  const idx = back.getIndex() as THREE.BufferAttribute;
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i + 1);
    idx.setX(i + 1, idx.getX(i + 2));
    idx.setX(i + 2, a);
  }
  const nb = back.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < nb.count; i++) nb.setXYZ(i, -nb.getX(i), -nb.getY(i), -nb.getZ(i));
  b.add('cloth', 0xd8dde2, g);
  b.add('cloth', 0xd8dde2, back);
  // The cloth hung from under the tray: down the front (wall side) and both ends, hem 3 cm off the floor.
  const col = 0xc4ceda;
  drape(b, col, 0.56, 0.165, { at: [0, 0.19, 0.182] }, 0.4, [0.1, 0.13]);
  drape(b, col, 0.38, 0.165, { at: [0.258, 0.19, -0.005], rot: [0, HALF_PI, 0] }, 1.7, [0.1, 0.13]);
  drape(b, col, 0.38, 0.165, { at: [-0.258, 0.19, -0.005], rot: [0, -HALF_PI, 0] }, 2.9, [0.1, 0.13]);
}

/** Dish drying rack on a low stand with cloth round it: a place to hide under. Back (room side) left open. */
const DISH_RACK_DEF = def({
  id: 'kit_dish_rack',
  label: 'wire dish rack with plates on a low stand, cloth round it',
  family: 'furniture',
  size: [0.56, 0.412, 0.395],
  usedBy: ['ramen_kitchen'],
  surface: 'cloth',
  shadow: true,
  build: dishRack,
  colliders: () => [box([0.25, 0.006, 0.175], [0, 0.196, 0]), ...([[-0.22, -0.15], [0.22, -0.15], [-0.22, 0.15], [0.22, 0.15]] as const).map(([x, z]): ColliderSpec => box([0.01, 0.095, 0.01], [x, 0.095, z]))],
});

/** Pantry sacks: three burlap sacks in a pile, 50 cm high at the top. Collider is one box (the rat climbs the west face). */
const PANTRY_SACKS = def({
  id: 'kit_sacks',
  label: 'pile of burlap rice sacks',
  family: 'container',
  size: [0.678, 0.543, 0.66],
  usedBy: ['ramen_kitchen'],
  surface: 'cloth',
  shadow: true,
  build(b) {
    const sack = (x: number, y: number, z: number, rot: number, w: number, h: number, d: number, tint: number): void => {
      b.sphere('burlap', tint, 0.5, { at: [x, y, z], rot: [0, rot, 0], scale: [w, h, d] }, 14);
      b.cyl('burlap', tint, 0.03, 0.05, 0.05, { at: [x + Math.cos(rot) * 0.0, y + h * 0.5 + 0.01, z], rot: [0.2, rot, 0.1] }, 8);
      b.torus('rubber', 0x7a2a22, 0.032, 0.004, { at: [x, y + h * 0.5 - 0.004, z], rot: [HALF_PI, 0, 0] }, 4, 10);
    };
    sack(-0.17, 0.13, 0.0, 0.1, 0.34, 0.26, 0.6, 0xf0e0c0);
    sack(0.17, 0.13, 0.0, -0.1, 0.34, 0.26, 0.58, 0xe6d4b0);
    sack(0.0, 0.38, 0.0, HALF_PI + 0.08, 0.34, 0.24, 0.6, 0xeeddb8);
    b.box('cardboard', 0xc8b088, [0.62, 0.004, 0.66], { at: [0, 0.002, 0] });
  },
  colliders: () => [box([0.35, 0.25, 0.35], [0, 0.25, 0])],
});

/**
 * P7-242 (audit row 18): a cook's wooden geta lying on its side. Built upright (a 26 x 11 cm plank with rounded corners on
 * two tall teeth, a navy thong strap from the toe hole to the two side holes) and turned onto its outer edge, so the plank
 * is a low wall and the two teeth stand out from it: the rat tucks into the channel between them (`hide_clog` sits in it,
 * 12 cm along). The channel's middle is at local x 0; the geta runs z -0.01 to 0.25. A placement with rot [0, 0, -PI / 2]
 * and y GETA.up stands it upright again.
 */
export const GETA = { len: 0.26, w: 0.11, plank: 0.024, tooth: 0.075, up: 0.0375 } as const;
/**
 * P7-259: the pair. On its own the geta on its side read as an abstract block from the game camera, so its partner stands
 * upright beside its heel (never on the channel's open +x side), turned: the upright one shows the
 * footbed, the strap and the teeth, and the one on its side then reads as the same shoe knocked over. It stands off the
 * heel end (local -z), turned, so its teeth show against the floor (right behind the plank they merged into it). Its centre.
 */
export const GETA_PARTNER = { x: -0.07, z: -0.24, yaw: 0.6 } as const;
function geta(b: PartBuilder): void {
  const { w, tooth: H } = GETA;
  b.group({ at: [H / 2, w / 2, 0], rot: [0, 0, HALF_PI] }, () => getaParts(b));
  b.group({ at: [GETA_PARTNER.x, 0, GETA_PARTNER.z], rot: [0, GETA_PARTNER.yaw, 0] }, () => b.group({ at: [0, 0, -0.12] }, () => getaParts(b)));
}
/** One geta built upright: teeth on the floor (y 0), plank on top, toe toward +z, the channel's middle at z 0.12. */
function getaParts(b: PartBuilder): void {
  const { len, w, plank: T, tooth: H } = GETA;
  const zc = 0.12;
  {
    // Raw pale kiri wood (matte `paper`: the old wood texture read black at this size). The plank: rounded toe and heel
    // corners, a darker worn footbed.
    b.bevelBox('paper', 0xd9bf98, [w, T, len], { axis: 'y', r: 0.022, seg: 3 }, { at: [0, H + T / 2, zc] });
    b.bevelBox('paper', 0x9a7c5a, [w - 0.02, 0.002, len - 0.05], { axis: 'y', r: 0.016, seg: 2 }, { at: [0, H + T + 0.0008, zc + 0.006] });
    // The teeth: as wide as the plank, 2 cm thick, about 3 cm in from the toe and heel.
    for (const tz of [zc - len / 2 + 0.045, zc + len / 2 - 0.05]) {
      b.bevelBox('paper', 0xc9ad86, [w, H, 0.021], { axis: 'x', r: [0.003, 0.003, 0, 0], seg: 1 }, { at: [0, H / 2, tz] });
      // A black rubber pad nailed under each tooth (kitchen geta grip a wet floor), 1 mm proud all round.
      b.box('paper', 0x2a2624, [w + 0.002, 0.006, 0.023], { at: [0, 0.003, tz] });
    }
    // The hanao: from the toe hole up over the instep and back down to a hole on each side.
    const top = H + T;
    const toe: V3 = [0, top + 0.002, zc + len / 2 - 0.045];
    for (const s of [-1, 1]) {
      b.tube('cloth', 0x24304a, [toe, [s * 0.012, top + 0.03, zc + 0.04], [s * 0.036, top + 0.032, zc - 0.01], [s * 0.045, top + 0.012, zc - 0.035], [s * 0.046, top + 0.001, zc - 0.04]], 0.0055, undefined, 4, 8);
    }
    b.sphere('cloth', 0x8a2a2a, 0.008, { at: [toe[0], toe[1] + 0.004, toe[2]] }, 5);
  }
}

/** The geta pair by the back door: one on its side (the rat tucks in between its teeth), its partner upright behind it (P7-259). Was a white rubber clog until P7-242. */
const CLOG = def({
  id: 'kit_clog',
  label: 'pair of wooden geta, one on its side',
  family: 'small',
  size: [0.22, 0.139, 0.62],
  usedBy: ['ramen_kitchen'],
  surface: 'wood',
  shadow: true,
  build: geta,
});

/** A mop leaning against the wall: wooden pole and a grey string head (wall at z = 0, lean toward +z). */
const MOP = def({
  id: 'kit_mop',
  label: 'mop with a grey string head',
  family: 'utility',
  size: [0.176, 1.086, 0.38],
  usedBy: ['ramen_kitchen'],
  surface: 'cloth',
  shadow: true,
  build(b) {
    b.cyl('wood', 0xc9a46a, 0.013, 0.013, 1.1, { at: [0, 0.55, 0.14], rot: [-0.25, 0, 0] }, 8);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      b.cyl('cloth', i % 2 ? 0xb0b2ae : 0x9a9c98, 0.007, 0.006, 0.2, { at: [Math.cos(a) * 0.05, 0.1, 0.3 + Math.sin(a) * 0.035], rot: [Math.sin(a) * 0.32, 0, -Math.cos(a) * 0.32] }, 5);
    }
    b.box('paint', 0x2a2d32, [0.12, 0.03, 0.05], { at: [0, 0.16, 0.28] });
  },
});

/** A wicker basket with a folded blanket (past era: the kitten basket by the back door). */
const KITTEN_BASKET = def({
  id: 'kit_kitten_basket',
  label: 'kitten basket with a blanket',
  family: 'container',
  size: [0.368, 0.14, 0.364],
  usedBy: ['ramen_kitchen', 'back_alley'],
  surface: 'cloth',
  shadow: true,
  build(b) {
    // P4-026: pale willow (the kit's wood reads dark: at 0xb8895a it was a dark tub under the flashback's sepia).
    b.cyl('wood', 0xe8c890, 0.175, 0.15, 0.12, { at: [0, 0.06, 0] }, 18, true);
    b.cyl('wood', 0xc8a070, 0.15, 0.15, 0.01, { at: [0, 0.005, 0] }, 18);
    b.torus('wood', 0xf2d8a8, 0.176, 0.008, { at: [0, 0.12, 0], rot: [HALF_PI, 0, 0] }, 5, 22);
    b.cyl('cloth', 0xc88a8a, 0.15, 0.15, 0.06, { at: [0, 0.07, 0], scale: [1, 1, 1] }, 18);
    b.sphere('cloth', 0xd8a0a0, 0.06, { at: [0.04, 0.11, 0.02], scale: [1.4, 0.5, 1] }, 10);
  },
  colliders: () => [{ shape: 'cylinder', pos: [0, 0.06, 0], halfHeight: 0.06, radius: 0.16 }],
});

/**
 * P4-011 (past era): the old cook's low wooden step (a fumidai) in front of the sink: three worn slats on two side runners,
 * 15 cm tall. The kitten's one hop of the kitchen (it hops 0.15 m and no more).
 */
const STEP_BOARD = def({
  id: 'kit_step_board',
  label: 'low wooden step in front of the sink',
  family: 'furniture',
  size: [0.5, 0.15, 0.3],
  usedBy: ['ramen_kitchen'],
  surface: 'wood',
  shadow: true,
  build(b) {
    // Two runners on edge, a cross bar between them underneath, and the three top slats (the middle one most worn).
    // Pale, scrubbed cedar (the kit's wood reads dark: these are lifted so the step shows against the counter's shadow).
    for (const sx of [-1, 1]) b.box('wood', 0xd0a878, [0.03, 0.128, 0.3], { at: [sx * 0.21, 0.064, 0] });
    b.box('wood', 0xb89060, [0.39, 0.03, 0.03], { at: [0, 0.05, 0] });
    for (const [i, c] of [[-1, 0xe6c49a], [0, 0xf0d2aa], [1, 0xe2be92]] as const) b.box('wood', c, [0.5, 0.022, 0.092], { at: [0, 0.139, i * 0.1] });
    // Nail heads over the runners, and a dark scuff on the middle slat where the cook stands.
    for (const sx of [-1, 1]) for (const i of [-1, 0, 1]) b.cyl('steel', 0x4a4440, 0.004, 0.004, 0.002, { at: [sx * 0.21, 0.151, i * 0.1] }, 6);
    b.box('wood', 0xb89468, [0.2, 0.001, 0.07], { at: [0.02, 0.1505, 0] });
  },
  colliders: () => [box([0.25, 0.075, 0.15], [0, 0.075, 0])],
});

/** The exhaust hood over the range and its duct up to the ceiling (no collider: far above the rat). Back at z = 0 (the wall). */
const HOOD = def({
  id: 'kit_hood',
  label: 'steel exhaust hood and duct',
  family: 'furniture',
  size: [1.2, 3, 0.855],
  usedBy: ['ramen_kitchen'],
  surface: 'metal',
  shadow: false,
  build(b) {
    const g = new THREE.CylinderGeometry(0.3536, 0.8485, 0.3, 4, 1, false);
    g.rotateY(Math.PI / 4);
    b.add('steel', STEEL, g, { at: [0, 1.75, 0.42], scale: [1, 1, 0.708] });
    b.box('steel', STEEL_DARK, [1.2, 0.03, 0.85], { at: [0, 1.6, 0.425] });
    b.box('steel', STEEL, [0.5, 1.1, 0.4], { at: [0, 2.45, 0.2] });
    // P2-175: the underside is the hood's grease filters, lit warm by its own lamps. It was a flat dark grey panel that no
    // light reached (the tubes are above it): from the spice shelf it read as a black void over the tile wall.
    // Galvanised sheet ('enamel'): the brushed steel grain read as wooden planks under the lamps' warm wash (as in P2-048).
    b.box('enamel', 0x5a6068, [1.1, 0.01, 0.75], { at: [0, 1.589, 0.425] });
    for (const cx of [-0.28, 0.28]) {
      // A baffle filter: a frame and angled slats along x, the middle ones browned with grease.
      b.box('enamel', 0x80868e, [0.5, 0.012, 0.012], { at: [cx, 1.578, 0.06] });
      b.box('enamel', 0x80868e, [0.5, 0.012, 0.012], { at: [cx, 1.578, 0.4] });
      for (const sx of [-1, 1]) b.box('enamel', 0x80868e, [0.012, 0.012, 0.35], { at: [cx + sx * 0.244, 1.578, 0.23] });
      for (let i = 0; i < 9; i++) {
        const z = 0.08 + i * 0.038;
        b.box('enamel', i >= 3 && i <= 5 ? 0x7e7a72 : 0x9aa0a8, [0.476, 0.022, 0.003], { at: [cx, 1.576, z], rot: [i % 2 === 0 ? 0.6 : -0.6, 0, 0] });
      }
    }
    // The grease gutter along the front of the filters, a drip of old oil at its end.
    b.box('enamel', 0x80868e, [1.06, 0.018, 0.022], { at: [0, 1.576, 0.43] });
    b.sphere('enamel', 0x6a4a22, 0.006, { at: [0.5, 1.564, 0.43], scale: [1, 1.8, 1] }, 6);
    // The lamps' warm wash on the filters and the underside (additive, facing down).
    for (const x of [-0.3, 0.3]) {
      const g = new THREE.PlaneGeometry(0.62, 0.7, 8, 4);
      g.rotateX(HALF_PI);
      const f = b.parts.length;
      b.add('haze', 0x6a5236, g, { at: [x, 1.566, 0.4] });
      b.shade(f, (px, _y, pz) => {
        const u = Math.min(1, Math.abs(px - x) / 0.31);
        const v = Math.min(1, Math.abs(pz - 0.45) / 0.35);
        return 0.4 * (1 - u * u) * (1 - u * u) * (1 - v * v) * (1 - v * v);
      });
    }
    // P2-067: a rat on the range's back shelf has its camera under the hood, 20 cm from these bulbs: smaller and a little
    // dimmer, so they do not bloom into a white disc there (from the floor they still read as two warm lamps).
    for (const x of [-0.3, 0.3]) b.sphere('glow', 0xd8b07c, 0.022, { at: [x, 1.575, 0.5], scale: [1, 0.45, 1] }, 8);
    // P2-088: the two warm hood lamps leave soft pools on the range top and a wash on the tile behind it (additive, render
    // only: the stealth light there is the range pilot's). One of the warm pools of the night kitchen.
    for (const x of [-0.3, 0.3]) floorHaze(b, 0x9a6430, x, 0.5, 0.5, 0.44, 0.55, RANGE_H + 0.004);
    ventHaze(b, 0x7a5028, 0, 0.004, 1.0, RANGE_H + 0.02, 1.5 - RANGE_H, 0.3, true);
  },
});

/** A back door with a frame and a 4 cm gap under it where the alley's sodium light leaks in. Wall at z = 0, door stands out toward +z. */
const BACK_DOOR = def({
  id: 'kit_back_door',
  label: 'steel back door with a gap under it',
  family: 'furniture',
  size: [1.04, 2.065, 0.17],
  usedBy: ['ramen_kitchen'],
  surface: 'metal',
  shadow: false,
  build(b) {
    // The slab, with its bottom hinge side corner rusted out (P2-048): the door is built round that ragged notch.
    b.box('steel', 0xd0d6dc, [0.9, 1.88, 0.04], { at: [0, 0.12 + 0.94, 0.02] });
    b.box('steel', 0xd0d6dc, [0.79, 0.08, 0.04], { at: [0.055, 0.08, 0.02] });
    for (let i = 0; i < 9; i++) {
      // Rust scale round the notch (x -0.45 to -0.34, y 0.04 to 0.12), flaking outward.
      const a = (i / 8) * Math.PI * 0.5;
      const rx = -0.45 + 0.11 * Math.sin(a) + 0.004 * Math.sin(i * 7.1);
      const ry = 0.04 + 0.08 * Math.cos(a) * (0.9 + 0.1 * Math.sin(i * 3.3));
      b.box('rust', i % 2 ? 0x8a5a3a : 0x6a4028, [0.022, 0.016, 0.042], { at: [rx, ry, 0.02], rot: [0, 0, a + 0.3 * Math.sin(i)] });
    }
    b.box('rust', 0x7a4a30, [0.03, 0.004, 0.02], { at: [-0.4, 0.002, 0.07], rot: [0, 0.7, 0] });
    // Two recessed panels and a stiffener bar between them, a peephole and a hazard plate.
    for (const [y, h] of [[0.72, 0.9], [1.62, 0.6]] as const) b.box('steel', STEEL_DARK, [0.74, h, 0.008], { at: [0, y, 0.044] });
    b.box('steel', STEEL_LIGHT, [0.86, 0.04, 0.012], { at: [0, 1.22, 0.046] });
    b.cyl('metal', 0x2a2d32, 0.012, 0.012, 0.012, { at: [0, 1.52, 0.048], rot: [HALF_PI, 0, 0] }, 10);
    for (const s of [-1, 1]) b.box('steel', STEEL_DARK, [0.07, 2.06, 0.07], { at: [s * 0.485, 1.03, 0.035] });
    b.box('steel', STEEL_DARK, [1.04, 0.07, 0.07], { at: [0, 2.03, 0.035] });
    // The 4 cm gap under the door is real now: a torn rubber sweep hangs in strips, one strip lies curled on the floor.
    // P2-048 attempt 3: dark grey rubber with a little sheen (the painted metal grain reads as moulded rubber), each strip
    // wavy and torn along its bottom edge, scuffed paler where it dragged on the threshold; never flat black slabs.
    for (let i = 0; i < 6; i++) {
      const x = -0.3 + i * 0.13;
      const len = [0.1, 0.06, 0.11, 0.04, 0.09, 0.07][i] as number;
      const drop = [0.012, 0.008, 0.014, 0.006, 0.012, 0.01][i] as number;
      const g = new THREE.BoxGeometry(len, drop, 0.003, 8, 2, 1);
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      for (let k = 0; k < pos.count; k++) {
        const px = pos.getX(k), py = pos.getY(k);
        // Torn bottom edge (ragged length) and a slow wave along the strip.
        if (py < 0) pos.setY(k, py + drop * 0.35 * (0.5 + 0.5 * Math.sin(px * 310 + i * 1.7)) * (0.5 + 0.5 * Math.sin(px * 97 + i)));
        pos.setZ(k, pos.getZ(k) + 0.0025 * Math.sin(px * 60 + i * 2.1));
      }
      const f = b.parts.length;
      b.add('enamel', 0x3c3c40, g, { at: [x, 0.04 - drop / 2, 0.044], rot: [-0.3, 0, 0.04 * (i % 2 ? 1 : -1)] });
      // The sweep's moulded rib along its top: a rounded bead that catches the light.
      b.cyl('enamel', 0x5a5a60, 0.0016, 0.0016, len, { at: [x, 0.0375, 0.0455], rot: [0, 0, HALF_PI + 0.04 * (i % 2 ? 1 : -1)] }, 8);
      b.shade(f, (_px, py) => 0.75 + 0.6 * Math.max(0, 0.04 - drop * 0.6 - py) / (drop * 0.4));
    }
    b.tube('enamel', 0x3c3c40, [[0.18, 0.003, 0.08], [0.22, 0.004, 0.1], [0.25, 0.006, 0.09], [0.24, 0.003, 0.07]], 0.0025, undefined, 5, 10);
    b.box('metal', 0xc8ccd2, [0.03, 0.14, 0.04], { at: [0.36, 1.0, 0.065] });
    b.box('metal', 0xc8ccd2, [0.05, 0.05, 0.02], { at: [0.36, 1.16, 0.052] });
    b.box('steel', STEEL_LIGHT, [0.86, 0.22, 0.008], { at: [0, 0.15, 0.047] });
    // The gap itself (P2-048 attempt 2): a worn steel threshold saddle under the door, rusted at its ends and polished in
    // the middle, grit and a ginkgo leaf blown in from the alley, a cigarette butt, a damp stain, dust on the kitchen side.
    b.box('steel', 0xa8a69e, [0.9, 0.005, 0.09], { at: [0.05, 0.0025, -0.015] });
    for (const x of [-0.39, 0.49]) b.box('rust', 0x7a5236, [0.035, 0.0052, 0.088], { at: [x, 0.0026, -0.015] });
    for (let i = 0; i < 9; i++) b.box('steel', 0x8a8880, [0.86, 0.0006, 0.0012], { at: [0.05, 0.0053, -0.05 + i * 0.009] });
    b.group({ rot: [-HALF_PI, 0, 0], at: [0, 0.0058, 0] }, () => {
      wallFilm(b, 0.06, 0.015, 0, 0.5, 0.07, 0xd0ccc0);
      wallFilm(b, -0.2, 0.02, 0, 0.22, 0.08, 0x2a2a2c);
    });
    dustPatch(b, 0.1, 0.07, 0.4, 0.04, 17, 0x8a857a);
    for (let i = 0; i < 16; i++) {
      const h = (k: number): number => {
        const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
        return v - Math.floor(v);
      };
      const x = -0.35 + 0.8 * h(1);
      const z = -0.05 + 0.13 * h(2);
      const r = 0.0015 + 0.002 * (i % 3) / 2;
      b.add('concrete', i % 2 ? 0x6a6660 : 0x8a847a, new THREE.IcosahedronGeometry(r, 0), { at: [x, (z < 0.03 ? 0.005 : 0) + r * 0.5, z], scale: [1, 0.6, 1] });
    }
    // A ginkgo leaf (a fan) and the butt, both lying in the gap.
    const leaf = new THREE.CircleGeometry(0.016, 8, 0, 1.8);
    leaf.rotateX(-HALF_PI);
    b.add('paper', 0xc8a83a, leaf, { at: [0.12, 0.0058, -0.03], rot: [0, 2.2, 0] });
    b.box('paper', 0x8a7a2a, [0.0012, 0.0008, 0.02], { at: [0.11, 0.0059, -0.018], rot: [0, 0.7, 0] });
    b.cyl('paper', 0xe8e2d4, 0.0038, 0.0038, 0.022, { at: [-0.08, 0.0088, -0.005], rot: [HALF_PI, 0, 1.1] }, 8);
    b.cyl('paper', 0xc8803a, 0.0039, 0.0039, 0.008, { at: [-0.088, 0.0088, 0.0], rot: [HALF_PI, 0, 1.1] }, 8);
    // The alley's light under the door is real (the step outside is lit, region light outside); only a faint warm haze
    // where it spills over the threshold onto the kitchen floor (additive, fading out, never a strip).
    const spill = new THREE.PlaneGeometry(0.8, 0.07);
    spill.rotateX(-HALF_PI);
    const sf = b.parts.length;
    b.add('haze', 0x9a5a20, spill, { at: [0.04, 0.0062, 0.0] });
    b.shade(sf, (x, _y, z) => 0.6 * Math.max(0, 1 - Math.abs(z) / 0.035) * Math.max(0, 1 - Math.pow(Math.abs(x - 0.04) / 0.4, 4)));
  },
  colliders: () => [box([0.45, 0.98, 0.02], [0, 0.98, 0.02]), box([0.025, 1.03, 0.035], [-0.485, 1.03, 0.035]), box([0.025, 1.03, 0.035], [0.485, 1.03, 0.035])],
});

/**
 * Wear on the back door mat (P2-086: from the follow camera the old pale ribs read as brown wooden boards): soft mud
 * tracked in from the alley along the door side, a pale trodden path down the middle, grit, and coir bristles fraying
 * out of both short ends. Origin at the mat's middle on the floor; the mat's top is 12 mm up.
 */
const DOOR_MAT_W = DOOR_MAT.x1 - DOOR_MAT.x0;
const DOOR_MAT_D = DOOR_MAT.z1 - DOOR_MAT.z0;
const DOOR_MAT_WEAR = def({
  id: 'kit_door_mat_wear',
  label: 'mud, a trodden path and frayed bristles on the back door mat',
  family: 'small',
  size: [1.124, 0.0155, 0.516],
  usedBy: ['ramen_kitchen'],
  surface: 'cloth',
  shadow: false,
  build(b) {
    const top = 0.012;
    const hw = DOOR_MAT_W / 2, hd = DOOR_MAT_D / 2;
    // Mud along the door side (+z), in blotches, never a strip.
    for (let i = 0; i < 6; i++) dustPatch(b, -hw * 0.75 + i * hw * 0.3, hd * (0.45 + 0.12 * Math.sin(i * 2.3)), 0.11 + 0.03 * (i % 2), 0.09, 300 + i, i % 2 ? 0x3a3026 : 0x4a3e30, top);
    // The trodden path: paler, flattened fibre down the middle toward the door.
    dustPatch(b, 0.05, 0.02, 0.16, hd * 0.85, 311, 0xb4a488, top);
    dustPatch(b, -0.2, -0.08, 0.12, 0.12, 312, 0x5a4c3a, top);
    // Grit on the mat.
    for (let i = 0; i < 14; i++) {
      const h = (k: number): number => {
        const v = Math.sin(i * 91.7 + k * 47.3) * 43758.5453;
        return v - Math.floor(v);
      };
      const r = 0.0015 + 0.0015 * h(3);
      b.add('concrete', i % 2 ? 0x5a544c : 0x7a7064, new THREE.IcosahedronGeometry(r, 0), { at: [(h(1) - 0.5) * DOOR_MAT_W * 0.8, top + r * 0.5, hd * 0.2 + h(2) * hd * 0.7], scale: [1, 0.6, 1] });
    }
    // Coir bristles fraying out of both short ends: stiff strands, a few bent.
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 36; i++) {
        const t = (Math.sin(i * 12.9898 + sx * 7.1) * 43758.5453) % 1;
        const f = Math.abs(t);
        const len = 0.006 + 0.008 * f;
        const z = -hd + 0.01 + ((DOOR_MAT_D - 0.02) * (i + 0.5 * f)) / 36;
        b.box('cloth', i % 3 ? 0x7a6a50 : 0x9a8a6a, [len, 0.0012, 0.0012], { at: [sx * (hw + len / 2 - 0.002), 0.0016 + 0.006 * f, z], rot: [0, (f - 0.5) * 0.6, -sx * 0.25 * f] });
      }
    }
  },
});

export const KITCHEN_PREFABS: readonly PrefabDef[] = [
  COUNTER_A,
  COUNTER_B,
  ISLAND,
  RANGE_DEF,
  POT_OPEN,
  POT_LID,
  LADLE,
  BOWL_STACK,
  SCALLION,
  MENMA_JAR,
  CHASHU_TRAY,
  RICE_COOKER,
  FRIDGE_DEF,
  FRIDGE_OLD,
  SPICE_SHELF,
  ...JARS,
  DISH_RACK_DEF,
  PANTRY_SACKS,
  CLOG,
  MOP,
  KITTEN_BASKET,
  STEP_BOARD,
  HOOD,
  BACK_DOOR,
  DOOR_MAT_WEAR,
];

export const JAR_IDS = JARS.map((j) => j.id);
