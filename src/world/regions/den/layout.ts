import type { BalanceLine } from '../../../systems/balance';
import type { Climbable } from '../../../systems/climb';
import type { HideSpot } from '../../../systems/hide';
import type { SqueezeGap } from '../../../systems/squeeze';
import type { Vec3Tuple } from '../../../core/events';

/**
 * The den (Nezumi-gumi home) in meters: pure data shared by the build, the unit tests and the verbs script.
 * x runs west (-) to east (+), z north (-) to south (+), y up. One 7.8 x 4 m brick chamber with a barrel vault 2.5 m high.
 *
 *   west room (x -3 to -1)   Haru's nest, the wardrobe, the shrine dais (70 cm) with the chopstick ladder
 *   brick pier (x -1 to -0.7) with an arch opening (z 0.7 to 2) filled by Miso's matchbox drawer chest: the squeeze gap
 *   middle room (x -0.7 to 0.45)  the stove and pantry on the north wall, Miso's shop stall on the south wall
 *   drain basin (x 0.45 to 2.65)  10 cm deep and 2.2 m wide (P2-066: no jump clears it), the wet pipe is a balance line
 *                                 across it, a ramp at the north end gets you out, shelves on the north wall over it
 *   east room (x 2.65 to 4.8)   Denki's bench (north), the pups' nests, Tetsu's tatami under the grate (south), the hatch (east wall)
 *
 * P2-066: the drain was 40 cm wide, which the double jump (and a plain sprint jump) cleared. It is 2.2 m now (TECH.md "Level
 * design rules": gaps over 2.1 m are never jumpable), so the den grew 1.8 m east and the east room moved with it (`EAST`).
 */
/** P2-066: how far the east room moved east when the drain widened from 0.4 to 2.2 m. */
const EAST = 1.8;

export const DEN = {
  x0: -3,
  x1: 3 + EAST,
  z0: -2,
  z1: 2,
  /** Where the side walls end and the vault starts. */
  wallTop: 1.6,
  /** Highest point of the vault (centre line z = 0). */
  vaultTop: 2.5,
  wallThickness: 0.2,
} as const;

/** The vault is a segment of a cylinder along x: it meets the side walls at `wallTop` and peaks at `vaultTop`. */
export function vaultShape(): { radius: number; centerY: number; halfAngle: number } {
  const halfChord = DEN.z1;
  const sagitta = DEN.vaultTop - DEN.wallTop;
  const radius = (halfChord * halfChord + sagitta * sagitta) / (2 * sagitta);
  return { radius, centerY: DEN.vaultTop - radius, halfAngle: Math.asin(halfChord / radius) };
}

/** Ceiling height at depth z (the vault arc). */
export function ceilingAt(z: number): number {
  const v = vaultShape();
  return v.centerY + Math.sqrt(Math.max(0, v.radius * v.radius - z * z));
}

export const TRENCH = { x0: 0.45, x1: 0.85 + EAST, depth: 0.1, rampZ0: -2, rampZ1: -1.4 } as const;

/**
 * P2-144: in the den hub only (between missions), old crate lids lie across the drain: slats along x, 1.2 cm thick (inside
 * the 2 cm auto step), so the walks from the hub spawn and from Ginko to Miso cross it instead of dropping in. Missions never
 * have it (M01's crossing is the wet pipe). Shown and given its collider by the `den:plank` event. P2-066: as long as the
 * wider drain and 48 cm wide (the straight walks cross it between z -0.6 and -1.0).
 */
export const HUB_PLANK = { x0: 0.34, x1: TRENCH.x1 + 0.11, z0: -1.08, z1: -0.6, top: 0.012 } as const;

/**
 * The wet pipe across the drain (M01 beat 4). P2-066: a 6 cm balance line (`DEN_BALANCE` wet_pipe), its top 1.5 cm over
 * the floor so the rat walks onto it from the bank (TECH.md: a walk on needs the top within 2 cm), its ends sunk into both
 * banks 20 cm past the edges.
 */
