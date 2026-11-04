import type { Vec3Tuple } from '../../../core/events';
import type { FlowSpec } from '../../../systems/currents';
import type { FlowZone } from '../../../systems/water';
import type { RisingWaterSpec } from '../../../systems/waterLevel';
import { DECK, YARD } from './fortLayout';

/**
 * storm_drains part 3 (P5-026, M40): Gonzo's arena, a round overflow chamber 14 m across west of the junk fortress's yard.
 * Same frame as the rest of the region (meters, x east, north is -z, yaw 0 faces +z). Angles round the arena's centre use
 * the chamber's convention (`arenaPoint`): 0 is south (+z), 90 degrees east (+x), 180 north, 270 west.
 *
 *                      north (180): the NE and NW ramps down to the low ring
 *              .-~~~~~~~~ walkway 0.6 (round three quarters) ~~~~~~~-.
 *            /    valve B (240)         overhead pipe (z -1.5 off centre)  \
 *   west    | inflow culvert (270) >>> current 0.9 m/s >>> outflow slot (90) | <- entry tunnel from the yard (the arena start)
 *   (270)   |    valve A (305)          grate shaft on the centre            |    east (90)
 *            \  SW ramp (290)   low ring 0.0 (a sheet of water)            /
 *              `-- walkway ends (315) .. five platforms .. (45) walkway --'
 *                      south (0): the gap, the platform ring hops over the water
 *
 * Levels: the low ring (the floor) at 0.0 holds a shallow sheet of water (0.02, drawn only: a dry room for the rising
 * water), valve A floods it to 0.06 (a wade) and phase 3 to 0.3 (swim depth over the whole low ring; a swimmer climbs out by
 * the ramps). The raised walkway (0.6) runs round three quarters of the wall; its gap (south) is
 * bridged by the platform ring: five iron platforms on pillars (0.9 to 1.2) that P5-027 sinks in phase 3. Ramps go down
 * from the walkway's inner edge to the low ring (NE, NW and SW). The overhead pipe (a balance pipe at 1.73) runs east to west
 * between two stands on the walkway, a little north of the centre's grate. The inflow culvert (west) and the outflow slot
 * (east, under the entry) are mouths in the walkway's inner face: with valve B open the current runs between them.
 *
 * Routes from the arena start (the entry, east) to each valve (GAME.md "Traversal routes in every region"):
 *   A "the walkway" (dry, long): north round the walkway past the NE ramp to valve B, on round the west to valve A.
 *   B "the platforms" (hops over the water): south along the walkway to its east end, the five platforms over the gap to
 *     its west end, valve A; on round to valve B.
 *   C "the overhead pipe" (high): up the east pole onto its stand, along the pipe over the arena (balance), down the west
 *     stand's junk steps onto the walkway; valve B, then valve A.
 */

const DEG = Math.PI / 180;
const HALF_PI = Math.PI / 2;

/** The arena: centre, inner radius of the wall, wall thickness, ceiling (the slab's underside) and slab, the fill's foot. */
export const ARENA = { cx: -12.7, cz: -19.5, r: 7.0, wallT: 0.3, top: 3.0, slab: 0.3, foot: -0.5 } as const;
/** The low ring: the arena's floor (m, world). */
export const LOW_FLOOR = 0;
/** A point at radius r and angle a (rad) round the arena's centre: [x, z]. */
export const arenaPoint = (r: number, a: number): [number, number] => [ARENA.cx + r * Math.sin(a), ARENA.cz + r * Math.cos(a)];
/** The angle (rad, 0..2PI) and radius of (x, z) round the arena's centre. */
export const arenaPolar = (x: number, z: number): { a: number; r: number } => {
  const a = Math.atan2(x - ARENA.cx, z - ARENA.cz);
  return { a: (a + Math.PI * 2) % (Math.PI * 2), r: Math.hypot(x - ARENA.cx, z - ARENA.cz) };
};

