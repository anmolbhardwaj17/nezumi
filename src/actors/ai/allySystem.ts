import * as THREE from 'three';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import type { PhysicsWorld } from '../../physics/world';
import { COSMETIC_MAKERS } from '../rat';
import type { ActorOccluder } from '../../render/actorOccluders';
import { ALLY, AllyBrain, type AllyEvent, type AllyOrder, type AllyState } from './ally';
import { EscortSystem, type EscortPayload, type EscortView } from './escort';
import type { LeaderFrame } from './follower';
import { RatGrid, type GridRules } from '../../world/nav/ratGrid';
import type { SqueezeGap } from '../../systems/squeeze';
import type { BalanceLine } from '../../systems/balance';

/**
 * Ginko in the world (P5-023): the ally brain (`ally.ts`) driving a drawn rat (`EscortSystem` in its `external` mode, the
 * `ginko` variant with her bent-pin earring), the two commands read from the input layer, the world checks of her runs,
 * the rattle (its sound, a 2.5 m noise heard as a lure, the guards within 6 m sent to look), and what the guards see: a rat
 * (`views()`, a `taken` + `ally` escort target), so she can be spotted and hunted. A guard's alert on her costs a pip; at 0,
 * or when a guard catches her, the mission fails with `ally_hurt` ("Ginko is hurt").
 */

export interface AllySpec {
  id?: string;
  at: Vec3Tuple;
  yaw: number;
  /** Start this far behind the player (m) where there is room, instead of at `at` (a region load mid mission). */
  behind?: number;
  behindTurn?: number;
  /** Pips left (default 3): a mission carries them across region loads. */
  pips?: number;
  /** The commands are on (the buttons work, the HUD shows them). Default true. */
  commands?: boolean;
  order?: AllyOrder;
  /**
   * P5-024: build her rat nav grid on her first step instead of on the first routed send (a big region: the sento's grid
   * costs more than a frame, so M38 pays it under the region's load or a cutscene's fade, not on a press).
   */
  nav?: boolean;
}

export interface AllyEnv {
  bus: EventBus<GameEvents>;
  physics: PhysicsWorld;
  scene: THREE.Object3D;
  leader(): LeaderFrame<EscortPayload> | null;
  sampleLight(pos: Vec3Tuple): number;
  /** Fresh presses this step of `ally_hold` and `ally_distract`. */
  pressed(action: 'ally_hold' | 'ally_distract'): boolean;
  /** Haru can give a command now (on his feet, no cutscene, not out). */
  canCommand(): boolean;
  /** The marker point under the screen centre, clamped 1 to 5 m from Haru (the throw marker's aim), or null. */
  aim(): Vec3Tuple | null;
  /** Where her rat nav grid is cut (the region's `ratNav` bounds, else 16 m round Haru), its floor, squeeze gaps and lines. */
  nav: { bounds: { min: [number, number]; max: [number, number] } | null; floorY: number; gaps: readonly SqueezeGap[]; lines: readonly BalanceLine[] };
  /** The guards: sent to look at a spot (6 m), and where each stands. Null without guards. */
  guards(): { bang(at: Vec3Tuple, radius: number, reason?: string): Array<{ id: string; did: string; dist: number }>; info(): ReadonlyArray<{ id: string; pos: Vec3Tuple; state: string }> } | null;
}

/** What the HUD chip shows: her state word, her pips, and whether the commands are on. */
export interface AllyHud {
  id: string;
  /** following, waiting, distracting, stuck, hurt, out. */
  state: 'following' | 'waiting' | 'distracting' | 'stuck' | 'hurt' | 'out';
  pips: number;
  max: number;
  commands: boolean;
  order: AllyOrder;
}

export interface AllyInfo extends AllyHud {
  ally: AllyState;
  pos: Vec3Tuple;
  yaw: number;
  gap: number;
  target: Vec3Tuple | null;
  rattleLeft: number;
  hidden: boolean;
  light: number;
  calls: number;
  rattles: number;
  /** Who was sent to look by her rattles (guard ids). */
  lookers: string[];
  /** Ms her nav grid took to build (0 before the first routed send). */
  gridMs: number;
  /** The last events (`region('ally').log`). */
  log: Array<Record<string, unknown>>;
}

