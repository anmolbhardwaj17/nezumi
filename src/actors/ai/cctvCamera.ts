import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { Gnawable } from '../../systems/gnaw';
import { lightMotionCalm } from '../../render/lightMotion';
import { CCTV, cableLayout, cctvAiState, ledHz, ledLevel, panToward, servoToward, sweepOffset, sweepResting, type CableLayout, type CctvState, type SweepShape } from './cctv';
import { buildCctvModel, type CctvModel } from './cctvModel';
import { ConeView } from './coneView';
import { DetectionMeter } from './detection';
import type { GuardEnv } from './guard';
import { hypot2 } from './math';
import { perceive, sighted, type Perception } from './perception';
import type { ResolvedCamera } from './spawn';
import { ARCHETYPES, GAZE_BAND, NOTICE_FLOOR, type ArchetypeTuning } from './tuning';

const DEG = Math.PI / 180;

/** Read only snapshot of a camera (`region('cctv')`, the HUD eye, scripts). */
export interface CameraInfo {
  id: string;
  kind: 'camera';
  /** The pan joint (world). */
  pos: Vec3Tuple;
  state: CctvState;
  meter: number;
  /** Base heading, the pan offset from it (degrees) and the world yaw the lens points along now. */
  baseYaw: number;
  panDeg: number;
  yaw: number;
  /** Sweeping (calm) or following the rat. */
  mode: 'sweep' | 'track' | 'off';
  sees: boolean;
  zone: Perception['zone'];
  blind: Perception['reason'] | 'off';
  rate: number;
  lastKnown: Vec3Tuple | null;
  cone: { half: number; range: number; eye: number; blind: number };
  led: { level: number; hz: number; calm: boolean };
  cable: { id: string; bite: Vec3Tuple; progress: number; cut: boolean };
  seenFirst: boolean;
  passed: boolean;
  /** Times it called a human, and who it called last. */
  calls: number;
  calledLast: string | null;
  /** Times it went alert. */
  alerts: number;
  age: number;
  sweepT: number;
}

/** Who a camera can call: the guard system finds the nearest human to the spot and sends him there. */
export type CameraCall = (cam: SecurityCamera, at: Vec3Tuple) => string | null;

/**
 * P3-010: one CCTV camera. Each fixed step: sweep (or follow the rat once the meter moves), perceive the rat with the human
 * rules (`perceive`, the `cctv` row, its gaze band, the 10 Hz light sample, the lens to rat ray), fill the meter, and on a
 * fresh alert call the nearest human to the spot. Bus events: `ai:camera` (state, seen_first, spotted, call, gnaw_start,
 * off, passed) and the M11 dialogue's `mission:event` types camera_seen_first, camera_spotted, camera_gnaw_start,
 * camera_off and camera_passed. No `ai:state`: a camera has no voice (barks) and no brain.
 */
export class SecurityCamera {
  readonly model: CctvModel;
  readonly cone: ConeView;
  readonly meter: DetectionMeter;
  readonly gnawable: Gnawable;
  readonly layout: CableLayout;
  readonly tuning: ArchetypeTuning;
  /** The floor point under the lens: the observer's feet (the eye is the lens, `tuning.eyeHeight` up). */
  readonly base: Vec3Tuple;
  /** Set by the guard system: call the nearest human. */
  onCall: CameraCall | null = null;
  private readonly sweep: SweepShape;
  private readonly offs: Array<() => void> = [];
  private stateNow: CctvState = 'unaware';
  private pan: number;
  private sweepT: number;
  private age = 0;
  private perception: Perception | null = null;
  private gnawProgress = 0;
  private seenFirst = false;
  private passed = false;
  private everAlert = false;
  private calls = 0;
  private calledLast: string | null = null;
  private alerts = 0;
  private sinceCall = 0;
  private wasResting = false;
  private ledNow = 1;

