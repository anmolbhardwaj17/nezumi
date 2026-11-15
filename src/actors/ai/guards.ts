import type * as THREE from 'three';
import { CarrierLights } from './carrierLights';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { PhysicsWorld } from '../../physics/world';
import type { HumanNav } from '../../world/nav/navmesh';
import { LaneNav } from '../../world/nav/laneNav';
import { COMBAT } from './combat';
import { Guard, guardLookKey, type GuardAct, type GuardSeat, type GuardEnv, type GuardInfo, type GuardLook } from './guard';
import { hypot2 } from './math';
import type { RoutePoint } from './brain';
import { isCameraSpawn, isHumanSpawn, resolveCamera, resolveSpawn, type ActorSpawn, type AnchorLookup, type CameraSpawn } from './spawn';
import { CCTV } from './cctv';
import { snoreFactor } from './sleeper';
import { SecurityCamera, type CameraInfo } from './cctvCamera';
import type { Gnawable } from '../../systems/gnaw';
import { TraceRecorder } from './aiTrace';
import { BAIT_BOX, BaitBoxes } from './baitBox';
import { boxFromBounds } from '../../physics/colliders';

/**
 * The guards of the current region. Spawns come from `BuiltRegion.actors` and from the mission (`MissionDef.actors`);
 * each is resolved against the region's anchors. `step` runs in the fixed step before `physics.step`, `sync` per render
 * frame, `dispose` when the region goes (bodies, meshes, bus listeners).
 */
export class GuardSystem {
  private readonly list = new Map<string, Guard>();
  /** P3-010: the CCTV cameras (`ActorSpawn` kind camera), with the remover of each one's cable gnawable. */
  private readonly cams = new Map<string, { cam: SecurityCamera; offGnaw: () => void }>();
  private cones = true;
  private stepping = false;
  /** P2-017: the dish buff's sight fill change (`DetectionMeter.detectionRate`), for every guard now and spawned later. */
  private detectionRate = 0;
  private pending: string[] = [];
  /** P2-020: the spot lights flashlights and headlights borrow (the region's pooled carrier lights first). */
  readonly carriers: CarrierLights;

  constructor(
    private readonly bus: EventBus<GameEvents>,
    private readonly physics: PhysicsWorld | null,
    private readonly nav: HumanNav | null,
    private readonly scene: THREE.Object3D,
    private readonly anchor: AnchorLookup,
    private readonly env: GuardEnv,
    carrierLights: readonly THREE.SpotLight[] = [],
    /** P3-010: registers a camera's cable with the region's gnawables (the list the player reads); returns the remover. */
    private readonly addGnawable: ((g: Gnawable) => () => void) | null = null,
  ) {
    this.carriers = new CarrierLights(scene, carrierLights, env.addLight ? (src) => (env.addLight as NonNullable<GuardEnv['addLight']>)(src) : null);
    // P3-012: an exterminator lays a bait box (`ai:work` place): it stays on the floor until the region goes.
    this.offWork = bus.on('ai:work', (e) => {
      if (e.phase !== 'place' || e.kind !== 'bait' || !e.at) return;
      this.bait ??= new BaitBoxes(this.scene);
      // P3-031: a new box gets a collider (the rat and the pups walk round it, as round the region's own laid boxes).
      if (this.bait.place(e.at, e.yaw ?? 0, e.id) < 0 || !this.physics) return;
      const hw = Math.max(BAIT_BOX.w, BAIT_BOX.d) / 2;
      this.physics.addStatics([boxFromBounds([e.at[0] - hw, e.at[1], e.at[2] - hw * 0.75], [e.at[0] + hw, e.at[1] + BAIT_BOX.h, e.at[2] + hw * 0.75], { tag: 'bait_box', surface: 'tile' })]);
    });
  }

  /** P3-012: the bait boxes laid in this region (made with the first one). */
  private bait: BaitBoxes | null = null;
  private readonly offWork: () => void;

  /** P3-012: where the bait boxes were laid and by whom. */
  get baitBoxes(): ReadonlyArray<{ pos: Vec3Tuple; by: string }> {
    return this.bait?.list ?? [];
  }

