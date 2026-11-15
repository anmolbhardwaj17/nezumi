import type { PartBuilder, V3 } from '../../prefabs/parts';
import type { PropMatId } from '../../prefabs/propMats';
import type { DecalPlacement } from '../../prefabs/decals';
import type { SignSpec } from '../../signage/draw';
import { LABEL_ATLAS, labelBox } from '../../prefabs/labelAtlas';
import type { Surface } from '../../../systems/noise';
import { DOCK_DOOR, PALLET, WEST_DOOR, WH } from './layout';
import { CRANE } from './docksLayout';

/**
 * P7-279 the warehouse's goods and walls (docs/environment_audit.md, Harbor): the floor read as a test level (bare corrugated
 * walls over an empty concrete floor, a few boxes). Dressed with:
 *   - a pallet rack along the east wall (blue uprights, orange beams), its three bays stocked with wrapped loads, carton stacks,
 *     sacks and drums on pallets, two places empty;
 *   - an aisle of goods along the south wall east of the Kujo man's lane, one along the north wall under the floodlight rail
 *     (a pallet jack parked with a pallet of cartons on its forks), and a corner of stock by the west door;
 *   - a desk with a clipboard, a mug and binders by the dock door, a chair, a notice board, hard hats and a hi-vis vest on hooks;
 *   - three wall extinguishers (stand ins until the shared prefab of P7-288), marker plates, conduit along the plinths, signs from
 *     the word list (`WAREHOUSE_SIGNS`), and strip lights hung from the roof deck;
 *   - floor paint (bay lines, the rack's line), painted arrows (`decal_hazard_arrow_floor`) and oil stains (`WAREHOUSE_DECALS`).
 * Every piece is on the region's existing prop surfaces (and the label atlas), and off routes A and B, the staff lanes, M44's and
 * M46's walks, the hide spots and the doors (`dressing.test` checks the footprints).
 */

const HALF_PI = Math.PI / 2;

/** A solid on the floor (a collider from y 0 to `top`), for the build and the layout tests. */
export interface Footprint {
  id: string;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  top: number;
  surface: Surface;
}

/** The pallet rack on the east wall: the uprights' z, the bays between them, the beam levels (their tops). */
export const RACK = { x0: 28.78, x1: 29.88, uprights: [4.15, 6.2, 8.25, 9.75, 11.55], bays: [[4.15, 6.2], [6.2, 8.25], [9.75, 11.55]] as const, beams: [1.35, 2.7], top: 4.0, post: 0.08 } as const;

/** The desk by the dock door, against the north wall. */
export const DESK = { x0: 27.2, x1: 28.5, z0: 17.22, z1: 17.86, top: 0.74 } as const;

type LoadKind = 'wrap' | 'wrapDark' | 'cartons' | 'sacks' | 'drums' | 'pallets' | 'none';
interface Load {
  id: string;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** The pallet's foot. */
  y: number;
  kind: LoadKind;
  /** The load's height over its pallet (wraps, cartons, sacks), or the number of pallets for `pallets`. */
  h: number;
}

/** Rack places: bay, slot (two pallets a bay), level (0 the floor, 1 and 2 the beams). */
const RACK_LOADS: ReadonlyArray<readonly [number, number, number, LoadKind, number]> = [
  [0, 0, 0, 'drums', 0], [0, 1, 0, 'wrap', 1.0], [0, 0, 1, 'cartons', 0.9], [0, 1, 1, 'cartons', 0.6], [0, 0, 2, 'wrapDark', 0.95], [0, 1, 2, 'none', 0],
  [1, 0, 0, 'sacks', 0.56], [1, 1, 0, 'cartons', 0.9], [1, 0, 1, 'wrap', 1.0], [1, 1, 1, 'pallets', 2], [1, 0, 2, 'cartons', 0.6], [1, 1, 2, 'wrap', 0.9],
  [2, 0, 0, 'wrap', 1.05], [2, 1, 0, 'cartons', 0.6], [2, 0, 1, 'none', 0], [2, 1, 1, 'sacks', 0.42], [2, 0, 2, 'wrapDark', 0.9], [2, 1, 2, 'cartons', 0.9],
];

const rackLoads = (): Load[] =>
  RACK_LOADS.filter((l) => l[3] !== 'none').map(([bay, slot, level, kind, h]) => {
    const [b0, b1] = RACK.bays[bay] as readonly [number, number];
    const half = (b1 - b0) / 2;
    const z0 = b0 + slot * half + 0.06;
    return { id: `rack_${bay}${slot}${level}`, x0: RACK.x0 + 0.05, x1: RACK.x1 - 0.05, z0, z1: z0 + half - 0.12, y: level === 0 ? 0 : (RACK.beams[level - 1] as number), kind, h };
  });

/** Goods on the floor: the south aisle, the north aisle, the corner by the west door. */
const FLOOR_LOADS: readonly Load[] = [
  { id: 'south_wrap', x0: 23.55, x1: 24.75, z0: 2.15, z1: 3.15, y: 0, kind: 'wrap', h: 1.15 },
  { id: 'south_cartons', x0: 24.9, x1: 26.1, z0: 2.15, z1: 3.15, y: 0, kind: 'cartons', h: 0.9 },
  { id: 'south_drums', x0: 23.6, x1: 24.8, z0: 3.75, z1: 4.75, y: 0, kind: 'drums', h: 0 },
  { id: 'north_wrap', x0: 14.3, x1: 15.5, z0: 16.85, z1: 17.85, y: 0, kind: 'wrapDark', h: 1.0 },
  { id: 'north_cartons', x0: 18.7, x1: 19.9, z0: 16.85, z1: 17.85, y: 0, kind: 'cartons', h: 0.6 },
  { id: 'north_sacks', x0: 20.2, x1: 21.4, z0: 16.85, z1: 17.85, y: 0, kind: 'sacks', h: 0.56 },
  { id: 'north_empties', x0: 14.35, x1: 15.55, z0: 15.35, z1: 16.35, y: 0, kind: 'pallets', h: 5 },
  { id: 'west_wrap', x0: 6.3, x1: 7.5, z0: 4.0, z1: 5.0, y: 0, kind: 'wrap', h: 1.2 },
  { id: 'west_sacks', x0: 9.5, x1: 10.7, z0: 3.85, z1: 4.85, y: 0, kind: 'sacks', h: 0.42 },
  // Two loads staged in the forklift's lane, waiting for the door (they read past the trolley from the floor).
  { id: 'stage_cartons', x0: 17.7, x1: 18.9, z0: 10.55, z1: 11.55, y: 0, kind: 'cartons', h: 0.9 },
  { id: 'stage_wrap', x0: 19.3, x1: 20.5, z0: 7.35, z1: 8.35, y: 0, kind: 'wrapDark', h: 1.1 },
];

