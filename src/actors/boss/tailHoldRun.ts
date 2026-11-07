import * as THREE from 'three';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import { STICK_LOOK_RATE } from '../../core/input/bindings';
import { bandHalf, NO_TAIL_INPUT, TAIL_HOLD, TailHold, tautPath, type TailEvent, type TailLip } from '../../systems/tailHold';
import type { ThreadDraw } from '../../world/threadLineView';
import { SHIRO_BOSS } from './shiroTuning';
import type { ShiroBossActor } from './shiroActor';
import { TailTetsu } from './tailTetsu';

/** The place a tail hold runs in (a region's `BuiltRegion.tailHold`). */
export interface TailHoldSpot {
  /** The point on the lip he goes over. */
  edge: Vec3Tuple;
  /** Where a restart stands him, facing away from the lip: the slip starts here. */
  shiro: { pos: Vec3Tuple; yaw: number };
  /** Haru's brace on the line, facing the lip. */
  stand: { pos: Vec3Tuple; yaw: number };
  /** Where a restart puts Haru. */
  haru: { pos: Vec3Tuple; yaw: number };
  /** Where a let go drops Shiro: the sign frame. */
  frame: Vec3Tuple;
  /** The lip the line runs over. */
  lip: TailLip;
  /** Tetsu's run onto the line: from out of view, to his stand beside Haru. */
  tetsu: { from: Vec3Tuple; to: Vec3Tuple };
}

export interface TailGust {
  /** The push 0..1, and the warning 0..1 before it. */
  level: number;
  warn: number;
}

/** What the run reads and does in the world. */
export interface TailHoldEnv {
  bus: EventBus<GameEvents>;
  gadgetDown(): boolean;
  gadgetPressed(): boolean;
  /** The move stick's x and the look's x this step (rad: a mouse's movement, a stick's rate), and whether a pad is in use. */
  stick(): { move: number; look: number; pad: boolean };
  toggle(): boolean;
  /** The typhoon gust on the region clock. */
  gust(): TailGust;
  canAct(): boolean;
  /** The Thread-Line in the gadget slot until the remover. */
  lend(): () => void;
  /** Haru held this step (no move, no act). */
  hold(): void;
  /** Haru braced (no gust moves him): hauling on the line, standing, or free. */
  brace(how: 'haul' | 'still' | null): void;
  placeHaru(pos: Vec3Tuple, yaw: number): void;
  /** Haru's paws as drawn while braced, or null. */
  paws(): Vec3Tuple | null;
  /** Owns the camera for the hold, or hands it back (null). */
  camera(pose: { pos: Vec3Tuple; target: Vec3Tuple; fov: number } | null): void;
  aspect(): number;
  /** Compiles a body's programs now, so nothing hitches when he first shows. */
  warm(objects: readonly THREE.Object3D[]): void;
  scene: THREE.Object3D;
}

/** What the HUD draws (`ui/hud/tailHoldHud.ts`). */
export interface TailHoldHud {
  phase: 'window' | 'hold';
  /** Share of the window left, 1 while it waits for the press. */
  windowK: number;
  needle: number;
  band: [number, number];
  inside: boolean;
  stamina: number;
  low: boolean;
  gripped: boolean;
  toggle: boolean;
  /** Share of the 12 s, and where Tetsu's 8 s sits on it. */
  progress: number;
  tetsuK: number;
  tetsu: boolean;
  /** The gust: the warning and the push, 0..1. */
  gust: number;
  /** World points on Shiro's body as he hangs (the card keeps off them), none when his box is the boss bar's. */
  keepOff: Vec3Tuple[];
}

/** The look axis as a stick: this many rad/s of a mouse is a full stick (about 330 px/s). A pad's right stick gives its own full rate. */
const MOUSE_RATE = 0.72;
/** The taut line's drawn radius (m): a little over the swing's, it reads at the hold camera's distance. */
const LINE_R = 0.0026;
/** Tetsu's short run meets the line this far ahead of Haru's paws (m). */
const JOIN_AHEAD = 0.22;
/** Tetsu's run onto the line (s): he gets there as the 8 s comes up. */
const TETSU_RUN = 1.3;
/** The line reels in once he has the lip (s). */
const REEL = 0.2;

