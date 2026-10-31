import type { Vec3Tuple } from '../../core/events';
import { hashSeed } from '../../core/rng';
import { hash01 } from '../../systems/rafts';
import type { Beam } from '../ai/beam';
import { DetectionMeter, type DetectionState } from '../ai/detection';
import { guardGain, hear, type MaskingZone, type Stimulus } from '../ai/hearing';
import { perceive, sighted, type Observer, type Perception, type SightEnv } from '../ai/perception';
import { ARCHETYPES, THRESHOLDS, type ArchetypeTuning, type GazeBand, type Movement } from '../ai/tuning';
import { TAKEDOWN } from '../../systems/takedown';

/**
 * P5-006 Dobu-kai camp stealth (GAME.md "Chapter 4 systems", Dobu-kai camp stealth), the pure part: the numbers, a patrol
 * route and its walker (1.0 m/s, a 2 s look at every corner, a partner a body behind), a sentry's lighter lamp (its sweep and
 * its flicker), and `CampMind`, one camp rat's senses and decisions on the shared detection meter (suspicious,
 * investigating, alert). `RivalRat` (`rival.ts`) moves the body as the mind says; `RivalSystem` (`rivals.ts`) feeds it the
 * noises, shares a pair's alarm and carries a whistle to every rival within 12 m.
 *
 * A camp rat sees with `perceive` (the human stealth rules: cone, range, light, movement, size, occlusion, hiding) through its
 * archetype row (`dobu_grunt`, `dobu_sentry` in `ai/tuning.ts`) with a rat's gaze band, and hears with `hear` (noise radius
 * times its ear, masking). A sentry's lamp is a `Beam` (range 12 m, no movement floor): inside its cone a rat is seen out
 * to 12 m, by the lamp's own light while it is lit. In a flicker gap the lamp is out: no beam and no light from it.
 */
const deg = (d: number): number => (d * Math.PI) / 180;

export const CAMP = {
  /**
   * Patrol: walk speed (m/s), the look at each corner (s), its sweep (rad either side), the pair gap (m along the route, about
   * a body), the slot tolerance (m: a follower within it counts as in its place), and how far off its place a rat still
   * closes in along the route (m; farther it walks there on the nav grid first).
   */
  patrol: { speed: 1.0, pause: 2.0, look: 0.55, gap: 0.6, slot: 0.12, join: 0.4 },
  /** Eye height over the feet at scale 1 (m). */
  eye: 0.09,
  /** Gaze bands: a grunt looks level (a rat high on a shelf over it is not seen), a sentry on a tower looks down. */
  band: { grunt: { down: 60, up: 35 } as GazeBand, sentry: { down: 90, up: 25 } as GazeBand },
  /** Investigating: walk to the spot (m/s), arrive within (m; a body: `body`), then look round `look` s sweeping `sweep` rad. */
  investigate: { speed: 1.0, arrive: 0.3, body: 0.45, look: 3.0, sweep: 0.9 },
  /**
   * A sentry: the lamp's sweep (rad either side of its post's heading) and period (s), how far out on the floor it aims (m),
   * its turn rate while it tracks a spot (rad/s), and how long it keeps an alert without seeing him before it calms (s).
   */
  sentry: { sweep: 0.3, period: 8, aim: 2.6, track: 2.4, lost: 5 },
  /**
   * The lighter lamp: a spot cone of 25 degrees (12.5 half angle), lit 7 m (the light), seen by 12 m (the sight), a warm
   * flame colour. Flicker: the flame sputters for `sputter` s, then is out for `gap` s while the sentry strikes the lighter
   * again, every 6 to 9 s (seeded). P5-006 tuned the gap from 0.4 to 1.5 s (decisions.md 2026-10-29): a 0.4 s blink could not
   * be crossed at any speed; 0.4 s is now the sputter that warns of it.
   */
  lamp: { angle: deg(12.5), penumbra: 0.45, range: 7, sight: 12, intensity: 60, decay: 1.2, color: 0xffa860, flicker: { every: [6, 9] as const, gap: 1.5, sputter: 0.4 } },
  /** The whistle: heard 8 m (the noise, ignores masking), and every rival within 12 m hunts. */
  whistle: { noise: 8, call: 12 },
  /** A down rat seen within `range` m raises a patrol's meter to `level` (investigating, never alert). */
  body: { level: 0.65, range: 5 },
  /** Where the meter rests after a search found nothing (the guards' rule). */
  calm: 0.1,
  /** A sentry's floor cone colour factor (faint: its wide cone from a tower covers much floor). */
  sentryCone: 0.4,
} as const;

