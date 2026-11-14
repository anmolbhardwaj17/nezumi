import type { Vec3Tuple } from '../../../core/events';
import type { BalanceLine } from '../../../systems/balance';
import type { Climbable, ClimbPole } from '../../../systems/climb';
import type { HideSpot } from '../../../systems/hide';
import type { SqueezeGap } from '../../../systems/squeeze';
import type { Surface } from '../../../systems/noise';

/**
 * The Inari shrine (regions.json "inari_shrine", P4-022): a hillside shrine above a side street, night fog first. Every
 * number of the layout, meters, world space.
 *
 * x runs west to east (the street, the steps, the torii tunnel, the hall), z south to north, y up (y 0 is the precinct).
 * Yaw 0 faces +z (north), HALF_PI faces +x (east, up the approach toward the hall). A rat facing east has its left at -z.
 *
 *   The street (y -1.2, x < 2.4): steps_bottom at the foot of the stone steps; a street lamp, a building across.
 *   The stone steps (x 2.4 to 3.9): five 0.2 m steps cut into the stone bank (the sixth rise is the precinct's edge).
 *   The forecourt (x 3.9 to 7.45): the stone sando (paving 1.5 cm proud of the gravel) under the big vermilion gate torii,
 *     the two fox statues on plinths (red bibs) either side of the sando, two stone lanterns, gravel all round.
 *   The torii tunnel (x 7.45 to 15.65): close red torii 0.17 m apart over a gravel path with stone stepping slabs down its
 *     middle, in two sections with a break (x 11 to 11.9) where a wooden standing lantern burns. In the first section the
 *     posts stand in a lacquered sill (the torii bases, a 27 cm wooden ledge inside each wall); one torii of the second
 *     section stands 4 cm out of line (two 9 cm gaps: squeeze gaps a cat cannot follow).
 *   The north strip (z 6 to 9.4): open gravel along the tunnel's north side under the festival lantern string (two poles).
 *   The courtyard (x 15.7 to 21): the ema rack along the sando's north edge, the offering table, the priest house's front
 *     (its tiled stoop and veranda) at the north, the priest's sweeping post.
 *   The main hall (x 21.4 to 29.2): on a stone podium; a veranda at 0.95 m round its front and sides; a kawara roof whose
 *     front eave (x 20.8, 3.0 m) is the eaves (a gentle 11 degree band 0.7 m deep, then the steep roof). A copper rain chain
 *     hangs from the eave into a stone basin by the offering table; the shimenawa rope is stretched from the lantern
 *     string's east post up to the eave's north end; an old cable leaves the eave's north end up toward the rooftops.
 */

export const HALF_PI = Math.PI / 2;
/** The street under the steps. */
export const STREET_Y = -1.2;
export const STREET = { x0: -5, x1: 2.4, z0: -3, z1: 13 } as const;
/** The precinct (gravel unless paved), with its fences: south bamboo fence, north fence behind the priest house, east grove. */
export const PRECINCT = { x0: 2.4, x1: 30.0, z0: 0, z1: 10.0 } as const;
/** The south fence (bamboo grid on stone kerb) and the walls at the precinct's edges. */
export const FENCE = { zS: 0.25, zN: 9.85, xE: 29.8, h: 1.25 } as const;

/** The stone steps: five steps (`n`) of `rise`, tread `tread`, cut into the bank between its two cheek walls. */
export const STEPS = { x0: 2.4, z0: 3.8, z1: 6.2, n: 5, rise: 0.2, tread: 0.3 } as const;
export const stepTop = (k: number): number => STREET_Y + STEPS.rise * (k + 1);
/** The x where step `k`'s tread starts (k = STEPS.n is the precinct's edge). */
export const stepX = (k: number): number => STEPS.x0 + STEPS.tread * k;
export const STEPS_TOP_X = stepX(STEPS.n);

/** Paving: the sando's stone slabs and the stepping slabs stand this far over the gravel (under the 2 cm auto step). */
export const PAVE = 0.015;
/** The sando (stone path) in two parts: the forecourt to the tunnel, the tunnel's end to the hall's steps; and the path to the priest house. */
export const SANDO = { z0: 4.3, z1: 5.7, west: [STEPS_TOP_X, 7.45] as const, east: [15.66, 20.9] as const } as const;
export const PRIEST_PATH = { x0: 16.6, x1: 17.2, z0: 6.0, z1: 8.65 } as const;

