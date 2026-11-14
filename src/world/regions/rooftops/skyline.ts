/**
 * P7-252 (coordinator brief from Anmol's dislike of the CH1_intro s1 opening: "the far city and harbour read glowing and
 * AI like"): Kurohama round the rooftops as real low poly geometry in depth layers instead of the painted skyline on a
 * 70 m ring (`backdrop_city_*`). Around the old ring's centre `SKY.c`, in polar terms (`a` the bearing from north, -z,
 * toward east, +x; `r` the distance from the centre):
 * - north, over the water (the opening shot's view): the bay, a near shore with the Kurosawa tower on its waterfront
 *   block, a container terminal to the north east (gantry cranes with booms out over the water, container stacks under
 *   flood masts, two moored ships), a far shore with a dense low city, a bridge across the bay's west reach;
 * - every other bearing: city blocks in three rows facing the roofs, roof clutter, a red light on the tallest;
 * - a ring of hills on the sky line behind all of it.
 * Lit windows, crane and mast lamps, ship lights and the tower's crown are HDR vertex colours (lit points); the bay
 * carries their reflections as additive streaks (`Glows`). Everything is drawn unlit from vertex colours baked by
 * `Painter` (`src/world/prefabs/vertexPainter.ts`), veiled toward the sky line by distance; in fog the scene fog takes it.
 * Everything stays inside about 96 m of the centre (the camera's far plane is 120 m). Two draws (the city, the glows),
 * no texture but the 32 px halo.
 */
import * as THREE from 'three';
import { hashUnit } from '../../../render/flicker';
import { Glows, Painter, lin, mix, scale, type FakeLight, type PaintEnv, type RGB, type V3 } from '../../prefabs/vertexPainter';
import { HQ } from './eastLayout';
import { STREET_Y } from './layout';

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
  windowLit: RGB[];
  windowDark: RGB;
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
  veil: number;
}

function palette(time: SkyTime): Palette {
  if (time === 'day') {
    return {
      far: [lin(0xb4b0a6), lin(0x9aa0a6), lin(0xc4beb2), lin(0x8a9096), lin(0xa89c8e)],
      windowLit: [lin(0x8aa2b6)],
      windowDark: lin(0x4a5866),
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
      veil: 0xbccad6,
    };
  }
  const dusk = time === 'dusk';
  return {
    far: dusk ? [lin(0x4a4a5e), lin(0x3e4054), lin(0x545468), lin(0x38384a), lin(0x4a4658)] : [lin(0x4a5262), lin(0x3e4656), lin(0x525a6a), lin(0x383e4a), lin(0x464c5a)],
    windowLit: dusk ? [lin(0xffc078, 0.8), lin(0xffd8a8, 0.7), lin(0xa8c8ff, 0.55)] : [lin(0xffb060, 0.95), lin(0xffc890, 0.8), lin(0xa8c8ff, 0.7), lin(0x8ab0ff, 0.55), lin(0xf4f0e8, 0.8)],
    windowDark: lin(dusk ? 0x2a2a3a : 0x10141c),
    litShare: dusk ? 0.2 : 0.34,
    ground: lin(0x1a1e26),
    water: lin(dusk ? 0x5a5070 : 0x2a3850),
    hill: lin(dusk ? 0x2a2838 : 0x161a24),
    crane: lin(dusk ? 0x4a3036 : 0x3a2a2c),
    craneDark: lin(0x24262c),
    containers: [lin(0x8a3a2e), lin(0x2e4a6e), lin(0x3a6a46), lin(0x9a6a2a), lin(0x6a6a6a), lin(0x5a3a5a)],
    hull: lin(0x14161a),
    deckhouse: lin(dusk ? 0x8a8a90 : 0x5a5e66),
    lamp: lin(0xfff0d8, dusk ? 2.0 : 3.2),
    red: lin(0xff2a1a, dusk ? 2.4 : 3.4),
    crown: lin(0xff3a24, dusk ? 1.4 : 2.2),
    bridge: lin(dusk ? 0x3a3a4a : 0x22262e),
    veil: dusk ? 0x5a5070 : 0x26324a,
  };
}

