import * as THREE from 'three';
import type { PartBuilder, V3 } from '../../prefabs/parts';
import type { Surface } from '../../../systems/noise';
import { beerCrate } from '../../prefabs/library/containers';
import { LABEL_ATLAS, labelQuad } from '../../prefabs/labelAtlas';
import { CORRIDOR, HALF_PI, ISLANDS, ISLAND_B, MACHINE, machineX, type Island } from './layout';

/**
 * P7-284: the staff corridor and the service gaps furnished (the P7-273 environment audit found the corridor a bare teal tube,
 * 60% blank wainscot at rat height, and island B's service gap a plain purple slot). Everything is drawn on the parlour's
 * main PartBuilder surfaces it already uses (paint, plastic, steel, metal, rubber, cardboard, label, paper, cloth, wood,
 * glow), so it adds no draw call; the solids come back as box colliders.
 *
 *   The corridor (x 14.2 to 15.6): two staff lockers on the west wall north of the notice board, two stacks of plastic ball
 *     crates under the board (the top crate of each full of balls), flattened cartons leaning on the east wall by the carton
 *     stack, a cleaning cart on the east wall north of the office door (bucket and wringer, a mop, a bin bag, sprays and a
 *     towel roll on its top), a wire cable tray with its cables along the west wall under the duct's collar (two cables sag
 *     out of it), and two cables from the electrical panel down to a wall socket with a plug and a coiled cord. P7-328: on the
 *     east wall south of the panel, a pipe riser pair (a gate valve, a gauge) and a staff safety board.
 *   The service gaps (both islands, east of the chimney): a wiring loom along each back panel with cable ties, a junction box
 *     with a status LED behind every machine, the loom's riser up to the cover at the chimney's east edge; in island B's gap
 *     (the one the rat climbs) a folded step ladder leaning skewed on the south back, cartons, a cable coil and a caged inspection
 *     lamp hung under the cover (its warm pool is a bake fill in `index.ts`); in island A's a carton and a coil.
 *
 * Nothing stands in a route or a staff path: the corridor pieces stay within 0.43 m of a wall and out of the doors, the
 * back exit's approach and the M11 camera cable's run (west wall foot, z 9.0 to 9.6); the gap pieces stay east of x 3.3
 * (the chimney's wall kicks end by x 3.0). `dressing.test.ts` checks the solids against the route legs, the corridor's walk
 * line and the doors.
 */

export interface PachinkoDressSolid {
  min: V3;
  max: V3;
  tag: string;
  surface: Surface;
}

export interface PachinkoDressing {
  solids: PachinkoDressSolid[];
}

/** Where the corridor pieces stand (the test reads these). */
export const LOCKERS = { x0: CORRIDOR.x0 + 0.004, x1: CORRIDOR.x0 + 0.3, z0: 7.96, z1: 8.86, h: 1.8, n: 2 } as const;
export const CRATES = { x0: CORRIDOR.x0 + 0.026, d: 0.26, w: 0.4, h: 0.24, stacks: [{ z: 7.32, n: 3 }, { z: 7.74, n: 2 }] } as const;
export const CART = { x0: 15.22, x1: CORRIDOR.x1 - 0.026, z0: 10.46, z1: 11.0, h: 0.88 } as const;
export const SHEETS = { x0: CORRIDOR.x1 - 0.14, z0: 7.74, z1: 8.4, h: 0.72 } as const;
/**
 * P7-328: the east wall's pipe pair: out from behind the carton stack (`z0`) along the wall at `yA` (grey) and `yB` (copper),
 * up at `zA` and `zB` (short of the electrical panel at z 7.2), the axes `out` m off the wall; the safety board over them.
 */
export const EAST_RISERS = { z0: 6.3, yA: 0.38, yB: 0.52, zA: 7.12, zB: 7.03, out: 0.05 } as const;
export const SAFETY_BOARD = { z0: 6.4, z1: 6.9, y0: 1.16, y1: 1.72 } as const;
/** The cable tray's height on the west wall (under the duct's collar at y 2.58). */
const TRAY_Y = 2.44;
/** The service gaps' bake fills stand at these x (index.ts), at 0.6 and 1.3 m over the gap's middle. */
export const GAP_FILL_X: readonly number[] = [2.6, 4.4, 6.2, 8.0, 9.8];
/** Island B's gap pieces (x ranges). The ladder's footprint square to the back; it stands turned by `yaw` and leant by `lean`. */
export const GAP_LADDER = { x0: 3.74, x1: 4.06, h: 1.3, yaw: 0.42, lean: 0.07 } as const;

/**
 * Where the step ladder stands in island B's gap (P7-328): its foot (x, z), the turn and the lean, and the box round it.
 * The foot is set so the ladder's nearest point is 5 cm off the south back (clear of the supply pipe's front, 4.8 cm out).
 */