/** The big gate torii over the sando (vermilion, a black kasagi, its plaque). */
export const GATE = { x: 4.45, zS: 3.45, zN: 6.55, r: 0.16, h: 3.6 } as const;
/** The fox statues on their plinths (left is the south one as one faces the hall: a rat facing east has its left at -z). */
export const FOX = { x: 5.3, zLeft: 2.9, zRight: 7.1, plinth: 0.6, top: 0.75 } as const;
/** The forecourt's two stone lanterns (south one is `stone_lantern`). */
export const STONE_LANTERNS = [
  { id: 'lantern_s', x: 6.5, z: 3.15 },
  { id: 'lantern_n', x: 6.5, z: 6.85 },
] as const;
/** A stone lantern's parts (m): base, pole, platform, firebox, roof, finial (a Kasuga lantern about 1.7 m tall). */
export const STONE_LANTERN = { base: 0.7, baseH: 0.2, kiso: 0.46, kisoTop: 0.34, poleR: 0.085, platform: 0.5, platformY: [0.86, 1.0] as const, box: 0.3, boxTop: 1.3, roof: 0.72, roofTop: 1.5, top: 1.7 } as const;

// ---- The torii tunnel -----------------------------------------------------------------------------------------------

/**
 * The close torii: posts `half` either side of the path's centre line, `pitch` apart along it (5 cm between posts: no rat
 * walks between them); the kasagi (top beam) tops at `top` make a near continuous wooden walk (one collider a section).
 */
export const TORII = { z: 5.0, half: 0.65, postR: 0.06, collarR: 0.068, collarH: 0.26, pitch: 0.17, nuki: 1.52, kasagiY: 1.93, top: 2.05, kasagiHalf: 0.95, kasagiDepth: 0.15 } as const;
export const TORII_S = TORII.z - TORII.half;
export const TORII_N = TORII.z + TORII.half;
/** The two sections: first torii centre, count. The second section's torii `shifted` stands 4 cm east (the 9 cm gaps). */
export const SECTION_1 = { x0: 7.53, n: 21 } as const;
export const SECTION_2 = { x0: 12.0, n: 22, shifted: 8, shift: 0.04 } as const;
export const toriiX = (sec: 1 | 2, k: number): number => {
  if (sec === 1) return SECTION_1.x0 + k * TORII.pitch;
  return SECTION_2.x0 + k * TORII.pitch + (k === SECTION_2.shifted ? SECTION_2.shift : 0);
};
export const TUNNEL = {
  x0: SECTION_1.x0 - 0.08,
  breakX0: toriiX(1, SECTION_1.n - 1) + 0.08,
  breakX1: toriiX(2, 0) - 0.08,
  x1: toriiX(2, SECTION_2.n - 1) + 0.08,
} as const;
/** The kasagi tops' walk collider of the second section (route A's crossbeams). */
export const TOPS_2 = { x0: toriiX(2, 0) - TORII.kasagiDepth / 2, x1: toriiX(2, SECTION_2.n - 1) + TORII.kasagiDepth / 2, z0: TORII.z - TORII.kasagiHalf, z1: TORII.z + TORII.kasagiHalf } as const;
/** The first section's torii bases: a lacquered sill along each wall (its top a 27 cm ledge inside the posts' collars). */
export const SILL = { x0: TUNNEL.x0 + 0.02, x1: TUNNEL.breakX0 - 0.02, top: 0.06, out: 0.06, in: 0.34 } as const;
/** The south sill's walk line (z), clear of the posts' collars. */
export const SILL_S_Z = TORII_S + 0.17;
/** The stepping slabs down the middle of the tunnel: `n` slabs `len` long (x), `w` wide (z), `pitch` apart, from `x0`. */
export const SLABS = { x0: 7.5, n: 18, len: 0.36, w: 0.5, pitch: 0.46 } as const;
export const slabX = (k: number): [number, number] => [SLABS.x0 + k * SLABS.pitch, SLABS.x0 + k * SLABS.pitch + SLABS.len];
/** The two 9 cm gaps either side of the shifted torii (squeeze gaps a cat cannot follow; the rat tucks in them). */
export const GAP_X = (toriiX(2, SECTION_2.shifted - 1) + toriiX(2, SECTION_2.shifted)) / 2;

/**
 * The wooden standing lantern in the break (south side): a long stone foot, a hinoki body with paper windows, a flat cap
 * 0.17 m under the second section's crossbeam tops and right beside them (a standing jump up: no run up on a cap).
 */
export const KENTO = { x0: 11.58, x1: 11.9, z0: 4.09, z1: 4.41, base: { x0: 11.08, x1: 11.92, z0: 4.0, z1: 4.58, top: 0.18 }, window: [1.32, 1.72] as const, top: 1.88 } as const;

// ---- The courtyard ----------------------------------------------------------------------------------------------------

/** The ema rack along the sando's north edge: posts, the top rail (route A's balance line, overhanging its east post over the offering table), ema plaques on two ropes. */
export const EMA = { x0: 15.72, x1: 19.55, z: 5.85, top: 1.75, railR: 0.03, posts: [15.77, 17.5, 19.22] as const, ropes: [1.08, 1.42] as const } as const;
/** The offering table (cloth over a low table): inari sushi, sake cups, a candle, the Dobu-kai drop under a plate. */
export const TABLE = { x0: 19.32, x1: 20.22, z0: 5.75, z1: 6.55, top: 0.9 } as const;
/** The rain chain's stone basin (river pebbles on top), the chain hanging from the eave's edge into it. */
export const BASIN = { x0: 20.26, x1: 20.84, z0: 6.3, z1: 6.8, top: 0.35 } as const;
/**
 * P7-246: a small wooden saisen box on the gravel south of the basin (a slatted top, coins in the slats), half under the
 * eave, its bell and rope hanging from the eave's underside at `rope` (x, z).
 */