/** A patrol route: a closed loop through its corners (a two point route walks there and back). */
export class PatrolRoute {
  readonly points: Vec3Tuple[];
  /** Station (m along the loop) of each corner. */
  readonly corners: number[];
  readonly length: number;

  constructor(points: readonly Vec3Tuple[]) {
    if (points.length < 2) throw new Error('a patrol route needs 2 points or more');
    this.points = points.map((p) => [p[0], p[1], p[2]] as Vec3Tuple);
    this.corners = [];
    let s = 0;
    for (let i = 0; i < this.points.length; i++) {
      this.corners.push(s);
      const a = this.points[i] as Vec3Tuple;
      const b = this.points[(i + 1) % this.points.length] as Vec3Tuple;
      s += Math.hypot(b[0] - a[0], b[2] - a[2]);
    }
    this.length = s;
  }

  wrap(s: number): number {
    const L = this.length;
    return ((s % L) + L) % L;
  }

  /** The point and the heading at station `s` (the heading of the leg it is on; a corner gives its outgoing leg). */
  at(s: number): { pos: Vec3Tuple; yaw: number; leg: number } {
    const w = this.wrap(s);
    let i = this.points.length - 1;
    for (let k = 0; k < this.corners.length; k++) {
      const next = k + 1 < this.corners.length ? (this.corners[k + 1] as number) : this.length;
      if (w < next - 1e-9) {
        i = k;
        break;
      }
    }
    const a = this.points[i] as Vec3Tuple;
    const b = this.points[(i + 1) % this.points.length] as Vec3Tuple;
    const len = Math.max(1e-9, Math.hypot(b[0] - a[0], b[2] - a[2]));
    const u = Math.min(1, Math.max(0, (w - (this.corners[i] as number)) / len));
    return { pos: [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u], yaw: Math.atan2(b[0] - a[0], b[2] - a[2]), leg: i };
  }

  /** The heading of the leg that arrives at corner `i`. */
  inYaw(i: number): number {
    const n = this.points.length;
    const a = this.points[(i - 1 + n) % n] as Vec3Tuple;
    const b = this.points[i % n] as Vec3Tuple;
    return Math.atan2(b[0] - a[0], b[2] - a[2]);
  }

  /** The station of the closest point of the loop to `p` (floor plane). */
  nearest(p: Vec3Tuple): number {
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < this.points.length; i++) {
      const a = this.points[i] as Vec3Tuple;
      const b = this.points[(i + 1) % this.points.length] as Vec3Tuple;
      const dx = b[0] - a[0];
      const dz = b[2] - a[2];
      const L2 = dx * dx + dz * dz;
      const u = L2 > 1e-12 ? Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[2] - a[2]) * dz) / L2)) : 0;
      const d = Math.hypot(a[0] + dx * u - p[0], a[2] + dz * u - p[2]);
      if (d < bd) {
        bd = d;
        best = (this.corners[i] as number) + u * Math.sqrt(L2);
      }
    }
    return this.wrap(best);
  }

  /** Distance (m, along the loop, forward) from `s` to the next corner strictly ahead, and that corner's index. */
  toNextCorner(s: number): { d: number; i: number } {
    const w = this.wrap(s);
    for (let k = 0; k < this.corners.length; k++) {
      const c = this.corners[k] as number;
      if (c > w + 1e-6) return { d: c - w, i: k };
    }
    return { d: this.length - w, i: 0 };
  }
}

/**
 * Walks a patrol route at `CAMP.patrol.speed`, stopping `pause` s at every corner to look round (a sweep of `look` rad either
 * side of the next leg). `hold` freezes it (the rat stopped to look at something, or waits for its partner).
 */
