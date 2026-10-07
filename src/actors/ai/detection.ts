import type { Vec3Tuple } from '../../core/events';
import { ARCHETYPES, NOTICE_FLOOR, THRESHOLDS, escalationSpeed, type ArchetypeId, type ArchetypeTuning } from './tuning';

/**
 * Detection meter of one AI (pure). Fills by the perceived rate, decays after the rat has been out of sight for a short
 * delay, and keeps the last place the rat was seen. `detection_rate` is the Sake Rice Ball buff (-0.15 slows the fill by 15 percent).
 */
export type DetectionState = 'unaware' | 'suspicious' | 'investigating' | 'alert';

export const stateForValue = (v: number): DetectionState =>
  v >= THRESHOLDS.alert ? 'alert' : v >= THRESHOLDS.investigating ? 'investigating' : v >= THRESHOLDS.suspicious ? 'suspicious' : 'unaware';

export interface Sighting {
  /** Fill per second from `perceive`. */
  rate: number;
  /** Where the rat is (becomes the last known position). */
  pos: Vec3Tuple;
}

export class DetectionMeter {
  value = 0;
  state: DetectionState = 'unaware';
  /** Where the rat was last seen or heard; cleared when the meter is back to unaware. */
  lastKnown: Vec3Tuple | null = null;
  /** Seconds since the rat was last registered. */
  unseenFor = 0;
  /** Added to 1 to scale the fill (-0.15 slows it by 15 percent); never below 10 percent. */
  detectionRate = 0;
  private readonly decayPerSec: number;
  private readonly decayDelay: number;

  constructor(archetype: ArchetypeId, tuning?: ArchetypeTuning) {
    const a = tuning ?? ARCHETYPES[archetype];
    this.decayPerSec = a.decayPerSec;
    this.decayDelay = a.decayDelay;
  }

  /** Advances `dt` seconds. `seen` is this step's perception (null or a rate under the notice floor means out of sight). Returns the new state if it changed. */
  update(dt: number, seen: Sighting | null): DetectionState | null {
    if (seen && seen.rate >= NOTICE_FLOOR) {
      this.unseenFor = 0;
      this.lastKnown = seen.pos;
      this.value = Math.min(1, this.value + seen.rate * escalationSpeed(this.value) * Math.max(0.1, 1 + this.detectionRate) * dt);
    } else {
      this.unseenFor += dt;
      if (this.unseenFor > this.decayDelay) this.value = Math.max(0, this.value - this.decayPerSec * dt);
    }
    return this.settle();
  }

  /** A heard noise or a bark: adds `gain` and remembers `pos`. Not scaled by `detectionRate` (that buff is about sight). */
  stimulate(gain: number, pos: Vec3Tuple): DetectionState | null {
    if (gain <= 0) return null;
    this.unseenFor = 0;
    this.lastKnown = pos;
    this.value = Math.min(1, this.value + gain);
    return this.settle();
  }

  /** Brings the meter down to at most `max` (a guard that gave up searching goes back to work calm). */
  calm(max = 0): void {
    if (this.value > max) this.value = max;
    this.settle();
  }

  reset(): void {
    this.value = 0;
    this.state = 'unaware';
    this.lastKnown = null;
    this.unseenFor = 0;
  }

  private settle(): DetectionState | null {
    const next = stateForValue(this.value);
    // Forgotten only once the rat is out of sight and the meter has run out.
    if (next === 'unaware' && this.unseenFor > 0) this.lastKnown = null;
    if (next === this.state) return null;
    this.state = next;
    return next;
  }
}