export const SAISEN = { x0: 20.5, x1: 20.96, z0: 5.8, z1: 6.18, top: 0.36, rope: [20.9, 5.99] as const } as const;
/** P7-246: the stone foxes stand 30 percent bigger than first built, set east on their plinths (their sando side free for Shiro). */
export const FOX_STATUE = { scale: 1.3, dx: 0.07, col: { x0: -0.06, x1: 0.22, half: 0.17, h: 0.76 } } as const;

/** The priest house (shamusho): its front at z0, a veranda along the front, a tiled stoop at the door (the west end). */
export const PRIEST_HOUSE = { x0: 16.2, x1: 20.0, z0: 9.4, z1: 12.4, wall: 2.4, eaveY: 2.5, eaveOut: 0.5, ridgeY: 3.4 } as const;
export const ENGAWA = { x0: 17.6, x1: 20.0, z0: 8.9, z1: 9.4, top: 0.45 } as const;
export const STOOP = { x0: 16.2, x1: 17.6, z0: 8.65, z1: 9.4, top: 0.02 } as const;

// ---- The main hall ----------------------------------------------------------------------------------------------------

/** The stone podium, the veranda (deck, rail), the hall's body. */
export const KIDAN = { x0: 21.4, x1: 29.2, z0: 1.2, z1: 8.8, top: 0.4 } as const;
export const VERANDA = { x0: 22.05, x1: 28.6, z0: 1.45, z1: 8.55, top: 0.95, railH: 0.45 } as const;
export const HALL = { x0: 22.8, x1: 28.0, z0: 2.2, z1: 7.8, wallTop: 2.75 } as const;
/** The hall's front steps (stone up the podium, then wood up to the veranda). */
export const HALL_STEPS = { z0: 4.2, z1: 5.8, x0: 20.9, xKidan: KIDAN.x0, x1: VERANDA.x0 } as const;
/**
 * The roof: the front eave's edge at `edgeX` (y `edgeY`), a straight band `band` m deep sloping `bandSlope` (the eaves the
 * rat walks), then the steep sweep up to the ridge; the gable ends at `z0`, `z1`.
 */
export const ROOF = { edgeX: 20.8, edgeY: 3.0, band: 0.7, bandSlope: 0.197, curve: 0.1, ridgeX: 25.0, z0: 0.45, z1: 9.55, eastEdgeX: 29.2 } as const;
/** The eave band's top at x (the walkable eaves). */
export const eaveY = (x: number): number => ROOF.edgeY + ROOF.bandSlope * (x - ROOF.edgeX);
/** The roof's top surface height at x (west slope: the band, then the sweep up to the ridge; the east slope mirrors it). */
export function roofY(x: number): number {
  const mirror = x > ROOF.ridgeX ? 2 * ROOF.ridgeX - x : x;
  const u = mirror - ROOF.edgeX;
  if (u <= ROOF.band) return ROOF.edgeY + ROOF.bandSlope * u;
  const v = u - ROOF.band;
  return ROOF.edgeY + ROOF.bandSlope * ROOF.band + ROOF.bandSlope * v + ROOF.curve * v * v;
}
export const RIDGE_Y = roofY(ROOF.ridgeX);

/** The rain chain (kusari-doi): 3.5 cm out from the eave's edge over the basin; climbed on its west side. */
export const CHAIN = { x: ROOF.edgeX - 0.035, z: 6.55, r: 0.022, top: ROOF.edgeY - 0.1 } as const;
/** Where the chain's mantle lands on the eave band. */
export const CHAIN_EXIT: Vec3Tuple = [ROOF.edgeX + 0.25, eaveY(ROOF.edgeX + 0.25), CHAIN.z];

// ---- Route B: the festival lantern string and the shimenawa -------------------------------------------------------------

/** The festival lantern poles (bamboo, a flat cap board on top) and the string between them; the paper lanterns hang under it. */
export const POLE = { r: 0.045, top: 2.4, cap: 0.14, capT: 0.02 } as const;
export const POLES = { p1: [9.0, 7.7] as [number, number], p2: [15.4, 7.7] as [number, number] } as const;
export const CAP_TOP = POLE.top + POLE.capT;
export const STRING = { r: 0.008, sag: 0.1, lanterns: 9 } as const;
/** The shimenawa (a thick straw rope with paper shide) from the east post's cap up to the eave's north end. */
export const SHIMENAWA = { r: 0.025, sag: 0.1, end: [ROOF.edgeX + 0.25, eaveY(ROOF.edgeX + 0.25), 7.75] as Vec3Tuple } as const;

