import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import { DetectionMeter } from '../ai/detection';
import { maskingAt, type MaskingZone } from '../ai/hearing';
import { perceive } from '../ai/perception';
import { NOTICE_FLOOR, THRESHOLDS, type ArchetypeTuning, type Movement } from '../ai/tuning';
import { senseOpen } from '../../systems/throwables';
import type { CatNav } from '../../world/nav/catNav';
import { leapLift } from './catReach';
import type { CatWalker } from './catWalker';
import { routeOn, SHIRO, ShiroBrain, type AmbushSpot, type ShiroEvent, type ShiroMemory, type ShiroRat, type ShiroRoute, type ShiroSense, type ShiroState } from './shiroBrain';

/**
 * P4-009: Shiro the hunter in the world. A `ShiroBrain` on a moving cat (`CatWalker`): his senses (sight `SHIRO_SIGHT`,
 * hearing x1.5 of the rat's noises, the close sense, pepper blind per `PEPPER_SENSES`), cat nav routes for the brain
 * (snapped to the nearest surface), the brain's orders done on the walker (go at a gait, stand and face, crouch with the
 * tell, the pounce leap), the head looking where the brain looks, the tell near the rat (the tail flick and the stuffed
 * bell's tick), the bus events and the HUD eye. Stepped by `CatSystem` before
 * its walker.
 */
export const SHIRO_SIGHT: ArchetypeTuning = {
  eyeHeight: SHIRO.sight.eyeHeight,
  visionHalfAngleDeg: SHIRO.sight.halfAngleDeg,
  visionRange: SHIRO.sight.range,
  // The 120 degree cone is all: no wider side vision.
  peripheralHalfAngleDeg: SHIRO.sight.halfAngleDeg,
  peripheralRange: 0,
  fillRate: SHIRO.sight.fillRate,
  lightFloor: SHIRO.sight.lightFloor,
  hearing: SHIRO.hearing,
  decayPerSec: SHIRO.sight.decayPerSec,
  decayDelay: SHIRO.sight.decayDelay,
};

/** The rat as Shiro senses it. */
export interface ShiroRatView {
  pos: Vec3Tuple;
  movement: Movement;
  hidden: boolean;
  squeezed: boolean;
  scale: number;
  reared?: boolean;
  dodging: boolean;
  spot: string | null;
}

export interface ShiroEnv {
  player(): ShiroRatView | null;
  /** Light at the rat (0..1). */
  light(): number;
  occluded(from: Vec3Tuple, to: Vec3Tuple): boolean;
  smoke?(from: Vec3Tuple, to: Vec3Tuple): number;
  masking(): readonly MaskingZone[];
  /** The mission's prediction inputs in this region (the next objective's spot, the ambush spots), or null. */
  plan(): { goal: Vec3Tuple | null; spots: readonly AmbushSpot[] } | null;
  hideSpots(): ReadonlyArray<{ id: string; pos: Vec3Tuple }>;
  memory: ShiroMemory;
  /** Dancing Bonito (P4-017): `catDistract.tryDistract(id, now)`. */
  distract(id: string, now: number): number;
  /** Sim seconds now. */
  now(): number;
}

/**
 * P4-034: a mission's cue to the hunting white cat (`RegionRuntime.shiroCue`): wait at a lure spot while Haru is out of
 * reach (`lure`), a crow's swoop at his face that blinds him `seconds` (`swoop`, the crow `crow` flies it), or held still
 * crouched where he is, the hunt over (`hold`: trapped under M30's sign).
 */
export type ShiroCue = { kind: 'lure'; id: string; at: Vec3Tuple; yaw: number } | { kind: 'swoop'; seconds: number; crow?: string } | { kind: 'hold' };

export interface ShiroInfo {
  id: string;
  state: ShiroState;
  stateTime: number;
  pos: Vec3Tuple;
  yaw: number;
  mode: string;
  sight: number;
  rate: number;
  seen: boolean;
  unseen: number;
  known: Vec3Tuple | null;
  spot: string | null;
  atSpot: boolean;
  /** P4-034: the spot is the mission's lure (`ShiroBrain.lure`). */
  lured: boolean;
  aim: Vec3Tuple | null;
  leap: { from: Vec3Tuple; to: Vec3Tuple; time: number } | null;
  queue: string[];
  qi: number;
  blind: number;
  ratDist: number | null;
  memory: Record<string, number>;
  considered: ReturnType<ShiroBrain['describe']>['considered'];
  eye: { state: string; meter: number };
  caught: boolean;
}

