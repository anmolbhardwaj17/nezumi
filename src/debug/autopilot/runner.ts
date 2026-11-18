import type { GuardInfo } from '../../actors/ai/guard';
import type { EscortInfo } from '../../actors/ai/escort';
import type { CameraInfo } from '../../actors/ai/cctvCamera';
import { DEFAULT_MOVE_PRESET, isMovePresetName, MOVE_PRESETS, type MovePreset } from '../../actors/player/movePresets';
import { cookBot } from './cook';
import { chaseStart, chaseTick } from './chaseBot';
import { fightBot } from './fightBot';
import { gonzoBot, type GonzoBotResult } from './gonzoBot';
import { shiroBot, type ShiroBotResult } from './shiroBot';
import { FIXED_HZ } from '../../core/loop';
import { FramePace } from './pace';
import { budgetRule, budgetVerdict, type BudgetRule, type ProgressMark } from './budget';
import { dist2d, FINE_RADIUS, FINE_TOL, gotoTick, moveAxis, stopDistance, StuckWatch } from './nav';
import { feetOffset } from '../../actors/player/swing';
import type { AutopilotDebug, AutopilotOptions, AutopilotResult, CrowSnapshot, GadgetSnapshot, GustSnapshot, KittenSnapshot, PupSnapshot, RivalSnapshot, ShiroSnapshot, Solution, TailSnapshot, CrowdSnapshot, RaftSnapshot, CampSnapshot, StaffSnapshot, AllySnapshot, MarketCatSnapshot, GasChamberSnapshot, Step, SwingSnapshot, Target, World } from './types';

/** Thrown to end the run early with a reason. */
class PilotFail extends Error {}
/** Thrown when the mission completed before the script ended (not a failure). */
class PilotDone extends Error {}
/** Thrown when the run reached the objective it was asked to stop at (`stopAtObjective`). */
class PilotStop extends Error {}

export interface PilotDeps {
  /** Real time pause between control ticks (ms). Replaceable in tests. */
  sleep(ms: number): Promise<void>;
  /** Wall clock in ms. */
  wall(): number;
}

const realDeps: PilotDeps = { sleep: (ms) => new Promise((r) => setTimeout(r, ms)), wall: () => performance.now() };

const TICK_MS = 20;
/** P4-055: sim seconds a hide still waits for the hide peek camera to turn to its spot (it takes about 2 s). */
const HIDE_SHOT_SETTLE = 2.4;
/** A tap polls the mission clock this often (ms), and gives up on a clock that stands still after this much wall time. */
const TAP_TICK_MS = 5;
const TAP_WALL_MAX = 1500;
/** The interact creep: wait this long (sim s) for the prompt, then creep back toward the goto spot when within `from` m, until `close` m or `max` s. */
const NUDGE = { wait: 0.5, max: 2.5, from: 0.6, close: 0.015 } as const;
/** A goto with `holdWhile` gives up after standing this long (mission clock seconds), so a bot never waits for ever. */
const HOLD_MAX = 120;
const AXES = ['sprint', 'sneak', 'jump', 'interact', 'gnaw', 'squeak', 'crouch', 'gadget', 'dodge'];
/** P4-027: a crow's spot this close (m, flat) to the rat is a dive at it (the strike's circle is 0.35 m). */
const CROW_AT_RAT = 0.7;
/** The dodge is held this long (sim s) before it is let go (at least a fixed step: the press is read on a step). */
const DODGE_HOLD = 0.05;

const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Plays a solution script. Everything it does to the game goes through `AutopilotDebug.input`, the same action layer a
 * player uses. It reads state, never writes it (no positions, no teleports, no AI edits, no skipped objectives).
 */
export class Pilot {
  private sneaking = false;
  private scale = 2;
  /** +1 or -1: which way a positive look input turns the camera yaw (measured on first use). */
  private lookSign = 0;
  private readonly t0: number;
  /** P5-106: the mission clock's whole step count at the run's first read of a running mission (the bot's clock starts there). */
  private stepBase: number | null = null;
  /** Fail restarts already counted when the run began (P2-113). */
  private retries0 = 0;
  private stepName = 'start';
  /** The spot the last goto arrived at (x, z): where an interact step creeps back to when the prompt is not up. */
  private lastTarget: [number, number] | null = null;
  private readonly stepLog: string[] = [];
  /** P4-027: the crow guard (`crowGuard` step): on, its options, the dodge held since (sim s), the dives already answered. */
  private guard: Extract<Step, { kind: 'crowGuard' }> | null = null;
  private dodgeAt: number | null = null;
  private dodgeSteered = false;
  /** The dive the held dodge answers (its `dodged` key): forgotten again when the press did not start a roll. */
  private dodgeKey: string | null = null;
  private readonly dodged = new Set<string>();
  /** P4-027: the last crow strike already written to the step log (event time `t`). */
  private hitSeen = -1;
  readonly world: World;
  /** P5-044: the wall clock budget (null: none) and the last progress mark (a step, objective, checkpoint, line, shot or region). */
  private readonly budget: BudgetRule | null;
  private mark: ProgressMark | null = null;
  private progressKey = '';
  private stepIndex = -1;
  /** P5-044 negative control (`?pilotstall=<step>`): the bot stands still for ever at this step (1 based), making no progress. */
  private readonly stallAt: number | null;

  constructor(
    private readonly d: AutopilotDebug,
    private readonly opts: AutopilotOptions = {},
    private readonly deps: PilotDeps = realDeps,
  ) {
    this.t0 = deps.wall();
    this.budget = budgetRule(opts);
    this.stallAt = opts.stallAtStep ?? null;
    (globalThis as { __pilotProgress?: ProgressMark | null }).__pilotProgress = null;
    this.world = {
      state: () => d.state(),
      mission: () => d.mission('state'),
      events: () => d.events(),
      anchor: (name) => this.anchorOf(name),
      guard: (id) => this.guardOf(id),
      escort: () => (d.region('escort') as EscortInfo | null) ?? null,
      camera: (id) => {
        const r = d.region('cctv', { id });
        return Array.isArray(r) && r.length > 0 ? (r[0] as CameraInfo) : null;
      },
      pups: () => (d.region('pupLine') as PupSnapshot | null) ?? null,
      prisoners: () => (d.region('prisoners') as PupSnapshot | null) ?? null,
      rivals: () => (d.region('rivals') as RivalSnapshot | null) ?? null,
      gadget: () => (d.region('gadget') as GadgetSnapshot | null) ?? null,
      crows: () => (d.region('crows') as CrowSnapshot | null) ?? null,
      gusts: () => (d.region('gusts') as GustSnapshot | null) ?? null,
      kitten: () => (d.region('kitten') as KittenSnapshot | null) ?? null,
      shiro: () => ((d.region('shiro') as { hunters?: ShiroSnapshot[] } | null)?.hunters ?? [])[0] ?? null,
      tail: () => {
        const t = d.region('tail') as TailSnapshot | null;
        return t && (t.meter || t.target) ? t : null;
      },
      crowd: () => (d.region('crowd') as CrowdSnapshot | null) ?? null,
      rafts: () => ((d.region('rafts') as { rafts?: RaftSnapshot[] } | null)?.rafts ?? null),
      camp: () => (d.region('camp') as CampSnapshot | null) ?? null,
      staff: () => (d.region('kobanStaff') as StaffSnapshot | null) ?? null,
      gasCycle: () => ((d.region('gasCycle') as { chambers?: GasChamberSnapshot[] } | null)?.chambers ?? null),
      ally: () => (d.region('ally') as AllySnapshot | null) ?? null,
      marketCats: () => ((d.region('marketCat') as { cats?: MarketCatSnapshot[] } | null)?.cats ?? []),
      pos: () => d.state().player?.pos ?? null,
      region: () => d.state().region,
    };
  }

  async run(id: string, solution: Solution): Promise<AutopilotResult> {
    const d = this.d;
    this.scale = Math.min(4, Math.max(0.25, this.opts.timeScale ?? 2));
    let reason: string | undefined;
    let stopped = false;
    try {
      // `resumeAt` (P2-113): the mission is already running (back at a checkpoint after a catch): go on from that step.
      const resume = this.opts.resumeAt;
      // P2-121: a New Game start plays the story intro first (then its chapter card and the mission's load).
      if (!resume && solution.intro && d.state().cutscene) {
        // P7-354: the mission's own intro may follow the story intro (after its chapter card): each is watched or skipped.
        const running = (): boolean => d.state().mission === id && d.mission('state').status === 'running';
        for (let k = 0; k < 3; k++) {
          await this.cutscene({ kind: 'cutscene', start: 0, timeout: 240, ...(solution.intro === 'skip' ? { skip: true } : {}) });
          await this.waitFor('the mission after the intro', () => running() || d.state().cutscene !== undefined, 240);
          if (running()) break;
        }
      }
      if (!resume && (d.state().mission !== id || d.mission('state').status !== 'running')) await d.startMission(id);
      this.retries0 = d.mission('state').retries ?? 0;
      d.timeScale(this.scale);
      await this.waitFor('player to exist', () => d.state().player !== undefined && d.mission('state').status === 'running', 20);
      let first = 0;
      if (resume) {
        first = solution.steps.findIndex((s) => 'label' in s && s.label === resume);
        if (first < 0) throw new PilotFail(`no step labelled "${resume}" to resume at`);
      }
      for (let i = first; i < solution.steps.length; i++) {
        const step = solution.steps[i] as Step;
        this.stepName = `step ${i + 1} ${step.kind}${'target' in step ? ' ' + String(step.target) : ''}${'label' in step ? ' ' + step.label : ''}`;
        // Readable from a verify script that wants to know where the bot is (debug aid only).
        (globalThis as { __pilotStep?: string }).__pilotStep = this.stepName;
        this.stepLog.push(`${d.mission('state').elapsed.toFixed(0)} ${this.stepName}`);
        this.stepIndex = i;
        this.noteProgress();
        if (this.stallAt === i + 1) await this.waitFor('ever (pilotstall: a stuck bot, the budget negative control)', () => false, Infinity);
        // A cutscene that is playing when a step starts is watched to its end first (gameplay input is muted in one).
        if (step.kind !== 'cutscene' && d.state().cutscene) await this.cutscene({ kind: 'cutscene', start: 0 });
        await this.play(step);
      }
      // The script is done: give the mission a moment to register the last objective.
      await this.waitFor('the mission to complete', () => d.mission('state').status === 'complete', 6);
    } catch (e) {
      if (e instanceof PilotStop) stopped = true;
      else if (!(e instanceof PilotDone)) reason = e instanceof PilotFail ? `${this.stepName}: ${e.message}` : `${this.stepName}: ${String((e as Error)?.message ?? e)}`;
      if (reason && this.guard) {
        this.logHits();
        reason += this.skyContext();
      }
    } finally {
      this.release();
      d.timeScale(1);
    }
    const m = d.mission('state');
    if (!reason && !stopped && m.status !== 'complete') reason = `mission ended as ${m.status}`;
    return { ok: !reason, ms: Math.round(m.elapsed * 1000), ...(reason ? { reason } : {}), detections: m.detections, steps: this.stepLog };
  }

