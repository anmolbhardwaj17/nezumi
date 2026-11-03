import type { Vec3Tuple } from '../../../core/events';

/**
 * storm_drains (P3-028), first slice: the entrance chamber under the back alley's drain, where M20 ends (CH2_end shots 3 to
 * 7). Own frame, meters, yaw 0 faces +z (south). The chamber is a round brick well of black water; the alley's culvert
 * comes in from the south onto a brick landing under the entrance grate; the outflow tunnel leaves to the north behind a
 * Dobu-kai junk wall. Everything past the junk wall (the rest of the Drowned Quarter) is P5: its anchors stand as stubs
 * on a hidden walkway in the outflow stub behind the wall.
 *
 *            north (-z): outflow tunnel stub, junk wall across its mouth, the lighter lamp on the junk
 *        .-~~~~~~~~-.
 *      /   ~ water ~  \          the water grate (cold shaft) over gonzo_rise
 *     |    gonzo       |
 *     |  dive  ~       |
 *      \ ===landing=== /         entrance grate overhead (cold shaft), entrance_grate at the lip
 *        `-[culvert]-'           south (+z): the alley culvert, a shaft up at its end
 */

/** The round chamber: inner radius, wall thickness, ceiling (underside of the slab) and slab thickness. */
export const CHAMBER = { r: 2.4, wallT: 0.3, top: 2.3, slab: 0.3, foot: -0.5 } as const;
/** The black water: the surface, the hidden bed collider under it, and the kill line (feet below it: knocked out). */
export const WATER = { y: 0, bed: -0.4, kill: -0.06 } as const;
/** The ring ledge round the wall (a brick footing just over the water): top and width. */
export const LEDGE = { top: 0.14, w: 0.24 } as const;
/** The landing under the entrance grate: a brick platform at ledge height, its lip toward the water at z0. */
export const LANDING = { x0: -1.15, x1: 1.15, z0: 0.85, top: LEDGE.top } as const;
/** The alley culvert (inflow) from the south wall: half width, floor (= the landing), ceiling, end; the shaft up at its end. */
export const CULVERT = { halfW: 0.66, floor: LEDGE.top, top: 1.1, z1: 3.75, shaftZ0: 3.2, shaftTop: 2.75 } as const;
/** The outflow tunnel north (the rest of the drains, P5): half width, ceiling, how far the stub runs. */
export const OUTFLOW = { halfW: 0.75, top: 1.45, z1: -4.5 } as const;
/** The Dobu-kai junk wall across the outflow mouth: x span, z band, height. Its collider closes the mouth. */
export const JUNK = { x0: -0.95, x1: 0.95, z0: -2.78, z1: -2.12, top: 1.38 } as const;
/** The hidden walkway in the outflow stub that carries the stub anchors (P5 builds the real places). */
export const STUB_WALK = { x0: -0.72, x1: -0.3, z0: -4.35, z1: -2.85, top: LEDGE.top } as const;

/** The entrance grate in the ceiling over the landing: centre, size along x and z, shaft depth through the slab. */
export const GRATE = { x: 0, z: 1.2, w: 0.7, d: 0.5, depth: 0.42 } as const;
/**
 * A second, smaller street grate over the water, a little toward the landing from gonzo_rise: its cold shaft slants onto
 * his face (the gold tooth catches it) and lands on the water in front of him.
 */
export const WATER_GRATE = { x: 0.36, z: 0.1, w: 0.46, d: 0.46, depth: 0.42 } as const;
/** The Dobu-kai lighter lamp: the flame of a lighter in a wire cage hung from a stick on the junk wall's west end. */
export const LAMP = { x: -0.62, y: 1.14, z: -2.12 } as const;
/** A rusty pipe outlet high on the east wall that pours a thin stream into the water. */
export const OUTLET = { angle: 2.05, y: 0.78 } as const;

/** Where the thief dives (just off the landing's lip) and where Gonzo rises (in the water grate's light). */
export const DIVE = { x: 0.48, z: 0.55 } as const;
export const GONZO = { x: 0.42, z: -0.2, yaw: -0.33 } as const;

