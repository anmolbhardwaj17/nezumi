import {
  type FootPlant, type HumanPose, type HumanState, type HumanStyle, STOMP, copyPose, cycleTime, footPlants, lerpPose, neutralPose,
  smooth, solveGait, solveIdle, solveLook, solvePeer, solveReach, solveRide, solveSit, solveStomp, solveTurn,
} from './gait';
import type { HumanModel } from './humanModel';

export interface HumanMotion {
  state: HumanState;
  /** Ground speed in m/s (walk, run, ride). Defaults: walk 1.1, run 2.3. */
  speed?: number;
  /** Turn rate in rad/s (head and coat lead and lag it). */
  turn?: number;
  /** 0..1 for peer and reach; the animator eases to it. */
  amount?: number;
  /** Reach target on the floor (root frame). */
  target?: { z: number; y: number };
  /** Where the stomp lands (ankle z). */
  stompZ?: number;
  /** Seated: stool seat height and counter top height (m). */
  seat?: number;
  counter?: number;
  /** P2-034: seated, how far ahead of the hips the ankles and the hands are (m): a closed cabinet counter tucks the feet in. */
  footZ?: number;
  handZ?: number;
  /** P2-065: how far the head is pitched up (rad, + up, already eased): a guard looking up at a noise from above. The chest takes a share. */
  lookUp?: number;
}

export type HumanEvent =
  | { type: 'plant'; foot: 'L' | 'R'; cycle: number }
  | { type: 'stomp_windup' }
  | { type: 'stomp_contact' };

/** Seconds a pose takes to blend when the state changes. */
const BLEND: Partial<Record<HumanState, number>> = { stomp: 0.15, ride: 0.3 };
const DEFAULT_BLEND = 0.28;
/** Share of a look up taken by the chest leaning back (the rest by the neck). */
const LOOK_UP_CHEST = 0.3;
/** Crank revolutions per meter ridden. */
const CRANK_PER_M = 1 / 3.2;

/**
 * Drives one HumanModel: keeps the gait cycle (advanced by the distance travelled, so feet keep pace with the ground),
 * picks the pose for the state, blends between states, springs the coat, and reports foot plants and stomp beats.
 * Inside one state the pose is exactly the solver's, so a planted foot never slides.
 */
export class HumanAnimator {
  state: HumanState = 'idle';
  /** Gait cycle (left heel strike at integers) or crank revolutions while riding. */
  cycle: number;
  /** Free running clock (idle breathing). */
  time: number;
  /** Seconds in the current state. */
  stateTime = 0;
  readonly pose: HumanPose = neutralPose();
  private readonly target = neutralPose();
  private readonly from = neutralPose();
  private blend = 1;
  private amount = 0;
  private started = false;
  private coat = { yaw: 0, yawV: 0, roll: 0, rollV: 0 };
  private readonly style: HumanStyle;

  constructor(readonly model: HumanModel, timeOffset = 0) {
    this.time = timeOffset;
    this.cycle = timeOffset * 0.37;
    const v = model.variant;
    this.style = {
      holdL: v.holdL?.pose ?? { arm: 0, ab: 0.1, elbow: 0.2 },
      holdR: v.holdR?.pose ?? { arm: 0, ab: 0.1, elbow: 0.2 },
      swingL: v.swing.L,
      swingR: v.swing.R,
      heavy: v.heavy,
      idle: v.idle,
    };
  }

  /** P2-020: hold something in one hand (a flashlight given to a guard): that arm's hold pose and walking swing. */
  setHold(side: 'L' | 'R', pose: HumanStyle['holdL'], swing: number): void {
    if (side === 'L') {
      this.style.holdL = pose;
      this.style.swingL = swing;
    } else {
      this.style.holdR = pose;
      this.style.swingR = swing;
    }
  }

  /** The gait style of this person (hold poses, swing, cadence). */
  get gaitStyle(): HumanStyle {
    return this.style;
  }

