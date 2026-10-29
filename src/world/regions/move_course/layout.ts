/**
 * move_course layout (TECH.md "Movement feel", "How it is measured"): every measuring station in real meters, as plain
 * data so tests can check it without building meshes. x east, z north, y up, floor at y = 0. The rat is about 0.2 m long.
 *
 *   south end (z -7 to -2): open tile for the follow camera runs (FOLLOW); z -1.6: the slalom posts (SLALOM)
 *   south row (z 0 to 2):  run lane (west wall), jump wall, step boxes, gap set, drop tower
 *   middle (z 4 to 9):     ledges, wall kick chimney and single wall, balance lines, pole, broom, landing pads, gutter and rail
 *   north row (z 11 to 13): towel counter, spoon launcher, cord swing, guard look up shelf
 *
 * The balance lines (P2-061) are `BuiltRegion.balanceLines`, the pole and the broom handle (P2-062) `BuiltRegion.poles`, the
 * cord (P2-063) `BuiltRegion.swingCords`, the gutter and the rail (P2-064) `BuiltRegion.slides` and the spoon launcher
 * `BuiltRegion.launchers`.
 */
import type { ClimbPole } from '../../../systems/climb';

export type Vec3 = [number, number, number];

export interface CourseAnchor {
  pos: Vec3;
  yaw: number;
}

export interface CoursePose {
  pos: Vec3;
  target: Vec3;
}

export interface Station {
  id: string;
  /** What the station measures (TECH.md wording). */
  what: string;
  /** The named anchor the rat starts a measurement on (`s_<id>`). */
  anchor: CourseAnchor;
  /** Fixed review cameras: `<id>_side` and `<id>_three_quarter`. */
  side: CoursePose;
  three_quarter: CoursePose;
}

const E = Math.PI / 2; // yaw facing +x
const N = 0; // yaw facing +z

/** z0 was -2.0; P2-059 opened 5 m of plain tile at the south end for the follow camera runs (`FOLLOW`). */
export const ROOM = { x0: -8.5, x1: 9.0, z0: -7.0, z1: 14.2, wallHeight: 7.5 } as const;

/**
 * Follow camera floor (P2-059, scenario move_feel and the move_seq_camera_* sequences): open tile south of the stations.
 * `right`: walk forward (east) then hold right (north), 2 + 3 s; `back`: sprint back (west) for 3 s. Both face east.
 */
export const FOLLOW = {
  right: { pos: [-4.5, 0, -5.5] as Vec3, yaw: Math.PI / 2 },
  back: { pos: [5.5, 0, -4.5] as Vec3, yaw: Math.PI / 2 },
} as const;

export const RUN_LANE = { x: -7.6, z0: -1.5, z1: 13.8, halfWidth: 0.35, marked: [0, 8] as [number, number] } as const;

export const JUMP_WALL = { x0: -5.9, x1: -4.5, z0: 0.95, z1: 1.0, h: 1.2, ratZ: 0.8 } as const;

/** Step boxes: 0.4 m cubes in a row along x, 1.4 m apart, the rat starts 0.55 m south of each. */
export const STEP_BOXES = [
  { id: 'step_050', h: 0.5, x: -3.4 },
  { id: 'step_072', h: 0.72, x: -2.0 },
  { id: 'step_086', h: 0.86, x: -0.6 },
  { id: 'step_090', h: 0.9, x: 0.8 },
] as const;
export const STEP_Z = { z0: 1.0, z1: 1.4, half: 0.2 } as const;

/** Long jump gaps: three parallel deck lanes 0.3 m high, a 3 m run up, a gap, a 2.5 m landing deck. */
export const GAP_SET = { deck: 0.3, runup: [0, 3.0] as [number, number], landing: 2.5, halfWidth: 0.3, lanes: [
  { id: 'gap_100', gap: 1.0, x: 2.2 },
  { id: 'gap_160', gap: 1.6, x: 3.0 },
  { id: 'gap_220', gap: 2.2, x: 3.8 },
] } as const;

/** Drop tower: 0.4 m steel pillars; the rat walks off the east (+x) edge onto open tile. */
export const DROP_TOWER = { x0: 5.4, x1: 5.8, half: 0.2, pillars: [
  { id: 'drop_020', h: 0.2, z: 0.6 },
  { id: 'drop_050', h: 0.5, z: 1.6 },
  { id: 'drop_100', h: 1.0, z: 2.6 },
  { id: 'drop_250', h: 2.5, z: 3.6 },
  { id: 'drop_300', h: 3.0, z: 4.6 },
  { id: 'drop_650', h: 6.5, z: 5.6 },
  // P2-103: a 0.4 m drop for the Weighty landing recovery (0.25 to 0.6 m normal landings), south of the 0.2 m pillar.
  { id: 'drop_040', h: 0.4, z: -0.4 },
] } as const;

/** Ledges 0.10, 0.14 and 0.18 m above the 0.50 m full jump apex (grab, grab, no grab). */
export const LEDGES = { z0: 4.0, z1: 4.4, half: 0.3, blocks: [
  { id: 'ledge_010', h: 0.6, x: -4.4 },
  { id: 'ledge_014', h: 0.64, x: -3.6 },
  { id: 'ledge_018', h: 0.68, x: -2.8 },
] } as const;

/** Wall kick: a chimney of two walls 0.45 m apart (inner faces), 1.2 m tall, and a single 1.5 m wall. */
export const CHIMNEY = { inner: [-1.5, -1.05] as [number, number], thick: 0.1, z0: 4.0, z1: 4.6, h: 1.2 } as const;
export const SINGLE_WALL = { x0: 0.1, x1: 1.1, z0: 4.4, z1: 4.5, h: 1.5 } as const;

/**
 * Balance lines (P2-061) along +x, each 4 m end to end between a 0.25 m start platform and an end platform at the line's
 * top: a wire at 0.6 m, a slack rope at 0.6 m (sagging 4 cm, swaying up to 3 cm under the rat), a chopstick bridge at
 * 0.25 m (0.4 m chopsticks end to end on narrow rests) and a pipe at 0.4 m on brackets. `y` is the platform top (the
 * wire, rope and chopstick lie on it; the pipe's centre is at `y`, its top at `y + radius`). The rat starts a balance
 * measurement on the line itself (`on_<id>`, `onLine`) or walks on from the platform (`s_<id>`).
 */
export const BALANCE = {
  startX: -5.6,
  wire: { z: 6.2, y: 0.6, length: 4.0, radius: 0.002 },
  rope: { z: 6.9, y: 0.6, length: 4.0, radius: 0.006, sag: 0.04, slack: 0.03 },
  chopstick: { z: 7.6, y: 0.25, length: 4.0, radius: 0.004, piece: 0.4, rest: 0.034 },
  pipe: { z: 8.3, y: 0.4, length: 4.0, radius: 0.03 },
  platform: 0.25,
  /** The `on_<id>` anchors stand this far along the line from its start. */
  onLine: 0.06,
} as const;

/** The balance line ids (stations and `BuiltRegion.balanceLines`). */
export const BALANCE_LINES = ['wire', 'rope', 'chopstick', 'pipe'] as const;

/**
 * A brass bell on a short iron post on the wire's end platform, beside the line (P2-158: interact works on a balance
 * line). In reach (`reach`, horizontal) from the last ~15 cm of the wire; ringing it swings the bell for `swing` s.
 */
export const WIRE_BELL = { x: BALANCE.startX + BALANCE.wire.length + 0.04, z: BALANCE.wire.z + 0.08, post: 0.05, r: 0.012, reach: 0.2, swing: 1.2 } as const;
export type BalanceLineId = (typeof BALANCE_LINES)[number];