const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const r3 = (v: Vec3Tuple): Vec3Tuple => [+v[0].toFixed(3), +v[1].toFixed(3), +v[2].toFixed(3)];

/** P4-040: the HUD eye's beats in the pounce tell: one as it starts and one half way, each falling off over `fade` s. */
export const TELL_PULSE = { beats: [0, SHIRO.pounce.tell / 2], fade: 0.2 } as const;

/** P4-040: the eye's beat (0..1) `t` s into the pounce tell (pure). */
export function tellPulse(t: number): number {
  let since = Infinity;
  for (const b of TELL_PULSE.beats) if (t >= b - 1e-9) since = t - b;
  return since === Infinity || t > SHIRO.pounce.tell ? 0 : Math.max(0, 1 - since / TELL_PULSE.fade);
}

/** How long the tail flick of the tell lasts (s). */
const FLICK = 0.45;

export class ShiroHunter {
  readonly brain = new ShiroBrain();
  readonly sight: DetectionMeter;
  private rate = 0;
  private seen = false;
  private heard: Vec3Tuple | null = null;
  private ratPrev: Vec3Tuple | null = null;
  private ratVel: [number, number] = [0, 0];
  private lastGo: { to: Vec3Tuple; gait: string; t: number } | null = null;
  private routeCache = new Map<string, { t: number; r: ShiroRoute }>();
  private wasAir = false;
  private flickT = 0;
  private look = { yaw: 0, pitch: 0 };
  private age = 0;
  private readonly off: () => void;
  private lastRat: ShiroRatView | null = null;

  constructor(
    readonly walker: CatWalker,
    private readonly nav: () => CatNav | null,
    private readonly bus: EventBus<GameEvents>,
    private readonly env: ShiroEnv,
  ) {
    this.sight = new DetectionMeter('cat', SHIRO_SIGHT);
    this.off = bus.on('noise:emit', (e) => {
      if ((e.source ?? '') !== 'player' || this.walker.frozen || (!this.brain.hunting && this.brain.state !== 'lose')) return;
      const p = this.walker.pos;
      const ear: Vec3Tuple = [p[0], p[1] + 0.2, p[2]];
      const d = Math.hypot(e.pos[0] - ear[0], e.pos[1] - ear[1], e.pos[2] - ear[2]);
      if (d <= e.radius * SHIRO.hearing * maskingAt(this.env.masking(), p)) this.heard = [...e.pos];
    });
  }

  get id(): string {
    return this.walker.spec.id;
  }

  get state(): ShiroState {
    return this.brain.state;
  }

  /** His eyes register the rat this step (the light gem's "Cat sees you"). */
  get seesRat(): boolean {
    return this.seen;
  }

  /** Starts the hunt (stalk by default, knowing where Haru is, or `known`: where he thinks Haru is). */
  start(state: ShiroState = 'stalk', known?: Vec3Tuple): void {
    const p = this.env.player();
    this.heard = null;
    this.brain.start(state, known ?? (p ? p.pos : null));
    this.flush();
  }

  stop(): void {
    this.brain.stop();
    this.flush();
    this.walker.halt();
  }

  /** A cat nav route from him to `to` (both snapped to the nearest surface), cached 0.25 s. */
  route(to: Vec3Tuple, snap = 0.8): ShiroRoute {
    const nav = this.nav();
    const none: ShiroRoute = { found: false, len: 0, time: 0 };
    if (!nav) return none;
    const now = this.env.now();
    const key = `${to[0].toFixed(1)},${to[1].toFixed(1)},${to[2].toFixed(1)},${snap}`;
    const c = this.routeCache.get(key);
    if (c && now - c.t < 0.25) return c.r;
    const r = routeOn(nav, this.walker.pos, to, snap);
    if (this.routeCache.size > 64) this.routeCache.clear();
    this.routeCache.set(key, { t: now, r });
    return r;
  }

