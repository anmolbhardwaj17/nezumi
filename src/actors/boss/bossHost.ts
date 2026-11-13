import type * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { FightTarget } from '../../systems/fight';
import type { ActorOccluder } from '../../render/actorOccluders';
import { installOccluderDither, markOccluderSubject } from '../../render/occluderDither';
import { isKnownWord } from '../../world/signage/words';
import { isFacePreset } from '../rat';
import type { FacePreset } from '../rat/face/presets';
import type { BossHud } from '../../ui/hud/bossBar';
import type { FightRowTexts } from '../../ui/hud/fightState';
import { GonzoActor, type GonzoEnv, type GonzoSpec } from './gonzoActor';
import { BODY_SOLID, type BodySolid } from './gonzoMoves';
import { maxTicks } from './gonzoHealth';
import { GONZO, GONZO_BRAIN, GONZO_MOVES, type GonzoMove } from './tuning';
import { flatArena, type ArenaPose, type BossArena } from './bossArena';
import { GONZO_GROUP, GonzoBrain } from './gonzoBrain';
import { ShiroBossActor, type ShiroSpec } from './shiroActor';
import type { ShiroArena } from './shiroArena';
import { ShiroBrain, type ShiroStartOpts } from './shiroBrain';
import { SHIRO_ACTS, SHIRO_BOSS, type ShiroAct } from './shiroTuning';
import { TailHoldRun, type TailHoldEnv, type TailHoldHud, type TailHoldSpot } from './tailHoldRun';
import type { ThreadDraw } from '../../world/threadLineView';
import { FightGroup } from '../dobu/fightBrain';
import type { RivalSpec } from '../dobu/rival';
import type { BossFrameIn, BossSubject } from '../player/bossCam';
import { shiroFrame } from './shiroFrame';
import { TailTetsu } from './tailTetsu';

/**
 * P5-029 what the boss camera frames (`BossHost.cameraFrame`): grunts within `range` m of Haru (at half weight past
 * `near` m: one coming in is framed before it is near); one winding up within
 * `windupNear` m is the danger; Gonzo's sphere (`gonzoR` m round a point `gonzoY` m over his feet, `gonzoAhead` m forward);
 * on a charge's telegraph and run the point `lookAhead` m on along his line is framed too (the look ahead).
 */
export const BOSS_FRAME = { range: 7, near: 6, windupNear: 4, gonzoR: 0.22, gonzoY: 0.11, gonzoAhead: 0.07, gruntR: 0.1, gruntY: 0.05, lookAhead: 1.5 } as const;

/** The grunt as the boss camera reads it. */
export interface CamRival {
  feet: Vec3Tuple;
  alive: boolean;
  /** Winding up a strike on Haru now. */
  winding: boolean;
}

/** Gonzo's names on the boss bar (STORY.md cast: Gonzo, 権三; the Japanese only while the word list has it). */
export const GONZO_NAME = { en: 'Gonzo', ja: '権三' } as const;

/** P6-028: Shiro on the boss bar: 白 (shiro, white), and what the bar measures. */
export const SHIRO_NAME = { en: 'Shiro', ja: '白', label: 'Will' } as const;

/** P5-028: the region's rival rats as the boss brain uses them (the grunts of phase 2 share his token). */
export interface BossRivals {
  group(id: string): FightGroup;
  spawn(specs: readonly RivalSpec[]): ReadonlyArray<{ id: string }>;
  callOff(ids?: readonly string[]): void;
  remove(id?: string): void;
  prepareGrid(near?: Vec3Tuple): number;
}

export interface BossHostEnv extends GonzoEnv {
  /** Joins a fight target to the region's list (Haru's bite and lunge); returns the remover. */
  addTarget(t: FightTarget): () => void;
  /** Compiles programs for these objects now (`RenderSystem.holdPrograms`): the hidden effects too. */
  warm(objects: readonly THREE.Object3D[]): void;
  /** A region anchor's pose, or null. */
  anchor(name: string): { pos: Vec3Tuple; yaw: number } | null;
  /** P5-028: the region's boss arena (`BuiltRegion.bossArena`), or null (combat_lab: a flat one round Gonzo). */
  arena?(): BossArena | null;
  /** P5-028: the region's rival system (made on first use), or null. */
  rivals?(): BossRivals | null;
  /** P5-028: Haru back at a phase start (placed, full pips, the knock out over). */
  resetHaru?(p: ArenaPose): void;
  /** P6-028: Haru under Shiro's paw this step (true, every step of a pin) or let go (false, once). */
  pinHaru?(on: boolean): void;
  /** P6-028: a struggle button is down now. */
  struggle?(): boolean;
  /** P6-030: the tail hold's world, with its place (`BuiltRegion.tailHold`), or null on a region with none. */
  tailHold?(): { spot: TailHoldSpot; env: TailHoldEnv } | null;
  /** P6-031: the roof as Shiro's brain reads it (`BuiltRegion.shiroArena`), or null. */
  shiroArena?(): ShiroArena | null;
  /** P6-031: the typhoon gust now, on the region's clock. */
  gustNow?(): { level: number; warn: number };
  /** P6-031: puts the region's gust clock at `t`. */
  windClock?(t: number): void;
}

/** P6-071: Shiro's core points the camera must see (the shiro_cam hidden rule's `OCC_CORE`). */
const SHIRO_SIGHT_CORE = new Set(['head', 'ears', 'neck1', 'spine3', 'hips']);

/**
 * P5-025 the region's boss (one Gonzo at a time): spawns him (`ActorSpawn` kind `gonzo` or staging), joins him to the
 * fight targets, steps and draws him, feeds the boss bar, and runs the debug `region('gonzo', ...)` staging ops.
 */
