import * as THREE from 'three';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import { CROWD, kickRule, laneLength, lanePoint, planCrowd, unit01, type CrowdLane, type CrowdLook, type KickRat, type WalkerPlan } from '../../systems/crowd';
import { SkinnedOccluder, type ActorOccluder } from '../../render/actorOccluders';
import { HumanActor } from '../human/actor';
import type { HumanMotion } from '../human/animator';
import { DetectionMeter } from '../ai/detection';
import { turnToward, wrapAngle } from '../ai/follow';
import { perceive, type Perception } from '../ai/perception';
import { ARCHETYPES, NOTICE_FLOOR, type Movement } from '../ai/tuning';
import { CrowdShadows } from './crowdShadows';

/**
 * P4-013 pedestrian crowds (GAME.md "Chapter 3 systems", Crowds; rules in `systems/crowd.ts`). Walkers on sidewalk lanes,
 * both ways, three looks from the existing outfits. They are not guards: no brain, no navmesh, no collider, no cone. Each one
 * walks his lane at his own pace, waits out of sight at its end and comes back at its start. Low attention (the `pedestrian`
 * senses: x0.5, nothing past 1.5 m); noticing the rat he shrieks (his alert bark, a 4 m lure noise at the rat's spot that a
 * guard or a tailed man hears), stops a moment and walks on: never a chase. A rat standing in his footpath is kicked aside
 * 0.4 m (a scuffle noise, never a catch) unless it moves out of the way. The region runtime owns the system and applies the
 * kick to the rat (`CrowdEnv.kick`).
 */
export interface CrowdSpec {
  lanes: CrowdLane[];
  /** People on the lanes (4 to 8). */
  count: number;
  /** Seed of the plan (speeds, spacing). Default the region id. */
  seed?: string;
}

/** The rat as the crowd sees it. */
export interface CrowdRatView extends KickRat {
  movement: Movement;
  hidden: boolean;
  scale: number;
  reared: boolean;
}

export interface CrowdEnv {
  rat(): CrowdRatView | null;
  /** The light level at the rat (0..1). */
  light(): number;
  occluded(from: Vec3Tuple, to: Vec3Tuple): boolean;
  /** Pushes the rat `dist` m along the flat `dir` (the region runtime's knock). */
  kick(dir: [number, number], dist: number, time: number): void;
}

export interface PedestrianInfo {
  id: string;
  look: CrowdLook;
  lane: string;
  s: number;
  speed: number;
  pos: Vec3Tuple;
  yaw: number;
  away: boolean;
  startled: boolean;
  meter: number;
  sees: boolean;
  blind: Perception['reason'];
  kicks: number;
  shrieks: number;
}

/** Where a walker's eyes point: the body plus the pelvis, spine, chest and head (as a guard's `gaze`). */
const gazeOf = (p: Pedestrian): number => {
  const q = p.actor.anim.pose;
  return wrapAngle(p.yaw + q.pelvisYaw + q.spineYaw + q.chestYaw + q.headYaw);
};

/** Most walkers one crowd system draws shadows for. */
const SHADOW_CAPACITY = 16;

class Pedestrian {
  readonly actor: HumanActor;
  readonly meter: DetectionMeter;
  readonly length: number;
  pos: Vec3Tuple;
  prev: Vec3Tuple;
  yaw: number;
  s: number;
  /** Seconds left out of sight at the lane's end (0: walking). */
  away = 0;
  laps = 0;
  /** Seconds left standing after a shriek. */
  startle = 0;
  kickCool = 0;
  shriekCool = 0;
  kicks = 0;
  shrieks = 0;
  perception: Perception | null = null;
  private occ: ActorOccluder | null = null;
  private readonly tmp = new THREE.Vector3();

