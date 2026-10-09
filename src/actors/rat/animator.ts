import { CLIPS } from './clips/library';
import { HeadLook } from './clips/lookAt';
import { ClipPlayer } from './clips/player';
import { BonePose } from './clips/rig';
import { FOOT_GAITS, type GroundFn } from './feet';
import { lerpPose, neutralPose, pickLocomotion, type RatPose, type RatState, solveGait, STRIDE } from './gait';
import { RatLocomotion } from './locomotion';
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
  /** Sideways lean (rad, + leans to the rat's left), on a balance line: the body rolls, the tail counters it (P2-055). */
  lean?: number;
}

/**
 * Spine bend into turns (P2-055, GAME.md "Rat anatomy": 25 degrees or more at a 3 rad/s running turn, each of the middle
 * four spine bones 3 or more; 12 or more walking at 2 rad/s): the whole back yaws toward the inside by `k` x the turn
 * rate (rad per rad/s), at most `max`, spread evenly over the spine bones; the pelvis turns out by a quarter of it, so the
 * body bends round the turn like a bow about its middle.
 */
export const SPINE_TURN: { k: Partial<Record<RatState, number>>; max: number } = {
  k: { run: 0.2, walk: 0.14, carry: 0.12, sneak: 0.12, idle: 0.05 },
  max: 0.75,
};
/**
 * Tail balance (P2-055): it swings `turn` rad per rad/s to the outside of a turn, `lean` rad per rad of lean to the side
 * opposite a lean, and lifts `air` in a jump; while it balances it is up to `hold` times stiffer (held, not dragged).
 */
export const TAIL_BALANCE = { turn: 0.35, lean: 5, air: 1.5, hold: 2.5 } as const;

const BLEND_RATE = 16;
/** After a state change the gait pose crossfades for this long (s); then it follows the solver exactly. */
const STATE_FADE = 0.3;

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
  /** Foot planting, body adapt and leg IK (P2-054): runs under the clips, gives way to clips that own the body. */
  readonly loco: RatLocomotion;
  /** The gait as bones, and the final layered pose written to the model this frame. */
  readonly base: BonePose;
  readonly out: BonePose;
  private readonly target: RatPose = neutralPose();
  private first = true;
  private first2 = true;
  private state0: RatState | null = null;
  private leanNow = 0;
  private turnS = 0;
  private sinceChange = 0;

  constructor(readonly model: RatModel, timeOffset = 0) {
    this.time = timeOffset;
    this.phase = timeOffset * 3.1;
    this.clips = new ClipPlayer(model.rigInfo, CLIPS);
    this.base = new BonePose(model.rigInfo);
    this.out = new BonePose(model.rigInfo);
    this.loco = new RatLocomotion(model);
  }

  /** The ground the feet stand on (a short ray down, world); null is flat ground at the rat's own height. */
  setGround(g: GroundFn | null): void {
    this.loco.ground = g;
    this.model.tailGround = g;
  }

  /** A teleport or respawn: feet are planted again under the body. */
  resetFeet(): void {
    this.loco.reset();
  }

  update(dt: number, m: RatMotion): RatState {
    const h = Math.min(Math.max(dt, 0), 0.1);
    const state = m.forced ?? pickLocomotion(m);
    this.state = state;
    this.time += h;
    // Ground per gait cycle: the foot gait's stride (scaled with the rat, so feet keep pace with the ground), else the table.
    const stride = (FOOT_GAITS[state]?.stride ?? STRIDE[state]) * (FOOT_GAITS[state] ? this.model.params.scale * this.loco.strideScale : 1);
    const moving = state !== 'idle' && state !== 'gnaw' && state !== 'air';
    if (moving) this.phase += (Math.PI * 2 * Math.max(0, m.speed) * h) / stride;
    else if (state === 'air') this.phase += h * 10;
    this.phase %= Math.PI * 2 * 64;
    if (state !== this.state0) this.sinceChange = 0;
    this.sinceChange += h;
    solveGait(state, this.phase, this.time, this.target);
    // The turn rate is smoothed (it comes from fixed steps and jumps), everything it drives eases with it.
    const k = this.first ? 1 : 1 - Math.exp(-BLEND_RATE * h);
    this.turnS += (Math.max(-6, Math.min(6, m.turn ?? 0)) - this.turnS) * k;
    const turn = this.turnS;
    this.target.hipsRoll -= turn * 0.02;
    this.target.headYaw += turn * 0.04;
    // The back bends into the turn (the pelvis turns out by a quarter: more swings the outer haunch onto its planted foot).
    const bend = Math.max(-SPINE_TURN.max, Math.min(SPINE_TURN.max, turn * (SPINE_TURN.k[state] ?? 0)));
    this.target.spineYaw += bend;
    this.target.hipsYaw -= bend * 0.25;
    // The tail swings to the outside of a turn and against a lean; the loose verlet chain then lags further out and whips back.
    const lean = Math.max(-0.6, Math.min(0.6, m.lean ?? 0));
    this.target.tailYaw -= turn * TAIL_BALANCE.turn + lean * TAIL_BALANCE.lean;
    if (state === 'air') this.target.tailLift = Math.max(this.target.tailLift, TAIL_BALANCE.air);
    // Leaving the ground upward: the back bunches for the push (an additive pose, the jump itself is not delayed).
    if (state === 'air' && this.state0 !== 'air' && this.state0 !== null && this.loco.vel.y > 0.25) this.clips.play('bunch');
    this.state0 = state;
    this.first = false;
    // A new state crossfades in; within a state the pose is exactly the solver's (a lag would flatten the fast gallop flex).
    lerpPose(this.pose, this.target, this.sinceChange < STATE_FADE ? k : 1);
    this.model.poseToBones(this.pose, this.base);
    // A lean rolls the whole body (left side down for a positive lean).
    this.leanNow += (lean - this.leanNow) * k;
    this.base.root[2] -= this.leanNow;
    // An active tail: it holds its swing out of a turn, against a lean and up in a jump instead of trailing loose.
    this.base.tail.stiffness *= 1 + TAIL_BALANCE.hold * Math.min(1, Math.abs(turn) / 3 + Math.abs(this.leanNow) * 6 + (state === 'air' ? 1 : 0));
    // Feet: planted world points, the body follows them (ramps, steps); the IK gives way to clips that own the body.
    this.loco.plan(h, state, this.phase / (Math.PI * 2), Math.max(0, m.speed), 1 - this.clips.bodyWeight());
    this.loco.adaptBody(this.base);
    // The squeeze crawl and hide tuck follow the crawl amount, in step with the gait (one clip second per gait cycle).
    const ct = this.phase / (Math.PI * 2);
    if (this.first2) this.clips.drive('crawl', m.crawl ?? 0, ct);
    else this.clips.driveToward('crawl', m.crawl ?? 0, ct, h, this.base);
    this.first2 = false;
    this.clips.update(h);
    this.clips.apply(this.base, this.out);
    this.model.writeBones(this.out);
    this.loco.solve(h);
    this.look.apply(this.model, h, this.out.look);
    this.loco.clearHead(h);
    this.model.updateTail(h);
    return state;
  }
}
