import type { ButtonActionId, InputManager } from '../../core/input';
import type { Grade } from '../../meta/save';
import { CookingRun, dishById, gradeLineId, NO_INPUT, tipLineId, type CookEvent, type CookingRunState, type Dir, type StepInput, type StepKind } from '../../systems/cooking';
import type { GlyphSource } from '../glyphs/context';
import { createCookingView, type CookingView } from './cookingView';

/** What the cooking overlay reads from the action layer (InputManager has all of it). */
export type CookingInput = Pick<InputManager, 'onPress' | 'down' | 'axis'> & GlyphSource;

export interface CookingHost {
  input: CookingInput;
  uiRoot: HTMLElement;
  imageUrl(id: string): string | null;
  portraitUrl(speaker: string): string | null;
  reducedMotion(): boolean;
  /** The overlay opens (true: pause the game, free the mouse) or closes (false: resume, swallow the last press). */
  setOpen(open: boolean): void;
  /** True while something covers the cooking (the pause menu, the loading screen): its clock and input stop. */
  blocked(): boolean;
  sfx(id: string): void;
  /** A dialogue's first line text by id (Obaa Miso's tips and grade lines), or null when there is none. */
  lineText(dialogueId: string): Promise<string | null>;
}

export interface CookingResult {
  dish: string;
  grade: Grade;
  score: number;
  steps: Array<{ kind: StepKind; score: number; grade: Grade; burned: boolean }>;
}

export interface CookingOpenOptions {
  /** The run's seed (the same seed gives the same beats, swings and plates). */
  seed: number;
  /** Debug demo (no mission, nothing saved). */
  demo?: boolean;
  /** Debug (verify): the cooking clock runs this many times faster (0.25 to 4, default 1), like the autopilot's time scale. */
  speed?: number;
  /** Called once when the overlay closes: the result after Done, or null when it was left early. */
  onDone?(result: CookingResult | null): void;
}

/** The longest frame the minigame takes at once (s): a hitch slows the cooking down instead of skipping a beat. */
export const COOK_MAX_DT = 0.05;

const PRESS_ACTIONS: ButtonActionId[] = ['interact', 'ui_confirm'];
const DIR_ACTIONS: Array<[ButtonActionId, Dir]> = [
  ['ui_up', 'up'],
  ['ui_right', 'right'],
  ['ui_down', 'down'],
  ['ui_left', 'left'],
];

/**
 * The cooking overlay (P2-016): runs a `CookingRun` once per render frame while the game is paused under it, and feeds
 * it from the action layer only: interact or confirm press (a click on the stage too), held for heat; `move.x` or the
 * left and right ui directions steer the stir; the ui directions aim the plate (a click places). Keyboard, mouse and
 * gamepad all arrive through the same actions. A press is judged at the time the player saw (the frame before it).
 */
export class CookingScreen {
  private run: CookingRun | null = null;
  private readonly view: CookingView;
  private opts: CookingOpenOptions | null = null;
  private pressQueued = false;
  private dirs: Dir[] = [];
  private pick: number | null = null;
  private pointerHeld = false;
  private pointerAxis = 0;
  private doneQueued = false;
  private lastInput: StepInput = NO_INPUT;
  private lastDt = 0;
  private frames = 0;
  private readonly lines = new Map<string, string | null>();
  private tipFor = '';
  private log: Array<{ t: number; type: string; judgement?: string; step: number }> = [];
  /** Debug (shots): the clock stands still, presses wait in the queue. */
  private held = false;

  constructor(private readonly host: CookingHost) {
    this.view = createCookingView(host.uiRoot, {
      glyphs: host.input,
      imageUrl: (id) => host.imageUrl(id),
      portraitUrl: (s) => host.portraitUrl(s),
      reducedMotion: () => host.reducedMotion(),
      pointer: {
        down: () => {
          if (!this.run) return;
          this.pressQueued = true;
          this.pointerHeld = true;
        },
        up: () => {
          this.pointerHeld = false;
        },
        pick: (slot) => {
          if (this.run) this.pick = slot;
        },
        steer: (axis) => {
          this.pointerAxis = axis;
        },
        done: () => {
          this.doneQueued = true;
        },
      },
    });
    for (const a of PRESS_ACTIONS)
      host.input.onPress(a, () => {
        if (this.run) this.pressQueued = true;
      });
    for (const [a, d] of DIR_ACTIONS)
      host.input.onPress(a, () => {
        if (this.run) this.dirs.push(d);
      });
  }

  get visible(): boolean {
    return this.run !== null;
  }

  /** Opens the minigame for a dish (false: no such dish or already open). */
  open(dishId: string, opts: CookingOpenOptions): boolean {
    const dish = dishById(dishId);
    if (!dish || this.run) return false;
    this.run = new CookingRun(dish, opts.seed >>> 0);
    this.opts = opts;
    this.resetQueues();
    this.frames = 0;
    this.log = [];
    this.tipFor = '';
    this.host.setOpen(true);
    this.view.show(this.run.describe());
    this.view.setTip(null);
    this.updateTip(this.run.describe());
    return true;
  }

  /** Leaves early (no result). */
  close(): void {
    this.finish(null);
  }

