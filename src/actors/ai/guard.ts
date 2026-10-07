import * as THREE from 'three';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { KinematicBody, PhysicsWorld } from '../../physics/world';
import type { HumanNav } from '../../world/nav/navmesh';
import { HumanActor } from '../human/actor';
import { HUMAN_VARIANTS } from '../human/params';
import type { HumanMotion } from '../human/animator';
import { Brain, type AiState, type BrainCommand } from './brain';
import { DetectionMeter } from './detection';
import { FOLLOW, PathFollower, turnToward, wrapAngle, type Locomotion } from './follow';
import { guardGain, hear, stimulusFromNoise, type MaskingZone } from './hearing';
import { perceive, type Perception } from './perception';
import type { ResolvedSpawn } from './spawn';
import { ARCHETYPES, NOTICE_FLOOR, type ArchetypeTuning, type Movement } from './tuning';

/** The rat as a guard's eyes see it this step. */
export interface PlayerView {
  /** Feet position. */
  pos: Vec3Tuple;
  movement: Movement;
  /** Rat size relative to Haru (1). */
  scale: number;
  /** In a hide spot: only found by a guard that searches that very spot. */
  hidden: boolean;
}

/** What a guard needs from the world each step (the region runtime supplies it). */
export interface GuardEnv {
  /** The rat, or null when the region has no player. */
  player(): PlayerView | null;
  /** Light level at the rat, 0..1 (the player's 10 Hz sample, raw, no gem step). */
  light(): number;
  /** True when a world collider lies between two points (eye to rat ray). */
  occluded(from: Vec3Tuple, to: Vec3Tuple): boolean;
  /** Ambient noise that masks what guards hear. */
  masking(): readonly MaskingZone[];
}

/** Read only snapshot of a guard for the debug API and the autopilot (`region('aiState')`). */
export interface GuardInfo {
  id: string;
  archetype: string;
  pos: Vec3Tuple;
  /** Where the eyes point (body yaw plus the head sweep); 0 faces +z. */
  yaw: number;
  bodyYaw: number;
  state: AiState;
  /** Detection meter 0..1. */
  meter: number;
  lastKnown: Vec3Tuple | null;
  /** Where he is walking to, or null. */
  goal: Vec3Tuple | null;
  /** The rat is in his central or peripheral cone, in range and in line of sight right now (`zone` says which). */
  sees: boolean;
  zone: Perception['zone'];
  /** Why he does not see the rat when he does not (out_of_range, out_of_cone, hidden, blocked). */
  blind: Perception['reason'];
  cone: { half: number; range: number; periphHalf: number; periphRange: number };
  /** Seconds in the current state. */
  stateTime: number;
  /** Simulated seconds since the guard spawned (the clock scripts time reactions with). */
  age: number;
  /** What the legs do: walk, turn (stepping on the spot) or idle, and the signed turn rate (rad/s). */
  legs: Locomotion;
  turn: number;
}

const BODY_RADIUS = 0.22;

/**
 * One AI human in the world: the actor kit body, a kinematic collider in the `ai` group, a brain (pure state machine),
 * a detection meter fed by perception (cone, light, movement, occlusion) and by hearing (noises), and navmesh path
 * following. `step` runs in the fixed step before `physics.step`; `sync` interpolates the visual for a render frame.
 */
export class Guard {
  readonly actor: HumanActor;
  readonly brain: Brain;
  readonly meter: DetectionMeter;
  readonly tuning: ArchetypeTuning;
  readonly walkSpeed: number;
  private readonly body: KinematicBody | null;
  private readonly follower = new PathFollower();
  pos: Vec3Tuple;
  yaw: number;
  private prev: Vec3Tuple;
  private arrived = true;
  private age = 0;
  private serial = -1;
  private heard = false;
  private perception: Perception | null = null;
  private mode: Locomotion = 'idle';
  private turn = 0;
  private readonly offBus: () => void;
  private readonly tmp = new THREE.Vector3();

