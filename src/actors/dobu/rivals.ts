import * as THREE from 'three';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { PhysicsWorld } from '../../physics/world';
import type { FightTarget } from '../../systems/fight';
import type { SqueezeGap } from '../../systems/squeeze';
import type { ActorOccluder } from '../../render/actorOccluders';
import { installOccluderDither } from '../../render/occluderDither';
import { RatGrid } from '../../world/nav/ratGrid';
import type { BalanceLine } from '../../systems/balance';
import { ESCORT, Trail, type LeaderFrame } from '../ai/follower';
import { DOBU_TRAIL_RULES, type RoutePoint } from './chase';
import { FightGroup } from './fightBrain';
import { DOBU_RULES, RivalRat, type FoeView, type RivalInfo, type RivalSpec } from './rival';
import { DOBU, type RivalKind } from './tuning';
import type { RatModel } from '../rat/ratModel';
import type { LightSource } from '../../systems/light';
import { stimulusFromNoise, type MaskingZone } from '../ai/hearing';
import { CAMP, whistleCalls } from './camp';
import { SentryLampPool } from './sentryLamp';

/**
 * P3-014 the rival rats of a region (the Dobu-kai): spawns and owns them, builds the rat nav grid once, keeps one attack
 * token per group, and turns their acts into the fight events the rest of the game listens to:
 *
 * - `fight:start {id, foes, by}` on a group's first windup (the music's fight state, the HUD pips; `RegionRuntime` follows
 *   open fight ids), and `fight:end {id, outcome}`: `won` (every rat of the group beaten), `lost` (Haru knocked out),
 *   `fled` (the rats left standing stopped hunting him: they lost him), `abort` (removed or the region unloaded).
 * - The M17 tutorial's `mission:event` types: `combat_start` (a fight starts), `combat_telegraph` (a windup),
 *   `dodge_ok` (Haru dodged a rival's strike: bus `player:dodged` with a rival source), `bite_hit` / `lunge_hit` (Haru's
 *   bite or lunge landed on a rival), `dobu_beaten` (a rival beaten).
 *
 * Each rat joins the region's fight targets (`addTarget`, the runtime's `addFightTarget`) and leaves them when removed.
 *
 * P3-015: while any rat tails Haru the system records his trail (the escort's `Trail` with the Dobu-kai rules: no climb,
 * no balance line, hops up to 0.25 m); a teleport (a step over 1 m) starts it over. A thief run emits its own
 * `chase:start` / `chase:end` (the rival chase music) and `thief:lost` / `thief:goal`.
 */
export interface RivalSystemEnv {
  bus: EventBus<GameEvents>;
  physics: PhysicsWorld;
  scene: THREE.Object3D;
  /** Haru now (null without a player). */
  foe(): FoeView | null;
  /** Joins a fight target to the region's list; returns the remover. */
  addTarget(t: FightTarget): () => void;
  squeezeGaps: readonly SqueezeGap[];
  /** The area the nav grid covers (default a `nav.window` m square round the first spawn) and the floor height. */
  bounds?: { min: [number, number]; max: [number, number] } | undefined;
  floorY: number;
  /** P5-028: more nav areas (`BuiltRegion.ratNavAreas`): a spawn inside one gets that area's grid (one grid at a time). */
  areas?: ReadonlyArray<{ id: string; min: [number, number]; max: [number, number]; floorY: number; top: number }>;
  /** P3-015: the region's balance lines (never a floor on the nav grid). */
  balanceLines?: readonly BalanceLine[];
  /** P3-015: Haru's step as a trail records it (the escort's leader frame), or null. */
  leader?(): LeaderFrame | null;
  /** P5-006 camp: Haru's light now (the 10 Hz sample), the masking zones now, the stealth light registry. */
  light?(): number;
  masking?(): readonly MaskingZone[];
  addLight?(src: LightSource): () => void;
  /** P5-006 camp: the region's pooled sentry lamp lights (`addSentryLamps`), the cones' colour factor. */
  lamps?: readonly THREE.SpotLight[];
  coneTint?: number;
  /** P5-012: Haru's bottle-cap shield judges a strike before its damage (`RivalEnv.guard`). */
  guard?(kind: 'bite' | 'lunge', from: Vec3Tuple, by: string): 'none' | 'block' | 'perfect';
  /** P5-027: a rat's speed factor with its feet here (`RivalEnv.speedMul`). */
  speedMul?(feet: Vec3Tuple): number;
  /** P7-185: a model built ahead for a spawn (`RivalEnv.takeModel`). */
  takeModel?(kind: RivalKind, carry?: RivalSpec['carry']): RatModel | null;
}

