import { describe, expect, it } from 'vitest';
import {
  BURN_CAP,
  CHOP,
  ChopStep,
  CookingRun,
  COOK_TIMING,
  DISHES,
  dishById,
  GRADE_TABLE,
  gradeFor,
  HeatStep,
  NO_INPUT,
  PlateStep,
  recipeScore,
  SEASON,
  SeasonStep,
  SLOT_DIRS,
  StirStep,
  type StepInput,
  type StepModel,
  type StepState,
} from './index';
import { AIM, CookBrain, wild } from './bot';
import type { Grade } from '../../meta/save';

const DT = 1 / 60;
const HALF = DT / 2 + 1e-6;

/**
 * Plays a step at 60 frames a second the way the overlay does: the input for a frame is decided from the state shown
 * after the frame before (one frame of latency), then the step judges presses at its time before advancing.
 */
function play(m: StepModel, decide: (s: StepState) => Partial<StepInput>, maxSec = 40): StepModel {
  let s = m.describe();
  for (let f = 0; f < maxSec * 60 && !m.done; f++) {
    const inp = { ...NO_INPUT, ...decide(s) };
    m.update(DT, inp);
    s = m.describe();
  }
  return m;
}

/** A rising edge helper: `want` turns into a one frame press with a frame up after it. */
function edge(): (want: boolean) => boolean {
  let last = false;
  return (want) => {
    const p = want && !last;
    last = p;
    return p;
  };
}

describe('cooking grade table', () => {
  it('maps scores to S, A, B and C at the thresholds', () => {
    expect(GRADE_TABLE.map((r) => r.grade)).toEqual(['S', 'A', 'B', 'C']);
    expect(gradeFor(1)).toBe('S');
    expect(gradeFor(0.9)).toBe('S');
    expect(gradeFor(0.8999)).toBe('A');
    expect(gradeFor(0.75)).toBe('A');
    expect(gradeFor(0.7499)).toBe('B');
    expect(gradeFor(0.5)).toBe('B');
    expect(gradeFor(0.4999)).toBe('C');
    expect(gradeFor(0)).toBe('C');
    expect(recipeScore([1, 0.5, 0])).toBeCloseTo(0.5);
    expect(recipeScore([])).toBe(0);
  });
});

describe('chop', () => {
  const press = (offset: number) => {
    const e = edge();
    return (s: StepState) => {
      if (s.kind !== 'chop') return {};
      const m = s.markers.find((x) => x.result === null);
      return { press: e(!!m && m.t + offset - s.t <= HALF) };
    };
  };
  it('scores perfect presses 1, none 0 and late presses in between', () => {
    expect(play(new ChopStep(7), press(0)).score()).toBe(1);
    expect(play(new ChopStep(7), () => ({})).score()).toBe(0);
    const late = play(new ChopStep(7), press(0.08)).score();
    expect(late).toBeCloseTo(CHOP.scoreGood, 5);
    expect(late).toBeGreaterThan(0);
    expect(late).toBeLessThan(1);
  });
  it('costs a little for a press with no beat near', () => {
    const m = new ChopStep(7);
    m.update(DT, { ...NO_INPUT, press: true }); // t = 0: the first beat is 1.6 s away
    const e = edge();
    play(m, (s) => (s.kind === 'chop' ? { press: e(s.markers.some((x) => x.result === null && x.t - s.t <= HALF)) } : {}));
    expect(m.describe().strays).toBe(1);
    expect(m.score()).toBeCloseTo(1 - CHOP.strayPenalty, 5);
  });
  it('gives the same marker timing for the same seed, 6 to 10 beats', () => {
    const a = new ChopStep(42).describe().markers.map((m) => m.t);
    const b = new ChopStep(42).describe().markers.map((m) => m.t);
    expect(a).toEqual(b);
    expect(new ChopStep(43).describe().markers.map((m) => m.t)).not.toEqual(a);
    for (let seed = 1; seed < 60; seed++) {
      const ts = new ChopStep(seed).describe().markers.map((m) => m.t);
      expect(ts.length).toBeGreaterThanOrEqual(6);
      expect(ts.length).toBeLessThanOrEqual(10);
      for (let i = 1; i < ts.length; i++) expect((ts[i] as number) - (ts[i - 1] as number)).toBeGreaterThan(2 * CHOP.good + 0.02);
    }
  });
});

