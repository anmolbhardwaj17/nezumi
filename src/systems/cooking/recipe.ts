import items from '../../../harness/data/items.json';
import { hashSeed } from '../../core/rng';
import type { Grade } from '../../meta/save';
import { ChopStep } from './chop';
import { gradeFor, recipeScore } from './grade';
import { HeatStep } from './heat';
import { PlateStep } from './plate';
import { SeasonStep } from './season';
import { StirStep } from './stir';
import { STEP_KINDS, type Judgement, type StepEvent, type StepInput, type StepKind, type StepModel, type StepState } from './types';

/** A dish from harness/data/items.json `dishes`. */
export interface Dish {
  id: string;
  name: string;
  jp: string;
  ingredients: string[];
  steps: StepKind[];
  buff: { stat: string; value: number };
  unlock: string;
}

const isStepKind = (s: string): s is StepKind => (STEP_KINDS as readonly string[]).includes(s);

export const DISHES: readonly Dish[] = (items.dishes as Array<Omit<Dish, 'steps'> & { steps: string[] }>).map((d) => ({
  ...d,
  steps: d.steps.filter(isStepKind),
}));

const INGREDIENT_NAMES = new Map<string, string>((items.ingredients as Array<{ id: string; name: string }>).map((i) => [i.id, i.name]));

export const dishById = (id: string): Dish | undefined => DISHES.find((d) => d.id === id);
export const ingredientName = (id: string): string => INGREDIENT_NAMES.get(id) ?? id.replace(/_/g, ' ');

/** The step names the player reads, and the one line rule of each (items.json `cooking_steps`). */
export const STEP_NAMES: Record<StepKind, string> = { chop: 'Chop', stir: 'Stir', heat: 'Heat', season: 'Season', plate: 'Plate' };

/** Obaa Miso's tip for a step (CH1.json) and her line for a final grade. */
export const tipLineId = (kind: StepKind): string => `CH1_tip_${kind}`;
export const gradeLineId = (grade: Grade): string => `CH1_grade_${grade}`;

/** Seconds of the step card before play, of the step result after it, and before the final card can be closed. */
export const COOK_TIMING = { ready: 1.5, result: 1.4, doneMin: 0.6 } as const;

export function makeStep(kind: StepKind, seed: number, dish: Pick<Dish, 'ingredients'>): StepModel {
  switch (kind) {
    case 'chop':
      return new ChopStep(seed);
    case 'stir':
      return new StirStep(seed);
    case 'heat':
      return new HeatStep(seed);
    case 'season':
      return new SeasonStep(seed);
    case 'plate':
      return new PlateStep(seed, dish.ingredients);
  }
}

export interface StepResult {
  kind: StepKind;
  score: number;
  grade: Grade;
  burned: boolean;
  /** How many of each judgement the step saw (perfect, good, miss ...). */
  counts: Partial<Record<Judgement, number>>;
}

export type CookPhase = 'ready' | 'play' | 'result' | 'done';

export interface CookEvent extends Omit<StepEvent, 'type'> {
  type: StepEvent['type'] | 'phase';
  step: number;
  phase?: CookPhase;
}

export interface CookingRunState {
  dish: { id: string; name: string; ingredients: string[] };
  seed: number;
  phase: CookPhase;
  /** Seconds in this phase, and its length (ready, result; 0 while playing or done). */
  phaseT: number;
  phaseLen: number;
  index: number;
  steps: StepKind[];
  step: StepState | null;
  stepScore: number;
  results: StepResult[];
  /** The recipe score and grade once done (null before). */
  score: number | null;
  grade: Grade | null;
  canClose: boolean;
  /** Seconds since the run started. */
  t: number;
}

/**
 * The recipe runner: a dish's steps in order, each with a short step card (`ready`), the step itself (`play`) and its
 * result (`result`), then the final grade (`done`). Pure: it advances only by `update(dt, input)`.
 */
export class CookingRun {
  readonly models: StepModel[];
  private phaseNow: CookPhase = 'ready';
  private phaseT = 0;
  private i = 0;
  private time = 0;
  readonly results: StepResult[] = [];
  private counts: Partial<Record<Judgement, number>> = {};

  constructor(
    readonly dish: Dish,
    readonly seed: number,
  ) {
    this.models = dish.steps.map((k, n) => makeStep(k, hashSeed(`${seed}:${n}:${k}`), dish));
  }

  get phase(): CookPhase {
    return this.phaseNow;
  }

  get index(): number {
    return this.i;
  }

  get finished(): boolean {
    return this.phaseNow === 'done';
  }

  get canClose(): boolean {
    return this.phaseNow === 'done' && this.phaseT >= COOK_TIMING.doneMin;
  }

  get score(): number | null {
    return this.finished ? recipeScore(this.results.map((r) => r.score)) : null;
  }

  get grade(): Grade | null {
    const s = this.score;
    return s === null ? null : gradeFor(s);
  }

  get step(): StepModel | null {
    return this.phaseNow === 'done' ? null : (this.models[this.i] ?? null);
  }

  update(dt: number, input: StepInput): CookEvent[] {
    const out: CookEvent[] = [];
    this.time += dt;
    switch (this.phaseNow) {
      case 'ready':
        this.phaseT += dt;
        if (this.phaseT >= COOK_TIMING.ready) this.enter('play', out);
        break;
      case 'play': {
        const m = this.models[this.i];
        if (!m) break;
        for (const e of m.update(dt, input)) {
          if (e.judgement) this.counts[e.judgement] = (this.counts[e.judgement] ?? 0) + 1;
          out.push({ ...e, step: this.i });
        }
        if (m.done) {
          const score = m.score();
          this.results.push({ kind: m.kind, score, grade: gradeFor(score), burned: m.describe().kind === 'heat' && (m.describe() as { burned: boolean }).burned, counts: this.counts });
          this.counts = {};
          this.enter('result', out);
        }
        break;
      }
      case 'result':
        this.phaseT += dt;
        if (this.phaseT >= COOK_TIMING.result) {
          this.i++;
          this.enter(this.i < this.models.length ? 'ready' : 'done', out);
        }
        break;
      case 'done':
        this.phaseT += dt;
        break;
    }
    return out;
  }

  private enter(phase: CookPhase, out: CookEvent[]): void {
    this.phaseNow = phase;
    this.phaseT = 0;
    out.push({ type: 'phase', phase, step: this.i, t: this.time });
  }

  describe(): CookingRunState {
    const m = this.step;
    return {
      dish: { id: this.dish.id, name: this.dish.name, ingredients: [...this.dish.ingredients] },
      seed: this.seed,
      phase: this.phaseNow,
      phaseT: this.phaseT,
      phaseLen: this.phaseNow === 'ready' ? COOK_TIMING.ready : this.phaseNow === 'result' ? COOK_TIMING.result : 0,
      index: this.i,
      steps: this.models.map((s) => s.kind),
      step: m ? m.describe() : null,
      stepScore: m ? m.score() : 0,
      results: this.results.map((r) => ({ ...r, counts: { ...r.counts } })),
      score: this.score,
      grade: this.grade,
      canClose: this.canClose,
      t: this.time,
    };
  }
}