  // ---- steps -----------------------------------------------------------------------------------------------------

  private async play(step: Step): Promise<void> {
    switch (step.kind) {
      case 'goto':
        return this.goto(step);
      case 'waitUntil':
        return this.waitFor(step.label, () => step.test(this.world), step.timeout ?? 40);
      case 'wait': {
        const until = this.simNow() + step.seconds;
        return this.waitFor('wait', () => this.simNow() >= until, step.seconds + 10);
      }
      case 'sneak':
        this.sneaking = step.on;
        return;
      case 'interact':
        return this.interact(step);
      case 'holdInteract':
        return this.holdInteract(step);
      case 'hold':
        return this.hold(step.action, step.seconds, step.until, step.timeout ?? (step.seconds ?? 10) + 10);
      case 'gnaw': {
        // The event log is a ring (600 entries): mark by event time, never by index (a full log never grows past the mark).
        const mark = this.d.events().at(-1)?.t ?? -Infinity;
        const done = (): boolean => this.d.events().some((e) => e.t > mark && e.type === 'gnaw:done' && (!step.id || (e.data as { id?: string } | undefined)?.id === step.id));
        return this.hold('gnaw', undefined, () => done(), step.timeout ?? 20);
      }
      case 'magnet':
        return this.magnet(step);
      case 'jump': {
        if (step.toward !== undefined) this.steer(await this.resolve(step.toward));
        else this.d.input('move', [0, 1]);
        this.d.input('sprint', !!step.sprint);
        if (step.runUp) {
          const until = this.simNow() + step.runUp;
          const target = step.toward !== undefined ? await this.resolve(step.toward) : null;
          await this.waitFor('the run up', () => {
            if (target) this.steer(target);
            return this.simNow() >= until;
          }, step.runUp + 5);
        }
        if (step.takeoff !== undefined) {
          if (step.toward === undefined) throw new PilotFail('a jump with a take-off point needs a target');
          const from = await this.resolve(step.takeoff);
          const to = await this.resolve(step.toward);
          // P2-143: the run up, the hop and the landing play at time scale 1 at most, so a loaded page (long frames, each
          // worth up to 12 sim steps at scale 4) still observes the rat every few centimetres and the take-off lands where planned.
          this.d.timeScale(Math.min(1, this.scale));
          try {
            this.d.input('jump', false);
            // P4-053 `paced`: still a few frames (the page timed), then the whole jump at the fitted time scale.
            const pace = step.paced ? await this.settlePace() : null;
            await this.runToTakeoff(from, to, !!step.sprint, pace);
            const pressed = this.simNow();
            this.d.input('jump', true);
            await this.simFor(step.hold ?? 0.06);
            this.d.input('jump', false);
            if (step.double !== undefined) await this.doubleJump(pressed, step.double, step.doubleHold ?? 0.15);
            await this.waitFor('landing', () => this.d.state().player?.mode === 'ground', 4);
            await this.simFor(0.1);
          } finally {
            this.d.input('jump', false);
            this.d.timeScale(this.scale);
          }
        } else if (step.pullUp && step.toward !== undefined) {
          // P4-031: a hop onto a ledge from a standstill: the stick on the target through the flight and the hang, let go
          // once the pull up (mantle) starts, at time scale 1 at most (a loaded page at scale 4 reads the mantle late).
          const aim = await this.resolve(step.toward);
          this.d.timeScale(Math.min(1, this.scale));
          try {
            this.steer(aim);
            await this.simTap('jump', step.hold ?? 0.06);
            let letGo = false;
            await this.waitFor('landing', () => {
              const m = this.d.state().player?.mode;
              if (m === 'mantle') letGo = true;
              if (letGo) this.d.input('move', [0, 0]);
              else this.steer(aim);
              return m === 'ground';
            }, 4);
            this.d.input('move', [0, 0]);
            await this.simFor(0.15);
          } finally {
            this.d.input('jump', false);
            this.d.timeScale(this.scale);
          }
        } else {
          const pressed = this.simNow();
          if (step.hold !== undefined) await this.simTap('jump', step.hold);
          else await this.tap('jump', 60);
          if (step.double !== undefined) await this.doubleJump(pressed, step.double, step.doubleHold ?? 0.15);
          // P4-027 `steerAir`: the stick kept on the target every tick until the landing (camera relative input: a stick set
          // once points elsewhere when the camera swings, and in a hang a sideways stick shimmies along the ledge).
          const aim = step.steerAir && step.toward !== undefined ? await this.resolve(step.toward) : null;
          await this.waitFor('landing', () => {
            if (aim) this.steer(aim);
            return this.d.state().player?.mode === 'ground';
          }, 4);
        }
        this.d.input('move', [0, 0]);
        this.d.input('sprint', false);
        return;
      }
      case 'face':
        return this.face(step.toward, step.timeout ?? 8);
      case 'dodge': {
        // P4-034: a roll toward a point (away from the pouncing cat), then still until his leap lands.
        const away = step.toward?.(this.world) ?? null;
        const end = this.simNow() + (step.timeout ?? 1.5);
        try {
          this.d.input('sneak', false);
          this.d.input('sprint', false);
          if (away) this.steer(away);
          this.d.input('dodge', true);
          const pressed = this.simNow();
          let released = false;
          for (;;) {
            await this.pause();
            const now = this.simNow();
            if (!released && now - pressed >= DODGE_HOLD) {
              this.d.input('dodge', false);
              released = true;
            }
            if (released && (step.until?.(this.world) ?? true)) break;
            if (now >= end) break;
            // The roll carries itself: the stick is let go once it started (a held stick walks on after it).
            if (released) this.d.input('move', [0, 0]);
            else if (away) this.steer(away);
            await this.deps.sleep(TICK_MS);
          }
          const c = this.d.state().player?.combat;
          this.stepLog.push(`${this.logNow()} dodge toward ${away ? away.map((n) => n.toFixed(2)).join(',') : 'back'} (${c?.act ?? '?'})`);
        } finally {
          this.d.input('dodge', false);
          this.d.input('move', [0, 0]);
        }
        return;
      }
      case 'tilt': {
        // P4-031: the look stick down (or up) for a while of sim time; a look, never a move.
        const end = this.simNow() + Math.abs(step.seconds);
        try {
          for (;;) {
            await this.pause();
            if (this.simNow() >= end) break;
            this.d.input('look', [0, Math.sign(step.seconds)]);
            await this.deps.sleep(TICK_MS);
          }
        } finally {
          this.d.input('look', [0, 0]);
        }
        return this.nap(150);
      }
      case 'faceGuard': {
        const g = this.guardOf(step.id);
        if (!g) throw new PilotFail(`no guard ${step.id} to face`);
        return this.face([g.pos[0], g.pos[2]], step.timeout ?? 8);
      }
      case 'faceEscort': {
        // P2-030: turn the camera to look at the escort (Kobu), as a player looks back to check on him.
        const k = this.d.region('escort') as EscortInfo | null;
        if (!k) throw new PilotFail('no escort to face');
        return this.face([k.pos[0], k.pos[2]], step.timeout ?? 8);
      }
      case 'faceRival': {
        // P3-033: turn the camera to look at a Dobu-kai rat (read only `region('rivals')`).
        const r = (this.d.region('rivals') as RivalSnapshot | null)?.rats.find((x) => x.id === step.id);
        if (!r) throw new PilotFail(`no rival ${step.id} to face`);
        // A look, not a move: a camera the scene holds off the exact yaw (a fight's framing) is good enough.
        try {
          await this.face([r.pos[0], r.pos[2]], step.timeout ?? 8);
        } catch (e) {
          if (!(e instanceof PilotFail)) throw e;
          this.stepLog.push(`${this.logNow()} faceRival ${step.id}: ${e.message}`);
        }
        return;
      }
      case 'retry':
        return this.retry(step);
      case 'shot':
        return this.shot(step.name);
      case 'cutscene':
        return this.cutscene(step);
      case 'squeak': {
        // The squeak has a cooldown and is refused with a full mouth: wait until the game reports it ready, then press.
        await this.waitFor('the squeak to be ready', () => (this.d.state().player?.squeakCooldown ?? 0) <= 0, 6);
        await this.tap('squeak');
        return;
      }
      case 'hideUntil':
        return this.hideUntil(step);
      case 'cook': {
        const d = this.d;
        if (!d.cooking || !d.frames) throw new PilotFail('no cooking channel in this debug view');
        const frames = d.frames.bind(d);
        const r = await cookBot({ input: (a, v) => d.input(a, v), cooking: () => (d.cooking as () => unknown)(), frames }, step.grade, { waitOpenFrames: step.waitOpen ?? 240 });
        this.stepLog.push(`${this.logNow()} cooked ${r.grade ?? 'nothing'} (${r.score?.toFixed(2) ?? '-'})`);
        if (!r.ok) throw new PilotFail(r.reason ?? 'cooking failed');
        return;
      }
      case 'wallKick':
        return this.wallKick(step);
      case 'fight': {
        // P3-033: the fight bot (input only), once a render frame at time scale 1: the dodge is timed to a tenth of a second.
        const d = this.d;
        if (!d.frames) throw new PilotFail('no frame channel in this debug view');
        const frames = d.frames.bind(d);
        this.release();
        d.timeScale(1);
        try {
          const until = step.until;
          const r = await fightBot(d, { timeout: step.timeout ?? 60, ...(until ? { stop: () => until(this.world) } : {}), ...(step.arena ? { arena: step.arena } : {}) }, frames, () => this.simNow());
          this.stepLog.push(`${this.logNow()} fight ${r.ok ? 'won' : 'lost'} in ${r.sim.toFixed(1)} s (pips ${r.pips}/${r.max}, dodges ${r.dodges}, lunges ${r.lunges}, bites ${r.bites})`);
          if (!r.ok) throw new PilotFail(`fight: ${r.reason ?? 'not won'}; ${r.log.slice(-6).join(' | ')}`);
        } finally {
          d.timeScale(this.scale);
        }
        return;
      }
      case 'bossFight':
        return this.bossFight(step);
      case 'shiroFight':
        return this.shiroFight(step);
      case 'chase':
        return this.chase(step);
      case 'hookSwing':
        return this.hookSwing(step);
      case 'zipRide':
        return this.zipRide(step);
      case 'crowGuard':
        this.guard = step.on ? step : null;
        if (!step.on && this.dodgeAt !== null) {
          this.d.input('dodge', false);
          this.dodgeAt = null;
        }
        return;
      case 'climb': {
        const target = await this.resolve(step.toward);
        const start = this.simNow();
        let climbed = false;
        await this.waitFor(
          'to climb up and stand on top',
          () => {
            this.steer(target);
            const p = this.d.state().player;
            if (p?.mode === 'climb' || p?.mode === 'mantle') climbed = true;
            return climbed && p?.mode === 'ground' && this.simNow() - start > 0.3;
          },
          step.timeout ?? 15,
        );
        this.d.input('move', [0, 0]);
        return;
      }
      case 'climbDown': {
        const target = await this.resolve(step.toward);
        let on = false;
        // The stick that took the pole is "up" for this climb (latched at the grab, P2-171): down is its opposite.
        let grab: [number, number] = [0, 1];
        // One world direction, fixed at the start: a stick that flips as the rat passes the pole's middle would latch the wrong way.
        const p0 = this.d.state().player?.pos;
        const dir: [number, number] = [target[0] - (p0?.[0] ?? target[0]), target[1] - (p0?.[2] ?? target[1])];
        await this.waitFor(
          'to climb down and stand at the foot',
          () => {
            const p = this.d.state().player;
            if (p?.mode === 'climb') on = true;
            if (on) this.d.input('move', [-grab[0], -grab[1]]);
            else {
              grab = moveAxis(dir[0], dir[1], this.yaw());
              this.d.input('move', grab);
            }
            return on && p?.mode === 'ground' && p.grounded === true;
          },
          step.timeout ?? 20,
        );
        this.d.input('move', [0, 0]);
        return;
      }
    }
  }