  /** P2B-031 (debug, page param `aitrace=1`): records what the guards are told, step by step (`aiTrace.ts`). */
  private trace: TraceRecorder | null = null;
  private traceOff: (() => void) | null = null;
  startTrace(region: string): void {
    if (this.trace) return;
    const t = new TraceRecorder(region, [...(this.env.searchSpots?.() ?? [])]);
    this.trace = t;
    this.traceOff = this.bus.on('noise:emit', (e) => t.noise(e));
    for (const g of this.list.values()) if (g.sourceSpec) t.spawn(g.sourceSpec);
  }

  /** Spawns one guard (or a camera, `camera` set). Returns it, or null when an anchor is missing or the id is taken (reported in `missing`). */
  spawn(spec: ActorSpawn): { guard: Guard | null; camera?: SecurityCamera | null; missing: string[] } {
    if (this.list.has(spec.id) || this.cams.has(spec.id)) return { guard: null, missing: [] };
    if (isCameraSpawn(spec)) return { guard: null, ...this.spawnCamera(spec) };
    // P4-006: crows belong to the region's crow system (the runtime routes them); never a guard.
    if (!isHumanSpawn(spec)) return { guard: null, missing: [] };
    this.trace?.spawn(spec);
    const { spawn, missing } = resolveSpawn(spec, this.anchor);
    if (!spawn) return { guard: null, missing };
    const key = guardLookKey(spawn);
    const look = this.looks.get(key) ?? null;
    this.looks.delete(key);
    // P3-034: a man on a catwalk walks only along it (M18's roof walkway); everyone else on the region's navmesh.
    const guard = new Guard(spawn, this.bus, this.physics, spawn.walkway ? new LaneNav(spawn.walkway) : this.nav, this.carriers, look);
    guard.sourceSpec = spec;
    guard.onAlert = (g, at) => this.call(g, at);
    // P4-015: snores mask the noises made by a snoring sleeper; a woken sleeper's shout sends the attendant.
    guard.snoreAt = (at) => this.snoreFactor(at);
    guard.onShout = (_g, at) => this.callAttendant(at);
    guard.meter.detectionRate = this.detectionRate;
    this.scene.add(guard.object);
    this.scene.add(guard.cone.object);
    if (guard.hose) this.scene.add(guard.hose.object);
    // P7-294: a counting man's soft look cone (drawn while he looks up).
    if (guard.wash) {
      this.scene.add(guard.wash.object);
      guard.wash.object.visible = this.cones;
    }
    guard.cone.visible = this.cones;
    guard.cone.tint = this.coneTint;
    this.list.set(spec.id, guard);
    return { guard, missing: [] };
  }

  /** P3-010: a CCTV camera: its model and floor cone join the scene, its cable joins the region's gnawables. */
  private spawnCamera(spec: CameraSpawn): { camera: SecurityCamera | null; missing: string[] } {
    const { camera, missing } = resolveCamera(spec, this.anchor, { sweepDeg: CCTV.sweepDeg, period: CCTV.period, dwell: CCTV.dwell, wallGap: CCTV.wallGap, gnawTime: CCTV.gnawTime, passRadius: CCTV.passRadius });
    if (!camera) return { camera: null, missing };
    const cam = new SecurityCamera(camera, this.bus);
    cam.onCall = (_c, at) => this.callNearest(at);
    this.scene.add(cam.model.object);
    this.scene.add(cam.cone.object);
    cam.cone.visible = this.cones;
    cam.cone.tint = this.coneTint;
    // P3-030: a camera spawned cut has no cable left to gnaw.
    const offGnaw = camera.cut ? () => undefined : (this.addGnawable?.(cam.gnawable) ?? (() => undefined));
    this.cams.set(spec.id, { cam, offGnaw });
    return { camera: cam, missing: [] };
  }

  /**
   * P4-015: the snoring sleepers' spots (their feet position on the floor) and the snore masking at a noise source: a noise made
   * within `SLEEPER.snore.radius` of one is heard at `SLEEPER.snore.factor` of its radius by every human (`sleeper.ts`).
   */
  snorers(): Vec3Tuple[] {
    const out: Vec3Tuple[] = [];
    for (const g of this.list.values()) if (g.sleeper?.snoring) out.push([...g.pos]);
    return out;
  }