export const BRIDGE = { z: -0.5, x0: TRENCH.x0 - 0.2, x1: TRENCH.x1 + 0.2, radius: 0.03, topH: 0.015 } as const;

/** The brick pier splits the west room from the rest. The arch opening at z 0.7 to 2 is closed up to 0.45 m by the chest. */
export const PIER = { x0: -1, x1: -0.7, z0: -2, z1: 0.7, archBottom: 1.5 } as const;

export const CHEST = {
  /** Centre of the footprint (thickness along x, length along z). */
  cx: -0.85,
  cz: 1.35,
  thickness: 0.3,
  length: 1.3,
  /** Drawer stack (a 9.4 cm bottom row, five 7 cm rows) plus the 3 cm top plank. */
  height: 0.474,
  /**
   * The open drawer slot: centre z, opening height and width. 9 cm (P2-071): the crawling rat is a pose, not a squash, and
   * is 8.4 cm at the haunch, while the 9.2 cm walking capsule still stops at the mouth.
   */
  gapZ: 1.285,
  gapH: 0.09,
  /** Height of the bottom drawer row (the row with the slot). */
  row0: 0.094,
  gapW: 0.12,
} as const;

/**
 * The shrine dais. P2-066: 70 cm tall (was 40): over the full jump with a ledge grab (0.65 m), under the double jump with a
 * grab (0.86 m), so beat 2 is the ladder or a double jump plus grab, and the drop off it (over 0.6 m) is a landing roll. It
 * is 18 cm narrower (was cx -1.95, hx 0.5): the alley to the pier is 60 cm (between a 70 cm wall and the pier the camera
 * had no room in 45 or 55 cm, the rat half the frame) and the north west corner keeps 58 cm (the camera behind a rat in it).
 */
export const SHRINE = { cx: -2.01, cz: -1.63, hx: 0.41, hz: 0.35, h: 0.7 } as const;
/** The chopstick ladder on the dais' south face (normal +z). */
export const LADDER = { x: SHRINE.cx, faceZ: SHRINE.cz + SHRINE.hz, halfWidth: 0.07, height: SHRINE.h } as const;

export const STOVE = { cx: -0.4, cz: -1.72 } as const;
/** 34 cm wide, between the kitchen pipe (x 0.1) and the trench (x 0.45). */
export const PANTRY = { cx: 0.272, cz: -1.88 } as const;
export const STALL = { cx: -0.05, cz: 1.8 } as const;
export const BENCH = { cx: 2.0 + EAST, cz: -1.78 } as const;
/** Tetsu's raised tatami: dais plus mat, top 7.5 cm above the floor, under the grate. */
export const TETSU = { cx: 1.95 + EAST, cz: 1.3, hx: 0.55, hz: 0.35, top: 0.075 } as const;
export const WARDROBE = { cx: -2.85, cz: -0.35 } as const;
export const HATCH = { x: DEN.x1, z: -0.3 } as const;
export const KITCHEN_PIPE = { x: 0, z: -2 } as const;
export const NESTS = {
  haru: { x: -2.1, z: 1.05 },
  extra: [
    { x: -2.65, z: 1.65 },
    { x: -1.65, z: 1.7 },
  ],
  /** The sleeping pups M01 sneaks past: either side of the path to the hatch. */
  pups: [
    { x: 2.3 + EAST, z: 0.25 },
    { x: 2.45 + EAST, z: -0.85 },
    { x: 2.7 + EAST, z: 0.7 },
  ],
} as const;
/** P7-398: where the vault leak over Haru's nest lands (floor, just off the nest's west rim, in the nest camera's view). */
export const NEST_DRIP = { x: -2.28, z: 0.92 } as const;
/**
 * P6-005: Haru's keepsake shelf, on the west wall beside his nest: a low stand of two tiers (old wooden rulers on bottle caps
 * and matchboxes), one slot per core mission. The hub lays it (`src/hub/keepsakeShelf.ts`): dynamic, never in the den's build
 * or bake, so missions and the past never show it. Slots run from the nest end north, zigzag front and back, so the place
 * along the shelf picks exactly one keepsake.
 */