/** A point on a circle of radius r round the chamber's centre at angle a (0 is +z, south; PI/2 is +x, east). */
export const ringPoint = (r: number, a: number): [number, number] => [r * Math.sin(a), r * Math.cos(a)];
/** Half the angle a mouth of half width hw takes in the wall. */
export const mouthHalfAngle = (hw: number): number => Math.asin(hw / CHAMBER.r);
/** Openings in the round wall: angle centre, half angle, and the y span (the wall stands above and below). */
export const WALL_OPENINGS = [
  { id: 'culvert', a: 0, half: mouthHalfAngle(CULVERT.halfW), y0: CULVERT.floor, y1: CULVERT.top },
  { id: 'outflow', a: Math.PI, half: mouthHalfAngle(OUTFLOW.halfW), y0: CHAMBER.foot, y1: OUTFLOW.top },
] as const;

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number };
const A = (x: number, y: number, z: number, yaw: number, pitch?: number): Anchor => ({ pos: [x, y, z], yaw, ...(pitch !== undefined ? { pitch } : {}) });

/**
 * The anchors regions.json lists for storm_drains that later P5 slices build. Each stands as a stub on the hidden walkway
 * behind the junk wall (in order up the outflow stub), facing north, away from the chamber. P5-007 built current_channel,
 * junk_gate and sentry_tower (the first reach, `reach.ts`); P5-013 ledger_room and sento_outflow (the fortress, `fort.ts`);
 * P5-026 arena, valve_a and valve_b (Gonzo's arena, `arena.ts`).
 */
export const STUB_ANCHOR_IDS = [
  'junk_bridge',
  'bridge_anchor_a',
  'bridge_anchor_b',
  'bridge_anchor_c',
  'raft_dock',
] as const;

const stubAnchors = (): Record<string, Anchor> => {
  const out: Record<string, Anchor> = {};
  const n = STUB_ANCHOR_IDS.length;
  STUB_ANCHOR_IDS.forEach((id, i) => {
    const z = STUB_WALK.z1 - 0.06 - (i / (n - 1)) * (STUB_WALK.z1 - STUB_WALK.z0 - 0.12);
    out[id] = A((STUB_WALK.x0 + STUB_WALK.x1) / 2, STUB_WALK.top, z, Math.PI, 0.25);
  });
  return out;
};

/** Every anchor of the chamber. Yaw 0 faces +z (south); the landing faces the water at yaw PI. */
export const STORM_DRAINS_ANCHORS: Record<string, Anchor> = {
  /**
   * At the landing's lip under the entrance grate, facing the water (link back_alley.drain_entrance; CH2_end shots 3 to 7
   * frame Haru here: the 1.3 m culvert behind her, a little to her left, gives the camera 2.2 m at angles 160 to 170
   * (storm_drains.test.ts checks every pose), the open water 1.8 m in front).
   */
  entrance_grate: A(0.16, LANDING.top, 1.02, Math.PI, 0.22),
  // Helpers (not in regions.json).
  /** Free roam start: on the landing a step back from the lip, facing the water. */
  start: A(-0.25, LANDING.top, 1.35, Math.PI, 0.2),
  /** In the water just off the lip, where the thief dives (ripples). */
  dive_spot: A(DIVE.x, WATER.y, DIVE.z, Math.PI),
  /** In the water under the water grate, where Gonzo rises (facing the landing). */
  gonzo_rise: A(GONZO.x, WATER.y, GONZO.z, GONZO.yaw),
  /** On the ring ledge west of the junk wall, facing it. */
  junk_wall: A(-1.25, LEDGE.top, -1.92, 1.95, 0.2),
  /** P3-036 CH2_end: in the culvert behind the thief (Haru runs out after him in shot 1), facing the water. */
  cut_culvert: A(-0.05, CULVERT.floor, 2.85, Math.PI, 0.2),
  /** P3-036 CH2_end: on the landing, where Haru's run out of the culvert stops (a step behind the lip). */
  cut_landing: A(0.02, LANDING.top, 1.5, Math.PI, 0.2),
  ...stubAnchors(),
};
