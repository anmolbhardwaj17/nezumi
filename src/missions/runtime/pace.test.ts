import { describe, expect, it } from 'vitest';
import { BeatPace, PACE_MAX_SEC } from './pace';

const table = { i_move: ['move'], i_climb: ['climb'], i_last: ['last', 'drop'], i_hide: ['hide'] };

describe('BeatPace (P2-129)', () => {
  it('measures the first instruction of each objective and passes one within the limit', () => {
    const p = new BeatPace(table);
    p.objectiveStart('climb', 10);
    p.line('flavour', 10.5, 2, 'climb');
    p.line('i_climb', 12.4, 4, 'climb');
    p.line('i_climb', 20, 4, 'climb'); // a second showing changes nothing
    p.objectiveEnd(25);
    expect(p.rows[0]).toMatchObject({ objective: 'climb', line: 'i_climb', at: 12.4, end: 25, judged: true });
    expect(p.rows[0]?.delay).toBeCloseTo(2.4);
    expect(p.violations).toEqual([]);
  });

  it('fails an instruction that starts late, and an objective that never got one', () => {
    const p = new BeatPace(table);
    p.objectiveStart('climb', 0);
    p.line('i_climb', PACE_MAX_SEC + 0.5, 4, 'climb');
    p.objectiveStart('hide', 10);
    p.objectiveStart('move', 20); // hide lasted 10 s with no instruction
    expect(p.violations).toHaveLength(2);
    expect(p.violations[0]).toMatch(/climb: first instruction i_climb started 3.50 s/);
    expect(p.violations[1]).toMatch(/hide: no instruction line in its 10.00 s/);
  });

  it('lets the sentence on screen finish: the next line being the instruction is on time, a flavour line before it is not', () => {
    const p = new BeatPace(table);
    p.objectiveStart('move', 0, true);
    p.line(null, 3.2, 5.2, 'move'); // "Haru. Hatch. Now..." starts just before the climb
    p.objectiveStart('climb', 3.4);
    p.line('i_climb', 8.6, 4, 'climb');
    expect(p.violations).toEqual([]);
    expect(p.rows[1]?.note).toMatch(/waited only for/);
    const q = new BeatPace(table);
    q.line(null, 0, 5, null);
    q.objectiveStart('climb', 1);
    q.line(null, 5.4, 2, 'climb'); // leftover flavour after the line on screen
    q.line('i_climb', 7.8, 4, 'climb');
    expect(q.violations[0]).toMatch(/climb: first instruction i_climb started 6.80 s .*1 other line/);
  });

  it('does not judge the opening, a quick objective, or one with no instruction lines', () => {
    const p = new BeatPace(table);
    p.objectiveStart('move', 0.8, true);
    p.objectiveStart('climb', 7); // the opening had no instruction in 6 s: not judged
    p.objectiveStart('talk', 9); // climb was done in 2 s
    p.objectiveEnd(20);
    expect(p.violations).toEqual([]);
    expect(p.rows.map((r) => [r.objective, r.judged])).toEqual([
      ['move', false],
      ['climb', false],
    ]);
  });

  it('counts an instruction already on screen or given for the objective before', () => {
    const p = new BeatPace(table);
    p.objectiveStart('hide', 0);
    p.line('i_hide', 0.5, 3, 'hide');
    p.objectiveStart('last', 2);
    p.line('i_last', 3, 4, 'last');
    p.objectiveStart('drop', 4); // "Last scrap. The drain is right there." is still up
    expect(p.rows[2]).toMatchObject({ objective: 'drop', line: 'i_last', delay: 0 });
    const q = new BeatPace(table);
    q.objectiveStart('last', 0);
    q.line('i_last', 1, 2, 'last');
    q.line('flavour', 3.5, 2, 'last');
    q.objectiveStart('drop', 30);
    expect(q.rows[1]).toMatchObject({ objective: 'drop', line: 'i_last', delay: 0 });
    expect(q.rows[1]?.note).toMatch(/given/);
    expect(q.violations).toEqual([]);
    expect(q.table()).toHaveLength(2);
  });

  it('a question on screen as the objective starts keeps its answer: the instruction after the pair is on time (P2-129)', () => {
    const p = new BeatPace(table);
    p.line('question', 9, 3.3, 'move');
    p.objectiveStart('climb', 10);
    p.line('answer', 12.6, 5.6, 'climb', true);
    p.line('i_climb', 18.5, 4, 'climb');
    expect(p.violations).toEqual([]);
    expect(p.rows[0]?.note).toMatch(/question and its answer answer/);
    // A flavour line that is not the answer still makes it late.
    const q = new BeatPace(table);
    q.line('question', 9, 3.3, 'move');
    q.objectiveStart('climb', 10);
    q.line('answer', 12.6, 5.6, 'climb', true);
    q.line('flavour', 18.5, 2, 'climb');
    q.line('i_climb', 21, 4, 'climb');
    expect(q.violations).toHaveLength(1);
  });
});
