import * as THREE from 'three';
import type { Surface } from '../../../systems/noise';
import type { PartBuilder, V3, Xf } from '../../prefabs/parts';
import type { LabelRect } from '../../prefabs/labelAtlas';
import { designsOf, PRIZE_ATLAS, prizeBox, prizePrint } from '../../prefabs/prizeAtlas';
import { COUNTER, STANDS } from './layout';

/**
 * P7-289: the Golden Dragon's prize counter, rebuilt (Anmol: the old one was flat glowing pastel cards in a purple strip, a
 * brick looking plush cabinet with bottle stickers, plain blocks on top). Now:
 * - the counter is a glass display case: a lacquer plinth with a chrome kick rail, two lit decks behind the glass (a velvet
 *   floor and a glass shelf, LED strips under the top and the shelf), real small prizes in 3D (cigarette cartons, snack
 *   boxes, boxed toys, plush, watches on cushions, a lighter tray), price tags at the front;
 * - on its top: a ball counting machine with balls in its hopper, a coin tray, a desk bell (the north end stays clear: route
 *   A lands there);
 * - behind it, against the hall's east wall: the prize wall, a cabinet with four lit shelves of boxed goods (appliance
 *   boxes, snacks and toys, bottles, big plush) under the 景品 sign (the sign is in `PACHINKO_SIGNS`);
 * - the plush stand is a glass case of plush on three decks; the two wooden shelves carry printed prize boxes.
 * Every collider, step top and route surface is as before (COUNTER, CARTONS, STANDS); the prize wall adds one collider
 * clear of the staff walkway.
 *
 * Shells go on the region's part builder (baked, existing surfaces); the prizes and the small things on the counter go on
 * `prize`, a builder on the `label` surface drawn with the prize page of the label atlas (`prizeAtlas.ts`): one draw, out
 * of the bake, no shadows (they sit inside lit cases). The glass is additive sheen streaks on the hall's glass film.
 */
export const PRIZE_WALL = { x0: 13.74, x1: 14.0, z0: 0.9, z1: 2.9, top: 2.15, base: 0.75, shelves: [1.1, 1.45, 1.8] } as const;
/** Where the 景品 sign hangs: over the prize wall, on the east wall (facing the hall). */
export const PRIZE_SIGN_POS: V3 = [PRIZE_WALL.x1 - 0.03, 2.33, (PRIZE_WALL.z0 + PRIZE_WALL.z1) / 2];

export interface PrizeCounterBuild {
  /** The region's part builder (merged by surface, baked). */
  pb: PartBuilder;
  /** The prize builder: everything on `label`, drawn with the prize page. */
  prize: PartBuilder;
  /** Additive glass sheen geometry (position and colour), drawn with the hall's glass film. */
  glass: THREE.BufferGeometry[];
  /** Adds a box collider. */
  col: (min: V3, max: V3, tag: string, surface: Surface) => void;
  /** Glass sheen gain (the machines' `LK.glass`). */
  glassGain: number;
}

const HALF_PI = Math.PI / 2;
/** Prizes face the hall (-x): their local +z front turns to -x. */
const FACE: Xf['rot'] = [0, -HALF_PI, 0];
const CHROME = 0xffffff;
const GOLD_TRIM = 0xd8b050;
/** P7-284: the cases' pane sheen as a share of the machines' glass gain (0.4 read as white light shafts under the top). */
export const CASE_SHEEN = 0.06;
const CASE = 0x3a1426;
const CASE_DARK = 0x22101a;
const CASE_BACK = 0x6a3450;
const LED = 0x8c8070;

/** A box between two corners on the region's builder. */
function boxIn(b: PartBuilder, mat: Parameters<PartBuilder['box']>[0], color: number, min: V3, max: V3): void {
  b.box(mat, color, [max[0] - min[0], max[1] - min[1], max[2] - min[2]], { at: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2] });
}

/** A small deterministic hash in 0..1. */
const hash = (n: number): number => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/**
 * A plush toy on the prize page's white swatch, tinted: a bear (round ears) or a rabbit (long ears), sitting, `s` its
 * height in metres, facing the hall. About 900 triangles.
 */
