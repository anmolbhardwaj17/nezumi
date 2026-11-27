import * as THREE from 'three';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { AnchorLookup, CrowSpawn } from '../ai/spawn';
import { CrowBrain, type CrowEvent, type CrowMode, type CrowSense } from './crowBrain';
import { CrowModel } from './crowModel';
import { flightPose, KarasuIdle, type KarasuIdleKind } from './crowPose';
import { CrowShadow } from './crowShadow';
import { CROW, crowSwoopDebug } from './tuning';

/**
 * The region's crows (P4-006, `ActorSpawn` kind `crow`): rooftop crows (a `CrowBrain` each, the model, the ground shadow
 * and its dive telegraph) and perched NPC crows (Karasu: idles, no AI). Stepped by the region runtime after the rat's step
 * (they read where it is now); a strike goes back to the runtime (`CrowEnv.onHit`: the pip through the damage API, the
 * knockback and the dropped carry). Events: `ai:crow` (lock, lost, dive, aim, hit, miss, roost, wake) and the M22
 * `mission:event` types crow_shadow (a dive starts), crow_dodged, crow_cover, crow_hit.
 */
export interface CrowRatView {
  pos: Vec3Tuple;
  hidden: boolean;
  squeezed: boolean;
  dodging: boolean;
  knockedOut: boolean;
  /** P4-027: on a balance line (a cable, a pipe): the only place a rat can stand over a street gap. */
  onLine?: boolean;
}

export interface CrowEnv {
  rat(): CrowRatView | null;
  /** Something solid within `h` m over the feet (cover from the sky). */
  covered(feet: Vec3Tuple, h: number): boolean;
  /** A wall between the crow and the rat. */
  blocked(from: Vec3Tuple, to: Vec3Tuple): boolean;
  /** The floor's height under (x, z) looking down from `fromY` (null: nothing under it). */
  floorAt(x: number, z: number, fromY: number): number | null;
  night(): boolean;
  /** P7-437: true while the rat must not be seen (a cutscene plays): as within Karasu's refuge. */
  hold?(): boolean;
  /** P7-437: the player camera's flat forward (unit x, z), or null: a lock lines its stoop up in front of the lens. */
  view?(): [number, number] | null;
  /** A strike landed on the rat: the runtime applies it. */
  onHit(id: string, e: CrowEvent): void;
}

export interface CrowInfo {
  id: string;
  look: string;
  npc: boolean;
  mode: CrowMode | 'perch';
  t: number;
  lockT: number;
  /** P7-178: the lock time this lock needs (s): `CROW.lock`, longer on a taught dive. */
  lockNeed: number;
  lockFill: number;
  cooldown: number;
  pos: Vec3Tuple;
  yaw: number;
  alt: number | null;
  spot: Vec3Tuple | null;
  aimFixed: boolean;
  diveU: number | null;
  /**
   * P4-027: the circle now (centre x z, the home centre it drifts back to, radius, angle, +1 counter clockwise), or null
   * for a perched NPC. The autopilot predicts from it when a crow could next strike (`autopilot/crowSafe.ts`).
   */
  circle: { c: [number, number]; home: [number, number]; r: number; theta: number; dir: 1 | -1 } | null;
  held: boolean;
  shadow: ReturnType<CrowShadow['info']> | null;
  last: CrowEvent | null;
  idle: { kind: KarasuIdleKind; t: number; side: number; facing: number } | null;
  stats: { drawCalls: number; triangles: number; bones: number };
}