describe('stir', () => {
  const track = (gain: number, lag = 0) => {
    const hist: number[] = [];
    return (s: StepState) => {
      if (s.kind !== 'stir') return {};
      hist.push(s.zone.center);
      const c = hist[Math.max(0, hist.length - 1 - lag)] as number;
      const lead = lag ? c : c + s.zone.vel * 0.15;
      return { axis: Math.max(-1, Math.min(1, (lead - s.needle) * gain - s.vel * 0.35 + (lag ? 0 : s.zone.vel / 0.9))) };
    };
  };
  it('scores tracking 1, no steering 0 and a slow hand in between', () => {
    for (const seed of [1, 2, 3, 11, 99]) {
      expect(play(new StirStep(seed), track(7)).score(), `seed ${seed}`).toBe(1);
      expect(play(new StirStep(seed), () => ({})).score()).toBe(0);
    }
    const slow = play(new StirStep(3), track(2, 45)).score();
    expect(slow).toBeGreaterThan(0.05);
    expect(slow).toBeLessThan(0.95);
  });
  it('lasts 6 to 10 s and repeats for a seed', () => {
    const a = new StirStep(5);
    const b = new StirStep(5);
    expect(a.duration).toBe(b.duration);
    expect(a.zoneAt(3.3)).toBe(b.zoneAt(3.3));
    expect(a.duration).toBeGreaterThanOrEqual(6);
    expect(a.duration).toBeLessThanOrEqual(10);
  });
});

describe('heat', () => {
  const keepMid = (lead = 0.22) => (s: StepState) => (s.kind === 'heat' ? { hold: s.heat + s.rate * lead < (s.band.lo + s.band.hi) / 2 } : {});
  it('scores keeping the band 1, no flame 0 and a late hand in between', () => {
    for (const seed of [1, 2, 3, 11, 99]) {
      const m = play(new HeatStep(seed), keepMid());
      expect(m.score(), `seed ${seed}`).toBe(1);
      expect((m as HeatStep).burned).toBe(false);
      expect(play(new HeatStep(seed), () => ({})).score()).toBe(0);
    }
    // Heats up late: the first seconds of the scored time are missed.
    const late = play(new HeatStep(4), (s) => (s.kind === 'heat' ? (s.t < 3 ? {} : keepMid()(s)) : {})).score();
    expect(late).toBeGreaterThan(0.2);
    expect(late).toBeLessThan(0.9);
  });
  it('burning ends the step at once at C', () => {
    const m = new HeatStep(4);
    play(m, () => ({ hold: true }));
    expect(m.burned).toBe(true);
    expect(m.done).toBe(true);
    expect(m.t).toBeLessThan(m.duration);
    expect(m.score()).toBeLessThanOrEqual(BURN_CAP);
    expect(gradeFor(m.score())).toBe('C');
    // Even a pot that was in the band most of the time and burns at the end gets at most a C.
    const late = new HeatStep(4);
    play(late, (s) => (s.kind === 'heat' ? (s.t > late.duration - 1.6 ? { hold: true } : keepMid()(s)) : {}));
    expect(late.burned).toBe(true);
    expect(late.score()).toBe(BURN_CAP);
  });
});

describe('season', () => {
  const at = (offset: number | null) => {
    const e = edge();
    let aim: { k: number; t: number } | null = null;
    return (s: StepState) => {
      if (s.kind !== 'season' || s.current >= s.shakes.length || s.t < s.settleUntil) return {};
      if (offset === null) return { press: e(wild(s)) };
      if (!aim || aim.k !== s.current) aim = { k: s.current, t: s.nextPass + offset };
      return { press: e(aim.t - s.t <= HALF) };
    };
  };
  it('scores presses on the mark 1, none 0 and late presses in between', () => {
    for (const seed of [1, 2, 3, 11, 99]) {
      expect(play(new SeasonStep(seed), at(0)).score(), `seed ${seed}`).toBe(1);
      expect(play(new SeasonStep(seed), () => ({})).score()).toBe(0);
      expect(play(new SeasonStep(seed), at(null)).score()).toBe(0);
    }
    const good = play(new SeasonStep(3), at(0.08)).score();
    expect(good).toBeCloseTo(0.6, 5);
    const ok = play(new SeasonStep(3), at(0.15)).score();
    expect(ok).toBeCloseTo(0.3, 5);
  });
  it('has 1 to 3 shakes, swings faster each shake, and repeats for a seed', () => {
    for (let seed = 1; seed < 40; seed++) {
      const s = new SeasonStep(seed).describe();
      expect(s.shakes.length).toBeGreaterThanOrEqual(1);
      expect(s.shakes.length).toBeLessThanOrEqual(3);
      expect(s.mark).toBeGreaterThan(0.25);
      expect(s.mark).toBeLessThan(0.75);
    }
    expect(new SeasonStep(8).describe()).toEqual(new SeasonStep(8).describe());
    const m = new SeasonStep(9);
    const p0 = m.describe().period;
    play(m, at(0));
    if (m.describe().shakes.length > 0) expect(m.describe().period).toBeCloseTo(p0 * SEASON.speedUp ** m.describe().shakes.length, 6);
  });
});