export class BossHost {
  gonzo: GonzoActor | null = null;
  /** P6-028: Shiro the boss (the roof's fight), one at a time. */
  shiro: ShiroBossActor | null = null;
  /** P5-028: his brain while the boss fight runs (`startFight`). */
  brain: GonzoBrain | null = null;
  /** P6-031: Shiro's brain while his fight runs (`startShiroFight`). */
  shiroBrain: ShiroBrain | null = null;
  private removeTail: (() => void) | null = null;
  /** P6-030: the tail hold, made on first use. */
  private tail: TailHoldRun | null = null;
  /** P6-033: a staged shot frames him with no brain on (`region('shiroBoss', {op: 'frame'})`). */
  private shiroFramed = false;
  /** P6-033: Tetsu's feet in the fight, set by what owns his body (M49, or `op: 'tetsu'`); null: his corner. */
  tetsuAt: Vec3Tuple | null = null;
  /** P6-033: a staged Tetsu standing where the fight has him (`op: 'tetsu'`), until M49 brings its own. */
  private tetsuStage: TailTetsu | null = null;
  private removeTarget: (() => void) | null = null;
  private ownGroup: FightGroup | null = null;

  constructor(private readonly env: BossHostEnv) {}

  spawnGonzo(spec: GonzoSpec): GonzoActor {
    this.removeGonzo();
    const g = new GonzoActor(spec, this.env);
    installOccluderDither(g.object);
    void g.occluder;
    this.removeTarget = this.env.addTarget(g);
    this.env.warm([g.object, ...g.warmParts]);
    this.gonzo = g;
    return g;
  }

  /** P6-028: Shiro the boss in his wet coat. No fight target: Haru's bites do not hurt him. */
  spawnShiro(spec: ShiroSpec): ShiroBossActor {
    this.removeShiro();
    const s = new ShiroBossActor(spec, this.env);
    // P6-071: the subject cone (what hides him from the camera fades) never cuts his own body.
    markOccluderSubject(s.object);
    installOccluderDither(s.object);
    void s.occluder;
    this.env.warm([s.object, ...s.warmParts]);
    this.shiro = s;
    return s;
  }

  removeShiro(): void {
    this.stopShiroFight();
    this.tail?.dispose();
    this.tail = null;
    this.shiro?.dispose();
    this.shiro = null;
  }

  /**
   * P6-030 phase 3: he goes over the lip and the 3 s window opens. Listen to `tail_hold:event`: `shiro_pulled_up` (12 s of hold) and `let_go` (0 stamina). A missed
   * window replays the slip and a let go restarts it by itself. False without Shiro or a tail hold place.
   */
  startTailHold(): boolean {
    const s = this.shiro;
    const w = this.env.tailHold?.() ?? null;
    if (!s || !w) return false;
    this.tail ??= new TailHoldRun(s, w.spot, w.env);
    this.tail.start();
    return true;
  }

  stopTailHold(): void {
    this.tail?.stop();
  }

  /**
   * P5-095, P6-060: the body solid to Haru now (they have no collider), or null. Gonzo's push out is as it was; Shiro's stays on the floor (`edges`: the roof has a drop), and is off
   * in a tail hold, where Haru is staged and held.
   */
  solidBody(): { feet: Vec3Tuple; yaw: number; solid: BodySolid; edges: boolean } | null {
    const g = this.gonzo;
    if (g) return { feet: g.feet, yaw: g.heading, solid: BODY_SOLID, edges: false };
    const s = this.shiro;
    if (!s || !s.solid || this.tail?.active) return null;
    return { feet: s.feet, yaw: s.heading, solid: SHIRO_BOSS.solid, edges: true };
  }

  /**
   * P6-031: starts Shiro's fight at a phase (1 his stalk of Tetsu, 2 or 3 a checkpoint start). Needs Shiro spawned and a region with his arena. His tail joins the fight targets:
   * a bite on it draws him in phase 1 and takes nothing off him.
   */
  startShiroFight(phase: 1 | 2 | 3 = 1, o: ShiroStartOpts = {}): ShiroBrain | null {
    const s = this.shiro;
    const arena = this.env.shiroArena?.() ?? null;
    if (!s || !arena) return null;
    this.stopShiroFight();
    const brain = new ShiroBrain(s, {
      bus: this.env.bus,
      arena,
      foe: () => {
        const f = this.env.foe();
        return f ? { pos: f.pos, yaw: f.yaw, out: f.out } : null;
      },
      gust: () => this.env.gustNow?.() ?? { level: 0, warn: 0 },
      windClock: (t) => this.env.windClock?.(t),
      resetHaru: (p) => this.env.resetHaru?.(p),
      startHold: () => this.startTailHold(),
      stopHold: () => this.stopTailHold(),
    });
    this.shiroBrain = brain;
    this.removeTail = this.env.addTarget({
      id: `${s.id}_tail`,
      kind: 'rat',
      body: () => s.tailBody(),
      alive: () => brain.biteOpen && !s.stunned(),
      engaged: () => false,
      takeHit: () => {
        brain.tailBitten();
        return true;
      },
    });
    brain.start(phase, o);
    return brain;
  }

  stopShiroFight(): void {
    this.shiroBrain?.stop();
    this.shiroBrain?.dispose();
    this.shiroBrain = null;
    this.removeTail?.();
    this.removeTail = null;
  }

  /** P6-030: the tail hold's HUD now, or null. */
  tailHud(): TailHoldHud | null {
    return this.tail?.hud() ?? null;
  }

  /** P6-030: the taut line this frame, or null (the view then draws the player's own). */
  tailLine(): ThreadDraw | null {
    return this.tail?.line() ?? null;
  }

  /**
   * P6-030 debug `region('tailHold', {op})` (staging, never for the autopilot). No op: the run's snapshot. `start`, `stop`, `stage {held, stamina, needle}`.
   */
  tailCommand(a: Record<string, unknown>): unknown {
    const op = typeof a['op'] === 'string' ? a['op'] : 'info';
    if (op === 'start') return { ok: this.startTailHold(), ...(this.tail?.info() ?? {}) };
    if (op === 'stop') this.stopTailHold();
    if (op === 'stage') {
      this.tail?.stage({
        ...(typeof a['held'] === 'number' ? { held: a['held'] } : {}),
        ...(typeof a['stamina'] === 'number' ? { stamina: a['stamina'] } : {}),
        ...(typeof a['needle'] === 'number' ? { needle: a['needle'] } : {}),
      });
    }
    return this.tail?.info() ?? null;
  }