function envFor(time: SkyTime, veil: number, lights: FakeLight[]): PaintEnv {
  const depth = (p: V3): number => Math.hypot(p[0] - SKY.c[0], p[2] - SKY.c[1]);
  if (time === 'day') return { amb: lin(0x8a96a4, 0.5), sky: lin(0xb8d0e8, 0.38), sun: { dir: [-0.5, 0.75, 0.43], c: lin(0xfff4e4, 0.42) }, lights, veil: { color: lin(veil), near: 40, far: 110, max: 0.5 }, depth };
  if (time === 'dusk') return { amb: lin(0x9a90b0, 0.5), sky: lin(0xc0a0b0, 0.3), sun: null, lights, veil: { color: lin(veil), near: 30, far: 100, max: 0.8 }, depth, ground: { y: SKY.ground, c: lin(0xffb070, 0.3), h: 6 } };
  return { amb: lin(0x8a9ab8, 0.42), sky: lin(0x8a9ac0, 0.2), sun: null, lights, veil: { color: lin(veil), near: 30, far: 100, max: 0.8 }, depth, ground: { y: SKY.ground, c: lin(0xffc090, 0.5), h: 8 } };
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
/** The world point at (u across, y up, v back from the front) in a frame. */
const at = (f: Frame, u: number, y: number, v: number): V3 => [f.p[0] + f.t[0] * u - f.n[0] * v, y, f.p[2] + f.t[2] * u - f.n[2] * v];

interface BlockOpts {
  base: RGB;
  litShare: number;
  seed: number;
  /** Window size and pitch across and up. */
  win?: [number, number, number, number];
  /** Office glass: a dark glass band on every floor with lit runs in it (instead of punched windows). */
  bands?: boolean;
  crown?: RGB | null;
  emit?: boolean;
}

/**
 * A block in a frame: front, sides and top (shaded), a window grid on the front and the side turned toward the centre,
 * a parapet. Returns the lit window centres (for reflections).
 */
function block(P: Painter, pal: Palette, f: Frame, w: number, d: number, y0: number, h: number, o: BlockOpts): V3[] {
  const lit: V3[] = [];
  const y1 = y0 + h;
  const side = scale(o.base, 0.74);
  const top = scale(o.base, 0.55);
  const q = (a: V3, b: V3, c: V3, e: V3, col: RGB, n: V3, cell = 3): void => P.quad(a, b, c, e, col, n, { cell });
  const nt: V3 = [f.t[0], 0, f.t[2]];
  const nmt: V3 = [-f.t[0], 0, -f.t[2]];
  q(at(f, -w / 2, y0, 0), at(f, w / 2, y0, 0), at(f, w / 2, y1, 0), at(f, -w / 2, y1, 0), o.base, f.n);
  q(at(f, w / 2, y0, 0), at(f, w / 2, y0, d), at(f, w / 2, y1, d), at(f, w / 2, y1, 0), side, nt);
  q(at(f, -w / 2, y0, d), at(f, -w / 2, y0, 0), at(f, -w / 2, y1, 0), at(f, -w / 2, y1, d), side, nmt);
  q(at(f, -w / 2, y1, 0), at(f, w / 2, y1, 0), at(f, w / 2, y1, d), at(f, -w / 2, y1, d), top, [0, 1, 0], 0);
  // The parapet's lip (a thin lighter band at the top edge).
  q(at(f, -w / 2, y1 - 0.35, -0.04), at(f, w / 2, y1 - 0.35, -0.04), at(f, w / 2, y1, -0.04), at(f, -w / 2, y1, -0.04), scale(o.base, 1.15), f.n, 0);
  if (o.bands) {
    const floors = Math.floor((h - 3) / 3.4);
    const glass = scale(o.base, 1.6);
    for (let r = 0; r < floors; r++) {
      const y = y0 + 2 + r * 3.4;
      P.quad(at(f, -w / 2 + 0.3, y, -0.04), at(f, w / 2 - 0.3, y, -0.04), at(f, w / 2 - 0.3, y + 2.1, -0.04), at(f, -w / 2 + 0.3, y + 2.1, -0.04), glass, f.n, { cell: 0 });
      // Lit runs: a few bays of each floor, warm white office light.
      const bays = Math.floor((w - 0.6) / 1.5);
      for (let c = 0; c < bays; c++) {
        if (hashUnit(o.seed * 131 + r * 17 + Math.floor(c / 3) * 5, 99) >= o.litShare) continue;
        const warm = hashUnit(o.seed + r * 7 + Math.floor(c / 3), 100) < 0.8;
        const run = warm ? lin(0xf2e6cc, 0.62) : lin(0xc8dcf4, 0.5);
        const u = -w / 2 + 0.3 + c * 1.5;
        P.quad(at(f, u + 0.06, y + 0.15, -0.06), at(f, u + 1.44, y + 0.15, -0.06), at(f, u + 1.44, y + 1.95, -0.06), at(f, u + 0.06, y + 1.95, -0.06), run, f.n, { cell: 0, emit: run });
        lit.push(at(f, u + 0.75, y + 1, 0));
      }
    }
    return lit;
  }
  const [ww, wh, pu, pv] = o.win ?? [1.3, 1.4, 2.2, 3.0];
  const cols = Math.max(1, Math.floor((w - 0.8) / pu));
  const rows = Math.max(0, Math.floor((h - 2.5) / pv));
  const u0 = -(cols * pu) / 2 + (pu - ww) / 2;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const k = hashUnit(o.seed * 977 + r * 31 + c * 7, 91);
      const on = k < o.litShare;
      const col = on ? (pal.windowLit[Math.floor(hashUnit(o.seed * 13 + r * 3 + c, 92) * pal.windowLit.length)] as RGB) : pal.windowDark;
      const u = u0 + c * pu;
      const y = y0 + 1.8 + r * pv;
      const corners: [V3, V3, V3, V3] = [at(f, u, y, -0.05), at(f, u + ww, y, -0.05), at(f, u + ww, y + wh, -0.05), at(f, u, y + wh, -0.05)];
      P.quad(corners[0], corners[1], corners[2], corners[3], col, f.n, on ? { cell: 0, emit: col } : { cell: 0 });
      if (on) lit.push(at(f, u + ww / 2, y + wh / 2, 0));
    }
  }
  return lit;
}