export class PatrolWalker {
  s: number;
  /** Seconds of the corner look left (0: walking). */
  pauseLeft = 0;
  /** The corner it stands at (while paused), else -1. */
  corner = -1;
  /** Corners reached so far. */
  turns = 0;

  constructor(
    readonly route: PatrolRoute,
    start = 0,
    private readonly speed: number = CAMP.patrol.speed,
    private readonly pause: number = CAMP.patrol.pause,
  ) {
    this.s = route.wrap(start);
  }

  step(dt: number, hold = false): void {
    if (hold) return;
    if (this.pauseLeft > 0) {
      this.pauseLeft = Math.max(0, this.pauseLeft - dt);
      if (this.pauseLeft === 0) this.corner = -1;
      return;
    }
    const left = this.speed * dt;
    const next = this.route.toNextCorner(this.s);
    if (next.d <= left + 1e-9) {
      this.s = this.route.wrap((this.route.corners[next.i] as number) + 0);
      this.pauseLeft = this.pause;
      this.corner = next.i;
      this.turns++;
    } else this.s = this.route.wrap(this.s + left);
  }

  /** Walking (not paused at a corner). */
  get walking(): boolean {
    return this.pauseLeft <= 0;
  }

  /** Feet and the heading it looks along now: the leg's heading walking; at a corner the next leg's, swept round. */
  pose(): { pos: Vec3Tuple; yaw: number; look: number } {
    const p = this.route.at(this.s);
    if (this.pauseLeft <= 0) return { pos: p.pos, yaw: p.yaw, look: 0 };
    return { pos: p.pos, yaw: p.yaw, look: cornerLook(1 - this.pauseLeft / this.pause) };
  }
}

/** The look at a corner over its pause (u 0 to 1): to one side, to the other, back to the leg ahead. */
export function cornerLook(u: number, sweep: number = CAMP.patrol.look): number {
  const k = Math.min(1, Math.max(0, u));
  return sweep * Math.sin(2 * Math.PI * k) * Math.min(1, k * 6);
}

export type LampPhase = 'on' | 'sputter' | 'gap';

/**
 * A lighter lamp's flicker: lit, then a `sputter` s stutter, then out for `gap` s, every 6 to 9 s (seeded per lamp); `t` is its
 * own clock (seconds since the lamp was lit). Pure.
 */
export class LampFlicker {
  t = 0;
  /** Start of the next (or current) gap, and its index. */
  private gapAt: number;
  private k = 0;
  private readonly seed: number;

  constructor(seed: string | number, start = 0) {
    this.seed = typeof seed === 'number' ? seed | 0 : hashSeed(seed) | 0;
    this.gapAt = this.interval(0);
    this.advance(start);
  }

  private interval(k: number): number {
    const e = CAMP.lamp.flicker.every;
    // Mixed through the string hash: seeds one letter apart (tower_a, tower_b) must not flicker in step.
    return e[0] + (e[1] - e[0]) * hash01(`${this.seed}#${k}`, k);
  }

  /** Moves the clock on (s). */
  advance(dt: number): void {
    this.t += dt;
    const G = CAMP.lamp.flicker.gap;
    while (this.t >= this.gapAt + G) {
      this.k++;
      this.gapAt += G + this.interval(this.k);
    }
  }

  get phase(): LampPhase {
    const F = CAMP.lamp.flicker;
    if (this.t >= this.gapAt) return 'gap';
    if (this.t >= this.gapAt - F.sputter) return 'sputter';
    return 'on';
  }

  /** The flame's strength now: about 1 lit (a small live waver), a stutter in the sputter, 0 in a gap. */
  get factor(): number {
    const ph = this.phase;
    if (ph === 'gap') return 0;
    if (ph === 'sputter') {
      const u = (this.t - (this.gapAt - CAMP.lamp.flicker.sputter)) / CAMP.lamp.flicker.sputter;
      return Math.max(0.15, 0.55 + 0.45 * Math.sin(this.t * 47) * Math.cos(this.t * 23) - 0.3 * u);
    }
    return 0.94 + 0.06 * Math.sin(this.t * 13.1) * Math.sin(this.t * 7.7 + 1.3);
  }