  /** P6-028: an ActorSpawn of kind `shiro_boss`; null when the anchor is missing. */
  spawnShiroFrom(s: { id: string; at: string | { pos: Vec3Tuple; yaw: number }; fight?: boolean }): ShiroBossActor | null {
    const at = typeof s.at === 'string' ? this.env.anchor(s.at) : s.at;
    if (!at) return null;
    return this.spawnShiro({ id: s.id, at: at.pos, yaw: at.yaw, ...(s.fight ? { fight: true } : {}) });
  }

  /** Resolves an ActorSpawn's place (an anchor name or a point and a yaw); null when the anchor is missing. */
  spawnFrom(s: { id: string; at: string | { pos: Vec3Tuple; yaw: number }; fight?: boolean }): GonzoActor | null {
    const at = typeof s.at === 'string' ? this.env.anchor(s.at) : s.at;
    if (!at) return null;
    return this.spawnGonzo({ id: s.id, at: at.pos, yaw: at.yaw, ...(s.fight ? { fight: true } : {}) });
  }

  /**
   * P5-028: starts the boss fight (the brain) at a phase: 1 the arena intro, 2 or 3 a checkpoint start. Needs Gonzo spawned.
   * `placeHaru` puts Haru at the phase's start too. Returns the brain, or null without Gonzo.
   */
  startFight(phase: 1 | 2 | 3 = 1, o: { placeHaru?: boolean; seed?: number } = {}): GonzoBrain | null {
    const g = this.gonzo;
    if (!g) return null;
    this.stopFight();
    const arena = this.env.arena?.() ?? flatArena({ cx: g.feet[0], cz: g.feet[2], r: 3.5, y: g.feet[1] });
    const riv = this.env.rivals?.() ?? null;
    // The grunts' nav grid now (the arena's area), not at the roar.
    riv?.prepareGrid(arena.gruntDoors()[0]?.pos ?? g.feet);
    const group = riv ? riv.group(GONZO_GROUP) : (this.ownGroup ??= new FightGroup(GONZO_GROUP));
    // P5-100: every fight starts with a fresh token (the grunts' ids repeat per fight: a carried history replayed seeds apart).
    group.reset();
    let serial = 0;
    const brain = new GonzoBrain(g, {
      bus: this.env.bus,
      arena,
      foe: () => {
        const f = this.env.foe();
        return f ? { pos: f.pos, yaw: f.yaw, out: f.out } : null;
      },
      group,
      ownsGroup: !riv,
      summon: (doors) => {
        if (!riv) return [];
        serial++;
        const specs: RivalSpec[] = doors.map((d, i) => ({ id: `gonzo_grunt_${serial}_${i + 1}`, kind: 'grunt', at: [...d.pos], yaw: d.yaw, group: GONZO_GROUP, aware: true, minTell: GONZO_BRAIN.minTell, hold: GONZO_BRAIN.gruntHold }));
        return riv.spawn(specs).map((r) => r.id);
      },
      callOff: (ids) => riv?.callOff(ids),
      removeRats: (ids) => {
        for (const id of ids) riv?.remove(id);
      },
      resetHaru: (p) => this.env.resetHaru?.(p),
    });
    this.brain = brain;
    brain.start(phase, o);
    return brain;
  }

  stopFight(): void {
    this.brain?.stop();
    this.brain?.dispose();
    this.brain = null;
  }

  /**
   * P6-037: Shiro staged by a cutscene (`do: 'stage'` with `shiro`, M49_climb, M49_rescue): the fight's brain stops (the rescue's comes in 'over'; the opening's is not on yet).
   * `at` and `yaw` place him (`at` a point or an anchor), `act` starts an act by name (`sit`, `idle`, `pull_up` with `edge`, `walk_away` with `to`), `head` his head's look, `bell`
   * `'glint'` (the dropped bell's star), `'taken'` (off the floor), `hidden` draws him or not. On a skip (`instant`) only his end state is applied: a walk away ends gone.
   */
  stageShiro(raw: unknown, o: { instant?: boolean }, anchor: (name: string) => { pos: Vec3Tuple; yaw: number } | null): void {
    const s = this.shiro;
    if (!s || !raw || typeof raw !== 'object') return;
    const a = raw as Record<string, unknown>;
    const vec = (v: unknown): Vec3Tuple | null => (Array.isArray(v) && v.length === 3 ? [Number(v[0]), Number(v[1]), Number(v[2])] : typeof v === 'string' ? (anchor(v)?.pos ?? null) : null);
    this.stopShiroFight();
    this.shiroStaged = true;
    const at = vec(a['at']);
    const yaw = typeof a['yaw'] === 'number' ? a['yaw'] : s.heading;
    if (at) s.reset(at, yaw, s.will.ticks);
    const act = typeof a['act'] === 'string' ? (a['act'] as ShiroAct) : null;
    if (act && SHIRO_ACTS.includes(act)) {
      const to = vec(a['to']) ?? s.feet;
      if (act === 'walk_away' && o.instant) s.setDrawn(false);
      else this.shiroBegin(s, act, { to, edge: vec(a['edge']) ?? s.feet, yaw, gust: false, into: null });
    }
    if (a['head'] !== undefined) s.stageLook(a['head'] as { yaw: number; pitch: number } | null);
    if (a['bell'] === 'glint') s.stageGlint(true);
    else if (a['bell'] === 'taken') s.stageBellTaken();
    if (typeof a['hidden'] === 'boolean') s.setDrawn(!a['hidden']);
  }

  /** P6-037: a cutscene staged Shiro: at its end his head is his own and a sitting Shiro stands (the fight starts next). He stays gone if he walked off. */
  private resetShiroStage(): void {
    if (!this.shiroStaged) return;
    this.shiroStaged = false;
    const s = this.shiro;
    if (!s) return;
    s.stageLook(null);
    s.stageGlint(false);
    if (s.currentAct === 'sit') s.idle();
  }

  private shiroStaged = false;

  /** P5-034: Gonzo spawned by a cutscene's staging (a free roam play of CH4_end), taken out again at its end. */
  private stagedSpawn = false;
  /** P5-034: a cutscene has Gonzo down (`stageDown`), for the debug read. */
  staged: { at: Vec3Tuple; yaw: number; laugh: boolean; face: string | null } | null = null;

