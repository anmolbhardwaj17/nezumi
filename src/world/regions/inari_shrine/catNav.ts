import { floorRects, type CatBarrier, type CatNavSpec, type CatSurface } from '../../nav/catNav';
import {
  BASIN,
  EMA,
  ENGAWA,
  FENCE,
  FOX,
  GATE,
  HALL,
  HALL_STEPS,
  KENTO,
  KIDAN,
  POLES,
  PRIEST_HOUSE,
  SECTION_1,
  SHRINE_POLES,
  SHRINE_SQUEEZE,
  STEPS,
  stepTop,
  stepX,
  STEPS_TOP_X,
  STONE_LANTERN,
  STONE_LANTERNS,
  STREET,
  STREET_Y,
  TABLE,
  SAISEN,
  FOX_STATUE,
  TOPS_2,
  TORII,
  TORII_N,
  TORII_S,
  toriiX,
  TUNNEL,
  VERANDA,
} from './layout';
import { SIDE_LANTERN, SIDE_LANTERNS, TEMIZUYA, VERANDA_DRESS } from './dressing';

/**
 * Where Shiro's feet may be at the shrine (P4-008 cat nav, for M23): the street, the stone steps, the precinct's floor cut
 * round everything that stands on it (the torii tunnel's two walls of posts are holes, so inside and outside the tunnel
 * meet only at its ends and at the break), the fox plinths' tops (his perch), the tops he can jump to (the wooden lantern's
 * cap, the tunnel's crossbeam tops, the offering table, the basin, the hall's podium, steps and veranda, the priest house's
 * veranda). The two 9 cm gaps between torii posts are squeeze barriers (a cat never follows the rat through them); the
 * poles are barriers; the runtime adds the balance lines (the ema rail, the lantern string, the shimenawa, the cable).
 * P7-176: the veranda's dressing (candle rack, incense burner, offering stand, sake barrels) is cut out of the veranda and
 * the temizuya out of the precinct's floor.
 */

/** The cat's body clearance off walls and things standing on a floor (the shiro_lab number). */
const CLEAR = 0.14;
/** Tops are inset this much (paws off the edge). */
const IN = 0.03;
type R2 = { min: [number, number]; max: [number, number] };
const rect = (x0: number, z0: number, x1: number, z1: number): R2 => ({ min: [x0, z0], max: [x1, z1] });
const top = (id: string, x0: number, z0: number, x1: number, z1: number, y: number): CatSurface => ({ id, min: [x0 + IN, z0 + IN], max: [x1 - IN, z1 - IN], y });