/** The old cable off the eave's north end up toward the rooftops (the link to rooftops.antenna fires on it). */
export const EAVES_CABLE = { r: 0.01, foot: [ROOF.edgeX + 0.35, eaveY(ROOF.edgeX + 0.35), 9.25] as Vec3Tuple, mid: [ROOF.edgeX + 0.22, 3.62, 10.45] as Vec3Tuple, far: [ROOF.edgeX + 0.05, 4.32, 11.85] as Vec3Tuple, lead: 0.14 } as const;
/** The cable's horizontal direction from its foot up toward the rooftops (unit [x, z]). */
export const EAVES_CABLE_DIR: [number, number] = (() => {
  const dx = EAVES_CABLE.mid[0] - EAVES_CABLE.foot[0];
  const dz = EAVES_CABLE.mid[2] - EAVES_CABLE.foot[2];
  const l = Math.hypot(dx, dz);
  return [dx / l, dz / l];
})();

// ---- Traversal data ---------------------------------------------------------------------------------------------------

const sagged = (a: Vec3Tuple, b: Vec3Tuple, sag: number, n: number): Vec3Tuple[] =>
  Array.from({ length: n + 1 }, (_, i): Vec3Tuple => {
    const u = i / n;
    return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u - sag * 4 * u * (1 - u), a[2] + (b[2] - a[2]) * u];
  });

/** A line's centre point for a top at `top` (lines stand 5 mm proud of the floor they leave from and end on). */
const lc = (x: number, top: number, z: number, r: number): Vec3Tuple => [x, top + 0.005 - r, z];

export const SHRINE_BALANCE: BalanceLine[] = [
  // Route A: the ema rack's top rail (wood), from just past the tunnel's last torii to its east post.
  { id: 'ema_rail', points: [lc(EMA.x0, EMA.top - 0.005, EMA.z, EMA.railR), lc(EMA.x1, EMA.top - 0.005, EMA.z, EMA.railR)], radius: EMA.railR, surface: 'wood' },
  // Route B: the festival lantern string (a hemp rope: cloth) from the west pole's cap to the east one's, sagging.
  {
    id: 'lantern_string',
    points: sagged(lc(POLES.p1[0] + POLE.cap / 2, CAP_TOP, POLES.p1[1], STRING.r), lc(POLES.p2[0] - POLE.cap / 2, CAP_TOP, POLES.p2[1], STRING.r), STRING.sag, 6),
    radius: STRING.r,
    surface: 'cloth',
    slack: 0.02,
  },
  // Route B: the shimenawa (straw rope: cloth) from the east pole's cap up onto the eave's north end.
  {
    id: 'shimenawa',
    points: sagged(lc(POLES.p2[0] + POLE.cap / 2, CAP_TOP, POLES.p2[1], SHIMENAWA.r), lc(SHIMENAWA.end[0], SHIMENAWA.end[1], SHIMENAWA.end[2], SHIMENAWA.r), SHIMENAWA.sag, 6),
    radius: SHIMENAWA.r,
    surface: 'cloth',
    slack: 0.01,
  },
  // The link: the old cable off the eave's north end, up toward the rooftops (metal). P4-028: it rises 0.46 m a metre, so a
  // walk onto its foot had a 3 cm window (the snap takes a top at most 2 cm over the feet): the line starts `EAVES_CABLE.lead`
  // m back along the tiles from the bracket, level, where the cable lies on the kawara into its bracket.
  {
    id: 'eaves_cable',
    points: [
      lc(EAVES_CABLE.foot[0] - EAVES_CABLE.lead * EAVES_CABLE_DIR[0], eaveY(EAVES_CABLE.foot[0] - EAVES_CABLE.lead * EAVES_CABLE_DIR[0]), EAVES_CABLE.foot[2] - EAVES_CABLE.lead * EAVES_CABLE_DIR[1], EAVES_CABLE.r),
      lc(EAVES_CABLE.foot[0], EAVES_CABLE.foot[1], EAVES_CABLE.foot[2], EAVES_CABLE.r),
      lc(EAVES_CABLE.mid[0], EAVES_CABLE.mid[1], EAVES_CABLE.mid[2], EAVES_CABLE.r),
      lc(EAVES_CABLE.far[0], EAVES_CABLE.far[1], EAVES_CABLE.far[2], EAVES_CABLE.r),
    ],
    radius: EAVES_CABLE.r,
    surface: 'metal',
  },
];

