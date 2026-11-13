import type { Vec3Tuple } from '../../../core/events';
import type { FlowSpec } from '../../../systems/currents';
import type { SqueezeGap } from '../../../systems/squeeze';
import type { SwingCord } from '../../../systems/swing';
import type { SlidePath } from '../../../systems/slide';
import { FLOOR, REACH } from './reachLayout';

/**
 * storm_drains part 2 (P5-013, M33 and M38): the Dobu-kai junk fortress north of the first reach, Gonzo's ledger room, the
 * current channel back down to the reach, and the sento's outflow. Same frame as the chamber and the reach (meters, x east,
 * north is -z, yaw 0 faces +z). The fortress sits higher than the reach (the water runs down out of it): its floor is the
 * gang's plank deck at 0.50 over the old drain floor (0.14).
 *
 *     z -21.6  ledger room north wall (the inflow pipe pours into the channel's head)
 *              ledger room (x -0.6..1.15): iron plate floor 0.50, Gonzo's ledger, a lighter | channel head (x 0.55..1.15)
 *     z -20.2  yard north wall: the ledger pipe's mouth (x -1.7) under the landing shelf (0.95) | the channel's arch
 *     z -19.45 the shelf's front edge (route B lands here)
 *              lane W (pair 1)  |  middle strip: cover, crates and bottle stacks  |  lane E (pair 2)  | watch post | channel
 *              (x -2.75..-2.55)  |  (x -2.3..-1.1; the chain hangs over it)         |  (x -0.85..-0.65)  | (x 0.15)   | 0.7 m/s
 *     z -16.9  yard south wall: B's crate steps and plank at x -1.3..-2.1 | the junk gate's top landing | the chute's head
 *              culvert (x -0.65..1.15): walkway (scrap door at z -16.55, squeeze beside it at x -0.55, ramp down to 0.14)
 *                                       | divider | the chute (a slide) down to the old floor
 *     z -15.0  the reach's north wall and north quay (current_channel)
 *
 * Routes (GAME.md "Traversal routes in every region"), all from current_channel to ledger_room, and back with the ledger
 * (bulky: no squeeze) by the current channel:
 *   A "patrol lanes" (stealth): the walkway up the ramp, the squeeze beside the scrap door, then north up the middle strip
 *     between the two patrol pairs behind the crates and bottle stacks, under the shelf into the ledger pipe, the room.
 *   B "pipes and chain" (quiet, high): through the gate, up the crate steps onto the plank, a jump into the pull-tab chain,
 *     a swing over the lanes onto the landing shelf (cardboard: quiet), off its edge onto a mat, the ledger pipe, the room.
 *   C "under the planks" (no bulky carry): from the walkway's foot a squeeze under the ramp and the deck into the pocket
 *     under the planks, a second squeeze up into the ledger room. Carrying the ledger the squeeze refuses (player:blocked).
 * The way home with the ledger: off the room's floor into the channel, the 0.7 m/s current south past the yard, the lip,
 * the chute (a slide) down to the old floor, the north quay at current_channel (M33 ends there).
 */