const r3 = (x: number): number => Math.round(x * 1000) / 1000;
const v3 = (p: readonly number[]): Vec3Tuple => [r3(p[0] ?? 0), r3(p[1] ?? 0), r3(p[2] ?? 0)];
const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export class Crow {
  readonly model: CrowModel;
  readonly brain: CrowBrain | null;
  readonly idle: KarasuIdle | null;
  readonly shadow: CrowShadow | null;
  /** Staging: the brain is frozen (no steps) for a still. */
  held = false;
  private readonly prev: Vec3Tuple = [0, 0, 0];
  private prevYaw = 0;
  private bank = 0;
  private floorY: number | null = null;
  private floorN = 0;
  /** NPC perch: feet point and facing. */
  readonly perch: { pos: Vec3Tuple; yaw: number } | null;
  /** The rat as last seen (the NPC's look, the locked crow's head). */
  private ratAt: Vec3Tuple | null = null;

  constructor(
    readonly spec: CrowSpawn,
    home: { center: Vec3Tuple; roost: { pos: Vec3Tuple; yaw: number } } | null,
    perch: { pos: Vec3Tuple; yaw: number } | null,
    night: boolean,
  ) {
    const npc = perch !== null;
    this.model = new CrowModel(spec.look ?? 'crow', { castShadow: npc });
    this.perch = perch;
    if (npc) {
      this.brain = null;
      this.idle = new KarasuIdle();
      this.shadow = null;
    } else {
      const c = spec.circle;
      const h = home as NonNullable<typeof home>;
      this.brain = new CrowBrain(
        {
          center: h.center,
          radius: c?.radius ?? CROW.circle.radius,
          height: Math.min(10, Math.max(6, c?.height ?? CROW.circle.height)),
          roost: h.roost.pos,
          roostYaw: h.roost.yaw,
          dir: c?.dir ?? 1,
          phase: ((c?.phaseDeg ?? 0) * Math.PI) / 180,
        },
        night,
      );
      this.idle = null;
      this.shadow = new CrowShadow(CROW.hit.radius);
    }
    const p = this.posNow();
    this.prev[0] = p[0];
    this.prev[1] = p[1];
    this.prev[2] = p[2];
    this.prevYaw = this.yawNow();
    this.sync(1);
  }

  get id(): string {
    return this.spec.id;
  }

  private posNow(): Vec3Tuple {
    if (this.brain) return this.brain.pos;
    const p = this.perch as NonNullable<typeof this.perch>;
    return p.pos;
  }

  private yawNow(): number {
    if (this.brain) return this.brain.yaw;
    return (this.perch?.yaw ?? 0) + (this.idle?.facing() ?? 0);
  }

  step(dt: number, env: CrowEnv, refuge = false): CrowEvent[] {
    const p = this.posNow();
    this.prev[0] = p[0];
    this.prev[1] = p[1];
    this.prev[2] = p[2];
    this.prevYaw = this.yawNow();
    const rat = env.rat();
    this.ratAt = rat ? rat.pos : null;
    if (this.idle) {
      if (!this.held) this.idle.step(dt);
      if (rat && this.perch) {
        // The look turns his head toward the rat (relative to his facing, clamped to what a neck does).
        const dx = rat.pos[0] - this.perch.pos[0];
        const dz = rat.pos[2] - this.perch.pos[2];
        this.idle.lookYaw = Math.max(-1.6, Math.min(1.6, wrap(Math.atan2(dx, dz) - this.yawNow())));
        this.idle.lookPitch = Math.max(-0.3, Math.min(0.9, Math.atan2(this.perch.pos[1] - rat.pos[1], Math.hypot(dx, dz))));
      }
      return [];
    }
    const b = this.brain as CrowBrain;
    if (this.held) return [];
    // The floor under the crow (its ground shadow) at 10 Hz.
    if (this.floorN-- <= 0) {
      this.floorN = 5;
      this.floorY = env.floorAt(b.pos[0], b.pos[2], b.pos[1] - 0.2);
    }
    const sense: CrowSense = { rat: null, open: false, dodging: false, night: env.night(), view: env.view?.() ?? null };
    // P4-027: a rat over a street gap (no floor within `sight.gap` m under its feet: on the cable bridge) is not over open
    // roof: a crow never stoops into the canyon, so it does not see it (a lock is lost for range, a dive misses).
    const overGap = (): boolean => {
      if (!rat || !rat.onLine || Math.hypot(rat.pos[0] - b.sightPos[0], rat.pos[2] - b.sightPos[2]) > CROW.sight.across + 0.5) return false;
      const floor = env.floorAt(rat.pos[0], rat.pos[2], rat.pos[1] - CROW.sight.gapProbe);
      return floor === null || rat.pos[1] - floor > CROW.sight.gap;
    };
    if (rat && !rat.knockedOut && !refuge && !overGap()) {
      sense.rat = rat.pos;
      sense.dodging = rat.dodging;
      // In the open: not tucked in a hide or a squeeze, nothing within 0.6 m over the back, and a clear line to the crow.
      sense.open = !rat.hidden && !rat.squeezed && !env.covered(rat.pos, CROW.sight.cover);
      // The line test only matters when it could see him at all (saves a ray per step out of range).
      // P7-437: from where the crow senses (its circle in a lock, the old stoop in a dive), not the drawn line up.
      const sp = b.sightPos;
      if (sense.open && b.mode !== 'roost' && Math.hypot(rat.pos[0] - sp[0], rat.pos[2] - sp[2]) <= CROW.sight.across + 0.5) {
        const eye: Vec3Tuple = [rat.pos[0], rat.pos[1] + 0.06, rat.pos[2]];
        sense.open = !env.blocked(sp, eye);
      }
    }
    return b.step(dt, sense);
  }

  /** Draw at `alpha` between the last two steps. */
  sync(alpha: number): void {
    const o = this.model.object;
    const p = this.posNow();
    const a = Math.min(1, Math.max(0, alpha));
    const x = this.prev[0] + (p[0] - this.prev[0]) * a;
    const y = this.prev[1] + (p[1] - this.prev[1]) * a;
    const z = this.prev[2] + (p[2] - this.prev[2]) * a;
    const yaw = this.prevYaw + wrap(this.yawNow() - this.prevYaw) * a;
    if (this.idle) {
      o.position.set(x, y + this.model.footLift, z);
      o.rotation.set(0, yaw, 0, 'YXZ');
      this.model.apply(this.idle.pose());
      return;
    }
    const b = this.brain as CrowBrain;
    if (b.mode === 'roost') {
      o.position.set(x, y + this.model.footLift, z);
      o.rotation.set(0, yaw, 0, 'YXZ');
      this.model.apply(flightPose(b));
      this.shadow?.hide();
      return;
    }
    const vh = Math.hypot(b.vel[0], b.vel[2]);
    const pitch = Math.max(-0.7, Math.min(1.1, Math.atan2(-b.vel[1], Math.max(0.5, vh))));
    // Bank into the turn (lean left = left wing down = negative roll), from the turn rate.
    const turn = wrap(b.yaw - this.prevYaw) * 60;
    const want = b.mode === 'dive' ? 0 : -Math.atan((vh * turn) / 9.81);
    if (!this.held) this.bank += (Math.max(-0.65, Math.min(0.65, want)) - this.bank) * 0.12;
    o.position.set(x, y, z);
    o.rotation.set(pitch, yaw, this.bank, 'YXZ');
    let look = 0.4;
    if (this.ratAt && b.mode === 'lock') look = Math.max(0, Math.min(1.1, Math.atan2(b.pos[1] - this.ratAt[1], Math.hypot(this.ratAt[0] - b.pos[0], this.ratAt[2] - b.pos[2])) - pitch));
    this.model.apply(flightPose(b, look));
    const sh = this.shadow;
    if (!sh) return;
    const S = CROW.shadow;
    const span = 1.0 * this.model.scale;
    const u = b.diveU;
    if (u !== null && b.spot) {
      // The telegraph on the spot: grows, darkens and sharpens over the dive; the hit circle from the aim on.
      sh.set({
        pos: b.spot,
        span: span * (S.start + (S.end - S.start) * u),
        opacity: S.startOpacity + (S.endOpacity - S.startOpacity) * u,
        soft: 0.6 - 0.45 * u,
        yaw,
        // A ring from the start of the dive; dark once the spot is fixed (the hit circle). P7-178: stronger before the aim (0.35
        // was lost on the dark tar of roof A by the opening's stain). P7-207: stronger and sooner again, and a darker, sharper
        // disc from the start (still faint on roof A's speckled tar before the aim locked).
        ring: b.aimFixed ? 0.8 + 0.2 * smooth((u - (1 - CROW.dive.aimFix / CROW.dive.time)) / 0.12) : 0.8 * smooth(u / 0.12),
      });
      return;
    }
    if (this.floorY === null) {
      sh.hide();
      return;
    }
    // Under the flying crow: faint and soft high up, darker and sharper low (the pull up after a strike).
    const h = Math.max(0, y - this.floorY);
    const k = Math.min(1, h / 6);
    sh.set({ pos: [x, this.floorY, z], span: span * (S.circleSpan + (1 - S.circleSpan) * (1 - k)), opacity: S.circleOpacity + (0.5 - S.circleOpacity) * (1 - k), soft: 0.25 + 0.75 * k, yaw, ring: 0 });
  }

  /**
   * Staging (stills, never the autopilot): holds the crow in a dive `t` s in (from `from`, default where it is, onto `spot`),
   * on its circle at `theta`, or on its roost. `release` lets it fly on.
   */
  stage(o: { mode: 'dive' | 'circle' | 'roost'; t?: number; theta?: number; from?: Vec3Tuple; spot?: Vec3Tuple; center?: [number, number]; alt?: number }, env: CrowEnv): boolean {
    const b = this.brain;
    if (!b) return false;
    this.held = true;
    if (o.mode === 'dive') b.stageDive(o.from ?? ([...b.pos] as Vec3Tuple), o.spot ?? b.spot ?? ([b.pos[0], b.groundY, b.pos[2]] as Vec3Tuple), o.t ?? 0.5);
    else if (o.mode === 'roost') b.stageRoost();
    else {
      b.stageCircle(o.theta ?? b.theta, { ...(o.center ? { center: o.center } : {}), ...(o.alt !== undefined ? { alt: o.alt } : {}) });
      const w = (b.home.dir * CROW.circle.speed) / b.home.radius;
      this.bank = Math.max(-0.65, Math.min(0.65, -Math.atan((CROW.circle.speed * w) / 9.81)));
    }
    if (o.mode !== 'circle') this.bank = 0;
    const p = this.posNow();
    this.prev[0] = p[0];
    this.prev[1] = p[1];
    this.prev[2] = p[2];
    this.prevYaw = this.yawNow();
    this.floorY = env.floorAt(b.pos[0], b.pos[2], b.pos[1] - 0.2);
    this.sync(1);
    return true;
  }

  info(): CrowInfo {
    const b = this.brain;
    const p = this.posNow();
    const i = this.idle;
    return {
      id: this.id,
      look: this.model.look,
      npc: b === null,
      mode: b ? b.mode : 'perch',
      t: r3(b ? b.t : (i?.t ?? 0)),
      lockT: r3(b?.lockT ?? 0),
      lockNeed: r3(b?.lockNeed ?? CROW.lock),
      lockFill: r3(b?.lockFill ?? 0),
      cooldown: r3(b?.cooldown ?? 0),
      pos: v3(p),
      yaw: r3(this.yawNow()),
      alt: b ? r3(b.pos[1] - b.groundY) : null,
      spot: b?.spot ? v3(b.spot) : null,
      aimFixed: b?.aimFixed ?? false,
      diveU: b?.diveU === null || b?.diveU === undefined ? null : r3(b.diveU),
      circle: b ? { c: [r3(b.cx), r3(b.cz)], home: [b.home.center[0], b.home.center[2]], r: b.home.radius, theta: r3(b.theta), dir: b.home.dir } : null,
      held: this.held,
      shadow: this.shadow ? this.shadow.info() : null,
      last: b?.last ?? null,
      idle: i ? { kind: i.kind, t: r3(i.t), side: i.side, facing: r3(i.facing()) } : null,
      stats: this.model.stats(),
    };
  }

  /** The HUD eye: a locking crow is suspicious (filling), a diving one alert; none otherwise. */
  eye(): { id: string; state: string; meter: number; pos: Vec3Tuple; kind: 'crow' } | null {
    const b = this.brain;
    if (!b || (b.mode !== 'lock' && b.mode !== 'dive')) return null;
    return { id: this.id, state: b.mode === 'dive' ? 'alert' : 'suspicious', meter: b.lockFill, pos: [b.pos[0], b.pos[1], b.pos[2]], kind: 'crow' };
  }

  /**
   * A camera framing for talking with a perched NPC (P4-006 dialogue framing): `dist` m out, `side` radians off his
   * facing (0 front, about 0.7 a three quarter view), at height `camY` (world; rat height on the floor below him, 0.22 m
   * over it), looking up at his head.
   */
  talkFrame(side = 0.7, dist = 1.1, camY?: number): { pos: Vec3Tuple; target: Vec3Tuple } {
    const at = this.perch?.pos ?? this.posNow();
    const yaw = this.yawNow() + side;
    const s = this.model.scale;
    const head: Vec3Tuple = [at[0] + Math.sin(this.yawNow()) * 0.1 * s, at[1] + this.model.footLift + 0.07 * s, at[2] + Math.cos(this.yawNow()) * 0.1 * s];
    return { pos: v3([at[0] + Math.sin(yaw) * dist, camY ?? at[1] + 0.22, at[2] + Math.cos(yaw) * dist]), target: v3(head) };
  }

  dispose(): void {
    this.model.dispose();
    this.shadow?.dispose();
  }
}

