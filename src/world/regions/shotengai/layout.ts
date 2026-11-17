import type { Vec3Tuple } from '../../../core/events';
import type { BalanceLine } from '../../../systems/balance';
import type { ClimbPole } from '../../../systems/climb';
import type { HideSpot } from '../../../systems/hide';
import type { Interactable } from '../../../systems/interact';
import type { Surface } from '../../../systems/noise';
import type { SqueezeGap } from '../../../systems/squeeze';
import type { SignSpec } from '../../signage/draw';

/**
 * Kurohama Shotengai (regions.json "shotengai") in meters: pure data shared by the build, the unit tests and the verify
 * scripts. x runs west (0) to east (40) along the arcade, z north (-4) to south (+4) across it, y up. Glass roof on steel
 * trusses: 7.2 m at the shop fronts, 8 m at the ridge (z 0).
 *
 * The arcade is laid out in two halves (`HALVES`, x 0 to 20 and 20 to 40) so it can be split into two streamed regions if
 * perf ever needs it: every mesh, prop batch cell and merged static group belongs to one half.
 *
 *   north row (z -4, shop fronts face +z): N0 closed shop (x 0 to 4), N1 Hotaru Ramen with the noren (4 to 8), N2 closed
 *     pharmacy (8 to 12), N3 pawn shop with the bent shutter gap (12 to 16), N4 izakaya with red lanterns (16 to 20)
 *   south row (z +4, shop fronts face -z): S0 coffee shop and the umbrella stand (0 to 4), S1 the vending row (4 to 8),
 *     S2 the tobacconist: tobacco machine drop under a cloth awning (8 to 12), S3 the bicycle rack (12 to 16), S4 the
 *     alley mouth to the back alley (16 to 20)
 *   middle: drain_grate_a under the first broken roof pane, the lantern line strung across from the ramen awning to the
 *     tobacconist's awning
 *   east half (x 20 to 40, P3-023): N6 the Golden Dragon pachinko (canopy, automatic doors, vestibule), S8 the koban out of
 *     the row, the east lantern line between them, the cable tray along the south row, the roof walkway under the trusses
 *     (north side, 4.9 m) with its ladder at N7, drain_grate_b, the east exit with the railway over the street past it
 */
export const SG = {
  x0: 0,
  x1: 40,
  /** Shop front (shutter) planes at z = -front and +front; the facade walls run from there to `wall`. */
  front: 3.9,
  wall: 4.2,
  /** Pillars between the bays stand proud of the shutters to z = +-pillar. */
  pillar: 3.78,
  bay: 4,
  shutterH: 2.6,
  /** Roof: eaves at the shop fronts, ridge over z 0. */
  eave: 7.2,
  ridge: 8.0,
  mid: 20,
} as const;

/** The two halves (x ranges). Props, merged statics and batch cells never straddle x = 20. */
export const HALVES = {
  west: { x0: 0, x1: 20 },
  east: { x0: 20, x1: 40 },
} as const;
export type HalfId = keyof typeof HALVES;
export const halfOf = (x: number): HalfId => (x < SG.mid ? 'west' : 'east');

/** Roof height over a point across the arcade (pitched glass, eave to ridge). */
export const roofY = (z: number): number => SG.ridge - (SG.ridge - SG.eave) * Math.min(1, Math.abs(z) / SG.wall);

// ---- West half dressing ------------------------------------------------------------------------------------------------

/** Hotaru Ramen front (N1): a lit wooden front with a door opening 0.9 m wide behind the noren, a dining alcove behind. */
export const RAMEN = { x0: 4.15, x1: 7.85, door: { x0: 5.55, x1: 6.45, h: 2.0 }, alcove: 1.0, hangTop: 1.9, hangBottom: 1.45 } as const;
export const RAMEN_DOOR_X = (RAMEN.door.x0 + RAMEN.door.x1) / 2;
/** P7-301: the ramen front's lower wall: the stone plinth's top, the koshi slats (width, spacing), the rail under the sills. */
export const RAMEN_KOSHI = { plinth: 0.13, rail: 0.67, slat: 0.026, pitch: 0.075 } as const;
/**
 * P7-301: the sliding door's leaf, half open across the doorway's west half (|z| from the row's front plane inward, inside
 * the jambs' depth): its kick panel's top, its stiles' width.
 */
export const RAMEN_LEAF = { x0: RAMEN.door.x0 + 0.05, x1: RAMEN_DOOR_X - 0.02, z0: 3.95, z1: 3.985, panel: 0.48, stile: 0.035 } as const;
/** P2B-025: the ramen shop's kitchen vent on its front over the awning, east of the sign box (steam curls out of it). */
export const RAMEN_VENT = { x: 7.35, y: 3.0, d: 0.12 } as const;

/** Cloth awnings (flat canvas tops at 2.2 m on steel arms): over the ramen front and over the tobacconist (Route A). */
export const AWNING_TOP = 2.2;
export const AWNING_RAMEN = { x0: 4.55, x1: 7.83, z0: -SG.front, z1: -3.15 } as const;
export const AWNING_TOBACCO = { x0: 8.3, x1: 11.7, z0: 3.1, z1: SG.front } as const;

/** The ramen front's drainpipe (Route A's pole): from the floor up past the awning; climbed to the awning top and mantled onto it. */
export const DRAINPIPE = { x: 4.42, z: -3.84, r: 0.035 } as const;

/** The vending row (S1): four drink machines against the south shop front, each with a 9 cm slot under its kickplate. */
export const VENDING = {
  w: 0.92,
  d: 0.72,
  h: 1.83,
  /** Kickplate height (the pocket under the body is this tall) and the slot cut in it. */
  bodyBottom: 0.13,
  plate: 0.04,
  slotH: 0.09,
  slotW: 0.14,
  /** Centres along x, back against the shop front. */
  xs: [4.72, 5.66, 6.6, 7.54],
  back: 3.86,
} as const;
export const VENDING_FRONT = VENDING.back - VENDING.d;

/** The tobacco machine drop (S2): an older, shorter machine with a teal lit coin return cup low on its front (the deliver point). */
export const TOBACCO = { x: 9.1, w: 0.8, d: 0.45, h: 1.55, back: 3.86, cup: { dx: 0.24, y: 0.11 } } as const;
export const TOBACCO_FRONT = TOBACCO.back - TOBACCO.d;

/** The bicycle rack (S3): four parked city bicycles, front wheels in a low rack whose steel top rail is Route B's balance line. */
export const BIKES = { xs: [12.7, 13.5, 14.3, 15.1], z: 2.7, rail: { x0: 11.9, x1: 15.6, z: 3.62, top: 0.45, r: 0.016 } } as const;
/**
 * The cans recycling bin at the rail's west end (Route B: ledge grab onto it, then step down onto the rail). It stands just
 * west of the pillar at x 12; the rail runs on past the pillar's face, 16 cm in front of it.
 */
export const RECYCLE_BIN = { x0: 11.4, x1: 11.84, z0: 3.42, z1: 3.8, h: 0.62 } as const;

/** Umbrella stand by the coffee shop (S0) with a gap behind it against the shutter (hide spot). */
export const UMBRELLA_STAND = { x: 2.6, z: 3.62, r: 0.14, h: 0.5 } as const;