  constructor(readonly spec: ResolvedCamera, private readonly bus: EventBus<GameEvents>) {
    const eye = spec.pos[1] - spec.floorY;
    this.tuning = { ...ARCHETYPES.cctv, eyeHeight: eye, ...spec.overrides };
    this.base = [spec.pos[0], spec.floorY, spec.pos[2]];
    this.sweep = { amp: spec.sweepDeg * DEG, period: spec.period, dwell: spec.dwell };
    this.sweepT = spec.phase;
    this.pan = sweepOffset(this.sweepT, this.sweep);
    this.meter = new DetectionMeter('cctv', this.tuning);
    this.layout = cableLayout(spec.pos, spec.baseYaw, spec.floorY, { wallGap: spec.wallGap, side: spec.cable.side, run: spec.cable.run });
    this.model = buildCctvModel(spec.pos, spec.baseYaw, this.layout, { wallGap: spec.wallGap, ...(spec.shadows === false ? { shadows: false } : {}) });
    this.model.object.name = `cctv:${spec.id}`;
    this.cone = new ConeView(this.tuning);
    this.cone.object.name = `cctv_cone:${spec.id}`;
    this.cone.place(this.base[0], this.base[1], this.base[2]);
    const cableId = `${spec.id}_cable`;
    this.gnawable = { id: cableId, kind: 'wire', prompt: 'Bite the camera cable', pos: this.layout.bite, time: spec.cable.time, reach: CCTV.gnawReach, onDone: () => this.turnOff('gnawed') };
    this.offs.push(
      bus.on('gnaw:progress', (e) => {
        if (e.id !== cableId || this.stateNow === 'off') return;
        if (this.gnawProgress <= 0 && e.progress > 0) this.event('gnaw_start', 'camera_gnaw_start');
        this.gnawProgress = e.progress;
      }),
      bus.on('gnaw:done', (e) => {
        if (e.id === cableId) this.turnOff('gnawed');
        // P5-017: the shared feed cable (the koban camera room's) blinds every camera on it.
        else if (spec.feed && e.id === spec.feed) this.turnOff('feed');
      }),
    );
    this.applyPan();
    this.model.setLed(ledLevel(0, 'unaware', false));
    // P3-030: cut earlier in the run (a checkpoint restart after the gnaw): dark and dead from the start, silently.
    if (spec.cut) {
      this.stateNow = 'off';
      this.gnawProgress = 1;
      this.model.setCut(true);
      this.model.setLed(0);
      this.ledNow = 0;
      this.cone.setSuppressed(true);
    }
  }

  get id(): string {
    return this.spec.id;
  }

  get state(): CctvState {
    return this.stateNow;
  }

  /** The world yaw the lens points along now. */
  get yaw(): number {
    return this.spec.baseYaw + this.pan;
  }

  get pos(): Vec3Tuple {
    return this.spec.pos;
  }

  get off(): boolean {
    return this.stateNow === 'off';
  }

  private event(phase: GameEvents['ai:camera']['phase'], mission: string | null, extra: Partial<GameEvents['ai:camera']> = {}): void {
    this.bus.emit('ai:camera', { id: this.spec.id, phase, ...extra });
    if (mission) this.bus.emit('mission:event', { type: mission, data: { by: this.spec.id, ...(extra.pos ? { pos: extra.pos } : {}) } });
  }