export function plush(b: PartBuilder, at: V3, s: number, color: number, kind: 'bear' | 'rabbit', yaw = 0): void {
  const W = PRIZE_ATLAS.swatch.white;
  // Segments by size on screen: the body and head round, the small parts (eyes, nose, ear insides) coarse.
  const segOf = (r: number): [number, number] => (r > 0.03 ? [10, 7] : r > 0.012 ? [7, 5] : [5, 4]);
  const sph = (r: number, p: V3, c: number, scale?: V3): void => prizePrint(b, W, new THREE.SphereGeometry(r, ...segOf(r)), c, { at: p, ...(scale ? { scale } : {}) });
  const pale = new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.55).getHex();
  b.group({ at, rot: [0, -HALF_PI + yaw, 0] }, () => {
    // Body (sitting, a little pear shaped), head, muzzle, arms, legs out in front.
    sph(s * 0.3, [0, s * 0.28, 0], color, [1, 1.05, 0.9]);
    sph(s * 0.24, [0, s * 0.72, s * 0.02], color);
    sph(s * 0.11, [0, s * 0.66, s * 0.2], pale, [1.1, 0.85, 0.8]);
    sph(s * 0.12, [0, s * 0.3, s * 0.18], pale, [1, 1.1, 0.5]);
    for (const e of [-1, 1]) {
      sph(s * 0.09, [e * s * 0.28, s * 0.36, s * 0.08], color, [0.9, 1.5, 0.9]);
      sph(s * 0.1, [e * s * 0.15, s * 0.08, s * 0.22], color, [0.9, 0.8, 1.3]);
      sph(s * 0.035, [e * s * 0.085, s * 0.77, s * 0.2], 0x141014);
      if (kind === 'bear') {
        sph(s * 0.085, [e * s * 0.18, s * 0.92, 0], color, [1, 1, 0.6]);
        sph(s * 0.05, [e * s * 0.18, s * 0.92, s * 0.03], pale, [1, 1, 0.5]);
      } else {
        sph(s * 0.07, [e * s * 0.09, s * 1.06, -s * 0.02], color, [0.8, 2.6, 0.55]);
        sph(s * 0.04, [e * s * 0.09, s * 1.06, s * 0.015], pale, [0.7, 2.2, 0.4]);
      }
    }
    sph(s * 0.035, [0, s * 0.7, s * 0.29], 0x2a1818);
    // A ribbon round the neck.
    prizePrint(b, W, new THREE.TorusGeometry(s * 0.17, s * 0.025, 4, 10), 0xd02840, { at: [0, s * 0.52, 0], rot: [HALF_PI, 0, 0] });
  });
}

/** A wristwatch on a velvet pillow, facing the hall: case, bezel, dial, crown, the strap wrapping over the pillow. */
function watch(b: PartBuilder, at: V3, dial: number, gold: boolean): void {
  const A = PRIZE_ATLAS;
  const metal = gold ? A.swatch.gold : A.swatch.chrome;
  b.group({ at, rot: FACE }, () => {
    prizePrint(b, A.swatch.velvet, new THREE.BoxGeometry(0.06, 0.04, 0.05), 0xffffff, { at: [0, 0.02, 0] });
    // The strap: a band over the pillow's top and down its front and back.
    const strap = gold ? 0x2a1a12 : 0x1a1a1e;
    prizePrint(b, A.swatch.white, new THREE.BoxGeometry(0.018, 0.003, 0.052), strap, { at: [0, 0.0415, 0] });
    prizePrint(b, A.swatch.white, new THREE.BoxGeometry(0.018, 0.03, 0.003), strap, { at: [0, 0.026, -0.0265] });
    // The case stands on the pillow's front face, tipped back a little.
    b.group({ at: [0, 0.03, 0.027], rot: [-0.25, 0, 0] }, () => {
      prizePrint(b, metal, new THREE.CylinderGeometry(0.017, 0.017, 0.008, 18), 0xffffff, { rot: [HALF_PI, 0, 0] });
      prizePrint(b, A.dials[dial % A.dials.length] as LabelRect, new THREE.CircleGeometry(0.0145, 18), 0xffffff, { at: [0, 0, 0.0041] });
      prizePrint(b, metal, new THREE.CylinderGeometry(0.003, 0.003, 0.005, 6), 0xffffff, { at: [0.019, 0, 0], rot: [0, 0, HALF_PI] });
      prizePrint(b, A.swatch.white, new THREE.BoxGeometry(0.018, 0.03, 0.003), strap, { at: [0, -0.03, -0.001] });
    });
  });
}

/** A lighter standing up: a printed body and a chrome cap. */
function lighter(b: PartBuilder, at: V3, k: number): void {
  const A = PRIZE_ATLAS;
  b.group({ at, rot: FACE }, () => {
    const body = new THREE.BoxGeometry(0.024, 0.056, 0.012);
    prizePrint(b, A.lighters[k % A.lighters.length] as LabelRect, body, 0xffffff, { at: [0, 0.028, 0] });
    prizePrint(b, A.swatch.chrome, new THREE.BoxGeometry(0.024, 0.014, 0.012), CHROME, { at: [0, 0.063, 0] });
    prizePrint(b, A.swatch.chrome, new THREE.CylinderGeometry(0.004, 0.004, 0.006, 8), CHROME, { at: [0.006, 0.073, 0], rot: [HALF_PI, 0, 0] });
  });
}