  constructor(
    readonly plan: WalkerPlan,
    readonly lane: CrowdLane,
    bus: EventBus<GameEvents>,
  ) {
    // The waiter going home has put his tray away.
    this.actor = new HumanActor(plan.look, bus, (plan.seed % 1000) / 97, plan.look === 'staff' ? { bareHands: true } : {});
    this.actor.object.name = `ped:${plan.id}`;
    // No shadow map shadow (the budget): the crowd's soft contact shadows stand in (`CrowdShadows`).
    this.actor.object.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = false;
    });
    this.actor.anim.idleSeed = plan.seed;
    this.meter = new DetectionMeter('pedestrian', ARCHETYPES.pedestrian);
    this.length = laneLength(lane);
    this.s = plan.s;
    const p = lanePoint(lane, this.s);
    this.pos = p.pos;
    this.prev = [...p.pos];
    this.yaw = p.yaw;
    this.place();
  }

  get id(): string {
    return this.plan.id;
  }

  get occluder(): ActorOccluder {
    if (!this.occ) this.occ = { id: `ped:${this.plan.id}`, root: this.actor.object, fit: new SkinnedOccluder(this.actor.model.mesh) };
    return this.occ;
  }

  place(): void {
    this.actor.object.position.set(this.pos[0], this.pos[1], this.pos[2]);
    this.actor.object.rotation.y = this.yaw;
    this.actor.object.updateMatrixWorld(true);
  }

  sync(alpha: number): void {
    const k = Math.min(1, Math.max(0, alpha));
    this.tmp.set(this.prev[0] + (this.pos[0] - this.prev[0]) * k, this.prev[1] + (this.pos[1] - this.prev[1]) * k, this.prev[2] + (this.pos[2] - this.prev[2]) * k);
    this.actor.object.position.copy(this.tmp);
  }

  dispose(): void {
    this.actor.object.removeFromParent();
    this.actor.dispose();
  }
}

export class CrowdSystem {
  private readonly peds: Pedestrian[] = [];
  private readonly group = new THREE.Group();
  private readonly lanes = new Map<string, CrowdLane>();
  private lastRat: Vec3Tuple | null = null;
  /** The walkers' contact shadows (one instanced draw), made with the first walker. */
  private shadows: CrowdShadows | null = null;
  private readonly shadowList: Array<{ pos: [number, number, number]; yaw: number }> = [];
  /** Called for each walker made (the runtime patches his materials for the camera's see-through dither). */
  onSpawn: ((object: THREE.Object3D) => void) | null = null;

  constructor(
    private readonly bus: EventBus<GameEvents>,
    scene: THREE.Scene,
    private readonly env: CrowdEnv,
  ) {
    this.group.name = 'crowd';
    scene.add(this.group);
  }

  get walkers(): readonly { readonly occluder: ActorOccluder; readonly id: string }[] {
    return this.peds;
  }

  get count(): number {
    return this.peds.length;
  }

  /** Puts a crowd on these lanes (adds to any walking already; ids stay unique). Returns the ids made. */
  spawn(spec: CrowdSpec): string[] {
    for (const l of spec.lanes) this.lanes.set(l.id, l);
    const plans = planCrowd(spec.lanes, spec.count, spec.seed ?? 'crowd');
    if (!this.shadows && plans.length > 0) {
      this.shadows = new CrowdShadows(SHADOW_CAPACITY);
      this.group.add(this.shadows.mesh);
    }
    const made: string[] = [];
    const taken = new Set(this.peds.map((p) => p.id));
    for (const plan of plans) {
      const lane = this.lanes.get(plan.lane);
      if (!lane) continue;
      let id = plan.id;
      for (let k = 2; taken.has(id); k++) id = `${plan.id}_${k}`;
      taken.add(id);
      const ped = new Pedestrian({ ...plan, id }, lane, this.bus);
      this.group.add(ped.actor.object);
      this.onSpawn?.(ped.actor.object);
      this.peds.push(ped);
      made.push(id);
    }
    return made;
  }

  remove(id: string): boolean {
    const i = this.peds.findIndex((p) => p.id === id);
    if (i < 0) return false;
    this.peds[i]?.dispose();
    this.peds.splice(i, 1);
    return true;
  }

  clear(): void {
    for (const p of this.peds) p.dispose();
    this.peds.length = 0;
  }

