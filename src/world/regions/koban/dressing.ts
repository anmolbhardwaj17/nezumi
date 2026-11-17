import type { PartBuilder, V3 } from '../../prefabs/parts';
import type { DecalPlacement } from '../../prefabs/decals';
import { CAMROOM, HALF_PI, HALL, INTERROG, MON_DESK, RADIATOR, TABLE, W_S } from './layout';

/**
 * P7-283: the bare rooms of the koban dressed (the P7-273 environment audit found the hall, the hall's end, the interrogation
 * room and the camera room 46 to 60% blank wall). Everything is drawn on the region's floor PartBuilder's existing surfaces
 * (wood, paper, plastic, metal, glass, cloth, rubber, enamel, glow), so it adds no draw call; the board's
 * posters are decals the station already loads, the radiator's stain one new decal id (`decal_van_soot`).
 *
 *   The hall: a cork notice board with pinned flyers and wanted posters on the south wall, a water cooler further east on the
 *     same wall, coat hooks with a raincoat and a furled umbrella on the north wall before the wing door, a mop in its wringer
 *     bucket in the north west corner, the wall clock over the office door rebuilt with a face and hands; on the east end wall
 *     (seen from hall_end) a duty roster whiteboard and an indoor fire hydrant cabinet with its alarm unit.
 *   The interrogation room: the dark heat stain on the plaster over the radiator, a tea cup and a glass ashtray with butts on
 *     the table (the old flat glass disc).
 *   The camera room: cables over the floor from under the monitor desk to a power strip and a wall socket, a grey run tied in
 *     bundles from the recorder rack to the desk, a coil of spare cable.
 *
 * Nothing stands in a route, a staff lane or a camera's sight line: the floor pieces sit within 0.35 m of a wall, away from
 * the hall's middle (z 6.4, the officers' lane), the doors and the rat's legs (`layout.ts` ROUTES); the floor cables are flat
 * (no colliders). `kobanDressing.test` checks the solids against the route legs and the staff lane.
 */

export interface DressSolid {
  /** Axis aligned box, or a vertical cylinder (centre, radius, height). */
  box?: { min: V3; max: V3 };
  cyl?: { at: V3; r: number; h: number };
  tag: string;
  surface: 'metal' | 'concrete' | 'cloth' | 'tile';
}

export interface KobanDressing {
  solids: DressSolid[];
  decals: DecalPlacement[];
}

/** Where the hall pieces stand (the test reads these). */
export const NOTICE = { x0: 5.5, x1: 6.85, y0: 1.05, y1: 1.78 } as const;
export const COOLER = { x: 9.45, w: 0.3, d: 0.3, h: 0.94 } as const;
export const COAT_RAIL = { x0: 9.6, x1: 10.3, y: 1.68 } as const;
export const MOP_BUCKET = { x: 4.3, z: HALL.z1 - 0.2, r: 0.162, h: 0.295 } as const;
/** The bucket's plastic: a worn slate blue grey (P7-317). */
export const MOP_BLUE = 0x56656f;
/** P7-317: the interrogation room's archive boxes against its north wall (x of the lidded stack; a box `w` x `h` x `d`). */
export const ARCHIVE = { x: 2.95, z: INTERROG.z1 - 0.17, w: 0.4, h: 0.28, d: 0.32 } as const;
/** P7-317: the camera room's carton of tape cassettes under the desk's west end, the noodle cup on the floor by the chair. */
export const TAPE_BOX = { x: 4.26, z: 10.5, w: 0.36, h: 0.16, d: 0.24 } as const;
export const NOODLE = { x: 4.55, z: 10.02 } as const;
/** The clock over the office door (the same spot as before). */
const CLOCK = { x: 4.6, y: 2.45 } as const;

const S = W_S.z1; // the hall's south wall face (+z out)
const N = HALL.z1; // the hall's north wall face (-z out)

