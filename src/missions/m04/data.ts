import type { HumanSpawn } from '../../actors/ai/spawn';
import type { Vec3Tuple } from '../../core/events';
import { DRAIN } from '../../world/regions/ramen_kitchen/layout';
import { BIKE_LANE, TOBACCO, TOBACCO_FRONT } from '../../world/regions/shotengai/layout';

/** Objective ids of M04 (the def in `defs/M04.ts` builds the graph from these). */
export const M04 = { pipe: 'm04_pipe', capsule: 'm04_capsule', noren: 'm04_noren', row: 'm04_row', drop: 'm04_drop', back: 'm04_back', end: 'm04_end' } as const;

/** Beat number (1 to 5) of an objective id: the five beats of missions.json M04. */
export const BEAT_OF: Record<string, number> = { [M04.pipe]: 1, [M04.capsule]: 1, [M04.noren]: 2, [M04.row]: 3, [M04.drop]: 4, [M04.back]: 5, [M04.end]: 5 };

export const KITCHEN_ID = 'ramen_kitchen';
export const ARCADE_ID = 'shotengai';
export const OFFICER_ID = 'officer';
/** The tobacco machine's coin return (shotengai layout `TOBACCO_DROP`). */
export const DROP_ID = 'drop_tobacco';

/**
 * Where the capsule waits in the kitchen: on the tile a step north west of the floor drain, between the drain the rat comes up
 * through and the noren doorway it leaves by. The ramen master is the clan's human contact: he leaves the capsule by the drain
 * grate after closing (decisions.md P2-021). Its long axis lies along the way to the noren.
 */
export const CAPSULE_SPOT: Vec3Tuple = [DRAIN.x - 0.36, 0, DRAIN.z - 0.24];
export const CAPSULE_YAW = 0.35;

/**
 * P2-170: the delivered capsule in the tobacco machine's coin return (shotengai props `tobaccoMachine`, the cup under
 * `TOBACCO_DROP`). Pushed in end first: its back end rests on the cup's floor (on the old coin) against the machine's
 * front, its body leans on the cup's front lip, so the front cap and the brass tube show over the lip from rat height.
 * `back` is the back tip (x, y, z); `pitch` lifts the front tip out of the machine (rad).
 */
export const CUP_CAPSULE = {
  back: [TOBACCO.x + TOBACCO.cup.dx, TOBACCO.cup.y - 0.022, TOBACCO_FRONT - 0.01] as Vec3Tuple,
  pitch: 0.65,
} as const;

/**
 * The bicycle patrol (P2-020): the officer rides the arcade's lane (in from the west street along the south side past the
 * vending row and the tobacconist, a U turn at the east end, back along the north side past the ramen noren, out). Lap 0
 * starts `offset` s after the arcade loads, then one lap a minute. The offset leaves the arrival and Ginko's vending row
 * lines (about 15 s) before the first bell, so the player hears "once a minute" before he comes and sees him pass.
 */
export const BIKE_OFFSET = 20;
export const BIKE_PERIOD = 60;
export const BIKE_SPAWN: HumanSpawn = {
  id: OFFICER_ID,
  archetype: 'officer',
  bike: { lane: BIKE_LANE.map((_, i) => `bike_lane_${i}`), period: BIKE_PERIOD, offset: BIKE_OFFSET },
};

/** A footstep this loud (m) on tile or metal is the "too loud" lesson; a step on cardboard the "quiet" one. */
export const LOUD_STEP = 1.2;