  /**
   * P3-035: follows a Dobu-kai thief on his run (`chaseBot.ts`), once a render frame when the page has a frame channel, at
   * time scale 2 at most (a corner is a few tens of centimetres). Ends when he reached his goal or is gone.
   */
  private async chase(s: Extract<Step, { kind: 'chase' }>): Promise<void> {
    const d = this.d;
    const limit = this.simNow() + (s.timeout ?? 60);
    const thief = (): RivalSnapshot['rats'][number] | null => (d.region('rivals') as RivalSnapshot | null)?.rats.find((r) => r.id === s.id) ?? null;
    const mark = d.events().at(-1)?.t ?? -Infinity;
    const region = d.state().region;
    let i = -1;
    const shot = new Set<string>();
    if (this.lookSign === 0) {
      // Which way a look input turns the camera (as `face` measures it).
      const y0 = this.yaw();
      d.input('look', [1, 0]);
      await this.deps.sleep(150);
      d.input('look', [0, 0]);
      await this.deps.sleep(100);
      this.lookSign = Math.sign(wrapAngle(this.yaw() - y0)) || 1;
    }
    d.timeScale(Math.min(2, this.scale));
    try {
      for (;;) {
        await this.pause();
        const th = thief();
        const p = d.state().player;
        if (!th || th.mode === 'gone' || !th.run || th.run.done || d.state().region !== region) break;
        if (d.events().some((e) => e.t > mark && e.type === 'thief:goal' && (e.data as { id?: string } | undefined)?.id === s.id)) break;
        if (this.simNow() > limit) throw new PilotFail(`still chasing ${s.id} after ${s.timeout ?? 60} s (${this.where()})`);
        // A still once he is past `at` on his run and the follow camera has him ahead (near and in the middle of the view).
        const ahead = (near = 4.2): boolean => {
          if (!p) return false;
          const yaw = this.yaw();
          const to = Math.atan2(th.pos[0] - p.pos[0], th.pos[2] - p.pos[2]);
          return Math.hypot(th.pos[0] - p.pos[0], th.pos[2] - p.pos[2]) < near && Math.abs(Math.atan2(Math.sin(to - yaw), Math.cos(to - yaw))) < 0.35;
        };
        const inBox = (b?: [number, number, number, number]): boolean => !b || (th.pos[0] >= b[0] && th.pos[0] <= b[2] && th.pos[2] >= b[1] && th.pos[2] <= b[3]);
        const still = (s.shots ?? []).find((x) => !shot.has(x.name) && (th.run?.s ?? 0) >= (x.at ?? 0) && inBox(x.box) && ahead(x.near));

        if (still) {
          shot.add(still.name);
          await this.shot(still.name);
          d.timeScale(Math.min(2, this.scale));
          continue;
        }
        if (p) {
          const pts = th.run.points;
          if (i < 0) i = chaseStart(pts, p.pos, th.run.s);
          const t = chaseTick(pts, p.pos, i, p.mode === 'ground');
          i = t.i;
          const a = moveAxis(t.target[0] - p.pos[0], t.target[1] - p.pos[2], this.yaw());
          d.input('move', [a[0] * t.k, a[1] * t.k]);
          d.input('sprint', t.sprint);
          d.input('jump', t.jump);
          // The camera kept on him, as a player chasing turns it (the follow camera does not swing round by itself).
          const off = wrapAngle(Math.atan2(th.pos[0] - p.pos[0], th.pos[2] - p.pos[2]) - this.yaw());
          d.input('look', [Math.abs(off) > 0.08 ? this.lookSign * Math.max(-2.5, Math.min(2.5, off * 2.5)) : 0, 0]);
        }
        if (d.frames) await d.frames(1);
        else await this.deps.sleep(TICK_MS);
      }
    } finally {
      d.input('jump', false);
      d.input('sprint', false);
      d.input('move', [0, 0]);
      d.input('look', [0, 0]);
      d.timeScale(this.scale);
    }
  }

  /**
   * P3-030: a chimney climbed with wall kicks (see `steps.wallKick`). Every press goes through the jump input: the take off
   * is a full jump (held 0.28 s unless a wall touch comes first), then a press on each kickable touch the game reports
   * (`player.wallTouch`), released one frame before when still down.
   * P3-039: it reads the game after every render frame (`frames`), and the time scale follows the page (`FramePace`): a
   * frame runs about 2 fixed steps of sim, so a press answers a touch inside its 0.15 s window on a loaded page too (at
   * time scale 1 and 10 fps a frame was 6 steps, and the release then the press took the whole window). Before the run in
   * the rat stands still (no input) until it has stopped and the frames are timed; with `from` it must stand on that spot.
   * P4-081: the stick is held toward the wall from the run in through the take off and the flight until the first touch, as a
   * player jumps at a wall. Let go at the press, the first jump coasted on a 9 cm run in and met the far face at its apex
   * with almost no speed, 4 cm from the face against a touch reach of about 4.4 cm: a frame boundary that shifted the press
   * left it 5.9 cm short, no touch, no kick ("fell back down after 0 kicks", about 1 try in 15 on a busy page). Held, the
   * game also senses the wall along the stick (`senseWall` dirs), not only along the dying flight. And a press waits for a
   * sim step after the release before it: a frame that ran no step (0.5 steps a frame after the pace slowed the clock) hid
   * the release from the game, the press made no edge and the rat fell after 1 kick.
   */
  private async wallKick(s: Extract<Step, { kind: 'wallKick' }>): Promise<void> {
    const to = await this.resolve(s.toward);
    const from = s.from !== undefined ? await this.resolve(s.from) : null;
    const d = this.d;
    const pace = new FramePace(Math.min(1, this.scale), Math.min(1, this.scale));
    let scaleSet = pace.scale;
    d.timeScale(scaleSet);
    let down = false;
    // P4-081: the mission clock when jump was last let go. A press waits for a sim step after it: on a frame that ran no
    // step (a busy page, or the pace's scale under 1) the game never saw the release, so the press made no new edge.
    let upAt = -Infinity;
    const set = (v: boolean): void => {
      down = v;
      if (!v) upAt = this.simNow();
      d.input('jump', v);
    };
    /** One render frame (or a short tick without the frame channel), the clock fed to the pace, its scale applied. */
    const frame = async (): Promise<void> => {
      if (d.frames) await d.frames(1);
      else await this.deps.sleep(TAP_TICK_MS);
      const k = pace.frame(this.simNow());
      if (k !== scaleSet) d.timeScale((scaleSet = k));
    };
    try {
      set(false);
      d.input('move', [0, 0]);
      // Settle: still, until the rat has stopped (under 3 mm in 0.1 s) and at least 6 frames are timed at the scale in use.
      const settleEnd = this.simNow() + 2;
      let rest: { t: number; p: [number, number, number] } | null = null;
      for (;;) {
        await this.pause();
        await frame();
        const p = d.state().player;
        if (!p) throw new PilotFail('no player for the wall kicks');
        const now = this.simNow();
        if (!rest || Math.hypot(p.pos[0] - rest.p[0], p.pos[2] - rest.p[2]) > 0.003 || p.mode !== 'ground') rest = { t: now, p: p.pos };
        if (now - rest.t >= 0.1 && pace.measured >= 6) break;
        if (now > settleEnd) break;
      }
      const p0 = d.state().player?.pos;
      if (!p0) throw new PilotFail('no player for the wall kicks');
      if (from && Math.hypot(p0[0] - from[0], p0[2] - from[1]) > 0.06) throw new PilotFail(`not on the start spot for the wall kicks (${p0.map((n) => n.toFixed(2)).join(',')})`);
      const len = Math.hypot(to[0] - p0[0], to[1] - p0[2]) || 1;
      const ux = (to[0] - p0[0]) / len;
      const uz = (to[1] - p0[2]) / len;
      const t0 = this.simNow();
      const limit = t0 + (s.timeout ?? 8);
      let jumped = false;
      let tJump = 0;
      let kicks = 0;
      let touched = false;
      // P4-081: what a try did, for its log line (a fall back with no kick said nothing about why).
      let last: { t: number; along: number } | null = null;
      const diag = { along: 0, speed: 0, yawOff: 0, air: false, peak: 0, gap: Infinity, touches: 0, frames: 0 };
      const diagText = (): string => `press ${diag.along.toFixed(3)} m in at ${diag.speed.toFixed(2)} m/s, facing ${diag.yawOff.toFixed(2)} rad off the wall; ${diag.air ? `in the air, peak ${diag.peak.toFixed(2)} m, closest ${diag.gap.toFixed(3)} m to the wall point, ${diag.touches} touch frames` : 'never left the ground'} over ${diag.frames} frames`;
      for (;;) {
        await this.pause();
        const p = d.state().player;
        if (!p) throw new PilotFail('no player for the wall kicks');
        const now = this.simNow();
        if (p.mode === 'ground' && p.grounded !== false && p.pos[1] > s.top - 0.05) break;
        if (now > limit) throw new PilotFail(`the wall kicks timed out at ${p.pos.map((n) => n.toFixed(2)).join(',')} (mode ${p.mode}, ${kicks} kicks; ${diagText()})`);
        if (jumped && p.mode === 'ground' && p.pos[1] < 0.05 && now - tJump > 0.6) throw new PilotFail(`fell back down after ${kicks} kicks (${this.paceText(pace)}; ${diagText()})`);
        const touch = p.wallTouch !== null && p.wallTouch !== undefined;
        const along = (p.pos[0] - p0[0]) * ux + (p.pos[2] - p0[2]) * uz;
        if (jumped) {
          diag.frames++;
          if (p.mode === 'air') diag.air = true;
          diag.peak = Math.max(diag.peak, p.pos[1]);
          diag.gap = Math.min(diag.gap, len - along);
          if (touch) diag.touches++;
        }
        if (!jumped) {
          // Toward the wall point; the press `press` m short of it (measured along the line from the start).
          d.input('move', moveAxis(ux, uz, this.yaw()));
          if (p.mode === 'ground' && len - along <= s.press) {
            // P4-081: the stick stays toward the wall through the gather and the flight until the first touch (below).
            set(true);
            jumped = true;
            tJump = now;
            diag.along = along;
            diag.speed = last && now > last.t ? (along - last.along) / (now - last.t) : 0;
            diag.yawOff = Math.abs(wrapAngle((p.yaw ?? 0) - Math.atan2(ux, uz)));
          }
          last = { t: now, along };
        } else {
          if (touch) touched = true;
          if (down && now - tJump > 0.28 && !touch) set(false);
          else if (p.mode === 'air' && touch) {
            if (down) set(false);
            else if (now > upAt) {
              set(true);
              kicks++;
            }
          }
          // Over the walls: steer on toward the side it flies to (its facing along the first wall's line), onto that top.
          if (p.pos[1] > s.top - 0.15) {
            const f = Math.sin(p.yaw ?? 0) * ux + Math.cos(p.yaw ?? 0) * uz >= 0 ? 1 : -1;
            const dx = f * ux + (s.drift?.[0] ?? 0);
            const dz = f * uz + (s.drift?.[1] ?? 0);
            d.input('move', moveAxis(dx, dz, this.yaw()));
          } else if (!touched) d.input('move', moveAxis(ux, uz, this.yaw()));
          // From the first touch on the stick is let go: a stick held into a wall turns the press into the double jump
          // (`onto`), and each kick flies off on its own.
          else d.input('move', [0, 0]);
        }
        await frame();
      }
      this.stepLog.push(`${this.logNow()} up the chimney in ${kicks} kicks (${this.paceText(pace)}; ${diagText()})`);
    } finally {
      set(false);
      d.input('move', [0, 0]);
      d.timeScale(this.scale);
    }
  }