/** The pallet jack, parked on the north aisle with a pallet of cartons on its forks (the handle to the west). */
export const JACK = { x0: 19.3, x1: 20.5, z0: 14.85, z1: 15.85, forks: 0.09, handleX: 18.95 } as const;
const JACK_LOAD: Load = { id: 'jack_cartons', x0: JACK.x0, x1: JACK.x1, z0: JACK.z0, z1: JACK.z1, y: JACK.forks - 0.016, kind: 'cartons', h: 0.6 };

/** Loose cartons on the floor (no pallet): centre x, z, size w, d, h, yaw, y. */
const LOOSE_CARTONS: ReadonlyArray<readonly [number, number, number, number, number, number, number]> = [
  [25.62, 4.05, 0.5, 0.4, 0.35, 0.08, 0],
  [26.12, 4.12, 0.45, 0.4, 0.35, -0.12, 0],
  [25.85, 4.1, 0.42, 0.36, 0.3, 0.32, 0.35],
  [6.48, 5.6, 0.4, 0.5, 0.35, 0.05, 0],
  [6.5, 6.18, 0.4, 0.5, 0.35, -0.06, 0],
  [6.47, 5.88, 0.36, 0.44, 0.3, 0.2, 0.35],
];

/** Rope coils on the floor: x, z, radius, turns. */
export const COILS: ReadonlyArray<readonly [number, number, number, number]> = [
  [27.25, 4.75, 0.34, 7],
  [8.4, 6.55, 0.3, 6],
];

/** Drums standing loose (`drum_steel`, 0.3 m round): x, z, yaw. */
export const LOOSE_DRUMS: ReadonlyArray<readonly [number, number, number]> = [
  [8.5, 4.45, 0.4],
  [9.15, 4.95, 1.7],
];

/** Wall extinguishers (stand ins for P7-288's prefab): the wall point at the bracket, the direction out of the wall. */
export const EXTINGUISHERS: ReadonlyArray<{ id: string; at: V3; out: 'x+' | 'z+' | 'z-' }> = [
  { id: 'ext_dock', at: [DOCK_DOOR.x0 - 0.42, 0.55, WH.z1], out: 'z-' },
  { id: 'ext_west', at: [WH.x0, 0.55, WEST_DOOR.z1 + 0.55], out: 'x+' },
  { id: 'ext_south', at: [18.0, 0.55, WH.z0 + 0.22], out: 'z+' },
];

/** Every floor solid the dressing adds (the rack's floor level, the floor loads, the jack, the desk, loose cartons, coils). */
export function dressingSolids(): Footprint[] {
  const out: Footprint[] = [];
  for (const l of [...rackLoads(), ...FLOOR_LOADS, JACK_LOAD]) {
    if (l.y > 0.2) continue;
    out.push({ id: l.id, x0: l.x0, x1: l.x1, z0: l.z0, z1: l.z1, top: loadTop(l), surface: l.kind === 'drums' || l.kind === 'pallets' ? 'wood' : 'cloth' });
  }
  for (const z of RACK.uprights) out.push({ id: `rack_post_${z}`, x0: RACK.x0, x1: RACK.x0 + RACK.post, z0: z - RACK.post / 2, z1: z + RACK.post / 2, top: RACK.top, surface: 'metal' });
  out.push({ id: 'jack_body', x0: JACK.handleX - 0.05, x1: JACK.x0, z0: JACK.z0 + 0.25, z1: JACK.z1 - 0.25, top: 0.32, surface: 'metal' });
  out.push({ id: 'desk', x0: DESK.x0, x1: DESK.x1, z0: DESK.z0, z1: DESK.z1, top: DESK.top, surface: 'metal' });
  LOOSE_CARTONS.forEach(([x, z, w, d], i) => out.push({ id: `carton_${i}`, x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, top: 0.35, surface: 'cloth' }));
  COILS.forEach(([x, z, r, n], i) => out.push({ id: `coil_${i}`, x0: x - r, x1: x + r, z0: z - r, z1: z + r, top: 0.022 + n * 0.038, surface: 'cloth' }));
  return out;
}

/** A load's top (its collider). Drums are the library's 0.91 m drum on a pallet. */
function loadTop(l: Load): number {
  if (l.kind === 'drums') return l.y + PALLET.h + 0.91;
  if (l.kind === 'pallets') return l.y + PALLET.h * l.h;
  return l.y + PALLET.h + l.h;
}

export interface WarehouseDressKit {
  pb: PartBuilder;
  pbHigh: PartBuilder;
  highY: number;
  pbox(mat: PropMatId, color: number, min: V3, max: V3, rot?: V3, high?: boolean): void;
  pcyl(mat: PropMatId, color: number, a: V3, c: V3, r: number, seg?: number, high?: boolean): void;
  col(min: V3, max: V3, tag: string, surface: Surface): void;
  /** One pallet on the region's board mesh (`stackPallets`), its foot at `y`. */
  pallets(x0: number, z0: number, x1: number, z1: number, y: number, n: number, seed: number): void;
  small(id: string, x: number, y: number, z: number, yaw: number): void;
}