export function gapLadderPlacement(isl: Island): { x: number; z: number; yaw: number; lean: number; min: V3; max: V3 } {
  const L = GAP_LADDER;
  const w = L.x1 - L.x0;
  const x = (L.x0 + L.x1) / 2;
  const cl = Math.cos(L.lean);
  const sl = Math.sin(L.lean);
  const cy = Math.cos(L.yaw);
  const sy = Math.sin(L.yaw);
  const pts: V3[] = [];
  for (const lx of [-w / 2 - 0.004, w / 2 + 0.004])
    for (const ly of [0, L.h])
      for (const lz of [-0.042, 0.054]) {
        // Lean about the ladder's width axis (the top goes back, -z), then the turn about y.
        const y1 = ly * cl + lz * sl;
        const z1 = -ly * sl + lz * cl;
        pts.push([lx * cy + z1 * sy, y1, -lx * sy + z1 * cy]);
      }
  const minZ = Math.min(...pts.map((p) => p[2]));
  const z = isl.gap0 + 0.05 - minZ;
  const xs = pts.map((p) => p[0] + x);
  const ys = pts.map((p) => p[1]);
  const zs = pts.map((p) => p[2] + z);
  return { x, z, yaw: L.yaw, lean: L.lean, min: [Math.min(...xs), 0, Math.min(...zs)], max: [Math.max(...xs), Math.max(...ys), Math.max(...zs)] };
}
/** The lamp hangs over machine 8's panel (no service label there: a label beside its fill bakes white). */
export const GAP_LAMP = { x: 6.75 } as const;

const STEEL = 0x9aa0a8;
const LOCKER_BODY = 0xb4b2a4;
const LOCKER_DOOR = 0xc0beb0;