/** The fortress's plank deck (its top) and the planks' thickness. */
export const DECK = 0.5;
export const PLANK_T = 0.04;
/** The yard: walls' inner faces and the vault's underside. */
export const YARD = { x0: REACH.x0, x1: REACH.x1, z0: -19.9, z1: -16.9, top: 2.7, wallT: 0.3, slab: 0.3 } as const;
/** The culvert from the reach's north wall up to the yard (the reach's north culvert, widened east over the chute). */
export const CULVERT = { x0: -0.65, x1: REACH.x1, z0: YARD.z1, z1: REACH.z0, top: 1.3 } as const;
/** The culvert's walkway (west), the divider wall, the chute (east). */
export const WALKWAY = { x0: CULVERT.x0, x1: 0.35, rampZ0: -16.3, rampZ1: -15.4 } as const;
export const DIVIDER = { x0: 0.35, x1: 0.45 } as const;
/** The scrap door across the walkway's top landing, and the junk jamb beside it the squeeze runs through. */
export const DOOR = { x0: -0.45, x1: WALKWAY.x1, z0: -16.6, z1: -16.5, top: CULVERT.top } as const;
export const JAMB = { x0: CULVERT.x0, x1: DOOR.x0, z0: -16.64, z1: -16.46 } as const;
/** The current channel: its banks (x), the water, the hidden bed, the shallow lip before the chute (z from its north end). */
export const CHANNEL = { x0: 0.55, x1: REACH.x1, z0: -21.6, surface: 0.4, bed: 0.1, lipZ0: -17.25, lipBed: 0.37 } as const;
/** The chute (a gutter slide) from the lip down the culvert's east side to the old floor, then the run out to the quay. */
export const CHUTE = { x0: DIVIDER.x1, x1: CULVERT.x1, x: 0.8, z0: CULVERT.z0, z1: -15.85, top: CHANNEL.lipBed + 0.005 } as const;
/** The ledger room (an old pipe junction): its walls' inner faces; its floor is the deck's height. */
export const LEDGER_ROOM = { x0: -0.6, x1: REACH.x1, z0: CHANNEL.z0, z1: -20.2, top: 1.5 } as const;
/** The ledger pipe from the yard's north wall into the ledger room's west wall: its mouth, radius, axis height, ceiling. */
export const LEDGER_PIPE = { x: -1.7, z: YARD.z0, r: 0.2, cy: 0.13, ceiling: 0.3, halfW: 0.15, north: 0.5, bend: 0.35 } as const;
/** The landing shelf along the yard's north wall (route B lands on it, the pipe's mouth under it). */
export const SHELF = { x0: -3.1, x1: -0.9, z0: YARD.z0, z1: -19.45, top: 0.95, t: 0.04 } as const;
/** Route B's crate steps and the plank they lead up to, by the yard's south wall. */
export const STEPS = [
  { x: -1.32, z: -17.08, crates: 1 },
  { x: -1.72, z: -17.08, crates: 2 },
] as const;
export const STEP_CRATE = { w: 0.4, h: 0.25, d: 0.3 } as const;
export const PLANK = { x0: -2.08, x1: -1.92, z0: YARD.z1, z1: -17.45, top: DECK + 3 * STEP_CRATE.h } as const;
/** The pull-tab chain (a swing cord) hung from the pipe across the vault, 0.6 m north of the plank's end. */
export const CHAIN = { pivot: [-2.0, PLANK.top + 0.9, PLANK.z1 - 0.6] as Vec3Tuple, length: 0.6 } as const;
/**
 * The pocket under the planks between route C's two squeezes: a hollow scraped a little under the old floor (its floor at
 * `floor`), the deck's planks and joists over it (their underside at `lid`): 0.36 m of room, so the camera frames it as a
 * room, not a slot.
 */
export const POCKET = { x0: -0.8, x1: -0.3, z0: -18.8, z1: -17.6, floor: 0.06, lid: DECK - 0.08 } as const;
/** The watch post: a crate tower on the deck by the channel, its sentry facing north up the bank. */
export const WATCH = { x: 0.15, z: -17.6, crates: 3, yaw: Math.PI, sweep: 0.08, period: 10, aim: 1.8, seed: 'fort_watch' } as const;
export const watchTop = (): number => DECK + WATCH.crates * STEP_CRATE.h + 0.03;
/** The two patrol pairs' lanes (loops walked from the south west corner). */
export const LANE_W: Vec3Tuple[] = [
  [-2.75, DECK, -17.35],
  [-2.75, DECK, -19.15],
  [-2.55, DECK, -19.15],
  [-2.55, DECK, -17.35],
];
export const LANE_E: Vec3Tuple[] = [
  [-0.65, DECK, -19.15],
  [-0.65, DECK, -17.35],
  [-0.85, DECK, -17.35],
  [-0.85, DECK, -19.15],
];
/** The middle strip between the lanes (route A's way north) and its cover. */
export const MIDDLE_X = -1.7;
export const COVER = [
  { kind: 'crates', x: -2.18, z: -17.85 },
  { kind: 'bottles', x: -1.22, z: -18.05 },
  { kind: 'bottles', x: -2.18, z: -18.65 },
  { kind: 'crates', x: -1.22, z: -18.95 },
] as const;

