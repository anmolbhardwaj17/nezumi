/**
 * P7-252, P7-261: Kurohama round the rooftops as real low poly geometry in depth layers (it replaced the painted skyline
 * ring `backdrop_city_*`). Around the old ring's centre `SKY.c`, in polar terms (`a` the bearing from north, -z, toward
 * east, +x; `r` the distance from the centre):
 * - north, over the water (the opening shot's view): the bay with an anchored freighter and small boats, a near shore
 *   with quay lamps, the Kurosawa tower on its waterfront block, a container terminal to the north east (lit gantry
 *   cranes with booms out over the water, container stacks under flood masts, two moored ships with deck lights), a far
 *   shore with a dense city three rows deep, a suspension bridge across the bay's west reach lit with a lamp string;
 * - every other bearing: city blocks in five rows facing the roofs at varied widths and heights, office towers among
 *   them, roof clutter (water tanks, stair huts, AC boxes, antennas with red lights, lit billboards), neon signs;
 * - a ring of hills on the sky line with clusters of lights and road strings; mist bands between the layers.
 * P7-261 (Anmol found the first pass sparse: dark boxes, few windows, an empty bay): every facade carries a dense
 * window grid from a shared window atlas (`skylineTextures.ts`: lit warm, lit cool, dim, dark glass; one texture
 * fetch in `skylineMaterial`), so windows cost no triangles. Neon, lamps, crane and ship lights are HDR vertex colours
 * (lit points); the bay carries their reflections as broken ripple streaks and the mist as haze bands (`Glows`, one
 * additive draw over the glow atlas). Everything is drawn unlit from vertex colours baked by `Painter`
 * (`src/world/prefabs/vertexPainter.ts`), veiled toward the sky line by distance; in fog it is not built. Everything
 * stays inside about 96 m of the centre (the camera's far plane is 120 m). Two draws (the city, the glows), two small
 * textures (the window atlas 1 MB, the glow atlas 64 KB).
 */
import * as THREE from 'three';
import { hashUnit } from '../../../render/flicker';
import { Glows, Painter, lin, scale, type FakeLight, type PaintEnv, type RGB, type V3 } from '../../prefabs/vertexPainter';
import { HQ } from './eastLayout';
import { STREET_Y } from './layout';
import { atlasUv, GLOW_UV, type WinStyle } from './skylineTextures';

export type SkyTime = 'night' | 'dusk' | 'day';

/** The ring's numbers. */
export const SKY = {
  /** The centre (the old skyline ring's), x and z. */
  c: [14, 7] as const,
  /** The street level of the city and the bay's water level. */
  ground: STREET_Y - 0.3,
  water: STREET_Y - 1.0,
  /** The bay: its bearings (degrees from north toward east) and the near and far shores. */
  bay: { a0: -64, a1: 82, near: 38, far: 84 },
  /** The island the bridge's east end stands on (bearings, distances). */
  island: { a0: -28, a1: -20, r0: 60, r1: 74 },
  /** The terminal's bearings and its quay line. */
  terminal: { a0: 52, a1: 82, quay: 58 },
  /** The tower's waterfront block (bearings, out to). */
  towerBlock: { a0: 27, a1: 47, out: 74 },
  hills: { r0: 92, r1: 96 },
} as const;

const DEG = Math.PI / 180;
/** World point at bearing a (degrees), distance r, height y. */
export function polar(a: number, r: number, y: number): V3 {
  return [SKY.c[0] + Math.sin(a * DEG) * r, y, SKY.c[1] - Math.cos(a * DEG) * r];
}
/** Bearing (degrees) and distance of a world x, z from the centre. */
export function bearingOf(x: number, z: number): { a: number; r: number } {
  const dx = x - SKY.c[0];
  const dz = z - SKY.c[1];
  return { a: Math.atan2(dx, -dz) / DEG, r: Math.hypot(dx, dz) };
}
const inBay = (a: number): boolean => a > SKY.bay.a0 && a < SKY.bay.a1;

interface Palette {
  far: RGB[];
  /** The colours of lit windows (reflections take their mean). */
  windowLit: RGB[];
  litShare: number;
  ground: RGB;
  water: RGB;
  hill: RGB;
  crane: RGB;
  craneDark: RGB;
  containers: RGB[];
  hull: RGB;
  deckhouse: RGB;
  lamp: RGB | null;
  red: RGB | null;
  crown: RGB;
  bridge: RGB;
  /** Neon sign tubes (lit at night and dusk; by day the painted sign colours). */
  neon: RGB[];
  /** Billboard faces: lit panels at night, printed by day. */
  board: RGB[];
  /** Mist bands: distance, height, colour (additive). */
  haze: Array<{ r: number; h: number; c: RGB }>;
  /** The window gain on facades (0 by day keeps the glass, see the atlas). */
  win: number;
  veil: number;
}

function palette(time: SkyTime): Palette {
  if (time === 'day') {
    return {
      far: [lin(0xb4b0a6), lin(0x9aa0a6), lin(0xc4beb2), lin(0x8a9096), lin(0xa89c8e), lin(0xc8c8c0), lin(0x7a868e)],
      windowLit: [lin(0x8aa2b6)],
      litShare: 0,
      ground: lin(0x6a6c6e),
      water: lin(0x6a7e8e),
      hill: lin(0x5a6a5a),
      crane: lin(0xb8402e),
      craneDark: lin(0x7a2a20),
      containers: [lin(0xa8442e), lin(0x2e5a8a), lin(0x3a7a4a), lin(0xc88a2a), lin(0x8a8a86), lin(0x6a3a6a)],
      hull: lin(0x2a2e34),
      deckhouse: lin(0xd8d8d2),
      lamp: null,
      red: null,
      crown: lin(0x7a2a24),
      bridge: lin(0x8a9098),
      neon: [lin(0x8a3a5a), lin(0x3a6a8a), lin(0x9a3a32), lin(0xa8803a), lin(0x6a4a8a)],
      board: [lin(0xd8d0c0), lin(0xb84a3a), lin(0x3a6a9a), lin(0xd8a83a), lin(0x4a8a6a)],
      haze: [{ r: 72, h: 14, c: lin(0xc8d4e0, 0.05) }, { r: 89, h: 26, c: lin(0xd0dae4, 0.08) }],
      win: 0.95,
      veil: 0xbccad6,
    };
  }
  const dusk = time === 'dusk';
  return {
    far: dusk
      ? [lin(0x4a4a5e), lin(0x3e4054), lin(0x545468), lin(0x38384a), lin(0x4a4658), lin(0x5a5468)]
      : [lin(0x3e4658), lin(0x343c4e), lin(0x485064), lin(0x2e3442), lin(0x3c4252), lin(0x4a4a5a), lin(0x30384a)],
    windowLit: dusk ? [lin(0xffc078, 0.8), lin(0xffd8a8, 0.7), lin(0xa8c8ff, 0.55)] : [lin(0xffb060, 0.9), lin(0xffd09a, 0.85), lin(0xe8f0ff, 0.85), lin(0x9cc0ff, 0.7)],
    litShare: dusk ? 0.24 : 0.42,
    ground: lin(0x1a1e26),
    water: lin(dusk ? 0x5a5070 : 0x1e2a40),
    hill: lin(dusk ? 0x2a2838 : 0x141822),
    crane: lin(dusk ? 0x5a2c30 : 0x4a2624),
    craneDark: lin(0x24262c),
    // Containers at night: dull, dark and grimy (bright candy colours under the floods read as toy blocks).
    containers: [lin(0x5a2a22), lin(0x1e2e48), lin(0x2a4232), lin(0x6a4a22), lin(0x3a3c40), lin(0x3e2430), lin(0x24384a)],
    hull: lin(0x14161a),
    deckhouse: lin(dusk ? 0x8a8a90 : 0x5a5e66),
    lamp: lin(0xfff0d8, dusk ? 2.0 : 3.2),
    red: lin(0xff2a1a, dusk ? 2.4 : 3.4),
    crown: lin(0xff3a24, dusk ? 1.4 : 2.2),
    bridge: lin(dusk ? 0x3a3a4a : 0x262a34),
    neon: [lin(0xff2a8a, dusk ? 1.3 : 1.8), lin(0x2ad0ff, dusk ? 1.2 : 1.7), lin(0xff3030, dusk ? 1.3 : 1.8), lin(0xffa830, dusk ? 1.2 : 1.6), lin(0xa060ff, dusk ? 1.2 : 1.7), lin(0x40ff90, dusk ? 1.0 : 1.3)],
    board: dusk ? [lin(0xf0e8dc, 0.9), lin(0xff5a4a, 0.9), lin(0x4a9aff, 0.9), lin(0xffc24a, 0.9)] : [lin(0xf0e8dc, 1.1), lin(0xff4a3a, 1.2), lin(0x3a8aff, 1.2), lin(0xffb83a, 1.1), lin(0xff4aa0, 1.1)],
    haze: dusk
      ? [{ r: 56, h: 12, c: lin(0xa08aa8, 0.08) }, { r: 74, h: 20, c: lin(0xb08aa0, 0.1) }, { r: 89, h: 30, c: lin(0xc89aa0, 0.14) }]
      : [{ r: 56, h: 12, c: lin(0x4a5a7a, 0.12) }, { r: 74, h: 20, c: lin(0x4a5a80, 0.16) }, { r: 89, h: 34, c: lin(0x5a6088, 0.22) }],
    win: dusk ? 0.85 : 1,
    veil: dusk ? 0x5a5070 : 0x26324a,
  };
}

