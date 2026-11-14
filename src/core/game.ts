import { EventBus } from './events';
import { FixedStepLoop } from './loop';

export type SceneName = 'boot' | 'title' | 'test';
export type StepSystem = (dtSec: number) => void;

/** Owns the loop, the event bus and the current scene name. Systems register a fixed-step callback. */
export class Game {
  readonly bus = new EventBus();
  readonly loop: FixedStepLoop;
  private systems: StepSystem[] = [];
  private lateSystems: StepSystem[] = [];
  private sceneName: SceneName = 'boot';

  constructor() {
    this.loop = new FixedStepLoop((dt) => {
      if (this.profileLeft > 0) return this.profiledStep(dt);
      for (const s of this.systems) s(dt);
      for (const s of this.lateSystems) s(dt);
    });
  }

  private readonly names = new WeakMap<StepSystem, string>();
  private profileLeft = 0;
  /** Debug (P7-098): wall ms of each named system in the steps `profileSteps` asked for (unnamed ones summed as `other`). */
  readonly stepProfile: Array<Record<string, number>> = [];

  /** Debug (P7-098): times every system in the next `n` steps into `stepProfile` (cleared first). */
  profileSteps(n: number): void {
    this.profileLeft = n;
    this.stepProfile.length = 0;
  }

  private profiledStep(dt: number): void {
    this.profileLeft--;
    const row: Record<string, number> = {};
    let t = performance.now();
    const t0 = t;
    const timed = (s: StepSystem): void => {
      s(dt);
      const now = performance.now();
      const k = this.names.get(s) ?? 'other';
      row[k] = (row[k] ?? 0) + now - t;
      t = now;
    };
    // The same iteration as an unprofiled step (a system added during the step runs in it too).
    for (const s of this.systems) timed(s);
    for (const s of this.lateSystems) timed(s);
    row['total'] = t - t0;
    for (const k of Object.keys(row)) row[k] = Math.round((row[k] as number) * 10) / 10;
    this.stepProfile.push(row);
  }

  get scene(): SceneName {
    return this.sceneName;
  }

  setScene(scene: SceneName): void {
    if (scene === this.sceneName) return;
    const from = this.sceneName;
    this.sceneName = scene;
    this.bus.emit('scene:change', { scene, from });
  }

  /** `name` labels the system in a debug step profile (`profileSteps`). */
  addSystem(fn: StepSystem, name?: string): () => void {
    if (name) this.names.set(fn, name);
    this.systems.push(fn);
    return () => {
      this.systems = this.systems.filter((s) => s !== fn);
    };
  }

  /** Runs after every normal system in each fixed step (e.g. clearing input edges). */
  addLateSystem(fn: StepSystem): () => void {
    this.lateSystems.push(fn);
    return () => {
      this.lateSystems = this.lateSystems.filter((s) => s !== fn);
    };
  }

  /** `exact`: the debug sim hold (FixedStepLoop.setPaused), the render shows the held step itself. */
  setPaused(paused: boolean, exact = false): void {
    this.wantPaused = paused;
    this.wantExact = exact;
    if (this.held) return; // the hold keeps the loop stopped; the pause asked for is applied when it ends
    if (paused === this.loop.paused) return;
    this.loop.setPaused(paused, exact);
    this.bus.emit('pause:change', { paused });
  }

  private held = false;
  private wantPaused = false;
  private wantExact = false;

  /**
   * P7-087: a hold from outside the game's own screens (the "Turn your phone sideways" card): the loop stays stopped whatever
   * `setPaused` asks while it lasts, and on release the pause asked for in the meantime (or the one from before) comes back.
   */
  setHold(on: boolean): void {
    if (on === this.held) return;
    this.held = on;
    if (on) {
      this.wantPaused = this.loop.paused;
      if (!this.loop.paused) {
        this.loop.setPaused(true);
        this.bus.emit('pause:change', { paused: true });
      }
      return;
    }
    const want = this.wantPaused;
    if (want !== this.loop.paused) {
      this.loop.setPaused(want, this.wantExact);
      this.bus.emit('pause:change', { paused: want });
    }
  }

  get holding(): boolean {
    return this.held;
  }

  setTimeScale(n: number): void {
    this.loop.setTimeScale(n);
    this.bus.emit('timescale:change', { timeScale: this.loop.timeScale });
  }
}