const mix = (a: Vec3Tuple, b: Vec3Tuple, k: number): Vec3Tuple => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const rnd = (v: readonly number[]): Vec3Tuple => [Number((v[0] ?? 0).toFixed(3)), Number((v[1] ?? 0).toFixed(3)), Number((v[2] ?? 0).toFixed(3))];

/**
 * The hold's camera, one fixed shot: out past the lip and back along the wall, so Haru on the roof and Shiro on the wall sit side by side and the line runs
 * between them. A narrow screen backs it off until both fit. The target sits under them: the HUD has the bottom of the screen.
 */
export function tailHoldCam(s: TailHoldSpot, aspect: number): { pos: Vec3Tuple; target: Vec3Tuple; fov: number } {
  const fov = 34;
  const mid: Vec3Tuple = [s.stand.pos[0] * 0.42 + (s.edge[0] + s.lip.out[0] * 0.2) * 0.58, s.edge[1] - 0.27, s.stand.pos[2] * 0.42 + s.edge[2] * 0.58];
  const hf = Math.atan(Math.tan((fov * Math.PI) / 360) * aspect);
  // Haru to Shiro is about 1.2 m across this view: half of that and room at the sides is 1 m, and the height wants 3.3 m at least.
  const dist = Math.max(3.3, 1 / Math.tan(hf));
  const toward: Vec3Tuple = [s.lip.out[0] * 0.35 + s.lip.out[1] * 0.89, 0.3, s.lip.out[1] * 0.35 - s.lip.out[0] * 0.89];
  const l = Math.hypot(toward[0], toward[1], toward[2]);
  const pos: Vec3Tuple = [mid[0] + (toward[0] / l) * dist, mid[1] + (toward[1] / l) * dist, mid[2] + (toward[2] / l) * dist];
  return { pos, target: [mid[0], mid[1] - dist * 0.07, mid[2]], fov };
}

/**
 * P6-031 the window's shot: from out past the lip, low and to the side, along the wall: Shiro hanging by his claws big in the frame with the drop under him, the roof's red glow behind.
 * It is held from the slip to the press: a player must see why to press, and the follow camera has him as a small figure at the lip. Haru is held and braced too (`shot`), so neither a
 * walk nor a gust can take him off the roof in the window.
 */
export function tailWindowCam(s: TailHoldSpot, aspect: number): { pos: Vec3Tuple; target: Vec3Tuple; fov: number } {
  const fov = 40;
  const side: [number, number] = [-s.lip.out[1], s.lip.out[0]];
  const back = aspect < 1 ? 2.3 : 1.15;
  const pos: Vec3Tuple = [s.edge[0] + s.lip.out[0] * 0.75 - side[0] * back, s.edge[1] + 0.3, s.edge[2] + s.lip.out[1] * 0.75 - side[1] * back];
  return { pos, target: [s.edge[0] - s.lip.out[0] * 0.05, s.edge[1] - 0.1, s.edge[2] - s.lip.out[1] * 0.05], fov };
}

/**
 * P6-030 the tail hold in the world (GAME.md "Chapter 5 systems", Boss: Shiro, phase 3): `TailHold` joined to Shiro, Haru, the gust and the view. The brain
 * (P6-031) calls `BossHost.startTailHold()` once he is on the slide and listens to `tail_hold:event`: `shiro_pulled_up` and `let_go`. The run replays the
 * slip after a missed window and restarts it after a let go by itself.
 */
export class TailHoldRun {
  readonly state = new TailHold();
  readonly tetsu: TailTetsu;
  private fresh = true;
  private unlend: (() => void) | null = null;
  private fireK = 0;
  private reelK = 0;
  private looped = false;
  private lastAspect = 0;
  private pulled = false;
  private dropped = false;
  private camOn = false;
  private camShot: 'window' | 'hold' = 'hold';
  /** Sim time of each event, for the debug read. */
  private readonly log: Array<{ t: number; type: string; held: number; stamina: number }> = [];
  private clock = 0;
  /** The stick as the last step read it, -1 to 1 (the debug read: a lost input shows here, a gust does not). */
  private steerRead = 0;
  private readonly a = new THREE.Vector3();