/** The pawn shop's shutter (N3) is bent up at the bottom: an 11 cm gap the rat hides under. */
export const SHUTTER_GAP = { x0: 13.4, x1: 14.2, h: 0.11 } as const;

/**
 * P2-033: an upturned wooden crate east of the parked bikes, its bottom boards on top (a flat 32 cm table the bike owners leave
 * their empty cans on: M09's knockable cans). A full jump lands on it. It stands clear of route B (the rail's end drop to the
 * alley mouth runs 0.45 m south of it) and of the patrol's lane (0.9 m north).
 */
export const CAN_CRATE = { x: 16.0, z: 3.0, w: 0.5, d: 0.35, h: 0.32 } as const;

/** The alley mouth (S4): a 1.4 m gap between buildings leading south to the back alley. */
export const ALLEY = { x0: 17.5, x1: 18.9, depth: 2.6 } as const;

// ---- East half dressing (P3-023) ----------------------------------------------------------------------------------------

/**
 * The Golden Dragon pachinko parlour (N6, x 24 to 28): a lit front with two display windows looking into the hall, the
 * automatic glass doors (two panels that slide apart) into a windbreak vestibule 0.8 m deep (red carpet, the hall's inner
 * glass at its back), a canvas canopy over it at the awnings' height (route D's first top) and the neon over all of it.
 */
export const PACHINKO = {
  x0: 24.15,
  x1: 27.85,
  door: { x0: 25.2, x1: 26.8, h: 2.05 },
  /** Each sliding panel's width, and how far it slides aside when open. */
  panelW: 0.8,
  slide: 0.76,
  /** The panels' glass plane (|z|), just proud of the shop front line. */
  glassZ: SG.front - 0.04,
  /** The vestibule's depth behind the front line, and its ceiling. */
  vestibule: 0.8,
  vestibuleH: 2.2,
  /** Display windows either side of the doors (they look into the hall). */
  windows: [
    { x0: 24.25, x1: 25.05 },
    { x0: 26.95, x1: 27.75 },
  ],
  windowY: [0.3, 1.95] as const,
} as const;
export const PACHINKO_DOOR_X = (PACHINKO.door.x0 + PACHINKO.door.x1) / 2;
/** The parlour's canvas canopy over the doors (red, a gold stripe): a cloth top at the awnings' 2.2 m. */
export const AWNING_PACHINKO = { x0: 24.4, x1: 27.6, z0: -SG.front, z1: -3.05 } as const;
/**
 * A nobori banner pole beside the canopy's west end (route D's pole): a steel pipe on a weighted foot, its red banner on the
 * west side. Climbed on its arcade side to the canopy's height and mantled onto the canopy.
 */
export const NOBORI = { x: 24.26, z: -3.5, r: 0.016, drawTop: 2.95 } as const;

/**
 * The koban (S8, x 32 to 36): a small police box standing 1.25 m out of the south row, white walls, a frosted glass door
 * and window lit from inside, the red lamp on its roof's front edge, a flat roof under a weighted blue tarp (cloth, route
 * D's landing). Its link stays unbuilt (the koban region comes later).
 */
export const KOBAN = { x0: 32.7, x1: 35.7, z0: 2.65, roof: 2.4, door: { x0: 33.75, x1: 34.65, h: 2.0 }, window: { x0: 34.85, x1: 35.5, y0: 0.9, y1: 1.9 }, lamp: [34.2, 2.53, 2.62] as Vec3Tuple } as const;

/**
 * The east lantern line (route D): a rope strung diagonally across the arcade from the pachinko canopy to the koban's roof,
 * red lanterns under it (none over the bike lane, where an officer's head passes). Taut like the west line, 0.1 m of sag.
 */
export const LANTERN_LINE_EAST = {
  from: [27.35, AWNING_TOP + 0.006, -3.35] as Vec3Tuple,
  to: [33.05, KOBAN.roof + 0.006, 2.95] as Vec3Tuple,
  radius: 0.006,
  sag: 0.1,
  lanterns: [0.12, 0.22, 0.44, 0.56, 0.9],
} as const;

/**
 * The cable tray (route C, fast and loud): a steel tray on brackets off the south row's pillars at 2.82 m (0.62 m over the
 * tobacconist's awning, a ledge grab from it), from over that awning all the way east to the arcade's end. Cables are
 * bundled along its back (shop side) half; the front half is a 12 cm steel path.
 */
export const TRAY = { x0: 11.0, x1: 39.3, z0: 3.48, z1: 3.7, top: AWNING_TOP + 0.62, h: 0.06, cableZ: 3.62 } as const;
/** The middle of the tray's free front half (where a rat runs it). */
export const TRAY_PATH_Z = (TRAY.z0 + TRAY.cableZ) / 2;
/** A steel electrical cabinet under the tray's east end (route C drops onto it, then onto the tile). */
export const CABINET = { x0: 38.85, x1: 39.75, z0: 3.2, z1: 3.75, h: 1.25 } as const;

/**
 * The roof walkway (route E, M18): a steel grating catwalk hung from the trusses' ties along the north side at 4.9 m (a
 * maintenance worker walks it to check the pendants; 1.95 m of head room under the ties), a landing against the north row
 * at its ladder (N7, the ladder's east rail is route E's pole), and at its east end a short ladder up to a roof hatch (the
 * rooftops link at roof_walkway).
 */
export const WALKWAY = { x0: 22.6, x1: 38.2, z0: -2.9, z1: -2.3, top: 4.9, landing: { x0: 28.85, x1: 29.65, z0: -3.85 }, hatchX: 37.95 } as const;
/** The walkway's ladder against the N7 shutter: two steel rails 0.45 m apart standing 0.28 m off the shutter. */
export const LADDER = { x0: 28.3, x1: 28.75, z: -3.62, r: 0.02, top: WALKWAY.top + 1.0 } as const;
/**
 * P3-034 (M18 "Denki's Toy"): the Thread-Line hooks over the roof walkway, a steel screw eye under three truss ties (x 28,
 * 32, 36; the runtime draws them, `ThreadLineView`), each over the open arcade a little south of the walkway. From the deck
 * under one the line catches and Haru swings out between the kick plate and the hand rail (the arc crosses the south rail line
 * about 0.25 m over the deck, under the mid rail at 0.55, and the north one between the rails, whatever the swing's size). `TIE_Y` is the ties' underside, `HOOK_DROP` the drawn eye and
 * shank (the hook point hangs that far under it).
 */
export const TIE_Y = SG.eave - 0.35 - 0.025;
const ROOF_HOOK_DROP = 0.057;
export const ROOF_HOOKS = [
  { id: 'hook_roof_coil', point: [28.0, TIE_Y - ROOF_HOOK_DROP, -1.5] as Vec3Tuple },
  { id: 'hook_roof_spring', point: [32.0, TIE_Y - ROOF_HOOK_DROP, -1.5] as Vec3Tuple },
  { id: 'hook_roof_led', point: [36.0, TIE_Y - ROOF_HOOK_DROP, -1.5] as Vec3Tuple },
] as const;
/**
 * M18's three parts (P3-034), each on a small junction box the walkway cannot reach (a 4.9 m drop under it), each in reach
 * only on its hook's line: the wire coil and the spring on boxes hung on conduit drops from the ties (x 28 and 32) out over
 * the arcade, where only a pumped swing reaches (the first unpumped swing passes 0.25 m too low); the LED bead on a box bracketed
 * to the x 36 tie's side, up by the hook: hang from the hook and climb the line. `box` is the box (centre, size), `item` where
 * the part lies on its top, `mount` how it hangs (`drop`: a conduit from the tie down to the box top; `bracket`: an arm off
 * the tie's east face and a strap down).
 */
