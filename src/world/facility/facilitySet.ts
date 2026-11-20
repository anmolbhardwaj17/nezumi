import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { ColliderDesc } from '../../physics/colliders';
import { CableBundle, FACILITY, ValveTurn, camerasInRooms, nearestRoomPoint, rainZones, roomOf, staffOrders, type EvacPlan, type FacilityRoom } from '../../systems/facility';
import type { Gnawable } from '../../systems/gnaw';
import type { Interactable } from '../../systems/interact';
import type { RegionMaskingZone } from '../../systems/noiseWindows';
import { buildCableBundle, buildValveWheel, type CableBundleView, type ValveWheelView, type WallRun } from '../prefabs/facilityKit';
import { QUALITY_PRESETS, type QualityPreset } from '../../render/quality';
import type { SurfaceKit } from '../prefabs/geom';
import type { RegionPhysicsApi } from '../region';
import { SprinklerRain, headsFor, type SprinklerHead } from '../sprinklerRain';

/**
 * P6-018: the facility's master switch and sprinklers as one reusable set (the way `HeistSet` is for the heist kit). A region gives
 * the wall spots, the rain rooms, the front door route and the dock posts, and plugs it in: `gnawables`, `interactables`, `masking`,
 * `onPhysics`, `onLeave` (`leave`), `stepActors` (`step`), `update`, `debugCommand` (`debug`, `region('facility', {op})`) and `cutsceneStage` (`stage`).
 *
 *   wires       the third wire through raises `cages:open` (and a `cages_open` mission event)
 *   valve       a 3 s held turn that adds up over let goes; open: the sprinklers come on
 *   sprinklers  rain in the rooms (render only), every camera there fogged (`camera:blind`, feed `sprinklers`), the rain's masking,
 *               staff in the region out by the door route except two posted at the dock (`facility:staff`), for the rest of the run
 */
export interface FacilitySetSpec {
  /** The bundle along the foot of a wall. */
  bundle: WallRun;
  /** The wheel's wall foot and the wall's outward normal. */
  valve: { at: Vec3Tuple; out: [number, number] };
  rooms: readonly FacilityRoom[];
  evac: EvacPlan;
  /** Who is staff (who leaves or takes a post). Default every human on stage. */
  staff?: (g: { id: string; archetype: string }) => boolean;
  /** Rain streaks over all the heads (the caller's share of its preset's rain budget). */
  streaks?: number;
  /** P7-381: the same share for any preset (a live preset switch: `setPreset`); the rain is built for the highest. */
  streaksFor?: (q: QualityPreset) => number;
  /** Heads, when the rooms' own grid is not what stands there. */
  heads?: readonly SprinklerHead[];
  /** False: the wires and the wheel are drawn but take no teeth and no paws (a mission that is not theirs). Default true. */
  live?: boolean;
  /** The cages unlock: `instant` when a restart stages it (no swing, no sound). P6-020: the real cages listen here. */
  onCages?: (instant: boolean) => void;
}

const VALVE_ID = 'sprinkler_valve';
/** How often the rain's one sound moves to the rooms' point nearest the rat (s). */
const RAIN_EAR_EVERY = 0.25;
const wireId = (key: string): string => `cable_${key}`;

export class FacilitySet {
  readonly cables: CableBundleView;
  readonly wheel: ValveWheelView;
  readonly rain: SprinklerRain;
  readonly heads: readonly SprinklerHead[];
  readonly gnawables: Gnawable[];
  readonly interactables: Interactable[];
  readonly masking: RegionMaskingZone[];
  private readonly bundle: CableBundle;
  private readonly turn = new ValveTurn();
  private api: RegionPhysicsApi | null = null;
  private presses = 0;
  private creak = 0;
  private sprinkling = false;
  private leaving = new Set<string>();
  private out: string[] = [];
  private posted: string[] = [];
  private blinded: string[] = [];
  private openedAt: number | null = null;
  private clock = 0;
  private rainEar = 0;
  private readonly perHead: (n: number) => number;
  private staging = false;

