import * as THREE from 'three';
import { hashNoise, type PartBuilder, type V3 } from '../../prefabs/parts';
import { FENCE, FOX, GATE, KIDAN, HALL_STEPS, STEPS, stepTop, stepX, STEPS_TOP_X, STONE_LANTERN, STONE_LANTERNS, STREET_Y, VERANDA, HALL } from './layout';

/**
 * P7-176 the shrine's dressing (Anmol 2026-11-10: "nothing is there"): the life round the torii tunnel, data and part
 * builders only (index.ts places them). Render only except the four veranda pieces (`VERANDA_DRESS`, solid: candle rack,
 * incense burner, offering stand, sake barrels), which stand on the hall's veranda off every route and lane; the cat nav cuts
 * them out of the veranda. Everything else stands where nothing walks: on the hill beyond the fences (side shrines, small
 * kitsune, votive torii, bushes, bamboo, cedars, a forest ring on the sky line), or lies flat (moss in the stone joints,
 * needles and leaves in the corners, roots down the bank by the steps), or hangs high (the gate's shimenawa).
 *
 * x runs west to east, z south to north, y up (y 0 the precinct; the hill beyond the fences lies at `HILL_Y`).
 */

/** The hill's soil top beyond the fences (index.ts `hill_s`, `hill_n`, `hill_e`). */
export const HILL_Y = -0.02;

/** Colours (sRGB hex, baked into the vertices). */
export const DC = {
  vermilion: 0xc8321e,
  black: 0x1e1814,
  stone: 0xa8a49a,
  stoneDark: 0x7e7a70,
  oldWood: 0x6a5038,
  roof: 0x3a3c3a,
  bib: 0xc8281e,
  moss: 0x3e5a2c,
  mossLight: 0x56703a,
  leafDark: 0x1e3220,
  leaf: 0x2a4428,
  leafLight: 0x3a5630,
  fern: 0x34502a,
  needle: 0x6a4a2c,
  needleDark: 0x4a3420,
  root: 0x6a5644,
  straw: 0xc8b478,
  strawDark: 0xa8945a,
  wax: 0xf0e8d8,
  flame: 0xffc070,
  bronze: 0x5a4a32,
  iron: 0x26282a,
  sake: 0xece6d8,
  tofu: 0xc88a3a,
  rice: 0xf2eee6,
  barrel: 0xe4dcc8,
  barrelBand: 0xb82a20,
  bamboo: 0x6a7a3a,
} as const;

// ---- Placement data ------------------------------------------------------------------------------------------------------

/** The side shrines (hokora) on the hill beyond the south bamboo fence, seen through its grid: x, z, yaw (0 faces +z). */
export const HOKORA = [
  { x: 9.6, z: -0.72, yaw: 0.06 },
  { x: 14.25, z: -0.68, yaw: -0.05 },
  { x: 18.5, z: -0.8, yaw: 0.1 },
  { x: 25.4, z: -0.74, yaw: -0.08 },
] as const;

/** The two old sacred cedars (shinboku) on the bank's corners either side of the steps, a shimenawa round each trunk. */
export const SHINBOKU = [
  { x: 3.3, z: -0.95, r: 0.5 },
  { x: 3.25, z: 10.95, r: 0.46 },
] as const;

/** Where the dressing's candles burn (the hokora cups, the veranda's rack): warm bake fills and the candles' flames. */
export const CANDLE_GLOWS: ReadonlyArray<{ pos: V3; intensity: number; distance: number }> = [
  ...HOKORA.map((h) => ({ pos: [h.x, 0.4, h.z + 0.45] as V3, intensity: 3.4, distance: 2.0 })),
  ...HOKORA.map((h) => ({ pos: [h.x + 0.72, 0.42, h.z + 0.1] as V3, intensity: 2.2, distance: 1.6 })),
];

/**
 * The veranda pieces (solid, off every route): x0, x1, z0, z1, top (world m). The candle rack and the incense burner flank
 * the offertory box beyond the steps' landing; the offering stand stands against the hall's front south of them, the sake
 * barrels on the north side. The steps' landing (z 4.25 to 5.75 in front of the box) stays clear.
 */
export const VERANDA_DRESS = {
  candleRack: { x0: VERANDA.x0 + 0.17, x1: VERANDA.x0 + 0.57, z0: 3.86, z1: 4.08, top: VERANDA.top + 0.62 },
  incense: { x0: VERANDA.x0 + 0.2, x1: VERANDA.x0 + 0.52, z0: 5.94, z1: 6.26, top: VERANDA.top + 0.42 },
  offering: { x0: HALL.x0 - 0.5, x1: HALL.x0 - 0.06, z0: 2.55, z1: 3.25, top: VERANDA.top + 0.5 },
  barrels: { x0: HALL.x0 - 0.5, x1: HALL.x0 - 0.06, z0: 6.55, z1: 7.65, top: VERANDA.top + 0.86 },
} as const;
export type VerandaPiece = keyof typeof VERANDA_DRESS;

/** The incense burner's smoke source (just over the sticks' tips). */
export const INCENSE_TIP: V3 = [(VERANDA_DRESS.incense.x0 + VERANDA_DRESS.incense.x1) / 2, VERANDA_DRESS.incense.top + 0.12, (VERANDA_DRESS.incense.z0 + VERANDA_DRESS.incense.z1) / 2];
/** The candle rack's flames' centre (its warm bake fill sits here). */
export const RACK_FLAME: V3 = [(VERANDA_DRESS.candleRack.x0 + VERANDA_DRESS.candleRack.x1) / 2, VERANDA_DRESS.candleRack.top + 0.06, (VERANDA_DRESS.candleRack.z0 + VERANDA_DRESS.candleRack.z1) / 2];

/** A deterministic 0..1 hash (never Math.random in game code). */
export const h01 = (i: number, k = 0): number => (hashNoise(i * 1.37 + 0.11, k * 2.71 + 0.53, i * 0.29 + k * 0.61, 7) + 1) / 2;

// ---- Small builders (each adds parts to `b`; local +z is the front) -------------------------------------------------------

