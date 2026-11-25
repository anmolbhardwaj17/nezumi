import * as THREE from 'three';
import { assets } from '../../../assets/registry';
import type { TextureId } from '../../../assets/ids.generated';
import { materialFor } from '../../../data/materials';
import type { DecalPlacement } from '../../prefabs/decals';
import type { PropMatId } from '../../prefabs/propMats';
import type { V3 } from '../../prefabs/parts';

/**
 * P7-177: the rooftops' building faces by day (the neighbours, the roof blocks' faces over the gaps, the canyon's north
 * front, the block across the cross street). Render only: every piece is a part box or cylinder on the street level
 * builder (no collider, no bake target, no shadow), so a face costs triangles, not draw calls; the walls themselves take
 * painted render, small tiles or stained concrete (`FacadeMats`, colour maps decoded at 512 or 1024 px with no normal map:
 * the roofs had 12 MB of GPU memory left at Medium, P6-038).
 *
 * A face (`FaceSpec`) is a plane of a block: storeys of windows in frames with sills (curtains and lace behind some
 * panes, lattice guards on the small ones), outdoor units on brackets with their pipe covers, downpipes, weather stains
 * under the sills, and by kind: `flats` (a balcony slab per storey with its panel, partitions, laundry on poles, a futon
 * over the rail), `office` (ribbon windows over a spandrel band, a stacked sign at one end), `backs` (the backs of shops
 * and party walls: small windows, units, ducts). At night the same faces keep their lit rooms (`LIT_WINDOWS`).
 */

export type FacadeKind = 'flats' | 'office' | 'backs';

export interface FaceSpec {
  /** The face is the plane x = at (axis 'x') or z = at (axis 'z'). */
  axis: 'x' | 'z';
  at: number;
  /** The outward normal's sign along the axis. */
  out: 1 | -1;
  /** Along the face (z for an 'x' face, x for a 'z' face). */
  from: number;
  to: number;
  /** The wall's foot and its roof line. */
  y0: number;
  y1: number;
}

export interface FacadeStyle {
  kind: FacadeKind;
  seed: number;
  /** Storey height (default 2.8 m) and bay width (default 2.2 m). */
  storey?: number;
  bay?: number;
  /** Floor levels of the storeys to dress (default: from y0 + 0.4 up by the storey). */
  levels?: number[];
  /** Window frame colour (aluminium, bronze or white). */
  frame?: number;
  /** How far anything may stand out from the wall (m): under 0.3 no units, under 0.9 no balconies. */
  maxOut?: number;
  /** Ranges along the face kept clear of anything standing out more than a frame (a ladder, a cable over a gap). */
  clear?: ReadonlyArray<readonly [number, number]>;
  /** Share of windows with an outdoor unit (0 to 1). */
  units?: number;
  /** Downpipes at both ends of the face. */
  pipes?: boolean;
  /** A stacked sign at the face's `from` end (office). */
  sign?: boolean;
  /** The lowest a unit's foot may hang (default 2.2 m over the face's foot: clear of walkers in the street). */
  unitFloor?: number;
}

export interface FacadeOut {
  box(mat: PropMatId, color: number, min: V3, max: V3): void;
  cyl(mat: PropMatId, color: number, a: V3, b: V3, r: number, seg?: number): void;
  decals: DecalPlacement[];
}

/** Glass by day: the overcast sky in the panes (lighter high up), a lace curtain, a darker room. */
const DAY_GLASS = [0x8c9aa6, 0x7a8894, 0xa6b0b4, 0x687682, 0x98a4ac] as const;
const LACE = 0xc8c6be;
const CURTAINS = [0xb89a7c, 0x8a9a8c, 0xc0a890, 0x9a8aa0] as const;
const LAUNDRY = [0xf2eee6, 0xdfe8ee, 0x9cc0dc, 0xe6a898, 0xe8d890, 0xb8c8a8, 0x6a7890, 0xf0f0ea] as const;
const SIGN = [0xc0403a, 0x3a5a9a, 0xe0b040, 0x4a8a5a, 0xe8e4dc, 0x2a2a2e] as const;
const UNIT = 0xe0ddd2;
/** P7-426: outdoor units differ (cream, white, a greyed old one, a beige one). */
const UNITS = [UNIT, 0xeceae4, 0xc4c2ba, 0xd8ccb4] as const;
/** P7-426: what a day window shows besides the sky and the curtains: blinds, a sash slid open on a dark room. */
const BLIND = [0xd6d2c6, 0xc8ccc8, 0xe0d8c4] as const;
const ROOM = 0x34383c;
const NIGHT_GLASS = 0x2a3038;