function envFor(time: SkyTime, veil: number, lights: FakeLight[]): PaintEnv {
  const depth = (p: V3): number => Math.hypot(p[0] - SKY.c[0], p[2] - SKY.c[1]);
  if (time === 'day') return { amb: lin(0x8a96a4, 0.5), sky: lin(0xb8d0e8, 0.38), sun: { dir: [-0.5, 0.75, 0.43], c: lin(0xfff4e4, 0.42) }, lights, veil: { color: lin(veil), near: 40, far: 110, max: 0.5 }, depth };
  if (time === 'dusk') return { amb: lin(0x9a90b0, 0.5), sky: lin(0xc0a0b0, 0.3), sun: null, lights, veil: { color: lin(veil), near: 30, far: 100, max: 0.75 }, depth, ground: { y: SKY.ground, c: lin(0xffb070, 0.3), h: 6 } };
  // Night: the veil is lighter than before (P7-261) so the far city keeps its windows through it.
  return { amb: lin(0x8a9ab8, 0.42), sky: lin(0x8a9ac0, 0.2), sun: null, lights, veil: { color: lin(veil), near: 34, far: 104, max: 0.6 }, depth, ground: { y: SKY.ground, c: lin(0xffc090, 0.55), h: 9 } };
}

/** The faces of a block standing at bearing a, front face at distance r toward the centre (width w, depth d). */
interface Frame {
  /** Front centre at the ground. */
  p: V3;
  /** Outward front normal (toward the centre) and the across axis. */
  n: V3;
  t: V3;
}
function frameAt(a: number, r: number): Frame {
  const p = polar(a, r, 0);
  const n: V3 = [-Math.sin(a * DEG), 0, Math.cos(a * DEG)];
  const t: V3 = [Math.cos(a * DEG), 0, Math.sin(a * DEG)];
  return { p, n, t };
}
/** The world point at (u across, y up, v back from the front; negative v stands out toward the centre) in a frame. */
const at = (f: Frame, u: number, y: number, v: number): V3 => [f.p[0] + f.t[0] * u - f.n[0] * v, y, f.p[2] + f.t[2] * u - f.n[2] * v];

/** A light's reflection in the bay: its foot on the water, colour, width, and length (default from its distance). */
interface Refl {
  p: V3;
  c: RGB;
  w: number;
  len?: number;
}

/** What every builder below shares. */
interface Ctx {
  P: Painter;
  G: Glows;
  pal: Palette;
  time: SkyTime;
  night: boolean;
  lights: FakeLight[];
  reflect: Refl[];
  halo(p: V3, r: number, c: RGB): void;
}

interface BuildingOpts {
  base: RGB;
  seed: number;
  /** Window style of the facades (null: plain walls, a container or a hull). */
  style?: WinStyle | null;
  /** Window pitch across and up (m per atlas cell). */
  pitch?: [number, number];
  /** Windows on the two sides too (default yes). */
  sideWin?: boolean;
  /** Window gain (a far building's light) times the time's. */
  win?: number;
  plinth?: number;
}

/**
 * A block in a frame: front, sides and top (shaded), window grids from the atlas on the front and both sides (a plain
 * plinth under them and a band over them), a parapet lip.
 */
function building(X: Ctx, f: Frame, w: number, d: number, y0: number, h: number, o: BuildingOpts): void {
  const { P } = X;
  const y1 = y0 + h;
  const style = o.style === undefined ? 'flats' : o.style;
  const [pu, pv] = o.pitch ?? (style === 'office' ? [1.6, 3.4] : [1.9, 2.9]);
  const plinth = Math.min(o.plinth ?? 2.6, h * 0.3);
  const cap = Math.min(0.9, h * 0.08);
  const floors = style ? Math.floor((h - plinth - cap) / pv) : 0;
  const yw1 = y0 + plinth + floors * pv;
  const gain = (o.win ?? 1) * X.pal.win;
  const r0 = Math.floor(hashUnit(o.seed * 7 + 1, 401) * 16);
  const face = (a: (y: number) => V3, b: (y: number) => V3, len: number, base: RGB, n: V3, salt: number, st: WinStyle | null): void => {
    if (!st || floors < 1 || len < pu * 0.8) {
      P.quad(a(y0), b(y0), b(y1), a(y1), base, n, { cell: 4 });
      return;
    }
    P.quad(a(y0), b(y0), b(y0 + plinth), a(y0 + plinth), base, n, { cell: 4 });
    const cols = Math.max(1, Math.min(32, Math.round(len / pu)));
    const uv = atlasUv(st, hashUnit(o.seed * 13 + salt, 402) * 64, r0, cols, floors);
    P.quad(a(y0 + plinth), b(y0 + plinth), b(yw1), a(yw1), base, n, { cell: 4, uv, win: gain });
    if (y1 - yw1 > 0.01) P.quad(a(yw1), b(yw1), b(y1), a(y1), base, n, { cell: 4 });
  };
  const side = scale(o.base, 0.74);
  const top = scale(o.base, 0.55);
  const nt: V3 = [f.t[0], 0, f.t[2]];
  const nmt: V3 = [-f.t[0], 0, -f.t[2]];
  const sideStyle = o.sideWin === false ? null : style;
  face((y) => at(f, -w / 2, y, 0), (y) => at(f, w / 2, y, 0), w, o.base, f.n, 1, style);
  face((y) => at(f, w / 2, y, 0), (y) => at(f, w / 2, y, d), d, side, nt, 2, sideStyle);
  face((y) => at(f, -w / 2, y, d), (y) => at(f, -w / 2, y, 0), d, side, nmt, 3, sideStyle);
  P.quad(at(f, -w / 2, y1, 0), at(f, w / 2, y1, 0), at(f, w / 2, y1, d), at(f, -w / 2, y1, d), top, [0, 1, 0], { cell: 0 });
  // The parapet's lip (a thin lighter band at the top edge).
  P.quad(at(f, -w / 2, y1 - 0.35, -0.04), at(f, w / 2, y1 - 0.35, -0.04), at(f, w / 2, y1, -0.04), at(f, -w / 2, y1, -0.04), scale(o.base, 1.15), f.n, { cell: 0 });
}