  update(dt: number, m: HumanMotion): HumanEvent[] {
    const h = Math.min(Math.max(dt, 0), 0.1);
    const events: HumanEvent[] = [];
    if (m.state !== this.state || !this.started) {
      if (this.started) {
        copyPose(this.pose, this.from);
        this.blend = 0;
      }
      this.state = m.state;
      this.stateTime = 0;
      if (m.state === 'stomp') events.push({ type: 'stomp_windup' });
    }
    const before = this.stateTime;
    this.time += h;
    this.stateTime += h;
    const prevCycle = this.cycle;
    switch (m.state) {
      case 'walk':
      case 'run': {
        const v = Math.max(0.05, m.speed ?? (m.state === 'walk' ? 1.1 : 2.3));
        this.cycle += h / cycleTime(v, this.style.heavy);
        break;
      }
      case 'turn':
        this.cycle += h / cycleTime(0.35, this.style.heavy);
        break;
      case 'ride':
        this.cycle += Math.max(0, m.speed ?? 3) * h * CRANK_PER_M;
        break;
      default:
        break;
    }
    if (m.state === 'walk' || m.state === 'run' || m.state === 'turn') {
      for (const p of footPlants(prevCycle, this.cycle)) events.push({ type: 'plant', foot: p.foot, cycle: p.cycle } satisfies { type: 'plant' } & FootPlant);
    }
    if (m.state === 'stomp' && before < STOMP.contact && this.stateTime >= STOMP.contact) events.push({ type: 'stomp_contact' });

    // Ease the amount for crouch and reach.
    const want = m.amount ?? (m.state === 'peer' || m.state === 'reach' ? 1 : 0);
    this.amount += (want - this.amount) * (this.started ? 1 - Math.exp(-3 * h) : 1);

    const t = this.target;
    switch (m.state) {
      case 'walk':
        solveGait(t, this.cycle, Math.max(0.05, m.speed ?? 1.1), this.style);
        break;
      case 'run':
        solveGait(t, this.cycle, Math.max(0.05, m.speed ?? 2.3), this.style);
        break;
      case 'turn':
        solveTurn(t, this.cycle, m.turn ?? 1, this.style);
        break;
      case 'look':
        solveLook(t, this.time, this.style);
        break;
      case 'peer':
        solvePeer(t, this.amount, this.time, this.style);
        break;
      case 'reach':
        solveReach(t, this.amount, this.time, m.target, this.style);
        break;
      case 'stomp':
        solveStomp(t, this.stateTime, this.style, m.stompZ);
        break;
      case 'sit':
        solveSit(t, this.time, this.style, m.seat, m.counter, m.footZ, m.handZ);
        break;
      case 'ride':
        solveRide(t, this.cycle, this.time, this.style);
        break;
      default:
        solveIdle(t, this.time, this.style);
    }
    // Blend from the previous state's last pose, then write the pose.
    if (this.blend < 1) {
      const dur = BLEND[m.state] ?? DEFAULT_BLEND;
      this.blend = Math.min(1, this.blend + h / dur);
      lerpPose(this.from, t, smooth(this.blend), this.pose);
    } else {
      copyPose(t, this.pose);
    }
    // Coat and apron lag the turn like a damped spring.
    const turn = Math.max(-5, Math.min(5, m.turn ?? 0));
    const c = this.coat;
    const k = 70;
    const d = 7;
    const yawTarget = -turn * 0.07;
    const rollTarget = -turn * 0.04;
    c.yawV += (k * (yawTarget - c.yaw) - d * c.yawV) * h;
    c.yaw += c.yawV * h;
    c.rollV += (k * (rollTarget - c.roll) - d * c.rollV) * h;
    c.roll += c.rollV * h;
    this.pose.coatYaw += c.yaw;
    this.pose.coatRoll += c.roll;
    // P2-065: looking up, added on top of whatever the state draws. The head's world pitch is about the sum of the pelvis,
    // spine, chest and head pitches (+ nose down), so the head cancels the posture's own pitch and the chest leans back a little.
    const up = m.lookUp ?? 0;
    if (up > 1e-4) {
      const chest = LOOK_UP_CHEST * up;
      const base = this.pose.pelvisPitch + this.pose.spinePitch + this.pose.chestPitch + this.pose.headPitch;
      this.pose.chestPitch -= chest;
      this.pose.headPitch -= up - chest + base * Math.min(1, up / 0.2);
    }
    this.started = true;
    this.model.applyPose(this.pose);
    return events;
  }
}