  constructor(
    private readonly shiro: ShiroBossActor,
    readonly spot: TailHoldSpot,
    private readonly env: TailHoldEnv,
  ) {
    this.tetsu = new TailTetsu(env.scene);
    env.warm([this.tetsu.object]);
  }

  get active(): boolean {
    return this.state.phase !== 'off' && this.state.phase !== 'done';
  }

  /** Opens it: he slips (unless he already is), then the window. */
  start(): void {
    this.unlend ??= this.env.lend();
    this.fresh = !this.env.gadgetPressed();
    this.clock = 0;
    this.log.length = 0;
    this.apply(this.state.start());
  }

  /** Ends it where it stands: everything is handed back. */
  stop(): void {
    this.state.stop();
    this.free();
  }

  private free(): void {
    this.tune(false);
    this.env.brace(null);
    this.unlend?.();
    this.unlend = null;
    this.tetsu.hide();
    this.fireK = 0;
    this.reelK = 0;
    this.pulled = false;
    this.dropped = false;
    if (this.camOn) this.env.camera(null);
    this.camOn = false;
    this.lastAspect = 0;
  }

  private tune(on: boolean): void {
    if (on === this.looped) return;
    this.looped = on;
    const p = this.spot.stand.pos;
    this.env.bus.emit('sfx:play', { id: 'sfx_thread_line_taut_hold', pos: [p[0], p[1] + 0.1, p[2]], loop: on ? 'start' : 'stop' });
  }

  private sfx(id: 'sfx_thread_line_fire' | 'sfx_thread_line_stamina_low'): void {
    const p = this.spot.stand.pos;
    this.env.bus.emit('sfx:play', { id, pos: [p[0], p[1] + 0.1, p[2]] });
  }

  private slipNow(): void {
    this.shiro.thaw();
    const a = this.shiro.currentAct;
    if (a !== 'slip' && a !== 'hang_claws') this.shiro.slip(this.spot.edge);
  }

  private apply(evs: readonly TailEvent[]): void {
    const S = this.spot;
    for (const e of evs) {
      this.log.push({ t: Number(this.clock.toFixed(3)), type: e.type, held: e.held, stamina: e.stamina });
      if (this.log.length > 40) this.log.shift();
      switch (e.type) {
        case 'slip':
          this.slipNow();
          this.shot('window');
          break;
        case 'missed':
          this.shiro.climbBack(S.edge);
          break;
        case 'fired':
          this.env.placeHaru(S.stand.pos, S.stand.yaw);
          this.env.brace('haul');
          this.env.hold();
          this.shot('hold');
          this.fireK = 0;
          this.sfx('sfx_thread_line_fire');
          break;
        case 'caught':
          this.fireK = 1;
          this.shiro.hangTail();
          this.tune(true);
          this.tetsu.ready(S.tetsu.from, S.tetsu.to, S.stand.yaw);
          break;
        case 'stamina_low':
          this.sfx('sfx_thread_line_stamina_low');
          break;
        case 'tetsu':
          this.tetsu.haul();
          break;
        case 'shiro_pulled_up':
          this.pulled = true;
          this.reelK = 1;
          this.tune(false);
          this.shiro.pullUp(S.edge);
          break;
        case 'let_go':
          this.dropped = true;
          this.reelK = 1;
          this.tune(false);
          this.env.brace('still');
          this.tetsu.hide();
          this.shiro.drop(S.frame);
          break;
        case 'restart':
          this.dropped = false;
          this.reelK = 0;
          this.env.brace(null);
          this.env.placeHaru(S.haru.pos, S.haru.yaw);
          this.shiro.reset(S.shiro.pos, S.shiro.yaw, this.shiro.will.ticks);
          this.shiro.slip(S.edge);
          this.shot('window');
          break;
        case 'done':
          this.free();
          break;
        default:
          break;
      }
      this.env.bus.emit('tail_hold:event', { type: e.type, held: e.held, stamina: e.stamina, misses: e.misses, letGoes: e.letGoes });
    }
  }