/** The raised walkway: inner and outer radius, top, and its span (a0 to a1 through north: the gap is south). */
export const RING_WALK = { r0: 5.6, r1: ARENA.r, top: 0.6, a0: 45 * DEG, a1: 315 * DEG } as const;
/** True when the angle lies on the walkway's span. */
export const onWalkSpan = (a: number): boolean => {
  const u = ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  return u >= RING_WALK.a0 - 1e-9 && u <= RING_WALK.a1 + 1e-9;
};

/**
 * The water of the low ring (m over the floor): the drawn dry sheet, valve A's low flood (P5-027: a wade for both rats, under
 * Haru's 0.08 swim rule and about a third of Gonzo's height), phase 3's full flood (swim depth; Gonzo keeps out of it).
 */
export const ARENA_WATER = { dry: 0.02, low: 0.06, full: 0.3 } as const;
/** The line the old storm floods left on the walls and the pillars (m over the floor): drawn slime, higher than any flood now. */
export const ARENA_STAIN = 0.5;

/** The rising water (`BuiltRegion.risingWater`): the arena's square (the wall fills its corners), the floor its base and bed. */
export const ARENA_RISING: RisingWaterSpec = {
  box: { min: [ARENA.cx - ARENA.r, ARENA.cz - ARENA.r], max: [ARENA.cx + ARENA.r, ARENA.cz + ARENA.r] },
  base: LOW_FLOOR,
  bed: LOW_FLOOR,
  islands: [
    // The walkway and the platform ring never go under (0.5 at most); listed so a script reads the levels against them.
    { id: 'arena_walkway', top: RING_WALK.top },
  ],
  // P5-028: Haru wades the arena's flood at x0.8 (the flood is his tool against Gonzo; decisions 2026-11-03).
  minSlow: 0.8,
};

/** The ramps from the walkway's inner edge down to the low ring (radial): angle, width, how far in they reach. */
export const RAMPS = [
  { id: 'ramp_ne', a: 135 * DEG, w: 0.7, rIn: 3.2 },
  { id: 'ramp_nw', a: 220 * DEG, w: 0.7, rIn: 3.2 },
  { id: 'ramp_sw', a: 290 * DEG, w: 0.7, rIn: 3.2 },
] as const;

/**
 * The platform ring over the gap: five round iron platforms on pillars, at radius 6.0 (the walkway's band), 17 degrees
 * apart from the walkway's east end to its west end. Gaps edge to edge: 0.65 m from each walkway end, 0.77 m between
 * platforms (`platformGaps`, all under the 1.1 m a walking jump clears). `sink` is how far each goes down in phase 3 (P5-027).
 */
export const PLATFORM = { r: 6.0, radius: 0.5, plate: 0.05, pillar: 0.07 } as const;
export const PLATFORMS = [
  // P5-027: each sinks to 0.2 (0.1 under the full flood's 0.3: a rat on it swims off).
  { id: 'arena_plat_1', a: 34 * DEG, top: 0.9, sink: 0.7 },
  { id: 'arena_plat_2', a: 17 * DEG, top: 1.05, sink: 0.85 },
  { id: 'arena_plat_3', a: 0, top: 1.2, sink: 1.0 },
  { id: 'arena_plat_4', a: -17 * DEG, top: 1.05, sink: 0.85 },
  { id: 'arena_plat_5', a: -34 * DEG, top: 0.9, sink: 0.7 },
] as const;
export const platformAt = (p: { a: number }): [number, number] => arenaPoint(PLATFORM.r, p.a);

/**
 * The jumps of the platform route, edge to edge (m, horizontal) and the rise (m): the walkway's east end to platform 1, each
 * platform to the next, platform 5 to the walkway's west end. The walkway's end is its radial end face (a line).
 */