  /**
   * P3-034: a Thread-Line hook swing (see `steps.hookSwing`). Input only: `gadget` to throw and to let go, the stick along
   * the swing to pump, sprint and sneak to climb the line; it reads the line's aim and the swing (read only `gadget`, `swing`).
   * The way back is planned from the swing's energy: the turn it will make on the walkway side (`swingArc`, the feet there by
   * `feetOffset`): short of the landing box it pumps on the back swings, past it it lets the swing die down, and at a turn
   * over the box it lets go. Every frame read at time scale 1 at most (`FramePace`), like the wall kicks.
   */
  private async hookSwing(s: Extract<Step, { kind: 'hookSwing' }>): Promise<void> {
    const d = this.d;
    const gadget = (): GadgetSnapshot | null => (d.region('gadget') as GadgetSnapshot | null) ?? null;
    const swing = (): SwingSnapshot | null => (d.region('swing') as { swing?: SwingSnapshot | null } | null)?.swing ?? null;
    const P = (q: readonly number[]): string => q.map((n) => n.toFixed(2)).join(',');
    await this.waitFor(`the line to aim at ${s.hook}`, () => {
      const a = gadget()?.aim;
      return a?.kind === 'hook' && a.id === s.hook;
    }, 3);
    const pace = new FramePace(Math.min(1, this.scale), Math.min(1, this.scale));
    let scaleSet = pace.scale;
    d.timeScale(scaleSet);
    const frame = async (): Promise<void> => {
      if (d.frames) await d.frames(1);
      else await this.deps.sleep(TAP_TICK_MS);
      const k = pace.frame(this.simNow());
      if (k !== scaleSet) d.timeScale((scaleSet = k));
    };
    const L = s.land;
    const inBox = (x: number, z: number, m = 0): boolean => x > L.x0 + m && x < L.x1 - m && z > L.z0 + m && z < L.z1 - m;
    try {
      this.release();
      await frame();
      d.input('gadget', true);
      const t0 = this.simNow();
      for (;;) {
        await this.pause();
        if (d.state().player?.mode === 'swing') break;
        if (this.simNow() - t0 > 2) throw new PilotFail(`the line did not catch ${s.hook} (mode ${d.state().player?.mode})`);
        await frame();
      }
      d.input('gadget', false);
      const tGrab = this.simNow();
      const limit = tGrab + (s.timeout ?? 40);
      const jumpOff = s.release === 'jump';
      let out = true;
      let lastW = 0;
      let dCaught = 0;
      let pumps = 0;
      for (;;) {
        await this.pause();
        const p = d.state().player;
        if (!p) throw new PilotFail('no player on the line');
        const sw = swing();
        if (!sw) throw new PilotFail(`fell off the line at ${P(p.pos)} (mode ${p.mode})`);
        if (dCaught === 0) dCaught = sw.d;
        if (this.simNow() > limit) throw new PilotFail(`the hook swing timed out at ${P(p.pos)} (${out ? 'out' : 'on the way back'}, arc ${sw.arc.toFixed(0)}, grip ${sw.d.toFixed(2)})`);
        const fx = Math.sin(sw.yaw);
        const fz = Math.cos(sw.yaw);
        const stick = (dir: number): void => d.input('move', moveAxis(fx * dir, fz * dir, this.yaw()));
        if (out && this.simNow() - tGrab >= (s.pumpFor ?? 0) && (s.until?.(this.world) ?? true)) {
          out = false;
          this.stepLog.push(`${this.logNow()} hook ${s.hook}: out done at ${P(p.pos)} (arc ${sw.arc.toFixed(0)}, grip ${sw.d.toFixed(2)})`);
          if (s.shot) {
            // A still on the line (the shot slows the clock and puts the run's time scale back: the pace's is set again).
            await this.shot(s.shot);
            d.timeScale(scaleSet);
          }
        }
        if (!out && jumpOff) {
          // Route C: on pumping to the next far turn, then a jump off it with the stick let go.
          if (lastW > 0 && sw.omega <= 0 && sw.theta > 0) {
            d.input('move', [0, 0]);
            d.input('jump', true);
            this.stepLog.push(`${this.logNow()} hook ${s.hook}: jump off at ${P(p.pos)} (theta ${sw.theta.toFixed(0)})`);
            break;
          }
          stick(Math.abs(sw.omega) < 0.05 ? 1 : Math.sign(sw.omega));
        } else if (out) {
          if (s.out === 'pump') stick(Math.abs(sw.omega) < 0.05 ? 1 : Math.sign(sw.omega));
          else {
            d.input('move', [0, 0]);
            d.input('sprint', sw.arc < 8);
          }
        } else {
          d.input('sprint', false);
          if (sw.d < dCaught - 0.03) {
            // Back down the line to where it caught (sneak climbs down; held at the bottom it would let go).
            d.input('sneak', true);
            d.input('move', [0, 0]);
          } else {
            d.input('sneak', false);
            const arc = (sw.arc * Math.PI) / 180;
            const off = feetOffset(sw.yaw, -arc, sw.d, 1);
            const back = -(off[0] * fx + off[2] * fz);
            // How far back from the pivot the box reaches along the swing's line (its far side on it): the turn is aimed at
            // its far part, and a let go needs the turn 4 cm inside the box.
            let far = -Infinity;
            for (let k = 0; k <= 80; k++) {
              const b = (k / 80) * 4;
              if (inBox(sw.pivot[0] - fx * b, sw.pivot[2] - fz * b)) far = Math.max(far, b);
            }
            const turning = lastW < 0 && sw.omega >= 0 && sw.theta < 0;
            if (turning && inBox(p.pos[0], p.pos[2], 0.04)) {
              d.input('move', [0, 0]);
              d.input('gadget', true);
              this.stepLog.push(`${this.logNow()} hook ${s.hook}: let go at ${P(p.pos)} (${pumps} pumps back)`);
              break;
            }
            // Short of the box: pump with the swing both ways (from still, toward the box) until its turn this side would reach
            // the box's far part (the turn comes a quarter swing later, damped by then: aim long); past that, let it die down.
            if (back < far - 0.08) {
              stick(Math.abs(sw.omega) < 0.05 ? -1 : Math.sign(sw.omega));
              pumps++;
            } else d.input('move', [0, 0]);
          }
        }
        lastW = sw.omega;
        await frame();
      }
      // A jump is held a little (it flies from the swing with its release push), a let go is a tap.
      if (jumpOff) {
        const tj = this.simNow();
        while (this.simNow() - tj < 0.15) {
          await this.pause();
          await frame();
        }
      } else await frame();
      d.input('gadget', false);
      d.input('jump', false);
      const t1 = this.simNow();
      for (;;) {
        await this.pause();
        const p = d.state().player;
        if (p?.mode === 'ground') break;
        if (this.simNow() - t1 > 4) throw new PilotFail(`no landing after letting go (${p ? P(p.pos) : '-'}, mode ${p?.mode})`);
        await frame();
      }
      const end = d.state().player?.pos;
      if (!end || !inBox(end[0], end[2]) || Math.abs(end[1] - L.y) > 0.06) throw new PilotFail(`let go of ${s.hook} and landed off the box at ${end ? P(end) : '-'}`);
    } finally {
      this.release();
      d.input('gadget', false);
      d.timeScale(this.scale);
    }
  }

  /** P3-034: a zip line ride (see `steps.zipRide`): `gadget` on its prompt, then down the line to its end and the landing. */
  private async zipRide(s: Extract<Step, { kind: 'zipRide' }>): Promise<void> {
    const d = this.d;
    const gadget = (): GadgetSnapshot | null => (d.region('gadget') as GadgetSnapshot | null) ?? null;
    await this.waitFor(`the line to aim at the zip line ${s.line}`, () => {
      const a = gadget()?.aim;
      return a?.kind === 'zip' && a.id === s.line;
    }, 3);
    this.release();
    await this.simFor(0);
    d.input('gadget', true);
    try {
      await this.waitFor('the zip line to catch', () => d.state().player?.mode === 'zip', 2);
    } finally {
      d.input('gadget', false);
    }
    await this.waitFor('the end of the zip line', () => d.state().player?.mode !== 'zip', s.timeout ?? 12);
    await this.waitFor('the landing off the zip line', () => d.state().player?.mode === 'ground', 4);
  }