export const ROOF_PARTS = {
  coil: { hook: 'hook_roof_coil', mount: 'drop', box: { c: [28.0, 5.755, -0.08], s: [0.12, 0.1, 0.12] }, item: [28.0, 5.82, -0.08] },
  spring: { hook: 'hook_roof_spring', mount: 'drop', box: { c: [32.0, 5.535, -0.22], s: [0.12, 0.1, 0.12] }, item: [32.0, 5.6, -0.22] },
  led: { hook: 'hook_roof_led', mount: 'bracket', box: { c: [36.19, 6.52, -1.5], s: [0.12, 0.09, 0.12] }, item: [36.17, 6.58, -1.5] },
} as const satisfies Record<string, { hook: string; mount: 'drop' | 'bracket'; box: { c: readonly [number, number, number]; s: readonly [number, number, number] }; item: readonly [number, number, number] }>;
export type RoofPartId = keyof typeof ROOF_PARTS;
/** Where Haru stands on the deck to throw the line at each part's hook (facing south: a little east of the hook's tie). */
export const ROOF_HOOK_SPOTS: Record<RoofPartId, Vec3Tuple> = {
  coil: [28.15, WALKWAY.top, -2.5],
  spring: [32.15, WALKWAY.top, -2.5],
  led: [36.15, WALKWAY.top, -2.5],
};
/**
 * P3-034: a roof extract vent on the walkway landing's north east corner (M18, Ginko's "Down, behind the vent"): a galvanised
 * fan box on four short legs, its duct into the north wall. The rat tucks in under it (13 cm, a hide spot) while the worker
 * walks by; the ladder's top (the pole's exit, x 29.15) stays clear west of it.
 */
export const ROOF_VENT = { x0: 29.36, x1: 29.62, z0: -3.85, z1: -3.5, under: 0.13, h: 0.27 } as const;
/**
 * P3-034: bulkhead lamps on the south row's upper wall between its second floor windows, across the arcade from the roof
 * hooks (a swing out from the walkway faces this wall: lit, the rat and the wall read against each other).
 */
export const SOUTH_WALL_LAMPS = [26.0, 30.0, 34.0, 38.0].map((x) => [x, 5.75, SG.front] as Vec3Tuple);
/** The caged work lamps on the walkway's north rail (the roof lights the maintenance worker checks). */
export const WORK_LAMPS = [24.5, 28.0, 32.5, 36.5].map((x) => [x, WALKWAY.top + 0.75, WALKWAY.z0 + 0.05] as Vec3Tuple);
/**
 * The maintenance worker's stops on the walkway's middle line (P3-034, M18): under the work lamps at x 28.0 and 32.5, where
 * he turns to the rail and looks up at the lamp (the lamps at 24.5 and 36.5 are past his round).
 */
export const WORKER_LANE = [28.0, 32.5].map((x) => [x, WALKWAY.top, (WALKWAY.z0 + WALKWAY.z1) / 2] as Vec3Tuple);

/** More bicycles: the parlour's customers' three at the N5 shutters, the koban's police bicycle and a second one by it. */
export const EAST_BIKES = [
  { x: 21.0, z: -2.95, yaw: Math.PI + 0.04 },
  { x: 21.75, z: -2.95, yaw: Math.PI - 0.05 },
  { x: 22.5, z: -2.98, yaw: Math.PI + 0.02 },
  { x: 36.45, z: 2.95, yaw: 0.05 },
  { x: 37.15, z: 3.0, yaw: -0.04 },
] as const;

/** The elevated railway seen past the east exit (the gadoshita link): a girder across the street on two steel columns. */
export const TRACKS = { x: 44.0, y: 5.0, h: 0.7, zCols: [-3.6, 3.6] } as const;

/** Floor drains: street gutter pits under grates (`open_gutter_pit`, 0.66 m along x). */
export const DRAIN_A = { x: 10.5, z: 0.05 } as const;
export const DRAIN_B = { x: 30.0, z: 0.45 } as const;

/** An axis aligned floor rectangle (x0..x1, z0..z1). */
export interface FloorRect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/**
 * P7-309: a floor rectangle cut into plain rectangles round a small `pad` m square about each drain (the only pieces with
 * a hole). One slab with the hole in it triangulates into long slivers from the hole to the far corners, and the bake's
 * vertex light spread along them in hard edged wedges. The pieces tile the rectangle exactly (no gaps, no overlaps).
 * Drains are cut in x order; a drain whose square would cross another's is not expected (the arcade has one per half).
 */
export function floorPieces(x0: number, x1: number, z0: number, z1: number, drains: ReadonlyArray<{ x: number; z: number }>, pad: number): FloorRect[] {
  const out: FloorRect[] = [];
  let x = x0;
  for (const d of [...drains].sort((a, b) => a.x - b.x)) {
    const a = Math.max(x, d.x - pad);
    const b = Math.min(x1, d.x + pad);
    const c = Math.max(z0, d.z - pad);
    const e = Math.min(z1, d.z + pad);
    if (a > x) out.push({ x0: x, x1: a, z0, z1 });
    if (c > z0) out.push({ x0: a, x1: b, z0, z1: c });
    out.push({ x0: a, x1: b, z0: c, z1: e });
    if (e < z1) out.push({ x0: a, x1: b, z0: e, z1 });
    x = b;
  }
  if (x < x1) out.push({ x0: x, x1, z0, z1 });
  return out;
}

/** The two broken roof panes rain drips through (into drain_grate_a, and onto the tile where a puddle has spread). */
export const BROKEN_PANES = [
  { id: 'pane_a', x: 10.55, z: 0.05, spread: 0.12 },
  { id: 'pane_b', x: 15.2, z: -1.25, spread: 0.18 },
] as const;

/** Sodium lamps hanging from the trusses, one per 10 m. */
export const SODIUM_LAMPS = [5, 15, 25, 35].map((x) => ({ x, y: 4.6, z: x < SG.mid ? 0.6 : -0.6 }));

/**
 * The lantern line (Route A): a rope strung across the arcade from the ramen awning to the tobacconist's awning, red paper
 * lanterns hanging under it. A sagging parabola (8 cm at the middle); its ends lie on the two awnings' tops.
 */
export const LANTERN_LINE = {
  // It starts on the ramen awning by the wall (tied to an eye bolt in the fascia), so a rat on the awning steps onto it.
  from: [7.58, AWNING_TOP + 0.006, -3.8] as Vec3Tuple,
  to: [8.62, AWNING_TOP + 0.006, 3.32] as Vec3Tuple,
  radius: 0.006,
  sag: 0.08,
  /** Fractions along the line where a lantern hangs. */
  lanterns: [0.2, 0.36, 0.52, 0.68, 0.84],
} as const;