  /**
   * P5-034 (CH4_end): Gonzo down at `at` (feet on the floor under it) facing `yaw` for a cutscene: the fight is stopped, he
   * lies beaten (`GonzoActor.stageDown`). With no Gonzo (a free roam play) one is spawned, taken out by `resetStage`.
   */
  stageDown(at: Vec3Tuple, yaw: number, o: { laugh?: boolean; face?: FacePreset | null; rim?: number }): GonzoActor {
    let g = this.gonzo;
    if (!g) {
      g = this.spawnGonzo({ id: 'gonzo', at, yaw });
      this.stagedSpawn = true;
    }
    this.stopFight();
    g.place(at, yaw);
    g.stageDown(o);
    this.staged = { at: [...at], yaw, laugh: o.laugh === true || (o.laugh === undefined && this.staged?.laugh === true), face: o.face !== undefined ? o.face : (this.staged?.face ?? null) };
    return g;
  }

  /** P5-034: more of a staged Gonzo's state (laugh, face, rim) where he lies. */
  stageMore(o: { laugh?: boolean; face?: FacePreset | null; rim?: number }): void {
    const g = this.gonzo;
    if (!g || !this.staged) return;
    g.stageDown(o);
    if (o.laugh !== undefined) this.staged.laugh = o.laugh;
    if (o.face !== undefined) this.staged.face = o.face;
  }

  /**
   * P5-034: the cutscene's end: a Gonzo spawned for it goes; the mission's own stays down where he lies (the end beat and the
   * results show him there), his lantern rim back to his own.
   */
  resetStage(): void {
    this.resetShiroStage();
    if (!this.staged) return;
    this.staged = null;
    if (this.stagedSpawn) {
      this.stagedSpawn = false;
      this.removeGonzo();
      return;
    }
    this.gonzo?.stageDown({ laugh: false, rim: 1 });
  }

  /** P5-028: Haru knocked out while the boss fight runs: the brain puts the fight back to the phase's start (true). */
  retryKnockout(): boolean {
    return (this.brain?.retry() ?? false) || (this.shiroBrain?.retry() ?? false);
  }

  /**
   * P5-095: the fight strip's hint for his fight (the grunts' "Break his guard" does not fit him: he has no guard). `{key}`
   * tokens are the device's glyphs. Null when his fight is not on.
   */
  hint(): { text: string; sub: string } | null {
    const sb = this.shiroBrain;
    if (sb?.active) {
      // P6-031: phase 3 has the tail hold's own card.
      if (sb.phase === 1) return { text: 'Bait his pounce into the steel', sub: 'a tank leg or the mast behind you, then dodge' };
      if (sb.phase === 2) return { text: 'Hold {gnaw} on the three bolts', sub: 'on the catwalk, under the letter' };
      return null;
    }
    const g = this.gonzo;
    if (!g || !g.fightOn || !g.alive()) return null;
    const b = this.brain;
    const arena = b ? (this.env.arena?.() ?? null) : null;
    const phase = b?.phase ?? 1;
    if (phase === 3) {
      // P5-105: a parry is the window for the turn (he rests longer after one); P5-103: the wheel keeps its turn.
      if (arena && !arena.valveOpen('valve_b')) return { text: 'Hold {interact} at valve B', sub: 'block his bite, turn as he reels' };
      return { text: 'Block his bite in the current', sub: 'the water slams him' };
    }
    // P5-103: valve A's flood sends the grunts off (and slows him); while they stand at the ramp tops, now is the time.
    if (phase === 2 && arena && !arena.valveOpen('valve_a') && !arena.valveOpen('valve_b')) {
      if (b?.stareDown) return { text: 'Hold {interact} at valve A', sub: 'now, before the grunts come down' };
      return { text: 'Hold {interact} at valve A', sub: 'the flood sends the grunts off' };
    }
    return { text: 'Bait his charge into a wall', sub: 'bite him while he is down' };
  }

  /**
   * P6-060: the strip's rows in Shiro's fight: he has no pips and no red flash. A bite only draws him (phase 1), a combo and a lunge have nothing to land on, the teeth of phase 2 are the
   * gnaw (the hint's row). Null when his fight is not on: the rows as they are.
   */
  stripRows(): FightRowTexts | null {
    const sb = this.shiroBrain;
    if (!sb?.active) return null;
    const dodge = { text: '{dodge} Dodge', sub: 'off the ring or the arc' };
    return sb.phase === 1 ? { dodge, bite: { text: '{attack} Bite his tail', sub: 'it draws him to you' }, lunge: null } : { dodge, bite: null, lunge: null };
  }

  removeGonzo(): void {
    this.stopFight();
    this.staged = null;
    this.stagedSpawn = false;
    this.removeTarget?.();
    this.removeTarget = null;
    this.gonzo?.dispose();
    this.gonzo = null;
  }

  step(dt: number): void {
    // P5-028: the brain picks before his body steps.
    this.brain?.step(dt);
    this.shiroBrain?.step(dt);
    this.gonzo?.step(dt);
    this.shiro?.step(dt);
    this.tail?.step(dt);
  }

  sync(alpha: number, animDt: number): void {
    this.gonzo?.sync(alpha, animDt);
    this.shiro?.sync(alpha);
    this.tail?.sync(animDt);
    this.tetsuStage?.sync(animDt);
  }

  occluders(out: ActorOccluder[]): void {
    if (this.gonzo) out.push(this.gonzo.occluder);
    if (this.shiro) out.push(this.shiro.occluder);
  }

