import * as THREE from 'three';
import type { GameEvents, Vec3Tuple } from '../../../core/events';
import type { EventBus } from '../../../core/events';
import type { ColliderDesc } from '../../../physics/colliders';
import type { Practical } from '../../../render/materials';
import { practicalLevel } from '../../../render/materials';
import type { LightMotionSet } from '../../../render/lightMotion';
import type { Gnawable } from '../../../systems/gnaw';
import type { Surface } from '../../../systems/noise';
import { CCTV } from '../../../actors/ai/cctv';
import type { RegionPhysicsApi } from '../../region';
import type { DecalPlacement } from '../../prefabs/decals';
import type { SurfaceKit } from '../../prefabs/geom';
import { castsShadow, type PropMatId } from '../../prefabs/propMats';
import type { PropKit } from '../../prefabs/propKit';
import { PartBuilder, type V3 } from '../../prefabs/parts';
import type { Placement } from '../../prefabs/placement';
import { buildSign, type SignBuild } from '../../prefabs/sign';
import { HALF_PI, PARAPET, ROOF_C, ROOF_D, STREET_Y } from './layout';
import {
  BOARD,
  BOARD_POST_Z,
  BOARD_POSTS,
  C_AC,
  C_BLOCK,
  C_PIPE,
  C_PIPE_RISE,
  C_PIPES,
  CANYON,
  CANYON_DOORS,
  CATWALK,
  CROSS,
  CROSS_BREAK,
  CW_GAP,
  CW_LEG,
  CW_LEGS_X,
  D_PARAPET,
  E_SPIKES,
  EAST_BALANCE,
  FAR_BLOCK,
  FEED,
  HQ,
  MAZE_LINE_Y,
  MAZE_POSTS,
  MAZE_SHEETS,
  MAZE_TANK,
  MAZE_TANKS,
  MORI_BLD,
  MORI_DOOR,
  MORI_WIN,
  N_COPING,
  N_SPIKES,
  NEON,
  NEON_TOP,
  OUT_AC,
  OUT_AC_Z,
  PLANK,
  ROOM,
  SHEET_HEM,
  SILL_X0,
  SOFA,
  STAY,
  STAY_GNAW,
  TRAP_ZONE,
  WIN_AC,
} from './eastLayout';
import { NeonSignState, SIGN_FALL, signBox, signPoint, trappedUnder, type CatBox } from './neonSign';
import type { SheetSpec } from './sheets';
import type { FaceSpec, FacadeStyle } from './facades';

/** Everything the west block's build lends the east block (helpers and lists from `index.ts`). */
export interface EastEnv {
  root: THREE.Group;
  kit: SurfaceKit;
  propKit: PropKit;
  night: boolean;
  rainy: boolean;
  hasDom: boolean;
  shadowsOn: boolean;
  motion: LightMotionSet;
  /** `canyon`: the canyon's north front (the far blocks' concrete, but a bake target: the shop light's spill, P4-020). */
  mats: { parapet: THREE.Material; wall: THREE.Material; far: THREE.Material; canyon: THREE.Material; tank: THREE.Material };
  /** P4-020: the maze's sheet colours, and the region's laundry wind mesh (`sheets.ts`): every sheet is a piece of it. */
  sheetColors: readonly number[];
  sheet(spec: SheetSpec): V3;
  colliders: ColliderDesc[];
  practicals: Practical[];
  geosOwn: THREE.BufferGeometry[];
  disposers: Array<() => void>;
  /** A drawn (merged static unless `dynamic`) mesh. */
  mesh(geo: THREE.BufferGeometry, mat: THREE.Material, pos?: V3, o?: { cast?: boolean; dynamic?: boolean; rot?: V3 }): THREE.Mesh;
  tbox(min: V3, max: V3, mat: THREE.Material, tag: string, surface: Surface | null, cast?: boolean): void;
  col(min: V3, max: V3, tag: string, surface?: Surface): void;
  cylCol(a: V3, b: V3, r: number, tag: string, surface: Surface): void;
  /** Part boxes and cylinders in world coordinates on the roof level builder (`a`) or the street's (`s`). */
  pbox(lv: 'a' | 's', mat: PropMatId, color: number, min: V3, max: V3): void;
  pcyl(lv: 'a' | 's', mat: PropMatId, color: number, a: V3, c: V3, r: number, seg?: number): void;
  psph(lv: 'a' | 's', mat: PropMatId, color: number, at: V3, r: number, seg?: number): void;
  pb: PartBuilder;
  parapet(roofY: number, h: number, axis: 'x' | 'z', fixed: number, from: number, to: number, tag: string, inward: 1 | -1): void;
  spikes(x0: number, z0: number, x1: number, z1: number, y: number): void;
  point(pos: V3, l: { color: number; cd: number; dist: number }, name: string): THREE.PointLight;
  sconce(pos: V3, yaw: number, l: { color: number; cd: number; dist: number }, spot?: { target: V3; angle: number; penumbra: number }): void;
  /** P7-177: dresses a building face (`facades.ts`: windows in frames, units, pipes, stains; render only). */
  facade(f: FaceSpec, st: FacadeStyle): void;
}

/** P4-020: lit windows at dusk and night (glow colours): warm lamps, a paler tube, a cold TV room (both blocks use them). */
export const LIT_WINDOWS = [0x9a6a34, 0x8a7a5a, 0xa8824a, 0x3a4a68, 0x8a5a30] as const;

/** Night lights of the east block (cd, m). */
export const EAST_LIGHTS = {
  // P4-021 (set with the gem, M30 phase 3): the neon washes the catwalk by the sign over 0.35 at night (rooftops_look).
  neon: { color: 0xff5aa8, cd: 16, dist: 7 },
  flood: { color: 0xfff0d8, cd: 6, dist: 7.0 },
  // P4-020: the maze's lane under its bulb reads over 0.35 at dusk (scenario rooftops_look).
  maze: { color: 0xffd09a, cd: 9, dist: 6.5 },
  room: { color: 0xffc27a, cd: 6, dist: 4.2 },
  // P4-021: Mori's window lamp lights the end of route C (the coping's corner, the window unit, the sill) over 0.35 at night.
  window: { color: 0xffd8a0, cd: 24, dist: 6.0 },
  canyonHigh: { color: 0xd8e2ff, cd: 9, dist: 8 },
  canyonWest: { color: 0xffb468, cd: 9, dist: 9 },
  door: { color: 0xffd8a8, cd: 8, dist: 8 },
} as const;

/** P4-021: Mori's window lamp's cone (world target, half angle, penumbra): the sill, the slot, the window unit, the coping's corner. */
export const WINDOW_SPOT = { target: [37.2, 0.9, 13.3] as V3, angle: 0.75, penumbra: 0.45 } as const;

/** The neon sign's emissive strength at night (the face) and its tubes'. */
const NEON_GLOW = { face: 3.2, tube: 2.4, minOn: 0.03 } as const;

export interface EastBuilt {
  gnawables: Gnawable[];
  place: Placement[];
  smalls: Placement[];
  decals: DecalPlacement[];
  /** The canyon's human navmesh floor (hidden). */
  navFloor: THREE.Mesh;
  /** Per fixed step: the sign's fall. */
  step(dt: number): void;
  /** P4-034: per fixed step after the rat's: a rat standing on the sign's top rides it down as it tilts (`BuiltRegion.carryRat`). */
  carryRat(feet: Vec3Tuple): Vec3Tuple | null;
  onPhysics(api: RegionPhysicsApi): void;
  /** Per frame (render only): the neon's flicker scale. */
  update(practicalScale: number): void;
  /** Cutscene staging: the sign tilted at once (`{sign: 'tilted'}`) or upright (`{sign: 'upright'}`, or `null` after a staged tilt). */
  stage(args: Record<string, unknown> | null): void;
  debug(cmd: string, args: unknown): unknown;
  dispose(): void;
}