type CrowEye = { id: string; state: string; meter: number; pos: Vec3Tuple; kind: 'crow' };

/** P7-178: the one crow eye the HUD shows (a dive, then the fuller lock, then the nearer crow), or none. */
export function pickCrowEye(eyes: readonly CrowEye[], rat: Vec3Tuple | null): CrowEye[] {
  let best: CrowEye | null = null;
  let bestKey = -Infinity;
  for (const e of eyes) {
    const d = rat ? Math.hypot(e.pos[0] - rat[0], e.pos[2] - rat[2]) : 0;
    const key = (e.state === 'alert' ? 10 : 0) + e.meter * 2 - d * 0.01;
    if (key > bestKey) {
      bestKey = key;
      best = e;
    }
  }
  return best ? [best] : [];
}

export class CrowSystem {
  private readonly list = new Map<string, Crow>();

  constructor(
    private readonly bus: EventBus<GameEvents>,
    private readonly scene: THREE.Object3D,
    private readonly anchor: AnchorLookup,
    private readonly env: CrowEnv,
  ) {}

  get crows(): IterableIterator<Crow> {
    return this.list.values();
  }

  get count(): number {
    return this.list.size;
  }

  get(id?: string): Crow | undefined {
    return id ? this.list.get(id) : this.list.values().next().value;
  }