  /** Seconds of the current gap left (0 when lit). */
  get gapLeft(): number {
    return this.phase === 'gap' ? Math.max(0, this.gapAt + CAMP.lamp.flicker.gap - this.t) : 0;
  }

  /** Seconds until the next gap starts (0 inside one). */
  get nextGapIn(): number {
    return this.phase === 'gap' ? 0 : Math.max(0, this.gapAt - this.t);
  }

  /** Staging: moves the clock so the next gap (`gap`) or its sputter (`sputter`) starts in `offset` s (forward only). */
  seek(to: 'gap' | 'sputter', offset = 0): void {
    const target = to === 'gap' ? this.gapAt : this.gapAt - CAMP.lamp.flicker.sputter;
    const want = target - offset;
    if (this.phase === 'gap' || want < this.t) {
      // In a gap now, or too close: go to the next one.
      this.advance(this.gapLeft + 1e-6);
      this.seek(to, offset);
      return;
    }
    this.advance(want - this.t);
  }
}

/** A sentry's post heading swept: `base` plus `sweep` sin(2 pi t / period). */
export const sweepYaw = (base: number, t: number, sweep: number = CAMP.sentry.sweep, period: number = CAMP.sentry.period): number => base + sweep * Math.sin((2 * Math.PI * t) / period);

/**
 * The lamp's beam from a sentry's head: lens `lens` (world), aimed at the floor point `aim` (world). Range is the sight's 12 m;
 * no movement floor (a still rat is not picked out by a flame).
 */
export function lampBeam(lens: Vec3Tuple, aim: Vec3Tuple): Beam {
  const dx = aim[0] - lens[0];
  const dy = aim[1] - lens[1];
  const dz = aim[2] - lens[2];
  const l = Math.max(1e-6, Math.hypot(dx, dy, dz));
  return { pos: [...lens], dir: [dx / l, dy / l, dz / l], angle: CAMP.lamp.angle, range: CAMP.lamp.sight, moveFloor: 0 };
}

/** Who a whistle at `from` calls to hunt: every rival within `reach` m (3D) that is up and not already on him. */
export function whistleCalls(from: Vec3Tuple, rats: ReadonlyArray<{ id: string; pos: Vec3Tuple; act: CampAct | 'none' }>, reach: number = CAMP.whistle.call, self?: string): string[] {
  const out: string[] = [];
  for (const r of rats) {
    if (r.id === self || r.act === 'down' || r.act === 'hunt') continue;
    if (Math.hypot(r.pos[0] - from[0], r.pos[1] - from[1], r.pos[2] - from[2]) <= reach) out.push(r.id);
  }
  return out;
}

export type CampRole = 'grunt' | 'sentry';

/**
 * What a camp rat is doing: a grunt `patrol`s (or stands its post), stops and looks (`wary`, suspicious), walks to the spot
 * (`investigate`), looks round there (`look`), walks back to its route (`return`), or `hunt`s (the fight AI, `rival.ts`); a
 * sentry `watch`es (the sweep) or `track`s a spot with its lamp. `down`: stunned or asleep (a body the others find).
 */
export type CampAct = 'patrol' | 'wary' | 'investigate' | 'look' | 'return' | 'hunt' | 'watch' | 'track' | 'down' | 'search';

export interface CampFoe {
  pos: Vec3Tuple;
  movement: Movement;
  hidden: boolean;
  out: boolean;
  reared?: boolean;
  scale?: number;
}

export interface CampPeer {
  id: string;
  pos: Vec3Tuple;
  down: boolean;
  scale: number;
}

export interface CampSelf {
  pos: Vec3Tuple;
  /** Where the eyes point (body heading plus a look). */
  yaw: number;
  scale: number;
}