/** A price tag on a little wire stand, leaning back, facing the hall. */
function tag(b: PartBuilder, at: V3, k: number): void {
  const A = PRIZE_ATLAS;
  b.group({ at, rot: FACE }, () => {
    prizePrint(b, A.tags[k % A.tags.length] as LabelRect, new THREE.PlaneGeometry(0.038, 0.03), 0xffffff, { at: [0, 0.018, 0], rot: [-0.35, 0, 0] });
    prizePrint(b, A.swatch.chrome, new THREE.BoxGeometry(0.03, 0.003, 0.012), CHROME, { at: [0, 0.0015, -0.004] });
  });
}

/** A bottle: a lathe body (amber whisky or clear green sake), a printed label wrap, a cap. */
function bottle(b: PartBuilder, at: V3, whisky: boolean): void {
  const A = PRIZE_ATLAS;
  const h = whisky ? 0.26 : 0.3;
  const r = whisky ? 0.04 : 0.036;
  const body = new THREE.LatheGeometry(
    [[0.001, 0], [r, 0], [r, h * 0.62], [r * 0.45, h * 0.8], [r * 0.32, h * 0.86], [r * 0.32, h]].map(([x, y]) => new THREE.Vector2(x, y)),
    14,
  );
  prizePrint(b, A.swatch.white, body, whisky ? 0x9a5a1c : 0x4a7a50, { at });
  const label = new THREE.CylinderGeometry(r + 0.0015, r + 0.0015, h * 0.3, 14, 1, true, Math.PI * 0.75, Math.PI * 1.5);
  // The arc from 0.75 pi to 2.25 pi is centred on -x (the hall).
  prizePrint(b, A.bottles[whisky ? 0 : 1] as LabelRect, label, 0xffffff, { at: [at[0], at[1] + h * 0.3, at[2]] });
  prizePrint(b, whisky ? A.swatch.gold : A.swatch.chrome, new THREE.CylinderGeometry(r * 0.36, r * 0.36, 0.02, 10), 0xffffff, { at: [at[0], at[1] + h + 0.008, at[2]] });
}

