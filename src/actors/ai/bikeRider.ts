import * as THREE from 'three';
import { CARRIED_DECAY } from '../../render/lightingRig';
import { attachVolume, type LightVolume } from '../../render/volumes';
import { attachGlare, type GlareSource } from '../../render/glare';
import type { Vec3Tuple } from '../../core/events';
import { BicycleRig } from '../human/bikeRig';
import { BIKE } from '../human/bikeSpec';
import { Flashlight, type FlashlightSpec } from '../human/flashlight';
import { PropKit } from '../../world/prefabs/propKit';
import type { Beam } from './beam';
import { BIKE_RIDE, BikeRide, LanePath, type BikeEvent, type BikeRideConfig } from './bikeRide';
import type { CarrierHost } from './carrierLights';

/**
 * The bicycle of a patrol officer (P2-020): the ridden `BicycleRig` (white city bike, wheels and crank turn), its headlight
 * (a `Flashlight` on a pooled carrier light: a warm pool on the floor ahead, a faint cone, registered with the stealth
 * sampler) and the ride (`BikeRide`, pure). The `Guard` that owns it reads `pose()` while the bike places him and runs
 * the brain as usual; this class only moves and draws the bike.
 */
export interface BikeSpawnSpec {
  /** The lane (world points), first and last off stage. */
  lane: Vec3Tuple[];
  /** Seconds between lap starts, and the start of lap 0 after the spawn. */
  period: number;
  offset?: number;
  /** Cruise speed (m/s). */
  speed?: number;
}

/** The headlight: a warm, wide, low beam aimed at the floor about 2.5 m ahead of the front wheel. */
export const HEADLIGHT: Partial<FlashlightSpec> = {
  intensity: 56,
  decay: CARRIED_DECAY,
  range: 6,
  angle: 0.5,
  penumbra: 0.6,
  color: 0xfff0d8,
  beamLength: 2.6,
  beamColor: 0xffd9a0,
  beamAlpha: 0.08,
  torch: false,
  lens: 0.03,
};
/**
 * P2B-024: the headlight's light shaft (the drawn beam's soft volume, with depth: it stops at the floor and the shutters),
 * along the lamp's +z, shown while the bike moves. No motes.
 */
export const HEADLIGHT_VOLUME = { shape: 'cone', dir: [0, 0, 1], length: 3.4, radius: [0.03, 1.15], aspect: 0.75, color: 0xffd9a0, strength: 0.4, fade: [0.04, 0.45], noise: { scale: 2.2, scroll: [0, -0.02, 0.04], amount: 0.35 }, motes: 0 } as const satisfies Omit<LightVolume, 'id' | 'from'>;

/** P2B-032: the headlight's glare at its lens, strong only looking into the beam (a little from its side). */
export const HEADLIGHT_GLARE = { kind: 'point', color: 0xffe2b8, strength: 1.0, axis: [0, 0, 1], spread: [0.9, 0.35], side: 0.06, clear: 0.25, size: 0.03 } as const satisfies Omit<GlareSource, 'id' | 'at'>;

/** Headlight pitch below horizontal (rad): the pool centre about 2.3 m ahead of the lamp, cut off at 6 m. */
export const HEADLIGHT_PITCH = 0.33;
/** Where the rider stands when he steps off: this far to the bike's left (m). */
export const DISMOUNT_SIDE = 0.55;
/** A parked bike leans on its kickstand (rad, to its left). */
const PARK_LEAN = 0.09;

export class BikeRider {
  readonly ride: BikeRide;
  readonly lane: LanePath;
  readonly rig: BicycleRig;
  readonly headlight: Flashlight;
  private readonly kit = new PropKit();
  private readonly light: THREE.SpotLight;
  private readonly unregister: () => void;
  /** P2B-024: removes the headlight's light shaft. */
  private readonly unvolume: () => void;
  /** P2B-032: removes the headlight's glare. */
  private readonly unglare: () => void;
  /** Bike pose now and at the previous step (render interpolation). */
  readonly pos: Vec3Tuple = [0, 0, 0];
  yaw = 0;
  private readonly prev: Vec3Tuple = [0, 0, 0];
  private prevYaw = 0;
  private lean = 0;
  private readonly tmp = new THREE.Vector3();