/** A seated stone kitsune about `s` m tall with a red bib (left one holds a key, the right a jewel), facing `yaw`. */
export function kitsune(b: PartBuilder, at: V3, yaw: number, s: number, holds: 'key' | 'jewel'): void {
  const k = s / 0.6;
  const S = DC.stone;
  b.group({ at, rot: [0, yaw, 0], scale: k }, () => {
    b.sphere('oily', S, 0.13, { at: [0, 0.12, -0.03], scale: [0.95, 0.85, 1.15] }, 7);
    b.sphere('oily', S, 0.1, { at: [0, 0.28, 0.04], scale: [0.85, 1.5, 0.9], rot: [-0.25, 0, 0] }, 7);
    b.sphere('oily', S, 0.07, { at: [0, 0.5, 0.1], scale: [0.9, 0.85, 1.05] }, 7);
    b.cyl('oily', S, 0.012, 0.04, 0.12, { at: [0, 0.485, 0.2], rot: [Math.PI / 2 + 0.12, 0, 0] }, 7);
    for (const sx of [-1, 1]) {
      b.cyl('oily', S, 0.003, 0.028, 0.085, { at: [sx * 0.04, 0.585, 0.085], rot: [-0.15, 0, sx * 0.22] }, 6);
      b.cyl('oily', S, 0.022, 0.026, 0.24, { at: [sx * 0.05, 0.12, 0.12] }, 6);
      b.sphere('oily', DC.moss, 0.03, { at: [sx * 0.09, 0.05, -0.1], scale: [1, 0.5, 1.4] }, 6);
    }
    b.tube('oily', S, [[0, 0.06, -0.16], [0.03, 0.22, -0.24], [0.02, 0.42, -0.2], [0.0, 0.52, -0.13]], 0.045, undefined, 7, 10);
    b.add('foxBib', 0xffffff, new THREE.CylinderGeometry(0.075, 0.12, 0.12, 10, 1, true, -Math.PI / 2, Math.PI), { at: [0, 0.36, 0.06], rot: [-0.25, 0, 0] });
    if (holds === 'key') b.cyl('paint', 0xb89a50, 0.008, 0.008, 0.12, { at: [0, 0.47, 0.215], rot: [0, 0, Math.PI / 2] }, 5);
    else b.sphere('oily', 0xc0bcb2, 0.035, { at: [0.06, 0.03, 0.2] }, 8);
  });
}

/** A small votive torii `h` m tall (vermilion, black kasagi and feet), facing `yaw`. */
export function miniTorii(b: PartBuilder, at: V3, yaw: number, h: number, lean = 0): void {
  const w = h * 0.62;
  const r = h * 0.035;
  b.group({ at, rot: [lean, yaw, 0] }, () => {
    for (const sx of [-1, 1]) {
      b.cyl('paint', DC.vermilion, r * 0.9, r, h * 0.88, { at: [(sx * w) / 2, h * 0.44, 0] }, 6);
      b.cyl('paint', DC.black, r * 1.25, r * 1.25, h * 0.1, { at: [(sx * w) / 2, h * 0.05, 0] }, 6);
    }
    b.box('paint', DC.vermilion, [w + h * 0.18, h * 0.05, r * 1.6], { at: [0, h * 0.74, 0] });
    b.box('paint', DC.vermilion, [w + h * 0.36, h * 0.06, r * 2.2], { at: [0, h * 0.88, 0] });
    b.box('paint', DC.black, [w + h * 0.42, h * 0.05, r * 2.6], { at: [0, h * 0.935, 0] });
  });
}

/** A side shrine (hokora): a stone base, an old wooden house with a lattice door, a copper roof; candles, cups and coins. */
export function hokora(b: PartBuilder, at: V3, yaw: number, seed: number): void {
  b.group({ at, rot: [0, yaw, 0] }, () => {
    b.box('oily', DC.stoneDark, [0.66, 0.12, 0.56], { at: [0, 0.06, 0] });
    b.box('oily', DC.stone, [0.56, 0.1, 0.46], { at: [0, 0.17, 0] });
    // The house: body, posts, the lattice door over a dark inside, the gabled roof (ridge along x) and its ridge.
    b.box('wood', DC.oldWood, [0.42, 0.34, 0.34], { at: [0, 0.39, -0.02] });
    b.box('paint', 0x120e0c, [0.26, 0.24, 0.01], { at: [0, 0.37, 0.153] });
    for (let x = -0.12; x <= 0.121; x += 0.04) b.box('wood', 0x3a2a1e, [0.008, 0.24, 0.008], { at: [x, 0.37, 0.16] });
    for (const y of [0.3, 0.4]) b.box('wood', 0x3a2a1e, [0.26, 0.008, 0.008], { at: [0, y, 0.16] });
    for (const sx of [-1, 1]) b.box('paint', DC.vermilion, [0.035, 0.36, 0.035], { at: [sx * 0.2, 0.4, 0.15] });
    for (const sz of [-1, 1]) b.box('paint', DC.roof, [0.56, 0.025, 0.3], { at: [0, 0.64, sz * 0.12 - 0.02], rot: [sz * 0.55, 0, 0] });
    b.box('paint', 0x2a2c2a, [0.6, 0.04, 0.05], { at: [0, 0.72, -0.02] });
    // A paper shide on the front and a little mirror stand inside (the small detail), then the offerings on the base.
    b.box('paper', 0xf2eee4, [0.02, 0.08, 0.004], { at: [0.05, 0.5, 0.165], rot: [0, 0, 0.08] });
    for (const sx of [-1, 1]) {
      b.cyl('wax', DC.wax, 0.012, 0.012, 0.07, { at: [sx * 0.17, 0.255, 0.18] }, 6);
      b.sphere('glow', DC.flame, 0.01, { at: [sx * 0.17, 0.305, 0.18], scale: [1, 1.8, 1] }, 6);
      b.lathe('plastic', 0xf4f0e8, [[0.001, 0], [0.018, 0.0], [0.024, 0.02], [0.026, 0.022]], { at: [sx * 0.07, 0.22, 0.19] }, 8);
    }
    for (let i = 0; i < 3; i++) b.cyl('metal', 0xb89a50, 0.009, 0.009, 0.003, { at: [-0.02 + i * 0.022 + h01(seed, i) * 0.01, 0.222, 0.2 + h01(seed + 3, i) * 0.03], rot: [0.2 * h01(seed, i + 5), 0, 0.3 * h01(seed, i + 7)] }, 8);
    // Its pair of small kitsune on little plinths either side, facing out, and votive torii in front.
    for (const [sx, holds] of [[-1, 'key'], [1, 'jewel']] as const) {
      b.box('oily', DC.stoneDark, [0.16, 0.14, 0.16], { at: [sx * 0.46, 0.07, 0.16] });
      kitsune(b, [sx * 0.46, 0.14, 0.16], sx * -0.35, 0.26, holds);
    }
    // A small stone lantern beside it, its window lit (a candle inside).
    b.box('oily', DC.stoneDark, [0.16, 0.06, 0.16], { at: [0.72, 0.03, 0.1] });
    b.cyl('oily', DC.stone, 0.035, 0.04, 0.26, { at: [0.72, 0.19, 0.1] }, 6);
    b.box('oily', DC.stone, [0.15, 0.03, 0.15], { at: [0.72, 0.335, 0.1] });
    b.box('glow', 0xd88a40, [0.09, 0.08, 0.09], { at: [0.72, 0.39, 0.1] });
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.box('oily', DC.stone, [0.02, 0.09, 0.02], { at: [0.72 + dx * 0.055, 0.39, 0.1 + dz * 0.055] });
    b.cyl('oily', DC.stone, 0.02, 0.12, 0.07, { at: [0.72, 0.465, 0.1] }, 6);
    b.sphere('oily', DC.stone, 0.022, { at: [0.72, 0.51, 0.1] }, 6);
    const n = 3 + (seed % 3);
    for (let i = 0; i < n; i++) miniTorii(b, [-0.22 + (0.44 * i) / Math.max(1, n - 1) + (h01(seed, i) - 0.5) * 0.05, 0, 0.38 + h01(seed, i + 9) * 0.06], (h01(seed, i + 2) - 0.5) * 0.3, 0.26 + h01(seed, i + 4) * 0.2, (h01(seed, i + 6) - 0.5) * 0.12);
  });
}

