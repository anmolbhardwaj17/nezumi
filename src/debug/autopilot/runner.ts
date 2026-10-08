import type { GuardInfo } from '../../actors/ai/guard';
import { dist2d, moveAxis, StuckWatch } from './nav';
import type { AutopilotDebug, AutopilotOptions, AutopilotResult, Solution, Step, Target, World } from './types';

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
/** A goto with `holdWhile` gives up after standing this long (mission clock seconds), so a bot never waits for ever. */
const HOLD_MAX = 120;
const AXES = ['sprint', 'sneak', 'jump', 'interact', 'gnaw', 'squeak', 'crouch'];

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
  private stepName = 'start';
  private readonly stepLog: string[] = [];
  readonly world: World;

  constructor(
    private readonly d: AutopilotDebug,
    private readonly opts: AutopilotOptions = {},
    private readonly deps: PilotDeps = realDeps,
  ) {
    this.t0 = deps.wall();
    this.world = {
      state: () => d.state(),
      mission: () => d.mission('state'),
      events: () => d.events(),
      anchor: (name) => this.anchorOf(name),
      guard: (id) => this.guardOf(id),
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
      if (d.state().mission !== id || d.mission('state').status !== 'running') await d.startMission(id);
      d.timeScale(this.scale);
      await this.waitFor('player to exist', () => d.state().player !== undefined && d.mission('state').status === 'running', 20);
      for (let i = 0; i < solution.steps.length; i++) {
        const step = solution.steps[i] as Step;
        this.stepName = `step ${i + 1} ${step.kind}${'target' in step ? ' ' + String(step.target) : ''}${'label' in step ? ' ' + step.label : ''}`;
        // Readable from a verify script that wants to know where the bot is (debug aid only).
        (globalThis as { __pilotStep?: string }).__pilotStep = this.stepName;
        this.stepLog.push(`${d.mission('state').elapsed.toFixed(0)} ${this.stepName}`);
        await this.play(step);
      }
      // The script is done: give the mission a moment to register the last objective.
      await this.waitFor('the mission to complete', () => d.mission('state').status === 'complete', 6);
    } catch (e) {
      if (e instanceof PilotStop) stopped = true;
      else if (!(e instanceof PilotDone)) reason = e instanceof PilotFail ? `${this.stepName}: ${e.message}` : `${this.stepName}: ${String((e as Error)?.message ?? e)}`;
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
      case 'interact': {
        if (step.focus !== undefined) await this.waitFor(`focus ${step.focus}`, () => this.d.state().player?.focus === step.focus, step.timeout ?? 6);
        else await this.waitFor('anything to interact with', () => !!this.d.state().player?.focus, step.timeout ?? 6);
        await this.press('interact');
        return;
      }
      case 'hold':
        return this.hold(step.action, step.seconds, step.until, step.timeout ?? (step.seconds ?? 10) + 10);
      case 'gnaw': {
        const from = this.d.events().length;
        const done = (): boolean => this.d.events().slice(from).some((e) => e.type === 'gnaw:done' && (!step.id || (e.data as { id?: string } | undefined)?.id === step.id));
        return this.hold('gnaw', undefined, () => done(), step.timeout ?? 20);
      }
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
        await this.press('jump', 60);
        await this.waitFor('landing', () => this.d.state().player?.mode === 'ground', 4);
        this.d.input('move', [0, 0]);
        this.d.input('sprint', false);
        return;
      }
      case 'face':
        return this.face(step.toward, step.timeout ?? 8);
      case 'faceGuard': {
        const g = this.guardOf(step.id);
        if (!g) throw new PilotFail(`no guard ${step.id} to face`);
        return this.face([g.pos[0], g.pos[2]], step.timeout ?? 8);
      }
      case 'retry':
        return this.retry(step);
      case 'shot':
        return this.shot(step.name);
      case 'squeak': {
        // The squeak has a cooldown and is refused with a full mouth: wait until the game reports it ready, then press.
        await this.waitFor('the squeak to be ready', () => (this.d.state().player?.squeakCooldown ?? 0) <= 0, 6);
        await this.press('squeak');
        return;
      }
      case 'hideUntil':
        return this.hideUntil(step);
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
    }
  }

  /** Stand at the spot, press Hide, stay still until `until` holds, then press interact to come out (input only). */
  private async hideUntil(s: Extract<Step, { kind: 'hideUntil' }>): Promise<void> {
    const focusId = `hide:${s.spot}`;
    await this.goto({ kind: 'goto', target: s.at ?? s.spot, tol: 0.08 });
    await this.waitFor(`the Hide prompt of ${s.spot}`, () => this.d.state().player?.focus === focusId, s.promptTimeout ?? 6);
    await this.press('interact');
    await this.waitFor(`to be hidden in ${s.spot}`, () => this.d.state().player?.hidden === true, 4);
    if (s.shot) {
      // A still of the hide framing once the camera has settled (the rat must be on screen, not behind the geometry of the spot).
      await this.deps.sleep(900);
      await this.shot(s.shot);
    }
    await this.waitFor(`the cue to leave ${s.spot}`, () => s.until(this.world), s.timeout ?? 40);
    if (s.shot) await this.shot(`${s.shot}_end`);
    // Coming out is an action too: interact (the game ignores the same press for anything else).
    await this.press('interact');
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
      await this.deps.sleep(150);
      this.d.input('look', [0, 0]);
      await this.deps.sleep(100);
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
    await this.deps.sleep(150);
  }

  private async retry(s: Extract<Step, { kind: 'retry' }>): Promise<void> {
    const tries = s.tries ?? 3;
    for (let n = 1; n <= tries; n++) {
      if (s.until(this.world)) return;
      try {
        for (const sub of s.steps) await this.play(sub);
      } catch (e) {
        if (!(e instanceof PilotFail)) throw e;
        if (n === tries && !s.soft) throw e;
        this.release();
        await this.deps.sleep(200);
        continue;
      }
      if (s.until(this.world)) return;
      this.release();
    }
    if (!s.soft && !s.until(this.world)) throw new PilotFail(`still not done after ${tries} tries`);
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
      const stuck = new StuckWatch(5);
      let limit = this.simNow() + (s.timeout ?? 40);
      let lastHeld = -1;
      let heldTotal = 0;
      for (;;) {
        await this.pause();
        const st = this.d.state();
        // A region link carried the rat to the next region: that is arrival.
        if (st.region !== region0) {
          this.release();
          return;
        }
        const p = st.player?.pos;
        if (!p) {
          await this.deps.sleep(TICK_MS);
          continue;
        }
        const d = dist2d(p, tx, tz);
        if (d <= tol) break;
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
        this.d.input('sprint', mode === 'sprint' && d > 0.15);
        this.d.input('move', moveAxis(tx - p[0], tz - p[2], this.yaw()));
        await this.deps.sleep(TICK_MS);
      }
    }
    this.d.input('move', [0, 0]);
    this.d.input('sneak', false);
    this.d.input('sprint', false);
    await this.deps.sleep(60);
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

  private async press(action: string, ms = 80): Promise<void> {
    this.d.input(action, false);
    await this.deps.sleep(40);
    this.d.input(action, true);
    await this.deps.sleep(ms);
    this.d.input(action, false);
    await this.deps.sleep(40);
  }

  private steer(t: [number, number]): void {
    const p = this.d.state().player?.pos;
    if (p) this.d.input('move', moveAxis(t[0] - p[0], t[1] - p[2], this.yaw()));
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

  /** The mission clock (simulated seconds), with the wall clock scaled as a fallback while it is not running. */
  private simNow(): number {
    const m = this.d.mission('state');
    return m.status === 'running' ? m.elapsed : ((this.deps.wall() - this.t0) / 1000) * this.scale;
  }

  /** Checks the run is still worth continuing. */
  private async pause(): Promise<void> {
    const m = this.d.mission('state');
    if (m.status === 'complete') throw new PilotDone();
    if (this.opts.stopAtObjective && m.objective?.id === this.opts.stopAtObjective) throw new PilotStop();
    if (m.status === 'failed') throw new PilotFail(`the mission failed (${this.where()})`);
    if (this.opts.timeoutMs && this.deps.wall() - this.t0 > this.opts.timeoutMs) throw new PilotFail('autopilot wall clock timeout');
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
