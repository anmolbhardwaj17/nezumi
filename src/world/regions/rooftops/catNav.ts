import { floorRects, type CatBarrier, type CatNavSpec, type CatSurface } from '../../nav/catNav';
import {
  AC_STEP,
  BLOCKS,
  DISH,
  HUT,
  MACHINE,
  MAST,
  PARAPET,
  PARAPET_BREAK,
  PARAPET_H,
  PUMP_BOX,
  ROOF_A,
  ROOF_B,
  ROOF_C,
  ROOF_D,
  ROOF_GARDEN,
  ROOFTOPS_POLES,
  SHED,
  STAIR,
  STAND,
  TANK,
} from './layout';
import { DRESS_HOLES } from './dressing';
import { BOARD_POSTS, C_AC, C_BLOCK, CATWALK, CROSS_BREAK, D_PARAPET, EAST_POLES, MAZE_SHEETS, MAZE_TANK, MAZE_TANKS, N_SPIKES, PLANK, STAY, WIN_AC } from './eastLayout';

/**
 * Where Shiro's feet may be on the rooftops (P4-008 cat nav, for M30; P7-177: round roof A's pot garden and the hut's
 * downpipe; P7-276: round the dressing's solids, `DRESS_HOLES`): the roofs' floors cut round what stands on them
 * (inset by the cat's body), the tops he can jump to, the copings he walks as ledges, the crossing board over the east gap
 * (a ledge), and the billboard's catwalk (up the light cabinet and the old drum by its west end). The cable bridge over
 * the west gap, the laundry lines, the lagged pipes and the sign's feed cable are wires he never uses (the runtime adds the
 * balance lines as barriers); the riser and the catwalk's leg are poles.
 */

/** The cat's body clearance off walls and things standing on a floor (the shiro_lab number). */
const CLEAR = 0.14;
/** Tops are inset this much (paws off the edge). */
const IN = 0.03;
type R2 = { min: [number, number]; max: [number, number] };
const rect = (x0: number, z0: number, x1: number, z1: number): R2 => ({ min: [x0, z0], max: [x1, z1] });
const top = (id: string, x0: number, z0: number, x1: number, z1: number, y: number): CatSurface => ({ id, min: [x0 + IN, z0 + IN], max: [x1 - IN, z1 - IN], y });
/** A coping walked along its middle (6 cm wide strip down its centre line). */
const copingX = (id: string, x0: number, x1: number, z: number, y: number): CatSurface => ({ id, min: [x0, z - 0.03], max: [x1, z + 0.03], y, ledge: true });
const copingZ = (id: string, z0: number, z1: number, x: number, y: number): CatSurface => ({ id, min: [x - 0.03, z0], max: [x + 0.03, z1], y, ledge: true });