/** A rounded bush (azalea or camellia) `r` m across from a few squashed clumps, darker at its foot. */
export function bush(b: PartBuilder, at: V3, r: number, seed: number, tall = 1): void {
  const n = 4 + (seed % 3);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + h01(seed, i) * 1.2;
    const d = r * (0.25 + 0.35 * h01(seed, i + 11));
    const cr = r * (0.42 + 0.22 * h01(seed, i + 3));
    const y = cr * 0.7 * tall + h01(seed, i + 5) * r * 0.35 * tall;
    const col = i % 3 === 0 ? DC.leafLight : i % 3 === 1 ? DC.leaf : DC.leafDark;
    b.sphere('cloth', col, cr, { at: [at[0] + Math.cos(a) * d, at[1] + y, at[2] + Math.sin(a) * d], scale: [1.15, 0.78 * tall, 1.0], rot: [0, a, 0] }, 7);
  }
  b.sphere('cloth', DC.leafDark, r * 0.55, { at: [at[0], at[1] + r * 0.32 * tall, at[2]], scale: [1.2, 0.6 * tall, 1.2] }, 7);
}

/** A fern: `n` fronds fanning out and arching down from one crown, `len` m long. */
export function fern(b: PartBuilder, at: V3, len: number, seed: number, n = 7): void {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + h01(seed, i) * 0.6;
    const tilt = 0.75 + 0.35 * h01(seed, i + 2);
    const l = len * (0.7 + 0.3 * h01(seed, i + 4));
    b.box('cloth', i % 2 ? DC.fern : DC.leaf, [0.035 * len * 3, 0.004, l], { at: [at[0] + Math.sin(a) * l * 0.42, at[1] + l * 0.32, at[2] + Math.cos(a) * l * 0.42], rot: [-tilt + Math.PI / 2 - 0.9, a, 0] });
  }
}

/** A tuft of grass blades (thin tapered cones), `h` m tall, at rat height by the kerbs. */
export function grassTuft(b: PartBuilder, at: V3, h: number, seed: number, n = 6): void {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + h01(seed, i) * 1.4;
    const hh = h * (0.6 + 0.4 * h01(seed, i + 1));
    const lean = 0.15 + 0.35 * h01(seed, i + 2);
    b.cyl('cloth', i % 2 ? DC.mossLight : DC.fern, 0.0008, 0.004, hh, { at: [at[0] + Math.sin(a) * hh * lean * 0.5, at[1] + hh * 0.48, at[2] + Math.cos(a) * hh * lean * 0.5], rot: [Math.cos(a) * lean, 0, -Math.sin(a) * lean] }, 3);
  }
}

/** A flat patch of moss along a stone joint from `a` to `b` (world, the surface's y), `w` wide, a few mm proud. */
export function mossStrip(b: PartBuilder, a: V3, c: V3, w: number, seed: number): void {
  const len = Math.hypot(c[0] - a[0], c[2] - a[2]);
  const n = Math.max(1, Math.round(len / 0.12));
  const yaw = Math.atan2(c[0] - a[0], c[2] - a[2]);
  for (let i = 0; i < n; i++) {
    if (h01(seed, i) < 0.42) continue;
    const f = (i + 0.5) / n;
    const x = a[0] + (c[0] - a[0]) * f;
    const z = a[2] + (c[2] - a[2]) * f;
    const y = a[1] + (c[1] - a[1]) * f;
    const ww = w * (0.35 + 0.8 * h01(seed, i + 3));
    b.cyl('cloth', i % 4 ? DC.moss : DC.mossLight, 0.5, 0.5, 0.004, { at: [x, y + 0.002, z], scale: [ww, 1, (len / n) * (0.6 + 0.5 * h01(seed, i + 5))], rot: [0, yaw, 0] }, 6);
  }
}

/** A drift of cedar needles and dry leaves blown into a corner: `n` slivers and leaves in an ellipse rx by rz. */
export function needleDrift(b: PartBuilder, at: V3, rx: number, rz: number, seed: number, n = 40): void {
  for (let i = 0; i < n; i++) {
    const u = h01(seed, i) * Math.PI * 2;
    const d = Math.sqrt(h01(seed, i + 1));
    const x = at[0] + Math.cos(u) * rx * d;
    const z = at[2] + Math.sin(u) * rz * d;
    const y = at[1] + 0.002 + h01(seed, i + 2) * 0.004;
    if (i % 5 === 0) b.box('cloth', i % 2 ? 0x8a5a2a : 0x7a6a3a, [0.03, 0.002, 0.022], { at: [x, y, z], rot: [0.1, h01(seed, i + 3) * 6.28, 0.1] });
    else b.box('cloth', i % 3 ? DC.needle : DC.needleDark, [0.003, 0.002, 0.03 + h01(seed, i + 4) * 0.02], { at: [x, y, z], rot: [0, h01(seed, i + 3) * 6.28, 0] });
  }
}

/**
 * A root snaking from `pts[0]` (the trunk) along the ground and over an edge, half buried: `r` m thick at the trunk, tapering
 * in steps to a third of that at its tip, with a knot here and there.
 */
export function root(b: PartBuilder, pts: V3[], r: number): void {
  const n = pts.length;
  const steps = Math.min(3, n - 1);
  for (let k = 0; k < steps; k++) {
    const i0 = Math.floor((k * (n - 1)) / steps);
    const i1 = Math.floor(((k + 1) * (n - 1)) / steps);
    const seg = pts.slice(i0, i1 + 1);
    if (seg.length < 2) continue;
    const rr = r * (1 - (k / steps) * 0.65);
    b.tube('wood', k % 2 ? DC.root : 0x76604c, seg.length === 2 ? [seg[0] as V3, along(seg, 0.5), seg[1] as V3] : seg, rr, undefined, 5, Math.max(5, seg.length * 3));
    b.sphere('wood', DC.root, rr * 1.12, { at: seg[0] as V3, scale: [1.2, 0.9, 1.1] }, 6);
  }
}

/** A straw rope (two twisted strands) on `pts` with zigzag paper shide hanging at `shideAt` (fractions) and straw tassels. */
export function shimenawaRope(b: PartBuilder, pts: V3[], r: number): void {
  // P7-213: the twisted straw in the delivered rope art (`straw`, decoded small); the strands keep their straw tints over it.
  b.tube('straw', 0xfff4dc, pts, r, undefined, 7, 28);
  b.tube('straw', 0xd8c8a0, pts.map((p) => [p[0], p[1] + r * 0.25, p[2] + r * 0.35] as V3), r * 0.55, undefined, 5, 28);
}

/** A point along a polyline at fraction `u` (0..1 by index). */
export function along(pts: readonly V3[], u: number): V3 {
  const i = u * (pts.length - 1);
  const i0 = Math.min(pts.length - 2, Math.floor(i));
  const f = i - i0;
  const a = pts[i0] as V3;
  const c = pts[i0 + 1] as V3;
  return [a[0] + (c[0] - a[0]) * f, a[1] + (c[1] - a[1]) * f, a[2] + (c[2] - a[2]) * f];
}