const C = {
  upright: 0x2c5a8a,
  beam: 0xc8561c,
  guard: 0xd0b030,
  black: 0x24282a,
  steel: 0x6c747a,
  dark: 0x3e454a,
  kraft: 0xa8865a,
  wrap: 0x939ca2,
  wrapDark: 0x34506a,
  sack: 0x9a8458,
  sackPale: 0xb8a77e,
  rope: 0xa08a60,
  strap: 0xc4bca0,
  red: 0xa0261c,
  desk: 0x62726c,
  line: 0x9a8428,
  white: 0xd8d4c8,
} as const;

const hash = (n: number): number => {
  const x = Math.sin(n * 91.7 + 3.3) * 43758.5453;
  return x - Math.floor(x);
};

/** The builder for a part at height `y` (the high builder keeps parts over `highY` out of the floor's corner darkening). */
function at(k: WarehouseDressKit, y: number): { b: PartBuilder; off: number; high: boolean } {
  return y >= k.highY ? { b: k.pbHigh, off: k.highY, high: true } : { b: k.pb, off: 0, high: false };
}

/** A printed kraft carton, centred on x, z, its foot at y. */
function carton(k: WarehouseDressKit, x: number, y: number, z: number, w: number, d: number, h: number, yaw: number, tint: number, rot: V3 = [0, 0, 0]): void {
  const { b, off } = at(k, y);
  const A = LABEL_ATLAS.carton;
  labelBox(b, [w, h, d], { front: A, back: A, side: A, top: A, bottom: A }, { at: [x, y + h / 2 - off, z], rot: [rot[0], yaw, rot[2]] }, tint);
}

const TINTS = [0xffffff, 0xece4d6, 0xdcd2c0, 0xf4ecdc] as const;

/** A pallet's load: wrapped film, cartons in layers, sacks, drums or more pallets. */
function load(k: WarehouseDressKit, l: Load, seed: number): void {
  const top = PALLET.h;
  if (l.kind === 'pallets') {
    k.pallets(l.x0, l.z0, l.x1, l.z1, l.y, l.h, seed);
    return;
  }
  k.pallets(l.x0, l.z0, l.x1, l.z1, l.y, 1, seed);
  const y0 = l.y + top;
  const cx = (l.x0 + l.x1) / 2;
  const cz = (l.z0 + l.z1) / 2;
  const W = l.x1 - l.x0;
  const D = l.z1 - l.z0;
  const { b, off, high } = at(k, y0);
  if (l.kind === 'wrap' || l.kind === 'wrapDark') {
    // Stretch film round a stack of cartons: shiny, rounded corners, the cartons' layers and seams showing as faint bands,
    // kraft edge boards down the corners, two straps, the film's tail on top. Each layer stands 1 mm or more off the last.
    const color = l.kind === 'wrap' ? C.wrap : C.wrapDark;
    const fw = W / 2 - 0.025;
    const fd = D / 2 - 0.025;
    b.bevelBox('bag', color, [fw * 2, l.h, fd * 2], { axis: 'y', r: 0.03, seg: 2 }, { at: [cx, y0 + l.h / 2 - off, cz] });
    const band = l.kind === 'wrap' ? 0x6a7278 : 0x22364a;
    for (const s of [-1, 1]) {
      for (let y = 0.3; y < l.h - 0.1; y += 0.3) {
        b.box('bag', band, [fw * 2 - 0.12, 0.02, 0.004], { at: [cx, y0 + y - off, cz + s * (fd + 0.003)] });
        b.box('bag', band, [0.004, 0.02, fd * 2 - 0.12], { at: [cx + s * (fw + 0.003), y0 + y - off, cz] });
      }
      b.box('bag', band, [0.012, l.h - 0.06, 0.004], { at: [cx, y0 + l.h / 2 - off, cz + s * (fd + 0.003)] });
      b.box('bag', band, [0.004, l.h - 0.06, 0.012], { at: [cx + s * (fw + 0.003), y0 + l.h / 2 - off, cz] });
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        b.box('paper', C.kraft, [0.012, l.h - 0.02, 0.07], { at: [cx + sx * (fw + 0.007), y0 + l.h / 2 - off, cz + sz * (fd - 0.028)] });
        b.box('paper', C.kraft, [0.07, l.h - 0.02, 0.012], { at: [cx + sx * (fw - 0.028), y0 + l.h / 2 - off, cz + sz * (fd + 0.007)] });
      }
    }
    for (const u of [0.3, 0.7]) {
      const x = l.x0 + W * u;
      b.box('cloth', C.strap, [0.025, 0.004, fd * 2 + 0.04], { at: [x, y0 + l.h + 0.004 - off, cz] });
      for (const s of [-1, 1]) b.box('cloth', C.strap, [0.025, l.h, 0.004], { at: [x, y0 + l.h / 2 - off, cz + s * (fd + 0.016)] });
    }
    b.box('bag', color, [0.3, 0.003, 0.22], { at: [cx - 0.12, y0 + l.h + 0.0025 - off, cz + 0.12], rot: [0, 0.4 + hash(seed) * 0.8, 0] });
    return;
  }
  if (l.kind === 'cartons') {
    // A plain kraft core casts the stack's shadow; the printed cartons sit 1 mm round it, a little out of true.
    if (!high) b.box('paper', C.kraft, [W - 0.1, l.h - 0.01, D - 0.1], { at: [cx, y0 + l.h / 2 - off, cz] });
    const layers = Math.max(1, Math.round(l.h / 0.3));
    const lh = l.h / layers;
    for (let j = 0; j < layers; j++) {
      const n = j === layers - 1 && hash(seed + j) > 0.5 ? 3 : 4;
      for (let i = 0; i < n; i++) {
        const sd = seed + j * 7 + i;
        const w = W / 2 - 0.03;
        const d = D / 2 - 0.03;
        const x = cx + ((i % 2) - 0.5) * (W / 2) + (hash(sd) - 0.5) * 0.02;
        const z = cz + (Math.floor(i / 2) - 0.5) * (D / 2) + (hash(sd + 1) - 0.5) * 0.02;
        carton(k, x, y0 + j * lh, z, w, d, lh - 0.004, (hash(sd + 2) - 0.5) * 0.05, TINTS[Math.floor(hash(sd + 3) * TINTS.length)] as number);
      }
    }
    return;
  }
  if (l.kind === 'sacks') {
    // Sacks laid in alternating layers, slumped (rounded), a pale one here and there.
    const layers = Math.max(1, Math.round(l.h / 0.14));
    for (let j = 0; j < layers; j++) {
      const along = j % 2 === 0;
      for (let i = 0; i < 3; i++) {
        const sd = seed + j * 5 + i;
        const sw = along ? W - 0.08 : W / 3 - 0.03;
        const sdp = along ? D / 3 - 0.03 : D - 0.08;
        const x = along ? cx : l.x0 + (W / 3) * (i + 0.5);
        const z = along ? l.z0 + (D / 3) * (i + 0.5) : cz;
        const c = hash(sd) > 0.7 ? C.sackPale : C.sack;
        b.bevelBox('cloth', c, [sw, 0.15, sdp], { axis: along ? 'x' : 'z', r: 0.06, seg: 2 }, { at: [x + (hash(sd + 1) - 0.5) * 0.03, y0 + j * 0.14 + 0.075 - off, z], rot: [0, (hash(sd + 2) - 0.5) * 0.06, 0] });
      }
    }
    return;
  }
  // Drums: two of the library's on the pallet.
  const along = W >= D;
  for (const s of [-1, 1]) k.small('drum_steel', along ? cx + s * 0.3 : cx, y0, along ? cz : cz + s * 0.3, hash(seed + s) * 3);
}

