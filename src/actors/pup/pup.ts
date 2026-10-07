import * as THREE from 'three';
import type { EventBus, GameEvents, NoiseKind, Vec3Tuple } from '../../core/events';
import { lerpPose, neutralPose, RatModel, type RatParams, type RatPose } from '../rat';
import { WakeMeter, type SleepState, type WakeEvent } from '../../systems/wake';
import { pupPose } from './pose';

/** One sleeping pup: where it lies, how it looks. */
export interface PupDef {
  id: string;
  /** Position of the belly on the floor (nest surface). */
  pos: Vec3Tuple;
  yaw: number;
  look: Partial<RatParams>;
}

const BLEND_RATE = 7;
const TURN_RATE = 3;

/**
 * A sleeping pup actor: a small rat model, a wake meter fed by noise, and a pose that follows the sleep state. It makes
 * no sound itself; it reports transitions (`pup:state`) and the mission or the AI decides what that means.
 */
export class PupActor {
  readonly meter = new WakeMeter();
  readonly object = new THREE.Group();
  readonly model: RatModel;
  private readonly pose: RatPose = neutralPose();
  private readonly target: RatPose = neutralPose();
  private t: number;
  private readonly phase: number;
  private lookYaw: number;
  private readonly restYaw: number;
  private first = true;

  /** Where transitions are reported; a region attaches it once its physics world exists. */
  bus: EventBus<GameEvents> | null;

  constructor(
    readonly def: PupDef,
    bus: EventBus<GameEvents> | null = null,
  ) {
    this.bus = bus;
    this.model = new RatModel({ ...def.look });
    this.object.add(this.model.object);
    this.object.position.set(...def.pos);
    this.restYaw = def.yaw;
    this.lookYaw = def.yaw;
    this.object.rotation.y = def.yaw;
    this.phase = def.pos[0] * 7.3 + def.pos[2] * 3.1;
    this.t = this.phase;
    this.model.object.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.castShadow = false;
    });
    this.applyNow();
  }

  get state(): SleepState {
    return this.meter.state;
  }

  /** The pup hears a noise at `pos` (world meters). Only the distance on the floor plane counts. */
  hear(kind: NoiseKind, pos: Vec3Tuple, radius: number): void {
    const [x, y, z] = this.def.pos;
    // A noise on another level (the shrine dais, 40 cm up) is dulled by distance in 3D.
    const d = Math.hypot(pos[0] - x, (pos[1] - y) * 1.5, pos[2] - z);
    const e = this.meter.hear(kind, d, radius);
    if (e) {
      if (e === 'woke' || e === 'stirred') this.lookYaw = Math.atan2(pos[0] - x, pos[2] - z);
      this.report(e, pos);
    }
  }

  update(dt: number): void {
    const e = this.meter.update(dt);
    if (e) this.report(e);
    this.t += dt;
    // Awake pups turn to face where the noise came from, asleep ones go back to their nest angle.
    const want = this.meter.state === 'asleep' ? this.restYaw : this.lookYaw;
    const diff = Math.atan2(Math.sin(want - this.object.rotation.y), Math.cos(want - this.object.rotation.y));
    this.object.rotation.y += diff * Math.min(1, TURN_RATE * dt);
    this.applyNow(dt);
  }

  private applyNow(dt = 0): void {
    pupPose(this.meter.state, this.t, this.phase, this.target);
    const k = this.first ? 1 : 1 - Math.exp(-BLEND_RATE * Math.max(0, dt));
    this.first = false;
    lerpPose(this.pose, this.target, k);
    this.model.applyPose(this.pose);
    this.model.updateTail(Math.min(dt, 0.1));
  }

  private report(event: WakeEvent, pos?: Vec3Tuple): void {
    this.bus?.emit('pup:state', { id: this.def.id, event, state: this.meter.state, meter: this.meter.value, ...(pos ? { pos } : {}) });
  }

  dispose(): void {
    this.model.dispose();
    this.object.removeFromParent();
  }
}

/** The pups of a region: owns the actors, listens for noise and steps them. */
export class PupGroup {
  readonly object = new THREE.Group();
  readonly pups: PupActor[];
  private off: (() => void) | null = null;

  constructor(defs: readonly PupDef[], bus: EventBus<GameEvents> | null = null) {
    this.object.name = 'pups';
    this.pups = defs.map((d) => new PupActor(d));
    for (const p of this.pups) this.object.add(p.object);
    if (bus) this.attach(bus);
  }

  /** Starts listening to noise on `bus` and reporting pup transitions to it (replaces an earlier attach). */
  attach(bus: EventBus<GameEvents>): void {
    this.off?.();
    for (const p of this.pups) p.bus = bus;
    this.off = bus.on('noise:emit', (n) => this.onNoise(n.kind, n.pos, n.radius));
  }

  private onNoise(kind: NoiseKind, pos: Vec3Tuple, radius: number): void {
    for (const p of this.pups) p.hear(kind, pos, radius);
  }

  update(dt: number): void {
    for (const p of this.pups) p.update(dt);
  }

  /** Debug and tests: id, state and meter of every pup. */
  describe(): Array<{ id: string; state: SleepState; meter: number; pos: Vec3Tuple }> {
    return this.pups.map((p) => ({ id: p.def.id, state: p.state, meter: +p.meter.value.toFixed(3), pos: p.def.pos }));
  }

  dispose(): void {
    this.off?.();
    this.off = null;
    for (const p of this.pups) p.dispose();
    this.object.removeFromParent();
  }
}