export const SHRINE_POLES: ClimbPole[] = [
  {
    // Route A: the copper rain chain, climbed on its west side, mantled east over the eave's edge onto the kawara.
    id: 'rain_chain',
    kind: 'pipe',
    foot: [CHAIN.x, BASIN.top, CHAIN.z],
    top: [CHAIN.x, CHAIN.top, CHAIN.z],
    radius: CHAIN.r,
    arc: { mid: -HALF_PI, half: (70 * Math.PI) / 180 },
    exit: CHAIN_EXIT,
  },
  {
    // Route B: the west festival lantern pole (bamboo), climbed on its south side, mantled onto its cap.
    id: 'lantern_pole',
    kind: 'wood',
    foot: [POLES.p1[0], 0, POLES.p1[1]],
    top: [POLES.p1[0], POLE.top - 0.02, POLES.p1[1]],
    radius: POLE.r,
    arc: { mid: Math.PI, half: (75 * Math.PI) / 180 },
    exit: [POLES.p1[0], CAP_TOP, POLES.p1[1]],
  },
];

/** Route A's climb: the wooden lantern's west face, from its stone foot to its cap. */
export const SHRINE_CLIMBABLES: Climbable[] = [
  { id: 'kento_face', kind: 'wood', base: [KENTO.x0, KENTO.base.top, (KENTO.z0 + KENTO.z1) / 2], normal: [-1, 0], halfWidth: (KENTO.z1 - KENTO.z0) / 2 - 0.03, height: KENTO.top - KENTO.base.top },
];

/** The two 9 cm gaps either side of the out of line torii (mouths 4 cm outside each wall's posts). */
const gapAt = (id: string, zWall: number): SqueezeGap => ({ id, a: [GAP_X, 0, zWall + (zWall < TORII.z ? 1 : -1) * (TORII.collarR + 0.04)], b: [GAP_X, 0, zWall - (zWall < TORII.z ? 1 : -1) * (TORII.collarR + 0.04)], height: 1.5, width: 0.09 });
export const SHRINE_SQUEEZE: SqueezeGap[] = [gapAt('torii_gap_s', TORII_S), gapAt('torii_gap_n', TORII_N)];

export const SHRINE_HIDE_SPOTS: HideSpot[] = [
  { id: 'hide_offering_cloth', kind: 'cloth', pos: [(TABLE.x0 + TABLE.x1) / 2, 0, (TABLE.z0 + TABLE.z1) / 2], radius: 0.26 },
  { id: 'hide_fox_left', kind: 'under', pos: [FOX.x, 0, FOX.zLeft - FOX.plinth / 2 - 0.14], radius: 0.16 },
  { id: 'hide_fox_right', kind: 'under', pos: [FOX.x, 0, FOX.zRight + FOX.plinth / 2 + 0.14], radius: 0.16 },
  { id: 'hide_torii_gap_s', kind: 'under', pos: [GAP_X, 0, TORII_S], radius: 0.08, along: 0 },
  { id: 'hide_torii_gap_n', kind: 'under', pos: [GAP_X, 0, TORII_N], radius: 0.08, along: 0 },
];

// ---- Anchors ----------------------------------------------------------------------------------------------------------

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number };
const A = (x: number, y: number, z: number, yaw: number, pitch?: number): Anchor => ({ pos: [x, y, z], yaw, ...(pitch !== undefined ? { pitch } : {}) });