  constructor(
    readonly spec: ResolvedSpawn,
    private readonly bus: EventBus<GameEvents>,
    private readonly physics: PhysicsWorld | null,
    private readonly nav: HumanNav | null,
  ) {
    const variant = HUMAN_VARIANTS[spec.archetype];
    const { walkSpeed, ...senses } = spec.overrides;
    this.tuning = { ...ARCHETYPES[variant.archetype], ...senses };
    this.walkSpeed = walkSpeed ?? FOLLOW.walkSpeed;
    this.actor = new HumanActor(spec.archetype, bus, spec.id.length * 1.7);
    this.actor.object.name = `guard:${spec.id}`;
    // Stand on the navmesh when there is one (the anchor may sit a few cm off it).
    const snapped = nav?.closestPoint(spec.pos) ?? null;
    this.pos = snapped ? [snapped[0], spec.pos[1], snapped[2]] : [...spec.pos];
    this.prev = [...this.pos];
    this.yaw = spec.yaw;
    this.meter = new DetectionMeter(variant.archetype, this.tuning);
    this.brain = new Brain({ route: spec.route, mode: spec.mode, home: { pos: this.pos, yaw: spec.yaw } });
    this.body = physics ? physics.createKinematicCylinder(this.pos, BODY_RADIUS, 1.7) : null;
    this.place();
    this.offBus = bus.on('noise:emit', (e) => this.onNoise(e));
  }

  get object(): THREE.Group {
    return this.actor.object;
  }

  get state(): AiState {
    return this.brain.state;
  }

  /** World yaw the eyes point along: the body plus the sweep of pelvis, spine, chest and head (a walking head cancels out). */
  gaze(): number {
    const p = this.actor.anim.pose;
    return wrapAngle(this.yaw + p.pelvisYaw + p.spineYaw + p.chestYaw + p.headYaw);
  }

  private onNoise(e: GameEvents['noise:emit']): void {
    // Humans do not investigate each other's footsteps or stomps.
    if ((e.source ?? '').startsWith('human:')) return;
    const stim = stimulusFromNoise(e);
    const h = hear(stim, { archetype: this.actor.model.variant.archetype, pos: this.pos, hearing: this.tuning.hearing }, this.maskingZones);
    const gain = guardGain(stim, h);
    if (gain <= 0) return;
    this.meter.stimulate(gain, [e.pos[0], e.pos[1], e.pos[2]]);
    this.heard = true;
  }

  /** Masking zones of the region, set by the system each step (hearing happens when the noise event fires). */
  maskingZones: readonly MaskingZone[] = [];

  step(dt: number, env: GuardEnv): void {
    this.age += dt;
    this.maskingZones = env.masking();
    const a = this.tuning;
    const pv = env.player();
    // ---- See: perception feeds the meter.
    let sight: { rate: number; pos: Vec3Tuple } | null = null;
    this.perception = null;
    if (pv) {
      const per = perceive(
        { archetype: this.actor.model.variant.archetype, pos: this.pos, yaw: this.gaze(), tuning: a },
        { pos: pv.pos, movement: pv.movement, hidden: pv.hidden, scale: pv.scale },
        { light: env.light(), occluded: env.occluded },
      );
      this.perception = per;
      if (per.rate >= NOTICE_FLOOR) {
        sight = { rate: per.rate, pos: [pv.pos[0], pv.pos[1], pv.pos[2]] };
        this.heard = false;
      }
    }
    this.meter.update(dt, sight);

    // ---- Think.
    const t = this.brain.tick(dt, { meter: this.meter.value, lastKnown: this.meter.lastKnown, heard: this.heard, pos: this.pos, arrived: this.arrived });
    if (t) {
      this.bus.emit('ai:state', { id: this.spec.id, from: t.from, to: t.to, reason: t.reason });
      // The raw event the mission runtime counts as a detection (M01 pups use it too).
      if (t.to === 'alert') this.bus.emit('mission:event', { type: 'detected', data: { by: this.spec.id } });
    }
    const c = this.brain.command;
    if (c.goalSerial !== this.serial) {
      this.serial = c.goalSerial;
      this.plan(c.goal);
    }

    // ---- Move.
    this.prev = [...this.pos];
    const motion = this.move(dt, c);
    this.stickToFloor();
    this.arrived = c.goal === null || this.follower.done;
    this.place();
    this.body?.setFeet(this.pos[0], this.pos[1], this.pos[2]);
    this.actor.update(dt, motion);
  }