  /** Debug staging: puts walker `id` at `s` m along his lane now (a still walking from there). */
  stage(id: string, s: number): boolean {
    const p = this.peds.find((x) => x.id === id);
    if (!p) return false;
    p.s = Math.max(0, Math.min(p.length, s));
    p.away = 0;
    p.startle = 0;
    p.actor.object.visible = true;
    const lp = lanePoint(p.lane, p.s);
    p.pos = lp.pos;
    p.prev = [...lp.pos];
    p.yaw = lp.yaw;
    p.place();
    return true;
  }

  step(dt: number): void {
    const rat = this.env.rat();
    // The rat's flat velocity from its last position (the kick rule's "moving out of the way").
    let vel: [number, number] = [0, 0];
    if (rat && this.lastRat && dt > 0) vel = [(rat.pos[0] - this.lastRat[0]) / dt, (rat.pos[2] - this.lastRat[2]) / dt];
    this.lastRat = rat ? [rat.pos[0], rat.pos[1], rat.pos[2]] : null;
    const view: CrowdRatView | null = rat ? { ...rat, vel } : null;
    let kicked = false;
    for (const p of this.peds) {
      p.kickCool = Math.max(0, p.kickCool - dt);
      p.shriekCool = Math.max(0, p.shriekCool - dt);
      p.prev = [...p.pos];
      if (p.away > 0) {
        p.away -= dt;
        if (p.away > 0) continue;
        // Back at the lane's start.
        p.away = 0;
        p.s = 0;
        const lp = lanePoint(p.lane, 0);
        p.pos = lp.pos;
        p.prev = [...lp.pos];
        p.yaw = lp.yaw;
        p.meter.reset();
        p.actor.object.visible = true;
      }
      let motion: HumanMotion;
      if (p.startle > 0) {
        // Startled: he stands and stares at the spot, then walks on.
        p.startle -= dt;
        const lk = p.meter.lastKnown;
        if (lk) p.yaw = turnToward(p.yaw, Math.atan2(lk[0] - p.pos[0], lk[2] - p.pos[2]), 3.2, dt).yaw;
        motion = { state: 'idle', turn: 0, idle: null };
      } else {
        p.s += p.plan.speed * dt;
        if (p.s >= p.length) {
          // The lane's end (out of sight): he waits there a while, then comes back at its start.
          p.s = p.length;
          p.away = CROWD.away.min + (CROWD.away.max - CROWD.away.min) * unit01(`${p.plan.seed}:away:${p.laps++}`);
          p.actor.object.visible = false;
          continue;
        }
        const lp = lanePoint(p.lane, p.s);
        p.pos = lp.pos;
        // His body turns onto a new heading (a bend in the lane, back from a stare) at a walker's turn rate.
        const r = turnToward(p.yaw, lp.yaw, 4, dt);
        p.yaw = r.yaw;
        motion = { state: 'walk', speed: p.plan.speed, turn: Math.abs(wrapAngle(lp.yaw - p.yaw)) > 0.02 ? r.turn : 0, idle: null };
      }
      // ---- The kick: the rat where his next step lands.
      if (view && !kicked && p.kickCool <= 0 && p.startle <= 0) {
        const dir = kickRule({ pos: p.pos, yaw: p.yaw }, view);
        if (dir) {
          kicked = true;
          p.kickCool = CROWD.kick.cooldown;
          p.kicks++;
          const at: Vec3Tuple = [view.pos[0], view.pos[1], view.pos[2]];
          this.env.kick(dir, CROWD.kick.dist, CROWD.kick.time);
          this.bus.emit('crowd:kick', { id: p.id, pos: [...p.pos] as Vec3Tuple, at, dir, dist: CROWD.kick.dist });
          this.bus.emit('noise:emit', { kind: 'scuffle', pos: at, radius: CROWD.kick.noise, surface: 'concrete', source: `kick:${p.id}` });
          this.bus.emit('sfx:play', { id: 'sfx_crowd_kick', pos: [at[0], at[1] + 0.05, at[2]] });
        }
      }
      // ---- Sight (low attention): the meter fills only from a rat within 1.5 m.
      p.perception = null;
      let sight: { rate: number; pos: Vec3Tuple } | null = null;
      if (rat && p.startle <= 0) {
        const per = perceive(
          { archetype: 'pedestrian', pos: p.pos, yaw: gazeOf(p), bodyYaw: p.yaw, tuning: ARCHETYPES.pedestrian, searchAt: null, beam: null },
          { pos: rat.pos, movement: rat.movement, hidden: rat.hidden, scale: rat.scale, reared: rat.reared },
          { light: this.env.light(), occluded: this.env.occluded },
        );
        p.perception = per;
        if (per.rate >= NOTICE_FLOOR) sight = { rate: per.rate, pos: [rat.pos[0], rat.pos[1], rat.pos[2]] };
      }
      p.meter.update(dt, sight);
      if (p.meter.value >= CROWD.shriek.at && p.shriekCool <= 0 && rat) this.shriek(p, rat.pos);
      p.place();
      p.actor.update(dt, motion);
    }
  }