export const KEEPSAKE_SHELF = {
  /** The nest end and the far end (z). */
  zNest: 1.42,
  zFar: 0.3,
  slots: 30,
  front: { x0: DEN.x0 + 0.105, x1: DEN.x0 + 0.205, top: 0.055 },
  back: { x0: DEN.x0 + 0.005, x1: DEN.x0 + 0.105, top: 0.125 },
  /** The plank's thickness. */
  plank: 0.012,
} as const;

/** P6-005: where a slot's keepsake stands: on its tier's board, its centre (x, z), and the tier. */
export function keepsakeSlot(slot: number): { x: number; y: number; z: number; tier: 'front' | 'back' } {
  const S = KEEPSAKE_SHELF;
  const tier = slot % 2 === 0 ? 'front' : 'back';
  const t = S[tier];
  return { x: (t.x0 + t.x1) / 2, y: t.top, z: S.zNest + ((slot + 0.5) / S.slots) * (S.zFar - S.zNest), tier };
}

/** The sleepers of M01: belly height on the nest, nest angle and fur (three pups, three furs). */
export const DEN_PUPS = [
  { id: 'pup1', yaw: 0.8, fur: 0xa8967f, belly: 0xc9b8a2 },
  { id: 'pup2', yaw: 2.5, fur: 0xb89c80, belly: 0xd4c0a6 },
  { id: 'pup3', yaw: 4.2, fur: 0x8d8379, belly: 0xb9afa5 },
] as const;
export const PUP_BELLY_Y = 0.026;
/** The candle by Haru's nest (P2-114): behind her and to the right in the M01 opening view, off her walk to the ladder. */
export const NEST_CANDLE = { x: NESTS.haru.x + 0.35, z: NESTS.haru.z - 0.16 } as const;
/** The ceiling grate above Tetsu's mat. */
export const GRATE = { x: TETSU.cx + 0.18, z: TETSU.cz + 0.2, w: 0.5, d: 0.34 } as const;

/** Denki's bench: the top of its board (collider top, `den_bench`). */
export const BENCH_TOP = 0.23;

/**
 * P4-012 rising water (M28 "the den floods"): the floor islands a rat can stand on until the water covers them, lowest
 * first (collider tops of the props, `props.ts`): Tetsu's tatami, the stove's step box, Miso's stall shelf, the stove's
 * drum, Denki's bench (the past's bench is taller). The matchbox chest (0.474), the pantry (0.53) and the shrine dais
 * (0.7) stay above the 0.45 m flood. `DEN_FLOOD` is the flooded footprint, the level over the floor at the end and the time.
 */
export const DEN_FLOOD = { to: 0.45, over: 270 } as const;
export function denIslands(past: boolean): Array<{ id: string; top: number; at: [number, number] }> {
  return [
    { id: 'tetsu_mat', top: TETSU.top, at: [TETSU.cx, TETSU.cz] },
    { id: 'stove_step', top: 0.1, at: [STOVE.cx + 0.14, STOVE.cz - 0.05] },
    { id: 'stall', top: 0.17, at: [STALL.cx, STALL.cz] },
    { id: 'stove', top: 0.22, at: [STOVE.cx - 0.08, STOVE.cz - 0.13] },
    { id: 'bench', top: past ? 0.3 : BENCH_TOP, at: [BENCH.cx, BENCH.cz] },
  ];
}
/** Miso's pantry shelf (`den_pantry`): its footprint and the top the rat stands on. */
export const PANTRY_BOX = { x0: PANTRY.cx - 0.17, x1: PANTRY.cx + 0.17, z0: -2.0, z1: -1.8, top: 0.53 } as const;