export type CampEvent =
  | { kind: 'act'; from: CampAct; to: CampAct; reason: string }
  | { kind: 'meter'; from: DetectionState; to: DetectionState }
  | { kind: 'bark'; state: string }
  | { kind: 'whistle'; at: Vec3Tuple }
  | { kind: 'body'; id: string; pos: Vec3Tuple };

/** The archetype row of a role, with the eyes at `CAMP.eye` x scale. */
export function campTuning(role: CampRole, scale = 1): ArchetypeTuning {
  const a = ARCHETYPES[role === 'sentry' ? 'dobu_sentry' : 'dobu_grunt'];
  return { ...a, eyeHeight: CAMP.eye * scale };
}

/**
 * One camp rat's senses and decisions (pure). `sense` each step (sight of Haru, bodies of downed mates), `hear` for each noise,
 * then the rat reads `act`, `goal` and `events`. Moving (the route, the walk to a spot, the lamp's aim) is the rat's job; it
 * reports back with `arrived`, `returned`, `stepLook` and `lostHunt`.
 */
export class CampMind {
  readonly meter: DetectionMeter;
  act: CampAct;
  /** Where it investigates (the last known spot, or a body). */
  goal: Vec3Tuple | null = null;
  /** The goal is a body (it stops a little further off). */
  bodyGoal = false;
  lookT = 0;
  /** Whistled in this alert (a sentry whistles once until it calms). */
  whistled = false;
  /** Bodies already found (each is reported once). */
  readonly bodies = new Set<string>();
  /** This step's sight of Haru (null: none tried). */
  last: Perception | null = null;
  /** Events since the rat last drained them. */
  readonly events: CampEvent[] = [];
  private tuningCache: { scale: number; t: ArchetypeTuning } | null = null;

  constructor(readonly role: CampRole) {
    this.meter = new DetectionMeter(role === 'sentry' ? 'dobu_sentry' : 'dobu_grunt');
    this.act = role === 'sentry' ? 'watch' : 'patrol';
  }

  private tuning(scale: number): ArchetypeTuning {
    if (!this.tuningCache || this.tuningCache.scale !== scale) this.tuningCache = { scale, t: campTuning(this.role, scale) };
    return this.tuningCache.t;
  }

  observer(self: CampSelf, lamp: Beam | null): Observer {
    return { archetype: this.role === 'sentry' ? 'dobu_sentry' : 'dobu_grunt', pos: self.pos, yaw: self.yaw, tuning: this.tuning(self.scale), band: CAMP.band[this.role], beam: lamp };
  }

  /** Not sensing: hunting (the fight AI's own eyes) or down. */
  get idleSenses(): boolean {
    return this.act === 'hunt' || this.act === 'down';
  }

  /** One step of sight: Haru (lit as `env.light` says), then any downed mate in view. */
  sense(dt: number, self: CampSelf, foe: CampFoe | null, env: SightEnv, lamp: Beam | null, peers: readonly CampPeer[] = []): void {
    if (this.idleSenses) return;
    const obs = this.observer(self, lamp);
    let seen: { rate: number; pos: Vec3Tuple } | null = null;
    this.last = null;
    if (foe && !foe.out) {
      const p = perceive(obs, { pos: foe.pos, movement: foe.movement, hidden: foe.hidden, ...(foe.scale !== undefined ? { scale: foe.scale } : {}), ...(foe.reared ? { reared: true } : {}) }, env);
      this.last = p;
      if (sighted(p) && p.rate > 0) seen = { rate: p.rate, pos: [...foe.pos] };
    }
    const before = this.meter.state;
    this.meter.update(dt, seen);
    this.settle(before, 'seen');
    // A mate lying stunned or asleep: once each, it goes to look (investigating, never alert).
    for (const b of peers) {
      if (!b.down || this.bodies.has(b.id) || this.idleSenses) continue;
      const pb = perceive(obs, { pos: b.pos, movement: 'walk', hidden: false, scale: b.scale }, { ...env, light: Math.max(env.light, 0.5) });
      if (!sighted(pb) || pb.distance > CAMP.body.range) continue;
      this.bodies.add(b.id);
      const was = this.meter.state;
      const gain = Math.max(0, CAMP.body.level - this.meter.value);
      if (gain > 0) this.meter.stimulate(gain, [...b.pos]);
      this.meter.lastKnown = [...b.pos];
      this.events.push({ kind: 'body', id: b.id, pos: [...b.pos] });
      this.events.push({ kind: 'bark', state: 'body_found' });
      if (this.meter.state !== was) this.events.push({ kind: 'meter', from: was, to: this.meter.state });
      if (this.role === 'grunt' && this.act !== 'investigate') {
        this.goal = [...b.pos];
        this.bodyGoal = true;
        this.setAct('investigate', 'body', false);
      } else if (this.role === 'sentry' && this.act === 'watch') this.setAct('track', 'body', false);
    }
  }

