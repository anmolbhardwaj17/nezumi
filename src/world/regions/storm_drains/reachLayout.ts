import type { Vec3Tuple } from '../../../core/events';
import type { FlowSpec } from '../../../systems/currents';
import type { RaftPlacement } from '../../../systems/rafts';
import { JUNK, LEDGE, OUTFLOW } from './layout';

/**
 * storm_drains part 1 (P5-007): the first reach of the Drowned Quarter, north of the entrance chamber's outflow tunnel. Same
 * frame as the chamber (meters, x east, north is -z, yaw 0 faces +z). The way in is the junk gate: a gnawed run under the
 * east end of the chamber's junk wall (a squeeze from the ring ledge's end to the tunnel behind it), then the tunnel's brick
 * floor north to the reach. Dry floors are brick at y 0.14 (the chamber's ledge height); the canal's black water stands at
 * 0.04 (10 cm under the banks: a swimmer climbs out anywhere) and flows south, toward the chamber.
 *
 *     z -15.6  stash alcove (north wall, x -2.0 to -1.1) under a tin awning; north culvert barricaded (part 2)
 *     z -15.0  ======================= north quay (current_channel at the canal's head) =========================
 *     z -14.0  shelf ends (drop)  |  bank (camp)    |parapet|  canal (upper current 0.6 m/s)  |  east pier
 *              B: shelf 0.70      |  tower_b z-11.6 |       |  sinker raft (west half)        |
 *              shelf pipe (gap)   |  patrol pair    |       |  ferry raft (east half) a <> b  |
 *              B: shelf 0.70      |  tower_a z -7.4 |       |  lower current 0.45 m/s         |  east ledge
 *     z -5.4   ======================= south quay (raft boarding) ==============================================
 *     z -4.5   south wall, tunnel mouth (x -0.75 to 0.75), the downpipe and junction box (route C) at x -1.7
 *
 * Routes (GAME.md "Traversal routes in every region"), all from entrance_grate through the junk gate to the stash and back:
 *   A "swim and raft" (wet, quiet): the ferry raft from the south quay up the canal to the north quay (the camp's backs and
 *     the parapet hide it), the stash; back by swimming down the current to the south quay.
 *   B "ledges and pipes" (dry, slower): a ledge climb onto the west shelf (the camp's flattened cardboard laid along its top:
 *     quiet underfoot), along it past both towers' lamp pools (crossed in their flicker gaps), the shelf pipe over the gap (balance), a drop to the north quay, the stash; back by the canal.
 *   C "tower bypass" (optional, loud): up the downpipe (pole) onto the junction box, the high pipe over both towers (balance,
 *     above the lamps), off its end onto the tin awning (a loud landing), the stash; back by the canal.
 */