  /**
   * Cuts to one of the two shots. P6-059: the window's holds Haru where he stands and braces him: a held rat cannot walk out of a gust, and the gusts of a window that
   * waits blew him off the roof.
   */
  private shot(s: 'window' | 'hold'): void {
    this.camShot = s;
    this.camOn = true;
    if (s === 'window') this.env.brace('still');
    this.lastAspect = 0;
    this.placeCam();
  }

  private placeCam(): void {
    const asp = this.env.aspect();
    if (asp === this.lastAspect) return;
    this.lastAspect = asp;
    this.env.camera(this.camShot === 'window' ? tailWindowCam(this.spot, asp) : tailHoldCam(this.spot, asp));
  }

  step(dt: number): void {
    const st = this.state;
    if (st.phase === 'off' || st.phase === 'done') return;
    this.clock += dt;
    const e = this.env;
    const pressed = e.gadgetPressed();
    if (!pressed) this.fresh = true;
    const press = pressed && this.fresh;
    if (press) this.fresh = false;
    const stick = e.stick();
    const look = dt > 0 ? stick.look / dt / (stick.pad ? STICK_LOOK_RATE : MOUSE_RATE) : 0;
    const g = e.gust();
    const act = this.shiro.currentAct;
    this.steerRead = Math.max(-1, Math.min(1, stick.move + look));
    this.apply(
      st.step(dt, {
        ...NO_TAIL_INPUT,
        press,
        down: e.gadgetDown(),
        toggle: e.toggle(),
        steer: this.steerRead,
        gust: g.level,
        canAct: e.canAct(),
        hanging: act === 'hang_claws',
        back: act === 'ambush',
        up: this.pulled && act === 'ambush',
      }),
    );
    if (st.phase === 'fire') this.fireK = Math.min(1, st.t / TAIL_HOLD.fire);
    // P6-031: the window too: its shot is a staged one, and a rat walking blind off the roof in it would help no one.
    if (this.active) e.hold();
    if (this.dropped || (this.pulled && st.t >= SHIRO_BOSS.pullUp.top)) this.reelK = Math.max(0, this.reelK - dt / REEL);
    if (st.phase === 'hold' && st.held >= TAIL_HOLD.tetsuAt - TETSU_RUN) this.tetsu.go(TETSU_RUN);
    this.tetsu.step(dt);
  }

  /** Per frame, after Shiro's drawn pose. */
  sync(animDt: number): void {
    this.tetsu.sync(animDt);
    if (this.camOn) this.placeCam();
  }

  /** The line as drawn this frame: Haru's paws, over the lip, to the tail. Null when there is no line. */
  line(): ThreadDraw | null {
    const st = this.state;
    const live = st.phase === 'fire' || st.phase === 'hold' || st.phase === 'pull' || (st.phase === 'drop' && this.reelK > 0);
    if (!live) return null;
    const from = this.env.paws() ?? this.pawsAtRest();
    const tip = this.shiro.tailDrawn(this.a);
    const tail: Vec3Tuple = [tip.x, tip.y, tip.z];
    if (st.phase === 'fire') {
      const pts = tautPath(from, tail, this.spot.lip);
      return this.along(pts, this.fireK);
    }
    if (st.phase === 'drop' || (st.phase === 'pull' && st.t >= SHIRO_BOSS.pullUp.top)) return this.reelK > 0 ? this.along(tautPath(from, tail, this.spot.lip), this.reelK) : null;
    const pts = tautPath(from, tail, this.spot.lip);
    const next = pts[1] as Vec3Tuple;
    const d = [next[0] - from[0], next[1] - from[1], next[2] - from[2]];
    const len = Math.hypot(d[0] ?? 0, d[1] ?? 0, d[2] ?? 0) || 1;
    const join = mix(from, next, Math.min(0.9, JOIN_AHEAD / len));
    const help = st.tetsu ? this.tetsu.paws() : null;
    return { from, to: tail, via: pts.slice(1, -1), loop: { at: [tail[0], tail[1] + 0.012, tail[2]], dir: [0, 1, 0] }, radius: LINE_R, branch: help ? [help, join] : null };
  }