  /** Path to a goal along the navmesh (straight line without one). A goal inside furniture goes to the nearest walkable spot. */
  private plan(goal: Vec3Tuple | null): void {
    if (!goal) return void this.follower.setPath(null);
    if (!this.nav) return void this.follower.setPath([this.pos, goal]);
    let path = this.nav.findPath(this.pos, goal);
    if (!path) {
      const near = this.nav.closestPoint(goal);
      if (near) path = this.nav.findPath(this.pos, near);
    }
    this.follower.setPath(path);
  }

  /**
   * Feet follow the floor under them: the navmesh heights are voxel rounded (a floor at 0 reads 0.05) and a path keeps the
   * height of the points it was asked for, so the real height comes from a ray down onto the world colliders.
   */
  private stickToFloor(): void {
    if (!this.physics) return;
    const hit = this.physics.raycastWorld({ x: this.pos[0], y: this.pos[1] + 0.4, z: this.pos[2] }, { x: 0, y: -1, z: 0 }, 0.9, false);
    if (hit && Math.abs(hit.point.y - this.pos[1]) > 0.02) this.pos = [this.pos[0], hit.point.y, this.pos[2]];
  }

  private move(dt: number, c: BrainCommand): HumanMotion {
    if (c.goal && !this.follower.done) {
      const s = this.follower.step(this.pos, this.yaw, dt, this.walkSpeed);
      this.pos = s.pos;
      this.yaw = s.yaw;
      this.mode = s.mode;
      this.turn = s.turn;
      return s.mode === 'walk' ? { state: 'walk', speed: Math.max(0.3, s.speed), turn: s.turn } : { state: 'turn', turn: s.turn };
    }
    // Standing: turn toward what the brain wants him to face, otherwise keep the heading.
    if (c.face !== null) {
      const diff = Math.abs(wrapAngle(c.face - this.yaw));
      if (diff > 0.02) {
        const r = turnToward(this.yaw, c.face, FOLLOW.turnRate, dt);
        this.yaw = r.yaw;
        this.turn = r.turn;
        // A big turn steps in place; a small one just swivels.
        if (diff > 0.45) {
          this.mode = 'turn';
          return { state: 'turn', turn: r.turn };
        }
      } else this.turn = 0;
    } else this.turn = 0;
    this.mode = 'idle';
    return { state: c.lookAround ? 'look' : 'idle', turn: this.turn };
  }

  /** Puts the visual root on the logical position (the model faces +z, so `rotation.y` is the yaw). */
  private place(): void {
    this.actor.object.position.set(this.pos[0], this.pos[1], this.pos[2]);
    this.actor.object.rotation.y = this.yaw;
    this.actor.object.updateMatrixWorld(true);
  }

  /** Render frame: the visual root between the previous and the current step. */
  sync(alpha: number): void {
    const k = Math.min(1, Math.max(0, alpha));
    this.tmp.set(this.prev[0] + (this.pos[0] - this.prev[0]) * k, this.prev[1] + (this.pos[1] - this.prev[1]) * k, this.prev[2] + (this.pos[2] - this.prev[2]) * k);
    this.actor.object.position.copy(this.tmp);
  }

  info(): GuardInfo {
    const per = this.perception;
    const a = this.tuning;
    const sees = !!per && per.reason === 'seen' && per.rate >= NOTICE_FLOOR;
    return {
      id: this.spec.id,
      archetype: this.spec.archetype,
      pos: [Number(this.pos[0].toFixed(3)), Number(this.pos[1].toFixed(3)), Number(this.pos[2].toFixed(3))],
      yaw: Number(this.gaze().toFixed(3)),
      bodyYaw: Number(this.yaw.toFixed(3)),
      state: this.brain.state,
      meter: Number(this.meter.value.toFixed(3)),
      lastKnown: this.meter.lastKnown ? [...this.meter.lastKnown] : null,
      goal: this.brain.command.goal ? [...this.brain.command.goal] : null,
      sees,
      zone: sees ? (per?.zone ?? 'none') : 'none',
      blind: per?.reason ?? 'out_of_range',
      cone: { half: a.visionHalfAngleDeg, range: a.visionRange, periphHalf: a.peripheralHalfAngleDeg, periphRange: a.peripheralRange },
      stateTime: Number(this.brain.stateTime.toFixed(2)),
      age: Number(this.age.toFixed(3)),
      legs: this.mode,
      turn: Number(this.turn.toFixed(2)),
    };
  }

  dispose(): void {
    this.offBus();
    this.body?.dispose();
    this.actor.object.removeFromParent();
    this.actor.dispose();
  }
}
