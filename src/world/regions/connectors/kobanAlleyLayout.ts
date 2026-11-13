import type { Vec3Tuple } from '../../../core/events';
import { bendPath, pathPointAt, type PathSamples } from '../../prefabs/connectors/kit';

/**
 * conn_koban_alley (P5-018): the playable connector from the koban's exit vent (koban.exit_vent, the grille in the alley nook's
 * north wall) along the station's old galvanised exhaust duct to the back alley's wall vent (back_alley.koban_vent, low in the
 * arcade backs' wall near the street end). Own frame, meters, the duct's floor at y 0. The duct leaves the koban end (s 0)
 * heading +z, jogs east round a footing and back, and ends at the alley's grille.
 *
 *    s 0     the koban end: the exit vent's grille hanging open behind the start (the nook's warm caged bulb)
 *    s 1.4   a jog east (a dented elbow, a fallen fastener)
 *    s 3.0   back north, lint and a leaf blown in
 *    s 4.7   the alley end: the wall vent's louvres (the alley's cool night light through them)
 */
export const DUCT = { r: 0.2, cy: 0.13, ceiling: 0.3, halfW: 0.15 } as const;
export const DUCT_PATH = (): PathSamples => bendPath([0, 0], 0, [{ len: 1.3 }, { turn: 0.8, radius: 0.6 }, { len: 0.9 }, { turn: -0.8, radius: 0.6 }, { len: 1.4 }]);
/** Total length of the duct (m). */
export const ductLength = (): number => (DUCT_PATH()[DUCT_PATH().length - 1] as { s: number }).s;

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number };
const at = (s: number, back = false): Anchor => {
  const path = DUCT_PATH();
  const p = pathPointAt(path, s);
  const i = Math.max(0, path.findIndex((q) => q.s >= s));
  const yaw = (path[i] as { yaw: number }).yaw;
  return { pos: [p[0], 0, p[1]], yaw: back ? Math.atan2(Math.sin(yaw + Math.PI), Math.cos(yaw + Math.PI)) : yaw, pitch: 0.12 };
};

/** The connector's anchors (the ends of `CONNECTORS` conn_koban_alley). */
export const KOBAN_ALLEY_ANCHORS = (): Record<string, Anchor> => {
  const L = ductLength();
  return {
    /** A first trip from the koban starts here (facing down the duct), a repeat trip nearer the far end. */
    from_koban: at(0.4),
    /** P7-233: a load with no trip (debug, shots) starts here, far enough in (as the culvert's 0.95 m) for the camera's arm to fit
     * in the duct behind the rat. */
    start: at(0.95),
    short_from_koban: at(L - 1.2),
    /** A trip toward the alley hands over here (the wall vent's louvres). */
    to_alley: at(L - 0.25),
    /** A first trip from the alley starts here (facing up the duct), a repeat trip nearer the koban end. */
    from_alley: at(L - 0.4, true),
    short_from_alley: at(1.2, true),
    /** A trip toward the koban hands over here (the exit vent's open grille). */
    to_koban: at(0.25, true),
  };
};

/** The ends: the light behind each (the nook's warm caged bulb, the alley's cool night through the louvres). */
export const ENDS = [
  { color: 0xffb870, cd: 0.9, glow: 0xffa860 },
  { color: 0x8fb0d8, cd: 1.2, glow: 0x7fa8d8 },
] as const;
