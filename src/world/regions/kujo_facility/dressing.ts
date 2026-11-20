import type { Surface } from '../../../systems/noise';
import { hashUnit } from '../../../render/flicker';
import type { DecalPlacement } from '../../prefabs/decals';
import { LABEL_ATLAS, labelQuad } from '../../prefabs/labelAtlas';
import { EXT_AXIS_Z, EXT_H, EXT_R, fireExtinguisher } from '../../prefabs/library/fireExtinguisher';
import type { PartBuilder, V3 } from '../../prefabs/parts';
import type { PropMatId } from '../../prefabs/propMats';
import { APRON, CEIL, HALF_PI, HALL, HALL_STACKS, OFFICE, W_N, type HallStack } from './layout';

/**
 * P7-285: the security office and the conveyor hall furnished (the P7-273 environment audit found both bare cold panels with a
 * few crates, 41 to 46% blank at the game camera). Everything is drawn on the office's (`o`) and the hall's (`n`) part builders,
 * so it draws only with its rooms; the solids come back as colliders and the decals for the region's DecalBatch.
 *
 *   The office: a second desk on the south wall (a flat monitor on a dim standby screen, keyboard and mouse, a stack of papers
 *     and the coffee ring sheets, a mug, binders, a phone, a drawer pedestal, a waste basket under it), a cork board over it,
 *     a swivel chair on a floor mat, a shredder with its bin window full of strips, a whiteboard with a marker flow chart (no
 *     lettering), a wall air conditioner, a snake plant in a charcoal pot against the west wall between the two desks.
 *     The desk stands from x 10.7: the gas lamps' render only light reaches through the wall (`GAS_LAMP_REACH` in index.ts).
 *   The hall: hazard paint (a walkway from the vestibule, the storage bay line along the cartons, a hatched keep clear box
 *     under a wall panel), the third carton stack is a pallet of four sealed blue drums, another drum pallet by the east wall, a
 *     flatbed trolley with cartons and a small drum parked between the south wall and the first stack, empty pallets stacked
 *     in the west corner, an electrical panel and a fire extinguisher on the south wall, strapping offcuts on the floor.
 *
 * Nothing stands on a route, an anchor, a staff or evac walk, M44's fuse spot or a hall camera's view: `dressing.test.ts`.
 */

export interface KujoDressSolid {
  min: V3;
  max: V3;
  tag: string;
  surface: Surface;
}

export interface KujoDressing {
  solids: KujoDressSolid[];
  decals: DecalPlacement[];
}

/** The office's second desk on the south wall, its drawer pedestal under the east end, the chair before it. */
export const DESK2 = { x0: 10.7, x1: 12.3, z0: OFFICE.z0, z1: OFFICE.z0 + 0.7, top: 0.74 } as const;
export const PEDESTAL = { x0: 11.86, x1: 12.28, z0: OFFICE.z0 + 0.05, z1: OFFICE.z0 + 0.66 } as const;
export const CHAIR2 = { x: 11.48, z: 7.36 } as const;
export const SHREDDER = { x0: 12.44, x1: 12.84, z0: OFFICE.z0 + 0.02, z1: OFFICE.z0 + 0.32, h: 0.64 } as const;
export const BOARD = { x0: 12.35, x1: 13.75, y0: 0.98, y1: 1.86 } as const;
export const POT = { x: 9.52, z: 7.0, r: 0.15, h: 0.32 } as const;
export const BASKET = { x: 11.0, z: 6.42, r: 0.12, h: 0.3 } as const;
/** The hall's trolley (between the south wall and the first carton stack) and the stacks drawn as drum pallets. */
export const CART = { x0: 15.24, x1: 16.12, z0: W_N.z1 + 0.15, z1: W_N.z1 + 0.68, deck: 0.2 } as const;
export const DRUM_PALLETS: readonly HallStack[] = [
  ...HALL_STACKS.filter((s) => s.drums),
  { x0: 23.85, x1: 24.85, z0: 13.4, z1: 14.4, top: 0.98, color: 0x3e6a4e, drums: true },
];
export const EMPTY_PALLETS = { x0: 9.3, x1: 10.5, z0: 18.6, z1: 19.8, n: 4 } as const;
export const PANEL = { x0: 13.95, x1: 14.45, y0: 1.15, y1: 1.75, d: 0.12 } as const;
/** P7-328: a caged bulkhead lamp on a wall: the wall point under it and the way it faces (+1 east, -1 west). */
export interface Bulkhead {
  at: V3;
  face: 1 | -1;
}
export const CORNER_LAMP: Bulkhead = { at: [HALL.x0, 2.3, (EMPTY_PALLETS.z0 + EMPTY_PALLETS.z1) / 2], face: 1 };
/** Where the corner lamp's pool (its bake fill in index.ts) is centred: 0.6 m off the wall, 1.5 m up. */
export const cornerLampPool = (): V3 => [CORNER_LAMP.at[0] + 0.6, 1.5, CORNER_LAMP.at[2]];
export const DOCK_LAMPS: readonly Bulkhead[] = [
  { at: [APRON.x0, 2.4, 20.8], face: 1 },
  { at: [APRON.x1, 2.4, 20.8], face: -1 },
];

/** A caged bulkhead lamp facing along x off its wall: the back plate, the body, the lit lens, the cage, its conduit up the wall. */
function bulkhead(b: PartBuilder, L: Bulkhead): void {
  b.group({ at: L.at, rot: [0, L.face > 0 ? 0 : Math.PI, 0] }, () => {
    b.box('paint', 0x4a5258, [0.02, 0.2, 0.16], { at: [0.01, 0, 0] });
    b.cyl('metal', 0x5c666c, 0.062, 0.066, 0.06, { at: [0.05, 0, 0], rot: [0, 0, -HALF_PI] }, 16);
    // P7-329: the lens a cool grey under the glow's 2.6 (0xe8f2ff burned a hot white core): about 1.1 to 1.4 linear, lit, not blown.
    b.sphere('glow', 0xaab8c4, 0.054, { at: [0.08, 0, 0], scale: [0.55, 1, 1] }, 14);
    b.torus('metal', 0x4a5258, 0.058, 0.005, { at: [0.082, 0, 0], rot: [0, HALF_PI, 0] }, 4, 16);
    for (const a of [0, Math.PI / 3, (2 * Math.PI) / 3]) b.box('metal', 0x4a5258, [0.006, 0.118, 0.006], { at: [0.112, 0, 0], rot: [a, 0, 0] });
    b.cyl('metal', 0x7a848a, 0.011, 0.011, 0.5, { at: [0.016, 0.35, 0] }, 8);
  });
}
export const EXT_X = 14.78;
/** The hall's south wall face. */
const ZS = W_N.z1;

/** The desk's and the whiteboard's things are placed from these origins (the desk stands 0.6 m east of where it was drawn, out of
 * the gas lamp's reach through the wall). */
const X = DESK2.x0 - 10.1;
const WX = BOARD.x0 - 12.1;
const DARK = 0x2a2c30;
const YELLOW = 0xc8a820;
const HAZ_DARK = 0x20242a;