/** A sagging line from `a` to `c`, `n` segments. */
export function sag(a: V3, c: V3, s: number, n = 10): V3[] {
  return Array.from({ length: n + 1 }, (_, i): V3 => {
    const u = i / n;
    return [a[0] + (c[0] - a[0]) * u, a[1] + (c[1] - a[1]) * u - s * 4 * u * (1 - u), a[2] + (c[2] - a[2]) * u];
  });
}

/** The gate torii's shimenawa: from post to post under the lower beam (posts at z `GATE.zS`, `GATE.zN`). */
export const GATE_ROPE: V3[] = sag([GATE.x, 2.5, GATE.zS + GATE.r + 0.02], [GATE.x, 2.5, GATE.zN - GATE.r - 0.02], 0.16, 12);

// ---- The veranda pieces ----------------------------------------------------------------------------------------------------

/** The candle rack: a black iron stand, a drip tray, five candles burning (flames in `glow`). */
export function candleRack(b: PartBuilder): void {
  const R = VERANDA_DRESS.candleRack;
  const y0 = VERANDA.top;
  const cx = (R.x0 + R.x1) / 2;
  const cz = (R.z0 + R.z1) / 2;
  for (const [x, z] of [[R.x0 + 0.02, R.z0 + 0.02], [R.x1 - 0.02, R.z0 + 0.02], [R.x0 + 0.02, R.z1 - 0.02], [R.x1 - 0.02, R.z1 - 0.02]] as const) b.box('metal', DC.iron, [0.016, R.top - y0 - 0.06, 0.016], { at: [x, y0 + (R.top - y0 - 0.06) / 2, z] });
  b.box('metal', DC.iron, [R.x1 - R.x0, 0.02, R.z1 - R.z0], { at: [cx, R.top - 0.07, cz] });
  b.box('metal', DC.iron, [R.x1 - R.x0 - 0.02, 0.01, R.z1 - R.z0 - 0.02], { at: [cx, y0 + 0.12, cz] });
  // The wax tray's spills and the candles on their spikes, of different heights (some burnt down).
  b.box('wax', 0xe0d8c4, [R.x1 - R.x0 - 0.04, 0.008, R.z1 - R.z0 - 0.04], { at: [cx, R.top - 0.056, cz] });
  for (let i = 0; i < 5; i++) {
    const x = R.x0 + 0.05 + i * ((R.x1 - R.x0 - 0.1) / 4);
    const hh = 0.04 + 0.07 * h01(i, 31);
    b.cyl('wax', DC.wax, 0.011, 0.012, hh, { at: [x, R.top - 0.052 + hh / 2, cz] }, 7);
    b.sphere('glow', DC.flame, 0.009, { at: [x, R.top - 0.052 + hh + 0.014, cz], scale: [1, 2.0, 1] }, 6);
  }
  // Wax drips down one leg (the small detail).
  b.box('wax', 0xe8e0cc, [0.006, 0.05, 0.006], { at: [R.x0 + 0.03, R.top - 0.1, R.z0 + 0.02] });
}

/** The incense burner: a bronze bowl on three short legs, ash and sand, a bundle of sticks with glowing tips. */
export function incenseBurner(b: PartBuilder): void {
  const I = VERANDA_DRESS.incense;
  const cx = (I.x0 + I.x1) / 2;
  const cz = (I.z0 + I.z1) / 2;
  const y0 = VERANDA.top;
  b.box('wood', 0x3a2a1e, [I.x1 - I.x0, 0.2, I.z1 - I.z0], { at: [cx, y0 + 0.1, cz] });
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    b.cyl('metal', DC.bronze, 0.012, 0.018, 0.06, { at: [cx + Math.cos(a) * 0.09, y0 + 0.23, cz + Math.sin(a) * 0.09] }, 6);
  }
  b.lathe('metal', DC.bronze, [[0.04, 0], [0.11, 0.03], [0.14, 0.09], [0.15, 0.13], [0.135, 0.135]], { at: [cx, y0 + 0.25, cz] }, 14);
  b.cyl('cloth', 0x8a8478, 0.13, 0.13, 0.01, { at: [cx, y0 + 0.37, cz] }, 14);
  for (let i = 0; i < 6; i++) {
    const a = h01(i, 41) * Math.PI * 2;
    const d = 0.02 + 0.05 * h01(i, 43);
    const x = cx + Math.cos(a) * d;
    const z = cz + Math.sin(a) * d;
    b.cyl('paint', 0x5a3a24, 0.0018, 0.0018, 0.12, { at: [x, y0 + 0.43, z], rot: [(h01(i, 45) - 0.5) * 0.2, 0, (h01(i, 47) - 0.5) * 0.2] }, 3);
    b.sphere('glow', 0xff7030, 0.003, { at: [x, y0 + 0.492, z] }, 5);
  }
}

/** The offering stand: a two tier hinoki stand with sanbo trays: sake bottles, a rice mound, fried tofu, coins, sakaki. */
export function offeringStand(b: PartBuilder): void {
  const O = VERANDA_DRESS.offering;
  const cx = (O.x0 + O.x1) / 2;
  const cz = (O.z0 + O.z1) / 2;
  const y0 = VERANDA.top;
  const w = O.z1 - O.z0;
  const d = O.x1 - O.x0;
  // Two tiers: the low one full depth, the high one at the back (hall side).
  b.box('wood', 0xd8c49c, [d, 0.2, w], { at: [cx, y0 + 0.1, cz] });
  b.box('wood', 0xe0cca4, [d * 0.55, 0.28, w], { at: [O.x1 - d * 0.275, y0 + 0.2 + 0.14, cz] });
  b.box('cloth', 0xece6da, [d + 0.01, 0.006, w + 0.01], { at: [cx, y0 + 0.203, cz] });
  const yLow = y0 + 0.206;
  const yHigh = y0 + 0.48;
  const xLow = O.x0 + d * 0.22;
  const xHigh = O.x1 - d * 0.275;
  // Sake bottles (a pair on the high tier, white glaze), a rice mound and salt on small dishes, the fried tofu on a tray.
  for (const dz of [-0.2, 0.2]) b.lathe('plastic', DC.sake, [[0.001, 0], [0.032, 0.002], [0.04, 0.05], [0.036, 0.11], [0.014, 0.15], [0.012, 0.175], [0.016, 0.18]], { at: [xHigh, yHigh, cz + dz] }, 10);
  for (const dz of [-0.2, 0.2]) b.cyl('paint', 0x2a6a3a, 0.004, 0.004, 0.1, { at: [xHigh, yHigh + 0.22, cz + dz] }, 4);
  for (const dz of [-0.2, 0.2]) b.sphere('cloth', 0x2e5a2a, 0.035, { at: [xHigh, yHigh + 0.28, cz + dz], scale: [1, 1.4, 0.6] }, 7);
  b.box('wood', 0xd8c49c, [0.14, 0.05, 0.14], { at: [xHigh, yHigh + 0.025, cz] });
  b.sphere('cloth', DC.rice, 0.05, { at: [xHigh, yHigh + 0.06, cz], scale: [1, 0.8, 1] }, 10);
  b.box('wood', 0xd8c49c, [0.16, 0.04, 0.22], { at: [xLow, yLow + 0.02, cz - 0.08] });
  for (let i = 0; i < 4; i++) b.box('cloth', DC.tofu, [0.05, 0.016, 0.08], { at: [xLow + (i % 2 ? 0.03 : -0.03), yLow + 0.05 + Math.floor(i / 2) * 0.017, cz - 0.08 + (i % 2 ? 0.02 : -0.02)], rot: [0, 0.2 * (i - 1.5), 0] });
  b.lathe('plastic', 0xf4f0e8, [[0.001, 0], [0.03, 0.0], [0.036, 0.016], [0.038, 0.018]], { at: [xLow, yLow, cz + 0.16] }, 10);
  b.sphere('cloth', 0xf8f6f0, 0.022, { at: [xLow, yLow + 0.02, cz + 0.16], scale: [1, 0.9, 1] }, 8);
  // A stack of coins and a few spilled ones.
  for (let i = 0; i < 5; i++) b.cyl('metal', 0xb89a50, 0.012, 0.012, 0.003, { at: [xLow + 0.06, yLow + 0.0015 + i * 0.003, cz + 0.05] }, 8);
  for (let i = 0; i < 3; i++) b.cyl('metal', 0xa89a80, 0.01, 0.01, 0.003, { at: [xLow - 0.05 + i * 0.03, yLow + 0.0015, cz + 0.08 + h01(i, 51) * 0.05] }, 8);
}