export function shrineCatNav(): CatNavSpec {
  const surfaces: CatSurface[] = [];
  // ---- The street and the steps.
  surfaces.push(...floorRects('street', rect(STREET.x0, STREET.z0, STREET.x1, STREET.z1), [rect(1.65, 3.2, 1.85, 3.4)], CLEAR, STREET_Y));
  for (let k = 0; k < STEPS.n; k++) surfaces.push(top(`step_${k}`, stepX(k), STEPS.z0, stepX(k + 1), STEPS.z1, stepTop(k)));
  // ---- The precinct's floor (gravel and paving), cut round what stands on it.
  const half = STONE_LANTERN.base / 2;
  const wall = (z: number, x0: number, x1: number): R2 => rect(x0, z - TORII.collarR, x1, z + TORII.collarR);
  const holes: R2[] = [
    ...[GATE.zS, GATE.zN].map((z) => rect(GATE.x - GATE.r, z - GATE.r, GATE.x + GATE.r, z + GATE.r)),
    ...[FOX.zLeft, FOX.zRight].map((z) => rect(FOX.x - FOX.plinth / 2 - 0.06, z - FOX.plinth / 2 - 0.06, FOX.x + FOX.plinth / 2 + 0.06, z + FOX.plinth / 2 + 0.06)),
    ...STONE_LANTERNS.map((l) => rect(l.x - half, l.z - half, l.x + half, l.z + half)),
    wall(TORII_S, TUNNEL.x0, toriiX(1, SECTION_1.n - 1) + TORII.collarR),
    wall(TORII_N, TUNNEL.x0, toriiX(1, SECTION_1.n - 1) + TORII.collarR),
    wall(TORII_S, TUNNEL.breakX1, TUNNEL.x1),
    wall(TORII_N, TUNNEL.breakX1, TUNNEL.x1),
    rect(KENTO.base.x0, KENTO.base.z0, KENTO.base.x1, KENTO.base.z1),
    ...[POLES.p1, POLES.p2].map(([x, z]) => rect(x - 0.05, z - 0.05, x + 0.05, z + 0.05)),
    rect(EMA.x0, EMA.z - 0.06, EMA.x1, EMA.z + 0.06),
    rect(TABLE.x0, TABLE.z0, TABLE.x1, TABLE.z1),
    rect(SAISEN.x0, SAISEN.z0, SAISEN.x1, SAISEN.z1),
    rect(BASIN.x0, BASIN.z0, BASIN.x1, BASIN.z1),
    rect(HALL_STEPS.x0, HALL_STEPS.z0, KIDAN.x0, HALL_STEPS.z1),
    rect(KIDAN.x0, KIDAN.z0, KIDAN.x1, KIDAN.z1),
    rect(ENGAWA.x0, ENGAWA.z0, ENGAWA.x1, ENGAWA.z1),
    // P7-176: the side grounds' small stone lanterns and the temizuya (its trough and posts).
    ...SIDE_LANTERNS.map((l) => rect(l.x - SIDE_LANTERN.half, l.z - SIDE_LANTERN.half, l.x + SIDE_LANTERN.half, l.z + SIDE_LANTERN.half)),
    rect(TEMIZUYA.x - TEMIZUYA.post.hx - TEMIZUYA.post.r, TEMIZUYA.z - TEMIZUYA.post.hz - TEMIZUYA.post.r, TEMIZUYA.x + TEMIZUYA.post.hx + TEMIZUYA.post.r, TEMIZUYA.z + TEMIZUYA.post.hz + TEMIZUYA.post.r),
  ];
  surfaces.push(...floorRects('precinct', rect(STEPS_TOP_X, FENCE.zS + 0.12, FENCE.xE, Math.min(FENCE.zN, PRIEST_HOUSE.z0) - 0.05), holes, CLEAR, 0));
  // The strip of the north fence beside the priest house (west of it).
  // ---- Tops: the fox plinths (his perch beside each fox), the wooden lantern's cap, the crossbeam tops, the table, the
  // basin, the hall's podium, steps and veranda, the priest house's veranda.
  for (const [id, z] of [['fox_left_top', FOX.zLeft], ['fox_right_top', FOX.zRight]] as const) {
    surfaces.push(...floorRects(id, rect(FOX.x - FOX.plinth / 2, z - FOX.plinth / 2, FOX.x + FOX.plinth / 2, z + FOX.plinth / 2), [rect(FOX.x + FOX_STATUE.col.x0, z - FOX_STATUE.col.half, FOX.x + FOX_STATUE.col.x1, z + FOX_STATUE.col.half)], IN, FOX.top));
  }
  surfaces.push(top('kento_cap', KENTO.x0, KENTO.z0, KENTO.x1, KENTO.z1, KENTO.top));
  surfaces.push(top('tops_1', toriiX(1, 0) - TORII.kasagiDepth / 2, TOPS_2.z0, toriiX(1, SECTION_1.n - 1) + TORII.kasagiDepth / 2, TOPS_2.z1, TORII.top));
  surfaces.push(top('tops_2', TOPS_2.x0, TOPS_2.z0, TOPS_2.x1, TOPS_2.z1, TORII.top));
  surfaces.push(top('table', TABLE.x0, TABLE.z0, TABLE.x1, TABLE.z1, TABLE.top));
  surfaces.push(top('basin', BASIN.x0, BASIN.z0, BASIN.x1, BASIN.z1, BASIN.top));
  surfaces.push(...floorRects('kidan', rect(KIDAN.x0, KIDAN.z0, KIDAN.x1, KIDAN.z1), [rect(VERANDA.x0, VERANDA.z0, VERANDA.x1, VERANDA.z1), rect(HALL_STEPS.x0, HALL_STEPS.z0, VERANDA.x0, HALL_STEPS.z1)], IN + 0.03, KIDAN.top));
  for (let k = 0; k < 2; k++) surfaces.push(top(`hall_step_${k}`, HALL_STEPS.x0 + k * 0.25, HALL_STEPS.z0, k === 0 ? HALL_STEPS.x0 + 0.25 : KIDAN.x0, HALL_STEPS.z1, (k + 1) * 0.2));
  for (let k = 0; k < 3; k++) surfaces.push(top(`hall_wood_step_${k}`, KIDAN.x0 + k * 0.2, HALL_STEPS.z0 + 0.05, k < 2 ? KIDAN.x0 + (k + 1) * 0.2 : VERANDA.x0, HALL_STEPS.z1 - 0.05, KIDAN.top + (k + 1) * 0.183));
  surfaces.push(...floorRects('veranda', rect(VERANDA.x0 + 0.07, VERANDA.z0 + 0.07, VERANDA.x1 - 0.07, VERANDA.z1 - 0.07), [rect(HALL.x0 - 0.12, HALL.z0 - 0.12, HALL.x1 + 0.12, HALL.z1 + 0.12), rect(VERANDA.x0 + 0.15, 4.55, VERANDA.x0 + 0.55, 5.45), ...Object.values(VERANDA_DRESS).map((v) => rect(v.x0, v.z0, v.x1, v.z1))], IN, VERANDA.top));
  surfaces.push(top('engawa', ENGAWA.x0, ENGAWA.z0, ENGAWA.x1, ENGAWA.z1, ENGAWA.top));
  // ---- Barriers: the two gaps between torii posts (squeeze), the rain chain and the lantern pole.
  const barriers: CatBarrier[] = [
    ...SHRINE_SQUEEZE.map((g): CatBarrier => ({ id: g.id, kind: 'squeeze', a: g.a, b: g.b, size: g.width })),
    ...SHRINE_POLES.map((p): CatBarrier => ({ id: p.id, kind: 'pole', a: p.foot, b: p.top, size: p.radius })),
  ];
  return { surfaces, barriers };
}