  /** The pace a timed move ran at, for the step log: its time scale and the fixed steps in a frame. */
  private paceText(pace: FramePace): string {
    return `time scale ${pace.scale.toFixed(2)}, ${(pace.perFrame * 60).toFixed(1)} steps a frame`;
  }

  /**
   * Waits for the focus, then presses interact. A rat that skidded past the spot of its last goto (P2-090: momentum carries it
   * a few cm on, facing away, and the prompt is behind it) creeps back toward that spot with the move input until the
   * prompt shows: what a player does. Input only.
   */
  private async interact(step: Extract<Step, { kind: 'interact' }>): Promise<void> {
    const want = (): boolean => {
      const f = this.d.state().player?.focus;
      return step.focus !== undefined ? f === step.focus : !!f;
    };
    const label = step.focus !== undefined ? `focus ${step.focus}` : 'anything to interact with';
    const timeout = step.timeout ?? 6;
    const start = this.simNow();
    if (!(await this.poll(want, Math.min(NUDGE.wait, timeout)))) {
      const at = step.at !== undefined ? await this.resolve(step.at) : this.lastTarget;
      if (at) await this.nudge(at, want, Math.min(NUDGE.max, timeout));
    }
    await this.waitFor(label, want, Math.max(0.2, timeout - (this.simNow() - start)));
    await this.tap('interact');
  }

  /**
   * P5-031: a hold to use. The focus as `interact` finds it, then interact held while `state().player.hold` runs; done once the
   * hold had reached 0.9 or more and is over. A hold that never starts (1 s) or is cancelled part way is let go and pressed again.
   */
  private async holdInteract(step: Extract<Step, { kind: 'holdInteract' }>): Promise<void> {
    const want = (): boolean => {
      const f = this.d.state().player?.focus;
      return step.focus !== undefined ? f === step.focus : !!f;
    };
    const label = step.focus !== undefined ? `focus ${step.focus}` : 'anything to hold';
    const tries = Math.max(1, step.tries ?? 3);
    const timeout = step.timeout ?? 8;
    for (let n = 1; n <= tries; n++) {
      const start = this.simNow();
      if (!(await this.poll(want, Math.min(NUDGE.wait, timeout)))) {
        const at = step.at !== undefined ? await this.resolve(step.at) : this.lastTarget;
        if (at) await this.nudge(at, want, Math.min(NUDGE.max, timeout));
      }
      await this.waitFor(label, want, Math.max(0.2, timeout - (this.simNow() - start)));
      const id = this.d.state().player?.focus ?? null;
      // A fresh press: let go for a step first.
      this.d.input('interact', false);
      await this.poll(() => false, 0.05);
      let k = 0;
      let started = false;
      let result: 'done' | 'cancel' | 'none' = 'none';
      const t0 = this.simNow();
      this.d.input('interact', true);
      try {
        for (;;) {
          await this.pause();
          const h = this.d.state().player?.hold ?? null;
          if (h && h.id === id) {
            started = true;
            k = h.k;
          } else if (started) {
            result = k >= 0.9 ? 'done' : 'cancel';
            break;
          } else if (this.simNow() - t0 > 1) break;
          if (this.simNow() - t0 > timeout) throw new PilotFail(`holding interact on ${id ?? 'nothing'} timed out at ${k}`);
          await this.deps.sleep(TICK_MS);
        }
      } finally {
        this.d.input('interact', false);
      }
      if (result === 'done') {
        this.stepLog.push(`${this.logNow()} hold ${id} done`);
        return;
      }
      this.stepLog.push(`${this.logNow()} hold ${id ?? 'nothing'}: ${result === 'cancel' ? `cancelled at ${k.toFixed(2)}` : 'never started'}, try ${n} of ${tries}`);
    }
    throw new PilotFail(`the hold on ${step.focus ?? 'the focus'} never finished in ${tries} tries`);
  }

  /** Sneaks toward `at` until `done` holds, the rat stands on it or `limit` sim seconds pass; only from close by. */
  private async nudge(at: [number, number], done: () => boolean, limit: number): Promise<void> {
    const p0 = this.d.state().player?.pos;
    if (!p0 || dist2d(p0, at[0], at[1]) > NUDGE.from) return;
    if (dist2d(p0, at[0], at[1]) < NUDGE.close) {
      // P2B-117: already on the spot, so a creep cannot turn the rat; a step that can stop facing away from its target names
      // the target itself in `at`. Logged so a timeout here reads as that, not as a missed prompt.
      this.stepLog.push(`${this.logNow()} no creep: on the spot (${dist2d(p0, at[0], at[1]).toFixed(3)} m), prompt not up`);
      return;
    }
    // In the report's step list, so a run shows when the prompt was missed after a skid.
    this.stepLog.push(`${this.logNow()} creep back ${dist2d(p0, at[0], at[1]).toFixed(3)} m for the prompt`);
    const end = this.simNow() + limit;
    try {
      for (;;) {
        await this.pause();
        const p = this.d.state().player?.pos;
        if (!p || done() || dist2d(p, at[0], at[1]) < NUDGE.close || this.simNow() > end) return;
        this.d.input('sneak', true);
        this.steer(at);
        await this.deps.sleep(TICK_MS);
      }
    } finally {
      this.d.input('move', [0, 0]);
      this.d.input('sneak', false);
    }
  }

  /** Stand at the spot, press Hide, stay still until `until` holds, then press interact to come out (input only). */
  private async hideUntil(s: Extract<Step, { kind: 'hideUntil' }>): Promise<void> {
    const focusId = `hide:${s.spot}`;
    await this.goto({ kind: 'goto', target: s.at ?? s.spot, tol: 0.08 });
    // P3-034: the prompt can go while a story line plays (held back unless a guard hunts): a press it missed is pressed again
    // once the prompt is back, until the rat is in.
    const limit = this.simNow() + (s.promptTimeout ?? 6) + 4;
    for (;;) {
      await this.waitFor(`the Hide prompt of ${s.spot}`, () => this.d.state().player?.focus === focusId || this.d.state().player?.hidden === true, Math.max(0.5, limit - this.simNow()));
      if (this.d.state().player?.hidden === true) break;
      await this.tap('interact');
      if (await this.poll(() => this.d.state().player?.hidden === true, 1.2)) break;
      if (this.simNow() > limit) throw new PilotFail(`timed out waiting to be hidden in ${s.spot}`);
      this.stepLog.push(`${this.logNow()} hide ${s.spot}: the press missed, again`);
    }
    if (s.shot && s.peekStills?.length) {
      // P4-075: stills on the hide's own clock as played (0.5, 1.5 and 3 s after hiding): the hide view must frame the threat
      // from the first second. Never past the cue to leave (no still holds the rat in the spot longer than the mission wants).
      const t0 = this.simNow();
      for (const at of s.peekStills) {
        const cue = await this.poll(() => s.until(this.world), Math.max(0, t0 + at - this.simNow()));
        if (cue) {
          this.stepLog.push(`${this.logNow()} hide ${s.spot}: the cue to leave came before the ${at} s still`);
          break;
        }
        await this.shot(`${s.shot}_peek${String(Math.round(at * 10)).padStart(2, '0')}`);
      }
    } else if (s.shot) {
      // A still of the hide framing once the camera has settled (the rat must be on screen, not behind the geometry of the spot).
      // P4-055: the hide peek view turns to its spot first (about 2 s of sim), then the still.
      await this.poll(() => false, HIDE_SHOT_SETTLE);
      await this.deps.sleep(300);
      await this.shot(s.shot);
    }
    await this.waitFor(`the cue to leave ${s.spot}`, () => s.until(this.world), s.timeout ?? 40);
    // P4-055 attempt 3: no settle at all before the end still (attempt 2's 300 ms, about 1.2 s of mission sim, held the rat
    // hidden past its cue: M26's attendant was back on his round before the rat left the bench, 3 of 3 runs caught). The end
    // still may catch the peek partway round its re-plan toward the way out.
    if (s.shot) await this.shot(`${s.shot}_end`);
    // Coming out is an action too: interact (the game ignores the same press for anything else).
    await this.tap('interact');
    await this.waitFor(`to be out of ${s.spot}`, () => this.d.state().player?.hidden !== true, 4);
  }

  /** Turns the camera with the look input (a rate in rad/s) until its yaw points at `toward`. */
  private async face(toward: Target | { yaw: number }, timeout: number): Promise<void> {
    let want: number;
    if (typeof toward === 'object' && !Array.isArray(toward)) want = toward.yaw;
    else {
      const [tx, tz] = await this.resolve(toward as Target);
      const p = this.d.state().player?.pos;
      if (!p) throw new PilotFail('no player to face from');
      want = Math.atan2(tx - p[0], tz - p[2]);
    }
    if (this.lookSign === 0) {
      const y0 = this.yaw();
      this.d.input('look', [1, 0]);
      await this.nap(150);
      this.d.input('look', [0, 0]);
      await this.nap(100);
      this.lookSign = Math.sign(wrapAngle(this.yaw() - y0)) || 1;
    }
    const limit = this.simNow() + timeout;
    try {
      for (;;) {
        await this.pause();
        const diff = wrapAngle(want - this.yaw());
        if (Math.abs(diff) < 0.06) break;
        if (this.simNow() > limit) throw new PilotFail(`could not turn the camera to yaw ${want.toFixed(2)} (at ${this.yaw().toFixed(2)})`);
        this.d.input('look', [this.lookSign * Math.max(-2.5, Math.min(2.5, diff * 3)), 0]);
        await this.deps.sleep(30);
      }
    } finally {
      this.d.input('look', [0, 0]);
    }
    await this.nap(150);
  }

  private async retry(s: Extract<Step, { kind: 'retry' }>): Promise<void> {
    const tries = s.tries ?? 3;
    for (let n = 1; n <= tries; n++) {
      if (s.until(this.world)) return;
      try {
        for (const sub of s.steps) await this.play(sub);
      } catch (e) {
        if (!(e instanceof PilotFail)) throw e;
        // P2-066: the report's step list says why each try failed (a retry that ends "still not done" hid it).
        this.stepLog.push(`${this.logNow()} try ${n} failed: ${e.message}`);
        if (n === tries && !s.soft) throw e;
        this.release();
        await this.nap(200);
        continue;
      }
      if (s.until(this.world)) return;
      if (!s.soft) this.stepLog.push(`${this.logNow()} try ${n} ran through, not done yet`);
      this.release();
    }
    if (!s.soft && !s.until(this.world)) throw new PilotFail(`still not done after ${tries} tries`);
  }