/** A world aligned box of colour `c` (all faces but the underside), optionally a lit point. */
function boxAt(X: Ctx, p: V3, hx: number, y0: number, y1: number, c: RGB, emit = false): void {
  X.P.box([p[0] - hx, y0, p[2] - hx], [p[0] + hx, y1, p[2] + hx], c, 'ftlrb', emit ? { cell: 0, emit: c } : { cell: 0 });
}

/** A quad facing the frame's front at v (u0..u1 across, y0..y1 up). */
function panel(X: Ctx, f: Frame, u0: number, u1: number, y0: number, y1: number, v: number, c: RGB, emit: boolean): void {
  X.P.quad(at(f, u0, y0, v), at(f, u1, y0, v), at(f, u1, y1, v), at(f, u0, y1, v), c, f.n, emit ? { cell: 0, emit: c } : { cell: 0 });
}

/**
 * A neon sign on a facade (flat, standing out from it, facing the centre): a dark backing in a neon tube outline and a
 * column (or row) of lit lightbox tiles, and its glow. Plain tiles, never letter shapes: real Japanese only comes from the
 * signage system. By day the tiles are their painted colour on a pale backing.
 */
function neonSign(X: Ctx, f: Frame, u: number, y0: number, len: number, wid: number, col: RGB, vertical: boolean, seed: number): void {
  const lit = X.time !== 'day';
  const back = lit ? scale(col, 0.05) : lin(0xd8d4cc);
  const v = -0.35;
  const [bu0, bu1, by0, by1] = vertical ? [u - wid / 2, u + wid / 2, y0, y0 + len] : [u - len / 2, u + len / 2, y0, y0 + wid];
  panel(X, f, bu0, bu1, by0, by1, v, back, lit);
  // The tube round the edge.
  const tw = 0.07;
  if (lit) {
    panel(X, f, bu0, bu1, by0, by0 + tw, v - 0.02, col, true);
    panel(X, f, bu0, bu1, by1 - tw, by1, v - 0.02, col, true);
    panel(X, f, bu0, bu0 + tw, by0, by1, v - 0.02, col, true);
    panel(X, f, bu1 - tw, bu1, by0, by1, v - 0.02, col, true);
  }
  // Lightbox tiles, a few dimmer or a second colour.
  const pitch = wid * 1.0;
  const n = Math.max(1, Math.floor((len - wid * 0.2) / pitch));
  const m = wid * 0.12;
  const alt = X.pal.neon[(seed + 2) % X.pal.neon.length] as RGB;
  for (let i = 0; i < n; i++) {
    const k = hashUnit(seed * 31 + i * 7, 411);
    const tile = k < 0.2 ? scale(alt, 0.5) : scale(col, k < 0.4 ? 0.3 : 0.55);
    const a0 = (vertical ? by1 : bu0) + (vertical ? -1 : 1) * (wid * 0.1 + i * pitch);
    const a1 = a0 + (vertical ? -1 : 1) * (pitch - m);
    const [lo, hi] = a0 < a1 ? [a0, a1] : [a1, a0];
    if (vertical) panel(X, f, bu0 + m, bu1 - m, lo, hi, v - 0.03, lit ? tile : scale(col, 1.3), lit);
    else panel(X, f, lo, hi, by0 + m, by1 - m, v - 0.03, lit ? tile : scale(col, 1.3), lit);
  }
  if (lit) {
    const k = X.time === 'dusk' ? 0.08 : 0.13;
    const steps = Math.max(1, Math.round(len / (wid * 2.2)));
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const p = vertical ? at(f, u, by0 + len * t, v - 0.2) : at(f, bu0 + len * t, by0 + wid / 2, v - 0.2);
      X.halo(p, wid * 2.0, scale(col, k));
    }
  }
}

/**
 * The roof of a block: a stair hut, AC boxes, sometimes a water tank on legs, an antenna with a red light, or a lit
 * billboard on a frame facing the centre.
 */
function roofClutter(X: Ctx, f: Frame, w: number, d: number, top: number, seed: number, base: RGB, o: { antenna: boolean; board: boolean }): void {
  const { P, pal } = X;
  const k = (s: number): number => hashUnit(seed * 17 + s, 421);
  // Stair hut (plain).
  if (k(1) < 0.7 && w > 5) building(X, { ...f, p: at(f, (k(2) - 0.5) * (w - 3), 0, d * 0.55) }, 2.6, 2.6, top, 2.5, { base: scale(base, 0.85), seed: seed + 900, style: null });
  // AC boxes and vents.
  const nAc = Math.floor(k(3) * 3);
  for (let i = 0; i < nAc; i++) {
    const p = at(f, (k(10 + i) - 0.5) * (w - 1.5), 0, 1.2 + k(20 + i) * (d - 2.4));
    boxAt(X, p, 0.45, top, top + 0.7, scale(base, 1.1));
  }
  // A water tank on four legs.
  if (k(4) < 0.4 && w > 6) {
    const c = at(f, (k(5) - 0.5) * (w - 3), 0, d * 0.4);
    for (const [dx, dz] of [[-0.8, -0.8], [0.8, -0.8], [0.8, 0.8], [-0.8, 0.8]] as const) boxAt(X, [c[0] + dx, 0, c[2] + dz], 0.08, top, top + 1.4, pal.craneDark);
    P.lathe(c[0], c[2], [[top + 1.4, 1.15], [top + 3.4, 1.15], [top + 4.0, 0.5]], scale(base, 0.7), 8, { cap: true });
  }
  // An antenna with a red light.
  if (o.antenna) {
    const m = at(f, (k(6) - 0.5) * w * 0.6, 0, d * 0.5);
    const hgt = 4 + k(7) * 6;
    boxAt(X, m, 0.07, top, top + hgt, scale(base, 0.6));
    boxAt(X, m, 0.18, top + hgt * 0.55, top + hgt * 0.55 + 0.12, scale(base, 0.6));
    if (pal.red) {
      boxAt(X, m, 0.22, top + hgt, top + hgt + 0.4, pal.red, true);
      X.halo([m[0], top + hgt + 0.2, m[2]], 1.5, scale(lin(0xff3020), 0.3));
    }
  }
  // A billboard on a frame at the roof's front edge.
  if (o.board && w > 7) {
    const bw = Math.min(w * 0.8, 10);
    const bh = bw * (0.38 + 0.12 * k(8));
    const u = (k(9) - 0.5) * (w - bw);
    const y0 = top + 1.4;
    for (const s of [-0.35, 0.35]) {
      const lp = at(f, u + s * bw, 0, 0.8);
      boxAt(X, lp, 0.1, top, y0 + bh * 0.5, pal.craneDark);
    }
    const lit = X.time !== 'day';
    const cA = pal.board[Math.floor(k(11) * pal.board.length)] as RGB;
    const cB = pal.board[Math.floor(k(12) * pal.board.length)] as RGB;
    const cW = pal.board[0] as RGB;
    // An advert this far away reads as blocks: a colour field, a pale picture block to one side, two bars of type.
    const v = 0.6;
    const L = u - bw / 2;
    const R = u + bw / 2;
    const left = k(13) < 0.5;
    const [p0, p1] = left ? [L + bw * 0.06, L + bw * 0.4] : [R - bw * 0.4, R - bw * 0.06];
    const [t0, t1] = left ? [L + bw * 0.46, R - bw * 0.06] : [L + bw * 0.06, R - bw * 0.46];
    const pic: RGB = [cB[0] * 0.55 + cW[0] * 0.2, cB[1] * 0.55 + cW[1] * 0.2, cB[2] * 0.55 + cW[2] * 0.2];
    panel(X, f, L, R, y0, y0 + bh, v, scale(cA, 0.6), lit);
    panel(X, f, p0, p1, y0 + bh * 0.12, y0 + bh * 0.88, v - 0.02, pic, lit);
    panel(X, f, t0, t1, y0 + bh * 0.58, y0 + bh * 0.76, v - 0.02, scale(cW, 0.85), lit);
    panel(X, f, t0, t0 + (t1 - t0) * (0.5 + 0.4 * k(14)), y0 + bh * 0.28, y0 + bh * 0.4, v - 0.02, scale(cB, 0.8), lit);
    // The frame round it, the lamps on arms over it.
    panel(X, f, u - bw / 2 - 0.15, u + bw / 2 + 0.15, y0 - 0.2, y0, v + 0.01, pal.craneDark, false);
    if (lit && pal.lamp) {
      for (let i = 0; i < 3; i++) {
        const lp = at(f, u - bw / 2 + bw * (i + 0.5) / 3, y0 + bh + 0.4, v - 0.6);
        boxAt(X, lp, 0.18, lp[1], lp[1] + 0.12, scale(pal.lamp, 0.6), true);
      }
      X.halo(at(f, u, y0 + bh / 2, v - 0.4), bw * 0.7, scale(cA, X.time === 'dusk' ? 0.05 : 0.07));
    }
  }
}