export function lanternLinePoints(n = 16): Vec3Tuple[] {
  const L = LANTERN_LINE;
  const out: Vec3Tuple[] = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    out.push([L.from[0] + (L.to[0] - L.from[0]) * u, L.from[1] + (L.to[1] - L.from[1]) * u - L.sag * 4 * u * (1 - u), L.from[2] + (L.to[2] - L.from[2]) * u]);
  }
  return out;
}
export const lanternLineAt = (u: number): Vec3Tuple => {
  const L = LANTERN_LINE;
  return [L.from[0] + (L.to[0] - L.from[0]) * u, L.from[1] + (L.to[1] - L.from[1]) * u - L.sag * 4 * u * (1 - u), L.from[2] + (L.to[2] - L.from[2]) * u];
};

/** P3-023: the points of any taut lantern line (a parabola of `sag` at the middle) and a point along it. */
export interface LineSpec {
  readonly from: Vec3Tuple;
  readonly to: Vec3Tuple;
  readonly sag: number;
}
export const linePointAt = (L: LineSpec, u: number): Vec3Tuple => [L.from[0] + (L.to[0] - L.from[0]) * u, L.from[1] + (L.to[1] - L.from[1]) * u - L.sag * 4 * u * (1 - u), L.from[2] + (L.to[2] - L.from[2]) * u];
export const linePoints = (L: LineSpec, n = 16): Vec3Tuple[] => Array.from({ length: n + 1 }, (_, i) => linePointAt(L, i / n));
export const eastLineAt = (u: number): Vec3Tuple => linePointAt(LANTERN_LINE_EAST, u);

export const SHOTENGAI_BALANCE: BalanceLine[] = [
  // Strung taut between the two awnings (no sway): the drawn rope is the line itself.
  { id: 'lantern_line', points: lanternLinePoints(), radius: LANTERN_LINE.radius, surface: 'cloth' },
  // P3-023: the east line from the pachinko canopy to the koban's roof (route D), the same cotton rope.
  { id: 'lantern_line_east', points: linePoints(LANTERN_LINE_EAST, 24), radius: LANTERN_LINE_EAST.radius, surface: 'cloth' },
  // The bicycle rack's wheel stop rail: steel, loud under the rat's claws.
  {
    id: 'bike_rail',
    points: [
      [BIKES.rail.x0, BIKES.rail.top - BIKES.rail.r, BIKES.rail.z],
      [BIKES.rail.x1, BIKES.rail.top - BIKES.rail.r, BIKES.rail.z],
    ],
    radius: BIKES.rail.r,
    surface: 'metal',
  },
];

export const SHOTENGAI_POLES: ClimbPole[] = [
  {
    id: 'ramen_drainpipe',
    kind: 'pipe',
    foot: [DRAINPIPE.x, 0, DRAINPIPE.z],
    top: [DRAINPIPE.x, AWNING_TOP, DRAINPIPE.z],
    radius: DRAINPIPE.r,
    // Against the shop front: the rat climbs on the arcade side of it (radial yaw 0 faces +z).
    arc: { mid: 0, half: (80 * Math.PI) / 180 },
    exit: [AWNING_RAMEN.x0 + 0.2, AWNING_TOP, -3.55],
  },
  {
    // P3-023 route D: the nobori banner's steel pole beside the pachinko canopy's west end, climbed on its arcade side (the
    // banner hangs on its west side) and mantled onto the canopy.
    id: 'nobori_pole',
    kind: 'pipe',
    foot: [NOBORI.x, 0, NOBORI.z],
    top: [NOBORI.x, AWNING_TOP, NOBORI.z],
    radius: NOBORI.r,
    arc: { mid: 0, half: (70 * Math.PI) / 180 },
    exit: [AWNING_PACHINKO.x0 + 0.2, AWNING_TOP, NOBORI.z],
  },
  {
    // P3-023 route E: the walkway ladder's east rail, climbed on its east side (the rungs are on its west side) up to the
    // landing beside it, 4.9 m.
    id: 'walkway_ladder',
    kind: 'pipe',
    foot: [LADDER.x1, 0, LADDER.z],
    top: [LADDER.x1, WALKWAY.top, LADDER.z],
    radius: LADDER.r,
    arc: { mid: Math.PI / 2, half: (70 * Math.PI) / 180 },
    exit: [WALKWAY.landing.x0 + 0.3, WALKWAY.top, LADDER.z],
  },
];

// ---- Bicycle patrol (P2-020) ---------------------------------------------------------------------------------------------

/**
 * The patrol officer's loop (M04: a lap every 60 s): in from the street past the west end, east along the south side 1.4 m
 * off the centre line (past the vending row, the tobacconist and the bicycle rack, 1.7 m off the machine fronts), a U turn
 * at the east end, west along the north side and out again. Starts and ends off stage on the street (x -4.5). Anchors
 * `bike_lane_<i>`; `BIKE_LANE_X_VENDING` is where an eastbound lap passes the vending row.
 */
export const BIKE_LANE_Z = 1.4;
export const BIKE_LANE: Vec3Tuple[] = (() => {
  const pts: Vec3Tuple[] = [[-4.5, 0, BIKE_LANE_Z], [0, 0, BIKE_LANE_Z], [20, 0, BIKE_LANE_Z], [37.4, 0, BIKE_LANE_Z]];
  for (let i = 1; i < 10; i++) {
    const th = (i / 10) * Math.PI;
    pts.push([Number((37.4 + BIKE_LANE_Z * Math.sin(th)).toFixed(3)), 0, Number((BIKE_LANE_Z * Math.cos(th)).toFixed(3))]);
  }
  pts.push([37.4, 0, -BIKE_LANE_Z], [20, 0, -BIKE_LANE_Z], [0, 0, -BIKE_LANE_Z], [-4.5, 0, -BIKE_LANE_Z]);
  return pts;
})();
export const BIKE_LANE_X_VENDING = 6.13;

// ---- Anchors -------------------------------------------------------------------------------------------------------------

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number };
const A = (x: number, y: number, z: number, yaw: number, pitch?: number): Anchor => ({ pos: [x, y, z], yaw, ...(pitch !== undefined ? { pitch } : {}) });
const HALF_PI = Math.PI / 2;
const lineMid = lanternLineAt(0.5);