export async function buildEast(env: EastEnv): Promise<EastBuilt> {
  const { root, kit, mats, colliders, geosOwn, disposers, tbox, col, cylCol, pbox, pcyl, psph, pb } = env;
  const night = env.night;
  const t = PARAPET.t;

  // ---- Roof D's parapets: the west one broken for the crossing, the north (canyon) one, the east (slot) one, the south.
  env.parapet(0, D_PARAPET.west, 'z', ROOF_D.x0, ROOF_D.z0, CROSS_BREAK.z0, 'd_west_s', 1);
  env.parapet(0, D_PARAPET.west, 'z', ROOF_D.x0, CROSS_BREAK.z1, ROOF_D.z1, 'd_west_n', 1);
  env.parapet(0, D_PARAPET.north, 'x', ROOF_D.z1, ROOF_D.x0 + t, ROOF_D.x1, 'd_north', -1);
  env.parapet(0, D_PARAPET.east, 'z', ROOF_D.x1, ROOF_D.z0 + t, ROOF_D.z1 - t, 'd_east', -1);
  env.parapet(0, D_PARAPET.south, 'x', ROOF_D.z0, ROOF_D.x0 + t, ROOF_D.x1, 'd_south', 1);
  // The breaks' ragged ends (a chunk off each stump) and the board's bearers.
  for (const [x, dir] of [[ROOF_C.x1 - t, 1], [ROOF_D.x0, -1]] as const) {
    for (const z of [CROSS_BREAK.z0, CROSS_BREAK.z1]) {
      const zs = z === CROSS_BREAK.z0 ? 1 : -1;
      pb.box('oily', 0xd0cabe, [t - 0.02, 0.3, 0.07], { at: [x + t / 2, 0.15, z + zs * 0.035], rot: [0.12 * zs, 0, 0.05 * dir] });
    }
    pbox('a', 'clay', 0x8a5040, [x + 0.04, 0, CROSS_BREAK.z0 + 0.2], [x + t - 0.04, 0.025, CROSS_BREAK.z0 + 0.32]);
  }

  // ---- The crossing: a plywood board on two battens over the street gap, tied at both ends with rope.
  {
    const P = PLANK;
    const wood = kit.surface({ texture: 'tex_wood_old', tint: 0xc8b494, wet: env.rainy });
    tbox([P.x0, P.top - 0.018, P.z - P.half], [P.x1, P.top, P.z + P.half], wood, 'crossing_board', 'wood', true);
    for (const s of [-1, 1]) pbox('a', 'wood', 0x7a6248, [P.x0 + 0.3, P.top - 0.068, P.z + s * (P.half - 0.05) - 0.022], [P.x1 - 0.3, P.top - 0.018, P.z + s * (P.half - 0.05) + 0.022]);
    // Rope lashings round the board and a brick on each end (someone made this bridge on purpose).
    // A rope band round the board and its battens near each end (flat against them).
    for (const x of [P.x0 + 0.15, P.x1 - 0.15]) pbox('a', 'cloth', 0xb8a070, [x - 0.012, P.top - 0.072, P.z - P.half - 0.006], [x + 0.012, P.top + 0.003, P.z + P.half + 0.006]);
    pbox('a', 'clay', 0x9a5848, [P.x0 + 0.02, P.top, P.z + P.half - 0.09], [P.x0 + 0.23, P.top + 0.06, P.z + P.half - 0.0]);
    col([P.x0 + 0.02, P.top, P.z + P.half - 0.09], [P.x0 + 0.23, P.top + 0.06, P.z + P.half], 'board_brick', 'concrete');
  }

  // ---- Route C's step onto the north coping: a breeze block, an outdoor unit on rails.
  {
    const B = C_BLOCK;
    tbox([B.x0, 0, B.z0], [B.x1, B.top, B.z1], mats.wall, 'c_block', 'concrete');
    pbox('a', 'paint', 0x4a4844, [B.x0 + 0.05, B.top * 0.35, B.z0 - 0.003], [B.x1 - 0.05, B.top * 0.65, B.z0]);
    acOnRoof(C_AC.x0, C_AC.z0, C_AC.x1 - C_AC.x0, C_AC.z1 - C_AC.z0, C_AC.rails, C_AC.top, 'c_ac');
  }
  // Pigeon spikes on the north coping east of the first unit and down the east coping (the corner by the window unit clear).
  env.spikes(N_SPIKES.x0, ROOF_D.z1 - t / 2, N_SPIKES.x1, ROOF_D.z1 - t / 2, N_COPING.top);
  env.spikes(ROOF_D.x1 - t / 2, E_SPIKES.z0, ROOF_D.x1 - t / 2, E_SPIKES.z1, D_PARAPET.east);
  col([N_SPIKES.x0, N_COPING.top, N_COPING.z0], [N_SPIKES.x1, N_COPING.top + 0.09, N_COPING.z1], 'pigeon_spikes', 'metal');
  col([ROOF_D.x1 - t - PARAPET.lip, D_PARAPET.east, E_SPIKES.z0], [ROOF_D.x1 + PARAPET.lip, D_PARAPET.east + 0.09, E_SPIKES.z1], 'pigeon_spikes', 'metal');

  // ---- The outdoor units hung over the canyon and their lagged lines (route C).
  const sunBoard = kit.surface({ texture: 'tex_wood_old', tint: 0xa8907a, wet: env.rainy });
  for (const u of OUT_AC) {
    const Z = OUT_AC_Z;
    const y0 = Z.top - Z.h;
    // The unit (pale enamel), its fan grille facing out over the canyon, the wooden sun board on top (the rat's floor).
    pbox('a', 'enamel', 0xd8d2c4, [u.x0, y0, Z.z0], [u.x1, Z.top - 0.02, Z.z1]);
    col([u.x0, y0, Z.z0], [u.x1, Z.top - 0.02, Z.z1], u.id, 'metal');
    tbox([u.x0 - 0.03, Z.top - 0.02, Z.z0 - 0.01], [u.x1 + 0.03, Z.top, Z.z1 + 0.03], sunBoard, `${u.id}_board`, 'wood');
    pb.cyl('paint', 0x26292e, 0.17, 0.17, 0.004, { at: [u.x0 + 0.32, y0 + 0.27, Z.z1 + 0.002], rot: [HALF_PI, 0, 0] }, 24);
    pb.torus('metal', 0xc8c4b8, 0.17, 0.008, { at: [u.x0 + 0.32, y0 + 0.27, Z.z1 + 0.006] }, 6, 28);
    for (let k = -3; k <= 3; k++) pbox('a', 'metal', 0x4a4e54, [u.x0 + 0.15, y0 + 0.27 + k * 0.045 - 0.003, Z.z1 + 0.008], [u.x0 + 0.49, y0 + 0.27 + k * 0.045 + 0.003, Z.z1 + 0.012]);
    // The wall brackets: two steel angles from the parapet face under the unit, struts back to the wall.
    for (const x of [u.x0 + 0.1, u.x1 - 0.1]) {
      pbox('a', 'enamel', 0x5a5e62, [x - 0.02, y0 - 0.04, ROOF_D.z1], [x + 0.02, y0, Z.z1 + 0.02]);
      pcyl('a', 'enamel', 0x5a5e62, [x, y0 - 0.02, Z.z1 - 0.02], [x, y0 - 0.38, ROOF_D.z1 + 0.01], 0.012, 5);
      pbox('a', 'metal', 0x8a8e92, [x - 0.04, y0 - 0.42, ROOF_D.z1], [x + 0.04, y0 - 0.34, ROOF_D.z1 + 0.01]);
    }
    // A drain hose dripping down the facade.
    pcyl('a', 'rubber', 0x2a2c30, [u.x1 - 0.06, y0, Z.z0 + 0.06], [u.x1 - 0.05, y0 - 1.6, Z.z0 + 0.03], 0.008, 5);
  }
  {
    const cream = 0xe2d8c0;
    const y = C_PIPE.top - C_PIPE.r;
    for (const p of C_PIPES) {
      pcyl('a', 'paint', cream, [p.x0, y, C_PIPE.z], [p.x1, y, C_PIPE.z], C_PIPE.r, 12);
      cylCol([p.x0, y, C_PIPE.z], [p.x1, y, C_PIPE.z], C_PIPE.r, p.id, 'cloth');
      // Tape bands every 0.5 m, saddles to the parapet every 1.2 m.
      for (let x = p.x0 + 0.25; x < p.x1 - 0.1; x += 0.5) pcyl('a', 'paint', 0xb8ae98, [x - 0.012, y, C_PIPE.z], [x + 0.012, y, C_PIPE.z], C_PIPE.r + 0.002, 12);
      for (let x = p.x0 + 0.5; x < p.x1 - 0.2; x += 1.2) {
        pbox('a', 'metal', 0x8a8e92, [x - 0.012, y - C_PIPE.r - 0.012, ROOF_D.z1], [x + 0.012, y - C_PIPE.r, C_PIPE.z + 0.01]);
        pbox('a', 'metal', 0x8a8e92, [x - 0.012, y - C_PIPE.r - 0.25, ROOF_D.z1], [x + 0.012, y - C_PIPE.r, ROOF_D.z1 + 0.012]);
      }
    }
    // The second line's bend up over the corner of the coping (the rat's way onto it), then down the parapet's inside face
    // into the window unit's back (drawn only past the coping).
    const e0: V3 = [C_PIPES[1].x1, y, C_PIPE.z];
    const r1: V3 = [C_PIPE_RISE[0], C_PIPE_RISE[1] + 0.005 - C_PIPE.r, C_PIPE_RISE[2]];
    pcyl('a', 'paint', cream, e0, r1, C_PIPE.r, 12);
    cylCol(e0, r1, C_PIPE.r, 'canyon_pipe_2', 'cloth');
    psph('a', 'paint', cream, e0, C_PIPE.r, 12);
    pb.tube('paint', cream, [r1, [r1[0] + 0.03, r1[1] + 0.01, N_COPING.z0 - 0.02], [r1[0] + 0.04, r1[1] - 0.12, N_COPING.z0 - 0.06], [r1[0] + 0.04, WIN_AC.top - 0.3, WIN_AC.z1 + 0.02]], C_PIPE.r, undefined, 10, 20);
  }
  // The window unit on its stand against the east parapet (its sun board the jump off toward the window).
  {
    const W = WIN_AC;
    for (const [x, z] of [[W.x0 + 0.04, W.z0 + 0.04], [W.x1 - 0.04, W.z0 + 0.04], [W.x0 + 0.04, W.z1 - 0.04], [W.x1 - 0.04, W.z1 - 0.04]] as const) {
      pbox('a', 'enamel', 0x5a6266, [x - 0.02, 0, z - 0.02], [x + 0.02, W.stand, z + 0.02]);
      col([x - 0.02, 0, z - 0.02], [x + 0.02, W.stand, z + 0.02], 'win_ac_stand', 'metal');
    }
    pbox('a', 'enamel', 0x5a6266, [W.x0, W.stand - 0.03, W.z0], [W.x1, W.stand, W.z1]);
    pbox('a', 'enamel', 0xd8d2c4, [W.x0 + 0.02, W.stand, W.z0 + 0.04], [W.x1 - 0.02, W.top - 0.02, W.z1 - 0.04]);
    col([W.x0, W.stand - 0.03, W.z0], [W.x1, W.top - 0.02, W.z1], 'win_ac', 'metal');
    tbox([W.x0 - 0.02, W.top - 0.02, W.z0 - 0.02], [W.x1, W.top, W.z1 + 0.02], sunBoard, 'win_ac_board', 'wood');
    pb.cyl('paint', 0x26292e, 0.17, 0.17, 0.004, { at: [W.x0 + 0.018, (W.stand + W.top) / 2, (W.z0 + W.z1) / 2], rot: [0, 0, HALF_PI] }, 24);
    pb.torus('metal', 0xc8c4b8, 0.17, 0.008, { at: [W.x0 + 0.014, (W.stand + W.top) / 2, (W.z0 + W.z1) / 2], rot: [0, HALF_PI, 0] }, 6, 28);
  }

  await Promise.resolve();

  // ---- Mori's block: hollow round his room, the window in its west face, the door on the canyon.
  {
    const M = MORI_BLD;
    const R = ROOM;
    const W = MORI_WIN;
    const wx1 = M.x0 + 0.2;
    // The mass round the room (each piece a collider), the west wall pieces round the window.
    tbox([M.x0, STREET_Y, M.z0], [M.x1, R.floor, M.z1], mats.wall, 'mori_low', 'concrete');
    tbox([M.x0, R.ceil, M.z0], [M.x1, M.top - 0.06, M.z1], mats.wall, 'mori_high', 'concrete');
    tbox([M.x0 - 0.03, M.top - 0.06, M.z0 - 0.03], [M.x1, M.top, M.z1 + 0.03], mats.parapet, 'mori_roof', 'concrete');
    tbox([M.x0, R.floor, M.z0], [M.x1, R.ceil, R.z0], mats.wall, 'mori_south', 'concrete');
    tbox([M.x0, R.floor, R.z1], [M.x1, R.ceil, M.z1], mats.wall, 'mori_north', 'concrete');
    tbox([R.x1, R.floor, R.z0], [M.x1, R.ceil, R.z1], mats.wall, 'mori_east', 'concrete');
    tbox([M.x0, R.floor, R.z0], [wx1, W.sill - 0.06, R.z1], mats.wall, 'mori_west_low', 'concrete');
    tbox([M.x0, W.head, R.z0], [wx1, R.ceil, R.z1], mats.wall, 'mori_west_high', 'concrete');
    tbox([M.x0, W.sill - 0.06, R.z0], [wx1, W.head, W.z0], mats.wall, 'mori_west_s', 'concrete');
    tbox([M.x0, W.sill - 0.06, W.z1], [wx1, W.head, R.z1], mats.wall, 'mori_west_n', 'concrete');
    // The sill (concrete, out over the slot), the window's frame and track, the panes (the left glass shut, the right side
    // open behind a fly screen): one collider stands in the opening, so the rat sits on the sill and looks in.
    tbox([SILL_X0, W.sill - 0.06, W.z0 - 0.08], [wx1, W.sill, W.z1 + 0.08], mats.parapet, 'mori_sill', 'concrete');
    pbox('a', 'metal', 0xa8acae, [wx1 - 0.08, W.sill, W.z0], [wx1, W.sill + 0.015, W.z1]);
    for (const [a, b] of [
      [[M.x0 + 0.02, W.sill, W.z0 - 0.04], [wx1, W.head, W.z0]],
      [[M.x0 + 0.02, W.sill, W.z1], [wx1, W.head, W.z1 + 0.04]],
      [[M.x0 + 0.02, W.head - 0.04, W.z0], [wx1, W.head, W.z1]],
    ] as Array<[V3, V3]>)
      pbox('a', 'metal', 0x9a9ea2, a, b);
    col([W.paneX - 0.04, W.sill, W.z0], [W.paneX + 0.03, W.head, W.z1], 'mori_panes', 'concrete');
    const mid = (W.z0 + W.z1) / 2;
    // The shut pane's sash (north half) and the open one slid behind it; the glass, the fly screen in the open half.
    for (const [z0, z1, x] of [[mid - 0.02, W.z1, W.paneX - 0.02], [mid + 0.02, W.z1 - 0.02, W.paneX + 0.02]] as const) {
      pbox('a', 'metal', 0xb0b4b6, [x - 0.012, W.sill + 0.015, z0], [x + 0.012, W.sill + 0.045, z1]);
      pbox('a', 'metal', 0xb0b4b6, [x - 0.012, W.head - 0.07, z0], [x + 0.012, W.head - 0.04, z1]);
      pbox('a', 'metal', 0xb0b4b6, [x - 0.012, W.sill + 0.015, z0], [x + 0.012, W.head - 0.04, z0 + 0.03]);
      pbox('a', 'metal', 0xb0b4b6, [x - 0.012, W.sill + 0.015, z1 - 0.03], [x + 0.012, W.head - 0.04, z1]);
    }
    const glassMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xb8c8d0, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.16, depthWrite: false }));
    const glass = new THREE.PlaneGeometry(W.z1 - mid - 0.04, W.head - W.sill - 0.1);
    env.mesh(glass, glassMat, [W.paneX - 0.02, (W.sill + W.head) / 2 - 0.012, (mid + W.z1) / 2], { dynamic: true, rot: [0, -HALF_PI, 0] }).renderOrder = 2;
    const screenMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x2a2e32, roughness: 0.9, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide }));
    const screen = new THREE.PlaneGeometry(mid - W.z0 - 0.04, W.head - W.sill - 0.1);
    env.mesh(screen, screenMat, [W.paneX + 0.035, (W.sill + W.head) / 2 - 0.012, (W.z0 + mid) / 2], { dynamic: true, rot: [0, -HALF_PI, 0] }).renderOrder = 2;
    pbox('a', 'metal', 0x6a6e72, [W.paneX + 0.03, W.sill + 0.015, W.z0 + 0.01], [W.paneX + 0.045, W.head - 0.04, W.z0 + 0.025]);
    // The room: wood floor, plaster walls and ceiling (warm), a curtain half drawn on the south side of the window.
    // The floor boards lie on the block's mass (its top is the room's floor collider).
    pbox('a', 'wood', 0xb08a60, [wx1, R.floor, R.z0], [R.x1, R.floor + 0.004, R.z1]);
    const plaster = 0xe8dcc4;
    pbox('a', 'paint', plaster, [R.x1 - 0.012, R.floor, R.z0], [R.x1, R.ceil, R.z1]);
    pbox('a', 'paint', plaster, [wx1, R.floor, R.z0], [R.x1, R.ceil, R.z0 + 0.012]);
    pbox('a', 'paint', plaster, [wx1, R.floor, R.z1 - 0.012], [R.x1, R.ceil, R.z1]);
    pbox('a', 'paint', 0xf0e6d4, [wx1, R.ceil - 0.012, R.z0], [R.x1, R.ceil, R.z1]);
    pbox('a', 'paint', plaster, [wx1, R.floor, R.z0], [wx1 + 0.012, W.sill - 0.06, R.z1]);
    pbox('a', 'paint', plaster, [wx1, W.head, R.z0], [wx1 + 0.012, R.ceil, R.z1]);
    pbox('a', 'wood', 0x6a4a30, [wx1, R.floor, R.z0 + 0.012], [R.x1 - 0.012, R.floor + 0.06, R.z0 + 0.024]);
    pbox('a', 'cloth', 0x8a9a8a, [wx1 + 0.04, W.sill - 0.05, W.z0 - 0.18], [wx1 + 0.07, W.head + 0.05, W.z0 + 0.22]);
    // The sofa (a low two seater facing the window), a low table, a floor cushion, the cat's bowl and a folded blanket.
    const S = SOFA;
    pbox('a', 'cloth', 0x8a6a3a, [S.x0, R.floor, S.z0], [S.x1, S.seat, S.z1]);
    pbox('a', 'cloth', 0x7a5c30, [S.x1 - 0.18, S.seat, S.z0], [S.x1, S.seat + 0.42, S.z1]);
    for (const z of [S.z0, S.z1 - 0.14]) pbox('a', 'cloth', 0x7a5c30, [S.x0, S.seat, z], [S.x1, S.seat + 0.2, z + 0.14]);
    for (const z of [12.15, 12.8]) pbox('a', 'cloth', 0x9a7a48, [S.x0 + 0.04, S.seat, z], [S.x1 - 0.2, S.seat + 0.07, z + 0.6]);
    col([S.x0, R.floor, S.z0], [S.x1, S.seat, S.z1], 'mori_sofa', 'cloth');
    pbox('a', 'cloth', 0xd8d2c8, [S.x0 + 0.12, S.seat, 12.55], [S.x1 - 0.2, S.seat + 0.05, 13.0]);
    pbox('a', 'wood', 0x7a5638, [39.35, R.floor, 12.3], [40.05, R.floor + 0.32, 13.2]);
    pbox('a', 'wood', 0x6a4a30, [39.33, R.floor + 0.32, 12.28], [40.07, R.floor + 0.35, 13.22]);
    col([39.33, R.floor, 12.28], [40.07, R.floor + 0.35, 13.22], 'mori_table', 'wood');
    pb.cyl('paint', 0xe8e4dc, 0.06, 0.07, 0.07, { at: [39.6, R.floor + 0.385, 12.55] }, 14);
    pb.cyl('paint', 0x3a2a20, 0.05, 0.05, 0.005, { at: [39.6, R.floor + 0.42, 12.55] }, 14);
    pbox('a', 'paper', 0xe8e0cc, [39.75, R.floor + 0.35, 12.75], [39.98, R.floor + 0.36, 13.05]);
    pb.cyl('plastic', 0x6a9ac8, 0.07, 0.06, 0.05, { at: [38.95, R.floor + 0.037, 11.9] }, 16);
    pb.cyl('paint', 0xc89a6a, 0.05, 0.05, 0.004, { at: [38.95, R.floor + 0.064, 11.9] }, 14);
    pbox('a', 'cloth', 0xb06a4a, [38.6, R.floor + 0.012, 13.25], [39.05, R.floor + 0.09, 13.7]);
    // A standing lamp in the north east corner (its shade glows), a framed photo, his coat on a hook by the door.
    pcyl('a', 'metal', 0x3a3a3a, [40.8, R.floor, 13.65], [40.8, R.floor + 1.45, 13.65], 0.012, 6);
    pb.cyl('glow', 0xe8b070, 0.14, 0.2, 0.26, { at: [40.8, R.floor + 1.55, 13.65] }, 16, true);
    pbox('a', 'wood', 0x3a2a20, [R.x1 - 0.03, 1.55, 12.2], [R.x1 - 0.012, 1.85, 12.6]);
    pbox('a', 'paint', 0xc8c0b0, [R.x1 - 0.035, 1.58, 12.23], [R.x1 - 0.03, 1.82, 12.57]);
    pbox('a', 'cloth', 0x6a6050, [39.9, R.floor + 0.6, R.z0 + 0.03], [40.4, R.floor + 1.75, R.z0 + 0.12]);
    // The room light (warm), and a lamp on the wall over the window lighting the sill, the slot and the window unit.
    // P4-021: left out of the bake (`bakeSkip`): its bounce in this small closed room, on top of its live light, burned the
    // plaster white behind the window.
    env.point([40.0, R.floor + 1.9, 12.9], EAST_LIGHTS.room, 'rt_mori_room').userData['bakeSkip'] = true;
    // P4-021: a spot aimed down at the slot, the sill and the window unit (a point light this strong lit the room behind the
    // glass white).
    env.sconce([M.x0 - 0.01, W.head + 0.32, W.z1 + 0.18], -HALF_PI, EAST_LIGHTS.window, WINDOW_SPOT);
    // The door on the canyon (glass in a steel frame, a lit hood over it, the house number plate).
    const D = MORI_DOOR;
    pbox('s', 'metal', 0x6a7074, [D.x0 - 0.05, STREET_Y, M.z1], [D.x1 + 0.05, STREET_Y + D.h + 0.05, M.z1 + 0.04]);
    pbox('s', 'glass', 0x1c2228, [D.x0, STREET_Y + 0.05, M.z1 + 0.04], [D.x1, STREET_Y + D.h, M.z1 + 0.05]);
    pbox('s', 'enamel', 0x4a5054, [D.x0 - 0.3, STREET_Y + D.h + 0.15, M.z1], [D.x1 + 0.3, STREET_Y + D.h + 0.2, M.z1 + 0.55]);
    env.sconce([D.x1 + 0.35, STREET_Y + D.h + 0.3, M.z1 + 0.01], 0, EAST_LIGHTS.door);
    pbox('s', 'paint', 0xd8d0c0, [D.x0 - 0.35, STREET_Y + 1.4, M.z1 + 0.04], [D.x0 - 0.12, STREET_Y + 1.55, M.z1 + 0.05]);
    // Windows of the other flats on the west and north faces (dark by day, some lit at night): an aluminium frame, the pane
    // (a warm lit one has a drawn curtain over its lower part), a sill.
    const win = (face: 'w' | 'n', u: number, y: number, lit: boolean, seed: number): void => {
      const w = 1.1;
      const h = 1.2;
      const at = (du0: number, dy0: number, du1: number, dy1: number, d0: number, d1: number): [V3, V3] =>
        face === 'w' ? [[M.x0 - d1, y + dy0, u + du0], [M.x0 - d0, y + dy1, u + du1]] : [[u + du0, y + dy0, M.z1 + d0], [u + du1, y + dy1, M.z1 + d1]];
      const [f0, f1] = at(-0.05, -0.05, w + 0.05, h + 0.05, 0, 0.012);
      // P7-177: by day the panes hold the overcast sky (the dark glass read as flat navy squares) in pale aluminium frames.
      pbox('a', night ? 'metal' : 'paint', night ? 0x6a6e72 : 0xaeb2b2, f0, f1);
      const [g0, g1] = at(0, 0, w, h, 0.012, 0.016);
      pbox('a', lit ? 'glow' : 'glass', lit ? (seed % 2 ? 0x7a5a38 : 0x6a5a48) : night ? 0x262c34 : (([0x8c9aa6, 0x7a8894, 0xa6b0b4] as const)[seed % 3] ?? 0x8c9aa6), g0, g1);
      if (lit) {
        const cut = 0.35 + (seed % 3) * 0.12;
        const [c0, c1] = at(0, 0, w, h * cut, 0.016, 0.019);
        pbox('a', 'cloth', seed % 2 ? 0x5a3a2a : 0x3a4a5a, c0, c1);
      }
      const [m0, m1] = at(w / 2 - 0.012, 0, w / 2 + 0.012, h, 0.016, 0.02);
      pbox('a', night ? 'metal' : 'paint', night ? 0x6a6e72 : 0xaeb2b2, m0, m1);
      const [s0, s1] = at(-0.06, -0.08, w + 0.06, -0.04, 0, 0.08);
      pbox('a', 'paint', 0x9a948a, s0, s1);
    };
    let k = 0;
    for (let y = -5.4; y < 4.2; y += 2.8) {
      for (const z of [2.2, 5.6, 9.0]) {
        k++;
        win('w', z, y, night && k % 3 === 1, k);
      }
      for (const x of [39.0, 42.4]) {
        k++;
        if (y < -4) continue;
        win('n', x, y, night && k % 2 === 0, k);
      }
    }
    // A parapet lip and a water tank on legs on its roof (silhouettes over the slot).
    pbox('a', 'paint', 0x8a847a, [M.x0, M.top, M.z0], [M.x0 + 0.2, M.top + 0.8, M.z1]);
    pbox('a', 'paint', 0x8a847a, [M.x0, M.top, M.z1 - 0.2], [M.x1, M.top + 0.8, M.z1]);
    for (const [dx, dz] of [[-0.6, -0.5], [0.6, -0.5], [-0.6, 0.5], [0.6, 0.5]] as const) pbox('a', 'enamel', 0x3a4248, [41.5 + dx - 0.05, M.top, 7.0 + dz - 0.05], [41.5 + dx + 0.05, M.top + 1.0, 7.0 + dz + 0.05]);
    pbox('a', 'paint', 0x5a6870, [40.7, M.top + 1.0, 6.2], [42.3, M.top + 2.2, 7.8]);
  }

  // ---- The canyon: the north block's face (lamp, doorways, windows), the floor's gutter and manholes, the cross street and
  // the lit shop fronts across it.
  {
    const C = CANYON;
    const sy = STREET_Y;
    // The north block's front: a slab 1 m deep along z 17 with its two doorways cut out (dark recesses behind).
    const front = { z0: C.z1, z1: C.z1 + 1.0 };
    const doors = [...CANYON_DOORS].sort((a, b) => a.x - b.x);
    let x = 19.5;
    for (const d of doors) {
      tbox([x, sy, front.z0], [d.x - d.half, -5.3, front.z1], mats.canyon, 'north_front', 'concrete');
      x = d.x + d.half;
    }
    tbox([x, sy, front.z0], [C.x1, -5.3, front.z1], mats.canyon, 'north_front', 'concrete');
    tbox([19.5, -5.3, front.z0], [C.x1, 7.2, front.z1], mats.canyon, 'north_front_high', 'concrete');
    for (const d of doors) {
      tbox([d.x - d.half, -5.3, front.z0], [d.x + d.half, -5.3 + 0.01, front.z1], mats.canyon, 'north_lintel', null);
      // The dark inside of the doorway (its back wall and sides), a step, a faded curtain.
      pbox('s', 'paint', 0x0c0c0e, [d.x - d.half, sy, front.z1 - 0.02], [d.x + d.half, -5.3, front.z1]);
      pbox('s', 'paint', 0x141416, [d.x - d.half, sy, front.z0], [d.x - d.half + 0.02, -5.3, front.z1]);
      pbox('s', 'paint', 0x141416, [d.x + d.half - 0.02, sy, front.z0], [d.x + d.half, -5.3, front.z1]);
      pbox('s', 'paint', 0x161618, [d.x - d.half, -5.32, front.z0], [d.x + d.half, -5.3, front.z1]);
      pbox('s', 'cloth', 0x3a3438, [d.x - d.half + 0.04, -6.2, front.z0 + 0.5], [d.x + d.half - 0.04, -5.35, front.z0 + 0.52]);
    }
    // Window rows on the north block's face (lit ones at night), a shop shutter, cable runs and a lamp high up (route C's).
    // P7-177: the storeys over the shops are flats' backs (`facades.ts`): windows in frames, units on brackets, downpipes,
    // stains; nothing stands out over 0.35 m (route C's units and lines hang on roof D's side of the canyon).
    env.facade({ axis: 'z', at: C.z1, out: -1, from: 19.5, to: C.x1, y0: -5.3, y1: 7.2 }, { kind: 'backs', seed: 31, levels: [-5.4, -2.6, 0.2, 3.0], maxOut: 0.35, units: 0.5, unitFloor: -5.0, bay: 2.1, frame: 0xd8d8d2 });
    pbox('s', 'metal', 0x6a6a64, [27.6, sy, C.z1 - 0.04], [30.6, sy + 2.3, C.z1]);
    pbox('s', 'enamel', 0x4a4e52, [27.5, sy + 2.3, C.z1 - 0.3], [30.7, sy + 2.6, C.z1]);
    for (const y of [-2.0, -1.85]) pcyl('a', 'rubber', 0x1e2024, [19.5, y, C.z1 - 0.05], [C.x1, y + 0.05, C.z1 - 0.05], 0.012, 5);
    env.sconce([31.6, 2.1, C.z1 - 0.01], Math.PI, EAST_LIGHTS.canyonHigh);
    env.sconce([27.0, sy + 2.6, C.z1 - 0.01], Math.PI, EAST_LIGHTS.canyonWest);
    // The floor: a covered gutter along the south side, manholes, a white edge line.
    pbox('s', 'oily', 0x6a6660, [C.x0, sy, C.z0 + 0.05], [C.x1, sy + 0.012, C.z0 + 0.35]);
    for (let gx = C.x0 + 0.5; gx < C.x1; gx += 0.9) pbox('s', 'metal', 0x2a2c30, [gx, sy + 0.012, C.z0 + 0.08], [gx + 0.6, sy + 0.014, C.z0 + 0.32]);
    for (const mx of [29.2, 38.4]) pb.cyl('metal', 0x3a3c40, 0.32, 0.32, 0.01, { at: [mx, sy + 0.005 - STREET_Y + STREET_Y, 15.6] }, 20);
    pbox('s', 'paint', 0xd8d4c8, [C.x0, sy, C.z1 - 0.32], [C.x1, sy + 0.004, C.z1 - 0.26]);
    // The cross street past Mori's block and the far block across it: lit shop fronts at street level, windows above.
    const F = FAR_BLOCK;
    tbox([F.x0, sy, F.z0], [F.x1, F.top, F.z1], mats.far, 'far_block', 'concrete');
    // P7-177: offices over the shops (windows in frames, a spandrel band, a stacked sign by the corner).
    env.facade({ axis: 'x', at: F.x0, out: -1, from: F.z0, to: F.z1, y0: sy, y1: F.top }, { kind: 'office', seed: 32, levels: [-5.0, -2.2], maxOut: 0.9, sign: true, units: 0.25, bay: 1.9 });
    // Two shop fronts lit from inside (a glowing window band each), a vending machine pair between them, awnings.
    for (const [z0, z1, c] of [[8.6, 12.6, 0xd8e8f0], [15.4, 19.4, 0xf0d0a0]] as const) {
      pbox('s', 'glow', night ? c : 0x50565c, [F.x0 - 0.02, sy + 0.4, z0], [F.x0 - 0.01, sy + 2.2, z1]);
      pbox('s', 'enamel', 0x7a3a30, [F.x0 - 0.9, sy + 2.5, z0 - 0.2], [F.x0, sy + 2.56, z1 + 0.2]);
    }
    for (const z of [13.4, 14.2]) {
      pbox('s', 'enamel', 0xe8e8e4, [F.x0 - 0.75, sy, z], [F.x0, sy + 1.85, z + 0.75]);
      pbox('s', 'glow', night ? 0xd0e4ff : 0x90a0b0, [F.x0 - 0.76, sy + 0.9, z + 0.08], [F.x0 - 0.75, sy + 1.7, z + 0.67]);
    }
    col([F.x0 - 0.75, sy, 13.4], [F.x0, sy + 1.85, 14.95], 'vending', 'metal');
    // A utility pole at the corner (a dark silhouette against the shop light), its wires to the blocks.
    pcyl('s', 'paint', 0x6a6460, [CROSS.x0 + 0.4, sy, 17.6], [CROSS.x0 + 0.4, 3.4, 17.6], 0.14, 10);
    for (const dz of [-6, 3]) pcyl('a', 'rubber', 0x1a1a1c, [CROSS.x0 + 0.4, 3.1, 17.6], [F.x0, 1.6, 17.6 + dz], 0.008, 4);
  }

  // ---- The laundry maze: four panel tanks on low stands, lines, posts, sheets to 14 cm over the roof.
  {
    for (const tk of MAZE_TANKS) {
      const h = MAZE_TANK.half;
      const x0 = tk.x - h;
      const x1 = tk.x + h;
      const z0 = tk.z - h;
      const z1 = tk.z + h;
      for (const [x, z] of [[x0 + 0.06, z0 + 0.06], [x1 - 0.06, z0 + 0.06], [x0 + 0.06, z1 - 0.06], [x1 - 0.06, z1 - 0.06]] as const) {
        pbox('a', 'enamel', 0x4a5a6a, [x - 0.04, 0, z - 0.04], [x + 0.04, MAZE_TANK.stand, z + 0.04]);
        col([x - 0.04, 0, z - 0.04], [x + 0.04, MAZE_TANK.stand, z + 0.04], 'maze_tank_leg', 'metal');
      }
      pbox('a', 'enamel', 0x3e4c5a, [x0, MAZE_TANK.stand - 0.04, z0], [x1, MAZE_TANK.stand, z1]);
      tbox([x0 + 0.03, MAZE_TANK.stand, z0 + 0.03], [x1 - 0.03, MAZE_TANK.top, z1 - 0.03], mats.tank, tk.id, 'metal', true);
      col([x0, MAZE_TANK.stand - 0.04, z0], [x1, MAZE_TANK.stand, z1], `${tk.id}_deck`, 'metal');
      for (let y = MAZE_TANK.stand + 0.47; y < MAZE_TANK.top - 0.1; y += 0.47) {
        pbox('a', 'paint', 0xa4b2b6, [x0 + 0.022, y - 0.008, z0 + 0.022], [x1 - 0.022, y + 0.008, z0 + 0.03]);
        pbox('a', 'paint', 0xa4b2b6, [x0 + 0.022, y - 0.008, z1 - 0.03], [x1 - 0.022, y + 0.008, z1 - 0.022]);
      }
      pb.cyl('paint', 0xd0cec2, 0.18, 0.18, 0.012, { at: [tk.x, MAZE_TANK.top + 0.006, tk.z] }, 18);
    }
    // Posts for the cross lines (steel tubes on cross feet).
    for (const [x, z] of MAZE_POSTS) {
      pcyl('a', 'metal', 0x9aa0a6, [x, 0, z], [x, MAZE_LINE_Y + 0.05, z], 0.022, 8);
      cylCol([x, 0, z], [x, MAZE_LINE_Y + 0.05, z], 0.022, 'maze_post', 'metal');
      pbox('a', 'enamel', 0x5a6266, [x - 0.18, 0, z - 0.02], [x + 0.18, 0.04, z + 0.02]);
      pbox('a', 'enamel', 0x5a6266, [x - 0.02, 0, z - 0.18], [x + 0.02, 0.04, z + 0.18]);
    }
    // The lines (plastic coated wire): the square between the tanks and the two cross lines.
    const ly = MAZE_LINE_Y;
    const [sw, se, nw, ne] = MAZE_TANKS as unknown as [{ x: number; z: number }, { x: number; z: number }, { x: number; z: number }, { x: number; z: number }];
    const h = MAZE_TANK.half;
    for (const [a, b] of [
      [[sw.x + h, ly, sw.z], [se.x - h, ly, se.z]],
      [[nw.x + h, ly, nw.z], [ne.x - h, ly, ne.z]],
      [[sw.x, ly, sw.z + h], [nw.x, ly, nw.z - h]],
      [[se.x, ly, se.z + h], [ne.x, ly, ne.z - h]],
      [[sw.x, ly, 8.2], [se.x, ly, 8.2]],
      [[31.4, ly, sw.z], [31.4, ly, nw.z]],
    ] as Array<[V3, V3]>)
      pcyl('a', 'plastic', 0xd8d4c8, a, b, 0.004, 5);
    // The sheets: a cloth panel each (folds deepen to the hem), its collider a thin slab from the hem to the line. P4-020:
    // each is a piece of the region's laundry wind mesh (it sways; the collider stays put, a few cm off at most).
    for (const [i, s] of MAZE_SHEETS.entries()) {
      const w = s.to - s.from;
      const hgt = ly - 0.02 - SHEET_HEM;
      const mid = (s.from + s.to) / 2;
      const color = env.sheetColors[i % env.sheetColors.length] as number;
      if (s.axis === 'x') {
        env.sheet({ id: `rt_maze_sheet_${i}`, w, h: hgt, top: [mid, ly - 0.02, s.at], along: 'x', color, seed: 11 + i * 1.7, fold: [0.01, 0.025], stiffness: 0.8 });
        col([s.from, SHEET_HEM, s.at - 0.012], [s.to, ly, s.at + 0.012], 'maze_sheet', 'cloth');
      } else {
        env.sheet({ id: `rt_maze_sheet_${i}`, w, h: hgt, top: [s.at, ly - 0.02, mid], along: 'z', color, seed: 11 + i * 1.7, fold: [0.01, 0.025], stiffness: 0.8 });
        col([s.at - 0.012, SHEET_HEM, s.from], [s.at + 0.012, ly, s.to], 'maze_sheet', 'cloth');
      }
      // Pegs along the top.
      for (const f of [0.08, 0.5, 0.92]) {
        const q = s.from + w * f;
        const at: V3 = s.axis === 'x' ? [q, ly - 0.01, s.at] : [s.at, ly - 0.01, q];
        pbox('a', 'plastic', i % 2 ? 0x5ab0d8 : 0xe8a040, [at[0] - 0.006, at[1] - 0.025, at[2] - 0.006], [at[0] + 0.006, at[1] + 0.02, at[2] + 0.006]);
      }
    }
    // A bulb on the middle post (the maze's only light at night) and a peg bag.
    psph('a', 'glow', 0xc8a070, [31.4, ly + 0.2, 8.2], 0.03, 10);
    pcyl('a', 'rubber', 0x1a1a1a, [31.4, ly + 0.05, 8.2], [31.4, ly + 0.17, 8.2], 0.003, 4);
    env.point([31.4, ly + 0.18, 8.2], EAST_LIGHTS.maze, 'rt_maze_bulb');
    pbox('a', 'cloth', 0x6a8ab0, [31.43, 1.1, 8.15], [31.55, 1.3, 8.25]);
  }

  await Promise.resolve();

  // ---- The billboard: the board on its frame, the floodlights, the catwalk and its legs.
  let adSign: SignBuild | null = null;
  {
    const B = BOARD;
    // The board (printed vinyl on a steel backing): a signage poster when the DOM is there, a plain panel in Node.
    // The backing: the rain streaked panel art (P7-213) decoded at 512 px with no normal map, about 1.4 MB (the full texture's
    // 11 MB put the rooftops over the 256 MB Medium budget).
    const backing = kit.surface({ texture: 'tex_billboard_panel', width: 512, tint: 0xf0f4f8, roughness: 0.55, metalness: 0.4, wet: false });
    tbox([B.x0, B.y0, B.z], [B.x1, B.y1, B.z + B.t], backing, 'billboard_board', 'metal', true);
    if (env.hasDom) {
      adSign = buildSign({ style: 'poster', lines: ['ビール', '冷たい'], orientation: 'h', width: B.x1 - B.x0 - 0.16, height: B.y1 - B.y0 - 0.16, color: '#b81c1c', ground: '#e2c890', ink: '#a81818', seed: 4191, ppm: 180 }, kit);
      adSign.group.position.set((B.x0 + B.x1) / 2, (B.y0 + B.y1) / 2, B.z - 0.004);
      adSign.group.rotation.y = Math.PI;
      // Lit by the floods at night (render only).
      adSign.face.emissive.setHex(0xffffff);
      adSign.face.emissiveIntensity = night ? 0.05 : 0;
      root.add(adSign.group);
      disposers.push(() => adSign?.dispose());
    } else {
      // On the street's builder (never a bake target), so the roofs' parts hash the same in Node and the browser (P4-020).
      pbox('s', 'paint', 0xe8d8b8, [B.x0 + 0.08, B.y0 + 0.08, B.z - 0.004], [B.x1 - 0.08, B.y1 - 0.08, B.z]);
    }
    // The frame behind: three posts (I sections), girts, rear braces to the roof, a ladder up its back.
    for (const x of BOARD_POSTS) {
      pbox('a', 'enamel', 0x4e5458, [x - 0.06, 0, BOARD_POST_Z - 0.06], [x + 0.06, B.y1 + 0.15, BOARD_POST_Z + 0.06]);
      col([x - 0.06, 0, BOARD_POST_Z - 0.06], [x + 0.06, B.y1 + 0.15, BOARD_POST_Z + 0.06], 'board_post', 'metal');
      pcyl('a', 'enamel', 0x4e5458, [x, 4.6, BOARD_POST_Z + 0.05], [x, 0.05, 4.4], 0.035, 8);
      pbox('a', 'paint', 0xb8b2a8, [x - 0.16, 0, 4.25], [x + 0.16, 0.1, 4.6]);
      pbox('a', 'paint', 0xb8b2a8, [x - 0.18, 0, BOARD_POST_Z - 0.18], [x + 0.18, 0.12, BOARD_POST_Z + 0.18]);
    }
    for (const y of [1.4, 4.2]) pbox('a', 'enamel', 0x4e5458, [BOARD_POSTS[0], y - 0.05, BOARD_POST_Z - 0.04], [BOARD_POSTS[2], y + 0.05, BOARD_POST_Z + 0.04]);
    for (const y of [3.0, 5.4]) pbox('a', 'enamel', 0x5a6064, [B.x0, y - 0.03, B.z + B.t], [B.x1, y + 0.03, BOARD_POST_Z - 0.06]);
    // Floodlights on arms over the board (lamps glow at night), and their one light.
    for (const x of [28.6, 30.3, 32.0]) {
      pcyl('a', 'enamel', 0x3a3e44, [x, B.y1 + 0.05, B.z + 0.05], [x, B.y1 + 0.35, B.z - 0.75], 0.014, 6);
      pbox('a', 'enamel', 0x2a2e34, [x - 0.12, B.y1 + 0.28, B.z - 0.9], [x + 0.12, B.y1 + 0.4, B.z - 0.7]);
      pbox('a', night ? 'glow' : 'glass', night ? 0xfff0d0 : 0x8a9096, [x - 0.1, B.y1 + 0.275, B.z - 0.88], [x + 0.1, B.y1 + 0.28, B.z - 0.72]);
    }
    env.point([30.3, B.y1 + 0.2, B.z - 1.1], EAST_LIGHTS.flood, 'rt_board_flood');
    // The catwalk: brackets off the posts under the board's foot, the grating deck (one collider), the outer rail with its
    // access gap at the west end, the legs to the roof (the west one is route D's climb).
    const C = CATWALK;
    const grating = kit.surface({ texture: 'tex_catwalk_grating_billboard', tint: 0x9aa0a6, wet: env.rainy, metalness: 0.6, roughness: 0.5 });
    tbox([C.x0, C.top - C.t, C.z0], [C.x1, C.top, C.z1], grating, 'catwalk', 'metal', true);
    for (const z of [C.z0, C.z1 - 0.04]) pbox('a', 'enamel', 0x3e464e, [C.x0, C.top - 0.12, z], [C.x1, C.top - C.t, z + 0.04]);
    for (let x = C.x0 + 0.2; x < C.x1; x += 1.25) pbox('a', 'enamel', 0x3e464e, [x - 0.03, C.top - 0.14, C.z0], [x + 0.03, C.top - C.t, x < BOARD.x1 ? BOARD_POST_Z : C.z1 + 0.1]);
    // The toe board along the outer edge (a rat sized lip) and the end plates.
    pbox('a', 'enamel', 0x4a5258, [C.x0, C.top, C.z0], [C.x1, C.top + 0.08, C.z0 + 0.01]);
    col([C.x0, C.top, C.z0], [C.x1, C.top + 0.08, C.z0 + 0.01], 'catwalk_toe', 'metal');
    pbox('a', 'enamel', 0x4a5258, [C.x1 - 0.01, C.top, C.z0], [C.x1, C.top + 0.08, C.z1]);
    col([C.x1 - 0.01, C.top, C.z0], [C.x1, C.top + C.rail, C.z1], 'catwalk_end', 'metal');
    const railY = [C.top + 0.5, C.top + C.rail];
    const railRuns: Array<[number, number]> = [[CW_GAP.x1, C.x1]];
    for (const [ra, rb] of railRuns) {
      for (const y of railY) pcyl('a', 'metal', 0xa8aeb4, [ra, y, C.z0 + 0.02], [rb, y, C.z0 + 0.02], 0.018, 8);
      for (let x = ra; x <= rb + 0.01; x += 1.2) pcyl('a', 'metal', 0xa8aeb4, [Math.min(x, rb), C.top, C.z0 + 0.02], [Math.min(x, rb), C.top + C.rail, C.z0 + 0.02], 0.016, 6);
      col([ra, C.top, C.z0], [rb, C.top + C.rail, C.z0 + 0.04], 'catwalk_rail', 'metal');
    }
    // The end rail across the east end, the safety chain hooked across the access gap (slack, drawn only).
    pcyl('a', 'metal', 0xa8aeb4, [C.x1 - 0.02, C.top + C.rail, C.z0], [C.x1 - 0.02, C.top + C.rail, C.z1], 0.018, 8);
    pcyl('a', 'metal', 0xa8aeb4, [C.x1 - 0.02, C.top, C.z1], [C.x1 - 0.02, C.top + C.rail, C.z1], 0.016, 6);
    pb.tube('metal', 0x8a7a50, [[C.x0 + 0.02, C.top + C.rail - 0.05, C.z0 + 0.02], [CW_GAP.x0 + 0.3, C.top + C.rail - 0.22, C.z0 + 0.01], [CW_GAP.x1, C.top + C.rail - 0.06, C.z0 + 0.02]], 0.006, undefined, 5, 10);
    pcyl('a', 'metal', 0xa8aeb4, [C.x0 + 0.02, C.top, C.z0 + 0.02], [C.x0 + 0.02, C.top + C.rail, C.z0 + 0.02], 0.016, 6);
    // Legs: the west one (route D's pole, its top flush with the deck), the others at the outer edge, inner legs at the bay.
    pcyl('a', 'metal', 0x7a8086, [CW_LEG.x, 0, CW_LEG.z], [CW_LEG.x, C.top - 0.005, CW_LEG.z], CW_LEG.r, 12);
    cylCol([CW_LEG.x, 0, CW_LEG.z], [CW_LEG.x, C.top - 0.01, CW_LEG.z], CW_LEG.r, 'catwalk_leg', 'metal');
    pbox('a', 'metal', 0x6a7076, [CW_LEG.x - 0.03, C.top - 0.08, CW_LEG.z - 0.02], [C.x0 + 0.02, C.top - 0.04, CW_LEG.z + 0.02]);
    pbox('a', 'paint', 0xb8b2a8, [CW_LEG.x - 0.1, 0, CW_LEG.z - 0.1], [CW_LEG.x + 0.1, 0.06, CW_LEG.z + 0.1]);
    for (const x of CW_LEGS_X) {
      pcyl('a', 'metal', 0x7a8086, [x, 0, C.z0 + 0.06], [x, C.top - C.t, C.z0 + 0.06], 0.04, 10);
      cylCol([x, 0, C.z0 + 0.06], [x, C.top - C.t, C.z0 + 0.06], 0.04, 'catwalk_leg_b', 'metal');
    }
    // The feed cable: out of a gland on the deck, along it, then up to the sign's top (its collider follows the line).
    const line = EAST_BALANCE.find((b) => b.id === 'sign_cable');
    const pts = (line?.points ?? []) as Vec3Tuple[];
    pb.tube('rubber', 0x1e2024, pts.map((p) => [p[0], p[1], p[2]] as V3), FEED.r, undefined, 8, 24);
    for (let i = 0; i + 1 < pts.length; i++) cylCol(pts[i] as V3, pts[i + 1] as V3, FEED.r, 'sign_cable', 'metal');
    pbox('a', 'metal', 0x5a6066, [FEED.from[0] - 0.05, C.top, FEED.from[2] - 0.035], [FEED.from[0] + 0.02, C.top + 0.02, FEED.from[2] + 0.035]);
    for (let u = 0.2; u < 0.95; u += 0.25) {
      const a = pts[1] as Vec3Tuple;
      const b = pts[2] as Vec3Tuple;
      const q: V3 = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u - 0.004, a[2] + (b[2] - a[2]) * u];
      pb.torus('plastic', 0x101012, 0.016, 0.003, { at: q, rot: [0, HALF_PI, 0] }, 4, 10);
    }
    // The cat's way up (M30): the light controller cabinet and an old drum on a crate by the catwalk's west end.
    tbox([26.75, 0, 0.45], [27.3, 0.95, 1.0], kit.surface({ color: 0x8a948e, roughness: 0.55, metalness: 0.25 }), 'board_cabinet', 'metal', true);
    pbox('a', 'paint', 0xd8c860, [27.0, 0.6, 0.995], [27.12, 0.7, 1.0]);
    tbox([26.73, 0, 1.45], [27.23, 0.36, 1.97], kit.surface({ texture: 'tex_wood_old', tint: 0xa08a6a, wet: false }), 'board_crate', 'wood');
    pb.cyl('metal', 0x5a6a7a, 0.24, 0.24, 1.42, { at: [26.98, 0.36 + 0.71, 1.71] }, 18);
    pb.torus('metal', 0x4a5868, 0.24, 0.012, { at: [26.98, 0.75, 1.71], rot: [HALF_PI, 0, 0] }, 5, 20);
    pb.torus('metal', 0x4a5868, 0.24, 0.012, { at: [26.98, 1.45, 1.71], rot: [HALF_PI, 0, 0] }, 5, 20);
    col([26.74, 0.36, 1.47], [27.22, 1.78, 1.95], 'board_drum', 'metal');
  }

  // ---- The neon sign: its stand, the hinged box (frame, neon face, tubes), the back stay, the safety chain.
  const signState = new NeonSignState();
  const pivot = new THREE.Group();
  pivot.name = 'rt_neon_sign';
  pivot.position.set(0, NEON.hingeY, NEON.hingeZ);
  root.add(pivot);
  const signPb = new PartBuilder();
  // The sign's own builder works 3 m under the hinge (its floor shade never touches the sign).
  const SB = 3;
  const sbox = (mat: PropMatId, color: number, x0: number, x1: number, dz0: number, dz1: number, dy0: number, dy1: number): void => {
    signPb.box(mat, color, [x1 - x0, dy1 - dy0, dz1 - dz0], { at: [(x0 + x1) / 2, SB + (dy0 + dy1) / 2, (dz0 + dz1) / 2] });
  };
  const hd = NEON.depth / 2;
  {
    // The box: a steel case, its back lattice, the face's frame; the top is the rat's floor (neon_sign). P4-098: no two
    // faces share a plane (the case and the frame stop 2 cm under the cap's top, the cross bars stand 6 mm prouder than
    // the uprights): coplanar faces z-fought into dark 32 px checker blocks on Apple's tiled GPUs as the sign tilted.
    sbox('enamel', 0x2a2c32, NEON.x0, NEON.x1, -hd + 0.03, hd, 0, NEON.h - 0.02);
    sbox('enamel', 0x3a3e44, NEON.x0 - 0.02, NEON.x1 + 0.02, -hd, hd + 0.01, NEON.h - 0.04, NEON.h);
    for (let x = NEON.x0 + 0.2; x < NEON.x1 - 0.1; x += 0.45) sbox('metal', 0x5a6066, x - 0.015, x + 0.015, hd, hd + 0.03, 0.05, NEON.h - 0.05);
    for (const y of [0.4, 1.2, 2.0]) sbox('metal', 0x5a6066, NEON.x0 + 0.05, NEON.x1 - 0.05, hd, hd + 0.036, y - 0.015, y + 0.015);
    // The face's dark frame (the signage plane sits in it) and the tubes round it: pink outer, cyan inner (emissive).
    sbox('enamel', 0x16181c, NEON.x0, NEON.x1, -hd, -hd + 0.03, 0, NEON.h - 0.02);
    // The hinge: a pin and knuckles along the foot, the stay's clamp lug on the top, the chain eye on the back.
    signPb.cyl('metal', 0x8a9096, 0.03, 0.03, NEON.x1 - NEON.x0 + 0.1, { at: [(NEON.x0 + NEON.x1) / 2, SB, 0], rot: [0, 0, HALF_PI] }, 10);
    sbox('metal', 0x7a8086, STAY.x - 0.05, STAY.x + 0.05, hd - 0.06, hd + 0.02, NEON.h, NEON.h + 0.05);
    sbox('metal', 0x7a8086, STAY.x - 0.03, STAY.x + 0.03, hd, hd + 0.05, 1.55, 1.65);
  }
  const tubeMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x401020, emissive: 0xff4aa0, emissiveIntensity: NEON_GLOW.tube, roughness: 0.3 }));
  const tubeMat2 = kit.track(new THREE.MeshStandardMaterial({ color: 0x103040, emissive: 0x4ae0ff, emissiveIntensity: NEON_GLOW.tube, roughness: 0.3 }));
  const tubeGeos: THREE.BufferGeometry[] = [];
  {
    const loop = (inset: number, mat: THREE.Material, r: number): void => {
      const x0 = NEON.x0 + inset;
      const x1 = NEON.x1 - inset;
      const y0 = inset;
      const y1 = NEON.h - inset;
      const z = -hd - 0.012;
      const pts = [new THREE.Vector3(x0, SB + y0, z), new THREE.Vector3(x1, SB + y0, z), new THREE.Vector3(x1, SB + y1, z), new THREE.Vector3(x0, SB + y1, z)];
      const path = new THREE.CurvePath<THREE.Vector3>();
      for (let i = 0; i < 4; i++) path.add(new THREE.LineCurve3(pts[i] as THREE.Vector3, pts[(i + 1) % 4] as THREE.Vector3));
      const g = new THREE.TubeGeometry(path as unknown as THREE.Curve<THREE.Vector3>, 64, r, 6, true);
      tubeGeos.push(g);
      const m = new THREE.Mesh(g, mat);
      m.position.set(0, -SB, 0);
      m.castShadow = false;
      pivot.add(m);
    };
    loop(0.07, tubeMat, 0.011);
    loop(0.15, tubeMat2, 0.008);
  }
  let neonFace: SignBuild | null = null;
  if (env.hasDom) {
    neonFace = buildSign({ style: 'neon', lines: ['パチンコ'], orientation: 'v', width: NEON.x1 - NEON.x0 - 0.42, height: NEON.h - 0.42, color: '#ff4aa0', seed: 4192, ppm: 260 }, kit);
    neonFace.group.position.set((NEON.x0 + NEON.x1) / 2, NEON.h / 2, -hd - 0.004);
    neonFace.group.rotation.y = Math.PI;
    pivot.add(neonFace.group);
    disposers.push(() => neonFace?.dispose());
  }
  const signMeshes: THREE.Mesh[] = [];
  for (const [mat, geo] of signPb.build()) {
    geosOwn.push(geo);
    const m = new THREE.Mesh(geo, env.propKit.material(mat));
    m.position.set(0, -SB, 0);
    m.castShadow = castsShadow(mat) && env.shadowsOn;
    m.receiveShadow = true;
    m.name = `rt_neon_${mat}`;
    pivot.add(m);
    signMeshes.push(m);
  }
  disposers.push(() => tubeGeos.forEach((g) => g.dispose()));
  // The neon's light on the bay and the roof (steady: the light gem reads it; only the drawn glow flickers). P4-021: over the
  // deck inside the rail, 0.65 m in front of the face's lower third (out at the rail it lit nothing on the deck for the gem:
  // the rail's collider is solid), still just in front of the face when the sign hangs tilted.
  env.point([(NEON.x0 + NEON.x1) / 2, NEON.hingeY + 0.9, CATWALK.z0 + 0.3], EAST_LIGHTS.neon, 'rt_neon_light');
  // The stand: two legs from the roof to the hinge's bearings, braces, the base plates.
  for (const x of [NEON.x0 + 0.1, NEON.x1 - 0.1]) {
    pbox('a', 'enamel', 0x3e4a54, [x - 0.05, 0, NEON.hingeZ - 0.06], [x + 0.05, NEON.hingeY - 0.03, NEON.hingeZ + 0.06]);
    col([x - 0.05, 0, NEON.hingeZ - 0.06], [x + 0.05, NEON.hingeY - 0.03, NEON.hingeZ + 0.06], 'neon_stand', 'metal');
    pcyl('a', 'enamel', 0x3e4a54, [x, 0.05, NEON.hingeZ + 1.0], [x, NEON.hingeY - 0.4, NEON.hingeZ + 0.04], 0.03, 8);
    pbox('a', 'paint', 0xb8b2a8, [x - 0.15, 0, NEON.hingeZ - 0.15], [x + 0.15, 0.08, NEON.hingeZ + 0.15]);
    pbox('a', 'metal', 0x8a9096, [x - 0.06, NEON.hingeY - 0.06, NEON.hingeZ - 0.05], [x + 0.06, NEON.hingeY - 0.02, NEON.hingeZ + 0.05]);
  }
  pbox('a', 'enamel', 0x3e4a54, [NEON.x0 + 0.1, 1.2, NEON.hingeZ - 0.03], [NEON.x1 - 0.1, 1.26, NEON.hingeZ + 0.03]);
  // The upright sign's colliders (the box: its top is the rat's floor up there), swapped for the tilted box when it falls.
  const upright = signBox(0);
  colliders.push({ shape: 'box', pos: upright.pos, half: upright.half, tag: 'neon_sign', surface: 'metal' });
  // The back stay (taut while it holds): the cable, its turnbuckle and anchor block; after the cut a stub hangs from the
  // clamp and the rest lies slack across the roof. The safety chain from the sign's back to a post behind the stand: slack
  // upright, taut at the tilt.
  const stayMat = env.propKit.material('metal');
  const stayUp = makeTube([STAY.top, STAY.anchor], 0.006);
  const stayStub = makeTube([STAY.top, [STAY.top[0] + 0.03, STAY.top[1] - 0.35, STAY.top[2] + 0.06], [STAY.top[0] + 0.02, STAY.top[1] - 0.7, STAY.top[2] + 0.02]], 0.006);
  const stayLow = makeTube([STAY.anchor, [STAY.x + 0.3, 0.03, STAY.anchor[2] - 0.9], [STAY.x - 0.2, 0.03, STAY.anchor[2] - 1.6], [STAY.x + 0.1, 0.4, NEON.hingeZ + 1.0]], 0.006);
  stayStub.visible = false;
  stayLow.visible = false;
  // The stub hangs from the clamp: it rides the sign (its points are given at rest, so it lives under the pivot).
  root.remove(stayStub);
  pivot.add(stayStub);
  stayStub.position.set(0, -NEON.hingeY, -NEON.hingeZ);
  pbox('a', 'paint', 0xa8a298, [STAY.x - 0.18, 0, STAY.anchor[2] - 0.15], [STAY.x + 0.18, 0.28, STAY.anchor[2] + 0.15]);
  col([STAY.x - 0.18, 0, STAY.anchor[2] - 0.15], [STAY.x + 0.18, 0.28, STAY.anchor[2] + 0.15], 'stay_block', 'concrete');
  pcyl('a', 'metal', 0x8a9096, [STAY.x, 0.28, STAY.anchor[2]], [STAY.x, 0.36, STAY.anchor[2] - 0.05], 0.012, 6);
  {
    // The turnbuckle a third of the way up (drawn on the taut stay only).
    const u = 0.25;
    const at: V3 = [STAY.anchor[0], STAY.anchor[1] + (STAY.top[1] - STAY.anchor[1]) * u, STAY.anchor[2] + (STAY.top[2] - STAY.anchor[2]) * u];
    const g = new THREE.CylinderGeometry(0.014, 0.014, 0.16, 8);
    g.rotateX(Math.atan2(STAY.top[2] - STAY.anchor[2], STAY.top[1] - STAY.anchor[1]));
    geosOwn.push(g);
    const m = new THREE.Mesh(g, stayMat);
    m.position.set(...at);
    // The stay's tube lies in world space at the origin: a child at its world point goes away with it.
    stayUp.add(m);
  }
  const chainEye: V3 = [STAY.x, NEON.hingeY + 0.05, NEON.hingeZ + 1.0];
  const chainOnSign = (a: number): Vec3Tuple => signPoint(STAY.x, hd + 0.05, 1.6, a);
  const chainSlack = makeTube(sagLine(chainOnSign(0), chainEye, 0.28), 0.007);
  const chainTaut = makeTube([chainOnSign(NEON.tilt), chainEye], 0.007);
  chainTaut.visible = false;

  function makeTube(points: ReadonlyArray<readonly [number, number, number]>, r: number): THREE.Mesh {
    const curve = points.length === 2 ? new THREE.LineCurve3(new THREE.Vector3(...points[0]!), new THREE.Vector3(...points[1]!)) : new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    const g = new THREE.TubeGeometry(curve as THREE.Curve<THREE.Vector3>, points.length === 2 ? 2 : 20, r, 5, false);
    geosOwn.push(g);
    const m = new THREE.Mesh(g, stayMat);
    m.castShadow = false;
    m.receiveShadow = true;
    root.add(m);
    return m;
  }

  // The gnawable: the stay's clamp on the sign's top (2.5 s, the CCTV cable rule).
  let simT = 0;
  let physApi: RegionPhysicsApi | null = null;
  let bus: EventBus<GameEvents> | null = null;
  const gnawables: Gnawable[] = [
    {
      id: 'neon_stay',
      kind: 'wire',
      prompt: 'Bite through the stay',
      pos: STAY_GNAW,
      time: CCTV.gnawTime,
      onDone: () => cut(),
    },
  ];
  /** P4-034: the rat riding the sign's top as it tilts (its place in the sign's frame), or null. */
  let rider: { dz: number; dy: number } | null = null;
  /** P4-035: the sign was tilted by a cutscene's staging (not in play): the cutscene's end puts it back up. */
  let stagedTilt = false;
  const cut = (): void => {
    if (signState.cut) return;
    signState.sever(simT);
    stayUp.visible = false;
    stayStub.visible = true;
    stayLow.visible = true;
    // The sign's collider follows it down step by step (a rat on its top comes down with it onto its back, never through it).
    physApi?.removeStatics('neon_sign');
    moving(0);
    bus?.emit('mission:event', { type: 'sign_cut', data: { id: 'neon_sign' } });
  };
  const moving = (angle: number): void => {
    if (!physApi) return;
    physApi.removeStatics('neon_sign_moving');
    const b = signBox(angle);
    physApi.addStatics([{ shape: 'box', pos: b.pos, half: b.half, rot: b.rot, tag: 'neon_sign_moving', surface: 'metal' }]);
  };
  const land = (angle: number): void => {
    const b = signBox(NEON.tilt);
    const desc: ColliderDesc = { shape: 'box', pos: b.pos, half: b.half, rot: b.rot, tag: 'neon_sign_down', surface: 'metal' };
    physApi?.removeStatics('neon_sign_moving');
    physApi?.addStatics([desc]);
    chainSlack.visible = false;
    chainTaut.visible = true;
    const data = { id: 'neon_sign', angle: Number(((angle * 180) / Math.PI).toFixed(2)), trap: { min: [...TRAP_ZONE.min] as Vec3Tuple, max: [...TRAP_ZONE.max] as Vec3Tuple } };
    bus?.emit('sign:tilt', data);
    bus?.emit('mission:event', { type: 'sign_tilt', data });
  };
  const pose = (angle: number): void => {
    pivot.rotation.x = -angle;
  };

  // The neon's buzz (render only, the photosensitive safe neon flicker; steady with the no flashing setting).
  let scale = 1;
  let neonLevel = 1;
  const neonMats: Array<{ mat: THREE.MeshStandardMaterial; base: number }> = [
    { mat: tubeMat, base: NEON_GLOW.tube },
    { mat: tubeMat2, base: NEON_GLOW.tube },
    ...(neonFace ? [{ mat: neonFace.face, base: NEON_GLOW.face }] : []),
  ];
  const applyNeon = (): void => {
    const k = practicalLevel({ emissiveBase: 1, minOn: NEON_GLOW.minOn }, scale);
    for (const n of neonMats) n.mat.emissiveIntensity = n.base * k * (0.6 + 0.4 * neonLevel);
  };
  env.motion.addFlicker({
    id: 'rt_neon_sign',
    kind: 'neon',
    seed: 3907,
    where: pivot,
    apply: (s) => {
      neonLevel = s.level;
      applyNeon();
    },
  });
  applyNeon();

  // ---- The Kurosawa tower far to the south east over the arcade's roofs: an unlit backdrop silhouette (no fog, like the
  // sky ring) with a grid of lit windows, a lit crown band and red aviation lights, so it reads at dusk and in the rain.
  {
    const H = HQ;
    const body = kit.track(new THREE.MeshBasicMaterial({ color: night ? 0x141820 : 0x5a606a, fog: false }));
    const lit = kit.track(new THREE.MeshBasicMaterial({ color: night ? 0xd8b878 : 0x8a96a4, fog: false, side: THREE.DoubleSide }));
    const crown = kit.track(new THREE.MeshBasicMaterial({ color: night ? 0xd83a2a : 0x6a2a24, fog: false }));
    const g = new THREE.BoxGeometry(H.half * 2, H.top - STREET_Y, H.half * 2);
    env.mesh(g, body, [H.x, (H.top + STREET_Y) / 2, H.z], { dynamic: true }).name = 'rt_kurosawa_hq';
    const g2 = new THREE.BoxGeometry(H.half * 1.3, 6, H.half * 1.3);
    env.mesh(g2, body, [H.x, H.top + 3, H.z], { dynamic: true });
    // Window quads on the north (+z) and west (-x) faces, a seeded share lit; the crown band on both faces.
    const pos: number[] = [];
    const idx: number[] = [];
    const quad = (o: V3, a: V3, b: V3): void => {
      const n = pos.length / 3;
      pos.push(o[0], o[1], o[2], o[0] + a[0], o[1] + a[1], o[2] + a[2], o[0] + a[0] + b[0], o[1] + a[1] + b[1], o[2] + a[2] + b[2], o[0] + b[0], o[1] + b[1], o[2] + b[2]);
      idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
    };
    let k = 0;
    for (let y = STREET_Y + 6; y < H.top - 1.5; y += 2.4) {
      for (let u = -H.half + 0.6; u < H.half - 0.9; u += 1.4) {
        k++;
        if ((k * 2654435761) % 7 < (night ? 4 : 1)) continue;
        quad([H.x + u, y, H.z + H.half + 0.03], [0.9, 0, 0], [0, 1.2, 0]);
        quad([H.x - H.half - 0.03, y, H.z + u + 0.9], [0, 0, -0.9], [0, 1.2, 0]);
      }
    }
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    wg.setIndex(idx);
    env.mesh(wg, lit, [0, 0, 0], { dynamic: true });
    const cg = new THREE.BoxGeometry(H.half * 2 + 0.1, 1.2, H.half * 2 + 0.1);
    env.mesh(cg, crown, [H.x, H.top - 1.6, H.z], { dynamic: true });
    for (const [dx, dz] of [[-1, 1], [1, 1], [-1, -1]] as const) {
      const sg = new THREE.SphereGeometry(0.4, 8, 6);
      env.mesh(sg, crown, [H.x + dx * H.half * 0.6, H.top + 6.4, H.z + dz * H.half * 0.6], { dynamic: true });
    }
  }

  // ---- Small things (the small detail rule) and decals on roof D, the coping, the catwalk, the canyon.
  const place: Placement[] = [
    { id: 'bucket', pos: [35.2, 0, 9.2], yaw: 0.8 },
    { id: 'crate_beer', pos: [27.3, 0, 7.9], yaw: 0.2 },
    { id: 'cable_coil', pos: [33.0, 0, 3.4], yaw: 1.1 },
    { id: 'brick', pos: [27.7, 0, 11.6], yaw: 0.4 },
    { id: 'trash_bag', pos: [42.6, STREET_Y, 16.55], yaw: 0.6 },
    { id: 'trash_bin', pos: [33.2, STREET_Y, 16.6], yaw: 0.0 },
    { id: 'bicycle', pos: [36.2, STREET_Y, 16.55], yaw: HALF_PI },
    { id: 'cardboard_flat', pos: [24.6, STREET_Y, 16.4], yaw: 0.3 },
  ];
  const smalls: Placement[] = [];
  const sm = (id: string, x: number, y: number, z: number, yaw: number, tint?: number): void => {
    smalls.push({ id, pos: [x, y, z], yaw, ...(tint !== undefined ? { tint } : {}) });
  };
  for (const [x, z] of [[27.6, 12.2], [28.4, 9.0], [30.1, 9.6], [32.6, 7.2], [29.6, 4.2], [33.9, 4.6], [35.6, 11.2], [27.2, 4.8], [31.0, 12.6], [35.9, 7.4]] as const) sm('cigarette_butt', x, 0, z, x * 2.3);
  for (const [x, z, c] of [[28.9, 12.0, 0xc8281f], [31.8, 9.9, 0xd8c040], [34.6, 3.8, 0xe8e0d0], [27.9, 6.2, 0xc8281f], [32.2, 11.9, 0xd8c040]] as const) sm('bottle_cap', x, 0, z, x, c);
  for (const [x, z] of [[30.4, 12.4], [33.4, 9.3], [28.2, 3.6]] as const) sm('pull_tab', x, 0, z, z * 1.1);
  sm('coin', 29.3, 0, 7.0, 0.3);
  sm('can_crushed', 35.0, 0, 12.4, 1.2);
  sm('paper_scrap', 30.8, 0, 3.2, 0.7);
  // On the coping and the units (the route's ground), the catwalk deck, the window unit, the sill.
  sm('cigarette_butt', 28.6, N_COPING.top, 13.9, 0.4);
  sm('bottle_cap', 29.2, N_COPING.top, 13.88, 1.2, 0xe8e0d0);
  sm('cigarette_butt', 33.0, OUT_AC_Z.top, 14.2, 2.0);
  sm('pull_tab', 36.3, WIN_AC.top, 12.8, 0.4);
  sm('cigarette_butt', 29.0, CATWALK.top, 1.95, 1.1);
  sm('bottle_cap', 32.6, CATWALK.top, 2.05, 0.2, 0xc8281f);
  sm('cigarette_butt', 36.1, CATWALK.top, 1.8, 2.4);
  sm('cigarette_butt', 38.05, MORI_WIN.sill, 12.62, 0.9);
  // The canyon floor.
  for (const [x, z] of [[25.4, 15.2], [27.8, 16.4], [30.6, 14.6], [34.4, 15.8], [39.2, 16.3], [42.0, 15.1]] as const) sm('cigarette_butt', x, STREET_Y, z, x);
  for (const [x, z, c] of [[26.6, 15.9, 0xc8281f], [32.8, 14.8, 0xd8c040], [40.4, 15.7, 0xe8e0d0]] as const) sm('bottle_cap', x, STREET_Y, z, x, c);
  sm('can_drink', 31.6, STREET_Y, 16.7, 1.4);
  sm('paper_scrap', 37.6, STREET_Y, 14.6, 0.5);
  const dg = (id: string, x: number, y: number, z: number, yaw: number, scale: number): DecalPlacement => ({ id, pos: [x, y + 0.002, z], yaw, scale, orient: 'ground' });
  const decals: DecalPlacement[] = [
    dg('decal_bird_dropping_roof', 28.4, 0, 12.6, 0.3, 0.4),
    dg('decal_bird_dropping_roof', 33.6, 0, 12.2, 1.6, 0.36),
    dg('decal_bird_dropping_roof', 30.2, 0, 3.8, 2.2, 0.4),
    dg('decal_crow_feathers', 35.4, 0, 8.6, 0.9, 0.4),
    dg('decal_crow_feathers', 29.2, 0, 11.4, 2.6, 0.35),
    dg('decal_grime_smudge', 31.4, 0, 8.2, 0.4, 1.1),
    dg('decal_grime_smudge', 27.6, 0, 2.8, 1.8, 0.9),
    dg('decal_grime_smudge', 35.6, 0, 3.2, 0.6, 0.9),
    dg('decal_puddle_oil', 33.0, 0, 9.0, 0.5, 0.6),
    dg('decal_cigarette_butts', 26.9, 0, 12.2, 0.7, 0.4),
    dg('decal_grime_smudge', 29.0, STREET_Y, 15.4, 0.2, 1.2),
    dg('decal_grime_smudge', 37.4, STREET_Y, 16.0, 1.3, 1.1),
    dg('decal_puddle_oil', 34.8, STREET_Y, 15.0, 0.8, 0.8),
    { id: 'decal_rust_streak', pos: [MAZE_TANKS[0]!.x, 1.2, MAZE_TANKS[0]!.z - MAZE_TANK.half + 0.026], yaw: Math.PI, scale: 0.6, orient: 'wall', tint: 0x8a7a6a, opacity: 0.55 },
    { id: 'decal_rust_streak', pos: [32.0, 4.6, BOARD.z + BOARD.t + 0.004], yaw: 0, scale: 0.8, orient: 'wall', tint: 0x6a5a4a, opacity: 0.5 },
    { id: 'decal_rust_streak', pos: [MORI_BLD.x0 - 0.004, -0.6, 6.2], yaw: -HALF_PI, scale: 1.0, orient: 'wall', tint: 0x6a5a4a, opacity: 0.45 },
  ];

  // ---- The canyon's human navmesh floor: the north south street up from the alley and the canyon to the cross street.
  const navGeo = new THREE.BufferGeometry();
  {
    const y = STREET_Y;
    const quads: Array<[number, number, number, number]> = [
      [23.85, -2.9, 26.15, 14.2],
      [23.85, 14.2, 45.9, 16.6],
      [44.3, 9.0, 47.0, 16.6],
    ];
    const pos: number[] = [];
    const idx: number[] = [];
    for (const [x0, z0, x1, z1] of quads) {
      const b = pos.length / 3;
      pos.push(x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1);
      idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
    }
    navGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    navGeo.setIndex(idx);
    navGeo.computeVertexNormals();
  }
  geosOwn.push(navGeo);
  const navFloor = new THREE.Mesh(navGeo, env.propKit.material('concrete'));
  navFloor.userData['nav'] = 'floor';
  navFloor.visible = false;
  navFloor.name = 'rt_canyon_nav';
  root.add(navFloor);

  // A line test against the region's box colliders (for the lane's sight lines; rotated boxes by their own frame).
  const lineClear = (from: Vec3Tuple, to: Vec3Tuple): { clear: boolean; by: string | null } => {
    for (const c of colliders) {
      if (c.shape !== 'box' || c.sensor) continue;
      if (segmentHitsBox(from, to, c.pos, c.half, c.rot)) return { clear: false, by: c.tag ?? '?' };
    }
    return { clear: true, by: null };
  };

  return {
    gnawables,
    place,
    smalls,
    decals,
    navFloor,
    carryRat: (feet) => {
      // P4-034: from the cut until the sign has settled on its chain, a rat on its top is carried with it (its feet held at
      // their place in the sign's frame: along it as it walks, `dz` and `dy` from the hinge fixed at the cut).
      if (!signState.cut) {
        rider = null;
        return null;
      }
      const info = signState.info(simT);
      if ((info.since ?? 99) > SIGN_FALL.fall + SIGN_FALL.settle + 0.3) return null;
      if (rider === null) {
        if (info.since !== null && info.since > 0.05) return null;
        const onTop = Math.abs(feet[1] - NEON_TOP) < 0.06 && feet[0] > NEON.x0 - 0.03 && feet[0] < NEON.x1 + 0.03 && Math.abs(feet[2] - NEON.hingeZ) < NEON.depth / 2 + 0.04;
        if (!onTop) return null;
        rider = { dz: feet[2] - NEON.hingeZ, dy: NEON.h + 0.004 };
      }
      const p = signPoint(feet[0], rider.dz, rider.dy, -pivot.rotation.x);
      return [p[0], p[1], p[2]];
    },
    step: (dt) => {
      simT += dt;
      const s = signState.step(simT);
      pose(s.angle);
      if (signState.cut && !signState.down && !s.landed) moving(s.angle);
      if (s.landed) land(s.angle);
    },
    onPhysics: (api) => {
      physApi = api;
      bus = api.bus;
    },
    update: (practicalScale) => {
      scale = practicalScale;
      applyNeon();
    },
    stage: (args) => {
      // P4-035: the end (null) puts the sign back up only when the cutscene itself tilted it (a free roam play); M30's sign
      // brought down in play stays down through CH3_end, its end beat and results.
      if (args && args['sign'] === 'tilted') {
        if (!signState.cut) stagedTilt = true;
        stageImpl('tilted');
      } else if (args && args['sign'] === 'upright') {
        stagedTilt = false;
        stageImpl('upright');
      } else if (args === null && stagedTilt) {
        stagedTilt = false;
        stageImpl('upright');
      }
    },
    debug: (cmd, args) => {
      const a = (args && typeof args === 'object' ? args : {}) as Record<string, unknown>;
      if (cmd === 'rooftopsNeon') {
        const angle = -pivot.rotation.x;
        const top = signPoint((NEON.x0 + NEON.x1) / 2, 0, NEON.h, angle);
        return { ...signState.info(simT), poseDeg: Number(((angle * 180) / Math.PI).toFixed(2)), top: top.map((n) => Number(n.toFixed(3))), trapZone: TRAP_ZONE, level: Number(neonLevel.toFixed(3)), gnaw: STAY_GNAW };
      }
      if (cmd === 'rooftopsNeonStage') {
        // Staging only: `{sign: 'tilted'}` drops the sign at once, `{sign: 'upright'}` puts it back, `{cut: true}` starts the fall.
        if (a['cut'] === true) cut();
        else if (a['sign'] === 'tilted' || a['sign'] === 'upright') stageImpl(a['sign']);
        return { ...signState.info(simT), poseDeg: Number(((-pivot.rotation.x * 180) / Math.PI).toFixed(2)) };
      }
      if (cmd === 'rooftopsTrap') {
        const box = a['box'] as CatBox | undefined;
        if (!box) return null;
        return { trapped: trappedUnder(box, -pivot.rotation.x), zone: TRAP_ZONE, angleDeg: Number(((-pivot.rotation.x * 180) / Math.PI).toFixed(2)) };
      }
      if (cmd === 'rooftopsLine') {
        const from = a['from'] as Vec3Tuple | undefined;
        const to = a['to'] as Vec3Tuple | undefined;
        if (!from || !to) return null;
        return lineClear(from, to);
      }
      return undefined;
    },
    dispose: () => {
    },
  };

  function stageImpl(to: 'tilted' | 'upright'): void {
    if (to === 'tilted') {
      if (!signState.cut) cut();
      signState.settle();
      const s = signState.step(simT);
      pose(s.angle);
      if (s.landed) land(s.angle);
    } else {
      if (!signState.cut) return;
      signState.reset();
      pose(0);
      stayUp.visible = true;
      stayStub.visible = false;
      stayLow.visible = false;
      chainSlack.visible = true;
      chainTaut.visible = false;
      physApi?.removeStatics('neon_sign_down');
      physApi?.removeStatics('neon_sign_moving');
      const b = signBox(0);
      physApi?.addStatics([{ shape: 'box', pos: b.pos, half: b.half, tag: 'neon_sign', surface: 'metal' }]);
    }
  }

  /** An outdoor unit standing on rails on roof D (its fan grille facing west), its lid the rat's floor. */
  function acOnRoof(x0: number, z0: number, w: number, d: number, rails: number, top: number, tag: string): void {
    for (const z of [z0 + 0.06, z0 + d - 0.06]) {
      pbox('a', 'enamel', 0x6a625a, [x0, 0, z - 0.03], [x0 + w, rails, z + 0.03]);
      col([x0, 0, z - 0.03], [x0 + w, rails, z + 0.03], `${tag}_rail`, 'metal');
    }
    tbox([x0, rails, z0], [x0 + w, top, z0 + d], kit.surface({ color: 0xdcd6c8, roughness: 0.55, metalness: 0.1 }), tag, 'metal', true);
    const fy = (rails + top) / 2;
    const fx = x0 + w * 0.4;
    pb.cyl('paint', 0x26292e, 0.15, 0.15, 0.004, { at: [fx, fy, z0 - 0.002], rot: [HALF_PI, 0, 0] }, 24);
    pb.torus('metal', 0xc8c4b8, 0.15, 0.008, { at: [fx, fy, z0 - 0.006] }, 6, 28);
  }
}