/** A coil of rope on the floor. */
function coil(b: PartBuilder, x: number, y: number, z: number, R: number, turns: number): void {
  for (let i = 0; i < turns; i++) b.torus('cloth', C.rope, R - (i % 2) * 0.02, 0.022, { at: [x, y + 0.022 + i * 0.038, z], rot: [HALF_PI, 0, 0] }, 6, 22);
  // The loose end trailing off the top.
  b.tube('cloth', C.rope, [[x + R * 0.7, y + 0.03 + turns * 0.038, z], [x + R * 1.1, y + 0.03, z + 0.12], [x + R * 1.6, y + 0.02, z + 0.06]], 0.02, undefined, 5, 8);
}

export function dressWarehouse(k: WarehouseDressKit): void {
  const { pb, pbox, pcyl, col } = k;
  // ---- The rack: upright frames (two posts, bracing, foot plates, a yellow guard at the aisle), beams front and back.
  for (const z of RACK.uprights) {
    for (const x of [RACK.x0, RACK.x1 - RACK.post]) {
      pbox('paint', C.upright, [x, 0, z - 0.03], [x + RACK.post, RACK.top, z + 0.03]);
      pbox('metal', C.steel, [x - 0.03, 0, z - 0.07], [x + RACK.post + 0.03, 0.008, z + 0.07]);
    }
    for (let y = 0.25, i = 0; y < RACK.top - 0.5; y += 0.6, i++) pcyl('paint', C.upright, [RACK.x0 + RACK.post, y, z], [RACK.x1 - RACK.post, y + 0.6, z], 0.012, 5);
    pbox('paint', C.guard, [RACK.x0 - 0.06, 0, z - 0.06], [RACK.x0 - 0.002, 0.36, z + 0.06]);
    for (let i = 0; i < 3; i++) pbox('paint', C.black, [RACK.x0 - 0.062, 0.06 + i * 0.1, z - 0.061], [RACK.x0 - 0.058, 0.1 + i * 0.1, z + 0.061]);
    col([RACK.x0, 0, z - RACK.post / 2], [RACK.x1, RACK.top, z + RACK.post / 2], 'rack_post', 'metal');
  }
  for (const [z0, z1] of RACK.bays) {
    for (const y of RACK.beams) {
      for (const x of [RACK.x0, RACK.x1 - 0.05]) {
        pbox('paint', C.beam, [x, y - 0.1, z0 + 0.03], [x + 0.05, y, z1 - 0.03], undefined, y - 0.1 >= k.highY);
      }
      col([RACK.x0, y - 0.1, z0 + 0.03], [RACK.x1, y, z1 - 0.03], 'rack_beam', 'metal');
    }
  }
  // Load plates on the beam ends (white with black figures: no words).
  for (const [z0] of RACK.bays) pbox('paint', C.white, [RACK.x0 - 0.004, RACK.beams[0] - 0.09, z0 + 0.12], [RACK.x0, RACK.beams[0] - 0.02, z0 + 0.26]);

  // ---- The loads: the rack's, the floor's, the jack's. Each has a collider from its foot to its top.
  let seed = 11;
  for (const l of [...rackLoads(), ...FLOOR_LOADS, JACK_LOAD]) {
    load(k, l, (seed += 17));
    col([l.x0, l.y, l.z0], [l.x1, loadTop(l), l.z1], `load_${l.id}`, l.kind === 'drums' || l.kind === 'pallets' ? 'wood' : 'cloth');
  }

  // ---- The pallet jack under its pallet: forks, the pump body with its wheel, the handle raised.
  {
    const { x0, x1, z0, z1, forks, handleX } = JACK;
    const zm = (z0 + z1) / 2;
    for (const s of [-1, 1]) {
      pbox('paint', C.beam, [x0 - 0.02, 0.02, zm + s * 0.28 - 0.08], [x1 - 0.06, forks - 0.016, zm + s * 0.28 + 0.08]);
      pcyl('rubber', C.black, [x1 - 0.12, 0.035, zm + s * 0.28 - 0.06], [x1 - 0.12, 0.035, zm + s * 0.28 + 0.06], 0.035, 10);
    }
    pbox('paint', C.beam, [handleX + 0.02, 0.04, zm - 0.3], [x0, 0.22, zm + 0.3]);
    pcyl('paint', C.dark, [handleX + 0.2, 0.18, zm], [handleX + 0.2, 0.36, zm], 0.05, 10);
    pcyl('rubber', C.black, [handleX + 0.1, 0.09, zm - 0.1], [handleX + 0.1, 0.09, zm + 0.1], 0.09, 14);
    pcyl('paint', C.beam, [handleX + 0.2, 0.36, zm], [handleX - 0.2, 1.18, zm], 0.018, 8);
    pb.torus('rubber', C.black, 0.09, 0.016, { at: [handleX - 0.22, 1.24, zm], rot: [0, 0, 0.45] }, 6, 16);
    col([handleX - 0.05, 0, zm - 0.3], [x0, 0.32, zm + 0.3], 'jack', 'metal');
  }

  // ---- Loose cartons, coils, drums.
  LOOSE_CARTONS.forEach(([x, z, w, d, h, yaw, y], i) => carton(k, x, y, z, w, d, h, yaw, TINTS[i % TINTS.length] as number, y > 0 ? [0, 0, 0.05] : [0, 0, 0]));
  for (const [x, z, w, d, , , y] of LOOSE_CARTONS) if (y === 0) col([x - w / 2, 0, z - d / 2], [x + w / 2, 0.35, z + d / 2], 'carton', 'cloth');
  for (const [x, z, R, n] of COILS) {
    coil(pb, x, 0, z, R, n);
    col([x - R, 0, z - R], [x + R, 0.022 + n * 0.038, z + R], 'coil', 'cloth');
  }
  for (const [x, z, yaw] of LOOSE_DRUMS) k.small('drum_steel', x, 0, z, yaw);
  k.small('bucket', 7.2, 0, 6.9, 0.6);
  k.small('crate_beer', 26.75, 0, 3.75, 0.2);

  // ---- The desk by the dock door: a steel desk with a drawer pedestal, a clipboard, a mug, binders, a chair, a notice board.
  {
    const { x0, x1, z0, z1, top } = DESK;
    pbox('paint', C.desk, [x0, top - 0.03, z0], [x1, top, z1]);
    pbox('paint', 0x4a5652, [x1 - 0.42, 0.02, z0 + 0.02], [x1 - 0.02, top - 0.03, z1 - 0.02]);
    for (let i = 0; i < 3; i++) {
      pbox('paint', 0x56645e, [x1 - 0.41, 0.08 + i * 0.21, z0 + 0.012], [x1 - 0.03, 0.26 + i * 0.21, z0 + 0.02]);
      pbox('metal', C.steel, [x1 - 0.28, 0.22 + i * 0.21, z0 + 0.004], [x1 - 0.16, 0.235 + i * 0.21, z0 + 0.012]);
    }
    for (const [x, z] of [[x0 + 0.03, z0 + 0.03], [x0 + 0.03, z1 - 0.03]] as const) pbox('paint', 0x4a5652, [x - 0.02, 0, z - 0.02], [x + 0.02, top - 0.03, z + 0.02]);
    pbox('paint', 0x4a5652, [x0 + 0.01, 0.12, z1 - 0.05], [x1 - 0.42, 0.42, z1 - 0.04]);
    col([x0, 0, z0], [x1, top, z1], 'desk', 'metal');
    // The clipboard with its sheet and clip, a pen by it.
    pbox('paint', 0x8a6a40, [x0 + 0.24, top, z0 + 0.12], [x0 + 0.47, top + 0.006, z0 + 0.43], [0, 0.18, 0]);
    pbox('paper', 0xe8e4d8, [x0 + 0.26, top + 0.006, z0 + 0.14], [x0 + 0.45, top + 0.008, z0 + 0.39], [0, 0.18, 0]);
    pbox('metal', 0xb0b8bc, [x0 + 0.31, top + 0.006, z0 + 0.38], [x0 + 0.42, top + 0.016, z0 + 0.42], [0, 0.18, 0]);
    pcyl('plastic', 0x1c3a8a, [x0 + 0.52, top + 0.005, z0 + 0.2], [x0 + 0.6, top + 0.005, z0 + 0.32], 0.004, 6);
    // A mug, a stack of papers, three binders against the wall, a desk lamp.
    pcyl('paint', 0xd8d4c8, [x0 + 0.72, top, z0 + 0.22], [x0 + 0.72, top + 0.095, z0 + 0.22], 0.04, 12);
    pb.torus('paint', 0xd8d4c8, 0.025, 0.007, { at: [x0 + 0.765, top + 0.05, z0 + 0.22], rot: [HALF_PI, 0, HALF_PI] }, 5, 10);
    pbox('paper', 0xe0dccc, [x0 + 0.88, top, z0 + 0.1], [x0 + 1.1, top + 0.03, z0 + 0.4], [0, -0.1, 0]);
    for (let i = 0; i < 3; i++) pbox('paint', [0x2a5a8a, 0x8a2a20, 0x3a6a3e][i] as number, [x0 + 0.06 + i * 0.065, top, z1 - 0.3], [x0 + 0.12 + i * 0.065, top + 0.3, z1 - 0.02], [0, 0, i === 2 ? -0.18 : 0]);
    pcyl('metal', C.dark, [x1 - 0.18, top, z1 - 0.12], [x1 - 0.18, top + 0.32, z1 - 0.2], 0.008, 6);
    pcyl('metal', C.dark, [x1 - 0.18, top + 0.32, z1 - 0.2], [x1 - 0.3, top + 0.4, z1 - 0.26], 0.008, 6);
    pb.cyl('paint', 0x2e5a3a, 0.03, 0.07, 0.08, { at: [x1 - 0.32, top + 0.37, z1 - 0.27], rot: [0.3, 0, -0.4] }, 12);
    pcyl('metal', C.dark, [x1 - 0.18, top, z1 - 0.12], [x1 - 0.18, top + 0.012, z1 - 0.12], 0.06, 12);
    // The chair: a star base on castors, a post, a seat and a back.
    const cx = x0 + 0.62;
    const cz = z0 - 0.42;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3;
      pcyl('metal', C.dark, [cx, 0.07, cz], [cx + Math.cos(a) * 0.26, 0.05, cz + Math.sin(a) * 0.26], 0.014, 5);
      pb.sphere('rubber', C.black, 0.025, { at: [cx + Math.cos(a) * 0.26, 0.025, cz + Math.sin(a) * 0.26] }, 6);
    }
    pcyl('metal', 0x8a9298, [cx, 0.07, cz], [cx, 0.42, cz], 0.022, 10);
    pb.bevelBox('cloth', 0x2a2e32, [0.44, 0.07, 0.42], { axis: 'x', r: 0.03, seg: 2 }, { at: [cx, 0.46, cz], rot: [0, 0.25, 0] });
    pcyl('metal', C.dark, [cx - 0.05, 0.46, cz - 0.17], [cx - 0.06, 0.62, cz - 0.21], 0.012, 6);
    pb.bevelBox('cloth', 0x2a2e32, [0.4, 0.3, 0.06], { axis: 'z', r: 0.05, seg: 2 }, { at: [cx - 0.06, 0.78, cz - 0.22], rot: [0.1, 0.25, 0] });
    col([cx - 0.03, 0, cz - 0.03], [cx + 0.03, 0.42, cz + 0.03], 'chair', 'metal');
    // The notice board over the desk: cork in a frame, sheets pinned on it.
    const wz = WH.z1 - 0.012;
    pbox('paint', 0x5a4a38, [x0 + 0.08, 1.18, wz - 0.012], [x0 + 1.0, 1.78, wz]);
    pbox('paper', 0x9a7450, [x0 + 0.11, 1.21, wz - 0.016], [x0 + 0.97, 1.75, wz - 0.012]);
    for (const [u, v, w, h, c, r] of [[0.16, 1.4, 0.21, 0.29, 0xe8e4d8, 0.04], [0.42, 1.48, 0.21, 0.24, 0xe8d880, -0.05], [0.66, 1.3, 0.2, 0.28, 0xe8e4d8, 0.02], [0.68, 1.6, 0.16, 0.11, 0xe0a8a0, -0.1], [0.4, 1.24, 0.14, 0.18, 0xd8e4e8, 0.08]] as const) {
      pbox('paper', c, [x0 + u, v, wz - 0.018], [x0 + u + w, v + h, wz - 0.016], [0, 0, r]);
      pb.sphere('plastic', 0xc8281f, 0.007, { at: [x0 + u + w / 2, v + h - 0.02, wz - 0.022] }, 5);
    }
    // Hard hats on their hooks and a hi-vis vest by the door.
    for (const [x, c] of [[28.75, 0xd0b030], [29.05, 0xe8e4d8]] as const) {
      pcyl('metal', C.dark, [x, 1.52, wz], [x, 1.52, wz - 0.1], 0.006, 5);
      pb.sphere('plastic', c, 0.12, { at: [x, 1.42, wz - 0.13], rot: [-0.25, 0, 0] }, 12);
      pb.cyl('plastic', c, 0.15, 0.15, 0.01, { at: [x, 1.36, wz - 0.13], rot: [-0.25, 0, 0] }, 14);
    }
    pcyl('metal', C.dark, [26.88, 1.52, wz], [26.88, 1.52, wz - 0.06], 0.006, 5);
    pb.box('cloth', 0xd86a1c, [0.4, 0.5, 0.02], { at: [26.88, 1.2, wz - 0.03] });
    for (const y of [1.08, 1.22]) pb.box('paint', 0xd8dcd8, [0.402, 0.035, 0.022], { at: [26.88, y, wz - 0.03] });
    pb.box('cloth', 0xd86a1c, [0.08, 0.06, 0.04], { at: [26.88, 1.47, wz - 0.035] });
    // A broom against the wall past the desk.
    pcyl('paint', 0x9a7a4a, [28.66, 0.1, wz - 0.18], [28.62, 1.3, wz - 0.03], 0.012, 6);
    pb.box('paint', 0x2a2e32, [0.3, 0.06, 0.06], { at: [28.66, 0.09, wz - 0.19], rot: [0.12, 0, 0] });
    pb.box('rubber', 0x3a3428, [0.28, 0.07, 0.04], { at: [28.66, 0.035, wz - 0.2] });
  }

  // ---- Wall extinguishers (stand ins) with their marker plates; conduit along the plinths with junction boxes.
  for (const e of EXTINGUISHERS) {
    const [wx, y, wz] = e.at;
    const n: V3 = e.out === 'x+' ? [1, 0, 0] : e.out === 'z+' ? [0, 0, 1] : [0, 0, -1];
    const p = (d: number, dy: number, s = 0): V3 => [wx + n[0] * d + (e.out === 'x+' ? 0 : s), y + dy, wz + n[2] * d + (e.out === 'x+' ? s : 0)];
    /** A box between two corners given in the wall's frame (out, up, along). */
    const wb = (mat: PropMatId, color: number, a: V3, b: V3): void => {
      const lo = p(a[0], a[1], a[2]);
      const hi = p(b[0], b[1], b[2]);
      pbox(mat, color, [Math.min(lo[0], hi[0]), lo[1], Math.min(lo[2], hi[2])], [Math.max(lo[0], hi[0]), hi[1], Math.max(lo[2], hi[2])]);
    };
    wb('metal', C.dark, [0, 0.18, -0.05], [0.04, 0.22, 0.05]);
    pcyl('paint', C.red, p(0.12, -0.3), p(0.12, 0.12), 0.075, 14);
    pb.sphere('paint', C.red, 0.075, { at: p(0.12, 0.12) }, 12);
    pcyl('metal', C.dark, p(0.12, 0.17), p(0.12, 0.22), 0.018, 8);
    pcyl('paint', C.black, p(0.12, 0.22, 0), p(0.12, 0.24, 0.07), 0.01, 6);
    pcyl('rubber', C.black, p(0.12, 0.2, -0.02), p(0.2, -0.05, -0.06), 0.009, 6);
    pcyl('paint', 0xe0d8c8, p(0.12, -0.08), p(0.12, -0.02), 0.0765, 14);
    // The marker plate over it: red with a pale band (no words).
    wb('paint', C.red, [0.004, 0.42, -0.11], [0.012, 0.72, 0.11]);
    wb('paint', 0xe8e0d0, [0.012, 0.52, -0.08], [0.016, 0.6, 0.08]);
    col(p(0, -0.32, -0.09).map((v, i) => Math.min(v, p(0.2, 0.25, 0.09)[i] as number)) as V3, p(0, -0.32, -0.09).map((v, i) => Math.max(v, p(0.2, 0.25, 0.09)[i] as number)) as V3, 'extinguisher', 'metal');
  }
  const conduit = (x0: number, x1: number, z: number, s: number): void => {
    pcyl('metal', 0x8a9298, [x0, 1.12, z + s * 0.035], [x1, 1.12, z + s * 0.035], 0.012, 6);
    for (let x = x0 + 1.6; x < x1 - 0.4; x += 5.1) {
      pbox('paint', 0x7a8288, [x - 0.07, 1.05, Math.min(z, z + s * 0.07)], [x + 0.07, 1.19, Math.max(z, z + s * 0.07)]);
      pcyl('metal', 0x8a9298, [x, 1.05, z + s * 0.035], [x, 0.42, z + s * 0.035], 0.01, 6);
      pbox('paint', 0xb8bcb8, [x - 0.05, 0.3, Math.min(z, z + s * 0.05)], [x + 0.05, 0.42, Math.max(z, z + s * 0.05)]);
    }
  };
  conduit(6.3, 29.7, WH.z0, 1);
  conduit(6.3, DOCK_DOOR.x0 - 0.7, WH.z1, -1);

  // ---- Floor paint: the south bay's outline, the rack's line along its aisle.
  const line = (x0: number, z0: number, x1: number, z1: number): void => pbox('paint', C.line, [x0, 0.001, z0], [x1, 0.0024, z1]);
  line(23.42, 2.06, 26.24, 2.11);
  line(23.42, 3.24, 26.24, 3.29);
  line(23.42, 2.06, 23.47, 3.29);
  line(26.19, 2.06, 26.24, 3.29);
  line(28.6, 4.05, 28.65, 8.2);
  line(28.6, 9.8, 28.65, 11.65);

  // ---- Strip lights hung from the roof deck on two rods: a white housing, the tube's diffuser below it (lit).
  const hy = 5.0;
  for (const z of [3.6, 9.75, 16.0]) {
    for (let x = 8.0; x < 27; x += 3.0) {
      pbox('paint', 0xd0d0c8, [x - 0.7, hy, z - 0.07], [x + 0.7, hy + 0.06, z + 0.07], undefined, true);
      pbox('glow', 0xb8bab0, [x - 0.66, hy - 0.012, z - 0.045], [x + 0.66, hy, z + 0.045], undefined, true);
      for (const s of [-1, 1]) pcyl('metal', 0x5a646a, [x + s * 0.5, hy + 0.06, z], [x + s * 0.5, WH.H, z], 0.005, 4, true);
    }
  }
}