/** A haze band: a ring of glow quads at r, from y up h, over bearings a0..a1 (bright at its foot, gone at its top). */
function hazeBand(X: Ctx, r: number, a0: number, a1: number, y: number, h: number, c: RGB): void {
  for (let a = a0; a < a1; a += 5) {
    const b = Math.min(a1, a + 5);
    X.G.quad(polar(a, r, y), polar(b, r, y), polar(b, r, y + h), polar(a, r, y + h), c, GLOW_UV.haze);
  }
}

/** A ship side on to the centre at bearing a, distance r: a hull, a white deckhouse with windows, containers, lights. */
function ship(X: Ctx, a: number, r: number, len: number, seed: number): void {
  const { pal } = X;
  const W0 = SKY.water;
  const mid = frameAt(a, r);
  building(X, mid, len, 8, W0 - 0.5, 5, { base: pal.hull, seed, style: null });
  // The deckhouse at the stern: five floors of small windows.
  const dh: Frame = { ...mid, p: at(mid, len * 0.36, 0, 1) };
  building(X, dh, 6, 6, W0 + 4.5, 8, { base: pal.deckhouse, seed: seed + 1, style: 'flats', pitch: [1.4, 1.7], plinth: 0.6, win: 1.1 });
  // Containers on deck, in bays of two tiers.
  for (let i = 0; i < Math.floor(len * 0.7 / 3.2); i++) {
    const c = pal.containers[(i * 5 + seed) % pal.containers.length] as RGB;
    const tiers = 1 + ((i + seed) % 3);
    for (let t = 0; t < tiers; t++) building(X, { ...mid, p: at(mid, -len * 0.45 + 1.6 + i * 3.2, 0, 1) }, 3.0, 6, W0 + 4.5 + t * 2.5, 2.45, { base: c, seed: i, style: null });
  }
  if (!pal.lamp || !pal.red) return;
  // Deck lights along the rail, a mast light, red and green at the bow and stern, their reflections.
  for (let u = -len * 0.47; u <= len * 0.47; u += 3) {
    const p = at(mid, u, W0 + 4.6, -0.2);
    boxAt(X, p, 0.14, p[1], p[1] + 0.2, scale(pal.lamp, 0.55), true);
  }
  const m = at(dh, 0, 0, 3);
  boxAt(X, m, 0.1, W0 + 12.5, W0 + 17, pal.craneDark);
  boxAt(X, m, 0.25, W0 + 17, W0 + 17.5, pal.lamp, true);
  X.halo([m[0], W0 + 17.25, m[2]], 1.6, scale(lin(0xfff0d0), 0.22));
  const bow = at(mid, -len / 2 + 0.6, W0 + 5, -0.3);
  boxAt(X, bow, 0.2, bow[1], bow[1] + 0.35, pal.red, true);
  X.halo(bow, 1.2, scale(lin(0xff3020), 0.25));
  const stern = at(mid, len / 2 - 0.6, W0 + 5, -0.3);
  const green = lin(0x40ff70, 2.4);
  boxAt(X, stern, 0.2, stern[1], stern[1] + 0.35, green, true);
  X.halo(stern, 1.2, scale(lin(0x30ff60), 0.2));
  for (let u = -len * 0.4; u <= len * 0.4; u += len * 0.2) X.reflect.push({ p: at(mid, u, W0, -0.5), c: lin(0xffe0b8, 0.16), w: 1.4 });
  X.reflect.push({ p: at(mid, len * 0.36, W0, -0.5), c: lin(0xffd8a0, 0.3), w: 3.0 });
  X.reflect.push({ p: [bow[0], W0, bow[2]], c: lin(0xff4030, 0.3), w: 0.9 });
  X.reflect.push({ p: [stern[0], W0, stern[2]], c: lin(0x40ff70, 0.18), w: 0.9 });
}

/** The geometry of the city ring at a time (world space): the plain vertex coloured city and the additive glows. */
export interface SkylineBuild {
  plain: THREE.BufferGeometry;
  glows: THREE.BufferGeometry;
  triangles: number;
  /** The veil colour (linear) the windows fade toward with depth (the material's `uWinVeil`). */
  veil: RGB;
}