  /**
   * P5-029: what the boss camera frames beside Haru while the fight runs (`bossCam.ts`), else null: Gonzo (a must while one
   * of his moves is telegraphed or strikes), the point on along his charge's line (`BOSS_FRAME.lookAhead`), every grunt of
   * his alive within `BOSS_FRAME.range` m of Haru, and the danger the pivot leans toward: Gonzo telegraphing or striking,
   * else the nearest grunt winding up within `windupNear` m, else Gonzo.
   */
  cameraFrame(haru: Vec3Tuple, rival: (id: string) => CamRival | null): BossFrameIn | null {
    const sf = this.shiroFrameNow(haru);
    if (sf) return sf;
    const g = this.gonzo;
    const b = this.brain;
    if (!g || !b || !b.active) return null;
    const F = BOSS_FRAME;
    const flat = (p: Vec3Tuple): number => Math.hypot(p[0] - haru[0], p[2] - haru[2]);
    const mv = g.moveNow;
    const telling = mv.move !== null && mv.move !== 'roar' && (mv.phase === 'tell' || mv.phase === 'strike');
    const f = g.feet;
    const yaw = g.heading;
    const gp = { x: f[0] + Math.sin(yaw) * F.gonzoAhead, y: f[1] + F.gonzoY, z: f[2] + Math.cos(yaw) * F.gonzoAhead };
    const subjects: BossSubject[] = [{ id: g.id, ...gp, r: F.gonzoR, w: 3, hud: true, ...(telling ? { must: true } : {}) }];
    if (mv.charge && (mv.phase === 'tell' || mv.phase === 'strike')) {
      const on = Math.max(0, Math.min(F.lookAhead, mv.charge.len - mv.charge.ran));
      if (on > 0.2) subjects.push({ id: 'charge_ahead', x: f[0] + Math.sin(mv.charge.yaw) * on, y: f[1] + 0.05, z: f[2] + Math.cos(mv.charge.yaw) * on, r: 0.08, w: 1 });
    }
    // The roar of phase 2: the doors the grunts come in by, framed before they come (the look ahead of the summons).
    const arena = b.summonDue ? (this.env.arena?.() ?? null) : null;
    if (arena) arena.gruntDoors().forEach((d, i) => subjects.push({ id: `door_${i}`, x: d.pos[0], y: d.pos[1] + F.gruntY, z: d.pos[2], r: F.gruntR, w: 1 }));
    let danger: { x: number; y: number; z: number } | null = telling ? gp : null;
    let windD = Infinity;
    for (const id of b.grunts) {
      const r = rival(id);
      if (!r || !r.alive) continue;
      const d = flat(r.feet);
      if (d > F.range) continue;
      const p = { x: r.feet[0], y: r.feet[1] + F.gruntY, z: r.feet[2] };
      subjects.push({ id, ...p, r: F.gruntR, w: r.winding && d <= F.windupNear ? 2 : d > F.near ? 0.5 : 1 });
      if (!telling && r.winding && d <= F.windupNear && d < windD) {
        windD = d;
        danger = p;
      }
    }
    return { subjects, danger: danger ?? gp };
  }

  /** P6-033: Shiro's frame while his fight runs (or `framed`, a staged shot under the play camera), else null. */
  private shiroFrameNow(haru: Vec3Tuple): BossFrameIn | null {
    const s = this.shiro;
    if (!s || !(this.shiroBrain?.active || this.shiroFramed)) return null;
    const m = s.moveNow;
    const arena = this.env.shiroArena?.() ?? null;
    return shiroFrame(haru, { feet: s.feet, yaw: s.heading, act: m.act, phase: m.phase, actT: m.t, aim: m.aim, tetsu: this.tetsuNow(arena), letter: arena?.letterFrame() ?? null, ...(arena ? { avoid: arena.camAvoid } : {}) });
  }

  /**
   * P6-071: Shiro's drawn core (head, ears, neck, chest, hips: the shiro_cam hidden rule's points) and his feet height while
   * his fight frames him, else null. What blocks the camera's line to them fades (`RegionRuntime.subjectOccluder`).
   */
  shiroSight(): { core: Vec3Tuple[]; feetY: number } | null {
    const s = this.shiro;
    if (!s || !s.object.visible || !(this.shiroBrain?.active || this.shiroFramed)) return null;
    const core = s.drawnPoints().filter(([k]) => SHIRO_SIGHT_CORE.has(k)).map(([, q]) => q);
    return core.length ? { core, feetY: s.feet[1] } : null;
  }

  /** P6-033: Tetsu's feet while he stands on the roof in phases 1 and 2: the fight's own body (`tetsuAt`), else his corner. */
  private tetsuNow(arena: ShiroArena | null): Vec3Tuple | null {
    if ((this.shiroBrain?.phase ?? 3) > 2) return null;
    return this.tetsuAt ?? arena?.tetsu ?? null;
  }

  /**
   * P6-033 read only (`bossCamProbe`): world points on what Shiro's fight frames, drawn where there is a drawn body: his bones, the ring's rim, the arc's rim, Tetsu, the letter
   * and its lane, the taut line. Null outside his fight.
   */
  shiroCamPoints(): Record<string, Array<[string, Vec3Tuple]> | null> | null {
    const s = this.shiro;
    if (!s || !(this.shiroBrain?.active || this.shiroFramed)) return null;
    const m = s.moveNow;
    const arena = this.env.shiroArena?.() ?? null;
    const live = m.phase === 'tell' || m.phase === 'strike';
    const P = SHIRO_BOSS;
    const round = (c: Vec3Tuple, r: number, from: number, to: number, n: number): Array<[string, Vec3Tuple]> =>
      Array.from({ length: n }, (_, i) => {
        const a = from + ((to - from) * i) / (n - 1);
        return [`${i}`, [c[0] + Math.sin(a) * r, c[1] + 0.01, c[2] + Math.cos(a) * r] as Vec3Tuple];
      });
    const line = this.tail?.line() ?? null;
    const tetsu = this.tetsuNow(arena);
    const onLine = this.tail?.info()['tetsuBody'] as { shown?: boolean; pos?: Vec3Tuple } | undefined;
    return {
      shiro: s.drawnPoints(),
      ring: m.act === 'pounce' && live && m.aim ? round(m.aim, P.pounce.ring * 1.5, 0, Math.PI * 2, 9) : null,
      arc: m.act === 'swipe' && live ? [...round(s.feet, P.swipe.reach, s.heading - P.swipe.half, s.heading + P.swipe.half, 5)] : null,
      tetsu: tetsu ? [['feet', tetsu], ['top', [tetsu[0], tetsu[1] + 0.12, tetsu[2]]]] : onLine?.shown && onLine.pos ? [['feet', onLine.pos], ['top', [onLine.pos[0], onLine.pos[1] + 0.12, onLine.pos[2]]]] : null,
      letter: arena?.letterFrame()?.map((q, i) => [`${i}`, q] as [string, Vec3Tuple]) ?? null,
      line: line ? [['from', [...line.from] as Vec3Tuple], ...(line.via ?? []).map((q, i) => [`via${i}`, [...q] as Vec3Tuple] as [string, Vec3Tuple]), ['to', [...line.to] as Vec3Tuple]] : null,
    };
  }

