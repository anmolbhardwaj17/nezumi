import { sneezePose } from '../../systems/throwables';
import {
  type FootPlant, type HumanPose, type HumanState, type HumanStyle, STOMP, copyPose, cycleTime, footPlants, lerpPose, neutralPose,
  smooth, solveCount, solveCradle, solveDoze, solveGait, solveIdle, solveKneel, solveLamp, solveLook, solvePeer, solveReach, solveRide, solveSit, solveSpray, solveStomp, solveSweep, solveTurn,
} from './gait';
import { ToolGrip } from './toolGrip';
import { BODY } from './params';
import type { HumanModel } from './humanModel';
import { HUMAN_IDLES, IdleLayer, type IdleAct, type IdleContext } from './idleLayer';
import { BroomProp } from './idleProps';
import { SCAN, type ScanPose } from '../ai/watchScan';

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
  /** P3-011: seated, counting money (`solveCount`): the head lift of a glance up, 0 eyes on the cash to 1 looking up. */
  count?: number;
  /** P4-015: dozing (`doze`): 0..1 how much he looks round from his seat (a woken sleeper). `amount` is how deep asleep (1). */
  look?: number;
  /** P2-065: how far the head is pitched up (rad, + up, already eased): a guard looking up at a noise from above. The chest takes a share. */
  lookUp?: number;
  /**
   * P4-013: a turn of the head over the shoulder (rad, + to his left, already eased), on top of whatever the state draws: a
   * tailed man's tell before he looks back. The chest takes a share (`HEAD_TURN_CHEST`), so the gaze (body yaw plus pelvis,
   * spine, chest and head) turns by the full amount.
   */
  headTurn?: number;
  /**
   * P2B-031: idle layers on the arms (`idleLayer.ts`): whether an idle may play now (calm, standing) and what the place offers
   * (a counter point, root frame meters). Missing: no idle starts and a running one fades out.
   */
  idle?: IdleContext | null;
  /**
   * P4-007: a sneeze playing (`t` s since it began, `blind` s of pepper blindness left): the head and chest tip back, snap
   * down and recover on top of whatever the state draws (`sneezePose`).
   */
  sneeze?: { t: number; blind: number };
  /**
   * P7-294: a counting man's scan (`ai/watchScan.ts`), on top of the seated pose: the sweep of his head and shoulders while he
   * looks, the stir before a glance (hands still, a breath, a shift) and sitting up tall. The sweep is kept in `scanYaw` so the
   * guard takes it back out of the gaze his senses use.
   */
  scan?: ScanPose | null;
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
/** P4-013: share of a head turn taken by the chest (the rest by the neck). */
const HEAD_TURN_CHEST = 0.3;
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
  private look = 0;
  /** P4-014: the left hand's grip on a two handed tool (made on the first sweep; false: the variant holds none). */
  private grip: ToolGrip | false | null = null;
  private started = false;
  private coat = { yaw: 0, yawV: 0, roll: 0, rollV: 0 };
  private readonly style: HumanStyle;

  /** P2B-031: the arm idle layer (made on the first step that asks for idles) and the shopkeeper's broom. */
  private idleLayer: IdleLayer | null = null;
  private broom: BroomProp | null = null;
  private readonly idleCtx: IdleContext = { ok: false, counter: null };
  private readonly idleCounter = { x: 0, y: 0, z: 0 };
  /** Seed of this human's idle picker (a guard sets it from its id, so each person has his own rhythm). */
  idleSeed = 1;
  /** P7-294: the scan sweep drawn this step (rad, the sum over spine, chest and head): the guard's gaze takes it back out. */
  scanYaw = 0;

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

  /**
   * P4-044: a seat, counter or reach in world meters to the canonical 1.70 m rig the pose solvers work in (the rig is scaled by
   * height / 1.70: unscaled, a 1.64 m bather sat 1.5 cm into his bench and a 1.78 m Mori hovered over his stool).
   */
  private rig(v: number | undefined): number | undefined {
    return v === undefined ? undefined : (v * BODY.height) / this.model.variant.height;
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
    const want = m.amount ?? (m.state === 'peer' || m.state === 'reach' || m.state === 'cradle' || m.state === 'spray' || m.state === 'kneel' || m.state === 'lamp' || m.state === 'sweep' || m.state === 'doze' ? 1 : 0);
    this.amount += (want - this.amount) * (this.started ? 1 - Math.exp(-3 * h) : 1);
    // P4-015: the look round of a woken sleeper eases in and out too.
    this.look += ((m.look ?? 0) - this.look) * (this.started ? 1 - Math.exp(-4 * h) : 1);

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
      case 'cradle':
        solveCradle(t, this.amount, this.time, this.style);
        break;
      case 'stomp':
        solveStomp(t, this.stateTime, this.style, m.stompZ);
        break;
      case 'sit':
        if (m.count !== undefined) solveCount(t, this.time, this.style, this.rig(m.seat), this.rig(m.counter), this.rig(m.footZ), this.rig(m.handZ), m.count, m.scan?.beat ?? 0);
        else solveSit(t, this.time, this.style, this.rig(m.seat), this.rig(m.counter), this.rig(m.footZ), this.rig(m.handZ));
        break;
      case 'ride':
        solveRide(t, this.cycle, this.time, this.style);
        break;
      case 'spray':
        solveSpray(t, this.amount, this.time, this.style);
        break;
      case 'kneel':
        solveKneel(t, this.amount, this.time, m.target, this.style);
        break;
      case 'lamp':
        solveLamp(t, this.amount, this.time, this.style);
        break;
      case 'sweep':
        solveSweep(t, this.amount, this.time, this.style);
        // P4-014: the left hand on the shaft of a two handed tool.
        this.grip ??= ToolGrip.for(this.model.variant) ?? false;
        if (this.grip) this.grip.apply(t, smooth(this.amount));
        break;
      case 'doze':
        solveDoze(t, this.amount, this.time, this.style, this.rig(m.seat), this.rig(m.footZ), this.look);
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
    // P4-013: a turn of the head over the shoulder, added on top (the tell of a man who is about to look back).
    const ht = m.headTurn ?? 0;
    if (Math.abs(ht) > 1e-4) {
      this.pose.chestYaw += HEAD_TURN_CHEST * ht;
      this.pose.headYaw += (1 - HEAD_TURN_CHEST) * ht;
    }
    // P4-007: a sneeze from pepper, on top (+ pitch is nose down).
    if (m.sneeze) {
      const o = sneezePose(m.sneeze.t, m.sneeze.blind);
      this.pose.chestPitch += o.chest;
      this.pose.headPitch += o.head;
    }
    // P7-294: a counting man's scan, on top of the seated pose (only while he sits: a blend out of the seat drops it).
    this.scanYaw = 0;
    const sc = m.scan;
    if (sc && m.state === 'sit') {
      const y = sc.yaw;
      this.pose.spineYaw += SCAN.share.spine * y;
      this.pose.chestYaw += SCAN.share.chest * y;
      this.pose.headYaw += SCAN.share.head * y;
      this.scanYaw = y;
      // The stir: a breath (the chest lifts back), a shift onto one hip, the head a little up off the cash (still looking down).
      const b = sc.beat;
      const breath = b * b * (3 - 2 * b);
      this.pose.chestPitch -= 0.08 * breath;
      this.pose.spineRoll += 0.05 * b;
      this.pose.headRoll -= 0.05 * b;
      this.pose.headPitch -= 0.14 * b;
      // Sitting up tall while he looks (the head keeps its own pitch).
      const tall = sc.tall;
      this.pose.spinePitch -= 0.07 * tall;
      this.pose.headPitch += 0.05 * tall;
      // A lean into the side he looks at.
      this.pose.chestRoll += 0.09 * (y / SCAN.sweep) * tall;
    }
    // P2B-031: the idle layer moves the left arm (and the towel or the broom), never the torso or the head.
    if (HUMAN_IDLES.on && (this.idleLayer || m.idle)) this.applyIdle(h, m);
    this.started = true;
    this.model.applyPose(this.pose);
    return events;
  }

  /** The idle act playing now (or fading out), for the debug API. */
  get idleAct(): { act: IdleAct | null; t: number; weight: number } {
    const p = this.idleLayer?.picker;
    return { act: p?.act ?? null, t: p?.t ?? 0, weight: p?.weight ?? 0 };
  }

  /** Debug staging (human lab): starts an idle act now (the next steps must allow idles, `HumanMotion.idle.ok`). */
  forceIdle(act: IdleAct): void {
    this.layer().picker.force(act);
  }

  private layer(): IdleLayer {
    const model = this.model;
    if (!this.idleLayer) this.idleLayer = new IdleLayer(model.variant.id, this.idleSeed, model.source === 'procedural' && (model.variant.id === 'night_cook' || model.variant.id === 'old_cook'));
    return this.idleLayer;
  }

  private applyIdle(h: number, m: HumanMotion): void {
    const model = this.model;
    const layer = this.layer();
    const k = 1.7 / model.variant.height;
    const ctx = this.idleCtx;
    ctx.ok = !!m.idle?.ok;
    ctx.force = m.idle?.force ?? null;
    const c = m.idle?.counter;
    if (c) {
      this.idleCounter.x = c.x * k;
      this.idleCounter.y = c.y * k;
      this.idleCounter.z = c.z * k;
      ctx.counter = this.idleCounter;
    } else ctx.counter = null;
    const out = layer.update(h, this.pose, m.state, ctx);
    model.setTowel(out.towel);
    if (out.broom) {
      if (!this.broom) {
        this.broom = new BroomProp();
        model.rig.add(this.broom.object);
      }
      this.broom.update(out.broom.palm, out.broom.tip, out.broom.opacity);
    } else if (this.broom) this.broom.object.visible = false;
  }

  /** Frees what the idle layer made (the broom). */
  dispose(): void {
    this.broom?.dispose();
    this.broom = null;
  }
}