export function platformGaps(): Array<{ from: string; to: string; gap: number; rise: number }> {
  const out: Array<{ from: string; to: string; gap: number; rise: number }> = [];
  const endGap = (a: number, p: { a: number }): number => {
    const [px, pz] = platformAt(p);
    // Distance from the platform's centre to the end face's line (through the centre along angle a), less its radius.
    const dx = px - ARENA.cx;
    const dz = pz - ARENA.cz;
    return Math.abs(dx * Math.cos(a) - dz * Math.sin(a)) - PLATFORM.radius;
  };
  const first = PLATFORMS[0];
  const last = PLATFORMS[4];
  out.push({ from: 'walkway_e', to: first.id, gap: endGap(RING_WALK.a0, first), rise: first.top - RING_WALK.top });
  for (let i = 0; i + 1 < PLATFORMS.length; i++) {
    const a = PLATFORMS[i] as (typeof PLATFORMS)[number];
    const b = PLATFORMS[i + 1] as (typeof PLATFORMS)[number];
    const [ax, az] = platformAt(a);
    const [bx, bz] = platformAt(b);
    out.push({ from: a.id, to: b.id, gap: Math.hypot(bx - ax, bz - az) - 2 * PLATFORM.radius, rise: b.top - a.top });
  }
  out.push({ from: last.id, to: 'walkway_w', gap: endGap(RING_WALK.a1, last), rise: RING_WALK.top - last.top });
  return out;
}

/** The overhead pipe (route C): a balance pipe east to west at `z`, its centre height and radius, on two stands. */
export const OVER_PIPE = { z: ARENA.cz - 1.5, y: 1.7, r: 0.03 } as const;
export const overPipeTop = (): number => OVER_PIPE.y + OVER_PIPE.r;
/** The stands at the pipe's ends: iron piers against the wall (x from `xIn` to the wall), 0.5 m along z round the pipe. */
const standX = (sign: 1 | -1, r: number): number => ARENA.cx + sign * Math.sqrt(r * r - (OVER_PIPE.z - ARENA.cz) ** 2);
export const STANDS = {
  east: { x0: standX(1, 6.2), x1: standX(1, ARENA.r) + 0.05, z0: OVER_PIPE.z - 0.25, z1: OVER_PIPE.z + 0.25 },
  west: { x0: standX(-1, ARENA.r) - 0.05, x1: standX(-1, 6.2), z0: OVER_PIPE.z - 0.25, z1: OVER_PIPE.z + 0.25 },
} as const;
/** The pipe's ends (centre line), over each stand's top. */
export const OVER_PIPE_ENDS = { east: STANDS.east.x0 + 0.2, west: STANDS.west.x1 - 0.2 } as const;
/** The east pole (a lagged downpipe beside the east stand, against the wall) up onto the stand's top. */
export const EAST_POLE = { x: standX(1, 6.9) - 0.01, z: OVER_PIPE.z + 0.3, r: 0.032 } as const;
/** The junk steps down from the west stand (crate tops, m) on the walkway south of it, highest first. */
export const WEST_STEPS = [
  { x: (STANDS.west.x0 + STANDS.west.x1) / 2 + 0.12, z: OVER_PIPE.z + 0.47, top: 1.36, w: 0.62, d: 0.42 },
  { x: (STANDS.west.x0 + STANDS.west.x1) / 2 + 0.16, z: OVER_PIPE.z + 0.93, top: 0.99, w: 0.6, d: 0.44 },
] as const;

/** The valves: iron wheels on wall pipes over the walkway (angle; the wheel's centre over the walkway; its radius). */
export const VALVE = { wheelR: 0.1, wheelY: RING_WALK.top + 0.2, wallOut: 0.12, promptR: 6.55, reach: 0.42 } as const;
export const VALVES = [
  { id: 'valve_a', a: 305 * DEG, label: 'outflow sluice' },
  { id: 'valve_b', a: 240 * DEG, label: 'inflow' },
] as const;
/**
 * The valve's interactable point: at the wheel, a little over the walkway (a lever's way: the rat on the painted ring,
 * 0.33 m out, facing the wall, has it; the low ring under it is 0.6 down, out of `INTERACT.heightReach`).
 */
export const valvePrompt = (v: { a: number }): Vec3Tuple => {
  const [x, z] = arenaPoint(ARENA.r - VALVE.wallOut, v.a);
  return [x, RING_WALK.top + 0.1, z];
};

/** The inflow culvert (west) and the outflow slot (east, under the entry): mouths in the walkway's inner face. */
export const INFLOW = { a: 270 * DEG, r: 0.22, cy: 0.27 } as const;
export const OUTFLOW_SLOT = { a: 90 * DEG, w: 0.7, y0: 0.03, y1: 0.33 } as const;

