import { describe, expect, it } from 'vitest';
import type { ObjectiveNode } from './graph';
import { capGrade, endSkipSteps, nextStreak, offerSkip, skippedText, skipTarget } from './skipOffer';
import type { CheckpointDef, SavedCheckpoint } from './checkpoints';

const O: ObjectiveNode[] = [
  { id: 'a', type: 'reach', text: 'Reach a', anchor: 'a', region: 'r1' },
  { id: 'b', type: 'scripted', text: 'Do b', region: 'r1', after: ['a'] },
  { id: 'c', type: 'reach', text: 'Reach c', anchor: 'c', region: 'r1', after: ['b'] },
  { id: 'talk', type: 'talk', text: 'Talk', dialogue: 'x', anchor: 't', region: 'r1', after: ['c'] },
  { id: 'far', type: 'reach', text: 'Reach far', anchor: 'f', region: 'r2', after: ['talk'] },
];
const CP: CheckpointDef[] = [
  { id: 'cp1', region: 'r1', anchor: 'a', done: ['a'] },
  { id: 'cp2', region: 'r1', anchor: 'b', done: ['b'] },
];
const saved = (i: number): SavedCheckpoint => ({ def: CP[i] as CheckpointDef, index: i, state: { graph: { status: 'running', nodes: {} } as never, elapsed: 0, detections: 0, cheese: [] } });

describe('P7-171 skip offer rules', () => {
  it('counts fails in a row per checkpoint', () => {
    let s = nextStreak(null, 'cp1');
    s = nextStreak(s, 'cp1');
    expect(s).toEqual({ checkpoint: 'cp1', count: 2 });
    expect(nextStreak(s, 'cp2')).toEqual({ checkpoint: 'cp2', count: 1 });
    expect(nextStreak(null, null)).toEqual({ checkpoint: null, count: 1 });
  });

  it('goes to the next checkpoint, or forces the last part up to the story', () => {
    expect(skipTarget(O, CP, null, 'r1')).toMatchObject({ kind: 'checkpoint', index: 0 });
    expect(skipTarget(O, CP, saved(0), 'r1')).toMatchObject({ kind: 'checkpoint', index: 1 });
    expect(skipTarget(O, CP, saved(1), 'r1')).toEqual({ kind: 'end', steps: ['c'] });
    // Stops at a talk, a cutscene, a timer or another region.
    expect(endSkipSteps(O, new Set(['a', 'b', 'c', 'talk']), 'r1')).toEqual([]);
    expect(skipTarget(O, [{ id: 'cpT', region: 'r1', anchor: 't', done: ['talk'] }], { ...saved(0), def: { id: 'cpT', region: 'r1', anchor: 't', done: ['talk'] } }, 'r1')).toBeNull();
  });

  it('offers only with the setting on, three fails and a target', () => {
    const t = skipTarget(O, CP, saved(0), 'r1');
    expect(offerSkip({ enabled: true, streak: { checkpoint: 'cp1', count: 2 }, target: t })).toBe(false);
    expect(offerSkip({ enabled: true, streak: { checkpoint: 'cp1', count: 3 }, target: t })).toBe(true);
    expect(offerSkip({ enabled: false, streak: { checkpoint: 'cp1', count: 5 }, target: t })).toBe(false);
    expect(offerSkip({ enabled: true, streak: { checkpoint: 'cp1', count: 3 }, target: null })).toBe(false);
  });

  it('caps the grade at B and names the parts', () => {
    expect(['S', 'A', 'B', 'C'].map((g) => capGrade(g as 'S', 1))).toEqual(['B', 'B', 'B', 'C']);
    expect(capGrade('S', 0)).toBe('S');
    expect(skippedText(1)).toBe('Skipped 1 part');
    expect(skippedText(2)).toBe('Skipped 2 parts');
  });
});