  /** The first `k` of a path. */
  private along(pts: readonly Vec3Tuple[], k: number): ThreadDraw {
    const seg: number[] = [];
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1] as Vec3Tuple;
      const b = pts[i] as Vec3Tuple;
      const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      seg.push(l);
      total += l;
    }
    let rest = total * k;
    const out: Vec3Tuple[] = [pts[0] as Vec3Tuple];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1] as Vec3Tuple;
      const b = pts[i] as Vec3Tuple;
      const l = seg[i - 1] as number;
      if (rest >= l) {
        out.push(b);
        rest -= l;
      } else {
        out.push(mix(a, b, l > 0 ? rest / l : 0));
        break;
      }
    }
    return { from: out[0] as Vec3Tuple, to: out[out.length - 1] as Vec3Tuple, via: out.slice(1, -1), loop: null, radius: LINE_R };
  }

  private pawsAtRest(): Vec3Tuple {
    const p = this.spot.stand;
    return [p.pos[0] + Math.sin(p.yaw) * 0.09, p.pos[1] + 0.05, p.pos[2] + Math.cos(p.yaw) * 0.09];
  }

  hud(): TailHoldHud | null {
    const st = this.state;
    if (st.phase !== 'window' && st.phase !== 'fire' && st.phase !== 'hold') return null;
    const left = st.windowLeft;
    const half = bandHalf(st.held);
    const g = this.env.gust();
    return {
      phase: st.phase === 'window' ? 'window' : 'hold',
      windowK: left === null ? 1 : left / TAIL_HOLD.window,
      needle: st.needle,
      band: [0.5 - half, 0.5 + half],
      inside: st.inside,
      stamina: st.stamina,
      low: st.stamina <= TAIL_HOLD.stamina.low,
      gripped: st.gripped,
      toggle: this.env.toggle(),
      progress: Math.min(1, st.held / TAIL_HOLD.pullAt),
      tetsuK: TAIL_HOLD.tetsuAt / TAIL_HOLD.pullAt,
      tetsu: st.tetsu,
      gust: Math.max(g.level, g.warn),
      keepOff: this.shiro.bodyPoints(),
    };
  }

  /** Staging: the run at `held` s of grip, with the stamina and needle given. */
  stage(o: { held?: number; stamina?: number; needle?: number }): void {
    const st = this.state;
    if (typeof o.held === 'number') st.held = o.held;
    if (typeof o.stamina === 'number') st.stamina = o.stamina;
    if (typeof o.needle === 'number') st.needle = o.needle;
  }

  info(): Record<string, unknown> {
    const st = this.state;
    const line = this.line();
    return {
      phase: st.phase,
      t: Number(st.t.toFixed(3)),
      held: Number(st.held.toFixed(3)),
      needle: Number(st.needle.toFixed(4)),
      steer: Number(this.steerRead.toFixed(3)),
      vel: Number(st.vel.toFixed(4)),
      inside: st.inside,
      band: bandHalf(st.held) * 2,
      stamina: Number(st.stamina.toFixed(4)),
      gripped: st.gripped,
      misses: st.misses,
      letGoes: st.letGoes,
      patient: st.patient,
      windowLeft: st.windowLeft,
      tetsu: st.tetsu,
      gust: this.env.gust(),
      log: [...this.log],
      line: line ? { from: rnd(line.from), via: (line.via ?? []).map(rnd), to: rnd(line.to), branch: line.branch ? line.branch.map(rnd) : null } : null,
      tetsuBody: this.tetsu.info(),
      camera: this.camOn,
      slot: this.unlend !== null,
    };
  }

  dispose(): void {
    this.stop();
    this.tetsu.dispose();
  }
}