/**
 * The flood current after valve B (P5-027 turns it on with the level's surface): a box from the inflow's face east to the
 * outflow's face, 1.2 m wide through the centre, 0.9 m/s toward the outflow.
 */
export const ARENA_FLOW: FlowSpec = {
  id: 'arena_current',
  min: [ARENA.cx - RING_WALK.r0, ARENA.cz - 0.6],
  max: [ARENA.cx + RING_WALK.r0, ARENA.cz + 0.6],
  floorY: LOW_FLOOR,
  surface: LOW_FLOOR + ARENA_WATER.low,
  dir: [1, 0],
  speed: 0.9,
};
/**
 * The current's live zone at a water level (m over the floor): a current pushes swimmers only (Haru wading the low flood is not
 * pushed); the slam on a staggered Gonzo is the hazards' own (`arenaHazards.ts`).
 */
export const arenaCurrentZone = (level: number): FlowZone => ({
  id: ARENA_FLOW.id,
  shape: { kind: 'box', min: [...ARENA_FLOW.min], max: [...ARENA_FLOW.max] },
  floorY: ARENA_FLOW.floorY,
  depth: Math.max(0, level),
  dir: [...ARENA_FLOW.dir],
  strength: ARENA_FLOW.speed,
  current: true,
  // P5-028: the same x0.8 wade as the arena's flood.
  minSlow: ARENA_RISING.minSlow ?? 0.8,
});

/** The grate over the centre (the storm comes through it): size, shaft depth through the slab. */
export const ARENA_GRATE = { x: ARENA.cx, z: ARENA.cz, w: 0.9, d: 0.9, depth: 0.42 } as const;

/** The entry from the fortress yard's west wall: the doorway's z span, the tunnel's floor (deck to walkway), its ceiling. */
export const ENTRY = { z0: ARENA.cz - 0.3, z1: ARENA.cz + 0.3, x0: YARD.x0 - YARD.wallT, x1: YARD.x0, rampX: YARD.x0 - 1.0, top: 1.3 } as const;
/** Where the tunnel meets the arena's wall (x, the wall's inner face at the tunnel's middle). */
export const ENTRY_INNER_X = ARENA.cx + Math.sqrt(ARENA.r * ARENA.r - 0.3 * 0.3);

/** The lighter lamps by the valves (warm, the gem reads them), hung from sticks against the wall. */
export const ARENA_LAMPS = [
  { id: 'arena_lamp_a', a: 299 * DEG, y: 1.12, cd: 1.6, dist: 2.3, seed: 5.3 },
  { id: 'arena_lamp_b', a: 246 * DEG, y: 1.12, cd: 1.6, dist: 2.3, seed: 6.1 },
  // The gang's lamps round the ring: by the NE ramp, over the north junk, over the gap's platforms (higher: over a head on them).
  { id: 'arena_lamp_ne', a: 140 * DEG, y: 1.15, cd: 1.5, dist: 2.4, seed: 7.7 },
  { id: 'arena_lamp_n', a: 192 * DEG, y: 1.15, cd: 1.5, dist: 2.4, seed: 8.9 },
  { id: 'arena_lamp_s', a: 8 * DEG, y: 1.75, cd: 1.7, dist: 2.8, seed: 9.4 },
  // Over the start, just north of the tunnel's mouth: the east stand's south face, its pole (route C's way up).
  { id: 'arena_lamp_e', a: 96 * DEG, y: 1.42, cd: 1.6, dist: 2.4, seed: 10.2 },
] as const;

/** The junk piles on the low ring (Gonzo's throws come from them): centre, footprint radius. */
export const JUNK_PILES = [
  { id: 'junk_ne', a: 160 * DEG, r: 4.8 },
  { id: 'junk_nw', a: 248 * DEG, r: 4.9 },
  { id: 'junk_e', a: 116 * DEG, r: 4.9 },
  { id: 'junk_s', a: 340 * DEG, r: 4.1 },
] as const;