/** The sake barrels (komodaru): straw wrapped barrels with red bands, stacked three, two and one on a low stand. */
export function sakeBarrels(b: PartBuilder): void {
  const Bx = VERANDA_DRESS.barrels;
  const cx = (Bx.x0 + Bx.x1) / 2;
  const y0 = VERANDA.top;
  b.box('wood', 0x4a3626, [Bx.x1 - Bx.x0, 0.06, Bx.z1 - Bx.z0], { at: [cx, y0 + 0.03, (Bx.z0 + Bx.z1) / 2] });
  const R = 0.17;
  const H = 0.26;
  const rows: Array<{ n: number; y: number }> = [{ n: 3, y: y0 + 0.06 }, { n: 2, y: y0 + 0.06 + H + 0.005 }, { n: 1, y: y0 + 0.06 + 2 * (H + 0.005) }];
  let k = 0;
  for (const row of rows) {
    for (let i = 0; i < row.n; i++) {
      const z = (Bx.z0 + Bx.z1) / 2 + (i - (row.n - 1) / 2) * (2 * R + 0.01);
      const yc = row.y + H / 2;
      b.cyl('cloth', h01(k, 61) > 0.5 ? DC.barrel : 0xdcd2bc, R, R * 1.02, H, { at: [cx, yc, z] }, 12);
      // Its red and black bands and the straw rope round its waist.
      b.cyl('cloth', k % 2 ? DC.barrelBand : 0x2a2a3a, R * 1.012, R * 1.022, H * 0.36, { at: [cx, yc + 0.01, z] }, 12);
      b.torus('cloth', DC.strawDark, R * 1.02, 0.008, { at: [cx, row.y + 0.03, z], rot: [Math.PI / 2, 0, 0] }, 4, 16);
      b.torus('cloth', DC.strawDark, R * 1.02, 0.008, { at: [cx, row.y + H - 0.03, z], rot: [Math.PI / 2, 0, 0] }, 4, 16);
      b.cyl('wood', 0x8a6a48, R * 0.92, R * 0.92, 0.006, { at: [cx, row.y + H + 0.002, z] }, 12);
      k++;
    }
  }
}

/**
 * The purification fountain (temizuya) in the courtyard's empty south corner, off every route and lane: a hewn granite
 * trough under a small gabled pavilion, bamboo ladles on a rack across it, a bronze spout dribbling into the water, a paper
 * lantern under the eave. Solid: the trough and the four posts (`temizuyaColliders`); the cat nav cuts out its footprint.
 */
export const TEMIZUYA = { x: 17.9, z: 1.55, basin: { hx: 0.5, hz: 0.28, top: 0.72 }, post: { hx: 0.78, hz: 0.6, r: 0.055 }, eave: 2.15, ridge: 2.75 } as const;
/** The spout's mouth (its drips fall from here into the trough). */
export const TEMIZUYA_SPOUT: V3 = [TEMIZUYA.x + TEMIZUYA.basin.hx - 0.12, TEMIZUYA.basin.top + 0.16, TEMIZUYA.z];
/** The pavilion's lantern (a warm bake fill sits under it). */
export const TEMIZUYA_LAMP: V3 = [TEMIZUYA.x - 0.35, TEMIZUYA.eave - 0.42, TEMIZUYA.z + TEMIZUYA.post.hz - 0.05];

export function temizuyaColliders(): Array<{ min: V3; max: V3; tag: string; r?: number }> {
  const T = TEMIZUYA;
  const out: Array<{ min: V3; max: V3; tag: string; r?: number }> = [{ min: [T.x - T.basin.hx, 0, T.z - T.basin.hz], max: [T.x + T.basin.hx, T.basin.top, T.z + T.basin.hz], tag: 'temizuya_basin' }];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push({ min: [T.x + sx * T.post.hx, 0, T.z + sz * T.post.hz], max: [T.x + sx * T.post.hx, T.eave, T.z + sz * T.post.hz], tag: 'temizuya_post', r: T.post.r });
  return out;
}

