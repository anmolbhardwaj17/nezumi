import { describe, expect, it } from 'vitest';
import { ObjectiveGraph, type GraphEvent } from './graph';
import { BeatOverlap } from './overlap';

describe('BeatOverlap (P2-138 forced beat overlap, debug)', () => {
  it('holds a done objective until its line is on screen with at most `left` seconds to go', () => {
    const o = new BeatOverlap([{ objective: 'climb', line: 'L70', left: 2.5 }]);
    expect(o.holds('climb')).toBe(true);
    expect(o.holds('squeeze')).toBe(false);
    o.line('L60', 0, 2.4);
    expect(o.step(1, ['climb'])).toEqual([]); // the rat arrived during the question: wait for the answer
    o.line('L70', 2.7, 3.9);
    expect(o.step(3, ['climb'])).toEqual([]); // 3.6 s of it to go
    expect(o.step(4.2, ['climb'])).toEqual(['climb']); // 2.4 s to go
    expect(o.holds('climb')).toBe(false);
    expect(o.results[0]).toMatchObject({ objective: 'climb', line: 'L70', forced: true });
    expect(o.results[0]?.left).toBeCloseTo(2.4, 6);
  });

  it('without a line: the story line on screen as the rat arrives counts, an instruction for the objective does not', () => {
    const o = new BeatOverlap([{ objective: 'pipe' }], { I120: ['pipe'] });
    o.line('I120', 0, 4);
    expect(o.step(1, ['pipe'])).toEqual([]);
    o.line('S140', 4.4, 2);
    expect(o.step(4.5, ['pipe'])).toEqual(['pipe']); // no `left`: as soon as it shows
    const p = new BeatOverlap([{ objective: 'pipe' }]);
    p.line('S1', 0, 3);
    expect(p.step(1, ['pipe'])).toEqual(['pipe']); // on screen as the rat got there
    expect(p.results[0]?.left).toBeCloseTo(2, 6);
  });

  it('the rat waits at a held goal from its first instruction on (P2-145): before that the goal gap stays real', () => {
    const o = new BeatOverlap([{ objective: 'squeeze' }], { I90: ['squeeze'], I120: ['pipe'] });
    expect(o.waitsAt('squeeze')).toBe(false);
    o.line('S70', 0, 3.9); // a leftover story line of the beat before
    expect(o.waitsAt('squeeze')).toBe(false);
    o.line('I120', 4, 4); // another objective's instruction
    expect(o.waitsAt('squeeze')).toBe(false);
    o.line('I90', 8, 4.4);
    expect(o.waitsAt('squeeze')).toBe(true);
    expect(o.waitsAt('pipe')).toBe(false); // no spec: never held
    o.line('S80', 13, 3.1);
    expect(o.step(14, ['squeeze'])).toEqual(['squeeze']);
    expect(o.waitsAt('squeeze')).toBe(false); // released: the gap is real again
  });

  it('gives up after maxWait and says so', () => {
    const o = new BeatOverlap([{ objective: 'a', line: 'never', maxWait: 5 }]);
    expect(o.step(0, ['a'])).toEqual([]);
    o.ended();
    expect(o.step(5.1, ['a'])).toEqual(['a']);
    expect(o.results[0]).toMatchObject({ line: null, left: null, forced: false });
  });

  it('the objective graph keeps a held objective current until released', () => {
    const events: GraphEvent[] = [];
    const g = new ObjectiveGraph(
      [
        { id: 'a', type: 'reach', text: 'A', anchor: 'x' },
        { id: 'b', type: 'reach', text: 'B', anchor: 'y', after: ['a'] },
      ],
      (e) => events.push(e),
    );
    let hold = true;
    g.hold = (id) => hold && id === 'a';
    g.start();
    g.handle({ type: 'reach', anchor: 'x' });
    expect(g.current()?.id).toBe('a');
    expect(g.heldIds()).toEqual(['a']);
    g.releaseHeld();
    expect(g.current()?.id).toBe('a');
    hold = false;
    g.releaseHeld();
    expect(g.current()?.id).toBe('b');
    expect(g.heldIds()).toEqual([]);
    expect(events.map((e) => e.type)).toEqual(['objective_start', 'objective_complete', 'objective_start']);
  });
});