  /**
   * Cuts it off for good (the cable was gnawed through, its shared feed cable was, or a mission switches it off). P6-018: `fogged`:
   * the sprinklers fogged its lens: the same dark camera with no cone, and the fog on the glass.
   */
  turnOff(reason: 'gnawed' | 'feed' | 'mission' | 'fogged' = 'mission'): void {
    if (this.stateNow === 'off') return;
    const from = this.stateNow;
    this.stateNow = 'off';
    this.meter.reset();
    this.perception = null;
    this.gnawProgress = reason === 'gnawed' ? 1 : this.gnawProgress;
    this.model.setCut(reason === 'gnawed');
    if (reason === 'fogged') this.model.setFogged(true);
    this.model.setLed(0);
    this.ledNow = 0;
    this.cone.setSuppressed(true);
    this.bus.emit('ai:camera', { id: this.spec.id, phase: 'state', from, to: 'off', reason });
    this.event('off', 'camera_off', { reason });
    // A feed cut sparks where the feed was bitten (the region's own sound), not at each camera.
    if (reason !== 'feed' && reason !== 'fogged') this.bus.emit('sfx:play', { id: 'sfx_cable_gnaw_spark', pos: [this.layout.bite[0], this.layout.bite[1] + 0.03, this.layout.bite[2]] });
  }

  /** Staging (stills, scripts): puts the sweep clock at `t` and the pan right on it. */
  setSweepClock(t: number): void {
    this.sweepT = t;
    if (this.stateNow === 'unaware') this.pan = sweepOffset(t, this.sweep);
    this.applyPan();
  }

  step(dt: number, env: GuardEnv): void {
    this.age += dt;
    if (this.stateNow === 'off') return;
    const pv = env.player();
    // ---- See.
    let sight: { rate: number; pos: Vec3Tuple } | null = null;
    this.perception = null;
    if (pv) {
      const per = perceive(
        { archetype: 'cctv', pos: this.base, yaw: this.yaw, tuning: this.tuning, band: GAZE_BAND.cctv },
        { pos: pv.pos, movement: pv.movement, hidden: pv.hidden, scale: pv.scale, reared: pv.reared === true },
        { light: env.light(), occluded: env.occluded, ...(env.smoke ? { smoke: env.smoke } : {}) },
      );
      this.perception = per;
      if (per.rate >= NOTICE_FLOOR) sight = { rate: per.rate, pos: [pv.pos[0], pv.pos[1], pv.pos[2]] };
      // The rat first gets a look at the camera: near and a clear line from the lens.
      if (!this.seenFirst && hypot2(pv.pos, this.spec.pos) <= CCTV.seenFirstRange && !env.occluded(this.spec.pos, [pv.pos[0], pv.pos[1] + 0.06, pv.pos[2]])) {
        this.seenFirst = true;
        this.event('seen_first', 'camera_seen_first', { pos: [pv.pos[0], pv.pos[1], pv.pos[2]] });
      }
      const pz = this.spec.passed;
      if (pz && !this.passed && !this.everAlert && hypot2(pv.pos, pz.at) <= pz.radius && Math.abs(pv.pos[1] - pz.at[1]) < 0.5) {
        this.passed = true;
        this.event('passed', 'camera_passed', { pos: [pv.pos[0], pv.pos[1], pv.pos[2]] });
      }
    }
    const before = this.stateNow;
    this.meter.update(dt, sight);
    const next = this.meter.state;
    if (next !== before) {
      this.stateNow = next;
      this.bus.emit('ai:camera', { id: this.spec.id, phase: 'state', from: before, to: next, reason: sight ? 'seen' : 'calmed' });
      if (next === 'alert') {
        this.alerts++;
        this.everAlert = true;
        const at = this.meter.lastKnown ?? (pv ? pv.pos : this.base);
        this.event('spotted', 'camera_spotted', { pos: [at[0], at[1], at[2]] });
        this.bus.emit('sfx:play', { id: 'sfx_stinger_detected', pos: this.spec.pos });
        this.call(at);
      }
    }
    // While alert and still seeing it: call again now and then with the newest spot.
    if (this.stateNow === 'alert') {
      this.sinceCall += dt;
      if (sight && this.sinceCall >= CCTV.callEvery) this.call(sight.pos);
    }
    // ---- Turn: sweep while calm, follow the rat once the meter moves.
    const maxStep = CCTV.servoDegPerSec * DEG * dt;
    const lk = this.meter.lastKnown;
    if (this.stateNow !== 'unaware' && lk) {
      const lim = CCTV.trackLimitDeg * DEG;
      const want = Math.max(-lim, Math.min(lim, panToward(this.base, this.spec.baseYaw, lk)));
      this.pan = servoToward(this.pan, want, maxStep);
      this.wasResting = false;
    } else {
      this.sweepT += dt;
      this.pan = servoToward(this.pan, sweepOffset(this.sweepT, this.sweep), maxStep);
      const resting = sweepResting(this.sweepT, this.sweep);
      if (this.wasResting && !resting) this.bus.emit('sfx:play', { id: 'sfx_cctv_servo_sweep', pos: this.spec.pos, gain: 0.5 });
      this.wasResting = resting;
    }
    this.cone.step(this.base, this.yaw, cctvAiState(this.stateNow), env.occluded, GAZE_BAND.cctv.down);
  }