/** Charge scuffs on the walkway's inner face and the gap's wall (angle, height of the mark's middle). */
export const SCUFFS = [
  { a: 64 * DEG, y: 0.3 },
  { a: 102 * DEG, y: 0.25 },
  { a: 150 * DEG, y: 0.32 },
  { a: 196 * DEG, y: 0.28 },
  { a: 232 * DEG, y: 0.3 },
  { a: 282 * DEG, y: 0.27 },
  { a: 10 * DEG, y: 0.34, wall: true },
  { a: 350 * DEG, y: 0.3, wall: true },
] as const;

/**
 * The arena's draw cull: its drawables are shown while the camera is in the yard's west part or past it, the reach's and the
 * fortress's are hidden while the camera is in the arena (past the tunnel). Lights never change.
 */
export const ARENA_CULL = { showX: YARD.x0 + 1.4, showZ: YARD.z1 + 0.3, insideX: ENTRY.x0 - 0.5 } as const;
export const arenaDrawnFrom = (x: number, z: number): boolean => x < ENTRY.x0 || (x < ARENA_CULL.showX && z < ARENA_CULL.showZ);
export const inArena = (x: number): boolean => x < ARENA_CULL.insideX;

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number };
const A = (x: number, y: number, z: number, yaw: number, pitch?: number): Anchor => ({ pos: [x, y, z], yaw, ...(pitch !== undefined ? { pitch } : {}) });
const onWalk = (a: number, r: number, yaw: number, pitch = 0.22): Anchor => {
  const [x, z] = arenaPoint(r, a);
  return A(x, RING_WALK.top, z, yaw, pitch);
};

/** The arena's anchors (regions.json ones first, then helpers). Each stands on a floor the rat can reach (storm_drains.test). */
export const ARENA_ANCHORS: Record<string, Anchor> = {
  /** The arena start: on the walkway where the tunnel from the fortress comes in (east), facing the arena (west). */
  arena: onWalk(90 * DEG, 6.35, -HALF_PI, 0.25),
  /** Valve A (the outflow sluice): on the walkway in front of its wheel, facing it (out to the wall). */
  valve_a: onWalk(VALVES[0].a, VALVE.promptR, VALVES[0].a, 0.2),
  /** Valve B (the inflow): on the walkway in front of its wheel, facing it. */
  valve_b: onWalk(VALVES[1].a, VALVE.promptR, VALVES[1].a, 0.2),
  // Helpers (not in regions.json).
  /**
   * P5-033 (M40): where Haru faces Gonzo on the low ring at the fight's start (gonzoArena GONZO_STARTS[1].haru), facing west
   * at him: the first step's goal and the phase 1 and 2 checkpoints.
   */
  arena_face: A(ARENA.cx + 1.6, LOW_FLOOR, ARENA.cz + 0.7, -HALF_PI, 0.2),
  /** In the tunnel from the yard, at the top of its little ramp (the walkway's height), facing the arena (west). */
  arena_tunnel: A(ENTRY.rampX - 0.15, RING_WALK.top, ARENA.cz, -HALF_PI, 0.2),
  /** In the yard by the doorway, facing it (west). */
  arena_door: A(YARD.x0 + 0.25, DECK, ARENA.cz, -HALF_PI, 0.2),
  /** On the low ring: the middle under the grate, and by each ramp's foot. */
  arena_low: A(ARENA.cx + 1.2, LOW_FLOOR, ARENA.cz + 1.6, -HALF_PI, 0.2),
  arena_gap: A(ARENA.cx - 0.4, LOW_FLOOR, ARENA.cz + 4.4, Math.PI, 0.2),
  arena_ramp_ne: (() => {
    const [x, z] = arenaPoint(RAMPS[0].rIn - 0.25, RAMPS[0].a);
    return A(x, LOW_FLOOR, z, RAMPS[0].a, 0.2);
  })(),
  arena_ramp_sw: (() => {
    const [x, z] = arenaPoint(RAMPS[2].rIn - 0.25, RAMPS[2].a);
    return A(x, LOW_FLOOR, z, RAMPS[2].a, 0.2);
  })(),
  /** The walkway's east end (route B's first jump) facing the platforms, and its west end. */
  arena_walk_e: onWalk(RING_WALK.a0 + 3 * DEG, 6.0, -0.85, 0.25),
  arena_walk_w: onWalk(RING_WALK.a1 - 3 * DEG, 6.0, 0.85, 0.25),
  /** Route C: at the east pole's foot (facing it), on the east and west stands. */
  arena_pole: A(EAST_POLE.x - 0.12, RING_WALK.top, EAST_POLE.z, HALF_PI, 0.3),
  arena_stand_e: A((STANDS.east.x0 + STANDS.east.x1) / 2 - 0.12, overPipeTop(), OVER_PIPE.z, -HALF_PI, 0.25),
  arena_stand_w: A((STANDS.west.x0 + STANDS.west.x1) / 2 + 0.12, overPipeTop(), OVER_PIPE.z, HALF_PI, 0.25),
  // P5-027: the CH4_end helper anchors (Gonzo down against the walkway's face where the current slams him, by the outflow;
  // Haru on the rim over him; the camera points 0.6 m or more from Haru, 15 cm or more off the walls).
  cut_gonzo_down: (() => {
    const z = ARENA.cz + 0.25;
    // P5-034: he lies along the face, head south toward Haru on the rim, his back to the wall (the fall's lie is on his
    // right side), so the arena side sees his face and his gold tooth.
    return A(ARENA.cx + Math.sqrt(RING_WALK.r0 ** 2 - 0.25 ** 2) - 0.2, LOW_FLOOR, z, Math.PI - 0.08);
  })(),
  cut_haru_rim: onWalk(91 * DEG, 5.75, -1.1, 0.2),
  ...Object.fromEntries(
    PLATFORMS.map((p) => {
      const [x, z] = platformAt(p);
      return [p.id, A(x, p.top, z, p.a - HALF_PI, 0.25)];
    }),
  ),
};