/**
 * P2-066 traversal routes (GAME.md "Traversal routes in every region"): two alternative paths, listed in regions.json den notes.
 *
 * Pantry shelf run (`ROUTE_PANTRY`): from the middle room floor a full jump and a ledge grab put the rat on Miso's pantry
 * (0.53 m), then three wall shelves with her jars run east along the north wall over the drain (gaps 0.18 to 0.28 m, single
 * jumps), and a jump down lands on Denki's bench (0.23 m): the drain crossed high and dry, away from the flooding pipe.
 *
 * LED bead string (`LED_STRING`): from the bench's east end Denki's string of LED beads runs to a chopstick post by the hatch,
 * a balance line 20 cm over the pups' corner (sneak on it: its steps are half a footstep, on metal), and off its end onto the
 * hatch towel. Together with the pantry shelves it is a high way from the middle room to the hatch that never touches the
 * floor by the pups.
 */
export const SHELF = { z0: DEN.z0, z1: DEN.z0 + 0.22, thick: 0.025 } as const;
export const SHELVES = [
  { id: 'shelf_jars_1', x0: 0.62, x1: 1.22, top: 0.58 },
  { id: 'shelf_jars_2', x0: 1.48, x1: 2.08, top: 0.58 },
  { id: 'shelf_jars_3', x0: 2.3, x1: 3.02, top: 0.5 },
] as const;
/** Where the rat walks along the shelves (z) and where a scripted run of the pantry route starts (x, z). */
export const ROUTE_PANTRY = { lineZ: -1.89, start: [0.36, -1.15] as [number, number] } as const;
/** The LED string: centre line from the bench's east end down to the post by the hatch, its radius, and the post. */
export const LED_STRING = { from: [4.26, BENCH_TOP + 0.003, -1.62] as Vec3Tuple, to: [4.6, 0.205, -0.7] as Vec3Tuple, radius: 0.003, postGap: 0.035 } as const;
/** Where a scripted run of the LED route starts: on the floor in front of the bench's east end, facing it. */
export const ROUTE_BENCH = { start: [4.2, -1.22] as [number, number] } as const;
/**
 * The chopstick post the LED string is tied to: a little past the line's end and 5 cm to its east side, so a rat running
 * off the end goes past it (the drawn string bends round to it).
 */
export const LED_POST = (() => {
  const [ax, , az] = LED_STRING.from;
  const [bx, , bz] = LED_STRING.to;
  const l = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / l;
  const uz = (bz - az) / l;
  return { x: bx + ux * LED_STRING.postGap + uz * 0.05, z: bz + uz * LED_STRING.postGap - ux * 0.05, top: LED_STRING.to[1] + 0.02 };
})();

/**
 * The soft route (M01 beat 5): an old cloth runner from the pipe's east end to the hatch, between the pups, and a folded towel
 * in front of the hatch (where the LED string drops the rat). Cloth steps are a quarter of a concrete step's noise, so a rat
 * walking on it does not wake a pup 0.4 m away; on bare concrete it would.
 */
export const SOFT_ROUTE = {
  runner: [[TRENCH.x1 + 0.27, -0.5], [3.6, -0.45], [4.6, -0.32]] as Array<[number, number]>,
  width: 0.24,
  towel: { x0: 4.46, x1: 4.76, z0: -0.8, z1: -0.18 },
  top: 0.004,
} as const;

/**
 * A bare bulb hanging from the vault over the drain (P2-066): the flood light (floodFx), warm and dim while the drain is dry,
 * teal and bright as it floods. It lights the pipe crossing and the shelves; its 2.4 m reach stops short of the stove corner.
 */
export const DRAIN_LAMP = { x: TRENCH.x0 + 1.3, y: 1.05, z: -1.1, distance: 2.4 } as const;