/** Centre polyline of a course balance line (world m): the rope a sagging parabola, the chopstick bridge one point per joint. */
export function balancePoints(id: BalanceLineId): Vec3[] {
  const B = BALANCE;
  if (id === 'wire') return [[B.startX - 0.01, B.wire.y + B.wire.radius, B.wire.z], [B.startX + B.wire.length + 0.01, B.wire.y + B.wire.radius, B.wire.z]];
  if (id === 'pipe') return [[B.startX, B.pipe.y, B.pipe.z], [B.startX + B.pipe.length, B.pipe.y, B.pipe.z]];
  if (id === 'chopstick') {
    const C = B.chopstick;
    const n = Math.round(C.length / C.piece);
    return Array.from({ length: n + 1 }, (_, i) => [B.startX - 0.01 + (i * (C.length + 0.02)) / n, C.y + C.radius, C.z] as Vec3);
  }
  const R = B.rope;
  const out: Vec3[] = [];
  for (let i = 0; i <= 16; i++) {
    const u = i / 16;
    out.push([B.startX - 0.01 + u * (R.length + 0.02), R.y + R.radius - R.sag * 4 * u * (1 - u), R.z]);
  }
  return out;
}

/** Top of a course balance line at its start (where `on_<id>` stands, `BALANCE.onLine` along it). */
export function balanceTop(id: BalanceLineId): number {
  const B = BALANCE;
  if (id === 'pipe') return B.pipe.y + B.pipe.radius;
  const r = id === 'wire' ? B.wire.radius : id === 'rope' ? B.rope.radius : B.chopstick.radius;
  const y = id === 'wire' ? B.wire.y : id === 'rope' ? B.rope.y : B.chopstick.y;
  // The rope sags along its parabola: about 0.06 m in, it is this much lower than at the platform.
  const sag = id === 'rope' ? B.rope.sag * 4 * ((B.onLine + 0.01) / (B.rope.length + 0.02)) * (1 - (B.onLine + 0.01) / (B.rope.length + 0.02)) : 0;
  return y + 2 * r - sag;
}

export const POLE = { x: -0.2, z: 6.6, h: 1.2, radius: 0.012 } as const;
/** A broom leaning on a cabinet: handle from the floor to 1.35 m against the cabinet face. */
export const BROOM = { foot: [0.6, 0.06, 6.95] as Vec3, top: [0.6, 1.35, 7.27] as Vec3, radius: 0.012, cabinet: { x0: 0.2, x1: 1.0, z0: 7.3, z1: 7.7, h: 1.4 } } as const;

/**
 * The course's free standing climbables (P2-062, TECH.md "Traversal", Pole climb): the 1.2 m steel pole (all the way
 * round) and the broom handle, climbed from just over its head (7 cm, taken from the floor in a hop) up to the cabinet
 * it leans on (the front of the handle only, its back is to the cabinet; at the top a mantle onto the cabinet).
 */
export function coursePoles(): ClimbPole[] {
  const B = BROOM;
  const d: Vec3 = [B.top[0] - B.foot[0], B.top[1] - B.foot[1], B.top[2] - B.foot[2]];
  const k = (BROOM_GRIP - B.foot[1]) / d[1];
  return [
    { id: 'pole', kind: 'pipe', foot: [POLE.x, 0, POLE.z], top: [POLE.x, POLE.h, POLE.z], radius: POLE.radius },
    {
      id: 'broom',
      kind: 'wood',
      foot: [B.foot[0] + d[0] * k, BROOM_GRIP, B.foot[2] + d[2] * k],
      top: [...B.top],
      radius: B.radius,
      arc: { mid: Math.PI, half: (75 * Math.PI) / 180 },
      exit: [B.top[0], B.cabinet.h, B.cabinet.z0 + 0.075],
    },
  ];
}
/** The broom handle's climb starts this high (m), just over its 7 cm head. */
export const BROOM_GRIP = 0.085;

/** Landing pads at the foot of a 0.51 m steel deck (a 0.50 m drop onto a 1 cm pad). */
export const PADS = { deck: { x0: 1.0, x1: 4.0, z0: 9.0, z1: 9.4, h: 0.51 }, z0: 9.4, z1: 10.0, h: 0.01, half: 0.25, list: [
  { id: 'pad_tile', surface: 'tile', x: 1.3 },
  { id: 'pad_metal', surface: 'metal', x: 1.9 },
  { id: 'pad_wood', surface: 'wood', x: 2.5 },
  { id: 'pad_cloth', surface: 'cloth', x: 3.1 },
  { id: 'pad_cardboard', surface: 'cardboard', x: 3.7 },
] } as const;

/** Gutter (25 degrees, 2 m) and a rail beside it, each from a 0.85 m start block; both run out onto the floor (north). */
export const SLIDES = { angle: (25 * Math.PI) / 180, length: 2.0, top: 0.845, z0: 8.0, gutter: { x: 6.2, inner: 0.16, wall: 0.04 }, rail: { x: 7.4, radius: 0.01 }, block: 0.4 } as const;

/** The line the feet ride down a course slide (P2-064, `SlidePath.points`): from the top of its start block, 2 m at 25 degrees. */
export const slidePoints = (x: number): [Vec3, Vec3] => [
  [x, SLIDES.top, SLIDES.z0],
  [x, SLIDES.top - Math.sin(SLIDES.angle) * SLIDES.length, SLIDES.z0 + Math.cos(SLIDES.angle) * SLIDES.length],
];

/** Counter 0.9 m with a towel down its front, and a spoon launcher beside it. */
export const COUNTER = { x0: -1.6, x1: 0.4, z0: 12.2, z1: 12.9, h: 0.9, towel: { x: -1.0, half: 0.15 } } as const;
/**
 * The spoon launcher (P2-064, `spoonLauncherAt`): its block's front edge (the hinge) at `hingeZ`, the spoon pointing north
 * at the counter, so the bowl (the pad, 9.5 cm past the edge) is 0.49 m short of the counter's face. The rat starts
 * `runup` m south of the hinge facing it: a walking full jump over the block and its brick lands in the bowl.
 */
export const SPOON = { x: 0.1, hingeZ: 11.62, runup: 0.75 } as const;

/**
 * Cord swing (P2-063): a 0.6 m cord hanging from a 1.5 m beam over a 1.8 m gap between two 0.6 m decks. The pivot is
 * 0.6 m out from deck A, so deck B's near edge is 1.2 m past it (TECH.md: a release at the forward peak lands 1.2 to
 * 2.0 m from the pivot); deck B runs on to 2.8 m past it, room for the landing roll.
 */
export const CORD = { deckA: { x0: 2.0, x1: 2.8 }, deckB: { x0: 4.6, x1: 6.2 }, z0: 12.4, z1: 13.0, deck: 0.6, pivot: [3.4, 1.5, 12.7] as Vec3, length: 0.6 } as const;

/**
 * Thread-Line (P3-017) in the strip between the drop tower and the east wall. Hooks: two 0.6 m decks with a 2.5 m gap
 * between them (deck A z -0.8 to 0.4, deck B z 2.9 to 5.2, room for a landing roll) under a steel beam at 2.0 m on two posts (east of the decks,
 * so the side view from the west sees the whole swing); two hooks hang from the beam over the gap, each 0.6 m in from a
 * deck's edge. The rat starts on deck A 0.25 m from its edge facing the gap (north). Zip line: 4 m (10 degrees) from a
 * post on a 1.2 m platform down to a bracket on a low post; the rat starts on the platform under its high end.
 */
