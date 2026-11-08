import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import { DetectionMeter } from '../ai/detection';
import { maskingAt } from '../ai/hearing';
import { perceive } from '../ai/perception';
import { NOTICE_FLOOR, THRESHOLDS, type ArchetypeTuning } from '../ai/tuning';
import { senseOpen } from '../../systems/throwables';
import type { CatNav } from '../../world/nav/catNav';
import { leapLift } from './catReach';
import type { CatWalker } from './catWalker';
import { MARKET, MarketCatBrain, type MarketCommand, type MarketEvent, type MarketSense, type MarketSpot, type MarketState } from './marketCatBrain';
import { SHIRO, type ShiroRat } from './shiroBrain';
import type { ShiroEnv, ShiroRatView } from './shiro';
import { tellPulse } from './shiro';

/**
 * P5-022 the hired market cat in the world: a `MarketCatBrain` on a moving cat (`CatWalker`, look `market`: the orange tabby
 * tom with the torn ear and the strap of a fishmonger's apron round his neck). Senses (sight `MARKET_SIGHT`, hearing x1.5 of
 * the rat's noises, the close sense, pepper blind), the brain's orders on the walker (go, stand and face, crouch with the
 * tell, the leap, the eating crouch with the head down over the scrap, chewing), the bus events (`ai:marketcat`) and the HUD
 * eye. Stepped by `CatSystem` before its walker.
 */
export const MARKET_SIGHT: ArchetypeTuning = {
  eyeHeight: MARKET.sight.eyeHeight,
  visionHalfAngleDeg: MARKET.sight.halfAngleDeg,
  visionRange: MARKET.sight.range,
  peripheralHalfAngleDeg: MARKET.sight.halfAngleDeg,
  peripheralRange: 0,
  fillRate: MARKET.sight.fillRate,
  lightFloor: MARKET.sight.lightFloor,
  hearing: MARKET.hearing,
  decayPerSec: MARKET.sight.decayPerSec,
  decayDelay: MARKET.sight.decayDelay,
};

export interface MarketCatSpawn {
  id: string;
  /** Its post: where it guards and the way it faces there (the exit it watches). */
  post: MarketSpot;
  /** Where it lurks until the ambush trigger (`cat:ambush`); none: it guards from the start. */
  lurk?: MarketSpot | null;
}

/** What a market cat senses with (the hunter's env: the rat, light, sight lines, smoke, masking, the sim clock). */
export type MarketEnv = Pick<ShiroEnv, 'player' | 'light' | 'occluded' | 'smoke' | 'masking' | 'now'>;

export interface MarketCatInfo {
  id: string;
  state: MarketState;
  stateTime: number;
  pos: Vec3Tuple;
  yaw: number;
  mode: string;
  post: Vec3Tuple;
  postYaw: number;
  sight: number;
  rate: number;
  seen: boolean;
  scrap: string | null;
  eatAt: Vec3Tuple | null;
  aim: Vec3Tuple | null;
  leap: { from: Vec3Tuple; to: Vec3Tuple; time: number } | null;
  hunting: boolean;
  lurable: boolean;
  blind: number;
  ratDist: number | null;
  /** The angle (rad) between where it faces and the rat (0 straight ahead, pi behind). */
  ratOff: number | null;
  eye: { state: string; meter: number };
  caught: boolean;
}

const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const r3 = (v: Vec3Tuple): Vec3Tuple => [+v[0].toFixed(3), +v[1].toFixed(3), +v[2].toFixed(3)];

/**
 * The eating crouch: the head down over the scrap (rad, + nose down) and the chewing nod (rad and Hz). P6-064: `neck` the share
 * of the nod the raised neck carries (over 1: the skull turns back up a little, so the head comes down without the muzzle
 * going into the floor).
 */
export const EAT_POSE = { pitch: 0.42, chew: 0.05, chewHz: 2.6, neck: 1.04 } as const;