  snoreFactor(at: Vec3Tuple): number {
    let any = false;
    for (const g of this.list.values()) if (g.sleeper?.snoring) any = true;
    return any ? snoreFactor(this.snorers(), at) : 1;
  }

  /**
   * P4-015: a woken bather saw the rat and shouted: the attendant goes to the spot (the nearest awake human who does chores, an
   * attendant first; never another sleeper or an ambient walker). Returns his id.
   */
  callAttendant(at: Vec3Tuple): string | null {
    let best: Guard | null = null;
    let bestD = Infinity;
    for (const g of this.list.values()) {
      if (g.ambient || g.sleeper || g.actor.model.variant.noChores) continue;
      const i = g.info();
      if (i.away || i.caught) continue;
      const d = hypot2(g.pos, at) - (g.spec.archetype === 'attendant' ? 1000 : 0);
      if (d < bestD) {
        bestD = d;
        best = g;
      }
    }
    if (!best) return null;
    best.called(at);
    return best.spec.id;
  }

  /** P4-015 staging: wakes the sleeper `id` (or the first one). Returns his id, or null. */
  wakeSleeper(id?: string): string | null {
    for (const g of this.list.values()) if (g.sleeper && (!id || g.spec.id === id) && g.wakeSleeper()) return g.spec.id;
    return null;
  }

  /** P3-010: a camera saw the rat: the nearest human (on stage, not holding a catch, not ambient, not one who does no chores) goes to investigate the spot. Returns his id. */
  private callNearest(at: Vec3Tuple): string | null {
    let best: Guard | null = null;
    let bestD = Infinity;
    for (const g of this.list.values()) {
      // P3-030: an ambient walker never comes, nor a man who does no chores (the bagman keeps counting at his desk: his staff go).
      if (g.ambient || g.sleeper || g.actor.model.variant.noChores) continue;
      const i = g.info();
      if (i.away || i.caught) continue;
      const d = hypot2(g.pos, at);
      if (d < bestD) {
        bestD = d;
        best = g;
      }
    }
    if (!best) return null;
    best.called(at);
    return best.spec.id;
  }

  /** P3-010: one camera, or every camera. */
  camera(id: string): SecurityCamera | undefined {
    return this.cams.get(id)?.cam;
  }

  get cameras(): SecurityCamera[] {
    return [...this.cams.values()].map((c) => c.cam);
  }

  /** P3-010: read only state of every camera (or one). */
  cameraInfo(id?: string): CameraInfo[] {
    const out: CameraInfo[] = [];
    for (const { cam } of this.cams.values()) if (!id || cam.id === id) out.push(cam.info());
    return out;
  }

  /** P3-010: HUD eyes of the cameras that are on. */
  cameraEyes(): Array<{ id: string; state: string; meter: number; pos: Vec3Tuple; kind: 'camera' }> {
    const out: Array<{ id: string; state: string; meter: number; pos: Vec3Tuple; kind: 'camera' }> = [];
    for (const { cam } of this.cams.values()) {
      const e = cam.eye();
      if (e) out.push(e);
    }
    return out;
  }

  /**
   * P3-009: steel balls spilled at `at` (their middle) with a noise of `radius`: every human who hears it (masking ignored)
   * or sees the spot goes to sweep it up (`Guard.attendSpill`). Returns who goes and how each noticed.
   */
  spill(at: Vec3Tuple, radius: number): Array<{ id: string; how: 'heard' | 'seen' }> {
    const out: Array<{ id: string; how: 'heard' | 'seen' }> = [];
    for (const g of this.list.values()) {
      const how = g.attendSpill(at, radius, this.env);
      if (how) out.push({ id: g.spec.id, how });
    }
    return out;
  }

  /**
   * P4-007: a pepper puff (`PepperPuff`): every human standing in it who has not breathed it yet sneezes and is blind
   * `seconds`. Returns the ids peppered this step.
   */
  pepper(puff: { id: string; contains(feet: Vec3Tuple): boolean; touch(id: string): boolean }, seconds: number): string[] {
    const out: string[] = [];
    for (const g of this.list.values()) {
      if (!puff.contains(g.pos) || !puff.touch(g.spec.id)) continue;
      if (g.pepper(seconds, puff.id)) out.push(g.spec.id);
    }
    return out;
  }