/**
 * P5-027, P5-034: CH4_end's camera points, one rail per shot (`cut_cam_s<n>_from` to `_to`; s4 starts where s3 ends), in the
 * air over the low ring west of Gonzo down against the walkway's face (so not floor anchors): 0.6 m or more from Haru on the
 * rim and 15 cm or more off every wall (storm_drains.test). The shots aim at world points (CH4_end.json `look.at`).
 */
export const ARENA_CUT_CAMS: Record<string, Anchor> = {
  cut_cam_s1_from: A(ARENA.cx + 4.0, 0.5, ARENA.cz - 0.65, HALF_PI),
  cut_cam_s1_to: A(ARENA.cx + 4.15, 0.48, ARENA.cz - 0.55, HALF_PI),
  cut_cam_s2_from: A(ARENA.cx + 4.95, 0.8, ARENA.cz + 0.3, HALF_PI),
  cut_cam_s2_to: A(ARENA.cx + 5.0, 0.78, ARENA.cz + 0.27, HALF_PI),
  cut_cam_s3_from: A(ARENA.cx + 4.98, 0.17, ARENA.cz - 0.16, HALF_PI),
  cut_cam_s3_to: A(ARENA.cx + 5.01, 0.165, ARENA.cz - 0.14, HALF_PI),
  cut_cam_s4_to: A(ARENA.cx + 5.04, 0.16, ARENA.cz - 0.12, HALF_PI),
  cut_cam_s5_from: A(ARENA.cx + 4.4, 0.5, ARENA.cz - 0.8, HALF_PI),
  cut_cam_s5_to: A(ARENA.cx + 4.45, 0.49, ARENA.cz - 0.75, HALF_PI),
  cut_cam_s6_from: A(ARENA.cx + 2.5, 0.85, ARENA.cz - 1.4, HALF_PI),
  cut_cam_s6_to: A(ARENA.cx + 2.25, 0.95, ARENA.cz - 1.45, HALF_PI),
  cut_cam_s7_from: A(ARENA.cx + 2.7, 1.3, ARENA.cz - 0.95, HALF_PI),
  cut_cam_s7_to: A(ARENA.cx + 2.1, 1.6, ARENA.cz - 1.15, HALF_PI),
};
