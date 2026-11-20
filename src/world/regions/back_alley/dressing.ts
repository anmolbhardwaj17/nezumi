import { def, type ColliderSpec, type PrefabDef } from '../../prefabs/library/types';
import type { PartBuilder, V3 } from '../../prefabs/parts';
import type { Placement } from '../../prefabs/placement';
import type { DecalPlacement } from '../../prefabs/decals';
import { LABEL_ATLAS, type LabelRect } from '../../prefabs/labelAtlas';
import { buildLowCan } from '../../prefabs/library/cans';
import { dustPatch, wallFilm } from '../../prefabs/openings/kit';
import { BA, KITCHEN_DOOR, KITCHEN_DOOR_X, STAIRS, STAIR_LANDING_Y, VENT, VENT_SILL } from './layout';

/**
 * P7-278 the back alley's walls at rat height (docs/environment_audit.md, Back alley): the walls by the kitchen's back door,
 * the denki vent and the stairs were 33 to 39% blank soot concrete. Dressed with:
 *   - by the kitchen door: the door itself (props.ts `kitchenDoor`: panels, louvre, lever handle, kick plate), a ribbed rubber
 *     doormat with grime on the stoop, an electric meter board over the wooden crate, a pile of beer crates under AC5 and an
 *     old oil drum further east, soot over the door's foot and a water stain beside it;
 *   - by the denki vent: a downpipe east of the vent's ledge, a rusty bracket shelf with bottles, a jar, a paint can and a
 *     rag, a second meter board over it with its conduits, a cable run along the wall, water stains under the ledge and the
 *     pipe's joint, soot over the vent (Denki's warm air); P7-317 torn flyers either side of the vent, a grey conduit up from
 *     an outlet box and damp blooms on the bare wall over AC4's east side;
 *   - by the stairs: a bank of four mailboxes on the landing wall under the bulkhead lamp, a cable run and a conduit with
 *     its outlet box over the lower flight, a stain down from the landing, two trash bags at the foot of the upper flight
 *     next to the parked bicycle (under a no bicycle parking plate: `BACK_ALLEY_SIGNS`).
 * Everything is on the alley's existing prop surfaces (no new draw per batch cell) and off every route, hook, hide spot,
 * nest, bait spot and human lane (`dressing.test` checks the footprints).
 */

const HALF_PI = Math.PI / 2;
const box = (half: V3, pos: V3): ColliderSpec => ({ shape: 'box', pos, half });

/** The electric meter board (wall at z 0, front +z): `W` wide, `H` tall, its boards' foot at y 0. */
export const METER_BOARD = { w: 0.44, h: 0.46, d: 0.11 } as const;
/** The bracket shelf (origin at the plank's top on the wall): `w` wide, `d` deep. */
export const WALL_SHELF = { w: 0.62, d: 0.2 } as const;
/** The mailbox bank: four boxes, two by two (foot at y 0). */
export const MAILBOXES = { w: 0.5, h: 0.36, d: 0.12 } as const;
/** The rubber doormat on the kitchen's stoop (centred on its origin). */
export const DOOR_MAT = { w: 0.6, d: 0.32, t: 0.004 } as const;