export function buildSkyline(time: SkyTime): SkylineBuild {
  const pal = palette(time);
  const night = time !== 'day';
  const lights: FakeLight[] = [];
  const P = new Painter(envFor(time, pal.veil, lights), null, 53);
  const G = new Glows();
  const reflect: Refl[] = [];
  /** A halo of radius r round a world point, turned toward the centre (the cameras stand near it). */
  const halo = (p: V3, r: number, c: RGB): void => {
    const dx = SKY.c[0] - p[0];
    const dz = SKY.c[1] - p[2];
    const l = Math.max(1e-3, Math.hypot(dx, dz));
    const t: V3 = [-dz / l, 0, dx / l];
    G.quad([p[0] - t[0] * r, p[1] - r, p[2] - t[2] * r], [p[0] + t[0] * r, p[1] - r, p[2] + t[2] * r], [p[0] + t[0] * r, p[1] + r, p[2] + t[2] * r], [p[0] - t[0] * r, p[1] + r, p[2] - t[2] * r], c, GLOW_UV.halo);
  };
  const X: Ctx = { P, G, pal, time, night, lights, reflect, halo };
  const G0 = SKY.ground;
  const W0 = SKY.water;
  const T = SKY.terminal;

  // The terminal's flood lights first: the painter shades every vertex under the fake lights in the list.
  const masts = [T.a0 + 3, T.a0 + 9.5, T.a0 + 16, T.a0 + 22.5, T.a0 + 28];
  if (pal.lamp) for (const a of masts) {
    const p = polar(a, T.quay - 18, G0);
    lights.push({ p: [p[0], G0 + 18, p[2]], c: lin(0xfff0d8, 0.75), r: 11 });
  }
  if (pal.lamp) {
    // Floods at the crane legs light the cranes from below.
    for (const a of [T.a0 + 4, T.a0 + 14.5, T.a0 + 24]) {
      const p = polar(a, T.quay - 3, G0);
      lights.push({ p: [p[0], G0 + 3, p[2]], c: lin(0xffd8a8, 0.6), r: 8 });
    }
  }

  // ---- The ground (streets between the blocks) and the bay, as rings of quads from 36 m out to the hills.
  const ring = [36, 46, 58, 72, 86, 97];
  for (let a = -180; a < 180; a += 4) {
    for (let i = 0; i + 1 < ring.length; i++) {
      const r0 = ring[i] as number;
      const r1 = ring[i + 1] as number;
      const am = a + 2;
      const towerBlock = am > SKY.towerBlock.a0 && am < SKY.towerBlock.a1 && r0 < SKY.towerBlock.out;
      const terminal = am > T.a0 && am < T.a1 && r1 <= T.quay + 0.1;
      const island = am > SKY.island.a0 && am < SKY.island.a1 && r0 >= 58 && r1 <= 72;
      const water = inBay(am) && r0 >= SKY.bay.near && r1 <= SKY.bay.far + 2 && !towerBlock && !terminal && !island;
      const y = water ? W0 : G0;
      const col = water ? pal.water : pal.ground;
      P.quad(polar(a, r0, y), polar(a + 4, r0, y), polar(a + 4, r1, y), polar(a, r1, y), col, [0, 1, 0], { cell: terminal ? 4 : 0 });
      // A quay wall where land meets the water.
      if (!water && inBay(am) && (r1 === SKY.bay.near || (r0 >= SKY.bay.near && r1 <= SKY.bay.far))) {
        P.quad(polar(a, r1, W0), polar(a + 4, r1, W0), polar(a + 4, r1, G0), polar(a, r1, G0), scale(pal.ground, 1.6), [-Math.sin(am * DEG), 0, Math.cos(am * DEG)], { cell: 0 });
      }
    }
  }
  // The terminal's quay wall.
  for (let a = T.a0; a < T.a1; a += 4) P.quad(polar(a, T.quay, W0), polar(a + 4, T.quay, W0), polar(a + 4, T.quay, G0), polar(a, T.quay, G0), scale(pal.ground, 1.8), [-Math.sin((a + 2) * DEG), 0, Math.cos((a + 2) * DEG)], { cell: 0 });

  // ---- City blocks on every bearing that is land: five rows, each block its own width and height, towers among them.
  let n = 0;
  const rows: Array<{ r: number; hMin: number; hMax: number; wMin: number; wMax: number; d: number }> = [
    { r: 43, hMin: 9, hMax: 20, wMin: 7, wMax: 13, d: 8 },
    { r: 52, hMin: 11, hMax: 26, wMin: 6, wMax: 14, d: 8 },
    { r: 61, hMin: 13, hMax: 32, wMin: 6, wMax: 13, d: 8 },
    { r: 71, hMin: 15, hMax: 38, wMin: 5, wMax: 12, d: 8 },
    { r: 81, hMin: 18, hMax: 46, wMin: 5, wMax: 11, d: 7 },
  ];
  rows.forEach((row, ri) => {
    let a = -180 + ri * 1.7;
    while (a < 180) {
      n++;
      const w = row.wMin + (row.wMax - row.wMin) * hashUnit(n * 5, 83);
      const gap = 0.8 + 2.2 * hashUnit(n * 9, 86);
      const da = (w / row.r) / DEG;
      const am = a + da / 2;
      a += ((w + gap) / row.r) / DEG;
      if (inBay(am - da / 2 - 0.5) || inBay(am + da / 2 + 0.5)) continue;
      const tower = hashUnit(n * 19, 87) < 0.14;
      const rr = row.r + 3 * hashUnit(n * 3, 82);
      const f = frameAt(am, rr);
      const h = Math.min(56, (row.hMin + (row.hMax - row.hMin) * Math.pow(hashUnit(n * 11, 84), 1.3)) * (tower ? 1.45 : 1));
      const base = pal.far[n % pal.far.length] as RGB;
      const style: WinStyle = tower || hashUnit(n * 23, 88) < 0.25 ? 'office' : 'flats';
      // A far row's windows a little brighter (the veil takes them toward the sky line; the near row is the darkest).
      building(X, f, w, row.d, G0, h, { base, seed: n, style, win: 0.85 + ri * 0.06, ...(ri >= 3 ? { pitch: style === 'office' ? [1.4, 3.0] as [number, number] : [1.6, 2.6] as [number, number] } : {}) });
      const top = G0 + h;
      roofClutter(X, f, w, row.d, top, n, base, { antenna: h > row.hMax * 0.8 || hashUnit(n * 29, 89) < 0.15, board: ri >= 1 && ri <= 3 && hashUnit(n * 31, 90) < 0.16 });
      // Neon: a vertical blade on about a third of the blocks of the three near rows, a sign band on a few.
      if (ri <= 2 && hashUnit(n * 37, 91) < 0.45) {
        const col = pal.neon[Math.floor(hashUnit(n * 41, 92) * pal.neon.length)] as RGB;
        const u = (hashUnit(n * 43, 93) < 0.5 ? -1 : 1) * (w / 2 - 0.9);
        const len = Math.min(h - 4, 6 + 6 * hashUnit(n * 47, 94));
        neonSign(X, f, u, G0 + Math.max(3.2, Math.min(h - len - 1, 4 + 6 * hashUnit(n * 61, 97))), len, 1.3, col, true, n);
      } else if (ri <= 3 && hashUnit(n * 53, 95) < 0.22) {
        const col = pal.neon[Math.floor(hashUnit(n * 59, 96) * pal.neon.length)] as RGB;
        neonSign(X, f, 0, G0 + Math.min(h - 2, 5 + 4 * hashUnit(n * 67, 98)), Math.min(w - 1.5, 7), 1.1, col, false, n);
      }
    }
  });

  // ---- The near shore of the bay: a quay with lamps, their light in the water.
  for (let a = SKY.bay.a0 + 3; a < SKY.towerBlock.a0 - 2; a += 7) {
    // A quay lamp every 7 degrees (nothing tall on the near shore: it would stand between the roofs and the bay).
    if (pal.lamp) {
      const lp = polar(a + 2.5, SKY.bay.near - 1, G0);
      P.box([lp[0] - 0.08, G0, lp[2] - 0.08], [lp[0] + 0.08, G0 + 6, lp[2] + 0.08], pal.craneDark, 'flrb', { cell: 0 });
      P.box([lp[0] - 0.3, G0 + 6, lp[2] - 0.3], [lp[0] + 0.3, G0 + 6.25, lp[2] + 0.3], pal.lamp, 'ftlrb', { cell: 0, emit: pal.lamp });
      halo(polar(a + 2.5, SKY.bay.near - 1.4, G0 + 6.1), 1.4, scale(lin(0xffe0b0), 0.3));
    }
  }

  // ---- The Kurosawa tower on its waterfront block: a slab with a set back top, office glazing on every face that
  // shows, a red crown band, aviation lights.
  {
    const tb = bearingOf(HQ.x, HQ.z);
    const f = frameAt(tb.a, tb.r - HQ.half);
    const hh = HQ.top - G0;
    const tower = time === 'day' ? lin(0x6a7078) : lin(0x262c3a);
    // Punched windows at a fine pitch (the office ribbons lit whole floor runs: the tallest block in the opening read dark).
    building(X, f, HQ.half * 2, HQ.half * 2, G0, hh, { base: tower, seed: 7001, style: 'flats', pitch: [1.2, 2.4], plinth: 4, win: 1.05 });
    building(X, { ...f, p: at(f, 0, 0, HQ.half * 0.35) }, HQ.half * 1.3, HQ.half * 1.3, HQ.top, 6, { base: time === 'day' ? lin(0x5a6068) : lin(0x1a1e28), seed: 7010, style: null });
    const band = night ? pal.crown : lin(0x7a2a24);
    P.quad(at(f, -HQ.half, HQ.top - 2.2, -0.08), at(f, HQ.half, HQ.top - 2.2, -0.08), at(f, HQ.half, HQ.top - 1.0, -0.08), at(f, -HQ.half, HQ.top - 1.0, -0.08), band, f.n, night ? { cell: 0, emit: band } : { cell: 0 });
    if (pal.red) {
      for (const u of [-HQ.half * 0.6, HQ.half * 0.6]) {
        const p = at(f, u, HQ.top + 6.2, HQ.half * 0.4);
        boxAt(X, p, 0.3, p[1], p[1] + 0.5, pal.red, true);
        halo([p[0], p[1] + 0.25, p[2]], 2.0, scale(lin(0xff3020), 0.3));
      }
      halo(at(f, 0, HQ.top - 1.6, -0.3), 5, scale(lin(0xff3020), 0.1));
      // Its light in the water: a streak under each bay of lit glass and the crown's red.
      for (let u = -HQ.half + 1; u <= HQ.half - 1; u += 2.5) reflect.push({ p: polar(bearingOf(at(f, u, 0, 0)[0], at(f, u, 0, 0)[2]).a, SKY.towerBlock.out + 0.5, W0), c: lin(0xffd8a8, 0.12), w: 1.6 });
      reflect.push({ p: polar(tb.a, SKY.towerBlock.out + 0.5, W0), c: scale(pal.crown, 0.1), w: 4 });
    }
    // Lower blocks round its foot on the same waterfront, one with a neon blade over the water.
    for (const [da, dr, h] of [[-7, -2, 12], [6, -4, 9], [8, 6, 7], [-6, 8, 6]] as const) {
      n++;
      const fb = frameAt(tb.a + da, tb.r + dr);
      const base = pal.far[n % pal.far.length] as RGB;
      building(X, fb, 10, 8, G0, h, { base, seed: n, pitch: [1.6, 2.7] });
      if (da === 6) neonSign(X, fb, -3.5, G0 + 2.8, 5.5, 1.1, pal.neon[0] as RGB, true, n);
      if (da === -7) neonSign(X, fb, 3.6, G0 + 3.0, 7, 1.1, pal.neon[1] as RGB, true, n + 1);
      if (da === 8) neonSign(X, fb, 0, G0 + 2.4, 6, 0.9, pal.neon[3] as RGB, false, n + 2);
      roofClutter(X, fb, 10, 8, G0 + h, n, base, { antenna: da === -7, board: false });
    }
  }

  // ---- The container terminal: stacks under flood masts, three gantry cranes on the quay with booms out over the water,
  // two ships at the quay.
  {
    for (let a = T.a0 + 2; a < T.a1 - 2; a += 3.2) {
      // Rows at 52, 46 and 40 m: the nearest the lowest, so the stacks never wall off the bay from the roofs.
      for (let k = 0; k < 3; k++) {
        n++;
        const f = frameAt(a, T.quay - 6 - k * 6);
        const tiers = 1 + Math.floor(hashUnit(n, 88) * (3 - k)) + (k === 0 ? 1 : 0);
        for (let t = 0; t < tiers; t++) {
          const c = pal.containers[Math.floor(hashUnit(n * 7 + t, 89) * pal.containers.length)] as RGB;
          building(X, f, 2.3, 5.8, G0 + t * 2.6, 2.55, { base: c, seed: n, style: null });
        }
      }
    }
    // Flood masts with lamp heads (the fake lights above shade the stacks under them).
    for (const a of masts) {
      const p = polar(a, T.quay - 18, G0);
      boxAt(X, p, 0.2, G0, G0 + 22, pal.craneDark);
      if (pal.lamp) {
        P.box([p[0] - 1.2, G0 + 22, p[2] - 0.4], [p[0] + 1.2, G0 + 22.8, p[2] + 0.4], pal.lamp, 'ftlrb', { cell: 0, emit: pal.lamp });
        halo([p[0], G0 + 22.4, p[2]], 4.5, scale(lin(0xfff0d0), 0.2));
        G.quad(polar(a - 3, T.quay - 21.5, G0 + 0.05), polar(a + 3, T.quay - 21.5, G0 + 0.05), polar(a + 3, T.quay - 10, G0 + 0.05), polar(a - 3, T.quay - 10, G0 + 0.05), lin(0xffe8c8, 0.08), GLOW_UV.halo);
      }
    }
    // Yard lamps on short posts in the lanes between the stacks, each with its pool (the harbour's twinkle).
    if (pal.lamp) {
      for (const r of [43, 49, 55]) {
        for (let a = T.a0 + 3.6; a < T.a1 - 1; a += 6.4) {
          const p = polar(a + (r === 49 ? 3.2 : 0), r, G0);
          boxAt(X, p, 0.08, G0, G0 + 8, pal.craneDark);
          boxAt(X, p, 0.3, G0 + 8, G0 + 8.25, scale(lin(0xffd8a0), 2.4), true);
          halo([p[0], G0 + 8.1, p[2]], 1.6, scale(lin(0xffd8a0), 0.22));
          G.quad([p[0] - 3, G0 + 0.06, p[2] - 3], [p[0] + 3, G0 + 0.06, p[2] - 3], [p[0] + 3, G0 + 0.06, p[2] + 3], [p[0] - 3, G0 + 0.06, p[2] + 3], lin(0xffd8a0, 0.1), GLOW_UV.halo);
        }
      }
    }
    ship(X, T.a0 + 7, T.quay + 0.5, 34, 11);
    ship(X, T.a0 + 21.5, T.quay + 0.5, 30, 17);
    // Gantry cranes: four legs on the quay, a portal beam, a boom out over the water and a back reach, an A frame, the
    // cab and machinery house; at night lamps along both boom girders and down the legs, red lights at the tips.
    for (const a of [T.a0 + 4, T.a0 + 14.5, T.a0 + 24]) {
      const f = frameAt(a, T.quay - 1);
      const legH = 18;
      const span = 9;
      const col = pal.crane;
      const leg = (u: number, v: number): void => {
        const p = at(f, u, 0, v);
        P.box([p[0] - 0.45, G0, p[2] - 0.45], [p[0] + 0.45, G0 + legH, p[2] + 0.45], col, 'ftlrb', { cell: 3 });
      };
      for (const u of [-4, 4]) for (const v of [0, span]) leg(u, v);
      for (const v of [0, span]) {
        const a0 = at(f, -4.5, 0, v);
        const a1 = at(f, 4.5, 0, v);
        P.quad([a0[0], G0 + legH, a0[2]], [a1[0], G0 + legH, a1[2]], [a1[0], G0 + legH + 1.6, a1[2]], [a0[0], G0 + legH + 1.6, a0[2]], col, f.n, { cell: 3 });
      }
      const boom = (v0: number, v1: number, y: number, hgt: number, u: number): void => {
        const p0 = at(f, u, 0, v0);
        const p1 = at(f, u, 0, v1);
        P.quad([p0[0], y, p0[2]], [p1[0], y, p1[2]], [p1[0], y + hgt, p1[2]], [p0[0], y + hgt, p0[2]], col, f.t, { cell: 3 });
        P.quad([p1[0], y, p1[2]], [p0[0], y, p0[2]], [p0[0], y + hgt, p0[2]], [p1[0], y + hgt, p1[2]], scale(col, 0.7), [-f.t[0], 0, -f.t[2]], { cell: 3 });
      };
      for (const u of [-1.8, 1.8]) boom(span + 12, -24, G0 + legH + 1.6, 1.4, u);
      const apex = at(f, 0, G0 + legH + 13, span * 0.4);
      for (const u of [-1.8, 1.8]) {
        const foot0 = at(f, u, G0 + legH + 1.6, 0);
        const foot1 = at(f, u, G0 + legH + 1.6, span);
        for (const foot of [foot0, foot1]) P.quad([foot[0] - 0.25, foot[1], foot[2]], [foot[0] + 0.25, foot[1], foot[2]], [apex[0] + 0.25, apex[1], apex[2]], [apex[0] - 0.25, apex[1], apex[2]], col, f.n, { cell: 0 });
        for (const v of [-24, span + 12]) {
          const e = at(f, u, G0 + legH + 3, v);
          P.quad([apex[0], apex[1], apex[2]], [e[0], e[1], e[2]], [e[0], e[1] + 0.12, e[2]], [apex[0], apex[1] + 0.12, apex[2]], pal.craneDark, f.t, { cell: 0 });
        }
      }
      const house = time === 'day' ? lin(0xd8d8d0) : scale(col, 0.9);
      building(X, { ...f, p: at(f, 0, 0, span + 5) }, 5, 5, G0 + legH + 3, 3.2, { base: house, seed: 3, style: null });
      building(X, { ...f, p: at(f, 2.2, 0, -2) }, 2.2, 2.4, G0 + legH - 1.2, 2.2, { base: house, seed: 5, style: null });
      if (pal.lamp && pal.red) {
        // The cab's glass, lit.
        panel(X, f, 1.5, 2.9, G0 + legH - 0.7, G0 + legH + 0.4, -2.05, lin(0xffe0b0, 0.55), true);
        for (const u of [-1.8, 1.8]) {
          for (let v = -23; v <= span + 11; v += 3.5) {
            const p = at(f, u, G0 + legH + 1.55, v);
            boxAt(X, p, 0.16, p[1] - 0.14, p[1], pal.lamp, true);
            if (Math.round(v) % 7 === 0) halo(p, 1.3, scale(lin(0xfff0d0), 0.16));
            if (v < -2 && u > 0) reflect.push({ p: [p[0], W0, p[2]], c: lin(0xffe8c8, 0.2), w: 1.0 });
          }
        }
        for (const u of [-4, 4]) {
          for (let y = 4; y < legH; y += 4.5) {
            const p = at(f, u, G0 + y, -0.5);
            boxAt(X, p, 0.14, p[1], p[1] + 0.18, scale(pal.lamp, 0.7), true);
          }
        }
        for (const p of [apex, at(f, 0, G0 + legH + 3.2, -24)]) {
          boxAt(X, p, 0.3, p[1], p[1] + 0.5, pal.red, true);
          halo([p[0], p[1] + 0.25, p[2]], 1.8, scale(lin(0xff3020), 0.3));
        }
        reflect.push({ p: at(f, 0, W0, -24), c: lin(0xff3020, 0.2), w: 1.0 });
      }
    }
  }

  // ---- The bay is not empty: an anchored freighter and small boats with their lights.
  ship(X, 6, 66, 40, 23);
  {
    const boats: Array<[number, number]> = [[-44, 52], [-10, 47], [14, 56], [-36, 76], [20, 76], [-4, 60], [-52, 66]];
    boats.forEach(([a, r], i) => {
      const f = frameAt(a, r);
      const len = 5 + 3 * hashUnit(i, 431);
      building(X, f, len, 2.2, W0 - 0.3, 1.3, { base: time === 'day' ? lin(0xd8d8d0) : pal.hull, seed: 50 + i, style: null });
      building(X, { ...f, p: at(f, len * 0.2, 0, 0.4) }, len * 0.35, 1.4, W0 + 1.0, 1.3, { base: pal.deckhouse, seed: 60 + i, style: 'flats', pitch: [0.7, 1.3], plinth: 0.1, win: 1.2 });
      if (pal.lamp) {
        const p = at(f, len * 0.2, W0 + 3.0, 0.5);
        boxAt(X, p, 0.1, W0 + 2.3, p[1], pal.craneDark);
        const c = i % 3 === 0 ? lin(0x40ff70, 2.2) : pal.lamp;
        boxAt(X, p, 0.18, p[1], p[1] + 0.3, c, true);
        halo(p, 1.1, scale(i % 3 === 0 ? lin(0x40ff70) : lin(0xfff0d0), 0.2));
        reflect.push({ p: at(f, 0, W0, -1.3), c: scale(i % 3 === 0 ? lin(0x40ff70) : lin(0xffe0b0), 0.25), w: 1.0, len: 8 });
      }
    });
  }

  // ---- The far shore: a dense city three rows deep along the water, taller toward the back, a few neon blades; the
  // lit glass of every front block in the bay.
  {
    const shore: Array<{ r: number; hMin: number; hSpan: number; wMin: number; wSpan: number }> = [
      { r: SKY.bay.far + 0.5, hMin: 4, hSpan: 10, wMin: 3, wSpan: 3.5 },
      { r: SKY.bay.far + 3.6, hMin: 7, hSpan: 11, wMin: 3.5, wSpan: 4 },
      { r: SKY.bay.far + 6.4, hMin: 9, hSpan: 14, wMin: 4, wSpan: 4 },
    ];
    shore.forEach((row, ri) => {
      let a = SKY.bay.a0 + 0.5 + ri * 0.6;
      while (a < T.a0 + 3) {
        n++;
        const w = row.wMin + row.wSpan * hashUnit(n, 97);
        const am = a + ((w / 2) / row.r) / DEG;
        a += ((w + 0.4 + 0.8 * hashUnit(n * 3, 98)) / row.r) / DEG;
        const f = frameAt(am, row.r + 0.8 * hashUnit(n * 5, 93));
        const tall = ri === 2 && hashUnit(n * 7, 99) < 0.12;
        const h = (row.hMin + row.hSpan * hashUnit(n * 3, 94)) * (tall ? 1.5 : 1);
        const style: WinStyle = tall || hashUnit(n * 13, 100) < 0.2 ? 'office' : 'flats';
        building(X, f, w, 3, G0, h, { base: pal.far[n % pal.far.length] as RGB, seed: n, style, pitch: style === 'office' ? [1.3, 3.0] : [1.4, 2.6], plinth: 1.6, win: 1.15, sideWin: false });
        if (ri === 2 && pal.red && h > 22) {
          const p = at(f, 0, G0 + h, 1.2);
          boxAt(X, p, 0.25, p[1], p[1] + 0.4, pal.red, true);
          halo(p, 1.3, scale(lin(0xff3020), 0.25));
        }
        if (ri === 0 && hashUnit(n * 17, 101) < 0.18) {
          const col = pal.neon[Math.floor(hashUnit(n * 19, 102) * pal.neon.length)] as RGB;
          neonSign(X, f, 0, G0 + 2.2, Math.min(h - 3, 4.5), 0.9, col, true, n);
          if (night) reflect.push({ p: polar(am, SKY.bay.far - 0.6, W0), c: scale(col, 0.1), w: 1.4 });
        }
        if (night && ri === 0) {
          const warm = hashUnit(n * 23, 103) < 0.6;
          reflect.push({ p: polar(am, SKY.bay.far - 0.6, W0), c: lin(warm ? 0xffc890 : 0xc0d4ff, 0.1 * (time === 'dusk' ? 0.6 : 1)), w: w * 0.55 });
        }
      }
    });
  }

  // ---- A suspension bridge across the bay's west reach: two towers, the deck lit with a lamp string, lights along the
  // main cable, red lights on the towers.
  {
    const a0 = -62;
    const a1 = -24;
    const r = 70;
    const y = G0 + 11;
    const steps = 32;
    const pts: V3[] = [];
    for (let i = 0; i <= steps; i++) pts.push(polar(a0 + ((a1 - a0) * i) / steps, r, y));
    const cable = (i: number): number => {
      const t = i / steps;
      const ta = 8 / steps;
      const tb = 24 / steps;
      if (t <= ta) return y + 18 * (t / ta);
      if (t >= tb) return y + 18 * ((1 - t) / (1 - tb));
      const m = (t - ta) / (tb - ta);
      return y + 3 + 15 * Math.pow(2 * m - 1, 2);
    };
    for (let i = 0; i < steps; i++) {
      const p0 = pts[i] as V3;
      const p1 = pts[i + 1] as V3;
      const nn: V3 = [SKY.c[0] - (p0[0] + p1[0]) / 2, 0, SKY.c[1] - (p0[2] + p1[2]) / 2];
      const l = Math.hypot(nn[0], nn[2]);
      const nrm: V3 = [nn[0] / l, 0, nn[2] / l];
      P.quad([p0[0], y - 1.2, p0[2]], [p1[0], y - 1.2, p1[2]], [p1[0], y, p1[2]], [p0[0], y, p0[2]], pal.bridge, nrm, { cell: 0 });
      P.quad([p0[0], cable(i), p0[2]], [p1[0], cable(i + 1), p1[2]], [p1[0], cable(i + 1) + 0.25, p1[2]], [p0[0], cable(i) + 0.25, p0[2]], pal.bridge, nrm, { cell: 0 });
      if (pal.lamp) {
        // The deck's lamp string: a warm lamp at every step, a halo on every other.
        const lp: V3 = [p0[0] + nrm[0] * 0.3, y + 1.3, p0[2] + nrm[2] * 0.3];
        boxAt(X, lp, 0.18, y + 1.2, y + 1.5, scale(lin(0xffd8a0), time === 'dusk' ? 1.6 : 2.4), true);
        if (i % 2 === 0) halo(lp, 1.4, scale(lin(0xffd8a0), 0.2));
        reflect.push({ p: [p0[0] + nrm[0] * 0.8, W0, p0[2] + nrm[2] * 0.8], c: lin(0xffd8a0, 0.16), w: 0.9 });
        // Lights strung along the main cable (cool white).
        if (i > 0) {
          const cp: V3 = [p0[0] + nrm[0] * 0.2, cable(i) + 0.3, p0[2] + nrm[2] * 0.2];
          boxAt(X, cp, 0.13, cp[1], cp[1] + 0.22, lin(0xe8f0ff, time === 'dusk' ? 1.4 : 2.0), true);
          if (i % 3 === 0) halo(cp, 0.9, scale(lin(0xd8e8ff), 0.14));
        }
      }
    }
    for (const t of [pts[8] as V3, pts[24] as V3]) {
      boxAt(X, t, 0.7, W0, y + 18, pal.bridge);
      if (pal.red) {
        boxAt(X, t, 0.4, y + 18, y + 18.5, pal.red, true);
        halo([t[0], y + 18.3, t[2]], 1.6, scale(lin(0xff3020), 0.3));
      }
    }
  }

  // ---- The island under the bridge's east end: a few low buildings.
  for (const [a, r, h] of [[-26.5, 63, 6], [-22.5, 64, 9], [-25, 68, 4]] as const) {
    n++;
    building(X, frameAt(a, r), 5, 5, G0, h, { base: pal.far[n % pal.far.length] as RGB, seed: n, pitch: [1.4, 2.6] });
  }

  // ---- The hills on the sky line, all round: towns of lights in clusters, road strings along the slopes.
  {
    const { r0, r1 } = SKY.hills;
    const sm = (x: number, s: number): number => {
      const i = Math.floor(x);
      const f = x - i;
      const g = f * f * (3 - 2 * f);
      const k0 = hashUnit(i, s);
      return k0 + (hashUnit(i + 1, s) - k0) * g;
    };
    const ridge = (a: number): number => 8 + 16 * sm(a / 22 + 40, 95) + 6 * sm(a / 7 + 40, 96);
    const lightCols = night ? [...pal.windowLit, lin(0xffc070, 1.1), lin(0xffc070, 1.1)] : [];
    for (let a = -180; a < 180; a += 3) {
      const h0 = ridge(a);
      const h1 = ridge(a + 3);
      const am = a + 1.5;
      const nrm: V3 = [-Math.sin(am * DEG), 0.35, Math.cos(am * DEG)];
      P.quad(polar(a, r0, G0), polar(a + 3, r0, G0), polar(a + 3, r1, G0 + h1), polar(a, r1, G0 + h0), pal.hill, nrm, { cell: 0 });
      if (!night) continue;
      // A town's density rises and falls round the ring.
      const dens = sm(a / 15 + 7, 104);
      const count = Math.round(6 + 26 * dens * dens);
      for (let i = 0; i < count; i++) {
        const s = Math.round(a * 10) * 31 + i * 7;
        const t = hashUnit(s, 105);
        const aa = a + 3 * t;
        const hTop = h0 + (h1 - h0) * t;
        const up = 0.05 + 0.75 * Math.pow(hashUnit(s + 1, 106), 1.6);
        const rr = r0 + (r1 - r0) * up;
        const p = polar(aa, rr - 0.25, G0 + hTop * up);
        const c = lightCols[Math.floor(hashUnit(s + 2, 107) * lightCols.length)] as RGB;
        const sz = 0.26 + 0.2 * hashUnit(s + 3, 108);
        const f = frameAt(aa, rr - 0.25);
        panel(X, f, -sz, sz, p[1] - sz, p[1] + sz, 0, c, true);
        if (hashUnit(s + 4, 109) < 0.2) halo(p, 1.2, scale(c, 0.12));
      }
      // A road climbing the slope: a string of sodium lamps every 0.6 degrees on some segments.
      if (hashUnit(Math.round(a) + 500, 110) < 0.3) {
        for (let k = 0; k < 5; k++) {
          const t = (k + 0.5) / 5;
          const aa = a + 3 * t;
          const up = 0.15 + 0.4 * t;
          const rr = r0 + (r1 - r0) * up;
          const hTop = h0 + (h1 - h0) * t;
          const f = frameAt(aa, rr - 0.25);
          const yy = G0 + hTop * up;
          panel(X, f, -0.24, 0.24, yy - 0.24, yy + 0.24, 0, lin(0xffb860, 1.6), true);
        }
      }
    }
  }

  // ---- Mist: bands of haze between the layers (bright at the street, gone above), round the whole ring.
  for (const m of pal.haze) hazeBand(X, m.r, -180, 180, G0 - 1, m.h, m.c);
  if (night) {
    // The city's glow on the low sky all round (lavender, with a faint warm foot over the far shore's lights).
    hazeBand(X, 93, -180, 180, G0 + 4, 56, lin(0x7a70b0, time === 'dusk' ? 0.08 : 0.14));
    hazeBand(X, 92, SKY.bay.a0, T.a1, G0, 22, lin(0xff9a7a, time === 'dusk' ? 0.04 : 0.06));
  }

  // ---- Reflections in the bay: broken ripple streaks from each light's foot toward the centre (the cameras stand near it).
  if (night) {
    for (const r of reflect) {
      const b = bearingOf(r.p[0], r.p[2]);
      if (!inBay(b.a)) continue;
      // The streak must stay over the bay (a light on the near shore has no reflection a viewer on the land side sees).
      const room = b.r - SKY.bay.near - 1;
      const len = Math.min(r.len ?? 12 + 0.3 * b.r, room);
      if (len < 2) continue;
      const toC: V3 = [-Math.sin(b.a * DEG), 0, Math.cos(b.a * DEG)];
      const t: V3 = [toC[2], 0, -toC[0]];
      const y = W0 + 0.03;
      const hw = r.w / 2;
      // From just behind the foot (the texture rises over its first eighth) out toward the viewer.
      const f0: V3 = [r.p[0] - toC[0] * len * 0.08, y, r.p[2] - toC[2] * len * 0.08];
      const p0: V3 = [f0[0] + t[0] * hw, y, f0[2] + t[2] * hw];
      const p1: V3 = [f0[0] - t[0] * hw, y, f0[2] - t[2] * hw];
      const p2: V3 = [p1[0] + toC[0] * len, y, p1[2] + toC[2] * len];
      const p3: V3 = [p0[0] + toC[0] * len, y, p0[2] + toC[2] * len];
      G.quad(p0, p1, p2, p3, scale(r.c, time === 'dusk' ? 1.4 : 2.8), GLOW_UV.streak);
    }
  }

  return { plain: P.geometry(0, 1), glows: G.geometry(0, 1), triangles: P.triangles + G.pos.length / 9, veil: lin(pal.veil) };
}

/** The ring's time from the region variant (the rooftops have night, dusk and day). */
export const skyTime = (time: string): SkyTime => (time === 'day' ? 'day' : time === 'dusk' ? 'dusk' : 'night');
