import * as THREE from 'three';
import type { EventBus, GameEvents, Vec3Tuple } from '../core/events';
import { skipInReflections } from '../render/puddle';
import type { GnawKind } from '../systems/gnaw';
import { gnawSetOf } from '../systems/gnawSets';
import { clearOfFace, faceFade, faceGap, faceRadiusOf, FX, FX_KIND, FX_KIND_NAMES, FxPool, fxAlpha, fxSize, gnawChips, shakeSpray, gnawFibres, gnawSnapBurst, gnawSparks, slabCrash, hitSpark, landDust, pickupSparkle, skidScuff, swimWake, waterSplash, type FxQuality, type FxSpawn } from './fxKit';
import { FxMesh } from './fxMesh';

/**
 * P5-055 the gameplay VFX kit's system (feel audit 2026-10-30 item 4, P7-086 folded in): listens to the bus (landings,
 * water entry and swimming, gnaw pulses, hits, skids, pickups), spawns the kit's recipes into one pool on the sim step and
 * writes the one instanced mesh each render frame, keeping every particle off Haru's face. Purely visual: it never emits,
 * never touches physics, AI or timing. Reduced motion drops every burst (the sounds stay); the no flashing setting turns
 * the hit spark into a dim star with no flecks.
 */

export interface FxPlayerView {
  pos: Vec3Tuple;
  yaw: number;
  mode: string;
  grounded: boolean;
  swim: { surface: number } | null;
}

export interface GameplayFxDeps {
  bus: EventBus<GameEvents>;
  scene(): THREE.Scene;
  camera(): THREE.PerspectiveCamera;
  quality(): FxQuality;
  reducedMotion(): boolean;
  /** The no flashing setting is on (the "Lightning flashes" toggle off). */
  calm(): boolean;
  exposure(): number;
  bufferHeight(): number;
  now(): number;
  player(): FxPlayerView | null;
  /** The player's skinned body (its eyes socket is the face the effects keep off). */
  playerBody(): THREE.SkinnedMesh | null;
}

interface Burst {
  recipe: string;
  t: number;
  pos: Vec3Tuple;
  n: number;
}

const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const _cam = new THREE.Vector3();
const _face = new THREE.Vector3();

/** How often a swimming rat leaves a wake ring (s of swimming at speed). */
const WAKE_EVERY = 0.32;

export class GameplayFx {
  readonly pool = new FxPool(FX.pool);
  readonly view = new FxMesh(FX.pool);
  private readonly deps: GameplayFxDeps;
  private readonly offs: Array<() => void> = [];
  private seed = 1;
  private scene: THREE.Scene | null = null;
  private unskip: (() => void) | null = null;
  /** Debug override of reduced motion (null: the media query). */
  reducedPin: boolean | null = null;
  private skipped = 0;
  private readonly bursts: Burst[] = [];
  private peakY: number | null = null;
  private swimming = false;
  private splashDue = false;
  private wakeT = 0;
  private lastSwim: Vec3Tuple | null = null;
  private eyes: { body: THREE.SkinnedMesh; socket: THREE.Object3D | null } | null = null;
  /** Face rule stats: drawn particles touching the face's disc (must stay 0), sparks moved clear of it, particles faded. */
  readonly face = { touching: 0, moved: 0, faded: 0, frames: 0 };
  private faceNow: { pos: Vec3Tuple; r: number } | null = null;