/** Where the dressing stands (x along the wall, y its foot), for the layout tests. */
export const DRESS = {
  /** North wall, over the wooden crate west of the stoop. */
  meterN: { x: 4.1, y: 0.95 },
  /** The doormat's centre on the stoop. */
  mat: { x: KITCHEN_DOOR_X - 0.03, z: BA.zN + 0.24 },
  /** Beer crates under AC5 (two stacked, one beside), the oil drum east of them. */
  crates: [
    { x: 6.2, y: 0, z: -1.32, yaw: 0.05 },
    { x: 6.21, y: 0.25, z: -1.31, yaw: -0.07 },
    { x: 6.66, y: 0, z: -1.29, yaw: 0.28 },
  ],
  drum: { x: 7.38, z: -1.17, r: 0.3 },
  /** South wall: the downpipe east of the vent's ledge, the shelf, the meter board over it. */
  downpipeS: { x: 7.96 },
  shelf: { x: 8.32, y: 0.98 },
  meterS: { x: 8.92, y: 1.5 },
  cableVent: { x: 8.63, y: 2.36 },
  /** P7-317: the flyers east of the vent (under the fuse box) and west of it, the conduit west of the vent (AC4's east side is 6.3). */
  flyerE: { x: 7.78, y: 0.98 },
  flyerW: { x: 7.02, y: 0.9 },
  conduit: { x: 6.74, y: 0.96 },
  /** Over the lower flight: the cable run, the conduit down to its outlet box; on the landing wall: the mailboxes. */
  cableStairs: { x: 10.75, y: 2.5 },
  outlet: { x: 10.42, y: 1.62 },
  /** A garden tap low on the stair wall with a green hose coiled on its bracket (over steps 2 and 3). */
  hose: { x: 10.32, y: 1.28 },
  mailboxes: { x: 11.98, y: STAIR_LANDING_Y + 0.36 },
  /** Two trash bags at the foot of the upper flight (east of the bicycle under the landing). */
  bags: [
    { x: 13.4, z: 1.2, yaw: 0.7 },
    { x: 13.9, z: 1.24, yaw: 2.3 },
  ],
} as const;

/** A glass bottle by lathe (origin at its foot): body radius `r`, height `h`, a paper label band. */
function bottle(b: PartBuilder, at: V3, r: number, h: number, color: number, label: number | null, rot?: V3): void {
  b.group({ at, ...(rot ? { rot } : {}) }, () => {
    const neck = r * 0.42;
    b.lathe('glass', color, [[0, 0], [r * 0.92, 0], [r, r * 0.15], [r, h * 0.58], [r * 0.9, h * 0.66], [neck * 1.1, h * 0.8], [neck, h * 0.94], [neck * 1.12, h * 0.97], [neck * 1.12, h], [0, h]], undefined, 10);
    if (label !== null) b.cyl('paper', label, r + 0.0008, r + 0.0008, h * 0.22, { at: [0, h * 0.34, 0] }, 10, true);
  });
}

/** The electric meter board: a painted board, two meters with dark windows and their seals, the breaker, conduits up. */
function meterBoard(b: PartBuilder): void {
  const { w, h } = METER_BOARD;
  b.bevelBox('paint', 0x4a524c, [w, h, 0.018], { axis: 'z', r: 0.004 }, { at: [0, h / 2, 0.009] });
  for (const [k, x] of [[0, -0.105], [1, 0.105]] as const) {
    // The meter: a grey enamel case, a rounded cover, the dark register window, the disc's slot, a yellow inspection tag.
    b.bevelBox('enamel', 0xb8b8ae, [0.15, 0.22, 0.07], { axis: 'y', r: 0.012 }, { at: [x, 0.28, 0.053] });
    b.bevelBox('enamel', 0xcac8bc, [0.13, 0.15, 0.03], { axis: 'y', r: 0.014 }, { at: [x, 0.31, 0.1] });
    b.box('glass', 0x23323a, [0.1, 0.05, 0.003], { at: [x, 0.34, 0.1155] });
    b.box('paint', 0x0e0f10, [0.07, 0.012, 0.001], { at: [x, 0.345, 0.1172] });
    b.box('metal', 0xc0c4ca, [0.06, 0.004, 0.002], { at: [x, 0.3, 0.1162] });
    b.box('paper', k ? 0xe3b916 : 0xe8e0d0, [0.045, 0.022, 0.0015], { at: [x + 0.02, 0.255, 0.1158] });
    // The terminal cover under it and its seal wire, the two cables down into the breaker.
    b.box('enamel', 0x8a8a80, [0.12, 0.05, 0.06], { at: [x, 0.145, 0.048] });
    b.cyl('metal', 0xd0d0d0, 0.0008, 0.0008, 0.04, { at: [x + 0.04, 0.13, 0.08], rot: [0, 0, 0.6] }, 3);
    for (const dx of [-0.025, 0.025]) b.cyl('rubber', 0x15171a, 0.006, 0.006, 0.07, { at: [x + dx, 0.09, 0.04] }, 6);
  }
  // The breaker along the foot: a grey box with a black switch row and a red handle.
  b.bevelBox('enamel', 0x8e9498, [0.36, 0.07, 0.06], { axis: 'x', r: 0.008 }, { at: [0, 0.05, 0.039] });
  for (let i = 0; i < 4; i++) b.box('paint', 0x15171a, [0.025, 0.03, 0.01], { at: [-0.1 + i * 0.05, 0.05, 0.072] });
  b.box('paint', 0xc8281f, [0.03, 0.03, 0.012], { at: [0.135, 0.05, 0.073] });
  // Conduits up from the board's top into the cable run, their clips; grime down the board.
  for (const [x, len] of [[-0.15, 0.62], [0.13, 0.45]] as const) {
    b.cyl('paint', 0x8a9094, 0.013, 0.013, len, { at: [x, h + len / 2, 0.025] }, 10);
    b.box('metal', 0x9aa0a6, [0.04, 0.012, 0.03], { at: [x, h + len * 0.6, 0.02] });
  }
  wallFilm(b, 0, 0.12, 0.019, w * 0.9, 0.2, 0x3a342c);
}

