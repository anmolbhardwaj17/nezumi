/**
 * P7-252 (Anmol 2026-11-13, "what is this bs background so low quality"): the streets past the arcade's two open ends are
 * real low poly geometry in depth layers, not 128 x 64 painted cards.
 *
 * - East (past the railway girder, x 40 to 51 is the cross street): the gadoshita, a soot brick viaduct running across the
 *   view with yakitori stalls, an izakaya and shuttered arches in its mouths, red lanterns and bare bulbs as lit points, a
 *   street lamp and a drinks machine on the pavement, catenary masts on the deck, and the city past it (blocks with lit
 *   windows, veiled by distance toward the sky).
 * - West (a 6 m street): a row of shops and flats across the street (a shuttered shop, an izakaya, an apartment block with
 *   balconies, a two storey house, an office), a gap of an alley with its own lamp, utility poles with a lamp, drinks
 *   machines, and the taller city behind.
 *
 * Everything is unlit (`MeshBasicMaterial` with vertex colours): the light is baked into the vertex colours here by a tiny
 * painter (`Painter.shade`: an ambient, a sky term, a sun by day and fake point lights with falloff, per vertex on
 * subdivided faces), so the backdrop costs no lights, no bake and no probes, and it never enters the region's bake hash.
 * Lit points (lanterns, bulbs, lamp heads, lit windows, drink machines) are HDR vertex colours over the bloom knee. Far
 * layers are veiled toward the sky horizon by their depth (an atmosphere that does not depend on the camera); at dawn the
 * scene fog swallows them as before. Draws: the west end is one draw (the card it replaces was one; the west half has no
 * draw headroom); the east end is three (the brick, the rest, the additive halos and light spill). Textures: one 128 px
 * brick tile with mips and a 32 px halo (about 0.1 MB together).
 *
 * Local frame of an end: `d` is the depth away from the arcade's end line (x 40 east, x 0 west), `s` runs across the view
 * (right as seen from inside the arcade), `y` up. World x = end + dir * d, z = dir * s (a rotation, never a mirror, so the
 * winding holds). Pure geometry: no scene state, no randomness (hashes).
 */
import * as THREE from 'three';
import { hashUnit } from '../../../render/flicker';
import { Glows, Painter, lin, pmod, scale, type FakeLight, type PaintEnv, type RGB, type V3 } from '../../prefabs/vertexPainter';

export { haloPixels } from '../../prefabs/vertexPainter';
import { SG } from './layout';

export type EndTime = 'night' | 'dawn' | 'day';
export type EndSide = 'east' | 'west';

// ------------------------------------------------------------------------------------------------------------------------
// Textures (sRGB rows bottom to top).