  /** The boss bar: only while his fight is on (beaten, the bar stays empty until the fight ends). */
  hud(): BossHud | null {
    const s = this.shiro;
    if (s?.fightOn) {
      const w = s.will;
      return { id: s.id, name: SHIRO_NAME.en, ja: isKnownWord(SHIRO_NAME.ja) ? SHIRO_NAME.ja : null, label: SHIRO_NAME.label, bars: w.bars, perBar: w.perBar, ticks: w.ticks, stunned: s.stunned(), feet: s.feet, yaw: s.heading, scale: SHIRO_BOSS.hudScale };
    }
    const g = this.gonzo;
    if (!g || !g.fightOn) return null;
    const h = g.health;
    return { id: g.id, name: GONZO_NAME.en, ja: isKnownWord(GONZO_NAME.ja) ? GONZO_NAME.ja : null, bars: h.bars, perBar: h.perBar, ticks: Math.max(0, Math.min(maxTicks(h), h.ticks)), stunned: g.stunned(), ...(g.alive() ? { feet: g.feet, yaw: g.heading, scale: GONZO.scale } : {}) };
  }

  /**
   * Debug `region('gonzo', {op, ...})` (staging, never for the autopilot). No op (or `info`): his snapshot or null.
   * `spawn {at: [x, y, z] | anchor, yaw, id, fight}`, `remove`, `place {at, yaw}`, `move {move: charge|slam|roar|throw|bite,
   * yaw, to}`, `walk {to}`, `idle`, `react {kind: stun|stagger|fall, sec, parried}`, `hit {kind: bite|lunge}` (as Haru's,
   * through `takeHit`), `health {ticks | bars, wallStuns}`, `face {preset | null}`, `fight {on}`, `probe` (the drawn pose: floor gaps, the raised paw), `seek {sec}` (steps him
   * alone on 1/60 s steps: stills of a move's later frames).
   */
  command(a: Record<string, unknown>): unknown {
    const op = typeof a['op'] === 'string' ? a['op'] : 'info';
    const vec = (v: unknown): Vec3Tuple | null => (Array.isArray(v) && v.length >= 3 ? [Number(v[0]), Number(v[1]), Number(v[2])] : null);
    if (op === 'spawn') {
      const anchor = typeof a['anchor'] === 'string' ? this.env.anchor(a['anchor']) : typeof a['at'] === 'string' ? this.env.anchor(a['at']) : null;
      const at = vec(a['at']) ?? anchor?.pos ?? null;
      if (!at) return { error: 'spawn needs at: [x, y, z] or an anchor' };
      const g = this.spawnGonzo({ id: typeof a['id'] === 'string' ? a['id'] : 'gonzo', at, yaw: typeof a['yaw'] === 'number' ? a['yaw'] : (anchor?.yaw ?? 0), ...(a['fight'] === true ? { fight: true } : {}) });
      return g.info();
    }
    if (op === 'remove') {
      this.removeGonzo();
      return null;
    }
    const g = this.gonzo;
    if (!g) return op === 'info' ? null : { error: 'no gonzo' };
    switch (op) {
      case 'place': {
        const at = vec(a['at']);
        if (at) g.place(at, typeof a['yaw'] === 'number' ? a['yaw'] : g.heading);
        break;
      }
      case 'move': {
        const m = a['move'];
        if (typeof m !== 'string' || !(GONZO_MOVES as readonly string[]).includes(m)) return { error: `move must be one of ${GONZO_MOVES.join(', ')}` };
        const to = vec(a['to']);
        const ok = g.startMove(m as GonzoMove, { ...(typeof a['yaw'] === 'number' ? { yaw: a['yaw'] } : {}), ...(to ? { to } : {}) });
        if (!ok) return { error: `cannot start ${m} now (${g.currentAct})`, info: g.info() };
        break;
      }
      case 'walk': {
        const to = vec(a['to']);
        if (to) g.walk(to);
        break;
      }
      case 'idle':
        g.idle();
        break;
      case 'react': {
        const k = a['kind'];
        if (k === 'stun' || k === 'stagger' || k === 'fall') g.react(k, { ...(typeof a['sec'] === 'number' ? { sec: a['sec'] } : {}), ...(a['parried'] === true ? { parried: true } : {}) });
        break;
      }
      case 'hit': {
        const kind = a['kind'] === 'lunge' ? 'lunge' : 'bite';
        const b = g.body();
        const landed = g.takeHit({ by: 'haru', kind, n: kind === 'lunge' ? 2 : 1, dir: [0, 1], knock: 0, stagger: kind === 'lunge' ? 1 : 0.4, pos: [...b.pos] });
        return { landed, info: g.info() };
      }
      case 'health': {
        const ticks = typeof a['ticks'] === 'number' ? a['ticks'] : typeof a['bars'] === 'number' ? a['bars'] * g.health.perBar : null;
        g.setHealth(ticks, typeof a['wallStuns'] === 'number' ? a['wallStuns'] : null);
        break;
      }
      case 'face': {
        const p = a['preset'];
        g.forceFace(typeof p === 'string' && isFacePreset(p) ? p : null);
        break;
      }
      case 'fight':
        g.fightOn = a['on'] !== false;
        break;
      case 'probe':
        return { ...g.probe(), info: g.info() };
      // P5-030 (look tuning): his lantern rim `{op: 'rim', rgb: [r, g, b]}` (linear; [0, 0, 0] off).
      case 'rim': {
        const c = Array.isArray(a['rgb']) ? (a['rgb'] as number[]).map(Number) : [0, 0, 0];
        g.model.setRim(c[0] ?? 0, c[1] ?? 0, c[2] ?? 0);
        break;
      }
      // P5-028: the boss fight: `{op: 'brain', phase: 1|2|3, placeHaru, seed?}` starts his brain at a phase (P5-031: `seed` varies
      // his rests and move picks for the fairness runs); `{op: 'brain', on: false}`
      // stops it; `{op: 'retry'}` puts the fight back to the phase start (as a knock out does).
      case 'brain': {
        if (a['on'] === false) {
          this.stopFight();
          break;
        }
        const ph = a['phase'] === 2 ? 2 : a['phase'] === 3 ? 3 : 1;
        this.startFight(ph, { placeHaru: a['placeHaru'] === true, ...(typeof a['seed'] === 'number' ? { seed: a['seed'] } : {}) });
        return { info: g.info(), brain: this.brain?.info() ?? null };
      }
      case 'retry':
        return { retried: this.retryKnockout(), brain: this.brain?.info() ?? null };
      case 'seek': {
        const sec = typeof a['sec'] === 'number' ? Math.max(0, Math.min(10, a['sec'])) : 0;
        for (let t = 0; t < sec - 1e-9; t += 1 / 60) g.step(1 / 60);
        break;
      }
      default:
        break;
    }
    return g.info();
  }