/** The rusty bracket shelf with bottles: plank top at y 0 on the wall, brackets under it. */
function wallShelf(b: PartBuilder): void {
  const { w, d } = WALL_SHELF;
  b.box('rust', 0x9a7a5a, [w, 0.01, d], { at: [0, -0.005, d / 2] });
  b.box('rust', 0x8a6a4a, [w, 0.03, 0.005], { at: [0, -0.013, d - 0.0025] });
  for (const x of [-0.23, 0.23]) {
    b.box('rust', 0x6a4a32, [0.024, 0.2, 0.006], { at: [x, -0.11, 0.003] });
    b.box('rust', 0x6a4a32, [0.024, 0.006, d - 0.02], { at: [x, -0.013, d / 2] });
    b.box('rust', 0x6a4a32, [0.018, 0.006, 0.22], { at: [x, -0.1, 0.085], rot: [Math.atan2(0.17, 0.15), 0, 0] });
    for (const y of [-0.05, -0.17]) b.cyl('metal', 0x8a8e92, 0.006, 0.006, 0.006, { at: [x, y, 0.007], rot: [HALF_PI, 0, 0] }, 6);
  }
  // A big brown sake bottle at the back, two green ones, a pale one, an empty clear jar with a red lid, a paint can, a rag.
  bottle(b, [-0.24, 0, 0.08], 0.048, 0.39, 0x3a2410, 0xe8dcc0);
  bottle(b, [-0.14, 0, 0.07], 0.03, 0.26, 0x1e3a24, 0xd8c8a0);
  bottle(b, [-0.085, 0, 0.11], 0.03, 0.25, 0x284a30, null);
  bottle(b, [0.04, 0, 0.07], 0.034, 0.23, 0x6a8478, 0xc8402e);
  b.cyl('glass', 0x9aaaa4, 0.036, 0.036, 0.1, { at: [0.12, 0.05, 0.1] }, 12);
  b.cyl('plastic', 0xc8281f, 0.038, 0.038, 0.016, { at: [0.12, 0.108, 0.1] }, 12);
  buildLowCan(b, LABEL_ATLAS.cans[5] as LabelRect, { at: [0.22, 0, 0.08], scale: [1.5, 1.2, 1.5] });
  // A grey rag hung over the front lip.
  b.box('cloth', 0x4a3e34, [0.12, 0.004, 0.08], { at: [0.18, 0.002, d - 0.04] });
  b.box('cloth', 0x4a3e34, [0.12, 0.09, 0.004], { at: [0.18, -0.045, d + 0.004], rot: [-0.08, 0, 0.04] });
  // Rust run down the wall from each bracket's foot.
  for (const x of [-0.23, 0.23]) b.box('rust', 0x6a4028, [0.03, 0.12, 0.0015], { at: [x, -0.27, 0.001] });
}