/** Every anchor harness/data/regions.json lists for the arcade, plus helpers. Yaw 0 faces +z (south). Link anchors face the way the rat arrives. */
export const SHOTENGAI_ANCHORS: Record<string, Anchor> = {
  /** Under the noren in the ramen doorway, facing out into the arcade (link ramen_kitchen.noren_doorway). */
  ramen_noren: A(RAMEN_DOOR_X, 0, -3.72, 0, 0.25),
  /** In front of the tobacco machine's coin return, facing it (the yakuza drop, teal). */
  // P2-170: 0.2 m out (was 0.13): the coin return cup sticks 6.6 cm out of the front, and a rat at 0.13 put its snout and
  // whiskers into the cup and the capsule lying in it.
  drop_tobacco_machine: A(TOBACCO.x + TOBACCO.cup.dx, 0, TOBACCO_FRONT - 0.2, 0, 0.2),
  vending_row: A(6.13, 0, 2.55, 0, 0.2),
  bicycle_rack: A(13.9, 0, 1.45, 0, 0.2),
  drain_grate_a: A(DRAIN_A.x, 0, DRAIN_A.z, HALF_PI, 0.25),
  drain_grate_b: A(DRAIN_B.x, 0, DRAIN_B.z, -HALF_PI, 0.25),
  /** In the alley mouth, facing out into the arcade (link back_alley). */
  alley_mouth: A((ALLEY.x0 + ALLEY.x1) / 2, 0, 4.3, Math.PI, 0.2),
  /**
   * P3-023: in the pachinko's windbreak vestibule behind the automatic doors, facing out (link pachinko): a rat gets here
   * only through the open doors (they open for walkers, never for a rat outside), and one arriving here is let out by the
   * vestibule's mat switch.
   */
  pachinko_entrance: A(PACHINKO_DOOR_X, 0, -(SG.front + 0.42), 0, 0.2),
  /** P3-023: on the koban's door mat, facing out into the arcade (link koban, unbuilt). */
  koban_corner: A(34.2, 0, 2.3, Math.PI, 0.2),
  /** P3-023: on the roof walkway's east end by the hatch ladder, facing east (link rooftops). */
  roof_walkway: A(37.6, WALKWAY.top, (WALKWAY.z0 + WALKWAY.z1) / 2, HALF_PI, 0.2),
  /** On the lantern rope, halfway across (a respawn here starts on the line). */
  lantern_line: A(lineMid[0], lineMid[1] + LANTERN_LINE.radius, lineMid[2], 0.11),
  east_exit: A(39.3, 0, 0, -HALF_PI, 0.2),
  west_exit: A(0.7, 0, 0, HALF_PI, 0.2),
  // Helpers (not in regions.json).
  /** P2-170: a step out from the coin return (M04's cp_delivered): a rat spawned facing away keeps its haunches clear of the cup. */
  tobacco_front: A(TOBACCO.x + TOBACCO.cup.dx, 0, TOBACCO_FRONT - 0.32, Math.PI, 0.2),
  start: A(1.6, 0, 0.9, HALF_PI, 0.25),
  /** Route A: the foot of the drainpipe (facing it), on the ramen awning where the pipe's mantle lands, at the lantern line's
   *  start (facing along it), on the tobacconist's awning past the line's end, and on the cardboard under the awning's edge. */
  a_drainpipe: A(DRAINPIPE.x, 0, -3.62, Math.PI),
  /** P4-063: on the tile in front of the second vending machine's slot (M17's lose step marker by default), facing it. */
  m17_slot: A(VENDING.xs[1], 0, VENDING_FRONT - 0.12, 0),
  a_awning_ramen: A(AWNING_RAMEN.x0 + 0.2, AWNING_TOP, -3.55, HALF_PI),
  a_line_start: A(7.606, AWNING_TOP, -3.62, 0.145),
  a_line_end: A(8.68, AWNING_TOP, 3.62, Math.PI),
  a_card: A(8.95, 0.012, 2.9, 0),
  /** Route B: in front of the recycling bin (facing it), on its lid, and at the rail's east end. */
  b_bin: A(RECYCLE_BIN.x0 - 0.45, 0, BIKES.rail.z, HALF_PI),
  b_bin_top: A(11.62, RECYCLE_BIN.h, BIKES.rail.z, HALF_PI),
  b_rail_end: A(BIKES.rail.x1 - 0.05, BIKES.rail.top, BIKES.rail.z, HALF_PI),
  /** P2-025: the M05 sweeper's beat along the north half of the arcade floor, between the pawn shop and the east half. */
  sweep_w: A(12.0, 0, -1.0, Math.PI),
  sweep_e: A(21.0, 0, -1.0, Math.PI),
  /** P2-025: the floor a step out of the alley mouth, where a rat crossing the arcade comes in. */
  m05_mouth_out: A((ALLEY.x0 + ALLEY.x1) / 2, 0, 3.2, Math.PI, 0.2),
  /** P2-025: the floor in the sweeper's lane (staging for the m05_hose scenario). */
  m05_lane: A(16.5, 0, -1.0, HALF_PI, 0.25),
  /**
   * P2-033 (M09): Mori's post in front of the tobacco machine (facing it, the flashlight in the coin return), the cover on the
   * floor behind the bike rack's east end (between the rail and the shutters, watching him through the wheels), the can crate's
   * top, and the tile a step out of the pawn shop's shutter gap (M09's last checkpoint, facing west to the noren).
   */
  mori_post: A(TOBACCO.x + 0.1, 0, TOBACCO_FRONT - 0.7, 0, 0.2),
  m09_cover: A(15.05, 0, 3.77, -HALF_PI, 0.2),
  m09_crate: A(CAN_CRATE.x, CAN_CRATE.h, CAN_CRATE.z, -HALF_PI, 0.2),
  /**
   * P2-172: M09's start, at the alley mouth's front edge facing west down the south row: the parked bikes (the cover), the can
   * crate (the lure) and, behind the bikes, Mori at the tobacco machine are in frame (alley_mouth faced the north row's shutters).
   */
  m09_start: A(18.05, 0, 3.55, -HALF_PI - 0.06, 0.16),
  m09_gap_out: A((SHUTTER_GAP.x0 + SHUTTER_GAP.x1) / 2, 0, -SG.front + 0.4, -HALF_PI, 0.2),
  /**
   * P3-023 east half helpers. The pachinko front (on the tile a step out from the doors, facing them: M11's start) and a
   * walker's beat past the doors (they open for him). Route C: on the tobacconist's awning west of the tray, on the tray's
   * west end, at its east end, on the cabinet under it. Route D: the nobori pole's foot (facing it), on the canopy, at the
   * east lantern line's start (facing along it), on the koban roof past its end, at the roof's front edge over the mat.
   * Route E: the ladder's east rail (facing it, from the east), on the landing. M18: the part spots and the worker's lane.
   */
  pachinko_front: A(PACHINKO_DOOR_X, 0, -2.9, Math.PI, 0.2),
  pachinko_walk_w: A(23.6, 0, -2.45, HALF_PI),
  pachinko_walk_e: A(28.6, 0, -2.45, -HALF_PI),
  /**
   * M11 (P3-030): a customer's way in (on the tile before the doors, then the vestibule's inner end, where he goes on into
   * the hall), and where Haru waits for him, beside the doors' east half out of his way.
   */
  m11_cust_door: A(PACHINKO_DOOR_X - 0.25, 0, -3.35, Math.PI),
  m11_cust_in: A(PACHINKO_DOOR_X - 0.25, 0, -(SG.front + 0.66), Math.PI),
  m11_wait: A(PACHINKO_DOOR_X + 0.5, 0, -3.25, Math.PI, 0.2),
  c_awning: A(10.3, AWNING_TOP, (TRAY.z0 + TRAY.cableZ) / 2 - 0.02, HALF_PI),
  c_tray_w: A(TRAY.x0 + 0.15, TRAY.top, TRAY_PATH_Z, HALF_PI),
  c_tray_e: A(TRAY.x1 - 0.12, TRAY.top, TRAY_PATH_Z, HALF_PI),
  c_cabinet: A((CABINET.x0 + CABINET.x1) / 2, CABINET.h, (CABINET.z0 + CABINET.z1) / 2, HALF_PI),
  d_nobori: A(NOBORI.x, 0, NOBORI.z + 0.14, Math.PI),
  d_canopy: A(AWNING_PACHINKO.x0 + 0.2, AWNING_TOP, NOBORI.z, HALF_PI),
  d_line_start: A(LANTERN_LINE_EAST.from[0] - 0.02, AWNING_TOP, LANTERN_LINE_EAST.from[2] - 0.02, Math.atan2(LANTERN_LINE_EAST.to[0] - LANTERN_LINE_EAST.from[0], LANTERN_LINE_EAST.to[2] - LANTERN_LINE_EAST.from[2])),
  d_line_end: A(33.3, KOBAN.roof, 3.05, HALF_PI),
  d_roof_edge: A(33.3, KOBAN.roof, KOBAN.z0 + 0.12, Math.PI),
  e_ladder: A(LADDER.x1 + 0.12, 0, LADDER.z, -HALF_PI),
  e_landing: A((WALKWAY.landing.x0 + WALKWAY.landing.x1) / 2, WALKWAY.top, -3.4, HALF_PI),
  ...Object.fromEntries(Object.entries(ROOF_PARTS).map(([k, p]) => [`roof_part_${k}`, A(p.item[0], p.item[1], p.item[2], 0)])),
  // P3-034: where to stand to throw the line at each part's hook, and the vent's hide spot on the landing.
  ...Object.fromEntries(Object.entries(ROOF_HOOK_SPOTS).map(([k, p]) => [`roof_hook_${k}`, A(p[0], p[1], p[2], 0)])),
  roof_vent: A((ROOF_VENT.x0 + ROOF_VENT.x1) / 2, WALKWAY.top, (ROOF_VENT.z0 + ROOF_VENT.z1) / 2, Math.PI),
  /** On the walkway's middle line a step east of the ladder's landing, facing east along it (M18: up on the roof). */
  e_walkway: A(30.0, WALKWAY.top, (WALKWAY.z0 + WALKWAY.z1) / 2, HALF_PI),
  /**
   * P4-056 (M18): near the walkway's east end, west of the roof hatch's ladder and past the worker's round, facing west along
   * the walkway: where Denki meets Haru with the parts, and the parts' checkpoint.
   */
  roof_end: A(37.2, WALKWAY.top, (WALKWAY.z0 + WALKWAY.z1) / 2, -HALF_PI),
  ...Object.fromEntries(WORKER_LANE.map((p, i) => [`roof_lane_${i}`, A(p[0], p[1], p[2], HALF_PI)])),
  /** P2-020: the bicycle patrol's lane, point by point (`ActorSpawn.bike.lane`). */
  ...Object.fromEntries(BIKE_LANE.map((p, i) => [`bike_lane_${i}`, A(p[0], p[1], p[2], 0)])),
};