  /** P5-028 read only (`region('boss')`, the bot may read it): Gonzo, his brain, the arena's water and valves. */
  read(): { gonzo: ReturnType<GonzoActor['info']>; brain: ReturnType<GonzoBrain['info']> | null; arena: { level: number; goal: number; valves: Record<string, boolean>; current: boolean } | null } | null {
    const g = this.gonzo;
    if (!g) return null;
    const ar = this.env.arena?.() ?? null;
    const info = g.info();
    return {
      gonzo: { ...info, log: [] },
      brain: this.brain?.info() ?? null,
      arena: ar ? { level: Math.round(ar.level() * 1000) / 1000, goal: Math.round(ar.waterGoal() * 1000) / 1000, valves: { valve_a: ar.valveOpen('valve_a'), valve_b: ar.valveOpen('valve_b') }, current: ar.current() } : null,
    };
  }

  /** P6-031 read only (`region('shiroFight')`, the bot may read it): Shiro, his brain, and the fight's cues a player sees: his ring and his tell. */
  shiroRead(): { shiro: ReturnType<ShiroBossActor['info']>; brain: ReturnType<ShiroBrain['info']> | null } | null {
    const s = this.shiro;
    if (!s) return null;
    return { shiro: { ...s.info(), log: [] }, brain: this.shiroBrain?.info() ?? null };
  }

