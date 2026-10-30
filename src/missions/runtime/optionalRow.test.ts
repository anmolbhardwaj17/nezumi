import { describe, expect, it } from 'vitest';
import { getMissionDef } from '../defs';
import { evaluateOptional, optionalRowState, type OptionalLive, type OptionalObjective } from './results';

const live = (o: Partial<OptionalLive> = {}): OptionalLive => ({ elapsed: 10, detections: 0, customDone: [], kept: [], ...o });

describe('the HUD optional row state (P5-053)', () => {
  it('never detected: open until a detection (a catch counts), then lost', () => {
    const opt: OptionalObjective = { id: 'ghost', text: 'Never fully detected', kind: 'never_detected' };
    expect(optionalRowState(opt, live())).toBe('open');
    expect(optionalRowState(opt, live({ detections: 1 }))).toBe('lost');
    // The results agree at the end: an open row is a done optional, a lost one is missed.
    expect(evaluateOptional(opt, { timeSec: 10, detections: 0, customDone: [] })).toBe(true);
    expect(evaluateOptional(opt, { timeSec: 10, detections: 1, customDone: [] })).toBe(false);
  });

  it('under a time: open while the clock is under the limit, lost past it', () => {
    const opt: OptionalObjective = { id: 'fast', text: 'Under 2:00', kind: 'under_time', seconds: 120 };
    expect(optionalRowState(opt, live({ elapsed: 119.9 }))).toBe('open');
    expect(optionalRowState(opt, live({ elapsed: 120 }))).toBe('open');
    expect(optionalRowState(opt, live({ elapsed: 120.1 }))).toBe('lost');
  });

  it('custom: done once marked, lost once the script kept its lost key, open otherwise', () => {
    const opt: OptionalObjective = { id: 'cat_calm', text: 'The cat never stirs', kind: 'custom', lostKey: 'm05_cat_stirred' };
    expect(optionalRowState(opt, live())).toBe('open');
    expect(optionalRowState(opt, live({ kept: new Set(['m05_ran', 'm05_cat_stirred']) }))).toBe('lost');
    expect(optionalRowState(opt, live({ customDone: new Set(['cat_calm']) }))).toBe('done');
    // A goal with no lost key (M20's "Land 5 hits") only ever goes from open to done.
    const hits: OptionalObjective = { id: 'five_hits', text: 'Land 5 hits', kind: 'custom' };
    expect(optionalRowState(hits, live({ kept: ['anything'] }))).toBe('open');
    expect(optionalRowState(hits, live({ customDone: ['five_hits'] }))).toBe('done');
  });

  it('the "never" goals of the missions name the key their script keeps when the goal breaks', () => {
    const keyed = ['M05', 'M07', 'M09', 'M18', 'M22', 'M23', 'M24', 'M26', 'M27', 'M30'];
    for (const id of keyed) {
      const opt = getMissionDef(id)?.optional;
      expect(opt?.kind, id).toBe('custom');
      expect(typeof opt?.lostKey, id).toBe('string');
    }
  });
});

describe('the mission select record (P5-053)', () => {
  it('shows best grade, best time and cheese found, and spells them out in the help line', async () => {
    const { selectRecord } = await import('../../hub/denHubLogic');
    const base = { id: 'M05', title: 'Grates and Gutters', chapter: 1, built: true };
    expect(selectRecord({ ...base, bestGrade: 'A', bestTimeSec: 252.6, cheeseFound: 2, cheeseTotal: 3, optionalDone: true })).toEqual({
      tag: 'Best A  ·  4:12  ·  Cheese 2/3',
      help: 'Best grade A. Best time 4:12. Hidden cheese 2 of 3. Extra goal done.',
    });
    expect(selectRecord({ ...base, bestGrade: null, bestTimeSec: null, cheeseFound: 0, cheeseTotal: 0, optionalDone: false })).toEqual({ tag: 'M05', help: 'Extra goal not done yet.' });
  });
});