/** Four steel mailboxes two by two: flap slots, little name cards, dial locks; one stuffed with flyers. */
function mailboxes(b: PartBuilder): void {
  const { w, h, d } = MAILBOXES;
  b.bevelBox('enamel', 0x7a8288, [w, h, d], { axis: 'z', r: 0.006 }, { at: [0, h / 2, d / 2] });
  for (let i = 0; i < 4; i++) {
    const x = (i % 2 ? 1 : -1) * (w / 4);
    const y = i < 2 ? h * 0.74 : h * 0.26;
    b.bevelBox('enamel', 0x8e969c, [w / 2 - 0.02, h / 2 - 0.02, 0.006], { axis: 'z', r: 0.004 }, { at: [x, y, d + 0.003] });
    b.box('paint', 0x0c0d0e, [0.15, 0.014, 0.002], { at: [x, y + 0.05, d + 0.0065] });
    b.box('metal', 0xa8aeb4, [0.16, 0.006, 0.006], { at: [x, y + 0.062, d + 0.008] });
    b.box('paper', i === 2 ? 0xd8d0bc : 0xe8e2d4, [0.06, 0.022, 0.0015], { at: [x - 0.05, y - 0.03, d + 0.0068] });
    b.cyl('paint', 0x1a1c1e, 0.012, 0.012, 0.008, { at: [x + 0.07, y - 0.03, d + 0.008], rot: [HALF_PI, 0, 0] }, 10);
  }
  // Flyers stuck in the second box's slot, bent down.
  b.box('paper', 0xe0d8c4, [0.12, 0.05, 0.0015], { at: [w / 4, h * 0.74 + 0.04, d + 0.012], rot: [-0.5, 0, 0.05] });
  b.box('paper', 0xc8a050, [0.1, 0.045, 0.0015], { at: [w / 4 + 0.01, h * 0.74 + 0.036, d + 0.016], rot: [-0.7, 0, -0.08] });
  b.box('rust', 0x7a4a2a, [w - 0.02, 0.012, 0.004], { at: [0, 0.008, d + 0.001] });
  wallFilm(b, 0, 0.06, d + 0.0075, w * 0.9, 0.1, 0x3a342c);
}

/** P7-317: the grey conduit up the wall west of the denki vent (origin at its outlet box's foot on the wall). */
export const VENT_CONDUIT = { len: 2.5, r: 0.012 } as const;

/** A grey PVC conduit from an outlet box up the wall to the roof's cable run: clips, a joint, rust and grime under them. */
function ventConduit(b: PartBuilder): void {
  const { len, r } = VENT_CONDUIT;
  b.bevelBox('enamel', 0x7a8086, [0.08, 0.1, 0.05], { axis: 'z', r: 0.006 }, { at: [0, 0.05, 0.025] });
  b.box('enamel', 0x8a9096, [0.066, 0.086, 0.004], { at: [0, 0.05, 0.052] });
  for (const sx of [-1, 1]) b.cyl('metal', 0x6a6e72, 0.004, 0.004, 0.003, { at: [sx * 0.024, 0.05, 0.055], rot: [HALF_PI, 0, 0] }, 6);
  b.cyl('paint', 0x8a9094, r, r, len, { at: [0, 0.1 + len / 2, r + 0.008] }, 10);
  // The joint sleeve a third of the way up, the clips.
  b.cyl('paint', 0x7e8488, r + 0.003, r + 0.003, 0.05, { at: [0, 0.9, r + 0.008] }, 10);
  for (const y of [0.45, 1.25, 2.05]) {
    b.box('metal', 0x8a8e92, [0.036, 0.012, 0.03], { at: [0, y, r + 0.004] });
    b.box('rust', 0x6a4028, [0.016, 0.14, 0.0015], { at: [0.004, y - 0.08, 0.001] });
  }
  // A grey lead out of the box's foot, dipping into a hole in the wall under it.
  b.tube('rubber', 0x2a2c2e, [[0.015, 0.0, 0.025], [0.02, -0.05, 0.03], [0.03, -0.1, 0.012], [0.032, -0.12, 0.0]], 0.005, undefined, 5, 10);
  wallFilm(b, 0, -0.06, 0.0008, 0.14, 0.12, 0x2a2622);
}