  /**
   * P6-028 debug `region('shiroBoss', {op, ...})` (staging, never for the autopilot). No op (or `info`): his snapshot or null.
   * `spawn {at | anchor, yaw, id, fight}`, `remove`, `pose {pose, at, yaw, to, edge, t, gust, ...}` a frame of a move: from `at`, `t` s of fixed
   * steps, held (`thaw` lets go). Poses: every `SHIRO_ACTS`, and `hang_claws`, `hang_tail`, `pull_up` from the lip `edge`. `slam {into: {id, x, z, r}, at, yaw, t}`
   * a pounce into steel (no `into`: the reel where he stands), `pin {}` the pin on Haru now, `will {ticks | segments}`, `fight {on}`, `pounce {to, gust}`,
   * `swipe {yaw}`, `move {act, to}`, `probe {box, floor}`, `seek {sec}`. P6-031: `brain {phase, placeHaru, seed, noDud}` starts his fight, `brain {on: false}` stops it, `retry` as a
   * knock out does.
   */
  shiroCommand(a: Record<string, unknown>): unknown {
    const op = typeof a['op'] === 'string' ? a['op'] : 'info';
    const vec = (v: unknown): Vec3Tuple | null => (Array.isArray(v) && v.length >= 3 ? [Number(v[0]), Number(v[1]), Number(v[2])] : null);
    if (op === 'spawn') {
      const anchor = typeof a['anchor'] === 'string' ? this.env.anchor(a['anchor']) : typeof a['at'] === 'string' ? this.env.anchor(a['at']) : null;
      const at = vec(a['at']) ?? anchor?.pos ?? null;
      if (!at) return { error: 'spawn needs at: [x, y, z] or an anchor' };
      return this.spawnShiro({ id: typeof a['id'] === 'string' ? a['id'] : 'shiro_boss', at, yaw: typeof a['yaw'] === 'number' ? a['yaw'] : (anchor?.yaw ?? 0), ...(a['fight'] === true ? { fight: true } : {}) }).info();
    }
    if (op === 'remove') {
      this.removeShiro();
      return null;
    }
    const s = this.shiro;
    if (!s) return op === 'info' ? null : { error: 'no shiro_boss' };
    const postOf = (v: unknown): { id: string; x: number; z: number; r: number } | null => {
      const p = v as { id?: unknown; x?: unknown; z?: unknown; r?: unknown } | null | undefined;
      return p && typeof p.x === 'number' && typeof p.z === 'number' ? { id: typeof p.id === 'string' ? p.id : 'steel', x: p.x, z: p.z, r: typeof p.r === 'number' ? p.r : 0.07 } : null;
    };
    switch (op) {
      case 'pose': {
        const name = a['pose'];
        if (typeof name !== 'string' || !(SHIRO_ACTS as readonly string[]).includes(name)) return { error: `pose must be one of ${SHIRO_ACTS.join(', ')}` };
        const at = vec(a['at']) ?? s.feet;
        const yaw = typeof a['yaw'] === 'number' ? a['yaw'] : s.heading;
        const t = typeof a['t'] === 'number' ? a['t'] : 0;
        const to = vec(a['to']) ?? at;
        const edge = vec(a['edge']) ?? at;
        s.stage(at, yaw, () => this.shiroBegin(s, name as ShiroAct, { to, edge, yaw, gust: a['gust'] === true, into: postOf(a['into']) }), t);
        break;
      }
      case 'thaw':
        s.thaw();
        break;
      case 'fxAll':
        s.fxAll(a['on'] !== false);
        break;
      case 'slam': {
        const post = postOf(a['into']);
        if (post) {
          const at = vec(a['at']) ?? s.feet;
          const yaw = typeof a['yaw'] === 'number' ? a['yaw'] : s.heading;
          const t = typeof a['t'] === 'number' ? a['t'] : 0;
          s.stage(at, yaw, () => void s.pounce([post.x, at[1], post.z], { into: post }), t);
          if (a['hold'] !== true) s.thaw();
        } else s.slam();
        break;
      }
      case 'pin':
        s.thaw();
        return { landed: s.pinNow(), info: s.info() };
      case 'pounce': {
        const to = vec(a['to']);
        if (to) s.pounce(to, { gust: a['gust'] === true, ...(postOf(a['into']) ? { into: postOf(a['into']) as NonNullable<ReturnType<typeof postOf>> } : {}) });
        break;
      }
      case 'swipe':
        s.swipe(typeof a['yaw'] === 'number' ? a['yaw'] : undefined);
        break;
      case 'move': {
        const name = a['act'];
        if (typeof name !== 'string' || !(SHIRO_ACTS as readonly string[]).includes(name)) return { error: 'move needs act' };
        s.thaw();
        const at = s.feet;
        this.shiroBegin(s, name as ShiroAct, { to: vec(a['to']) ?? at, edge: vec(a['edge']) ?? at, yaw: typeof a['yaw'] === 'number' ? a['yaw'] : s.heading, gust: a['gust'] === true, into: postOf(a['into']) });
        break;
      }
      case 'will': {
        const t = typeof a['ticks'] === 'number' ? a['ticks'] : typeof a['segments'] === 'number' ? a['segments'] * s.will.perBar : null;
        if (t !== null) s.setWill(t);
        break;
      }
      case 'fight':
        s.fightOn = a['on'] !== false;
        break;
      case 'brain': {
        if (a['on'] === false) {
          this.stopShiroFight();
          break;
        }
        const ph = a['phase'] === 2 ? 2 : a['phase'] === 3 ? 3 : 1;
        this.startShiroFight(ph, { placeHaru: a['placeHaru'] === true, noDud: a['noDud'] === true, ...(typeof a['seed'] === 'number' ? { seed: a['seed'] } : {}) });
        return { info: s.info(), brain: this.shiroBrain?.info() ?? null };
      }
      case 'retry':
        return { retried: this.retryKnockout(), brain: this.shiroBrain?.info() ?? null };
      case 'frame':
        this.shiroFramed = a['on'] !== false;
        break;
      case 'tetsu': {
        // P6-033 staging: a Tetsu standing on the roof (`at`, `yaw`), `on: false` takes him away.
        const at = vec(a['at']);
        if (a['on'] === false || !at) {
          this.tetsuStage?.dispose();
          this.tetsuStage = null;
          this.tetsuAt = null;
          break;
        }
        this.tetsuStage ??= new TailTetsu(this.env.scene);
        this.tetsuStage.stand(at, typeof a['yaw'] === 'number' ? a['yaw'] : 0);
        this.tetsuAt = at;
        break;
      }
      case 'probe': {
        const b = Array.isArray(a['box']) ? (a['box'] as number[]) : null;
        return { ...s.probe(b && b.length === 4 ? [Number(b[0]), Number(b[1]), Number(b[2]), Number(b[3])] : null, typeof a['floor'] === 'number' ? a['floor'] : s.feet[1]), info: s.info() };
      }
      case 'points':
        // P6-037 read only (m49_cut.js): his drawn bones, and whether he is drawn at all.
        return { points: s.drawnPoints(), drawn: s.object.visible };
      case 'seek': {
        const sec = typeof a['sec'] === 'number' ? Math.max(0, Math.min(10, a['sec'])) : 0;
        for (let t = 0; t < sec - 1e-9; t += 1 / 60) s.step(1 / 60);
        break;
      }
      default:
        break;
    }
    return s.info();
  }

  /** Starts an act by name (staging). */
  private shiroBegin(s: ShiroBossActor, act: ShiroAct, o: { to: Vec3Tuple; edge: Vec3Tuple; yaw: number; gust: boolean; into: { id: string; x: number; z: number; r: number } | null }): void {
    switch (act) {
      case 'stalk':
        s.goTo(o.to, 'stalk');
        break;
      case 'walk':
        s.goTo(o.to, 'walk');
        break;
      case 'run':
        s.goTo(o.to, 'run');
        break;
      case 'hop':
        s.hop(o.to);
        break;
      case 'ambush':
        s.ambush(o.yaw);
        break;
      case 'pounce':
        s.pounce(o.to, { gust: o.gust, ...(o.into ? { into: o.into } : {}) });
        break;
      case 'swipe':
        s.swipe(o.yaw);
        break;
      case 'slam':
      case 'stun':
        s.slam(null, o.yaw);
        break;
      case 'pin':
        s.pinNow();
        break;
      case 'shake':
        s.shake();
        break;
      case 'slip':
        s.slip(o.edge);
        break;
      case 'hang_claws':
        s.hangClaws(o.edge, o.yaw);
        break;
      case 'hang_tail':
        s.hangClaws(o.edge, o.yaw);
        s.step(1 / 60);
        s.hangTail();
        break;
      case 'pull_up':
        s.hangClaws(o.edge, o.yaw);
        s.step(1 / 60);
        s.hangTail();
        for (let i = 0; i < 40; i++) s.step(1 / 60);
        s.pullUp(o.edge);
        break;
      case 'climb_back':
        s.hangClaws(o.edge, o.yaw);
        s.step(1 / 60);
        s.climbBack(o.edge);
        break;
      case 'drop':
        s.drop(o.to);
        break;
      case 'sit':
        s.sit(o.yaw);
        break;
      case 'walk_away':
        s.walkAway(o.to);
        break;
      default:
        s.idle(o.yaw);
    }
  }

  dispose(): void {
    this.removeGonzo();
    this.removeShiro();
    this.tetsuStage?.dispose();
    this.tetsuStage = null;
  }
}