/** The regions.json anchors and helpers. Each stands on a floor or a top (the cable's trigger stands on the cable). */
export const SHRINE_ANCHORS: Record<string, Anchor> = {
  /** On the street at the foot of the stone steps, facing up them (east). */
  steps_bottom: A(1.7, STREET_Y, 5.0, HALF_PI, 0.15),
  /** On the gravel by the south fox's plinth (left as one faces the hall), facing it. */
  fox_statue_left: A(FOX.x, 0, FOX.zLeft + FOX.plinth / 2 + 0.3, Math.PI, 0.1),
  /** On the gravel by the north fox's plinth, facing it. */
  fox_statue_right: A(FOX.x, 0, FOX.zRight - FOX.plinth / 2 - 0.3, 0, 0.1),
  /** On the gravel by the south stone lantern, facing it. */
  stone_lantern: A(6.5, 0, 3.9, Math.PI, 0.1),
  /** On the sando at the tunnel's mouth, facing in (east). */
  torii_tunnel_start: A(7.15, PAVE, TORII.z, HALF_PI, 0.15),
  /** On the sando just past the tunnel's end, facing the hall. */
  torii_tunnel_end: A(15.95, PAVE, TORII.z, HALF_PI, 0.15),
  /** On the sando in front of the ema rack, facing its plaques (north). */
  ema_board: A(17.1, PAVE, 5.5, 0, 0.0),
  /** On the offering table's cloth, by the plates (M23: the Dobu-kai drop under a plate). */
  offering_table: A(19.6, TABLE.top, 6.0, HALF_PI, 0.2),
  /** On the priest house's tiled stoop in front of its door, facing it. */
  priest_house: A(16.9, STOOP.top, 8.85, 0, 0.1),
  /** On the eave band of the hall's front, between the rain chain and the shimenawa, facing north (the cable). */
  roof_eaves: A(ROOF.edgeX + 0.35, eaveY(ROOF.edgeX + 0.35), 7.15, 0, 0.2),
  // Helpers (not in regions.json).
  start: A(1.7, STREET_Y, 5.0, HALF_PI, 0.15),
  /** The link to the rooftops fires here (`linkAt`): up the old cable off the eave's north end. */
  eaves_cable_top: A(EAVES_CABLE.mid[0], EAVES_CABLE.mid[1], EAVES_CABLE.mid[2], 0),
  /** Route A: on the stepping slabs in the first section, on the sill, on the lantern's foot, on the crossbeam tops. */
  a_slabs: A(8.2, PAVE, TORII.z, HALF_PI, 0.15),
  a_sill: A(9.4, SILL.top, SILL_S_Z, HALF_PI, 0.15),
  a_lantern_foot: A(KENTO.x0 - 0.1, KENTO.base.top, (KENTO.z0 + KENTO.z1) / 2, HALF_PI, 0.2),
  a_tops: A(12.4, TORII.top, TORII.z, HALF_PI, 0.15),
  /** Route A: on the ema rail's west end; on the basin under the rain chain. */
  a_rail: A(EMA.x0 + 0.15, EMA.top, EMA.z, HALF_PI, 0.15),
  a_basin: A(BASIN.x0 + 0.12, BASIN.top, CHAIN.z, HALF_PI, 0.2),
  /** Route B: at the west lantern pole's foot (its south side), on its cap, on the east pole's cap. */
  b_pole: A(POLES.p1[0], 0, POLES.p1[1] - 0.2, 0, 0.2),
  b_cap1: A(POLES.p1[0], CAP_TOP, POLES.p1[1], HALF_PI, 0.15),
  b_cap2: A(POLES.p2[0], CAP_TOP, POLES.p2[1], HALF_PI, 0.15),
  /** The priest's sweeping post on the courtyard gravel (facing west, toward the tunnel's end). */
  priest_post: A(18.6, 0, 7.3, -HALF_PI),
  /** Shiro's perches on the fox plinths (M23: the white cat appears on a fox statue without a sound). */
  shiro_fox_left: A(FOX.x - 0.18, FOX.top, FOX.zLeft, HALF_PI),
  shiro_fox_right: A(FOX.x - 0.18, FOX.top, FOX.zRight, HALF_PI),
  /**
   * M23 (P4-028): the capsule on the offering table (beside the Dobu-kai drop's packet, east of the rice tray); where its
   * priest sweeps the forecourt's south gravel, his back to the sando; Shiro's ambush spots on the gravel by the rain chain's
   * basin (watching a_basin) and by the west festival lantern pole (watching b_pole).
   */
  m23_capsule: A(20.08, TABLE.top, 6.14, HALF_PI),
  /**
   * M23: the white cat appears here, on the north fox statue's plinth beside the fox (on its sando side), looking along the
   * sando toward the gate: his back half turned to a rat at the tunnel's mouth.
   */
  m23_perch: A(FOX.x - 0.15, FOX.top, FOX.zRight - 0.18, -2.3),
  /**
   * M23: on the sando just out of the tunnel's mouth (its south side), facing home (west): where the white cat on the north
   * fox statue is seen, 3 m off and out of his view, and the chase checkpoint.
   */
  m23_chase: A(7.05, PAVE, 4.6, -HALF_PI, 0.12),
  m23_priest_post: A(4.4, 0, 2.0, Math.PI),
  m23_amb_chain: A(20.0, 0, 6.95, 2.38),
  m23_amb_pole: A(8.4, 0, 7.2, 1.1),
  /** Noise probe spots (inari_shrine_noise): the open gravel, the sando's stone, the priest house's tiled stoop. */
  probe_gravel: A(10.0, 0, 8.6, HALF_PI),
  probe_stone: A(16.0, PAVE, 5.0, HALF_PI),
  probe_tile: A(16.3, STOOP.top, 9.0, HALF_PI),
};

/**
 * The priest's lanes (the human navmesh, P4-014's priest): from the top of the steps along the sando and through the
 * tunnel, past the hall's front, round the ema rack's west end into the courtyard, to his sweeping post and the house.
 */
export const PRIEST_LANE: ReadonlyArray<readonly [string, Vec3Tuple]> = [
  ['gate', [4.6, PAVE, 5.0]],
  ['tunnel_start', [7.15, PAVE, 5.0]],
  ['tunnel_end', [15.95, PAVE, 5.0]],
  ['hall_front', [20.5, PAVE, 5.0]],
  ['north_strip', [12.0, 0, 8.4]],
  ['courtyard', [17.8, 0, 7.0]],
  ['post', [18.6, 0, 7.3]],
  ['house', [17.0, STOOP.top, 8.75]],
];

/** Ids regions.json lists for the shrine (the test checks they match). */
export const SHRINE_ANCHOR_IDS = ['torii_tunnel_start', 'torii_tunnel_end', 'fox_statue_left', 'fox_statue_right', 'offering_table', 'ema_board', 'priest_house', 'stone_lantern', 'steps_bottom', 'roof_eaves'] as const;