  constructor(root: THREE.Object3D, kit: SurfaceKit, colliders: ColliderDesc[], private readonly spec: FacilitySetSpec) {
    this.cables = buildCableBundle(root, kit, colliders, spec.bundle);
    this.wheel = buildValveWheel(root, kit, colliders, spec.valve.at, spec.valve.out, VALVE_ID);
    this.bundle = new CableBundle(this.cables.wires.map((w) => wireId(w.key)));
    this.gnawables = this.cables.wires.map((w) => ({
      id: wireId(w.key),
      kind: 'wire',
      prompt: FACILITY.wires.prompt,
      pos: w.bite,
      time: FACILITY.wires.seconds,
      reach: FACILITY.wires.reach,
      onStage: (s) => w.view.setStage(s),
      onDone: () => this.cutWire(w.key),
      enabled: () => spec.live !== false && !this.bundle.isCut(wireId(w.key)),
    }));
    this.interactables = [this.valveSpot()];
    this.heads = spec.heads ?? spec.rooms.flatMap((r) => headsFor(r));
    const perHead = (n: number): number => Math.max(10, Math.round(n / Math.max(1, this.heads.length)));
    this.rain = new SprinklerRain(this.heads, perHead(spec.streaks ?? 1200), spec.streaksFor ? perHead(spec.streaksFor(QUALITY_PRESETS.high)) : undefined);
    this.perHead = perHead;
    root.add(this.rain.object);
    this.masking = rainZones(spec.rooms, () => this.sprinkling);
  }

  private valveSpot(): Interactable {
    const W = this.wheel;
    return {
      id: VALVE_ID,
      kind: 'generic',
      pos: W.prompt,
      radius: 0.42,
      prompt: FACILITY.valve.prompt,
      enabled: () => this.spec.live !== false && !this.turn.open,
      turn: { at: W.hub, normal: W.normal },
      hold: {
        seconds: FACILITY.valve.hold,
        resume: () => this.turn.resume(),
        start: () => {
          this.presses++;
          this.creak = Math.floor(this.turn.heldSeconds());
          this.api?.bus.emit('valve:turn', { id: VALVE_ID, pos: W.hub });
          this.sound();
        },
        step: (k) => {
          this.turn.move(k);
          W.turn(k);
          const t = this.turn.heldSeconds();
          if (t - this.creak >= FACILITY.valve.creakEvery && k < 1) {
            this.creak = Math.floor(t);
            this.sound();
          }
        },
        cancel: (k) => {
          this.turn.letGo(k);
          this.api?.bus.emit('valve:cancel', { id: VALVE_ID, k: Math.round(k * 1000) / 1000 });
        },
      },
      use: () => this.openValve(),
    };
  }

  private sound(): void {
    const bus = this.api?.bus;
    if (!bus) return;
    const pos = this.wheel.hub;
    bus.emit('sfx:play', { id: 'sfx_valve_wheel_creak', pos });
    bus.emit('noise:emit', { kind: 'interact', pos: [pos[0], pos[1] - 0.1, pos[2]], radius: FACILITY.valve.noise, surface: 'metal', source: `valve:${VALVE_ID}` });
  }

  private cutWire(key: string): void {
    const id = wireId(key);
    const w = this.cables.wires.find((x) => x.key === key);
    if (!w) return;
    const r = this.bundle.cut(id);
    if (!r.fresh) return;
    w.view.snap();
    const bus = this.api?.bus;
    bus?.emit('wire:cut', { id, left: r.left, pos: w.bite });
    bus?.emit('sfx:play', { id: 'sfx_cable_gnaw_spark', pos: w.bite });
    if (!r.open) return;
    this.cables.setOpen(true);
    this.spec.onCages?.(this.staging);
    bus?.emit('cages:open', { by: id, pos: w.bite });
    bus?.emit('mission:event', { type: 'cages_open', data: { by: id } });
  }