export const THREAD = {
  x: 8.0,
  half: 0.3,
  deck: 0.6,
  deckA: { z0: -0.8, z1: 0.4 },
  deckB: { z0: 2.9, z1: 5.2 },
  /** Beam bottom (m) and its posts' x (east of the decks) and z. */
  beam: { y: 2.0, postX: 8.62, z0: 0.25, z1: 3.05 },
  /** Hook points: the bottom of each screw eye (the beam bottom less the shank and the eye). */
  hooks: [
    { id: 'hook_a', z: 1.0 },
    { id: 'hook_b', z: 2.3 },
  ],
  hookY: 1.943,
  ratZ: 0.15,
  zip: {
    x: 8.55,
    from: [8.55, 1.72, 5.66] as Vec3,
    to: [8.55, 1.02, 9.65] as Vec3,
    radius: 0.0035,
    platform: { x0: 8.3, x1: 8.8, z0: 5.6, z1: 6.2, h: 1.2 },
    ratZ: 5.92,
    /** The low end's bracket: a post east of the line and an arm out to it. */
    lowPostX: 8.86,
  },
} as const;

/**
 * Sparring corner (P3-013, combat verbs; scenario move_feel combat rows and move_seq_dodge, _bite, _lunge) in the open
 * south east corner. A stuffed sack (`dummy`: a fight target with a collider, it wobbles when hit) stands on the floor;
 * `s_spar` faces it from `ratGap` m (in bite reach), `s_spar_lunge` from 1.3 m (a dodge forward, then a lunge), `s_spar_run`
 * from 2.5 m (a gallop lunge); `s_spar_open` faces west over open floor (the dodge and a missed lunge, nothing in reach).
 */
export const SPAR = {
  x: 7.6,
  dummy: { z: -4.3, radius: 0.045, height: 0.11 },
  ratGap: 0.2,
  lungeZ: -5.6,
  runZ: -6.75,
  open: { pos: [6.8, 0, -6.0] as Vec3, yaw: -Math.PI / 2 },
} as const;

/**
 * Guard look up (P2-065): a steel shelf with its top board at 2.1 m. The rat stands on the top board 6 cm in from its front
 * edge (`s_look_up`, facing out), so the cook's eye line to it passes over the edge, and the cook's spot (anchor
 * `cook_spot`, facing the shelf) is 1.0 m in front of the rat. The cook is spawned by the move_feel look up run
 * (`region('aiSpawn')`), never by the region: a guard would hear every other station.
 */
export const LOOK_UP = { x0: 6.6, x1: 7.8, z0: 12.6, z1: 13.0, boards: [0.7, 1.4, 2.1], rat: [7.2, 2.1, 12.66] as Vec3, cook: [7.2, 0, 11.66] as Vec3 } as const;

/**
 * Tight spaces (P2-071, scenario tight_spaces): a half buried drain pipe (inner radius 0.1 m, centre 8 cm up, so 18 cm of
 * headroom over a flat silt floor) and a low board on legs with a 12 cm crawl gap under it, both run along +x. The rat starts
 * on `anchor` 0.33 m before each mouth, facing in.
 */
export const TIGHT = {
  pipe: { x0: -6.6, x1: -5.4, z: 2.6, r: 0.1, cy: 0.08, wall: 0.006 },
  gap: { x0: -6.6, x1: -5.7, z0: 3.15, z1: 3.65, under: 0.12, board: 0.02 },
  approach: 0.33,
} as const;

/**
 * Rear up (P2-056): a 0.12 m crate right in front of the rat (its near face 0.17 m ahead of the feet, so the nose just
 * reaches it) and a painted floor mark 0.5 to 0.8 m behind the crate. From the follow camera a standing rat sees the
 * crate and the wall beyond it but not the mark; reared up, the camera rises to its eyes and the mark shows.
 */
export const REAR_CRATE = { x: -1.9, z: 2.2, crate: { z0: 2.37, z1: 2.52, half: 0.25, h: 0.12 }, mark: { z0: 3.02, z1: 3.32, half: 0.15 } } as const;

/**
 * Slalom (P2-107, scenario move_proof): four steel posts on a line along +x in the open strip between the follow floor and
 * the jump wall, 1.5 m apart. The proof weave (sprint east, then the stick 35 degrees either side of east, switched every
 * 0.65 s) passes each post about 0.3 m to the side on Weighty; the line sits on the middle of that weave, which starts
 * north first, so the rat's start (`start`) is 0.16 m south of the line. Nothing else runs here (the follow runs stay at
 * z -4.5 and -5.5, the station starts at z 0 and up).
 */
export const SLALOM = { z: -1.6, start: [-6.0, 0, -1.76] as Vec3, posts: [-3.46, -1.96, -0.45, 1.05], r: 0.015, h: 0.32 } as const;

/**
 * Snag lane (P2-089, scenario move_snag): three thin obstacles on one line along +x on the open floor south of the slalom,
 * each met head on from its start anchor (`s_<id>`, `runup` m west of it, facing east): a 3 cm round post (a chair leg),
 * a 3.2 cm square shelf leg (the kitchen's `shelf_metal` post) and a 5 cm square table leg. 1.5 m apart, so a sprint's
 * skid past one never reaches the next. Nothing else runs here (the follow runs stay at z -4.5 and -5.5).
 */
export const SNAG = {
  z: -2.6,
  runup: 0.9,
  items: [
    { id: 'snag_post', what: '3 cm round post', shape: 'round', x: 3.4, half: 0.015, h: 0.32 },
    { id: 'snag_shelf', what: '3.2 cm square shelf leg', shape: 'square', x: 4.9, half: 0.016, h: 0.6 },
    { id: 'snag_table', what: '5 cm square table leg', shape: 'square', x: 6.4, half: 0.025, h: 0.7 },
  ],
} as const;

/**
 * P4-004 wet tiles (GAME.md "Chapter 3 systems"): a 5.9 m lane of wet bath tile along +x on the open floor north of the pipe
 * balance line (`wet: true` floor colliders: grip x0.35, slips, the landing slide). The rat starts at `start` facing east
 * (`s_wet_lane`); a 0.4 m tiled block at the east end (`drop`) is the landing slide's ledge (`s_wet_drop` on it, facing west). The
 * start has open floor behind it (a block there swung the follow camera off the lane, `backOn`). The lane's collider top is
 * `top` (0.5 mm over the hall floor: the ground ray meets it first).
 */
export const WET_LANE = { x0: -7.1, x1: -1.2, z: 9.6, halfWidth: 0.35, top: 0.0005, start: -6.55, drop: { x0: -1.55, x1: -1.2, half: 0.25, h: 0.4 } } as const;

/**
 * P4-004 steam booth (GAME.md "Chapter 3 systems": Steam cover): a tiled alcove (a back wall north, a side wall west, open to
 * the south and east) on a slatted duckboard, a steam volume over the duckboard on a 13 s swell and thin cycle, and a
 * vent with a wisp of steam. The guard (spawned only by the steam_lab scenario, `region('aiSpawn')` at `steam_guard`) stands
 * `guard` facing west, so a rat walking the duckboard along `ratX` is 2.55 m from him and his eye line crosses the steam.
 */
export const STEAM_BOOTH = {
  x0: -6.8,
  x1: -5.5,
  z0: 10.45,
  z1: 11.85,
  wall: 0.06,
  h: 1.1,
  board: 0.015,
  ratX: -5.95,
  walk: [10.65, 11.65] as [number, number],
  guard: [-3.4, 0, 11.15] as Vec3,
  volumes: [
    // Low over the duckboard and centred on the rat's walk, so the cloud is thickest round a rat on the boards.
    { id: 'booth_steam', pos: [-5.95, 0.24, 11.15] as Vec3, radii: [0.42, 0.38, 0.6] as Vec3 },
  ],
  cycle: { period: 13, offset: 0 },
  bucket: { x: -6.55, z: 11.6, r: 0.085, h: 0.12 },
} as const;