// ---- Stealth data ----------------------------------------------------------------------------------------------------------

/** The slot under each vending machine: out in the arcade, then in under the body (a pocket 13 cm tall, a hide spot). */
export const VENDING_GAPS: SqueezeGap[] = VENDING.xs.map((x, i) => ({
  id: `vending_gap_${i}`,
  a: [x, 0, VENDING_FRONT - 0.05],
  b: [x, 0, VENDING_FRONT + 0.23],
  height: VENDING.slotH,
  width: VENDING.slotW,
}));

export const SHOTENGAI_HIDE_SPOTS: HideSpot[] = [
  ...VENDING.xs.map((x, i): HideSpot => ({ id: `hide_vending_${i}`, kind: 'under', pos: [x, 0, VENDING_FRONT + 0.23], radius: 0.2 })),
  // P2-033: both are wide (wet umbrellas against the shutter, an 80 cm bent shutter): a rat carrying the capsule fits.
  { id: 'hide_umbrella_stand', kind: 'cloth', pos: [UMBRELLA_STAND.x + 0.05, 0, SG.front - 0.06], radius: 0.12, roomy: true },
  // P2-172: the pocket under the bent slat is 18 cm deep and 80 cm wide, so the rat lies along it (`along`, east or west) in the
  // middle of its depth: tucked in head on, its hindquarters and tail stuck out under the shutter while the HUD said HIDDEN.
  // The hide view looks in from the arcade (`view`): the pocket has no room for the arm along it.
  { id: 'hide_shutter_gap', kind: 'under', pos: [(SHUTTER_GAP.x0 + SHUTTER_GAP.x1) / 2, 0, -SG.front - 0.07], radius: 0.2, roomy: true, along: HALF_PI, view: Math.PI },
  // P3-034: under the roof vent on the walkway landing (M18).
  // The hide view looks in from the walkway (north): under the 13 cm box there is no room for the arm.
  { id: 'hide_roof_vent', kind: 'under', pos: [(ROOF_VENT.x0 + ROOF_VENT.x1) / 2, WALKWAY.top, (ROOF_VENT.z0 + ROOF_VENT.z1) / 2], radius: 0.2, view: Math.PI },
];

/** The deliver point: the tobacco machine's coin return cup (teal). Missions take what is carried here (`acceptsCarry`). */
export const TOBACCO_DROP: Interactable = {
  id: 'drop_tobacco',
  kind: 'deliver',
  // The cup's middle (it sticks out of the front, P2-170), in reach from drop_tobacco_machine.
  pos: [TOBACCO.x + TOBACCO.cup.dx, TOBACCO.cup.y, TOBACCO_FRONT - 0.033],
  radius: 0.2,
  prompt: 'Drop',
  acceptsCarry: true,
  needsCarry: true,
};

/**
 * Floor patches for footstep noise: wet tile everywhere (loud), flattened cardboard and cloth mats in front of shops
 * (quiet), so surface noise shows in the layout. x then z.
 */
export const FLOOR_SURFACES: Array<{ id: string; surface: Surface; min: [number, number]; max: [number, number]; yaw?: number }> = [
  // Route A lands here off the tobacconist's awning: soft cardboard under the awning's front edge, up to the machine.
  { id: 'card_tobacco', surface: 'cardboard', min: [8.35, 2.45], max: [10.05, TOBACCO_FRONT - 0.02] },
  // A sleeping spot of flattened boxes in front of the closed pharmacy.
  { id: 'card_pharmacy', surface: 'cardboard', min: [8.9, -3.86], max: [10.6, -2.95] },
  // The ramen shop's entrance mat (cloth) and the izakaya's.
  { id: 'mat_ramen', surface: 'cloth', min: [5.3, -3.86], max: [6.7, -3.2] },
  { id: 'mat_izakaya', surface: 'cloth', min: [17.3, -3.86], max: [18.7, -3.25] },
  // A strip of cardboard laid in front of the vending row (a shop owner's anti slip).
  { id: 'card_vending', surface: 'cardboard', min: [4.35, 2.2], max: [6.0, 2.95] },
  // P3-023: the pachinko's door mat out front, and the koban's (route D lands on it off the koban roof).
  { id: 'mat_pachinko', surface: 'cloth', min: [25.3, -3.82], max: [26.7, -3.35] },
  { id: 'mat_koban', surface: 'cloth', min: [33.0, 1.7], max: [34.8, KOBAN.z0 - 0.14] },
];

/**
 * P2B-029: two hand placed clusters of reacting clutter on the open tile in from the west entrance (the rat's way in from
 * the street): dropped change (coins and caps) and receipts (strips, a crumpled one, a butt).
 */
export const SG_CLUSTERS = {
  coins: [2.4, 0, 0.9] as [number, number, number],
  receipts: [2.85, 0, 0.78] as [number, number, number],
} as const;