export function temizuya(b: PartBuilder): void {
  const T = TEMIZUYA;
  const B = T.basin;
  // The trough: a stone block on a plinth, its rim, the water's dark surface a little under the rim.
  b.box('oily', DC.stoneDark, [2 * B.hx + 0.16, 0.12, 2 * B.hz + 0.16], { at: [T.x, 0.06, T.z] });
  b.box('oily', DC.stone, [2 * B.hx, B.top - 0.12, 2 * B.hz], { at: [T.x, 0.12 + (B.top - 0.12) / 2, T.z] });
  b.box('glass', 0x10181c, [2 * B.hx - 0.1, 0.01, 2 * B.hz - 0.1], { at: [T.x, B.top - 0.03, T.z] });
  for (const sz of [-1, 1]) b.box('oily', DC.moss, [2 * B.hx - 0.2, 0.012, 0.02], { at: [T.x, 0.125, T.z + sz * (B.hz + 0.01)] });
  // The bronze spout on a rock at the east end, green with age.
  b.sphere('oily', DC.stoneDark, 0.13, { at: [T.x + B.hx - 0.02, B.top + 0.02, T.z], scale: [1, 0.8, 1.1] }, 8);
  b.cyl('metal', 0x3e5a48, 0.02, 0.026, 0.16, { at: [T.x + B.hx - 0.08, B.top + 0.14, T.z], rot: [0, 0, Math.PI / 2 - 0.35] }, 8);
  // The ladle rack across the trough (two bamboo rails) and five ladles on it, cups down.
  for (const dx of [-0.18, 0.18]) b.cyl('paint', DC.bamboo, 0.012, 0.012, 2 * B.hz + 0.06, { at: [T.x + dx, B.top + 0.02, T.z], rot: [Math.PI / 2, 0, 0] }, 6);
  for (let i = 0; i < 5; i++) {
    const z = T.z - B.hz + 0.08 + i * ((2 * B.hz - 0.16) / 4);
    b.cyl('paint', 0xb8a870, 0.006, 0.006, 0.42, { at: [T.x, B.top + 0.04, z], rot: [0, 0, Math.PI / 2 + 0.06] }, 5);
    b.cyl('paint', 0xc8b880, 0.032, 0.03, 0.05, { at: [T.x - 0.2, B.top + 0.03, z] }, 8);
  }
  // The pavilion: four posts on stone feet, tie beams, the gabled roof (ridge along x), a paper lantern under the eave.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = T.x + sx * T.post.hx;
      const z = T.z + sz * T.post.hz;
      b.cyl('oily', DC.stoneDark, 0.09, 0.1, 0.08, { at: [x, 0.04, z] }, 8);
      b.cyl('wood', DC.oldWood, T.post.r, T.post.r, T.eave - 0.08, { at: [x, 0.08 + (T.eave - 0.08) / 2, z] }, 8);
    }
    b.box('wood', DC.oldWood, [0.08, 0.1, 2 * T.post.hz + 0.2], { at: [T.x + sx * T.post.hx, T.eave - 0.08, T.z] });
  }
  for (const sz of [-1, 1]) b.box('wood', DC.oldWood, [2 * T.post.hx + 0.2, 0.1, 0.08], { at: [T.x, T.eave - 0.08, T.z + sz * T.post.hz] });
  const run = T.post.hz + 0.45;
  const pitch = Math.atan2(T.ridge - T.eave, run);
  const len = Math.hypot(T.ridge - T.eave, run);
  for (const sz of [-1, 1]) b.box('paint', 0x3c4a44, [2 * T.post.hx + 0.6, 0.05, len], { at: [T.x, (T.eave + T.ridge) / 2 + 0.03, T.z + (sz * run) / 2], rot: [sz * pitch, 0, 0] });
  b.box('paint', 0x2e3632, [2 * T.post.hx + 0.7, 0.1, 0.12], { at: [T.x, T.ridge + 0.04, T.z] });
  for (const sx of [-1, 1]) b.box('wood', 0x4a3626, [0.04, T.ridge - T.eave, 0.08], { at: [T.x + sx * (T.post.hx + 0.25), (T.eave + T.ridge) / 2, T.z] });
  // The lantern (a paper body, glowing) on a cord, and a straw shimenawa with shide across the front beam.
  const L = TEMIZUYA_LAMP;
  b.cyl('cloth', 0x2a2420, 0.003, 0.003, 0.3, { at: [L[0], L[1] + 0.3, L[2]] }, 4);
  b.cyl('paint', 0x2a2420, 0.05, 0.05, 0.02, { at: [L[0], L[1] + 0.15, L[2]] }, 10);
  b.lathe('glow', 0xd88a48, [[0.04, -0.13], [0.085, -0.08], [0.095, 0.0], [0.085, 0.08], [0.04, 0.13]], { at: L }, 12);
  b.cyl('paint', 0x2a2420, 0.05, 0.05, 0.02, { at: [L[0], L[1] - 0.15, L[2]] }, 10);
  shimenawaRope(b, sag([T.x - T.post.hx, T.eave - 0.16, T.z + T.post.hz + 0.05], [T.x + T.post.hx, T.eave - 0.16, T.z + T.post.hz + 0.05], 0.08, 8), 0.022);
}

/**
 * Small stone lanterns along the side grounds' fences (solid, off every route and lane: the north strip's lane runs at z 8.4,
 * route B crosses the open gravel west of the pole), each window lit (a warm bake fill pools on the gravel at its foot).
 */
export const SIDE_LANTERNS: ReadonlyArray<{ x: number; z: number }> = [
  { x: 5.6, z: 9.45 },
  { x: 11.2, z: 9.45 },
  { x: 14.6, z: 9.45 },
  { x: 10.8, z: 0.66 },
  { x: 15.3, z: 0.66 },
];
export const SIDE_LANTERN = { half: 0.16, top: 0.86, window: 0.6 } as const;

export function sideLantern(b: PartBuilder, x: number, z: number): void {
  const L = SIDE_LANTERN;
  b.box('oily', DC.stoneDark, [0.32, 0.08, 0.32], { at: [x, 0.04, z] });
  b.box('oily', DC.stone, [0.11, 0.38, 0.11], { at: [x, 0.27, z] });
  b.box('oily', DC.stone, [0.27, 0.05, 0.27], { at: [x, 0.485, z] });
  b.box('glow', 0xb8743a, [0.13, 0.13, 0.13], { at: [x, L.window, z] });
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.box('oily', DC.stone, [0.035, 0.17, 0.035], { at: [x + dx * 0.085, L.window, z + dz * 0.085] });
  b.cyl('oily', DC.stone, 0.03, 0.22, 0.13, { at: [x, 0.755, z] }, 4);
  b.sphere('oily', DC.stone, 0.035, { at: [x, 0.84, z] }, 6);
  b.sphere('cloth', DC.moss, 0.06, { at: [x + 0.12, 0.08, z - 0.1], scale: [1.3, 0.35, 1] }, 6);
}

// ---- Trees -----------------------------------------------------------------------------------------------------------

/**
 * A cedar crown for instancing (origin at the trunk's foot, crown tiers from `h0` up): drooping lathe skirts and needle
 * clumps, vertex coloured dark. Low poly (seg 9): the crowns are night silhouettes.
 */
export function cedarCrown(b: PartBuilder, h0: number, tiers: number, r0: number, seed: number): void {
  for (let k = 0; k < tiers; k++) {
    const y = h0 + k * 1.25;
    const u = k / Math.max(1, tiers - 1);
    const rr = (r0 - (r0 - 0.5) * u) * (0.85 + 0.25 * h01(seed, k));
    const col = (seed + k) % 3 === 0 ? 0x1a2620 : (seed + k) % 3 === 1 ? 0x1e2c24 : 0x18241e;
    b.lathe('paint', col, [[0.06, 0.0], [rr * 0.8, -0.36], [rr, -0.46], [rr * 0.86, -0.2], [rr * 0.5, 0.24], [0.07, 0.62]], { at: [Math.sin(seed + k * 1.7) * 0.12, y, Math.cos(seed * 1.3 + k) * 0.12], rot: [Math.sin(seed + k * 2.1) * 0.1, seed * 0.7 + k, Math.cos(seed * 1.9 + k) * 0.1] }, 7);
    for (let j = 0; j < 2; j++) {
      const a = seed * 1.1 + k * 0.9 + (j / 2) * Math.PI * 2;
      b.sphere('paint', col, rr * 0.32, { at: [Math.cos(a) * rr * 0.7, y - 0.42, Math.sin(a) * rr * 0.7], scale: [1.2, 0.42, 1.0], rot: [0, a, 0] }, 5);
    }
  }
}