/** Dry floor height (the chamber's ledge) and the reach's box: walls' inner faces, the ceiling's underside. */
export const FLOOR = LEDGE.top;
export const REACH = { x0: -3.9, x1: 1.15, z0: -15.0, z1: OUTFLOW.z1, top: 2.7, wallT: 0.3, slab: 0.3, foot: -0.5 } as const;
/** The tunnel's brick floor behind the junk wall (z from the junk's back to the reach). */
export const TUNNEL_FLOOR = { x0: -OUTFLOW.halfW, x1: OUTFLOW.halfW, z0: OUTFLOW.z1, z1: JUNK.z0 } as const;
/** The canal: its banks' faces (x), its south and north ends (the quays' faces), the water's surface and the hidden bed. */
export const CANAL = { x0: -0.8, x1: 0.8, z0: -14.0, z1: -5.4, surface: 0.04, bed: -0.3 } as const;
/** The quays across the reach's ends (z spans). */
export const SOUTH_QUAY = { z0: CANAL.z1, z1: REACH.z1 } as const;
export const NORTH_QUAY = { z0: REACH.z0, z1: CANAL.z0 } as const;
/** The east ledge (a brick footing by the east wall) at the south end; north of it the east wall stands in the water. */
export const EAST_LEDGE = { x0: CANAL.x1, x1: REACH.x1, z0: -8.4, z1: CANAL.z1 } as const;
/** The west shelf (route B): a brick shelf along the west wall, its top, its ends and the gap the shelf pipe bridges. */
export const SHELF = { x0: REACH.x0, x1: -3.66, top: 0.7, z0: CANAL.z0, z1: -5.55, gap0: -9.95, gap1: -9.15 } as const;
export const SHELF_PIPE = { x: -3.77, y: 0.685, r: 0.025 } as const;
/** Route C: the high pipe hung from the ceiling over the towers (centre x, y, radius, its ends along z). */
export const HIGH_PIPE = { x: -1.25, y: 1.9, r: 0.03, z0: -4.66, z1: -14.62 } as const;
/** The junction box on the south wall the high pipe leaves from (its top level with the pipe's), and the downpipe beside it. */
export const JUNCTION = { x0: -1.57, x1: -0.95, z0: -4.78, z1: REACH.z1, y0: 1.6, top: HIGH_PIPE.y + HIGH_PIPE.r } as const;
export const DOWNPIPE = { x: -1.64, z: -4.6, r: 0.032 } as const;
/** The stash alcove in the north wall, its tin awning over the mouth (route C lands on it). */
export const ALCOVE = { x0: -2.0, x1: -1.1, z0: -15.65, z1: REACH.z0, top: 1.05 } as const;
export const AWNING = { x0: -2.08, x1: -1.02, z0: REACH.z0 - 0.02, z1: -14.42, top: 0.92 } as const;
/**
 * The north culvert (the way on): its mouth in the north wall over the canal's head. P5-013: widened east to the east wall (the
 * fortress's culvert, fortLayout.ts: the walkway up to the junk gate and the chute down beside it); its junk barricade is gone.
 */
export const NORTH_CULVERT = { x0: -0.65, x1: REACH.x1, top: 1.3 } as const;
/** The junk parapet along the bank's canal edge (hides the canal from the camp at rat height): x band, top, gaps (z). */
export const PARAPET = { x0: -1.0, x1: CANAL.x0, top: 0.46, z0: -13.7, z1: -5.7, gaps: [] as Array<[number, number]> } as const;

/** The camp's lookout towers: crate stacks on the bank by the parapet, each sentry facing the west wall (its shelf). */
/** The beer crates the towers are stacked from (the `crate_beer` prefab: 0.4 along x, 0.25 high, 0.3 along z). */
export const CRATE = { w: 0.4, h: 0.25, d: 0.3 } as const;
export const DECK = { t: 0.03, w: 0.56, front: 0.06, back: 0.5 } as const;
export const TOWERS = [
  { id: 'tower_a', x: -1.2, z: -8.0, crates: 5, sentry: [-1.3, -8.0] as [number, number], sweep: 0.07, period: 8, seed: 'reach_tower_a' },
  { id: 'tower_b', x: -1.2, z: -12.0, crates: 5, sentry: [-1.3, -12.0] as [number, number], sweep: 0.07, period: 9, seed: 'reach_tower_b' },
] as const;
/** Where each sentry aims its lamp: `aim` m out along its heading, at the shelf's height. */
export const LAMP_AIM = { aim: 2.4, floorY: 0.62 } as const;
export const towerTop = (crates: number): number => FLOOR + crates * CRATE.h + DECK.t;

/** The patrol pair's loop on the bank (between the towers and the shelf), walked anticlockwise from the south east. */
export const PATROL: Vec3Tuple[] = [
  [-1.75, FLOOR, -6.2],
  [-1.75, FLOOR, -13.2],
  [-2.15, FLOOR, -13.2],
  [-2.15, FLOOR, -6.2],
];

/**
 * Currents: the canal flows south toward the chamber, faster in its upper (north) half. P5-010 (M31): the head, where the inflow
 * pours in under the north quay, runs at 0.8 m/s: a swimmer against it without the sprint is carried back (m31_current), so
 * the way up the canal is the ferry (or the shelf), and the way home is the fast ride down.
 */