// ---- Traversal routes (GAME.md "Traversal routes in every region") ---------------------------------------------------

export type RouteMove = 'walk' | 'sneak' | 'sprint' | 'jump' | 'drop' | 'climb' | 'pole' | 'mantle' | 'balance';

/**
 * One leg of a route: from a point to a point (feet), the move, the surface under the paws. The unit test checks every leg
 * against the built colliders and the reach rule (a jump rises 0.45 m at most; nothing over 0.86 m from a flat floor but
 * by a climb, a pole, a mantle or a balance line; no jump gap over 2.1 m; no fall over 2.5 m).
 */
export interface RouteLeg {
  move: RouteMove;
  from: Vec3Tuple;
  to: Vec3Tuple;
  surface: Surface;
  note: string;
}

export interface Route {
  id: 'A' | 'B';
  name: string;
  kind: 'quiet' | 'loud';
  from: string;
  to: string;
  via: string[];
  legs: RouteLeg[];
}

const L = (move: RouteMove, from: Vec3Tuple, to: Vec3Tuple, surface: Surface, note: string): RouteLeg => ({ move, from, to, surface, note });
const anc = (id: string): Vec3Tuple => SHRINE_ANCHORS[id]?.pos as Vec3Tuple;
const sb = anc('steps_bottom');
const eaves = anc('roof_eaves');
const ZC = TORII.z;

/** Both routes start the same way: across the street and five hops up the stone steps onto the sando. */
const STAIR_LEGS: RouteLeg[] = (() => {
  const legs: RouteLeg[] = [L('walk', sb, [stepX(0) - 0.2, STREET_Y, ZC], 'concrete', 'east across the street to the foot of the stone steps')];
  let at: Vec3Tuple = [stepX(0) - 0.2, STREET_Y, ZC];
  for (let k = 0; k < STEPS.n; k++) {
    const to: Vec3Tuple = [stepX(k) + 0.15, stepTop(k), ZC];
    legs.push(L('jump', at, to, 'concrete', `up onto stone step ${k + 1}`));
    at = to;
  }
  legs.push(L('jump', at, [STEPS_TOP_X + 0.2, PAVE, ZC], 'concrete', 'up onto the sando at the top of the steps'));
  return legs;
})();
const TOP_OF_STEPS: Vec3Tuple = [STEPS_TOP_X + 0.2, PAVE, ZC];

/**
 * A "stepping slabs, torii bases and crossbeams" (quiet and hidden, slow): steps_bottom, up the stone steps, along the sando
 * under the gate to torii_tunnel_start, sneaking along the stepping slabs (stone) through the first section, a hop onto the
 * torii bases' sill (wood) along the south wall, a hop onto the wooden lantern's stone foot in the break, a climb up its
 * wooden side onto its cap, a jump onto the second section's crossbeam tops (wood), along them to the tunnel's end, a drop
 * onto the ema rack's top rail (balance, wood), a drop onto the offering table's cloth, a drop onto the rain chain's basin,
 * up the rain chain (pole) and over the eave's edge (mantle) onto the kawara: roof_eaves.
 *
 * B "festival lanterns and the shimenawa" (fast, loud and exposed): steps_bottom, up the steps, a sprint across the open
 * gravel past the north fox to the festival lantern pole, up the pole (bamboo) onto its cap, along the lantern string over
 * the gravel under the lit lanterns (balance), over the east pole's cap, up the shimenawa rope onto the eave's north end
 * (balance), along the eave to roof_eaves.
 */
