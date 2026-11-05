import type { Vec3Tuple } from '../../core/events';
import { GAZE_BAND, LOOK_UP, type GazeBand } from './tuning';

/**
 * Guards look up (TECH.md "Stealth balance", P2-065). Pure: no three.js, no clock. A human who hears a noise whose source
 * is `LOOK_UP.minRise` m or more above his feet turns toward it and opens his gaze band to 30 below and 70 above for
 * `LOOK_UP.hold` s, and for as long as he goes on after that point (suspicious, investigating, chasing or searching with
 * his last known point up there, within `samePoint` m of it). His head pitches up toward it, at least `minPitchDeg`.
 */
export class LookUp {
  /** The point he looks up at, or null. */
  at: Vec3Tuple | null = null;
  /** Seconds of the hold left (0 when only his investigation keeps it). */
  left = 0;
  /** Head pitch now (rad, + up), eased toward the wanted one. */
  pitch = 0;

  /** P6-013: `minRise` is how far above his feet (m) a noise must be (the hazmat staff: 1.5 m; everyone else `LOOK_UP.minRise`). */
  constructor(readonly minRise: number = LOOK_UP.minRise) {}

  get active(): boolean {
    return this.at !== null;
  }

  /** A noise was heard at `noise`: from `minRise` (1.0 m) or more above his feet, he looks up at it. Returns whether it counted. */
  hear(noise: Vec3Tuple, feetY: number): boolean {
    if (noise[1] - feetY < this.minRise) return false;
    this.at = [noise[0], noise[1], noise[2]];
    this.left = LOOK_UP.hold;
    return true;
  }

  /**
   * One step. `focus` is the point he is going after now (his last known point while suspicious, investigating, alert or
   * searching), or null: one up high near the look point keeps the look up going and follows it.
   */
  step(dt: number, feet: Vec3Tuple, eyeHeight: number, focus: Vec3Tuple | null): void {
    const at = this.at;
    if (at) {
      const kept = !!focus && focus[1] - feet[1] >= this.minRise && Math.hypot(focus[0] - at[0], focus[2] - at[2]) <= LOOK_UP.samePoint;
      if (kept && focus) {
        this.at = [focus[0], focus[1], focus[2]];
        this.left = Math.max(this.left - dt, 0);
      } else {
        this.left -= dt;
        if (this.left <= 0) {
          this.at = null;
          this.left = 0;
        }
      }
    }
    const want = this.at ? lookUpPitch([feet[0], feet[1] + eyeHeight, feet[2]], this.at) : 0;
    this.pitch += (want - this.pitch) * (1 - Math.exp(-dt / LOOK_UP.tau));
    if (!this.at && Math.abs(this.pitch) < 1e-4) this.pitch = 0;
  }

  reset(): void {
    this.at = null;
    this.left = 0;
    this.pitch = 0;
  }
}

/** The head pitch (rad, + up) for looking at `at` from the eyes: toward it, at least `minPitchDeg`, at most `maxPitchDeg`. */
export function lookUpPitch(eye: Vec3Tuple, at: Vec3Tuple): number {
  const flat = Math.max(0.05, Math.hypot(at[0] - eye[0], at[2] - eye[2]));
  const deg = (Math.atan2(at[1] - eye[1], flat) * 180) / Math.PI;
  return (Math.min(LOOK_UP.maxPitchDeg, Math.max(LOOK_UP.minPitchDeg, deg)) * Math.PI) / 180;
}

/**
 * A human's gaze band now: the normal one (60 below, 20 above), the look up one (30 below, 70 above), and a guard who is
 * after something (suspicious, investigating, alert or searching) looks down at the floor round his shoes too (90 below).
 */
export function humanBand(lookingUp: boolean, hunting: boolean): GazeBand {
  const b = lookingUp ? GAZE_BAND.lookUp : GAZE_BAND.human;
  return hunting ? { down: 90, up: b.up } : b;
}