export const REACH_HEAD_Z = -12.6;
export const REACH_FLOWS: FlowSpec[] = [
  { id: 'reach_lower', min: [CANAL.x0, -9.6], max: [CANAL.x1, CANAL.z1], floorY: CANAL.bed, surface: CANAL.surface, dir: [0, 1], speed: 0.45 },
  { id: 'reach_upper', min: [CANAL.x0, REACH_HEAD_Z], max: [CANAL.x1, -9.6], floorY: CANAL.bed, surface: CANAL.surface, dir: [0, 1], speed: 0.6 },
  { id: 'reach_head', min: [CANAL.x0, CANAL.z0], max: [CANAL.x1, REACH_HEAD_Z], floorY: CANAL.bed, surface: CANAL.surface, dir: [0, 1], speed: 0.8 },
];
/**
 * Rafts (x axis along the canal, yaw PI/2): the ferry (a crate lid, route A) up the east half from the south quay to the north
 * quay; a foam block that sinks and a bottle bundle in the west half by the camp. Each keeps 2 cm+ off the banks with its sway.
 */
export const REACH_RAFTS: RaftPlacement[] = [
  { id: 'ferry', kind: 'crate_lid', a: [0.42, -5.76], b: [0.42, -13.64], surface: CANAL.surface, yaw: Math.PI / 2 },
  { id: 'sinker', kind: 'foam_block', a: [-0.48, -10.4], b: [-0.48, -12.9], surface: CANAL.surface, yaw: Math.PI / 2, sinks: true },
  { id: 'bundle', kind: 'bottle_bundle', a: [-0.48, -6.4], b: [-0.48, -8.8], surface: CANAL.surface, yaw: Math.PI / 2 },
];

/**
 * The junk gate: a squeeze from the ring ledge's east end (just inside the ledge's last metre by the outflow mouth) under the
 * junk wall to the tunnel floor behind it, a little toward the tunnel's middle (the tunnel's east wall starts at x 0.75).
 */
export const GATE = { xa: 0.77, a: -2.08, xb: 0.6, b: JUNK.z0 - 0.04, height: 0.1, width: 0.12 } as const;

/**
 * P5-049 the reach's draw cull: the junk wall closes the outflow tunnel (only the squeeze under its east end goes through),
 * so from the entrance chamber nothing of the reach shows, yet its draws cost a third of the chamber view's calls. The
 * region hides the reach's drawables (never its lights: a light count change recompiles) while the camera is south of
 * `showZ`, a metre on the chamber side of the junk wall's face, so the reach is drawn again well before the camera reaches
 * the gate or looks through it. It starts after `afterFrames` frames (the load's warm up draws everything once).
 */
export const REACH_CULL = { showZ: JUNK.z1 + 1.1, afterFrames: 30 } as const;
/** P5-049 the unlit card behind the junk wall that stands in for the dark tunnel while the reach is hidden (index.ts). */
export const TUNNEL_HAZE = { color: 0x030b0f } as const;
/** True when the reach must be drawn for a camera at `z` (north of the show line, the reach side). */
export const reachDrawnFrom = (z: number): boolean => z < REACH_CULL.showZ;

/** Street grates in the ceiling (cold shafts): over the ferry's south end, mid canal, the north quay by the stash. */
export const REACH_GRATES = [
  { id: 'reach_grate_s', x: 0.35, z: -6.25, w: 0.5, d: 0.42 },
  { id: 'reach_grate_m', x: 0.0, z: -9.9, w: 0.46, d: 0.46 },
  { id: 'reach_grate_n', x: 0.3, z: -14.45, w: 0.5, d: 0.42 },
] as const;
/** Lighter lamps (warm, the gem reads them): the camp's on the parapet between the towers, the stash's in the alcove. */
export const REACH_LAMPS = [
  { id: 'reach_lamp_camp', x: -1.08, y: 0.62, z: -10.0, cd: 1.5, dist: 1.6, seed: 1.3 },
  { id: 'reach_lamp_stash', x: -1.55, y: 0.52, z: -15.38, cd: 1.5, dist: 1.8, seed: 2.1 },
] as const;