  /** A noise (`noise:emit` as a stimulus) heard through the masking where it stands. */
  hear(stim: Stimulus, self: CampSelf, zones: readonly MaskingZone[]): number {
    if (this.idleSenses) return 0;
    const h = hear(stim, { archetype: this.role === 'sentry' ? 'dobu_sentry' : 'dobu_grunt', pos: self.pos, hearing: this.tuning(self.scale).hearing, height: 0.12 }, zones);
    const g = guardGain(stim, h);
    if (g <= 0) return 0;
    const before = this.meter.state;
    this.meter.stimulate(g, [...stim.pos]);
    this.settle(before, 'heard');
    return g;
  }

  /** The partner's alarm (a patrol pair shares what one of them found): raised to `value` at `at`. */
  share(value: number, at: Vec3Tuple): void {
    if (this.idleSenses || value <= this.meter.value) return;
    const before = this.meter.state;
    this.meter.stimulate(value - this.meter.value, [...at]);
    this.settle(before, 'partner');
  }

  /** A sentry's whistle reached it: a grunt hunts (it knows where), a sentry turns its lamp there. */
  called(at: Vec3Tuple): void {
    if (this.idleSenses) return;
    const before = this.meter.state;
    const want = this.role === 'sentry' ? THRESHOLDS.investigating + 0.05 : 1;
    if (this.meter.value < want) this.meter.stimulate(want - this.meter.value, [...at]);
    this.meter.lastKnown = [...at];
    this.settle(before, 'whistle');
  }

  /** Reached the spot it went to investigate: look round there. */
  arrived(): void {
    if (this.act !== 'investigate') return;
    this.lookT = 0;
    this.setAct('look', 'arrived', false);
  }

  /** Looking round: after `investigate.look` s with nothing (P5-011: a dazed `search`, `TAKEDOWN.search` s), it gives up calm (0.1) and walks back. */
  stepLook(dt: number): void {
    if (this.act !== 'look' && this.act !== 'search') return;
    this.lookT += dt;
    if (this.lookT < (this.act === 'search' ? TAKEDOWN.search : CAMP.investigate.look)) return;
    const was = this.meter.state;
    this.meter.calm(CAMP.calm);
    if (this.meter.state !== was) this.events.push({ kind: 'meter', from: was, to: this.meter.state });
    this.bodyGoal = false;
    this.goal = null;
    this.setAct('return', 'searched', false);
  }

  /** Back on its route (or post): patrolling again. */
  returned(): void {
    if (this.act !== 'return') return;
    this.setAct(this.role === 'sentry' ? 'watch' : 'patrol', 'home', false);
    this.events.push({ kind: 'bark', state: 'back_to_work' });
  }

  /** The hunt is over (the fight AI lost him, or the fight ended): calm, back to the route. */
  lostHunt(reason = 'lost'): void {
    if (this.act !== 'hunt') return;
    this.meter.reset();
    this.meter.stimulate(CAMP.calm, this.meter.lastKnown ?? [0, 0, 0]);
    this.goal = null;
    this.setAct('return', reason, false);
  }

  /** Stunned or asleep: senses off, the meter cleared. */
  knockDown(): void {
    this.meter.reset();
    this.goal = null;
    this.whistled = false;
    this.setAct('down', 'down', false);
  }