/** Balance lines (P2-066): the wet pipe (removed while the flood covers it) and Denki's LED bead string. */
export const DEN_BALANCE: BalanceLine[] = [
  { id: 'wet_pipe', points: [[BRIDGE.x0, BRIDGE.topH - BRIDGE.radius, BRIDGE.z], [BRIDGE.x1, BRIDGE.topH - BRIDGE.radius, BRIDGE.z]], radius: BRIDGE.radius, surface: 'metal' },
  { id: 'led_string', points: [LED_STRING.from, LED_STRING.to], radius: LED_STRING.radius, surface: 'metal' },
];

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number; camYaw?: number; arm?: number };
const A = (x: number, y: number, z: number, yaw: number, pitch?: number): Anchor => ({ pos: [x, y, z], yaw, ...(pitch !== undefined ? { pitch } : {}) });
const HALF_PI = Math.PI / 2;

/**
 * The den hub between missions (P2-026): where Haru arrives and where the clan stands. Haru arrives in the east room
 * facing the hatch, Ginko waits by the hatch between the pups' nests (facing the room), Obaa Miso stands by her stove,
 * Tetsu sits in the middle of his tatami under the grate, facing the room (north). Yaw 0 faces +z.
 */
export const DEN_HUB = {
  // P2-144: 0.4 m further north than before, so the straight walk to Miso (and the one from Ginko) crosses the drain on
  // the hub's crate lid (HUB_PLANK) instead of dropping into the trench beside the pipe.
  spawn: { x: 1.5 + EAST, z: -0.7, yaw: HALF_PI },
  ginko: { x: 2.55 + EAST, y: 0, z: -0.32, yaw: -HALF_PI },
  miso: { x: -0.5, y: 0, z: -1.1, yaw: 0.35 },
  // Clear of the tea tray (west), the pillow (east) and the folded haori behind him (P2-026 shots: nose and tail touch nothing).
  tetsu: { x: TETSU.cx - 0.12, y: TETSU.top, z: TETSU.cz - 0.02, yaw: Math.PI },
  // P5-009: the den scenes' guests (denHubLogic `denGuests`), in person: Kobu west of the pups' nests, Denki west of the
  // Workshop spot by his bench (the spot and the LED string to its east stay free), both turned to the room.
  kobu: { x: 3.72, y: 0, z: 0.22, yaw: -2.7 },
  denki: { x: 3.4, y: 0, z: -1.35, yaw: 0.17 },
} as const;