/** The warehouse's floor decals: painted arrows along the forklift lane and to the door, oil stains, grime. */
export const WAREHOUSE_DECALS: readonly DecalPlacement[] = [
  { id: 'decal_hazard_arrow_floor', pos: [17.6, 0.002, 10.0], yaw: 0, scale: 1.3, orient: 'ground', opacity: 0.85 },
  { id: 'decal_hazard_arrow_floor', pos: [23.4, 0.002, 10.0], yaw: 0, scale: 1.3, orient: 'ground', opacity: 0.85 },
  { id: 'decal_hazard_arrow_floor', pos: [24.8, 0.002, 15.6], yaw: HALF_PI, scale: 1.2, orient: 'ground', opacity: 0.8 },
  { id: 'decal_oil_slick_dock', pos: [10.9, 0.002, 15.7], yaw: 0.8, scale: 1.1, orient: 'ground', opacity: 0.7 },
  { id: 'decal_oil_slick_dock', pos: [19.9, 0.002, 14.4], yaw: 2.4, scale: 0.9, orient: 'ground', opacity: 0.65 },
  { id: 'decal_oil_slick_dock', pos: [27.9, 0.002, 10.6], yaw: 1.3, scale: 1.0, orient: 'ground', opacity: 0.65 },
  { id: 'decal_oil_slick_dock', pos: [24.2, 0.002, 5.2], yaw: 0.2, scale: 0.9, orient: 'ground', opacity: 0.6 },
  { id: 'decal_oil_slick_dock', pos: [8.9, 0.002, 5.6], yaw: 2.9, scale: 0.8, orient: 'ground', opacity: 0.6 },
  { id: 'decal_grime_smudge', pos: [27.8, 0.002, 16.6], yaw: 0.4, scale: 1.2, orient: 'ground', opacity: 0.45 },
  { id: 'decal_grime_smudge', pos: [28.2, 0.002, 6.4], yaw: 1.8, scale: 1.3, orient: 'ground', opacity: 0.45 },
  { id: 'decal_grime_smudge', pos: [20.0, 0.002, 16.4], yaw: 2.6, scale: 1.2, orient: 'ground', opacity: 0.4 },
  // Rust run down the plinth under the junction boxes and the extinguisher's bracket.
  { id: 'decal_rust_streak', pos: [7.9, 0.75, WH.z0 + 0.004], yaw: 0, scale: 1.3, orient: 'wall', opacity: 0.55 },
  { id: 'decal_rust_streak', pos: [18.1, 0.75, WH.z0 + 0.004], yaw: 0, scale: 1.2, orient: 'wall', opacity: 0.5 },
  { id: 'decal_rust_streak', pos: [23.2, 0.75, WH.z0 + 0.004], yaw: 0, scale: 1.4, orient: 'wall', opacity: 0.55 },
  { id: 'decal_rust_streak', pos: [13.0, 0.75, WH.z1 - 0.004], yaw: Math.PI, scale: 1.3, orient: 'wall', opacity: 0.5 },
];