export class MarketCat {
  readonly brain: MarketCatBrain;
  readonly sight: DetectionMeter;
  private rate = 0;
  private seen = false;
  private heard: { pos: Vec3Tuple; radius: number } | null = null;
  private ratPrev: Vec3Tuple | null = null;
  private ratVel: [number, number] = [0, 0];
  private lastGo: { to: Vec3Tuple; gait: string; t: number } | null = null;
  private wasAir = false;
  private look = { yaw: 0, pitch: 0, neck: 0.75 };
  private age = 0;
  private readonly off: () => void;
  private lastRat: ShiroRatView | null = null;
  /** Scrap events for the cat system (it keeps the scraps' takers and eaters). */
  readonly scrapEvents: Array<Extract<MarketEvent, { type: 'eat' | 'ate' | 'leave' }>> = [];

  constructor(
    readonly walker: CatWalker,
    readonly spec: MarketCatSpawn,
    private readonly nav: () => CatNav | null,
    private readonly bus: EventBus<GameEvents>,
    private readonly env: MarketEnv,
  ) {
    this.brain = new MarketCatBrain({ at: [...spec.post.at], yaw: spec.post.yaw }, spec.lurk ? { at: [...spec.lurk.at], yaw: spec.lurk.yaw } : null);
    this.sight = new DetectionMeter('cat', MARKET_SIGHT);
    this.off = bus.on('noise:emit', (e) => {
      if ((e.source ?? '') !== 'player' || this.walker.frozen) return;
      const p = this.walker.pos;
      const ear: Vec3Tuple = [p[0], p[1] + 0.2, p[2]];
      const d = Math.hypot(e.pos[0] - ear[0], e.pos[1] - ear[1], e.pos[2] - ear[2]);
      if (d <= e.radius * MARKET.hearing * maskingAt(this.env.masking(), p)) this.heard = { pos: [...e.pos], radius: e.radius };
    });
  }

  get id(): string {
    return this.walker.spec.id;
  }

  get state(): MarketState {
    return this.brain.state;
  }

  get seesRat(): boolean {
    return this.seen;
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
    const blind = this.brain.blindT > 0;
    if (pv) {
      if (this.ratPrev && dt > 0) {
        const k = Math.min(1, dt * 6);
        this.ratVel = [this.ratVel[0] + ((pv.pos[0] - this.ratPrev[0]) / dt - this.ratVel[0]) * k, this.ratVel[1] + ((pv.pos[2] - this.ratPrev[2]) / dt - this.ratVel[1]) * k];
      }
      this.ratPrev = [...pv.pos];
    }
    const st = this.brain.state;
    const hunting = this.brain.hunting;
    this.rate = 0;
    const eyes = st !== 'caught' && senseOpen('sight', blind);
    if (pv && eyes) {
      const p = perceive(
        { archetype: 'cat', pos, yaw: this.walker.yaw + this.look.yaw, tuning: MARKET_SIGHT },
        { pos: pv.pos, movement: pv.movement, hidden: pv.hidden || pv.squeezed, scale: pv.scale, ...(pv.reared ? { reared: true } : {}) },
        { light: env.light(), occluded: env.occluded, ...(env.smoke ? { smoke: env.smoke } : {}) },
      );
      this.rate = p.rate;
      this.sight.update(dt, p.rate > 0 ? { rate: p.rate, pos: pv.pos } : null);
    } else this.sight.update(dt, null);
    const close = !!pv && senseOpen('close', blind) && st !== 'caught' && !pv.hidden && !pv.squeezed && flat(pv.pos, pos) < MARKET.closeSense && Math.abs(pv.pos[1] - pos[1]) < 0.5;
    const glimpse = this.rate >= NOTICE_FLOOR;
    this.seen = !!pv && (close || (glimpse && (hunting || this.sight.value >= THRESHOLDS.suspicious)));
    let clear = false;
    if (pv && flat(pv.pos, pos) <= SHIRO.pounce.range + SHIRO.pounce.maxLead + 0.05) clear = leapLift(pos, pv.pos, env.occluded) !== null;
    const mode = this.walker.mover.mode;
    const landed = this.wasAir && mode !== 'air';
    this.wasAir = mode === 'air';
    const rat: ShiroRat | null = pv ? { pos: [...pv.pos], vel: [...this.ratVel], hidden: pv.hidden, squeezed: pv.squeezed, dodging: pv.dodging, sprinting: pv.movement === 'sprint', spot: pv.spot } : null;
    const sense: MarketSense = {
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
    };
    this.heard = null;
    const cmd = this.brain.tick(dt, sense);
    this.flush();
    this.act(cmd, dt);
  }