/** The street grate over the channel (a cold shaft onto the water), the lighters (the camp's by lane W, the ledger room's). */
export const FORT_GRATE = { id: 'fort_grate', x: 0.85, z: -18.9, w: 0.46, d: 0.42 } as const;
export const FORT_LAMPS = [
  { id: 'fort_lamp_camp', x: -3.55, y: 0.98, z: -18.3, cd: 1.4, dist: 1.6, seed: 3.1 },
  { id: 'fort_lamp_ledger', x: 0.15, y: 0.86, z: -21.32, cd: 1.5, dist: 1.8, seed: 4.3 },
] as const;
/** Render only cold fills (noLight, bakeSkip; P7-217: the yard fill and the culvert fill were raised so the junk gate's crouch clears the lightcheck line, their cd is not in the bake hash): the deck and the walls read between the grate's pool and the lighters. */
export const FORT_FILLS = [
  { x: -2.0, y: 2.2, z: -17.6, cd: 2.8, dist: 3.0 },
  // Under the landing shelf's front: the ledger pipe's mouth and the north wall read from the middle strip.
  { x: -1.6, y: 1.35, z: -19.2, cd: 1.6, dist: 2.2 },
  { x: 0.2, y: 1.3, z: -20.9, cd: 0.9, dist: 1.8 },
  // The culvert: the scrap door's face and the walkway's top landing, and the chute beside it.
  { x: -0.15, y: 1.1, z: -16.15, cd: 2.0, dist: 1.6 },
  { x: 0.8, y: 1.05, z: -16.0, cd: 1.0, dist: 1.5 },
  // The sento's outflow on the reach's east ledge (the pipe's mouth and the wall round it).
  { x: 0.55, y: 0.85, z: -6.9, cd: 1.1, dist: 1.6 },
] as const;

/** Currents: the channel south at 0.7 m/s, a gentler run over the lip onto the chute. */
export const FORT_FLOWS: FlowSpec[] = [
  { id: 'fort_channel', min: [CHANNEL.x0, CHANNEL.z0], max: [CHANNEL.x1, CHANNEL.lipZ0], floorY: CHANNEL.bed, surface: CHANNEL.surface, dir: [0, 1], speed: 0.7 },
  { id: 'fort_lip', min: [CHANNEL.x0, CHANNEL.lipZ0], max: [CHANNEL.x1, CULVERT.z0], floorY: CHANNEL.lipBed, surface: CHANNEL.surface, dir: [0, 1], speed: 0.3 },
];

/** The chute: a gutter slide from the lip's end down to the culvert's old floor (13 degrees). */
export const FORT_SLIDES: SlidePath[] = [{ id: 'fort_chute', points: [[CHUTE.x, CHUTE.top, CHUTE.z0], [CHUTE.x, FLOOR, CHUTE.z1]], width: CHUTE.x1 - CHUTE.x0 - 0.04, surface: 'water', kind: 'gutter' }];

/** The pull-tab chain over the middle strip (drawn by the runtime: aluminium grey). */
export const FORT_CORDS: SwingCord[] = [{ id: 'fort_chain', pivot: CHAIN.pivot, length: CHAIN.length, surface: 'metal', radius: 0.004, color: 0xa8acb0, glow: 0x101418 }];

/**
 * The squeezes: the junk gate's (beside the scrap door, through the junk jamb), and route C's two under the planks (the
 * walkway's foot to the pocket, the pocket up into the ledger room).
 */
export const FORT_SQUEEZES: SqueezeGap[] = [
  { id: 'fort_gate', a: [-0.55, DECK, JAMB.z1 + 0.04], b: [-0.55, DECK, JAMB.z0 - 0.04], height: 0.1, width: 0.12 },
  { id: 'planks_south', a: [-0.55, FLOOR, -15.28], b: [-0.55, POCKET.floor, POCKET.z1 - 0.06], height: 0.1, width: 0.12 },
  { id: 'planks_north', a: [-0.55, POCKET.floor, POCKET.z0 + 0.06], b: [-0.2, DECK, LEDGER_ROOM.z1 - 0.1], height: 0.1, width: 0.12 },
];

