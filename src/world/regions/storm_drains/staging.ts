import * as THREE from 'three';
import { rivalModel } from '../../../actors/dobu/rival';
import { RatAnimator, type RatModel } from '../../../actors/rat';
import { StagedGonzo, type GonzoPose } from './gonzo';
import { DIVE, GONZO, LANDING, WATER } from './layout';
import type { DrainWater } from './water';

/**
 * The storm drains' cutscene staging (P3-036, CH2_end): `BuiltRegion.cutsceneStage` args, all optional.
 *  - `gonzo`: null takes him away; else Gonzo in the water (`StagedGonzo`) at `x`, `z` (default gonzo_rise), `yaw`, `face`,
 *    `pose`, `look` (a world point; default the landing's lip), from `rise` up (or down) to `to` over `over` seconds (eased).
 *    A gonzo already staged keeps his pose and only moves (`rise` left out: from where he is).
 *  - `bubbles`: true, his bubbles at the spot while he is still under (rise 0); false stills the water there.
 *  - `dive`: true, the dive rings at dive_spot from now (or at `{x, z}`); false stills them.
 *  - `thief`: null takes him away; else the Dobu-kai thief (capsule in his teeth) runs from `from` to `to` (feet points) at
 *    `speed` m/s after `delay` s, then leaps off and drops into the water at `dive` ([x, z], default dive_spot) over `leap`
 *    seconds; he is gone under the water and its rings start where he went in.
 *  - `light`: the cutscene's chamber lights (P4-038), a level 0 to 1 (0 or null: off). A cold fill high under the grates
 *    lifts the brick walls and the landing, a cold rim from the culvert mouth edges the rats against the dark. Render only
 *    (`userData.noLight`: the light gem never sees them); they sit in the scene at 0 in play so the cutscene compiles no
 *    new program. Reset to 0 with the rest of the staging.
 * `instant` jumps to the end state (Gonzo at `to`, the thief already under).
 */
export interface GonzoStage {
  rise?: number;
  to?: number;
  over?: number;
  x?: number;
  z?: number;
  yaw?: number;
  face?: string;
  pose?: 'sit' | 'rear';
  look?: [number, number, number];
}

export interface ThiefStage {
  from: [number, number, number];
  to: [number, number, number];
  dive?: [number, number];
  speed?: number;
  delay?: number;
  leap?: number;
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const isNums = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && Number.isFinite(x));
const v3 = (v: unknown): [number, number, number] | undefined => (isNums(v, 3) ? [v[0] as number, v[1] as number, v[2] as number] : undefined);
const v2 = (v: unknown): [number, number] | undefined => (isNums(v, 2) ? [v[0] as number, v[1] as number] : undefined);
const smooth = (u: number): number => {
  const x = Math.min(1, Math.max(0, u));
  return x * x * (3 - 2 * x);
};

/** The thief's run and dive: drawn by the rival look, moved along a straight line and a drop, then gone under. */
class StagedThief {
  readonly model: RatModel;
  readonly anim: RatAnimator;
  private t0 = 0;
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly dive = new THREE.Vector3();
  private runSec = 1;
  private delay = 0;
  private leap = 0.4;
  private yaw = 0;
  private prevY = 0;
  under = false;