export const ROUTES: Record<'A' | 'B', Route> = {
  A: {
    id: 'A',
    name: 'stepping slabs, torii bases and crossbeams',
    kind: 'quiet',
    from: 'steps_bottom',
    to: 'roof_eaves',
    via: ['torii_tunnel_start', 'ema_board', 'offering_table'],
    legs: [
      ...STAIR_LEGS,
      L('walk', TOP_OF_STEPS, anc('torii_tunnel_start'), 'concrete', 'east along the sando under the gate torii, between the fox statues and the stone lanterns: torii_tunnel_start'),
      L('sneak', anc('torii_tunnel_start'), [slabX(3)[0] + 0.2, PAVE, ZC], 'concrete', 'into the tunnel along the stepping slabs (stone between the gravel)'),
      L('jump', [slabX(3)[0] + 0.2, PAVE, ZC - SLABS.w / 2 + 0.05], [slabX(3)[0] + 0.2, SILL.top, SILL_S_Z], 'wood', "a hop onto the torii bases' lacquered sill along the south wall"),
      L('sneak', [slabX(3)[0] + 0.2, SILL.top, SILL_S_Z], [SILL.x1 - 0.06, SILL.top, SILL_S_Z], 'wood', 'east along the sill between the posts and the gravel'),
      L('jump', [SILL.x1 - 0.06, SILL.top, SILL_S_Z], [KENTO.base.x0 + 0.12, KENTO.base.top, SILL_S_Z], 'concrete', "a hop onto the wooden lantern's stone foot in the break"),
      L('walk', [KENTO.base.x0 + 0.12, KENTO.base.top, SILL_S_Z], [KENTO.x0 - 0.1, KENTO.base.top, (KENTO.z0 + KENTO.z1) / 2], 'concrete', "round to the lantern's west face"),
      L('climb', [KENTO.x0 - 0.1, KENTO.base.top, (KENTO.z0 + KENTO.z1) / 2], [(KENTO.x0 + KENTO.x1) / 2, KENTO.top, (KENTO.z0 + KENTO.z1) / 2], 'wood', "up the lantern's wooden side (a climb) onto its cap"),
      L('jump', [KENTO.x1 - 0.05, KENTO.top, (KENTO.z0 + KENTO.z1) / 2], [TOPS_2.x0 + 0.12, TORII.top, 4.3], 'wood', "a jump up onto the second section's crossbeam tops (it catches their edge and pulls up: ledge)"),
      L('walk', [TOPS_2.x0 + 0.12, TORII.top, 4.3], [TOPS_2.x1 - 0.05, TORII.top, EMA.z], 'wood', 'east along the tops of the close torii (the kasagi) to the tunnel end'),
      L('drop', [TOPS_2.x1 - 0.05, TORII.top, EMA.z], [EMA.x0 + 0.15, EMA.top, EMA.z], 'wood', "off the last torii onto the ema rack's top rail"),
      L('balance', [EMA.x0 + 0.15, EMA.top, EMA.z], [EMA.x1 - 0.05, EMA.top, EMA.z], 'wood', "along the ema rack's top rail over the plaques: ema_board"),
      L('drop', [EMA.x1 - 0.05, EMA.top, EMA.z], [TABLE.x0 + 0.2, TABLE.top, EMA.z], 'cloth', "down onto the offering table's cloth: offering_table"),
      L('walk', [TABLE.x0 + 0.2, TABLE.top, EMA.z], [TABLE.x1 - 0.06, TABLE.top, CHAIN.z - 0.1], 'cloth', 'across the cloth past the plates and the sake cups'),
      L('drop', [TABLE.x1 - 0.06, TABLE.top, CHAIN.z - 0.1], [BASIN.x0 + 0.12, BASIN.top, CHAIN.z], 'concrete', "off the table's end onto the rain chain's stone basin"),
      L('pole', [CHAIN.x - 0.06, BASIN.top, CHAIN.z], [CHAIN.x - 0.06, CHAIN.top, CHAIN.z], 'metal', 'up the copper rain chain hanging from the eave'),
      L('mantle', [CHAIN.x - 0.06, CHAIN.top, CHAIN.z], CHAIN_EXIT, 'tile', "over the eave's edge onto the kawara"),
      L('sneak', CHAIN_EXIT, eaves, 'tile', 'north along the eave: roof_eaves'),
    ],
  },
  B: {
    id: 'B',
    name: 'festival lanterns and the shimenawa',
    kind: 'loud',
    from: 'steps_bottom',
    to: 'roof_eaves',
    via: ['fox_statue_right', 'priest_house'],
    legs: [
      ...STAIR_LEGS,
      L('sprint', TOP_OF_STEPS, [POLES.p1[0], 0, POLES.p1[1] - 0.2], 'gravel', 'a sprint across the open gravel past the north fox (fox_statue_right) to the festival lantern pole'),
      L('pole', [POLES.p1[0], 0, POLES.p1[1] - 0.08], [POLES.p1[0], POLE.top - 0.02, POLES.p1[1] - 0.08], 'wood', 'up the bamboo lantern pole'),
      L('mantle', [POLES.p1[0], POLE.top - 0.02, POLES.p1[1] - 0.08], [POLES.p1[0], CAP_TOP, POLES.p1[1]], 'wood', 'onto its cap'),
      L('balance', [POLES.p1[0] + POLE.cap / 2 + 0.02, CAP_TOP, POLES.p1[1]], [POLES.p2[0] - POLE.cap / 2 - 0.02, CAP_TOP, POLES.p2[1]], 'cloth', 'east along the festival lantern string over the gravel, the lit lanterns under the paws'),
      L('walk', [POLES.p2[0] - 0.05, CAP_TOP, POLES.p2[1]], [POLES.p2[0] + 0.05, CAP_TOP, POLES.p2[1]], 'wood', "over the east pole's cap"),
      L('balance', [POLES.p2[0] + POLE.cap / 2 + 0.02, CAP_TOP, POLES.p2[1]], SHIMENAWA.end, 'cloth', "up the shimenawa rope over the courtyard, past the priest house (priest_house), onto the eave's north end"),
      L('sneak', SHIMENAWA.end, eaves, 'tile', 'south along the eave: roof_eaves'),
    ],
  },
};