describe('plate', () => {
  const placer = (gap: number, wrongFirst = false) => {
    const e = edge();
    let wrongDone = !wrongFirst;
    let last = 0;
    return (s: StepState) => {
      if (s.kind !== 'plate') return {};
      const p = s.pieces[s.next];
      if (!p) return {};
      if (s.t < last + gap) return {};
      const slot = wrongDone ? p.target : (p.target + 1) % 4;
      if (s.cursor !== slot) return { dirs: [SLOT_DIRS[slot] as (typeof SLOT_DIRS)[number]] };
      const press = e(true);
      if (press) {
        if (!wrongDone) wrongDone = true;
        else last = s.t;
      }
      return { press };
    };
  };
  it('scores quick placing 1, nothing 0 and slow placing in between', () => {
    const ing = ['cheese_rind', 'scallion_end', 'menma'];
    for (const seed of [1, 2, 3, 11, 99]) {
      expect(play(new PlateStep(seed, ing), placer(0)).score(), `seed ${seed}`).toBe(1);
      expect(play(new PlateStep(seed, ing), () => ({})).score()).toBe(0);
    }
    const slow = play(new PlateStep(5, ing), placer(2.2)).score();
    expect(slow).toBeGreaterThan(0.5);
    expect(slow).toBeLessThan(1);
    const wrong = play(new PlateStep(5, ing), placer(0, true)).score();
    expect(wrong).toBeCloseTo(0.85, 5);
  });
  it('a click places on the clicked slot', () => {
    const m = new PlateStep(2, ['a', 'b']);
    const first = m.describe().pieces[0]?.target as number;
    m.update(DT, { ...NO_INPUT, pick: first });
    expect(m.describe().next).toBe(1);
  });
  it('has 2 or 3 pieces on distinct slots and repeats for a seed', () => {
    for (let seed = 1; seed < 40; seed++) {
      const s = new PlateStep(seed, ['a', 'b', 'c']).describe();
      expect(s.pieces.length).toBeGreaterThanOrEqual(2);
      expect(s.pieces.length).toBeLessThanOrEqual(3);
      expect(new Set(s.pieces.map((p) => p.target)).size).toBe(s.pieces.length);
    }
    expect(new PlateStep(8, ['a', 'b', 'c']).describe()).toEqual(new PlateStep(8, ['a', 'b', 'c']).describe());
  });
});

/** Plays a whole recipe with the cook bot's brain, one frame of input latency, the press button shared by press and hold. */
function cook(dishId: string, grade: Grade, seed = 1): CookingRun {
  const dish = dishById(dishId);
  if (!dish) throw new Error(dishId);
  const run = new CookingRun(dish, seed);
  const brain = new CookBrain(grade);
  let s = run.describe();
  for (let f = 0; f < 120 * 60 && !(s.phase === 'done' && s.canClose); f++) {
    const i = brain.decide(s, DT);
    run.update(DT, { press: i.press, hold: i.hold, axis: i.axis, dirs: i.dir ? [i.dir] : [], pick: null });
    s = run.describe();
  }
  return run;
}

describe('recipe runner and cook bot', () => {
  it('reads every dish of items.json with its steps', () => {
    expect(DISHES.length).toBe(10);
    for (const d of DISHES) {
      expect(d.steps.length).toBeGreaterThanOrEqual(2);
      expect(d.ingredients.length).toBeGreaterThanOrEqual(2);
    }
    expect(dishById('cheese_rind_ramen')?.steps).toEqual(['chop', 'heat', 'season']);
  });
  it('runs ready, play and result for each step, then the final grade', () => {
    const run = new CookingRun(dishById('menma_crunch')!, 3);
    const phases: string[] = [];
    for (let f = 0; f < 60 * 60 && !run.canClose; f++) for (const e of run.update(DT, NO_INPUT)) if (e.type === 'phase') phases.push(`${e.step}:${e.phase}`);
    expect(phases).toEqual(['0:play', '0:result', '1:ready', '1:play', '1:result', '2:done']);
    expect(run.results.map((r) => r.kind)).toEqual(['chop', 'stir']);
    expect(run.grade).toBe('C');
    expect(run.score).toBe(0);
    expect(run.describe().phaseLen).toBe(0);
    expect(COOK_TIMING.ready).toBeGreaterThan(1);
  });
  for (const id of ['cheese_rind_ramen', 'menma_crunch', 'sake_rice_ball', 'oath_feast', 'inari_broth']) {
    it(`the bot aims its grade on ${id}`, () => {
      for (const seed of [1, 2, 3]) {
        const s = cook(id, 'S', seed);
        expect(s.score, `S seed ${seed}`).toBe(1);
        const a = cook(id, 'A', seed);
        expect(['A', 'S'], `A seed ${seed} score ${a.score}`).toContain(a.grade);
        const b = cook(id, 'B', seed);
        expect(['B'], `B seed ${seed} score ${b.score} ${JSON.stringify(b.results.map((r) => r.score))}`).toContain(b.grade);
        const c = cook(id, 'C', seed);
        expect(c.grade, `C seed ${seed} score ${c.score}`).toBe('C');
      }
    });
  }
  it('aims in the middle of each grade', () => {
    for (const g of ['S', 'A', 'B', 'C'] as Grade[]) expect(gradeFor(AIM[g])).toBe(g);
  });
});
