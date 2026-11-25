import { describe, expect, it } from 'vitest';
import type { ObjectiveNode } from './graph';
import { capGrade, endSkip, endSkipSteps, nextStreak, offerSkip, skippedText, skipTarget, type SkipTarget } from './skipOffer';
import { MISSION_DEFS } from '../defs';
import type { MissionDef } from './def';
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
    // P7-429: a talk a later play step waits on is forced, and a reach in another region lands Haru on its anchor there.
    expect(skipTarget(O, CP, saved(1), 'r1')).toEqual({ kind: 'end', steps: ['c', 'talk', 'far'], land: { region: 'r2', anchor: 'f' } });
    expect(skipTarget(O, [{ id: 'cpT', region: 'r1', anchor: 't', done: ['talk'] }], { ...saved(0), def: { id: 'cpT', region: 'r1', anchor: 't', done: ['talk'] } }, 'r1')).toEqual({ kind: 'end', steps: ['far'], land: { region: 'r2', anchor: 'f' } });
    // Nothing left to play: nothing to skip.
    expect(endSkipSteps(O, new Set(['a', 'b', 'c', 'talk', 'far']), 'r1')).toEqual([]);
  });

  it('P7-429: never forces a closing talk, a cutscene, a timer or a scripted trip into another region', () => {
    const N: ObjectiveNode[] = [
      { id: 'p', type: 'reach', text: 'p', anchor: 'p', region: 'r1' },
      { id: 'close', type: 'talk', text: 'close', dialogue: 'x', region: 'r1', after: ['p'] },
      { id: 'cut', type: 'cutscene', text: 'cut', cutscene: 'c', region: 'r1', after: ['close'] },
    ];
    expect(endSkip(N, new Set(), 'r1')).toEqual({ steps: ['p'] });
    expect(endSkip(N, new Set(['p']), 'r1')).toEqual({ steps: [] });
    const C: ObjectiveNode[] = [
      { id: 'cut', type: 'cutscene', text: 'cut', cutscene: 'c', region: 'r1' },
      { id: 'walk', type: 'reach', text: 'walk', anchor: 'w', region: 'r1', after: ['cut'] },
    ];
    expect(endSkip(C, new Set(), 'r1')).toEqual({ steps: [] });
    const T: ObjectiveNode[] = [
      { id: 'talk', type: 'talk', text: 't', dialogue: 'x', anchor: 't', region: 'r1' },
      { id: 'trip', type: 'scripted', text: 'trip', region: 'r2', after: ['talk'] },
      { id: 'mat', type: 'reach', text: 'mat', anchor: 'm', region: 'r2', after: ['trip'] },
    ];
    expect(endSkip(T, new Set(), 'r1')).toEqual({ steps: ['talk'] });
  });

  it('P7-429: the real last parts (M02 drop, M23 cable, M50 note) are offered and land right', () => {
    const at = (id: string): SkipTarget | null => {
      const def = MISSION_DEFS[id] as MissionDef;
      const i = def.checkpoints.length - 1;
      return skipTarget(def.objectives, def.checkpoints, { def: def.checkpoints[i] as CheckpointDef, index: i, state: saved(0).state }, def.start.region);
    };
    expect(at('M02')).toEqual({ kind: 'end', steps: ['m02_last', 'm02_drop'], land: { region: 'den', anchor: 'pantry' } });
    expect(at('M23')).toEqual({ kind: 'end', steps: ['m23_cable'], land: { region: 'rooftops', anchor: 'antenna' } });
    // The note's talk is forced; the way home is M50's own story cut, so Haru stays on the roofs for it.
    expect(at('M50')).toEqual({ kind: 'end', steps: ['m50_nest'] });
    // A closing talk still plays (M05 Denki's talk after the cat).
    expect(at('M05')).toEqual({ kind: 'end', steps: ['m05_cat'] });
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