/** A small deterministic hash in [0, 1) (no Math.random in game code). */
export function fhash(a: number, b: number, c = 0, d = 0): number {
  const x = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719 + d * 4.581) * 43758.5453;
  return x - Math.floor(x);
}

function pick<T>(list: readonly T[], r: number): T {
  return list[Math.min(list.length - 1, Math.floor(r * list.length))] as T;
}

/** Dresses one face; returns the number of pieces added. */
export function dressFace(o: FacadeOut, f: FaceSpec, s: FacadeStyle, night: boolean, lit: readonly number[]): number {
  const storey = s.storey ?? 2.8;
  const bay = s.bay ?? 2.2;
  const maxOut = s.maxOut ?? 1.0;
  const frame = s.frame ?? 0xb4b8b8;
  const seed = s.seed;
  let n = 0;
  const lo = Math.min(f.from, f.to);
  const hi = Math.max(f.from, f.to);
  /** World box from face coordinates: u along the face, y up, d out from the wall. */
  const box = (mat: PropMatId, color: number, u0: number, u1: number, y0: number, y1: number, d0: number, d1: number): void => {
    const a = f.at + f.out * d0;
    const b = f.at + f.out * d1;
    const z0 = Math.min(a, b);
    const z1 = Math.max(a, b);
    if (f.axis === 'z') o.box(mat, color, [u0, y0, z0], [u1, y1, z1]);
    else o.box(mat, color, [z0, y0, u0], [z1, y1, u1]);
    n++;
  };
  const P = (u: number, y: number, d: number): V3 => (f.axis === 'z' ? [u, y, f.at + f.out * d] : [f.at + f.out * d, y, u]);
  const cyl = (mat: PropMatId, color: number, a: V3, b: V3, r: number, seg = 8): void => {
    o.cyl(mat, color, a, b, r, seg);
    n++;
  };
  const yaw = f.axis === 'z' ? (f.out > 0 ? 0 : Math.PI) : f.out > 0 ? Math.PI / 2 : -Math.PI / 2;
  const stain = (u: number, y: number, scale: number, opacity: number, id = 'decal_wall_water_stain'): void => {
    o.decals.push({ id, pos: P(u, y, 0.004), yaw, scale, orient: 'wall', tint: 0x9a9286, opacity });
  };
  const isClear = (u0: number, u1: number): boolean => !(s.clear ?? []).some(([a, b]) => u1 > a && u0 < b);

  /** A window in its frame: sill at y, w wide, h high, centred on u. */
  const windowAt = (u: number, y: number, w: number, h: number, k: number, small: boolean): void => {
    const u0 = u - w / 2;
    const u1 = u + w / 2;
    const r = fhash(seed, k, 1);
    const v = fhash(seed, k, 13);
    const isLit = night && fhash(seed, k, 2) < 0.22;
    if (isLit) {
      box('glow', pick(lit, fhash(seed, k, 3)), u0, u1, y, y + h, 0.004, 0.012);
      if (fhash(seed, k, 4) < 0.4) box('glow', 0x4a3a30, fhash(seed, k, 5) < 0.5 ? u0 : u, fhash(seed, k, 5) < 0.5 ? u : u1, y, y + h, 0.006, 0.014);
    } else if (night) {
      box('glass', NIGHT_GLASS, u0, u1, y, y + h, 0.004, 0.012);
    } else if (small && r < 0.5) {
      // Frosted glass (a bathroom or a stair).
      box('paint', 0xc4c8c4, u0, u1, y, y + h, 0.004, 0.012);
    } else if (!small && v < 0.16) {
      // P7-426: a blind let down part way (its slats' shadow lines), the sky in the glass under it.
      const yb = y + h * (0.25 + 0.6 * fhash(seed, k, 14));
      box('cloth', pick(BLIND, fhash(seed, k, 15)), u0, u1, yb, y + h, 0.004, 0.012);
      for (let yy = yb + 0.12; yy < y + h - 0.05; yy += 0.16) box('paint', 0x9a9890, u0, u1, yy, yy + 0.012, 0.012, 0.014);
      box('glass', pick(DAY_GLASS, r), u0, u1, y, yb, 0.006, 0.014);
    } else if (!small && v < 0.3) {
      // P7-426: one sash slid open on a dark room (a curtain edge in the gap now and then), the other doubled behind.
      const left = fhash(seed, k, 16) < 0.5;
      box('paint', ROOM, left ? u0 : u, left ? u : u1, y, y + h, 0.004, 0.01);
      box('glass', pick(DAY_GLASS, r), left ? u : u0, left ? u1 : u, y, y + h, 0.006, 0.014);
      if (fhash(seed, k, 17) < 0.5) box('cloth', pick(CURTAINS, fhash(seed, k, 18)), left ? u0 : u1 - 0.14, left ? u0 + 0.14 : u1, y, y + h, 0.008, 0.012);
    } else {
      // Two sliding sashes: a sky pane and a room pane (lace or a coloured curtain behind some).
      const left = pick(DAY_GLASS, r);
      const right = r < 0.3 ? LACE : r < 0.45 ? pick(CURTAINS, fhash(seed, k, 6)) : pick(DAY_GLASS, fhash(seed, k, 7));
      box(r < 0.45 ? 'cloth' : 'glass', right, u, u1, y, y + h, 0.004, 0.012);
      box('glass', left, u0, u, y, y + h, 0.006, 0.014);
    }
    // The frame (head, jambs, the meeting rail of the sashes), the sill under it.
    const fw = 0.045;
    box('paint', frame, u0 - fw, u1 + fw, y + h, y + h + fw, 0, 0.05);
    box('paint', frame, u0 - fw, u0, y, y + h, 0, 0.05);
    box('paint', frame, u1, u1 + fw, y, y + h, 0, 0.05);
    box('paint', frame, u - 0.02, u + 0.02, y, y + h, 0, 0.035);
    box('paint', 0xd2cec6, u0 - 0.08, u1 + 0.08, y - 0.06, y, 0, 0.09);
    // A lattice guard over a small window (vertical bars and two rails).
    if (small && fhash(seed, k, 8) < 0.6 && maxOut >= 0.1) {
      for (let x = u0 + 0.06; x < u1 - 0.02; x += 0.11) box('paint', 0xb0b4b4, x, x + 0.018, y - 0.02, y + h + 0.02, 0.07, 0.085);
      for (const yy of [y + 0.08, y + h - 0.1]) box('paint', 0xb0b4b4, u0 - 0.02, u1 + 0.02, yy, yy + 0.02, 0.06, 0.09);
    }
    // A weather stain running down from the sill's ends now and then.
    if (fhash(seed, k, 9) < 0.35) stain(fhash(seed, k, 10) < 0.5 ? u0 + 0.05 : u1 - 0.05, y - 0.5, 0.55 + 0.25 * fhash(seed, k, 11), 0.42);
    // P7-426: what is put out on the sill now and then (by day): a towel over a rail under it, or a pot plant on it.
    if (night || maxOut < 0.14 || !isClear(u0 - 0.1, u1 + 0.1)) return;
    const extra = fhash(seed, k, 19);
    if (extra < 0.12) {
      const tw = 0.3 + 0.25 * fhash(seed, k, 20);
      const tu = u0 + (w - tw) * fhash(seed, k, 21);
      box('metal', 0x9a9e9e, u0 + 0.05, u1 - 0.05, y - 0.11, y - 0.095, 0.1, 0.115);
      box('cloth', pick(LAUNDRY, fhash(seed, k, 22)), tu, tu + tw, y - 0.42, y - 0.1, 0.115, 0.13);
    } else if (extra < 0.24) {
      const pu = u0 + 0.15 + (w - 0.3) * fhash(seed, k, 23);
      box('paint', fhash(seed, k, 24) < 0.5 ? 0xa8603e : 0x6a6e70, pu - 0.07, pu + 0.07, y, y + 0.13, 0.015, 0.12);
      box('paint', fhash(seed, k, 25) < 0.5 ? 0x5e7a4c : 0x4e6a46, pu - 0.1, pu + 0.1, y + 0.12, y + 0.3, 0.01, 0.13);
    }
  };

  /** An outdoor unit on wall brackets under (or beside) a window, its pipe cover up into the wall. */
  /** P7-426: what stands out along the face (units), so a party line's downpipe keeps clear of them. */
  const taken: Array<[number, number]> = [];
  const unitAt = (u: number, yTop: number, k: number): void => {
    if (maxOut < 0.3 || !isClear(u - 0.42, u + 0.42)) return;
    taken.push([u - 0.45, u + 0.55]);
    const w = 0.74;
    const h = 0.52;
    const y0 = yTop - h;
    box('enamel', pick(UNITS, fhash(seed, k, 64)), u - w / 2, u + w / 2, y0, yTop, 0.05, 0.3);
    // The fan behind its grille (a dark disc, three bars), the side vents' shadow line.
    const fu = u - 0.08;
    const fy = y0 + h / 2;
    cyl('paint', 0x2a2d32, P(fu, fy, 0.3), P(fu, fy, 0.304), 0.17, 16);
    for (const dy of [-0.09, 0, 0.09]) box('metal', 0x9a9e9e, fu - 0.17, fu + 0.17, fy + dy - 0.006, fy + dy + 0.006, 0.304, 0.312);
    box('paint', 0x8a8a84, u + w / 2 - 0.12, u + w / 2 - 0.02, y0 + 0.08, yTop - 0.08, 0.3, 0.304);
    // The brackets.
    for (const du of [-w / 2 + 0.08, w / 2 - 0.08]) {
      box('metal', 0x8a8e90, u + du - 0.015, u + du + 0.015, y0 - 0.04, y0, 0, 0.32);
      cyl('metal', 0x8a8e90, P(u + du, y0 - 0.02, 0.3), P(u + du, y0 - 0.32, 0.0), 0.01, 4);
    }
    // The pipe cover (a cream duct) from the unit's end up into the wall.
    const pu = u + w / 2 + 0.06;
    box('paint', 0xe2dccc, pu - 0.04, pu + 0.04, y0 + 0.12, yTop + 0.35, 0, 0.08);
    box('paint', 0xe2dccc, u + w / 2 - 0.02, pu + 0.04, y0 + 0.12, y0 + 0.2, 0, 0.2);
    if (fhash(seed, k, 12) < 0.5) o.decals.push({ id: 'decal_rust_streak', pos: P(u + 0.1, y0 - 0.3, 0.004), yaw, scale: 1.4, orient: 'wall', tint: 0x7a6a5a, opacity: 0.4 });
  };

  /** The storeys' floor levels. */
  const levels: number[] = s.levels ? [...s.levels] : [];
  if (!s.levels) for (let y = f.y0 + 0.4; y + storey <= f.y1 + 0.05; y += storey) levels.push(y);
  const span = hi - lo;
  const bays = Math.max(1, Math.floor((span - 0.6) / bay));
  const pad = (span - bays * bay) / 2;

  levels.forEach((L, li) => {
    // A thin storey band (a slab edge) on every face but the backs.
    if (s.kind !== 'backs' && li > 0) box('paint', 0xc8c4bc, lo, hi, L - 0.12, L, 0, 0.04);
    const balconies = s.kind === 'flats' && maxOut >= 0.9 && L > f.y0 + 2.0;
    if (balconies) {
      // The balcony slab, its front panel and top rail, the partitions, then each flat's door, laundry and futon.
      const u0 = lo + 0.25;
      const u1 = hi - 0.25;
      box('paint', 0xccc8c0, u0, u1, L - 0.16, L, 0, 0.95);
      box('paint', 0x9a968e, u0, u1, L - 0.2, L - 0.16, 0.05, 0.92);
      const panel = fhash(seed, li, 20) < 0.5 ? 0xd8d6ce : 0xb8bcbc;
      box('paint', panel, u0, u1, L, L + 1.0, 0.9, 0.95);
      box('paint', frame, u0, u1, L + 1.0, L + 1.06, 0.88, 0.97);
      if (fhash(seed, li, 21) < 0.5) stain(u0 + (u1 - u0) * fhash(seed, li, 22), L - 0.6, 0.8, 0.35);
      for (let b = 0; b < bays; b++) {
        const a = lo + pad + b * bay;
        const c = a + bay / 2;
        const k = li * 100 + b;
        if (b > 0) box('paint', 0xd0ccc4, a - 0.02, a + 0.02, L, L + 2.1, 0, 0.9);
        windowAt(c, L + 0.05, Math.min(1.7, bay - 0.4), 1.9, k, false);
        if (night) continue;
        const r = fhash(seed, k, 30);
        if (r < 0.75) {
          // The laundry pole and what hangs on it (shirts, towels, a sheet).
          const py = L + 1.95;
          cyl('metal', 0xc0c4c4, P(a + 0.15, py, 0.6), P(a + bay - 0.15, py, 0.6), 0.014, 6);
          let x = a + 0.25;
          let q = 0;
          while (x < a + bay - 0.45) {
            const w = 0.25 + 0.45 * fhash(seed, k, 31 + q);
            const hh = 0.35 + 0.5 * fhash(seed, k, 41 + q);
            box('cloth', pick(LAUNDRY, fhash(seed, k, 51 + q)), x, Math.min(x + w, a + bay - 0.2), py - hh, py - 0.01, 0.585, 0.615);
            x += w + 0.06;
            q++;
          }
        }
        if (r > 0.6) {
          // A futon aired over the rail.
          const fu = a + 0.3 + 0.3 * fhash(seed, k, 32);
          const col = pick(LAUNDRY, fhash(seed, k, 33));
          box('cloth', col, fu, fu + 0.95, L + 0.55, L + 1.1, 0.96, 1.0);
          box('cloth', col, fu, fu + 0.95, L + 1.06, L + 1.12, 0.86, 1.0);
        }
        if (fhash(seed, k, 34) < 0.35) {
          // A potted plant on the rail's corner.
          const pu = a + bay - 0.35;
          cyl('paint', 0xa8603e, P(pu, L + 1.06, 0.92), P(pu, L + 1.24, 0.92), 0.09, 8);
          box('paint', 0x5e7a4c, pu - 0.14, pu + 0.14, L + 1.22, L + 1.45, 0.82, 1.02);
        }
      }
      return;
    }
    if (s.kind === 'office') {
      // A spandrel band under a ribbon of windows.
      box('paint', 0x8a8e90, lo + 0.2, hi - 0.2, L + 0.75, L + 0.9, 0, 0.03);
    }
    for (let b = 0; b < bays; b++) {
      const c = lo + pad + b * bay + bay / 2;
      const k = li * 100 + b;
      const r = fhash(seed, k, 60);
      if (s.kind === 'backs' && r < 0.25) continue;
      // P7-426: a long run of the same window every bay read as a pattern (roof C's view of the canyon's north block). Each
      // column of flats keeps its own window (a small one, a wide or a tall pair; stacked flats repeat up, not along) and
      // sits off the bay's middle by its own amount; a window now and then differs from its column.
      const col = fhash(seed, b, 65);
      const odd = fhash(seed, k, 66) < 0.2;
      const small = s.kind === 'backs' ? (col < 0.55) !== odd : r < 0.18;
      const wide = s.kind !== 'office' && !small ? [1.2, 1.0, 1.5, 1.2][Math.floor(fhash(seed, b, 67) * 4)] ?? 1.2 : 1.2;
      const w = s.kind === 'office' ? bay - 0.35 : small ? (fhash(seed, b, 68) < 0.5 ? 0.6 : 0.75) : wide;
      const h = s.kind === 'office' ? 1.35 : small ? 0.7 : wide > 1.3 ? 1.0 : 1.15 + (fhash(seed, b, 69) < 0.3 ? 0.2 : 0);
      const sill = L + (s.kind === 'office' ? 0.9 : small ? 1.2 : 0.9);
      if (sill + h > f.y1 - 0.15) continue;
      // Off centre by column (and now and then by window on the backs: stairs, kitchens), within the bay.
      const room = Math.max(0, (bay - w) / 2 - 0.25);
      const cu = s.kind === 'office' ? c : c + (fhash(seed, b, 70) - 0.5) * 2 * room * 0.8 + (s.kind === 'backs' && odd ? (fhash(seed, k, 61) - 0.5) * 0.3 : 0);
      windowAt(cu, sill, w, h, k, small);
      const unitRate = s.units ?? (s.kind === 'office' ? 0.3 : 0.45);
      if (fhash(seed, k, 62) < unitRate) {
        // Under the window, or (P7-426) beside it at its height where the bay has room.
        const side = fhash(seed, k, 71);
        const su = cu + (side < 0.5 ? -1 : 1) * (w / 2 + 0.5);
        const beside = side > 0.3 && side < 0.7 && Math.abs(su - c) + 0.42 < bay / 2 + 0.15 && su - 0.42 > lo && su + 0.42 < hi;
        if (beside && sill + 0.55 - 0.56 >= (s.unitFloor ?? f.y0 + 2.2)) unitAt(su, sill + 0.55, k);
        else if (sill - 0.12 - 0.56 >= (s.unitFloor ?? f.y0 + 2.2)) unitAt(cu + (fhash(seed, k, 63) - 0.5) * 0.3, sill - 0.12, k);
      }
    }
    // Backs: an exhaust duct up the wall from a kitchen now and then.
    if (s.kind === 'backs' && maxOut >= 0.3 && li === 0 && fhash(seed, 70) < 0.6) {
      const du = lo + span * (0.2 + 0.6 * fhash(seed, 71));
      if (isClear(du - 0.25, du + 0.25)) {
        // P7-276: galvanised (pale paint: the metal material read as a dark plain box by day), its seam bands, a hooded
        // cowl with a dark louvre on its front, wall brackets.
        box('paint', 0xb0b4b2, du - 0.18, du + 0.18, L + 2.2, f.y1 + 0.5, 0.04, 0.3);
        for (let y = L + 2.6; y < f.y1 + 0.4; y += 0.7) box('paint', 0x9a9e9c, du - 0.19, du + 0.19, y, y + 0.03, 0.035, 0.31);
        for (let y = L + 2.9; y < f.y1; y += 1.4) box('paint', 0x7a7e7c, du - 0.2, du + 0.2, y, y + 0.04, 0.0, 0.05);
        box('paint', 0x9a9e9c, du - 0.22, du + 0.22, f.y1 + 0.5, f.y1 + 0.56, 0.0, 0.34);
        box('paint', 0xa4a8a6, du - 0.24, du + 0.24, f.y1 + 0.56, f.y1 + 0.66, -0.02, 0.35);
        box('paint', 0xb8bcba, du - 0.25, du + 0.25, f.y1 + 0.66, f.y1 + 0.69, -0.03, 0.35);
        box('paint', 0x3a3c3c, du - 0.16, du + 0.16, f.y1 + 0.51, f.y1 + 0.555, 0.3, 0.342);
      }
    }
  });

  // Downpipes from the roof's gutter to the foot, with brackets and a hopper head.
  if (s.pipes !== false && maxOut >= 0.08) {
    for (const u of [lo + 0.22, hi - 0.22]) {
      if (!isClear(u - 0.11, u + 0.11)) continue;
      cyl('paint', 0x9a9c98, P(u, f.y0, 0.06), P(u, f.y1 - 0.25, 0.06), 0.04, 8);
      // P7-276: a hopper head shaped as one (it read as a plain grey cube on a pole): a narrow neck into the pipe, the
      // wide box over it with its rolled lip, the spout from the roof's edge into it.
      box('paint', 0x8a8c88, u - 0.055, u + 0.055, f.y1 - 0.34, f.y1 - 0.25, 0.005, 0.115);
      box('paint', 0x8e908c, u - 0.1, u + 0.1, f.y1 - 0.25, f.y1 - 0.13, 0.0, 0.16);
      box('paint', 0xa4a6a2, u - 0.108, u + 0.108, f.y1 - 0.13, f.y1 - 0.11, 0.0, 0.168);
      box('paint', 0x2e302e, u - 0.085, u + 0.085, f.y1 - 0.111, f.y1 - 0.109, 0.012, 0.15);
      box('paint', 0x8a8c88, u - 0.035, u + 0.035, f.y1 - 0.12, f.y1, 0.0, 0.05);
      for (let y = f.y0 + 1.2; y < f.y1 - 0.4; y += 1.6) box('metal', 0x7a7c7a, u - 0.05, u + 0.05, y, y + 0.03, 0, 0.1);
    }
  }
  // A long stain under the roof line at the corners (the parapet's run off).
  for (const u of [lo + 0.6, hi - 0.6]) if (fhash(seed, u, 80) < 0.6) stain(u, f.y1 - 0.7, 1.0, 0.3);
  // P7-426: a long face is several flats' backs or fronts side by side: a downpipe at each party line (with its brackets)
  // and big run off stains of their own size and height per section, so the wall's tiles or render do not run on as one
  // repeated sheet.
  if (span > 9) {
    const n = Math.max(2, Math.round(span / 7.5));
    for (let i = 0; i < n; i++) {
      const a = lo + (span * i) / n;
      const ju = a + (span / n) * (0.3 + 0.4 * fhash(seed, i, 81));
      // (Kept small: at 1.6 to 2.8 the stain read as a grey cloud on a pale wall.)
      stain(ju, f.y1 - 0.8 - 0.6 * fhash(seed, i, 82), 0.9 + 0.5 * fhash(seed, i, 83), 0.24 + 0.1 * fhash(seed, i, 84));
      if (i === 0 || maxOut < 0.08) continue;
      // On the bay line nearest the section's start (between two windows; units beside a window stay inside their bay).
      const pu = s.kind === 'office' ? a : lo + pad + Math.round((a - lo - pad) / bay) * bay;
      if (pu < lo + 0.5 || pu > hi - 0.5) continue;
      if (!isClear(pu - 0.12, pu + 0.12) || taken.some(([t0, t1]) => pu + 0.12 > t0 && pu - 0.12 < t1)) continue;
      cyl('paint', fhash(seed, i, 90) < 0.5 ? 0x9a9c98 : 0x8a8478, P(pu, f.y0, 0.06), P(pu, f.y1 - 0.1, 0.06), 0.045, 8);
      for (let y = f.y0 + 1.0; y < f.y1 - 0.4; y += 1.8) box('metal', 0x7a7c7a, pu - 0.055, pu + 0.055, y, y + 0.03, 0, 0.11);
      box('paint', 0x8a8c88, pu - 0.11, pu + 0.11, f.y1 - 0.24, f.y1 - 0.1, 0, 0.16);
    }
  }

  // Office: a stacked sign standing out from the face at its `from` end (colour panels with a pale plate in each).
  if (s.sign && maxOut >= 0.8 && levels.length >= 2) {
    const su = f.from < f.to ? lo + 0.6 : hi - 0.6;
    const y0 = (levels[1] ?? f.y0) + 0.2;
    const y1 = Math.min(f.y1 + 0.6, y0 + 0.8 * Math.max(3, levels.length * 2));
    box('paint', 0xd8d4cc, su - 0.07, su + 0.07, y0, y1, 0.12, 0.82);
    let q = 0;
    for (let y = y0 + 0.06; y + 0.7 <= y1 - 0.04; y += 0.78) {
      const c = pick(SIGN, fhash(seed, q, 90));
      box(night && fhash(seed, q, 91) < 0.7 ? 'glow' : 'paint', c, su - 0.085, su + 0.085, y, y + 0.7, 0.16, 0.78);
      box('paint', c === 0xe8e4dc ? 0x3a3a40 : 0xf0ece2, su - 0.09, su + 0.09, y + 0.18, y + 0.52, 0.3, 0.64);
      q++;
    }
    box('metal', 0x7a7e80, su - 0.03, su + 0.03, y0 + 0.4, y0 + 0.46, 0, 0.14);
    box('metal', 0x7a7e80, su - 0.03, su + 0.03, y1 - 0.5, y1 - 0.44, 0, 0.14);
  }
  return n;
}