/**
 * P4-004 slow gnaw (GAME.md "Chapter 3 systems"): two delicate old pages on a low plank in the open south west corner, each
 * weighted at its far end with a pebble, its near edge free to bite (`delicate` gnawables `page_a`, `page_b`). The rat
 * starts `approach` m south of each bite point facing it (`s_gnaw`, `s_gnaw_b`).
 */
export const GNAW_STATION = { z: -5.0, plank: { x0: -7.55, x1: -6.15, z0: -5.06, z1: -4.78, h: 0.012 }, pages: [{ id: 'page_a', x: -7.2 }, { id: 'page_b', x: -6.5 }], page: [0.1, 0.13] as [number, number], approach: 0.1 } as const;

/**
 * P4-005 gust station (GAME.md "Chapter 3 systems": Wind gusts) in the open strip between the landing pads (z 9 to 10) and
 * the cord swing's decks (z 12.4), east of the spoon launcher and west of the gutter's run out (x 6.2): no measuring run
 * passes here (the south floor is the follow camera runs' lane). A 0.5 m flat deck (`deck`, the push is measured on it,
 * `s_gust_deck` facing east), a 3 m wire over the gap from its east edge to a small far deck (`wire`, `s_gust_wire` on it
 * 0.3 m out, facing east), both inside one gust zone (`zone`, from 0.3 m up: a rat on the hall floor under the wire is out
 * of the wind) blowing north (`dir`). A rat the gust throws off the wire lands on the floor 0.5 m below, north of the wire.
 * A short laundry line on two posts south of the wire (upwind) snaps and leans with each gust.
 */
export const GUST_STATION = {
  h: 0.5,
  z: 11.4,
  deck: { x0: 1.85, x1: 2.6, z0: 10.85, z1: 12.15 },
  far: { x0: 5.6, x1: 5.85, z0: 11.15, z1: 11.65 },
  wire: { x0: 2.6, x1: 5.6, radius: 0.002 },
  /** The rat's start on the deck: 0.2 m in from its south edge, with 1.1 m of deck to drift north over. */
  deckStart: [2.2, 11.05] as [number, number],
  wireStart: 0.3,
  zone: { min: [1.75, 0.3, 10.8] as Vec3, max: [5.95, 1.6, 12.2] as Vec3, dir: [0, 1] as [number, number] },
  laundry: { posts: [[2.95, 10.98], [4.55, 10.98]] as Array<[number, number]>, top: 1.02, line: 0.98, r: 0.006, pieces: [3.3, 3.75, 4.2] },
} as const;

/**
 * P4-012 swim pool (GAME.md "Chapter 3 systems": Swimming) in the open south west floor between the gnaw plank and the
 * slalom strip, west of the follow floor's runs: a tank of 0.3 m of water (`surface`) on the hall floor. The interior
 * (`x0..x1`, `z0..z1`) is one still flow zone; a current runs east along the north wall (`current`, 0.3 m/s). Its edges: the
 * south wall is 0.12 m over the water (`low`: a rat climbs out onto its coping) and has a glass window (`glass`) so the side
 * camera sees the paws paddle under the surface; the north and west walls are 0.2 m over it (`high`: no climb out); the east
 * deck at the low height is the way in (a 0.21 m step east of it, `step`). `s_swim` stands on the deck facing west (the
 * station); `s_swim_pool` floats in the water on the measuring lane (`lane`, facing west), `s_swim_current` in the current.
 */
export const SWIM_POOL = {
  x0: -8.0,
  x1: -5.6,
  z0: -4.1,
  z1: -2.75,
  wall: 0.12,
  /** The south wall is thicker: a rat that climbs out stands on its 0.2 m coping (the pull up lands 0.11 m in). */
  south: 0.2,
  surface: 0.3,
  low: 0.42,
  high: 0.5,
  deck: { x0: -5.6, x1: -5.0 },
  step: { x0: -5.0, x1: -4.75, z0: -3.7, z1: -3.2, h: 0.21 },
  glass: { x0: -7.4, x1: -6.0 },
  lane: -3.45,
  /** The swimmer's start on the lane (feet `float` under the surface, 1.9 m of water ahead to the west wall). */
  start: -6.1,
  current: { x0: -7.9, x1: -5.7, z0: -3.06, z1: -2.76, strength: 0.3 },
  currentStart: [-7.4, -2.92] as [number, number],
  /** P5-005: the swim against the current: near its east end, facing west (upstream). */
  againstStart: [-6.0, -2.91] as [number, number],
} as const;

/** The wire's centre line (world m): from 1 cm inside the deck to 1 cm inside the far deck, its top 2 r over the deck tops. */
export function gustWirePoints(): [Vec3, Vec3] {
  const G = GUST_STATION;
  const y = G.h + G.wire.radius;
  return [[G.wire.x0 - 0.01, y, G.z], [G.wire.x1 + 0.01, y, G.z]];
}

/** The snag lane starts (P2-089): `s_snag_post`, `s_snag_shelf`, `s_snag_table`. */
export const SNAG_ANCHORS: Record<string, CourseAnchor> = Object.fromEntries(SNAG.items.map((it) => [`s_${it.id}`, { pos: [it.x - SNAG.runup, 0, SNAG.z] as Vec3, yaw: E }]));

/**
 * Proof starts (P2-107, move_proof): the full jump beside the 0.5 m step box (0.25 m south of its face, facing east, so
 * the side view has the box top behind the rat as a 0.5 m mark).
 */
export const PROOF_ANCHORS: Record<string, CourseAnchor> = {
  s_step_050_beside: { pos: [STEP_BOXES[0].x, 0, STEP_Z.z0 - 0.25], yaw: E },
  // P2-062: a run up 0.75 m south of the pole, for the grab from the air.
  s_pole_runup: { pos: [POLE.x, 0, POLE.z - 0.75], yaw: N },
};

const pose = (pos: Vec3, target: Vec3): CoursePose => ({ pos, target });

const stepBox = (b: (typeof STEP_BOXES)[number]): Station => ({
  id: b.id,
  what: `step box ${b.h} m`,
  anchor: { pos: [b.x, 0, STEP_Z.z0 - 0.55], yaw: N },
  side: pose([b.x - 0.7, 0.45, 0.75], [b.x, 0.4, 0.95]),
  three_quarter: pose([b.x - 0.55, 0.38, 0.0], [b.x, 0.35, 0.9]),
});

const dropPillar = (p: (typeof DROP_TOWER.pillars)[number]): Station => ({
  id: p.id,
  what: `drop tower ${p.h} m`,
  anchor: { pos: [(DROP_TOWER.x0 + DROP_TOWER.x1) / 2, p.h, p.z], yaw: E },
  side: pose([6.3, Math.min(p.h, 1.2) * 0.55 + 0.2, p.z - 1.15], [6.15, Math.min(p.h, 1.2) * 0.5, p.z]),
  three_quarter: pose([7.1, Math.min(p.h, 1.2) * 0.6 + 0.2, p.z - 0.75], [6.05, Math.min(p.h, 1.2) * 0.5, p.z]),
});

const gapLane = (l: (typeof GAP_SET.lanes)[number]): Station => ({
  id: l.id,
  what: `long jump gap ${l.gap} m`,
  anchor: { pos: [l.x, GAP_SET.deck, 0.3], yaw: N },
  side: pose([1.2, 0.6, 3.4], [l.x, 0.3, 3.4]),
  three_quarter: pose([1.45, 0.7, 2.0], [l.x, 0.3, 3.3]),
});