/** The geometry of the city ring at a time (world space): the plain vertex coloured city and the additive glows. */
export interface SkylineBuild {
  plain: THREE.BufferGeometry;
  glows: THREE.BufferGeometry;
  triangles: number;
}

export function buildSkyline(time: SkyTime): SkylineBuild {
  const pal = palette(time);
  const night = time !== 'day';
  const lights: FakeLight[] = [];
  const P = new Painter(envFor(time, pal.veil, lights), null, 53);
  const G = new Glows();
  const reflect: Array<{ p: V3; c: RGB; w: number }> = [];
  /** A halo of radius r round a world point, turned toward the centre (the cameras stand near it). */
  const halo = (p: V3, r: number, c: RGB): void => {
    const dx = SKY.c[0] - p[0];
    const dz = SKY.c[1] - p[2];
    const l = Math.max(1e-3, Math.hypot(dx, dz));
    const t: V3 = [-dz / l, 0, dx / l];
    G.quad([p[0] - t[0] * r, p[1] - r, p[2] - t[2] * r], [p[0] + t[0] * r, p[1] - r, p[2] + t[2] * r], [p[0] + t[0] * r, p[1] + r, p[2] + t[2] * r], [p[0] - t[0] * r, p[1] + r, p[2] - t[2] * r], c);
  };
  const G0 = SKY.ground;
  const W0 = SKY.water;

  // ---- The ground (streets between the blocks) and the bay, as rings of quads from 36 m out to the hills.
  const ring = [36, 46, 58, 72, 86, 97];
  for (let a = -180; a < 180; a += 4) {
    for (let i = 0; i + 1 < ring.length; i++) {
      const r0 = ring[i] as number;
      const r1 = ring[i + 1] as number;
      const am = a + 2;
      const towerBlock = am > SKY.towerBlock.a0 && am < SKY.towerBlock.a1 && r0 < SKY.towerBlock.out;
      const terminal = am > SKY.terminal.a0 && am < SKY.terminal.a1 && r1 <= SKY.terminal.quay + 0.1;
      const island = am > SKY.island.a0 && am < SKY.island.a1 && r0 >= 58 && r1 <= 72;
      const water = inBay(am) && r0 >= SKY.bay.near && r1 <= SKY.bay.far + 2 && !towerBlock && !terminal && !island;
      const y = water ? W0 : G0;
      const col = water ? pal.water : pal.ground;
      P.quad(polar(a, r0, y), polar(a + 4, r0, y), polar(a + 4, r1, y), polar(a, r1, y), col, [0, 1, 0], { cell: 0 });
      // A quay wall where land meets the water.
      if (!water && inBay(am) && (r1 === SKY.bay.near || (r0 >= SKY.bay.near && r1 <= SKY.bay.far))) {
        P.quad(polar(a, r1, W0), polar(a + 4, r1, W0), polar(a + 4, r1, G0), polar(a, r1, G0), scale(pal.ground, 1.6), [-Math.sin(am * DEG), 0, Math.cos(am * DEG)], { cell: 0 });
      }
    }
  }
  // The terminal's quay wall and the tower block's.
  for (let a = SKY.terminal.a0; a < SKY.terminal.a1; a += 4) P.quad(polar(a, SKY.terminal.quay, W0), polar(a + 4, SKY.terminal.quay, W0), polar(a + 4, SKY.terminal.quay, G0), polar(a, SKY.terminal.quay, G0), scale(pal.ground, 1.8), [-Math.sin((a + 2) * DEG), 0, Math.cos((a + 2) * DEG)], { cell: 0 });

  // ---- City blocks on every bearing that is land, three rows deep.
  let n = 0;
  const rows: Array<{ r: number; hMin: number; hMax: number; step: number }> = [
    { r: 44, hMin: 8, hMax: 20, step: 9 },
    { r: 60, hMin: 12, hMax: 30, step: 8 },
    { r: 76, hMin: 16, hMax: 40, step: 6.5 },
  ];
  for (const row of rows) {
    for (let a = -180; a < 180; a += row.step) {
      n++;
      const am = a + row.step / 2;
      if (inBay(am)) continue;
      // Keep clear of the roofs' own street dressing to the south and west (the near row starts further out there).
      const jitter = (hashUnit(n * 7, 81) - 0.5) * row.step * 0.3;
      const f = frameAt(am + jitter, row.r + 4 * hashUnit(n * 3, 82));
      const w = ((row.r * row.step * DEG) * (0.62 + 0.25 * hashUnit(n * 5, 83)));
      const h = row.hMin + (row.hMax - row.hMin) * hashUnit(n * 11, 84);
      const base = pal.far[n % pal.far.length] as RGB;
      block(P, pal, f, w, 10, G0, h, { base, litShare: pal.litShare, seed: n });
      const r = hashUnit(n * 17, 85);
      if (r < 0.35) block(P, pal, { ...f, p: at(f, w * 0.2, 0, 2) }, 2.4, 2.4, G0 + h, 2.4, { base: scale(base, 0.8), litShare: 0, seed: n + 500 });
      if (h > row.hMax - 5 && pal.red) {
        const top = at(f, 0, G0 + h + 3.2, 4);
        P.box([top[0] - 0.08, G0 + h, top[2] - 0.08], [top[0] + 0.08, G0 + h + 3.2, top[2] + 0.08], scale(base, 0.6), 'flr', { cell: 0 });
        P.box([top[0] - 0.25, G0 + h + 3.2, top[2] - 0.25], [top[0] + 0.25, G0 + h + 3.6, top[2] + 0.25], pal.red, 'ftlrb', { cell: 0, emit: pal.red });
      }
    }
  }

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

  // ---- The Kurosawa tower on its waterfront block: a slab with a set back top, window grids on every face that shows,
  // a red crown band, aviation lights (it replaces the P4-019 box silhouette).
  {
    const tb = bearingOf(HQ.x, HQ.z);
    const f = frameAt(tb.a, tb.r - HQ.half);
    const hh = HQ.top - G0;
    const lit = block(P, pal, f, HQ.half * 2, HQ.half * 2, G0, hh, { base: time === 'day' ? lin(0x6a7078) : lin(0x2a3040), litShare: night ? 0.4 : 0, seed: 7001, bands: true });
    // The side faces carry windows too (turned frames on the block's sides).
    for (const sgn of [-1, 1] as const) {
      const sf: Frame = { p: at(f, sgn * HQ.half, 0, HQ.half), n: [f.t[0] * sgn, 0, f.t[2] * sgn], t: [-f.n[0] * sgn, 0, -f.n[2] * sgn] };
      block(P, pal, sf, HQ.half * 2 - 0.1, 0.05, G0, hh - 0.02, { base: time === 'day' ? lin(0x5a6068) : lin(0x222838), litShare: night ? 0.35 : 0, seed: 7002 + sgn, bands: true });
    }
    block(P, pal, { ...f, p: at(f, 0, 0, HQ.half * 0.35) }, HQ.half * 1.3, HQ.half * 1.3, HQ.top, 6, { base: time === 'day' ? lin(0x5a6068) : lin(0x1a1e28), litShare: 0, seed: 7010 });
    const band = night ? pal.crown : lin(0x7a2a24);
    P.quad(at(f, -HQ.half, HQ.top - 2.2, -0.08), at(f, HQ.half, HQ.top - 2.2, -0.08), at(f, HQ.half, HQ.top - 1.0, -0.08), at(f, -HQ.half, HQ.top - 1.0, -0.08), band, f.n, night ? { cell: 0, emit: band } : { cell: 0 });
    if (pal.red) {
      for (const u of [-HQ.half * 0.6, HQ.half * 0.6]) {
        const p = at(f, u, HQ.top + 6.2, HQ.half * 0.4);
        P.box([p[0] - 0.3, p[1], p[2] - 0.3], [p[0] + 0.3, p[1] + 0.5, p[2] + 0.3], pal.red, 'ftlrb', { cell: 0, emit: pal.red });
        halo([p[0], p[1] + 0.25, p[2]], 2.0, scale(lin(0xff3020), 0.3));
      }
      halo(at(f, 0, HQ.top - 1.6, -0.3), 5, scale(lin(0xff3020), 0.1));
    }
    for (const p of lit.filter((_, i) => i % 9 === 0)) reflect.push({ p: polar(bearingOf(p[0], p[2]).a, SKY.towerBlock.out + 0.5, W0), c: scale(pal.windowLit[0] as RGB, 0.14), w: 1.0 });
    if (night) reflect.push({ p: polar(tb.a, SKY.towerBlock.out + 0.5, W0), c: scale(pal.crown, 0.12), w: 3.5 });
    // Lower blocks round its foot on the same waterfront.
    for (const [da, dr, h] of [[-7, -2, 12], [6, -4, 9], [8, 6, 7], [-6, 8, 6]] as const) {
      n++;
      block(P, pal, frameAt(tb.a + da, tb.r + dr), 10, 8, G0, h, { base: pal.far[n % pal.far.length] as RGB, litShare: pal.litShare, seed: n });
    }
  }

  // ---- The container terminal: stacks under flood masts, three gantry cranes on the quay with booms out over the water,
  // two ships at the quay.
  {
    const T = SKY.terminal;
    for (let a = T.a0 + 2; a < T.a1 - 2; a += 3.2) {
      for (let k = 0; k < 3; k++) {
        n++;
        const f = frameAt(a, T.quay - 8 - k * 7);
        const tiers = 2 + Math.floor(hashUnit(n, 88) * 3);
        for (let t = 0; t < tiers; t++) {
          const c = pal.containers[Math.floor(hashUnit(n * 7 + t, 89) * pal.containers.length)] as RGB;
          block(P, pal, { ...f, p: at(f, 0, 0, 0) }, 2.3, 5.8, G0 + t * 2.6, 2.55, { base: c, litShare: 0, seed: n, win: [0, 0, 99, 99] });
        }
      }
    }
    // Flood masts.
    for (const a of [T.a0 + 5, T.a0 + 15, T.a0 + 25]) {
      const p = polar(a, T.quay - 20, G0);
      P.box([p[0] - 0.2, G0, p[2] - 0.2], [p[0] + 0.2, G0 + 22, p[2] + 0.2], pal.craneDark, 'ftlrb', { cell: 0 });
      if (pal.lamp) {
        P.box([p[0] - 1.2, G0 + 22, p[2] - 0.4], [p[0] + 1.2, G0 + 22.8, p[2] + 0.4], pal.lamp, 'ftlrb', { cell: 0, emit: pal.lamp });
        halo([p[0], G0 + 22.4, p[2]], 4, scale(lin(0xfff0d0), 0.18));
        lights.push({ p: [p[0], G0 + 20, p[2]], c: lin(0xfff0d8, 1.6), r: 14 });
      }
    }
    // Ships: a dark hull along the quay, a white deckhouse with lit windows at the stern, a mast light.
    for (const [a0, a1] of [[T.a0 + 1, T.a0 + 13], [T.a0 + 16, T.a0 + 27]] as const) {
      const f0 = frameAt(a0, T.quay + 5);
      const f1 = frameAt(a1, T.quay + 5);
      const len = Math.hypot(f1.p[0] - f0.p[0], f1.p[2] - f0.p[2]);
      const mid = frameAt((a0 + a1) / 2, T.quay + 5);
      // The hull: the side turned to the centre is the frame's front; the ship runs across.
      block(P, pal, { ...mid, p: at(mid, 0, 0, -5) }, len, 8, W0, 4.5, { base: pal.hull, litShare: 0, seed: 1, win: [0, 0, 99, 99] });
      const dh = { ...mid, p: at(mid, len * 0.35, 0, -4) };
      const lit = block(P, pal, dh, 6, 6, W0 + 4.5, 7, { base: pal.deckhouse, litShare: night ? 0.6 : 0, seed: 4000 + a0, win: [0.8, 0.8, 1.4, 1.6] });
      for (const p of lit.slice(0, 4)) reflect.push({ p: [p[0] - mid.n[0] * 1.5, W0, p[2] - mid.n[2] * 1.5], c: scale(pal.windowLit[0] as RGB, 0.2), w: 0.8 });
      // Containers on deck.
      for (let i = 0; i < 6; i++) {
        const c = pal.containers[(i * 5 + Math.round(a0)) % pal.containers.length] as RGB;
        block(P, pal, { ...mid, p: at(mid, -len * 0.42 + i * 3.6, 0, -4) }, 3.0, 6, W0 + 4.5, 2.5 + 2.5 * (i % 2), { base: c, litShare: 0, seed: i, win: [0, 0, 99, 99] });
      }
      if (pal.red) {
        const m = at(dh, 0, W0 + 16, 3);
        P.box([m[0] - 0.1, W0 + 11.5, m[2] - 0.1], [m[0] + 0.1, W0 + 16, m[2] + 0.1], pal.craneDark, 'flrb', { cell: 0 });
        P.box([m[0] - 0.25, W0 + 16, m[2] - 0.25], [m[0] + 0.25, W0 + 16.5, m[2] + 0.25], pal.lamp ?? pal.red, 'ftlrb', { cell: 0, emit: pal.lamp ?? pal.red });
      }
    }
    // Gantry cranes: four legs on the quay, a portal beam, a boom out over the water and a back reach, an A frame, the
    // cab and machinery house, lights along the boom, red lights at the tips.
    for (const a of [T.a0 + 4, T.a0 + 14.5, T.a0 + 24]) {
      const f = frameAt(a, T.quay - 1);
      const legH = 18;
      const span = 9;
      const col = pal.crane;
      const leg = (u: number, v: number): void => {
        const p = at(f, u, 0, v);
        P.box([p[0] - 0.45, G0, p[2] - 0.45], [p[0] + 0.45, G0 + legH, p[2] + 0.45], col, 'ftlrb', { cell: 0 });
      };
      for (const u of [-4, 4]) for (const v of [0, span]) leg(u, v);
      // Portal beams across the legs and along them.
      for (const v of [0, span]) {
        const a0 = at(f, -4.5, 0, v);
        const a1 = at(f, 4.5, 0, v);
        P.quad([a0[0], G0 + legH, a0[2]], [a1[0], G0 + legH, a1[2]], [a1[0], G0 + legH + 1.6, a1[2]], [a0[0], G0 + legH + 1.6, a0[2]], col, f.n, { cell: 0 });
      }
      // The boom: a long girder from the back reach (v = span + 12) out over the water (v = -24), at the portal's top.
      const boom = (v0: number, v1: number, y: number, hgt: number, u: number): void => {
        const p0 = at(f, u, 0, v0);
        const p1 = at(f, u, 0, v1);
        P.quad([p0[0], y, p0[2]], [p1[0], y, p1[2]], [p1[0], y + hgt, p1[2]], [p0[0], y + hgt, p0[2]], col, f.t, { cell: 0 });
        P.quad([p1[0], y, p1[2]], [p0[0], y, p0[2]], [p0[0], y + hgt, p0[2]], [p1[0], y + hgt, p1[2]], scale(col, 0.7), [-f.t[0], 0, -f.t[2]], { cell: 0 });
      };
      for (const u of [-1.8, 1.8]) boom(span + 12, -24, G0 + legH + 1.6, 1.4, u);
      // The A frame over the portal, its stays down to the boom's ends.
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
      // Machinery house on the back reach, the cab under the boom.
      block(P, pal, { ...f, p: at(f, 0, 0, span + 5) }, 5, 5, G0 + legH + 3, 3.2, { base: time === 'day' ? lin(0xd8d8d0) : scale(col, 0.9), litShare: 0, seed: 3 });
      block(P, pal, { ...f, p: at(f, 2.2, 0, -2) }, 2.2, 2.4, G0 + legH - 1.2, 2.2, { base: time === 'day' ? lin(0xd8d8d0) : scale(col, 0.9), litShare: night ? 1 : 0, seed: 5, win: [1.6, 1.0, 2.0, 2.0] });
      if (pal.lamp && pal.red) {
        for (let v = -22; v <= span + 10; v += 8) {
          const p = at(f, 0, G0 + legH + 1.3, v);
          P.box([p[0] - 0.4, p[1], p[2] - 0.4], [p[0] + 0.4, p[1] + 0.25, p[2] + 0.4], pal.lamp, 'fu', { cell: 0, emit: pal.lamp });
          halo(p, 2.0, scale(lin(0xfff0d0), 0.16));
          if (v < 0) reflect.push({ p: [p[0], W0, p[2]], c: lin(0xffe8c8, 0.24), w: 1.2 });
        }
        for (const p of [apex, at(f, 0, G0 + legH + 3.2, -24)]) {
          P.box([p[0] - 0.3, p[1], p[2] - 0.3], [p[0] + 0.3, p[1] + 0.5, p[2] + 0.3], pal.red, 'ftlrb', { cell: 0, emit: pal.red });
          halo([p[0], p[1] + 0.25, p[2]], 1.6, scale(lin(0xff3020), 0.28));
        }
      }
    }
  }

  // ---- The far shore: a dense low city along the water, its lights in the bay.
  for (const [rr, hMin, hSpan, step] of [[SKY.bay.far + 0.5, 3, 9, 2.6], [SKY.bay.far + 5.5, 7, 15, 3.4]] as const) for (let a = SKY.bay.a0 + 1 + (step - 2.6); a < SKY.terminal.a0 + 2; a += step) {
    n++;
    const f = frameAt(a, rr + 1.5 * hashUnit(n, 93));
    const h = hMin + hSpan * hashUnit(n * 3, 94);
    const lit = block(P, pal, f, 3.2, 4, G0, h, { base: pal.far[n % pal.far.length] as RGB, litShare: pal.litShare * 1.3, seed: n, win: [0.6, 0.7, 1.0, 1.4] });
    for (const p of lit.slice(0, 2)) reflect.push({ p: polar(bearingOf(p[0], p[2]).a, SKY.bay.far - 0.5, W0), c: scale(pal.windowLit[n % pal.windowLit.length] as RGB, 0.12), w: 0.7 });
  }

  // ---- A bridge across the bay's west reach: two towers, the deck with its lamps, the main cables as sagging bars.
  {
    const a0 = -62;
    const a1 = -24;
    const r = 70;
    const y = G0 + 11;
    const steps = 16;
    const pts: V3[] = [];
    for (let i = 0; i <= steps; i++) pts.push(polar(a0 + ((a1 - a0) * i) / steps, r, y));
    for (let i = 0; i < steps; i++) {
      const p0 = pts[i] as V3;
      const p1 = pts[i + 1] as V3;
      const nn: V3 = [SKY.c[0] - (p0[0] + p1[0]) / 2, 0, SKY.c[1] - (p0[2] + p1[2]) / 2];
      const l = Math.hypot(nn[0], nn[2]);
      const nrm: V3 = [nn[0] / l, 0, nn[2] / l];
      P.quad([p0[0], y - 1.2, p0[2]], [p1[0], y - 1.2, p1[2]], [p1[0], y, p1[2]], [p0[0], y, p0[2]], pal.bridge, nrm, { cell: 0 });
      if (pal.lamp && i % 2 === 0) {
        P.box([p0[0] - 0.2, y + 1.2, p0[2] - 0.2], [p0[0] + 0.2, y + 1.5, p0[2] + 0.2], pal.lamp, 'ftlrb', { cell: 0, emit: scale(pal.lamp, 0.7) });
        reflect.push({ p: [p0[0] + nrm[0] * 0.5, W0, p0[2] + nrm[2] * 0.5], c: lin(0xffe0b0, 0.16), w: 0.8 });
      }
    }
    const towers = [pts[4] as V3, pts[12] as V3];
    for (const t of towers) {
      P.box([t[0] - 0.7, W0, t[2] - 0.7], [t[0] + 0.7, y + 18, t[2] + 0.7], pal.bridge, 'ftlrb', { cell: 0 });
      if (pal.red) P.box([t[0] - 0.4, y + 18, t[2] - 0.4], [t[0] + 0.4, y + 18.5, t[2] + 0.4], pal.red, 'ftlrb', { cell: 0, emit: pal.red });
    }
    // The main cable: from the deck's ends up over the towers, sagging between them.
    const cable = (i: number): number => {
      const t = i / steps;
      const ta = 4 / steps;
      const tb = 12 / steps;
      if (t <= ta) return y + 18 * (t / ta);
      if (t >= tb) return y + 18 * ((1 - t) / (1 - tb));
      const m = (t - ta) / (tb - ta);
      return y + 3 + 15 * Math.pow(2 * m - 1, 2);
    };
    for (let i = 0; i < steps; i++) {
      const p0 = pts[i] as V3;
      const p1 = pts[i + 1] as V3;
      P.quad([p0[0], cable(i), p0[2]], [p1[0], cable(i + 1), p1[2]], [p1[0], cable(i + 1) + 0.25, p1[2]], [p0[0], cable(i) + 0.25, p0[2]], pal.bridge, [SKY.c[0] - p0[0], 0, SKY.c[1] - p0[2]], { cell: 0 });
    }
  }

  // ---- The island under the bridge's east end: a few low buildings and a lamp.
  for (const [a, r, h] of [[-26.5, 63, 6], [-22.5, 64, 9], [-25, 68, 4]] as const) {
    n++;
    block(P, pal, frameAt(a, r), 5, 5, G0, h, { base: pal.far[n % pal.far.length] as RGB, litShare: pal.litShare, seed: n });
  }

  // ---- The hills on the sky line, all round, with a scatter of lights.
  {
    const { r0, r1 } = SKY.hills;
    const ridge = (a: number): number => {
      const k = (x: number, s: number): number => hashUnit(Math.floor(x), s);
      const sm = (x: number, s: number): number => {
        const i = Math.floor(x);
        const f = x - i;
        const g = f * f * (3 - 2 * f);
        return k(i, s) + (k(i + 1, s) - k(i, s)) * g;
      };
      return 8 + 16 * sm(a / 22 + 40, 95) + 6 * sm(a / 7 + 40, 96);
    };
    for (let a = -180; a < 180; a += 3) {
      const h0 = ridge(a);
      const h1 = ridge(a + 3);
      const am = a + 1.5;
      const nrm: V3 = [-Math.sin(am * DEG), 0.35, Math.cos(am * DEG)];
      P.quad(polar(a, r0, G0), polar(a + 3, r0, G0), polar(a + 3, r1, G0 + h1), polar(a, r1, G0 + h0), pal.hill, nrm, { cell: 0 });
      if (night) {
        for (let i = 0; i < 3; i++) {
          const kk = hashUnit(Math.round(a * 10) + i * 7, 97);
          if (kk > 0.6) continue;
          const t = (i + 0.5) / 3;
          const aa = a + 3 * t;
          const ht = (h0 + (h1 - h0) * t) * (0.2 + 0.6 * hashUnit(Math.round(a * 10) + i, 98));
          const rr = r0 + (r1 - r0) * (ht / Math.max(1, h0));
          const p = polar(aa, Math.min(r1 - 0.1, rr) - 0.2, G0 + ht);
          const c = (pal.windowLit[i % pal.windowLit.length] as RGB);
          P.box([p[0] - 0.25, p[1], p[2] - 0.25], [p[0] + 0.25, p[1] + 0.4, p[2] + 0.25], c, 'flr', { cell: 0, emit: scale(c, 1.2) });
        }
      }
    }
  }

  // ---- Reflections in the bay: soft streaks running from each light toward the centre (the camera stands near it).
  if (night) {
    for (const r of reflect) {
      const b = bearingOf(r.p[0], r.p[2]);
      if (!inBay(b.a)) continue;
      // The streak runs 0.65 of its length toward the centre from the light's foot and must stay over the bay (a light on
      // the near shore has no reflection a viewer on the land side could see).
      const len = Math.min(10 + 0.22 * b.r, (b.r - SKY.bay.near - 0.5) / 0.65);
      if (len < 2) continue;
      const toC: V3 = [-Math.sin(b.a * DEG), 0, Math.cos(b.a * DEG)];
      const t: V3 = [toC[2], 0, -toC[0]];
      const y = W0 + 0.03;
      const hw = r.w / 2;
      const p0: V3 = [r.p[0] + t[0] * hw, y, r.p[2] + t[2] * hw];
      const p1: V3 = [r.p[0] - t[0] * hw, y, r.p[2] - t[2] * hw];
      const p2: V3 = [p1[0] + toC[0] * len, y, p1[2] + toC[2] * len];
      const p3: V3 = [p0[0] + toC[0] * len, y, p0[2] + toC[2] * len];
      // Centred on the light's foot: shift back half a length so the streak runs both ways.
      const back: V3 = [-toC[0] * len * 0.35, 0, -toC[2] * len * 0.35];
      const sh = (p: V3): V3 => [p[0] + back[0], p[1], p[2] + back[2]];
      G.quad(sh(p0), sh(p1), sh(p2), sh(p3), mix(r.c, scale(r.c, 0.8), 0.5));
    }
  }

  return { plain: P.geometry(0, 1), glows: G.geometry(0, 1), triangles: P.triangles + G.pos.length / 9 };
}

/** The ring's time from the region variant (the rooftops have night, dusk and day). */
export const skyTime = (time: string): SkyTime => (time === 'day' ? 'day' : time === 'dusk' ? 'dusk' : 'night');