/** The second row of cedars (instanced) round the precinct beyond the first: x, z, scale, yaw. Deterministic. */
export function cedarRow(): Array<{ x: number; z: number; s: number; yaw: number }> {
  const out: Array<{ x: number; z: number; s: number; yaw: number }> = [];
  let i = 0;
  // South hill (z -2.5 to -7), north hill (z 12 to 16), east grove (x 32 to 36).
  for (let x = 4.0; x < 31; x += 2.3) out.push({ x: x + (h01(i, 1) - 0.5) * 1.2, z: -3.2 - h01(i, 2) * 3.5, s: 0.85 + h01(i, 3) * 0.45, yaw: h01(i++, 4) * 6.28 });
  for (let x = 3.0; x < 31; x += 2.6) out.push({ x: x + (h01(i, 1) - 0.5) * 1.2, z: 13.0 + h01(i, 2) * 3.0, s: 0.85 + h01(i, 3) * 0.45, yaw: h01(i++, 4) * 6.28 });
  for (let z = -2.0; z < 13; z += 2.4) out.push({ x: 33.0 + h01(i, 2) * 2.8, z: z + (h01(i, 1) - 0.5) * 1.2, s: 0.85 + h01(i, 3) * 0.45, yaw: h01(i++, 4) * 6.28 });
  return out;
}

/**
 * The forest on the sky line: a ring of cedar silhouettes (stacked cones) 16 to 34 m out round the precinct (not over the
 * side street and the city to the west), one geometry with its colour graded by distance (near dark, far toward the haze),
 * drawn unlit and without the fog so the crowns stand dark against the lit haze of the horizon.
 */
export function forestRing(haze: THREE.Color, dark: THREE.Color): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const centre = { x: 15, z: 5 };
  const c = new THREE.Color();
  const seg = 7;
  const cone = (x: number, y0: number, z: number, r: number, h: number, k: number): void => {
    // A drooping skirt cone: apex at y0 + h, rim at y0 (slightly drooped), `seg` sides, open underneath.
    for (let s = 0; s < seg; s++) {
      const a0 = (s / seg) * Math.PI * 2;
      const a1 = ((s + 1) / seg) * Math.PI * 2;
      const r0 = r * (0.85 + 0.3 * h01(s, k));
      const r1 = r * (0.85 + 0.3 * h01((s + 1) % seg, k));
      pos.push(x, y0 + h, z, x + Math.cos(a1) * r1, y0, z + Math.sin(a1) * r1, x + Math.cos(a0) * r0, y0, z + Math.sin(a0) * r0);
    }
  };
  let k = 0;
  for (let ring = 0; ring < 3; ring++) {
    const rad = 17 + ring * 7;
    const n = 26 + ring * 10;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + h01(i, ring + 20) * 0.15;
      const x = centre.x + Math.cos(a) * (rad + (h01(i, ring) - 0.5) * 5) * 1.25;
      const z = centre.z + Math.sin(a) * (rad + (h01(i, ring + 5) - 0.5) * 5);
      if (x < -1) continue;
      const hgt = 12 + h01(i, ring + 9) * 9 + ring * 2;
      const r = 1.6 + h01(i, ring + 11) * 0.9;
      const y0 = -2 - ring * 1.5;
      const d = Math.hypot(x - centre.x, (z - centre.z) * 1.25);
      // The fog's veil, faked per tree: the further ring nearer the haze (never as light: they stay silhouettes).
      const f = Math.min(0.72, Math.max(0.12, (d - 14) / 34));
      c.copy(dark).lerp(haze, f);
      const before = pos.length;
      const tiers = 6;
      for (let t = 0; t < tiers; t++) {
        const u = t / (tiers - 1);
        cone(x, y0 + hgt * (0.35 + 0.6 * u) - 1.2, z, r * (1.15 - 0.75 * u), 2.6 - u * 0.6, k++);
      }
      // A thin trunk under the lowest tier.
      for (let v = before; v < pos.length; v += 3) col.push(c.r, c.g, c.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

// ---- Fixed spots for the flat things --------------------------------------------------------------------------------------

/** Moss in the stone joints: the steps' treads against the next riser, the bank kerbs, the plinths', lanterns' and the podium's feet. */
export function mossLines(): Array<{ a: V3; c: V3; w: number }> {
  const out: Array<{ a: V3; c: V3; w: number }> = [];
  for (let k = 0; k < STEPS.n; k++) {
    const x = stepX(k + 1) - 0.025;
    out.push({ a: [x, stepTop(k) + 0.001, STEPS.z0 + 0.04], c: [x, stepTop(k) + 0.001, STEPS.z1 - 0.04], w: 0.035 });
  }
  // The precinct's edge at the top of the steps and the bank's top beside them.
  out.push({ a: [STEPS_TOP_X + 0.03, 0.002, STEPS.z0 + 0.05], c: [STEPS_TOP_X + 0.03, 0.002, STEPS.z1 - 0.05], w: 0.04 });
  // The south fence's kerb foot (the precinct side) and the north fence's foot.
  out.push({ a: [STEPS_TOP_X + 0.2, 0.002, FENCE.zS + 0.15], c: [FENCE.xE - 0.3, 0.002, FENCE.zS + 0.15], w: 0.05 });
  out.push({ a: [STEPS_TOP_X + 0.2, 0.002, FENCE.zN - 0.08], c: [16.1, 0.002, FENCE.zN - 0.08], w: 0.05 });
  // The fox plinths' and the stone lanterns' feet.
  for (const z of [FOX.zLeft, FOX.zRight]) {
    const P = FOX.plinth / 2 + 0.06;
    for (const [a, c] of [[[FOX.x - P, z - P], [FOX.x + P, z - P]], [[FOX.x - P, z + P], [FOX.x + P, z + P]], [[FOX.x - P, z - P], [FOX.x - P, z + P]], [[FOX.x + P, z - P], [FOX.x + P, z + P]]] as const) out.push({ a: [a[0], 0.002, a[1]], c: [c[0], 0.002, c[1]], w: 0.05 });
  }
  for (const l of STONE_LANTERNS) {
    const P = STONE_LANTERN.base / 2 + 0.02;
    out.push({ a: [l.x - P, 0.002, l.z - P], c: [l.x + P, 0.002, l.z - P], w: 0.05 });
    out.push({ a: [l.x - P, 0.002, l.z + P], c: [l.x + P, 0.002, l.z + P], w: 0.05 });
  }
  // The podium's foot, either side of the hall's steps.
  out.push({ a: [KIDAN.x0 - 0.02, 0.002, KIDAN.z0 + 0.05], c: [KIDAN.x0 - 0.02, 0.002, HALL_STEPS.z0 - 0.05], w: 0.05 });
  out.push({ a: [KIDAN.x0 - 0.02, 0.002, HALL_STEPS.z1 + 0.05], c: [KIDAN.x0 - 0.02, 0.002, KIDAN.z1 - 0.05], w: 0.05 });
  return out;
}

/** Drifts of needles and leaves in the corners: x, y, z, rx, rz. */
export const NEEDLE_DRIFTS: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [4.1, 0, 0.55, 0.22, 0.14],
  [7.3, 0, 0.5, 0.3, 0.12],
  [11.0, 0, 0.5, 0.35, 0.12],
  [16.4, 0, 0.52, 0.3, 0.13],
  [21.2, 0, 0.55, 0.28, 0.14],
  [4.15, 0, 9.55, 0.24, 0.14],
  [10.6, 0, 9.6, 0.32, 0.12],
  [15.8, 0, 9.55, 0.24, 0.14],
  [7.35, 0, 4.2, 0.16, 0.08],
  [7.35, 0, 5.85, 0.16, 0.08],
  [15.8, 0, 4.2, 0.16, 0.08],
  [21.3, 0, 1.4, 0.16, 0.12],
  [21.3, 0, 8.55, 0.16, 0.12],
  [STEPS_TOP_X + 0.15, 0, 3.75, 0.12, 0.1],
  [STEPS_TOP_X + 0.15, 0, 6.25, 0.12, 0.1],
  [1.95, STREET_Y, 3.65, 0.3, 0.14],
  [2.0, STREET_Y, 6.4, 0.3, 0.14],
];

/** Grass and fern tufts by the kerbs and the podium's corners (x, y, z, kind 0 grass 1 fern). */
export function tuftSpots(): Array<[number, number, number, 0 | 1]> {
  const out: Array<[number, number, number, 0 | 1]> = [];
  let i = 0;
  for (let x = STEPS_TOP_X + 0.4; x < FENCE.xE - 0.4; x += 0.55 + h01(i, 71) * 0.9) out.push([x, 0, FENCE.zS + 0.17 + h01(i, 73) * 0.05, h01(i++, 75) > 0.8 ? 1 : 0]);
  for (let x = STEPS_TOP_X + 0.4; x < 16.0; x += 0.6 + h01(i, 71) * 0.9) out.push([x, 0, FENCE.zN - 0.1 - h01(i, 73) * 0.04, h01(i++, 75) > 0.75 ? 1 : 0]);
  for (const [x, z] of [[KIDAN.x0 - 0.06, KIDAN.z0 + 0.1], [KIDAN.x0 - 0.06, KIDAN.z1 - 0.1], [KIDAN.x0 - 0.05, HALL_STEPS.z0 - 0.12], [KIDAN.x0 - 0.05, HALL_STEPS.z1 + 0.12]] as const) out.push([x, 0, z, 1]);
  // The street's foot of the bank either side of the steps.
  for (const z of [0.6, 1.5, 2.6, 3.5, 6.5, 7.4, 8.6, 9.5]) out.push([STEPS.x0 - 0.06, STREET_Y, z, h01(i++, 77) > 0.5 ? 1 : 0]);
  return out;
}

/** Bushes beyond the fences (x, z, r, tall): south through the bamboo grid, north over the board fence, east behind the hall. */
export const BUSHES: ReadonlyArray<readonly [number, number, number, number]> = [
  [5.2, -0.55, 0.42, 1], [6.6, -0.75, 0.55, 1], [7.9, -0.6, 0.36, 1], [11.6, -0.65, 0.5, 1], [12.6, -0.9, 0.42, 1.2], [16.1, -0.6, 0.48, 1],
  [17.2, -0.95, 0.38, 1], [20.4, -0.62, 0.52, 1], [21.9, -0.7, 0.4, 1], [23.3, -0.8, 0.5, 1.1], [27.3, -0.65, 0.48, 1], [28.8, -0.75, 0.4, 1],
  // North: camellias tall enough to show over the 1.25 m board fence.
  [4.6, 11.0, 0.7, 2.0], [6.4, 11.3, 0.8, 2.2], [10.4, 11.2, 0.75, 2.0], [12.3, 11.4, 0.85, 2.3], [14.8, 11.0, 0.7, 2.0], [21.5, 11.1, 0.8, 2.1], [24.6, 11.0, 0.75, 2.0], [27.8, 11.2, 0.8, 2.2],
  // East, behind the hall.
  [30.5, 1.4, 0.7, 2.5], [30.6, 4.2, 0.8, 2.8], [30.4, 7.6, 0.7, 2.6],
];

/** A bamboo clump beyond the north fence (x, z) and its culms' count. */
export const BAMBOO = { x: 8.2, z: 11.0, n: 9 } as const;

/** Ferns on the hill beyond the south fence (x, z, len). */
export function hillFerns(): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  let i = 0;
  for (let x = STEPS_TOP_X + 0.5; x < FENCE.xE - 0.3; x += 0.7 + h01(i, 81) * 0.8) out.push([x, -0.12 - h01(i, 83) * 0.25, 0.16 + h01(i++, 85) * 0.12]);
  return out;
}