  /** Spawns one crow; null when the id is taken or an anchor is missing (listed in `missing`). */
  spawn(spec: CrowSpawn): { crow: Crow | null; missing: string[] } {
    if (this.list.has(spec.id)) return { crow: null, missing: [] };
    const missing: string[] = [];
    const point = (at: string | Vec3Tuple | { pos: Vec3Tuple; yaw: number }): { pos: Vec3Tuple; yaw: number } | null => {
      if (typeof at === 'string') {
        const a = this.anchor(at);
        if (!a) missing.push(at);
        return a;
      }
      return Array.isArray(at) ? { pos: [at[0], at[1], at[2]] as Vec3Tuple, yaw: 0 } : (at as { pos: Vec3Tuple; yaw: number });
    };
    let crow: Crow;
    if (spec.npc) {
      const p = point(spec.npc.at);
      if (!p) return { crow: null, missing };
      crow = new Crow(spec, null, p, false);
    } else {
      const c = point(spec.circle?.at ?? [0, 0, 0]);
      const roost = spec.roost ? point(spec.roost) : c ? { pos: [c.pos[0], c.pos[1] + 1, c.pos[2]] as Vec3Tuple, yaw: 0 } : null;
      if (!c || !roost) return { crow: null, missing };
      crow = new Crow(spec, { center: c.pos, roost }, null, this.env.night());
    }
    this.scene.add(crow.model.object);
    if (crow.shadow) this.scene.add(crow.shadow.mesh);
    this.list.set(spec.id, crow);
    return { crow, missing };
  }

