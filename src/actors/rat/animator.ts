import { applyCrawl, lerpPose, neutralPose, pickLocomotion, type RatPose, type RatState, solveGait, STRIDE } from './gait';
import type { RatModel } from './ratModel';

export interface RatMotion {
  /** Horizontal ground speed in m/s (or climb speed in m/s while climbing). */
  speed: number;
  sneak?: boolean;
  sprint?: boolean;
  airborne?: boolean;
  /** Turn rate in rad/s (leans the body into turns). */
  turn?: number;
  /** Forces a state (climb, carry, gnaw ... driven by verbs or debug). */
  forced?: RatState | null;
  /** 0 to 1: squeeze crawl or hide tuck, shown as a low long pose (`applyCrawl`), never as a scale. */
  crawl?: number;
}

const BLEND_RATE = 16;

/**
 * Drives one RatModel: picks the state from motion, advances the gait phase by distance travelled (so feet keep pace
 * with the ground), blends poses, and steps the verlet tail.
 */
export class RatAnimator {
  state: RatState = 'idle';
  /** Gait phase in radians. */
  phase: number;
  /** Free running clock in seconds (idle sniffing, whisker twitch). */
  time: number;
  readonly pose: RatPose = neutralPose();
  private readonly target: RatPose = neutralPose();
  private first = true;

  constructor(readonly model: RatModel, timeOffset = 0) {
    this.time = timeOffset;
    this.phase = timeOffset * 3.1;
  }

  update(dt: number, m: RatMotion): RatState {
    const h = Math.min(Math.max(dt, 0), 0.1);
    const state = m.forced ?? pickLocomotion(m);
    this.state = state;
    this.time += h;
    const stride = STRIDE[state];
    const moving = state !== 'idle' && state !== 'gnaw' && state !== 'air';
    if (moving) this.phase += (Math.PI * 2 * Math.max(0, m.speed) * h) / stride;
    else if (state === 'air') this.phase += h * 10;
    this.phase %= Math.PI * 2 * 64;
    // Climb and carry without movement still animate gently so a held pose never freezes.
    if ((state === 'climb' || state === 'carry') && m.speed < 0.02) this.phase += 0;
    solveGait(state, this.phase, this.time, this.target);
    const turn = Math.max(-6, Math.min(6, m.turn ?? 0));
    this.target.hipsRoll -= turn * 0.02;
    this.target.headYaw += turn * 0.04;
    // The tail swings to the outside of a turn; the loose verlet chain then lags further out and whips back.
    this.target.tailYaw -= turn * 0.2;
    if (m.crawl) applyCrawl(this.target, m.crawl);
    const k = this.first ? 1 : 1 - Math.exp(-BLEND_RATE * h);
    this.first = false;
    lerpPose(this.pose, this.target, k);
    this.model.applyPose(this.pose);
    this.model.updateTail(h);
    return state;
  }
}