const ledge = (b: (typeof LEDGES.blocks)[number]): Station => ({
  id: b.id,
  what: `ledge ${b.h} m`,
  anchor: { pos: [b.x, 0, LEDGES.z0 - 0.45], yaw: N },
  // P2-109: close on the edge, where the grab, hang, shimmy and pull up happen (top at b.h, the face at LEDGES.z0): side on
  // from the west (the rat in profile against the face) and a high three quarter from the front right.
  side: pose([b.x - 0.62, b.h + 0.02, LEDGES.z0 - 0.12], [b.x - 0.05, b.h - 0.06, LEDGES.z0 - 0.02]),
  three_quarter: pose([b.x + 0.36, b.h + 0.14, LEDGES.z0 - 0.42], [b.x - 0.02, b.h - 0.05, LEDGES.z0]),
});

const pad = (p: (typeof PADS.list)[number]): Station => ({
  id: p.id,
  what: `landing pad ${p.surface}`,
  anchor: { pos: [p.x, PADS.deck.h, (PADS.deck.z0 + PADS.deck.z1) / 2], yaw: N },
  side: pose([p.x - 0.95, 0.35, 9.75], [p.x, 0.2, 9.7]),
  three_quarter: pose([p.x - 0.65, 0.5, 10.65], [p.x, 0.25, 9.6]),
});

const B = BALANCE;
const balance = (id: string, what: string, z: number, y: number): Station => ({
  id,
  what,
  anchor: { pos: [B.startX - B.platform / 2, y, z], yaw: E },
  side: pose([B.startX + 0.2, y + 0.12, z - 0.6], [B.startX + 0.2, y, z]),
  three_quarter: pose([B.startX - 0.65, y + 0.25, z - 0.55], [B.startX, y, z]),
});

/**
 * Close frame sequence poses (P2-057, P2-058): the rat at the size of the frame for the gallop, the landing roll and
 * the hard landing (`<station>_close_side`, `<station>_close_three_quarter`, used by the move_seq scenarios).
 */
const dropLand = (p: (typeof DROP_TOWER.pillars)[number], x: number): Record<string, CoursePose> => ({
  [`${p.id}_close_side`]: pose([x, 0.16, p.z - 0.62], [x, 0.04, p.z]),
  [`${p.id}_close_three_quarter`]: pose([x + 0.5, 0.24, p.z - 0.42], [x, 0.04, p.z]),
});
export const CLOSE_POSES: Record<string, CoursePose> = {
  run_lane_close_side: pose([RUN_LANE.x + 0.5, 0.11, 1.3], [RUN_LANE.x, 0.05, 1.3]),
  run_lane_close_three_quarter: pose([RUN_LANE.x + 0.42, 0.2, 0.75], [RUN_LANE.x, 0.05, 1.35]),
  ...dropLand(DROP_TOWER.pillars[2] as (typeof DROP_TOWER.pillars)[number], 6.3),
  ...dropLand(DROP_TOWER.pillars[4] as (typeof DROP_TOWER.pillars)[number], 6.25),
  // P2-081: side on at the towel's foot (floor to wall) and at the counter's top edge (wall to top), close enough to see
  // the spine curve through the corner.
  towel_close_side: pose([COUNTER.towel.x + 0.62, 0.15, COUNTER.z0 - 0.17], [COUNTER.towel.x, 0.13, COUNTER.z0 - 0.15]),
  towel_top_side: pose([COUNTER.towel.x + 0.62, COUNTER.h + 0.02, COUNTER.z0 - 0.06], [COUNTER.towel.x, COUNTER.h - 0.01, COUNTER.z0 - 0.04]),
  // P2-062: the towel climb from behind one shoulder, and the pole and the broom handle close up: side on and a rear three
  // quarter view at 0.3 to 0.6 m up (the rat climbs the pole's -z side and the front of the broom's handle).
  towel_close_three_quarter: pose([COUNTER.towel.x + 0.34, 0.42, COUNTER.z0 - 0.5], [COUNTER.towel.x, 0.36, COUNTER.z0 - 0.03]),
  // P2-063: the swing side on from the north (the beam's post is on the south side) and from a front three quarter (over
  // the gap toward deck B), close enough to see the cord bend at the paws.
  cord_close_side: pose([CORD.pivot[0] + 0.08, 1.06, CORD.pivot[2] + 0.78], [CORD.pivot[0] + 0.08, 1.03, CORD.pivot[2]]),
  cord_close_three_quarter: pose([CORD.pivot[0] + 0.7, 1.22, CORD.pivot[2] + 0.75], [CORD.pivot[0] - 0.05, 1.03, CORD.pivot[2]]),
  // P2-064: the gutter and the rail side on 0.35 m down (the gutter's walls are 4 cm: the camera looks over the near one),
  // and the spoon launcher side on and from behind the block, close enough to see the bowl flick up.
  gutter_close_side: pose([SLIDES.gutter.x - 0.62, 0.8, SLIDES.z0 + 0.35], [SLIDES.gutter.x, 0.66, SLIDES.z0 + 0.35]),
  gutter_close_three_quarter: pose([SLIDES.gutter.x - 0.55, 1.12, SLIDES.z0 + 0.05], [SLIDES.gutter.x, 0.6, SLIDES.z0 + 0.5]),
  rail_close_side: pose([SLIDES.rail.x + 0.62, 0.8, SLIDES.z0 + 0.35], [SLIDES.rail.x, 0.66, SLIDES.z0 + 0.35]),
  rail_close_three_quarter: pose([SLIDES.rail.x + 0.22, 1.2, SLIDES.z0 - 0.05], [SLIDES.rail.x, 0.6, SLIDES.z0 + 0.55]),
  // The frame sequences start standing in the bowl (anchor `s_spoon_pad`): the whole throw onto the counter side on and from
  // behind the block, and the spoon close up.
  spoon_pad_side: pose([SPOON.x + 1.65, 0.62, SPOON.hingeZ + 0.25], [SPOON.x, 0.5, SPOON.hingeZ + 0.25]),
  spoon_pad_three_quarter: pose([SPOON.x + 0.95, 0.62, SPOON.hingeZ - 0.77], [SPOON.x, 0.45, SPOON.hingeZ + 0.18]),
  spoon_pad_close_side: pose([SPOON.x + 0.62, 0.26, SPOON.hingeZ + 0.12], [SPOON.x, 0.17, SPOON.hingeZ + 0.12]),
  spoon_pad_close_three_quarter: pose([SPOON.x + 0.42, 0.36, SPOON.hingeZ - 0.42], [SPOON.x, 0.15, SPOON.hingeZ + 0.12]),
  pole_close_side: pose([POLE.x + 0.52, 0.46, POLE.z - 0.05], [POLE.x, 0.43, POLE.z - 0.04]),
  pole_close_three_quarter: pose([POLE.x + 0.3, 0.58, POLE.z - 0.42], [POLE.x, 0.44, POLE.z - 0.02]),
  broom_close_side: pose([BROOM.foot[0] + 0.6, 0.5, 6.98], [BROOM.foot[0], 0.44, 7.05]),
  broom_close_three_quarter: pose([BROOM.foot[0] + 0.34, 0.62, 6.6], [BROOM.foot[0], 0.46, 7.04]),
  // P2-102 Weighty frame sequences on the follow floor: side on where a 0.8 s sprint east (or a 1.0 s walk) reverses (about
  // 1.1 to 1.4 m east of the anchor), and a low three quarter view of the rat turning in place on the anchor.
  follow_right_close_side: pose([FOLLOW.right.pos[0] + 1.15, 0.17, FOLLOW.right.pos[2] - 0.85], [FOLLOW.right.pos[0] + 1.15, 0.05, FOLLOW.right.pos[2]]),
  follow_right_close_three_quarter: pose([FOLLOW.right.pos[0] - 0.36, 0.2, FOLLOW.right.pos[2] - 0.42], [FOLLOW.right.pos[0], 0.04, FOLLOW.right.pos[2]]),
  // P2-103 body weight sequences: the gait side on where a Weighty walk (z 1.3, `run_lane_close_side`), a sprint start at
  // about 1.8 m/s (z 0.3) and a steady sprint (z 3.6) pass; a low three quarter view of the sprint S turn on the follow
  // floor (from ahead of it, so the roll reads); the 0.4 m drop's landing strip side on.
  jump_wall_close_side: pose([(JUMP_WALL.x0 + JUMP_WALL.x1) / 2, 0.1, JUMP_WALL.ratZ - 0.5], [(JUMP_WALL.x0 + JUMP_WALL.x1) / 2, 0.06, JUMP_WALL.ratZ]),
  run_lane_gait_start_side: pose([RUN_LANE.x + 0.5, 0.11, 0.3], [RUN_LANE.x, 0.05, 0.3]),
  run_lane_gait_sprint_side: pose([RUN_LANE.x + 0.62, 0.12, 3.6], [RUN_LANE.x, 0.05, 3.6]),
  follow_right_bank_three_quarter: pose([FOLLOW.right.pos[0] + 3.45, 0.13, FOLLOW.right.pos[2] + 0.12], [FOLLOW.right.pos[0] + 2.1, 0.04, FOLLOW.right.pos[2] + 0.2]),
  ...dropLand(DROP_TOWER.pillars[6] as (typeof DROP_TOWER.pillars)[number], 6.0),
  // P2-104 committed jump: side on, far and high enough to frame a Weighty sprint jump's whole arc (about z 1.0 to 2.4).
  run_lane_air_side: pose([RUN_LANE.x + 1.45, 0.3, 1.75], [RUN_LANE.x, 0.24, 1.75]),
  // P2-107 proof views, side on where each preset's move happens: the sprint reversal 1.2 s east of the follow anchor (about
  // 2.2 to 2.8 m), the sprint stop 1.2 s up the run lane (about z 2.0 to 3.1), the full jump beside the 0.5 m step box.
  follow_right_reverse_side: pose([FOLLOW.right.pos[0] + 2.55, 0.2, FOLLOW.right.pos[2] - 0.95], [FOLLOW.right.pos[0] + 2.55, 0.05, FOLLOW.right.pos[2]]),
  run_lane_stop_side: pose([RUN_LANE.x + 0.85, 0.19, 2.5], [RUN_LANE.x, 0.05, 2.5]),
  step_050_beside_side: pose([STEP_BOXES[0].x, 0.3, STEP_Z.z0 - 1.0], [STEP_BOXES[0].x, 0.33, STEP_Z.z0 - 0.25]),
  // P2-061 balance wire: side on and a low front three quarter where the rat steps on and walks the first 0.5 m.
  wire_close_side: pose([BALANCE.startX + 0.36, BALANCE.wire.y + 0.08, BALANCE.wire.z - 0.52], [BALANCE.startX + 0.36, BALANCE.wire.y + 0.025, BALANCE.wire.z]),
  wire_close_three_quarter: pose([BALANCE.startX + 1.05, BALANCE.wire.y + 0.16, BALANCE.wire.z - 0.42], [BALANCE.startX + 0.3, BALANCE.wire.y + 0.025, BALANCE.wire.z]),
  // P4-004 wet lane: close on the gallop stop's slip (the stick let go 1.4 s into a sprint from s_wet_lane: the slip runs from
  // about x -3.6 to -2.9), side on from the north and a low three quarter from behind it.
  wet_lane_close_side: pose([-3.25, 0.2, 10.32], [-3.25, 0.05, 9.6]),
  wet_lane_close_three_quarter: pose([-4.05, 0.26, 10.12], [-3.15, 0.04, 9.6]),
  // P4-005 gust wire: the lean frame sequence close on a rat standing on the wire at `s_gust_wire` (x 2.9): from ahead of it
  // (looking back west along the wire, so the roll reads) and a three quarter from the north east (downwind).
  gust_wire_close_front: pose([3.36, GUST_STATION.h + 0.08, GUST_STATION.z + 0.03], [2.9, GUST_STATION.h + 0.04, GUST_STATION.z]),
  gust_wire_close_three_quarter: pose([3.22, GUST_STATION.h + 0.16, GUST_STATION.z + 0.36], [2.9, GUST_STATION.h + 0.035, GUST_STATION.z]),
  // P4-012 swim pool: side on from just over the waterline inside the tank (the head above the water, the paws paddling
  // under it, seen through the half clear water), and a front three quarter from over the water ahead of the swim, both on
  // the lane where a swim west from `s_swim_pool` passes (x -6.1 to -6.6).
  swim_pool_side: pose([-6.35, SWIM_POOL.surface + 0.016, SWIM_POOL.lane - 0.56], [-6.35, SWIM_POOL.surface - 0.012, SWIM_POOL.lane]),
  swim_pool_three_quarter: pose([-6.95, SWIM_POOL.surface + 0.13, SWIM_POOL.lane - 0.42], [-6.35, SWIM_POOL.surface - 0.02, SWIM_POOL.lane]),
  // P2-089 snag lane: from above and south of each obstacle, so the slide round it reads (the rat runs left to right).
  ...Object.fromEntries(SNAG.items.map((it) => [`${it.id}_close`, pose([it.x - 0.05, 0.42, SNAG.z - 0.42], [it.x, 0.02, SNAG.z])])),
};

