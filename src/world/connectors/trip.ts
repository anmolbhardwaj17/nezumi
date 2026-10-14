import type { Vec3Tuple } from '../../core/events';
import type { ConnectorDef, ConnectorEnd } from './defs';

/** A first trip crosses the whole connector; once it has been crossed in full a trip starts near the far end. */
export type TripMode = 'full' | 'short';

/**
 * How a walk through a link uses its connector (debug `travel` and the mission's walk):
 * - `walk`: the player crosses it (the game);
 * - `pass`: the rat is placed in it and the hand over runs as soon as the next region is ready (debug scripts that only
 *   need to arrive, like the old instant travel, and the memory checks);
 * - `off`: the old instant cut (never used by the game).
 */
export type TripStyle = 'walk' | 'pass' | 'off';

export function tripMode(seen: boolean, override?: TripMode | null): TripMode {
  if (override) return override;
  return seen ? 'short' : 'full';
}

/** Anchor a trip starts on. */
export const tripSpawn = (from: ConnectorEnd, mode: TripMode): string => (mode === 'short' ? from.short : from.spawn);

/** True when the feet are inside the exit zone of the end the trip leads to. */
export function atExit(feet: Vec3Tuple, exit: Vec3Tuple, def: Pick<ConnectorDef, 'exitRadius' | 'exitHeight'>): boolean {
  return Math.hypot(feet[0] - exit[0], feet[2] - exit[2]) <= def.exitRadius && Math.abs(feet[1] - exit[1]) <= def.exitHeight;
}

/** What one trip did (debug `region('connector')`, the connector_kitchen_pipe report). */
export interface TripRecord {
  id: string;
  from: string;
  to: string;
  mode: TripMode;
  style: TripStyle;
  /** Sim seconds from the first step in the connector to the hand over starting (the rat at the exit). */
  seconds: number | null;
  /** Sim seconds into the trip when the next region was resident (built in the background). */
  readyAfter: number | null;
  /** Drops that hit the rat. */
  hits: number;
  /** Wall ms of the synchronous region swap at the hand over (the one long frame of the hand over). */
  swapMs: number | null;
  /**
   * P7-098: wall ms of the next region's first fixed step, run in its own task right after the swap and before the next
   * frame (`FixedStepLoop.stepAhead`); absent when a frame came first.
   */
  stepAheadMs?: number | null;
  /** P7-098: wall ms of the swap into the connector at the trip's start. */
  entrySwapMs?: number | null;
  /** How the trip ended: arrived, or cut short by another load (a restart). */
  result: 'running' | 'arrived' | 'aborted';
}