/** Gonzo's ledger: a fat little notebook on the room's floor by the crate desk (a bulky carry). */
export const LEDGER = { x: -0.12, z: -21.15, half: [0.045, 0.012, 0.032] as Vec3Tuple, itemId: 'gonzo_ledger' } as const;

/** The sento's outflow: a pipe mouth in the reach's east wall over the east ledge (link to sento.drain_channel). */
export const OUTFLOW_PIPE = { z: -6.9, r: 0.17, cy: FLOOR + 0.16 } as const;

/**
 * P5-013 the fortress's draw cull: the reach's north wall hides it from most of the reach, and its draws added a fifth to
 * the long view's. Its drawables are shown while the camera is north of `showZ` (7 m into the reach from its north wall: past
 * it the culvert's mouth is small and far, and the culvert inside it reads as the dark it is) or when pinned.
 */
export const FORT_CULL = { showZ: REACH.z0 + 7 } as const;
export const fortDrawnFrom = (z: number): boolean => z < FORT_CULL.showZ;

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number };
const A = (x: number, y: number, z: number, yaw: number, pitch?: number): Anchor => ({ pos: [x, y, z], yaw, ...(pitch !== undefined ? { pitch } : {}) });
const HALF_PI = Math.PI / 2;

/** The fortress's anchors (regions.json ones first, then helpers). Each stands on a floor the rat can reach (storm_drains.test). */
export const FORT_ANCHORS: Record<string, Anchor> = {
  /** In Gonzo's ledger room, on its iron floor in front of the ledger and the crate desk, facing them (north). */
  ledger_room: A(-0.15, DECK, -20.62, Math.PI, 0.25),
  /** On the reach's east ledge in front of the sento's outflow pipe, facing out of it (west): the link to the sento. */
  sento_outflow: A(1.02, FLOOR, OUTFLOW_PIPE.z, -HALF_PI, 0.2),
  /** In the outflow pipe's mouth (the link fires here, `linkAt`: walking along the ledge past it never does). */
  sento_pipe_in: A(REACH.x1 + 0.06, FLOOR, OUTFLOW_PIPE.z, HALF_PI, 0.2),
  // Helpers (not in regions.json).
  /** The culvert's walkway at its foot (route C's squeeze mouth beside it), facing north up the ramp. */
  fort_culvert: A(-0.2, FLOOR, -15.2, Math.PI, 0.2),
  /** The junk gate's top landing in front of the scrap door (the squeeze beside it on the west), facing north. */
  fort_door: A(-0.55, DECK, JAMB.z1 + 0.1, Math.PI, 0.2),
  /** Just through the junk gate onto the deck, facing north into the yard. */
  fort_gate_in: A(-0.55, DECK, JAMB.z0 - 0.12, Math.PI, 0.2),
  /** Route A: the middle strip's south end and the dark spots behind the cover. */
  fort_mid_s: A(MIDDLE_X, DECK, -17.4, Math.PI, 0.2),
  fort_mid_n: A(MIDDLE_X, DECK, -19.3, Math.PI, 0.2),
  /** The ledger pipe's mouth under the shelf, facing in (north). */
  fort_pipe_mouth: A(LEDGER_PIPE.x, DECK, YARD.z0 + 0.06, Math.PI, 0.2),
  /** Route B: on the plank at its north end (the jump into the chain), and on the landing shelf. */
  fort_plank: A((PLANK.x0 + PLANK.x1) / 2, PLANK.top, PLANK.z1 + 0.06, Math.PI, 0.2),
  fort_shelf: A(-2.0, SHELF.top, -19.68, Math.PI, 0.2),
  /** Route C: in the pocket under the planks. */
  fort_pocket: A((POCKET.x0 + POCKET.x1) / 2, POCKET.floor, (POCKET.z0 + POCKET.z1) / 2, Math.PI, 0.1),
  /** The ledger room's bank of the channel (into the water home). */
  fort_channel_bank: A(0.45, DECK, -20.9, HALF_PI, 0.2),
  /** The chute's run out on the culvert's old floor, facing south out onto the quay. */
  fort_chute_foot: A(CHUTE.x, FLOOR, -15.4, 0, 0.2),
};