  /**
   * P4-007: the firecracker went off at `at` (`radius` m, masking ignored): each human who hears it goes to look at the spot
   * or wakes (`Guard.hearBang`). Returns who heard it and what each did. P5-023: Ginko's rattle uses it too (`reason`
   * `rattle`, 6 m).
   */
  bang(at: Vec3Tuple, radius: number, reason = 'bang'): Array<{ id: string; did: 'look' | 'wake' | 'none'; dist: number }> {
    const out: Array<{ id: string; did: 'look' | 'wake' | 'none'; dist: number }> = [];
    for (const g of this.list.values()) {
      const h = g.hearBang(at, radius, reason);
      if (h) out.push({ id: g.spec.id, did: h.did, dist: Number(h.dist.toFixed(2)) });
    }
    return out;
  }

  /** A guard shouted: every other human within `COMBAT.callRadius` goes to investigate where the rat was. */
  private call(from: Guard, at: Vec3Tuple): void {
    for (const g of this.list.values()) {
      if (g === from || hypot2(g.pos, from.pos) > COMBAT.callRadius) continue;
      g.called(at);
    }
  }

  /**
   * Removes one guard (a mission that ends, a retry). Asked while the system is stepping (the catch event fails the mission from
   * inside the guard's own step) the removal waits for the end of the step: a disposed body must not be moved again (Rapier panics).
   */
  remove(id: string): boolean {
    const c = this.cams.get(id);
    if (c && this.stepping) {
      if (!this.pending.includes(id)) this.pending.push(id);
      return true;
    }
    if (c) {
      c.offGnaw();
      c.cam.dispose();
      this.cams.delete(id);
      return true;
    }
    const g = this.list.get(id);
    if (!g) return false;
    if (!this.stepping) this.trace?.remove(id);
    if (this.stepping) {
      if (!this.pending.includes(id)) this.pending.push(id);
      return true;
    }
    g.dispose();
    this.list.delete(id);
    return true;
  }

  /** P2-017 perception hook: the active dish buff's `detection_rate` (-0.15 fills every guard's sight meter 15 percent slower). */
  setDetectionRate(rate: number): void {
    this.detectionRate = rate;
    for (const g of this.list.values()) g.meter.detectionRate = rate;
  }

  private coneTint = 1;
  /** P2-025: the colour multiplier of every vision cone (and of those spawned later): 1 / the region's night exposure boost. */
  setConeTint(k: number): void {
    this.coneTint = k;
    for (const g of this.list.values()) g.cone.tint = k;
    for (const { cam } of this.cams.values()) cam.cone.tint = k;
  }

  /**
   * P7-294: the eyes of a counting man in the first moments of a look begun with the rat near him (`Guard.scanAttend`), or null:
   * the camera may turn a little to show him when he is off screen (never against look input, `CameraRig`).
   */
  scanAttend(): Vec3Tuple | null {
    for (const g of this.list.values()) {
      const at = g.scanAttend();
      if (at) return at;
    }
    return null;
  }

  /** Shows or hides the vision cones on the floor of every guard (and of those spawned later). */
  setConesVisible(on: boolean): void {
    this.cones = on;
    for (const g of this.list.values()) {
      g.cone.visible = on;
      // P7-294: the look cone is a stealth read too: it hides with the wedges (a cutscene shot).
      if (g.wash) g.wash.object.visible = on;
    }
    for (const { cam } of this.cams.values()) cam.cone.visible = on;
  }

  /** A mission tips guard `id` off: search these spots. */
  tipOff(id: string, spots: readonly Vec3Tuple[], maxSeconds?: number): boolean {
    return this.list.get(id)?.tipOff(spots, maxSeconds) ?? false;
  }

  /** P2-033: plays a staged act on guard `id` (null ends it); false when there is no such guard or he refuses. */
  act(id: string, a: GuardAct | null): boolean {
    return this.list.get(id)?.act(a) ?? false;
  }