  constructor(deps: GameplayFxDeps) {
    this.deps = deps;
    this.unskip = skipInReflections(this.view.mesh);
    const b = deps.bus;
    this.offs.push(
      b.on('region:loaded', () => {
        this.pool.clear();
        this.peakY = null;
        this.swimming = false;
        this.splashDue = false;
        this.lastSwim = null;
        this.view.warm = 2;
        // P7-448: the old rat's body (and through it the old player and the region it was built for) is not kept alive.
        this.eyes = null;
      }),
      b.on('player:land', (e) => {
        this.burst('land', e.pos, (k, s) => landDust(e.pos, e.height, e.surface ?? 'tile', e.wet === true, k, s));
      }),
      b.on('player:swim', (e) => {
        if (e.swimming) this.splashDue = true;
      }),
      b.on('player:idle', (e) => {
        if (e.act === 'shake' && e.phase === 'spray') this.burst('shake', e.pos, (k, s) => shakeSpray(e.pos, e.yaw ?? 0, k, s));
      }),
      b.on('gnaw:progress', (e) => {
        if (!e.pos) return;
        const feet = this.deps.player()?.pos;
        const at = e.pos;
        const kind = (e.kind ?? 'rope') as GnawKind;
        const floor = feet ? feet[1] : at[1] - 0.03;
        // P6-051: what flies comes from the chew set: fibres, sparks and chips, or splinters.
        const fx = gnawSetOf(kind).fx;
        this.burst('gnaw', at, (k, s) => (fx === 'fibres' ? gnawFibres(at, kind, floor, k, s) : fx === 'sparks' ? gnawSparks(at, kind, floor, k, s, this.deps.calm()) : gnawChips(at, kind, floor, k, s)));
      }),
      b.on('gnaw:done', (e) => {
        const at = e.pos;
        if (!at) return;
        const feet = this.deps.player()?.pos;
        this.burst('gnaw_snap', at, (k, s) => gnawSnapBurst(at, e.kind ?? 'rope', feet ? feet[1] : at[1] - 0.03, k, s, this.deps.calm()));
      }),
      b.on('fight:hit', (e) => {
        if (e.by !== 'haru' || !(e.landed || e.blocked)) return;
        const at = this.sparkPoint(e.pos);
        this.burst('hit', at, (k, s) => hitSpark(at, { finisher: e.finisher === true, blocked: e.blocked === true, lunge: e.kind === 'lunge', calm: this.deps.calm() }, k, s));
      }),
      b.on('player:hurt', (e) => {
        if (!/^(bite|lunge|pounce|swipe|gonzo|debris)/.test(e.source)) return;
        const p = this.deps.player();
        if (!p) return;
        const from = e.pos;
        const dx = from[0] - p.pos[0];
        const dz = from[2] - p.pos[2];
        const l = Math.hypot(dx, dz) || 1;
        const at = this.sparkPoint([p.pos[0] + (dx / l) * 0.06, p.pos[1] + 0.045, p.pos[2] + (dz / l) * 0.06]);
        this.burst('hurt', at, (k, s) => hitSpark(at, { calm: this.deps.calm() }, k, s));
      }),
      // P6-023: a blocked piece of debris bursts into dust where it stopped.
      b.on('debris:event', (e) => {
        if (e.what !== 'crash') return;
        const at: Vec3Tuple = [e.pos[0], e.pos[1] - 0.05, e.pos[2]];
        this.burst('debris', at, (k, s) => landDust(at, 1.6, 'concrete', false, k, s));
      }),
      // P6-029: the Kurosawa roof: sparks off the letter's foot as it works loose, the crash's dust and glass along its edge.
      b.on('roof:hazard', (e) => {
        const spots = e.data['spots'] as readonly Vec3Tuple[] | undefined;
        if (!spots) return;
        for (const at of spots) {
          if (e.type === 'creak_jolt') this.burst('roof_sparks', at, (k, s) => gnawSnapBurst(at, 'wire', at[1] - 0.2, k, s, this.deps.calm()));
          else if (e.type === 'down') this.burst('roof_crash', at, (k, s) => slabCrash(at, k, s));
        }
      }),
      b.on('player:shield', (e) => {
        if (e.phase !== 'block' && e.phase !== 'perfect') return;
        const p = this.deps.player();
        if (!p) return;
        const f = [Math.sin(p.yaw), Math.cos(p.yaw)] as const;
        const at = this.sparkPoint([p.pos[0] + f[0] * 0.08, p.pos[1] + 0.05, p.pos[2] + f[1] * 0.08]);
        this.burst('block', at, (k, s) => hitSpark(at, { blocked: true, calm: this.deps.calm() }, k, s));
      }),
      b.on('noise:emit', (e) => {
        if (e.source !== 'player' || e.kind !== 'skid') return;
        this.burst('skid', e.pos, (k, s) => skidScuff(e.pos, e.surface ?? 'tile', k, s));
      }),
      b.on('cheese:collect', (e) => {
        const at = e.pos ?? this.deps.player()?.pos;
        if (at) this.burst('cheese', at, (k, s) => pickupSparkle(at, true, k, s));
      }),
      b.on('item:pickup', (e) => {
        if (!e.itemId || !e.pos) return;
        const at = e.pos;
        this.burst('item', at, (k, s) => pickupSparkle(at, false, k, s));
      }),
    );
  }