/** P7-279 the crane house's rust (runs down from the roof's seam) and the base's anchor bolts. */
export const CRANE_DECALS: readonly DecalPlacement[] = [
  { id: 'decal_rust_streak', pos: [CRANE.house.x0 - 0.004, CRANE.house.top - 0.42, 24.62], yaw: -HALF_PI, scale: 1.7, orient: 'wall', opacity: 0.7, tint: 0x8c7a62 },
  { id: 'decal_rust_streak', pos: [CRANE.house.x0 - 0.004, CRANE.house.top - 0.36, 24.86], yaw: -HALF_PI, scale: 1.5, orient: 'wall', opacity: 0.6, tint: 0x8c7a62 },
  { id: 'decal_rust_streak', pos: [33.0, CRANE.house.top - 0.42, CRANE.house.z1 + 0.004], yaw: 0, scale: 1.7, orient: 'wall', opacity: 0.7, tint: 0x8c7a62 },
  { id: 'decal_rust_streak', pos: [34.7, CRANE.house.top - 0.4, CRANE.house.z1 + 0.004], yaw: 0, scale: 1.5, orient: 'wall', opacity: 0.7, tint: 0x8c7a62 },
  { id: 'decal_rust_streak', pos: [33.5, CRANE.house.top - 0.42, CRANE.house.z0 - 0.004], yaw: Math.PI, scale: 1.6, orient: 'wall', opacity: 0.7, tint: 0x8c7a62 },
  { id: 'decal_bolt_ring_rust', pos: [31.72, CRANE.top + 0.002, 23.2], yaw: 0.3, scale: 1.3, orient: 'ground' },
  { id: 'decal_bolt_ring_rust', pos: [31.7, CRANE.top + 0.002, 25.0], yaw: 1.1, scale: 1.3, orient: 'ground' },
  { id: 'decal_grime_smudge', pos: [31.8, CRANE.top + 0.002, 24.5], yaw: 0.6, scale: 0.9, orient: 'ground', opacity: 0.4 },
];