  constructor(spec: BikeSpawnSpec, private readonly host: CarrierHost, id: string) {
    this.lane = new LanePath(spec.lane);
    const cfg: BikeRideConfig = { ...BIKE_RIDE, period: spec.period, offset: spec.offset ?? 0, ...(spec.speed !== undefined ? { speed: spec.speed } : {}) };
    this.ride = new BikeRide(this.lane, cfg);
    this.rig = new BicycleRig(this.kit, { light: false });
    this.rig.object.name = `bike:${id}`;
    this.light = host.take();
    this.headlight = new Flashlight(HEADLIGHT, this.light, `headlight:${id}`);
    this.headlight.object.position.set(0, BIKE.headlight.y, BIKE.headlight.z);
    this.headlight.object.rotation.x = HEADLIGHT_PITCH;
    this.rig.object.add(this.headlight.object);
    this.unregister = host.register(this.headlight.source);
    // P2B-024: a soft light shaft along the beam while the bike rolls (render only: the stealth sampler reads `source`).
    this.unglare = attachGlare(this.headlight.object, { id: `bike_headlight:${id}`, ...HEADLIGHT_GLARE, at: [0, 0, HEADLIGHT.lens ?? 0.03] }, () => (this.visible && this.ride.mounted ? 1 : 0));
    this.unvolume = attachVolume(this.headlight.object, { id: `bike_headlight:${id}`, ...HEADLIGHT_VOLUME, from: [0, 0, HEADLIGHT.lens ?? 0.03] }, () => (this.visible && this.ride.mounted && this.ride.speed > 0.25 ? 1 : 0));
    this.place(this.lane.pointAt(0), this.lane.yawAt(0));
    this.snapPrev();
    this.setVisible(false);
  }

  get object(): THREE.Group {
    return this.rig.object;
  }

  /** Where the rider stands when he steps off (left of the bike, facing the way it points). */
  sideSpot(): { pos: Vec3Tuple; yaw: number } {
    const lx = Math.cos(this.yaw);
    const lz = -Math.sin(this.yaw);
    return { pos: [this.pos[0] + lx * DISMOUNT_SIDE, this.pos[1], this.pos[2] + lz * DISMOUNT_SIDE], yaw: this.yaw };
  }

  /** Runs the ride for one fixed step and moves the bike along the lane. */
  step(dt: number, now: number, ask: { stop: boolean; mount: boolean }): BikeEvent[] {
    this.snapPrev();
    const ev = this.ride.step(dt, now, ask);
    const r = this.ride;
    if (r.phase === 'riding' || r.phase === 'braking' || ev.some((e) => e.type === 'exit')) {
      this.place(this.lane.pointAt(r.phase === 'away' ? 0 : r.s), this.lane.yawAt(r.phase === 'away' ? 0 : r.s));
    }
    for (const e of ev) {
      if (e.type === 'enter') {
        this.place(this.lane.pointAt(0), this.lane.yawAt(0));
        this.snapPrev();
        this.setVisible(true);
      } else if (e.type === 'exit') {
        this.setVisible(false);
        this.snapPrev();
      }
    }
    // Parked while he is off it: it leans on its kickstand.
    const parked = r.phase === 'onfoot' || r.phase === 'dismounting' || r.phase === 'mounting';
    const want = r.phase === 'onfoot' || (r.phase === 'dismounting' && r.t > 0.3) ? PARK_LEAN : 0;
    this.lean += (want - this.lean) * Math.min(1, dt * 6);
    if (!parked && r.phase !== 'away') this.lean = 0;
    this.rig.update(dt, r.mounted ? r.speed : 0, 0);
    return ev;
  }

  /** Crank angle follows the rider's pedalling (animator cycle). */
  setCrank(cycle: number): void {
    this.rig.crank.rotation.x = cycle * Math.PI * 2;
  }

  /** The headlight as his eyes use it while he rides (null when he is off the bike or away). */
  beam(): Beam | null {
    return this.ride.mounted ? this.headlight.beam() : null;
  }

  private place(p: Vec3Tuple, yaw: number): void {
    this.pos[0] = p[0];
    this.pos[1] = p[1];
    this.pos[2] = p[2];
    this.yaw = yaw;
    this.apply(p[0], p[1], p[2], yaw);
  }

  private snapPrev(): void {
    this.prev[0] = this.pos[0];
    this.prev[1] = this.pos[1];
    this.prev[2] = this.pos[2];
    this.prevYaw = this.yaw;
  }

  private apply(x: number, y: number, z: number, yaw: number): void {
    const o = this.rig.object;
    o.position.set(x, y, z);
    o.rotation.set(0, yaw, -this.lean, 'YXZ');
    o.updateMatrixWorld(true);
    this.headlight.update();
  }

  /** Render frame: the bike between the previous and the current step. */
  sync(alpha: number): void {
    const k = Math.min(1, Math.max(0, alpha));
    const dy = Math.atan2(Math.sin(this.yaw - this.prevYaw), Math.cos(this.yaw - this.prevYaw));
    this.tmp.set(this.prev[0] + (this.pos[0] - this.prev[0]) * k, this.prev[1] + (this.pos[1] - this.prev[1]) * k, this.prev[2] + (this.pos[2] - this.prev[2]) * k);
    this.apply(this.tmp.x, this.tmp.y, this.tmp.z, this.prevYaw + dy * k);
  }

  /** Off stage: the bike and its cone are hidden and the light is off (the light stays in the scene at intensity 0). */
  setVisible(on: boolean): void {
    this.rig.object.visible = on;
    this.headlight.setLevel(on ? 1 : 0);
  }

  get visible(): boolean {
    return this.rig.object.visible;
  }

  dispose(): void {
    this.unvolume();
    this.unglare();
    this.unregister();
    this.headlight.dispose();
    this.host.give(this.light);
    this.rig.dispose();
    this.kit.dispose();
  }
}