  remove(id: string): boolean {
    const c = this.list.get(id);
    if (!c) return false;
    c.dispose();
    this.list.delete(id);
    return true;
  }

  step(dt: number): void {
    // P4-027: no crow stoops near a perched Karasu (his dish is his): a rat within `CROW.refuge` m of him is not seen.
    const rat = this.env.rat();
    let refuge = this.env.hold?.() === true;
    if (rat) for (const c of this.list.values()) if (c.perch && Math.hypot(rat.pos[0] - c.perch.pos[0], rat.pos[2] - c.perch.pos[2]) < CROW.refuge) refuge = true;
    for (const c of this.list.values()) {
      const evs = c.step(dt, this.env, refuge);
      for (const e of evs) this.emit(c, e);
    }
  }

  private emit(c: Crow, e: CrowEvent): void {
    const at: Vec3Tuple = [e.pos[0], e.pos[1], e.pos[2]];
    this.bus.emit('ai:crow', { id: c.id, phase: e.phase, ...(e.why ? { why: e.why } : {}), pos: at, ...(e.spot ? { spot: e.spot } : {}), ...(e.dist !== undefined ? { dist: e.dist } : {}) });
    const mission = (type: string): void => this.bus.emit('mission:event', { type, data: { by: c.id, pos: e.spot ?? at } });
    switch (e.phase) {
      case 'lock':
        this.bus.emit('sfx:play', { id: 'sfx_crow_caw', pos: at, gain: 0.9 });
        break;
      case 'dive':
        mission('crow_shadow');
        this.bus.emit('sfx:play', { id: 'sfx_crow_dive', pos: at, gain: 1 });
        break;
      case 'lost':
        if (e.why === 'cover') mission('crow_cover');
        break;
      case 'miss':
        if (e.why === 'dodge') mission('crow_dodged');
        else if (e.why === 'cover') mission('crow_cover');
        this.bus.emit('sfx:play', { id: 'sfx_crow_wing_flaps', pos: at, gain: 0.8 });
        break;
      case 'swoop':
        this.bus.emit('sfx:play', { id: 'sfx_crow_caw', pos: at, gain: 1 });
        this.bus.emit('sfx:play', { id: 'sfx_crow_dive', pos: at, gain: 1 });
        break;
      case 'strike':
        this.bus.emit('sfx:play', { id: 'sfx_crow_wing_flaps', pos: at, gain: 1 });
        break;
      case 'hit':
        mission('crow_hit');
        this.bus.emit('sfx:play', { id: 'sfx_crow_wing_flaps', pos: at, gain: 1 });
        this.env.onHit(c.id, e);
        break;
      default:
        break;
    }
  }

