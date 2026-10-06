import { EventBus } from './events';
import { FixedStepLoop } from './loop';

export type SceneName = 'boot' | 'title' | 'test';
export type StepSystem = (dtSec: number) => void;

/** Owns the loop, the event bus and the current scene name. Systems register a fixed-step callback. */
export class Game {
  readonly bus = new EventBus();
  readonly loop: FixedStepLoop;
  private systems: StepSystem[] = [];
  private sceneName: SceneName = 'boot';

  constructor() {
    this.loop = new FixedStepLoop((dt) => {
      for (const s of this.systems) s(dt);
    });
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

  addSystem(fn: StepSystem): () => void {
    this.systems.push(fn);
    return () => {
      this.systems = this.systems.filter((s) => s !== fn);
    };
  }

  setPaused(paused: boolean): void {
    if (paused === this.loop.paused) return;
    this.loop.setPaused(paused);
    this.bus.emit('pause:change', { paused });
  }

  setTimeScale(n: number): void {
    this.loop.setTimeScale(n);
    this.bus.emit('timescale:change', { timeScale: this.loop.timeScale });
  }
}