interface GroupState {
  group: FightGroup;
  fight: string | null;
  serial: number;
}

export class RivalSystem {
  readonly rats: RivalRat[] = [];
  private readonly groups = new Map<string, GroupState>();
  private readonly removers = new Map<string, () => void>();
  private readonly offs: Array<() => void> = [];
  private grid: RatGrid | null = null;
  private gridMs = 0;
  /** P3-015: Haru's trail for the tailing rats (made when the first one spawns). */
  private trail: Trail | null = null;
  private readonly log: Array<{ t: number; kind: string; id: string; data?: unknown }> = [];
  private clock = 0;
  /** P5-006: the sentry lamp pool and whether the floor cones show. */
  private readonly lampPool: SentryLampPool;
  private conesOn = true;
  /** P5-006: whistles blown (the debug snapshot). */
  private readonly whistles: Array<{ t: number; id: string; pos: Vec3Tuple; called: string[] }> = [];

  constructor(private readonly env: RivalSystemEnv) {
    this.lampPool = new SentryLampPool(env.scene, env.lamps ?? []);
    this.offs.push(
      // P5-006: the camp rats hear (Haru's noises and lures; never another rival's or a human's).
      env.bus.on('noise:emit', (e) => {
        const src = e.source ?? '';
        if (src.startsWith('human:') || src.startsWith('dobu:') || src.startsWith('rival:')) return;
        if (!this.rats.some((r) => r.camp)) return;
        const stim = stimulusFromNoise(e);
        const zones = env.masking ? env.masking() : [];
        for (const r of this.rats) if (r.camp) r.hearNoise(stim, zones);
      }),
      env.bus.on('player:dodged', (e) => {
        const [kind, id] = e.source.split(':');
        if ((kind === 'bite' || kind === 'lunge') && this.rats.some((r) => r.id === id)) {
          env.bus.emit('rival:attack', { id: id as string, kind, phase: 'dodged', pos: [...e.pos] });
          env.bus.emit('mission:event', { type: 'dodge_ok', data: { by: id, kind } });
        }
      }),
      env.bus.on('fight:hit', (e) => {
        if (!e.landed || e.by !== 'haru' || !this.rats.some((r) => r.id === e.target)) return;
        env.bus.emit('mission:event', { type: e.kind === 'lunge' ? 'lunge_hit' : 'bite_hit', data: { target: e.target } });
      }),
    );
  }

  /** The nav grid (built on the first spawn: about 0.1 s for a 7 m room). */
  navGrid(): RatGrid | null {
    return this.grid;
  }

  /**
   * P4-050: builds the nav grid now (a region load whose mission adds rivals at run time), so the first spawn mid play does
   * not (0.1 s in the M17 lane). Only with the region's bounds (`RegionDef ratNav`): without them the grid is cut around
   * the first spawn. Returns the ms it took (0 when it was there or cannot be built ahead).
   */
  prepareGrid(near?: Vec3Tuple): number {
    if (near) {
      const had = this.grid;
      this.ensureGrid(near);
      return this.grid !== had ? this.gridMs : 0;
    }
    if (this.grid || !this.env.bounds) return 0;
    this.ensureGrid([0, 0, 0]);
    return this.gridMs;
  }

  /** P5-028: the declared nav area holding (x, z), or null. */
  private areaAt(x: number, z: number): NonNullable<RivalSystemEnv['areas']>[number] | null {
    return this.env.areas?.find((a) => x >= a.min[0] && x <= a.max[0] && z >= a.min[1] && z <= a.max[1]) ?? null;
  }

  private gridArea: string | null = null;