  /**
   * P5-033 Gonzo's fight by the boss bot, once a render frame at time scale 1 (its parry is timed to a tenth of a second). Its
   * clock is the bot's own (`simNow`: whole steps, P5-104 and P5-106). Each result is kept on `globalThis.__bossFights` (the M40 scenarios
   * quote them).
   */
  private async bossFight(step: Extract<Step, { kind: 'bossFight' }>): Promise<void> {
    const d = this.d;
    if (!d.frames) throw new PilotFail('no frame channel in this debug view');
    const frames = d.frames.bind(d);
    const brain = (): { phase: number; outcome: string | null } | null => (d.region('boss') as { brain?: { phase: number; outcome: string | null } | null } | null)?.brain ?? null;
    await this.waitFor('the boss fight', () => brain() !== null, 10);
    const b = brain();
    const phase = (b && b.phase >= 1 && b.phase <= 3 ? b.phase : 1) as 1 | 2 | 3;
    const profile = typeof step.profile === 'function' ? step.profile() : (step.profile ?? 'skilled');
    const maxKnockouts = typeof step.maxKnockouts === 'function' ? step.maxKnockouts() : step.maxKnockouts;
    this.release();
    d.timeScale(1);
    try {
      const r: GonzoBotResult = await gonzoBot(
        d,
        { phase, profile, arena: step.arena, toEnd: true, timeout: step.timeout ?? 420, logMax: 400, ...(step.stopAt ? { stopAt: step.stopAt } : {}), ...(maxKnockouts !== undefined ? { maxKnockouts } : {}), ...(step.seed !== undefined ? { seed: step.seed } : {}) },
        frames,
        () => this.simNow(),
      );
      const g = globalThis as { __bossFights?: unknown[] };
      (g.__bossFights ??= []).push({ profile, from: phase, stopAt: step.stopAt ?? null, ok: r.ok, reason: r.reason ?? null, sim: Math.round(r.sim * 10) / 10, phaseEnd: r.phaseEnd, outcome: r.outcome, knockouts: r.knockouts, retries: r.retries, pipsLost: r.pipsLost, blocks: r.blocks, phases: r.phases, holds: r.holds, log: r.log.slice(-40) });
      this.stepLog.push(`${this.logNow()} boss fight ${profile} from phase ${phase}: ${r.ok ? (r.outcome === 'won' ? 'won' : `phase ${r.phaseEnd}`) : 'lost'} in ${r.sim.toFixed(1)} s (knock outs ${r.knockouts}, pips lost ${r.pipsLost})`);
      if (!r.ok) throw new PilotFail(`boss fight: ${r.reason ?? 'not won'}; ${r.log.slice(-6).join(' | ')}`);
    } finally {
      d.timeScale(this.scale);
    }
  }

  /**
   * P6-036 Shiro's fight by the boss bot (`shiroBot.ts`) for the phase the brain is in, once a render frame at time scale 1. Its clock
   * is the bot's own (`simNow`). Each result is kept on `globalThis.__bossFights` (the M49 scenarios quote them).
   */
  private async shiroFight(step: Extract<Step, { kind: 'shiroFight' }>): Promise<void> {
    const d = this.d;
    if (!d.frames) throw new PilotFail('no frame channel in this debug view');
    const rawFrames = d.frames.bind(d);
    // A still taken the first frame the tail hold is in `still.when` (the window's camera frames Shiro alone, the hold's frames both).
    let still = step.still ?? null;
    const frames = async (n: number): Promise<void> => {
      await rawFrames(n);
      if (still && (d.region('tailHold') as { phase?: string } | null)?.phase === still.when) {
        const name = still.name;
        still = null;
        await this.shot(name);
      }
    };
    const brain = (): { phase: number } | null => (d.region('shiroFight') as { brain?: { phase: number } | null } | null)?.brain ?? null;
    await this.waitFor('the boss fight', () => brain() !== null, 10);
    const b = brain();
    const phase = (b && b.phase >= 1 && b.phase <= 3 ? b.phase : 1) as 1 | 2 | 3;
    const profile = typeof step.profile === 'function' ? step.profile() : (step.profile ?? 'skilled');
    const maxKnockouts = typeof step.maxKnockouts === 'function' ? step.maxKnockouts() : step.maxKnockouts;
    this.release();
    d.timeScale(1);
    try {
      const r: ShiroBotResult = await shiroBot(
        d,
        { phase, profile, ...(step.toEnd ? { toEnd: true } : {}), ...(step.timeout !== undefined ? { timeout: step.timeout } : {}), logMax: 400, ...(maxKnockouts !== undefined ? { maxKnockouts } : {}), ...(step.seed !== undefined ? { seed: step.seed } : {}) },
        frames,
        () => this.simNow(),
      );
      const g = globalThis as { __bossFights?: unknown[] };
      (g.__bossFights ??= []).push({ profile, from: phase, ok: r.ok, reason: r.reason ?? null, sim: Math.round(r.sim * 10) / 10, phaseEnd: r.phaseEnd, outcome: r.outcome, knockouts: r.knockouts, retries: r.retries, pipsLost: r.pipsLost, dodges: r.dodges, squeaks: r.squeaks, phases: r.phases, log: r.log.slice(-40) });
      this.stepLog.push(`${this.logNow()} Shiro fight ${profile} from phase ${phase}: ${r.ok ? (r.outcome === 'won' ? 'won' : `phase ${r.phaseEnd}`) : 'lost'} in ${r.sim.toFixed(1)} s (knock outs ${r.knockouts}, pips lost ${r.pipsLost})`);
      if (!r.ok) throw new PilotFail(`Shiro fight: ${r.reason ?? 'not won'}; ${r.log.slice(-6).join(' | ')}`);
    } finally {
      d.timeScale(this.scale);
    }
  }

  private async shot(name: string): Promise<void> {
    const hook = (globalThis as { __shot?: (n: string) => Promise<unknown> }).__shot;
    if (typeof hook !== 'function') return;
    this.release();
    this.d.timeScale(0.25);
    await this.deps.sleep(200);
    await hook(name);
    this.d.timeScale(this.scale);
  }

  private async goto(s: Extract<Step, { kind: 'goto' }>): Promise<void> {
    const region0 = this.d.state().region;
    const path: Target[] = [...(s.via ?? []), s.target];
    const mode = s.mode ?? (this.sneaking ? 'sneak' : 'walk');
    for (let i = 0; i < path.length; i++) {
      const last = i === path.length - 1;
      const [tx, tz] = await this.resolve(path[i] as Target);
      const tol = last ? (s.tol ?? 0.1) : 0.18;
      const stuck = new StuckWatch(5, 0.05, tol);
      let limit = this.simNow() + (s.timeout ?? 40);
      let lastHeld = -1;
      let heldTotal = 0;
      // The rat's ground velocity from its last two positions on the mission clock (P2-106: the stop is planned with it).
      let prev: { t: number; x: number; z: number } | null = null;
      let vel: [number, number] = [0, 0];
      let tickDt = 0.04;
      // P2-146: a precise last point is approached at time scale 1 at most (restored when the leg ends).
      const fine = last && tol < FINE_TOL && this.scale > 1;
      let slowed = false;
      try {
        for (;;) {
          await this.pause();
          const st = this.d.state();
          // A region link carried the rat to the next region: that is arrival.
          if (st.region !== region0) {
            this.lastTarget = null;
            this.release();
            return;
          }
          const p = st.player?.pos;
          if (!p) {
            await this.deps.sleep(TICK_MS);
            continue;
          }
          // P3-034: done early when `until` holds (a pole taken in the air on the way to a point past it).
          if (s.until?.(this.world)) {
            this.release();
            return;
          }
          const d = dist2d(p, tx, tz);
          const now = this.simNow();
          if (prev && now - prev.t > 1e-4) {
            const dt = now - prev.t;
            vel = [(p[0] - prev.x) / dt, (p[2] - prev.z) / dt];
            tickDt = Math.min(0.2, dt);
          }
          if (!prev || now - prev.t > 1e-4) prev = { t: now, x: p[0], z: p[2] };
          if (fine && !slowed && d < FINE_RADIUS + stopDistance(this.preset(), Math.hypot(vel[0], vel[1]), mode === 'sneak')) {
            this.d.timeScale(1);
            slowed = true;
          }
          const plan = gotoTick({ p: [p[0], p[2]], v: vel, target: [tx, tz], tol, last, sneak: mode === 'sneak', preset: this.preset(), dt: tickDt });
          if (plan.arrived) {
            if (last) this.lastTarget = [tx, tz];
            break;
          }
          // Standing still (a guard looks this way): the clock the goto may use stops, the stuck watch starts over.
          if (s.holdWhile?.(this.world)) {
            const now = this.simNow();
            if (lastHeld >= 0) {
              limit += now - lastHeld;
              heldTotal += now - lastHeld;
            }
            if (heldTotal > HOLD_MAX) throw new PilotFail(`stood still for ${HOLD_MAX} s waiting at ${p.map((n) => n.toFixed(2)).join(',')}`);
            lastHeld = now;
            this.d.input('sneak', mode === 'sneak');
            this.d.input('sprint', false);
            this.d.input('move', [0, 0]);
            stuck.reset(now);
            await this.deps.sleep(TICK_MS);
            continue;
          }
          lastHeld = -1;
          if (this.simNow() > limit) throw new PilotFail(`goto timed out ${d.toFixed(2)} m from the target at ${p.map((n) => n.toFixed(2)).join(',')}`);
          if (stuck.update(d, this.simNow())) throw new PilotFail(`stuck ${d.toFixed(2)} m from the target at ${p.map((n) => n.toFixed(2)).join(',')} (mode ${st.player?.mode})`);
          this.d.input('sneak', mode === 'sneak');
          this.d.input('sprint', mode === 'sprint' && d > 0.15 && !plan.release);
          if (plan.release) this.d.input('move', [0, 0]);
          else {
            const [mx, my] = moveAxis(tx - p[0], tz - p[2], this.yaw());
            this.d.input('move', [mx * plan.mag, my * plan.mag]);
          }
          await this.deps.sleep(TICK_MS);
        }
      } finally {
        if (slowed) this.d.timeScale(this.scale);
      }
    }
    this.d.input('move', [0, 0]);
    this.d.input('sneak', false);
    this.d.input('sprint', false);
    await this.nap(60);
  }