  step(dt: number): void {
    this.age += dt;
    if (this.walker.frozen) {
      this.heard = null;
      return;
    }
    const env = this.env;
    const pv = env.player();
    this.lastRat = pv;
    const pos = this.walker.pos;
    const blind = this.brain.blind > 0;
    // The rat's velocity from its last positions (eased), for the route prediction.
    if (pv) {
      if (this.ratPrev && dt > 0) {
        const k = Math.min(1, dt * 6);
        this.ratVel = [this.ratVel[0] + ((pv.pos[0] - this.ratPrev[0]) / dt - this.ratVel[0]) * k, this.ratVel[1] + ((pv.pos[2] - this.ratPrev[2]) / dt - this.ratVel[1]) * k];
      }
      this.ratPrev = [...pv.pos];
    }
    // Sight: the 120 degree cone, 8 m, light floor 0.15; the head's look turns it. None while blind.
    this.rate = 0;
    const eyes = this.brain.state !== 'idle' && this.brain.state !== 'caught' && senseOpen('sight', blind);
    if (pv && eyes) {
      const p = perceive(
        { archetype: 'cat', pos, yaw: this.walker.yaw + this.look.yaw, tuning: SHIRO_SIGHT },
        { pos: pv.pos, movement: pv.movement, hidden: pv.hidden || pv.squeezed, scale: pv.scale, ...(pv.reared ? { reared: true } : {}) },
        { light: env.light(), occluded: env.occluded, ...(env.smoke ? { smoke: env.smoke } : {}) },
      );
      this.rate = p.rate;
      this.sight.update(dt, p.rate > 0 ? { rate: p.rate, pos: pv.pos } : null);
    } else this.sight.update(dt, null);
    const close = !!pv && senseOpen('close', blind) && this.brain.state !== 'idle' && !pv.hidden && !pv.squeezed && flat(pv.pos, pos) < SHIRO.closeSense && Math.abs(pv.pos[1] - pos[1]) < 0.5;
    // Hunting he holds the rat with any glimpse; from scratch (lost) the meter has to reach suspicious first.
    const glimpse = this.rate >= NOTICE_FLOOR;
    this.seen = !!pv && (close || (glimpse && (this.brain.hunting || this.sight.value >= THRESHOLDS.suspicious)));
    let clear = false;
    if (pv && flat(pv.pos, pos) <= SHIRO.pounce.range + SHIRO.pounce.maxLead + 0.05) clear = leapLift(pos, pv.pos, env.occluded) !== null;
    const mode = this.walker.mover.mode;
    const landed = this.wasAir && mode !== 'air';
    this.wasAir = mode === 'air';
    const rat: ShiroRat | null = pv
      ? { pos: [...pv.pos], vel: [...this.ratVel], hidden: pv.hidden, squeezed: pv.squeezed, dodging: pv.dodging, sprinting: pv.movement === 'sprint', spot: pv.spot }
      : null;
    const sense: ShiroSense = {
      now: env.now(),
      pos: [...pos],
      yaw: this.walker.yaw,
      seen: this.seen,
      rat,
      heard: this.heard,
      clear,
      landable: !!pv && !!this.nav()?.surfaceAt(pv.pos, 0.02),
      landAt: (q) => !!this.nav()?.surfaceAt(q, 0.0),
      arrived: this.walker.mover.idle,
      landed,
      route: (to, snap) => this.route(to, snap),
      plan: env.plan(),
      hideSpots: env.hideSpots(),
      memory: env.memory,
      distract: (now) => env.distract(this.id, now),
    };
    this.heard = null;
    const cmd = this.brain.tick(dt, sense);
    this.flush();
    this.act(cmd, dt);
  }

  /** The brain's events onto the bus (and the sounds, the flick). */
  private flush(): void {
    for (const e of this.brain.events) this.onEvent(e);
    this.brain.events.length = 0;
  }

  private emit(type: string, o: { from?: string; to?: string; reason?: string; data?: Record<string, unknown> } = {}): void {
    this.bus.emit('ai:shiro', { id: this.id, type, pos: r3(this.walker.pos), ...o });
  }