  /** P2-034: gives guard `id` a seat he sits on while calm at home (null takes it away); false when there is no such guard. */
  sit(id: string, seat: GuardSeat | null): boolean {
    return this.list.get(id)?.sit(seat) ?? false;
  }

  /** P4-030: gives guard `id` a new route (`Guard.setRoute`); false when there is no such guard or he refuses. */
  route(id: string, route: readonly RoutePoint[], mode?: 'loop' | 'pingpong'): boolean {
    return this.list.get(id)?.setRoute(route, mode) ?? false;
  }

  get(id: string): Guard | undefined {
    return this.list.get(id);
  }

  /** P7-270: every guard's drawn root (a cutscene's staged humans warm their programs from these). */
  objects(): THREE.Object3D[] {
    return [...this.list.values()].map((g) => g.object);
  }

  get guards(): IterableIterator<Guard> {
    return this.list.values();
  }

  get count(): number {
    return this.list.size;
  }

  step(dt: number): void {
    const rec = this.trace?.step(dt, this.env) ?? null;
    this.stepping = true;
    try {
      for (const g of this.list.values()) g.step(dt, this.env);
      for (const { cam } of this.cams.values()) cam.step(dt, this.env);
    } finally {
      this.stepping = false;
      for (const id of this.pending.splice(0)) this.remove(id);
    }
    if (rec) rec.g = [...this.list.values()].map((g) => [g.spec.id, g.state, Math.round(g.meter.value * 1e4) / 1e4]);
  }

  sync(alpha: number): void {
    for (const g of this.list.values()) g.sync(alpha);
    for (const { cam } of this.cams.values()) cam.sync();
  }

  /** Read only state of every guard (or one), for `region('aiState')` and the autopilot. */
  info(id?: string): GuardInfo[] {
    const out: GuardInfo[] = [];
    for (const g of this.list.values()) if (!id || g.spec.id === id) out.push(g.info());
    return out;
  }

  /** Some guard is no longer calm: suspicious, investigating, searching or chasing. */
  onTheHunt(): boolean {
    for (const g of this.list.values()) if (g.state !== 'patrol' && g.state !== 'idle' && g.state !== 'return') return true;
    return false;
  }

  positions(): Vec3Tuple[] {
    return [...this.list.values()].map((g) => g.pos);
  }

  /**
   * P4-055: every human for the hide peek view: it frames the ones with senses (not `ambient` walkers), `alert` ones first,
   * and keeps its sight lines and its camera clear of all of them (`sitting`: a seated man's knees reach forward).
   */
  threats(): Array<{ pos: Vec3Tuple; yaw: number; alert: boolean; ambient: boolean; sitting: boolean }> {
    const out: Array<{ pos: Vec3Tuple; yaw: number; alert: boolean; ambient: boolean; sitting: boolean }> = [];
    for (const g of this.list.values()) {
      // A bike patrol off stage (between laps) is nowhere to be seen.
      if (g.bike?.ride.away) continue;
      out.push({ pos: g.pos, yaw: g.yaw, alert: g.state !== 'patrol' && g.state !== 'idle' && g.state !== 'return', ambient: g.ambient, sitting: g.sitting });
    }
    return out;
  }

  /**
   * P2-164: guard looks built ahead for this region (`buildGuardLook`, compiled with the connector's background compile); a
   * spawn whose key matches takes one instead of building its own. Ones never taken go with the system.
   */
  adoptLooks(looks: readonly GuardLook[]): void {
    for (const l of looks) {
      this.looks.get(l.key)?.dispose();
      this.looks.set(l.key, l);
    }
  }

  /** P2-164: how many adopted looks no spawn has taken yet (debug). */
  get waitingLooks(): number {
    return this.looks.size;
  }

  private readonly looks = new Map<string, GuardLook>();

  dispose(): void {
    this.traceOff?.();
    this.traceOff = null;
    this.trace = null;
    for (const g of this.list.values()) g.dispose();
    this.list.clear();
    for (const { cam, offGnaw } of this.cams.values()) {
      offGnaw();
      cam.dispose();
    }
    this.cams.clear();
    for (const l of this.looks.values()) l.dispose();
    this.looks.clear();
    this.carriers.dispose();
    this.offWork();
    this.bait?.dispose();
    this.bait = null;
  }
}