  get reduced(): boolean {
    return this.reducedPin ?? this.deps.reducedMotion();
  }

  private burst(recipe: string, pos: Vec3Tuple, make: (k: number, seed: number) => FxSpawn[]): void {
    if (this.reduced) {
      this.skipped++;
      return;
    }
    const q = this.deps.quality();
    const list = make(FX.countScale[q], this.seed++);
    this.pool.spawnAll(list);
    if (list.length > 0) {
      this.bursts.push({ recipe, t: r3(this.deps.now()), pos: [r3(pos[0]), r3(pos[1]), r3(pos[2])], n: list.length });
      if (this.bursts.length > 24) this.bursts.shift();
    }
  }

  /** A spark's place: the contact, moved around the camera just clear of Haru's face when it would sit on it. */
  private sparkPoint(at: Vec3Tuple): Vec3Tuple {
    const face = this.facePos();
    if (!face) return at;
    const cam = this.deps.camera().getWorldPosition(_cam);
    // The biggest star's judged radius (a finisher's 0.08 m star, faceRadiusOf).
    const moved = clearOfFace([cam.x, cam.y, cam.z], face.pos, face.r, at, faceRadiusOf(FX_KIND.star, 0.08));
    if (moved !== at) this.face.moved++;
    return moved;
  }

  private facePos(): { pos: Vec3Tuple; r: number } | null {
    const body = this.deps.playerBody();
    if (!body) return null;
    if (!this.eyes || this.eyes.body !== body) {
      let root: THREE.Object3D = body;
      while (root.parent && !(root.parent as THREE.Scene).isScene) root = root.parent;
      this.eyes = { body, socket: root.getObjectByName('socket:eyes') ?? null };
    }
    const s = this.eyes.socket;
    if (!s || !body.visible) return null;
    let o: THREE.Object3D | null = s;
    while (o) {
      if (!o.visible) return null;
      o = o.parent;
    }
    s.getWorldPosition(_face);
    return { pos: [_face.x, _face.y, _face.z], r: FX.faceR };
  }

  /** Sim step: the swim splash and wake (from the player's state), then the pool moves on. */
  step(dt: number): void {
    const p = this.deps.player();
    if (p) {
      const air = p.mode === 'air';
      if (air) this.peakY = Math.max(this.peakY ?? p.pos[1], p.pos[1]);
      if (p.swim) {
        if (this.splashDue || !this.swimming) {
          const fall = this.peakY !== null ? Math.max(0, this.peakY - p.swim.surface) : 0;
          const at: Vec3Tuple = [p.pos[0], p.swim.surface, p.pos[2]];
          this.burst('splash', at, (k, s) => waterSplash(at, fall, k, s));
          this.wakeT = 0;
        } else if (this.lastSwim) {
          const v = Math.hypot(p.pos[0] - this.lastSwim[0], p.pos[2] - this.lastSwim[2]) / Math.max(1e-6, dt);
          if (v > 0.08) this.wakeT += dt;
          if (this.wakeT >= WAKE_EVERY) {
            this.wakeT = 0;
            const at: Vec3Tuple = [p.pos[0] - Math.sin(p.yaw) * 0.07, p.swim.surface, p.pos[2] - Math.cos(p.yaw) * 0.07];
            this.burst('wake', at, () => swimWake(at));
          }
        }
        this.lastSwim = [...p.pos];
        this.peakY = null;
      } else this.lastSwim = null;
      if (!air && !p.swim) this.peakY = null;
      this.swimming = p.swim !== null;
    }
    this.splashDue = false;
    this.pool.setCap(FX.caps[this.deps.quality()]);
    this.pool.step(dt);
  }