export function rooftopsCatNav(): CatNavSpec {
  const t = PARAPET.t;
  const surfaces: CatSurface[] = [];
  // ---- Roof A: the floor round the hut, the crate stair, the blocks and the AC step, the south units, the futon rack.
  surfaces.push(
    ...floorRects(
      'roof_a',
      rect(ROOF_A.x0 + t, ROOF_A.z0 + t, ROOF_A.x1 - t, ROOF_A.z1 - t),
      [rect(HUT.x0, HUT.z0, HUT.x1 + 0.35, HUT.z1 + 0.1), rect(STAIR.x0, STAIR.z0, STAIR.x1, STAIR.z0 + 1.6), rect(BLOCKS.x0, BLOCKS.z0, AC_STEP.x1, AC_STEP.z1), rect(4.4, 0.2, 6.3, 0.6), rect(5.35, 12.8, 7.45, 13.6), rect(ROOF_GARDEN.x0, ROOF_GARDEN.z0, ROOF_GARDEN.x1, ROOF_GARDEN.z1), ...DRESS_HOLES.a],
      CLEAR,
      ROOF_A.y,
    ),
    top('blocks', BLOCKS.x0, BLOCKS.z0, BLOCKS.x1, BLOCKS.z1, BLOCKS.top),
    top('ac_step', AC_STEP.x0, AC_STEP.z0, AC_STEP.x1, AC_STEP.z1, AC_STEP.top),
    copingX('a_north_coping', ROOF_A.x0 + 0.1, ROOF_A.x1 - 0.1, ROOF_A.z1 - t / 2, PARAPET_H.a),
    copingZ('a_east_coping_s', ROOF_A.z0 + 0.1, PARAPET_BREAK.z0, ROOF_A.x1 - t / 2, PARAPET_H.a),
    copingZ('a_east_coping_n', PARAPET_BREAK.z1, ROOF_A.z1 - 0.1, ROOF_A.x1 - t / 2, PARAPET_H.a),
  );
  // ---- Roof B: round the shed, the tank stand, the machine room and the south unit; the stand's deck strips, the tank's
  // lid, the machine room's roof round the dish and the pump box, the pump box's lid.
  surfaces.push(
    ...floorRects('roof_b', rect(ROOF_B.x0, ROOF_B.z0 + t, ROOF_B.x1 - t, ROOF_B.z1 - t), [rect(SHED.x0, SHED.z0, SHED.x1, SHED.z1), rect(STAND.x0, STAND.z0, STAND.x1, STAND.z1), rect(MACHINE.x0, MACHINE.z0, MACHINE.x1, MACHINE.z1), rect(10.2, 0.2, 11.0, 0.6), ...DRESS_HOLES.b], CLEAR, ROOF_B.y),
    top('stand_south', STAND.x0, STAND.z0, STAND.x1, TANK.z0, STAND.top),
    top('stand_west', STAND.x0, TANK.z0, TANK.x0, STAND.z1, STAND.top),
    top('tank_lid', TANK.x0, TANK.z0, TANK.x1, TANK.z1, TANK.top),
    ...floorRects('machine_roof', rect(MACHINE.x0, MACHINE.z0, MACHINE.x1, MACHINE.z1), [rect(DISH.x - 0.42, DISH.z - 0.42, DISH.x + 0.42, DISH.z + 0.42), rect(PUMP_BOX.x0, PUMP_BOX.z0, PUMP_BOX.x1, PUMP_BOX.z1), ...DRESS_HOLES.m], IN + 0.05, MACHINE.top),
    top('pump_box', PUMP_BOX.x0, PUMP_BOX.z0, PUMP_BOX.x1, PUMP_BOX.z1, PUMP_BOX.top),
  );
  // ---- Roof C: round the mast's plinth and the junction box; its copings (the east one broken where the board lies).
  surfaces.push(
    ...floorRects('roof_c', rect(ROOF_C.x0 + t, ROOF_C.z0 + t, ROOF_C.x1 - t, ROOF_C.z1 - t), [rect(MAST.x - MAST.half - 0.12, MAST.z - MAST.half - 0.12, MAST.x + MAST.half + 0.12, MAST.z + MAST.half + 0.12), rect(ROOF_C.x0 + 0.2, 9.8, ROOF_C.x0 + 0.38, 10.22), ...DRESS_HOLES.c], CLEAR, ROOF_C.y),
    copingZ('c_west_coping', ROOF_C.z0 + 0.1, ROOF_C.z1 - 0.1, ROOF_C.x0 + t / 2, PARAPET_H.cWest),
    copingZ('c_east_coping_s', ROOF_C.z0 + 0.1, CROSS_BREAK.z0, ROOF_C.x1 - t / 2, PARAPET_H.cEast),
    copingZ('c_east_coping_n', CROSS_BREAK.z1, ROOF_C.z1 - 0.1, ROOF_C.x1 - t / 2, PARAPET_H.cEast),
  );
  // ---- The crossing: the board between the two breaks (and the breaks' floors themselves).
  surfaces.push(
    { id: 'c_break', min: [ROOF_C.x1 - t - (CLEAR), CROSS_BREAK.z0 + 0.12], max: [ROOF_C.x1, CROSS_BREAK.z1 - 0.12], y: 0 },
    { id: 'crossing', min: [ROOF_C.x1, PLANK.z - 0.05], max: [ROOF_D.x0, PLANK.z + 0.05], y: PLANK.top, ledge: true },
    { id: 'd_break', min: [ROOF_D.x0, CROSS_BREAK.z0 + 0.12], max: [ROOF_D.x0 + t + (CLEAR), CROSS_BREAK.z1 - 0.12], y: 0 },
  );
  // ---- Roof D: round the maze's tanks and sheets, the billboard's posts and braces' feet, the cat's way up to the catwalk,
  // route C's step, the window unit, the stay's block.
  const holes: R2[] = [
    ...MAZE_TANKS.map((k) => rect(k.x - MAZE_TANK.half, k.z - MAZE_TANK.half, k.x + MAZE_TANK.half, k.z + MAZE_TANK.half)),
    ...MAZE_SHEETS.map((s) => (s.axis === 'x' ? rect(s.from, s.at - 0.02, s.to, s.at + 0.02) : rect(s.at - 0.02, s.from, s.at + 0.02, s.to))),
    ...BOARD_POSTS.map((x) => rect(x - 0.18, 2.34, x + 0.18, 2.7)),
    ...BOARD_POSTS.map((x) => rect(x - 0.16, 4.25, x + 0.16, 4.6)),
    rect(26.73, 0.45, 27.3, 1.97),
    rect(C_BLOCK.x0, C_BLOCK.z0, C_AC.x1, C_AC.z1),
    rect(WIN_AC.x0, WIN_AC.z0, WIN_AC.x1, WIN_AC.z1),
    rect(STAY.x - 0.18, STAY.anchor[2] - 0.15, STAY.x + 0.18, STAY.anchor[2] + 0.15),
    rect(34.55, 2.5, 36.65, 2.8),
  ];
  surfaces.push(
    ...floorRects('roof_d', rect(ROOF_D.x0 + t, ROOF_D.z0 + t, ROOF_D.x1 - t, ROOF_D.z1 - t), holes, CLEAR, 0),
    top('board_cabinet', 26.75, 0.45, 27.3, 1.0, 0.95),
    top('board_drum', 26.76, 1.49, 27.2, 1.93, 1.78),
    { id: 'catwalk', min: [CATWALK.x0 + 0.05, CATWALK.z0 + 0.07], max: [CATWALK.x1 - 0.06, CATWALK.z1 - 0.05], y: CATWALK.top },
    top('c_block', C_BLOCK.x0, C_BLOCK.z0, C_BLOCK.x1, C_BLOCK.z1, C_BLOCK.top),
    top('c_ac', C_AC.x0, C_AC.z0, C_AC.x1, C_AC.z1, C_AC.top),
    copingX('d_north_coping', ROOF_D.x0 + 0.1, N_SPIKES.x0, ROOF_D.z1 - t / 2, D_PARAPET.north),
    top('win_ac', WIN_AC.x0, WIN_AC.z0, WIN_AC.x1, WIN_AC.z1, WIN_AC.top),
  );
  const barriers: CatBarrier[] = [...ROOFTOPS_POLES, ...EAST_POLES].map((p) => ({ id: p.id, kind: 'pole', a: p.foot, b: p.top, size: p.radius }));
  return { surfaces, barriers };
}