/** A sign on a wall: every text is from `src/data/signage/words.json`. */
export interface HarborSign {
  id: string;
  spec: SignSpec;
  pos: V3;
  yaw: number;
}

/** A plate's face stands this far off its wall (its 4.5 cm frame box is behind the face). */
const PLATE = 0.047;

export const WAREHOUSE_SIGNS: readonly HarborSign[] = [
  // The warehouse's name plate high on the east wall, over the stock between the rack's bays (read from the floor's view east).
  { id: 'wh_soko', spec: { style: 'plate', lines: ['倉庫'], orientation: 'h', width: 1.0, height: 0.42, color: '#e8e4d8', ground: '#e8e4d8', ink: '#22282c', seed: 401, ppm: 300 }, pos: [WH.x1 - PLATE, 4.3, 9.0], yaw: -HALF_PI },
  { id: 'wh_staff_only', spec: { style: 'plate', lines: ['関係者以外立入禁止'], orientation: 'h', width: 0.62, height: 0.13, color: '#e8e4d8', ground: '#e8e4d8', ink: '#c8281f', seed: 402, ppm: 500 }, pos: [21.9, 1.75, WH.z1 - PLATE], yaw: Math.PI },
  { id: 'wh_no_smoking', spec: { style: 'sticker', lines: ['禁煙'], orientation: 'h', width: 0.12, height: 0.065, color: '#e8e0d0', ink: '#c8281f', seed: 403, ppm: 600 }, pos: [28.4, 1.95, WH.z1 - 0.003], yaw: Math.PI },
  { id: 'wh_no_flame', spec: { style: 'plate', lines: ['火気厳禁'], orientation: 'h', width: 0.3, height: 0.1, color: '#e3b916', hazard: true, seed: 404, ppm: 500 }, pos: [17.3, 1.55, WH.z0 + PLATE], yaw: 0 },
  { id: 'wh_danger', spec: { style: 'sticker', lines: ['危険'], orientation: 'v', width: 0.06, height: 0.13, color: '#c8281f', ground: '#e3b916', seed: 405, ppm: 600 }, pos: [RACK.x0 - 0.003, 1.0, 9.75], yaw: -HALF_PI },
  { id: 'wh_caution', spec: { style: 'plate', lines: ['注意'], orientation: 'h', width: 0.3, height: 0.12, color: '#e3b916', hazard: true, seed: 406, ppm: 500 }, pos: [WH.x0 + PLATE, 1.6, 13.8], yaw: HALF_PI },
  { id: 'wh_exit', spec: { style: 'plate', lines: ['非常口'], orientation: 'h', width: 0.42, height: 0.16, color: '#2e8a4a', ground: '#2e8a4a', ink: '#f0f0e8', seed: 407, ppm: 500 }, pos: [WH.x0 + PLATE, 2.88, (WEST_DOOR.z0 + WEST_DOOR.z1) / 2], yaw: HALF_PI },
  // The crane house: a danger sticker on its door, a no entry plate beside the ladder.
  { id: 'crane_danger', spec: { style: 'sticker', lines: ['危険'], orientation: 'h', width: 0.12, height: 0.06, color: '#c8281f', ground: '#e3b916', seed: 408, ppm: 600 }, pos: [CRANE.house.x0 - 0.019, CRANE.top + 1.05, 23.66], yaw: -HALF_PI },
  { id: 'crane_no_entry', spec: { style: 'plate', lines: ['立入禁止'], orientation: 'h', width: 0.36, height: 0.1, color: '#e8e4d8', ground: '#e8e4d8', ink: '#c8281f', seed: 409, ppm: 500 }, pos: [CRANE.house.x0 - PLATE, CRANE.top + 0.66, 24.62], yaw: -HALF_PI },
];