/** A sagging line between two points (a chain), `sag` m at its middle. */
function sagLine(a: Vec3Tuple, b: Vec3Tuple, sag: number): Vec3Tuple[] {
  const out: Vec3Tuple[] = [];
  for (let i = 0; i <= 8; i++) {
    const u = i / 8;
    out.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u - sag * 4 * u * (1 - u), a[2] + (b[2] - a[2]) * u]);
  }
  return out;
}

/** Whether the segment from `a` to `b` passes through a box (centre, half sizes, optional rotation quaternion). */
export function segmentHitsBox(a: Vec3Tuple, b: Vec3Tuple, pos: readonly number[], half: readonly number[], rot?: readonly number[]): boolean {
  const toLocal = (p: Vec3Tuple): Vec3Tuple => {
    const v = new THREE.Vector3(p[0] - (pos[0] as number), p[1] - (pos[1] as number), p[2] - (pos[2] as number));
    if (rot) v.applyQuaternion(new THREE.Quaternion(rot[0], rot[1], rot[2], rot[3]).invert());
    return [v.x, v.y, v.z];
  };
  const p0 = toLocal(a);
  const p1 = toLocal(b);
  let t0 = 0;
  let t1 = 1;
  for (let k = 0; k < 3; k++) {
    const d = (p1[k] as number) - (p0[k] as number);
    const h = half[k] as number;
    const s = p0[k] as number;
    if (Math.abs(d) < 1e-9) {
      if (s < -h || s > h) return false;
      continue;
    }
    let ta = (-h - s) / d;
    let tb = (h - s) / d;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return false;
  }
  return true;
}