/** Footprints the clutter scatter must leave alone (x then z). */
export const SCATTER_AVOID: Array<{ min: [number, number]; max: [number, number] }> = [
  { min: [4.2, VENDING_FRONT - 0.1], max: [8.05, 4] },
  { min: [TOBACCO.x - 0.5, TOBACCO_FRONT - 0.15], max: [TOBACCO.x + 0.5, 4] },
  { min: [12.1, 1.8], max: [15.9, 4] },
  { min: [RECYCLE_BIN.x0 - 0.05, RECYCLE_BIN.z0 - 0.05], max: [RECYCLE_BIN.x1, 4] },
  { min: [UMBRELLA_STAND.x - 0.25, UMBRELLA_STAND.z - 0.25], max: [UMBRELLA_STAND.x + 0.25, 4] },
  { min: [CAN_CRATE.x - CAN_CRATE.w / 2 - 0.3, CAN_CRATE.z - CAN_CRATE.d / 2 - 0.45], max: [CAN_CRATE.x + CAN_CRATE.w / 2 + 0.2, 4] },
  { min: [DRAIN_A.x - 0.45, DRAIN_A.z - 0.25], max: [DRAIN_A.x + 0.45, DRAIN_A.z + 0.25] },
  { min: [RAMEN.door.x0 - 0.1, -4], max: [RAMEN.door.x1 + 0.1, -3.5] },
  { min: [DRAINPIPE.x - 0.15, -4], max: [DRAINPIPE.x + 0.15, -3.5] },
  { min: [ALLEY.x0, 3.5], max: [ALLEY.x1, 4.5] },
  // P3-023: the pachinko doors and the nobori, the parked bicycles, the koban, the ladder, the cabinet.
  { min: [PACHINKO.door.x0 - 0.2, -4], max: [PACHINKO.door.x1 + 0.2, -3.0] },
  { min: [NOBORI.x - 0.45, -3.8], max: [NOBORI.x + 0.2, -3.2] },
  { min: [20.4, -4], max: [23.1, -1.9] },
  { min: [KOBAN.x0 - 0.2, 1.8], max: [KOBAN.x1 + 0.15, 4] },
  { min: [35.9, 1.9], max: [37.7, 4] },
  { min: [LADDER.x0 - 0.15, -4], max: [LADDER.x1 + 0.2, -3.35] },
  { min: [CABINET.x0 - 0.1, CABINET.z0 - 0.1], max: [CABINET.x1 + 0.1, 4] },
  ...FLOOR_SURFACES.map((p) => ({ min: p.min, max: p.max })),
];

// ---- Signs -----------------------------------------------------------------------------------------------------------------

export interface PlacedSign {
  id: string;
  spec: SignSpec;
  pos: Vec3Tuple;
  yaw: number;
  /** Point light that spills the sign's colour onto the floor (counts against the region's light budget). */
  spill?: { intensity: number; distance: number; offset: Vec3Tuple };
  /** P3-023: draw with this (earlier) sign's face and textures: the same words and look, no second canvas in GPU memory. */
  faceOf?: string;
}

/** Signs. Every text is a word from src/data/signage/words.json (the tests check it). */
export const SHOTENGAI_SIGNS: PlacedSign[] = [
  // The arch over the west entrance, read from inside the arcade: Kurohama shopping street.
  { id: 'arch_west', spec: { style: 'box', lines: ['黒浜', '商店街'], orientation: 'h', width: 2.6, height: 1.0, color: '#e2382b', ground: '#efe6cc', ink: '#1a1408', seed: 201 }, pos: [0.25, 6.0, 0], yaw: HALF_PI },
  { id: 'ramen_box', spec: { style: 'box', lines: ['ラーメン'], orientation: 'h', width: 1.7, height: 0.42, color: '#e2382b', ground: '#f4ead2', ink: '#a01c14', seed: 202 }, pos: [RAMEN_DOOR_X, 2.62, -SG.front + 0.03], yaw: 0 },
  { id: 'noren', spec: { style: 'poster', lines: ['ラーメン'], orientation: 'h', width: 0.86, height: 0.42, color: '#24305a', ground: '#1d2a55', ink: '#efe6d2', seed: 203 }, pos: [RAMEN_DOOR_X, (RAMEN.hangTop + RAMEN.hangBottom) / 2, -SG.front + 0.05], yaw: 0 },
  { id: 'ramen_open', spec: { style: 'wood', lines: ['営業中'], orientation: 'v', width: 0.14, height: 0.42, color: '#efe6cf', seed: 204 }, pos: [RAMEN.door.x1 + 0.16, 1.35, -SG.front + 0.012], yaw: 0 },
  { id: 'pharmacy_closed', spec: { style: 'poster', lines: ['本日休業'], orientation: 'h', width: 0.42, height: 0.18, color: '#1a1408', ground: '#efe6cf', seed: 205 }, pos: [10.1, 1.45, -SG.front + 0.008], yaw: 0 },
  // A sign hung out over the arcade from the pharmacy (two faces back to back, read along the arcade both ways).
  { id: 'pharmacy_hang_e', spec: { style: 'box', lines: ['薬'], orientation: 'v', width: 0.36, height: 0.6, color: '#2a62c8', ground: '#eef4f8', ink: '#173f73', seed: 206 }, pos: [11.8, 3.35, -3.42], yaw: HALF_PI },
  { id: 'pharmacy_hang_w', spec: { style: 'box', lines: ['薬'], orientation: 'v', width: 0.36, height: 0.6, color: '#2a62c8', ground: '#eef4f8', ink: '#173f73', seed: 207 }, pos: [11.75, 3.35, -3.42], yaw: -HALF_PI },
  { id: 'pawn_box', spec: { style: 'box', lines: ['質屋'], orientation: 'h', width: 1.0, height: 0.36, color: '#5e7a4c', ground: '#e8e0d0', ink: '#22301a', seed: 208 }, pos: [14, 2.95, -SG.front + 0.03], yaw: 0 },
  { id: 'izakaya_neon', spec: { style: 'neon', lines: ['居酒屋'], orientation: 'h', width: 1.2, height: 0.48, color: '#ff3d8b', seed: 209 }, pos: [18, 3.15, -SG.front + 0.02], yaw: 0, spill: { intensity: 2.0, distance: 5, offset: [0, -1.4, 0.9] } },
  { id: 'izakaya_yakitori', spec: { style: 'wood', lines: ['焼き鳥'], orientation: 'v', width: 0.2, height: 0.62, color: '#efe6cf', seed: 210 }, pos: [16.62, 1.5, -SG.front + 0.012], yaw: 0 },
  { id: 'coffee_box', spec: { style: 'box', lines: ['喫茶'], orientation: 'h', width: 0.9, height: 0.36, color: '#ff9e3d', ground: '#2a1a10', ink: '#ffcf8a', seed: 211 }, pos: [2.0, 2.95, SG.front - 0.03], yaw: Math.PI },
  { id: 'vending_cold', spec: { style: 'sticker', lines: ['冷', '温'], orientation: 'h', width: 0.06, height: 0.12, color: '#2a62c8', lineColors: ['#2a62c8', '#c8281f'], seed: 212 }, pos: [VENDING.xs[1] - 0.3, 1.34, VENDING_FRONT - 0.012], yaw: Math.PI },
  { id: 'recycle_cans', spec: { style: 'sticker', lines: ['缶'], orientation: 'h', width: 0.1, height: 0.1, color: '#2ee6d6', ground: '#0d1a22', seed: 213 }, pos: [(RECYCLE_BIN.x0 + RECYCLE_BIN.x1) / 2, 0.42, RECYCLE_BIN.z0 - 0.003], yaw: Math.PI },
  { id: 'no_bikes', spec: { style: 'plate', lines: ['駐輪禁止'], orientation: 'h', width: 0.56, height: 0.18, color: '#e8e0d0', ground: '#e8e0d0', ink: '#c8281f', seed: 214 }, pos: [13.9, 1.55, SG.front - 0.01], yaw: Math.PI },
  { id: 'alley_keep_out', spec: { style: 'plate', lines: ['立入禁止'], orientation: 'h', width: 0.46, height: 0.16, color: '#e3b916', hazard: true, seed: 215 }, pos: [ALLEY.x0 - 0.16, 1.2, SG.pillar - 0.005], yaw: Math.PI },
  // East half (P3-023): the Golden Dragon's neon over its doors (its name and the parlour's), the automatic door plate on
  // the door head, the nobori banner beside the canopy, the koban's lit plate over its door, the staff only plate on the
  // walkway ladder, and the east arch (read from inside, like the west one).
  { id: 'pachinko_neon', spec: { style: 'neon', lines: ['パチンコ'], orientation: 'v', width: 0.5, height: 1.8, color: '#2ee6d6', seed: 216, ppm: 400 }, pos: [27.6, 3.6, -SG.front + 0.02], yaw: 0 },
  { id: 'kinryu_neon', spec: { style: 'neon', lines: ['金龍'], orientation: 'h', width: 1.9, height: 0.62, color: '#ffc23d', seed: 218, ppm: 300 }, pos: [25.6, 3.4, -SG.front + 0.02], yaw: 0 },
  { id: 'pachinko_auto_door', spec: { style: 'plate', lines: ['自動ドア'], orientation: 'h', width: 0.34, height: 0.08, color: '#e8e0d0', ground: '#e8e0d0', ink: '#1a1408', seed: 219 }, pos: [PACHINKO_DOOR_X, PACHINKO.door.h + 0.06, -PACHINKO.glassZ + 0.025], yaw: 0 },
  // P7-256: an "open" plate at rat height on the east window's kick panel (entrance detail; on the face atlas, no draw).
  { id: 'pachinko_open', spec: { style: 'plate', lines: ['営業中'], orientation: 'h', width: 0.24, height: 0.08, color: '#efe6cf', ground: '#efe6cf', ink: '#c8281f', seed: 222 }, pos: [27.35, 0.15, -SG.front + 0.012], yaw: 0 },
  { id: 'pachinko_nobori', spec: { style: 'poster', lines: ['金龍'], orientation: 'v', width: 0.34, height: 1.45, color: '#c8281f', ground: '#c8281f', ink: '#ffd84a', seed: 220, ppm: 400 }, pos: [NOBORI.x - 0.2, 2.12, NOBORI.z], yaw: 0 },
  { id: 'koban_box', spec: { style: 'box', lines: ['交番'], orientation: 'h', width: 0.66, height: 0.22, color: '#1d4f8c', ground: '#e6eff5', ink: '#173f73', seed: 217 }, pos: [34.2, 2.15, KOBAN.z0 - 0.02], yaw: Math.PI },
  { id: 'walkway_staff', spec: { style: 'plate', lines: ['関係者以外立入禁止'], orientation: 'h', width: 0.4, height: 0.09, color: '#e3b916', hazard: true, seed: 221 }, pos: [(LADDER.x0 + LADDER.x1) / 2, 1.55, LADDER.z + 0.03], yaw: 0 },
  { id: 'arch_east', spec: { style: 'box', lines: ['黒浜', '商店街'], orientation: 'h', width: 2.6, height: 1.0, color: '#e2382b', ground: '#efe6cc', ink: '#1a1408', seed: 201 }, pos: [SG.x1 - 0.25, 6.0, 0], yaw: -HALF_PI, faceOf: 'arch_west' },
];

