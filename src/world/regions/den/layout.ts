import type { Climbable } from '../../../systems/climb';
import type { HideSpot } from '../../../systems/hide';
import type { SqueezeGap } from '../../../systems/squeeze';
import type { Vec3Tuple } from '../../../core/events';

/**
 * The den (Nezumi-gumi home) in meters: pure data shared by the build, the unit tests and the verbs script.
 * x runs west (-) to east (+), z north (-) to south (+), y up. One 6 x 4 m brick chamber with a barrel vault 2.5 m high.
 *
 *   west room (x -3 to -1)   Haru's nest, the wardrobe, the shrine dais with the chopstick ladder
 *   brick pier (x -1 to -0.7) with an arch opening (z 0.7 to 2) filled by Miso's matchbox drawer chest: the squeeze gap
 *   middle room (x -0.7 to 0.45)  the stove and pantry on the north wall, Miso's shop stall on the south wall
 *   drain trench (x 0.45 to 0.85)  10 cm deep, a wet pipe bridges it, a ramp at the north end gets you out
 *   east room (x 0.85 to 3)   Denki's bench (north), the pups' nests, Tetsu's tatami under the grate (south), the hatch (east wall)
 */
export const DEN = {
  x0: -3,
  x1: 3,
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

export const TRENCH = { x0: 0.45, x1: 0.85, depth: 0.1, rampZ0: -2, rampZ1: -1.4 } as const;

/**
 * P2-144: in the den hub only (between missions), an old crate lid lies across the drain trench: three slats along x, 1.2 cm
 * thick (inside the 2 cm auto step), so the walks from the hub spawn and from Ginko to Miso cross it instead of dropping in.
 * Missions never have it (M01's crossing is the wet pipe). Shown and given its collider by the `den:plank` event.
 */
export const HUB_PLANK = { x0: 0.34, x1: 0.96, z0: -0.98, z1: -0.72, top: 0.012 } as const;

/** The wet pipe across the trench (M01: sprint across it). Its top is 6 cm above the floor. */
export const BRIDGE = { z: -0.5, x0: 0.3, x1: 1.0, radius: 0.055, topH: 0.06 } as const;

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

export const SHRINE = { cx: -1.95, cz: -1.63, hx: 0.5, hz: 0.35, h: 0.4 } as const;
/** The chopstick ladder on the dais' south face (normal +z). */
export const LADDER = { x: SHRINE.cx, faceZ: SHRINE.cz + SHRINE.hz, halfWidth: 0.07, height: SHRINE.h } as const;

export const STOVE = { cx: -0.4, cz: -1.72 } as const;
/** 34 cm wide, between the kitchen pipe (x 0.1) and the trench (x 0.45). */
export const PANTRY = { cx: 0.272, cz: -1.88 } as const;
export const STALL = { cx: -0.05, cz: 1.8 } as const;
export const BENCH = { cx: 2.0, cz: -1.78 } as const;
/** Tetsu's raised tatami: dais plus mat, top 7.5 cm above the floor, under the grate. */
export const TETSU = { cx: 1.95, cz: 1.3, hx: 0.55, hz: 0.35, top: 0.075 } as const;
export const WARDROBE = { cx: -2.85, cz: -0.35 } as const;
export const HATCH = { x: 3, z: -0.3 } as const;
export const KITCHEN_PIPE = { x: 0, z: -2 } as const;
export const NESTS = {
  haru: { x: -2.1, z: 1.05 },
  extra: [
    { x: -2.65, z: 1.65 },
    { x: -1.65, z: 1.7 },
  ],
  /** The sleeping pups M01 sneaks past: either side of the path to the hatch. */
  pups: [
    { x: 2.3, z: 0.25 },
    { x: 2.45, z: -0.85 },
    { x: 2.7, z: 0.7 },
  ],
} as const;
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
  spawn: { x: 1.5, z: -0.7, yaw: HALF_PI },
  ginko: { x: 2.55, y: 0, z: -0.32, yaw: -HALF_PI },
  miso: { x: -0.5, y: 0, z: -1.1, yaw: 0.35 },
  // Clear of the tea tray (west), the pillow (east) and the folded haori behind him (P2-026 shots: nose and tail touch nothing).
  tetsu: { x: TETSU.cx - 0.12, y: TETSU.top, z: TETSU.cz - 0.02, yaw: Math.PI },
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
  drain_exit: A((TRENCH.x0 + TRENCH.x1) / 2, -TRENCH.depth, 1.7, 0),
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
  a_pups: A(1.9, 0, -0.3, HALF_PI),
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
  };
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
  { id: 'hide_cans', kind: 'cans', pos: [0.38, 0, -1.55], radius: 0.18 },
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
  { min: [TETSU.cx - TETSU.hx - 0.4, TETSU.cz - TETSU.hz], max: [TETSU.cx + TETSU.hx, TETSU.cz + TETSU.hz] },
  { min: [HATCH.x - 0.2, HATCH.z - 0.2], max: [HATCH.x, HATCH.z + 0.2] },
  // The receipt nests (P2-114): a hard crumpled receipt on the soft paper read as a faceted lump in the opening shot.
  ...[NESTS.haru, ...NESTS.extra, ...NESTS.pups].map((n, i) => {
    const r = i === 0 ? 0.27 : i < 3 ? 0.25 : 0.2;
    return { min: [n.x - r, n.z - r] as [number, number], max: [n.x + r, n.z + r] as [number, number] };
  }),
];