/** Additive sheen on a pane facing -x at `x`: two leaning streaks per bay that fade at their ends. */
function paneSheen(out: THREE.BufferGeometry[], x: number, y0: number, y1: number, z0: number, z1: number, gain: number): void {
  const pos: number[] = [];
  const col: number[] = [];
  const band = (z0b: number, z1b: number, lean: number, hw: number, k: number): void => {
    const rows = [0, 0.25, 0.75, 1];
    const fade = [0, 1, 1, 0];
    const at = (c: number, row: number): [number, number, number] => {
      const v = rows[row] as number;
      const zc = z0b + (z1b - z0b) * v + lean * (v - 0.5);
      return [zc + (c - 1) * hw, y0 + (y1 - y0) * v, c === 1 ? k * gain * (fade[row] as number) : 0];
    };
    for (let c = 0; c < 2; c++)
      for (let r = 0; r < 3; r++) {
        const q = [at(c, r), at(c + 1, r), at(c + 1, r + 1), at(c, r), at(c + 1, r + 1), at(c, r + 1)];
        // Wound to face -x.
        for (const [z, y, v] of q) {
          pos.push(x, y, z);
          col.push(v, v, v * 1.04);
        }
      }
  };
  const w = z1 - z0;
  band(z0 + w * 0.62, z0 + w * 0.3, 0, w * 0.13, 0.12);
  band(z0 + w * 0.88, z0 + w * 0.6, 0, w * 0.05, 0.2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
  out.push(g);
}

/**
 * A glass display case facing -x between `x0` and `x1`, `z0` to `z1`: plinth, chrome kick rail, a lower panel to `floorY`,
 * the velvet floor, glass shelves at `shelfYs`, the top band from `topY`, posts every `bays`, LED strips under the top
 * and every shelf, a lighter back panel, the sheen on the front glass. The caller adds the top slab.
 */
function displayCase(o: PrizeCounterBuild, x0: number, x1: number, z0: number, z1: number, floorY: number, shelfYs: readonly number[], topY: number, bays: number): void {
  const { pb } = o;
  const zc = (z0 + z1) / 2;
  const len = z1 - z0;
  boxIn(pb, 'paint', 0x140e12, [x0 + 0.05, 0, z0 + 0.02], [x1, 0.1, z1 - 0.02]);
  pb.box('metal', 0xc8ccd4, [0.012, 0.014, len - 0.06], { at: [x0 + 0.05, 0.06, zc] });
  pb.bevelBox('paint', CASE, [x1 - x0, floorY - 0.1, len], { axis: 'z', r: 0.012 }, { at: [(x0 + x1) / 2, (floorY + 0.1) / 2, zc] });
  boxIn(pb, 'metal', GOLD_TRIM, [x0 - 0.006, floorY - 0.016, z0], [x0 + 0.02, floorY, z1]);
  boxIn(pb, 'cloth', 0x5a1a2c, [x0 + 0.01, floorY, z0 + 0.025], [x1 - 0.03, floorY + 0.012, z1 - 0.025]);
  boxIn(pb, 'paint', CASE_BACK, [x1 - 0.03, floorY, z0], [x1, topY, z1]);
  for (const z of [z0, z1 - 0.025]) boxIn(pb, 'paint', CASE, [x0, floorY, z], [x1, topY, z + 0.025]);
  for (let k = 1; k < bays; k++) pb.box('metal', GOLD_TRIM, [0.016, topY - floorY, 0.016], { at: [x0 + 0.008, (floorY + topY) / 2, z0 + (len * k) / bays] });
  for (const z of [z0 + 0.012, z1 - 0.012]) pb.box('metal', GOLD_TRIM, [0.02, topY - floorY, 0.02], { at: [x0 + 0.008, (floorY + topY) / 2, z] });
  for (const y of shelfYs) {
    // Glass shelf: a pale green grey plate with a brighter front edge, on chrome studs.
    boxIn(pb, 'plastic', 0x9cb8b4, [x0 + 0.02, y, z0 + 0.025], [x1 - 0.03, y + 0.008, z1 - 0.025]);
    pb.box('glow', 0x2c4a44, [0.004, 0.006, len - 0.06], { at: [x0 + 0.02, y + 0.004, zc] });
    pb.box('glow', LED, [0.01, 0.005, len - 0.08], { at: [x0 + 0.035, y - 0.004, zc] });
  }
  boxIn(pb, 'metal', GOLD_TRIM, [x0 - 0.006, topY - 0.016, z0], [x0 + 0.02, topY, z1]);
  pb.box('glow', LED, [0.012, 0.006, len - 0.08], { at: [x0 + 0.035, topY - 0.02, zc] });
  // Over a dark case the machines' sheen read as light shafts (P7-289 at 0.4, P7-284: still white cones under the top at rat
  // eye): a faint 0.06 of it.
  for (let k = 0; k < bays; k++) paneSheen(o.glass, x0 - 0.004, floorY + 0.01, topY - 0.02, z0 + (len * k) / bays + 0.02, z0 + (len * (k + 1)) / bays - 0.02, o.glassGain * CASE_SHEEN);
  // The lower front: a darker inset panel per bay under the glass.
  for (let k = 0; k < bays; k++) pb.box('paint', CASE_DARK, [0.006, floorY - 0.17, len / bays - 0.07], { at: [x0 - 0.002, (floorY + 0.12) / 2, z0 + (len * (k + 0.5)) / bays] });
}

/** A run of printed boxes standing side by side along z from `z0` to `z1`, fronts at `xFront`. */
function boxRow(b: PartBuilder, kind: 'toy' | 'snack' | 'appliance', xFront: number, y: number, z0: number, z1: number, size: [number, number, number], seed: number, gap = 0.008): void {
  const ds = designsOf(kind);
  let z = z0;
  for (let i = 0; z + size[0] <= z1 + 1e-6; i++) {
    const h = size[1] * (0.86 + 0.14 * hash(seed + i));
    const d = ds[(seed + i) % ds.length] as number;
    b.group({ at: [xFront + size[2] / 2, y, z + size[0] / 2], rot: [0, (hash(seed * 3 + i) - 0.5) * 0.12, 0] }, () => prizeBox(b, d, [size[0], h, size[2]], { at: [0, h / 2, 0], rot: FACE }));
    z += size[0] + gap;
  }
}

/** A stack of cigarette cartons lying flat, long side facing the hall. */
function cartonStack(b: PartBuilder, xFront: number, y: number, zc: number, n: number, seed: number): void {
  const ds = designsOf('carton');
  for (let i = 0; i < n; i++) {
    const d = ds[(seed + i) % ds.length] as number;
    const jog = (hash(seed + i * 7) - 0.5) * 0.012;
    prizeBox(b, d, [0.26, 0.048, 0.088], { at: [xFront + 0.044, y + 0.024 + i * 0.049, zc + jog], rot: [0, -HALF_PI + jog, 0] });
  }
}

const PLUSH_COLORS = [0xe0a868, 0x7aa8e0, 0xf088b0, 0x98d080, 0xf0ece4, 0xb898e0, 0x9a6a48];

export function buildPrizeCounter(o: PrizeCounterBuild): void {
  const { pb, prize, col } = o;
  const C = COUNTER;
  const zc = (C.z0 + C.z1) / 2;
  const FLOOR = 0.3;
  const SHELF = 0.6;
  const TOP = 0.9;
  const bays = 4;
  const bay = (C.z1 - C.z0) / bays;
  const bz = (k: number): [number, number] => [C.z0 + bay * k + 0.035, C.z0 + bay * (k + 1) - 0.035];

  // ---- The counter: the display case, the cream laminate top with a chrome nosing (its collider is `counter`).
  col([C.x0, 0, C.z0], [C.x1, C.top, C.z1], 'counter', 'wood');
  displayCase(o, C.x0, C.x1, C.z0, C.z1, FLOOR, [SHELF], TOP, bays);
  pb.bevelBox('plastic', 0xe6dccb, [C.x1 - C.x0 + 0.04, C.top - TOP, C.z1 - C.z0 + 0.04], { axis: 'z', r: [0.012, 0.012, 0.004, 0.004] }, { at: [(C.x0 + C.x1) / 2, (C.top + TOP) / 2, zc] });
  pb.box('metal', 0xd0d4dc, [0.008, 0.024, C.z1 - C.z0 + 0.04], { at: [C.x0 - 0.024, C.top - 0.016, zc] });
  // Behind the counter: the cash drawer (as before).
  boxIn(pb, 'metal', 0x5a5a62, [C.x1, 0.7, 1.4], [C.x1 + 0.12, 0.9, 1.9]);

  // Lower deck (velvet floor at 0.312, 0.28 m clear): cartons, snacks, toys, plush; a riser at the back of each bay.
  const deck = FLOOR + 0.012;
  const xf = C.x0 + 0.03;
  for (let k = 0; k < bays; k++) {
    const [z0, z1] = bz(k);
    prizePrint(prize, PRIZE_ATLAS.swatch.velvet, new THREE.BoxGeometry(0.2, 0.07, z1 - z0), 0xffffff, { at: [C.x1 - 0.13, deck + 0.035, (z0 + z1) / 2] });
    tag(prize, [C.x0 + 0.03, deck, z0 + 0.04], k);
  }
  {
    const [z0, z1] = bz(0);
    cartonStack(prize, xf + 0.05, deck, z0 + 0.14, 4, 1);
    cartonStack(prize, xf + 0.05, deck, z1 - 0.14, 3, 5);
    cartonStack(prize, C.x1 - 0.22, deck + 0.07, (z0 + z1) / 2, 3, 2);
  }
  {
    const [z0, z1] = bz(1);
    boxRow(prize, 'snack', xf + 0.03, deck, z0 + 0.05, z1, [0.095, 0.15, 0.04], 3);
    boxRow(prize, 'snack', C.x1 - 0.2, deck + 0.07, z0 + 0.02, z1, [0.11, 0.17, 0.045], 7);
  }
  {
    const [z0, z1] = bz(2);
    boxRow(prize, 'toy', xf + 0.03, deck, z0 + 0.05, z1, [0.1, 0.14, 0.05], 2);
    boxRow(prize, 'toy', C.x1 - 0.2, deck + 0.07, z0 + 0.03, z1, [0.12, 0.17, 0.05], 4);
  }
  {
    const [z0, z1] = bz(3);
    plush(prize, [xf + 0.07, deck, z0 + 0.12], 0.13, PLUSH_COLORS[0] as number, 'bear', 0.2);
    plush(prize, [xf + 0.07, deck, z0 + 0.3], 0.12, PLUSH_COLORS[2] as number, 'rabbit', -0.1);
    plush(prize, [xf + 0.07, deck, z1 - 0.06], 0.11, PLUSH_COLORS[1] as number, 'bear', -0.3);
    boxRow(prize, 'toy', C.x1 - 0.2, deck + 0.07, z0 + 0.02, z1, [0.11, 0.18, 0.05], 9);
  }
  // Upper deck (the glass shelf at 0.608, 0.28 m clear): watches on pillows, a lighter tray, figure boxes, sweets.
  const up = SHELF + 0.008;
  for (let k = 0; k < bays; k++) tag(prize, [C.x0 + 0.03, up, bz(k)[0] + 0.04], k + 2);
  {
    const [z0, z1] = bz(0);
    for (let i = 0; i < 6; i++) watch(prize, [xf + 0.07 + (i % 2) * 0.12, up + (i % 2) * 0.035, z0 + 0.1 + Math.floor(i / 2) * 0.15 + (i % 2) * 0.05], i, i % 3 === 1);
    // The back row on a velvet riser.
    prizePrint(prize, PRIZE_ATLAS.swatch.velvet, new THREE.BoxGeometry(0.1, 0.035, z1 - z0), 0xffffff, { at: [xf + 0.19, up + 0.0175, (z0 + z1) / 2] });
  }
  {
    const [z0, z1] = bz(1);
    // A velvet tray of lighters in two rows, a carton of lighters behind.
    prizePrint(prize, PRIZE_ATLAS.swatch.velvet, new THREE.BoxGeometry(0.11, 0.012, z1 - z0 - 0.06), 0xffffff, { at: [xf + 0.08, up + 0.006, (z0 + z1) / 2] });
    for (let i = 0; i < 14; i++) lighter(prize, [xf + 0.05 + (i % 2) * 0.05, up + 0.012 + (i % 2) * 0.004, z0 + 0.06 + Math.floor(i / 2) * 0.055], i);
    boxRow(prize, 'snack', C.x1 - 0.17, up, z0 + 0.03, z1, [0.12, 0.16, 0.04], 11);
  }
  {
    const [z0, z1] = bz(2);
    boxRow(prize, 'toy', xf + 0.04, up, z0 + 0.03, z1, [0.12, 0.2, 0.055], 6);
    boxRow(prize, 'toy', C.x1 - 0.17, up, z0 + 0.07, z1, [0.13, 0.22, 0.06], 13);
  }
  {
    const [z0, z1] = bz(3);
    plush(prize, [xf + 0.08, up, z0 + 0.13], 0.15, PLUSH_COLORS[6] as number, 'bear', 0.15);
    plush(prize, [xf + 0.08, up, z1 - 0.11], 0.14, PLUSH_COLORS[5] as number, 'rabbit', -0.2);
    boxRow(prize, 'snack', C.x1 - 0.17, up, z0 + 0.03, z1, [0.11, 0.18, 0.04], 15);
  }

  // ---- On the counter's top (south half only: route A lands on its north end): the ball counter, the tray, the bell.
  const T = C.top;
  {
    // The ball counting machine: a cream steel body, a chrome hopper tray on top with balls in it, a red count window and a
    // ball chute at the front, a receipt slot.
    const x = C.x0 + 0.24;
    const z = C.z0 + 0.25;
    pb.bevelBox('paint', 0xd8d2c4, [0.3, 0.16, 0.3], { axis: 'y', r: 0.02 }, { at: [x, T + 0.08, z] });
    pb.box('paint', 0x2a2a30, [0.004, 0.05, 0.2], { at: [x - 0.151, T + 0.11, z] });
    pb.box('glow', 0x6a1008, [0.003, 0.026, 0.12], { at: [x - 0.153, T + 0.115, z - 0.03] });
    pb.box('metal', 0xc8ccd4, [0.06, 0.03, 0.08], { at: [x - 0.17, T + 0.04, z + 0.07], rot: [0, 0, 0.3] });
    pb.box('paint', 0x18181c, [0.004, 0.006, 0.07], { at: [x - 0.151, T + 0.145, z + 0.08] });
    // The hopper: a shallow tray tipped toward the hall (base, four walls), its balls.
    prize.group({ at: [x, T + 0.165, z], rot: [0, 0, 0.12] }, () => {
      const S = PRIZE_ATLAS.swatch.chrome;
      prizePrint(prize, S, new THREE.BoxGeometry(0.26, 0.006, 0.26), 0xd8dce4, { at: [0, 0.003, 0] });
      prizePrint(prize, S, new THREE.BoxGeometry(0.26, 0.035, 0.006), 0xd8dce4, { at: [0, 0.018, 0.127] });
      prizePrint(prize, S, new THREE.BoxGeometry(0.26, 0.035, 0.006), 0xd8dce4, { at: [0, 0.018, -0.127] });
      prizePrint(prize, S, new THREE.BoxGeometry(0.006, 0.035, 0.26), 0xd8dce4, { at: [0.127, 0.018, 0] });
      prizePrint(prize, S, new THREE.BoxGeometry(0.006, 0.02, 0.26), 0xd8dce4, { at: [-0.127, 0.01, 0] });
      for (let i = 0; i < 40; i++) {
        const bx = -0.11 + hash(i * 3.1) * 0.13;
        const bzz = -0.1 + hash(i * 5.7) * 0.2;
        prizePrint(prize, S, new THREE.SphereGeometry(0.0055, 6, 4), 0xf0f2f6, { at: [bx, 0.0115 + (i > 26 ? 0.009 : 0), bzz] });
      }
    });
  }
  {
    // A black coin tray with a few coins and a stack of tokens.
    const x = C.x0 + 0.17;
    const z = C.z0 + 0.62;
    pb.bevelBox('plastic', 0x1c1c22, [0.16, 0.014, 0.2], { axis: 'y', r: 0.015 }, { at: [x, T + 0.007, z] });
    for (let i = 0; i < 5; i++) prizePrint(prize, PRIZE_ATLAS.swatch.gold, new THREE.CylinderGeometry(0.011, 0.011, 0.002, 12), 0xffffff, { at: [x - 0.04 + hash(i) * 0.08, T + 0.0155 + i * 0.0005, z - 0.06 + hash(i + 9) * 0.12] });
    for (let i = 0; i < 6; i++) prizePrint(prize, PRIZE_ATLAS.swatch.chrome, new THREE.CylinderGeometry(0.013, 0.013, 0.0025, 12), 0xd8dce4, { at: [x + 0.04, T + 0.0155 + i * 0.0026, z + 0.06] });
  }
  {
    // The desk bell: a black base, a chrome dome, the plunger.
    const x = C.x0 + 0.12;
    const z = C.z0 + 0.98;
    pb.cyl('paint', 0x141418, 0.036, 0.04, 0.014, { at: [x, T + 0.007, z] }, 18);
    prize.group({ at: [x, T + 0.014, z] }, () => {
      prizePrint(prize, PRIZE_ATLAS.swatch.chrome, new THREE.SphereGeometry(0.032, 16, 8, 0, Math.PI * 2, 0, HALF_PI), 0xffffff, { scale: [1, 0.72, 1] });
      prizePrint(prize, PRIZE_ATLAS.swatch.chrome, new THREE.CylinderGeometry(0.004, 0.004, 0.016, 8), 0xffffff, { at: [0, 0.028, 0] });
      prizePrint(prize, PRIZE_ATLAS.swatch.chrome, new THREE.SphereGeometry(0.008, 10, 6), 0xffffff, { at: [0, 0.038, 0], scale: [1, 0.6, 1] });
    });
  }
  // A featured prize on an acrylic stand by the bell, its tag.
  prizeBox(prize, designsOf('toy')[0] as number, [0.12, 0.16, 0.06], { at: [C.x0 + 0.3, T + 0.08, C.z0 + 1.12], rot: [0, -HALF_PI + 0.25, 0] });
  tag(prize, [C.x0 + 0.06, T, C.z0 + 1.2], 3);

  // ---- The prize wall against the east wall behind the counter.
  {
    const W = PRIZE_WALL;
    col([W.x0, 0, W.z0], [W.x1, W.top, W.z1], 'prize_wall', 'wood');
    const wz = (W.z0 + W.z1) / 2;
    const wl = W.z1 - W.z0;
    pb.bevelBox('paint', CASE, [W.x1 - W.x0, W.base, wl], { axis: 'z', r: 0.01 }, { at: [(W.x0 + W.x1) / 2, W.base / 2, wz] });
    for (const z of [W.z0 + wl * 0.25, wz, W.z0 + wl * 0.75]) pb.box('paint', CASE_DARK, [0.004, W.base - 0.16, 0.006], { at: [W.x0 - 0.002, W.base / 2 + 0.04, z] });
    boxIn(pb, 'paint', 0x140e12, [W.x0 + 0.03, 0, W.z0], [W.x1, 0.08, W.z1]);
    boxIn(pb, 'paint', CASE_BACK, [W.x1 - 0.025, W.base, W.z0], [W.x1, W.top, W.z1]);
    for (const z of [W.z0, wz - 0.02, W.z1 - 0.04]) boxIn(pb, 'paint', CASE_DARK, [W.x0, W.base, z], [W.x1 - 0.025, W.top, z + 0.04]);
    for (const y of [W.base, ...W.shelves, W.top]) {
      const t = y === W.base ? 0.025 : 0.022;
      boxIn(pb, 'paint', CASE_DARK, [W.x0, y - t, W.z0], [W.x1 - 0.025, y, W.z1]);
      boxIn(pb, 'metal', GOLD_TRIM, [W.x0 - 0.005, y - t - 0.004, W.z0], [W.x0 + 0.004, y + 0.004, W.z1]);
      if (y !== W.base) pb.box('glow', LED, [0.01, 0.005, wl - 0.1], { at: [W.x0 + 0.03, y - t - 0.004, wz] });
    }
    // A cornice over the top with the gold line.
    boxIn(pb, 'paint', CASE, [W.x0 - 0.02, W.top, W.z0 - 0.02], [W.x1, W.top + 0.05, W.z1 + 0.02]);
    boxIn(pb, 'metal', GOLD_TRIM, [W.x0 - 0.024, W.top + 0.02, W.z0 - 0.02], [W.x0 - 0.016, W.top + 0.032, W.z1 + 0.02]);
    // The goods, bay by bay (two bays between the uprights).
    const bayZ: Array<[number, number]> = [[W.z0 + 0.05, wz - 0.03], [wz + 0.03, W.z1 - 0.05]];
    const fx = W.x0 + 0.015;
    bayZ.forEach(([z0, z1], k) => {
      boxRow(prize, 'appliance', fx, W.base, z0, z1, [0.28, 0.27, 0.2], 20 + k * 2, 0.02);
      boxRow(prize, 'snack', fx + 0.04, W.shelves[0], z0, z1 - 0.12 * k, [0.14, 0.22, 0.055], 30 + k * 5, 0.012);
      if (k === 1) boxRow(prize, 'toy', fx + 0.03, W.shelves[0], z1 - 0.12, z1, [0.12, 0.2, 0.06], 41);
      for (let i = 0; i < 6; i++) bottle(prize, [fx + 0.08, W.shelves[1], z0 + 0.06 + i * ((z1 - z0 - 0.12) / 5)], (i + k) % 3 !== 2);
      plush(prize, [fx + 0.1, W.shelves[2], z0 + 0.14], 0.24, PLUSH_COLORS[(k * 3) % PLUSH_COLORS.length] as number, k ? 'rabbit' : 'bear', 0.1);
      plush(prize, [fx + 0.1, W.shelves[2], (z0 + z1) / 2 + 0.04], 0.27, PLUSH_COLORS[(k * 3 + 1) % PLUSH_COLORS.length] as number, 'bear', 0);
      plush(prize, [fx + 0.1, W.shelves[2], z1 - 0.13], 0.22, PLUSH_COLORS[(k * 3 + 2) % PLUSH_COLORS.length] as number, k ? 'bear' : 'rabbit', -0.1);
    });
  }

  // ---- The prize stands north of the counter (route A's shelf run; their colliders and tops as before).
  for (const st of STANDS) {
    const x0 = C.x0;
    const x1 = C.x1;
    col([x0, 0, st.z0], [x1, st.top, st.z1], `stand_${st.id}`, st.surface);
    if (st.id === 'plush') {
      // A plush case: three glass decks of plush, a pink felt top (the step) with three plush along its back edge.
      const decks = [0.14, 0.52, 0.9];
      const top = st.top - 0.04;
      displayCase(o, x0, x1, st.z0, st.z1, decks[0] as number, decks.slice(1), top, 2);
      boxIn(pb, 'paint', CASE, [x0 - 0.01, top, st.z0 - 0.01], [x1 + 0.01, st.top - 0.012, st.z1 + 0.01]);
      boxIn(pb, 'cloth', 0xe890b8, [x0 - 0.01, st.top - 0.012, st.z0 - 0.01], [x1 + 0.01, st.top, st.z1 + 0.01]);
      decks.forEach((y, r) => {
        const y0 = y + (r === 0 ? 0.012 : 0.008);
        for (let i = 0; i < 3; i++) {
          const z = st.z0 + 0.15 + i * 0.25;
          const c = PLUSH_COLORS[(r * 3 + i) % PLUSH_COLORS.length] as number;
          plush(prize, [x0 + 0.24 + (i % 2) * 0.06, y0, z], 0.26 - r * 0.02 - (i % 2) * 0.03, c, (r + i) % 2 ? 'rabbit' : 'bear', (i - 1) * 0.25);
        }
        tag(prize, [x0 + 0.03, y0, st.z0 + 0.06], r);
      });
      for (let i = 0; i < 3; i++) plush(prize, [x1 - 0.09, st.top, st.z0 + 0.15 + i * 0.25], 0.13, [0xf0d080, 0x90c0f0, 0xf0a0c0][i] as number, i === 1 ? 'rabbit' : 'bear', 0);
    } else {
      // Open wooden shelves facing the hall, printed prize boxes on each board, the top board (or its cartons) the step.
      const boards = st.id === 'shelf' ? [0.06, 0.48, 0.9, 1.3] : [0.06, 0.48, 0.92, 1.36];
      boxIn(pb, 'wood', 0x6a4a32, [x0, 0, st.z0], [x1, st.top, st.z0 + 0.025]);
      boxIn(pb, 'wood', 0x6a4a32, [x0, 0, st.z1 - 0.025], [x1, st.top, st.z1]);
      boxIn(pb, 'wood', 0x5a3e2a, [x1 - 0.025, 0, st.z0], [x1, st.top, st.z1]);
      const topY = st.id === 'stock' ? st.top - 0.16 : st.top;
      for (const y of [...boards, topY - 0.025]) boxIn(pb, 'wood', 0x8a6a4a, [x0, y, st.z0], [x1, y + 0.025, st.z1]);
      const seed = st.id === 'shelf' ? 50 : 70;
      boards.slice(1).forEach((y, r) => {
        const y0 = y + 0.025;
        const kind = r === 0 ? 'appliance' : r === 1 ? 'snack' : 'toy';
        const size: [number, number, number] = kind === 'appliance' ? [0.24, 0.3, 0.2] : kind === 'snack' ? [0.13, 0.22, 0.05] : [0.12, 0.2, 0.06];
        boxRow(prize, kind, x0 + 0.05, y0, st.z0 + 0.04, st.z1 - 0.04, size, seed + r * 7, kind === 'appliance' ? 0.02 : 0.01);
        if (kind !== 'appliance') boxRow(prize, kind, x0 + 0.25, y0, st.z0 + 0.1, st.z1 - 0.04, [size[0], size[1] * 1.15, size[2]], seed + r * 7 + 3, 0.012);
      });
      if (st.id === 'stock') {
        // Cartons of stock on the top board (the route walks on them).
        pb.box('cardboard', 0xc4a474, [x1 - x0, 0.16, st.z1 - st.z0], { at: [(x0 + x1) / 2, st.top - 0.08, (st.z0 + st.z1) / 2] });
        boxIn(pb, 'paper', 0xd8c8a0, [(x0 + x1) / 2 - 0.03, st.top - 0.001, st.z0], [(x0 + x1) / 2 + 0.03, st.top + 0.001, st.z1]);
      }
    }
  }
}