/** Every anchor harness/data/regions.json lists for the den, plus helper anchors for screenshots and the verbs script. Yaw 0 faces +z. */
export const DEN_ANCHORS: Record<string, Anchor> = {
  // The M01 opening (P2-114 attempt 2): Haru on her nest seen three quarter from the front, close and low (0.52 m arm,
  // pitch 0.44 rad, about 25 degrees; the follow arm is 0.7 m), so the drawn rat is a little bigger than in follow play
  // (about 17% of a 720 px frame). Looking north east past her at the nest candle, the lantern pool and the drawer chest.
  spawn_nest: { ...A(NESTS.haru.x, 0, NESTS.haru.z - 0.04, 5.0, 0.44), camYaw: 2.4, arm: 0.52 },
  hatch: A(HATCH.x - 0.2, 0, HATCH.z, HALF_PI),
  shrine: A(SHRINE.cx, SHRINE.h, SHRINE.cz + 0.02, Math.PI),
  stove: A(STOVE.cx, 0, -1.3, Math.PI),
  pantry: A(PANTRY.cx, 0, -1.4, Math.PI),
  shop_stall: A(STALL.cx, 0, 1.4, 0),
  tetsu_mat: A(TETSU.cx - 0.15, TETSU.top, TETSU.cz, HALF_PI),
  denki_bench: A(BENCH.cx, 0, -1.3, Math.PI),
  wardrobe: A(WARDROBE.cx + 0.3, 0, WARDROBE.cz, -HALF_PI),
  // P3-031: out of the culvert from the back alley's drain (M16), facing north into the den, a step in from its mouth.
  drain_exit: A((TRENCH.x0 + TRENCH.x1) / 2, -TRENCH.depth, 1.2, Math.PI, 0.35),
  kitchen_pipe: A(KITCHEN_PIPE.x, 0, -1.68, Math.PI),
  // M02 start: a step in front of the pipe mouth, facing it.
  a_pipe_foot: A(KITCHEN_PIPE.x, 0, -0.95, Math.PI),
  // P2-076: out of the kitchen pipe's connector: a step into the room facing it, the camera in front of the mouth.
  a_pipe_out: A(KITCHEN_PIPE.x, 0, -1.3, 0, 0.35),
  // Helpers (not in regions.json).
  a_ladder: A(LADDER.x, 0, LADDER.faceZ + 0.28, Math.PI),
  a_chest_west: A(CHEST.cx - CHEST.thickness / 2 - 0.1, 0, CHEST.gapZ, HALF_PI),
  a_chest_east: A(CHEST.cx + CHEST.thickness / 2 + 0.1, 0, CHEST.gapZ, HALF_PI),
  a_bridge_west: A(BRIDGE.x0 - 0.25, 0, BRIDGE.z, HALF_PI),
  a_bridge_east: A(BRIDGE.x1 + 0.25, 0, BRIDGE.z, HALF_PI),
  a_pups: A(1.9 + EAST, 0, -0.3, HALF_PI),
  // P3-032 M16 flood scene (src/data/cutscenes/M16_flood.json): Haru west of Tetsu's mat (out of the first wide shot), then
  // north of the mat, facing Tetsu on it.
  m16_flood_haru: A(TETSU.cx - 0.6, 0, TETSU.cz - 0.85, 1.0),
  m16_flood_side: A(TETSU.cx - 0.35, 0, TETSU.cz - 0.6, 0.73),
  // P6-040 the den ceremony (src/data/cutscenes/CH5_end.json): Haru on the floor at Tetsu's left front, facing the mat.
  ch5_haru: A(TETSU.cx - 0.3, 0, TETSU.cz - 0.52, 0.35),
  // The same spot turned round to Obaa Miso (the scene's last shot, a cut).
  m16_flood_turn: A(TETSU.cx - 0.35, 0, TETSU.cz - 0.6, 3.99),
  // P4-029 M24 broth scene (src/data/cutscenes/M24_broth.json, in the middle room by the stove): Haru coming over from the
  // south facing Tetsu (sat at 0.12, -0.78), then beside him on his north east side, facing him.
  m24_broth_haru: A(0.32, 0, -0.3, -2.746),
  m24_broth_beside: A(0.38, 0, -1.02, -0.825),
  // P4-032 M28 (the flood night): the drain's mouth in the trench (the culvert to the alley, its current too strong to swim),
  // and the floor at the foot of the flood board up the shrine dais' south face (a restart at the dais faces it).
  m28_drain: A((TRENCH.x0 + TRENCH.x1) / 2, -TRENCH.depth, 1.75, 0),
  m28_board_foot: A(SHRINE.cx + 0.26, 0, SHRINE.cz + SHRINE.hz + 1.3, Math.PI),
  // P4-033 M28's flood scene (src/data/cutscenes/M28_flood.json): young Tetsu on the dais beside the saved pups (east of their
  // row, west of the board's head), looking back across the flooded den toward the grate.
  m28_cut_dais: A(SHRINE.cx + 0.2, SHRINE.h, SHRINE.cz + 0.03, 1.25),
  // P4-074 (MissionDef.cast): where the clan waits for Haru in a mission. West of Haru's nest, facing the way in from the
  // drawer slot (M07 Miso and Ginko, M16 Kobu and Ginko; clear of the extra nest at -2.65, 1.65); beside the kitchen pipe
  // for a den brief, ahead and west of the walk in (M02, M07); north of the hatch among the pups' nests (M01's end, M04's brief).
  cast_nest_a: A(-2.5, 0, 0.74, 1.4),
  cast_nest_b: A(-2.6, 0, 1.27, 1.9),
  cast_pipe: A(-0.3, 0, -1.28, 2.2),
  cast_hatch: A(HATCH.x - 0.3, 0, HATCH.z + 0.42, -2.2),
  // P4-074 M07 home scene (src/data/cutscenes/M07_home.json): Haru at her nest's east side facing Obaa Miso (at cast_nest_a),
  // a step closer for the hug, then beside the hug (north east of it) for Ginko's line.
  m07_home_haru: A(-2.02, 0, 1.0, -1.85),
  m07_home_hug: A(-2.12, 0, 0.98, -1.95),
  m07_home_close: A(-2.27, 0, 0.6, -0.75),
  // P2-066 traversal routes (ROUTES below): where each starts and ends.
  a_route_pantry: A(ROUTE_PANTRY.start[0], 0, ROUTE_PANTRY.start[1], Math.PI),
  a_route_bench: A(ROUTE_BENCH.start[0], 0, ROUTE_BENCH.start[1], Math.PI),
  a_route_led: A(LED_STRING.from[0], BENCH_TOP, LED_STRING.from[2] - 0.12, 0.35),
  // Den hub spots (P2-026, not in regions.json).
  ...hubAnchors(),
};