export function dressPachinko(b: PartBuilder): PachinkoDressing {
  const solids: PachinkoDressSolid[] = [];
  const solid = (min: V3, max: V3, tag: string, surface: Surface): void => {
    solids.push({ min, max, tag, surface });
  };
  const box = (mat: Parameters<PartBuilder['box']>[0], color: number, min: V3, max: V3): void => {
    b.box(mat, color, [max[0] - min[0], max[1] - min[1], max[2] - min[2]], { at: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2] });
  };
  const xw = CORRIDOR.x0;
  const xe = CORRIDOR.x1;

  // ---- The staff lockers on the west wall (facing east): a pale steel carcass on a dark plinth, a door per column with
  // louvres top and bottom, a handle, a name card holder; a padlock on the second; a carton on top.
  {
    const L = LOCKERS;
    const colW = (L.z1 - L.z0) / L.n;
    solid([xw, 0, L.z0], [L.x1, L.h, L.z1], 'locker', 'metal');
    box('paint', 0x26262a, [L.x0 + 0.02, 0, L.z0 + 0.01], [L.x1 - 0.02, 0.1, L.z1 - 0.01]);
    box('paint', LOCKER_BODY, [L.x0, 0.1, L.z0], [L.x1 - 0.012, L.h, L.z1]);
    box('paint', LOCKER_BODY, [L.x0, L.h - 0.012, L.z0 - 0.006], [L.x1, L.h, L.z1 + 0.006]);
    const xf = L.x1 - 0.012;
    for (let k = 0; k < L.n; k++) {
      const z0 = L.z0 + k * colW + 0.012;
      const z1 = L.z0 + (k + 1) * colW - 0.012;
      const zc = (z0 + z1) / 2;
      // The door (proud of the carcass) and the dark seam round it.
      box('paint', 0x4a4a48, [xf, 0.112, z0 - 0.006], [xf + 0.003, L.h - 0.024, z1 + 0.006]);
      box('paint', LOCKER_DOOR, [xf + 0.003, 0.118, z0], [xf + 0.012, L.h - 0.03, z1]);
      // Louvres: five pressed slits at the top and the bottom.
      for (const y0 of [0.2, L.h - 0.26]) for (let i = 0; i < 5; i++) box('paint', 0x3a3a3a, [xf + 0.012, y0 + i * 0.03, zc - 0.11], [xf + 0.0135, y0 + i * 0.03 + 0.012, zc + 0.11]);
      // The handle (on the side away from the hinge) and the name card in its holder.
      const zh = k === 0 ? z1 - 0.05 : z0 + 0.05;
      box('metal', 0x8a8c90, [xf + 0.012, 0.92, zh - 0.012], [xf + 0.03, 1.06, zh + 0.012]);
      box('metal', 0xa0a4a8, [xf + 0.012, 1.36, zc - 0.06], [xf + 0.016, 1.42, zc + 0.06]);
      box('paper', k === 0 ? 0xeae4d4 : 0xe4e8ec, [xf + 0.016, 1.368, zc - 0.052], [xf + 0.0172, 1.412, zc + 0.052]);
      // Faint grey pencil lines for a name (no letters).
      box('paint', 0x6a6a70, [xf + 0.0172, 1.386, zc - 0.035], [xf + 0.018, 1.392, zc + 0.02 + k * 0.01]);
    }
    // A padlock through the second door's hasp.
    {
      const zh = L.z0 + colW + 0.05;
      box('metal', 0x8a8c90, [xf + 0.012, 1.1, zh - 0.022], [xf + 0.03, 1.12, zh + 0.022]);
      b.box('metal', 0xc8a040, [0.018, 0.04, 0.032], { at: [xf + 0.04, 1.07, zh] });
      b.torus('steel', 0xc0c4c8, 0.012, 0.0025, { at: [xf + 0.04, 1.095, zh], rot: [0, HALF_PI, 0] }, 4, 10);
    }
    // On top: a carton with its shipping print, a rolled umbrella lying on it.
    const cz = L.z0 + 0.3;
    b.box('cardboard', 0xc8a878, [0.25, 0.2, 0.34], { at: [L.x0 + 0.14, L.h + 0.1, cz], rot: [0, 0.05, 0] });
    b.group({ at: [L.x0 + 0.14, L.h + 0.1, cz], rot: [0, 0.05, 0] }, () => {
      labelQuad(b, LABEL_ATLAS.carton, 0.28, 0.12, { at: [0.1255, 0, 0], rot: [0, HALF_PI, 0] });
      b.box('paper', 0xd8c8a0, [0.25, 0.003, 0.06], { at: [0, 0.1, 0] });
    });
    b.cyl('cloth', 0x2a3a5a, 0.022, 0.012, 0.34, { at: [L.x0 + 0.17, L.h + 0.022, 8.61], rot: [HALF_PI, 0, 0] }, 10);
    b.cyl('plastic', 0x2a2420, 0.009, 0.009, 0.06, { at: [L.x0 + 0.17, L.h + 0.022, 8.81], rot: [HALF_PI, 0, 0] }, 8);
  }

  // ---- The ball crates under the notice board: moulded crates, two stacks; the top crate of each heaped with balls.
  {
    const C = CRATES;
    // Dark moulded colours (lit saturated ones read as toys at night).
    const colors = [0x283c62, 0x2a4a34, 0x283c62];
    C.stacks.forEach((st, s) => {
      const xc = C.x0 + C.d / 2;
      solid([xw, 0, st.z - C.w / 2 - 0.01], [C.x0 + C.d + 0.012, st.n * C.h, st.z + C.w / 2 + 0.01], `ball_crates_${s}`, 'cloth');
      for (let k = 0; k < st.n; k++) {
        const yaw = HALF_PI + ((k + s) % 3 - 1) * 0.025;
        b.group({ at: [xc + ((k * 7 + s) % 3 - 1) * 0.004, k * C.h, st.z], rot: [0, yaw, 0] }, () => {
          beerCrate(b, { w: C.w, d: C.d, h: C.h, color: colors[(k + s) % colors.length] as number, bottles: [], dividers: 0 });
          if (k === st.n - 1) {
            // The heap: a steel bed under the rim and a scatter of balls on it.
            b.box('steel', 0x9ca2aa, [C.w - 0.03, 0.006, C.d - 0.03], { at: [0, C.h - 0.03, 0] });
            for (let i = 0; i < 28; i++) {
              const u = ((i * 37) % 28) / 28 - 0.5;
              const v = ((i * 11) % 7) / 7 - 0.43;
              b.add('steel', 0xd4d8de, new THREE.IcosahedronGeometry(0.0058, 0), { at: [u * (C.w - 0.05), C.h - 0.022 + (i % 3) * 0.003, v * (C.d - 0.05)] });
            }
          }
        });
      }
    });
  }

  // ---- Flattened cartons leaning on the east wall by the carton stack (the printed sides out).
  {
    const S = SHEETS;
    solid([S.x0, 0, S.z0], [xe, S.h, S.z1], 'carton_sheets', 'cardboard');
    const sheets: Array<[number, number, number, number]> = [
      // z centre, width, height, colour
      [8.06, 0.56, 0.7, 0xc4a070],
      [8.12, 0.5, 0.64, 0xb89664],
      [8.03, 0.46, 0.58, 0xccaa7a],
    ];
    sheets.forEach(([zc, w, h, c], i) => {
      const lean = 0.13 - i * 0.012;
      const xBot = S.x0 + 0.012 + i * 0.022;
      b.group({ at: [xBot, 0, zc], rot: [0, 0, -lean] }, () => {
        b.box('cardboard', c, [0.008, h, w], { at: [0, h / 2, 0] });
        labelQuad(b, LABEL_ATLAS.carton, w * 0.8, h * 0.36, { at: [-0.005, h * 0.4, 0], rot: [0, -HALF_PI, 0] });
        // The fold line and a strip of torn tape.
        b.box('paper', 0xa88a5c, [0.002, h - 0.02, 0.006], { at: [-0.006, h / 2, w * 0.18] });
        b.box('paper', 0xd8c8a0, [0.002, 0.05, 0.05], { at: [-0.0065, h - 0.04, -w * 0.3] });
      });
    });
  }

  // ---- The cleaning cart on the east wall north of the office door.
  {
    const K = CART;
    solid([K.x0, 0, K.z0], [K.x1, K.h, K.z1], 'cleaning_cart', 'metal');
    const xc = (K.x0 + K.x1) / 2;
    const zc = (K.z0 + K.z1) / 2;
    const w = K.x1 - K.x0;
    const d = K.z1 - K.z0;
    const grey = 0x4c4e54;
    // Castors under the base, the base tray, the corner posts, the top tray with its lip.
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const at: V3 = [xc + sx * (w / 2 - 0.05), 0.032, zc + sz * (d / 2 - 0.05)];
        b.cyl('rubber', 0x1a1a1c, 0.032, 0.032, 0.022, { at, rot: [0, 0, HALF_PI] }, 10);
        b.box('metal', 0x8a8c90, [0.03, 0.03, 0.04], { at: [at[0], 0.07, at[2]] });
      }
    b.box('plastic', grey, [w, 0.05, d], { at: [xc, 0.11, zc] });
    b.box('plastic', 0x3a3c40, [w, 0.03, 0.012], { at: [xc, 0.15, K.z0 + 0.006] });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.cyl('plastic', grey, 0.012, 0.012, K.h - 0.14, { at: [xc + sx * (w / 2 - 0.015), (K.h + 0.14) / 2, zc + sz * (d / 2 - 0.015)] }, 8);
    b.box('plastic', grey, [w, 0.035, d], { at: [xc, K.h - 0.0175, zc] });
    for (const z of [K.z0 + 0.006, K.z1 - 0.006]) b.box('plastic', 0x3a3c40, [w, 0.03, 0.012], { at: [xc, K.h + 0.015, z] });
    b.box('plastic', 0x3a3c40, [0.012, 0.03, d], { at: [K.x0 + 0.006, K.h + 0.015, zc] });
    // The bucket (blue, on the base, north end) with its wringer and a grey mop standing in it.
    const bz = K.z1 - 0.15;
    b.cyl('plastic', 0x2a62b0, 0.13, 0.11, 0.26, { at: [xc - 0.01, 0.135 + 0.13, bz] }, 16);
    b.cyl('plastic', 0x1e4a88, 0.135, 0.135, 0.02, { at: [xc - 0.01, 0.135 + 0.25, bz] }, 16);
    b.box('plastic', 0x5a5c60, [0.2, 0.08, 0.11], { at: [xc - 0.01, 0.135 + 0.3, bz + 0.03] });
    b.cyl('wood', 0xb89060, 0.012, 0.012, 1.25, { at: [xc - 0.03, 0.135 + 0.6, bz - 0.02], rot: [0.08, 0, 0.12] }, 8);
    b.cyl('cloth', 0x8a8a84, 0.05, 0.07, 0.16, { at: [xc - 0.01, 0.135 + 0.14, bz] }, 10);
    // The bin bag hung from the south end under the top tray (yellow, sagging).
    b.box('cloth', 0xc8a83a, [w - 0.08, 0.5, 0.16], { at: [xc, K.h - 0.29, K.z0 + 0.1] });
    b.box('cloth', 0xb89830, [w - 0.12, 0.08, 0.13], { at: [xc, K.h - 0.57, K.z0 + 0.1] });
    // On the top tray: two spray bottles, a towel roll lying down, a folded cloth.
    for (const [z, c] of [[zc + 0.08, 0x40a0d0], [zc + 0.17, 0xe8e0d0]] as const) {
      b.cyl('plastic', c, 0.03, 0.033, 0.16, { at: [xc + 0.06, K.h + 0.08, z] }, 12);
      b.box('plastic', 0xf0f0ec, [0.03, 0.05, 0.05], { at: [xc + 0.06, K.h + 0.185, z] });
      b.box('plastic', 0xc02a2a, [0.012, 0.03, 0.012], { at: [xc + 0.06, K.h + 0.17, z - 0.03] });
    }
    b.cyl('paper', 0xf0eee6, 0.055, 0.055, 0.2, { at: [xc - 0.06, K.h + 0.055, zc - 0.1], rot: [HALF_PI, 0, 0] }, 14);
    b.box('cloth', 0x5a8ac0, [0.14, 0.03, 0.12], { at: [xc - 0.07, K.h + 0.015, zc + 0.12], rot: [0, 0.2, 0] });
  }

  // ---- The cable tray along the west wall under the duct's collar: a wire tray on brackets, four cables in it, two sagging
  // loops out of it.
  {
    const z0 = 5.98;
    const z1 = 11.9;
    const len = z1 - z0;
    const zm = (z0 + z1) / 2;
    const tx = xw + 0.075;
    b.box('steel', STEEL, [0.11, 0.004, len], { at: [tx, TRAY_Y, zm] });
    for (const dx of [-0.055, 0.055]) b.box('steel', STEEL, [0.004, 0.04, len], { at: [tx + dx, TRAY_Y + 0.02, zm] });
    for (let z = z0 + 0.3; z < z1; z += 0.9) {
      b.box('steel', 0x6a6e76, [0.13, 0.012, 0.025], { at: [xw + 0.065, TRAY_Y - 0.008, z] });
      b.box('steel', 0x6a6e76, [0.012, 0.08, 0.025], { at: [xw + 0.006, TRAY_Y - 0.04, z] });
    }
    const cables: Array<[number, number, number]> = [
      [-0.03, 0.011, 0x1a1a1c],
      [-0.005, 0.009, 0x3a3a3e],
      [0.018, 0.008, 0x8a4a22],
      [0.036, 0.007, 0xd0d0c8],
    ];
    for (const [dx, r, c] of cables) b.cyl('rubber', c, r, r, len, { at: [tx + dx, TRAY_Y + 0.004 + r, zm], rot: [HALF_PI, 0, 0] }, 8);
    // Two loops sag out of the tray between brackets (pulled loose for a new run).
    for (const [za, zb, sag, c] of [[6.65, 7.45, 0.16, 0x1a1a1c], [10.2, 10.95, 0.12, 0x3a3a3e]] as const) {
      const mid = (za + zb) / 2;
      // Out over the tray's outer lip (x tx + 0.055, top TRAY_Y + 0.04), down into the sag and back.
      const ends = (z: number, toward: number): V3[] => [[tx + 0.025, TRAY_Y + 0.02, z], [tx + 0.062, TRAY_Y + 0.056, z + toward * 0.08]];
      const [a0, a1] = ends(za, 1);
      const [b0, b1] = ends(zb, -1);
      b.tube('rubber', c, [a0 as V3, a1 as V3, [tx + 0.085, TRAY_Y - sag * 0.6, za + (mid - za) * 0.5], [tx + 0.088, TRAY_Y - sag, mid], [tx + 0.085, TRAY_Y - sag * 0.6, zb - (zb - mid) * 0.5], b1 as V3, b0 as V3], 0.008, undefined, 6, 20);
    }
  }

  // ---- Two cables down the east wall from the electrical panel to a wall socket, a plug in it and a coiled cord at its foot.
  {
    const sx = xe - 0.024;
    for (const [dz, c] of [[-0.03, 0x2a2a2e], [0.02, 0xd0d0c8]] as const) {
      b.cyl('rubber', c, 0.006, 0.006, 1.3 - 0.36, { at: [sx - 0.008, (1.3 + 0.36) / 2, 7.42 + dz] }, 6);
      for (let y = 0.55; y < 1.25; y += 0.3) b.box('plastic', 0xd8d8d0, [0.008, 0.012, 0.018], { at: [sx - 0.0155, y, 7.42 + dz] });
    }
    box('plastic', 0xe4e2da, [sx - 0.02, 0.26, 7.34], [sx + 0.012, 0.36, 7.5]);
    b.box('plastic', 0x2a2a2e, [0.03, 0.04, 0.035], { at: [sx - 0.035, 0.31, 7.38] });
    b.tube('rubber', 0x2a2a2e, [[sx - 0.05, 0.31, 7.38], [sx - 0.07, 0.2, 7.36], [sx - 0.08, 0.05, 7.34], [sx - 0.1, 0.01, 7.3]], 0.0055, undefined, 6, 12);
    for (let i = 0; i < 3; i++) b.torus('rubber', 0x2a2a2e, 0.07 - i * 0.006, 0.0055, { at: [sx - 0.14 + i * 0.008, 0.006 + i * 0.008, 7.22 - i * 0.006], rot: [HALF_PI, 0, 0] }, 5, 20);
  }

  // ---- P7-328: the east wall between the carton stack and the electrical panel (a plain teal wainscot at rat height, the
  // corridor's mouth): a pipe pair out from behind the carton stack along the wall at knee height on stand-off clips, a gate
  // valve with a red handwheel on the grey one, both turning up by the panel to the ceiling (a pressure gauge on the copper
  // riser), and over them a staff safety board (an aluminium frame, a shift grid, a first aid card, a caution card; no text).
  {
    const R = EAST_RISERS;
    const x = xe - R.out;
    const yTop = 3.3;
    const clip = (r: number, at: V3, along: 'y' | 'z'): void => {
      b.torus('steel', 0x5a5e64, r + 0.003, 0.003, { at, rot: along === 'y' ? [HALF_PI, 0, 0] : [0, 0, 0] }, 4, 12);
      box('steel', 0x5a5e64, [x + r, at[1] - 0.012, at[2] - 0.006], [xe, at[1] + 0.012, at[2] + 0.006]);
    };
    for (const [y, zUp, r, c] of [[R.yA, R.zA, 0.02, 0x8e949a], [R.yB, R.zB, 0.013, 0xb07848]] as const) {
      // Along the wall (out from behind the stack), the elbow, up to the ceiling.
      b.cyl('steel', c, r, r, zUp - R.z0, { at: [x, y, (R.z0 + zUp) / 2], rot: [HALF_PI, 0, 0] }, 10);
      b.sphere('steel', c, r * 1.12, { at: [x, y, zUp] }, 10);
      b.cyl('steel', c, r, r, yTop - y, { at: [x, (yTop + y) / 2, zUp] }, 10);
      for (const z of [R.z0 + 0.25, R.z0 + 0.62]) clip(r, [x, y, z], 'z');
      for (let yc = y + 0.45; yc < yTop - 0.1; yc += 0.8) clip(r, [x, yc, zUp], 'y');
    }
    // The gate valve on the grey pipe: a flanged body round the run, the stem out to the corridor, a red handwheel, 3 spokes.
    {
      const y = R.yA;
      const z = R.z0 + 0.44;
      b.cyl('metal', 0x5a5e64, 0.03, 0.03, 0.1, { at: [x, y, z], rot: [HALF_PI, 0, 0] }, 12);
      for (const dz of [-0.055, 0.055]) b.cyl('metal', 0x4a4e54, 0.034, 0.034, 0.012, { at: [x, y, z + dz], rot: [HALF_PI, 0, 0] }, 12);
      b.cyl('steel', 0x9aa0a8, 0.006, 0.006, 0.07, { at: [x - 0.05, y, z], rot: [0, 0, HALF_PI] }, 6);
      b.torus('paint', 0xb82020, 0.04, 0.005, { at: [x - 0.085, y, z], rot: [0, HALF_PI, 0] }, 6, 18);
      for (let k = 0; k < 3; k++) b.box('paint', 0xa01c1c, [0.006, 0.08, 0.006], { at: [x - 0.085, y, z], rot: [(k * Math.PI) / 3, 0, 0] });
    }
    // The pressure gauge on the copper riser: a dial facing the corridor, a pale face and a dark needle.
    {
      const y = 0.98;
      const z = R.zB;
      b.cyl('steel', 0x8a8e94, 0.004, 0.004, 0.04, { at: [x - 0.03, y, z], rot: [0, 0, HALF_PI] }, 6);
      b.cyl('metal', 0x3a3e44, 0.034, 0.034, 0.022, { at: [x - 0.06, y, z], rot: [0, 0, HALF_PI] }, 16);
      b.cyl('paper', 0xe8e4d8, 0.028, 0.028, 0.002, { at: [x - 0.072, y, z], rot: [0, 0, HALF_PI] }, 16);
      b.box('paint', 0x1a1a1a, [0.001, 0.022, 0.003], { at: [x - 0.0735, y + 0.004, z + 0.004], rot: [0.6, 0, 0] });
      b.box('paint', 0xc02020, [0.001, 0.012, 0.004], { at: [x - 0.0735, y + 0.018, z - 0.012], rot: [-0.7, 0, 0] });
    }
    // The safety board: an aluminium frame round a white board, the sheets pinned on it.
    const S = SAFETY_BOARD;
    const xf = xe - 0.016;
    box('steel', 0xa8acb0, [xf, S.y0 - 0.02, S.z0 - 0.02], [xe, S.y1 + 0.02, S.z1 + 0.02]);
    box('paint', 0xe4e6e2, [xf - 0.002, S.y0, S.z0], [xf, S.y1, S.z1]);
    const xs = xf - 0.003;
    // The shift grid: a sheet with a dark header bar and ruled rows and columns.
    {
      const z0 = S.z0 + 0.03;
      const z1 = z0 + 0.21;
      const y1 = S.y1 - 0.04;
      const y0 = y1 - 0.29;
      box('paper', 0xf0eee6, [xs, y0, z0], [xs + 0.001, y1, z1]);
      box('paint', 0x2a3a5a, [xs - 0.0006, y1 - 0.03, z0 + 0.01], [xs, y1 - 0.01, z1 - 0.01]);
      for (let i = 0; i < 7; i++) box('paint', 0x8a8e96, [xs - 0.0006, y1 - 0.06 - i * 0.032, z0 + 0.01], [xs, y1 - 0.057 - i * 0.032, z1 - 0.01]);
      for (let j = 1; j < 5; j++) box('paint', 0x8a8e96, [xs - 0.0006, y0 + 0.02, z0 + 0.01 + j * 0.038], [xs, y1 - 0.045, z0 + 0.013 + j * 0.038]);
      // A few cells inked in (marker ticks).
      for (const [i, j] of [[0, 1], [1, 3], [2, 0], [3, 2], [4, 4], [5, 1]] as const) box('paint', 0x2a4a9a, [xs - 0.0008, y1 - 0.082 - i * 0.032, z0 + 0.018 + j * 0.038], [xs - 0.0002, y1 - 0.066 - i * 0.032, z0 + 0.04 + j * 0.038]);
      b.sphere('plastic', 0xc8281f, 0.006, { at: [xs - 0.004, y1 - 0.008, (z0 + z1) / 2] }, 6);
    }
    // The first aid card: green with a white cross; the caution card: yellow with a black edged triangle.
    {
      const z0 = S.z1 - 0.18;
      const z1 = S.z1 - 0.03;
      const yc = S.y1 - 0.13;
      box('paper', 0x2a8a4a, [xs, yc - 0.09, z0], [xs + 0.001, yc + 0.09, z1]);
      const zc = (z0 + z1) / 2;
      box('paper', 0xf4f4ee, [xs - 0.0006, yc - 0.045, zc - 0.014], [xs, yc + 0.045, zc + 0.014]);
      box('paper', 0xf4f4ee, [xs - 0.0006, yc - 0.014, zc - 0.045], [xs, yc + 0.014, zc + 0.045]);
      b.sphere('plastic', 0xc8281f, 0.006, { at: [xs - 0.004, yc + 0.08, zc] }, 6);
      const yw = S.y0 + 0.1;
      box('paper', 0xe8c020, [xs, yw - 0.07, z0 + 0.01], [xs + 0.001, yw + 0.07, z1 - 0.01]);
      b.group({ at: [xs - 0.0004, yw - 0.005, zc], rot: [0, -HALF_PI, 0] }, () => {
        const tri = new THREE.Shape([new THREE.Vector2(-0.05, -0.04), new THREE.Vector2(0.05, -0.04), new THREE.Vector2(0, 0.045)]);
        b.add('paint', 0x1a1a1a, new THREE.ShapeGeometry(tri), {});
      });
      b.box('paint', 0xe8c020, [0.0008, 0.034, 0.008], { at: [xs - 0.0009, yw - 0.008, zc] });
      b.sphere('plastic', 0x2a62b0, 0.006, { at: [xs - 0.004, yw + 0.06, zc] }, 6);
    }
  }

  // ---- The service gaps.
  for (const isl of ISLANDS) dressGap(b, isl, solid);

  return { solids };
}