  private call(at: Vec3Tuple): void {
    this.sinceCall = 0;
    const who = this.onCall?.(this, at) ?? null;
    this.calls++;
    this.calledLast = who;
    this.event('call', null, { pos: [at[0], at[1], at[2]], ...(who ? { by: who } : {}) });
  }

  private applyPan(): void {
    this.model.pan.rotation.y = this.yaw;
  }

  /** Render frame: pan the head, light the LED (sim clock, so stills match run to run). */
  sync(): void {
    this.applyPan();
    const calm = lightMotionCalm.force ?? lightMotionCalm.on;
    this.ledNow = ledLevel(this.age, this.stateNow, calm);
    this.model.setLed(this.ledNow);
  }

  info(): CameraInfo {
    const p = this.perception;
    const calm = lightMotionCalm.force ?? lightMotionCalm.on;
    const r3 = (n: number): number => Number(n.toFixed(3));
    return {
      id: this.spec.id,
      kind: 'camera',
      pos: [...this.spec.pos],
      state: this.stateNow,
      meter: r3(this.meter.value),
      baseYaw: r3(this.spec.baseYaw),
      panDeg: Number(((this.pan * 180) / Math.PI).toFixed(1)),
      yaw: r3(this.yaw),
      mode: this.stateNow === 'off' ? 'off' : this.stateNow === 'unaware' ? 'sweep' : 'track',
      sees: !!p && sighted(p) && p.rate >= NOTICE_FLOOR,
      zone: p?.zone ?? 'none',
      blind: this.stateNow === 'off' ? 'off' : (p?.reason ?? 'out_of_range'),
      rate: r3(p?.rate ?? 0),
      lastKnown: this.meter.lastKnown ? [...this.meter.lastKnown] : null,
      cone: { half: this.tuning.visionHalfAngleDeg, range: this.tuning.visionRange, eye: r3(this.tuning.eyeHeight), blind: r3((this.tuning.eyeHeight - 0.07) / Math.tan(GAZE_BAND.cctv.down * DEG)) },
      led: { level: r3(this.ledNow), hz: ledHz(this.stateNow, calm), calm },
      cable: { id: this.gnawable.id, bite: [...this.layout.bite], progress: r3(this.gnawProgress), cut: this.stateNow === 'off' && this.gnawProgress >= 1 },
      seenFirst: this.seenFirst,
      passed: this.passed,
      calls: this.calls,
      calledLast: this.calledLast,
      alerts: this.alerts,
      age: r3(this.age),
      sweepT: r3(this.sweepT),
    };
  }

  /** HUD eye source: the lens, the guard state names the eyes read. No eye once it is off. */
  eye(): { id: string; state: string; meter: number; pos: Vec3Tuple; kind: 'camera' } | null {
    if (this.stateNow === 'off') return null;
    return { id: this.spec.id, state: cctvAiState(this.stateNow), meter: this.meter.value, pos: this.spec.pos, kind: 'camera' };
  }

  dispose(): void {
    for (const off of this.offs.splice(0)) off();
    this.model.dispose();
    this.cone.dispose();
  }
}