  /**
   * P5-021: a magnet pull. The rat stands; short taps of the stick (0.25 for two frames, then let go) turn it toward the
   * target until the charm aims (the Pull prompt), then a tap of the gadget button; done when the item lands (`magnet:land`).
   */
  private async magnet(step: Extract<Step, { kind: 'magnet' }>): Promise<void> {
    const charm = (): GadgetSnapshot['magnet'] => (this.d.region('gadget') as GadgetSnapshot | null)?.magnet ?? null;
    const aim = (): boolean => !!charm()?.aim;
    const target = await this.resolve(step.toward);
    const limit = this.simNow() + (step.timeout ?? 8);
    try {
      for (let i = 0; !aim(); i++) {
        await this.pause();
        if (this.simNow() > limit) throw new PilotFail(`the magnet aims at nothing (${JSON.stringify(charm())})`);
        const p = this.d.state().player?.pos;
        if (p) {
          const ax = moveAxis(target[0] - p[0], target[1] - p[2], this.yaw());
          this.d.input('move', [ax[0] * 0.25, ax[1] * 0.25]);
        }
        await this.simFor(0);
        await this.simFor(0);
        this.d.input('move', [0, 0]);
        for (let k = 0; k < 4; k++) await this.simFor(0);
      }
    } finally {
      this.d.input('move', [0, 0]);
    }
    const mark = this.d.events().at(-1)?.t ?? -Infinity;
    const id = charm()?.aim?.id ?? '?';
    await this.tap('gadget');
    await this.waitFor(`the pulled ${id} to land`, () => this.d.events().some((e) => e.t > mark && e.type === 'magnet:land'), Math.max(2, limit - this.simNow()));
    this.stepLog.push(`${this.logNow()} magnet pulled ${id}`);
  }

  private async hold(action: string, seconds: number | undefined, until: ((w: World) => boolean) | undefined, timeout: number): Promise<void> {
    const end = seconds !== undefined ? this.simNow() + seconds : Infinity;
    const limit = this.simNow() + timeout;
    this.d.input(action, true);
    try {
      for (;;) {
        await this.pause();
        if (this.simNow() >= end) return;
        if (until?.(this.world)) return;
        if (this.simNow() > limit) throw new PilotFail(`holding ${action} timed out`);
        await this.deps.sleep(TICK_MS);
      }
    } finally {
      this.d.input(action, false);
    }
  }

  // ---- helpers ---------------------------------------------------------------------------------------------------

  /**
   * A sim timed tap (P2-090): release, press for `ms` of wall time at the run's time scale measured on the mission clock
   * (so a loaded page gets the same hold an idle one does: a jump's height depends on it), release. Each phase lasts at
   * least one fixed step. A clock that stands still (loading, the pause menu) falls back to a wall limit.
   */
  private async tap(action: string, ms = 80): Promise<void> {
    this.d.input(action, false);
    await this.simFor(0);
    this.d.input(action, true);
    await this.simFor((ms / 1000) * this.scale);
    this.d.input(action, false);
    await this.simFor(0);
  }

  /**
   * P2-066: the second press of a double jump, `after` sim seconds after the first press (`pressed`), held `hold` sim
   * seconds. Skipped when the rat already stands, hangs or climbs (the first jump was enough).
   */
  private async doubleJump(pressed: number, after: number, hold: number): Promise<void> {
    const at = pressed + after;
    await this.waitFor('the double jump', () => this.simNow() >= at || this.d.state().player?.mode !== 'air', after + 4);
    if (this.d.state().player?.mode !== 'air') return;
    await this.simTap('jump', hold);
  }

  /** Like `tap`, with the hold given in sim seconds (at least one fixed step). */
  private async simTap(action: string, sec: number): Promise<void> {
    this.d.input(action, false);
    await this.simFor(0);
    this.d.input(action, true);
    await this.simFor(sec);
    this.d.input(action, false);
    await this.simFor(0);
  }

  /**
   * P2-143: run along the line from `from` to `to` and return on the tick to press jump so the rat leaves the ground at
   * `from`: the press leads by the distance it covers in half a control tick plus the preset's jump gather. It steers to a
   * point a little ahead on the line (back onto it, heading along it), not at `to`, so a rat that stopped beside the line
   * or facing away is lined up before it leaves the ground. Fails (the caller retries) when it is off the line or past the
   * point by more than 0.15 m.
   */
  private async runToTakeoff(from: [number, number], to: [number, number], sprint: boolean, pace: FramePace | null = null): Promise<void> {
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    const ux = (to[0] - from[0]) / len;
    const uz = (to[1] - from[1]) / len;
    const gather = Math.max(0, this.preset().body.gatherSteps) / 60;
    const limit = this.simNow() + 6;
    let prev: { t: number; along: number } | null = null;
    let lead = 0;
    for (;;) {
      await this.pause();
      const p = this.d.state().player;
      if (!p) throw new PilotFail('no player to run up');
      const rx = p.pos[0] - from[0];
      const rz = p.pos[2] - from[1];
      const along = rx * ux + rz * uz;
      const across = rx * uz - rz * ux;
      const now = this.simNow();
      if (prev && now - prev.t > 1e-4) {
        const tick = Math.min(0.25, now - prev.t);
        lead = Math.max(0, (along - prev.along) / tick) * (gather + tick / 2);
      }
      if (!prev || now - prev.t > 1e-4) prev = { t: now, along };
      if (along + lead >= 0) {
        if (along > 0.15 || Math.abs(across) > 0.05 || p.mode !== 'ground') throw new PilotFail(`missed the take-off at ${p.pos.map((n) => n.toFixed(2)).join(',')} (along ${along.toFixed(2)}, across ${across.toFixed(2)}, mode ${p.mode})`);
        return;
      }
      if (now > limit) throw new PilotFail(`no take-off: still ${(-along).toFixed(2)} m short at ${p.pos.map((n) => n.toFixed(2)).join(',')}`);
      // Pure pursuit: aim 0.25 m ahead of the rat's foot point on the line.
      const ahead = along + 0.25;
      this.d.input('sprint', sprint);
      this.d.input('move', moveAxis(from[0] + ux * ahead - p.pos[0], from[1] + uz * ahead - p.pos[2], this.yaw()));
      if (pace) await this.pacedFrame(pace);
      else await this.deps.sleep(TICK_MS);
    }
  }

  /**
   * P4-053: one render frame (a short tick without the frame channel) with the clock fed to `pace` and its time scale
   * applied (a paced jump, like the wall kick's frames).
   */
  private async pacedFrame(pace: FramePace): Promise<void> {
    if (this.d.frames) await this.d.frames(1);
    else await this.deps.sleep(TAP_TICK_MS);
    const before = pace.scale;
    const k = pace.frame(this.simNow());
    if (k !== before) this.d.timeScale(k);
  }

  /**
   * P4-053: the stick let go and the page's frames timed (at least 6 at the scale settled on, at most 2 s of sim) before a
   * paced jump: the returned pace has set the time scale that runs about 2 fixed steps a frame (1 at most).
   */
  private async settlePace(): Promise<FramePace> {
    const pace = new FramePace(Math.min(1, this.scale), Math.min(1, this.scale));
    this.d.timeScale(pace.scale);
    this.d.input('move', [0, 0]);
    this.d.input('sprint', false);
    const end = this.simNow() + 2;
    for (let n = 0; n < 40; n++) {
      await this.pause();
      await this.pacedFrame(pace);
      if (pace.measured >= 6 || this.simNow() > end) break;
    }
    return pace;
  }

  /** Waits until the mission clock moved on by more than `sec` (at least one step), or a wall limit. */
  private async simFor(sec: number): Promise<void> {
    const t0 = this.simNow();
    const w0 = this.deps.wall();
    const wallMax = Math.max(TAP_WALL_MAX, (sec / this.scale) * 1000 * 4);
    for (;;) {
      await this.deps.sleep(TAP_TICK_MS);
      const t = this.simNow();
      if (t > t0 && t - t0 >= sec - 1e-6) return;
      if (this.deps.wall() - w0 > wallMax) return;
    }
  }

  /** Like `waitFor` without the failure: true when `test` held within `timeoutSim`. */
  private async poll(test: () => boolean, timeoutSim: number): Promise<boolean> {
    const limit = this.simNow() + timeoutSim;
    for (;;) {
      await this.pause();
      if (test()) return true;
      if (this.simNow() > limit) return false;
      await this.deps.sleep(TICK_MS);
    }
  }

  private steer(t: [number, number]): void {
    const p = this.d.state().player?.pos;
    if (p) this.d.input('move', moveAxis(t[0] - p[0], t[1] - p[2], this.yaw()));
  }

  /** The active movement preset's numbers (P2-106): the goto plans its stops and arcs with them, so any preset passes. */
  private preset(): Readonly<MovePreset> {
    const n = this.d.state().player?.movePreset;
    return MOVE_PRESETS[isMovePresetName(n) ? n : DEFAULT_MOVE_PRESET];
  }

  private yaw(): number {
    const y = this.d.region('cameraYaw');
    return typeof y === 'number' ? y : 0;
  }

  private guardOf(id: string): GuardInfo | null {
    const r = this.d.region('aiState', { id });
    return Array.isArray(r) && r.length > 0 ? (r[0] as GuardInfo) : null;
  }

  private anchorOf(name: string): [number, number, number] | null {
    const a = this.d.region('anchorPos', { name });
    return Array.isArray(a) && a.length === 3 ? (a as [number, number, number]) : null;
  }

  /** An anchor (looked up now, waits briefly for a region that is still loading) or a fixed [x, z]. */
  private async resolve(t: Target): Promise<[number, number]> {
    if (typeof t === 'function') {
      const p = t(this.world);
      if (!p) throw new PilotFail('the target is not there now');
      return p;
    }
    if (typeof t !== 'string') return t;
    let a = this.anchorOf(t);
    const limit = this.simNow() + 4;
    while (!a && this.simNow() < limit) {
      await this.pause();
      await this.deps.sleep(TICK_MS);
      a = this.anchorOf(t);
    }
    if (!a) throw new PilotFail(`unknown anchor ${t} in ${this.d.state().region}`);
    return [a[0], a[2]];
  }

  /**
   * The bot's clock (simulated seconds): the mission clock's whole steps since the run's first read of it, with the wall clock
   * scaled as a fallback while the mission is not running. P5-106: whole steps from the run's own start, so `now - since >= x`
   * gives the same step on every run (the mission clock is a float sum of 1/60 s steps, and how far into the mission the bot
   * starts depends on the page's boot and load, so a raw read could flip such a test by one step).
   */
  private simNow(): number {
    const m = this.d.mission('state');
    if (m.status !== 'running') return ((this.deps.wall() - this.t0) / 1000) * this.scale;
    const steps = Math.round(m.elapsed * FIXED_HZ);
    this.stepBase ??= steps;
    return (steps - this.stepBase) / FIXED_HZ;
  }

  /** The mission clock in whole seconds, for the step log (the report reads mission times). */
  private logNow(): string {
    return this.d.mission('state').elapsed.toFixed(0);
  }