  constructor(parent: THREE.Object3D) {
    this.model = rivalModel('thief', 'capsule');
    this.anim = new RatAnimator(this.model, 71);
    this.anim.face.setPreset('smug', true);
    this.model.object.name = 'staged_thief';
    this.model.object.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.castShadow = false;
    });
    parent.add(this.model.object);
  }

  start(s: ThiefStage, t: number): void {
    this.t0 = t;
    this.from.set(...s.from);
    this.to.set(...s.to);
    const d = s.dive ?? [DIVE.x, DIVE.z];
    this.dive.set(d[0], WATER.y - 0.02, d[1]);
    const speed = Math.max(0.3, s.speed ?? 1.7);
    this.runSec = this.from.distanceTo(this.to) / speed;
    this.delay = Math.max(0, s.delay ?? 0);
    this.leap = Math.max(0.15, s.leap ?? 0.42);
    this.yaw = Math.atan2(this.to.x - this.from.x, this.to.z - this.from.z);
    this.under = false;
    const o = this.model.object;
    o.visible = true;
    o.position.copy(this.from);
    o.rotation.set(0, this.yaw, 0);
    this.prevY = o.position.y;
    this.anim.snap();
    for (let i = 0; i < 20; i++) this.anim.update(1 / 60, { speed: 0, forced: null });
  }

  /** Where he is at sim time t; true on the step he goes under (the rings start there). */
  step(t: number, dt: number): boolean {
    const o = this.model.object;
    if (this.under) return false;
    const local = t - this.t0 - this.delay;
    let speed = 0;
    let airborne = false;
    let vy = 0;
    if (local <= 0) o.position.copy(this.from);
    else if (local < this.runSec) {
      o.position.lerpVectors(this.from, this.to, local / this.runSec);
      speed = this.from.distanceTo(this.to) / this.runSec;
    } else {
      // The leap: up off the lip and down into the water, nose tipping down.
      const u = Math.min(1, (local - this.runSec) / this.leap);
      o.position.lerpVectors(this.to, this.dive, u);
      o.position.y = this.to.y + (this.dive.y - this.to.y) * u + 0.1 * Math.sin(Math.PI * Math.min(1, u * 1.15));
      airborne = true;
      speed = this.to.distanceTo(this.dive) / this.leap;
      vy = dt > 0 ? (o.position.y - this.prevY) / dt : 0;
      o.rotation.set(0.9 * smooth(u), this.yaw, 0, 'YXZ');
      if (u >= 1) {
        this.under = true;
        o.visible = false;
        return true;
      }
    }
    this.prevY = o.position.y;
    if (!airborne) o.rotation.set(0, this.yaw, 0);
    o.updateMatrixWorld(true);
    this.anim.update(dt, { speed, sprint: speed > 1.2, airborne, forced: null, life: airborne ? 0 : 1, vy, fall: airborne ? 30 : 0 });
    return false;
  }

  /** The end state: under the water. */
  finish(): void {
    this.under = true;
    this.model.object.visible = false;
  }

  info(): { pos: [number, number, number]; visible: boolean; under: boolean } {
    const p = this.model.object.position;
    return { pos: [p.x, p.y, p.z], visible: this.model.object.visible, under: this.under };
  }

  dispose(): void {
    this.model.object.removeFromParent();
    this.model.dispose();
  }
}

/** Gonzo, the thief and the water's rings for the CH2_end shots in the chamber (and the debug stage). */
/** The cutscene lights `light` drives, with their full strengths (cd) at level 1. */
export interface CutLight {
  light: THREE.PointLight | THREE.SpotLight;
  cd: number;
}

export class DrainStaging {
  gonzo: StagedGonzo | null = null;
  private lightLevel = 0;
  private thief: StagedThief | null = null;
  private tween: { from: number; to: number; t0: number; over: number } | null = null;
  private spot: { x: number; z: number } = { x: GONZO.x, z: GONZO.z };
  private t = 0;

  constructor(
    private readonly root: THREE.Object3D,
    private readonly water: DrainWater,
    private readonly cutLights: readonly CutLight[] = [],
  ) {
    this.setLight(0);
  }

  /** The cutscene lights' level (0 to 1); the lights stay in the scene (and drawn) at 0. */
  setLight(level: number): void {
    this.lightLevel = Math.min(1, Math.max(0, Number.isFinite(level) ? level : 0));
    for (const c of this.cutLights) c.light.intensity = c.cd * this.lightLevel;
  }

  /** Gonzo at a rise right now (the debug stage `drainStage`): a new pose. */
  placeGonzo(p: GonzoPose): void {
    this.gonzo ??= new StagedGonzo(this.root);
    this.gonzo.place(p);
    this.spot = { x: p.x, z: p.z };
    this.tween = null;
    this.water.rise(p.x, p.z, p.rise);
  }

  removeGonzo(): void {
    this.gonzo?.dispose();
    this.gonzo = null;
    this.tween = null;
    this.water.rise(0, 0, null);
  }