  private onEvent(e: ShiroEvent): void {
    const id = this.id;
    const p = this.walker.pos;
    const at = (q: Vec3Tuple, up = 0.2): Vec3Tuple => [q[0], q[1] + up, q[2]];
    switch (e.type) {
      case 'state':
        this.emit('state', { from: e.from, to: e.to, reason: e.reason });
        if (e.to === 'caught') {
          this.bus.emit('ai:caught', { id, how: 'pounce' });
          this.bus.emit('sfx:play', { id: 'sfx_stinger_fail', pos: at(this.lastRat?.pos ?? p) });
          this.bus.emit('mission:event', { type: 'caught', data: { by: id, how: 'pounce' } });
        }
        if (e.to === 'chase') this.bus.emit('sfx:play', { id: 'sfx_cat_growl', pos: at(p) });
        return;
      case 'tell':
        this.bus.emit('ai:attack', { id, phase: 'windup', spot: [...e.aim] });
        this.emit('tell', { data: { aim: r3(e.aim) } });
        return;
      case 'leap':
        this.walker.leap(e.to);
        this.bus.emit('ai:attack', { id, phase: 'pounce', spot: [...e.to] });
        this.bus.emit('sfx:play', { id: 'sfx_cat_pounce', pos: at(p) });
        this.emit('leap', { data: { from: r3(e.from), to: r3(e.to), time: e.time } });
        return;
      case 'land':
        this.bus.emit('ai:attack', { id, phase: 'contact', spot: [...e.at], hit: e.hit });
        this.emit('land', { data: { at: r3(e.at), hit: e.hit, dist: e.dist, why: e.why } });
        return;
      case 'detected':
        this.bus.emit('mission:event', { type: 'detected', data: { by: id } });
        return;
      case 'tick':
        // The tell: the stuffed bell's faint tick and a white tail flick.
        this.flickT = FLICK;
        this.bus.emit('sfx:play', { id: 'sfx_shiro_bell_tick', pos: at(p, 0.18) });
        this.emit('tick', { data: { dist: e.dist } });
        return;
      default: {
        const { type, ...data } = e;
        this.emit(type, { data: data as Record<string, unknown> });
      }
    }
  }

  /** The brain's order on the walker. */
  private act(cmd: ShiroBrain['cmd'], dt: number): void {
    const w = this.walker;
    const pos = w.pos;
    const yawTo = (q: Vec3Tuple | null): number | null => (q && flat(q, pos) > 0.03 ? Math.atan2(q[0] - pos[0], q[2] - pos[2]) : null);
    const now = this.env.now();
    switch (cmd.move) {
      case 'go': {
        if (!cmd.to) break;
        const nav = this.nav();
        const to = nav?.nearest(cmd.to, 0.8) ?? cmd.to;
        const L = this.lastGo;
        const again = !L || L.gait !== cmd.gait || (flat(L.to, to) > 0.3 && now - L.t >= 0.25) || (w.mover.idle && flat(pos, to) > 0.35 && now - L.t >= 0.5);
        if (again && w.mover.mode !== 'air' && w.mover.mode !== 'prep') {
          w.go(to, cmd.gait);
          this.lastGo = { to, gait: cmd.gait, t: now };
        }
        w.tellWant = 0;
        break;
      }
      case 'stand':
        if (w.mover.mode !== 'air' && w.mover.mode !== 'prep' && w.mover.mode !== 'land') w.halt(yawTo(cmd.face));
        this.lastGo = null;
        break;
      case 'crouch':
        w.crouch(yawTo(cmd.face), cmd.tell);
        this.lastGo = null;
        break;
      case 'leap':
        // Done on the brain's leap event.
        this.lastGo = null;
        break;
    }
    // The head looks where the brain looks (eased), within what the neck turns.
    let want = { yaw: 0, pitch: 0 };
    if (cmd.look && flat(cmd.look, pos) > 0.05) {
      const y = wrap(Math.atan2(cmd.look[0] - pos[0], cmd.look[2] - pos[2]) - w.yaw);
      const pitch = Math.atan2(pos[1] + SHIRO.sight.eyeHeight - cmd.look[1], flat(cmd.look, pos));
      want = { yaw: clamp(y, -1.1, 1.1), pitch: clamp(pitch * 0.7, -0.5, 0.5) };
    }
    const k = 1 - Math.exp(-8 * dt);
    this.look.yaw += (want.yaw - this.look.yaw) * k;
    this.look.pitch += (want.pitch - this.look.pitch) * k;
    w.look = Math.abs(this.look.yaw) + Math.abs(this.look.pitch) > 0.01 ? { ...this.look } : null;
    // The tail flick of the tell, slit pupils and wide eyes on the hunt.
    this.flickT = Math.max(0, this.flickT - dt);
    w.flick = this.flickT > 0 ? Math.sin((Math.PI * (FLICK - this.flickT)) / FLICK) : 0;
    const st = this.brain.state;
    const hunt = st === 'chase' || st === 'pounce' || st === 'ambush' || st === 'recover';
    w.pupil = hunt ? 0.45 : 1.1;
    w.eyeWide = st === 'pounce' ? 0.3 : hunt ? 0.15 : 0;
  }