export function dressKoban(b: PartBuilder): KobanDressing {
  const solids: DressSolid[] = [];
  const decals: DecalPlacement[] = [];
  const wall = (id: string, pos: V3, yaw: number, scale: number, roll = 0, extra: Partial<DecalPlacement> = {}): void => {
    decals.push({ id, pos, yaw, scale, orient: 'wall', roll, ...extra });
  };

  // ---- The hall: the notice board (south wall, facing north).
  {
    const { x0, x1, y0, y1 } = NOTICE;
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const corkT = 0.014;
    // Cork on `cloth` (the textured cardboard reads as a dark plank under the tubes).
    b.box('cloth', 0xb48a58, [x1 - x0, y1 - y0, corkT], { at: [cx, cy, S + corkT / 2] });
    // The frame: a dark stained wood moulding proud of the cork.
    for (const y of [y0 - 0.015, y1 + 0.015]) b.box('wood', 0x6a4a30, [x1 - x0 + 0.06, 0.03, 0.026], { at: [cx, y, S + 0.013] });
    for (const x of [x0 - 0.015, x1 + 0.015]) b.box('wood', 0x6a4a30, [0.03, y1 - y0, 0.026], { at: [x, cy, S + 0.013] });
    const face = S + corkT;
    // Pinned sheets: circulars, a yellow notice, a pale blue form, a pink lost cat flyer with tear-off tabs.
    const sheets: Array<[number, number, number, number, number, number]> = [
      [6.17, 1.6, 0.2, 0.14, 0xf2e6a0, -0.05],
      [6.13, 1.27, 0.19, 0.25, 0xf0ece2, 0.03],
      [5.77, 1.15, 0.24, 0.1, 0xdde6ee, -0.03],
      [6.6, 1.68, 0.16, 0.12, 0xf0d6d6, 0.07],
      [5.6, 1.66, 0.12, 0.16, 0xe8e6dc, -0.08],
    ];
    sheets.forEach(([x, y, w, h, c, roll], i) => {
      const zf = face + 0.0012 + i * 0.0004;
      b.box('paper', c, [w, h, 0.0012], { at: [x, y, zf], rot: [0, 0, roll] });
      // Its print: a heading bar and rows of fine grey lines (no letters).
      b.group({ at: [x, y, zf + 0.0008], rot: [0, 0, roll] }, () => {
        b.box('paper', [0x3a4a6a, 0xa83228, 0x2a2c30, 0x3a6a4a, 0x2a2c30][i] as number, [w * 0.7, Math.min(0.018, h * 0.12), 0.0004], { at: [0, h / 2 - 0.035, 0] });
        const rows = Math.max(2, Math.floor((h - 0.07) / 0.022));
        for (let k = 0; k < rows; k++) b.box('paper', 0x8a8a86, [w * (k % 3 === 2 ? 0.55 : 0.78), 0.005, 0.0004], { at: [-(k % 3 === 2 ? w * 0.115 : 0), h / 2 - 0.065 - k * 0.022, 0] });
      });
      // A coloured pin at the top of each.
      const pin = [0xc8302a, 0x2a5aa8, 0xe8c020, 0x2a8a4a, 0xc8302a][i] as number;
      b.box('plastic', pin, [0.01, 0.01, 0.008], { at: [x - Math.sin(roll) * (h / 2 - 0.015), y + Math.cos(roll) * (h / 2 - 0.015), face + 0.006] });
    });
    // The white circular's tear-off tabs along its foot (cut strips, two taken).
    for (let k = 0; k < 7; k++) {
      if (k === 2 || k === 5) continue;
      b.box('paper', 0xeae6dc, [0.018, 0.045, 0.001], { at: [6.13 - 0.075 + k * 0.025 + 0.0045, 1.27 - 0.125 - 0.024, face + 0.0016], rot: [0, 0, 0.03] });
    }
    // Two wanted posters and a torn flyer over the cork (the station's own decals).
    wall('decal_wanted_poster_blank', [5.76, 1.43, face + 0.004], 0, 0.5, 0.03);
    wall('decal_wanted_poster_blank', [6.58, 1.4, face + 0.004], 0, 0.52, -0.02);
    wall('decal_torn_flyer', [6.5, 1.16, face + 0.005], 0, 0.42, 0.12);
  }

  // ---- The water cooler on the south wall (a cream cabinet, a dark lower door, the taps, an upturned blue bottle).
  {
    const { x, w, d, h } = COOLER;
    const z = S + d / 2 + 0.01;
    const front = z + d / 2;
    for (const [fx, fz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.box('rubber', 0x1c1c1e, [0.03, 0.02, 0.03], { at: [x + fx * (w / 2 - 0.03), 0.01, z + fz * (d / 2 - 0.03)] });
    b.bevelBox('plastic', 0xe2ded4, [w, h - 0.02, d], { axis: 'y', r: 0.028, seg: 2 }, { at: [x, 0.02 + (h - 0.02) / 2, z] });
    b.box('plastic', 0x5c626a, [w - 0.06, 0.44, 0.004], { at: [x, 0.33, front + 0.002] });
    b.box('metal', 0x9aa0a4, [0.06, 0.012, 0.006], { at: [x, 0.5, front + 0.006] });
    // The dispensing bay: a dark recess, the drip grille under it, red (hot) and blue (cold) taps.
    b.box('plastic', 0x2c3034, [0.2, 0.2, 0.004], { at: [x, 0.77, front + 0.002] });
    b.box('metal', 0x8a8e92, [0.18, 0.014, 0.07], { at: [x, 0.675, front + 0.03] });
    for (const [dx, c] of [[-0.05, 0xc83028], [0.05, 0x2a5aa8]] as const) {
      b.box('plastic', c, [0.032, 0.03, 0.04], { at: [x + dx, 0.835, front + 0.02] });
      b.box('plastic', 0xd8d8d4, [0.012, 0.022, 0.012], { at: [x + dx, 0.81, front + 0.034] });
    }
    // The collar and the upturned bottle (neck down into the collar, a ridged waist).
    b.cyl('plastic', 0xb8bcc0, 0.11, 0.115, 0.035, { at: [x, h + 0.0175, z] }, 14);
    b.lathe(
      'glass',
      0x7aa6cc,
      [
        [0.026, 0],
        [0.03, 0.05],
        [0.1, 0.1],
        [0.13, 0.14],
        [0.135, 0.19],
        [0.135, 0.28],
        [0.128, 0.3],
        [0.135, 0.32],
        [0.135, 0.42],
        [0.112, 0.455],
        [0, 0.465],
      ],
      { at: [x, h + 0.01, z] },
      14,
    );
    // The paper cup tube on its side, a cup at its mouth.
    b.cyl('plastic', 0xeeeeea, 0.034, 0.034, 0.24, { at: [x + w / 2 + 0.036, 0.72, z + 0.02] }, 10);
    b.cyl('paper', 0xf4f2ec, 0.032, 0.024, 0.04, { at: [x + w / 2 + 0.036, 0.585, z + 0.02] }, 10);
    solids.push({ box: { min: [x - w / 2, 0, S], max: [x + w / 2, h + 0.47, S + d + 0.02] }, tag: 'water_cooler', surface: 'tile' });
  }

  // ---- Coat hooks on the north wall before the wing door: a navy raincoat and a furled red umbrella hanging off them.
  {
    const { x0, x1, y } = COAT_RAIL;
    const zc = N - 0.01;
    b.box('wood', 0x5a3e28, [x1 - x0, 0.06, 0.02], { at: [(x0 + x1) / 2, y, zc] });
    const hooks = [x0 + 0.12, (x0 + x1) / 2, x1 - 0.12];
    for (const hx of hooks) {
      b.box('metal', 0x9a9ea2, [0.012, 0.012, 0.055], { at: [hx, y - 0.01, N - 0.045] });
      b.box('metal', 0x9a9ea2, [0.012, 0.035, 0.012], { at: [hx, y + 0.002, N - 0.072] });
    }
    // The coat on the first hook: an oval body flaring to the hem, rounded shoulders, a collar, sleeves, brass buttons.
    const cx = hooks[0] as number;
    const cz = N - 0.075;
    const dep = 0.36;
    b.cyl('cloth', 0x283244, 0.17, 0.225, 0.8, { at: [cx, y - 0.48, cz], scale: [1, 1, dep] }, 14);
    b.sphere('cloth', 0x283244, 0.17, { at: [cx, y - 0.08, cz], scale: [1, 0.42, dep] }, 12);
    b.cyl('cloth', 0x1e2634, 0.045, 0.06, 0.07, { at: [cx, y - 0.02, cz - 0.01], scale: [1, 1, 0.8] }, 10);
    b.box('cloth', 0x1c2430, [0.012, 0.66, 0.01], { at: [cx + 0.02, y - 0.47, cz - dep * 0.2 - 0.004], rot: [0.05, 0, 0] });
    for (const sx of [-1, 1]) b.cyl('cloth', 0x232c3c, 0.045, 0.055, 0.62, { at: [cx + sx * 0.175, y - 0.4, cz - 0.01], rot: [0, 0, sx * 0.07], scale: [1, 1, 0.8] }, 10);
    for (let k = 0; k < 4; k++) b.sphere('metal', 0xc8a050, 0.008, { at: [cx + 0.035, y - 0.24 - k * 0.15, cz - dep * 0.19 - 0.006 - k * 0.003] }, 6);
    // The belt across the waist.
    b.cyl('cloth', 0x1a202c, 0.2, 0.202, 0.04, { at: [cx, y - 0.46, cz], scale: [1, 1, dep + 0.02] }, 14);
    // The umbrella on the last hook: its crook over the hook, the shaft, the furled red canopy with its strap, the tip.
    const ux = hooks[2] as number;
    const uz = N - 0.075;
    b.tube('wood', 0x4a2c1a, [[ux + 0.03, y - 0.03, uz], [ux + 0.026, y + 0.018, uz], [ux, y + 0.03, uz], [ux - 0.022, y + 0.012, uz], [ux - 0.022, y - 0.04, uz]], 0.0085, undefined, 6, 12);
    b.cyl('metal', 0x8a8e92, 0.005, 0.005, 0.12, { at: [ux - 0.022, y - 0.1, uz] }, 6);
    b.lathe('cloth', 0x8a1c24, [[0.004, 0], [0.022, 0.06], [0.034, 0.32], [0.03, 0.52], [0.012, 0.6], [0.006, 0.62]], { at: [ux - 0.022, y - 0.78, uz] }, 10);
    b.cyl('cloth', 0x5a1016, 0.036, 0.036, 0.025, { at: [ux - 0.022, y - 0.45, uz] }, 10);
    b.cyl('metal', 0x8a8e92, 0.004, 0.003, 0.05, { at: [ux - 0.022, y - 0.8, uz] }, 6);
  }

  // ---- The mop in its wringer bucket in the north west corner.
  {
    const { x, z, r, h } = MOP_BUCKET;
    // P7-317: a dull slate blue (the old saturated blue read loud at the hall view's edge).
    b.lathe(
      'plastic',
      MOP_BLUE,
      [
        [0, 0.008],
        [r - 0.03, 0.008],
        [r - 0.018, 0.03],
        [r - 0.006, h - 0.02],
        [r, h - 0.012],
        [r, h],
        [r - 0.012, h],
        [r - 0.02, h - 0.02],
        [r - 0.034, 0.05],
        [0, 0.05],
      ],
      { at: [x, 0, z] },
      16,
    );
    // Four castors under it, grey water inside.
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + 0.4;
      b.cyl('rubber', 0x1c1c1e, 0.012, 0.012, 0.016, { at: [x + Math.cos(a) * (r - 0.04), 0.012, z + Math.sin(a) * (r - 0.04)], rot: [HALF_PI, 0, 0] }, 8);
    }
    b.cyl('glass', 0x56605a, r - 0.026, r - 0.026, 0.004, { at: [x, 0.2, z] }, 16);
    // The wringer on the bucket's east half: a grey press box, its lever standing up.
    b.bevelBox('plastic', 0x5a5e62, [0.12, 0.1, 0.17], { axis: 'z', r: 0.015 }, { at: [x + 0.07, h + 0.03, z] });
    b.cyl('metal', 0xa0a4a8, 0.008, 0.008, 0.42, { at: [x + 0.12, h + 0.24, z + 0.06], rot: [0.12, 0, -0.18] }, 6);
    b.cyl('plastic', 0x2a2c2e, 0.013, 0.013, 0.07, { at: [x + 0.1513, h + 0.4109, z + 0.0806], rot: [0.12, 0, -0.18] }, 8);
    // The mop: strands hanging into the water and over the rim, its handle leaning into the corner.
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2;
      const t = 0.18 + (k % 3) * 0.05;
      b.box('cloth', 0xcfc6b2, [0.022, t, 0.012], { at: [x - 0.04 + Math.cos(a) * 0.035, 0.2 + t / 2 - 0.05, z + Math.sin(a) * 0.035], rot: [Math.sin(a) * 0.35, a, -Math.cos(a) * 0.35] });
    }
    b.cyl('metal', 0x3a4652, 0.03, 0.03, 0.04, { at: [x - 0.04, 0.33, z] }, 10);
    const top: V3 = [HALL.x0 + 0.06, 1.38, N - 0.05];
    const foot: V3 = [x - 0.04, 0.33, z];
    const d: V3 = [top[0] - foot[0], top[1] - foot[1], top[2] - foot[2]];
    const len = Math.hypot(d[0], d[1], d[2]);
    const tilt = Math.acos(d[1] / len);
    const az = Math.atan2(d[2], d[0]);
    b.group({ at: foot, rot: [0, -az, 0] }, () => {
      b.cyl('metal', 0xb4b8bc, 0.011, 0.011, len, { at: [Math.sin(tilt) * (len / 2), Math.cos(tilt) * (len / 2), 0], rot: [0, 0, -tilt] }, 8);
      b.cyl('plastic', 0x3a4652, 0.014, 0.014, 0.05, { at: [Math.sin(tilt) * (len - 0.03), Math.cos(tilt) * (len - 0.03), 0], rot: [0, 0, -tilt] }, 8);
    });
    solids.push({ cyl: { at: [x, 0, z], r, h }, tag: 'mop_bucket', surface: 'cloth' });
  }

  // ---- The hall's east end wall (seen from hall_end): the duty roster whiteboard south of the camera's cable, a fire
  // hydrant cabinet with its alarm unit north of it, a socket low down.
  {
    const E = HALL.x1;
    // The whiteboard: an aluminium frame, the white face, ruled columns, name plates and magnets, the marker tray.
    const bz = 5.99;
    const by = 1.42;
    b.box('metal', 0xa4a8ac, [0.018, 0.44, 0.58], { at: [E - 0.009, by, bz] });
    b.box('plastic', 0xeeeeea, [0.004, 0.4, 0.54], { at: [E - 0.02, by, bz] });
    for (let k = 0; k < 4; k++) b.box('plastic', 0x2a2c30, [0.001, 0.004, 0.52], { at: [E - 0.0225, by + 0.14 - k * 0.08, bz] });
    b.box('plastic', 0x2a2c30, [0.001, 0.36, 0.004], { at: [E - 0.0225, by - 0.01, bz + 0.12] });
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 3; c++) {
        if ((r + c * 2) % 5 === 4) continue;
        const red = (r * 3 + c) % 4 === 1;
        b.box('paper', red ? 0xd8483c : 0xf4f2ec, [0.003, 0.05, 0.1], { at: [E - 0.0235, by + 0.1 - r * 0.08, bz - 0.2 + c * 0.11] });
      }
      b.box('plastic', [0xc8302a, 0x2a5aa8, 0xe8c020, 0x2a8a4a][r] as number, [0.008, 0.022, 0.022], { at: [E - 0.026, by + 0.1 - r * 0.08, bz + 0.18] });
    }
    b.box('metal', 0xa4a8ac, [0.05, 0.012, 0.5], { at: [E - 0.03, by - 0.215, bz] });
    for (const [dz, c] of [[-0.12, 0x1c1c1e], [-0.04, 0xc8302a], [0.07, 0x2a5aa8]] as const) b.cyl('plastic', c, 0.007, 0.007, 0.12, { at: [E - 0.035, by - 0.2, bz + dz], rot: [HALF_PI, 0, 0] }, 6);
    // The indoor fire hydrant cabinet in the north corner (red steel, a door with a raised border, its handle, vent slots),
    // the alarm unit on top of it (the red lamp, the bell, the press button behind its cover): low enough for the rat to see.
    const hz0 = 6.64;
    const hz1 = 7.16;
    const hz = (hz0 + hz1) / 2;
    const HD = 0.12;
    b.chamferBox('enamel', 0xb4261e, [HD, 0.88, hz1 - hz0], 0.008, { at: [E - HD / 2, 0.46, hz] });
    b.box('enamel', 0xc22a22, [0.008, 0.78, hz1 - hz0 - 0.06], { at: [E - HD - 0.002, 0.46, hz] });
    for (const dz of [-1, 1]) b.box('plastic', 0x5a1410, [0.004, 0.78, 0.006], { at: [E - HD - 0.0065, 0.46, hz + dz * ((hz1 - hz0) / 2 - 0.033)] });
    for (const dy of [-1, 1]) b.box('plastic', 0x5a1410, [0.004, 0.006, hz1 - hz0 - 0.06], { at: [E - HD - 0.0065, 0.46 + dy * 0.387, hz] });
    b.box('metal', 0xc0c4c8, [0.016, 0.1, 0.026], { at: [E - HD - 0.012, 0.5, hz0 + 0.06] });
    for (let k = 0; k < 4; k++) b.box('plastic', 0x3a0c0a, [0.003, 0.01, 0.2], { at: [E - HD - 0.0065, 0.14 + k * 0.025, hz] });
    // The alarm unit standing on the cabinet.
    b.bevelBox('enamel', 0xb4261e, [0.06, 0.36, 0.17], { axis: 'x', r: 0.014 }, { at: [E - 0.03, 1.09, hz] });
    b.sphere('glow', 0xff4030, 0.028, { at: [E - 0.062, 1.21, hz], scale: [0.6, 1, 1] }, 10);
    b.cyl('metal', 0xc0c4c8, 0.05, 0.055, 0.03, { at: [E - 0.074, 1.09, hz], rot: [0, 0, HALF_PI] }, 14);
    b.cyl('metal', 0x8a8e92, 0.008, 0.008, 0.012, { at: [E - 0.094, 1.09, hz], rot: [0, 0, HALF_PI] }, 6);
    b.box('plastic', 0xe8e4dc, [0.004, 0.08, 0.08], { at: [E - 0.062, 0.97, hz] });
    b.cyl('plastic', 0xc8302a, 0.02, 0.02, 0.012, { at: [E - 0.068, 0.97, hz], rot: [0, 0, HALF_PI] }, 10);
    solids.push({ box: { min: [E - HD - 0.01, 0, hz0], max: [E, 0.92, hz1] }, tag: 'hydrant_cabinet', surface: 'metal' });
    // A socket low on the wall by the corner.
    b.box('plastic', 0xe6e2d8, [0.012, 0.11, 0.07], { at: [E - 0.006, 0.3, 5.82] });
    for (const dy of [-0.025, 0.025]) b.box('plastic', 0x2a2c2e, [0.004, 0.02, 0.03], { at: [E - 0.013, 0.3 + dy, 5.82] });
  }

  // ---- The wall clock over the office door: a dark rim, a cream face, twelve marks, the hands at ten past ten.
  {
    const { x, y } = CLOCK;
    b.cyl('plastic', 0x2a2a2c, 0.16, 0.16, 0.04, { at: [x, y, S + 0.02], rot: [HALF_PI, 0, 0] }, 24);
    b.cyl('paper', 0xf2efe6, 0.145, 0.145, 0.002, { at: [x, y, S + 0.041], rot: [HALF_PI, 0, 0] }, 24);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const long = k % 3 === 0;
      b.box('plastic', 0x1c1c1e, [long ? 0.008 : 0.005, long ? 0.026 : 0.016, 0.002], { at: [x + Math.sin(a) * 0.122, y + Math.cos(a) * 0.122, S + 0.043], rot: [0, 0, -a] });
    }
    const hand = (a: number, len: number, wid: number, c: number, dz: number): void => {
      b.box('plastic', c, [wid, len, 0.002], { at: [x + Math.sin(a) * (len / 2 - 0.012), y + Math.cos(a) * (len / 2 - 0.012), S + dz], rot: [0, 0, -a] });
    };
    hand(-Math.PI / 3 + 0.08, 0.085, 0.012, 0x1c1c1e, 0.045);
    hand(Math.PI / 3, 0.125, 0.008, 0x1c1c1e, 0.047);
    hand(Math.PI * 0.9, 0.13, 0.003, 0xc8302a, 0.049);
    b.cyl('plastic', 0x1c1c1e, 0.008, 0.008, 0.008, { at: [x, y, S + 0.048], rot: [HALF_PI, 0, 0] }, 8);
  }

  // ---- The interrogation room: the heat stain over the radiator, a tea cup and a glass ashtray with butts on the table.
  // The radiator's heat stain: dust carried up the plaster in soft streaks (the soot streak art turned to rise, toned brown).
  wall('decal_van_soot', [0.008, RADIATOR.y1 + 0.5, (RADIATOR.z0 + RADIATOR.z1) / 2], HALF_PI, 1.45, Math.PI, { tint: 0x2e261e, opacity: 0.62 });
  {
    const top = TABLE.top;
    const cup: V3 = [1.38, top, 8.98];
    b.lathe('plastic', 0xd2ccbe, [[0, 0], [0.028, 0], [0.032, 0.006], [0.036, 0.08], [0.0335, 0.083], [0.031, 0.077], [0, 0.072]], { at: cup }, 14);
    b.cyl('plastic', 0x6a4a1e, 0.031, 0.031, 0.002, { at: [cup[0], top + 0.073, cup[2]] }, 14);
    // A blue band round the cup.
    b.cyl('plastic', 0x34508a, 0.0352, 0.0345, 0.012, { at: [cup[0], top + 0.058, cup[2]] }, 14);
    const tray: V3 = [2.15, top, 9.0];
    b.lathe('glass', 0x8a969c, [[0, 0], [0.05, 0], [0.058, 0.006], [0.06, 0.026], [0.054, 0.029], [0.046, 0.012], [0, 0.012]], { at: tray }, 14);
    // Three butts in the bowl (white paper, tan filters), a grey curl of ash.
    const butts: Array<[number, number, number]> = [[0.012, 0.004, 0.4], [-0.014, 0.012, -0.9], [0.004, -0.018, 2.2]];
    for (const [dx, dz, yaw] of butts) {
      b.group({ at: [tray[0] + dx, top + 0.017, tray[2] + dz], rot: [0, yaw, 0] }, () => {
        b.cyl('paper', 0xe8e4da, 0.0045, 0.0045, 0.02, { at: [0.012, 0, 0], rot: [0, 0, HALF_PI] }, 6);
        b.cyl('cloth', 0xc0844a, 0.0047, 0.0047, 0.014, { at: [-0.004, 0, 0], rot: [0, 0, HALF_PI] }, 6);
        b.cyl('cloth', 0x5a5856, 0.004, 0.0044, 0.004, { at: [0.0235, 0, 0], rot: [0, 0, HALF_PI] }, 6);
      });
    }
    b.sphere('cloth', 0x8a8884, 0.012, { at: [tray[0] - 0.02, top + 0.014, tray[2] + 0.015], scale: [1.4, 0.3, 1] }, 8);
  }

  // A steel waste basket in the room's north west corner (seen under the table from the door), crumpled sheets in and by it.
  {
    const wb: V3 = [0.3, 0, 10.7];
    b.lathe('metal', 0x7a8086, [[0, 0.004], [0.1, 0.004], [0.104, 0.012], [0.125, 0.3], [0.13, 0.31], [0.122, 0.31], [0.118, 0.3], [0.098, 0.02], [0, 0.02]], { at: wb }, 16);
    b.cyl('rubber', 0x1e1e20, 0.103, 0.103, 0.01, { at: [wb[0], 0.005, wb[2]] }, 16);
    for (const [dx, dy, dz, r] of [[0.02, 0.28, -0.03, 0.045], [-0.04, 0.27, 0.03, 0.04], [0.05, 0.3, 0.04, 0.035]] as const) b.sphere('paper', 0xe8e4d8, r, { at: [wb[0] + dx, dy, wb[2] + dz], scale: [1, 0.85, 1.1] }, 7);
    b.sphere('paper', 0xe0dccf, 0.04, { at: [wb[0] + 0.26, 0.032, wb[2] - 0.12], scale: [1, 0.8, 1.1] }, 7);
    solids.push({ cyl: { at: wb, r: 0.13, h: 0.31 }, tag: 'interrog_bin', surface: 'metal' });
  }

  // P7-317 (the P7-283 verifier: the room's dressing is subtle at the rat's eye): a stack of archive boxes against the north
  // wall east of the table (seen past the table's east leg from the door), the third on the floor beside them with its lid
  // off and the case files standing in it; a buff case folder dropped on the floor under the table's north side. All on
  // paper and plastic (not baked parts: the bake stays fresh), clear of route C's line to the grille.
  {
    const ab = ARCHIVE;
    const box = (x: number, y: number, z: number, yaw: number, lid: boolean): void => {
      b.group({ at: [x, y, z], rot: [0, yaw, 0] }, () => {
        b.box('paper', 0xb88f58, [ab.w, ab.h, ab.d], { at: [0, ab.h / 2, 0] });
        // The hand hole on the short end facing the room and a white label with a ruled line, the lid's lip.
        b.box('paper', 0x3a3026, [0.08, 0.026, 0.002], { at: [0, ab.h * 0.72, ab.d / 2 + 0.001] });
        b.box('paper', 0xeeeae0, [0.12, 0.07, 0.0015], { at: [-0.06, ab.h * 0.38, ab.d / 2 + 0.001] });
        b.box('paper', 0x5a5a56, [0.09, 0.006, 0.0004], { at: [-0.06, ab.h * 0.4, ab.d / 2 + 0.002] });
        b.box('paper', 0xa83228, [0.03, 0.03, 0.0004], { at: [0.08, ab.h * 0.38, ab.d / 2 + 0.002] });
        if (lid) b.box('paper', 0xc09862, [ab.w + 0.012, 0.045, ab.d + 0.012], { at: [0, ab.h - 0.0215, 0] });
        else {
          // Open: case files standing in it (buff, pale blue, one grey), their tabs up.
          const cols = [0xc8b48a, 0xb8c8d4, 0xc8b48a, 0x8a8e92, 0xc8b48a];
          cols.forEach((c, k) => b.box('paper', c, [ab.w - 0.04, ab.h - 0.03 + (k % 2) * 0.03, 0.012], { at: [0, (ab.h - 0.03 + (k % 2) * 0.03) / 2 + 0.01, -ab.d / 2 + 0.05 + k * 0.05], rot: [0.05 * (k - 2), 0, 0] }));
        }
      });
    };
    // Turned round (yaw PI) so the hand hole and the label face the room.
    box(ab.x, 0, ab.z, Math.PI + 0.04, true);
    box(ab.x + 0.01, ab.h, ab.z - 0.01, Math.PI - 0.09, true);
    box(ab.x - ab.w - 0.06, 0, ab.z + 0.01, Math.PI + 0.12, false);
    solids.push({ box: { min: [ab.x - ab.w * 1.5 - 0.1, 0, ab.z - ab.d / 2 - 0.02], max: [ab.x + ab.w / 2 + 0.02, ab.h * 2, INTERROG.z1] }, tag: 'archive_boxes', surface: 'cloth' });
    // The dropped folder: a flat buff card half open, two sheets slid out of it.
    b.box('paper', 0xc8b48a, [0.24, 0.002, 0.31], { at: [1.55, 0.001, 9.95], rot: [0, 0.35, 0] });
    b.box('paper', 0xeeeae2, [0.21, 0.0015, 0.29], { at: [1.66, 0.0028, 9.86], rot: [0, 0.6, 0] });
    b.box('paper', 0xe6e2d8, [0.21, 0.0015, 0.29], { at: [1.72, 0.0042, 9.8], rot: [0, 0.85, 0] });
  }

  // ---- The camera room: cables over the floor (none in the rat's line from the grille to the rack).
  {
    // P7-317: under the desk's west end a carton of tape cassettes (open, the black cases standing in it, white spine
    // labels), and an instant noodle cup left on the floor by the chair with its lid peeled back and chopsticks across it.
    {
      const t = TAPE_BOX;
      b.box('paper', 0xb88a50, [t.w, t.h, t.d], { at: [t.x, t.h / 2, t.z] });
      b.box('paper', 0x9a7444, [t.w + 0.004, 0.012, t.d + 0.004], { at: [t.x, t.h - 0.006, t.z] });
      // Flaps folded out on the long sides.
      // Flaps opened up and out on the long sides (their inner edge on the rim).
      for (const s of [-1, 1]) b.box('paper', 0xc09458, [t.w, 0.002, 0.11], { at: [t.x, t.h + 0.043, t.z + s * (t.d / 2 + 0.034)], rot: [-s * 0.9, 0, 0] });
      // A white shipping label on the front.
      b.box('paper', 0xeeeae0, [0.14, 0.07, 0.0015], { at: [t.x + 0.06, t.h * 0.5, t.z - t.d / 2 - 0.001] });
      for (let k = 0; k < 8; k++) {
        const x = t.x - t.w / 2 + 0.035 + k * 0.041;
        const tall = k % 3 === 1 ? 0.025 : 0;
        const ch = 0.19 + tall;
        b.box('plastic', 0x1c1c1e, [0.026, ch, 0.103], { at: [x, ch / 2 + 0.008, t.z], rot: [0, 0, (k % 2 ? 1 : -1) * 0.04] });
        // The end label facing the room (above the carton's rim).
        b.box('paper', k % 4 === 2 ? 0xe8d070 : 0xf0eee6, [0.02, 0.07, 0.0015], { at: [x, ch - 0.03 + 0.008, t.z - 0.0523] });
      }
      solids.push({ box: { min: [t.x - t.w / 2, 0, t.z - t.d / 2], max: [t.x + t.w / 2, t.h + 0.08, t.z + t.d / 2] }, tag: 'tape_box', surface: 'cloth' });
      const n = NOODLE;
      b.lathe('plastic', 0xf2efe6, [[0, 0], [0.036, 0], [0.039, 0.004], [0.048, 0.095], [0.05, 0.1], [0.046, 0.1], [0.044, 0.095], [0, 0.095]], { at: [n.x, 0, n.z] }, 16);
      b.cyl('plastic', 0xc8302a, 0.0475, 0.043, 0.03, { at: [n.x, 0.065, n.z] }, 16);
      b.cyl('plastic', 0x6a4a22, 0.044, 0.044, 0.002, { at: [n.x, 0.088, n.z] }, 16);
      // The paper lid peeled half back, standing up off the rim.
      b.cyl('paper', 0xe8dcc0, 0.05, 0.05, 0.0015, { at: [n.x - 0.03, 0.12, n.z], rot: [0, 0, 1.15] }, 16);
      for (const dz of [-0.008, 0.008]) b.box('plastic', 0xd8c09a, [0.2, 0.006, 0.006], { at: [n.x + 0.03, 0.104, n.z + dz], rot: [0, 0.15, 0.08] });
      solids.push({ cyl: { at: [n.x, 0, n.z], r: 0.05, h: 0.1 }, tag: 'noodle_cup', surface: 'cloth' });
    }
    const y = 0.005;
    const cab = (pts: Array<[number, number]>, c: number, r = 0.005): void => {
      b.tube('rubber', c, pts.map(([x, z]) => [x, y + r - 0.005, z] as V3), r, undefined, 5, Math.max(10, pts.length * 5));
    };
    // The wall socket low on the west wall, the power strip under the desk, the monitors' leads down to it.
    const sock: V3 = [CAMROOM.x0 + 0.006, 0.28, 10.7];
    b.box('plastic', 0xe6e2d8, [0.012, 0.11, 0.07], { at: sock });
    for (const dy of [-0.025, 0.025]) b.box('plastic', 0x2a2c2e, [0.004, 0.02, 0.03], { at: [sock[0] + 0.007, sock[1] + dy, sock[2]] });
    const strip: V3 = [4.75, 0.018, 10.62];
    b.bevelBox('plastic', 0xe2ded4, [0.32, 0.036, 0.06], { axis: 'x', r: 0.008 }, { at: strip });
    b.box('plastic', 0xc8302a, [0.02, 0.008, 0.024], { at: [strip[0] + 0.13, 0.04, strip[2]] });
    for (let k = 0; k < 4; k++) b.box('plastic', 0x1e1e20, [0.034, 0.03, 0.042], { at: [strip[0] - 0.1 + k * 0.065, 0.048, strip[2]] });
    // The strip's own lead to the socket, round the desk's leg and up the wall.
    b.tube('rubber', 0x1a1a1c, [[strip[0] - 0.16, y, strip[2]], [4.4, y, 10.72], [4.0, y, 10.78], [CAMROOM.x0 + 0.03, y, 10.74], [CAMROOM.x0 + 0.012, 0.1, 10.71], [CAMROOM.x0 + 0.012, 0.22, 10.7]], 0.005, undefined, 5, 24);
    // The plugs' leads up to the monitors (under the desk, along its back).
    for (let k = 0; k < 4; k++) {
      const sx = strip[0] - 0.1 + k * 0.065;
      cab([[sx, strip[2] + 0.02], [sx + 0.03, strip[2] + 0.12], [sx + 0.2 + k * 0.25, 10.86], [MON_DESK.x0 + 0.4 + k * 0.6, 10.9]], 0x1c1c1e, 0.0045);
    }
    // A grey pair from the back of the recorder rack along the east wall to the desk's end, tied in bundles (white ties); the
    // feed cable has its own run west of it.
    const run: Array<[number, number]> = [[6.4, 9.12], [6.5, 9.45], [6.52, 9.9], [6.47, 10.2], [6.25, 10.42]];
    cab(run, 0x6a6e72, 0.006);
    cab(run.map(([x, z]) => [x - 0.016, z + 0.004]), 0x2a2c2e, 0.005);
    for (const [x, z] of [[6.49, 9.42], [6.515, 9.85], [6.48, 10.18]] as const) b.box('plastic', 0xe8e8e2, [0.04, 0.016, 0.006], { at: [x - 0.008, 0.008, z] });
    // A coil of spare cable in front of the desk, north of the rat's line from the grille to the rack.
    b.torus('rubber', 0x22242a, 0.08, 0.006, { at: [5.6, 0.007, 9.6], rot: [HALF_PI, 0, 0] }, 5, 20);
    b.torus('rubber', 0x22242a, 0.07, 0.006, { at: [5.61, 0.016, 9.61], rot: [HALF_PI, 0, 0.1] }, 5, 20);
    // Its free end trailing off under the desk (north of the rat's line, west of the feed cable).
    cab([[5.67, 9.65], [5.76, 9.88], [5.74, 10.18], [5.68, 10.42]], 0x22242a, 0.006);
  }

  return { solids, decals };
}