  stage(args: Record<string, unknown> | null, o: { instant?: boolean } = {}): void {
    if (args === null) {
      this.reset();
      return;
    }
    if ('gonzo' in args) {
      const g = args['gonzo'] as Record<string, unknown> | null;
      if (!g || typeof g !== 'object') this.removeGonzo();
      else this.stageGonzo(g, o.instant === true);
    }
    if ('light' in args) this.setLight(num(args['light']) ?? 0);
    if (args['bubbles'] === true) this.water.rise(this.spot.x, this.spot.z, 0);
    else if (args['bubbles'] === false && !this.gonzo) this.water.rise(0, 0, null);
    if (args['dive'] === true) this.water.dive(DIVE.x, DIVE.z, this.t);
    else if (args['dive'] === false) this.water.dive(0, 0, -10);
    else if (v2(args['dive'])) {
      const d = v2(args['dive']) as [number, number];
      this.water.dive(d[0], d[1], this.t);
    }
    if ('thief' in args) {
      const s = args['thief'] as Record<string, unknown> | null;
      const from = s ? v3(s['from']) : undefined;
      const to = s ? v3(s['to']) : undefined;
      if (!s || !from || !to) {
        this.thief?.dispose();
        this.thief = null;
      } else {
        this.thief ??= new StagedThief(this.root);
        const dive = v2(s['dive']);
        const speed = num(s['speed']);
        const delay = num(s['delay']);
        const leap = num(s['leap']);
        this.thief.start({ from, to, ...(dive ? { dive } : {}), ...(speed !== undefined ? { speed } : {}), ...(delay !== undefined ? { delay } : {}), ...(leap !== undefined ? { leap } : {}) }, this.t);
        if (o.instant) this.thief.finish();
      }
    }
  }

  private stageGonzo(g: Record<string, unknown>, instant: boolean): void {
    const to = num(g['to']);
    const over = num(g['over']) ?? 0;
    const start = num(g['rise']);
    const x = num(g['x']) ?? (this.gonzo ? this.spot.x : GONZO.x);
    const z = num(g['z']) ?? (this.gonzo ? this.spot.z : GONZO.z);
    const fresh = !this.gonzo || num(g['x']) !== undefined || num(g['z']) !== undefined || num(g['yaw']) !== undefined || typeof g['face'] === 'string' || typeof g['pose'] === 'string' || v3(g['look']) !== undefined;
    const from = start ?? this.gonzo?.info()?.rise ?? 0;
    if (fresh) {
      const pose = g['pose'] === 'rear' ? 'rear' : 'sit';
      const look = v3(g['look']) ?? ([0, LANDING.top + 0.08, LANDING.z0 + 0.15] as [number, number, number]);
      this.placeGonzo({ x, z, yaw: num(g['yaw']) ?? GONZO.yaw, rise: from, look, pose, ...(typeof g['face'] === 'string' ? { face: g['face'] } : {}) });
    }
    if (to === undefined) {
      this.gonzo?.setRise(from);
      this.water.rise(x, z, from);
      return;
    }
    if (instant || over <= 0) {
      this.tween = null;
      this.gonzo?.setRise(to);
      this.water.rise(x, z, to);
      return;
    }
    this.tween = { from, to, t0: this.t, over };
  }

  /** Per region update (sim time): the rise, the thief's run, the animators. */
  update(t: number, dt: number): void {
    this.t = t;
    const tw = this.tween;
    if (tw && this.gonzo) {
      const u = (t - tw.t0) / tw.over;
      const r = tw.from + (tw.to - tw.from) * smooth(u);
      this.gonzo.setRise(r);
      this.water.rise(this.spot.x, this.spot.z, r);
      if (u >= 1) this.tween = null;
    }
    this.gonzo?.step(dt);
    if (this.thief?.step(t, dt)) {
      const p = this.thief.info().pos;
      this.water.dive(p[0], p[2], t);
    }
  }

  info(): Record<string, unknown> {
    return { gonzo: this.gonzo?.info() ?? null, thief: this.thief?.info() ?? null, rising: this.tween !== null, light: this.lightLevel };
  }

  reset(): void {
    this.removeGonzo();
    this.thief?.dispose();
    this.thief = null;
    this.water.dive(0, 0, -10);
    this.setLight(0);
  }

  dispose(): void {
    this.reset();
  }
}