  private ensureGrid(near: Vec3Tuple): void {
    // P5-028: a spawn in another declared area than the grid's builds that area's grid (one at a time).
    const area = this.areaAt(near[0], near[2]);
    if (this.grid && (area?.id ?? null) === this.gridArea) return;
    if (this.grid && !area && this.gridArea === null) return;
    const t0 = performance.now();
    const w = DOBU.nav.window / 2;
    const b = area ?? this.env.bounds ?? { min: [near[0] - w, near[2] - w] as [number, number], max: [near[0] + w, near[2] + w] as [number, number] };
    const floorY = area ? area.floorY : this.env.floorY;
    const top = area ? area.top : DOBU.nav.top;
    this.grid = RatGrid.fromPhysics(this.env.physics, { min: b.min, max: b.max, cell: DOBU.nav.cell }, { floorY, top, radius: DOBU.body.radius * 0.9, lift: 0.04, gaps: this.env.squeezeGaps, lines: this.env.balanceLines ?? [], stepRoom: DOBU.move.hopUp, bodyHeight: DOBU.body.height * 1.2 });
    this.gridArea = area?.id ?? null;
    this.gridMs = performance.now() - t0;
  }

  /**
   * P5-028: the floor changed (the arena's platforms sank): with no rat standing, the grid is dropped (the next spawn builds it
   * again); with rats on it, it is built again now in its area.
   */
  invalidateGrid(): void {
    if (!this.grid) return;
    const live = this.rats.filter((r) => r.mode !== 'gone');
    const near = live[0]?.feet ?? null;
    this.grid = null;
    const keep = this.gridArea;
    this.gridArea = null;
    if (near) {
      const a = keep ? this.env.areas?.find((q) => q.id === keep) : null;
      this.ensureGrid(a ? [(a.min[0] + a.max[0]) / 2, 0, (a.min[1] + a.max[1]) / 2] : near);
    }
  }

  /** P5-028: a fight group by name (Gonzo's brain shares the grunts' attack token: `GONZO_GROUP`). */
  group(id: string): FightGroup {
    return this.groupOf(id).group;
  }

  private groupOf(id: string): GroupState {
    let g = this.groups.get(id);
    if (!g) {
      g = { group: new FightGroup(id), fight: null, serial: 0 };
      this.groups.set(id, g);
    }
    return g;
  }

  /** Spawns rival rats (an id already here is replaced). */
  spawn(specs: readonly RivalSpec[]): RivalRat[] {
    const out: RivalRat[] = [];
    for (const spec of specs) {
      this.remove(spec.id);
      this.ensureGrid(spec.at);
      const g = this.groupOf(spec.group ?? 'dobu');
      // P3-035: a thief run that starts `from` somewhere else: the grid's way from there to the route's first point first.
      const run = spec.run;
      let full = spec;
      if (run?.from && this.grid) {
        const stops: Vec3Tuple[] = [run.from, ...(run.via ?? []), run.points[0]?.at ?? run.from];
        const way: RoutePoint[] = [];
        for (let k = 0; k < stops.length - 1; k++) way.push(...gridApproach(this.grid, stops[k] as Vec3Tuple, stops[k + 1] as Vec3Tuple));
        full = { ...spec, run: { ...run, points: [...way, ...run.points] } };
      }
      const rat = new RivalRat(full, g.group, {
        bus: this.env.bus,
        physics: this.env.physics,
        scene: this.env.scene,
        grid: () => this.grid,
        foe: () => this.env.foe(),
        others: () => this.rats,
        gaps: this.env.squeezeGaps,
        trail: () => this.trail,
        ...(this.env.light ? { light: this.env.light } : {}),
        lamps: this.lampPool,
        ...(this.env.addLight ? { addLight: this.env.addLight } : {}),
        floorY: this.env.floorY,
        cones: () => this.conesOn,
        ...(this.env.coneTint !== undefined ? { coneTint: this.env.coneTint } : {}),
        ...(this.env.guard ? { guard: this.env.guard } : {}),
        ...(this.env.speedMul ? { speedMul: this.env.speedMul } : {}),
        ...(this.env.takeModel ? { takeModel: this.env.takeModel } : {}),
      });
      // A tail spawned while no rat tails him starts a fresh trail from where he stands.
      if (spec.tail && (!this.trail || !this.rats.some((r) => r.mode === 'tail'))) this.startTrail();
      installOccluderDither(rat.object);
      void rat.occluder;
      this.rats.push(rat);
      this.spawnedNow.add(rat);
      this.removers.set(spec.id, this.env.addTarget(rat));
      out.push(rat);
    }
    return out;
  }