/** The kitchen's doormat: ribbed black rubber, worn grey where the cooks step, grime over it. */
function doorMat(b: PartBuilder): void {
  const { w, d, t } = DOOR_MAT;
  b.bevelBox('rubber', 0x2a2826, [w, t, d], { axis: 'x', r: 0.002 }, { at: [0, t / 2, 0] });
  for (let k = 0; k < 10; k++) b.box('rubber', 0x1a1918, [w - 0.05, 0.0016, 0.012], { at: [0, t + 0.0006, -d / 2 + 0.03 + (k * (d - 0.06)) / 9] });
  b.box('rubber', 0x3a3834, [0.22, 0.0004, 0.12], { at: [0.04, t + 0.0018, 0.02] });
  dustPatch(b, -0.05, 0.03, 0.24, 0.13, 41, 0x5a5040, t + 0.0024);
}

export const ALLEY_DRESS_PREFABS: readonly PrefabDef[] = [
  def({ id: 'ba_meter_board', label: 'electric meter board: two meters, a breaker, conduits up the wall', family: 'utility', size: [0.44, 1.08, 0.125], usedBy: ['back_alley'], surface: 'metal', shadow: false, build: meterBoard, colliders: () => [box([METER_BOARD.w / 2, METER_BOARD.h / 2, 0.06], [0, METER_BOARD.h / 2, 0.06])] }),
  def({ id: 'ba_wall_shelf', label: 'rusty bracket shelf with bottles, a jar, a paint can and a rag', family: 'furniture', size: [0.62, 0.39, 0.208], usedBy: ['back_alley'], surface: 'metal', shadow: true, build: wallShelf, colliders: () => [box([WALL_SHELF.w / 2, 0.005, WALL_SHELF.d / 2], [0, -0.005, WALL_SHELF.d / 2]), { shape: 'cylinder', pos: [-0.24, 0.195, 0.08], halfHeight: 0.195, radius: 0.048 }] }),
  def({ id: 'ba_mailboxes', label: 'bank of four steel mailboxes, flyers in one slot', family: 'utility', size: [0.5, 0.36, 0.154], usedBy: ['back_alley'], surface: 'metal', shadow: false, build: mailboxes, colliders: () => [box([MAILBOXES.w / 2, MAILBOXES.h / 2, MAILBOXES.d / 2], [0, MAILBOXES.h / 2, MAILBOXES.d / 2])] }),
  def({ id: 'ba_hose_tap', label: 'brass garden tap with a green hose coiled on a bracket', family: 'utility', size: [0.27, 0.027, 0.1], usedBy: ['back_alley'], surface: 'metal', shadow: false, build: hoseTap }),
  def({ id: 'ba_vent_conduit', label: 'grey conduit up the wall from an outlet box, clips and rust runs', family: 'utility', size: [0.14, 2.6, 0.057], usedBy: ['back_alley'], surface: 'metal', shadow: false, build: ventConduit }),
  def({ id: 'ba_door_mat', label: 'ribbed rubber doormat with grime', family: 'small', size: [0.6, 0.006, 0.32], usedBy: ['back_alley'], surface: 'cloth', shadow: false, build: doorMat }),
];

export interface AlleyDressOut {
  at(id: string, x: number, y: number, z: number, yaw?: number, extra?: Partial<Placement>): void;
  wallDecal(id: string, x: number, y: number, row: -1 | 1, scale: number, roll?: number, extra?: Partial<DecalPlacement>): void;
  ground(id: string, x: number, z: number, yaw: number, scale?: number, y?: number): void;
}