/** The roots of the two sacred cedars spilling over the bank's edges by the steps (half buried, then down the bank face). */
export function rootPaths(): Array<{ pts: V3[]; r: number }> {
  const out: Array<{ pts: V3[]; r: number }> = [];
  const [s, n] = SHINBOKU;
  // Each cedar sends roots across the hill, over the bank's corner and down its street face. By the steps, roots come up
  // out of the bank's top behind each cheek wall, curl over its edge and grip the wall (half sunk into the joints, each point
  // over the tread below it), a rootlet or two off each.
  for (const [t, sz] of [[s, 1], [n, -1]] as const) {
    if (!t) continue;
    const zc = sz > 0 ? STEPS.z0 : STEPS.z1;
    const zEdge = sz > 0 ? 0.0 : 10.0;
    const zw = zc + sz * 0.012;
    out.push({ pts: [[t.x - 0.25, HILL_Y + 0.05, t.z + sz * 0.1], [2.95, HILL_Y + 0.01, zEdge - sz * 0.15], [2.55, -0.005, zEdge + sz * 0.1], [2.41, -0.08, zEdge + sz * 0.35], [2.39, -0.5, zEdge + sz * 0.55], [2.395, -0.95, zEdge + sz * 0.7]], r: 0.042 });
    out.push({ pts: [[t.x - 0.3, HILL_Y + 0.04, t.z - sz * 0.2], [2.7, HILL_Y + 0.01, zEdge - sz * 0.55], [2.42, -0.06, zEdge - sz * 0.4], [2.39, -0.6, zEdge - sz * 0.3], [2.395, -1.15, zEdge - sz * 0.15]], r: 0.034 });
    // [x at the edge, drop below the precinct, thickness]: each drop stays over its tread (stepTop(k) at x).
    for (const [x, drop, r] of [[2.78, 0.5, 0.05], [3.18, 0.4, 0.042], [3.6, 0.22, 0.034]] as const) {
      const floor = stepTop(Math.max(0, Math.min(STEPS.n - 1, Math.floor((x - 0.12 - STEPS.x0) / STEPS.tread)))) + r + 0.03;
      const yEnd = Math.max(floor, -drop);
      out.push({ pts: [[x + 0.12, -0.012, zc - sz * 0.55], [x + 0.05, 0.0, zc - sz * 0.22], [x, -0.012, zw], [x - 0.04, (yEnd - 0.0) * 0.45, zw], [x + 0.03, (yEnd - 0.0) * 0.75, zw], [x - 0.05, yEnd, zw]], r });
      out.push({ pts: [[x - 0.01, -0.06, zw], [x - 0.12, -0.14, zw], [x - 0.2, Math.max(floor, -0.26), zw]], r: r * 0.45 });
    }
  }
  return out;
}