/**
 * Base colours of the textures (the placeholders' hint colours; the delivered oily concrete's mean): the tints are worked out
 * against them, so a tint names the colour seen.
 */
const BASE: Record<string, number> = {
  tex_wall_render_painted_day: 0xc9b79c,
  tex_wall_tile_day: 0xb8a48c,
  tex_concrete_stained_day: 0x8d8b86,
  tex_concrete_oily: 0x6e665b,
  tex_concrete_facility_floor: 0x575958,
  tex_wall_station_beige: 0xc2af91,
};
/** The most a tint lifts a channel (linear): enough to turn a mid grey concrete pale. */
const MAX_LIFT = 4.6;
const tintFor = (id: string, color: number): THREE.Color => {
  const base = new THREE.Color(BASE[id] ?? 0xb0b0b0);
  const want = new THREE.Color(color);
  return new THREE.Color(Math.min(MAX_LIFT, want.r / Math.max(0.02, base.r)), Math.min(MAX_LIFT, want.g / Math.max(0.02, base.g)), Math.min(MAX_LIFT, want.b / Math.max(0.02, base.b)));
};

export type FacadeTex = Extract<TextureId, 'tex_wall_render_painted_day' | 'tex_wall_tile_day' | 'tex_concrete_stained_day'>;

/**
 * The facades' wall materials: a texture's colour map decoded at `width` px (its own scaled registry entry, no normal map)
 * under a tint that turns the texture's base colour into `color` (each channel at most 1.6 times).
 */