/** A running bond brick tile: 4 bricks by 8 courses (0.9 x 0.6 m), mortar joints, a tone per brick. 128 x 128. */
export function brickTilePixels(seed = 5, w = 128, h = 128): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  const courses = 8;
  const bricks = 4;
  const ch = h / courses;
  const bw = w / bricks;
  for (let y = 0; y < h; y++) {
    const row = Math.floor(y / ch);
    const off = row % 2 === 0 ? 0 : bw / 2;
    for (let x = 0; x < w; x++) {
      const xs = (x + off) % w;
      const col = Math.floor(xs / bw);
      const mortar = y % ch < 2 || xs % bw < 2;
      const k = hashUnit(row * 17 + col * 5, seed);
      const speck = hashUnit(x * 131 + y * 37, seed + 9) * 0.12 - 0.06;
      let r: number;
      let g: number;
      let b: number;
      if (mortar) {
        r = 96;
        g = 92;
        b = 90;
      } else {
        const tone = 0.84 + 0.24 * k + speck;
        const burnt = hashUnit(row * 29 + col * 3, seed + 4) < 0.18 ? 0.62 : 1;
        r = 146 * tone * burnt;
        g = 94 * tone * burnt;
        b = 80 * tone * burnt;
        // A softer face toward each brick's top edge (worn arris).
        if (y % ch === ch - 1) {
          r *= 0.85;
          g *= 0.85;
          b *= 0.85;
        }
      }
      const o = (y * w + x) * 4;
      out[o] = Math.min(255, Math.round(r));
      out[o + 1] = Math.min(255, Math.round(g));
      out[o + 2] = Math.min(255, Math.round(b));
      out[o + 3] = 255;
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------------------------------
// Palettes and light per time.

interface Palette {
  brick: RGB;
  stone: RGB;
  steel: RGB;
  plaster: RGB;
  asphalt: RGB;
  pavement: RGB;
  far: RGB[];
  windowLit: RGB[];
  windowDark: RGB;
  /** Share of far windows lit. */
  litShare: number;
  lantern: RGB | null;
  lanternDark: RGB;
  bulb: RGB | null;
  stallGlow: RGB;
  lampHead: RGB | null;
  vending: RGB;
  shutter: RGB;
  noren: RGB[];
  awning: RGB[];
  aviation: RGB | null;
  wood: RGB;
}

function palette(time: EndTime): Palette {
  if (time === 'day') {
    return {
      brick: lin(0xb0a49c),
      stone: lin(0xc4beb4),
      steel: lin(0x4a5058),
      plaster: lin(0xb8b0a2),
      asphalt: lin(0x4a4c50),
      pavement: lin(0x8a8a86),
      far: [lin(0xb8b4aa), lin(0x9ea4a8), lin(0xc8c2b6), lin(0x8c9298), lin(0xa89a8a)],
      windowLit: [lin(0x8fa8bc), lin(0x7890a6)],
      windowDark: lin(0x3c4a58),
      litShare: 0,
      lantern: null,
      lanternDark: lin(0xa83a2c),
      bulb: null,
      stallGlow: lin(0x000000),
      lampHead: null,
      vending: lin(0xd8e4ec, 1.1),
      shutter: lin(0x9aa2a6),
      noren: [lin(0x2a3a6a), lin(0x8a2a24)],
      awning: [lin(0x8a3028), lin(0x2c4a6a)],
      aviation: null,
      wood: lin(0x6a4a34),
    };
  }
  const dawn = time === 'dawn';
  return {
    brick: lin(dawn ? 0x8a8a90 : 0x8a7e7a),
    stone: lin(dawn ? 0x9a9ca4 : 0x6a6a70),
    steel: lin(0x2a2e34),
    plaster: lin(dawn ? 0x8a8c94 : 0x5e5650),
    asphalt: lin(0x2a2e34),
    pavement: lin(0x4a4c52),
    far: [lin(0x5a6272), lin(0x4a5260), lin(0x626a7a), lin(0x444a56), lin(0x565c6a)],
    windowLit: dawn ? [lin(0xffd8a0, 0.7), lin(0xc8dcff, 0.6)] : [lin(0xffb060, 0.95), lin(0xffc890, 0.8), lin(0xa8c8ff, 0.7), lin(0x8ab0ff, 0.55)],
    windowDark: lin(dawn ? 0x2a3240 : 0x10141c),
    litShare: dawn ? 0.08 : 0.36,
    lantern: dawn ? lin(0xff3a1c, 0.9) : lin(0xff2a10, 2.0),
    lanternDark: lin(0x6a2018),
    bulb: dawn ? lin(0xffd8a0, 1.4) : lin(0xffd0a0, 3.6),
    stallGlow: dawn ? lin(0xffb070, 0.6) : lin(0xffa860, 2.6),
    lampHead: dawn ? lin(0xe8f0ff, 1.0) : lin(0xe8f2ff, 3.0),
    vending: lin(0xe0ecff, dawn ? 0.55 : 0.7),
    shutter: lin(dawn ? 0x8a9298 : 0x4a5056),
    noren: [lin(0x22305a), lin(0x7a2420), lin(0xd8d0c0)],
    awning: [lin(0x7a2820), lin(0x2a3a5a)],
    aviation: dawn ? null : lin(0xff2a1a, 5),
    wood: lin(0x5a4030),
  };
}

function envFor(time: EndTime, lights: FakeLight[], veilColor: number): PaintEnv {
  if (time === 'day') {
    // The morning sun (SHOTENGAI_LOOK day: elevation 58, azimuth 28) on the faces turned toward it, a bright sky.
    return { amb: lin(0x8a96a4, 0.55), sky: lin(0xb8d0e8, 0.55), sun: { dir: [-0.42, 0.85, 0.32], c: lin(0xfff4e4, 0.75) }, lights: [], veil: { color: lin(veilColor), near: 14, far: 90, max: 0.75 } };
  }
  if (time === 'dawn') {
    return { amb: lin(0x8a9ab0, 0.42), sky: lin(0xb8c8dc, 0.4), sun: null, lights, veil: { color: lin(veilColor), near: 14, far: 80, max: 0.7 } };
  }
  return { amb: lin(0x3a4660, 0.24), sky: lin(0x4a5a7a, 0.16), sun: null, lights, veil: { color: lin(veilColor), near: 6, far: 95, max: 0.85 } };
}

/** The sky colour an end's far layers fade toward (the look's horizon, a little darker so the blocks still read). */
const VEIL: Record<EndTime, number> = { night: 0x26324a, dawn: 0x8a9ab0, day: 0xc4d4e2 };

// ------------------------------------------------------------------------------------------------------------------------
// The far city behind either end (both: blocks with window grids and roof clutter, veiled by depth).

function* farCity(P: Painter, pal: Palette, seed: number, rows: Array<{ d0: number; d1: number; hMin: number; hMax: number; sMin: number; sMax: number }>): Generator<void, void, void> {
  let n = 0;
  for (const row of rows) {
    // P7-442: a row at a time in a sliced build (the three rows were 50 to 90 ms in one stretch on a phone).
    if (row !== rows[0]) yield;
    let s = row.sMin;
    while (s < row.sMax) {
      n++;
      const w = 6 + 9 * hashUnit(n * 7 + 1, seed);
      const h = row.hMin + (row.hMax - row.hMin) * hashUnit(n * 13 + 2, seed);
      const d0 = row.d0 + (row.d1 - row.d0) * 0.5 * hashUnit(n * 5 + 3, seed);
      const d1 = d0 + 8 + 6 * hashUnit(n * 3 + 4, seed);
      const body = pal.far[n % pal.far.length] as RGB;
      P.box([d0, 0, s], [d1, h, s + w], body, 'ftlr', { cell: 4, side: scale(body, 0.72), top: scale(body, 0.55) });
      // Windows: a grid on the front face, floors every 3 m.
      const floors = Math.floor((h - 2) / 3);
      const cols = Math.max(1, Math.floor((w - 1.2) / 2.2));
      const gap = (w - cols * 2.2) / 2;
      for (let f = 0; f < floors; f++) {
        for (let c = 0; c < cols; c++) {
          const k = hashUnit(n * 1009 + f * 31 + c * 7, seed + 11);
          const y0 = 1.6 + f * 3;
          const z0 = s + gap + c * 2.2 + 0.4;
          const lit = k < pal.litShare;
          const col = lit ? (pal.windowLit[Math.floor(hashUnit(n * 17 + f * 3 + c, seed + 2) * pal.windowLit.length)] as RGB) : pal.windowDark;
          if (lit) P.quad([d0 - 0.03, y0, z0], [d0 - 0.03, y0, z0 + 1.4], [d0 - 0.03, y0 + 1.5, z0 + 1.4], [d0 - 0.03, y0 + 1.5, z0], col, [-1, 0, 0], { cell: 0, emit: col });
          else P.quad([d0 - 0.03, y0, z0], [d0 - 0.03, y0, z0 + 1.4], [d0 - 0.03, y0 + 1.5, z0 + 1.4], [d0 - 0.03, y0 + 1.5, z0], col, [-1, 0, 0], { cell: 0 });
        }
      }
      // Roof clutter: a water tank, a plant room, a mast with a red light on the tallest.
      const r = hashUnit(n * 23 + 5, seed);
      if (r < 0.4) P.box([d0 + 2, h, s + 1.5], [d0 + 4.2, h + 2.2, s + 3.5], scale(body, 0.8), 'ftlr', { cell: 0 });
      else if (r < 0.7) P.box([d0 + 1, h, s + w * 0.4], [d0 + 5, h + 1.6, s + w * 0.8], scale(body, 0.85), 'ftlr', { cell: 0 });
      if (h > row.hMax - 4 && pal.aviation) {
        P.box([d0 + 3, h, s + w / 2 - 0.1], [d0 + 3.2, h + 4, s + w / 2 + 0.1], scale(body, 0.6), 'flr', { cell: 0 });
        P.box([d0 + 2.95, h + 4, s + w / 2 - 0.22], [d0 + 3.25, h + 4.4, s + w / 2 + 0.22], pal.aviation, 'flr', { cell: 0, emit: pal.aviation });
      }
      s += w + 0.6 + 3 * hashUnit(n * 11 + 6, seed);
    }
  }
}

/** A drinks machine's display: three shelves of bottles and cans (coloured tabs) on its lit panel, at d (just proud). */
function vendingRows(P: Painter, d: number, s: number, y0: number, night: boolean): void {
  const tones = [0xd83a2a, 0x2a6ad8, 0xe8c040, 0x3aa858, 0xf0f0f0, 0x8a3ab8, 0xe87a2a];
  for (let r = 0; r < 3; r++) {
    const y = y0 + 0.08 + r * 0.31;
    P.box([d - 0.012, y - 0.03, s - 0.37], [d, y - 0.015, s + 0.37], lin(0x5a6068), 'f', { cell: 0 });
    for (let i = 0; i < 7; i++) {
      const z = s - 0.33 + i * 0.11;
      const c = lin(tones[(i * 3 + r * 2) % tones.length] as number, night ? 0.55 : 0.8);
      P.quad([d - 0.01, y, z], [d - 0.01, y, z + 0.07], [d - 0.01, y + 0.2, z + 0.07], [d - 0.01, y + 0.2, z], c, [-1, 0, 0], night ? { cell: 0, emit: c } : { cell: 0 });
    }
  }
}

// ------------------------------------------------------------------------------------------------------------------------
// East: the gadoshita viaduct across the cross street.

/** The viaduct's numbers (local frame: d from x 40). */
export const VIADUCT = {
  /** The arch face (the old card stood at d 11). */
  face: 11,
  /** The back of the arch recesses. */
  back: 13.8,
  /** Bay pitch (a pier and an arch), the pier width, the arches' spring and the face's top. */
  bay: 5,
  pier: 1,
  spring: 2.3,
  top: 5.4,
  /** The span across the view (both ways from s 0). */
  half: 32,
  deck: 6.3,
} as const;

type ArchKind = 'yakitori' | 'izakaya' | 'shutter' | 'store';
/** Which stall stands in each arch (by its index from the centre, k = s / bay): the centre one is lit. */
export function archKind(k: number): ArchKind {
  const kinds: ArchKind[] = ['yakitori', 'izakaya', 'shutter', 'yakitori', 'store', 'shutter', 'izakaya'];
  return kinds[pmod(k, kinds.length)] as ArchKind;
}

export interface EndBuild {
  /** Main unlit vertex coloured geometry (world space). */
  plain: THREE.BufferGeometry;
  /** The brick geometry (world space), drawn with the brick tile; null when the end has none. */
  brick: THREE.BufferGeometry | null;
  /** Additive halos and light pools; null when the end has none. */
  glows: THREE.BufferGeometry | null;
  triangles: number;
}

function* buildEast(time: EndTime): Generator<void, EndBuild, void> {
  const V = VIADUCT;
  const pal = palette(time);
  const night = time !== 'day';
  const R = (V.bay - V.pier) / 2;
  const glows = new Glows();
  // The fake lights: a bulb in every lit arch, the street lamp and the drinks machine on the pavement.
  const lights: FakeLight[] = [];
  const arches: Array<{ k: number; c: number; kind: ArchKind }> = [];
  for (let k = -Math.ceil(V.half / V.bay); k <= Math.ceil(V.half / V.bay); k++) arches.push({ k, c: k * V.bay, kind: archKind(k) });
  const lamps: Array<[number, number]> = [[9.4, -7.5], [9.4, 12.5]];
  if (night) {
    const g = time === 'dawn' ? 0.35 : 1;
    for (const a of arches) {
      if (a.kind === 'yakitori' || a.kind === 'izakaya') {
        lights.push({ p: [12.3, 2.5, a.c], c: lin(0xffb070, 3.0 * g), r: 1.6 });
        // The spill out of the mouth onto the pavement and the arch ring.
        lights.push({ p: [10.4, 1.4, a.c], c: lin(0xff9a58, 1.3 * g), r: 1.4 });
      } else if (a.kind === 'shutter') lights.push({ p: [10.8, 2.7, a.c], c: lin(0xdce8ff, 0.6 * g), r: 0.9 });
    }
    for (const [d, s] of lamps) lights.push({ p: [d, 4.9, s], c: lin(0xdce8ff, 2.2 * g), r: 3.2 });
    lights.push({ p: [10.1, 1.0, -V.bay * 1.5], c: lin(0xd8e8ff, 1.2 * g), r: 1.2 });
  }
  const env = envFor(time, lights, VEIL[time]);
  const B = new Painter(env, [0.9, 0.6], 31);
  const P = new Painter(env, null, 37);

  // ---- The brick: piers, spandrels, the arch rings (proud by 4 cm), the vaults and the pier cheeks, the parapet wall.
  const brick = pal.brick;
  const ring = scale(pal.brick, 0.82);
  for (const a of arches) {
    const s0 = a.c - R;
    const s1 = a.c + R;
    // The pier to the right of this arch.
    B.quad([V.face, 0, s1], [V.face, 0, s1 + V.pier], [V.face, V.top, s1 + V.pier], [V.face, V.top, s1], brick, [-1, 0, 0], { cell: 0.45, grime: 0.45 });
    // The spandrel over the arch: strips from the intrados up to the top.
    const N = 14;
    for (let i = 0; i < N; i++) {
      const t0 = Math.PI - (i / N) * Math.PI;
      const t1 = Math.PI - ((i + 1) / N) * Math.PI;
      const p0: V3 = [V.face, V.spring + R * Math.sin(t0), a.c + R * Math.cos(t0)];
      const p1: V3 = [V.face, V.spring + R * Math.sin(t1), a.c + R * Math.cos(t1)];
      B.quad(p0, p1, [V.face, V.top, p1[2]], [V.face, V.top, p0[2]], brick, [-1, 0, 0], { cell: 0.45, grime: 0.45 });
      // The vault (intrados) running back to the recess wall.
      const n: V3 = [0, -Math.sin((t0 + t1) / 2), -Math.cos((t0 + t1) / 2)];
      B.quad(p0, [V.back, p0[1], p0[2]], [V.back, p1[1], p1[2]], p1, scale(brick, 0.9), n, { cell: 0.5 });
      // The ring: an annulus 0.34 m wide, 4 cm proud of the face.
      const q0: V3 = [V.face - 0.04, V.spring + (R + 0.34) * Math.sin(t0), a.c + (R + 0.34) * Math.cos(t0)];
      const q1: V3 = [V.face - 0.04, V.spring + (R + 0.34) * Math.sin(t1), a.c + (R + 0.34) * Math.cos(t1)];
      B.quad([V.face - 0.04, p0[1], p0[2]], [V.face - 0.04, p1[1], p1[2]], q1, q0, ring, [-1, 0, 0], { cell: 0 });
      // The ring's soffit (its 4 cm return into the face).
      B.quad([V.face - 0.04, p0[1], p0[2]], [V.face, p0[1], p0[2]], [V.face, p1[1], p1[2]], [V.face - 0.04, p1[1], p1[2]], ring, n, { cell: 0 });
    }
    // The pier cheeks inside the recess (below the spring).
    B.quad([V.face, 0, s0], [V.back, 0, s0], [V.back, V.spring, s0], [V.face, V.spring, s0], scale(brick, 0.85), [0, 0, 1], { cell: 0.5 });
    B.quad([V.back, 0, s1], [V.face, 0, s1], [V.face, V.spring, s1], [V.back, V.spring, s1], scale(brick, 0.85), [0, 0, -1], { cell: 0.5 });
    yield; // P7-442: an arch at a time (the brick was one 20 to 30 ms stretch in Node, 90 ms on a phone)
  }
  // The parapet wall over the cornice (brick, behind the steel deck edge).
  B.quad([V.face + 0.1, V.top + 0.2, -V.half], [V.face + 0.1, V.top + 0.2, V.half], [V.face + 0.1, V.deck + 0.55, V.half], [V.face + 0.1, V.deck + 0.55, -V.half], scale(brick, 0.8), [-1, 0, 0], { cell: 1.2, grime: 0.5 });

  yield;
  // ---- Stone: the impost course at the spring, the cornice, keystones.
  for (const a of arches) {
    const s1 = a.c + R;
    P.box([V.face - 0.07, V.spring - 0.12, s1 - 0.12], [V.face, V.spring + 0.02, s1 + V.pier + 0.12], pal.stone, 'ftu', { cell: 0 });
    B.box([V.face - 0.07, V.spring + R - 0.02, a.c - 0.15], [V.face - 0.04, V.spring + R + 0.33, a.c + 0.15], scale(ring, 1.25), 'flr', { cell: 0 });
    // A plinth course at the foot of each pier (stained by the street).
    P.box([V.face - 0.05, 0, s1 - 0.04], [V.face, 0.42, s1 + V.pier + 0.04], scale(pal.stone, 0.62), 'ftlr', { cell: 0, grime: 0.6 });
  }
  P.box([V.face - 0.16, V.top, -V.half], [V.face + 0.1, V.top + 0.2, V.half], pal.stone, 'ftu', { cell: 1.0, grime: 0.4 });

  yield;
  // ---- The steel deck edge, the parapet rail, the catenary masts.
  P.box([V.face - 0.1, V.deck - 0.5, -V.half], [V.face + 0.1, V.deck, V.half], pal.steel, 'ftu', { cell: 2 });
  for (let s = -V.half; s < V.half; s += 1.2) P.box([V.face - 0.06, V.deck, s], [V.face - 0.02, V.deck + 0.75, s + 0.05], pal.steel, 'flr', { cell: 0 });
  P.box([V.face - 0.07, V.deck + 0.72, -V.half], [V.face - 0.01, V.deck + 0.78, V.half], pal.steel, 'ftu', { cell: 0 });
  for (let s = -30; s <= 30; s += 15) {
    P.box([V.face + 0.6, V.deck, s - 0.12], [V.face + 0.84, V.deck + 4.6, s + 0.12], scale(pal.steel, 1.2), 'flr', { cell: 0 });
    P.box([V.face + 0.55, V.deck + 3.9, s - 0.1], [V.face + 3.2, V.deck + 4.1, s + 0.1], scale(pal.steel, 1.2), 'ftu', { cell: 0 });
    P.box([V.face + 0.55, V.deck + 3.3, s - 0.03], [V.face + 2.6, V.deck + 3.36, s + 0.03], scale(pal.steel, 1.2), 'ftu', { cell: 0 });
  }
  // The overhead wires: thin, slightly sagging bars between the masts (two contact wires and a messenger).
  for (const [y, dd] of [[V.deck + 3.86, 1.6], [V.deck + 3.3, 2.4], [V.deck + 3.86, 2.9]] as const) {
    for (let s = -30; s < 30; s += 3) {
      const sag = (t: number): number => 0.18 * (1 - Math.pow(((((t + 30) % 15) / 15) * 2 - 1), 2));
      P.quad([V.face + dd, y - sag(s), s], [V.face + dd, y - sag(s + 3), s + 3], [V.face + dd, y - sag(s + 3) + 0.035, s + 3], [V.face + dd, y - sag(s) + 0.035, s], scale(pal.steel, 0.7), [-1, 0, 0], { cell: 0 });
    }
  }

  yield;
  // ---- The pavement along the viaduct and the street beyond the drawn asphalt.
  P.box([V.face - 1.4, 0, -V.half], [V.face + 0.01, 0.14, V.half], pal.pavement, 'ft', { cell: 0.7 });
  const F = SG.wall + 8;
  for (const sg of [-1, 1] as const) P.quad([0.3, -0.004, sg * F], [V.face - 1.4, -0.004, sg * F], [V.face - 1.4, -0.004, sg * V.half], [0.3, -0.004, sg * V.half], pal.asphalt, [0, 1, 0], { cell: 1.2 });

  yield;
  // ---- What stands in each arch mouth.
  for (const a of arches) {
    yield;
    const c = a.c;
    const w = 2 * R;
    // The recess back wall, its floor.
    const backCol = a.kind === 'yakitori' || a.kind === 'izakaya' ? pal.plaster : scale(pal.plaster, 0.6);
    P.quad([V.back, 0, c - R], [V.back, 0, c + R], [V.back, V.spring, c + R], [V.back, V.spring, c - R], backCol, [-1, 0, 0], { cell: 0.4, grime: 0.3 });
    for (let i = 0; i < 12; i++) {
      const t0 = Math.PI - (i / 12) * Math.PI;
      const t1 = Math.PI - ((i + 1) / 12) * Math.PI;
      const cc: V3 = [V.back, V.spring, c];
      const p0: V3 = [V.back, V.spring + R * Math.sin(t0), c + R * Math.cos(t0)];
      const p1: V3 = [V.back, V.spring + R * Math.sin(t1), c + R * Math.cos(t1)];
      P.tri(cc, p0, p1, P.shade(backCol, cc, [-1, 0, 0]), P.shade(backCol, p0, [-1, 0, 0]), P.shade(backCol, p1, [-1, 0, 0]), [-1, 0, 0]);
    }
    P.quad([V.face, 0.141, c - R], [V.face, 0.141, c + R], [V.back, 0.141, c + R], [V.back, 0.141, c - R], scale(pal.pavement, 0.7), [0, 1, 0], { cell: 0.5 });
    if (a.kind === 'shutter') {
      // A roll shutter across the mouth under a plastered infill with a vent, a box lamp over it.
      for (let y = 0; y < V.spring + 0.2; y += 0.1) {
        const k = Math.round(y * 10) % 2 === 0 ? 1 : 0.82;
        P.quad([V.face + 0.3, y, c - R], [V.face + 0.3, y, c + R], [V.face + 0.3, y + 0.1, c + R], [V.face + 0.3, y + 0.1, c - R], scale(pal.shutter, k), [-1, 0, 0], { cell: 0.5 });
      }
      P.box([V.face + 0.22, V.spring + 0.2, c - R], [V.face + 0.3, V.spring + 0.48, c + R], scale(pal.shutter, 0.6), 'ft', { cell: 0.5 });
      P.quad([V.face + 0.35, V.spring + 0.48, c - R], [V.face + 0.35, V.spring + 0.48, c + R], [V.face + 0.35, V.spring + R, c + R], [V.face + 0.35, V.spring + R, c - R], scale(pal.plaster, 0.75), [-1, 0, 0], { cell: 0.4, grime: 0.5 });
      P.box([V.face + 0.15, V.spring + 0.9, c - 0.4], [V.face + 0.35, V.spring + 1.2, c + 0.4], scale(pal.steel, 1.4), 'ftlr', { cell: 0 });
      if (night) {
        const head = lin(0xdce8ff, time === 'dawn' ? 0.8 : 2.2);
        P.box([V.face + 0.05, V.spring + 0.6, c - 0.15], [V.face + 0.2, V.spring + 0.7, c + 0.15], head, 'fu', { cell: 0, emit: head });
        glows.halo([V.face, V.spring + 0.62, c], 0.6, lin(0xc8dcff, time === 'dawn' ? 0.1 : 0.35));
      }
      continue;
    }
    if (a.kind === 'store') {
      // A dark storeroom: stacked crates and a bicycle's black frame against a dim back wall.
      for (const [dd, y, ss, sx] of [[12.8, 0.14, -1.2, 0.9], [12.8, 0.6, -1.15, 0.8], [13.1, 0.14, 0.6, 1.0], [12.4, 0.14, 1.3, 0.5]] as const) P.box([dd, y, c + ss - sx / 2], [dd + 0.5, y + 0.46, c + ss + sx / 2], scale(pal.wood, 0.7), 'ftlr', { cell: 0 });
      continue;
    }
    const izakaya = a.kind === 'izakaya';
    // The front: an izakaya closes its mouth with a glazed sliding front (lit glass panes in a wood frame); a yakitori stall
    // stands open under a short awning with noren and a counter.
    if (izakaya) {
      const glass = night ? lin(0xffb070, time === 'dawn' ? 0.45 : 0.85) : lin(0x8a9aa6);
      for (let i = 0; i < 4; i++) {
        const z0 = c - R + 0.1 + i * ((w - 0.2) / 4);
        const z1 = z0 + (w - 0.2) / 4;
        P.box([V.face + 0.4, 0.14, z0], [V.face + 0.46, 2.1, z1], pal.wood, 'ftlr', { cell: 0 });
        P.quad([V.face + 0.39, 0.6, z0 + 0.08], [V.face + 0.39, 0.6, z1 - 0.08], [V.face + 0.39, 1.95, z1 - 0.08], [V.face + 0.39, 1.95, z0 + 0.08], glass, [-1, 0, 0], night ? { cell: 0, emit: glass } : { cell: 0 });
        for (const y of [1.05, 1.5]) P.box([V.face + 0.36, y, z0 + 0.08], [V.face + 0.39, y + 0.035, z1 - 0.08], pal.wood, 'f', { cell: 0 });
        P.box([V.face + 0.36, 0.6, (z0 + z1) / 2 - 0.018], [V.face + 0.39, 1.95, (z0 + z1) / 2 + 0.018], pal.wood, 'f', { cell: 0 });
      }
      P.quad([V.face + 0.42, 2.1, c - R], [V.face + 0.42, 2.1, c + R], [V.face + 0.42, V.spring + R, c + R], [V.face + 0.42, V.spring + R, c - R], scale(pal.wood, 0.8), [-1, 0, 0], { cell: 0.4 });
      // A lit box sign over the door (blank: no lettering out here) and a pair of lanterns either side.
      const sign = night ? lin(0xf4ecdc, time === 'dawn' ? 0.5 : 0.75) : lin(0xe8e0d0);
      P.box([V.face + 0.2, 2.3, c - 0.7], [V.face + 0.4, 2.75, c + 0.7], sign, 'flr', night ? { cell: 0, emit: sign } : { cell: 0 });
    } else {
      // The counter and the stools out on the pavement, the grill's glow, bottles on a back shelf.
      P.box([V.face + 0.2, 0.14, c - R + 0.25], [V.face + 0.7, 1.0, c + R - 0.25], pal.wood, 'ftlr', { cell: 0.4, top: scale(pal.wood, 1.3) });
      P.box([V.face + 0.15, 1.0, c - R + 0.2], [V.face + 0.75, 1.05, c + R - 0.2], scale(pal.wood, 1.5), 'ftlr', { cell: 0.4 });
      for (let i = 0; i < 4; i++) P.lathe(V.face - 0.3, c - 1.2 + i * 0.8, [[0.14, 0.03], [0.62, 0.03], [0.62, 0.17], [0.68, 0.17]], scale(pal.steel, 1.3), 6, { cap: true });
      P.box([V.back - 0.3, 1.3, c - 1.4], [V.back - 0.05, 1.34, c + 1.4], pal.wood, 'ft', { cell: 0 });
      for (let i = 0; i < 9; i++) {
        const z = c - 1.3 + i * 0.32;
        const tone = [lin(0x2a5a3a), lin(0x6a4a20), lin(0xb8b0a0), lin(0x3a3a6a)][i % 4] as RGB;
        P.lathe(V.back - 0.18, z, [[1.34, 0.04], [1.52, 0.04], [1.58, 0.015], [1.64, 0.015]], tone, 5);
      }
      if (night) {
        const grill = lin(0xff7a3a, time === 'dawn' ? 0.6 : 2.0);
        P.box([V.face + 0.75, 0.9, c - 0.8], [V.face + 1.1, 1.0, c + 0.2], grill, 'ft', { cell: 0, emit: grill });
        glows.halo([V.face + 0.6, 1.25, c - 0.3], 0.7, lin(0xff9050, time === 'dawn' ? 0.08 : 0.22));
      }
      // The awning (a sloped tarp) and the noren hanging from its edge.
      const aw = pal.awning[pmod(a.k + 4, pal.awning.length)] as RGB;
      P.quad([V.face - 0.75, 2.25, c - R + 0.1], [V.face - 0.75, 2.25, c + R - 0.1], [V.face + 0.05, 2.75, c + R - 0.1], [V.face + 0.05, 2.75, c - R + 0.1], aw, [-0.53, 0.85, 0], { cell: 0.4 });
      P.quad([V.face + 0.05, 2.75, c - R + 0.1], [V.face + 0.05, 2.75, c + R - 0.1], [V.face - 0.75, 2.25, c + R - 0.1], [V.face - 0.75, 2.25, c - R + 0.1], scale(aw, 0.9), [0.53, -0.85, 0], { cell: 0.4 });
      const nor = pal.noren[pmod(a.k + 6, pal.noren.length)] as RGB;
      const strips = 5;
      const sw = (w - 0.6) / strips;
      for (let i = 0; i < strips; i++) {
        const z0 = c - R + 0.3 + i * sw + 0.02;
        P.quad([V.face - 0.74, 1.72, z0], [V.face - 0.74, 1.72, z0 + sw - 0.04], [V.face - 0.74, 2.25, z0 + sw - 0.04], [V.face - 0.74, 2.25, z0], nor, [-1, 0, 0], { cell: 0 });
      }
    }
    // Two red lanterns (akachochin) hung either side of the mouth, bulb inside.
    for (const sz of [-1, 1] as const) {
      const ld = V.face - (izakaya ? 0.12 : 0.6);
      const ls = c + sz * (R - (izakaya ? 0.35 : 0.3));
      const ly = izakaya ? 1.85 : 1.72;
      const hot = pal.lantern;
      const rings: Array<[number, number]> = [[ly, 0.07], [ly + 0.06, 0.15], [ly + 0.18, 0.18], [ly + 0.32, 0.15], [ly + 0.4, 0.07]];
      if (hot) P.lathe(ld, ls, rings, pal.lanternDark, 8, { emit: [scale(hot, 0.55), scale(hot, 0.95), scale(hot, 0.95), scale(hot, 0.55)] });
      else P.lathe(ld, ls, rings, pal.lanternDark, 8);
      P.lathe(ld, ls, [[ly - 0.04, 0.06], [ly, 0.06]], scale(pal.steel, 0.6), 6);
      P.lathe(ld, ls, [[ly + 0.4, 0.06], [ly + 0.45, 0.06]], scale(pal.steel, 0.6), 6, { cap: true });
      if (hot) glows.halo([ld - 0.2, ly + 0.2, ls], 0.55, scale(lin(0xff5030), time === 'dawn' ? 0.12 : 0.42));
    }
    // A bare bulb under the vault, its light spilled onto the pavement.
    if (pal.bulb) {
      P.lathe(12.0, c, [[2.95, 0.0], [3.02, 0.06], [3.12, 0.06], [3.18, 0.0]], pal.bulb, 6, { emit: [pal.bulb, pal.bulb, pal.bulb] });
      P.box([11.99, 3.18, c - 0.01], [12.01, V.spring + R - 0.05, c + 0.01], pal.steel, 'f', { cell: 0 });
      glows.halo([11.8, 3.08, c], 0.7, scale(lin(0xffc080), time === 'dawn' ? 0.1 : 0.4));
      glows.pool(V.face - 3.4, V.face - 0.2, c - R - 0.2, c + R + 0.2, 0.012, scale(lin(0xff9a58), time === 'dawn' ? 0.04 : 0.16));
    }
  }

  yield;
  // ---- Out on the pavement: two street lamps (cool LED heads), a drinks machine against a pier, bollards.
  for (const [d, s] of lamps) {
    P.lathe(d, s, [[0, 0.09], [0.4, 0.08], [5.0, 0.06]], scale(pal.steel, 1.6), 8, { cap: true });
    P.box([d - 0.04, 4.95, s - 0.04], [d + 0.9, 5.03, s + 0.04], scale(pal.steel, 1.6), 'ftu', { cell: 0 });
    if (pal.lampHead) {
      P.box([d - 0.25, 4.88, s - 0.12], [d + 0.15, 4.95, s + 0.12], pal.lampHead, 'fu', { cell: 0, emit: pal.lampHead });
      glows.halo([d - 0.3, 4.9, s], 1.1, lin(0xc8dcff, time === 'dawn' ? 0.12 : 0.32));
      glows.pool(d - 2.4, d + 1.6, s - 2.0, s + 2.0, 0.015, lin(0xb8ccff, time === 'dawn' ? 0.03 : 0.07));
    }
  }
  {
    const s = -V.bay * 1.5;
    P.box([V.face - 0.75, 0.14, s - 0.48], [V.face - 0.05, 1.95, s + 0.48], lin(0xc8ccd0), 'ftlr', { cell: 0 });
    P.quad([V.face - 0.76, 0.85, s - 0.4], [V.face - 0.76, 0.85, s + 0.4], [V.face - 0.76, 1.85, s + 0.4], [V.face - 0.76, 1.85, s - 0.4], pal.vending, [-1, 0, 0], { cell: 0, emit: pal.vending });
    vendingRows(P, V.face - 0.765, s, 0.85, night);
    P.box([V.face - 0.78, 0.3, s - 0.3], [V.face - 0.76, 0.55, s + 0.3], lin(0x1a1e24), 'f', { cell: 0 });
    if (night) glows.halo([V.face - 0.85, 1.35, s], 0.9, lin(0xc8dcff, time === 'dawn' ? 0.08 : 0.22));
  }
  for (let s = -12; s <= 12; s += 3) if (Math.abs(s) > 4) P.lathe(V.face - 1.6, s + 0.5, [[0.14, 0.06], [0.85, 0.06], [0.9, 0.04]], lin(night ? 0x6a6e74 : 0xb4b8bc), 6, { cap: true });

  yield;
  // ---- The city past the viaduct (over its deck), in three rows.
  yield* farCity(P, pal, 61, [
    { d0: 22, d1: 30, hMin: 8, hMax: 14, sMin: -70, sMax: 70 },
    { d0: 40, d1: 52, hMin: 11, hMax: 22, sMin: -90, sMax: 90 },
    { d0: 66, d1: 80, hMin: 16, hMax: 30, sMin: -120, sMax: 120 },
  ]);

  yield;
  const plain = P.geometry(SG.x1, 1);
  yield;
  const out: EndBuild = {
    plain,
    brick: B.geometry(SG.x1, 1),
    glows: glows.pos.length > 0 ? glows.geometry(SG.x1, 1) : null,
    triangles: P.triangles + B.triangles + glows.pos.length / 9,
  };
  return out;
}

// ------------------------------------------------------------------------------------------------------------------------
// West: the street across the arcade's west mouth.

/** The west street's numbers (local frame: d from x 0, looking -x). */
export const WEST = {
  /** The building fronts across the street (the old card stood at d 6). */
  face: 6.4,
  /** Utility poles at the street's far kerb. */
  poles: [-10.5, 9.5] as readonly number[],
} as const;

function* buildWest(time: EndTime): Generator<void, EndBuild, void> {
  const pal = palette(time);
  const night = time !== 'day';
  const D = WEST.face;
  const lights: FakeLight[] = [];
  const g = time === 'dawn' ? 0.35 : 1;
  if (night) {
    for (const s of WEST.poles) lights.push({ p: [D - 0.9, 5.2, s + 0.7], c: lin(0xdce8ff, 2.4 * g), r: 3.0 });
    lights.push({ p: [D - 0.3, 2.2, -3.0], c: lin(0xffb070, 2.2 * g), r: 1.4 });
    lights.push({ p: [D - 0.3, 0.3, -15.5], c: lin(0xffc890, 1.0 * g), r: 1.2 });
    lights.push({ p: [D - 0.4, 1.0, 6.4], c: lin(0xd8e8ff, 1.4 * g), r: 1.4 });
    lights.push({ p: [D + 4.0, 3.0, -8.2], c: lin(0xffc890, 1.6 * g), r: 1.4 });
    // P7-305 attempt 2 (the opening's dolly looks straight at block B): the red sign's glow on the wall round it, and the
    // lobby's cool light spilling out of its door, so the ground floor is not one flat dark wall.
    lights.push({ p: [D - 0.5, 2.5, 0.5], c: lin(0xff5a3c, 1.5 * g), r: 1.5 });
    lights.push({ p: [D - 0.6, 1.2, 2.3], c: lin(0xcfe0ff, 1.3 * g), r: 1.5 });
  }
  const env = envFor(time, lights, VEIL[time]);
  const P = new Painter(env, null, 43);

  // A building front: a body box, floor bands, window bays (frames, sills, lit or dark glass), optional balconies.
  const building = (s0: number, s1: number, h: number, body: RGB, o: { floors?: number; balcony?: boolean; groundH?: number; seed: number; lit?: number }): void => {
    const groundH = o.groundH ?? 3.0;
    P.box([D, 0, s0], [D + 12, h, s1], body, 'ftlr', { cell: 0.45, sideCell: 2, grime: 0.75, side: scale(body, 0.7), top: scale(body, 0.5) });
    // Parapet coping.
    P.box([D - 0.08, h, s0 - 0.05], [D + 0.25, h + 0.25, s1 + 0.05], scale(body, 0.8), 'ftlr', { cell: 0 });
    const floors = o.floors ?? Math.floor((h - groundH) / 2.9);
    const w = s1 - s0;
    const bays = Math.max(1, Math.floor(w / 2.6));
    const pitch = w / bays;
    for (let f = 0; f < floors; f++) {
      const y = groundH + f * 2.9;
      // A floor band (slab edge).
      P.box([D - 0.06, y - 0.12, s0], [D, y + 0.06, s1], scale(body, 0.78), 'ftu', { cell: 0 });
      for (let b = 0; b < bays; b++) {
        const z0 = s0 + b * pitch + pitch * 0.18;
        const z1 = s0 + (b + 1) * pitch - pitch * 0.18;
        const k = hashUnit(o.seed * 97 + f * 13 + b * 5, 71);
        const lit = night && k < (time === 'dawn' ? 0.12 : (o.lit ?? 0.42));
        const warm = hashUnit(o.seed * 41 + f * 7 + b, 72) < 0.72;
        let glass: RGB = time === 'day' ? (pal.windowLit[(f + b) % 2] as RGB) : pal.windowDark;
        if (lit) glass = warm ? lin(0xffb468, time === 'dawn' ? 0.6 : 0.9) : lin(0xa8c8ff, time === 'dawn' ? 0.5 : 0.7);
        const y0 = y + 0.75;
        const y1 = y + 2.15;
        // Recessed glass, its frame, a sill; a lit room behind half drawn curtains (a darker band at the top).
        P.quad([D - 0.005, y0, z0], [D - 0.005, y0, z1], [D - 0.005, y1, z1], [D - 0.005, y1, z0], glass, [-1, 0, 0], lit ? { cell: 0, emit: glass } : { cell: 0 });
        if (lit && hashUnit(o.seed * 7 + f + b * 3, 73) < 0.6) {
          const cur = scale(glass, 0.45);
          P.quad([D - 0.008, y1 - 0.5, z0], [D - 0.008, y1 - 0.5, z1], [D - 0.008, y1, z1], [D - 0.008, y1, z0], cur, [-1, 0, 0], { cell: 0, emit: cur });
        }
        const fr = scale(body, 0.55);
        P.box([D - 0.05, y0 - 0.05, z0 - 0.05], [D, y0, z1 + 0.05], fr, 'ft', { cell: 0 });
        P.box([D - 0.05, y1, z0 - 0.05], [D, y1 + 0.05, z1 + 0.05], fr, 'fu', { cell: 0 });
        P.box([D - 0.05, y0, z0 - 0.05], [D, y1, z0], fr, 'fr', { cell: 0 });
        P.box([D - 0.05, y0, z1], [D, y1, z1 + 0.05], fr, 'fl', { cell: 0 });
        P.box([D - 0.05, y0, (z0 + z1) / 2 - 0.02], [D - 0.01, y1, (z0 + z1) / 2 + 0.02], fr, 'f', { cell: 0 });
        P.box([D - 0.14, y0 - 0.1, z0 - 0.1], [D, y0 - 0.04, z1 + 0.1], scale(body, 1.1), 'ftu', { cell: 0 });
        if (o.balcony) {
          // A balcony slab with a railing of bars and a laundry pole.
          P.box([D - 1.0, y - 0.02, z0 - 0.3], [D, y + 0.1, z1 + 0.3], scale(body, 0.85), 'ftu', { cell: 0 });
          P.box([D - 1.0, y + 0.9, z0 - 0.3], [D - 0.94, y + 0.96, z1 + 0.3], scale(pal.steel, 1.6), 'ftu', { cell: 0 });
          for (let z = z0 - 0.25; z <= z1 + 0.25; z += 0.14) P.box([D - 0.99, y + 0.1, z], [D - 0.96, y + 0.9, z + 0.025], scale(pal.steel, 1.6), 'f', { cell: 0 });
          P.box([D - 0.7, y + 1.75, z0 - 0.2], [D - 0.67, y + 1.78, z1 + 0.2], scale(pal.steel, 1.3), 'fu', { cell: 0 });
          // An air conditioner's outdoor unit on the balcony floor, in some.
          if (k > 0.6) P.box([D - 0.8, y + 0.1, z0], [D - 0.5, y + 0.66, z0 + 0.75], lin(time === 'day' ? 0xc8c8c0 : 0x7a7e80), 'ftlr', { cell: 0 });
        } else if (k > 0.7) {
          // An outdoor unit on a bracket under the window.
          P.box([D - 0.32, y + 0.12, z0 + 0.1], [D - 0.02, y + 0.66, z0 + 0.85], lin(time === 'day' ? 0xc8c8c0 : 0x7a7e80), 'ftlru', { cell: 0 });
        }
      }
    }
    // A downpipe at one end.
    P.box([D - 0.12, 0, s1 - 0.25], [D - 0.04, h, s1 - 0.17], scale(body, 0.6), 'flr', { cell: 0 });
  };

  yield;
  // A: a three storey shop house with a closed shutter, light under it, and a lit fascia.
  {
    const s0 = -24;
    const s1 = -9.2;
    const body = time === 'day' ? lin(0xa8a094) : lin(0x6a6c70);
    building(s0, s1, 9.4, body, { seed: 1 });
    for (let y = 0; y < 2.5; y += 0.1) P.quad([D - 0.08, y, s0 + 1], [D - 0.08, y, s1 - 1], [D - 0.08, y + 0.1, s1 - 1], [D - 0.08, y + 0.1, s0 + 1], scale(pal.shutter, Math.round(y * 10) % 2 === 0 ? 1 : 0.84), [-1, 0, 0], { cell: 0.8 });
    P.box([D - 0.1, 2.5, s0 + 0.9], [D, 2.85, s1 - 0.9], scale(body, 0.6), 'ftu', { cell: 0 });
    const fascia = night ? lin(0xe8eef4, time === 'dawn' ? 0.5 : 0.8) : lin(0xd8d4c8);
    P.box([D - 0.25, 2.9, s0 + 1.4], [D - 0.1, 3.0 + 0.55, s1 - 1.4], fascia, 'flr', night ? { cell: 0, emit: fascia } : { cell: 0 });
    if (night) {
      const gap = lin(0xffc890, time === 'dawn' ? 0.5 : 1.2);
      P.quad([D - 0.09, 0.0, s0 + 4], [D - 0.09, 0.0, s0 + 9], [D - 0.09, 0.05, s0 + 9], [D - 0.09, 0.05, s0 + 4], gap, [-1, 0, 0], { cell: 0, emit: gap });
    }
  }
  yield;
  // The alley gap (s -9.2 to -7.4): dark walls, a lamp over a side door deep inside.
  {
    P.quad([D + 9, 0, -9.2], [D + 9, 0, -7.4], [D + 9, 8, -7.4], [D + 9, 8, -9.2], scale(pal.plaster, 0.6), [-1, 0, 0], { cell: 0.5, grime: 0.4 });
    P.quad([D, 0, -9.2], [D, 0, -7.4], [D + 9, 0, -7.4], [D + 9, 0, -9.2], scale(pal.asphalt, 1.2), [0, 1, 0], { cell: 0.5 });
    P.quad([D + 9, 0, -7.4], [D, 0, -7.4], [D, 9.4, -7.4], [D + 9, 9.4, -7.4], scale(pal.plaster, 0.55), [0, 0, -1], { cell: 0.6, grime: 0.5 });
    P.quad([D, 0, -9.2], [D + 9, 0, -9.2], [D + 9, 9.4, -9.2], [D, 9.4, -9.2], scale(pal.plaster, 0.55), [0, 0, 1], { cell: 0.6, grime: 0.5 });
    if (night) {
      const bulb = lin(0xffd8a0, time === 'dawn' ? 1.5 : 4);
      P.box([D + 4.0, 3.0, -7.55], [D + 4.2, 3.15, -7.4], bulb, 'fu', { cell: 0, emit: bulb });
    }
    P.box([D + 2.0, 0, -9.15], [D + 2.6, 0.8, -8.6], lin(0x2a3a4a), 'ftlr', { cell: 0 });
    P.box([D + 5.5, 0, -9.15], [D + 6.1, 0.9, -8.5], scale(pal.wood, 0.8), 'ftlr', { cell: 0 });
  }
  yield;
  // B: a four storey apartment block with balconies; an izakaya at its foot with a lit glazed front and two lanterns.
  {
    const s0 = -7.4;
    const s1 = 3.8;
    const body = time === 'day' ? lin(0xc8bca8) : lin(0x78726a);
    // P7-305 attempt 2: more of its flats lit (the opening's dolly holds on this block for its first seconds).
    building(s0, s1, 12.6, body, { seed: 2, balcony: true, groundH: 3.2, lit: 0.62 });
    P.box([D - 0.3, 2.9, s0 + 0.3], [D, 3.2, s1 - 0.3], scale(pal.wood, 0.9), 'ftu', { cell: 0 });
    const glass = night ? lin(0xffb070, time === 'dawn' ? 0.45 : 0.85) : lin(0x7a8e9e);
    for (let i = 0; i < 4; i++) {
      const z0 = -4.6 + i * 0.8;
      P.box([D - 0.06, 0, z0], [D, 2.1, z0 + 0.8], pal.wood, 'flr', { cell: 0 });
      P.quad([D - 0.07, 0.55, z0 + 0.08], [D - 0.07, 0.55, z0 + 0.72], [D - 0.07, 1.95, z0 + 0.72], [D - 0.07, 1.95, z0 + 0.08], glass, [-1, 0, 0], night ? { cell: 0, emit: glass } : { cell: 0 });
      for (const y of [1.0, 1.45]) P.box([D - 0.1, y, z0 + 0.08], [D - 0.07, y + 0.035, z0 + 0.72], pal.wood, 'f', { cell: 0 });
      P.box([D - 0.1, 0.55, z0 + 0.38], [D - 0.07, 1.95, z0 + 0.42], pal.wood, 'f', { cell: 0 });
    }
    // A short noren over the door, a lit blank box sign, lanterns.
    const nor = pal.noren[0] as RGB;
    for (let i = 0; i < 4; i++) P.quad([D - 0.12, 1.55, -4.55 + i * 0.8], [D - 0.12, 1.55, -3.85 + i * 0.8], [D - 0.12, 2.1, -3.85 + i * 0.8], [D - 0.12, 2.1, -4.55 + i * 0.8], nor, [-1, 0, 0], { cell: 0 });
    // P7-305 attempt 2: the izakaya's box sign is red with a cream inner border (no lettering out here: Japanese only through
    // the signage system), in a dark frame, instead of a blank pale box.
    const sign = night ? lin(0xd23a26, time === 'dawn' ? 0.45 : 0.85) : lin(0xb03424);
    const rim = night ? lin(0xf4e2c4, time === 'dawn' ? 0.6 : 1.0) : lin(0xe8dcc4);
    P.box([D - 0.34, 2.26, -0.24], [D - 0.1, 2.79, 1.24], lin(0x1c1612), 'flrtu', { cell: 0 });
    P.box([D - 0.36, 2.3, -0.2], [D - 0.34, 2.75, 1.2], sign, 'f', night ? { cell: 0, emit: sign } : { cell: 0 });
    for (const [a, b] of [[[2.34, -0.16], [2.36, 1.16]], [[2.69, -0.16], [2.71, 1.16]], [[2.34, -0.16], [2.71, -0.14]], [[2.34, 1.14], [2.71, 1.16]]] as const) {
      P.quad([D - 0.365, a[0], a[1]], [D - 0.365, a[0], b[1]], [D - 0.365, b[0], b[1]], [D - 0.365, b[0], a[1]], rim, [-1, 0, 0], night ? { cell: 0, emit: rim } : { cell: 0 });
    }
    // By the door: a stack of yellow beer crates and a lit paper andon on the pavement.
    for (let i = 0; i < 3; i++) {
      const y = i * 0.3;
      const c = i === 1 ? lin(0xc89a1e) : lin(0xd8aa26);
      P.box([D - 0.55, y, -1.25 + (i % 2) * 0.04], [D - 0.1, y + 0.28, -0.8 + (i % 2) * 0.04], scale(c, night ? 0.55 : 1), 'ftlr', { cell: 0 });
      P.box([D - 0.56, y + 0.08, -1.2 + (i % 2) * 0.04], [D - 0.55, y + 0.2, -0.85 + (i % 2) * 0.04], scale(c, night ? 0.3 : 0.6), 'f', { cell: 0 });
    }
    const andon = night ? lin(0xffc880, time === 'dawn' ? 0.4 : 0.7) : lin(0xe8dcc4);
    P.box([D - 0.9, 0, -0.35], [D - 0.6, 0.12, -0.05], lin(0x2a1e16), 'ftlr', { cell: 0 });
    P.box([D - 0.88, 0.12, -0.33], [D - 0.62, 0.78, -0.07], andon, 'ftlr', night ? { cell: 0, emit: andon } : { cell: 0 });
    P.box([D - 0.9, 0.78, -0.35], [D - 0.6, 0.83, -0.05], lin(0x2a1e16), 'ftlru', { cell: 0 });
    for (const s of [-5.0, -0.6]) {
      const ly = 1.75;
      const rings: Array<[number, number]> = [[ly, 0.07], [ly + 0.06, 0.15], [ly + 0.18, 0.18], [ly + 0.32, 0.15], [ly + 0.4, 0.07]];
      if (pal.lantern) P.lathe(D - 0.35, s, rings, pal.lanternDark, 8, { emit: [scale(pal.lantern, 0.55), scale(pal.lantern, 0.95), scale(pal.lantern, 0.95), scale(pal.lantern, 0.55)] });
      else P.lathe(D - 0.35, s, rings, pal.lanternDark, 8);
      P.lathe(D - 0.35, s, [[ly + 0.4, 0.05], [ly + 0.46, 0.05]], scale(pal.steel, 0.6), 6, { cap: true });
    }
    // The block's entrance: a lit lobby door at the right. P7-305 attempt 2: the lobby is seen through the glass (a bright
    // floor, a wall of mailboxes, a plant), not one flat grey pane.
    const lobby = night ? lin(0xc8d8ea, time === 'dawn' ? 0.18 : 0.3) : lin(0x6a7a88);
    P.quad([D - 0.02, 0, 1.6], [D - 0.02, 0, 3.0], [D - 0.02, 2.3, 3.0], [D - 0.02, 2.3, 1.6], lobby, [-1, 0, 0], night ? { cell: 0, emit: lobby } : { cell: 0 });
    if (night) {
      const floor = lin(0xe8eef8, time === 'dawn' ? 0.3 : 0.6);
      P.quad([D - 0.022, 0, 1.6], [D - 0.022, 0, 3.0], [D - 0.022, 0.32, 3.0], [D - 0.022, 0.32, 1.6], floor, [-1, 0, 0], { cell: 0, emit: floor });
      // Mailboxes: a grid of dark doors on the lobby's back wall, left of the centre stile.
      const box = lin(0x4a5462, 0.5);
      for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) {
        const y = 0.95 + r * 0.17;
        const z = 1.7 + c * 0.17;
        P.quad([D - 0.024, y, z], [D - 0.024, y, z + 0.14], [D - 0.024, y + 0.14, z + 0.14], [D - 0.024, y + 0.14, z], box, [-1, 0, 0], { cell: 0, emit: box });
      }
      // A rubber plant in a pot at the right, a dark shape against the light.
      const leaf = lin(0x1a2a22, 0.6);
      for (const [y, z, h, w] of [[0.34, 2.74, 0.95, 0.14], [0.5, 2.62, 0.6, 0.12], [0.5, 2.88, 0.55, 0.11], [0.75, 2.7, 0.5, 0.16]] as const) {
        P.quad([D - 0.024, y, z], [D - 0.024, y + h * 0.5, z + w], [D - 0.024, y + h, z], [D - 0.024, y + h * 0.5, z - w], leaf, [-1, 0, 0], { cell: 0, emit: leaf });
      }
      P.quad([D - 0.024, 0, 2.66], [D - 0.024, 0, 2.82], [D - 0.024, 0.34, 2.84], [D - 0.024, 0.34, 2.64], lin(0x6a3a2a, 0.5), [-1, 0, 0], { cell: 0, emit: lin(0x6a3a2a, 0.5) });
    }
    // The lobby's ceiling light seen through the glass, the door's frame and its centre stile.
    if (night) {
      const strip = lin(0xe8f0ff, time === 'dawn' ? 0.5 : 0.9);
      P.quad([D - 0.025, 2.05, 1.75], [D - 0.025, 2.05, 2.85], [D - 0.025, 2.15, 2.85], [D - 0.025, 2.15, 1.75], strip, [-1, 0, 0], { cell: 0, emit: strip });
    }
    for (const [z0, z1] of [[1.55, 1.62], [2.27, 2.33], [2.98, 3.05]] as const) P.box([D - 0.06, 0, z0], [D - 0.02, 2.3, z1], scale(pal.steel, 0.8), 'f', { cell: 0 });
    P.box([D - 0.6, 2.4, 1.4], [D, 2.5, 3.2], scale(body, 0.7), 'ftu', { cell: 0 });
  }
  yield;
  // C: a two storey house with a tiled eave; drinks machines at its front.
  {
    const s0 = 3.8;
    const s1 = 13.6;
    const body = time === 'day' ? lin(0x9a9488) : lin(0x5e6064);
    building(s0, s1, 6.4, body, { seed: 3, groundH: 3.0, floors: 1 });
    const tile = time === 'day' ? lin(0x4a5058) : lin(0x2a2e36);
    P.quad([D - 0.7, 6.3, s0 - 0.2], [D - 0.7, 6.3, s1 + 0.2], [D + 1.4, 7.5, s1 + 0.2], [D + 1.4, 7.5, s0 - 0.2], tile, [-0.5, 0.86, 0], { cell: 0.6 });
    for (let z = s0; z < s1; z += 0.3) P.box([D - 0.72, 6.26, z], [D - 0.62, 6.36, z + 0.24], scale(tile, 0.8), 'ft', { cell: 0 });
    for (let i = 0; i < 2; i++) {
      const s = 5.6 + i * 1.0;
      P.box([D - 0.75, 0, s - 0.46], [D - 0.05, 1.85, s + 0.46], i === 0 ? lin(0xc8ccd0) : lin(0x8a2a2a), 'ftlr', { cell: 0 });
      P.quad([D - 0.76, 0.85, s - 0.38], [D - 0.76, 0.85, s + 0.38], [D - 0.76, 1.75, s + 0.38], [D - 0.76, 1.75, s - 0.38], pal.vending, [-1, 0, 0], { cell: 0, emit: pal.vending });
      vendingRows(P, D - 0.765, s, 0.85, night);
      P.box([D - 0.78, 0.25, s - 0.28], [D - 0.76, 0.5, s + 0.28], lin(0x1a1e24), 'f', { cell: 0 });
    }
    // A plain sliding door with a frosted pane.
    const door = night ? scale(pal.plaster, 0.5) : lin(0x8a8a84);
    P.quad([D - 0.02, 0, 9.0], [D - 0.02, 0, 10.6], [D - 0.02, 2.1, 10.6], [D - 0.02, 2.1, 9.0], door, [-1, 0, 0], { cell: 0 });
  }
  yield;
  // D: a five storey office on the right.
  building(13.6, 26, 15.6, time === 'day' ? lin(0xb4b4ae) : lin(0x66696e), { seed: 4, groundH: 3.4 });

  yield;
  // Utility poles at the far kerb with a crossarm, a transformer and an LED lamp on an arm.
  for (const s of WEST.poles) {
    const d = D - 0.6;
    P.lathe(d, s, [[0, 0.16], [9.5, 0.12]], time === 'day' ? lin(0xa8a8a0) : lin(0x6a6c70), 8, { cap: true });
    P.box([d - 0.06, 8.6, s - 0.9], [d + 0.06, 8.72, s + 0.9], scale(pal.steel, 1.4), 'ftu', { cell: 0 });
    P.lathe(d + 0.26, s, [[6.6, 0.22], [7.5, 0.22]], lin(time === 'day' ? 0x8a9096 : 0x4a5056), 8, { cap: true });
    P.box([d - 0.3, 5.3, s - 0.03], [d + 0.03, 5.36, s + 0.03], scale(pal.steel, 1.4), 'ftu', { cell: 0 });
    P.box([d - 0.38, 5.24, s - 0.1], [d - 0.08, 5.3, s + 0.1], pal.lampHead ?? lin(0x8a9096), 'fu', pal.lampHead ? { cell: 0, emit: pal.lampHead } : { cell: 0 });
    // Wires to the next pole and into the buildings (thin bars).
    for (const y of [8.45, 8.0, 7.6]) {
      P.quad([d, y, s], [D, y - 0.6, s + 3.5], [D, y - 0.56, s + 3.5], [d, y + 0.04, s], scale(pal.steel, 0.5), [-1, 0, 0], { cell: 0 });
      P.quad([d, y, s], [d, y - 0.3, s - 9.5], [d, y - 0.26, s - 9.5], [d, y + 0.04, s], scale(pal.steel, 0.5), [-1, 0, 0], { cell: 0 });
    }
  }
  // The far kerb, the street beyond the drawn asphalt, a kerb strip.
  P.box([D - 1.0, 0, -26], [D + 0.01, 0.12, 26], pal.pavement, 'ft', { cell: 0.8 });
  const F = SG.wall + 2;
  for (const sg of [-1, 1] as const) P.quad([0.3, -0.004, sg * F], [D - 1.0, -0.004, sg * F], [D - 1.0, -0.004, sg * 26], [0.3, -0.004, sg * 26], pal.asphalt, [0, 1, 0], { cell: 1.2 });

  yield;
  // The taller city behind.
  yield* farCity(P, pal, 29, [
    { d0: 22, d1: 30, hMin: 12, hMax: 20, sMin: -60, sMax: 60 },
    { d0: 40, d1: 52, hMin: 15, hMax: 27, sMin: -90, sMax: 90 },
    { d0: 66, d1: 80, hMin: 20, hMax: 34, sMin: -120, sMax: 120 },
  ]);
  yield;
  return { plain: P.geometry(SG.x0, -1), brick: null, glows: null, triangles: P.triangles };
}

/** The geometry of one end at one time (world space). */
export function buildStreetEnd(side: EndSide, time: EndTime): EndBuild {
  const it = side === 'east' ? buildEast(time) : buildWest(time);
  for (let r = it.next(); ; r = it.next()) if (r.done) return r.value;
}

/**
 * P7-270: the same end built over several frames in a background build (a cutscene's look ahead): `slice` is awaited
 * whenever about `budgetMs` of painting has run (between layers, buildings and arches). No `slice`: at once.
 */
export async function buildStreetEndSliced(side: EndSide, time: EndTime, slice: (() => Promise<void>) | undefined, budgetMs = 8): Promise<EndBuild> {
  if (!slice) return buildStreetEnd(side, time);
  const it = side === 'east' ? buildEast(time) : buildWest(time);
  let t = performance.now();
  for (let r = it.next(); ; r = it.next()) {
    if (r.done) return r.value;
    if (performance.now() - t > budgetMs) {
      await slice();
      t = performance.now();
    }
  }
}

/** The end's time from the region variant (the shotengai has night, dawn and day). */
export const endTime = (time: string): EndTime => (time === 'day' ? 'day' : time === 'dawn' ? 'dawn' : 'night');