export function dressKujo(office: PartBuilder, hall: PartBuilder): KujoDressing {
  const solids: KujoDressSolid[] = [];
  const decals: DecalPlacement[] = [];
  const solid = (min: V3, max: V3, tag: string, surface: Surface): void => {
    solids.push({ min, max, tag, surface });
  };
  const boxOf = (b: PartBuilder) => (mat: PropMatId, color: number, min: V3, max: V3, rot?: V3): void => {
    b.box(mat, color, [max[0] - min[0], max[1] - min[1], max[2] - min[2]], { at: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], ...(rot ? { rot } : {}) });
  };
  const ob = boxOf(office);
  const hb = boxOf(hall);
  const h = (i: number, s: number): number => hashUnit(i, 2850 + s);

  // ================================ The office ================================
  const zw = OFFICE.z0;
  // ---- The desk: a pale laminate top with a dark edge band, a steel end panel, a modesty panel, the drawer pedestal.
  {
    const D = DESK2;
    const T = D.top;
    ob('paint', 0xc4c8c6, [D.x0, T - 0.025, D.z0 + 0.004], [D.x1, T, D.z1]);
    ob('plastic', 0x3a4044, [D.x0, T - 0.025, D.z1], [D.x1, T, D.z1 + 0.004]);
    ob('plastic', 0x3a4044, [D.x0 - 0.004, T - 0.025, D.z0 + 0.004], [D.x0, T, D.z1 + 0.004]);
    ob('plastic', 0x3a4044, [D.x1, T - 0.025, D.z0 + 0.004], [D.x1 + 0.004, T, D.z1 + 0.004]);
    ob('paint', 0x5c646a, [D.x0 + 0.01, 0, D.z0 + 0.04], [D.x0 + 0.04, T - 0.025, D.z1 - 0.04]);
    ob('rubber', 0x24282c, [D.x0 + 0.006, 0, D.z0 + 0.04], [D.x0 + 0.044, 0.012, D.z1 - 0.04]);
    ob('paint', 0x5c646a, [D.x0 + 0.04, 0.3, D.z0 + 0.02], [PEDESTAL.x0, T - 0.025, D.z0 + 0.04]);
    const P = PEDESTAL;
    ob('paint', 0x5c646a, [P.x0, 0.03, P.z0], [P.x1, T - 0.025, P.z1]);
    ob('rubber', 0x24282c, [P.x0 + 0.02, 0, P.z0 + 0.02], [P.x1 - 0.02, 0.03, P.z1 - 0.02]);
    // Three drawers (a shallow one over two deep), their pulls; a key lock in the top one.
    const fronts: Array<[number, number]> = [[0.5, 0.69], [0.27, 0.49], [0.04, 0.26]];
    for (const [y0, y1] of fronts) {
      ob('paint', 0x6e787e, [P.x0 + 0.012, y0, P.z1], [P.x1 - 0.012, y1, P.z1 + 0.008]);
      ob('metal', 0x9aa2a8, [P.x0 + 0.13, y1 - 0.045, P.z1 + 0.008], [P.x1 - 0.13, y1 - 0.03, P.z1 + 0.022]);
    }
    office.cyl('metal', 0xb0b6ba, 0.008, 0.008, 0.006, { at: [P.x1 - 0.05, 0.66, P.z1 + 0.011], rot: [HALF_PI, 0, 0] }, 8);
    solid([D.x0, T - 0.025, D.z0], [D.x1, T, D.z1], 'office_desk2', 'wood');
    solid([D.x0, 0, D.z0], [D.x0 + 0.045, T - 0.025, D.z1], 'office_desk2_end', 'metal');
    solid([P.x0, 0, P.z0], [P.x1, T - 0.025, P.z1 + 0.02], 'office_pedestal', 'metal');

    // The monitor on its stand (a dim standby screen with a few panes on it, no text), its power light.
    const mx = X + 10.88;
    const mz = D.z0 + 0.28;
    ob('plastic', DARK, [mx - 0.11, T, mz - 0.08], [mx + 0.11, T + 0.012, mz + 0.08]);
    ob('plastic', DARK, [mx - 0.025, T + 0.012, mz - 0.03], [mx + 0.025, T + 0.26, mz]);
    const sz = mz + 0.02;
    ob('plastic', 0x30333a, [mx - 0.27, T + 0.18, sz - 0.02], [mx + 0.27, T + 0.5, sz + 0.02]);
    ob('glow', 0x14222c, [mx - 0.254, T + 0.196, sz + 0.02], [mx + 0.254, T + 0.484, sz + 0.0215]);
    ob('glow', 0x22384a, [mx - 0.235, T + 0.3, sz + 0.0215], [mx + 0.02, T + 0.466, sz + 0.0222]);
    for (let k = 0; k < 4; k++) ob('glow', 0x31506a, [mx - 0.225, T + 0.43 - k * 0.032, sz + 0.0222], [mx - 0.225 + 0.12 + 0.1 * h(k, 1), T + 0.438 - k * 0.032, sz + 0.0226]);
    ob('glow', 0x1c3242, [mx + 0.04, T + 0.214, sz + 0.0215], [mx + 0.235, T + 0.39, sz + 0.0222]);
    ob('glow', 0x2a8040, [mx + 0.235, T + 0.186, sz + 0.02], [mx + 0.243, T + 0.19, sz + 0.0225]);
    // The keyboard, a mouse on its pad, the mouse's lead to the back.
    const kz = D.z0 + 0.52;
    ob('plastic', 0x2e3236, [mx - 0.22, T, kz - 0.07], [mx + 0.22, T + 0.02, kz + 0.07]);
    for (let k = 0; k < 4; k++) ob('plastic', 0x4a4e54, [mx - (k === 3 ? 0.1 : 0.2), T + 0.02, kz - 0.05 + k * 0.03 - 0.009], [mx + (k === 3 ? 0.1 : 0.2), T + 0.026, kz - 0.05 + k * 0.03 + 0.009]);
    ob('rubber', 0x24282c, [X + 11.14, T, kz - 0.09], [X + 11.36, T + 0.003, kz + 0.09]);
    office.sphere('plastic', 0x2e3236, 0.03, { at: [X + 11.25, T + 0.014, kz], scale: [0.65, 0.42, 1] }, 10);
    office.tube('plastic', DARK, [[X + 11.25, T + 0.006, kz - 0.03], [X + 11.22, T + 0.005, kz - 0.14], [X + 11.1, T + 0.005, D.z0 + 0.14], [X + 11.02, T + 0.005, D.z0 + 0.06]], 0.003, undefined, 4, 10);
    // The papers at the desk's back west corner (loose sheets and a manila folder), the coffee ring sheets before them (a decal).
    for (let k = 0; k < 5; k++) {
      const yaw = (h(k, 2) - 0.5) * 0.3;
      ob('paper', k === 2 ? 0xd8c49a : 0xeeece4, [X + 10.13, T + k * 0.003, D.z0 + 0.05], [X + 10.35, T + 0.003 + k * 0.003, D.z0 + 0.29], [0, yaw, 0]);
    }
    decals.push({ id: 'decal_coffee_ring_papers', pos: [X + 10.34, T + 0.0025, D.z0 + 0.47], yaw: 0.35, scale: 0.62, orient: 'ground' });
    // The mug between the papers and the monitor (white, a handle on its east side).
    office.cyl('enamel', 0xdfe3e3, 0.04, 0.036, 0.095, { at: [X + 10.55, T + 0.0475, D.z0 + 0.15] }, 14);
    office.cyl('paint', 0x2a1c14, 0.035, 0.035, 0.002, { at: [X + 10.55, T + 0.085, D.z0 + 0.15] }, 12);
    office.torus('enamel', 0xdfe3e3, 0.026, 0.006, { at: [X + 10.592, T + 0.05, D.z0 + 0.15], scale: [1, 1, 0.9] }, 5, 10);
    // A desk phone on the east end, a pen cup before it.
    office.cyl('plastic', 0x30363c, 0.032, 0.03, 0.1, { at: [X + 11.58, T + 0.05, D.z0 + 0.6] }, 10);
    for (let k = 0; k < 3; k++) office.cyl('plastic', [0x2a4a9a, 0xb8302a, 0x1c1c1e][k] as number, 0.005, 0.005, 0.14, { at: [X + 11.575 + (k - 1) * 0.012, T + 0.12, D.z0 + 0.6 + (k - 1) * 0.008], rot: [(k - 1) * 0.15, 0, (k - 1) * 0.12] }, 6);
    ob('plastic', 0x2c3034, [X + 11.46, T, D.z0 + 0.1], [X + 11.66, T + 0.05, D.z0 + 0.32], [0, -0.15, 0]);
    ob('plastic', 0x24282c, [X + 11.48, T + 0.05, D.z0 + 0.12], [X + 11.64, T + 0.07, D.z0 + 0.18], [0, -0.15, 0]);

    // Binders standing at the desk's back between the monitor and the phone (a shelf over the desk caught the gas lamp's red
    // through the wall on its underside: the north chamber's render only light reaches 2.4 m), a cork board over the desk.
    const binders = [0x2a4a7a, 0x7a2a2a, 0x3a3e44, 0xb89a20];
    binders.forEach((c, k) => {
      const x = X + 11.18 + k * 0.056;
      ob('paint', c, [x, T, zw + 0.03], [x + 0.05, T + 0.29, zw + 0.25]);
      ob('paper', 0xe8e6de, [x + 0.011, T + 0.17, zw + 0.25], [x + 0.039, T + 0.25, zw + 0.252]);
      ob('metal', 0x8a9298, [x + 0.019, T + 0.05, zw + 0.25], [x + 0.031, T + 0.09, zw + 0.254]);
    });
    {
      const cy0 = 1.22;
      const cy1 = 1.74;
      const cx0 = X + 10.22;
      const cx1 = X + 11.02;
      ob('paint', 0x6a5236, [cx0, cy0, zw], [cx1, cy1, zw + 0.02]);
      ob('paint', 0x9a7a52, [cx0 + 0.025, cy0 + 0.025, zw + 0.02], [cx1 - 0.025, cy1 - 0.025, zw + 0.024]);
      const sheets: Array<[number, number, number, number, number]> = [
        [X + 10.27, 1.36, 0.21, 0.29, 0xf0eee6],
        [X + 10.52, 1.42, 0.21, 0.27, 0xf2e8b0],
        [X + 10.76, 1.3, 0.2, 0.26, 0xe8ecf0],
        [X + 10.62, 1.27, 0.12, 0.09, 0xd8c49a],
      ];
      sheets.forEach(([x, y, w, hh, c], k) => {
        ob('paper', c, [x, y, zw + 0.024 + k * 0.0006], [x + w, y + hh, zw + 0.0252 + k * 0.0006], [0, 0, (h(k, 30) - 0.5) * 0.08]);
        office.sphere('plastic', [0xb8302a, 0x2a4a9a, 0x2e8a52, 0xc8a020][k] as number, 0.008, { at: [x + w / 2, y + hh - 0.02, zw + 0.03] }, 6);
      });
      // A calendar sheet's grid (lines only) on the third sheet.
      for (let k = 0; k < 5; k++) ob('plastic', 0x8a8c90, [X + 10.78, 1.33 + k * 0.04, zw + 0.0262], [X + 10.94, 1.332 + k * 0.04, zw + 0.0268]);
      for (let k = 0; k < 4; k++) ob('plastic', 0x8a8c90, [X + 10.79 + k * 0.045, 1.33, zw + 0.0262], [X + 10.792 + k * 0.045, 1.49, zw + 0.0268]);
    }

    // The swivel chair (back to the room, turned a little) on a grey floor mat.
    ob('rubber', 0x5a6066, [X + 10.3, 0, D.z1 + 0.16], [X + 11.5, 0.003, D.z1 + 1.2]);
    const C = CHAIR2;
    office.group({ at: [C.x, 0, C.z], rot: [0, 0.25, 0] }, () => {
      office.cyl('metal', 0x4a5258, 0.022, 0.022, 0.39, { at: [0, 0.245, 0] }, 8);
      office.cyl('cloth', 0x30383e, 0.2, 0.2, 0.06, { at: [0, 0.47, 0] }, 16);
      office.box('cloth', 0x30383e, [0.36, 0.44, 0.05], { at: [0, 0.76, 0.2], rot: [-0.1, 0, 0] });
      office.box('metal', 0x4a5258, [0.04, 0.2, 0.02], { at: [0, 0.55, 0.19], rot: [-0.1, 0, 0] });
      for (let k = 0; k < 5; k++) {
        const a = (k * Math.PI * 2) / 5 + 0.3;
        office.box('metal', 0x4a5258, [0.4, 0.03, 0.032], { at: [0, 0.065, 0], rot: [0, a, 0] });
        office.sphere('plastic', 0x24282c, 0.024, { at: [Math.cos(a) * 0.19, 0.026, -Math.sin(a) * 0.19] }, 8);
      }
    });
    solids.push({ min: [C.x - 0.03, 0, C.z - 0.03], max: [C.x + 0.03, 0.1, C.z + 0.03], tag: 'office_chair2', surface: 'metal' });
  }

  // ---- The shredder against the wall east of the desk: a dark bin with a window of strips, the head with its slot and light,
  // castors, its lead to a socket; strips on the floor before it.
  {
    const S = SHREDDER;
    const xc = (S.x0 + S.x1) / 2;
    const zc = (S.z0 + S.z1) / 2;
    ob('paint', 0x383c40, [S.x0, 0.03, S.z0], [S.x1, S.h - 0.12, S.z1]);
    ob('paint', 0x2a2e32, [S.x0 - 0.006, S.h - 0.12, S.z0 - 0.006], [S.x1 + 0.006, S.h, S.z1 + 0.006]);
    ob('plastic', 0x0e1012, [S.x0 + 0.06, S.h, zc - 0.006], [S.x1 - 0.06, S.h + 0.002, zc + 0.006]);
    ob('glow', 0x2fb050, [S.x1 - 0.06, S.h, S.z1 - 0.04], [S.x1 - 0.045, S.h + 0.004, S.z1 - 0.025]);
    ob('plastic', 0x50565c, [S.x0 + 0.04, S.h, S.z1 - 0.045], [S.x0 + 0.1, S.h + 0.008, S.z1 - 0.02]);
    // The bin's front: a pull recess, the dark window, the strips heaped in it.
    ob('plastic', 0x1c1f22, [S.x0 + 0.08, S.h - 0.17, S.z1], [S.x1 - 0.08, S.h - 0.14, S.z1 + 0.004]);
    // The window (dark above the heap), the heap of strips filling its lower part with a ragged top, darker and paler strips in it.
    ob('plastic', 0x15181b, [S.x0 + 0.05, 0.1, S.z1], [S.x1 - 0.05, 0.4, S.z1 + 0.003]);
    ob('paper', 0xb4b2a8, [S.x0 + 0.055, 0.105, S.z1 + 0.003], [S.x1 - 0.055, 0.26, S.z1 + 0.0034]);
    for (let k = 0; k < 7; k++) {
      const x = S.x0 + 0.055 + k * 0.0414;
      ob('paper', 0xb4b2a8, [x, 0.26, S.z1 + 0.003], [x + 0.0414, 0.27 + 0.04 * h(k, 31), S.z1 + 0.0034]);
    }
    for (let k = 0; k < 26; k++) {
      const x = S.x0 + 0.075 + 0.25 * h(k, 3);
      const y = 0.125 + 0.13 * h(k, 4);
      office.box('paper', k % 3 === 0 ? 0x7c7a72 : 0xe6e4dc, [0.004, 0.03 + 0.03 * h(k, 5), 0.0006], { at: [x, y, S.z1 + 0.0037], rot: [0, 0, (h(k, 6) - 0.5) * 2.6] });
    }
    for (const [x, z] of [[S.x0 + 0.04, S.z0 + 0.04], [S.x1 - 0.04, S.z0 + 0.04], [S.x0 + 0.04, S.z1 - 0.04], [S.x1 - 0.04, S.z1 - 0.04]] as const) office.cyl('rubber', 0x1c1e20, 0.022, 0.022, 0.024, { at: [x, 0.022, z], rot: [0, 0, HALF_PI] }, 8);
    // Its lead down the back to a socket low on the wall.
    office.tube('rubber', 0x1c1e20, [[S.x1 - 0.05, S.h - 0.16, S.z0 + 0.004], [S.x1 + 0.03, 0.1, zw + 0.012], [S.x1 + 0.12, 0.005, zw + 0.03], [S.x1 + 0.22, 0.24, zw + 0.012]], 0.004, undefined, 4, 12);
    ob('plastic', 0xe2e2dc, [S.x1 + 0.17, 0.22, zw], [S.x1 + 0.27, 0.3, zw + 0.012]);
    ob('plastic', 0x2a2c30, [S.x1 + 0.2, 0.235, zw + 0.012], [S.x1 + 0.24, 0.265, zw + 0.03]);
    // Strips fallen before it (flat on the floor).
    for (let k = 0; k < 9; k++) {
      const x = xc - 0.2 + 0.4 * h(k, 7);
      const z = S.z1 + 0.04 + 0.22 * h(k, 8);
      office.box('paper', 0xe6e4dc, [0.004, 0.0008, 0.06 + 0.05 * h(k, 9)], { at: [x, 0.0012, z], rot: [0, h(k, 10) * Math.PI, 0] });
    }
    solid([S.x0 - 0.006, 0, S.z0], [S.x1 + 0.006, S.h, S.z1 + 0.006], 'office_shredder', 'metal');
  }

  // ---- The whiteboard over the shredder: an aluminium frame, the white face, a flow chart in marker (boxes, arrows, a red ring,
  // dashes for notes: no letters), two sheets under magnets, the tray with its markers and the eraser.
  {
    const B = BOARD;
    const zf = zw + 0.018;
    ob('metal', 0xa4a8ac, [B.x0, B.y0, zw], [B.x1, B.y1, zf]);
    ob('plastic', 0xeeeeea, [B.x0 + 0.02, B.y0 + 0.02, zf], [B.x1 - 0.02, B.y1 - 0.02, zf + 0.004]);
    const zi = zf + 0.0045;
    const ink = (c: number, x0: number, y0: number, x1: number, y1: number): void => ob('plastic', c, [x0, y0, zf + 0.004], [x1, y1, zi]);
    const rect = (c: number, x0: number, y0: number, x1: number, y1: number): void => {
      const t = 0.006;
      ink(c, x0, y0, x1, y0 + t);
      ink(c, x0, y1 - t, x1, y1);
      ink(c, x0, y0, x0 + t, y1);
      ink(c, x1 - t, y0, x1, y1);
    };
    const INK = 0x24262a;
    const BLUE = 0x2a4a9a;
    const RED = 0xb8302a;
    rect(INK, WX + 12.2, 1.56, WX + 12.5, 1.74);
    rect(INK, WX + 12.68, 1.56, WX + 12.98, 1.74);
    rect(BLUE, WX + 13.12, 1.56, WX + 13.42, 1.74);
    rect(INK, WX + 12.68, 1.2, WX + 12.98, 1.38);
    // Arrows between them: a shaft and a two stroke head.
    ink(INK, WX + 12.5, 1.646, WX + 12.68, 1.654);
    ink(INK, WX + 12.98, 1.646, WX + 13.12, 1.654);
    ink(INK, WX + 12.826, 1.38, WX + 12.834, 1.56);
    for (const [x, y, r] of [[WX + 12.68, 1.65, 0.6], [WX + 12.68, 1.65, -0.6], [WX + 13.12, 1.65, 0.6], [WX + 13.12, 1.65, -0.6]] as const) office.box('plastic', INK, [0.04, 0.006, 0.0005], { at: [x - 0.017, y + Math.sign(r) * 0.01, zi - 0.00025], rot: [0, 0, r] });
    // Dashes for notes inside the boxes and under the chart.
    for (const [x0, y] of [[WX + 12.24, 1.67], [WX + 12.24, 1.63], [WX + 12.72, 1.67], [WX + 12.72, 1.62], [WX + 13.16, 1.67], [WX + 12.72, 1.3], [WX + 12.72, 1.26]] as const) ink(INK, x0, y, x0 + 0.08 + 0.12 * h(Math.round(y * 100 + x0 * 10), 11), y + 0.006);
    for (let k = 0; k < 4; k++) ink(BLUE, WX + 12.2, 1.4 - k * 0.05, WX + 12.3 + 0.18 * h(k, 12), 1.406 - k * 0.05);
    office.torus('plastic', RED, 0.13, 0.004, { at: [WX + 12.83, 1.29, zi - 0.0002], scale: [1.6, 1.15, 0.12] }, 4, 28);
    // Two sheets under magnets in the east third.
    for (const [x, y, c] of [[WX + 13.2, 1.24, 0xf2f0e8], [WX + 13.33, 1.32, 0xf4ecc0]] as const) {
      ob('paper', c, [x - 0.07, y - 0.1, zi], [x + 0.07, y + 0.1, zi + 0.0008], [0, 0, (x - (WX + 13.26)) * 0.8]);
      office.cyl('plastic', c === 0xf2f0e8 ? RED : BLUE, 0.012, 0.012, 0.008, { at: [x, y + 0.085, zi + 0.004], rot: [HALF_PI, 0, 0] }, 10);
    }
    // The tray, three markers and the eraser.
    ob('metal', 0xa4a8ac, [B.x0 + 0.12, B.y0 - 0.012, zw], [B.x1 - 0.12, B.y0 + 0.004, zf + 0.05]);
    ob('metal', 0xa4a8ac, [B.x0 + 0.12, B.y0 + 0.004, zf + 0.044], [B.x1 - 0.12, B.y0 + 0.016, zf + 0.05]);
    for (const [x, c] of [[WX + 12.4, INK], [WX + 12.56, RED], [WX + 12.66, BLUE]] as const) office.cyl('plastic', c, 0.008, 0.008, 0.12, { at: [x, B.y0 + 0.012, zf + 0.026], rot: [0, 0, HALF_PI] }, 6);
    ob('paint', 0x2a2c30, [WX + 13.0, B.y0 + 0.004, zf + 0.012], [WX + 13.12, B.y0 + 0.03, zf + 0.042]);
    ob('cloth', 0x8a8c88, [WX + 13.0, B.y0 + 0.004, zf + 0.042], [WX + 13.12, B.y0 + 0.03, zf + 0.044]);
  }

  // ---- A wall air conditioner high on the south wall over the plant's corner (its underside is past the gas lamp's reach): a pale
  // body with a dark louvre slot, a status light, the pipe cover from its end into the wall.
  {
    const x0 = 9.42;
    const x1 = 10.34;
    const y0 = 2.56;
    const y1 = 2.86;
    office.chamferBox('plastic', 0xd6dad8, [x1 - x0, y1 - y0, 0.21], 0.02, { at: [(x0 + x1) / 2, (y0 + y1) / 2, zw + 0.105] });
    ob('plastic', 0x24282c, [x0 + 0.05, y0 + 0.03, zw + 0.2], [x1 - 0.05, y0 + 0.075, zw + 0.212]);
    ob('plastic', 0xc4c8c6, [x0 + 0.05, y0 + 0.07, zw + 0.205], [x1 - 0.05, y0 + 0.08, zw + 0.218], [-0.5, 0, 0]);
    ob('plastic', 0xbcc0be, [x0 + 0.03, y1 - 0.09, zw + 0.211], [x1 - 0.03, y1 - 0.086, zw + 0.213]);
    ob('glow', 0x2fb050, [x1 - 0.09, y0 + 0.09, zw + 0.211], [x1 - 0.08, y0 + 0.096, zw + 0.214]);
    ob('plastic', 0xc8ccca, [x1, y0 + 0.08, zw], [x1 + 0.14, y0 + 0.16, zw + 0.08]);
    ob('plastic', 0xc8ccca, [x1 + 0.06, y0 + 0.16, zw], [x1 + 0.14, 3.6, zw + 0.08]);
  }

  // ---- The snake plant in the south west corner (stiff upright blades, flattened leaves, no round lumps) and the waste basket.
  {
    const P = POT;
    office.cyl('enamel', 0x4a4e52, P.r, P.r - 0.03, P.h, { at: [P.x, P.h / 2, P.z] }, 16);
    office.cyl('enamel', 0x55595e, P.r + 0.008, P.r + 0.008, 0.024, { at: [P.x, P.h - 0.012, P.z] }, 16);
    office.cyl('paint', 0x2a2018, P.r - 0.01, P.r - 0.01, 0.004, { at: [P.x, P.h - 0.02, P.z] }, 14);
    const greens = [0x2c4a26, 0x3a5a2e, 0x34522a, 0x46663a];
    for (let k = 0; k < 11; k++) {
      const a = k * 2.39996 + h(k, 13) * 0.6;
      const r0 = 0.03 + 0.06 * h(k, 14);
      const len = 0.42 + 0.34 * h(k, 15);
      const tilt = 0.06 + 0.2 * h(k, 16);
      office.group({ at: [P.x + Math.cos(a) * r0, P.h - 0.02, P.z + Math.sin(a) * r0], rot: [0, -a + HALF_PI + (h(k, 17) - 0.5) * 1.2, 0] }, () => {
        office.group({ rot: [tilt, 0, 0] }, () => {
          office.sphere('cloth', greens[k % greens.length] as number, 1, { at: [0, len / 2, 0], scale: [0.026, len / 2, 0.004] }, 8);
          // The pale margin's bands on its face.
          office.sphere('cloth', 0x6a7a3a, 1, { at: [0, len * 0.42, 0.0035], scale: [0.006, len * 0.3, 0.0012] }, 5);
        });
      });
    }
    solid([P.x - P.r - 0.008, 0, P.z - P.r - 0.008], [P.x + P.r + 0.008, P.h, P.z + P.r + 0.008], 'office_plant', 'concrete');
    const W = BASKET;
    office.cyl('plastic', 0x3a4046, W.r, W.r - 0.02, W.h, { at: [W.x, W.h / 2, W.z] }, 14, true);
    office.cyl('plastic', 0x2e3338, W.r - 0.02, W.r - 0.02, 0.006, { at: [W.x, 0.006, W.z] }, 12);
    office.cyl('plastic', 0x34393e, W.r + 0.004, W.r + 0.004, 0.014, { at: [W.x, W.h - 0.007, W.z] }, 14, true);
    office.sphere('paper', 0xe8e6de, 0.045, { at: [W.x + 0.02, W.h - 0.03, W.z], scale: [1, 0.85, 1.1] }, 7);
    office.sphere('paper', 0xd8c49a, 0.04, { at: [W.x - 0.035, W.h - 0.045, W.z + 0.03], scale: [1.1, 0.8, 0.9] }, 7);
    solid([W.x - W.r, 0, W.z - W.r], [W.x + W.r, W.h, W.z + W.r], 'office_basket', 'metal');
  }

  // ================================ The hall ================================
  // ---- Hazard paint: a walkway from the vestibule's door, the storage bay line along the cartons, a keep clear box under the panel.
  const paint = (c: number, x0: number, z0: number, x1: number, z1: number): void => hb('paint', c, [x0, 0, z0], [x1, 0.002, z1]);
  // The walkway's south edge runs on to the panel's box; its north edge stops short of the open floor west of the cartons.
  paint(YELLOW, HALL.x0 + 0.1, 12.14, 13.9, 12.22);
  paint(YELLOW, HALL.x0 + 0.1, 13.58, 12.2, 13.66);
  paint(YELLOW, 14.9, 11.9, 14.98, 16.2);
  paint(YELLOW, 14.9, 16.12, 16.5, 16.2);
  // The keep clear box: a yellow border, black and yellow bands across it.
  {
    const x0 = 13.9;
    const x1 = 14.5;
    const z0 = ZS + 0.06;
    const z1 = ZS + 0.66;
    const n = 6;
    for (let k = 0; k < n; k++) paint(k % 2 === 0 ? YELLOW : HAZ_DARK, x0, z0 + (k * (z1 - z0)) / n, x1, z0 + ((k + 1) * (z1 - z0)) / n);
    hb('paint', YELLOW, [x0 - 0.04, 0, z0 - 0.04], [x0, 0.0024, z1 + 0.04]);
    hb('paint', YELLOW, [x1, 0, z0 - 0.04], [x1 + 0.04, 0.0024, z1 + 0.04]);
    hb('paint', YELLOW, [x0, 0, z1], [x1, 0.0024, z1 + 0.04]);
  }
  // Bay corner marks round the drum pallets and the trolley's parking bay.
  const corners = (x0: number, z0: number, x1: number, z1: number): void => {
    const L = 0.22;
    const t = 0.05;
    for (const [cx, cz, sx, sz] of [[x0, z0, 1, 1], [x1, z0, -1, 1], [x0, z1, 1, -1], [x1, z1, -1, -1]] as const) {
      paint(YELLOW, Math.min(cx, cx + sx * L), Math.min(cz, cz + sz * t), Math.max(cx, cx + sx * L), Math.max(cz, cz + sz * t));
      paint(YELLOW, Math.min(cx, cx + sx * t), Math.min(cz, cz + sz * L), Math.max(cx, cx + sx * t), Math.max(cz, cz + sz * L));
    }
  };
  corners(CART.x0 - 0.08, CART.z0 - 0.08, CART.x1 + 0.08, CART.z1 + 0.06);
  for (const s of DRUM_PALLETS) corners(s.x0 - 0.08, s.z0 - 0.08, s.x1 + 0.08, s.z1 + 0.08);

  // ---- The carton stacks (`part2.ts` draws each layer as two painted blocks): the seams between single cartons on every face
  // and a tape line over each carton's lid seam, so a layer reads as stacked boxes, not one block. The layer numbers repeat
  // `part2.ts` `stack()`.
  for (const s of HALL_STACKS) {
    if (s.drums) continue;
    const n = Math.max(1, Math.round((s.top - 0.14) / 0.4));
    const lh = (s.top - 0.14) / n;
    const seam = s.color - 0x161616;
    for (let k = 0; k < n; k++) {
      const y0 = 0.14 + k * lh;
      const y1 = y0 + lh - 0.004;
      const inset = 0.02 + (k % 2) * 0.012;
      const x0 = s.x0 + inset;
      const x1 = s.x1 - inset;
      const z0 = s.z0 + inset;
      const z1 = s.z1 - inset;
      const t = 0.002;
      const w = 0.008;
      // Seams down the faces along z (west and east), cartons about 0.33 m wide, offset a half carton every other layer.
      const nz = Math.max(2, Math.round((z1 - z0) / 0.33));
      for (let j = 1; j < nz; j++) {
        const z = z0 + ((j - (k % 2 ? 0.5 : 0)) * (z1 - z0)) / nz;
        if (z <= z0 + 0.05 || z >= z1 - 0.05) continue;
        hb('paint', seam, [x0 - t, y0, z - w / 2], [x0, y1, z + w / 2]);
        hb('paint', seam, [x1, y0, z - w / 2], [x1 + t, y1, z + w / 2]);
      }
      const nx = Math.max(2, Math.round((x1 - x0) / 0.33));
      for (let j = 1; j < nx; j++) {
        const x = x0 + ((j - (k % 2 ? 0.5 : 0)) * (x1 - x0)) / nx;
        if (x <= x0 + 0.05 || x >= x1 - 0.05) continue;
        hb('paint', seam, [x - w / 2, y0, z0 - t], [x + w / 2, y1, z0]);
        hb('paint', seam, [x - w / 2, y0, z1], [x + w / 2, y1, z1 + t]);
      }
      // A cross seam halfway up a tall layer (two cartons high).
      if (lh > 0.36) {
        const ym = y0 + lh / 2;
        hb('paint', seam, [x0 - t, ym - w / 2, z0], [x0, ym + w / 2, z1]);
        hb('paint', seam, [x1, ym - w / 2, z0], [x1 + t, ym + w / 2, z1]);
        hb('paint', seam, [x0, ym - w / 2, z0 - t], [x1, ym + w / 2, z0]);
        hb('paint', seam, [x0, ym - w / 2, z1], [x1, ym + w / 2, z1 + t]);
      }
      // Tape over the top's lid seams (the top layer only: the rest are hidden under the next layer).
      if (k === n - 1) for (let j = 0; j < nz; j++) {
        const z = z0 + ((j + 0.5 - (k % 2 ? 0.5 : 0)) * (z1 - z0)) / nz;
        if (z <= z0 + 0.04 || z >= z1 - 0.04) continue;
        hb('plastic', 0xb8ac90, [x0 + 0.02, y1, z - 0.024], [x1 - 0.02, y1 + 0.0015, z + 0.024]);
      }
    }
  }

  // ---- Pallets of sealed drums: four blue drums on a pallet, ribs, lids with two sealed bungs, hazard and contents labels, two straps.
  const pallet = (x0: number, x1: number, z0: number, z1: number, y: number): void => {
    for (const z of [z0 + 0.05, (z0 + z1) / 2, z1 - 0.05]) hb('paint', 0x8e8068, [x0, y + 0.01, z - 0.045], [x1, y + 0.115, z + 0.045]);
    for (let x = x0 + 0.04; x < x1 - 0.05; x += 0.16) hb('paint', 0x9a8c74, [x, y + 0.115, z0], [x + 0.1, y + 0.14, z1]);
  };
  for (const s of DRUM_PALLETS) {
    pallet(s.x0, s.x1, s.z0, s.z1, 0);
    const r = Math.min(s.x1 - s.x0, s.z1 - s.z0) / 4 - 0.008;
    const top = s.top;
    const blue = 0x2c5288;
    const cs: Array<[number, number]> = [];
    for (const fx of [0.25, 0.75]) for (const fz of [0.25, 0.75]) cs.push([s.x0 + (s.x1 - s.x0) * fx, s.z0 + (s.z1 - s.z0) * fz]);
    cs.forEach(([x, z], k) => {
      const c = k === 3 && s.x0 > 20 ? 0x3e6a4e : blue;
      hall.cyl('plastic', c, r, r, top - 0.14, { at: [x, (top + 0.14) / 2, z] }, 18);
      for (const y of [0.42, 0.7]) hall.cyl('plastic', c - 0x060a0e, r + 0.006, r + 0.006, 0.03, { at: [x, y, z] }, 18);
      hall.cyl('plastic', c - 0x040608, r - 0.012, r - 0.012, 0.012, { at: [x, top + 0.006, z] }, 18);
      // Two bungs under red tamper seals.
      for (const [dx, dz, br] of [[-0.09, -0.06, 0.03], [0.1, 0.07, 0.022]] as const) {
        hall.cyl('plastic', c - 0x0a0c10, br, br, 0.016, { at: [x + dx, top + 0.014, z + dz] }, 10);
        hall.cyl('plastic', 0xb8302a, br * 0.7, br * 0.7, 0.006, { at: [x + dx, top + 0.025, z + dz] }, 10);
      }
      // A hazard diamond and a white contents label on the side that faces out.
      const ox = x < (s.x0 + s.x1) / 2 ? -1 : 1;
      const oz = z < (s.z0 + s.z1) / 2 ? -1 : 1;
      const yaw = k % 2 === 0 ? (ox < 0 ? -HALF_PI : HALF_PI) : oz < 0 ? Math.PI : 0;
      hall.group({ at: [x, 0.56, z], rot: [0, yaw, 0] }, () => {
        hall.box('paper', 0xe8c020, [0.1, 0.1, 0.002], { at: [-0.05, 0, r + 0.001], rot: [0, 0, Math.PI / 4] });
        hall.box('paper', 0x1c1c1e, [0.03, 0.03, 0.001], { at: [-0.05, 0, r + 0.0025], rot: [0, 0, Math.PI / 4] });
        hall.box('paper', 0xeeece4, [0.12, 0.08, 0.002], { at: [0.08, -0.01, r - 0.004], rot: [0, 0.3, 0] });
      });
    });
    // Two straps round the four, tight on the drums' outer faces (over the ribs' radius).
    {
      const [ax, az] = cs[0] as [number, number];
      const [bx, bz] = cs[3] as [number, number];
      const rr = r + 0.0075;
      const x0 = ax - rr;
      const x1 = bx + rr;
      const z0 = az - rr;
      const z1 = bz + rr;
      for (const y of [0.3, 0.76]) {
        hall.box('plastic', 0x30383e, [bx - ax, 0.016, 0.003], { at: [(ax + bx) / 2, y, z0] });
        hall.box('plastic', 0x30383e, [bx - ax, 0.016, 0.003], { at: [(ax + bx) / 2, y, z1] });
        hall.box('plastic', 0x30383e, [0.003, 0.016, bz - az], { at: [x0, y, (az + bz) / 2] });
        hall.box('plastic', 0x30383e, [0.003, 0.016, bz - az], { at: [x1, y, (az + bz) / 2] });
      }
    }
    solid([s.x0, 0, s.z0], [s.x1, top, s.z1], 'hall_drums', 'metal');
  }

  // ---- The flatbed trolley: a blue steel deck on four castors, a rubber mat, the push handle at its west end; two cartons
  // and a small drum on it.
  {
    const C = CART;
    const d = C.deck;
    hb('paint', 0x3e5e7e, [C.x0, d - 0.04, C.z0], [C.x1, d - 0.01, C.z1]);
    hb('rubber', 0x2a2e30, [C.x0 + 0.02, d - 0.01, C.z0 + 0.02], [C.x1 - 0.02, d, C.z1 - 0.02]);
    for (const [z0, z1] of [[C.z0, C.z0 + 0.025], [C.z1 - 0.025, C.z1]] as const) hb('paint', 0x34506c, [C.x0, d - 0.07, z0], [C.x1, d - 0.04, z1]);
    for (const [x, z] of [[C.x0 + 0.08, C.z0 + 0.08], [C.x1 - 0.08, C.z0 + 0.08], [C.x0 + 0.08, C.z1 - 0.08], [C.x1 - 0.08, C.z1 - 0.08]] as const) {
      hb('metal', 0x6c767c, [x - 0.035, d - 0.1, z - 0.03], [x + 0.035, d - 0.07, z + 0.03]);
      hb('metal', 0x6c767c, [x - 0.008, 0.06, z - 0.028], [x + 0.008, d - 0.1, z - 0.02]);
      hb('metal', 0x6c767c, [x - 0.008, 0.06, z + 0.02], [x + 0.008, d - 0.1, z + 0.028]);
      hall.cyl('rubber', 0x1c1e20, 0.055, 0.055, 0.032, { at: [x, 0.055, z], rot: [HALF_PI, 0, 0] }, 12);
      hall.cyl('metal', 0x9aa2a8, 0.02, 0.02, 0.036, { at: [x, 0.055, z], rot: [HALF_PI, 0, 0] }, 8);
    }
    // The handle: two uprights and a grip bar, a cross brace.
    for (const z of [C.z0 + 0.06, C.z1 - 0.06]) hall.cyl('metal', 0x6c767c, 0.012, 0.012, 0.92 - d, { at: [C.x0 + 0.02, (0.92 + d) / 2, z] }, 8);
    hall.cyl('rubber', 0x24282c, 0.016, 0.016, C.z1 - C.z0 - 0.08, { at: [C.x0 + 0.02, 0.92, (C.z0 + C.z1) / 2], rot: [HALF_PI, 0, 0] }, 8);
    hall.cyl('metal', 0x6c767c, 0.01, 0.01, C.z1 - C.z0 - 0.12, { at: [C.x0 + 0.02, 0.55, (C.z0 + C.z1) / 2], rot: [HALF_PI, 0, 0] }, 8);
    // The load: two kraft cartons (shipping print on the side to the room), the drum.
    const kraft = 0xa88e6a;
    hb('paint', kraft, [C.x0 + 0.08, d, C.z0 + 0.04], [C.x0 + 0.48, d + 0.3, C.z1 - 0.06]);
    hb('paint', 0x9a8262, [C.x0 + 0.11, d + 0.3, C.z0 + 0.07], [C.x0 + 0.44, d + 0.52, C.z1 - 0.1]);
    hb('plastic', 0x8a7454, [C.x0 + 0.27, d + 0.3, C.z0 + 0.04], [C.x0 + 0.29, d + 0.302, C.z1 - 0.06]);
    // The prints on the cartons' west faces (the side the room sees past the handle).
    labelQuad(hall, LABEL_ATLAS.carton, 0.3, 0.2, { at: [C.x0 + 0.079, d + 0.15, (C.z0 + C.z1) / 2 - 0.01], rot: [0, -HALF_PI, 0] }, 0xd8d0c4);
    labelQuad(hall, LABEL_ATLAS.carton, 0.24, 0.16, { at: [C.x0 + 0.109, d + 0.41, (C.z0 + C.z1) / 2 - 0.015], rot: [0, -HALF_PI, 0] }, 0xc8c0b4);
    const dx = C.x1 - 0.2;
    const dz = (C.z0 + C.z1) / 2;
    hall.cyl('plastic', 0x2c5288, 0.17, 0.17, 0.5, { at: [dx, d + 0.25, dz] }, 16);
    for (const y of [d + 0.17, d + 0.34]) hall.cyl('plastic', 0x24508a, 0.176, 0.176, 0.024, { at: [dx, y, dz] }, 16);
    hall.cyl('plastic', 0x1e4478, 0.026, 0.026, 0.02, { at: [dx + 0.05, d + 0.51, dz - 0.04] }, 10);
    hall.cyl('plastic', 0xb8302a, 0.018, 0.018, 0.006, { at: [dx + 0.05, d + 0.523, dz - 0.04] }, 10);
    hall.group({ at: [dx, d + 0.26, dz], rot: [0, 0, 0] }, () => {
      hall.box('paper', 0xe8c020, [0.08, 0.08, 0.002], { at: [0, 0, 0.171], rot: [0, 0, Math.PI / 4] });
      hall.box('paper', 0x1c1c1e, [0.024, 0.024, 0.001], { at: [0, 0, 0.1725], rot: [0, 0, Math.PI / 4] });
    });
    solid([C.x0, 0, C.z0], [C.x1, d, C.z1], 'hall_trolley', 'metal');
    solid([C.x0 + 0.08, d, C.z0 + 0.04], [C.x0 + 0.48, d + 0.52, C.z1 - 0.06], 'hall_trolley_cartons', 'cardboard');
    solid([dx - 0.176, d, dz - 0.176], [dx + 0.176, d + 0.51, dz + 0.176], 'hall_trolley_drum', 'metal');
  }

  // ---- Empty pallets stacked in the west corner (one skewed), strapping offcuts on the floor. P7-328: paler weathered wood
  // (the tan read as dark green grey slabs in the corner's cold light).
  {
    const E = EMPTY_PALLETS;
    const from = hall.parts.length;
    for (let k = 0; k < E.n; k++) {
      const y = k * 0.14;
      const sk = k === 2 ? 0.06 : 0;
      hall.group({ at: [(E.x0 + E.x1) / 2, 0, (E.z0 + E.z1) / 2], rot: [0, sk, 0] }, () => {
        const hx = (E.x1 - E.x0) / 2 - 0.03;
        const hz = (E.z1 - E.z0) / 2 - 0.03;
        for (const z of [-hz + 0.05, 0, hz - 0.05]) hall.box('paint', 0xa69c88, [hx * 2, 0.105, 0.09], { at: [0, y + 0.0625, z] });
        for (let x = -hx + 0.05; x < hx; x += 0.16) hall.box('paint', k % 2 === 0 ? 0xb8ae98 : 0xaea48e, [0.1, 0.025, hz * 2], { at: [x, y + 0.1275, 0] });
      });
    }
    // The lamp over them (CORNER_LAMP, its pool a bake fill on the walls and floor) lights their tops and the wall side: part
    // builder meshes take no bake, so its light is painted into their vertex colours (about x1.6 at the foot to x1.8 on top).
    const lamp = cornerLampPool();
    hall.shade(from, (x, y, z) => 1 + 1.1 * Math.max(0, 1 - Math.hypot(x - lamp[0], y - lamp[1], z - lamp[2]) / 3.0) ** 0.8);
    solid([E.x0, 0, E.z0], [E.x1, E.n * 0.14, E.z1], 'hall_pallets', 'wood');
  }
  // ---- P7-328: caged bulkhead lamps (lit lenses; their pools are bake fills in index.ts): one on the west wall over the empty
  // pallets (the corner read very dark at rat eye), one on each cheek of the loading dock over the lip.
  for (const L of [CORNER_LAMP, ...DOCK_LAMPS]) bulkhead(hall, L);
  const strap = (x: number, z: number, a0: number, seed: number, c: number): void => {
    let px = x;
    let pz = z;
    let a = a0;
    for (let k = 0; k < 12; k++) {
      const L = 0.035;
      hall.box('plastic', c, [L, 0.0012, 0.012], { at: [px + (Math.cos(a) * L) / 2, 0.0016, pz - (Math.sin(a) * L) / 2], rot: [0, a, 0] });
      px += Math.cos(a) * L;
      pz -= Math.sin(a) * L;
      a += 0.35 + 0.25 * (h(k, seed) - 0.5);
    }
  };
  strap(13.85, 13.85, 0.3, 20, 0x3a6aa8);
  strap(12.9, 12.55, 2.0, 21, 0x2a2c30);
  strap(15.05, 17.0, 1.2, 22, 0x3a6aa8);
  // Tyre scuffs and boot prints where the trolley and the men turn west of the cartons; an arrow on the walkway to the dock.
  const g = (id: string, x: number, z: number, yaw: number, scale: number, o: { tint?: number; opacity?: number } = {}): DecalPlacement => ({ id, pos: [x, 0.0025, z], yaw, scale, orient: 'ground', ...o });
  decals.push(
    g('decal_grime_smudge', 14.1, 12.75, 1.1, 1.3, { opacity: 0.45 }),
    g('decal_grime_smudge', 14.4, 14.4, 2.4, 1.0, { opacity: 0.4 }),
    g('decal_muddy_footprint', 13.95, 13.2, 0.2, 0.8, { tint: 0x8a8a80, opacity: 0.55 }),
    g('decal_muddy_footprint', 14.15, 13.75, 0.2, 0.8, { tint: 0x8a8a80, opacity: 0.55 }),
    g('decal_hazard_arrow_floor', 11.2, 12.9, HALF_PI, 0.9, { opacity: 0.8 }),
  );

  // ---- The south wall: an electrical panel (its conduit to the roof, a hazard sticker) and the fire extinguisher by the stacks.
  {
    const P = PANEL;
    hb('paint', 0x8a949a, [P.x0, P.y0, ZS], [P.x1, P.y1, ZS + P.d]);
    hb('paint', 0x7a848a, [P.x0 + 0.015, P.y0 + 0.015, ZS + P.d], [P.x1 - 0.015, P.y1 - 0.015, ZS + P.d + 0.006]);
    hb('metal', 0x4a5258, [P.x1 - 0.06, (P.y0 + P.y1) / 2 - 0.05, ZS + P.d + 0.006], [P.x1 - 0.04, (P.y0 + P.y1) / 2 + 0.05, ZS + P.d + 0.02]);
    hall.box('paper', 0xe8c020, [0.08, 0.08, 0.002], { at: [(P.x0 + P.x1) / 2, P.y1 - 0.12, ZS + P.d + 0.007], rot: [0, 0, Math.PI / 4] });
    hall.box('paper', 0x1c1c1e, [0.024, 0.024, 0.001], { at: [(P.x0 + P.x1) / 2, P.y1 - 0.12, ZS + P.d + 0.0085], rot: [0, 0, Math.PI / 4] });
    for (const x of [P.x0 + 0.1, P.x1 - 0.14]) {
      hall.cyl('metal', 0x8a9298, 0.016, 0.016, CEIL - P.y1, { at: [x, (CEIL + P.y1) / 2, ZS + 0.03] }, 8);
      for (let y = P.y1 + 0.5; y < CEIL; y += 0.9) hb('metal', 0x6c767c, [x - 0.025, y, ZS], [x + 0.025, y + 0.02, ZS + 0.05]);
    }
    fireExtinguisher(hall, { at: [EXT_X, 0, ZS], yaw: 0 });
    solid([EXT_X - EXT_R, 0.45, ZS], [EXT_X + EXT_R, 0.45 + EXT_H, ZS + EXT_AXIS_Z + EXT_R], 'hall_extinguisher', 'metal');
  }

  return { solids, decals };
}
