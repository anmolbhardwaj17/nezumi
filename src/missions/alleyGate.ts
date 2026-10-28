import type { Vec3Tuple } from '../core/events';
import type { FlowZone } from '../systems/water';
import { BA, FLOOD, VENT_SILL, WEST_LANDING } from '../world/regions/back_alley/layout';

/**
 * P4-056 (Anmol 2026-10-27: "the swing and the zip must be the only way forward, gate the floor"): the back alley's flooded
 * floor between the arcade's back landing and Denki's vent is a gate in M05 and M18. A rat standing in the flood water there
 * for `hold` s is swept back to the last checkpoint (the mission fails with `SWEPT`, the caught flow restarts it). The
 * stretch is the whole alley width from the landing's east edge to just past the vent's ledge, so a rat cannot walk the
 * floor to AC4, the crates or the vent, and a fall off the course into the water never costs more than the last
 * checkpoint. East of the vent the old flood stays (the current carries a rat off the curb onto the stairs: M05's landing
 * cheese).
 */
export const ALLEY_GATE = { x0: WEST_LANDING.x1 - 0.02, x1: VENT_SILL.x1 + 0.1, hold: 0.3 } as const;

/**
 * P4-080: the warning before the sweep. Over the gate's stretch the flood pulls harder than elsewhere (this zone, set by the
 * mission; the strongest flow wins), so a rat that steps in is visibly dragged downstream at once, under the foam ripples of
 * `AlleyGateCue`, before the gate sends it back.
 */
export const GATE_PULL: FlowZone = {
  id: 'alley_gate_pull',
  shape: { kind: 'box', min: [ALLEY_GATE.x0, BA.zN], max: [ALLEY_GATE.x1, BA.zS] },
  floorY: 0,
  depth: FLOOD.depth,
  dir: [1, 0],
  strength: 1.4,
};

/** Inside the gate's stretch of the alley (x only: the gate is the whole width). */
export const inAlleyGate = (feet: Vec3Tuple): boolean => feet[0] >= ALLEY_GATE.x0 && feet[0] <= ALLEY_GATE.x1;

/** Counts the time a rat stands in the gate's water; `step` returns true once (when it has been in it `hold` s). */
export class AlleyGate {
  private t = 0;
  private tripped = false;
  /** Where the rat stood when the gate tripped (for the event and the logs). */
  at: Vec3Tuple | null = null;

  /** P4-080: the rat stood in the gate's water on the last step (also after the trip: the warning cue plays on). */
  wading = false;

  /** `wet`: the flood's water is at the feet now. */
  step(feet: Vec3Tuple | null, wet: boolean, dt: number): boolean {
    this.wading = !!feet && wet && inAlleyGate(feet);
    if (this.tripped) return false;
    if (!this.wading || !feet) {
      this.t = 0;
      return false;
    }
    this.t += dt;
    if (this.t < ALLEY_GATE.hold - 1e-9) return false;
    this.tripped = true;
    this.at = [feet[0], feet[1], feet[2]];
    return true;
  }

  reset(): void {
    this.t = 0;
    this.wading = false;
    this.tripped = false;
    this.at = null;
  }
}
