import type { Vec3Tuple } from '../../../core/events';
import type { DripSpec } from '../../connectors/drip';

/**
 * conn_den_kitchen (P2-076): the way up from the den's kitchen pipe to Hotaru Ramen's floor drain, the first playable
 * connector. Own frame, meters, yaw 0 faces +z. The den side is the pipe at z 0; the kitchen is above the cavity to the
 * east, its floor slab is the cavity's ceiling.
 *
 * Up (a first trip, about 15 s for the bot, 15 to 20 for a player):
 *   1 a straight iron pipe north (warm den light behind, cooler light round the bend ahead);
 *   2 the bend east, and past it a slab of broken concrete fallen into the pipe: a 9 cm squeeze under it;
 *   3 out of the pipe's broken end into the cavity between the floors; the drain's light shaft is high on the right;
 *   4 a brick footing 0.55 m high across the cavity: jump, grab its edge, pull up (P2-109);
 *   5 a conduit over the slimy trough to the east step (a P2-061 balance line), under a leaking joint: time the drip;
 *   6 the vent stack up to the shelf along the north wall (a P2-062 pole climb, mantle at the top);
 *   7 west along the shelf into the drain's light: under the grate the kitchen takes over.
 * Down is the same way back (slide down the stack or drop to the step, the line or the trough, the footing, the pipe).
 * A repeat trip starts at the stack (up) or past the squeeze (down).
 */

/** Pipe: inner radius, axis height over the silt bed (the floor at y 0), collider ceiling and half width. */
export const PIPE = { r: 0.165, cy: 0.12, ceiling: 0.262, halfW: 0.1 } as const;
/** The straight from the den bend to the east bend, and the bend's centre line radius. */
export const PIPE_A = { x: 0, z0: 0, z1: 2.0 } as const;
export const BEND_R = 0.38;
/** The stretch east of the bend: from x BEND_R to the cavity's west wall at CAVITY.x0, at z PIPE_A.z1 + BEND_R. */
export const PIPE_C = { z: PIPE_A.z1 + BEND_R, x0: BEND_R } as const;
/** Behind the start: the pipe turns west toward the den (its far end is round the bend, lit warm). */
export const DEN_BEND = { len: 0.0, r: 0.3, turn: Math.PI / 2 } as const;

/**
 * The fallen concrete slab past the bend: a 9 cm squeeze from x0 to x1 (squeeze mouths 4 cm outside). 0.45 m of straight
 * pipe lies between the bend and its west mouth: the squeeze camera needs its arm of room behind the rat (P2-157), or it
 * swings round in front of it.
 */
export const SLAB = { x0: 0.88, x1: 1.16, gap: 0.09 } as const;

/** The cavity between the floors (the kitchen's floor slab is its ceiling). */
export const CAVITY = { x0: 1.45, x1: 3.5, z0: 1.75, z1: 3.05, ceiling: 2.15 } as const;
/** Brick footing across the cavity (wall to wall), 0.75 m in from the pipe (room for the camera): grabbed and pulled up onto. */
export const FOOTING = { x0: CAVITY.x0 + 0.75, x1: CAVITY.x0 + 1.05, top: 0.55 } as const;
/** The step along the east foundation, the trough between the footing and the step (its floor level with the cavity floor, under a film of greasy water: the footing is grabbed from it as from the floor). */
export const STEP = { x0: CAVITY.x1 - 0.25, x1: CAVITY.x1, top: 0.55 } as const;
export const TROUGH = { x0: FOOTING.x1, x1: STEP.x0, floor: -0.005, water: -0.001 } as const;
/** The conduit (balance line): its centre line, radius 1.5 cm, top level with the footing and the step. */
export const LINE = { z: 2.25, x0: FOOTING.x1 - 0.06, x1: STEP.x0 + 0.05, r: 0.015 } as const;
export const LINE_Y = FOOTING.top - LINE.r;
/** The leaking joint over the conduit: a ceiling pipe along x at z LINE.z, over the middle of the gap. */
export const DRIP = { x: (TROUGH.x0 + TROUGH.x1) / 2 - 0.05, y: CAVITY.ceiling - 0.14, z: LINE.z } as const;
export const DRIP_SPEC: DripSpec = { first: 1.4, burst: 3, gap: 0.24, rest: 1.55, height: DRIP.y - FOOTING.top };
/** Where a drop hits a rat: horizontal box round the drop's line and the height band of a rat on the conduit. */
export const DRIP_HIT = { halfX: 0.085, halfZ: 0.07, y0: FOOTING.top - 0.05, y1: FOOTING.top + 0.2 } as const;
/** The vent stack (pole) on the step, and the shelf along the north wall it leads to. */
export const STACK = { x: CAVITY.x1 - 0.13, z: 2.6, r: 0.03, foot: STEP.top, top: 1.75 } as const;
export const SHELF = { x0: CAVITY.x0 + 0.9, x1: CAVITY.x1, z0: 2.76, z1: CAVITY.z1, top: 1.75 } as const;
/** The floor drain in the ceiling over the shelf, half a metre west of the stack: the rat walks along the shelf into its light. */
export const GRATE = { x: STACK.x - 0.55, z: 2.9, w: 0.27, depth: 0.3 } as const;

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number };
const A = (x: number, y: number, z: number, yaw: number, pitch?: number): Anchor => ({ pos: [x, y, z], yaw, ...(pitch !== undefined ? { pitch } : {}) });

export const CONNECTOR_ANCHORS: Record<string, Anchor> = {
  // Up: a first trip starts in the pipe facing north; a repeat one at the foot of the stack, facing it.
  from_den: A(PIPE_A.x, 0, 0.45, 0, 0.32),
  short_from_den: A(STACK.x - 0.02, STEP.top, STACK.z - 0.2, 0, 0.3),
  to_kitchen: A(GRATE.x, SHELF.top, GRATE.z, 0),
  // Down: a first trip starts on the shelf under the grate facing the cavity; a repeat one in the pipe past the squeeze.
  from_kitchen: A(GRATE.x, SHELF.top, GRATE.z - 0.02, Math.PI, 0.4),
  short_from_kitchen: A(PIPE_A.x, 0, 1.55, Math.PI, 0.3),
  to_den: A(PIPE_A.x, 0, 0.22, Math.PI),
  start: A(PIPE_A.x, 0, 0.45, 0, 0.32),
  // Helpers for the bot and the shots (not trip ends).
  a_slab_west: A(SLAB.x0 - 0.06, 0, PIPE_C.z, Math.PI / 2),
  a_slab_east: A(SLAB.x1 + 0.1, 0, PIPE_C.z, Math.PI / 2),
  a_footing: A(FOOTING.x0 - 0.22, 0, LINE.z, Math.PI / 2),
  a_line_west: A(FOOTING.x1 - 0.1, FOOTING.top, LINE.z, Math.PI / 2),
  a_line_east: A(STEP.x0 + 0.06, STEP.top, LINE.z, Math.PI / 2),
  a_stack: A(STACK.x - 0.02, STEP.top, STACK.z - 0.13, 0),
  a_shelf_east: A(STACK.x - 0.03, SHELF.top, SHELF.z0 + 0.12, -Math.PI / 2),
};