  /**
   * Up again: it looks round where it lies, then goes back. P5-011 `dazed` (a grunt's takedown stun ran out): it knows
   * something put it down there, so it wakes investigating (`search` act, `TAKEDOWN.search` s of looking round the spot,
   * then it walks back calm as after any search).
   */
  wake(dazed = false, at?: Vec3Tuple): void {
    if (this.act !== 'down') return;
    this.lookT = 0;
    if (dazed && this.role === 'grunt') {
      this.goal = null;
      this.bodyGoal = false;
      this.setAct('search', 'woke_dazed', false);
      const was = this.meter.state;
      const want = THRESHOLDS.investigating + 0.02;
      if (this.meter.value < want) this.meter.stimulate(want - this.meter.value, [...(at ?? this.meter.lastKnown ?? [0, 0, 0])]);
      if (this.meter.state !== was) this.events.push({ kind: 'meter', from: was, to: this.meter.state });
      this.events.push({ kind: 'bark', state: 'investigating' });
      return;
    }
    this.setAct(this.role === 'sentry' ? 'watch' : 'look', 'woke', false);
  }

  private setAct(to: CampAct, reason: string, bark = true): void {
    if (to === this.act) return;
    const from = this.act;
    this.act = to;
    this.events.push({ kind: 'act', from, to, reason });
    if (!bark) return;
    if (to === 'wary') this.events.push({ kind: 'bark', state: 'suspicious' });
    else if (to === 'investigate') this.events.push({ kind: 'bark', state: 'investigating' });
    else if (to === 'track') this.events.push({ kind: 'bark', state: this.meter.state === 'investigating' ? 'investigating' : 'suspicious' });
  }

  /** The act the meter's state calls for. */
  private settle(before: DetectionState, reason: string): void {
    const st = this.meter.state;
    if (st !== before) this.events.push({ kind: 'meter', from: before, to: st });
    if (this.idleSenses) return;
    const lk = this.meter.lastKnown;
    if (this.role === 'sentry') {
      if (st === 'alert' && !this.whistled) {
        this.whistled = true;
        if (this.act !== 'track') this.setAct('track', reason, false);
        this.events.push({ kind: 'bark', state: 'whistle' });
        this.events.push({ kind: 'whistle', at: lk ? [...lk] : [0, 0, 0] });
        return;
      }
      if (this.act === 'watch' && (st === 'suspicious' || st === 'investigating' || st === 'alert')) this.setAct('track', reason);
      else if (this.act === 'track') {
        // Gone quiet: an alert it lost for `sentry.lost` s, or a meter run down to unaware.
        if (this.whistled && this.meter.unseenFor >= CAMP.sentry.lost) {
          this.meter.calm(CAMP.calm);
          this.whistled = false;
          this.setAct('watch', 'lost', false);
          this.events.push({ kind: 'bark', state: 'lost_him' });
        } else if (this.meter.state === 'unaware') {
          const lost = this.whistled;
          this.whistled = false;
          this.setAct('watch', 'calm', false);
          this.events.push({ kind: 'bark', state: lost ? 'lost_him' : 'back_to_work' });
        }
      }
      return;
    }
    if (st === 'alert') {
      this.setAct('hunt', reason, false);
      return;
    }
    if (this.act === 'investigate' || this.act === 'look' || this.act === 'search') {
      // Seen or heard again (fresh this step) somewhere else: it goes there instead.
      if (st === 'investigating' && this.meter.unseenFor === 0 && lk && (!this.goal || Math.hypot(lk[0] - this.goal[0], lk[2] - this.goal[2]) > 0.5)) {
        this.goal = [...lk];
        this.bodyGoal = false;
        if (this.act === 'look' || this.act === 'search') this.setAct('investigate', reason);
      }
      return;
    }
    if (st === 'investigating' && lk) {
      this.goal = [...lk];
      this.bodyGoal = false;
      this.setAct('investigate', reason);
    } else if (st === 'suspicious' && (this.act === 'patrol' || this.act === 'return')) this.setAct('wary', reason);
    else if (st === 'unaware' && this.act === 'wary') this.setAct('return', 'calm', false);
  }
}