  /** P4-007 pepper: the sneeze (its sound and the event come from `CatSystem.pepper`) and blind for `seconds`. */
  pepper(seconds: number): void {
    this.brain.pepper(seconds);
    this.seen = false;
    this.rate = 0;
    this.flush();
    this.emit('blind', { data: { seconds } });
  }

  /** P4-034: a crow's swoop at his face (M30's Karasu): he flinches and is blind `seconds`, then searches (`swooped`). */
  swooped(seconds: number): boolean {
    if (this.brain.state === 'caught' || this.brain.state === 'idle') return false;
    this.brain.pepper(seconds, 'swoop');
    this.seen = false;
    this.rate = 0;
    this.flush();
    this.emit('swooped', { data: { seconds } });
    return true;
  }

  /** P4-034: the mission's lure: he waits at `spot` while Haru stays out of reach (`ShiroBrain.lure`). */
  lure(spot: AmbushSpot): boolean {
    const ok = this.brain.lure(spot);
    this.flush();
    return ok;
  }

  /** P4-007 firecracker at `at` (masking ignored, his 1.5x hearing): he looks at it 2 s. Returns what he did. */
  hearBang(at: Vec3Tuple, radius: number): { did: 'look' | 'none'; dist: number } | null {
    const p = this.walker.pos;
    const dist = Math.hypot(at[0] - p[0], at[1] - p[1], at[2] - p[2]);
    if (dist > radius * SHIRO.hearing) return null;
    const ok = this.brain.hearBang(at);
    this.flush();
    if (ok) this.emit('look', { data: { at: r3(at), seconds: SHIRO.look } });
    return { did: ok ? 'look' : 'none', dist };
  }

  /**
   * The HUD eye: hidden while he stalks or waits unseen, orange in a search and the tell, red in a chase and the leap.
   * P4-040: the tell beats the eye twice (`tellPulse`), the cue that still reads when he is too close to be in view.
   */
  eye(): { state: string; meter: number; music: string; pulse?: number } {
    const b = this.brain;
    const st = b.state;
    const m = this.sight.value;
    if (st === 'chase' || (st === 'pounce' && b.leap)) return { state: 'alert', meter: 1, music: 'chase' };
    if (st === 'pounce') return { state: 'investigate', meter: Math.min(0.99, 0.6 + 0.4 * (b.stateT / SHIRO.pounce.tell)), music: 'chase', pulse: tellPulse(b.stateT) };
    if (st === 'search' || st === 'blind' || st === 'look' || st === 'sniff' || st === 'recover') return { state: 'search', meter: Math.max(0.6, m), music: 'search' };
    if ((st === 'stalk' || st === 'ambush') && m >= THRESHOLDS.suspicious) return { state: 'suspicious', meter: m, music: 'suspicious' };
    return { state: 'idle', meter: Math.min(0.29, m), music: 'calm' };
  }

  info(): ShiroInfo {
    const d = this.brain.describe();
    const pv = this.lastRat;
    return {
      id: this.id,
      state: d.state,
      stateTime: d.t,
      pos: r3(this.walker.pos),
      yaw: +this.walker.yaw.toFixed(3),
      mode: this.walker.mover.mode,
      sight: +this.sight.value.toFixed(3),
      rate: +this.rate.toFixed(3),
      seen: this.seen,
      unseen: d.unseen,
      known: d.known ? r3(d.known) : null,
      spot: d.spot,
      atSpot: d.atSpot,
      lured: d.lured,
      aim: d.aim ? r3(d.aim) : null,
      leap: d.leap ? { from: r3(d.leap.from), to: r3(d.leap.to), time: +d.leap.time.toFixed(3) } : null,
      queue: d.queue,
      qi: d.qi,
      blind: d.blind,
      ratDist: pv ? +flat(pv.pos, this.walker.pos).toFixed(3) : null,
      memory: this.env.memory.snapshot(),
      considered: d.considered,
      eye: this.eye(),
      caught: d.state === 'caught',
    };
  }

  dispose(): void {
    this.off();
  }
}