function hubAnchors(): Record<string, Anchor> {
  const h = DEN_HUB;
  return {
    hub_spawn: A(h.spawn.x, 0, h.spawn.z, h.spawn.yaw),
    hub_ginko: A(h.ginko.x, h.ginko.y, h.ginko.z, h.ginko.yaw),
    hub_miso: A(h.miso.x, h.miso.y, h.miso.z, h.miso.yaw),
    hub_tetsu: A(h.tetsu.x, h.tetsu.y, h.tetsu.z, h.tetsu.yaw),
    // Talk spots: a step in front of Miso and of Tetsu's mat, facing them (shots and the hub scenarios).
    hub_at_miso: A(h.miso.x + 0.4 * Math.sin(h.miso.yaw), 0, h.miso.z + 0.4 * Math.cos(h.miso.yaw), h.miso.yaw + Math.PI),
    hub_at_tetsu: A(h.tetsu.x, 0, h.tetsu.z - 0.42, 0),
    // P6-005: a step off the keepsake shelf's middle, facing it (the shelf's scenario and shots).
    hub_at_shelf: A(KEEPSAKE_SHELF.front.x1 + 0.42, 0, (KEEPSAKE_SHELF.zNest + KEEPSAKE_SHELF.zFar) / 2, -HALF_PI),
    // P5-009: 0.9 m from a den scene's guest, a little to one side of where it faces, facing it: the follow camera behind
    // Haru sees the guest past him (den_hub_ch4 shots).
    hub_at_kobu: facing(h.kobu, 0.4),
    // Denki's spot from the west side, so the follow camera stays clear of the pups' nests (the M35 shot).
    hub_at_denki: facing(h.denki, -0.5),
  };
}

/** P5-009: an anchor 0.9 m from a den spot, `turn` rad off the way it faces, looking back at it. */
function facing(at: { x: number; z: number; yaw: number }, turn: number): Anchor {
  const a = at.yaw + turn;
  return A(at.x + 0.9 * Math.sin(a), 0, at.z + 0.9 * Math.cos(a), a + Math.PI);
}

/** The two mouths of the matchbox squeeze, just outside the wall faces (as in test_course). */
export const CHEST_GAP: SqueezeGap = {
  id: 'matchbox_drawer',
  a: [CHEST.cx - CHEST.thickness / 2 - 0.04, 0, CHEST.gapZ],
  b: [CHEST.cx + CHEST.thickness / 2 + 0.04, 0, CHEST.gapZ],
  height: CHEST.gapH,
  width: CHEST.gapW,
};

export const DEN_CLIMBABLES: Climbable[] = [
  { id: 'chopstick_ladder', kind: 'wood', base: [LADDER.x, 0, LADDER.faceZ], normal: [0, 1], halfWidth: LADDER.halfWidth, height: LADDER.height },
];