  /** The valve is fully turned: the burst, the rain, the cameras, the staff. */
  private openValve(): void {
    if (!this.turn.finish()) return;
    this.wheel.turn(1);
    this.api?.bus.emit('valve:open', { id: VALVE_ID, pos: this.wheel.hub });
    this.sprinklersOn();
  }

  private sprinklersOn(instant = false): void {
    if (this.sprinkling) return;
    this.sprinkling = true;
    this.openedAt = this.clock;
    this.rain.start(instant);
    const api = this.api;
    const g = api?.guards;
    const rooms = this.spec.rooms;
    const first = rooms[0];
    const at: Vec3Tuple = first ? [(first.min[0] + first.max[0]) / 2, first.min[1] + 1.2, (first.min[2] + first.max[2]) / 2] : this.wheel.hub;
    if (!api) return;
    if (!instant) api.bus.emit('sfx:play', { id: 'sfx_sprinkler_burst', pos: at });
    api.bus.emit('sfx:play', { id: 'sfx_sprinkler_rain_loop', pos: at, loop: 'start' });
    // The cameras in the rain go blind, no others.
    const cams = g ? camerasInRooms(g.cameras(), rooms).filter((c) => !c.off) : [];
    for (const c of cams) g?.fogCamera(c.id);
    this.blinded = cams.map((c) => c.id);
    if (cams.length > 0) api.bus.emit('camera:blind', { feed: 'sprinklers', cameras: this.blinded, pos: at });
    // The staff: two to the dock, the rest out by the front door. A man who is not calm finishes first (the brain's rule).
    const staff = (g?.info() ?? []).filter((m) => this.spec.staff?.(m) ?? true);
    const orders = staffOrders(staff, this.spec.evac);
    for (const p of orders.post) {
      g?.route(p.id, [{ pos: [...p.post.pos], wait: 1e5, look: false, yaw: p.post.yaw }]);
      api.bus.emit('facility:staff', { id: p.id, phase: 'post', at: [...p.post.pos] });
    }
    const door = this.spec.evac.route[this.spec.evac.route.length - 1];
    for (const id of orders.leave) {
      g?.route(
        id,
        this.spec.evac.route.map((pos, i) => ({ pos: [...pos] as Vec3Tuple, wait: i === this.spec.evac.route.length - 1 ? 1e5 : 0, look: false })),
      );
      this.leaving.add(id);
      if (door) api.bus.emit('facility:staff', { id, phase: 'leave', at: [...door] });
    }
    this.posted = orders.post.map((p) => p.id);
    api.bus.emit('sprinklers:on', { rooms: rooms.map((r) => r.id), cameras: this.blinded, leaving: orders.leave, posted: this.posted, pos: at });
    api.bus.emit('mission:event', { type: 'sprinklers_on', data: { rooms: rooms.map((r) => r.id) } });
  }

  onPhysics(api: RegionPhysicsApi): void {
    this.api = api;
  }

  /** Per fixed step (`stepActors`): the rain's sound follows the rat through its rooms, the men leaving go out at the door. */
  step(dt: number, rat: Vec3Tuple | null = null): void {
    this.clock += dt;
    if (this.sprinkling && rat && this.api) {
      this.rainEar -= dt;
      if (this.rainEar <= 0) {
        this.rainEar = RAIN_EAR_EVERY;
        const at = nearestRoomPoint(this.spec.rooms, rat);
        if (at) this.api.bus.emit('sfx:move', { id: 'sfx_sprinkler_rain_loop', pos: at });
      }
    }
    if (this.leaving.size === 0) return;
    const g = this.api?.guards;
    const door = this.spec.evac.route[this.spec.evac.route.length - 1];
    if (!g || !door) return;
    for (const m of g.info()) {
      if (!this.leaving.has(m.id) || Math.hypot(m.pos[0] - door[0], m.pos[2] - door[2]) > FACILITY.sprinklers.doorReach) continue;
      this.leaving.delete(m.id);
      this.out.push(m.id);
      g.remove(m.id);
      this.api?.bus.emit('facility:staff', { id: m.id, phase: 'out', at: [...door] });
    }
  }