  /** Removes one rat (or every one): its open fight ends as `abort` once its group has no rat left. */
  remove(id?: string): void {
    for (const r of [...this.rats]) {
      if (id !== undefined && r.id !== id) continue;
      this.removers.get(r.id)?.();
      this.removers.delete(r.id);
      r.dispose();
      this.spawnedNow.delete(r);
      this.rats.splice(this.rats.indexOf(r), 1);
    }
    for (const [gid, g] of this.groups) {
      if (g.fight && !this.rats.some((r) => r.group === g.group)) this.endFight(gid, g, 'abort');
    }
  }

  /** P3-035: these rats stop fighting and run off unhurt (M20: the thief has the capsule, "Run, boys, run!"). */
  callOff(ids?: readonly string[]): void {
    for (const r of this.rats) if (!ids || ids.includes(r.id)) r.runOff();
  }

  /** P3-035: a rat's mouth item now (M20's thief picks the capsule up off the floor); the new prop gets the camera dither too. */
  setCarry(id: string, carry: RivalSpec['carry'] | null): void {
    const r = this.get(id);
    if (!r) return;
    r.setCarry(carry);
    installOccluderDither(r.object);
  }

  get(id: string): RivalRat | null {
    return this.rats.find((r) => r.id === id) ?? null;
  }

  private note(kind: string, id: string, data?: unknown): void {
    this.log.push({ t: Number(this.clock.toFixed(3)), kind, id, ...(data !== undefined ? { data } : {}) });
    if (this.log.length > 200) this.log.shift();
  }

  private endFight(gid: string, g: GroupState, outcome: 'won' | 'fled' | 'lost' | 'abort'): void {
    if (!g.fight) return;
    const id = g.fight;
    g.fight = null;
    this.note('fight_end', gid, { fight: id, outcome });
    this.env.bus.emit('fight:end', { id, outcome });
  }

  /** P3-015: a fresh trail from where Haru stands now. */
  private startTrail(): void {
    const f = this.env.leader?.() ?? null;
    if (!f) return;
    this.trail = new Trail(DOBU_TRAIL_RULES);
    this.trail.reset(f.pos, f.yaw);
  }

  /** P3-015: records Haru's step on the tail trail (only while a rat tails him); a teleport starts it over. */
  private recordTrail(dt: number): void {
    if (!this.trail) return;
    if (!this.rats.some((r) => r.mode === 'tail')) return;
    const f = this.env.leader?.() ?? null;
    if (!f) return;
    const last = this.trail.last;
    if (last && Math.hypot(f.pos[0] - last.pos[0], f.pos[1] - last.pos[1], f.pos[2] - last.pos[2]) > ESCORT.teleport) {
      this.trail.reset(f.pos, f.yaw);
      return;
    }
    const { payload: _payload, ...frame } = f;
    this.trail.record(frame, dt);
  }