function box3(b: PartBuilder, mat: Parameters<PartBuilder['box']>[0], color: number, min: V3, max: V3): void {
  b.box(mat, color, [max[0] - min[0], max[1] - min[1], max[2] - min[2]], { at: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2] });
}

/** The wiring behind one island's machines (both backs), and the floor things in its gap. */
function dressGap(b: PartBuilder, isl: Island, solid: (min: V3, max: V3, tag: string, surface: Surface) => void): void {
  const xa = isl.chimneyX1 + 0.08;
  const xb = isl.x1 - MACHINE.cap - 0.02;
  const len = xb - xa;
  const xm = (xa + xb) / 2;
  const isB = isl.id === ISLAND_B.id;
  const gz = (isl.gap0 + isl.gap1) / 2;
  for (const [face, out] of [[isl.gap0, 1], [isl.gap1, -1]] as const) {
    const z = face + out * 0.022;
    // The loom: three cables along the back at 0.3 m, tied every 27 cm.
    const loom: Array<[number, number, number, number]> = [
      [0, 0.3, 0.007, 0x1c1c1e],
      [0.008, 0.314, 0.0055, 0x4a4a50],
      [-0.004, 0.288, 0.005, 0x7a3a28],
    ];
    for (const [dz, y, r, c] of loom) b.cyl('rubber', c, r, r, len, { at: [xm, y, z + out * dz], rot: [0, 0, HALF_PI] }, 6);
    for (let x = xa + 0.12; x < xb; x += 0.27) b.cyl('plastic', 0x8a8c88, 0.0115, 0.0115, 0.005, { at: [x, 0.3, z + out * 0.002], rot: [0, 0, HALF_PI] }, 8);
    // The riser at the chimney's east edge: the loom goes up to the cover.
    b.cyl('rubber', 0x1c1c1e, 0.009, 0.009, isl.top - 0.04 - 0.3, { at: [xa - 0.02, (isl.top - 0.04 + 0.3) / 2, z] }, 6);
    b.cyl('rubber', 0x4a4a50, 0.007, 0.007, isl.top - 0.04 - 0.3, { at: [xa - 0.002, (isl.top - 0.04 + 0.3) / 2, z + out * 0.004] }, 6);
    // A junction box behind every machine east of the chimney, its LED, its drop cable to the loom.
    for (let i = 0; i < MACHINE.n; i++) {
      const x = machineX(isl, i);
      // (None right beside a gap bake fill, x 2.6 to 9.8 every 1.8 m: a small part there bakes white.)
      if (x < xa + 0.12 || GAP_FILL_X.some((f) => Math.abs(f - x) < 0.2) || (isB && Math.abs(GAP_LAMP.x - x) < 0.25)) continue;
      const zb = face + out * (0.012 + 0.016);
      b.box('paint', 0x3e4248, [0.11, 0.08, 0.032], { at: [x, 0.5, zb] });
      b.box('glow', (i * 5 + (out > 0 ? 1 : 0)) % 7 === 0 ? 0xffa030 : 0x40ff70, [0.008, 0.008, 0.004], { at: [x + 0.035, 0.52, zb + out * 0.017] });
      b.cyl('rubber', 0x1c1c1e, 0.005, 0.005, 0.16, { at: [x - 0.03, 0.38, z + out * 0.004] }, 6);
      // Its feed up to the machine's board (under the stiffener rib), and the ball feed's spout off the supply pipe.
      b.cyl('rubber', 0x3a3a3e, 0.004, 0.004, 0.36, { at: [x + 0.03, 0.72, face + out * 0.012] }, 6);
      b.cyl('steel', 0x8a9098, 0.011, 0.011, 0.15, { at: [x + 0.13, 1.035, face + out * 0.03] }, 8);
      box3(b, 'steel', 0x7a8088, [x + 0.115, 0.955, Math.min(face, face + out * 0.042)], [x + 0.145, 0.99, Math.max(face, face + out * 0.042)]);
    }
    // In the chimney (flat, 1 to 2 mm proud: the wall kicks use these backs): a caution sticker (a pale serial plate there
    // baked white), kept 0.3 m off the gap's bake fills (x 2.6; a small part beside a fill bakes white).
    const zs = face + out * 0.006;
    const zt = (d: number): [number, number] => [Math.min(zs, zs + out * d), Math.max(zs, zs + out * d)];
    {
      const [a0, a1] = zt(0.0015);
      box3(b, 'paper', 0xc8a030, [2.2, 0.93, a0], [2.34, 0.975, a1]);
      const [c0, c1] = zt(0.0025);
      for (let k = 0; k < 3; k++) b.group({ at: [2.225 + k * 0.045, 0.9525, (c0 + c1) / 2], rot: [0, 0, 0.7] }, () => b.box('paint', 0x1e1e1e, [0.01, 0.045, c1 - c0], {}));
    }
    // P7-284: the south back gets the north back's ball supply pipe and brackets too (each machine's spout drops off it).
    if (out > 0) {
      const p0 = xa - 0.03;
      const p1 = isl.x1 - 0.05;
      b.cyl('steel', 0x9aa0a8, 0.018, 0.018, p1 - p0, { at: [(p0 + p1) / 2, 1.12, face + 0.03], rot: [0, 0, HALF_PI] }, 10);
      for (let x = isl.x0 + 1.1; x < isl.x1 - 0.3; x += 1.1) box3(b, 'steel', 0x6a6e76, [x - 0.01, 1.08, face], [x + 0.01, 1.14, face + 0.05]);
    }
  }
  // Floor things.
  const carton = (x: number, z: number, w: number, d: number, h: number, y: number, yaw: number, tag: string | null, color: number): void => {
    b.group({ at: [x, y, z], rot: [0, yaw, 0] }, () => {
      b.box('cardboard', color, [w, h, d], { at: [0, h / 2, 0] });
      b.box('paper', 0xd8c8a0, [0.06, 0.002, d + 0.002], { at: [0, h + 0.001, 0] });
      labelQuad(b, LABEL_ATLAS.carton, Math.min(0.26, d * 0.9), h * 0.5, { at: [-w / 2 - 0.001, h * 0.45, 0], rot: [0, -HALF_PI, 0] });
    });
    if (tag) solid([x - w / 2 - 0.01, y, z - d / 2 - 0.01], [x + w / 2 + 0.01, y + h, z + d / 2 + 0.01], tag, 'cardboard');
  };
  const coil = (x: number, z: number): void => {
    for (let i = 0; i < 4; i++) b.torus('rubber', i % 2 ? 0x2a2a2e : 0x1c1c1e, 0.075 - i * 0.005, 0.0065, { at: [x + i * 0.006, 0.0065 + i * 0.0075, z - i * 0.004], rot: [HALF_PI, 0, 0] }, 5, 22);
  };
  if (isB) {
    // The folded step ladder leaning on the south back's supply pipe, shoved in skewed (P7-328: square to the back, the camera
    // down the gap saw it edge on, its treads as shelf brackets; turned, both stiles show with the treads between them).
    const L = GAP_LADDER;
    const w = L.x1 - L.x0;
    const ladder = (): void => {
      for (const sx of [-1, 1]) {
        // The front stile (a channel: a lit face and a dark return), the rear leg folded against it, the rubber foot.
        b.box('metal', 0x9a9ea2, [0.03, L.h - 0.04, 0.022], { at: [sx * (w / 2 - 0.015), (L.h - 0.04) / 2, 0] });
        b.box('metal', 0x5e6266, [0.004, L.h - 0.06, 0.018], { at: [sx * (w / 2 - 0.032), (L.h - 0.06) / 2, 0.001] });
        b.box('metal', 0x7e8286, [0.024, L.h - 0.12, 0.016], { at: [sx * (w / 2 - 0.015), (L.h - 0.12) / 2, -0.03] });
        b.box('rubber', 0x1a1a1c, [0.034, 0.025, 0.03], { at: [sx * (w / 2 - 0.015), 0.012, 0] });
        b.box('rubber', 0x1a1a1c, [0.028, 0.02, 0.022], { at: [sx * (w / 2 - 0.015), 0.01, -0.03] });
      }
      // The treads: ribbed steps with a dark front lip, right across between the stiles.
      for (let y = 0.28; y < L.h - 0.2; y += 0.26) {
        b.box('metal', 0x8a8e92, [w - 0.03, 0.02, 0.07], { at: [0, y, 0.014] });
        b.box('metal', 0x4a4e52, [w - 0.03, 0.026, 0.006], { at: [0, y - 0.003, 0.05] });
      }
      // The rear legs' cross brace, the spreader strap folded down the side, the top cap.
      b.box('metal', 0x6e7276, [w - 0.04, 0.016, 0.01], { at: [0, 0.42, -0.03] });
      b.box('steel', 0xa0a4a8, [0.004, 0.36, 0.012], { at: [w / 2 + 0.002, 0.62, -0.014], rot: [0.06, 0, 0] });
      b.box('plastic', 0x2a2a2e, [w + 0.02, 0.05, 0.064], { at: [0, L.h - 0.03, -0.006] });
      b.box('plastic', 0xc8a020, [w - 0.06, 0.004, 0.04], { at: [0, L.h - 0.003, -0.006] });
    };
    // Built round its foot, leant back, then turned about the vertical (`gapLadderPlacement` places it; the test checks the gap).
    const G = gapLadderPlacement(isl);
    b.group({ at: [G.x, 0, G.z], rot: [0, G.yaw, 0] }, () => b.group({ rot: [-G.lean, 0, 0] }, ladder));
    solid(G.min, G.max, 'gap_ladder', 'metal');
    carton(5.75, isl.gap1 - 0.042 - 0.13, 0.3, 0.26, 0.22, 0, 0, 'gap_carton_1', 0xc4a474);
    carton(5.74, isl.gap1 - 0.052 - 0.11, 0.26, 0.22, 0.17, 0.22, 0.07, null, 0xb08e60);
    carton(8.05, isl.gap0 + 0.05 + 0.12, 0.34, 0.24, 0.26, 0, -0.05, 'gap_carton_2', 0xc8a878);
    coil(4.75, gz + 0.03);
    // The caged inspection lamp hung under the cover by its cord (its warm pool is a bake fill).
    const lx = GAP_LAMP.x;
    const yc = isl.top - 0.03;
    b.cyl('steel', 0x8a8e96, 0.004, 0.004, 0.04, { at: [lx, yc - 0.02, gz] }, 6);
    b.cyl('rubber', 0xc86a20, 0.004, 0.004, 0.16, { at: [lx, yc - 0.12, gz] }, 6);
    b.cyl('plastic', 0x2a2a2e, 0.016, 0.014, 0.1, { at: [lx, yc - 0.25, gz] }, 10);
    b.sphere('glow', 0xffe4b8, 0.024, { at: [lx, yc - 0.33, gz] }, 10);
    for (let k = 0; k < 4; k++) b.box('steel', 0x6a6e76, [0.003, 0.09, 0.003], { at: [lx + Math.cos((k * Math.PI) / 2) * 0.034, yc - 0.33, gz + Math.sin((k * Math.PI) / 2) * 0.034] });
    b.torus('steel', 0x6a6e76, 0.034, 0.002, { at: [lx, yc - 0.375, gz], rot: [HALF_PI, 0, 0] }, 4, 14);
  } else {
    carton(6.9, isl.gap1 - 0.05 - 0.13, 0.28, 0.26, 0.24, 0, 0.04, 'gap_a_carton', 0xc4a474);
    coil(4.4, gz);
  }
}