  /**
   * P4-027: the crow guard, once a control tick (from `pause`): lets a held dodge go after `DODGE_HOLD`, and presses dodge
   * when a crow's dive at the rat has run `at` of its time, on the floor (each dive answered once). The press turns the stick
   * to the guard's `toward` point for the roll; the step under way sets the stick again on its next tick.
   */
  private crowWatch(): void {
    const g = this.guard;
    const now = this.simNow();
    if (this.dodgeAt !== null) {
      if (now - this.dodgeAt >= DODGE_HOLD) {
        this.d.input('dodge', false);
        this.dodgeAt = null;
        // A wait leaves the stick where the press turned it: centred again (a goto sets it on its next tick anyway).
        if (this.dodgeSteered) this.d.input('move', [0, 0]);
        this.dodgeSteered = false;
        // The press did not start a roll (the step it was read on had the rat off the floor, or a roll was ending): the
        // dive is answered again on the next tick.
        const c = this.d.state().player?.combat;
        if (c && c.act !== 'dodge' && this.dodgeKey) {
          this.dodged.delete(this.dodgeKey);
          this.stepLog.push(`${this.logNow()} the dodge did not take (${c.act})`);
        }
        this.dodgeKey = null;
      }
      return;
    }
    if (!g) return;
    this.logHits();
    const p = this.d.state().player;
    if (!p || p.mode !== 'ground' || p.grounded === false) return;
    // Rolling now: a dive under way during a roll misses anyway (the crow reads the roll), and no new roll starts mid roll.
    if (p.combat?.act === 'dodge') return;
    const snap = (this.d.region('crows') as CrowSnapshot | null) ?? null;
    const dive = snap?.crows.find((c) => !c.npc && c.mode === 'dive' && (c.diveU ?? 0) >= (g.at ?? 0.45) && c.spot !== null && Math.hypot(c.spot[0] - p.pos[0], c.spot[2] - p.pos[2]) < CROW_AT_RAT);
    if (!dive) return;
    const key = `${dive.id}@${(now - dive.t).toFixed(1)}`;
    if (this.dodged.has(key)) return;
    if (g.when && !g.when(this.world)) {
      // Not here (a narrow top): said once per dive in the step log, the dive then hits or misses on its own.
      if (!this.dodged.has(`${key}!`)) this.stepLog.push(`${this.logNow()} no dodge ${dive.id} here at ${p.pos.map((n) => n.toFixed(2)).join(',')}`);
      this.dodged.add(`${key}!`);
      return;
    }
    this.dodged.add(key);
    this.dodgeKey = key;
    const to = g.toward?.(this.world) ?? null;
    if (to) this.steer(to);
    this.dodgeSteered = to !== null;
    this.d.input('dodge', true);
    this.dodgeAt = now;
    this.stepLog.push(`${this.logNow()} dodge ${dive.id} (dive ${(dive.diveU ?? 0).toFixed(2)}) at ${p.pos.map((n) => n.toFixed(2)).join(',')}`);
  }

  /** P4-027: each crow strike on the rat goes in the step log once (a debug aid: where a hit put the rat). */
  private logHits(): void {
    for (const e of this.d.events()) {
      if (e.t <= this.hitSeen || e.type !== 'mission:event') continue;
      if ((e.data as { type?: string } | undefined)?.type !== 'crow_hit') continue;
      this.hitSeen = e.t;
      const p = this.d.state().player;
      this.stepLog.push(`${this.logNow()} crow hit at ${p ? p.pos.map((n) => n.toFixed(2)).join(',') : '?'} (mode ${p?.mode ?? '?'})`);
    }
  }

  /** P4-027: the crows and gusts as a failure reads them (empty where a region has none). */
  private skyContext(): string {
    const p = this.d.state().player?.pos;
    const cs = (this.d.region('crows') as CrowSnapshot | null)?.crows ?? [];
    const crows = cs.filter((c) => !c.npc).map((c) => `${c.id} ${c.mode}${c.diveU !== null ? ` ${c.diveU.toFixed(2)}` : ''} cd ${c.cooldown.toFixed(1)}${p ? ` ${Math.hypot(c.pos[0] - p[0], c.pos[2] - p[2]).toFixed(1)} m` : ''}`);
    const gs = (this.d.region('gusts') as GustSnapshot | null) ?? null;
    const gusts = (gs?.zones ?? []).map((z) => `${z.id} ${z.phase} next ${(z.nextWarning - (gs?.clock ?? 0)).toFixed(1)} s`);
    const all = [...crows, ...gusts];
    return all.length ? ` [${all.join('; ')}]` : '';
  }

  /**
   * A pause between control ticks of `ms` (wall): with the crow guard on, it keeps watching in `TICK_MS` slices (a dive runs
   * 1 s of sim, 0.25 s of wall at time scale 4: a plain 150 ms sleep can miss its whole dodge window).
   */
  private async nap(ms: number): Promise<void> {
    if (!this.guard && this.dodgeAt === null) return this.deps.sleep(ms);
    const end = this.deps.wall() + ms;
    for (;;) {
      this.crowWatch();
      const left = end - this.deps.wall();
      if (left <= 0) return;
      await this.deps.sleep(Math.min(TICK_MS, left));
    }
  }

  /** Checks the run is still worth continuing. */
  private async pause(): Promise<void> {
    if (this.guard || this.dodgeAt !== null) this.crowWatch();
    const m = this.d.mission('state');
    if (m.status === 'complete') throw new PilotDone();
    if (this.opts.stopAtObjective && m.objective?.id === this.opts.stopAtObjective) throw new PilotStop();
    if (m.status === 'failed') throw new PilotFail(`the mission failed (${this.where()})`);
    // P2-113: a fail no longer ends the mission, it restarts at the checkpoint (the caught flow): for the bot it is a failure.
    if (m.status === 'retrying' || (m.retries ?? 0) > this.retries0) throw new PilotFail(`${m.lastFail?.text ?? 'failed'}: back to the checkpoint (${m.lastFail?.reason ?? '?'}; ${this.where()})`);
    this.noteProgress(m);
    if (this.budget) {
      const now = this.deps.wall();
      const v = budgetVerdict(this.budget, now - this.t0, now, this.mark);
      if (!v.go) throw new PilotFail(`autopilot wall clock timeout (${v.why})`);
    }
  }

  /**
   * P5-044: a progress mark when the bot started a step or the game moved on (an objective done, a checkpoint, a dialogue line,
   * a cutscene shot, a region). Published as `globalThis.__pilotProgress` ({n, label, at: Date.now()}) for the verify harness,
   * which extends its own wall clock guard while marks keep coming.
   */
  private noteProgress(m = this.d.mission('state')): void {
    const st = this.d.state();
    const key = `${this.stepIndex}|${m.done.length}|${m.objective?.id ?? ''}|${m.checkpoint ?? ''}|${m.dialogue ?? ''}|${st.cutscene?.shot ?? st.cutscene?.id ?? ''}|${st.region}`;
    if (key === this.progressKey) return;
    this.progressKey = key;
    const label = `${this.stepName}${m.dialogue ? ` (line ${m.dialogue})` : ''}`.slice(0, 160);
    this.mark = { n: (this.mark?.n ?? 0) + 1, label, at: this.deps.wall() };
    (globalThis as { __pilotProgress?: ProgressMark | null }).__pilotProgress = { n: this.mark.n, label, at: Date.now() };
  }

  private async waitFor(what: string, test: () => boolean, timeoutSim: number): Promise<void> {
    const limit = this.simNow() + timeoutSim;
    for (;;) {
      await this.pause();
      if (test()) return;
      if (this.simNow() > limit) throw new PilotFail(`timed out waiting for ${what} (${this.where()})`);
      await this.deps.sleep(TICK_MS * 2);
    }
  }

  /** Short description of where the rat is, for failure messages. */
  private where(): string {
    const st = this.d.state();
    const p = st.player;
    const gs = this.d.region('aiState');
    const guards = Array.isArray(gs) ? (gs as GuardInfo[]).map((g) => `${g.id} ${g.state} meter ${g.meter} at ${g.pos[0].toFixed(2)},${g.pos[2].toFixed(2)} gaze ${g.yaw.toFixed(2)}${g.sees ? ' sees' : ''}`).join('; ') : '';
    return `region ${st.region}, pos ${p ? p.pos.map((n) => n.toFixed(2)).join(',') : 'none'}, mode ${p?.mode}, focus ${p?.focus ?? 'none'}, objective ${st.objective ?? 'none'}${guards ? `, ${guards}` : ''}`;
  }

  /** Watches a cutscene to its end, or holds confirm until it skips (P2-032). Input only. */
  private async cutscene(step: Extract<Step, { kind: 'cutscene' }>): Promise<void> {
    const playing = (): boolean => this.d.state().cutscene !== undefined;
    if (!playing()) {
      const wait = step.start ?? 3;
      if (wait <= 0) return;
      try {
        await this.waitFor('a cutscene to start', playing, wait);
      } catch {
        return; // none came: nothing to watch
      }
    }
    this.release();
    if (step.skip) {
      // Confirm must be seen up once, then held: the sequencer skips after a second of holding.
      this.d.input('ui_confirm', false);
      await this.simFor(0);
      this.d.input('ui_confirm', true);
      try {
        await this.waitFor('the cutscene to skip', () => !playing(), step.timeout ?? 20);
      } finally {
        this.d.input('ui_confirm', false);
      }
      return;
    }
    // P2-033: stills while it plays, each once the cutscene's clock reaches its time; P2-035: or a time into a named shot
    // (listed in play order).
    const stills = step.shots ?? [];
    const timed = stills.every((s) => 'at' in s) ? [...stills].sort((a, b) => ('at' in a ? a.at : 0) - ('at' in b ? b.at : 0)) : stills;
    for (const s of timed) {
      const cut = (): { t?: number; shot?: string | null; shotT?: number } | undefined => this.d.state().cutscene as { t?: number; shot?: string | null; shotT?: number } | undefined;
      if ('at' in s) await this.waitFor(`the cutscene at ${s.at} s`, () => !playing() || (cut()?.t ?? Infinity) >= s.at, step.timeout ?? 240);
      else await this.waitFor(`the cutscene shot ${s.shot}`, () => !playing() || (cut()?.shot === s.shot && (cut()?.shotT ?? 0) >= (s.after ?? 1)), step.timeout ?? 240);
      if (s.wait && playing()) await this.deps.sleep(s.wait * 1000);
      if (playing()) await this.shot(s.name);
    }
    await this.waitFor('the cutscene to end', () => !playing(), step.timeout ?? 240);
  }

  private release(): void {
    for (const a of AXES) {
      try {
        this.d.input(a, false);
      } catch {
        /* unknown action names are skipped */
      }
    }
    this.d.input('look', [0, 0]);
    this.d.input('move', [0, 0]);
  }
}