  sync(alpha: number): void {
    for (const c of this.list.values()) c.sync(alpha);
  }

  /**
   * P4-034: crow `id` swoops at `spot` (a scripted stoop that hits no rat: M30's Karasu at the white cat). False with no such
   * flying crow.
   */
  swoop(id: string, spot: Vec3Tuple): boolean {
    const c = this.list.get(id);
    if (!c || !c.brain) return false;
    c.held = false;
    this.emit(c, c.brain.swoop(spot));
    return true;
  }

  /** Staging (see `Crow.stage`). */
  stage(id: string | undefined, o: Parameters<Crow['stage']>[0]): boolean {
    return this.get(id)?.stage(o, this.env) ?? false;
  }

  /**
   * The HUD's crow eye: one for every crow over the roofs (P7-178, Anmol 2026-11-10: two crows' eyes side by side read as
   * clutter). The most urgent crow shows: a dive before a lock, then the fuller lock, then the nearer one. The shadow on the
   * roof is the dive's own warning.
   */
  eyes(): Array<{ id: string; state: string; meter: number; pos: Vec3Tuple; kind: 'crow' }> {
    return pickCrowEye([...this.list.values()].map((c) => c.eye()).filter((e): e is CrowEye => e !== null), this.env.rat()?.pos ?? null);
  }

  /**
   * P7-178: a taught dive (M22's first): crow `id`, locking on the rat now, holds its lock `hold` s longer (the camera shows it
   * overhead and the line goes up before it dives), and every other flying crow drops its lock and waits `calm` s, so the
   * lesson has one crow and one shadow. False when `id` is not locking or another crow is diving now.
   */
  teach(id: string, hold: number, calm: number): boolean {
    const c = this.list.get(id);
    if (!c?.brain || c.brain.mode !== 'lock') return false;
    for (const o of this.list.values()) if (o !== c && o.brain?.mode === 'dive') return false;
    c.brain.lockExtra = Math.max(0, hold);
    for (const o of this.list.values()) if (o !== c && o.brain) o.brain.calm(calm);
    return true;
  }

  /** P7-207: every flying crow drops its lock and waits at least `secs` s (a dive in progress goes on). */
  calmAll(secs: number): void {
    for (const c of this.list.values()) c.brain?.calm(secs);
  }

  /** P7-207: true while any crow is in its dive (its shadow is on the roof). */
  anyDiving(): boolean {
    for (const c of this.list.values()) if (c.brain?.mode === 'dive') return true;
    return false;
  }

  /**
   * P7-437: the crow the follow camera frames beside the rat (`PlayerCtx.cameraSky`): one diving at the rat, else one lined
   * up in its lock (`CrowBrain.lineW` past `from`), or null. A scripted swoop (M30) is not at the rat: none.
   */
  skyFrame(from = 0.35): Vec3Tuple | null {
    if (crowSwoopDebug.old) return null;
    let best: CrowBrain | null = null;
    for (const c of this.list.values()) {
      const b = c.brain;
      if (!b || b.swooping) continue;
      if (b.mode === 'dive') return [b.pos[0], b.pos[1], b.pos[2]];
      if (b.mode === 'lock' && b.lineW >= from && (!best || b.lineW > best.lineW)) best = b;
    }
    return best ? [best.pos[0], best.pos[1], best.pos[2]] : null;
  }

  info(id?: string): CrowInfo[] {
    const out: CrowInfo[] = [];
    for (const c of this.list.values()) if (!id || c.id === id) out.push(c.info());
    return out;
  }

  dispose(): void {
    for (const c of this.list.values()) c.dispose();
    this.list.clear();
  }
}
