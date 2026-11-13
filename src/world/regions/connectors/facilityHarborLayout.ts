import type { Vec3Tuple } from '../../../core/events';
import { bendPath, pathPointAt, type PathSamples } from '../../prefabs/connectors/kit';

/**
 * conn_facility_harbor (P6-021): the playable connector from the Kujo facility's dock lip (kujo_facility.loading_dock) along the yard's
 * storm culvert to the harbor's gate (harbor.facility_gate). Own frame, meters, the culvert's floor at y 0. One clear way, no guards,
 * no pole, line or cord: the eight prisoners walk it behind Haru in M44. A precast concrete pipe, wider than the old drains (the line
 * keeps to its trail), with a long S under the yard and two street grates in its crown that let the storm in.
 *
 *    s 0      the facility end: the apron's gully behind the start (the dock's cold tube light)
 *    s 4.6    first grate in the crown, rain on the bed under it
 *    s 10.2   second grate
 *    s 14.4   the harbor end: the culvert's mouth behind the gate (the yard's sodium lamp ahead, the goal)
 */
/** `ceiling` is the collider's: at 0.3 m the follow camera takes its tunnel framing (the rail along the bore), as in the other pipes; the drawn crown is higher. */
export const CULVERT = { r: 0.32, cy: 0.18, ceiling: 0.3, halfW: 0.22 } as const;
export const CULVERT_PATH = (): PathSamples => bendPath([0, 0], 0, [{ len: 3.2 }, { turn: 0.6, radius: 1.2 }, { len: 3.0 }, { turn: -1.1, radius: 1.2 }, { len: 2.8 }, { turn: 0.5, radius: 1.2 }, { len: 2.9 }]);
/** Total length (m): 13 to 15 m is a 12 to 14 s walk at 1.1 m/s. */
export const culvertLength = (): number => (CULVERT_PATH()[CULVERT_PATH().length - 1] as { s: number }).s;
/** The street grates in the crown (s along the path). */
export const GRATES = [4.6, 10.2] as const;

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number };
const at = (s: number, back = false): Anchor => {
  const path = CULVERT_PATH();
  const p = pathPointAt(path, s);
  const i = Math.max(0, path.findIndex((q) => q.s >= s));
  const yaw = (path[i] as { yaw: number }).yaw;
  return { pos: [p[0], 0, p[1]], yaw: back ? Math.atan2(Math.sin(yaw + Math.PI), Math.cos(yaw + Math.PI)) : yaw, pitch: 0.1 };
};

/** A first trip starts this far in from a plug: the plug's face is 0.28 m from the path's end, and the camera's arm needs 0.63 m of pipe behind Haru (P6-054: at 0.5 m the first frame's lens was 0.21 m from him). */
const FIRST_IN = 0.95;

/** The connector's anchors (the ends of `CONNECTORS` conn_facility_harbor). */
export const FACILITY_HARBOR_ANCHORS = (): Record<string, Anchor> => {
  const L = culvertLength();
  return {
    /** A first trip from the facility starts here (facing down the culvert), a repeat trip nearer the far end. */
    from_facility: at(FIRST_IN),
    /** P7-233: a load with no trip (debug, shots) starts here too, so its spawn camera sits behind the rat in the culvert. */
    start: at(FIRST_IN),
    short_from_facility: at(L - 2.6),
    /** A trip toward the harbor hands over here (the culvert's mouth). */
    to_harbor: at(L - 0.3),
    /** A first trip from the harbor starts here (facing up the culvert), a repeat trip nearer the facility end. */
    from_harbor: at(L - FIRST_IN, true),
    short_from_harbor: at(2.6, true),
    /** A trip toward the facility hands over here (the gully under the apron). */
    to_facility: at(0.3, true),
  };
};

/** The ends: the light behind each (the dock's cold tubes, the yard's sodium lamp). */
export const ENDS = [
  { color: 0xb8d0e0, cd: 1.6, glow: 0x8fb0d0 },
  { color: 0xffb060, cd: 1.1, glow: 0xffa050 },
] as const;