  /** Per frame (`update`). */
  update(simTime: number, dt: number): void {
    this.cables.step(dt);
    this.rain.update(simTime, dt, FACILITY.sprinklers.wetSeconds);
  }

  /**
   * Staging (a mission's `stageRegion`, a restart past the switch or the valve): `{ facility: { wires: 'cut', sprinklers: true, staffOut: true } }`.
   * Silent for the sound of the burst; the rest of the sprinklers' rules run.
   */
  stage(args: Record<string, unknown> | null): void {
    const a = args?.['facility'] as { wires?: string; sprinklers?: boolean; staffOut?: boolean } | undefined;
    if (!a) return;
    this.staging = true;
    if (a.wires === 'cut') for (const w of this.cables.wires) this.cutWire(w.key);
    this.staging = false;
    if (a.sprinklers && this.turn.finish()) {
      this.wheel.turn(1);
      this.sprinklersOn(true);
    }
    // P6-022: a restart past the wheel: the men who left are gone, not walking out past the rat again.
    if (a.staffOut) {
      for (const id of this.leaving) {
        this.api?.guards?.remove(id);
        this.out.push(id);
      }
      this.leaving.clear();
    }
  }

  private snapshot(): Record<string, unknown> {
    return {
      wires: this.cables.wires.map((w) => ({ id: wireId(w.key), cut: this.bundle.isCut(wireId(w.key)), bite: w.bite })),
      left: this.bundle.left,
      cagesOpen: this.bundle.open,
      stand: this.cables.stand,
      valve: { id: VALVE_ID, k: Number(this.turn.turned.toFixed(3)), held: Number(this.turn.heldSeconds().toFixed(3)), open: this.turn.open, presses: this.presses, letGoes: this.turn.letGoes, stand: this.wheel.stand },
      sprinklers: { on: this.sprinkling, rooms: this.spec.rooms.map((r) => r.id), heads: this.heads.length, blinded: this.blinded, posted: this.posted, leaving: [...this.leaving], out: this.out, rain: this.rain.info(), openedAt: this.openedAt },
    };
  }

  /** `region('facility', {op})`: `wires`, `valve`, `conveyor` (the region adds its belts), `room` ({at}), no op: the whole set. */
  debug(args: unknown, extra: () => Record<string, unknown> = () => ({})): unknown {
    const a = (args ?? {}) as Record<string, unknown>;
    const snap = this.snapshot();
    switch (a['op']) {
      case 'wires':
        return { wires: snap['wires'], left: snap['left'], cagesOpen: snap['cagesOpen'], stand: snap['stand'] };
      case 'valve':
        return { ...(snap['valve'] as object), sprinklers: snap['sprinklers'] };
      case 'room':
        return { room: roomOf(this.spec.rooms, a['at'] as Vec3Tuple)?.id ?? null };
      case 'conveyor':
        return extra();
      default:
        return { ...snap, ...extra() };
    }
  }

  /** P7-381: a live preset switch: the rain's streaks a head for this preset (needs `spec.streaksFor`). */
  setPreset(q: QualityPreset): void {
    if (this.spec.streaksFor) this.rain.setPerHead(this.perHead(this.spec.streaksFor(q)));
  }

  /** The region goes (`BuiltRegion.onLeave`): the rain's loop stops with it. */
  leave(): void {
    if (this.sprinkling) this.api?.bus.emit('sfx:play', { id: 'sfx_sprinkler_rain_loop', pos: this.wheel.hub, loop: 'stop' });
  }

  dispose(): void {
    this.api = null;
    this.cables.dispose();
    this.wheel.dispose();
    this.rain.dispose();
  }
}