/** The one-time hint the first time the commands are on (OnceHints, once per save). */
export const ALLY_HINT = {
  id: 'ally_commands',
  text: 'Ginko is with you. Press {ally_hold} to make her wait here, press it again to have her follow. Press {ally_distract} to send her to the marker to rattle something and pull a guard away.',
} as const;

export const hudStateOf = (s: AllyState): AllyHud['state'] => {
  switch (s) {
    case 'go':
    case 'rattle':
    case 'back':
      return 'distracting';
    case 'wait':
      return 'waiting';
    case 'blocked':
      return 'stuck';
    case 'hurt':
      return 'hurt';
    case 'out':
      return 'out';
    default:
      return 'following';
  }
};

/** Her moves on the rat nav grid: a 3.5 cm step walks, hops up to 0.25 m, drops up to 0.5 m, squeezes. */
export const ALLY_GRID_RULES: GridRules = { step: 0.035, hopUp: ALLY.hop.up, drop: ALLY.hop.down, squeeze: true };
/** The grid's cell (m), the floor's top a rat walks (m over the region floor), her body's radius. */
const GRID = { cell: 0.05, top: 0.6, radius: 0.045, window: 16 } as const;

const flat3 = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const r3 = (v: readonly number[]): Vec3Tuple => [Number((v[0] ?? 0).toFixed(3)), Number((v[1] ?? 0).toFixed(3)), Number((v[2] ?? 0).toFixed(3))];

export class AllySystem {
  readonly id: string;
  readonly body: EscortSystem;
  readonly brain: AllyBrain<EscortPayload>;
  commands: boolean;
  private readonly offs: Array<() => void> = [];
  private readonly log: Array<Record<string, unknown>> = [];
  private hinted = false;
  private calls = 0;
  private rattles = 0;
  private readonly lookers = new Set<string>();
  /** Guards sent to look by the current rattle (a near one cuts it short). */
  private sent: string[] = [];
  private clock = 0;
  private failed = false;
  /** Negative control only (`region('ally', {op: 'pin'})`): her drawn body held at a point, whatever the brain says. */
  pin: Vec3Tuple | null = null;
  private gap = 0;
  private hidden = false;

  constructor(
    spec: AllySpec,
    private readonly env: AllyEnv,
  ) {
    this.id = spec.id ?? 'ginko';
    this.commands = spec.commands !== false;
    this.body = new EscortSystem(
      { id: this.id, variant: 'ginko', at: spec.at, yaw: spec.yaw, external: true, taken: true, squeakSfx: 'sfx_ginko_squeak', ...(spec.behind !== undefined ? { behind: spec.behind } : {}), ...(spec.behindTurn !== undefined ? { behindTurn: spec.behindTurn } : {}) },
      { bus: env.bus, physics: env.physics, scene: env.scene, climbables: () => [], leader: () => env.leader(), sampleLight: (p) => env.sampleLight(p) },
    );
    this.body.model.setCosmetic('earL', COSMETIC_MAKERS.earring());
    this.brain = new AllyBrain<EscortPayload>({ route: (a, b) => this.route(a, b), ground: (x, z, y) => this.groundAt(x, z, y) });
    this.brain.follower.world = this.body.follower.world;
    const start = this.body.follower.pos;
    const leader = env.leader();
    this.brain.start([...start], spec.yaw, leader?.pos ?? null, leader?.payload);
    if (spec.pips !== undefined) this.brain.pips = Math.max(1, Math.min(ALLY.pips, spec.pips));
    if (spec.order) this.brain.setOrder(spec.order);
    this.navEarly = spec.nav === true;
    // A guard's alert on her costs a pip; a catch of her fails the mission.
    this.offs.push(
      env.bus.on('mission:event', (e) => {
        if (e.type !== 'escort_spotted') return;
        const d = (e.data ?? {}) as { id?: string; by?: string };
        if (d.id === this.id) this.brain.hit(d.by ?? 'guard');
      }),
      env.bus.on('escort:grabbed', (e) => {
        if (e.id === this.id) this.fail(e.by);
      }),
    );
  }

