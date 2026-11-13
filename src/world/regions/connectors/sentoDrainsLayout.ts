import type { Vec3Tuple } from '../../../core/events';
import { bendPath, pathPointAt, type PathSamples } from '../../prefabs/connectors/kit';

/**
 * conn_sento_drains (P5-013): the playable connector from the sento's sump outflow (sento.drain_channel) down the old outflow
 * pipe to the storm drains' sento_outflow on the first reach's east ledge. Own frame, meters, the pipe's floor at y 0 (the silt
 * bed the rat walks on). The pipe leaves the sento end (s 0) heading +z, bends right and left round old foundations (an S),
 * and ends at the drains end. No guards; a trickle runs down it.
 *
 *    s 0     the sento end: the sump's grate behind the start (the boiler room's warm bulb through the bars)
 *    s 1.6   first bend (east), past a fallen brick
 *    s 3.9   second bend (back west), a rag caught on a joint
 *    s 6.3   third bend (south again)
 *    s 8.3   the drains end: the outflow's grate into the reach (the grates' cold street light)
 */
export const PIPE = { r: 0.2, cy: 0.13, ceiling: 0.3, halfW: 0.15 } as const;
export const PIPE_PATH = (): PathSamples => bendPath([0, 0], 0, [{ len: 1.6 }, { turn: -0.7, radius: 0.7 }, { len: 1.8 }, { turn: 1.4, radius: 0.6 }, { len: 1.6 }, { turn: -0.7, radius: 0.7 }, { len: 1.5 }]);
/** Total length of the pipe (m). */
export const pipeLength = (): number => (PIPE_PATH()[PIPE_PATH().length - 1] as { s: number }).s;

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number };
const at = (s: number, back = false): Anchor => {
  const path = PIPE_PATH();
  const p = pathPointAt(path, s);
  const i = Math.max(0, path.findIndex((q) => q.s >= s));
  const yaw = (path[i] as { yaw: number }).yaw;
  return { pos: [p[0], 0, p[1]], yaw: back ? Math.atan2(Math.sin(yaw + Math.PI), Math.cos(yaw + Math.PI)) : yaw, pitch: 0.12 };
};

/** The connector's anchors (the ends of `CONNECTORS` conn_sento_drains). */
export const SENTO_DRAINS_ANCHORS = (): Record<string, Anchor> => {
  const L = pipeLength();
  return {
    /** A first trip from the sento starts here (facing down the pipe), a repeat trip nearer the far end. */
    from_sento: at(0.4),
    /** P7-233: a load with no trip (debug, shots) starts here, far enough in (as the culvert's 0.95 m) for the camera's arm to fit
     * in the pipe behind the rat. */
    start: at(0.95),
    short_from_sento: at(L - 1.3),
    /** A trip toward the drains hands over here (the drains end's grate). */
    to_drains: at(L - 0.25),
    /** A first trip from the drains starts here (facing up the pipe), a repeat trip nearer the sento end. */
    from_drains: at(L - 0.4, true),
    short_from_drains: at(1.3, true),
    /** A trip toward the sento hands over here (the sump's grate). */
    to_sento: at(0.25, true),
  };
};

/** The ends' grates: s, the light behind them (warm boiler room, cold street through the reach's grates). */
export const ENDS = [
  { s: 0, color: 0xffa860, cd: 1.6, glow: 0xff9a50 },
  { s: -1, color: 0x9fc8e8, cd: 1.4, glow: 0x7fb6d8 },
] as const;