/**
 * Render only cold fills high under the vault (`noLight`: the gem and the stealth never read them, like camp_lab's): the brick,
 * the crates and the shelf read in the dark between the grates' pools instead of going to holes. Each stops short of the
 * chamber (storm_drains.test).
 */
export const REACH_FILLS = [
  { x: -2.5, z: -6.6, cd: 2.6, dist: 3.6 },
  { x: -2.5, z: -10.2, cd: 2.6, dist: 3.6 },
  { x: -1.8, z: -13.6, cd: 2.4, dist: 3.4 },
  { x: 0.5, z: -8.6, cd: 1.6, dist: 3.0 },
  // Over each tower's west side, a little toward the south: the sentry and its crates read from the bank and the quay.
  // The south end: the shelf's foot and the downpipe on the south wall (routes B and C start there).
  { x: -2.7, z: -5.5, cd: 1.8, dist: 3.0, y: 2.2 },
  { x: -1.1, z: -5.7, cd: 1.3, dist: 2.6, y: 2.3 },
  { x: -1.95, z: -7.45, cd: 1.6, dist: 2.3, y: 1.75 },
  { x: -1.95, z: -11.45, cd: 1.6, dist: 2.3, y: 1.75 },
  // The shelf's north end over the north quay (route B's drop).
  { x: -3.1, z: -12.9, cd: 1.6, dist: 2.6, y: 2.2 },
] as const;
export const FILL_Y = 2.4;

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number };
const A = (x: number, y: number, z: number, yaw: number, pitch?: number): Anchor => ({ pos: [x, y, z], yaw, ...(pitch !== undefined ? { pitch } : {}) });
const HALF_PI = Math.PI / 2;

/** The reach's anchors (regions.json ones first, then helpers). Each stands on a floor the rat can reach (storm_drains.test). */
export const REACH_ANCHORS: Record<string, Anchor> = {
  /** On the north quay at the canal's head (its upstream end, where the water comes in under the quay), facing down it. */
  current_channel: A(0.05, FLOOR, -14.2, 0, 0.25),
  /** On the bank at the foot of tower_a (its back to the canal side), facing the tower. */
  sentry_tower: A(-1.62, FLOOR, -8.5, HALF_PI, 0.35),
  /** On the tunnel floor just through the junk gate, facing north up the tunnel to the reach. */
  junk_gate: A(GATE.xb, FLOOR, GATE.b - 0.12, Math.PI, 0.2),
  // Helpers (not in regions.json).
  /** The ring ledge's east end at the junk wall: the gate's chamber mouth, facing it (north). */
  gate_mouth: A(GATE.xa, FLOOR, GATE.a, Math.PI, 0.2),
  /** On the south quay at the ferry's south end, facing north up the canal (route A boards here). */
  reach_quay: A(0.42, FLOOR, -5.3, Math.PI, 0.2),
  /** On the north quay at the ferry's north end, facing south down the canal. */
  ferry_north: A(0.42, FLOOR, -14.12, 0, 0.2),
  /** Route B: on the bank by the shelf's south end, facing it (west). */
  shelf_foot: A(-3.38, FLOOR, -5.8, -HALF_PI, 0.3),
  /** Route B: on the shelf, the dark spots before each tower's lamp pool and past it. */
  wait_a: A(-3.78, SHELF.top, -7.15, Math.PI),
  past_a: A(-3.78, SHELF.top, -8.85, Math.PI),
  wait_b: A(-3.78, SHELF.top, -11.15, Math.PI),
  past_b: A(-3.78, SHELF.top, -12.85, Math.PI),
  /** Route C: at the downpipe's foot, facing it (south). */
  downpipe_foot: A(DOWNPIPE.x, FLOOR, -4.92, 0, 0.3),
  /** The stash alcove's mouth under the awning, facing in (north): the sentry's stash. */
  stash: A(-1.55, FLOOR, -14.82, Math.PI, 0.3),
  /** M31 pickups: the capsule on the stash tin, the eel scrap on the crate lid. */
  m31_capsule: A(-1.78, 0.235, -15.38, Math.PI),
  m31_eel: A(-1.3, 0.32, -15.35, Math.PI),
};