  get state(): AllyState {
    return this.brain.state;
  }

  /** The commands on or off (a mission enables them when Ginko joins). */
  setCommands(on: boolean): void {
    this.commands = on;
  }

  /** Whether the marker should show for her (the commands on, Haru free, she can be sent). */
  wantsAim(): boolean {
    const s = this.brain.state;
    return this.commands && this.env.canCommand() && (s === 'follow' || s === 'wait' || s === 'blocked' || s === 'hide');
  }

  private note(e: Record<string, unknown>): void {
    this.log.push({ t: Number(this.clock.toFixed(3)), ...e });
    if (this.log.length > 40) this.log.shift();
  }

  /**
   * Can she run straight from `a` to `b`? Nothing solid across the way at her body's height, and floor under every 0.1 m of
   * it within her hops (up 0.25 m, down 0.5 m from the last sample).
   */
  private clear(a: Vec3Tuple, b: Vec3Tuple): boolean {
    const ph = this.env.physics;
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const len = Math.hypot(dx, dz);
    if (len < 1e-3) return true;
    const ux = dx / len;
    const uz = dz / len;
    for (const h of [0.05, 0.12]) {
      if (ph.raycastWorld({ x: a[0], y: a[1] + h, z: a[2] }, { x: ux, y: 0, z: uz }, len, false)) return false;
    }
    let y = a[1];
    const n = Math.max(1, Math.ceil(len / 0.1));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const g = this.groundAt(a[0] + dx * t, a[2] + dz * t, y + ALLY.hop.up + 0.02);
      if (g === null || g - y > ALLY.hop.up + 0.005 || y - g > ALLY.hop.down + 0.005) return false;
      y = g;
    }
    return true;
  }

  private grid: RatGrid | null = null;
  /** P5-024: build the grid on the first step (`AllySpec.nav`). */
  private navEarly = false;
  /** Ms the grid took to build (debug). */
  private gridMs = 0;

  /** Her nav grid, built on the first send (the region's colliders, sampled once). */
  private navGrid(near: Vec3Tuple): RatGrid {
    if (this.grid) return this.grid;
    const t0 = performance.now();
    const n = this.env.nav;
    const w = GRID.window / 2;
    const b = n.bounds ?? { min: [near[0] - w, near[2] - w] as [number, number], max: [near[0] + w, near[2] + w] as [number, number] };
    this.grid = RatGrid.fromPhysics(this.env.physics, { min: b.min, max: b.max, cell: GRID.cell }, { floorY: n.floorY, top: GRID.top, radius: GRID.radius, lift: 0.04, gaps: n.gaps, lines: n.lines, stepRoom: ALLY.hop.up, bodyHeight: 0.12 });
    this.gridMs = performance.now() - t0;
    return this.grid;
  }

  /**
   * Her way from `a` to `b` (the marker point): a grid path (walks, hops, squeezes) pulled straight where a straight run is
   * clear, ending at the point itself when she can stand there. A straight clear run needs no grid. Null: no way.
   */
  private route(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple[] | null {
    if (this.clear(a, b)) return [[...b]];
    const g = this.navGrid(a);
    const s = g.nearest(a[0], a[2], 0.4, a[1]);
    if (s < 0) return null;
    const start = g.pointOf(s);
    const path = g.findPath(start, b, ALLY_GRID_RULES);
    if (!path.found) return null;
    // Through a squeeze gap: the grid's own points (never pulled across the gap's walls).
    if (path.squeeze) return [start, ...path.points];
    return this.pull(g, [a, start, ...path.points], b);
  }

  /** Pulls a grid path straight (the farthest point a clear run reaches), then onto `b` when she can run to it. */
  private pull(g: RatGrid, pts: Vec3Tuple[], b: Vec3Tuple): Vec3Tuple[] {
    const out: Vec3Tuple[] = [];
    let i = 0;
    while (i < pts.length - 1) {
      let j = i + 1;
      for (let k = pts.length - 1; k > i + 1; k--) {
        if (g.lineClear(pts[i] as Vec3Tuple, pts[k] as Vec3Tuple, ALLY_GRID_RULES.step) && this.clear(pts[i] as Vec3Tuple, pts[k] as Vec3Tuple)) {
          j = k;
          break;
        }
      }
      out.push([...(pts[j] as Vec3Tuple)]);
      i = j;
    }
    const last = out[out.length - 1] ?? pts[0] as Vec3Tuple;
    if (flat3(last, b) > 0.01 && this.clear(last, b)) out.push([...b]);
    return out;
  }

  /** Debug (read only): her way from where she stands to `to`, as a send would take it. */
  routeTo(to: Vec3Tuple): Vec3Tuple[] | null {
    const r = this.route([...this.brain.follower.pos], to);
    return r ? r.map((p) => r3(p)) : null;
  }

  private groundAt(x: number, z: number, y: number): number | null {
    const hit = this.env.physics.raycastWorld({ x, y, z }, { x: 0, y: -1, z: 0 }, 1.2, false);
    return hit ? hit.point.y : null;
  }

  private fail(by: string): void {
    if (this.failed) return;
    this.failed = true;
    this.note({ ev: 'fail', by });
    this.env.bus.emit('mission:event', { type: 'ally_hurt', data: { id: this.id, by } });
  }

  /** One sim step after Haru's: the presses, the brain, the body, the rattle's effects. */
  step(dt: number): void {
    this.clock += dt;
    const env = this.env;
    if (this.navEarly) {
      this.navEarly = false;
      this.navGrid(this.body.follower.pos);
    }
    const leader = env.leader();
    if (leader) this.brain.follower.trail.record(leader, dt);
    if (this.commands && !this.hinted && env.canCommand()) {
      this.hinted = true;
      env.bus.emit('player:hint', { id: ALLY_HINT.id, text: ALLY_HINT.text });
    }
    const holdPress = env.pressed('ally_hold');
    const distractPress = env.pressed('ally_distract');
    if (this.commands && holdPress) {
      if (!env.canCommand()) env.bus.emit('ally:command', { id: this.id, cmd: 'hold', ok: false, why: 'busy' });
      else {
        const r = this.brain.hold();
        env.bus.emit('ally:command', { id: this.id, cmd: 'hold', ok: r.ok, order: r.order, ...(r.why ? { why: r.why } : {}) });
        this.note({ ev: 'hold', ok: r.ok, order: r.order, ...(r.why ? { why: r.why } : {}) });
      }
    }
    if (this.commands && distractPress) {
      const to = env.canCommand() ? env.aim() : null;
      if (!to) env.bus.emit('ally:command', { id: this.id, cmd: 'distract', ok: false, why: 'no_aim' });
      else {
        const r = this.brain.distract(to);
        env.bus.emit('ally:command', { id: this.id, cmd: 'distract', ok: r.ok, to: r3(to), ...(r.why ? { why: r.why } : {}) });
        this.note({ ev: 'distract', ok: r.ok, to: r3(to), ...(r.why ? { why: r.why } : {}) });
      }
    }
    // A guard sent to look who walks within `ALLY.bolt` m of her while she rattles: she runs back now.
    if (this.brain.state === 'rattle' && this.sent.length > 0) {
      const g = env.guards()?.info() ?? [];
      const me = this.brain.follower.pos;
      const at = this.brain.tripTarget ?? me;
      if (g.some((x) => this.sent.includes(x.id) && Math.hypot(x.pos[0] - at[0], x.pos[2] - at[2]) < ALLY.bolt)) this.brain.guardNear();
    }
    const o = this.brain.step(dt, leader);
    this.gap = o.gap;
    this.hidden = o.hidden;
    for (const e of o.allyEvents) this.onEvent(e);
    this.body.act = o.ally === 'rattle' ? 'rattle' : o.ally === 'hurt' || o.ally === 'out' ? 'hurt' : null;
    this.body.apply(this.pin ? { ...o, pos: [...this.pin] } : o, dt);
  }

  private onEvent(e: AllyEvent): void {
    const env = this.env;
    switch (e.kind) {
      case 'state':
        env.bus.emit('ally:state', { id: this.id, from: e.from, to: e.to, order: this.brain.order, pips: this.brain.pips });
        this.note({ ev: 'state', from: e.from, to: e.to });
        break;
      case 'refused':
        break;
      case 'rattle_start': {
        this.rattles++;
        const heard = env.guards()?.bang(e.at, ALLY.distract.lookRadius, 'rattle') ?? [];
        this.sent = heard.filter((h) => h.did === 'look').map((h) => h.id);
        for (const id of this.sent) this.lookers.add(id);
        env.bus.emit('ally:rattle', { id: this.id, phase: 'start', at: r3(e.at), guards: [...this.sent] });
        this.note({ ev: 'rattle_start', at: r3(e.at), guards: [...this.sent] });
        break;
      }
      case 'rattle': {
        const at: Vec3Tuple = [e.at[0], e.at[1] + 0.03, e.at[2]];
        env.bus.emit('sfx:play', { id: 'sfx_ginko_rattle', pos: at });
        env.bus.emit('noise:emit', { kind: 'knock', pos: at, radius: ALLY.distract.noise, surface: 'metal', source: `ally:${this.id}` });
        env.bus.emit('ally:rattle', { id: this.id, phase: 'noise', at: r3(e.at) });
        break;
      }
      case 'rattle_end':
        env.bus.emit('ally:rattle', { id: this.id, phase: 'end', at: r3(e.at), why: e.why });
        this.note({ ev: 'rattle_end', why: e.why });
        this.sent = [];
        break;
      case 'call': {
        this.calls++;
        const at: Vec3Tuple = [e.at[0], e.at[1] + 0.05, e.at[2]];
        env.bus.emit('sfx:play', { id: 'sfx_ginko_squeak', pos: at });
        env.bus.emit('noise:emit', { kind: 'squeak', pos: at, radius: 1.2, source: `ally:${this.id}` });
        // The HUD's squeak pill over her (or at the screen edge toward her), as for Kobu.
        env.bus.emit('escort:squeak', { id: this.id, pos: at, reason: 'stuck' });
        env.bus.emit('ally:call', { id: this.id, pos: r3(e.at) });
        this.note({ ev: 'call', at: r3(e.at) });
        break;
      }
      case 'hurt':
        env.bus.emit('ally:hurt', { id: this.id, pips: e.pips, by: e.by });
        env.bus.emit('sfx:play', { id: 'sfx_ginko_squeak', pos: [...this.brain.follower.pos] });
        this.note({ ev: 'hurt', pips: e.pips, by: e.by });
        break;
      case 'out':
        this.fail(e.by);
        break;
      default:
        this.note({ ev: e.kind });
    }
  }

  /** Per render frame. */
  sync(alpha: number, animDt: number): void {
    this.body.sync(alpha, animDt);
  }

  /** What the guards see: a rat (taken when caught, an ally: a catch fails the mission, never a pup lost). */
  views(): EscortView[] {
    const v = this.body.view();
    return v ? [{ ...v, ally: true }] : [];
  }

  occluders(out: ActorOccluder[]): void {
    out.push(this.body.occluder);
  }

  hud(): AllyHud {
    return { id: this.id, state: hudStateOf(this.brain.state), pips: this.brain.pips, max: ALLY.pips, commands: this.commands, order: this.brain.order };
  }

  info(): AllyInfo {
    const b = this.body.info();
    return {
      ...this.hud(),
      ally: this.brain.state,
      pos: b.pos,
      yaw: b.yaw,
      gap: Number(this.gap.toFixed(3)),
      target: this.brain.tripTarget ? r3(this.brain.tripTarget) : null,
      rattleLeft: Number(this.brain.rattleLeft.toFixed(2)),
      hidden: this.hidden,
      light: b.light,
      calls: this.calls,
      rattles: this.rattles,
      lookers: [...this.lookers],
      gridMs: Number(this.gridMs.toFixed(1)),
      log: this.log.slice(),
    };
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.body.dispose();
  }
}