  /**
   * Once per render frame, after the input poll. `dt` is the frame's length (lockstep pages pass a fixed 1/60, so a
   * script that presses between frames is judged on the same step every run).
   */
  frame(dtSec: number): void {
    const run = this.run;
    if (!run) return;
    if (this.host.blocked()) {
      this.resetQueues();
      return;
    }
    if (this.held) return;
    const speed = Math.max(0.25, Math.min(4, this.opts?.speed ?? 1));
    const dt = Math.max(0, Math.min(COOK_MAX_DT, dtSec)) * speed;
    const inp = this.readInput();
    this.lastInput = inp;
    this.lastDt = dt;
    this.frames++;
    if (run.phase === 'done') {
      if ((inp.press || this.doneQueued) && run.canClose) {
        this.doneQueued = false;
        this.finish(this.result(run));
        return;
      }
      this.doneQueued = false;
    }
    const events = run.update(dt, inp);
    const state = run.describe();
    for (const e of events) {
      this.sound(e, state);
      this.log.push({ t: Math.round(state.t * 1000) / 1000, type: e.type === 'phase' ? `phase:${e.phase}` : e.type, ...(e.judgement ? { judgement: e.judgement } : {}), step: e.step });
    }
    if (this.log.length > 200) this.log.splice(0, this.log.length - 200);
    this.updateTip(state);
    this.view.render(state, events);
  }

  /** Debug `ui('cookingHold', {on})`: stops the cooking clock for a still (input waits in the queue). */
  setHold(on: boolean): void {
    this.held = on;
  }

  /** Per frame: device glyphs. */
  tick(): void {
    this.view.tick();
  }

  /** Debug `ui('cooking')`: the run's state (step, needle, markers, timing), the input seen last frame, the view. */
  describe(): Record<string, unknown> {
    const run = this.run;
    if (!run) return { open: false };
    return {
      open: true,
      demo: this.opts?.demo === true,
      held: this.held,
      speed: this.opts?.speed ?? 1,
      ...run.describe(),
      input: { ...this.lastInput, dirs: [...this.lastInput.dirs] },
      dt: this.lastDt,
      frames: this.frames,
      events: this.log.slice(-40),
      view: this.view.describe(),
    };
  }

  private readInput(): StepInput {
    const i = this.host.input;
    const held = PRESS_ACTIONS.some((a) => i.down(a)) || this.pointerHeld;
    const keys = (i.down('ui_right') ? 1 : 0) - (i.down('ui_left') ? 1 : 0);
    const axis = Math.max(-1, Math.min(1, i.axis('move').x + keys + this.pointerAxis));
    const inp: StepInput = { press: this.pressQueued, hold: held, axis, dirs: this.dirs, pick: this.pick };
    this.pressQueued = false;
    this.dirs = [];
    this.pick = null;
    return inp;
  }

  private resetQueues(): void {
    this.pressQueued = false;
    this.dirs = [];
    this.pick = null;
    this.doneQueued = false;
  }

  private result(run: CookingRun): CookingResult {
    return {
      dish: run.dish.id,
      grade: run.grade ?? 'C',
      score: run.score ?? 0,
      steps: run.results.map((r) => ({ kind: r.kind, score: r.score, grade: r.grade, burned: r.burned })),
    };
  }

  private finish(result: CookingResult | null): void {
    if (!this.run) return;
    const cb = this.opts?.onDone;
    this.run = null;
    this.opts = null;
    this.held = false;
    this.pointerHeld = false;
    this.pointerAxis = 0;
    this.resetQueues();
    this.view.hide();
    this.host.setOpen(false);
    cb?.(result);
  }

  /** Obaa Miso's tip for the step on its card, her grade line on the final card (loaded once, shown when ready). */
  private updateTip(s: CookingRunState): void {
    const id = s.phase === 'done' ? (s.grade ? gradeLineId(s.grade) : '') : s.step ? tipLineId(s.step.kind) : '';
    if (!id || id === this.tipFor) return;
    this.tipFor = id;
    if (this.lines.has(id)) {
      this.view.setTip(this.lines.get(id) ?? null);
      return;
    }
    void this.host.lineText(id).then((text) => {
      this.lines.set(id, text);
      if (this.tipFor === id && this.run) this.view.setTip(text);
    });
  }

  private sound(e: CookEvent, s: CookingRunState): void {
    const kind = s.steps[e.step];
    const j = e.judgement;
    if (e.type === 'phase') {
      if (e.phase === 'ready') this.host.sfx('sfx_cook_beat_tick');
      if (e.phase === 'done') this.host.sfx('sfx_grade_stinger');
      return;
    }
    if (e.type === 'burn') return this.host.sfx('sfx_cook_burn');
    if (e.type === 'enter' && kind === 'stir') return this.host.sfx('sfx_cook_stir');
    if (e.type === 'place') {
      this.host.sfx('sfx_cook_plate');
      if (j === 'perfect') this.host.sfx('sfx_cook_perfect');
      return;
    }
    if (e.type !== 'judge' || !j) return;
    if (j === 'miss' || j === 'wrong') return this.host.sfx('sfx_cook_miss');
    if (kind === 'chop') this.host.sfx('sfx_cook_chop');
    if (kind === 'season' && j !== 'stray') this.host.sfx('sfx_cook_season');
    if (j === 'perfect') this.host.sfx('sfx_cook_perfect');
  }
}