// ---- Traversal routes (GAME.md "Traversal routes in every region") ---------------------------------------------------------

/**
 * P3-023 east half: three more routes off the floor (proof: scenarios shotengai_route_c, _d, _e).
 *   C "cable tray" (fast, loud): lantern_line, walk the rope onto the tobacconist's awning, east along it, jump and pull up
 *     onto the steel cable tray's west end (0.62 m), sprint it 28 m east along the south row over the bicycles, the alley
 *     mouth and the koban, drop onto the steel cabinet at its end, drop onto the tile, east_exit. Steel all the way: every
 *     step rings over a guard's head.
 *   D "east lantern line" (quiet, slow, above the eye line): pachinko_entrance (the doors let a rat out from inside), climb
 *     the nobori pole and mantle onto the canvas canopy, balance the east lantern line 8.4 m across the arcade onto the koban
 *     roof's tarp, walk off its front edge (2.4 m, a roll onto the cloth door mat), koban_corner. Cloth and rope: silent.
 *   E "roof walkway" (hidden, slow, a steel deck): pachinko_entrance, east along the shop fronts to the walkway ladder, climb
 *     its rail 4.9 m and mantle onto the landing, walk the steel grating east under the roof, roof_walkway.
 *
 * The two routes off the floor through the west half, each a real choice against walking the wet tile in the open:
 *   A "lantern line" (quiet, above the eye line, slow): ramen_noren, climb the ramen front's drainpipe (pole) and mantle onto
 *     the cloth awning, walk onto the lantern rope and balance 6.8 m across the arcade, onto the tobacconist's cloth awning,
 *     drop 2.2 m onto the flattened cardboard (a soft roll), drop_tobacco_machine. Cloth, rope and cardboard: almost silent.
 *   B "bike rail" (fast, low, loud): drop_tobacco_machine, jump and pull up onto the steel cans bin (0.62 m), step down onto
 *     the bicycle rack's steel wheel stop rail and run it behind the parked bikes (balance line, sprint 1.4 m/s), drop off its
 *     end, alley_mouth. Steel bin, steel rail: every landing and step rings.
 */
export const ROUTES = {
  A: { from: 'ramen_noren', to: 'drop_tobacco_machine', moves: ['pole climb', 'mantle', 'balance line', 'drop (roll on cardboard)'], surfaces: ['cloth', 'cloth', 'cardboard'] },
  B: { from: 'drop_tobacco_machine', to: 'alley_mouth', via: 'bicycle_rack', moves: ['jump', 'ledge grab and pull up', 'balance line (sprint)', 'drop'], surfaces: ['metal', 'metal'] },
  C: { from: 'lantern_line', to: 'east_exit', via: 'cable tray', moves: ['balance line', 'jump', 'ledge grab and pull up', 'sprint (steel tray, 28 m)', 'drop onto the steel cabinet', 'drop'], surfaces: ['cloth', 'cloth', 'metal', 'metal', 'tile'] },
  D: { from: 'pachinko_entrance', to: 'koban_corner', via: 'lantern_line_east', moves: ['pole climb (nobori)', 'mantle', 'balance line (8.4 m)', 'drop (roll on the koban mat)'], surfaces: ['cloth', 'cloth', 'cloth', 'cloth'] },
  E: { from: 'pachinko_entrance', to: 'roof_walkway', via: 'walkway ladder', moves: ['pole climb (ladder rail, 4.9 m)', 'mantle', 'walkway (steel grating, under the roof)'], surfaces: ['metal'] },
} as const;