export const DEN_HIDE_SPOTS: HideSpot[] = [
  { id: 'hide_stall_cloth', kind: 'cloth', pos: [STALL.cx, 0, STALL.cz - 0.12], radius: 0.22 },
  { id: 'hide_paper_bag', kind: 'bag', pos: [-2.7, 0, 1.75], radius: 0.2 },
  { id: 'hide_cans', kind: 'cans', pos: [0.2, 0, -1.6], radius: 0.16 },
  { id: 'hide_nest', kind: 'paper', pos: [NESTS.haru.x, 0, NESTS.haru.z], radius: 0.26 },
  { id: 'hide_bench', kind: 'under', pos: [BENCH.cx, 0, BENCH.cz + 0.02], radius: 0.3 },
];

/** Footprints the clutter scatter must leave alone (furniture, the walkable path and the trench). x then z. */
export const SCATTER_AVOID: Array<{ min: [number, number]; max: [number, number] }> = [
  { min: [SHRINE.cx - SHRINE.hx, SHRINE.cz - SHRINE.hz], max: [SHRINE.cx + SHRINE.hx, SHRINE.cz + SHRINE.hz] },
  { min: [PIER.x0, PIER.z0], max: [PIER.x1, PIER.z1] },
  { min: [CHEST.cx - 0.2, CHEST.cz - CHEST.length / 2], max: [CHEST.cx + 0.2, CHEST.cz + CHEST.length / 2] },
  { min: [STOVE.cx - 0.3, -2], max: [STOVE.cx + 0.3, -1.45] },
  // P2-135: the stove candle's pool on the floor: bright metal clutter there (bottle caps, coins) caught the flame as hard
  // white glints that read as glowing pickups; the pool keeps only the soft sheen of the damp slab.
  { min: [STOVE.cx - 0.45, -1.45], max: [STOVE.cx + 0.45, -0.8] },
  { min: [PANTRY.cx - 0.25, -2], max: [PANTRY.cx + 0.25, -1.6] },
  { min: [STALL.cx - 0.45, 1.55], max: [STALL.cx + 0.45, 2] },
  { min: [TRENCH.x0 - 0.02, -2], max: [TRENCH.x1 + 0.02, 2] },
  { min: [HUB_PLANK.x0 - 0.03, HUB_PLANK.z0 - 0.03], max: [HUB_PLANK.x1 + 0.03, HUB_PLANK.z1 + 0.03] },
  { min: [BENCH.cx - 0.6, -2], max: [BENCH.cx + 0.6, -1.4] },
  // P2-066 routes: the soft runner and the hatch towel (a cap or a coin on the cloth would be stepped on), the LED post.
  { min: [SOFT_ROUTE.runner[0]![0] - 0.05, -0.68], max: [SOFT_ROUTE.towel.x1, -0.18] },
  { min: [SOFT_ROUTE.towel.x0 - 0.03, SOFT_ROUTE.towel.z0 - 0.03], max: [SOFT_ROUTE.towel.x1, SOFT_ROUTE.towel.z1] },
  { min: [TETSU.cx - TETSU.hx - 0.4, TETSU.cz - TETSU.hz], max: [TETSU.cx + TETSU.hx, TETSU.cz + TETSU.hz] },
  { min: [HATCH.x - 0.2, HATCH.z - 0.2], max: [HATCH.x, HATCH.z + 0.2] },
  // The receipt nests (P2-114): a hard crumpled receipt on the soft paper read as a faceted lump in the opening shot.
  ...[NESTS.haru, ...NESTS.extra, ...NESTS.pups].map((n, i) => {
    const r = i === 0 ? 0.27 : i < 3 ? 0.25 : 0.2;
    return { min: [n.x - r, n.z - r] as [number, number], max: [n.x + r, n.z + r] as [number, number] };
  }),
];