  /** The brain's events onto the bus (and the scrap bookkeeping for the cat system). */
  flush(): void {
    for (const e of this.brain.events) this.onEvent(e);
    this.brain.events.length = 0;
  }

  private emit(type: string, o: { from?: string; to?: string; reason?: string; data?: Record<string, unknown> } = {}): void {
    this.bus.emit('ai:marketcat', { id: this.id, type, pos: r3(this.walker.pos), ...o });
  }

  private onEvent(e: MarketEvent): void {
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
      case 'ambush':
        this.bus.emit('sfx:play', { id: 'sfx_cat_growl', pos: at(p) });
        this.emit('ambush', { data: { to: r3(e.to) } });
        return;
      case 'lure':
        this.emit('lure', { data: { scrap: e.scrap, at: r3(e.at), dist: e.dist } });
        return;
      case 'eat':
        this.scrapEvents.push(e);
        this.bus.emit('sfx:play', { id: 'sfx_cat_eating', pos: at(p, 0.1) });
        this.emit('eat', { data: { scrap: e.scrap, yaw: +this.walker.yaw.toFixed(3) } });
        return;
      case 'ate':
      case 'leave':
        this.scrapEvents.push(e);
        this.emit(e.type, { data: { scrap: e.scrap, ...(e.type === 'leave' ? { why: e.why } : {}) } });
        return;
    }
  }

  /** The brain's order on the walker. */
  private act(cmd: MarketCommand, dt: number): void {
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
        const again = !L || L.gait !== cmd.gait || (flat(L.to, to) > 0.3 && now - L.t >= 0.25) || (w.mover.idle && flat(pos, to) > 0.1 && now - L.t >= 0.5);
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
        this.lastGo = null;
        break;
    }
    // The head looks where the brain looks (eased); eating, it hangs over the scrap and nods as it chews.
    let want = { yaw: 0, pitch: 0, neck: 0.75 };
    if (cmd.eat) {
      const y = cmd.look ? wrap(Math.atan2(cmd.look[0] - pos[0], cmd.look[2] - pos[2]) - w.yaw) : 0;
      want = { yaw: clamp(y, -0.3, 0.3), pitch: EAT_POSE.pitch + EAT_POSE.chew * Math.sin(2 * Math.PI * EAT_POSE.chewHz * this.age), neck: EAT_POSE.neck };
    } else if (cmd.look && flat(cmd.look, pos) > 0.05) {
      const y = wrap(Math.atan2(cmd.look[0] - pos[0], cmd.look[2] - pos[2]) - w.yaw);
      const pitch = Math.atan2(pos[1] + MARKET.sight.eyeHeight - cmd.look[1], flat(cmd.look, pos));
      want = { yaw: clamp(y, -1.1, 1.1), pitch: clamp(pitch * 0.7, -0.5, 0.5), neck: 0.75 };
    }
    const k = 1 - Math.exp(-8 * dt);
    this.look.yaw += (want.yaw - this.look.yaw) * k;
    this.look.pitch += (want.pitch - this.look.pitch) * k;
    this.look.neck += (want.neck - this.look.neck) * k;
    w.look = Math.abs(this.look.yaw) + Math.abs(this.look.pitch) > 0.01 ? { ...this.look } : null;
    const st = this.brain.state;
    const hunt = st === 'chase' || st === 'pounce' || st === 'recover';
    w.pupil = hunt ? 0.45 : st === 'eat' ? 0.8 : 1.0;
    w.eyeWide = st === 'pounce' ? 0.3 : hunt ? 0.15 : 0;
  }

  /** P4-007 pepper (its sneeze and the event come from `CatSystem.pepper`): blind `seconds`. */
  pepper(seconds: number): void {
    this.brain.pepper(seconds);
    this.seen = false;
    this.rate = 0;
    this.flush();
    this.emit('blind', { data: { seconds } });
  }

  /** P4-007 firecracker at `at` (masking ignored, hearing x1.5): it looks at it 2 s. */
  hearBang(at: Vec3Tuple, radius: number): { did: 'look' | 'none'; dist: number } | null {
    const p = this.walker.pos;
    const dist = Math.hypot(at[0] - p[0], at[1] - p[1], at[2] - p[2]);
    if (dist > radius * MARKET.hearing) return null;
    const ok = this.brain.hearBang(at);
    this.flush();
    return { did: ok ? 'look' : 'none', dist };
  }

  /** The trigger: springs its ambush (lurk to its post). */
  ambush(): boolean {
    const ok = this.brain.ambush();
    this.flush();
    return ok;
  }

  /** A scrap turns it (when it may be turned). */
  lure(scrap: { id: string; at: Vec3Tuple }): boolean {
    const ok = this.brain.lure(scrap, this.walker.pos);
    this.flush();
    return ok;
  }

  /** The HUD eye: like Shiro's (red on the hunt, orange in the tell and a search, hidden calm or eating). */
  eye(): { state: string; meter: number; music: string; pulse?: number } {
    const b = this.brain;
    const st = b.state;
    const m = this.sight.value;
    if (st === 'chase' || (st === 'pounce' && b.leap) || st === 'caught') return { state: 'alert', meter: 1, music: 'chase' };
    if (st === 'pounce') return { state: 'investigate', meter: Math.min(0.99, 0.6 + 0.4 * (b.stateT / SHIRO.pounce.tell)), music: 'chase', pulse: tellPulse(b.stateT) };
    if (st === 'recover' || st === 'blind' || st === 'look') return { state: 'search', meter: Math.max(0.6, m), music: 'search' };
    if (m >= THRESHOLDS.suspicious) return { state: 'suspicious', meter: m, music: 'suspicious' };
    return { state: 'idle', meter: Math.min(0.29, m), music: 'calm' };
  }

  info(): MarketCatInfo {
    const d = this.brain.describe();
    const pv = this.lastRat;
    const w = this.walker;
    const off = pv && flat(pv.pos, w.pos) > 0.01 ? Math.abs(wrap(Math.atan2(pv.pos[0] - w.pos[0], pv.pos[2] - w.pos[2]) - w.yaw)) : null;
    return {
      id: this.id,
      state: d.state,
      stateTime: d.t,
      pos: r3(w.pos),
      yaw: +w.yaw.toFixed(3),
      mode: w.mover.mode,
      post: r3(this.brain.post.at),
      postYaw: +this.brain.post.yaw.toFixed(3),
      sight: +this.sight.value.toFixed(3),
      rate: +this.rate.toFixed(3),
      seen: this.seen,
      scrap: d.scrap,
      eatAt: d.eatAt ? r3(d.eatAt) : null,
      aim: d.aim ? r3(d.aim) : null,
      leap: d.leap ? { from: r3(d.leap.from), to: r3(d.leap.to), time: +d.leap.time.toFixed(3) } : null,
      hunting: this.brain.hunting,
      lurable: this.brain.lurable,
      blind: d.blind,
      ratDist: pv ? +flat(pv.pos, w.pos).toFixed(3) : null,
      ratOff: off === null ? null : +off.toFixed(3),
      eye: this.eye(),
      caught: d.state === 'caught',
    };
  }

  dispose(): void {
    this.off();
  }
}