/** Every station of the course, in TECH.md order. Anchor names are `s_<id>`, poses `<id>_side` and `<id>_three_quarter`. */
export const STATIONS: Station[] = [
  {
    id: 'run_lane',
    what: 'run lane (8 m marked tile)',
    anchor: { pos: [RUN_LANE.x, 0, 0], yaw: N },
    side: pose([RUN_LANE.x + 1.0, 0.25, 1.5], [RUN_LANE.x, 0.12, 1.5]),
    three_quarter: pose([RUN_LANE.x + 0.75, 0.35, 0.7], [RUN_LANE.x, 0.12, 1.5]),
  },
  {
    id: 'jump_wall',
    what: 'jump wall with 0.1 m height marks',
    anchor: { pos: [(JUMP_WALL.x0 + JUMP_WALL.x1) / 2, 0, JUMP_WALL.ratZ], yaw: E },
    // Far enough back to frame the double jump's 0.74 m apex with the rat's body (P2-057).
    side: pose([-5.2, 0.44, -0.55], [-5.2, 0.42, 0.9]),
    three_quarter: pose([-5.95, 0.5, -0.25], [-5.2, 0.4, 0.85]),
  },
  ...STEP_BOXES.map(stepBox),
  ...GAP_SET.lanes.map(gapLane),
  ...DROP_TOWER.pillars.map(dropPillar),
  ...LEDGES.blocks.map(ledge),
  {
    id: 'chimney',
    what: 'wall kick chimney 0.45 m wide, 1.2 m tall',
    anchor: { pos: [(CHIMNEY.inner[0] + CHIMNEY.inner[1]) / 2, 0, (CHIMNEY.z0 + CHIMNEY.z1) / 2], yaw: N },
    // P3-002: down the open end of the channel (the rat zig-zags across the frame up to the 1.2 m top), and from over the
    // open end looking down between the walls.
    side: pose([-1.275, 0.72, 2.75], [-1.275, 0.68, 4.3]),
    three_quarter: pose([-0.85, 1.75, 3.0], [-1.275, 0.75, 4.3]),
  },
  {
    id: 'single_wall',
    what: 'single wall for a wall kick',
    anchor: { pos: [0.6, 0, SINGLE_WALL.z0 - 0.3], yaw: N },
    side: pose([1.55, 0.5, 4.0], [0.6, 0.4, 4.15]),
    three_quarter: pose([1.3, 0.5, 3.35], [0.6, 0.4, 4.2]),
  },
  balance('wire', 'balance wire 4 m at 0.6 m', B.wire.z, B.wire.y),
  balance('rope', 'slack rope 4 m at 0.6 m', B.rope.z, B.rope.y),
  balance('chopstick', 'chopstick bridge 4 m at 0.25 m', B.chopstick.z, B.chopstick.y),
  balance('pipe', 'pipe 4 m at 0.43 m', B.pipe.z, B.pipe.y + B.pipe.radius),
  {
    id: 'pole',
    what: 'pole 1.2 m',
    anchor: { pos: [POLE.x, 0, POLE.z - 0.25], yaw: N },
    side: pose([0.65, 0.5, 6.55], [POLE.x, 0.5, 6.55]),
    three_quarter: pose([0.4, 0.45, 5.9], [POLE.x, 0.45, 6.5]),
  },
  {
    id: 'broom',
    what: 'broom handle leaning on a cabinet',
    anchor: { pos: [0.6, 0, 6.6], yaw: N },
    side: pose([1.5, 0.6, 6.9], [0.62, 0.6, 7.1]),
    three_quarter: pose([1.3, 0.5, 6.15], [0.62, 0.5, 7.0]),
  },
  {
    id: 'rear_crate',
    what: 'rear up over a 0.12 m crate',
    anchor: { pos: [REAR_CRATE.x, 0, REAR_CRATE.z], yaw: N },
    side: pose([REAR_CRATE.x + 0.75, 0.3, 2.45], [REAR_CRATE.x, 0.1, 2.4]),
    three_quarter: pose([REAR_CRATE.x + 0.55, 0.45, 1.75], [REAR_CRATE.x, 0.1, 2.5]),
  },
  {
    id: 'towel',
    what: 'towel on a 0.9 m counter',
    anchor: { pos: [COUNTER.towel.x, 0, COUNTER.z0 - 0.35], yaw: N },
    side: pose([-0.1, 0.5, 11.9], [COUNTER.towel.x, 0.5, 12.15]),
    three_quarter: pose([-0.35, 0.45, 11.2], [COUNTER.towel.x, 0.45, 12.1]),
  },
  {
    id: 'launcher',
    what: 'spoon launcher beside the 0.9 m counter',
    anchor: { pos: [SPOON.x, 0, SPOON.hingeZ - SPOON.runup], yaw: N },
    side: pose([1.75, 0.62, 11.85], [SPOON.x, 0.5, 11.85]),
    three_quarter: pose([1.05, 0.62, 10.85], [SPOON.x, 0.45, 11.8]),
  },
  {
    id: 'cord',
    what: 'hanging cord 0.6 m over a 1.8 m gap',
    anchor: { pos: [(CORD.deckA.x0 + CORD.deckA.x1) / 2, CORD.deck, CORD.pivot[2]], yaw: E },
    side: pose([3.95, 1.05, 14.1], [3.95, 0.95, 12.7]),
    three_quarter: pose([2.8, 1.25, 13.65], [3.75, 0.98, 12.7]),
  },
  {
    id: 'hook',
    what: 'Thread-Line: two hooks over a 2.5 m gap between 0.6 m decks',
    anchor: { pos: [THREAD.x, THREAD.deck, THREAD.ratZ], yaw: N },
    // Side on from the west (the posts are on the east side) and a high three quarter from behind deck A.
    side: pose([6.5, 1.25, 1.05], [THREAD.x, 1.2, 1.05]),
    three_quarter: pose([7.3, 1.45, -0.75], [THREAD.x, 1.1, 1.15]),
  },
  {
    id: 'zip',
    what: 'Thread-Line: a 4 m zip line at 10 degrees from a 1.2 m platform',
    anchor: { pos: [THREAD.zip.x, THREAD.zip.platform.h, THREAD.zip.ratZ], yaw: N },
    side: pose([7.0, 1.2, 6.9], [THREAD.zip.x, 1.15, 6.9]),
    three_quarter: pose([7.65, 1.75, 5.0], [THREAD.zip.x, 1.15, 6.75]),
  },
  {
    id: 'spar',
    what: 'sparring sack 0.2 m in front (bite reach)',
    anchor: { pos: [SPAR.x, 0, SPAR.dummy.z - SPAR.ratGap], yaw: N },
    side: pose([SPAR.x - 0.42, 0.09, SPAR.dummy.z - 0.12], [SPAR.x, 0.05, SPAR.dummy.z - 0.12]),
    three_quarter: pose([SPAR.x - 0.3, 0.16, SPAR.dummy.z - 0.55], [SPAR.x, 0.05, SPAR.dummy.z - 0.1]),
  },
  {
    id: 'spar_lunge',
    what: 'sparring sack 1.3 m in front (dodge forward, then lunge)',
    anchor: { pos: [SPAR.x, 0, SPAR.lungeZ], yaw: N },
    side: pose([SPAR.x - 0.72, 0.14, -4.85], [SPAR.x, 0.05, -4.85]),
    three_quarter: pose([SPAR.x - 0.45, 0.22, -5.35], [SPAR.x, 0.05, -4.7]),
  },
  {
    id: 'spar_run',
    what: 'sparring sack 2.45 m in front (gallop lunge)',
    anchor: { pos: [SPAR.x, 0, SPAR.runZ], yaw: N },
    side: pose([SPAR.x - 1.0, 0.22, -5.2], [SPAR.x, 0.05, -5.2]),
    three_quarter: pose([SPAR.x - 0.5, 0.3, -6.0], [SPAR.x, 0.05, -4.8]),
  },
  {
    id: 'spar_open',
    what: 'open floor facing west (dodge, missed lunge)',
    anchor: { pos: SPAR.open.pos, yaw: SPAR.open.yaw },
    side: pose([SPAR.open.pos[0] + 0.3, 0.11, SPAR.open.pos[2] - 0.5], [SPAR.open.pos[0] + 0.3, 0.04, SPAR.open.pos[2]]),
    three_quarter: pose([SPAR.open.pos[0] - 0.2, 0.17, SPAR.open.pos[2] + 0.38], [SPAR.open.pos[0] + 0.3, 0.04, SPAR.open.pos[2]]),
  },
  {
    id: 'gutter',
    what: 'gutter slide 25 degrees, 2 m',
    anchor: { pos: [SLIDES.gutter.x, SLIDES.top, SLIDES.z0 - SLIDES.block / 2], yaw: N },
    side: pose([5.0, 0.95, 8.75], [SLIDES.gutter.x, 0.42, 8.75]),
    three_quarter: pose([5.25, 1.05, 7.3], [SLIDES.gutter.x, 0.45, 8.65]),
  },
  {
    id: 'rail',
    what: 'rail slide 25 degrees, 2 m',
    anchor: { pos: [SLIDES.rail.x, SLIDES.top, SLIDES.z0 - SLIDES.block / 2], yaw: N },
    side: pose([8.6, 0.85, 8.75], [SLIDES.rail.x, 0.42, 8.75]),
    three_quarter: pose([8.25, 1.05, 7.3], [SLIDES.rail.x, 0.45, 8.65]),
  },
  ...PADS.list.map(pad),
  {
    id: 'wet_lane',
    what: 'wet tile lane 5.9 m (grip x0.35, slips)',
    anchor: { pos: [WET_LANE.start, WET_LANE.top, WET_LANE.z], yaw: E },
    // Side on from the north where a sprint stop slips (about 3 to 4.5 m along; the pipe balance line is on the south side),
    // and low behind the start down the lane.
    side: pose([-3.6, 0.42, WET_LANE.z + 1.5], [-3.6, 0.05, WET_LANE.z]),
    three_quarter: pose([WET_LANE.start - 0.55, 0.32, WET_LANE.z - 0.6], [-4.6, 0.05, WET_LANE.z]),
  },
  {
    id: 'wet_drop',
    what: 'wet tile landing slide: walk off a 0.4 m block',
    anchor: { pos: [(WET_LANE.drop.x0 + WET_LANE.drop.x1) / 2, WET_LANE.drop.h, WET_LANE.z], yaw: -E },
    side: pose([-1.95, 0.4, WET_LANE.z - 1.25], [-1.95, 0.15, WET_LANE.z]),
    three_quarter: pose([-2.7, 0.45, WET_LANE.z - 0.85], [-1.8, 0.15, WET_LANE.z]),
  },
  {
    id: 'steam_booth',
    what: 'steam booth: a guard 2.5 m off sees through x0.3 at the thick phase',
    anchor: { pos: [STEAM_BOOTH.ratX, STEAM_BOOTH.board, STEAM_BOOTH.walk[0]], yaw: N },
    // From beside the guard looking into the booth, and low from the south east across the duckboard.
    side: pose([-3.2, 1.25, 11.15], [STEAM_BOOTH.ratX, 0.25, 11.15]),
    three_quarter: pose([-4.9, 0.45, 9.95], [STEAM_BOOTH.ratX, 0.2, 11.0]),
  },
  {
    id: 'gnaw',
    what: 'slow gnaw: two delicate pages on a plank',
    anchor: { pos: [GNAW_STATION.pages[0].x, 0, GNAW_STATION.z - GNAW_STATION.page[1] / 2 - GNAW_STATION.approach], yaw: N },
    side: pose([GNAW_STATION.pages[0].x + 0.42, 0.16, GNAW_STATION.z - 0.2], [GNAW_STATION.pages[0].x, 0.03, GNAW_STATION.z - 0.12]),
    three_quarter: pose([GNAW_STATION.pages[0].x - 0.3, 0.24, GNAW_STATION.z - 0.48], [GNAW_STATION.pages[0].x, 0.03, GNAW_STATION.z - 0.1]),
  },
  {
    id: 'gust_deck',
    what: 'wind gust: the push on a flat deck (the wire over the gap beside it is s_gust_wire)',
    anchor: { pos: [GUST_STATION.deckStart[0], GUST_STATION.h, GUST_STATION.deckStart[1]], yaw: E },
    side: pose([GUST_STATION.deckStart[0] + 0.15, GUST_STATION.h + 0.45, 13.3], [GUST_STATION.deckStart[0] + 0.15, GUST_STATION.h, 11.5]),
    three_quarter: pose([4.0, GUST_STATION.h + 0.55, 12.25], [2.4, GUST_STATION.h, 11.3]),
  },
  {
    id: 'swim',
    what: 'swim pool: 0.3 m of water, a 0.12 m glass edge (climb out), 0.2 m walls (no climb out), a current along the north wall',
    anchor: { pos: [-5.2, SWIM_POOL.low, SWIM_POOL.lane], yaw: -E },
    side: pose([-6.45, SWIM_POOL.surface + 0.015, SWIM_POOL.z0 - 0.62], [-6.45, SWIM_POOL.surface - 0.015, SWIM_POOL.lane]),
    three_quarter: pose([-4.6, SWIM_POOL.low + 0.32, -4.45], [-5.7, SWIM_POOL.surface + 0.05, SWIM_POOL.lane]),
  },
  {
    id: 'gnaw_b',
    what: 'slow gnaw: the second page (a held gnaw tears it)',
    anchor: { pos: [GNAW_STATION.pages[1].x, 0, GNAW_STATION.z - GNAW_STATION.page[1] / 2 - GNAW_STATION.approach], yaw: N },
    side: pose([GNAW_STATION.pages[1].x + 0.42, 0.16, GNAW_STATION.z - 0.2], [GNAW_STATION.pages[1].x, 0.03, GNAW_STATION.z - 0.12]),
    three_quarter: pose([GNAW_STATION.pages[1].x - 0.3, 0.24, GNAW_STATION.z - 0.48], [GNAW_STATION.pages[1].x, 0.03, GNAW_STATION.z - 0.1]),
  },
  {
    id: 'look_up',
    what: 'guard look up: cook spot 1.0 m from a 2.1 m shelf',
    anchor: { pos: LOOK_UP.rat, yaw: Math.PI },
    side: pose([5.8, 1.1, 11.2], [7.2, 1.3, 12.6]),
    three_quarter: pose([6.3, 0.35, 11.3], [7.2, 0.9, 12.5]),
  },
  {
    id: 'slalom',
    what: 'slalom: four posts 1.5 m apart for a sprint weave',
    anchor: { pos: SLALOM.start, yaw: E },
    // Side: high over the south strip, the whole weave in view; three quarter: low behind the start, down the line.
    side: pose([-1.2, 2.3, -5.2], [-1.2, 0, -1.5]),
    three_quarter: pose([SLALOM.start[0] - 0.9, 0.45, SLALOM.z - 0.55], [SLALOM.posts[1] as number, 0.05, SLALOM.z]),
  },
  {
    id: 'follow_right',
    what: 'follow camera floor: walk forward, then hold right',
    anchor: { pos: FOLLOW.right.pos, yaw: FOLLOW.right.yaw },
    side: pose([FOLLOW.right.pos[0] + 1.2, 0.35, FOLLOW.right.pos[2] - 1.0], [FOLLOW.right.pos[0] + 1.2, 0.1, FOLLOW.right.pos[2] + 1.0]),
    three_quarter: pose([FOLLOW.right.pos[0] - 0.6, 0.4, FOLLOW.right.pos[2] - 0.7], [FOLLOW.right.pos[0] + 0.6, 0.1, FOLLOW.right.pos[2] + 0.4]),
  },
  {
    id: 'follow_back',
    what: 'follow camera floor: sprint holding back',
    anchor: { pos: FOLLOW.back.pos, yaw: FOLLOW.back.yaw },
    side: pose([FOLLOW.back.pos[0] - 1.5, 0.35, FOLLOW.back.pos[2] - 1.2], [FOLLOW.back.pos[0] - 1.5, 0.1, FOLLOW.back.pos[2]]),
    three_quarter: pose([FOLLOW.back.pos[0] + 0.7, 0.4, FOLLOW.back.pos[2] - 0.7], [FOLLOW.back.pos[0] - 0.4, 0.1, FOLLOW.back.pos[2]]),
  },
];

/** Station groups for TECH.md wording (a station a row of move_targets.json names must be one of these or a group). */
export const STATION_GROUPS: Record<string, string[]> = {
  follow: ['follow_right', 'follow_back'],
  step_boxes: STEP_BOXES.map((b) => b.id),
  gap_set: GAP_SET.lanes.map((l) => l.id),
  drop_tower: DROP_TOWER.pillars.map((p) => p.id),
  ledges: LEDGES.blocks.map((b) => b.id),
  balance: ['wire', 'rope', 'chopstick', 'pipe'],
  landing_pads: PADS.list.map((p) => p.id),
  slides: ['gutter', 'rail'],
  thread_line: ['hook', 'zip'],
  sparring: ['spar', 'spar_lunge', 'spar_run', 'spar_open'],
  chapter3: ['wet_lane', 'wet_drop', 'steam_booth', 'gnaw', 'gnaw_b', 'gust_deck', 'swim'],
};

export const stationIds = (): string[] => STATIONS.map((s) => s.id);
