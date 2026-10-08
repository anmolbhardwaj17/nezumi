import { CLIPS } from './clips/library';
import { HeadLook } from './clips/lookAt';
import { ClipPlayer } from './clips/player';
import { BonePose } from './clips/rig';
import { lerpPose, neutralPose, pickLocomotion, type RatPose, type RatState, solveGait, STRIDE } from './gait';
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
  /** 0 to 1: squeeze crawl or hide tuck, shown as the `crawl` clip (a low long pose), never as a scale. */
  crawl?: number;
}

const BLEND_RATE = 16;

/**
 * Drives one RatModel. Layers (TECH.md "Rat rig"): the procedural gait (state from motion, phase advanced by distance
 * travelled so feet keep pace with the ground, poses blended), then the pose clips (`clips`: crossfaded keyframe clips
 * with bone masks, the crawl as a driven layer, additive squash), then the head look at (`look`), then the verlet tail.
 */
export class RatAnimator {
  state: RatState = 'idle';
  /** Gait phase in radians. */
  phase: number;
  /** Free running clock in seconds (idle sniffing, whisker twitch). */
  time: number;
  readonly pose: RatPose = neutralPose();
  /** Pose clips over the gait (P2-053): `clips.play('flip')`, `clips.stop('ledge_hang')` ... */
  readonly clips: ClipPlayer;
  /** Head and neck look at, after the clips: set `look.target` to a world point (a sound) or null. */
  readonly look = new HeadLook();
  /** The gait as bones, and the final layered pose written to the model this frame. */
  readonly base: BonePose;
  readonly out: BonePose;
  private readonly target: RatPose = neutralPose();
  private first = true;
  private first2 = true;

  constructor(readonly model: RatModel, timeOffset = 0) {
    this.time = timeOffset;
    this.phase = timeOffset * 3.1;
    this.clips = new ClipPlayer(model.rigInfo, CLIPS);
    this.base = new BonePose(model.rigInfo);
    this.out = new BonePose(model.rigInfo);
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
    solveGait(state, this.phase, this.time, this.target);
    const turn = Math.max(-6, Math.min(6, m.turn ?? 0));
    this.target.hipsRoll -= turn * 0.02;
    this.target.headYaw += turn * 0.04;
    // The tail swings to the outside of a turn; the loose verlet chain then lags further out and whips back.
    this.target.tailYaw -= turn * 0.2;
    const k = this.first ? 1 : 1 - Math.exp(-BLEND_RATE * h);
    this.first = false;
    lerpPose(this.pose, this.target, k);
    this.model.poseToBones(this.pose, this.base);
    // The squeeze crawl and hide tuck follow the crawl amount, in step with the gait (one clip second per gait cycle).
    const ct = this.phase / (Math.PI * 2);
    if (this.first2) this.clips.drive('crawl', m.crawl ?? 0, ct);
    else this.clips.driveToward('crawl', m.crawl ?? 0, ct, h, this.base);
    this.first2 = false;
    this.clips.update(h);
    this.clips.apply(this.base, this.out);
    this.model.writeBones(this.out);
    this.look.apply(this.model, h, this.out.look);
    this.model.updateTail(h);
    return state;
  }
}