/** Places the P7-278 dressing (every era: none of it is newer than thirty years). */
export function dressAlley(o: AlleyDressOut): void {
  const S = KITCHEN_DOOR.stoop;
  const D = DRESS;
  // The water stain art is pale (it reads as a white splash on the dark soot walls): toned down to a damp dark bloom.
  const stain = (x: number, y: number, row: -1 | 1, scale: number, roll = 0): void => o.wallDecal('decal_wall_water_stain', x, y, row, scale, roll, { tint: 0x2c2a26, opacity: 0.55 });
  // ---- By the kitchen door.
  o.at('ba_door_mat', D.mat.x, S.top, D.mat.z, 0.03);
  o.at('ba_meter_board', D.meterN.x, D.meterN.y, BA.zN, 0);
  // P7-329: the prefab's red (0xb23a24) muted at placement (a cool tint lifts green and blue over red; the prefab is shared).
  for (const c of D.crates) o.at('crate_beer', c.x, c.y, c.z, c.yaw, { tint: 0xc8d8d8 });
  o.at('drum_steel', D.drum.x, 0, D.drum.z, 0.4, { tint: 0x9a8a7a });
  o.ground('decal_grime_smudge', D.drum.x + 0.05, D.drum.z + 0.2, 1.9, 0.9);
  o.wallDecal('decal_soot_smear', KITCHEN_DOOR.x0 - 0.3, 0.55, -1, 0.65, 0.1);
  stain(KITCHEN_DOOR.x1 + 0.22, 0.62, -1, 0.5);
  o.wallDecal('decal_soot_smear', KITCHEN_DOOR_X, 3.05, -1, 0.9);
  stain(6.9, 0.7, -1, 0.7, 0.05);
  // ---- By the denki vent.
  o.at('ba_downpipe', D.downpipeS.x, 0, BA.zS, Math.PI);
  o.at('ba_wall_shelf', D.shelf.x, D.shelf.y, BA.zS, Math.PI);
  o.at('ba_meter_board', D.meterS.x, D.meterS.y, BA.zS, Math.PI);
  o.at('cable_run', D.cableVent.x, D.cableVent.y, BA.zS, Math.PI, { rot: [-HALF_PI, 0, 0] });
  stain(VENT.x, VENT_SILL.top - 0.32, 1, 0.5);
  stain(D.downpipeS.x + 0.05, 0.85, 1, 0.75, 0.04);
  o.wallDecal('decal_soot_smear', VENT.x + 0.02, VENT_SILL.top + 0.5, 1, 0.6);
  o.wallDecal('decal_torn_flyer', VENT.x + 0.4, VENT_SILL.top + 0.85, 1, 0.5, 0.08);
  o.wallDecal('decal_rust_streak', VENT.x + 0.12, VENT_SILL.top - 0.2, 1, 0.45);
  o.wallDecal('decal_rust_streak', D.shelf.x + 0.23, D.shelf.y - 0.38, 1, 0.6);
  // P7-317: the bare soot wall round the vent (the follow camera sees it from either side of the ledge). East of the vent,
  // under the fuse box: a torn flyer at the rat's eye, a damp bloom and rust run under the box. West of it (over AC4's east
  // side): a second flyer, a grey conduit up from an outlet box, a damp bloom and soot high up, rust under a conduit clip.
  // P7-329: the big flyer toned down (it read as a pale sheet floating off the soot wall, no edge shadow) and a little smaller.
  o.wallDecal('decal_torn_flyer', D.flyerE.x, D.flyerE.y, 1, 0.56, -0.12, { tint: 0x9c968a });
  stain(D.flyerE.x - 0.06, D.flyerE.y - 0.22, 1, 0.4, 0.05);
  o.wallDecal('decal_rust_streak', D.flyerE.x - 0.16, D.flyerE.y + 0.14, 1, 0.38);
  o.wallDecal('decal_torn_flyer', D.flyerW.x, D.flyerW.y, 1, 0.5, 0.07);
  o.at('ba_vent_conduit', D.conduit.x, D.conduit.y, BA.zS, Math.PI);
  stain(D.flyerW.x - 0.15, 2.0, 1, 0.9, 0.04);
  o.wallDecal('decal_rust_streak', D.conduit.x + 0.01, D.conduit.y + 0.34, 1, 0.4);
  o.wallDecal('decal_soot_smear', D.flyerW.x - 0.1, 2.75, 1, 0.75, 0.2);
  // ---- By the stairs.
  o.at('cable_run', D.cableStairs.x, D.cableStairs.y, BA.zS, Math.PI, { rot: [-HALF_PI, 0, 0] });
  o.at('ba_mailboxes', D.mailboxes.x, D.mailboxes.y, BA.zS, Math.PI);
  o.at('ba_hose_tap', D.hose.x, D.hose.y, BA.zS, Math.PI);
  o.wallDecal('decal_torn_flyer', 9.98, 1.02, 1, 0.55, -0.06);
  o.wallDecal('decal_rust_streak', D.hose.x - 0.02, D.hose.y - 0.32, 1, 0.5);
  stain(10.75, 0.98, 1, 0.55, -0.05);
  stain(9.75, 0.62, 1, 0.45);
  for (const [i, g] of D.bags.entries()) o.at('trash_bag', g.x, 0, g.z, g.yaw, i ? { tint: 0x9ab0c8 } : {});
  stain(STAIRS.landing.x0 + 0.15, 1.05, 1, 0.8);
  o.wallDecal('decal_soot_smear', 12.2, STAIR_LANDING_Y + 1.5, 1, 0.7);
  stain(10.9, 1.75, 1, 0.6, 0.06);
  o.ground('decal_grime_smudge', D.bags[0].x + 0.2, D.bags[0].z - 0.3, 0.4, 0.8);
}