export class FacadeMats {
  private readonly held: Array<[TextureId, number]> = [];
  private readonly mats: THREE.Material[] = [];

  /**
   * `fallback`: until `id`'s file is delivered, a delivered texture of the same kind instead (smooth concrete, plain
   * render), decoded at `width` and lifted to `color`: a 128 px placeholder reads as blurred camouflage at rat height.
   */
  make(id: FacadeTex, color: number, width = 512, o: { roughness?: number; fallback?: { texture: TextureId; tile: number } } = {}): THREE.MeshStandardMaterial {
    const use: TextureId = o.fallback && !assets.getImageUrl(id) ? o.fallback.texture : id;
    const map = assets.getScaledTexture(use, width);
    this.held.push([use, width]);
    const spec = materialFor(id);
    const m = new THREE.MeshStandardMaterial({ map, color: tintFor(use, color), roughness: o.roughness ?? spec.roughness, metalness: 0 });
    m.userData['tileMeters'] = use === id ? spec.tile : (o.fallback?.tile ?? spec.tile);
    this.mats.push(m);
    return m;
  }

  dispose(): void {
    for (const m of this.mats) m.dispose();
    for (const [id, w] of this.held) assets.releaseScaledTexture(id, w);
    this.mats.length = 0;
    this.held.length = 0;
  }
}