  /** One sim step, after Haru's. */
  step(dt: number): void {
    this.clock += dt;
    this.recordTrail(dt);
    for (const g of this.groups.values()) g.group.step(dt);
    const foe = this.env.foe();
    for (const r of this.rats) {
      r.step(dt);
      const g = this.groupOf(r.group.id);
      for (const e of r.stepEvents) {
        if (e.kind === 'windup') {
          this.note('windup', r.id, { attack: e.attack });
          if (!g.fight) {
            g.serial++;
            g.fight = `${r.group.id}#${g.serial}`;
            const foes = this.rats.filter((o) => o.group === r.group && o.alive() && (o.mode === 'hunt' || o.mode === 'blocked')).length;
            this.note('fight_start', r.group.id, { fight: g.fight, foes });
            this.env.bus.emit('fight:start', { id: g.fight, foes: Math.max(1, foes), by: r.id });
            this.env.bus.emit('mission:event', { type: 'combat_start', data: { fight: g.fight, by: r.id } });
          }
          this.env.bus.emit('mission:event', { type: 'combat_telegraph', data: { by: r.id, attack: e.attack } });
        } else if (e.kind === 'strike') this.note('strike', r.id, { attack: e.attack });
        else if (e.kind === 'recover') this.note(e.hit ? 'hit' : 'miss', r.id, { attack: e.attack });
        else if (e.kind === 'hurt') this.note('hurt', r.id, { health: e.health });
        else if (e.kind === 'beaten') {
          this.note('beaten', r.id);
          this.env.bus.emit('mission:event', { type: 'dobu_beaten', data: { id: r.id } });
        }
      }
    }
    // P5-006: a sentry's whistle: heard 8 m through any masking, and every rival within 12 m hunts him.
    for (const r of this.rats) {
      const at = r.whistleAt;
      if (!at) continue;
      const called = whistleCalls(r.feet, this.rats.map((o) => ({ id: o.id, pos: o.feet, act: o.camp ? o.camp.act : o.mode === 'hunt' || o.mode === 'run' || o.mode === 'gone' || o.mode === 'flee' ? 'hunt' : 'none' })), CAMP.whistle.call, r.id);
      for (const id of called) this.get(id)?.calledTo(at);
      const pos = r.feet;
      this.whistles.push({ t: Number(this.clock.toFixed(3)), id: r.id, pos, called });
      if (this.whistles.length > 20) this.whistles.shift();
      this.note('whistle', r.id, { called });
      this.env.bus.emit('sfx:play', { id: 'sfx_sentry_whistle', pos: [pos[0], pos[1] + 0.1, pos[2]] });
      this.env.bus.emit('dobu:whistle', { id: r.id, pos: [Number(pos[0].toFixed(3)), Number(pos[1].toFixed(3)), Number(pos[2].toFixed(3))], at: [Number(at[0].toFixed(3)), Number(at[1].toFixed(3)), Number(at[2].toFixed(3))], radius: CAMP.whistle.noise, call: CAMP.whistle.call, called });
    }
    // Fights end when the group is beaten, Haru is knocked out, or the rats left lost him.
    for (const [gid, g] of this.groups) {
      if (!g.fight) continue;
      const mine = this.rats.filter((r) => r.group === g.group);
      if (mine.length > 0 && mine.every((r) => !r.brain.alive)) this.endFight(gid, g, 'won');
      else if (foe?.out) this.endFight(gid, g, 'lost');
      else if (mine.filter((r) => r.brain.alive).every((r) => r.mode !== 'hunt' && r.mode !== 'blocked')) this.endFight(gid, g, 'fled');
    }
  }

  /**
   * P4-067: seconds until the soonest strike is due on Haru: a rat in its telegraph within a strike's reach (its time left),
   * or one already striking with its jaws not closed yet (0); null when none is. A dodge within `perfect.lead` of it is perfect.
   */
  threatIn(): number | null {
    let best: number | null = null;
    for (const r of this.rats) {
      const t = r.threatIn();
      if (t !== null && (best === null || t < best)) best = t;
    }
    return best;
  }

  /**
   * P7-185: a new rat waits hidden through the frame of its spawn, then one new rat settles per frame (a settle is 10 to
   * 20 ms): M20's three grunts stepping out at once froze a frame for 100 ms and more under load.
   */
  sync(alpha: number, animDt: number): void {
    let settles = 0;
    for (const r of this.rats) {
      const settling = r.settlePending && animDt > 0;
      const hold = settling && (settles >= 1 || this.spawnedNow.has(r));
      r.sync(alpha, animDt, hold);
      if (settling && !hold) settles++;
    }
    this.spawnedNow.clear();
  }

  /** P7-185: the rats spawned since the last drawn frame (they settle from the next one). */
  private readonly spawnedNow = new Set<RivalRat>();

  /** P5-006: shows or hides every camp rat's floor cone (and those spawned later). */
  setConesVisible(on: boolean): void {
    this.conesOn = on;
    for (const r of this.rats) r.setConeVisible(on);
  }