/**
 * The wall side handrail up the lower flight (hand built, the region's rail steel): 0.8 m over the treads' nosing line,
 * on stand off brackets, from the first step to the landing.
 */
export const STAIR_RAIL = { x0: STAIRS.x0 + 0.12, x1: STAIRS.landing.x0 - 0.05, over: 0.8, z: BA.zS - 0.06, r: 0.017, slope: STAIRS.rise / STAIRS.run } as const;
export const stairRailY = (x: number): number => STAIRS.rise + (x - STAIRS.x0) * STAIR_RAIL.slope + STAIR_RAIL.over;

/** A brass garden tap on the wall and a green hose coiled on a bracket under it (origin at the tap). */
function hoseTap(b: PartBuilder): void {
  b.cyl('metal', 0xb08a40, 0.012, 0.012, 0.05, { at: [0, 0, 0.025], rot: [HALF_PI, 0, 0] }, 8);
  b.cyl('metal', 0xb08a40, 0.016, 0.016, 0.02, { at: [0, 0, 0.05], rot: [HALF_PI, 0, 0] }, 10);
  b.box('paint', 0xc8281f, [0.05, 0.01, 0.01], { at: [0, 0.022, 0.05] });
  b.cyl('metal', 0xb08a40, 0.009, 0.009, 0.04, { at: [0, -0.02, 0.05] }, 8);
  // The bracket: an L of steel off the wall under the tap, the coil hung over it (three loops lying against the wall).
  b.box('rust', 0x5a4030, [0.06, 0.012, 0.07], { at: [0, -0.1, 0.035] });
  for (let k = 0; k < 3; k++) b.torus('rubber', k === 1 ? 0x3a9a4a : 0x42a852, 0.12 - k * 0.006, 0.011, { at: [0.004 * k, -0.2 + k * 0.004, 0.025 + k * 0.016] }, 6, 22);
  b.tube('rubber', 0x42a852, [[0, -0.04, 0.05], [0.02, -0.07, 0.06], [0.05, -0.09, 0.05]], 0.011, undefined, 6, 8);
  b.tube('rubber', 0x42a852, [[-0.1, -0.24, 0.06], [-0.12, -0.3, 0.07], [-0.11, -0.34, 0.08]], 0.011, undefined, 6, 8);
  b.cyl('plastic', 0xd8b030, 0.015, 0.013, 0.05, { at: [-0.11, -0.365, 0.08] }, 10);
}

/** The conduit down the stair wall from the cable run to its outlet box (hand built: the region's `cyl` and boxes). */
export const STAIR_CONDUIT = { x: DRESS.outlet.x, y0: DRESS.outlet.y + 0.06, y1: DRESS.cableStairs.y, z: BA.zS - 0.025, r: 0.013 } as const;