  /** He noticed the rat: the alert bark, a 4 m lure noise at the spot, and he stops to stare. */
  private shriek(p: Pedestrian, at: Vec3Tuple): void {
    const spot: Vec3Tuple = [at[0], at[1], at[2]];
    p.shriekCool = CROWD.shriek.cooldown;
    p.startle = CROWD.shriek.startle;
    p.shrieks++;
    this.bus.emit('crowd:shriek', { id: p.id, pos: [...p.pos] as Vec3Tuple, at: spot, meter: Number(p.meter.value.toFixed(3)) });
    // The bark (CH<n>_bark_pedestrian_alert: "Wa! Nezumi!"). No `detected`: a pedestrian is not a guard.
    this.bus.emit('ai:state', { id: p.id, from: 'idle', to: 'alert', reason: 'shriek', archetype: 'pedestrian' });
    this.bus.emit('noise:emit', { kind: 'shout', pos: spot, radius: CROWD.shriek.radius, lure: true, source: `human:${p.id}` });
  }

  /** HUD eyes: a walker whose meter is filling (none while he has not noticed anything). */
  eyes(): Array<{ id: string; state: string; meter: number; pos: Vec3Tuple }> {
    const out: Array<{ id: string; state: string; meter: number; pos: Vec3Tuple }> = [];
    for (const p of this.peds) {
      if (p.away > 0 || p.meter.value <= 0) continue;
      out.push({ id: p.id, state: p.startle > 0 ? 'alert' : 'suspicious', meter: p.startle > 0 ? 1 : Math.min(1, p.meter.value / CROWD.shriek.at), pos: [...p.pos] as Vec3Tuple });
    }
    return out;
  }

  sync(alpha: number): void {
    const list = this.shadowList;
    list.length = 0;
    for (const p of this.peds) {
      if (p.away > 0) continue;
      p.sync(alpha);
      const o = p.actor.object.position;
      list.push({ pos: [o.x, o.y, o.z], yaw: p.yaw });
    }
    this.shadows?.set(list);
  }

  info(): PedestrianInfo[] {
    return this.peds.map((p) => ({
      id: p.id,
      look: p.plan.look,
      lane: p.lane.id,
      s: Number(p.s.toFixed(3)),
      speed: Number(p.plan.speed.toFixed(3)),
      pos: [Number(p.pos[0].toFixed(3)), Number(p.pos[1].toFixed(3)), Number(p.pos[2].toFixed(3))],
      yaw: Number(p.yaw.toFixed(3)),
      away: p.away > 0,
      startled: p.startle > 0,
      meter: Number(p.meter.value.toFixed(3)),
      sees: !!p.perception && p.perception.rate >= NOTICE_FLOOR,
      blind: p.perception?.reason ?? 'out_of_range',
      kicks: p.kicks,
      shrieks: p.shrieks,
    }));
  }

  dispose(): void {
    this.clear();
    this.shadows?.dispose();
    this.shadows = null;
    this.group.removeFromParent();
  }
}