  /** P5-006: the camp snapshot (`region('camp')`): every camp rat, the whistles blown. */
  campInfo(): { rats: Array<{ id: string; kind: string; mode: string; pos: Vec3Tuple; yaw: number; speed: number } & NonNullable<ReturnType<RivalRat['campInfo']>>>; whistles: Array<{ t: number; id: string; pos: Vec3Tuple; called: string[] }>; cones: boolean } {
    const rats = [];
    for (const r of this.rats) {
      const c = r.campInfo();
      if (!c) continue;
      const i = r.info();
      rats.push({ id: r.id, kind: r.ratKind, mode: r.mode, pos: i.pos, yaw: i.yaw, speed: i.speed, ...c });
    }
    return { rats, whistles: [...this.whistles], cones: this.conesOn };
  }

  occluders(out: ActorOccluder[]): void {
    for (const r of this.rats) if (r.object.visible) out.push(r.occluder);
  }

  eyes(): Array<{ id: string; state: string; meter: number; pos: Vec3Tuple; kind: 'rat' }> {
    const out: Array<{ id: string; state: string; meter: number; pos: Vec3Tuple; kind: 'rat' }> = [];
    for (const r of this.rats) {
      const e = r.eye();
      if (e) out.push(e);
    }
    return out;
  }

  /** Read only snapshot (the debug `region('rivals')`, the fight bot). */
  info(): { rats: RivalInfo[]; fights: string[]; tokens: Record<string, string | null>; grid: ReturnType<RatGrid['info']> & { ms: number } | null; trail: { samples: number; first: number; end: number; length: number; segments: Array<{ verb: string; first: number; last: number; followable: boolean; why?: string }> } | null; log: Array<{ t: number; kind: string; id: string; data?: unknown }> } {
    const tokens: Record<string, string | null> = {};
    const fights: string[] = [];
    for (const [gid, g] of this.groups) {
      tokens[gid] = g.group.holder;
      if (g.fight) fights.push(g.fight);
    }
    const tr = this.trail;
    const trail = tr
      ? { samples: tr.length, first: tr.first, end: tr.end, length: Number((tr.last?.s ?? 0).toFixed(3)), segments: tr.segments.slice(-12).map((g) => ({ verb: g.verb, first: g.first, last: g.last, followable: g.followable, ...(g.why ? { why: g.why } : {}) })) }
      : null;
    return { rats: this.rats.map((r) => r.info()), fights, tokens, grid: this.grid ? { ...this.grid.info(), ms: Math.round(this.gridMs) } : null, trail, log: [...this.log] };
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.remove();
    this.lampPool.dispose();
    for (const [gid, g] of this.groups) this.endFight(gid, g, 'abort');
    this.groups.clear();
  }
}

/**
 * P3-035: a thief's way on the nav grid from `from` (snapped to the nearest cell with room, within 0.6 m) to `to`, as route
 * points (`to` itself left out): the grid path pulled straight where a Dobu-kai body walks a clear line (`lineClear`), a hop
 * or a drop where the floor steps. With no cell near `from`, or no way, it is just the snapped start (a straight run on).
 */
export function gridApproach(grid: RatGrid, from: Vec3Tuple, to: Vec3Tuple): RoutePoint[] {
  const c = grid.nearest(from[0], from[2], 0.6, from[1]);
  if (c < 0) return [];
  const start = grid.pointOf(c);
  const path = grid.findPath(start, to, DOBU_RULES);
  const pts: Vec3Tuple[] = [start, ...(path.found ? path.points.slice(0, -1) : [])];
  const out: RoutePoint[] = [{ at: start }];
  let i = 0;
  while (i < pts.length - 1) {
    let j = i + 1;
    // The farthest point a clear straight line reaches (the floor steps at most a walk step on the way).
    for (let k = pts.length - 1; k > i + 1; k--) {
      if (grid.lineClear(pts[i] as Vec3Tuple, pts[k] as Vec3Tuple, DOBU.move.step)) {
        j = k;
        break;
      }
    }
    const a = pts[i] as Vec3Tuple;
    const b = pts[j] as Vec3Tuple;
    const dy = b[1] - a[1];
    out.push(Math.abs(dy) > DOBU.move.step ? { at: b, move: dy > 0 ? 'hop' : 'drop' } : { at: b });
    i = j;
  }
  // The last leg on to `to` (the route's first point) must clear too; a step there is a hop or a drop.
  const last = out[out.length - 1]?.at ?? start;
  if (Math.hypot(last[0] - to[0], last[2] - to[2]) < 0.05) out.pop();
  return out;
}