  /** Render frame (after the camera is posed): the mesh in the current scene, the face rule, the instances. */
  frame(): void {
    const scene = this.deps.scene();
    if (scene !== this.scene) {
      this.scene = scene;
      scene.add(this.view.mesh);
      this.view.warm = Math.max(this.view.warm, 2);
    }
    const cam3 = this.deps.camera();
    const cam = cam3.getWorldPosition(_cam);
    const c: Vec3Tuple = [cam.x, cam.y, cam.z];
    const face = this.pool.live > 0 ? this.facePos() : null;
    this.faceNow = face;
    if (face) this.face.frames++;
    for (let i = 0; i < this.pool.cap; i++) {
      const p = this.pool.particles[i];
      if (!p || p.age >= p.life) continue;
      if (!face) {
        p.faceMul = 1;
        continue;
      }
      const pr = fxSize(p);
      let gap: number;
      if (p.kind === FX_KIND.ring) {
        // A ring is a thin line on the water: judge points along it (its line is about a tenth of its radius wide).
        gap = Number.POSITIVE_INFINITY;
        for (let j = 0; j < 12; j++) {
          const a = (j / 12) * Math.PI * 2;
          const q: Vec3Tuple = [p.x + Math.cos(a) * pr * 0.93, p.y, p.z + Math.sin(a) * pr * 0.93];
          gap = Math.min(gap, faceGap(c, face.pos, face.r, q, pr * 0.1));
        }
        p.faceMul = faceFade(gap, pr * 0.1, Math.hypot(p.x - c[0], p.y - c[1], p.z - c[2]));
      } else {
        const fr = faceRadiusOf(p.kind, pr);
        gap = faceGap(c, face.pos, face.r, [p.x, p.y, p.z], fr);
        p.faceMul = faceFade(gap, fr, Math.hypot(p.x - c[0], p.y - c[1], p.z - c[2]));
      }
      if (p.faceMul < 1) this.face.faded++;
      if (gap < 0 && fxAlpha(p) * p.faceMul > 0.02) this.face.touching++;
    }
    const px = this.deps.bufferHeight() / (2 * Math.tan(THREE.MathUtils.degToRad(cam3.fov) / 2));
    this.view.write(this.pool, this.deps.exposure(), px);
  }

  /** Debug probe (`debug.fx(cmd, args)`): `state`, `reduced` ({on: true | false | null}), `clear`, `resetFace`. */
  command(cmd: string, args: Record<string, unknown> = {}): unknown {
    if (cmd === 'reduced') {
      this.reducedPin = typeof args['on'] === 'boolean' ? args['on'] : null;
      return this.reduced;
    }
    if (cmd === 'clear') {
      this.pool.clear();
      this.bursts.length = 0;
      return true;
    }
    if (cmd === 'resetFace') {
      Object.assign(this.face, { touching: 0, moved: 0, faded: 0, frames: 0 });
      return true;
    }
    if (cmd !== 'state') throw new Error(`unknown fx command: ${cmd} (state, reduced, clear, resetFace)`);
    const live = this.pool.particles.slice(0, this.pool.cap).filter((p) => p.age < p.life);
    return {
      reduced: this.reduced,
      calm: this.deps.calm(),
      quality: this.deps.quality(),
      cap: this.pool.cap,
      live: live.length,
      drawn: this.view.drawn,
      visible: this.view.mesh.visible,
      inScene: this.view.mesh.parent === this.scene && this.scene !== null,
      spawned: this.pool.spawned,
      replaced: this.pool.replaced,
      skipped: this.skipped,
      bursts: this.bursts.map((b) => ({ ...b })),
      face: this.faceNow ? { pos: this.faceNow.pos.map(r3), r: this.faceNow.r } : null,
      faceStats: { ...this.face },
      particles: live.map((p) => ({ kind: FX_KIND_NAMES[p.kind] ?? '?', pos: [r3(p.x), r3(p.y), r3(p.z)], size: r3(fxSize(p)), alpha: r3(fxAlpha(p) * p.faceMul), add: p.add, age: r3(p.age), life: r3(p.life) })),
    };
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.unskip?.();
    this.view.dispose();
  }
}
